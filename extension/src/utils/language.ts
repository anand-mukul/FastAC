/**
 * FastAC — Programming Language Normalization Utility
 * 
 * Provides unified, robust language normalization across all frontend components,
 * eliminating typos (such as 'cp+') and ensuring seamless API schema compatibility.
 */

export type CanonicalLanguage =
  | 'cpp'
  | 'python'
  | 'java'
  | 'c'
  | 'javascript'
  | 'typescript'
  | 'go'
  | 'sql'
  | 'html'
  | 'css'
  | 'csharp';

/**
 * Normalizes any freeform or platform language string to a canonical backend language id.
 * Handles variants like "C++", "c++", "cp+", "c+", "C++20", "Python 3", "PyPy", etc.
 */
export function normalizeLanguage(lang?: string | null): CanonicalLanguage {
  if (!lang) return 'cpp';
  const clean = lang.trim().toLowerCase();

  // C++ variants
  if (
    clean.includes('c++') ||
    clean.includes('cpp') ||
    clean.includes('cp+') ||
    clean.includes('c+') ||
    clean.includes('cplusplus') ||
    clean.includes('c_cpp') ||
    clean.startsWith('c++') ||
    clean.startsWith('cpp')
  ) {
    return 'cpp';
  }

  // C# / .NET / ASP.NET variants (check before bare C)
  if (
    clean.includes('c#') ||
    clean.includes('csharp') ||
    clean.includes('c-sharp') ||
    clean.includes('c_sharp') ||
    clean === 'cs' ||
    clean.endsWith('.cs') ||
    clean.includes('dotnet') ||
    clean.includes('.net') ||
    clean.includes('aspnet') ||
    clean.includes('asp.net')
  ) {
    return 'csharp';
  }

  // Python variants
  if (clean.includes('python') || clean.includes('py') || clean.includes('pypy')) {
    return 'python';
  }

  // Java variants (must not match javascript)
  if (clean.includes('java') && !clean.includes('javascript')) {
    return 'java';
  }

  // TypeScript variants (must check before JavaScript)
  if (clean.includes('typescript') || clean === 'ts' || clean === 'tsx' || clean.endsWith('.ts') || clean.endsWith('.tsx')) {
    return 'typescript';
  }

  // JavaScript variants
  if (
    clean.includes('javascript') ||
    clean === 'js' ||
    clean === 'jsx' ||
    clean.includes('node')
  ) {
    return 'javascript';
  }

  // SQL / HTML / CSS
  if (clean.includes('sql')) {
    return 'sql';
  }
  if (clean.includes('html') || clean === 'htm') {
    return 'html';
  }
  if (clean.includes('css') || clean.includes('scss')) {
    return 'css';
  }

  // C language
  if (clean === 'c' || clean.startsWith('c ') || clean.includes('(gcc)')) {
    return 'c';
  }

  // Go variants
  if (clean.includes('go') || clean.includes('golang')) {
    return 'go';
  }

  // Fallback default
  return 'cpp';
}

/**
 * Infers the target file name from code declarations (Java, React/TypeScript, Python)
 */
export function inferTargetFilename(code: string, currentLang?: string): string | null {
  if (!code) return null;
  const canonical = currentLang ? normalizeLanguage(currentLang) : null;

  // Java: only infer .java when current language is Java (or unset with clear Java syntax),
  // and prioritize explicit `public class/interface/enum/record` over earlier package-private helpers.
  const looksJava =
    canonical === 'java' ||
    (!canonical && /\b(?:public\s+static\s+void\s+main|import\s+java\.|package\s+[a-z0-9_.]+;)/i.test(code));
  if (looksJava) {
    const publicJavaMatch = code.match(
      /\bpublic\s+(?:final\s+|abstract\s+)?(?:class|interface|enum|record)\s+([A-Za-z0-9_]+)/
    );
    if (publicJavaMatch?.[1]) {
      return `${publicJavaMatch[1]}.java`;
    }
    const javaMatch = code.match(/(?:^|\n)\s*(?:final\s+|abstract\s+)?(?:class|interface|enum|record)\s+([A-Za-z0-9_]+)/);
    if (javaMatch?.[1]) {
      return `${javaMatch[1]}.java`;
    }
  }

  // C# (.cs)
  const looksCSharp =
    canonical === 'csharp' ||
    (!canonical && /\b(?:using\s+System\b|namespace\s+[A-Z][A-Za-z0-9_.]+\s*[;{]|\[ApiController\]|WebApplication\.CreateBuilder)/.test(code));
  if (looksCSharp) {
    const publicCsMatch = code.match(
      /\bpublic\s+(?:partial\s+|abstract\s+|static\s+|sealed\s+)*(?:class|interface|record|enum|struct)\s+([A-Za-z0-9_]+)/
    );
    if (publicCsMatch?.[1]) {
      return `${publicCsMatch[1]}.cs`;
    }
    const csMatch = code.match(
      /(?:^|\n)\s*(?:internal\s+|partial\s+|abstract\s+|static\s+|sealed\s+)*(?:class|interface|record|enum|struct)\s+([A-Za-z0-9_]+)/
    );
    if (csMatch?.[1]) {
      return `${csMatch[1]}.cs`;
    }
    if (/\bWebApplication\.CreateBuilder\b|\bstatic\s+(?:async\s+)?(?:Task(?:<int>)?|int|void)\s+Main\s*\(/.test(code)) {
      return 'Program.cs';
    }
  }

  // React / TypeScript
  if (!canonical || canonical === 'typescript' || canonical === 'javascript') {
    const reactMatch = code.match(
      /(?:export\s+default\s+(?:function|class)\s+([A-Za-z0-9_]+)|const\s+([A-Za-z0-9_]+)\s*:\s*React\.FC)/
    );
    const reactName = reactMatch ? reactMatch[1] || reactMatch[2] : null;
    if (reactName) {
      return `${reactName}.${canonical === 'javascript' ? 'jsx' : 'tsx'}`;
    }
  }

  // Python: class UserService -> user_service.py
  if (canonical === 'python') {
    const pyMatch = code.match(/(?:^|\n)class\s+([A-Za-z0-9_]+)/);
    if (pyMatch?.[1]) {
      const snake = pyMatch[1].replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
      return `${snake}.py`;
    }
  }

  return null;
}

/**
 * Returns user-facing capitalized display label (e.g., 'C++', 'Python', 'Java')
 */
export function getLanguageDisplayName(lang?: string | null): string {
  const canonical = normalizeLanguage(lang);
  switch (canonical) {
    case 'cpp':
      return 'C++';
    case 'python':
      return 'Python';
    case 'java':
      return 'Java';
    case 'c':
      return 'C';
    case 'javascript':
      return 'JavaScript';
    case 'typescript':
      return 'TypeScript';
    case 'go':
      return 'Go';
    case 'sql':
      return 'SQL';
    case 'html':
      return 'HTML';
    case 'css':
      return 'CSS';
    case 'csharp':
      return 'C#';
    default:
      return 'C++';
  }
}

/**
 * Returns standard file extension for the given language
 */
export function getLanguageExtension(lang?: string | null): string {
  const canonical = normalizeLanguage(lang);
  switch (canonical) {
    case 'cpp':
      return 'cpp';
    case 'python':
      return 'py';
    case 'java':
      return 'java';
    case 'c':
      return 'c';
    case 'javascript':
      return 'js';
    case 'typescript':
      return 'ts';
    case 'go':
      return 'go';
    case 'sql':
      return 'sql';
    case 'html':
      return 'html';
    case 'css':
      return 'css';
    case 'csharp':
      return 'cs';
    default:
      return 'cpp';
  }
}

