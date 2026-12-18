/**
 * FastAC — Multi-File Project Orchestrator
 * 
 * Manages stateful, sequential multi-file problem solving on CodeChef.
 * Integrates with the backend's Ephemeral Task Context Service (Upstash Redis, 15m TTL).
 * Prevents interface/contract drift by propagating entity schemas and REST endpoints across files.
 */

import { ExtensionMessagingService } from "./extension-messaging";
import { FastACApiClient } from "./api";
import {
  buildCompactWorkspaceContext,
  filterSafeActionableSteps,
  isPureLintOrBundlerNoise,
  isToolingConfigFilename,
} from "../utils/workspace-context";
import { MULTIFILE_SESSION_STORAGE_KEY } from "./solution-session";
import { ExampleCaseDTO } from "../types/ai";

// Stateful Multi-File Execution Interface
export interface MultiFileState {
  taskId: string;
  problemTitle: string;
  problemStatement: string;
  targetFramework: string;
  dependencyOrder: string[];
  currentStepIndex: number;
  rawFiles: Record<string, string>;
  completedFiles: Record<string, string>;
  sharedContracts: Record<string, any>;
  stepSummaries: string[];
  status: "INITIALIZING" | "PROCESSING" | "INJECTING" | "COMPLETED" | "FAILED" | "CANCELLED";
  currentFile: string;
  currentCode: string;
  currentExplanation: string;
  lastError: string | null;
}

export type StepProgressCallback = (
  step: number,
  total: number,
  currentFile: string,
  phase: "synthesizing" | "injecting" | "settling" | "completed" | "failed",
  message: string
) => void;

export class MultiFileProjectOrchestrator {
  private static activeAbortController: AbortController | null = null;
  private static activeEphemeralProjectId: string | null = null;

  /**
   * Cancels active execution and instructs backend to purge task memory immediately
   */
  public static async abortCurrentTask(taskId?: string): Promise<void> {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    const targetEphemeralId = this.activeEphemeralProjectId;
    this.activeEphemeralProjectId = null;
    if (targetEphemeralId) {
      try {
        await FastACApiClient.request(`/api/projects/ephemeral/${targetEphemeralId}`, { method: "DELETE" }, 1);
      } catch {}
    }
    if (taskId) {
      try {
        await FastACApiClient.request(`/api/tasks/${taskId}`, { method: "DELETE" }, 1);
      } catch {}
    }
  }

