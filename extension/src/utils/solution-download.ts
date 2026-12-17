/**
 * FastAC — Solution Download & Zero-Dependency ZIP Builder
 *
 * Downloads single-file solutions directly as source files (<name>.<ext>)
 * and bundles multi-file solutions into a standards-compliant UTF-8 PKZIP (.zip)
 * archive using <a download> Blob URLs without requiring extra manifest permissions.
 */

import { getLanguageExtension, inferTargetFilename } from './language';

export interface DownloadFileEntry {
  filename: string;
  content: string;
}

export interface MultiFileSessionLike {
  problem_title?: string;
  selected_language?: string;
  initial_files?: Record<string, string>;
  files?: Array<{
    filename?: string;
    status?: string;
    code?: string;
  }>;
}

export interface DownloadSolutionOptions {
  code?: string;
  files?: DownloadFileEntry[];
  language?: string;
  targetFilename?: string | null;
  problemName?: string | null;
  forceZip?: boolean;
}

export interface DownloadSolutionResult {
  mode: 'zip' | 'file';
  filename: string;
  fileCount: number;
}

const textEncoder = new TextEncoder();

// Precompute IEEE 802.3 CRC-32 lookup table once.
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function getDosDateTime(date: Date = new Date()): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Sanitizes an archive entry path to prevent Zip Slip traversal and normalize separators.
 */
