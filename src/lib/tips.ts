/**
 * 「💡 Tip」에 나오는 정해진 실마리(AI 호출 없음). 원칙: 질문·글을 대신 써 주지 않는다 — 방법과 질문 머리만 준다.
 * heads 는 눌러서 입력칸에 넣는 머리 글자, words 는 고른 상황 글에서 뽑은 낱말(완성된 문장은 만들지 않는다).
 */
export type Tip = { title: string; body: string; heads?: string[]; words?: string[]; passage?: Passage };

const QUESTION_TIPS: Tip[] = [
  { title: "육하원칙으로 묻기", body: "누가·언제·어디서·무엇을·어떻게·왜 중 하나를 골라, 상황 글에서 궁금한 낱말 하나를 붙여 보세요.", heads: ["누가 ", "왜 ", "어떻게 ", "언제 "] },
  { title: "입장 바꿔 보기", body: "이 일을 반기는 사람과 걱정하는 사람을 한 명씩 떠올려 보세요. 그 사람이라면 무엇이 궁금할까요?", heads: ["누가 ", "누구에게 "] },
  { title: "시간 옮기기", body: "이 일이 생기기 전에는 어땠는지, 몇 년 뒤에는 어떻게 될지를 물어보세요.", heads: ["전에는 ", "앞으로 "] },
  { title: "크기 바꾸기", body: "한 사람에게, 우리 학교에, 나라 전체에 — 크기를 바꾸면 다른 질문이 나와요.", heads: ["한 사람에게는 ", "우리 학교에서는 ", "나라 전체로 보면 "] },
  { title: "빠진 것 찾기", body: "상황 글에 나오지 않은 것을 찾아보세요. 숫자, 사람, 이유 가운데 빠진 것이 있나요?", heads: ["얼마나 ", "글에 안 나온 "] },
  { title: "낱말 뜻 묻기", body: "상황 글에서 뜻이나 범위가 분명하지 않은 낱말 하나를 골라 그것부터 물어보세요.", heads: ["무엇을 ", "어디까지 "] },
  { title: "반대로 묻기", body: "이 일이 일어나지 않았다면, 또는 반대로 했다면 어땠을지를 물어보세요.", heads: ["만약 ", "반대로 "] },
  { title: "닫힌 질문을 열린 질문으로", body: "「예/아니요」로 끝나는 질문 앞에 「왜」나 「어떻게」를 붙이면 열린 질문이 돼요. 좋은 질문인지는 따지지 말고 그대로 적어요.", heads: ["왜 ", "어떻게 "] },
];
const START: Tip = { title: "일단 하나", body: "잘 쓰려고 하지 않아도 돼요. 상황 글에서 눈에 걸리는 낱말 하나를 골라 아래 머리 중 하나에 붙여 보세요. 좋은지 나쁜지는 나중에 따져요.", heads: ["왜 ", "누가 ", "만약 "] };
const OPEN_UP = QUESTION_TIPS[QUESTION_TIPS.length - 1];
const ALL_HEADS = ["왜 ", "누가 ", "어떻게 ", "만약 ", "언제 "];

