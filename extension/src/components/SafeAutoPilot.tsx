import React, { useState, useEffect, useRef } from 'react';
import {
  Play,
  Square,
  CheckCircle2,
  RotateCcw,
  Zap,
  ExternalLink,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  Lock,
  Download,
  Trash2,
} from 'lucide-react';
import { ProblemContext } from '../types/problem';
import { SolutionService, FastACApiClient } from '../services/api';
import { ExtensionMessagingService } from '../services/extension-messaging';
import { normalizeLanguage } from '../utils/language';
import { downloadSolution } from '../utils/solution-download';
import { mergeAnchorFileIntoWorkspace } from '../utils/workspace-context';
import { MultiFileProjectOrchestrator } from '../services/multi-file-graph';
import {
  getProblemKey,
  LAST_SOLUTION_STORAGE_KEY,
  PersistedSolutionSnapshot,
  SolutionSessionService,
} from '../services/solution-session';
import { useAuth } from '../context/AuthContext';
import { AuthService } from '../services/auth-service';

export type AutoPilotStep =
  | 'IDLE'
  | 'SOLVING'
  | 'INSERTING'
  | 'RUNNING'
  | 'FIXING'
  | 'VERIFIED'
  | 'COMPLETED';

interface SafeAutoPilotProps {
  problemContext: ProblemContext | null;
  selectedLanguage: string;
  providerOverride?: string;
  onNotify: (message: string, isError?: boolean) => void;
}

const PIPELINE_STAGES: Array<{ id: AutoPilotStep; label: string }> = [
  { id: 'SOLVING', label: 'Solve' },
  { id: 'INSERTING', label: 'Insert' },
  { id: 'RUNNING', label: 'Test' },
  { id: 'VERIFIED', label: 'Verify' },
];

