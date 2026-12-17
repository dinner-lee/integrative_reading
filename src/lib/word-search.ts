import { stemWord } from "./korean-particles";

/** 낱말 지도 검색: 띄어쓰기·대소문자 무시, 부분 일치, 안 맞으면 조사·어미 뗀 말머리로도. 정확히 같은 말 → 앞이 같은 말 → 많이 나온 말 순 */
export function searchWords<T extends { id: string; text: string; forms?: string[]; count?: number }>(nodes: T[], query: string): T[] {
  const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();
  const q = norm(query);
  if (!q) return [];
  const stem = norm(stemWord(query.trim()));
  const rank = (n: T) => {
    const texts = [n.text, ...(n.forms ?? [])].map(norm);
    for (const k of stem === q ? [q] : [q, stem]) {
      if (texts.some((t) => t === k)) return 0;
      if (texts.some((t) => t.startsWith(k))) return 1;
      if (texts.some((t) => t.includes(k))) return 2;
    }
    return -1;
  };
  return nodes.map((n) => ({ n, r: rank(n) })).filter((x) => x.r >= 0).sort((a, b) => a.r - b.r || (b.n.count ?? 0) - (a.n.count ?? 0)).map((x) => x.n);
}
