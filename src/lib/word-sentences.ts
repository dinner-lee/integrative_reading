/**
 * 낱말 지도 「✏ 문장 만들기」(시험용 반 88888 에서만): 고른 낱말 2~4개가 모두 든 예시 문장을
 * AI 공급자 사슬(외부 → 로컬 ollama, src/lib/ai-providers.ts)로 만든다. 서버에서만 부른다(주소·모델은 학생 화면에 안 나간다).
 * 원칙 메모: 이 앱의 코치는 「답을 대신 써 주지 않는다」. 사장님이 2026-12-10 직접 요청해서 예외로 만들되,
 * 화면에 「예시 · AI가 만든 문장」 딱지와 「골라서 내 말로 고쳐 쓰기」 안내를 붙인다.
 */
import { aiChain } from "./ai-providers";

export const SENTENCE_FAILURE = "AI 예시를 불러올 수 없어요 — 자료 문장이나 직접 쓰기를 골라 주세요";
export const SENTENCE_PER_MINUTE = 6;

export type SentenceWord = { text: string; forms?: string[]; kind?: "phrase" | "predicate" };
export type SentenceInput = { words: SentenceWord[]; topic: string; question: string; evidence: string[]; avoid?: string[] };

const squash = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/** 낱말이 문장에 들었나: 조사·어미가 붙어도 된다(서술어는 「-다」를 뗀 줄기, 자료에 나온 꼴도 인정) */
export function hasWord(sentence: string, w: SentenceWord) {
  const s = squash(sentence);
  const t = squash(w.text);
  const stems = [t, ...(w.forms ?? []).map(squash)];
  if (w.kind === "predicate" || /다$/.test(t)) {
    const stem = t.replace(/(하다|되다|다)$/, "");
    if (stem) stems.push(stem); // ponytail: 한 글자 줄기(오르다 → 오)는 느슨하다. 불규칙(올랐다)은 자료에 나온 꼴(forms)로만 잡힌다
  }
  return stems.some((x) => x && s.includes(x));
}

/**
 * 모델이 낸 문장 거르기: 낱말이 다 든 것만, 한글 문장만(한자·긴 영어 섞임 빼기),
 * 자료·질문에 없는 숫자가 든 문장은 지어낸 것으로 보고 뺀다. 같은 문장 겹침도 뺀다.
 */
export function cleanSentences(raw: unknown[], words: SentenceWord[], context: string, evidence: string[] = []) {
  const copies = evidence.map((e) => squash(e).replace(/[.!?。]$/, "")).filter((e) => e.length >= 8);
  const known = new Set(context.match(/\d+(?:\.\d+)?/g) ?? []);
  const latinOk = new Set([...words.map((w) => w.text), context].join(" ").match(/[A-Za-z]+/g)?.map((x) => x.toLowerCase()) ?? []);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of raw) {
    if (typeof r !== "string") continue;
    const s = r.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, "").replace(/\s+/g, " ").trim();
    if (s.length < 8 || s.length > 140) continue;
    if (/[一-鿿぀-ヿ]/.test(s)) continue; // 한자·일본 글자 섞임
    if (/['"‘’“”「」]|…|\.\.\./.test(s)) continue; // 따옴표로 낱말을 박아 넣거나(「'서명하다' 해야 한다」) 말줄임표로 끊긴 비문
    if (/[.?!。]\s+\S/.test(s)) continue; // 두 문장 이상(객관식은 한 문장씩)
    if (/(네|듯|함|음)[.!]?$|[?？]$/.test(s)) continue; // 「~다네」「~될 듯」「~함」 같은 말투(학생 글 말투 ~다 가 아님)
    if ((s.match(/[가-힣]/g)?.length ?? 0) < s.replace(/\s/g, "").length * 0.5) continue;
    if ((s.match(/[A-Za-z]+/g) ?? []).some((x) => !latinOk.has(x.toLowerCase()))) continue;
    if ((s.match(/\d+(?:\.\d+)?/g) ?? []).some((n) => !known.has(n))) continue;
    if (!words.every((w) => hasWord(s, w))) continue;
    // ponytail: 서술어를 기본형 그대로 박은 문장(「과제를 고치다.」) 빼기. 형용사 기본형(「중요하다.」)이 낱말이면 같이 빠진다
    if (words.some((w) => (w.kind === "predicate" || /다$/.test(w.text)) && new RegExp(`${w.text}(?=[\\s,.!?]|$)`).test(s))) continue;
    const k = squash(s);
    const bare = k.replace(/[.!?。]$/, "");
    if (copies.some((e) => e.includes(bare) || bare.includes(e))) continue; // 자료 문장을 그대로 베낀 것(그건 「자료에서 찾은 문장」에 이미 있다)
    if (seen.has(bare)) continue;
    seen.add(bare);
    out.push(/[.!?。]$/.test(s) ? s : `${s}.`);
  }
  return out;
}