const STOP = new Set(["이것", "그것", "일부", "모든", "다른", "어떤", "우리", "그러나", "반면", "문제", "경우", "때문", "사람", "이번", "최근", "한편"]);
/** 고른 상황 글에서 조사(은·는·이·가·을·를) 앞 낱말을 뽑아 자주 나온 순으로 3개까지. 간단한 규칙이라 틀릴 수 있다(낱말만 보여 주므로 괜찮다) */
export function focusWords(text: string, max = 3): string[] {
  const count = new Map<string, number>();
  for (const m of text.replace(/\[[^\]]*\]/g, " ").matchAll(/([가-힣A-Za-z]{2,8}?)(?:들)?(?:은|는|이|가|을|를)(?=[\s,.]|$)/g)) {
    const w = m[1];
    if (STOP.has(w) || /[하되한된할]$/.test(w)) continue; // 「말한다는」「우려하는」 같은 풀이말 조각은 뺀다
    count.set(w, (count.get(w) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([w]) => w);
}

/** 1-2 질문 쏟아내기 Tip. turn = 몇 번째 누름(0부터). 진행에 맞는 Tip 을 먼저, 그다음은 8종을 돌아가며 */
export function questionTip(s: { questions: { text: string; mark: "" | "open" | "closed" }[]; focus: string }, turn: number): Tip {
  const first: Tip[] = [];
  const texts = s.questions.map((q) => q.text.trim()).filter(Boolean);
  if (!texts.length) first.push(START);
  else {
    const head = texts[0].split(/\s+/)[0];
    if (texts.length >= 3 && texts.every((t) => t.split(/\s+/)[0] === head)) first.push({ title: "다른 머리로도 물어보기", body: `지금 질문이 모두 「${head}」(으)로 시작해요. 다른 머리로 물으면 새 질문이 나와요.`, heads: ALL_HEADS.filter((h) => h.trim() !== head).slice(0, 4) });
    const marked = s.questions.filter((q) => q.mark);
    if (marked.length && marked.every((q) => q.mark === "closed")) first.push(OPEN_UP);
  }
  const list = [...first, ...QUESTION_TIPS.filter((t) => !first.includes(t))];
  const words = focusWords(s.focus);
  return { ...list[turn % list.length], ...(words.length ? { words } : {}) };
}

const REASON_TIPS: Tip[] = [
  { title: "풀리면 무엇이 따라 풀리나", body: "1위 질문의 답을 알면 다른 질문도 같이 풀리나요? 그 까닭을 한 줄로 적어 보세요.", heads: ["이 질문이 풀리면 "] },
  { title: "누가 가장 궁금해할까", body: "이 질문의 답을 가장 알고 싶어 할 사람을 떠올리고, 그 점을 이유에 넣어 보세요.", heads: ["이 질문은 "] },
  { title: "자료를 찾을 수 있을까", body: "이 질문에 답할 자료를 찾을 수 있을지 생각해 보세요. 찾기 쉬운 것과 어려운 것 중 왜 이것을 골랐나요?", heads: ["자료를 "] },
  { title: "내 관심과 이어 보기", body: "고른 질문이 내 관심 전공이나 평소 궁금하던 것과 어떻게 이어지는지 적어 보세요.", heads: ["내가 관심 있는 "] },
];
/** 1-4 고른 이유 Tip */
export const reasonTip = (turn: number): Tip => REASON_TIPS[turn % REASON_TIPS.length];

/** 글감: 이미 가진 글(모둠이 모은 뉴스 자료 본문, 없으면 고른 상황 글)에서 질문거리가 될 만한 대목 1~2문장. 새로 긁어 오지 않는다 */
export type Passage = { text: string; title: string; meta: string; url?: string };
export type PassageSource = { title: string; meta: string; url?: string; text: string };
const CONTRAST = /하지만|그러나|반면|우려|논란|책임|아직|없다|않았|전망|걱정|비판|지적|불안|위험|문제/;
const clip = (t: string, n = 120) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
/** 숫자·비율, 대비·걱정 낱말, 따옴표 인용, 핵심 낱말이 든 문장에 점수를 주고 2점 이상인 대목을 출처마다 6개까지 */
export function passages(sources: PassageSource[], keywords: string[]): Passage[] {
  const out: Passage[] = [];
  for (const s of sources) {
    const sents = s.text.replace(/\[[^\]]*\]/g, " ").split(/(?<=[.!?。])["'”’]?\s+|\n+/).map((t) => t.trim()).filter((t) => t.length >= 20 && t.length <= 300);
    const scored = sents.map((t, i) => {
      let score = 0;
      if (/\d/.test(t)) score += 2;
      if (CONTRAST.test(t)) score += 2;
      if (/["“”‘’']/.test(t)) score += 1;
      score += Math.min(2, keywords.filter((k) => t.includes(k)).length);
      return { t, i, score };
    }).filter((c) => c.score >= 2).sort((a, b) => b.score - a.score).slice(0, 6);
    for (const c of scored) out.push({ text: clip(c.t.length < 60 && sents[c.i + 1] ? `${c.t} ${sents[c.i + 1]}` : c.t), title: s.title, meta: s.meta, url: s.url });
  }
  return out;
}
