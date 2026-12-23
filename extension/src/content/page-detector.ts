/**
 * FastAC — Resilient CodeChef DOM & Problem Resolver (content/page-detector.ts)
 * 
 * Implements a Three-Tier Fallback Cascade (Stable IDs -> Wildcard Attributes -> XPath)
 * for extracting problem statements, titles, constraints, and test cases across
 * both modern Course Lab environments and classic Practice pages.
 */

import { ProblemContext } from '../types/problem';
import { ExampleCaseDTO } from '../types/ai';

export class CodeChefDOMResolver {
  private static otaDomSelectors: Record<string, Record<string, string[]>> = {};

  public static setOtaDomSelectors(domSelectors?: Record<string, Record<string, string[]>> | null): void {
    this.otaDomSelectors = domSelectors && typeof domSelectors === 'object' ? domSelectors : {};
  }

  public static getOtaSelectors(platform: string, target: string): string[] {
    const list = this.otaDomSelectors?.[platform.toLowerCase()]?.[target];
    if (!Array.isArray(list)) return [];
    return list.filter((s) => typeof s === 'string' && s.trim().length > 0 && s.trim().length <= 200);
  }

  /**
   * Cascading query: OTA Remote Selectors -> Stable ID -> Wildcard CSS Module -> XPath / Tree Traversal
   */
  public static query<T extends HTMLElement = HTMLElement>(
    tier1Selector: string,
    tier2Selector: string,
    tier3XPathOrPredicate?: string | ((el: HTMLElement) => boolean),
    otaTarget?: string
  ): T | null {
    // Tier 0: Admin OTA Selector Overrides (wrapped individually so invalid rules never throw)
    if (otaTarget) {
      for (const sel of this.getOtaSelectors('codechef', otaTarget)) {
        try {
          const el = document.querySelector<T>(sel);
          if (el) return el;
        } catch {}
      }
    }

    // Tier 1: Stable ID / canonical attribute
    try {
      const el = document.querySelector<T>(tier1Selector);
      if (el) return el;
    } catch {}

    // Tier 2: Wildcard CSS Module substring
    try {
      const el = document.querySelector<T>(tier2Selector);
      if (el) return el;
    } catch {}

    // Tier 3: XPath / DOM search
    if (tier3XPathOrPredicate) {
      try {
        if (typeof tier3XPathOrPredicate === 'string') {
          const result = document.evaluate(
            tier3XPathOrPredicate,
            document,
            null,
            XPathResult.FIRST_ORDERED_NODE_TYPE,
            null
          );
          if (result.singleNodeValue) return result.singleNodeValue as T;
        } else {
          const candidates = Array.from(document.querySelectorAll<T>('*'));
          const found = candidates.find(tier3XPathOrPredicate);
          if (found) return found;
        }
      } catch {}
    }

    return null;
  }

  public static getCompileButton(): HTMLButtonElement | null {
    return this.query<HTMLButtonElement>(
      'button#compile_btn',
      'button[class*="_compile__btn_"], [data-cy="run-btn"]',
      "//button[contains(normalize-space(.), 'Run') or contains(normalize-space(.), 'Compile')]",
      'compile_btn'
    );
  }

  public static getSubmitButton(): HTMLButtonElement | null {
    return this.query<HTMLButtonElement>(
      'button#submit_btn',
      'button[class*="_submit__btn_"], [data-cy="submit-btn"]',
      "//button[contains(normalize-space(.), 'Submit')]",
      'submit_btn'
    );
  }
}

export class PageDetector {
  /**
   * Checks if current page URL is a supported CodeChef problem/practice page
   */
  public static isCodeChef(): boolean {
    return window.location.hostname.includes('codechef.com');
  }

  public static isSupportedPracticePage(): boolean {
    if (!this.isCodeChef()) return false;
    const path = window.location.pathname;
    return path.includes('/problems/') || path.includes('/practice/') || path.includes('/submit/') || path.includes('/learn/course/');
  }

