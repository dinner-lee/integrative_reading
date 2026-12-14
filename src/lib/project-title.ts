/** 개인 프로젝트 제목 규칙(브라우저·서버 공용). 설명은 ./project.ts */
export const UNTITLED = "제목없음";
export const PROJECT_TITLE_MAX = 30;
export const PROJECT_MAX = 10;

/** 1위 질문 → 프로젝트 제목. 비면 「제목없음」, 길면 30자에서 자르고 「…」 */
export function projectTitle(question: string | null | undefined): string {
  const t = Array.from((question ?? "").replace(/\s+/g, " ").trim());
  if (!t.length) return UNTITLED;
  return t.length > PROJECT_TITLE_MAX ? t.slice(0, PROJECT_TITLE_MAX - 1).join("") + "…" : t.join("");
}
