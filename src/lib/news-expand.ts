import { aiChain } from "./ai-providers";
import { cleanSynonyms } from "./news-search";

/**
 * 뉴스 검색 낱말마다 비슷한 말 2~3개(로컬 AI). 화면은 3초만 기다린다 — 늦은 답도 버리지 않고 캐시에 넣어 다음 검색 때 쓴다.
 * 3초 제한은 aiChain 밖에서 건다: aiChain 안에서 시간 초과가 나면 ollama 가 180초 쉬게 되어 다른 기능(문장 만들기·추천 검색어)의 로컬 AI 까지 꺼진다.
 */
type Syn = Record<string, string[]>;
const cache = new Map<string, Syn>();
const pending = new Map<string, Promise<Syn | null>>();
export const EXPAND_WAIT_MS = 3000;

function ask(words: string[]): Promise<Syn | null> {
  const key = words.join("\n");
  if (pending.has(key)) return pending.get(key)!;
  const work = aiChain([
    { role: "system", content: "한국어 뉴스 검색을 돕는다. 설명 없이 JSON 만 출력한다." },
    { role: "user", content: `「${words.join(" ")}」 을 찾는 뉴스 검색어다. 이 뜻에 맞게, 낱말마다 뉴스 기사에서 그 낱말 대신 쓰일 수 있는 같은 뜻의 말(명사) 2~3개를 만들어라. 원래 낱말, 반대말, 뜻이 다른 말은 빼라.\n예: 학교 → 교육기관, 학원 / 위험 → 위협, 우려 / 직원 → 근로자, 종사자\n낱말: ${words.join(", ")}\nJSON {"words": {"낱말": ["같은 뜻의 말", ...]}}` },
  ], (data) => {
    const raw = data && typeof data === "object" ? (data as { words?: Record<string, unknown> }).words : null;
    if (!raw || typeof raw !== "object") return null;
    const out: Syn = {};
    for (const w of words) { const c = cleanSynonyms(w, raw[w]); if (c.length) out[w] = c; }
    return Object.keys(out).length ? out : null;
  }, { task: "news-expand", only: ["ollama"], temperature: 0.2, maxTokens: 300, localTimeoutMs: 20_000,
    schema: { type: "object", properties: { words: { type: "object", additionalProperties: { type: "array", items: { type: "string" } } } }, required: ["words"] } })
    .then((r) => {
      if (r) { if (cache.size >= 300) cache.delete(cache.keys().next().value!); cache.set(key, r.value); }
      return r?.value ?? null;
    })
    .finally(() => pending.delete(key));
  pending.set(key, work);
  return work;
}

/** 캐시에 있으면 바로, 없으면 3초까지 기다린다. reason: timeout(늦음 — 뒤에서 계속 만들어 캐시에 넣음) · fail(AI 가 못 냄) */
export async function expandWords(words: string[], wait = EXPAND_WAIT_MS): Promise<{ syn: Syn | null; reason: "timeout" | "fail" | null; cached: boolean }> {
  const key = words.join("\n");
  if (cache.has(key)) return { syn: cache.get(key)!, reason: null, cached: true };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"timeout">((r) => { timer = setTimeout(() => r("timeout"), wait); });
  const r = await Promise.race([ask(words), late]).finally(() => clearTimeout(timer));
  if (r === "timeout") return { syn: null, reason: "timeout", cached: false };
  return { syn: r, reason: r ? null : "fail", cached: false };
}