  /**
   * Extracts structured, readable text from an HTML element:
   * - Strips scripts, styles, SVGs, buttons, nav, and any accidentally nested editor DOM
   * - Preserves line breaks around headings, paragraphs, list items, and <hr>
   * - Preserves verbatim formatting/indentation inside <pre> blocks
   */
  private static getCleanText(el: Element): string {
    const clone = el.cloneNode(true) as HTMLElement;
    const toRemove = clone.querySelectorAll(
      'script, style, svg, button, nav, noscript, .monaco-workbench, .monaco-editor, .ace_editor, .cm-editor, .CodeMirror'
    );
    toRemove.forEach((node) => node.remove());

    const blockTags = new Set([
      'P', 'DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER',
      'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'TR', 'BR', 'HR',
    ]);

    const formatMarkdownTable = (tableEl: HTMLElement): string | null => {
      // Layout tables containing <pre> or nested tables (e.g. classic CP I/O tables) should walk as blocks
      if (tableEl.querySelector('pre, table')) return null;

      const rows: string[][] = [];
      const trs = Array.from(tableEl.querySelectorAll('tr'));
      for (const tr of trs) {
        const cells = Array.from(tr.children).filter(
          (c) => c.tagName === 'TH' || c.tagName === 'TD'
        );
        if (cells.length === 0) continue;
        const cellTexts = cells.map((c) =>
          (c.textContent || '')
            .replace(/[\r\n\t]+/g, ' ')
            .replace(/\s+/g, ' ')
            .replace(/\|/g, '\\|')
            .trim()
        );
        rows.push(cellTexts);
      }
      if (rows.length === 0) return null;

      const maxCols = Math.max(...rows.map((r) => r.length));
      if (maxCols === 0) return null;

      const padRow = (r: string[]) => {
        const normalized = r.slice();
        while (normalized.length < maxCols) normalized.push('');
        return `| ${normalized.join(' | ')} |`;
      };

      const lines: string[] = [
        padRow(rows[0]),
        `| ${Array(maxCols).fill('---').join(' | ')} |`,
      ];
      for (let idx = 1; idx < rows.length; idx++) {
        lines.push(padRow(rows[idx]));
      }
      return `\n${lines.join('\n')}\n`;
    };

    const parts: string[] = [];
    const walk = (node: Node, inPre: boolean) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const txt = node.nodeValue || '';
        parts.push(inPre ? txt : txt.replace(/[ \t\r\n]+/g, ' '));
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;

      const elem = node as HTMLElement;
      const tag = elem.tagName.toUpperCase();

      if (tag === 'TABLE' && !inPre) {
        const mdTable = formatMarkdownTable(elem);
        if (mdTable) {
          parts.push(mdTable);
          return;
        }
      }
      if (tag === 'PRE') {
        parts.push('\n```\n');
        Array.from(elem.childNodes).forEach((child) => walk(child, true));
        parts.push('\n```\n');
        return;
      }
      if (tag === 'HR') {
        parts.push('\n---\n');
        return;
      }
      if (tag === 'BR') {
        parts.push('\n');
        return;
      }
      if (tag === 'LI') {
        parts.push('\n- ');
      } else if (tag === 'TD' || tag === 'TH') {
        parts.push(' ');
      } else if (blockTags.has(tag)) {
        parts.push('\n');
      }

      Array.from(elem.childNodes).forEach((child) => walk(child, inPre));

      if (tag === 'TD' || tag === 'TH') {
        parts.push(' ');
      } else if (blockTags.has(tag)) {
        parts.push('\n');
      }
    };

    walk(clone, false);

