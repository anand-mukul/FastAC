/**
 * Shared workspace context utilities for large multi-file generation (15-50+ files).
 * Keeps payloads well under backend size ceilings while preserving all completed and
 * meaningful reference files without truncation loss.
 */

const COMMENT_ONLY_PLACEHOLDER_RE = /^(?:\/\/|#|--|\/\*|\*|\s)*$/;

const HARD_TOOLING_NOISE_RE =
  /^(?:eslint\.config\.(?:js|mjs|cjs|ts)|\.eslintrc(?:\.[^.]+)?|prettier\.config\.(?:js|mjs|cjs)|\.prettierrc(?:\.[^.]+)?|stylelint\.config\.(?:js|mjs|cjs)|\.stylelintrc(?:\.[^.]+)?|postcss\.config\.(?:js|mjs|cjs)|tailwind\.config\.(?:js|ts|mjs|cjs)|babel\.config\.(?:js|json)|webpack\.config\.(?:js|ts)|rollup\.config\.(?:js|ts|mjs)|craco\.config\.js|vite\.config\.(?:js|ts|mjs|mts)|vitest\.config\.(?:js|ts|mjs)|jest\.config\.(?:js|ts|mjs)|tsconfig(?:\.[^.]+)?\.json|jsconfig\.json|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|npm-shrinkwrap\.json|\.gitignore|\.gitattributes|\.editorconfig|help\.md|readme\.md|mvnw(?:\.cmd)?|gradlew(?:\.bat)?)$/i;

const INFRA_MANIFEST_OR_RESOURCE_RE =
  /^(?:package\.json|pom\.xml|build\.gradle(?:\.kts)?|settings\.gradle(?:\.kts)?|pyproject\.toml|requirements\.txt|setup\.py|go\.mod|go\.sum|appsettings(?:\.[^.]+)?\.json|launchsettings\.json)$/i;

export function sanitizeWorkspacePath(raw: string): string {
  return (raw || '')
    .replace(
      /\s*[•·]\s*(?:\d+\s+(?:problems?|errors?|warnings?)\s+in\s+this\s+file|contains\s+emphasized\s+items|modified|readonly|untracked|ignored|deleted|added|renamed|git\b).*$/i,
      ''
    )
    .replace(/,\s*(?:readonly|modified|pinned|preview|tab|file|folder)\s*$/i, '')
    .replace(/(\.[a-zA-Z0-9]{1,8})\s+\d+\+?\s*$/, '$1')
    .trim();
}

export function isPureLintOrBundlerNoise(filename: string): boolean {
  const base = sanitizeWorkspacePath(filename).split('/').pop()?.split('\\').pop()?.trim() || '';
  return Boolean(base && HARD_TOOLING_NOISE_RE.test(base));
}

export function isToolingConfigFilename(filename: string): boolean {
  const base = sanitizeWorkspacePath(filename).split('/').pop()?.split('\\').pop()?.trim() || '';
  if (!base) return false;
  if (HARD_TOOLING_NOISE_RE.test(base) || INFRA_MANIFEST_OR_RESOURCE_RE.test(base)) {
    return true;
  }
  const low = base.toLowerCase();
  return low.endsWith('.csproj') || low.endsWith('.sln') || low.endsWith('.properties') || low.endsWith('.yml') || low.endsWith('.yaml');
}

function normalizeMatchKey(filename: string): string {
  return sanitizeWorkspacePath(filename).replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
}

export function doesWorkspaceKeyMatch(a: string, b: string): boolean {
  const normA = normalizeMatchKey(a);
  const normB = normalizeMatchKey(b);
  if (!normA || !normB) return false;
  if (normA === normB || normA.endsWith('/' + normB) || normB.endsWith('/' + normA)) {
    return true;
  }
  const baseA = normA.split('/').pop() || normA;
  const baseB = normB.split('/').pop() || normB;
  const hasDirA = normA.includes('/');
  const hasDirB = normB.includes('/');
  return (!hasDirA || !hasDirB) && baseA === baseB;
}

/**
 * Guarantees the user's open starter file is present inside `workspaceFiles` even if sidebar/tab discovery
 * missed a collapsed subfolder.
 */
export function mergeAnchorFileIntoWorkspace(
  workspaceFiles: Record<string, string>,
  anchorPath?: string | null,
  anchorCode?: string
): Record<string, string> {
  const result: Record<string, string> = { ...(workspaceFiles || {}) };
  const cleanAnchor = sanitizeWorkspacePath(anchorPath || '');
  if (!cleanAnchor || /^main$/i.test(cleanAnchor)) {
    return result;
  }
  const existingKey = Object.keys(result).find((k) => doesWorkspaceKeyMatch(k, cleanAnchor));
  if (!existingKey) {
    if (typeof anchorCode === 'string') {
      result[cleanAnchor] = anchorCode;
    }
  } else if (
    typeof anchorCode === 'string' &&
    anchorCode.trim().length > 0 &&
    !(result[existingKey] || '').trim()
  ) {
    result[existingKey] = anchorCode;
  }
  return result;
}

function isFilenameMentionedInStatement(filename: string, statement: string): boolean {
  if (!filename || !statement) return false;
  const base = sanitizeWorkspacePath(filename).split('/').pop()?.split('\\').pop()?.trim().toLowerCase() || '';
  if (!base) return false;
  const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `(?:in|edit|complete|implement|modify|update|fix|write|create)\\s+(?:the\\s+|an?\\s+)?(?:file\\s+)?[\`'"]?(?:[\\w./\\\\-]+/)?${escaped}[\`'"]?`,
    'i'
  ).test(statement);
}

