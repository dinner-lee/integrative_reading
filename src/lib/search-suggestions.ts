import { aiChain } from "./ai-providers";

const cache = new Map<string, { suggestions: string[]; provider: string }>();
const pending = new Map<string, Promise<{ suggestions: string[]; provider: string } | null>>();

const PARTICLE = /(으로|에서|에게|하는|한|은|는|이|가|을|를|의|와|과|도|에|들)$/;
const GENERIC = /^(ai|인공지능|상황|회사|학교|학생|사람|과정|문제|사용|확인|기준|개발|안전|평가|어떻게|무엇|위한|있는|수있다|누가|어떤|무엇인가|해야|하는가)$/;

/** 낱말 줄기(조사 떼기) */
const stems = (text: string) => (text.toLowerCase().match(/[가-힣a-z0-9]{2,}/g) ?? []).map((w) => w.replace(PARTICLE, "")).filter((w) => w.length >= 2);

/**
 * 모델이 낸 검색어 거르기: 2~3낱말만(4낱말 이상·한 낱말 빼기), 문장·질문 말투 빼기,
 * 화제·상황·질문의 구체적인 낱말(「AI」「안전」 같은 흔한 말 말고)과 하나 이상 겹치는 것만, 띄어쓰기 무시 중복 빼기.
 */
export function cleanSuggestions(raw: unknown[], context: string) {
  const anchors = stems(context);
  const specific = anchors.filter((a) => !GENERIC.test(a));
  const relevant = specific.length ? specific : anchors;
  // 앞부분이 2글자 이상 같으면 같은 낱말로 본다(책임 ↔ 책임져야, 설계 ↔ 설계한)
  const related = (w: string) => relevant.some((a) => { const n = Math.min(a.length, w.length); return n >= 2 && a.slice(0, n) === w.slice(0, n); });
  const seen = new Set<string>();
  return raw.flatMap((item) => {
    if (typeof item !== "string") return [];
    const value = item.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, "").replace(/["'「」]/g, "").trim().replace(/\s+/g, " ");
    const words = value.split(" ");
    if (words.length < 2 || words.length > 3 || value.length > 30 || !words.every((w) => /^[가-힣a-zA-Z0-9]{1,12}$/.test(w))) return [];
    if (/(무엇|어떻게|왜|검색어|키워드|예시|관련|대한|입니다|합니다|있을까|할까|것이다|삭제|하는가|인가)/.test(value)) return [];
    if (!words.some((w) => related(w.toLowerCase().replace(PARTICLE, "")))) return [];
    const key = value.replace(/\s/g, "").toLowerCase();
    if (seen.has(key)) return [];
    seen.add(key);
    return [value];
  }).slice(0, 8);
}

export function suggestionPrompt(input: { topic: string; focus: string; questions: string }) {
  return [
    input.topic && `화제: ${input.topic}`,
    input.focus && `상황: ${input.focus}`,
    input.questions && `계획 질문: ${input.questions}`,
    "",
    "위 화제·상황·질문을 조사할 한국 뉴스 검색어 10개를 만들어라.",
    "- 각 검색어는 띄어쓰기로 나눈 2~3낱말의 명사 묶음이다(예: AI 설계 책임, 건축 구조 안전 검증).",
    "- 화제·상황·질문에 나온 구체적인 낱말을 하나 이상 넣는다. 관계없는 분야는 쓰지 않는다.",
    "- 문장·질문·설명은 쓰지 않는다. 서로 겹치지 않게 다양한 관점(원인, 책임, 제도, 사례, 영향)으로.",
    "JSON {\"searches\": [\"검색어\", ...]} 으로만 답한다.",
  ].filter((x, i, a) => x || a[i - 1]).join("\n");
}

/** AI 추천 검색어 6~8개(공급자 사슬). 4개도 못 채우면 null(화면은 규칙 기반 낱말로) */
export async function aiSearchSuggestions(input: { topic: string; focus: string; questions: string }, opts: { fetcher?: typeof fetch } = {}) {
  const key = JSON.stringify(input);
  if (cache.has(key)) return cache.get(key)!;
  if (pending.has(key)) return pending.get(key)!;
  const context = Object.values(input).join(" ");
  const work = (async () => {
    const gathered: string[] = [];
    let provider = "";
    for (let attempt = 0; attempt < 2 && gathered.length < 6; attempt++) {
      const r = await aiChain([
        { role: "system", content: "한국 뉴스 검색을 돕는다. 설명 없이 JSON 검색어 배열만 출력한다." },
        { role: "user", content: suggestionPrompt(input) },
      ], (data) => {
        const list = data && typeof data === "object" && Array.isArray((data as { searches?: unknown }).searches) ? (data as { searches: unknown[] }).searches : [];
        const ok = cleanSuggestions(list, context);
        return ok.length >= 3 ? ok : null;
      }, { task: "search-suggestions", fetcher: opts.fetcher, temperature: attempt ? 0.7 : 0.4, maxTokens: 700,
        schema: { type: "object", properties: { searches: { type: "array", items: { type: "string" } } }, required: ["searches"] } });
      if (!r) continue;
      provider ||= r.provider;
      gathered.splice(0, gathered.length, ...cleanSuggestions([...gathered, ...r.value], context));
    }
    if (gathered.length < 4) return null;
    const out = { suggestions: gathered, provider };
    if (gathered.length >= 6) {
      if (cache.size >= 200) cache.delete(cache.keys().next().value!);
      cache.set(key, out);
    }
    return out;
  })();
  pending.set(key, work);
  try { return await work; } finally { pending.delete(key); }
}
