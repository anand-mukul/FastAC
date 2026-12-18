import { codeToHtml } from "shiki";

export type ShowcaseLanguage = "cpp" | "java" | "sql";

export async function highlightCodeServer(
  code: string,
  lang: ShowcaseLanguage
): Promise<string> {
  const html = await codeToHtml(code.trimEnd(), {
    lang,
    theme: "vesper",
  });
  return html;
}
