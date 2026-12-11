import { SENTENCE_MODEL } from "./word-sentences";

const cache = new Map<string, string[]>();
const pending = new Map<string, Promise<string[] | null>>();

export function cleanSuggestions(raw: unknown[], context: string) {
  const anchors = (context.toLowerCase().match(/[가-힣a-z]{2,}/g) ?? []).flatMap((word) => {
    const stem = word.replace(/(으로|에서|에게|하는|한|은|는|이|가|을|를|의|와|과|도|에)$/, "");
    return stem.length >= 2 ? [stem] : [];
  });
  const specific = anchors.filter((a) => !/^(ai|인공지능|상황|회사|학교|학생|사람|과정|문제|사용|확인|기준|개발|안전|평가|어떻게|무엇|위한|있는|수있다)$/.test(a));
  const relevant = specific.length ? specific : anchors;
  const seen = new Set<string>();
  return raw.flatMap((item) => {
    if (typeof item !== "string") return [];
    const value = item.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, "").trim().replace(/\s+/g, " ");
    const words = value.split(" ");
    if (words.length < 2 || words.length > 3 || value.length > 40 || !words.every((w) => /^[가-힣a-zA-Z0-9]{2,12}$/.test(w))) return [];
    if (/(무엇|어떻게|왜|검색어|키워드|예시|관련|대한|입니다|합니다|있을까|할까|것이다|삭제)/.test(value)) return [];
    if (!relevant.some((a) => value.toLowerCase().includes(a))) return [];
    const key = value.replace(/\s/g, "").toLowerCase();
    if (seen.has(key)) return [];
    seen.add(key);
    return [value];
  }).slice(0, 8);
}

export async function aiSearchSuggestions(input: { topic: string; focus: string; questions: string }) {
  if (process.env.NODE_ENV === "production") return null;
  const key = JSON.stringify(input);
  if (cache.has(key)) return cache.get(key)!;
  if (pending.has(key)) return pending.get(key)!;
  const work = (async () => {
    try {
      const base = "http://127.0.0.1:11434";
      const gathered: unknown[] = [];
      for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(`${base}/api/chat`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(45000),
        body: JSON.stringify({ model: SENTENCE_MODEL, stream: false, think: false,
          format: { type: "object", properties: { searches: { type: "array", items: { type: "string" } } }, required: ["searches"] },
          options: { temperature: attempt ? 0.7 : 0.4, num_predict: 700 },
          messages: [
            { role: "system", content: "한국 뉴스 검색을 돕는다. 설명 없이 JSON 검색어 배열만 출력한다." },
            { role: "user", content: `화제: ${input.topic}\n상황: ${input.focus}\n질문: ${input.questions}\n위 화제와 직접 관련된 뉴스 검색어 12개를 만들어라. 각각 띄어쓰기로 구분된 2~3낱말의 자연스러운 명사 조합이다. 화제의 핵심 낱말을 포함하고 서로 다르게 쓴다. 문장이나 질문은 쓰지 않는다. 예: AI 설계 책임, 건축 구조 안전. JSON 형식: {"searches":["검색어", ...]}` },
          ],
        }),
      });
      if (!response.ok) return null;
      const data = await response.json() as { message?: { content?: string } };
      const parsed = JSON.parse(data.message?.content ?? "{}") as { searches?: unknown };
      if (Array.isArray(parsed.searches)) gathered.push(...parsed.searches);
      const result = cleanSuggestions(gathered, Object.values(input).join(" "));
      if (result.length < 6) continue;
      if (cache.size >= 200) cache.delete(cache.keys().next().value!);
      cache.set(key, result);
      return result;
      }
      return null;
    } catch { return null; }
  })();
  pending.set(key, work);
  try { return await work; } finally { pending.delete(key); }
}
