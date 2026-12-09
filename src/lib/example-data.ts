/*
 * 「예시 보기」 창이 학생 화면 컴포넌트에 넣어 줄 고정 예시 데이터.
 * EXAMPLES(가상 예시 3세트)에서 방 Storage·자료·문장 찾기·바구니 기록 모양을 만든다. 저장하지 않는다.
 */
import { GROUP_DRAFT_FIELD } from "./rooms";
import { EXAMPLES } from "./scaffold-examples";
import { userKey } from "../components/workspace/context";
import type { Material } from "../components/workspace/types";


export type Example = (typeof EXAMPLES)[number];
export const EXAMPLE_ME = { id: "ex-me", name: "나" };
export const EXAMPLE_MEMBERS = [EXAMPLE_ME, { id: "ex-a", name: "가상 친구1" }, { id: "ex-b", name: "가상 친구2" }];
const EXTRA = "이 자료는 예시를 위해 만든 가상 자료예요.";
const AT = "2026-12-01T09:00:00.000Z";

export function exampleMaterials(e: Example, groupId: string): Material[] {
  return e.materials.map((m, i) => {
    const [title, body] = m.includes(":") ? [m.slice(0, m.indexOf(":")), m.slice(m.indexOf(":") + 1).trim()] : [`가상 자료 ${i + 1}`, m];
    return { id: `ex-m${i + 1}`, groupId, isOnline: true, mediaType: "news", title, url: null, source: "가상 출처", publishedAt: "2026-12-01", content: `${body} ${EXTRA}`, note: null, inputMethod: "manual", fileName: null, extractedChars: null, createdAt: AT, updatedAt: AT, author: EXAMPLE_ME };
  });
}

/** 방 Storage 모양(useStorage 셀렉터·앞 단계 이어 받기가 같은 것을 읽는다) */
export function exampleBoard(e: Example, mats: Material[]) {
  const author = { authorId: userKey("student", EXAMPLE_ME.id), authorName: EXAMPLE_ME.name };
  const questions: Record<string, { id: string; text: string; mark: "" | "open" | "closed"; parentId?: string; authorId: string; authorName: string }> = {};
  const add = (text: string, mark: "" | "open" | "closed", parentId?: string) => {
    const id = `q${Object.keys(questions).length + 1}`;
    questions[id] = { id, text, mark, ...author, ...(parentId ? { parentId } : {}) };
    return id;
  };
  const closed = e.rewrites.map((r) => r.split("→")[0].trim());
  e.questions.forEach((q) => add(q, closed.includes(q) ? "closed" : "open"));
  const idOf = (t: string) => Object.values(questions).find((q) => q.text === t)?.id;
  e.rewrites.forEach((r) => {
    const [from, to] = r.split("→").map((x) => x.trim());
    if (!idOf(to)) add(to, "open", idOf(from));
  });
  const selectedIds = e.picks.map((p) => idOf(p) ?? add(p, "open"));
  const ev = mats.find((m) => m.content.includes(e.evidence)) ?? mats[0];
  const now = Date.parse(AT);
  return {
    qft: { focus: e.focus, focusSource: "recommended", questions, selectedIds, reason: e.reason },
    plan: { topic: e.title, purpose: e.reason, audience: "우리 반 친구들", format: "설명문" },
    memberPlans: { [userKey("student", EXAMPLE_ME.id)]: { purpose: e.reason, audience: "우리 반 친구들", questions: e.picks.join("\n") } },
    board: { runId: null, method: null, adoptedAt: 0, adoptedBy: "" },
    clusters: [{ id: "c1", name: "쓸 근거", note: "내 질문에 답이 되는 자료", keywords: [], origin: "human", materialIds: mats.map((m) => m.id) }],
    decisions: Object.fromEntries(mats.map((m) => [m.id, { status: m.id === ev.id || m.id === mats[0].id ? "selected" : "hold", reason: "", updatedBy: EXAMPLE_ME.name, updatedAt: now }])),
    outline: [
      { id: "s1", title: "처음", role: "intro", point: e.paragraphs[0], materialIds: [] },
      { id: "s2", title: "가운데", role: "body", point: e.paragraphs[1], evidenceClusterId: "c1", materialIds: [ev.id], evidence: [{ materialId: ev.id, sentenceNo: 1 }] },
      { id: "s3", title: "끝", role: "conclusion", point: e.paragraphs[2], materialIds: [] },
    ],
    titles: { [GROUP_DRAFT_FIELD]: e.title },
    analysis: { cond: null },
    /** 표현하기 편집기 글(예시 전용 키) */
    drafts: { [GROUP_DRAFT_FIELD]: e.paragraphs.map((p) => `<p>${p}</p>`).join("") },
  };
}