export function sentencePrompt(input: SentenceInput, n: number) {
  const list = input.words.map((w) => `「${w.text}」`).join(", ");
  const preds = input.words.filter((w) => w.kind === "predicate" || /다$/.test(w.text)).map((w) => w.text);
  return [
    input.topic ? `글의 주제: ${input.topic}` : "",
    input.question ? `학생의 질문: ${input.question}` : "",
    `낱말: ${list}`,
    input.evidence.length ? `이 낱말들이 자료에서 함께 나온 실제 문장:\n${input.evidence.map((e) => `- ${e}`).join("\n")}` : "",
    "",
    `위 낱말 ${list}를 한 문장 안에 모두 넣은 한국어 문장을 ${n}개 써라.`,
    "- 문장마다 낱말을 하나도 빼지 말 것(조사·어미는 붙여도 된다).",
    preds.length ? `- ${preds.join(", ")}는 문장에 맞게 활용해서 쓴다. 따옴표는 쓰지 않는다.` : "- 따옴표는 쓰지 않는다.",
    "- 낱말 사이의 관계(원인과 결과, 주장과 이유, 비교, 반론 등)가 드러나게 쓰고, 문장마다 짜임을 다르게.",
    "- 자료에 없는 숫자·사람 이름·기관 이름은 지어내지 말 것.",
    "- 한 문장은 70자 안팎, 설명문 말투(~한다, ~이다)로 쓴다.",
    input.avoid?.length ? `- 아래 문장은 이미 보여 줬다. 같거나 비슷한 문장은 쓰지 말고 짜임·표현을 새로 바꿀 것:\n${input.avoid.map((e) => `  · ${e}`).join("\n")}` : "",
  ].filter((x, i, a) => x || a[i - 1]).join("\n");
}

const cache = new Map<string, { sentences: string[]; model: string; provider: string }>();

/** 예시 문장 5개 이상(못 채우면 한 번 더, 최대 2번). 공급자 사슬(ai-providers): 외부 → 로컬 ollama. 모두 못 쓰면 null */
export async function aiSentences(input: SentenceInput, opts: { fetcher?: typeof fetch; min?: number } = {}) {
  // 다시 생성은 3개만 건져도 한 번 더 부르지 않는다(두 번째 호출이 시간을 두 배로 만든다 — 12/11 잰 값: 다시 생성 7~25초 중 대부분이 두 번째 호출)
  const min = opts.min ?? (input.avoid?.length ? 3 : 5);
  const ask = 10; // 7개만 부탁하면 걸러진 뒤 모자라 오히려 더 느렸다(12/11)
  const key = sentencePrompt(input, ask); // 글귀를 고치면 캐시도 새로
  const hit = cache.get(key);
  if (hit) return { ...hit, tries: 0, cached: true, raw: 0, kept: 0, ms: 0 };
  const context = [input.topic, input.question, ...input.evidence].join(" ");
  const got: string[] = [];
  let tries = 0, model = "", provider = "", raw = 0, kept = 0, ms = 0;
  for (; tries < 2 && got.length < min; tries++) {
    const r = await aiChain([
      { role: "system", content: "너는 고등학생 글쓰기 수업에서 예시 문장을 만드는 도우미다. 한국어로만 쓴다. JSON {\"sentences\": [문장들]} 으로만 답한다." },
      { role: "user", content: sentencePrompt(input, ask) },
    ], (data) => {
      const list = data && typeof data === "object" && Array.isArray((data as { sentences?: unknown }).sentences) ? (data as { sentences: unknown[] }).sentences : [];
      const ok = cleanSentences(list, input.words, context, [...input.evidence, ...(input.avoid ?? [])]); // 이전 묶음과 겹친 문장도 뺀다
      return ok.length ? { ok, raw: list.length } : null; // 하나도 못 건지면 다음 공급자로
    }, {
      task: "word-sentences", fetcher: opts.fetcher, maxTokens: 1400,
      temperature: input.avoid?.length ? 0.8 : tries ? 0.6 : Number(process.env.SENTENCE_AI_TEMP ?? 0.4),
      schema: { type: "object", properties: { sentences: { type: "array", items: { type: "string" } } }, required: ["sentences"] },
    });
    if (!r) continue;
    ({ model, provider } = r);
    raw += r.value.raw; kept += r.value.ok.length; ms += r.ms;
    for (const s of r.value.ok) if (!got.some((g) => squash(g) === squash(s))) got.push(s);
  }
  if (!got.length) return null;
  const out = { sentences: got.slice(0, 8), model, provider };
  if (got.length >= min) cache.set(key, out);
  return { ...out, tries, cached: false, raw, kept, ms };
}

