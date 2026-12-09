/*
 * 「예시 보기」 창이 학생 화면 컴포넌트에 넣어 줄 고정 예시 데이터.
 * EXAMPLES(가상 모범작 3세트)에서 방 Storage·자료·분석 1.0 결과·문장 찾기·바구니 기록 모양을 만든다. 저장하지 않는다.
 */
import { GROUP_DRAFT_FIELD } from "./rooms";
import { EXAMPLES, type ExampleSet } from "./scaffold-examples";
import { citation } from "./media";
import { userKey } from "../components/workspace/context";
import type { Material, RunFull, RunResult, RunSummary } from "../components/workspace/types";

export type Example = ExampleSet;
export const EXAMPLE_ME = { id: "ex-me", name: "나" };
export const EXAMPLE_MEMBERS = [EXAMPLE_ME, { id: "ex-a", name: "가상 친구1" }, { id: "ex-b", name: "가상 친구2" }];
const AT = "2026-12-01T09:00:00.000Z";
const COLORS = ["#D97757", "#3B82F6", "#16A34A", "#9333EA", "#EA580C", "#0891B2", "#DB2777"];
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** 썸네일 자리: 가상 출처 첫 글자 + [예시] 표시를 그린 작은 그림(밖으로 요청하지 않는다) */
const thumb = (label: string, i: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120"><rect width="160" height="120" fill="${COLORS[i % COLORS.length]}"/><text x="80" y="68" font-size="44" font-weight="700" text-anchor="middle" fill="#fff" font-family="sans-serif">${esc(label)}</text><text x="80" y="104" font-size="18" text-anchor="middle" fill="#fff" font-family="sans-serif">[예시]</text></svg>`)}`;

export function exampleMaterials(e: Example, groupId: string): Material[] {
  return e.materials.map((m, i) => {
    const author = EXAMPLE_MEMBERS[i % EXAMPLE_MEMBERS.length];
    const name = m.source.replace("[예시]", "").replace(/가상|모둠|\(.*\)/g, "").trim();
    return { id: `ex-m${i + 1}`, groupId, isOnline: m.isOnline, mediaType: m.mediaType, title: m.title, url: null, source: m.source, publishedAt: m.publishedAt, imageUrl: thumb(name.charAt(0) || "예", i), content: m.content, note: `[예시 · 가상 자료] ${m.note}`, inputMethod: "manual", fileName: null, extractedChars: null, createdAt: AT, updatedAt: AT, author };
  });
}

/** 문장 번호 = 본문을 문장 끝(. ! ?) 기준으로 나눈 순서(1부터) */
export const sentencesOf = (m: { content: string }) => m.content.split(/(?<=[.!?])\s+/).filter(Boolean);

/** 방 Storage 모양(useStorage 셀렉터·앞 단계 이어 받기가 같은 것을 읽는다) */
export function exampleBoard(e: Example, mats: Material[]) {
  const by = (i: number) => ({ authorId: userKey("student", EXAMPLE_MEMBERS[i].id), authorName: EXAMPLE_MEMBERS[i].name });
  const questions: Record<string, { id: string; text: string; mark: "" | "open" | "closed"; parentId?: string; authorId: string; authorName: string }> = {};
  const idOf = (t: string) => Object.values(questions).find((q) => q.text === t)?.id;
  for (const q of e.questions) {
    const id = `q${Object.keys(questions).length + 1}`;
    const parentId = q.from ? idOf(q.from) : undefined;
    questions[id] = { id, text: q.text, mark: q.mark, ...by(q.by), ...(parentId ? { parentId } : {}) };
  }
  const selectedIds = e.picks.map((p) => idOf(p)!);
  const now = Date.parse(AT);
  const mid = (m: number) => mats[m].id;
  // 분석 1.0 묶음: 실제 분석 결과의 묶음(자료 구성·대표 낱말)에 모둠이 붙인 이름·메모
  const clusters = e.clusters.map((c, i) => ({ id: `c${i + 1}`, name: c.name, note: c.note, keywords: c.keywords, origin: "ai" as const, materialIds: c.docs.map(mid) }));
  return {
    qft: { focus: e.focus, focusSource: "recommended" as const, questions, selectedIds, reason: e.reason },
    plan: e.plan,
    memberPlans: Object.fromEntries(EXAMPLE_MEMBERS.map((m, i) => [userKey("student", m.id), e.memberPlans[i]])),
    board: { runId: "ex-run", method: "tfidf_kmeans", adoptedAt: now, adoptedBy: EXAMPLE_ME.name },
    clusters,
    decisions: Object.fromEntries(mats.map((m, i) => [m.id, { ...e.decisions[i], updatedBy: EXAMPLE_MEMBERS[i % 3].name, updatedAt: now }])),
    outline: e.outline.map((s, i) => ({
      id: `s${i + 1}`,
      title: s.title,
      role: s.role,
      point: s.point,
      evidenceClusterId: clusters[s.cluster].id,
      materialIds: [...new Set(s.ev.map(([m]) => mid(m)))],
      evidence: s.ev.map(([m, n]) => ({ materialId: mid(m), sentenceNo: n })),
    })),
    titles: { [GROUP_DRAFT_FIELD]: e.draftTitle },
    analysis: { cond: { method: "tfidf_kmeans" as const, excludedIds: [] as string[], preprocess: { pos: "nouns" as const, stopwords: e.stopwords, minLength: 1 }, mining: { k: 3, minDf: 1, maxDf: 1, ngram: 1 as const } } },
    /** 표현하기 편집기 글(예시 전용 키) */
    drafts: { [GROUP_DRAFT_FIELD]: exampleDraftHtml(e, mats) },
  };
}

/** 글: 문단마다 <p>, 자료 인용은 표현하기 「인용 넣기」와 같은 모양(인용 + 출처 줄) */
export function exampleDraftHtml(e: Example, mats: Material[]) {
  return e.draft
    .map((para) => {
      let html = "";
      let text: string[] = [];
      const flush = () => { if (text.length) html += `<p>${esc(text.join(" "))}</p>`; text = []; };
      for (const b of para) {
        if (typeof b === "string") { text.push(b); continue; }
        flush();
        const m = mats[b.quote[0]];
        html += `<blockquote><p>${esc(sentencesOf(m)[b.quote[1] - 1])}</p></blockquote><p>${esc(citation(m))}</p>`;
      }
      flush();
      return html;
    })
    .join("");
}

/** 분석 1.0 결과 두 번(불용어 없이 처음 → 불용어 넣고 다시, 뒤의 것을 채택). 분석 서버로 한 번 계산해 둔 고정 결과 */
export type ExampleRuns = { first: RunResult; adopted: RunResult };

/** 고정 결과 하나를 /api/runs 모양으로. id: ex-run(채택) · ex-run-first(처음) */
export function exampleRun(e: Example, mats: Material[], result: RunResult, first = false): { summary: RunSummary; full: RunFull } {
  const base = {
    id: first ? "ex-run-first" : "ex-run",
    method: result.method,
    params: { preprocess: { pos: "nouns" as const, stopwords: first ? [] : e.stopwords, minLength: 1 }, mining: { k: 3, minDf: 1, maxDf: 1, ngram: 1 as const } },
    materialIds: mats.map((m) => m.id),
    note: first ? "불용어 없이 처음 돌린 결과. 주제 낱말이 대표 낱말에 섞여 나왔어요." : `불용어 ${e.stopwords.map((w) => `「${w}」`).join("")}를 넣고 다시 돌린 결과 — 이 결과를 채택했어요.`,
    createdAt: first ? "2026-11-28T09:00:00.000Z" : AT,
    createdBy: EXAMPLE_ME,
  };
  const summary = { k: result.k, clusters: result.clusters.map((c) => ({ size: c.size, terms: c.terms.slice(0, 5).map((t) => t.term) })), metrics: result.metrics, warnings: result.warnings.length };
  return { summary: { ...base, summary }, full: { ...base, result, groupId: mats[0].groupId } };
}

const words = (s: string) => s.replace(/[?.!,「」·]/g, " ").split(/\s+/).filter((w) => w.length > 1);

/** 문장 찾기: 질문과 겹치는 낱말(앞 두 글자) 수로 점수. 모둠이 바구니에 담은 문장은 그 질문에서 위로 */
export function exampleMatch(q: string, mats: Material[], top = 8, e?: Example) {
  const qw = words(q);
  const picked = new Map((e?.baskets ?? []).filter((b) => e!.picks[b.q] === q).map((b) => [`ex-m${b.m + 1}:${b.s}`, b.basket === "use" ? 0.45 : 0.4]));
  const hits = mats.flatMap((m) =>
    sentencesOf(m).map((sentence, i) => {
      const shared = [...new Set(words(sentence).filter((w) => qw.some((x) => x.slice(0, 2) === w.slice(0, 2))))];
      const score = Math.min(0.95, 0.25 + 0.09 * shared.length + (picked.get(`${m.id}:${i + 1}`) ?? 0));
      return { materialId: m.id, sentenceNumber: i + 1, sentence, score, sharedWords: shared, tfidfScore: score, embeddingScore: score };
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

/** 학생 기록 장치(/api/reflection) 답: 분석 2.0 바구니 카드 + 성찰 답 */
export function exampleReflection(e: Example, mats: Material[]) {
  const cards = e.baskets.map((b, i) => {
    const m = mats[b.m];
    return [`basket2:${m.id}:${b.s}`, JSON.stringify({ basket: b.basket, materialId: m.id, sentenceNumber: b.s, sentence: sentencesOf(m)[b.s - 1], question: e.picks[b.q], why: b.why, at: i + 1 })];
  });
  return { ...Object.fromEntries(cards), ...e.reflection } as Record<string, string>;
}

export { EXAMPLES };