/** 문장 번호 1 = 자료 본문, 2 = 가상 표시 문장 */
export const sentencesOf = (m: Material) => m.content.split(/(?<=[.!?])\s+/).filter(Boolean);
const words = (s: string) => s.replace(/[?.!,]/g, " ").split(/\s+/).filter((w) => w.length > 1);

export function exampleMatch(q: string, mats: Material[], top = 8) {
  const qw = words(q);
  const hits = mats.flatMap((m) =>
    sentencesOf(m).map((sentence, i) => {
      const shared = words(sentence).filter((w) => qw.some((x) => x.slice(0, 2) === w.slice(0, 2)));
      const score = i === 0 ? 0.55 + 0.1 * shared.length : 0.2;
      return { materialId: m.id, sentenceNumber: i + 1, sentence, score: Math.min(0.95, score), sharedWords: shared, tfidfScore: score, embeddingScore: score };
    }),
  );
  return hits.sort((a, b) => b.score - a.score).slice(0, top);
}

/** 예시 창의 낱말 지도: 어절 끝 조사를 대충 떼고 두 문장 넘게 나온 말을 점으로, 같은 문장에 함께 나온 짝을 선으로 */
export function examplePhraseMap(q: string, mats: Material[]) {
  const strip = (w: string) => w.replace(/[.,!?「」"']/g, "").replace(/(으로|에서|에게|까지|부터|은|는|이|가|을|를|에|의|도|와|과|로|만)$/, "");
  const sents = mats.flatMap((m) => sentencesOf(m).map((sentence, i) => ({ materialId: m.id, sentenceNumber: i + 1, sentence, ws: new Set(sentence.split(/\s+/).map(strip).filter((w) => w.length >= 2)) })));
  const df = new Map<string, number>();
  for (const s of sents) for (const w of s.ws) df.set(w, (df.get(w) ?? 0) + 1);
  const terms = [...df].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([t]) => t);
  const qw = q.split(/\s+/).map(strip);
  const pair = new Map<string, number>();
  for (const s of sents) { const here = terms.filter((t) => s.ws.has(t)); here.forEach((a, i) => here.slice(i + 1).forEach((b) => pair.set(`${a}\t${b}`, (pair.get(`${a}\t${b}`) ?? 0) + 1))); }
  const most = Math.max(1, ...pair.values());
  return {
    nodes: terms.map((t) => ({ id: t, kind: "phrase", text: t, count: df.get(t)!, cluster: 0, inQuestion: qw.includes(t), forms: [t], hits: sents.filter((s) => s.ws.has(t)).slice(0, 20).map(({ materialId, sentenceNumber, sentence }) => ({ materialId, sentenceNumber, sentence })) })),
    links: [...pair].map(([k, c]) => { const [source, target] = k.split("\t"); return { source, target, count: c, pmi: 0, w: c / most, words: [] }; }),
    sentences: sents.length,
  };
}

export function exampleReflection(e: Example, mats: Material[], b: ReturnType<typeof exampleBoard>) {
  const ev = b.outline[1].materialIds[0];
  const m = mats.find((x) => x.id === ev)!;
  const put = (basket: string, mat: Material, why: string, at: number) => [`basket2:${mat.id}:1`, JSON.stringify({ basket, materialId: mat.id, sentenceNumber: 1, sentence: sentencesOf(mat)[0], question: e.picks[0], why, at })];
  const others = mats.filter((x) => x.id !== ev);
  const answers: Record<string, string> = Object.fromEntries([
    put("use", m, "내 질문에 바로 답해 줘요.", 1),
    ...(others[0] ? [put("other", others[0], "다르게 볼 수도 있어요.", 2)] : []),
    ...(others[1] ? [put("more", others[1], "더 확인해 보고 싶어요.", 3)] : []),
  ]);
  const sample: Record<string, string> = {
    compare: `처음에는 자료 ${mats.length}개를 모두 쓰려 했지만, 내 질문에 답이 되는 「${e.evidence}」 문장을 담은 자료를 골랐어요.`,
    conditions: "찾는 질문을 바꾸니 위에 나오는 문장이 달라졌어요. 질문에 쓴 낱말이 영향을 주는 것 같아요.",
    limit: "낱말은 겹쳤지만 우리 글의 독자에게 필요하지 않은 문장은 빼었어요.",
    peer: "다른 모둠은 근거마다 출처를 밝혀서 믿음이 갔어요. 우리 글에도 출처를 더 분명히 쓰고 싶어요.",
    role: "후보 문장을 빨리 찾는 데는 도움이 되었지만, 쓸지 말지는 우리가 읽고 정했어요.",
  };
  return { ...answers, ...sample };
}