/* ── 「✨ 내 문장 다듬기」: 학생이 직접 쓴 문장의 맞춤법·띄어쓰기·어색한 조사/어순만 아주 조금 ── */
export const POLISH_FAILURE = "AI 다듬기를 불러올 수 없어요 — 지금 문장 그대로 써도 돼요";
export const POLISH_TOO_FAR = "AI가 문장을 너무 많이 바꿔서 보여 주지 않았어요 — 지금 문장 그대로 쓰거나 다시 눌러 보세요";
/** 이 비율(띄어쓰기 뺀 글자 편집 거리 ÷ 긴 쪽 길이)을 넘게 바꾸면 버린다 */
export const POLISH_MAX_RATIO = 0.2;
/** 말투(~다 / ~습니다·~요)가 바뀌었나 */
const politeEnd = (s: string) => /(니다|요)[.!?]?$/.test(s.trim());

const sentenceCount = (s: string) => s.trim().match(/[.!?。]+(?=\s|$)/g)?.length || 1;
/** 띄어쓰기를 뺀 글자 편집 거리 비율(띄어쓰기만 고친 것은 0) */
export function editRatio(a: string, b: string) {
  const x = [...a.replace(/\s+/g, "")], y = [...b.replace(/\s+/g, "")];
  if (!x.length && !y.length) return 0;
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length] / Math.max(x.length, y.length);
}

/** 다듬기 단계(12/17 사장님): 1 살짝(맞춤법·띄어쓰기·조사) · 2 중간(예전 「세련되게」: 정확한 낱말로 한 번에 바꿔 씀) · 3 세련되게(구절마다 고급 표현 후보를 골라 바꿈 — aiRefine) */
export type PolishLevel = 1 | 2 | 3;
/**
 * 단계별로 얼마나 바꿔도 되나(띄어쓰기 뺀 글자 편집 거리 비율)와 문장 수를 지켜야 하나. 숫자·말투(~다/~요)는 모든 단계에서 지킨다.
 * 3단계는 낱말을 통째로 바꾸므로(AI→인공지능, 걱정→우려) 편집 거리로는 못 잰다 — 대신 길이(새 내용 덧붙이기)만 본다.
 * ponytail: 뜻이 그대로인지는 AI 를 믿는다(프롬프트로만 막음). 뜻 비교가 필요하면 임베딩 유사도로 거른다
 */
const POLISH_RULES: Record<PolishLevel, { maxRatio: number; keepCount: boolean; role: string }> = {
  1: { maxRatio: POLISH_MAX_RATIO, keepCount: true, role: "너는 고등학생 글의 맞춤법 교정기다." },
  2: { maxRatio: 1, keepCount: false, role: "너는 고등학생 글을 정확하고 세련된 학술적 표현으로 다듬는 글쓰기 도우미다." },
  3: { maxRatio: 1, keepCount: false, role: "너는 고등학생 글을 정확하고 세련된 학술적 표현으로 다듬는 글쓰기 도우미다." },
};

