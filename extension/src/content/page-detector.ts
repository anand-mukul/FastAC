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
  /**
   * Cascading query: Stable ID -> Wildcard CSS Module -> XPath / Tree Traversal
   */
  public static query<T extends HTMLElement = HTMLElement>(
    tier1Selector: string,
    tier2Selector: string,
    tier3XPathOrPredicate?: string | ((el: HTMLElement) => boolean)
  ): T | null {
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
      "//button[contains(normalize-space(.), 'Run') or contains(normalize-space(.), 'Compile')]"
    );
  }

  public static getSubmitButton(): HTMLButtonElement | null {
    return this.query<HTMLButtonElement>(
      'button#submit_btn',
      'button[class*="_submit__btn_"], [data-cy="submit-btn"]',
      "//button[contains(normalize-space(.), 'Submit')]"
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
   * Extracts clean text from an HTML element, stripping script, style, and comments
   */
  private static getCleanText(el: Element): string {
    const clone = el.cloneNode(true) as HTMLElement;
    const toRemove = clone.querySelectorAll('script, style, svg, button, nav, noscript');
    toRemove.forEach((node) => node.remove());
    return (clone.textContent || '').replace(/\s+/g, ' ').trim();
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
      // Strictly ignore elements within Monaco/VS Code workbench, Ace editor, tab headers, or accordions
      if (
        el.closest(
          '.monaco-workbench, .monaco-editor, .ace_editor, button, [role="tab"], [role="tablist"], nav, .MuiAccordion-root, [class*="titlebar"], [class*="menubar"]'
        )
      ) {
        return null;
      }
      const txt = (el.textContent || '').trim();
      return txt && !isBadTitle(txt) ? txt : null;
    };

    // Tier 1: Primary - Scope directly to #problem-statement h3 / h2 (where CodeChef puts the problem heading)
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

    // 3. Extract active language with deep Monaco tab and breadcrumb awareness
    let language = 'C++';
    const activeEditor = document.querySelector('.monaco-editor') as HTMLElement | null;
    const activeUri = activeEditor?.dataset?.uri || '';
    const inputAreaLabel = document.querySelector('.monaco-editor textarea.inputarea')?.getAttribute('aria-label') || '';
    const breadcrumbText = document.querySelector('.monaco-breadcrumbs, .monaco-breadcrumb-item, .breadcrumbs-container')?.textContent || '';

    // Check open tabs for file extensions in course labs
    const openTabs = Array.from(document.querySelectorAll('.tabs-container .tab'));
    const tabNames = openTabs.map(
      (t) => t.getAttribute('data-resource-name') || t.getAttribute('aria-label') || (t as HTMLElement).innerText || ''
    ).join(' ');

    const combinedFileSignals = `${activeUri} ${inputAreaLabel} ${breadcrumbText} ${tabNames}`.toLowerCase();
    const viewLinesSnippet = (document.querySelector('.monaco-editor .view-lines')?.textContent || '').slice(0, 500);

    if (
      combinedFileSignals.includes('.java') ||
      /package\s+[a-zA-Z0-9_\.]+;|import\s+java\.|@service|@springboot/i.test(viewLinesSnippet)
    ) {
      language = 'Java';
    } else if (
      combinedFileSignals.includes('.py') ||
      /def\s+[a-zA-Z0-9_]+\s*\(|import\s+sys/i.test(viewLinesSnippet)
    ) {
      language = 'Python3';
    } else if (
      combinedFileSignals.includes('.cpp') ||
      combinedFileSignals.includes('.cc') ||
      /#include\s*</i.test(viewLinesSnippet)
    ) {
      language = 'C++';
    } else {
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
        }
      }
    }

    // 4. Editor Framework Attachment Detection
    const isMonaco = !!(document.querySelector('.monaco-workbench') || document.querySelector('.monaco-editor') || document.querySelector('#codechef-code-editor'));
    const isAce = !!(document.querySelector('#submit-ide-v2') || document.querySelector('.ace_editor'));
    const editorAttached = isMonaco || isAce;
    const editorFramework = isMonaco ? 'VS Code Web (Monaco Workbench)' : isAce ? 'Ace Editor' : 'Unknown Editor';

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
      'div[class*="_problemBodyContent_"], div[class*="_problemStatementWrapper_"], div[class*="_labView_"], div[class*="_submit__container_"]',
      "//div[contains(@id, 'problem-statement') or contains(@class, 'problem-statement')]"
    );

    if (statementContainer) {
      extractionSuccess = true;
      const fullText = this.getCleanText(statementContainer);
      problemStatement = fullText;

      // Extract sections based on heading patterns
      const headings = Array.from(statementContainer.querySelectorAll('h2, h3, h4, strong, b'));
      headings.forEach((heading) => {
        const text = (heading.textContent || '').trim().toLowerCase();
        let sectionText = '';
        let next = heading.nextElementSibling;
        while (next && !['H2', 'H3', 'H4'].includes(next.tagName)) {
          sectionText += ' ' + this.getCleanText(next);
          next = next.nextElementSibling;
        }
        sectionText = sectionText.trim();

        if (text.includes('input format') || text === 'input') {
          inputFormat = sectionText || undefined;
        } else if (text.includes('output format') || text === 'output') {
          outputFormat = sectionText || undefined;
        } else if (text.includes('constraints')) {
          constraints = sectionText || undefined;
        }
      });

      // Extract Sample Test Cases
      const preTags = Array.from(statementContainer.querySelectorAll('pre'));
      if (preTags.length >= 2) {
        for (let i = 0; i < preTags.length - 1; i += 2) {
          const inputContent = preTags[i].textContent?.trim() || '';
          const outputContent = preTags[i + 1].textContent?.trim() || '';
          if (inputContent && outputContent) {
            sampleCases.push({
              input: inputContent,
              output: outputContent,
              explanation: `Sample test case ${Math.floor(i / 2) + 1}`,
            });
          }
        }
      } else if (preTags.length === 1) {
        const content = preTags[0].textContent?.trim() || '';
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

    return {
      platform: 'CodeChef',
      problemCode,
      courseId: courseId || undefined,
      problemTitle: problemTitle || (problemCode ? `Problem: ${problemCode}` : 'CodeChef Problem'),
      url,
      language,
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
      extractionSuccess,
    };
  }
}
