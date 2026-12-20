import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Play,
  RefreshCw,
  FileText,
  Terminal,
  Square,
  FolderGit2,
  CheckCircle2,
  FileCode,
  Trash2,
  Download,
} from 'lucide-react';
import { ProblemContext } from '../types/problem';
import {
  ProblemRequestDTO,
  SolutionResponseDTO,
  OptimizationResponseDTO,
} from '../types/ai';
import { SolutionService } from '../services/api';
import { ProjectService } from '../services/project-service';
import { SolutionPreview } from './SolutionPreview';
import { AIOptimizeSolution } from './AIOptimizeSolution';
import { ExtensionMessagingService } from '../services/extension-messaging';
import { normalizeLanguage } from '../utils/language';
import { SUPPORTED_LANGUAGES } from './LanguageSelector';
import { usePersistentDraft } from '../hooks/usePersistentDraft';
import { useAuth } from '../context/AuthContext';
import { ClipboardManager } from '../clipboard/clipboard-manager';
import { StorageService } from '../services/storage';
import {
  buildMultiFileDownloadEntries,
  downloadSolution,
} from '../utils/solution-download';
import {
  buildCompactWorkspaceContext,
  filterSafeActionableSteps,
  isPureLintOrBundlerNoise,
  isToolingConfigFilename,
  mergeAnchorFileIntoWorkspace,
} from '../utils/workspace-context';
import {
  getProblemKey,
  LAST_SOLUTION_STORAGE_KEY,
  MULTIFILE_SESSION_STORAGE_KEY,
  PersistedSolutionSnapshot,
  SolutionSessionService,
} from '../services/solution-session';

interface AIActionsProps {
  problemContext: ProblemContext | null;
  selectedLanguage: string;
  onSelectLanguage?: (lang: string) => void;
  providerOverride?: string;
  onNotify: (message: string, isError?: boolean) => void;
  onOpenSettings?: () => void;
}

type AITab = 'generate' | 'optimize';

