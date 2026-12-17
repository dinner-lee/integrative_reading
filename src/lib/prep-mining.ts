/**
 * 3.5 분석 준비 「손으로 해 보는 텍스트 마이닝」 계산부.
 * 배화 수업 사이트 theory.html ACT.eokkeo1 의 p6(낱말 세기 → 특징어 → 비슷한 문장 묶기)를 그대로 옮겼다.
 */
export const DEMO_SENTENCES = [
  "주말에 친구와 영화를 봤다", "주말에 가족과 영화를 봤다", "주말에 집에서 늦게까지 잠을 잤다", "주말에 하루 종일 잠을 잤다",
  "주말에 친구와 떡볶이를 먹었다", "주말에 가족과 고기를 먹었다", "주말에 도서관에서 수학 공부를 했다", "주말에 학원에서 영어 공부를 했다", "주말에 강아지와 공원을 산책했다",
];
const JOSA = ["에서", "까지", "으로", "와", "과", "를", "을", "이", "가", "은", "는", "에", "도", "로", "랑"];

function stem(raw: string): string {
  const w = raw.replace(/[.,!?~"'·…]/g, "");
  for (const j of JOSA) if (w.length > j.length && w.endsWith(j)) return w.slice(0, -j.length);
  return w;
}
export const tokenize = (s: string): string[] => s.trim().split(/\s+/).map(stem).filter(Boolean);

export type Sentence = { text: string; words: string[]; mine: boolean };
export const buildSentences = (mine: string): Sentence[] =>
  [{ text: mine.trim(), words: tokenize(mine), mine: true }, ...DEMO_SENTENCES.map((t) => ({ text: t, words: tokenize(t), mine: false }))];

/** 낱말이 몇 문장에 나오는지(문장당 1번) */
export function docCounts(sens: Sentence[]): Map<string, number> {
  const m = new Map<string, number>();
  sens.forEach((s) => new Set(s.words).forEach((w) => m.set(w, (m.get(w) ?? 0) + 1)));
  return m;
}

/** 겹치는 낱말이 있는 문장끼리 묶는다. 「주말」처럼 절반 넘게 나오는 말은 쓰지 않고, 혼자 남은 문장은 「그 밖」 한 묶음, 묶음은 최대 6개 */
export function groupSentences(sens: Sentence[]): number[][] {
  const m = docCounts(sens);
  const groups: { ids: number[]; ws: Set<string> }[] = [];
  sens.forEach((s, i) => {
    const ws = new Set(s.words.filter((w) => (m.get(w) ?? 0) <= sens.length / 2));
    let best = -1, bs = 0;
    groups.forEach((g, k) => { const sh = [...ws].filter((w) => g.ws.has(w)).length; if (sh > bs) { bs = sh; best = k; } });
    if (best >= 0 && groups[best].ids.length < 4) { groups[best].ids.push(i); ws.forEach((w) => groups[best].ws.add(w)); }
    else groups.push({ ids: [i], ws });
  });
  const out = groups.filter((g) => g.ids.length > 1).map((g) => g.ids);
  const solo = groups.filter((g) => g.ids.length === 1).flatMap((g) => g.ids);
  if (solo.length) out.push(solo);
  return out.slice(0, 6);
}