export function polishPrompt(text: string, level: PolishLevel = 1) {
  const keep = [
    "- 새 내용 추가 금지. 뜻·주장·숫자는 그대로 둔다. 말투(~다, ~요 등)도 그대로 둔다(「~다」를 「~습니다」로 바꾸지 않는다).",
    "- 설명 없이 고친 글만 쓴다.",
  ];
  if (level >= 2) return [
    "아래 학생 글을 더 정확하고 세련된 낱말과 학술적인 표현으로 바꿔 써라. 맞춤법·띄어쓰기·흐름도 함께 고친다.",
    "- 막연하거나 입말 같은 낱말(많이, 엄청, 좋다, 나쁘다, 생각한다 등)을 뜻이 같은 더 정확한 낱말로 바꾼다.",
    "- 뜻은 절대 바꾸지 않는다. 학생 주장보다 세게 또는 약하게 쓰지 않는다.",
    ...keep,
    "",
    "보기) 학생 글: AI를 많이 쓰면 일자리가 엄청 줄어들 것이다. → {\"fixed\": \"인공지능 활용이 확대되면 일자리가 크게 감소할 것이다.\"}",
    "",
    `학생 글: ${text}`,
  ].join("\n");
  return [
    "아래 학생 글에서 맞춤법·띄어쓰기·어색한 조사와 어순만 아주 조금 고쳐라.",
    "- 새 내용 추가 금지. 뜻·낱말·말투(~다, ~요 등)는 그대로 둔다.",
    `- 문장 수 그대로(${sentenceCount(text)}문장). 문장을 합치거나 나누지 않는다.`,
    "- 고친 낱말은 최소로. 다른 낱말로 바꾸지 않는다(예: 「쓰면」을 「활용하면」으로 바꾸지 않는다). 「~다」를 「~습니다」로 바꾸지 않는다.",
    "- 고칠 곳이 없으면 학생 글을 한 글자도 바꾸지 말고 그대로 돌려준다.",
    "- 설명 없이 고친 글만 쓴다.",
    "",
    "보기) 학생 글: 나는 학교을 갔다. → {\"fixed\": \"나는 학교에 갔다.\"}",
    "보기) 학생 글: 기술이 발전 하면서 일자리가 줄어들것 이다. → {\"fixed\": \"기술이 발전하면서 일자리가 줄어들 것이다.\"}",
    "보기) 학생 글: 운동을 하면 건강해진다. → {\"fixed\": \"운동을 하면 건강해진다.\"}",
    "",
    `학생 글: ${text}`,
  ].join("\n");
}

export type PolishResult = { state: "ok"; text: string; model: string } | { state: "same" } | { state: "far" };
/** 다듬은 글. 원문과 같으면 same, 너무 많이 바꾸면(문장 수·숫자 달라짐 포함) 한 번 더 부르고 그래도면 far. AI를 못 쓰면 null */
export async function aiPolish(text: string, opts: { fetcher?: typeof fetch; level?: PolishLevel } = {}): Promise<PolishResult | null> {
  const src = text.replace(/\s+/g, " ").trim();
  const level = opts.level ?? 1;
  const rule = POLISH_RULES[level];
  const nums = (s: string) => (s.match(/\d+(?:\.\d+)?/g) ?? []).sort().join(",");
  let far = false;
  for (let tries = 0; tries < 2; tries++) {
    const r = await aiChain([
      { role: "system", content: `${rule.role} 한국어로만 쓴다. JSON {"fixed": "고친 글"} 로만 답한다.` },
      { role: "user", content: polishPrompt(src, level) },
    ], (data) => {
      const f = data && typeof data === "object" ? (data as { fixed?: unknown }).fixed : undefined;
      return typeof f === "string" && f.trim() ? f.replace(/\s+/g, " ").trim() : null;
    }, {
      task: "word-polish", fetcher: opts.fetcher, maxTokens: 600, temperature: (tries ? 0.2 : 0) + (level - 1) * 0.15,
      localModel: process.env.POLISH_AI_MODEL || "qwen2.5:7b", // 12/11 견줘 봄: gemma3:1b·exaone3.5:2.4b 는 낱말·말투를 바꿨고 qwen2.5:7b 가 가장 덜 바꿨다(첫 호출만 7초)
      schema: { type: "object", properties: { fixed: { type: "string" } }, required: ["fixed"] },
    });
    if (!r) return far ? { state: "far" } : null;
    const fixed = r.value;
    if (fixed === src || fixed === `${src}.`) return { state: "same" }; // 마침표 하나만 붙인 것은 고친 것이 아니다
    const grow = [...fixed.replace(/\s+/g, "")].length / Math.max(1, [...src.replace(/\s+/g, "")].length);
    if (editRatio(src, fixed) > rule.maxRatio || grow > 1.6 || grow < 0.5 || (rule.keepCount && sentenceCount(fixed) !== sentenceCount(src)) || nums(fixed) !== nums(src) || politeEnd(fixed) !== politeEnd(src)) { far = true; continue; }
    return { state: "ok", text: fixed, model: r.model };
  }
  return { state: "far" };
}