export const AIActions: React.FC<AIActionsProps> = ({
  problemContext,
  selectedLanguage,
  onSelectLanguage,
  providerOverride,
  onNotify,
  onOpenSettings,
}) => {
  const { user, subscription } = useAuth();
  const userRole = (user?.role || '').toUpperCase();
  const isPrivileged = userRole === 'ADMIN';
  const planId = (subscription?.plan_id || '').toUpperCase();
  const hasOneClick =
    isPrivileged ||
    planId === 'PLAN_CORE_PASS' ||
    planId === 'PLAN_AUTOPILOT_PASS' ||
    (subscription?.entitlements?.includes('one_click_insert') ?? false);

  const [activeTab, setActiveTab] = useState<AITab>('generate');

  // Loading & live phase feedback
  const [loadingGenerate, setLoadingGenerate] = useState(false);
  const [loadingPhase, setLoadingPhase] = useState<string>('Synthesizing optimal solution');
  const [loadingOptimize, setLoadingOptimize] = useState(false);

  // Errors
  const [errorGenerate, setErrorGenerate] = useState<string | null>(null);
  const [errorOptimize, setErrorOptimize] = useState<string | null>(null);

  // Cancellation controllers
  const generateAbortRef = useRef<AbortController | null>(null);
  const optimizeAbortRef = useRef<AbortController | null>(null);

  const handleStopGenerate = () => {
    if (generateAbortRef.current) {
      generateAbortRef.current.abort();
      generateAbortRef.current = null;
    }
    setLoadingGenerate(false);
    onNotify('Generation stopped', false);
  };

  const handleStopOptimize = () => {
    if (optimizeAbortRef.current) {
      optimizeAbortRef.current.abort();
      optimizeAbortRef.current = null;
    }
    setLoadingOptimize(false);
    onNotify('Optimization stopped', false);
  };

  // Results
  const [solutionResult, setSolutionResult] = useState<SolutionResponseDTO | null>(null);
  const [activeSolutionFilename, setActiveSolutionFilename] = useState<string | null>(null);
  const [optimizationResult, setOptimizationResult] = useState<OptimizationResponseDTO | null>(null);

  // Persistent drafts
  const [studentCode, setStudentCode, clearStudentCode] = usePersistentDraft('student_code_opt', '');
  const [manualStatement, setManualStatement, clearManualStatement] = usePersistentDraft(
    'manual_problem_stmt',
    ''
  );
  const [showManualInput, setShowManualInput] = useState<boolean>(false);

  // Multi-File Project Architecture Session State
  const [multiFileSession, setMultiFileSession] = useState<any>(null);
  const [regeneratingFile, setRegeneratingFile] = useState<string | null>(null);

  const currentProblemKey = getProblemKey(problemContext);
  const prevProblemKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const loadSession = () => {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get([MULTIFILE_SESSION_STORAGE_KEY], (st) => {
          setMultiFileSession(st?.[MULTIFILE_SESSION_STORAGE_KEY] || null);
        });
      }
    };
    loadSession();

    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return;
    const storageListener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
      if (areaName !== 'local') return;
      if (changes[MULTIFILE_SESSION_STORAGE_KEY]) {
        setMultiFileSession(changes[MULTIFILE_SESSION_STORAGE_KEY].newValue || null);
      }
    };
    chrome.storage.onChanged.addListener(storageListener);
    return () => {
      chrome.storage.onChanged.removeListener(storageListener);
    };
  }, []);

  // Reactive state reset + cross-context snapshot hydration on problem change
  useEffect(() => {
    if (
      prevProblemKeyRef.current !== null &&
      currentProblemKey !== prevProblemKeyRef.current
    ) {
      if (generateAbortRef.current) {
        generateAbortRef.current.abort();
        generateAbortRef.current = null;
      }
      if (optimizeAbortRef.current) {
        optimizeAbortRef.current.abort();
        optimizeAbortRef.current = null;
      }
      setLoadingGenerate(false);
      setLoadingOptimize(false);
      setSolutionResult(null);
      setActiveSolutionFilename(null);
      setOptimizationResult(null);
      setErrorGenerate(null);
      setErrorOptimize(null);
      clearStudentCode();
      clearManualStatement();
      setShowManualInput(false);
    }
    prevProblemKeyRef.current = currentProblemKey;

    if (!currentProblemKey) return;

    SolutionSessionService.loadSnapshotForProblem(problemContext).then((snap) => {
      if (snap && snap.problemKey === currentProblemKey && snap.solution?.code) {
        setSolutionResult(snap.solution);
        setActiveSolutionFilename(snap.targetFilename || problemContext?.activeFileName || null);
        setErrorGenerate(null);
      }
    });

    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return;
    const snapListener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
      if (areaName !== 'local' || !changes[LAST_SOLUTION_STORAGE_KEY]) return;
      const snap = changes[LAST_SOLUTION_STORAGE_KEY].newValue as PersistedSolutionSnapshot | undefined;
      if (!snap) {
        setSolutionResult(null);
        setActiveSolutionFilename(null);
        return;
      }
      if (snap.problemKey === currentProblemKey && snap.solution?.code) {
        setSolutionResult(snap.solution);
        setActiveSolutionFilename(snap.targetFilename || problemContext?.activeFileName || null);
        setErrorGenerate(null);
      }
    };
    chrome.storage.onChanged.addListener(snapListener);
    return () => {
      chrome.storage.onChanged.removeListener(snapListener);
    };
  }, [currentProblemKey, problemContext, clearStudentCode, clearManualStatement]);

  // Reactive Memory Context Eviction when problem changes
  useEffect(() => {
    const currentTitle = (problemContext?.problemTitle || problemContext?.problemCode || '').trim();
    const mismatchByKey =
      Boolean(multiFileSession?.problem_key && currentProblemKey && multiFileSession.problem_key !== currentProblemKey);
    const mismatchByTitle =
      Boolean(multiFileSession && currentTitle && multiFileSession.problem_title && multiFileSession.problem_title.trim() !== currentTitle);
    if (mismatchByKey || mismatchByTitle) {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.remove([MULTIFILE_SESSION_STORAGE_KEY], () => {
          setMultiFileSession(null);
        });
        ProjectService.clearEphemeralContext();
      }
    }
  }, [currentProblemKey, problemContext?.problemTitle, problemContext?.problemCode, multiFileSession]);

  const handleClearSession = async () => {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.remove(['fastac_multifile_session_v1'], () => {
        setMultiFileSession(null);
      });
      ProjectService.clearEphemeralContext();
    } else {
      setMultiFileSession(null);
    }
    setSolutionResult(null);
    setActiveSolutionFilename(null);
    setErrorGenerate(null);
    await SolutionSessionService.clearSnapshot();
    onNotify('Cleared project session and solution preview', false);
  };

  const handleClearSolution = async () => {
    setSolutionResult(null);
    setActiveSolutionFilename(null);
    setErrorGenerate(null);
    await SolutionSessionService.clearSnapshot();
    onNotify('Cleared solution preview', false);
  };

  const multiFileDownloadEntries = useMemo(
    () => buildMultiFileDownloadEntries(multiFileSession, solutionResult?.workspace_files),
    [multiFileSession, solutionResult?.workspace_files]
  );

  const isMultiFileProblem = Boolean(
    (Array.isArray(multiFileSession?.files) && multiFileSession.files.length >= 2) ||
      (Array.isArray(solutionResult?.workspace_files) && solutionResult.workspace_files.length >= 2)
  );

  const completedMultiCount = Array.isArray(multiFileSession?.files)
    ? multiFileSession.files.filter((f: any) => Boolean(f?.code && String(f.code).trim())).length
    : 0;

  const handleDownloadMultiFileZip = () => {
    if (multiFileDownloadEntries.length === 0) {
      onNotify('Generate at least one file before downloading', true);
      return;
    }
    try {
      const result = downloadSolution({
        files: multiFileDownloadEntries,
        language: multiFileSession?.selected_language || selectedLanguage,
        problemName:
          multiFileSession?.problem_title ||
          problemContext?.problemCode ||
          problemContext?.problemTitle ||
          'fastac-project',
      });
      onNotify(
        result.mode === 'zip'
          ? `Downloaded ${result.filename} (${result.fileCount} edited files)`
          : `Downloaded ${result.filename}`
      );
    } catch (err: any) {
      onNotify(err?.message || 'Failed to download solution', true);
    }
  };

  const lookupFileContent = (
    fileMap: Record<string, string> | undefined,
    targetFilename: string
  ): string => {
    if (!fileMap || !targetFilename) return '';
    if (fileMap[targetFilename]) return fileMap[targetFilename];

    const targetClean = targetFilename.toLowerCase().replace(/^[\\\/]+/, '');
    const targetBase = targetClean.split('/').pop()?.split('\\').pop() || targetClean;

    for (const [key, content] of Object.entries(fileMap)) {
      const keyClean = key.toLowerCase().replace(/^[\\\/]+/, '');
      const keyBase = keyClean.split('/').pop()?.split('\\').pop() || keyClean;
      if (
        keyBase === targetBase ||
        keyClean.endsWith('/' + targetBase) ||
        keyClean.endsWith('\\' + targetBase)
      ) {
        return content;
      }
    }
    return '';
  };

  const handleSyncFileToEditor = async (filename: string, code: string) => {
    const baseName = filename.split('/').pop() || filename;
    const targetFileObj = multiFileSession?.files?.find((f: any) => f.filename === filename);

    setActiveSolutionFilename(filename);
    setSolutionResult({
      success: true,
      problem_summary: `Multi-File Architecture: ${baseName}`,
      approach: {
        name: `${targetFileObj?.role || 'Component'} Implementation`,
        explanation: `Solved ${baseName} (${targetFileObj?.role || 'Component'}) matching all project requirements and shared schemas.`,
        steps: ['Analyzed shared schema', 'Implemented component logic', 'Preserved interface contracts'],
      },
      algorithm: 'Architectural Component Implementation',
      data_structures: ['Entities', 'Services', 'State'],
      code,
      language: selectedLanguage,
      complexity: {
        time: { notation: 'O(1)', explanation: 'Lifecycle operations run in standard time' },
        space: { notation: 'O(N)', explanation: 'Entities scale linearly with data' },
      },
      edge_cases: [],
      sample_case_analysis: [],
      warnings: [],
      provider: providerOverride || 'gemini',
      model: 'gemini-3.8-flash',
    });

    try {
      if (hasOneClick) {
        await ExtensionMessagingService.switchTab(filename);
        await new Promise((r) => setTimeout(r, 150));

        const res = await ExtensionMessagingService.insertCode({
          code,
          mode: 'replace',
          targetFile: filename,
        });
        if (res?.success) {
          onNotify(`Replaced ${baseName} in editor`, false);
        } else {
          await ClipboardManager.copyCode(code);
          onNotify(`Copied ${baseName} to clipboard (Ctrl+V)`, false);
        }
      } else {
        await ClipboardManager.copyCode(code);
        onNotify(`Copied ${baseName} to clipboard (Ctrl+V)`, false);
      }
    } catch {
      await ClipboardManager.copyCode(code);
      onNotify(`Copied ${baseName} to clipboard (Ctrl+V)`, false);
    }
  };

  const handleRegenerateFile = async (filename: string) => {
    if (!multiFileSession) return;
    setRegeneratingFile(filename);
    const baseName = filename.split('/').pop() || filename;
    onNotify(`Regenerating ${baseName}...`, false);

    try {
      const rawContextMap: Record<string, string> = {};
      const completedSet = new Set<string>();
      if (multiFileSession.initial_files && typeof multiFileSession.initial_files === 'object') {
        for (const [k, v] of Object.entries(multiFileSession.initial_files)) {
          if (typeof v === 'string' && v.trim() && k !== filename) {
            rawContextMap[k] = v;
          }
        }
      }
      if (Array.isArray(multiFileSession.files)) {
        for (const f of multiFileSession.files) {
          if (f.code && f.filename !== filename) {
            rawContextMap[f.filename] = f.code;
            if (f.status === 'completed') completedSet.add(f.filename);
          }
        }
      }
      const completedFilesContext = buildCompactWorkspaceContext(rawContextMap, {
        excludeFilename: filename,
        completedKeys: completedSet,
      });

      const settings = await StorageService.getSettings();
      const isManaged = settings.aiMode === 'managed';
      const activeProvider = isManaged
        ? undefined
        : providerOverride || settings.activeProvider || 'openrouter';
      const activeModel = isManaged ? undefined : settings.selectedModel || 'openrouter/free';
      const apiKey =
        settings.aiMode === 'byok' && activeProvider
          ? settings.byokVault?.[activeProvider.toLowerCase()] || undefined
          : undefined;

      const targetFileObj = multiFileSession.files?.find((f: any) => f.filename === filename);
      const initialCode =
        targetFileObj?.initial_code ||
        lookupFileContent(multiFileSession.initial_files, filename) ||
        '';

      const reqPayload = {
        project_id: multiFileSession.project_id || 'manual_session',
        filename,
        file_content: initialCode,
        problem_title: multiFileSession.problem_title || problemContext?.problemTitle || 'Task',
        problem_statement:
          multiFileSession.problem_statement || problemContext?.problemStatement || '',
        selected_language: multiFileSession.selected_language || selectedLanguage || 'java',
        constraints: problemContext?.constraints || '',
        input_format: problemContext?.inputFormat,
        output_format: problemContext?.outputFormat,
        examples: problemContext?.sampleCases || [],
        test_cases_context: problemContext?.testCasesContext,
        completed_files_context: completedFilesContext,
      };

      const res: any = await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          {
            type: 'SECURE_FORWARD_API',
            endpoint: '/api/projects/ephemeral/complete-file',
            payload: reqPayload,
            baseUrl: settings.backendUrl,
            provider: activeProvider,
            model: activeModel,
            apiKey,
          },
          (response) => {
            if (chrome.runtime.lastError) {
              resolve({ success: false, error: chrome.runtime.lastError.message });
            } else {
              resolve(response);
            }
          }
        );
      });

      if (res?.success && res.data?.code) {
        const newCode = res.data.code;
        const updated = { ...multiFileSession };
        if (Array.isArray(updated.files)) {
          const target = updated.files.find((f: any) => f.filename === filename);
          if (target) {
            target.code = newCode;
            target.status = 'completed';
          }
        }
        chrome.storage.local.set({ fastac_multifile_session_v1: updated });
        setMultiFileSession(updated);

        setActiveSolutionFilename(filename);
        setSolutionResult({
          success: true,
          problem_summary: `Multi-File Architecture: ${baseName}`,
          approach: {
            name: `${targetFileObj?.role || 'Component'} Implementation`,
            explanation: `Regenerated ${baseName} using shared project architectural context.`,
            steps: ['Analyzed shared schema', 'Regenerated component logic', 'Preserved contracts'],
          },
          algorithm: 'Architectural Component Implementation',
          data_structures: ['Entities', 'Services', 'State'],
          code: newCode,
          language: selectedLanguage,
          complexity: {
            time: { notation: 'O(1)', explanation: 'Standard component lifecycle' },
            space: { notation: 'O(N)', explanation: 'Data structures scale linearly' },
          },
          edge_cases: [],
          sample_case_analysis: [],
          warnings: [],
          provider: activeProvider || 'managed',
          model: activeModel || 'default',
        });

        if (hasOneClick) {
          await ExtensionMessagingService.insertCode({
            code: newCode,
            mode: 'replace',
            targetFile: filename,
          });
          onNotify(`${baseName} regenerated & synced to editor`, false);
        } else {
          await ClipboardManager.copyCode(newCode);
          onNotify(`${baseName} regenerated & copied to clipboard`, false);
        }
      } else {
        throw new Error(res?.error || 'Failed to regenerate code');
      }
    } catch (err: any) {
      onNotify(`Regeneration failed: ${err.message}`, true);
    } finally {
      setRegeneratingFile(null);
    }
  };

  const buildProblemRequest = (starterCode?: string): ProblemRequestDTO => {
    const rawStatement =
      manualStatement.trim() ||
      problemContext?.problemStatement ||
      (problemContext?.problemTitle
        ? `Solve competitive programming problem: ${problemContext.problemTitle}`
        : 'Solve the current coding practice problem optimally.');

    return {
      title: problemContext?.problemTitle || problemContext?.problemCode || 'CodeChef Problem',
      problem_statement: rawStatement,
      input_format: problemContext?.inputFormat,
      output_format: problemContext?.outputFormat,
      constraints: problemContext?.constraints,
      examples: problemContext?.sampleCases || [],
      selected_language: normalizeLanguage(selectedLanguage),
      target_filename: problemContext?.activeFileName,
      language_dialect: problemContext?.languageDialect,
      starter_code: starterCode,
      platform: problemContext?.platform?.toLowerCase() || 'codechef',
      problem_url: problemContext?.url,
    };
  };

  const handleGenerate = async () => {
    if (loadingGenerate) return;
    const abortCtrl = new AbortController();
    generateAbortRef.current = abortCtrl;
    setLoadingGenerate(true);
    setLoadingPhase('Reading active editor context');
    setErrorGenerate(null);
    setActiveTab('generate');

    try {
      let starterCode: string | undefined = undefined;
      let activeFileName: string | null = null;
      let activeFilePath: string | null = null;
      try {
        const editorRes = await ExtensionMessagingService.getEditorCode();
        if (editorRes && editorRes.success && editorRes.data) {
          starterCode = editorRes.data.code;
          activeFileName = editorRes.data.activeTab || null;
          activeFilePath = editorRes.data.activeFilePath || editorRes.data.activeTab || null;
        }
      } catch {}

      if (abortCtrl.signal.aborted) return;
      setLoadingPhase('Inspecting project workspace');

      let workspaceFiles: Record<string, string> | undefined = undefined;
      try {
        const harvestRes = await ExtensionMessagingService.harvestWorkspace();
        if (harvestRes.success && harvestRes.data && Object.keys(harvestRes.data).length > 0) {
          const merged = mergeAnchorFileIntoWorkspace(
            harvestRes.data,
            activeFilePath || problemContext?.activeFileName || null,
            starterCode
          );
          if (Object.keys(merged).length >= 2) {
            workspaceFiles = merged;
          }
        }
      } catch {}

      if (abortCtrl.signal.aborted) return;

      const rawStatement =
        manualStatement.trim() ||
        problemContext?.problemStatement ||
        (problemContext?.problemTitle
          ? `Solve coding practice problem: ${problemContext.problemTitle}`
          : 'Solve the current coding practice problem optimally.');

      const statementWithContext = activeFileName
        ? `CURRENT OPEN FILE TO IMPLEMENT: ${activeFileName}\n\nInstructions: Implement ONLY ${activeFileName}. Do not replace with another class. Follow all shared project types and conventions.\n\n${rawStatement}`
        : rawStatement;

      const titleWithFile = activeFileName
        ? `${problemContext?.problemTitle || 'Task'} — ${activeFileName}`
        : problemContext?.problemTitle || problemContext?.problemCode || 'CodeChef Problem';

      let targetLang = selectedLanguage;
      const lowerTab = (activeFileName || '').toLowerCase();
      if (lowerTab.endsWith('.java') || /package\s+[a-zA-Z0-9_\.]+;|import\s+java\./.test(starterCode || '')) {
        targetLang = 'Java';
      } else if (
        lowerTab.endsWith('.cs') ||
        lowerTab.endsWith('.csproj') ||
        /\busing\s+System\b|\bnamespace\s+[A-Z][A-Za-z0-9_.]+\s*[;{]|\[ApiController\]|\bMicrosoft\.AspNetCore\b|\bWebApplication\.CreateBuilder\b/.test(
          starterCode || ''
        )
      ) {
        targetLang = 'C#';
      } else if (lowerTab.endsWith('.py')) {
        targetLang = 'Python3';
      } else if (lowerTab.endsWith('.tsx') || lowerTab.endsWith('.ts')) {
        targetLang = 'TypeScript';
      } else if (lowerTab.endsWith('.jsx') || lowerTab.endsWith('.js') || lowerTab.endsWith('.mjs') || lowerTab.endsWith('.cjs')) {
        targetLang = 'JavaScript';
      } else if (lowerTab.endsWith('.sql')) {
        targetLang = 'SQL';
      } else if (lowerTab.endsWith('.html') || lowerTab.endsWith('.htm')) {
        targetLang = 'HTML';
      } else if (lowerTab.endsWith('.css') || lowerTab.endsWith('.scss')) {
        targetLang = 'CSS';
      } else if (lowerTab.endsWith('.go')) {
        targetLang = 'Go';
      } else if (lowerTab.endsWith('.cpp') || lowerTab.endsWith('.cc') || lowerTab.endsWith('.cxx')) {
        targetLang = 'C++';
      } else if (lowerTab.endsWith('.c')) {
        targetLang = 'C';
      }
      if (onSelectLanguage && targetLang !== selectedLanguage) {
        onSelectLanguage(targetLang);
      }

      if (workspaceFiles && Object.keys(workspaceFiles).length >= 2) {
        const settings = await StorageService.getSettings();
        const baseUrl = settings.backendUrl;
        const isManaged = settings.aiMode === 'managed';
        const activeProvider = isManaged
          ? undefined
          : providerOverride || settings.activeProvider || 'openrouter';
        const activeModel = isManaged ? undefined : settings.selectedModel || 'openrouter/free';
        const apiKey =
          settings.aiMode === 'byok' && activeProvider
            ? settings.byokVault?.[activeProvider.toLowerCase()] || undefined
            : undefined;

        let session = multiFileSession;
        const currentTitle = (
          problemContext?.problemTitle ||
          problemContext?.problemCode ||
          'Task'
        ).trim();

        const sessionFileNames = new Set(
          [
            ...(session?.files || []).map((f: any) => f.filename || ''),
            ...Object.keys(session?.initial_files || {}),
          ].map((name) => name.split('/').pop()?.split('\\').pop()?.trim().toLowerCase())
        );

        const hasStaleToolingTarget = (session?.files || []).some(
          (f: any) =>
            isToolingConfigFilename(f.filename || '') ||
            isPureLintOrBundlerNoise(f.filename || '')
        );

        const hasNewHarvestedFiles =
          hasStaleToolingTarget ||
          Object.keys(workspaceFiles).some((wf) => {
            const base = wf.split('/').pop()?.split('\\').pop()?.trim().toLowerCase();
            return base && !sessionFileNames.has(base);
          });

        const shouldReArchitect =
          !session ||
          session.problem_title !== currentTitle ||
          !Array.isArray(session.files) ||
          session.files.length === 0 ||
          hasNewHarvestedFiles;

        if (shouldReArchitect) {
          setLoadingPhase(
            hasNewHarvestedFiles
              ? 'Updating project blueprint'
              : 'Architecting multi-file blueprint'
          );
          const blueprintRes: any = await new Promise((resolve) => {
            chrome.runtime.sendMessage(
              {
                type: 'SECURE_FORWARD_API',
                endpoint: '/api/projects/ephemeral/blueprint',
                payload: {
                  workspace_files: workspaceFiles,
                  problem_title: currentTitle,
                  problem_statement: rawStatement,
                  constraints: problemContext?.constraints || '',
                  input_format: problemContext?.inputFormat,
                  output_format: problemContext?.outputFormat,
                  examples: problemContext?.sampleCases || [],
                  test_cases_context: problemContext?.testCasesContext,
                  selected_language: normalizeLanguage(targetLang),
                },
                baseUrl,
                provider: activeProvider,
                model: activeModel,
                apiKey,
              },
              (r) => resolve(r)
            );
          });

          if (blueprintRes?.success && blueprintRes.data?.execution_plan) {
            const anchorCandidate =
              activeFilePath || activeFileName || problemContext?.activeFileName || null;
            const actionable = filterSafeActionableSteps(
              blueprintRes.data.execution_plan,
              workspaceFiles,
              rawStatement,
              anchorCandidate
            );

            if (actionable.length === 0) {
              session = null;
              chrome.storage.local.remove(MULTIFILE_SESSION_STORAGE_KEY);
              setMultiFileSession(null);
            } else {
              const previousCompleted = new Map<string, { code: string; status: string }>();
              if (session && Array.isArray(session.files)) {
                for (const pf of session.files) {
                  if (pf.code && pf.status === 'completed') {
                    const b = (pf.filename || '').split('/').pop()?.split('\\').pop()?.toLowerCase();
                    if (b) previousCompleted.set(b, { code: pf.code, status: pf.status });
                  }
                }
              }

              const preservedInitialFiles =
                session?.problem_title === currentTitle ? session?.initial_files || {} : {};

              session = {
                project_id: blueprintRes.data.project_id || 'proj_session',
                problem_key: currentProblemKey,
                problem_title: currentTitle,
                problem_statement: rawStatement,
                selected_language: normalizeLanguage(targetLang),
                total_files: actionable.length,
                status: 'in_progress',
                timestamp: Date.now(),
                initial_files: { ...preservedInitialFiles, ...workspaceFiles },
                files: actionable.map((s: any) => {
                  const b = (s.filename || '').split('/').pop()?.split('\\').pop()?.toLowerCase();
                  const prev = b ? previousCompleted.get(b) : null;
                  return {
                    filename: s.filename,
                    role: s.role,
                    action: s.action,
                    reason: s.reason,
                    status: prev ? prev.status : 'pending',
                    code: prev ? prev.code : '',
                  };
                }),
              };
              chrome.storage.local.set({ fastac_multifile_session_v1: session });
              setMultiFileSession(session);
            }
          }
        }

        let targetFile = '';
        if (session && Array.isArray(session.files)) {
          const firstPending = session.files.find((f: any) => f.status !== 'completed');
          if (firstPending) targetFile = firstPending.filename;
          if (!targetFile && activeFileName) {
            const activeLower = activeFileName.toLowerCase();
            const matched = session.files.find(
              (f: any) =>
                activeLower.includes(f.filename.toLowerCase()) ||
                f.filename.toLowerCase().includes(activeLower)
            );
            if (matched) targetFile = matched.filename;
          }
          if (!targetFile) targetFile = session.files[0]?.filename || '';
        }

        if (targetFile && session) {
          const baseName = targetFile.split('/').pop() || targetFile;
          setLoadingPhase(`Synthesizing ${baseName}`);

          const rawContextMap: Record<string, string> = {};
          const completedSet = new Set<string>();
          const initialPool = session.initial_files || workspaceFiles || {};
          for (const [k, v] of Object.entries(initialPool)) {
            if (typeof v === 'string' && v.trim() && k !== targetFile) {
              rawContextMap[k] = v;
            }
          }
          for (const f of session.files) {
            if (f.code && f.filename !== targetFile) {
              rawContextMap[f.filename] = f.code;
              if (f.status === 'completed') completedSet.add(f.filename);
            }
          }
          const completedFilesContext = buildCompactWorkspaceContext(rawContextMap, {
            excludeFilename: targetFile,
            completedKeys: completedSet,
          });

          const targetFileObj = session.files.find((f: any) => f.filename === targetFile);
          const initialCode =
            targetFileObj?.initial_code ||
            lookupFileContent(session.initial_files, targetFile) ||
            lookupFileContent(workspaceFiles, targetFile) ||
            (activeFileName && activeFileName.toLowerCase().includes(baseName.toLowerCase())
              ? starterCode || ''
              : '') ||
            '';

          const completeRes: any = await new Promise((resolve) => {
            chrome.runtime.sendMessage(
              {
                type: 'SECURE_FORWARD_API',
                endpoint: '/api/projects/ephemeral/complete-file',
                payload: {
                  project_id: session.project_id || 'proj_session',
                  filename: targetFile,
                  file_content: initialCode,
                  problem_title: currentTitle,
                  problem_statement: rawStatement,
                  constraints: problemContext?.constraints || '',
                  input_format: problemContext?.inputFormat,
                  output_format: problemContext?.outputFormat,
                  examples: problemContext?.sampleCases || [],
                  test_cases_context: problemContext?.testCasesContext,
                  selected_language: normalizeLanguage(targetLang),
                  completed_files_context: completedFilesContext,
                },
                baseUrl,
                provider: activeProvider,
                model: activeModel,
                apiKey,
              },
              (r) => resolve(r)
            );
          });

          if (completeRes?.success && completeRes.data?.code) {
            const newCode = completeRes.data.code;
            const updated = { ...session };
            if (Array.isArray(updated.files)) {
              const tgt = updated.files.find((f: any) => f.filename === targetFile);
              if (tgt) {
                tgt.code = newCode;
                tgt.status = 'completed';
              }
            }
            chrome.storage.local.set({ fastac_multifile_session_v1: updated });
            setMultiFileSession(updated);

            const multiStepSolution: SolutionResponseDTO = {
              success: true,
              problem_summary: `Multi-File Architecture: ${baseName}`,
              approach: {
                name: `${targetFileObj?.role || 'Component'} Implementation`,
                explanation: `Solved ${baseName} (${targetFileObj?.role || 'Component'}) matching all project requirements and shared schemas.`,
                steps: ['Analyzed shared schema', 'Implemented component logic', 'Preserved interface contracts'],
              },
              algorithm: 'Architectural Component Implementation',
              data_structures: ['Entities', 'Services', 'State'],
              code: newCode,
              language: targetLang,
              complexity: {
                time: { notation: 'O(1)', explanation: 'Lifecycle operations run in standard time' },
                space: { notation: 'O(N)', explanation: 'Entities scale linearly with data' },
              },
              edge_cases: [],
              sample_case_analysis: [],
              warnings: [],
              provider: activeProvider || 'managed',
              model: activeModel || 'default',
            };
            setActiveSolutionFilename(targetFile);
            setSolutionResult(multiStepSolution);
            if (currentProblemKey) {
              await SolutionSessionService.saveSnapshot({
                problemKey: currentProblemKey,
                problemCode: problemContext?.problemCode,
                problemTitle: problemContext?.problemTitle,
                targetFilename: targetFile,
                source: 'practice',
                solution: multiStepSolution,
                timestamp: Date.now(),
              });
            }

            if (hasOneClick) {
              setLoadingPhase(`Replacing ${baseName} in editor`);
              await ExtensionMessagingService.switchTab(targetFile);
              await new Promise((r) => setTimeout(r, 150));
              await ExtensionMessagingService.insertCode({
                code: newCode,
                mode: 'replace',
                targetFile,
              });
              onNotify(`Solved and replaced ${baseName} in editor`, false);
            } else {
              await ClipboardManager.copyCode(newCode);
              onNotify(`Solved ${baseName} and copied to clipboard`, false);
            }
            return;
          }
        }
      }

      setLoadingPhase(
        activeFileName ? `Synthesizing ${activeFileName}` : `Synthesizing ${targetLang} solution`
      );

      const req: ProblemRequestDTO = {
        title: titleWithFile,
        problem_statement: statementWithContext,
        input_format: problemContext?.inputFormat,
        output_format: problemContext?.outputFormat,
        constraints: problemContext?.constraints,
        examples: problemContext?.sampleCases || [],
        selected_language: normalizeLanguage(targetLang),
        target_filename:
          activeFilePath || activeFileName || problemContext?.activeFileName,
        language_dialect: problemContext?.languageDialect,
        starter_code: starterCode,
        workspace_files: workspaceFiles,
        platform: problemContext?.platform?.toLowerCase() || 'codechef',
        problem_url: problemContext?.url,
        test_cases_context: problemContext?.testCasesContext,
      };

      const res = await SolutionService.generate(req, providerOverride, abortCtrl.signal);
      if (abortCtrl.signal.aborted) return;
      const resolvedFile =
        activeFilePath || activeFileName || problemContext?.activeFileName || null;
      setActiveSolutionFilename(resolvedFile);
      setSolutionResult(res);
      if (currentProblemKey && res?.code) {
        await SolutionSessionService.saveSnapshot({
          problemKey: currentProblemKey,
          problemCode: problemContext?.problemCode,
          problemTitle: problemContext?.problemTitle,
          targetFilename: resolvedFile,
          source: 'practice',
          solution: res,
          timestamp: Date.now(),
        });
      }

      if (hasOneClick && res.code) {
        setLoadingPhase('Inserting into editor');
        await ExtensionMessagingService.insertCode({
          code: res.code,
          mode: 'replace',
          targetFile: activeFilePath || activeFileName || undefined,
        });
        onNotify(
          activeFileName
            ? `Solution generated & replaced in ${activeFileName}`
            : `Optimal ${targetLang} solution inserted in editor`
        );
      } else {
        if (res.code) {
          await ClipboardManager.copyCode(res.code);
        }
        onNotify(
          activeFileName
            ? `Solution ready for ${activeFileName} — copied to clipboard`
            : `Optimal ${targetLang} solution copied to clipboard`
        );
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || err?.message?.includes('aborted')) {
        return;
      }
      const msg = err instanceof Error ? err.message : 'Generation failed';
      setErrorGenerate(msg);
      onNotify(`Generation failed: ${msg}`, true);
    } finally {
      generateAbortRef.current = null;
      setLoadingGenerate(false);
    }
  };

  const handleFetchFromEditor = async () => {
    try {
      const res = await ExtensionMessagingService.getEditorCode();
      if (res.success && res.data?.code) {
        setStudentCode(res.data.code);
        onNotify(`Extracted ${res.data.lineCount} lines from editor`);
      } else {
        onNotify('Could not read editor code — paste manually', true);
      }
    } catch {
      onNotify('Editor unavailable — paste code manually', true);
    }
  };

  const handleOptimize = async () => {
    if (loadingOptimize) return;
    if (!studentCode.trim()) {
      onNotify('Enter or fetch code first', true);
      return;
    }

    const abortCtrl = new AbortController();
    optimizeAbortRef.current = abortCtrl;
    setLoadingOptimize(true);
    setErrorOptimize(null);
    setActiveTab('optimize');

    try {
      const req = buildProblemRequest();
      const res = await SolutionService.optimize(
        {
          problem: req,
          existing_code: studentCode,
          current_language: normalizeLanguage(selectedLanguage),
        },
        providerOverride,
        abortCtrl.signal
      );
      setOptimizationResult(res);
      onNotify('Code refactored & optimized');
    } catch (err: any) {
      if (err?.name === 'AbortError' || err?.message?.includes('aborted')) {
        return;
      }
      const msg = err instanceof Error ? err.message : 'Optimization failed';
      setErrorOptimize(msg);
      onNotify(`Optimization failed: ${msg}`, true);
    } finally {
      optimizeAbortRef.current = null;
      setLoadingOptimize(false);
    }
  };

  const handlePreviewCodeChange = (nextCode: string) => {
    setSolutionResult((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, code: nextCode };
      if (currentProblemKey) {
        SolutionSessionService.saveSnapshot({
          problemKey: currentProblemKey,
          problemCode: problemContext?.problemCode,
          problemTitle: problemContext?.problemTitle,
          targetFilename: activeSolutionFilename || problemContext?.activeFileName || null,
          source: 'practice',
          solution: updated,
          timestamp: Date.now(),
        });
      }
      return updated;
    });

    if (activeSolutionFilename && multiFileSession && Array.isArray(multiFileSession.files)) {
      const updatedSession = {
        ...multiFileSession,
        files: multiFileSession.files.map((f: any) =>
          f.filename === activeSolutionFilename ? { ...f, code: nextCode, status: 'completed' } : f
        ),
      };
      setMultiFileSession(updatedSession);
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.set({ [MULTIFILE_SESSION_STORAGE_KEY]: updatedSession });
      }
    }
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div role="tablist" aria-label="Practice mode" className="fa-segment-track flex items-center text-[11.5px]">
        <button
          role="tab"
          aria-selected={activeTab === 'generate'}
          onClick={() => setActiveTab('generate')}
          className={`fa-segment-pill flex-1 py-1.5 px-3 font-medium cursor-pointer text-center ${
            activeTab === 'generate'
              ? 'fa-segment-pill-active font-semibold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Generate solution
        </button>
        <button
          role="tab"
          aria-selected={activeTab === 'optimize'}
          onClick={() => {
            setActiveTab('optimize');
            if (!studentCode) handleFetchFromEditor();
          }}
          className={`fa-segment-pill flex-1 py-1.5 px-3 font-medium cursor-pointer text-center ${
            activeTab === 'optimize'
              ? 'fa-segment-pill-active font-semibold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Optimize code
        </button>
      </div>

      {/* Mode 1: Solution Synthesis */}
      {activeTab === 'generate' && (
        <div className="flex flex-col gap-2.5 animate-fade-in">
          {/* Unified Target Language & Manual Statement Bar */}
          <div className="flex items-center justify-between text-xs px-0.5">
            <div className="flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-indigo-400" />
              <span className="text-[11px] font-medium text-slate-400">Language</span>
              {onSelectLanguage ? (
                <select
                  aria-label="Target programming language"
                  value={selectedLanguage}
                  onChange={(e) => onSelectLanguage(e.target.value)}
                  className="fa-input text-indigo-300 text-[11px] font-semibold px-2 py-0.5 cursor-pointer"
                >
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option
                      key={l.id}
                      value={l.label}
                      style={{ backgroundColor: 'var(--fa-surface)', color: 'var(--fa-text)' }}
                    >
                      {l.label}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-[11px] font-mono font-semibold text-indigo-300 px-2 py-0.5 fa-well">
                  {selectedLanguage}
                </span>
              )}
            </div>

            <button
              onClick={() => setShowManualInput(!showManualInput)}
              className="fa-icon-btn px-2 py-1 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
            >
              <FileText className="w-3 h-3" />
              <span>{showManualInput ? 'Hide statement' : 'Edit statement'}</span>
            </button>
          </div>

          {/* Manual Statement Drawer */}
          {showManualInput && (
            <div className="fa-card p-3 flex flex-col gap-2 text-xs animate-fade-in">
              <div className="flex items-center justify-between text-slate-200 font-medium text-[11px]">
                <span>Problem Statement</span>
                <span className="text-[10px] text-slate-400">
                  {problemContext?.extractionSuccess ? 'Auto-extracted' : 'Manual draft'}
                </span>
              </div>
              <textarea
                value={manualStatement || problemContext?.problemStatement || ''}
                onChange={(e) => setManualStatement(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !loadingGenerate) {
                    e.preventDefault();
                    handleGenerate();
                  }
                }}
                placeholder="Paste or refine problem statement (⌘/Ctrl+Enter to generate)..."
                className="fa-input w-full h-24 p-2.5 font-mono text-[11px] leading-relaxed resize-y"
              />
              <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                <span>Constraints: {problemContext?.constraints ? 'Detected' : 'None'}</span>
                <button
                  onClick={() => {
                    clearManualStatement();
                    setShowManualInput(false);
                  }}
                  className="hover:text-slate-200 transition-colors cursor-pointer"
                >
                  Reset to detected
                </button>
              </div>
            </div>
          )}

          {/* Multi-File Architecture Session History */}
          {multiFileSession &&
            Array.isArray(multiFileSession.files) &&
            multiFileSession.files.length > 0 && (
              <div className="fa-card p-3 flex flex-col gap-2.5 text-xs animate-fade-in">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-semibold text-indigo-300 min-w-0">
                    <FolderGit2 className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span className="truncate" title={multiFileSession.problem_title}>
                      {multiFileSession.problem_title || 'Multi-File Architecture'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 font-mono tabular-nums">
                      {multiFileSession.files.filter((f: any) => f.status === 'completed').length}/
                      {multiFileSession.files.length}
                    </span>
                    <button
                      onClick={handleClearSession}
                      className="fa-icon-btn p-1 hover:text-rose-400 cursor-pointer"
                      title="Clear project session"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 max-h-44 overflow-y-auto pr-0.5">
                  {multiFileSession.files.map((file: any, idx: number) => {
                    const baseName = (file.filename || '').split('/').pop() || file.filename;
                    const isDone = file.status === 'completed';
                    const isBusy = regeneratingFile === file.filename;

                    return (
                      <div
                        key={idx}
                        className="fa-well flex items-center justify-between p-1.5 px-2 text-[11px] group"
                      >
                        <div
                          onClick={() => file.code && handleSyncFileToEditor(file.filename, file.code)}
                          className={`flex items-center gap-1.5 min-w-0 pr-1 ${
                            file.code ? 'cursor-pointer hover:opacity-85' : ''
                          }`}
                          title={file.code ? `Preview & sync ${baseName}` : file.filename}
                        >
                          {isDone ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          ) : isBusy ? (
                            <RefreshCw className="w-3.5 h-3.5 text-amber-400 animate-spin shrink-0" />
                          ) : (
                            <FileCode className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          )}
                          <span
                            className="font-mono text-slate-200 truncate group-hover:text-indigo-300 transition-colors"
                            title={file.filename}
                          >
                            {baseName}
                          </span>
                          {file.role && (
                            <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-400 shrink-0 font-sans">
                              {file.role}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {file.code && (
                            <button
                              onClick={() => handleSyncFileToEditor(file.filename, file.code)}
                              className="px-2 py-0.5 rounded-md bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/25 text-[10px] font-medium transition-colors cursor-pointer"
                            >
                              Sync
                            </button>
                          )}
                          <button
                            onClick={() => handleRegenerateFile(file.filename)}
                            disabled={isBusy}
                            className="fa-icon-btn p-1 cursor-pointer disabled:opacity-50"
                            title="Regenerate this file"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin text-amber-400' : ''}`}
                            />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {completedMultiCount > 0 && multiFileDownloadEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={handleDownloadMultiFileZip}
                    className="fa-btn-secondary w-full py-1.5 px-2.5 text-[11px] font-semibold text-indigo-300 hover:text-indigo-200 border border-indigo-500/25 flex items-center justify-center gap-1.5 cursor-pointer"
                    title={
                      multiFileDownloadEntries.length >= 2
                        ? 'Download edited project files as a ZIP archive'
                        : 'Download solved file'
                    }
                  >
                    <Download className="w-3.5 h-3.5 text-indigo-400" />
                    <span>
                      {multiFileDownloadEntries.length >= 2
                        ? `Download Project ZIP (${multiFileDownloadEntries.length} ${multiFileDownloadEntries.length === 1 ? 'file' : 'files'})`
                        : `Download Solved File (${multiFileDownloadEntries[0].filename.split('/').pop() || 'file'})`}
                    </span>
                  </button>
                )}
              </div>
            )}

          {/* Primary Action Button (no redundant double spinner when SolutionPreview is loading) */}
          {loadingGenerate ? (
            <div className="flex items-center gap-2 w-full">
              <button
                disabled
                className="fa-btn-secondary flex-1 py-2 px-3 font-medium text-xs flex items-center justify-center gap-2 cursor-wait opacity-85"
              >
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                <span>Generating...</span>
              </button>
              <button
                onClick={handleStopGenerate}
                className="py-2 px-3 rounded-[10px] font-medium text-xs text-rose-300 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                title="Cancel generation"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop</span>
              </button>
            </div>
          ) : (
            <button
              onClick={handleGenerate}
              className="fa-btn-primary w-full py-2.5 px-3 font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{solutionResult ? 'Regenerate solution' : 'Generate solution'}</span>
            </button>
          )}

          {/* Solution Preview */}
          <SolutionPreview
            code={solutionResult?.code}
            language={solutionResult?.language || selectedLanguage}
            targetFilename={activeSolutionFilename || problemContext?.activeFileName}
            problemName={problemContext?.problemCode || problemContext?.problemTitle}
            multiFileEntries={multiFileDownloadEntries}
            isMultiFileProblem={isMultiFileProblem}
            algorithm={solutionResult?.algorithm}
            complexity={solutionResult?.complexity}
            edgeCases={solutionResult?.edge_cases}
            warnings={solutionResult?.warnings}
            latencyMs={(solutionResult as any)?._meta?.latencyMs}
            fallbackUsed={(solutionResult as any)?._meta?.fallbackUsed}
            isLoading={loadingGenerate}
            loadingPhase={loadingPhase}
            error={errorGenerate}
            emptyMessage={`Click "Generate solution" above to write an optimal ${selectedLanguage} solution.`}
            onCodeChange={handlePreviewCodeChange}
            onClear={handleClearSolution}
            onRetry={handleGenerate}
            onStop={handleStopGenerate}
            onOpenSettings={onOpenSettings}
            onNotify={onNotify}
          />
        </div>
      )}

      {/* Mode 2: Refactor & Optimize */}
      {activeTab === 'optimize' && (
        <div className="animate-fade-in">
          <AIOptimizeSolution
            optimizationResult={optimizationResult}
            currentCode={studentCode}
            onCodeChange={setStudentCode}
            onFetchFromEditor={handleFetchFromEditor}
            onOptimize={handleOptimize}
            onStop={handleStopOptimize}
            isLoading={loadingOptimize}
            error={errorOptimize}
            language={selectedLanguage}
            targetFilename={problemContext?.activeFileName}
            problemName={problemContext?.problemCode || problemContext?.problemTitle}
            onNotify={onNotify}
          />
        </div>
      )}
    </div>
  );
};

export default AIActions;