export const SafeAutoPilot: React.FC<SafeAutoPilotProps> = ({
  problemContext,
  selectedLanguage,
  providerOverride,
  onNotify,
}) => {
  const { user, subscription } = useAuth();
  const isPrivileged = (user?.role || '').toUpperCase() === 'ADMIN';
  const planId = (subscription?.plan_id || '').toUpperCase();
  const hasAutopilot =
    isPrivileged ||
    planId === 'PLAN_AUTOPILOT_PASS' ||
    (subscription?.entitlements?.includes('autopilot') ?? false);
  const [currentStep, setCurrentStep] = useState<AutoPilotStep>('IDLE');
  const [isAutonomousRunning, setIsAutonomousRunning] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [stepLog, setStepLog] = useState<string[]>([]);
  const [fixAttempts, setFixAttempts] = useState<number>(0);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [hasError, setHasError] = useState<boolean>(false);
  const [elapsedMs, setElapsedMs] = useState<number>(0);

  const [originalCode, setOriginalCode] = useState<string>('');
  const [activeCode, setActiveCode] = useState<string>('');
  const [activeTargetFile, setActiveTargetFile] = useState<string | null>(null);
  const [multiFileResults, setMultiFileResults] = useState<Record<string, string> | null>(null);

  const isCancelledRef = useRef<boolean>(false);
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const currentProblemKey = getProblemKey(problemContext);
  const prevProblemKeyRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      isCancelledRef.current = true;
    };
  }, []);

  // Reset state cleanly on problem navigation and sync 1-Click Floating Launcher results
  useEffect(() => {
    if (
      prevProblemKeyRef.current !== null &&
      currentProblemKey !== prevProblemKeyRef.current
    ) {
      isCancelledRef.current = true;
      MultiFileProjectOrchestrator.abortCurrentTask().catch(() => {});
      setIsAutonomousRunning(false);
      setCurrentStep('IDLE');
      setStatusMessage('');
      setStepLog([]);
      setFixAttempts(0);
      setHasError(false);
      setOriginalCode('');
      setActiveCode('');
      setActiveTargetFile(null);
      setMultiFileResults(null);
    }
    prevProblemKeyRef.current = currentProblemKey;

    if (!currentProblemKey) return;

    SolutionSessionService.loadSnapshotForProblem(problemContext).then((snap) => {
      if (!snap || snap.problemKey !== currentProblemKey) return;
      setActiveTargetFile(snap.targetFilename || null);
      if (snap.completedFiles && Object.keys(snap.completedFiles).length >= 2) {
        setMultiFileResults(snap.completedFiles);
      } else {
        setMultiFileResults(null);
      }
      if (snap.solution?.code) {
        setActiveCode(snap.solution.code);
        if (snap.source === 'floating_launcher') {
          setCurrentStep((prev) => (prev === 'IDLE' ? 'VERIFIED' : prev));
          setStatusMessage((prev) =>
            prev || 'Synced 1-Click AutoPilot solution. Download or submit below.'
          );
        }
      }
    });

    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return;
    const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
      if (areaName !== 'local' || !changes[LAST_SOLUTION_STORAGE_KEY]) return;
      const snap = changes[LAST_SOLUTION_STORAGE_KEY].newValue as PersistedSolutionSnapshot | undefined;
      if (!snap) {
        setActiveCode('');
        setMultiFileResults(null);
        setActiveTargetFile(null);
        setCurrentStep((prev) => (prev === 'VERIFIED' ? 'IDLE' : prev));
        return;
      }
      if (snap.problemKey !== currentProblemKey) return;
      setActiveTargetFile(snap.targetFilename || null);
      if (snap.completedFiles && Object.keys(snap.completedFiles).length >= 2) {
        setMultiFileResults(snap.completedFiles);
      } else {
        setMultiFileResults(null);
      }
      if (snap.solution?.code) {
        setActiveCode(snap.solution.code);
        if (snap.source === 'floating_launcher') {
          setCurrentStep((prev) => (prev === 'IDLE' ? 'VERIFIED' : prev));
          setStatusMessage((prev) =>
            prev || 'Synced 1-Click AutoPilot solution. Download or submit below.'
          );
        }
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => {
      chrome.storage.onChanged.removeListener(listener);
    };
  }, [currentProblemKey, problemContext]);

  useEffect(() => {
    if (!isAutonomousRunning) return;
    const start = Date.now();
    setElapsedMs(0);
    const id = setInterval(() => setElapsedMs(Date.now() - start), 100);
    return () => clearInterval(id);
  }, [isAutonomousRunning]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [stepLog]);

  const addLog = (msg: string) => {
    setStepLog((prev) => [...prev.slice(-11), msg]);
  };

  const handleClearResult = async () => {
    setActiveCode('');
    setMultiFileResults(null);
    setActiveTargetFile(null);
    setCurrentStep('IDLE');
    setStatusMessage('');
    setStepLog([]);
    setHasError(false);
    await SolutionSessionService.clearSnapshot();
    onNotify('Cleared saved assistant solution');
  };

  const handleStop = () => {
    isCancelledRef.current = true;
    MultiFileProjectOrchestrator.abortCurrentTask().catch(() => {});
    setIsAutonomousRunning(false);
    setCurrentStep('IDLE');
    setStatusMessage('Practice assistant paused.');
    addLog('Paused by user');
    onNotify('Practice assistant paused');
  };

  const handleStartAutonomousLoop = async () => {
    if (!hasAutopilot) {
      onNotify('AutoPilot Pass (₹61/week) required for 1-Click autonomous loop.', true);
      return;
    }
    if (!problemContext) {
      onNotify('Open a CodeChef problem page first', true);
      return;
    }

    isCancelledRef.current = false;
    setIsAutonomousRunning(true);
    setHasError(false);
    setFixAttempts(0);
    setMultiFileResults(null);
    setActiveTargetFile(null);
    setStepLog([]);
    addLog(`Initiated for ${problemContext.problemTitle || 'current problem'}`);

    try {
      setCurrentStep('SOLVING');
      setStatusMessage('Reading editor context & synthesizing optimal solution...');
      addLog('1/4 Synthesizing optimal solution');

      let starterCode = '';
      let activeFileName: string | undefined = problemContext.activeFileName;
      let activeFilePath: string | undefined = problemContext.activeFileName;
      try {
        const editorRes = await ExtensionMessagingService.getEditorCode();
        if (editorRes?.data?.code) {
          starterCode = editorRes.data.code;
          setOriginalCode(editorRes.data.code);
        }
        if (editorRes?.data?.activeTab) {
          activeFileName = editorRes.data.activeTab;
        }
        if (editorRes?.data?.activeFilePath || editorRes?.data?.activeTab) {
          activeFilePath = editorRes.data.activeFilePath || editorRes.data.activeTab || activeFileName;
        }
      } catch {}
      setActiveTargetFile(activeFilePath || activeFileName || null);

      if (isCancelledRef.current) return;

      const lang = normalizeLanguage(selectedLanguage);

      let workspaceFiles: Record<string, string> | null = null;
      try {
        const harvestRes = await ExtensionMessagingService.harvestWorkspace();
        if (harvestRes.success && harvestRes.data && Object.keys(harvestRes.data).length > 0) {
          const merged = mergeAnchorFileIntoWorkspace(
            harvestRes.data,
            activeFilePath || null,
            starterCode
          );
          if (Object.keys(merged).length >= 2) {
            workspaceFiles = merged;
          }
        }
      } catch {}

      let generatedCode = '';

      if (workspaceFiles && Object.keys(workspaceFiles).length >= 2) {
        addLog(`Multi-file orchestrator (${Object.keys(workspaceFiles).length} files)`);
        const result = await MultiFileProjectOrchestrator.executeProjectWorkflow(
          problemContext.problemTitle || 'Multi-File Task',
          problemContext.problemStatement || '',
          workspaceFiles,
          providerOverride,
          undefined,
          (step, total, currentFile, phase) => {
            if (isCancelledRef.current) {
              MultiFileProjectOrchestrator.abortCurrentTask();
              return;
            }
            if (phase === 'injecting') setCurrentStep('INSERTING');
            setStatusMessage(`[${step}/${total}] ${currentFile}: ${phase}...`);
            addLog(`${currentFile}: ${phase} (${step}/${total})`);
          },
          lang,
          currentProblemKey || undefined,
          problemContext.constraints || '',
          {
            inputFormat: problemContext.inputFormat,
            outputFormat: problemContext.outputFormat,
            examples: problemContext.sampleCases || [],
            testCasesContext: problemContext.testCasesContext,
            anchorFileName: activeFilePath || null,
          }
        );

        if (result.success && Object.keys(result.completedFiles).length > 0) {
          const editedFiles: Record<string, string> = {};
          for (const [fn, content] of Object.entries(result.completedFiles)) {
            if (fn && typeof content === 'string' && content.trim()) {
              editedFiles[fn] = content;
            }
          }
          const editedEntries = Object.entries(editedFiles);
          const firstEntry = editedEntries[0];
          generatedCode = firstEntry?.[1] || '';
          setMultiFileResults(editedEntries.length >= 2 ? editedFiles : null);
          setActiveCode(generatedCode);
          if (firstEntry?.[0]) {
            setActiveTargetFile(firstEntry[0]);
          }
          if (currentProblemKey) {
            await SolutionSessionService.saveSnapshot({
              problemKey: currentProblemKey,
              problemCode: problemContext.problemCode,
              problemTitle: problemContext.problemTitle,
              targetFilename: firstEntry?.[0] || activeFilePath || activeFileName || null,
              source: 'autopilot',
              solution: {
                success: true,
                problem_summary: problemContext.problemTitle || 'Multi-File Task',
                approach: { name: 'Multi-File Orchestration', explanation: result.summary, steps: [] },
                algorithm: 'Multi-File EPC-PFS',
                data_structures: [],
                code: generatedCode,
                language: lang,
                complexity: {
                  time: { notation: 'Optimal', explanation: '' },
                  space: { notation: 'Optimal', explanation: '' },
                },
                edge_cases: [],
                sample_case_analysis: [],
                warnings: [],
                provider: providerOverride || 'managed',
                model: 'default',
              },
              completedFiles: editedFiles,
              timestamp: Date.now(),
            });
          }
          addLog(`Completed ${editedEntries.length} editable project file(s)`);
          setCurrentStep('VERIFIED');
          setStatusMessage('All project files updated in workspace. Review and run tests.');
          setIsAutonomousRunning(false);
          return;
        }
        if (result.error !== 'NO_ACTIONABLE_MULTIFILE_TARGETS') {
          throw new Error(result.error || 'Multi-file orchestration failed.');
        }
        addLog('No multi-file targets detected; using single-file solve');
      }

      {
        const solution = await SolutionService.generate(
          {
            title: problemContext.problemTitle || problemContext.problemCode || 'CodeChef Problem',
            problem_statement: problemContext.problemStatement || 'Solve optimally.',
            input_format: problemContext.inputFormat,
            output_format: problemContext.outputFormat,
            constraints: problemContext.constraints || '',
            examples: problemContext.sampleCases || [],
            selected_language: lang,
            target_filename: activeFilePath || activeFileName,
            language_dialect: problemContext.languageDialect,
            starter_code: starterCode || undefined,
            platform: 'codechef',
            problem_url: problemContext.url,
            test_cases_context: problemContext.testCasesContext,
          },
          providerOverride
        );
        generatedCode = solution.code;
        if (currentProblemKey && generatedCode) {
          await SolutionSessionService.saveSnapshot({
            problemKey: currentProblemKey,
            problemCode: problemContext.problemCode,
            problemTitle: problemContext.problemTitle,
            targetFilename: activeFileName || null,
            source: 'autopilot',
            solution,
            timestamp: Date.now(),
          });
        }
      }

      if (isCancelledRef.current) return;

      setActiveCode(generatedCode);
      addLog('Solution synthesized');

      setCurrentStep('INSERTING');
      setStatusMessage('Inserting code safely into editor (Ctrl+Z preserved)...');
      addLog('2/4 Inserting code into editor');

      const insertRes = await ExtensionMessagingService.insertCode({
        code: generatedCode,
        mode: 'replace',
        targetFile: activeFileName,
      });

      if (!insertRes || !insertRes.success) {
        throw new Error('Failed to insert solution into CodeChef editor');
      }

      addLog('Code inserted cleanly');
      if (isCancelledRef.current) return;

      await executeRunAndFixLoop(generatedCode, 0, starterCode, activeFileName);
    } catch (err) {
      if (isCancelledRef.current) return;
      setCurrentStep('IDLE');
      setIsAutonomousRunning(false);
      setHasError(true);
      const msg = err instanceof Error ? err.message : 'Workflow error';
      setStatusMessage(msg);
      addLog(`Error: ${msg}`);
      onNotify(`Assistant error: ${msg}`, true);
    }
  };

  const executeRunAndFixLoop = async (
    currentSolutionCode: string,
    currentAttempt: number,
    originalStarter?: string,
    targetFilename?: string
  ) => {
    if (isCancelledRef.current) return;

    setCurrentStep('RUNNING');
    setStatusMessage('Running sample tests on CodeChef...');
    addLog(`3/4 Running sample tests (Pass ${currentAttempt + 1})`);

    const runTriggered = await ExtensionMessagingService.triggerRun();
    if (!runTriggered || !runTriggered.success) {
      addLog('Run trigger unavailable — review code manually');
      setCurrentStep('VERIFIED');
      setIsAutonomousRunning(false);
      setStatusMessage('Code inserted cleanly. Review output and submit when ready.');
      return;
    }

    let rawStatus: string | undefined;
    let failureDetail = '';
    let actualOutput: string | undefined;
    let expectedOutput: string | undefined;
    const maxPolls = 20;
    for (let poll = 0; poll < maxPolls; poll++) {
      await new Promise((r) => setTimeout(r, 1000));
      if (isCancelledRef.current) return;

      const testStatus = await ExtensionMessagingService.getRunStatus();
      rawStatus = testStatus?.data?.status;
      failureDetail = testStatus?.data?.rawError || testStatus?.data?.details || '';
      actualOutput = testStatus?.data?.actualOutput;
      expectedOutput = testStatus?.data?.expectedOutput;

      if (rawStatus === 'SUCCESS' || rawStatus === 'PASSED') break;
      if (rawStatus === 'ERROR' && poll >= 1) break;
    }

    const passed = rawStatus === 'SUCCESS' || rawStatus === 'PASSED';
    const isConfirmedError = rawStatus === 'ERROR';
    const shouldTryFix = isConfirmedError && currentAttempt < 2;

    if (shouldTryFix) {
      setCurrentStep('FIXING');
      setFixAttempts(currentAttempt + 1);
      setStatusMessage(`Diagnosing failure & patching (Attempt ${currentAttempt + 1}/2)...`);
      addLog(`Auto-fixing: ${failureDetail.slice(0, 48) || 'test failure'}`);

      try {
        const normalizedLang = normalizeLanguage(selectedLanguage);
        const fixRes = await FastACApiClient.request<{ fixed_code: string; explanation?: string }>(
          '/api/solution/fix',
          {
            method: 'POST',
            body: JSON.stringify({
              problem: {
                title: problemContext?.problemTitle || 'Auto-Pilot Problem',
                problem_statement: problemContext?.problemStatement || 'Fix failing solution.',
                input_format: problemContext?.inputFormat,
                output_format: problemContext?.outputFormat,
                constraints: problemContext?.constraints,
                examples: problemContext?.sampleCases || [],
                starter_code: originalStarter || currentSolutionCode,
                selected_language: normalizedLang,
                target_filename: targetFilename,
                language_dialect: problemContext?.languageDialect,
                problem_url: problemContext?.url,
                test_cases_context: problemContext?.testCasesContext,
              },
              selected_language: normalizedLang,
              current_code: currentSolutionCode,
              error_message: failureDetail || 'Compilation or test failure',
              actual_output: actualOutput,
              expected_output: expectedOutput,
            }),
          },
          1,
          providerOverride,
          'FIX'
        );

        if (fixRes?.fixed_code) {
          addLog('Patch generated — re-applying to editor');
          await ExtensionMessagingService.insertCode({
            code: fixRes.fixed_code,
            mode: 'replace',
            targetFile: targetFilename,
          });
          setActiveCode(fixRes.fixed_code);
          if (currentProblemKey && problemContext) {
            await SolutionSessionService.saveSnapshot({
              problemKey: currentProblemKey,
              problemCode: problemContext.problemCode,
              problemTitle: problemContext.problemTitle,
              targetFilename: targetFilename || null,
              source: 'autopilot',
              solution: {
                success: true,
                problem_summary: problemContext.problemTitle || 'Auto-Fixed Solution',
                approach: {
                  name: 'Auto-Fixed Solution',
                  explanation: fixRes.explanation || 'Patched after sample test verification.',
                  steps: [],
                },
                algorithm: 'Diagnosed & Patched Solution',
                data_structures: [],
                code: fixRes.fixed_code,
                language: normalizedLang,
                complexity: {
                  time: { notation: 'Optimal', explanation: '' },
                  space: { notation: 'Optimal', explanation: '' },
                },
                edge_cases: [],
                sample_case_analysis: [],
                warnings: [],
                provider: providerOverride || 'managed',
                model: 'default',
              },
              timestamp: Date.now(),
            });
          }
          await executeRunAndFixLoop(
            fixRes.fixed_code,
            currentAttempt + 1,
            originalStarter,
            targetFilename
          );
          return;
        }
      } catch (fixErr) {
        addLog(`Fix attempt failed: ${fixErr instanceof Error ? fixErr.message : 'Unknown'}`);
      }
    }

    if (isCancelledRef.current) return;

    setCurrentStep('VERIFIED');
    setIsAutonomousRunning(false);
    if (passed) {
      setHasError(false);
      setStatusMessage('Sample tests passed. Code verified and ready to submit.');
      addLog('4/4 Verified — ready for submission');
      onNotify('Sample tests passed! Ready to submit');
    } else if (isConfirmedError) {
      setHasError(true);
      setStatusMessage('Run reported an error after auto-fix retries. Review output before submitting.');
      addLog(`4/4 Error detected (${failureDetail.slice(0, 50) || 'check output'})`);
    } else {
      setStatusMessage('Code inserted and Run triggered. Verify output on page before submitting.');
      addLog('4/4 Code inserted — verify output on page');
    }
  };

  const handleUserAuthorizedSubmit = async () => {
    setIsSubmitting(true);
    try {
      const submitRes = await ExtensionMessagingService.triggerSubmit();
      if (submitRes && submitRes.success) {
        addLog('Official submission triggered on CodeChef');
        onNotify('Official submission triggered');
        setCurrentStep('COMPLETED');
      } else {
        addLog('Submission ready on CodeChef');
        onNotify('Submission initiated on page');
      }
    } catch {
      onNotify('Submit action sent to page');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRestoreOriginal = async () => {
    if (!originalCode) return;
    try {
      await ExtensionMessagingService.insertCode({
        code: originalCode,
        mode: 'replace',
      });
      onNotify('Restored original code');
    } catch {
      onNotify('Restore failed — use Ctrl+Z in editor', true);
    }
  };

  const isMultiDownload = Boolean(multiFileResults && Object.keys(multiFileResults).length >= 2);
  const hasDownloadableResult = Boolean(
    (multiFileResults && Object.keys(multiFileResults).length > 0) || activeCode.trim().length > 0
  );

  const handleDownloadSolution = () => {
    try {
      const entries = multiFileResults
        ? Object.entries(multiFileResults)
            .filter(([fn, content]) => fn && fn.toLowerCase() !== 'main' && typeof content === 'string')
            .map(([filename, content]) => ({ filename, content }))
        : undefined;

      const res = downloadSolution({
        code: activeCode,
        files: entries,
        language: selectedLanguage,
        targetFilename: activeTargetFile || problemContext?.activeFileName,
        problemName: problemContext?.problemCode || problemContext?.problemTitle,
        forceZip: isMultiDownload,
      });
      onNotify(
        res.mode === 'zip'
          ? `Downloaded ${res.filename} (${res.fileCount} files)`
          : `Downloaded ${res.filename}`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Download failed', true);
    }
  };

  const stageOrder: AutoPilotStep[] = ['SOLVING', 'INSERTING', 'RUNNING', 'VERIFIED', 'COMPLETED'];
  const currentIdx = stageOrder.indexOf(currentStep === 'FIXING' ? 'RUNNING' : currentStep);

  if (!hasAutopilot) {
    const portalUrl = AuthService.getWebPortalUrl();
    return (
      <div className="fa-card flex flex-col gap-3 p-4 text-xs font-sans">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-[10px] bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-semibold text-slate-100 text-[13px] leading-tight">
              AutoPilot Pass Required
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              1-Click Autonomous Solve, Multi-File EPC-PFS &amp; Auto-Fix require AutoPilot Pass (₹61/week).
            </p>
          </div>
        </div>
        <button
          onClick={() => chrome.tabs?.create?.({ url: `${portalUrl}/pricing` })}
          className="fa-btn-primary w-full py-2 px-3 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Zap className="w-3.5 h-3.5" />
          <span>Unlock AutoPilot Pass</span>
        </button>
      </div>
    );
  }

  return (
    <div className="fa-card flex flex-col gap-3 p-3 text-xs font-sans">
      {/* Header */}
      <div className="flex items-center justify-between pb-2 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-[9px] bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
            <Zap className="w-3.5 h-3.5 fill-current" />
          </div>
          <div>
            <h3 className="font-semibold text-slate-100 text-[12.5px] leading-tight">
              Practice Assistant
            </h3>
            <p className="text-[10.5px] text-slate-400">Guided solve, test & review</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-[10.5px] text-slate-400 tabular-nums">
          {isAutonomousRunning && (
            <span className="font-mono text-indigo-300">{(elapsedMs / 1000).toFixed(1)}s</span>
          )}
          {fixAttempts > 0 && <span>{fixAttempts} fix •</span>}
          {activeCode && <span>{activeCode.split('\n').length}L •</span>}
          <span
            className={`font-medium ${
              currentStep === 'VERIFIED' || currentStep === 'COMPLETED'
                ? 'text-emerald-400'
                : currentStep === 'FIXING'
                ? 'text-amber-400'
                : isAutonomousRunning
                ? 'text-indigo-400'
                : 'text-slate-400'
            }`}
          >
            {currentStep === 'IDLE'
              ? 'Ready'
              : currentStep === 'SOLVING'
              ? 'Solving'
              : currentStep === 'INSERTING'
              ? 'Inserting'
              : currentStep === 'RUNNING'
              ? 'Testing'
              : currentStep === 'FIXING'
              ? 'Fixing'
              : currentStep === 'COMPLETED'
              ? 'Submitted'
              : 'Verified'}
          </span>
        </div>
      </div>

      {/* Apple 4-Stage Pipeline Stepper */}
      <div className="grid grid-cols-4 gap-1.5">
        {PIPELINE_STAGES.map((stage, idx) => {
          const isComplete = currentIdx > idx || currentStep === 'VERIFIED' || currentStep === 'COMPLETED';
          const isActive = currentIdx === idx && isAutonomousRunning;
          const isFixingStage = stage.id === 'RUNNING' && currentStep === 'FIXING';

          return (
            <div
              key={stage.id}
              className={`px-2 py-1.5 rounded-lg border text-center transition-all text-[10.5px] font-medium flex items-center justify-center gap-1 ${
                isFixingStage
                  ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                  : isComplete
                  ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300'
                  : isActive
                  ? 'bg-indigo-500/15 border-indigo-500/35 text-indigo-300'
                  : 'fa-well text-slate-400'
              }`}
            >
              {isComplete ? (
                <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
              ) : isActive || isFixingStage ? (
                <RefreshCw className="w-2.5 h-2.5 animate-spin shrink-0" />
              ) : (
                <span className="text-[9.5px] opacity-60 tabular-nums">{idx + 1}.</span>
              )}
              <span>{isFixingStage ? 'Fixing' : stage.label}</span>
            </div>
          );
        })}
      </div>

      {/* Primary Action */}
      <div className="flex flex-col gap-2">
        {!isAutonomousRunning ? (
          currentStep === 'VERIFIED' ? (
            <div className="flex flex-col gap-1.5">
              <button
                onClick={handleUserAuthorizedSubmit}
                disabled={isSubmitting}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-[11px] font-semibold text-xs text-white bg-emerald-600 hover:bg-emerald-500 active:scale-[0.985] transition-all cursor-pointer shadow-sm"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{isSubmitting ? 'Submitting...' : 'Review & submit on CodeChef'}</span>
              </button>
              <button
                onClick={handleStartAutonomousLoop}
                className="fa-btn-secondary w-full py-1.5 px-3 text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Run assistant again</span>
              </button>
            </div>
          ) : (
            <button
              onClick={handleStartAutonomousLoop}
              disabled={!problemContext}
              className="fa-btn-primary w-full flex items-center justify-center gap-2 py-2.5 px-3 font-semibold text-xs disabled:opacity-45 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Start assistant ({selectedLanguage})</span>
            </button>
          )
        ) : (
          <button
            onClick={handleStop}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-[11px] font-semibold text-xs text-white bg-rose-600 hover:bg-rose-500 active:scale-[0.985] transition-all cursor-pointer shadow-sm"
          >
            <Square className="w-3 h-3 fill-current" />
            <span>Pause assistant</span>
          </button>
        )}

        {hasDownloadableResult && !isAutonomousRunning && (
          <div className="flex items-center gap-1.5 w-full">
            <button
              type="button"
              onClick={handleDownloadSolution}
              className="fa-btn-secondary flex-1 py-1.5 px-3 text-[11px] font-medium flex items-center justify-center gap-1.5 text-indigo-300 border border-indigo-500/25 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-indigo-400" />
              <span>
                {isMultiDownload
                  ? `Download Solution ZIP (${Object.keys(multiFileResults || {}).length} files)`
                  : `Download ${activeTargetFile || 'Solution File'}`}
              </span>
            </button>
            <button
              type="button"
              onClick={handleClearResult}
              className="fa-btn-secondary p-1.5 text-slate-400 hover:text-rose-400 border border-slate-700/60 hover:border-rose-500/30 cursor-pointer"
              title="Clear saved assistant solution"
              aria-label="Clear saved assistant solution"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Safety & Restore Row */}
        <div className="flex items-center justify-between px-0.5 text-[10.5px] text-slate-400 pt-0.5">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Ctrl+Z undo preserved</span>
          </div>

          {originalCode && (
            <button
              onClick={handleRestoreOriginal}
              className="text-slate-300 hover:text-slate-100 flex items-center gap-1 cursor-pointer transition-colors"
              title="Restore code before assistant started"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Restore original</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Status Banner */}
      {statusMessage && (
        <div
          className={`p-2.5 rounded-xl border text-[11px] leading-relaxed flex items-center gap-2 animate-fade-in ${
            hasError
              ? 'bg-rose-500/10 border-rose-500/25 text-rose-300'
              : isAutonomousRunning
              ? 'bg-indigo-500/10 border-indigo-500/25 text-indigo-200'
              : currentStep === 'VERIFIED' || currentStep === 'COMPLETED'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
              : 'fa-well text-slate-300'
          }`}
        >
          {hasError ? (
            <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          ) : isAutonomousRunning ? (
            <RefreshCw className="w-3.5 h-3.5 text-indigo-400 animate-spin shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          )}
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Telemetry Log */}
      <div className="fa-well flex flex-col gap-1.5 p-2.5">
        <span className="text-[10.5px] font-medium text-slate-400 uppercase tracking-wider">
          Activity log
        </span>
        <div className="flex flex-col gap-1 font-mono text-[10.5px] text-slate-300 max-h-36 overflow-y-auto">
          {stepLog.length === 0 ? (
            <span className="text-slate-400 font-sans italic">
              Ready. Click Start assistant above to solve, insert, and test automatically.
            </span>
          ) : (
            stepLog.map((log, idx) => (
              <div key={idx} className="flex items-start gap-1.5 leading-snug">
                <span className="text-indigo-400 shrink-0">›</span>
                <span>{log}</span>
              </div>
            ))
          )}
          <div ref={logEndRef} />
        </div>
      </div>
    </div>
  );
};

export default SafeAutoPilot;