    return parts
      .join('')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /**
   * Extracts problem metadata, statement, constraints, and sample cases using Three-Tier Fallbacks
   */
  public static getProblemContext(): ProblemContext {
    const url = window.location.href;
    const path = window.location.pathname;

    if (!this.isCodeChef()) {
      return {
        platform: 'Unknown',
        problemCode: null,
        problemTitle: null,
        url,
        language: 'Unknown',
        isContest: false,
        isPractice: false,
        editorAttached: false,
        timestamp: Date.now(),
        extractionSuccess: false,
      };
    }

    // 1. Extract problem code from URL (handles both Course Labs and Classic Practice)
    let problemCode: string | null = null;
    let courseId: string | null = null;

    const courseMatch = path.match(/\/learn\/course\/([^/]+)\/([^/]+)\/problems\/([^/]+)/);
    if (courseMatch) {
      courseId = courseMatch[1];
      problemCode = courseMatch[3];
    } else {
      const problemMatch = path.match(/\/problems\/([A-Za-z0-9_]+)/);
      if (problemMatch && problemMatch[1]) {
        problemCode = problemMatch[1];
      } else {
        const segments = path.split('/').filter(Boolean);
        if (segments.length > 0) {
          problemCode = segments[segments.length - 1];
        }
      }
    }

    // 2. Extract title using Three-Tier Fallback (Senior Engineer Grade)
    const isBadTitle = (t: string) => {
      const lower = t.toLowerCase().trim();
      return (
        // Code-OSS / VS Code titlebar & workspace artifacts
        lower.includes('code - oss') ||
        lower.includes('workspace') ||
        lower.includes('terminal') ||
        lower.includes('fileedit') ||
        lower.includes('selectionview') ||
        // Course syllabus accordion modules
        lower.startsWith('experiment ') ||
        lower.startsWith('practice experiment ') ||
        // Tab and button controls
        lower === 'statement' ||
        lower === 'submissions' ||
        lower === 'submission' ||
        lower === 'help' ||
        lower === 'tests' ||
        lower === 'test' ||
        lower === 'instructions' ||
        lower === 'instruction' ||
        lower === 'overview' ||
        lower === 'description' ||
        lower === 'problem' ||
        lower === 'problems' ||
        lower === 'practice' ||
        lower === 'editorial' ||
        lower === 'solution' ||
        lower === 'solutions' ||
        lower === 'custom input' ||
        lower === 'test against custom input' ||
        lower === 'run' ||
        lower === 'submit' ||
        lower === 'prev' ||
        lower === 'next' ||
        lower === 'difficulty' ||
        lower.startsWith('statement') ||
        lower.startsWith('example') ||
        lower.startsWith('input') ||
        lower.startsWith('output') ||
        lower.startsWith('constraints') ||
        lower.startsWith('explanation') ||
        lower.startsWith('test against') ||
        lower.length < 3 ||
        lower.length > 100
      );
    };

    let problemTitle: string | null = null;

    // Helper: Validate and accept candidate element
    const checkHeading = (el: Element | null): string | null => {
      if (!el) return null;
      // Strictly ignore elements within Monaco/VS Code workbench, Ace editor, CodeMirror, tab headers, or accordions
      if (
        el.closest(
          '.monaco-workbench, .monaco-editor, .ace_editor, .cm-editor, .CodeMirror, button, [role="tab"], [role="tablist"], nav, .MuiAccordion-root, [class*="titlebar"], [class*="menubar"]'
        )
      ) {
        return null;
      }
      const txt = (el.textContent || '').trim();
      return txt && !isBadTitle(txt) ? txt : null;
    };

    // Tier 0: Remote OTA problem_title selector overrides
    for (const sel of CodeChefDOMResolver.getOtaSelectors('codechef', 'problem_title')) {
      try {
        const candidates = document.querySelectorAll(sel);
        for (const el of candidates) {
          const match = checkHeading(el);
          if (match) {
            problemTitle = match;
            break;
          }
        }
        if (problemTitle) break;
      } catch {}
    }

    // Tier 1: Primary - Scope directly to #problem-statement h3 / h2 (where CodeChef puts the problem heading)
    if (!problemTitle) {
      const tier1Candidates = document.querySelectorAll(
        '#problem-statement h3.notranslate, #problem-statement h2.notranslate, #problem-statement h1.notranslate, #problem-statement h3, #problem-statement h2'
      );
      for (const el of tier1Candidates) {
        const match = checkHeading(el);
        if (match) {
          problemTitle = match;
          break;
        }
      }
    }

    // Tier 2: Secondary - Scoped within problem body content CSS module wrappers
    if (!problemTitle) {
      const tier2Candidates = document.querySelectorAll(
        'div[class*="_problemBodyContent_"] h3, div[class*="_problemBodyContent_"] h2, ' +
        'div[class*="_problemStatementWrapper_"] h3, div[class*="_problemStatementWrapper_"] h2'
      );
      for (const el of tier2Candidates) {
        const match = checkHeading(el);
        if (match) {
          problemTitle = match;
          break;
        }
      }
    }

    // Tier 3: Tertiary - Scope to left lab panel tab content, excluding syllabus accordions
    if (!problemTitle) {
      const tier3Candidates = document.querySelectorAll(
        'div[id^="vertical-tab-panel-"] h3:not(.MuiAccordion-heading), div[id^="vertical-tab-panel-"] h2, div[id^="vertical-tab-panel-"] h1, ' +
        'div[class*="_labView_"] h3:not(.MuiAccordion-heading), div[class*="_labView_"] h2'
      );
      for (const el of tier3Candidates) {
        const match = checkHeading(el);
        if (match) {
          problemTitle = match;
          break;
        }
      }
    }

    // Tier 4: Quaternary - Classic practice page titles & generic platform test-ids
    if (!problemTitle) {
      const tier4Candidates = document.querySelectorAll(
        '[class*="problem-title"], [data-testid="problem-title"], h3.notranslate, h2.notranslate'
      );
      for (const el of tier4Candidates) {
        const match = checkHeading(el);
        if (match) {
          problemTitle = match;
          break;
        }
      }
    }

    if (!problemTitle && problemCode) {
      problemTitle = problemCode;
    }

    // 3. Extract active language & active filename universally from IDE status bar, file URIs/tabs, code, or dropdown
    let language = 'C++';
    let languageDetected = false;
    let languageDialect: string | undefined;

    const activeTabEl = document.querySelector(
      '.monaco-workbench .part.editor .tabs-container .tab.active, .monaco-workbench .part.editor .tabs-container .tab[aria-selected="true"]'
    );
    const activeTabLabel = activeTabEl?.querySelector('.label-name, .tab-label') as HTMLElement | null;
    const activeTabAria = activeTabEl?.getAttribute('data-resource-name') || activeTabEl?.getAttribute('aria-label') || '';
    const lastBreadcrumbEl = document.querySelector('.monaco-breadcrumb-item:last-child, .breadcrumbs-control .monaco-breadcrumb-item:last-child') as HTMLElement | null;
    const rawActiveFile = (
      activeTabLabel?.innerText?.trim() ||
      activeTabAria.split(',')[0]?.trim() ||
      lastBreadcrumbEl?.innerText?.trim() ||
      ''
    ).replace(/[\u00d7\u2715\u2716\u2a09]\s*$/i, '').trim();
    const activeFileName = rawActiveFile && /\.[a-z0-9]{1,10}$/i.test(rawActiveFile) ? rawActiveFile : undefined;
    const activeEditor = document.querySelector('.monaco-editor') as HTMLElement | null;
    const activeUri = activeEditor?.dataset?.uri || '';
    const inputAreaLabel = document.querySelector('.monaco-editor textarea.inputarea')?.getAttribute('aria-label') || '';
    const breadcrumbText = document.querySelector('.monaco-breadcrumbs, .monaco-breadcrumb-item, .breadcrumbs-container')?.textContent || '';
    const statusModeEl = document.querySelector('[id="status.editor.mode"]');
    const statusModeText = (
      statusModeEl?.getAttribute('aria-label') ||
      statusModeEl?.textContent ||
      ''
    ).trim().toLowerCase();

    // Check open tabs for file extensions in workspace IDEs
    const openTabs = Array.from(document.querySelectorAll('.monaco-workbench .part.editor .tabs-container .tab, .tabs-container .tab'));
    const tabNames = openTabs.map(
      (t) => t.getAttribute('data-resource-name') || t.getAttribute('aria-label') || (t as HTMLElement).innerText || ''
    ).join(' ');

    const combinedFileSignals = `${activeUri} ${inputAreaLabel} ${breadcrumbText} ${tabNames}`.toLowerCase();
    const rawCodeSnippet =
      document.querySelector('.monaco-editor .view-lines')?.textContent ||
      document.querySelector('.cm-editor .cm-content')?.textContent ||
      document.querySelector('.CodeMirror-code')?.textContent ||
      document.querySelector('.ace_text-layer')?.textContent ||
      '';
    const viewLinesSnippet = rawCodeSnippet.slice(0, 500);

    const extRules: Array<[RegExp, string]> = [
      [/\.tsx\b|\.ts\b/, 'TypeScript'],
      [/\.jsx\b|\.js\b|\.mjs\b|\.cjs\b/, 'JavaScript'],
      [/\.java\b/, 'Java'],
      [/\.cs\b|\.csproj\b/, 'C#'],
      [/\.py\b/, 'Python3'],
      [/\.cpp\b|\.cc\b|\.cxx\b|\.hpp\b/, 'C++'],
      [/\.c\b/, 'C'],
      [/\.go\b/, 'Go'],
      [/\.sql\b/, 'SQL'],
      [/\.mongodb\b/, 'MongoDB'],
      [/\.html\b|\.htm\b/, 'HTML'],
      [/\.css\b|\.scss\b/, 'CSS'],
    ];

    for (const [pattern, detected] of extRules) {
      if (pattern.test(combinedFileSignals)) {
        language = detected;
        languageDetected = true;
        break;
      }
    }

    if (!languageDetected && statusModeText && statusModeText !== 'plain text') {
      if (statusModeText.includes('typescript')) { language = 'TypeScript'; languageDetected = true; }
      else if (statusModeText.includes('javascript')) { language = 'JavaScript'; languageDetected = true; }
      else if (statusModeText.includes('java')) { language = 'Java'; languageDetected = true; }
      else if (statusModeText === 'c#' || statusModeText.includes('csharp') || statusModeText.includes('c#')) { language = 'C#'; languageDetected = true; }
      else if (statusModeText.includes('python')) { language = 'Python3'; languageDetected = true; }
      else if (statusModeText.includes('c++') || statusModeText.includes('cpp')) { language = 'C++'; languageDetected = true; }
      else if (statusModeText === 'c') { language = 'C'; languageDetected = true; }
      else if (statusModeText.includes('go')) { language = 'Go'; languageDetected = true; }
      else if (statusModeText.includes('sql')) { language = 'SQL'; languageDetected = true; }
      else if (statusModeText.includes('html')) { language = 'HTML'; languageDetected = true; }
      else if (statusModeText.includes('css')) { language = 'CSS'; languageDetected = true; }
    }

    if (!languageDetected) {
      if (/package\s+[a-zA-Z0-9_.]+;|import\s+java\.|@service|@springboot/i.test(viewLinesSnippet)) {
        language = 'Java';
        languageDetected = true;
      } else if (/\busing\s+System\b|\bnamespace\s+[A-Z][A-Za-z0-9_.]+\s*[;{]|\[ApiController\]|\bWebApplication\.CreateBuilder\b/.test(viewLinesSnippet)) {
        language = 'C#';
        languageDetected = true;
      } else if (/def\s+[a-zA-Z0-9_]+\s*\(|import\s+sys/i.test(viewLinesSnippet)) {
        language = 'Python3';
        languageDetected = true;
      } else if (/#include\s*</i.test(viewLinesSnippet)) {
        language = 'C++';
        languageDetected = true;
      } else if (/\bdb\.[a-zA-Z0-9_]+\.(?:find|findOne|aggregate|insertOne|insertMany|updateOne|updateMany|deleteOne|deleteMany)\s*\(/.test(viewLinesSnippet)) {
        language = 'MongoDB';
        languageDialect = 'mongodb';
        languageDetected = true;
      } else if (/\bSELECT\b[\s\S]+\bFROM\b|\bCREATE\s+TABLE\b|\bINSERT\s+INTO\b|\bCREATE\s+(?:TRIGGER|PROCEDURE|FUNCTION)\b/i.test(viewLinesSnippet)) {
        language = 'SQL';
        languageDetected = true;
      }
    }

    if (!languageDetected) {
      const langSelect =
        document.querySelector('[role="combobox"][aria-haspopup="listbox"]') ||
        document.querySelector('div[class*="_language__select_"] [role="combobox"]') ||
        document.querySelector('#language-select') ||
        document.querySelector('.MuiSelect-select') ||
        document.querySelector('[data-testid="language-select"]');
      if (langSelect && langSelect.textContent) {
        const text = langSelect.textContent.trim();
        if (text && text.length < 30) {
          language = text;
          languageDialect = text.toLowerCase();
        }
      } else {
        const nativeSelect = document.querySelector(
          'select[id*="lang" i], select[class*="lang" i], select[aria-label*="language" i]'
        ) as HTMLSelectElement | null;
        const selectedText = nativeSelect?.selectedOptions?.[0]?.textContent?.trim();
        if (selectedText && selectedText.length < 30) {
          language = selectedText;
          languageDialect = selectedText.toLowerCase();
        }
      }
    } else if (statusModeText && statusModeText !== 'plain text') {
      languageDialect = statusModeText;
    }

    // Infer SQL dialect hints universally when UI label is generic 'SQL'
    if (language.toLowerCase().includes('sql') && (!languageDialect || languageDialect === 'sql')) {
      const pageHint = `${document.querySelector('#problem-statement')?.textContent || ''} ${viewLinesSnippet}`;
      if (/\bpl\/sql\b|\boracle\b|\bdbms_output\b/i.test(pageHint)) {
        languageDialect = 'plsql';
      } else if (/\bpostgresql\b|\bpostgres\b|\bplpgsql\b|\bserial\b|\bilike\b|\bstring_agg\b/i.test(pageHint)) {
        languageDialect = 'postgresql';
      } else if (/\bmysql\b|\bauto_increment\b|\bgroup_concat\b|\bdelimiter\s+\/\//i.test(pageHint)) {
        languageDialect = 'mysql';
      } else if (/\bsqlite\b|\bfull\s+outer\s+join\b/i.test(pageHint)) {
        languageDialect = 'sqlite';
      }
    }

    // 4. Editor Framework Attachment Detection
    const isMonaco = !!(document.querySelector('.monaco-workbench') || document.querySelector('.monaco-editor') || document.querySelector('#codechef-code-editor'));
    const isAce = !!(document.querySelector('#submit-ide-v2') || document.querySelector('.ace_editor'));
    const isCodeMirror = !!(document.querySelector('.cm-editor') || document.querySelector('.CodeMirror'));
    const editorAttached = isMonaco || isAce || isCodeMirror;
    const editorFramework = isMonaco
      ? 'VS Code Web (Monaco Workbench)'
      : isAce
      ? 'Ace Editor'
      : isCodeMirror
      ? 'CodeMirror'
      : 'Unknown Editor';

    // 5. Contest Detection
    const isContest = path.includes('/contest/') || path.includes('/contests/');

    // 6. Statement Extraction via Three-Tier Fallback
    let problemStatement = '';
    let inputFormat: string | undefined;
    let outputFormat: string | undefined;
    let constraints: string | undefined;
    const sampleCases: ExampleCaseDTO[] = [];
    let extractionSuccess = false;

    const statementContainer = CodeChefDOMResolver.query<HTMLElement>(
      '#problem-statement',
      'div[class*="_problemBodyContent_"], div[class*="_problemStatementWrapper_"], div[class*="_submit__container_"]',
      "//div[contains(@id, 'problem-statement') or contains(@class, 'problem-statement')]",
      'problem_container'
    );

    if (statementContainer) {
      extractionSuccess = true;
      const fullText = this.getCleanText(statementContainer);
      problemStatement = fullText;

      // Extract sections based on heading patterns (including inline <strong>/<p><strong>...</strong></p> blocks)
      const headings = Array.from(statementContainer.querySelectorAll('h2, h3, h4, strong, b'));
      headings.forEach((heading) => {
        const text = (heading.textContent || '').replace(/:\s*$/, '').trim().toLowerCase();
        if (!text || text.length > 50) return;

        let anchor: Element = heading;
        if ((heading.tagName === 'STRONG' || heading.tagName === 'B') && heading.parentElement) {
          const parentTag = heading.parentElement.tagName;
          const parentTxt = (heading.parentElement.textContent || '').trim().toLowerCase();
          if (['P', 'DIV'].includes(parentTag) && parentTxt.length <= text.length + 4) {
            anchor = heading.parentElement;
          }
        }

        let sectionText = '';
        let next = anchor.nextElementSibling;
        while (next && !['H2', 'H3', 'H4', 'HR'].includes(next.tagName)) {
          sectionText += '\n' + this.getCleanText(next);
          next = next.nextElementSibling;
        }
        sectionText = sectionText.trim();

        if (text.includes('input format') || text === 'input') {
          inputFormat = sectionText || inputFormat;
        } else if (text.includes('output format') || text === 'output' || text === 'expected output') {
          outputFormat = sectionText || outputFormat;
        } else if (text.includes('constraints')) {
          constraints = sectionText || constraints;
        }
      });

      // Extract Sample Test Cases without breaking classic CP table/column layouts,
      // while avoiding false pairing of type-signature/template <pre> blocks on OOP/HLD labs
      const getPrecedingLabel = (el: Element): string => {
        let cur: Element | null = el.previousElementSibling;
        for (let hop = 0; hop < 3 && cur; hop++) {
          const txt = (cur.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
          if (txt && txt.length <= 60) return txt;
          cur = cur.previousElementSibling;
        }
        const parentPrev = el.parentElement?.previousElementSibling;
        const pTxt = (parentPrev?.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
        return pTxt.length <= 60 ? pTxt : '';
      };

      const isExplicitInputLabel = (lbl: string): boolean =>
        /^(?:sample\s*)?input(?:\s*\d+)?\s*:?$/.test(lbl) || /\bsample\s+input\b/.test(lbl);
      const isExplicitOutputLabel = (lbl: string): boolean =>
        /^(?:sample\s*)?output(?:\s*\d+)?\s*:?$/.test(lbl) || /\bsample\s+output\b/.test(lbl);
      const isCodeSnippetPre = (el: Element): boolean =>
        /language-(?:java|cpp|c|python|py|js|javascript|ts|typescript|sql|json|xml|html|css)/i.test(el.className || '');

      const preTags = Array.from(statementContainer.querySelectorAll('pre'));
      for (let i = 0; i < preTags.length; i++) {
        const pre = preTags[i];
        const lbl = getPrecedingLabel(pre);
        if (isExplicitInputLabel(lbl) && i + 1 < preTags.length) {
          const nextPre = preTags[i + 1];
          const nextLbl = getPrecedingLabel(nextPre);
          if (isExplicitOutputLabel(nextLbl) || !isCodeSnippetPre(nextPre)) {
            const inputContent = pre.textContent?.trim() || '';
            const outputContent = nextPre.textContent?.trim() || '';
            if (inputContent && outputContent) {
              sampleCases.push({
                input: inputContent,
                output: outputContent,
                explanation: `Sample test case ${sampleCases.length + 1}`,
              });
              i++;
            }
          }
        }
      }

      // Classic CodeChef fallback: table/column layouts with Input/Output sections and plain <pre> tags
      if (sampleCases.length === 0 && /\b(sample\s*(?:input|output|test)|input\s*format)\b/i.test(fullText)) {
        const plainPres = preTags.filter((p) => !isCodeSnippetPre(p));
        if (plainPres.length >= 2) {
          for (let i = 0; i < plainPres.length - 1; i += 2) {
            const inputContent = plainPres[i].textContent?.trim() || '';
            const outputContent = plainPres[i + 1].textContent?.trim() || '';
            if (inputContent && outputContent) {
              sampleCases.push({
                input: inputContent,
                output: outputContent,
                explanation: `Sample test case ${Math.floor(i / 2) + 1}`,
              });
            }
          }
        } else if (plainPres.length === 1) {
          const content = plainPres[0].textContent?.trim() || '';
          const parts = content.split(/output/i);
          if (parts.length === 2) {
            sampleCases.push({
              input: parts[0].replace(/input/i, '').trim(),
              output: parts[1].trim(),
              explanation: 'Sample test case 1',
            });
          }
        }
      }

      // Single Expected Output block fallback (e.g. SQL schema tables + box Expected Output, or OOP Expected Output)
      if (sampleCases.length === 0) {
        const expectedPre = preTags.find((pre) => {
          const lbl = getPrecedingLabel(pre);
          return isExplicitOutputLabel(lbl) || /\bexpected\s+output\b/.test(lbl);
        });
        const expectedText = expectedPre?.textContent?.trim() || outputFormat?.trim() || '';
        if (expectedText) {
          const schemaTables = Array.from(statementContainer.querySelectorAll('table'))
            .filter((t) => !t.querySelector('pre, table'))
            .map((t) => this.getCleanText(t))
            .filter(Boolean);
          const inputSummary = schemaTables.length > 0
            ? schemaTables.join('\n\n')
            : (inputFormat || 'See problem statement fixture/data preparation');
          sampleCases.push({
            input: inputSummary.slice(0, 8000),
            output: expectedText.slice(0, 8000),
            explanation: 'Expected output from problem statement',
          });
        }
      }
    }

    // 7. Passively extract mounted visible Tests / Test Results context without switching UI tabs
    let testCasesContext: string | undefined;
    try {
      const testsPanel = document.querySelector('#vertical-tab-panel-1') as HTMLElement | null;
      const altResults = document.querySelector('[class*="test-results" i], [class*="_testResults" i]') as HTMLElement | null;
      const candidates = [testsPanel, altResults].filter(
        (el): el is HTMLElement =>
          Boolean(el && !el.hidden && (el.innerText || el.textContent || '').trim().length > 15)
      );
      if (candidates.length > 0) {
        const cleaned = candidates
          .map((el) => this.getCleanText(el))
          .filter(Boolean)
          .join('\n\n')
          .trim();
        if (cleaned && !/^(?:no tests? run yet|click run|running\.\.\.)$/i.test(cleaned)) {
          testCasesContext = cleaned.slice(0, 6000);
        }
      }
    } catch {}

    return {
      platform: 'CodeChef',
      problemCode,
      courseId: courseId || undefined,
      problemTitle: problemTitle || (problemCode ? `Problem: ${problemCode}` : 'CodeChef Problem'),
      url,
      language,
      languageDialect,
      activeFileName,
      isContest,
      isPractice: !isContest,
      editorAttached,
      editorFramework,
      timestamp: Date.now(),
      problemStatement: problemStatement || (problemTitle ? `Solve problem: ${problemTitle}` : undefined),
      inputFormat,
      outputFormat,
      constraints,
      sampleCases: sampleCases.length > 0 ? sampleCases : undefined,
      testCasesContext,
      extractionSuccess,
    };
  }
}