  /**
   * Executes the unified topological Blueprint + Contract-Aware multi-file solving workflow
   */
  public static async executeProjectWorkflow(
    problemTitle: string,
    problemStatement: string,
    files: Record<string, string>,
    providerOverride?: string,
    modelOverride?: string,
    onProgress?: StepProgressCallback,
    selectedLanguage = "java",
    problemKey?: string,
    problemConstraints = "",
    problemMeta?: {
      inputFormat?: string;
      outputFormat?: string;
      examples?: ExampleCaseDTO[];
      testCasesContext?: string;
      anchorFileName?: string | null;
    }
  ): Promise<{ success: boolean; completedFiles: Record<string, string>; summary: string; error?: string }> {
    this.activeAbortController = new AbortController();
    const signal = this.activeAbortController.signal;

    let currentTaskId = "";
    let projectId = "";

    try {
      // Stage 1: Analyze workspace & derive topological dependency plan (Models/Interfaces -> Repos -> Services -> Controllers)
      onProgress?.(0, Object.keys(files).length, "Workspace", "synthesizing", "Architecting dependency plan...");

      let actionableFiles: string[] = [];
      let blueprintFramework = selectedLanguage || "project";
      let planSteps: Array<{ step: number; filename: string; action: string; role: string; reason: string }> = [];
      let blueprintSucceeded = false;

      try {
        const bpRes = await FastACApiClient.request<{
          project_id: string;
          framework: string;
          primary_language: string;
          summary: string;
          execution_plan: Array<{ step: number; filename: string; action: string; role: string; reason: string }>;
        }>(
          "/api/projects/ephemeral/blueprint",
          {
            method: "POST",
            signal,
            body: JSON.stringify({
              problem_title: problemTitle,
              problem_statement: problemStatement,
              constraints: problemConstraints,
              input_format: problemMeta?.inputFormat,
              output_format: problemMeta?.outputFormat,
              examples: problemMeta?.examples || [],
              test_cases_context: problemMeta?.testCasesContext,
              selected_language: selectedLanguage || "java",
              workspace_files: files,
              files,
            }),
          },
          1,
          providerOverride,
          "GENERATE"
        );

        if (bpRes?.execution_plan?.length) {
          blueprintSucceeded = true;
          projectId = bpRes.project_id;
          this.activeEphemeralProjectId = projectId;
          blueprintFramework = bpRes.framework || selectedLanguage || "project";
          planSteps = bpRes.execution_plan;
          actionableFiles = filterSafeActionableSteps(
            bpRes.execution_plan,
            files,
            problemStatement,
            problemMeta?.anchorFileName
          ).map((s) => s.filename);
        }
      } catch (bpErr) {
        console.warn("[MultiFile] Blueprint plan fallback engaged:", bpErr);
      }

      if (actionableFiles.length === 0 && !blueprintSucceeded) {
        // Fallback to /api/tasks/init dependency planner only when blueprint is unavailable
        try {
          const initRes = await FastACApiClient.request<{
            task_id: string;
            target_framework: string;
            dependency_order: string[];
          }>(
            "/api/tasks/init",
            {
              method: "POST",
              signal,
              body: JSON.stringify({
                problem_title: problemTitle,
                problem_statement: problemStatement,
                files,
                provider: providerOverride,
                model: modelOverride,
              }),
            },
            1,
            providerOverride,
            "GENERATE"
          );
          if (initRes?.task_id) {
            currentTaskId = initRes.task_id;
            const candidateOrder = initRes.dependency_order?.length
              ? initRes.dependency_order
              : Object.keys(files);
            actionableFiles = candidateOrder.filter(
              (f) => !isToolingConfigFilename(f) && !isPureLintOrBundlerNoise(f)
            );
          }
        } catch {
          actionableFiles = Object.keys(files).filter(
            (f) => !isToolingConfigFilename(f) && !isPureLintOrBundlerNoise(f)
          );
        }
      }

      if (actionableFiles.length === 0) {
        return {
          success: false,
          completedFiles: {},
          summary: "No editable source files detected in workspace.",
          error: "NO_ACTIONABLE_MULTIFILE_TARGETS",
        };
      }

      const totalSteps = actionableFiles.length;
      const completedFiles: Record<string, string> = {};
      const completedSet = new Set<string>();
      const workingContext: Record<string, string> = { ...files };

      // Sync persistent session state so Practice tab / ZIP downloader stay aligned
      try {
        if (typeof chrome !== "undefined" && chrome.storage?.local) {
          chrome.storage.local.set({
            [MULTIFILE_SESSION_STORAGE_KEY]: {
              project_id: projectId || currentTaskId || "autopilot_session",
              problem_key: problemKey,
              problem_title: problemTitle,
              problem_statement: problemStatement,
              selected_language: selectedLanguage,
              total_files: totalSteps,
              status: "in_progress",
              timestamp: Date.now(),
              initial_files: { ...files },
              files: actionableFiles.map((fn) => {
                const stMeta = planSteps.find((s) => s.filename === fn);
                return {
                  filename: fn,
                  role: stMeta?.role || "COMPONENT",
                  action: stMeta?.action || "MODIFY",
                  status: "pending",
                  initial_code: files[fn] || "",
                  code: "",
                };
              }),
            },
          });
        }
      } catch {}

      // Stage 2: Execute step-by-step in strict dependency order
      for (let i = 0; i < totalSteps; i++) {
        if (signal.aborted) {
          throw new Error("Task execution cancelled by user.");
        }

        const targetFile = actionableFiles[i];
        onProgress?.(
          i + 1,
          totalSteps,
          targetFile,
          "synthesizing",
          `Writing ${targetFile} (${i + 1} of ${totalSteps})...`
        );

        // Open/focus tab first so we can read unvirtualized live editor starter if needed
        let switched = false;
        try {
          const swRes = await ExtensionMessagingService.switchTab(targetFile);
          switched = Boolean(swRes?.success && swRes?.data?.switched);
          if (!switched) {
            const opRes = await ExtensionMessagingService.openFile(targetFile);
            switched = Boolean(opRes?.success);
          }
        } catch (e) {
          console.warn(`[MultiFile] Tab focus warning for ${targetFile}:`, e);
        }
        if (switched) {
          await new Promise((r) => setTimeout(r, 300));
        }

        if (signal.aborted) throw new Error("Task execution cancelled by user.");

        let starterCode = files[targetFile] || "";
        if (!starterCode) {
          try {
            const edRes = await ExtensionMessagingService.getEditorCode();
            if (edRes?.success && edRes?.data?.code) {
              starterCode = edRes.data.code;
            }
          } catch {}
        }

        let stepCode = "";
        let extractedContracts: Record<string, any> = {};

        if (projectId) {
          try {
            const compactCtx = buildCompactWorkspaceContext(workingContext, {
              excludeFilename: targetFile,
              completedKeys: completedSet,
            });
            const completeRes = await FastACApiClient.request<{
              filename: string;
              code: string;
              explanation?: string;
            }>(
              "/api/projects/ephemeral/complete-file",
              {
                method: "POST",
                signal,
                body: JSON.stringify({
                  project_id: projectId,
                  filename: targetFile,
                  file_content: starterCode,
                  problem_title: problemTitle,
                  problem_statement: problemStatement,
                  constraints: problemConstraints,
                  input_format: problemMeta?.inputFormat,
                  output_format: problemMeta?.outputFormat,
                  examples: problemMeta?.examples || [],
                  test_cases_context: problemMeta?.testCasesContext,
                  selected_language: selectedLanguage || "java",
                  completed_files_context: compactCtx,
                }),
              },
              2,
              providerOverride,
              "GENERATE"
            );
            if (completeRes?.code) {
              stepCode = completeRes.code;
            }
          } catch (completeErr) {
            console.warn(`[MultiFile] Complete-file error for ${targetFile}, checking fallback:`, completeErr);
          }
        }

        if (!stepCode && currentTaskId) {
          try {
            const stepRes = await FastACApiClient.request<{
              task_id: string;
              step_index: number;
              target_file: string;
              code: string;
              explanation: string;
              extracted_contracts: Record<string, any>;
            }>(
              `/api/tasks/${currentTaskId}/step`,
              {
                method: "POST",
                signal,
                body: JSON.stringify({
                  task_id: currentTaskId,
                  step_index: i,
                  target_file: targetFile,
                  provider: providerOverride,
                  model: modelOverride,
                }),
              },
              2,
              providerOverride,
              "GENERATE"
            );
            if (stepRes?.code) {
              stepCode = stepRes.code;
              extractedContracts = stepRes.extracted_contracts || {};
            }
          } catch (stepErr) {
            console.warn(`[MultiFile] Step API fallback error for ${targetFile}:`, stepErr);
          }
        }

        if (!stepCode) {
          const lf = targetFile.toLowerCase();
          const fallbackLang =
            lf.endsWith(".java") ? "java"
            : lf.endsWith(".cs") ? "csharp"
            : lf.endsWith(".py") ? "python"
            : lf.endsWith(".tsx") || lf.endsWith(".ts") ? "typescript"
            : lf.endsWith(".jsx") || lf.endsWith(".js") ? "javascript"
            : lf.endsWith(".sql") ? "sql"
            : lf.endsWith(".html") || lf.endsWith(".htm") ? "html"
            : lf.endsWith(".css") || lf.endsWith(".scss") ? "css"
            : lf.endsWith(".go") ? "go"
            : lf.endsWith(".c") ? "c"
            : "cpp";
          const genRes = await FastACApiClient.generateSolution(
            {
              title: `${problemTitle} - ${targetFile}`,
              problem_statement: `${problemStatement}\n\nTarget File to implement: ${targetFile}`,
              input_format: problemMeta?.inputFormat,
              output_format: problemMeta?.outputFormat,
              constraints: problemConstraints,
              examples: problemMeta?.examples || [],
              test_cases_context: problemMeta?.testCasesContext,
              starter_code: starterCode || undefined,
              selected_language: fallbackLang,
              target_filename: targetFile,
            },
            providerOverride,
            signal
          );
          stepCode = genRes.code;
        }

        if (!stepCode) {
          throw new Error(`Failed to generate valid code for ${targetFile}.`);
        }

        if (signal.aborted) throw new Error("Task execution cancelled by user.");

        onProgress?.(
          i + 1,
          totalSteps,
          targetFile,
          "injecting",
          `Inserting code into ${targetFile}...`
        );

        const insertRes = await ExtensionMessagingService.insertCode({
          code: stepCode,
          mode: "replace",
          targetFile,
        });

        if (!insertRes || !insertRes.success) {
          console.warn(`[MultiFile] Direct injection warning for ${targetFile}, continuing...`);
        }

        completedFiles[targetFile] = stepCode;
        workingContext[targetFile] = stepCode;
        completedSet.add(targetFile);

        // Sync completed step into storage
        try {
          if (typeof chrome !== "undefined" && chrome.storage?.local) {
            chrome.storage.local.get([MULTIFILE_SESSION_STORAGE_KEY], (st) => {
              const sess = st?.[MULTIFILE_SESSION_STORAGE_KEY];
              if (sess && Array.isArray(sess.files)) {
                const targetObj = sess.files.find((f: any) => f.filename === targetFile);
                if (targetObj) {
                  targetObj.status = "completed";
                  targetObj.code = stepCode;
                }
                chrome.storage.local.set({ [MULTIFILE_SESSION_STORAGE_KEY]: sess });
              }
            });
          }
        } catch {}

        if (currentTaskId) {
          try {
            await FastACApiClient.request(
              `/api/tasks/${currentTaskId}/commit`,
              {
                method: "POST",
                body: JSON.stringify({
                  task_id: currentTaskId,
                  step_index: i,
                  target_file: targetFile,
                  code: stepCode,
                  extracted_contracts: extractedContracts,
                }),
              },
              1
            );
          } catch {}
        }

        onProgress?.(
          i + 1,
          totalSteps,
          targetFile,
          "settling",
          `Completed ${targetFile}...`
        );
        await new Promise((r) => setTimeout(r, 700));
      }

      try {
        if (typeof chrome !== "undefined" && chrome.storage?.local) {
          chrome.storage.local.get([MULTIFILE_SESSION_STORAGE_KEY], (st) => {
            const sess = st?.[MULTIFILE_SESSION_STORAGE_KEY];
            if (sess) {
              sess.status = "completed";
              chrome.storage.local.set({ [MULTIFILE_SESSION_STORAGE_KEY]: sess });
            }
          });
        }
      } catch {}

      onProgress?.(totalSteps, totalSteps, "Workspace", "completed", "All files updated!");
      await this.abortCurrentTask(currentTaskId || undefined);

      return {
        success: true,
        completedFiles,
        summary: `Completed all ${totalSteps} ${blueprintFramework} actionable files with shared contract memory.`,
      };
    } catch (err: any) {
      await this.abortCurrentTask(currentTaskId || undefined);
      const msg = err instanceof Error ? err.message : String(err);
      onProgress?.(0, 0, "Error", "failed", msg);
      return {
        success: false,
        completedFiles: {},
        summary: "Multi-file execution halted.",
        error: msg,
      };
    } finally {
      this.activeAbortController = null;
      this.activeEphemeralProjectId = null;
    }
  }
}