/**
 * Filters `MODIFY` blueprint steps so pure tooling/lint config files (`eslint.config.js`, `vite.config.js`, etc.)
 * are excluded when any real code target exists, and never become the sole execution target unless explicitly requested.
 */
export function filterSafeActionableSteps<T extends { filename: string; action: string }>(
  plan: T[],
  workspaceFiles: Record<string, string>,
  problemStatement = '',
  fallbackAnchor?: string | null
): T[] {
  const rawModify = (plan || []).filter((s) => s.action === 'MODIFY');
  const filtered = rawModify.filter(
    (s) => !isToolingConfigFilename(s.filename) || isFilenameMentionedInStatement(s.filename, problemStatement)
  );
  if (filtered.length > 0) {
    return filtered;
  }
  if (rawModify.length > 0 && !fallbackAnchor) {
    return [];
  }
  const cleanAnchor = sanitizeWorkspacePath(fallbackAnchor || '');
  if (cleanAnchor && !isToolingConfigFilename(cleanAnchor)) {
    const matchingKey =
      Object.keys(workspaceFiles || {}).find((k) => doesWorkspaceKeyMatch(k, cleanAnchor)) || cleanAnchor;
    return [
      {
        filename: matchingKey,
        action: 'MODIFY',
      } as T,
    ];
  }
  return [];
}

/**
 * Returns true when file content contains real code or declarations beyond boilerplate
 * package/namespace/using headers and placeholder comments.
 */
export function isSubstantiveWorkspaceFile(code: string, filename = ''): boolean {
  if (!code || !code.trim()) return false;
  const lower = filename.toLowerCase();
  if (
    lower.endsWith('.csproj') ||
    lower.endsWith('.sln') ||
    lower.endsWith('.xml') ||
    lower.endsWith('.json') ||
    lower.endsWith('.sql') ||
    lower.endsWith('.yml') ||
    lower.endsWith('.yaml') ||
    lower.endsWith('.properties')
  ) {
    return code.trim().length >= 5;
  }
  if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    return code.replace(/<!--[\s\S]*?-->/g, '').trim().length >= 5;
  }
  if (lower.endsWith('.css') || lower.endsWith('.scss')) {
    return code.replace(/\/\*[\s\S]*?\*\//g, '').trim().length >= 5;
  }

  const lines = code.split(/\r?\n/);
  let meaningful = 0;
  for (const raw of lines) {
    const s = raw.trim();
    if (!s || COMMENT_ONLY_PLACEHOLDER_RE.test(s) || s === '{' || s === '}' || s === '};' || s === ';') {
      continue;
    }
    if (/^(?:package\s+[\w.]+;|using\s+[\w.]+;|import\s+[^;]+;|namespace\s+[\w.]+\s*[{;]?)$/.test(s)) {
      continue;
    }
    meaningful++;
    if (meaningful >= 2) return true;
  }
  return false;
}

/**
 * Prepares a bounded `completed_files_context` payload for `/api/projects/ephemeral/complete-file`:
 * - Excludes `excludeFilename`.
 * - Prioritizes already-completed files & substantive reference/config files in full.
 * - Retains only compact package/namespace/header previews (~450 chars) for uncompleted placeholder stubs,
 *   ensuring sibling namespace/package inference still works while staying safely below backend limits.
 */
export function buildCompactWorkspaceContext(
  allFiles: Record<string, string>,
  options: {
    excludeFilename?: string;
    completedKeys?: Set<string>;
    maxTotalChars?: number;
  } = {}
): Record<string, string> {
  const { excludeFilename, completedKeys, maxTotalChars = 520000 } = options;
  const out: Record<string, string> = {};
  let totalChars = 0;

  const entries = Object.entries(allFiles || {}).filter(
    ([fn, content]) =>
      fn &&
      fn !== excludeFilename &&
      !isPureLintOrBundlerNoise(fn) &&
      typeof content === 'string' &&
      content.length > 0
  );

  // Rank completed files first, then substantive reference/config files, then uncompleted stubs
  entries.sort(([nameA, codeA], [nameB, codeB]) => {
    const doneA = completedKeys?.has(nameA) ? 0 : 1;
    const doneB = completedKeys?.has(nameB) ? 0 : 1;
    if (doneA !== doneB) return doneA - doneB;

    const subA = isSubstantiveWorkspaceFile(codeA, nameA) ? 0 : 1;
    const subB = isSubstantiveWorkspaceFile(codeB, nameB) ? 0 : 1;
    if (subA !== subB) return subA - subB;

    return nameA.localeCompare(nameB);
  });

  for (const [fn, rawCode] of entries) {
    const isCompleted = Boolean(completedKeys?.has(fn));
    const isSubstantive = isCompleted || isSubstantiveWorkspaceFile(rawCode, fn);
    const snippet = isSubstantive ? rawCode : rawCode.slice(0, 450);
    if (totalChars + snippet.length > maxTotalChars) {
      if (isCompleted && totalChars + 4000 <= maxTotalChars) {
        out[fn] = rawCode.slice(0, 4000);
        totalChars += 4000;
      }
      continue;
    }
    out[fn] = snippet;
    totalChars += snippet.length;
  }

  return out;
}