export function sanitizeArchivePath(rawPath: string): string {
  const normalized = (rawPath || '').replace(/\\/g, '/').trim();
  const cleanSegments = normalized
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .map((seg) => seg.replace(/[<>:"|?*\x00-\x1f]/g, '_'));

  return cleanSegments.length > 0 ? cleanSegments.join('/') : 'solution.txt';
}

/**
 * Sanitizes a single downloaded filename or archive base name.
 */
export function sanitizeSingleFilename(rawName: string): string {
  const base = sanitizeArchivePath(rawName).split('/').pop() || 'solution.txt';
  const cleaned = base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return cleaned || 'solution.txt';
}

/**
 * Produces a filesystem-safe slug for archive names and root folders.
 */
export function slugifyProblemName(name?: string | null, fallback = 'fastac-solution'): string {
  const cleaned = (name || '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

/**
 * Resolves the clearest target filename for a single-file download.
 */
export function resolveSingleFilename(options: {
  code: string;
  language?: string;
  targetFilename?: string | null;
  problemName?: string | null;
}): string {
  const explicit = (options.targetFilename || '').trim();
  if (explicit && explicit.toLowerCase() !== 'main') {
    const clean = sanitizeSingleFilename(explicit);
    if (clean.includes('.')) {
      return clean;
    }
    const ext = getLanguageExtension(options.language);
    return `${clean}.${ext}`;
  }

  const inferred = inferTargetFilename(options.code, options.language);
  if (inferred) {
    return sanitizeSingleFilename(inferred);
  }

  const ext = getLanguageExtension(options.language);
  const base = slugifyProblemName(options.problemName, 'solution');
  return sanitizeSingleFilename(`${base}.${ext}`);
}

/**
 * Normalizes, deduplicates, and flattens archive file entries.
 * Uses clean filenames (`AssetService.java`) by default, keeping minimal parent
 * disambiguation only if two different files share the exact same basename.
 */
export function normalizeArchiveEntries(
  entries: DownloadFileEntry[],
  optionsOrRoot?: string | { rootFolder?: string; flatten?: boolean }
): Array<{ path: string; data: Uint8Array }> {
  const opts =
    typeof optionsOrRoot === 'string'
      ? { rootFolder: optionsOrRoot, flatten: true }
      : { flatten: true, ...(optionsOrRoot || {}) };
  const flatten = opts.flatten !== false;
  const dedupedByRel = new Map<string, { relPath: string; baseName: string; content: string }>();

  for (const entry of entries) {
    if (!entry || typeof entry.filename !== 'string' || typeof entry.content !== 'string') {
      continue;
    }
    const relPath = sanitizeArchivePath(entry.filename);
    if (!relPath) continue;
    const baseName = sanitizeSingleFilename(relPath.split('/').pop() || relPath);
    dedupedByRel.set(relPath.toLowerCase(), {
      relPath,
      baseName,
      content: entry.content,
    });
  }

  // Count basename occurrences across distinct relative paths (e.g. client/index.ts vs server/index.ts)
  const baseCounts = new Map<string, number>();
  for (const item of dedupedByRel.values()) {
    const key = item.baseName.toLowerCase();
    baseCounts.set(key, (baseCounts.get(key) || 0) + 1);
  }

  const prefix = opts.rootFolder ? `${slugifyProblemName(opts.rootFolder, 'solution')}/` : '';
  const finalMap = new Map<string, { path: string; content: string }>();

  for (const item of dedupedByRel.values()) {
    let entryRelPath = item.baseName;
    if (!flatten) {
      entryRelPath = item.relPath;
    } else if ((baseCounts.get(item.baseName.toLowerCase()) || 0) > 1) {
      // Disambiguate true basename collisions using immediate parent segment cleanly
      const parts = item.relPath.split('/');
      const parent = parts.length >= 2 ? parts[parts.length - 2] : '';
      entryRelPath = parent ? `${parent}-${item.baseName}` : item.baseName;
      let counter = 2;
      while (finalMap.has(`${prefix}${entryRelPath}`.toLowerCase())) {
        const dotIdx = item.baseName.lastIndexOf('.');
        const numbered =
          dotIdx > 0
            ? `${item.baseName.slice(0, dotIdx)}_${counter}${item.baseName.slice(dotIdx)}`
            : `${item.baseName}_${counter}`;
        entryRelPath = parent ? `${parent}-${numbered}` : numbered;
        counter += 1;
      }
    }

    const fullPath = `${prefix}${entryRelPath}`;
    finalMap.set(fullPath.toLowerCase(), {
      path: fullPath,
      content: item.content,
    });
  }

  return Array.from(finalMap.values()).map((item) => ({
    path: item.path,
    data: textEncoder.encode(item.content),
  }));
}

/**
 * Builds a raw PKZIP archive byte array (Method 0 STORE, UTF-8 filenames enabled).
 */
export function buildZipBytes(
  entries: DownloadFileEntry[],
  optionsOrRoot?: string | { rootFolder?: string; flatten?: boolean }
): Uint8Array {
  const normalized = normalizeArchiveEntries(entries, optionsOrRoot);
  if (normalized.length === 0) {
    throw new Error('No files available to package into ZIP archive.');
  }

  const { dosTime, dosDate } = getDosDateTime();

  interface PreparedRecord {
    nameBytes: Uint8Array;
    dataBytes: Uint8Array;
    crc32: number;
    localHeaderOffset: number;
  }

  const records: PreparedRecord[] = [];
  let localSectionSize = 0;
  let centralSectionSize = 0;

  for (const item of normalized) {
    const nameBytes = textEncoder.encode(item.path);
    const dataBytes = item.data;
    const crc32 = computeCrc32(dataBytes);
    const localHeaderOffset = localSectionSize;

    records.push({ nameBytes, dataBytes, crc32, localHeaderOffset });
    localSectionSize += 30 + nameBytes.length + dataBytes.length;
    centralSectionSize += 46 + nameBytes.length;
  }

  const totalSize = localSectionSize + centralSectionSize + 22;
  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);

  // 1. Write Local File Headers + File Payloads
  let cursor = 0;
  for (const rec of records) {
    view.setUint32(cursor, 0x04034b50, true); // Local file header signature
    view.setUint16(cursor + 4, 20, true); // Version needed (2.0)
    view.setUint16(cursor + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(cursor + 8, 0, true); // Compression: 0 = STORE
    view.setUint16(cursor + 10, dosTime, true);
    view.setUint16(cursor + 12, dosDate, true);
    view.setUint32(cursor + 14, rec.crc32, true);
    view.setUint32(cursor + 18, rec.dataBytes.length, true);
    view.setUint32(cursor + 22, rec.dataBytes.length, true);
    view.setUint16(cursor + 26, rec.nameBytes.length, true);
    view.setUint16(cursor + 28, 0, true); // Extra field length
    output.set(rec.nameBytes, cursor + 30);
    output.set(rec.dataBytes, cursor + 30 + rec.nameBytes.length);
    cursor += 30 + rec.nameBytes.length + rec.dataBytes.length;
  }

  const centralDirOffset = cursor;

  // 2. Write Central Directory Headers
  for (const rec of records) {
    view.setUint32(cursor, 0x02014b50, true); // Central directory header signature
    view.setUint16(cursor + 4, 20, true); // Version made by
    view.setUint16(cursor + 6, 20, true); // Version needed
    view.setUint16(cursor + 8, 0x0800, true); // UTF-8 filename flag
    view.setUint16(cursor + 10, 0, true); // Compression: 0 = STORE
    view.setUint16(cursor + 12, dosTime, true);
    view.setUint16(cursor + 14, dosDate, true);
    view.setUint32(cursor + 16, rec.crc32, true);
    view.setUint32(cursor + 20, rec.dataBytes.length, true);
    view.setUint32(cursor + 24, rec.dataBytes.length, true);
    view.setUint16(cursor + 28, rec.nameBytes.length, true);
    view.setUint16(cursor + 30, 0, true); // Extra field length
    view.setUint16(cursor + 32, 0, true); // File comment length
    view.setUint16(cursor + 34, 0, true); // Disk number start
    view.setUint16(cursor + 36, 0, true); // Internal file attributes
    view.setUint32(cursor + 38, 0, true); // External file attributes
    view.setUint32(cursor + 42, rec.localHeaderOffset, true);
    output.set(rec.nameBytes, cursor + 46);
    cursor += 46 + rec.nameBytes.length;
  }

  // 3. Write End of Central Directory Record (EOCD)
  view.setUint32(cursor, 0x06054b50, true); // EOCD signature
  view.setUint16(cursor + 4, 0, true); // Disk number
  view.setUint16(cursor + 6, 0, true); // Start disk
  view.setUint16(cursor + 8, records.length, true); // Entries on disk
  view.setUint16(cursor + 10, records.length, true); // Total entries
  view.setUint32(cursor + 12, centralSectionSize, true);
  view.setUint32(cursor + 16, centralDirOffset, true);
  view.setUint16(cursor + 20, 0, true); // Comment length

  return output;
}

export function createZipBlob(
  entries: DownloadFileEntry[],
  optionsOrRoot?: string | { rootFolder?: string; flatten?: boolean }
): Blob {
  const bytes = buildZipBytes(entries, optionsOrRoot);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Blob([buffer], { type: 'application/zip' });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const safeName = sanitizeSingleFilename(filename);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  // Delay revocation slightly so Chromium finishes handing the Blob stream off to Downloads.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Merges solved files from a multi-file session (and companion read-only workspace files
 * that are not currently unsolved placeholders) for ZIP packaging.
 */
export function buildMultiFileDownloadEntries(
  session?: MultiFileSessionLike | null,
  workspaceFilesResponse?: Array<{ filename: string; code: string }> | null
): DownloadFileEntry[] {
  const merged = new Map<string, DownloadFileEntry>();
  const relToParts = (raw: string) => {
    const rel = sanitizeArchivePath(raw);
    const base = sanitizeSingleFilename(rel.split('/').pop() || rel);
    return { rel, relKey: rel.toLowerCase(), base, baseKey: base.toLowerCase() };
  };

  const pendingRelKeys = new Set<string>();
  const pendingBaseKeys = new Set<string>();
  const solvedRelKeys = new Set<string>();
  const solvedBaseKeys = new Set<string>();

  if (session && Array.isArray(session.files)) {
    for (const f of session.files) {
      const fn = (f.filename || '').trim();
      if (!fn) continue;
      const { relKey, baseKey } = relToParts(fn);
      if (f.code && f.code.trim()) {
        solvedRelKeys.add(relKey);
        solvedBaseKeys.add(baseKey);
      } else {
        pendingRelKeys.add(relKey);
        pendingBaseKeys.add(baseKey);
      }
    }
  }

  // 1. Include read-only / companion workspace files from initial_files (excluding unsolved stubs)
  if (session?.initial_files && typeof session.initial_files === 'object') {
    for (const [fn, content] of Object.entries(session.initial_files)) {
      if (!fn || fn.toLowerCase() === 'main' || typeof content !== 'string' || !content.trim()) {
        continue;
      }
      const { rel, relKey, baseKey } = relToParts(fn);
      if ((pendingRelKeys.has(relKey) || pendingBaseKeys.has(baseKey)) && !solvedRelKeys.has(relKey) && !solvedBaseKeys.has(baseKey)) {
        continue;
      }
      merged.set(relKey, { filename: rel, content });
    }
  }

  const upsertSolvedEntry = (rawName: string, code: string) => {
    const { rel, relKey, baseKey } = relToParts(rawName);
    // Replace any matching initial_files starter copy whether keyed by full path or basename
    if (merged.has(relKey)) {
      merged.set(relKey, { filename: rel, content: code });
      return;
    }
    const baseMatches = Array.from(merged.keys()).filter((k) => {
      const b = k.split('/').pop() || k;
      return b === baseKey;
    });
    if (baseMatches.length === 1) {
      merged.delete(baseMatches[0]);
    }
    merged.set(relKey, { filename: rel, content: code });
  };

  // 2. Overlay solved session files (AI-generated implementations override starter files).
  if (session && Array.isArray(session.files)) {
    for (const f of session.files) {
      const fn = (f.filename || '').trim();
      if (!fn || typeof f.code !== 'string' || !f.code.trim()) continue;
      upsertSolvedEntry(fn, f.code);
    }
  }

  // 3. Overlay explicit backend `workspace_files` payload entries if present.
  if (Array.isArray(workspaceFilesResponse)) {
    for (const wf of workspaceFilesResponse) {
      const fn = (wf?.filename || '').trim();
      if (!fn || typeof wf?.code !== 'string' || !wf.code.trim()) continue;
      upsertSolvedEntry(fn, wf.code);
    }
  }

  return Array.from(merged.values());
}

export function downloadSingleFile(options: {
  code: string;
  language?: string;
  targetFilename?: string | null;
  problemName?: string | null;
}): DownloadSolutionResult {
  const filename = resolveSingleFilename(options);
  const blob = new Blob([options.code], { type: 'text/plain;charset=utf-8' });
  triggerBlobDownload(blob, filename);
  return { mode: 'file', filename, fileCount: 1 };
}

export function downloadMultiFileZip(options: {
  files: DownloadFileEntry[];
  problemName?: string | null;
}): DownloadSolutionResult {
  const slug = slugifyProblemName(options.problemName, 'fastac-project');
  const zipFilename = `${slug}.zip`;
  const zipOpts = { flatten: true };
  const blob = createZipBlob(options.files, zipOpts);
  triggerBlobDownload(blob, zipFilename);
  return {
    mode: 'zip',
    filename: zipFilename,
    fileCount: normalizeArchiveEntries(options.files, zipOpts).length,
  };
}

/**
 * Automatically downloads a `.zip` archive for multi-file problems (>= 2 files or `forceZip`)
 * and a single code file (`<name>.<ext>`) for single-file problems.
 */
export function downloadSolution(options: DownloadSolutionOptions): DownloadSolutionResult {
  const validFiles = (options.files || []).filter(
    (f) => f && typeof f.filename === 'string' && f.filename.trim() && typeof f.content === 'string' && f.content.length > 0
  );

  if (options.forceZip && validFiles.length > 0) {
    return downloadMultiFileZip({
      files: validFiles,
      problemName: options.problemName,
    });
  }

  if (validFiles.length >= 2) {
    return downloadMultiFileZip({
      files: validFiles,
      problemName: options.problemName,
    });
  }

  if (validFiles.length === 1 && !options.code) {
    return downloadSingleFile({
      code: validFiles[0].content,
      language: options.language,
      targetFilename: validFiles[0].filename,
      problemName: options.problemName,
    });
  }

  if (!options.code) {
    throw new Error('No generated code available to download yet.');
  }

  return downloadSingleFile({
    code: options.code,
    language: options.language,
    targetFilename: options.targetFilename,
    problemName: options.problemName,
  });
}