/** 「세련되게」(3단계): 바꿀 만한 구절마다 고급 표현 후보 3~6개. phrase 는 학생 글에 그대로 있는 말이어야 한다 */
export type RefineOption = { phrase: string; candidates: string[] };
export function refinePrompt(text: string) {
  return [
    "아래 학생 글에서 더 정확하고 세련된 고급 표현으로 바꿀 만한 구절(낱말이나 짧은 말 묶음)을 2~6개 골라라.",
    "- 구절마다 뜻이 같은 고급 표현 후보를 3~6개 제시한다. 학술적·문어적 표현, 한자어, 더 구체적인 표현을 섞는다.",
    "- phrase 는 학생 글에 나온 글자 그대로 쓴다(띄어쓰기·조사 포함). 후보는 그 자리에 바로 넣어도 문장이 자연스럽게 이어지는 꼴로 쓴다(조사·어미 맞춤).",
    "- 뜻과 주장 세기는 바꾸지 않는다. 숫자·고유명사는 고르지 않는다. 새 내용을 덧붙이지 않는다.",
    "",
    "보기) 학생 글: 친구가 도와줘서 마음이 좋았다. → {\"options\": [{\"phrase\": \"도와줘서\", \"candidates\": [\"긍정적인 영향을 줘서\", \"힘을 보태 주어\", \"조력해 주어\"]}, {\"phrase\": \"마음이 좋았다\", \"candidates\": [\"안심이 되었다\", \"마음이 든든했다\", \"깊은 위안을 얻었다\", \"정서적 안정감을 느꼈다\"]}]}",
    "",
    `학생 글: ${text}`,
  ].join("\n");
}
export async function aiRefine(text: string, opts: { fetcher?: typeof fetch } = {}): Promise<{ options: RefineOption[]; model: string } | null> {
  const src = text.replace(/\s+/g, " ").trim();
  const r = await aiChain([
    { role: "system", content: "너는 고등학생 글을 세련된 고급 표현으로 다듬도록 돕는 글쓰기 도우미다. 한국어로만 쓴다. JSON {\"options\": [{\"phrase\": \"구절\", \"candidates\": [\"후보\"]}]} 로만 답한다." },
    { role: "user", content: refinePrompt(src) },
  ], (data) => {
    const raw = data && typeof data === "object" ? (data as { options?: unknown }).options : undefined;
    if (!Array.isArray(raw)) return null;
    const seen = new Set<string>();
    const out: RefineOption[] = [];
    for (const o of raw) {
      const phrase = typeof o?.phrase === "string" ? o.phrase.trim() : "";
      if (!phrase || !src.includes(phrase) || seen.has(phrase) || /\d/.test(phrase)) continue; // 글에 없는 말·숫자는 버린다
      const list: unknown[] = Array.isArray(o?.candidates) ? o.candidates : [];
      const cands = [...new Set(list.filter((c): c is string => typeof c === "string").map((c) => c.trim()).filter((c) => c && c !== phrase && c.length <= 40))].slice(0, 6);
      if (cands.length < 2) continue;
      seen.add(phrase); out.push({ phrase, candidates: cands });
    }
    return out.length ? out.slice(0, 6) : null;
  }, {
    task: "word-refine", fetcher: opts.fetcher, maxTokens: 900, temperature: 0.5,
    localModel: process.env.POLISH_AI_MODEL || "qwen2.5:7b",
    schema: { type: "object", properties: { options: { type: "array", items: { type: "object", properties: { phrase: { type: "string" }, candidates: { type: "array", items: { type: "string" } } }, required: ["phrase", "candidates"] } } }, required: ["options"] },
  });
  return r ? { options: r.value, model: r.model } : null;
}
