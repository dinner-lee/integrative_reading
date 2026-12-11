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
export type SentenceInput = { words: SentenceWord[]; topic: string; question: string; evidence: string[] };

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
  ].filter((x, i, a) => x || a[i - 1]).join("\n");
}

const cache = new Map<string, { sentences: string[]; model: string; provider: string }>();

/** 예시 문장 5개 이상(못 채우면 한 번 더, 최대 2번). 공급자 사슬(ai-providers): 외부 → 로컬 ollama. 모두 못 쓰면 null */
export async function aiSentences(input: SentenceInput, opts: { fetcher?: typeof fetch; min?: number } = {}) {
  const min = opts.min ?? 5;
  const key = sentencePrompt(input, 10); // 글귀를 고치면 캐시도 새로
  const hit = cache.get(key);
  if (hit) return { ...hit, tries: 0, cached: true, raw: 0, kept: 0, ms: 0 };
  const context = [input.topic, input.question, ...input.evidence].join(" ");
  const got: string[] = [];
  let tries = 0, model = "", provider = "", raw = 0, kept = 0, ms = 0;
  for (; tries < 2 && got.length < min; tries++) {
    const r = await aiChain([
      { role: "system", content: "너는 고등학생 글쓰기 수업에서 예시 문장을 만드는 도우미다. 한국어로만 쓴다. JSON {\"sentences\": [문장들]} 으로만 답한다." },
      { role: "user", content: sentencePrompt(input, 10) },
    ], (data) => {
      const list = data && typeof data === "object" && Array.isArray((data as { sentences?: unknown }).sentences) ? (data as { sentences: unknown[] }).sentences : [];
      const ok = cleanSentences(list, input.words, context, input.evidence);
      return ok.length ? { ok, raw: list.length } : null; // 하나도 못 건지면 다음 공급자로
    }, {
      task: "word-sentences", fetcher: opts.fetcher, maxTokens: 1400,
      temperature: tries ? 0.6 : Number(process.env.SENTENCE_AI_TEMP ?? 0.4),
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
