/** 띄어쓰기 단위(어절) 비교: 「✨ 내 문장 다듬기」에서 바꾼 부분만 보여 주기 */
export type DiffPart = { op: "same" | "del" | "add"; text: string };

export function diffWords(a: string, b: string): DiffPart[] {
  const x = a.trim().split(/\s+/).filter(Boolean), y = b.trim().split(/\s+/).filter(Boolean);
  // LCS 표(문장 몇 개라 어절 수가 작다)
  const L = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: DiffPart[] = [];
  const push = (op: DiffPart["op"], text: string) => { const last = out[out.length - 1]; if (last?.op === op) last.text += ` ${text}`; else out.push({ op, text }); };
  let i = 0, j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) { push("same", x[i]); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) push("del", x[i++]);
    else push("add", y[j++]);
  }
  while (i < x.length) push("del", x[i++]);
  while (j < y.length) push("add", y[j++]);
  return out;
}
