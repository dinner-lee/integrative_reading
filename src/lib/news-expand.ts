import { aiChain } from "./ai-providers";
import { cleanSynonyms } from "./news-search";

/**
 * 뉴스 검색어의 낱말을 같은 뜻으로 바꿔 쓸 말(로컬 AI). 화면은 원래 검색 결과를 먼저 보여 주고, 이 답이 오면 그 말로 찾은 기사를 아래에 덧붙인다.
 * 1) 큰 모델(qwen2.5:7b)에 검색어 전체 문맥을 주고 「바꿔도 뜻이 같은 쌍」만 묻는다(최대 10초).
 * 2) 큰 모델이 없거나 늦거나 못 내면 작은 기본 모델(낱말별, 최대 3초)로 되돌아가고 model: "small" 로 알린다.
 * 시간 제한은 aiChain 밖에서 건다: aiChain 안에서 시간 초과가 나면 ollama 가 180초 쉬게 되어 다른 기능의 로컬 AI 까지 꺼진다. 늦은 답은 캐시에 넣어 다음 검색에 쓴다.
 */
type Syn = Record<string, string[]>;
type Model = "big" | "small";
const BIG = process.env.NEWS_EXPAND_MODEL || "qwen2.5:7b";
const cache = new Map<string, Syn>();
const pending = new Map<string, Promise<Syn | null>>();
export const BIG_WAIT_MS = 10_000;
export const SMALL_WAIT_MS = 3000;

const SYSTEM = { role: "system" as const, content: "한국어 뉴스 검색을 돕는다. 설명 없이 JSON 만 출력한다." };

function bigPrompt(phrase: string, words: string[]) {
  return `뉴스 검색어: 「${phrase}」 (낱말: ${words.join(", ")})
이 검색어와 같은 뜻의 기사를 더 찾으려 한다. 낱말 하나를, 뉴스 기사에서 그 자리에 같은 뜻으로 흔히 바꿔 쓰는 말로 바꾼 쌍을 0~6개 적어라(회사→기업, 대책→방안 같은 흔한 동의어 포함).
- 바꿔도 검색어 전체 뜻이 그대로여야 한다. 더 넓은 말(상위 개념)·관련만 있는 말·반대말 금지.
- 확신이 없으면 그 낱말은 적지 않는다.
예: 「학교 폭력 대책」 → [{"from":"폭력","to":"괴롭힘"},{"from":"대책","to":"방안"},{"from":"대책","to":"대응책"}]
JSON {"swaps": [{"from": "낱말", "to": "바꿀 말"}]}`;
}
function smallPrompt(phrase: string, words: string[]) {
  return `「${phrase}」 을 찾는 뉴스 검색어다. 이 뜻에 맞게, 낱말마다 뉴스 기사에서 그 낱말 대신 쓰일 수 있는 같은 뜻의 말(명사) 2~3개를 만들어라. 원래 낱말, 반대말, 뜻이 다른 말은 빼라.
예: 학교 → 교육기관, 학원 / 위험 → 위협, 우려 / 직원 → 근로자, 종사자
낱말: ${words.join(", ")}
JSON {"words": {"낱말": ["같은 뜻의 말", ...]}}`;
}

/** 모델 답(쌍 목록 또는 낱말별 목록) → 낱말별 바꿔 쓸 말(거른 것). 하나도 없으면 null */
export function toSyn(words: string[], data: unknown): Syn | null {
  const out: Syn = {};
  const d = (data && typeof data === "object" ? data : {}) as { swaps?: unknown; words?: Record<string, unknown> };
  if (Array.isArray(d.swaps)) {
    for (const w of words) out[w] = cleanSynonyms(w, d.swaps.filter((x): x is { from: string; to: string } => !!x && typeof x === "object" && (x as { from?: unknown }).from === w).map((x) => x.to));
  } else if (d.words && typeof d.words === "object") {
    for (const w of words) out[w] = cleanSynonyms(w, d.words[w]);
  }
  for (const w of Object.keys(out)) if (!out[w].length) delete out[w];
  return Object.keys(out).length ? out : null;
}

function ask(model: Model, phrase: string, words: string[]): Promise<Syn | null> {
  const key = `${model}\n${phrase}\n${words.join("\n")}`;
  if (pending.has(key)) return pending.get(key)!;
  const work = aiChain([SYSTEM, { role: "user", content: model === "big" ? bigPrompt(phrase, words) : smallPrompt(phrase, words) }], (data) => toSyn(words, data), {
    task: `news-expand-${model}`, only: ["ollama"], temperature: model === "big" ? 0.1 : 0.2, maxTokens: 300, localTimeoutMs: 60_000,
    ...(model === "big" ? { localModel: BIG } : {}),
    schema: model === "big"
      ? { type: "object", properties: { swaps: { type: "array", items: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } }, required: ["from", "to"] } } }, required: ["swaps"] }
      : { type: "object", properties: { words: { type: "object", additionalProperties: { type: "array", items: { type: "string" } } } }, required: ["words"] },
  })
    .then((r) => {
      if (r) { if (cache.size >= 300) cache.delete(cache.keys().next().value!); cache.set(key, r.value); }
      return r?.value ?? null;
    })
    .finally(() => pending.delete(key));
  pending.set(key, work);
  return work;
}

async function race(p: Promise<Syn | null>, ms: number): Promise<Syn | null | "timeout"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"timeout">((r) => { timer = setTimeout(() => r("timeout"), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/** 큰 모델이 이 맥에 있는지(1분 캐시) */
let bigSeen: { at: number; ok: boolean } | null = null;
async function hasBig() {
  if (bigSeen && Date.now() - bigSeen.at < 60_000) return bigSeen.ok;
  const base = process.env.SENTENCE_AI_BASE || "http://127.0.0.1:11434";
  const ok = await fetch(`${base.replace(/\/$/, "")}/api/tags`, { signal: AbortSignal.timeout(1500) })
    .then((r) => r.json() as Promise<{ models?: { name: string }[] }>).then((d) => !!d.models?.some((m) => m.name === BIG)).catch(() => false);
  bigSeen = { at: Date.now(), ok };
  return ok;
}

/**
 * syn = 낱말별 바꿔 쓸 말, model = 어느 모델 답인지, reason = 둘 다 못 냈을 때 까닭(timeout·fail), bigMissed = 큰 모델을 못 써서 작은 모델로 되돌아갔을 때 그 까닭
 */
export async function expandWords(phrase: string, words: string[], wait = { big: BIG_WAIT_MS, small: SMALL_WAIT_MS }) {
  const bigKey = `big\n${phrase}\n${words.join("\n")}`, smallKey = `small\n${phrase}\n${words.join("\n")}`;
  if (cache.has(bigKey)) return { syn: cache.get(bigKey)!, model: "big" as Model, reason: null, bigMissed: null, cached: true };
  let bigMissed: "missing" | "timeout" | "fail" = "missing";
  if (await hasBig()) {
    const r = await race(ask("big", phrase, words), wait.big);
    if (r && r !== "timeout") return { syn: r, model: "big" as Model, reason: null, bigMissed: null, cached: false };
    bigMissed = r === "timeout" ? "timeout" : "fail";
  }
  if (cache.has(smallKey)) return { syn: cache.get(smallKey)!, model: "small" as Model, reason: null, bigMissed, cached: true };
  const r = await race(ask("small", phrase, words), wait.small);
  if (r && r !== "timeout") return { syn: r, model: "small" as Model, reason: null, bigMissed, cached: false };
  return { syn: null, model: null, reason: r === "timeout" ? "timeout" : "fail", bigMissed, cached: false };
}
