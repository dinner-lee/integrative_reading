/**
 * 표현하기 「글로 묶기」: 짝 판 줄(주장–근거–이음말)과 「내가 만든 문장」을 문장 조각으로 늘어놓고,
 * 학생이 순서·접속사·문단만 조금 바꿔 글로 잇는다. AI 없이 규칙만 쓴다.
 * 조각 배치(WrapPlan)는 모둠 방 저장소 wrapPlans 에 글(field)마다 둔다.
 */
import { isCounter, type MySentence, type PairRow } from "./pairs";

export type PieceKind = "claim" | "evidence" | "link" | "mine";
export type Piece = { id: string; kind: PieceKind; text: string; /** 짝 판 몇 번 줄(1부터). 내 문장은 0 */ row: number; counter: boolean };
/** order = 조각 순서, conn = 조각 앞 접속사, para = 조각 앞에서 문단 나누기(없으면 기본값), off = 뺀 조각 */
export type WrapPlan = { order: string[]; conn: Record<string, string>; para: Record<string, boolean>; off: string[] };
export const EMPTY_PLAN: WrapPlan = { order: [], conn: {}, para: {}, off: [] };

export const CONNECTORS = ["그래서", "따라서", "그러나", "하지만", "반면에", "또한", "게다가", "예를 들어", "왜냐하면", "즉", "이처럼", "다음으로"] as const;

/** 짝 판 줄 → 주장 · 근거들 · 이음말, 그 뒤에 짝 판에 없는 내 문장 */
export function buildPieces(rows: readonly PairRow[], mine: readonly MySentence[]): Piece[] {
  const out: Piece[] = [];
  rows.forEach((r, i) => {
    const row = i + 1;
    const counter = isCounter(r);
    if (r.claim.trim()) out.push({ id: `${r.id}:c`, kind: "claim", text: r.claim.trim(), row, counter });
    r.evidence.forEach((e) => { if (e.sentence.trim()) out.push({ id: `${r.id}:e:${e.materialId}:${e.sentenceNo}`, kind: "evidence", text: e.sentence.trim(), row, counter: e.basket === "other" }); });
    if (r.link.trim()) out.push({ id: `${r.id}:l`, kind: "link", text: r.link.trim(), row, counter });
  });
  // 「문장 만들기」는 짝 판 줄과 내 문장을 같은 id 로 같이 만든다 → 짝 판에 있는 것은 빼서 두 번 나오지 않게
  const rowIds = new Set(rows.map((r) => r.id));
  mine.forEach((s) => { if (!rowIds.has(s.id) && s.text.trim()) out.push({ id: `m:${s.id}`, kind: "mine", text: s.text.trim(), row: 0, counter: false }); });
  return out;
}

/** 저장해 둔 순서대로 늘어놓고, 새로 생긴 조각은 원래 자리(앞 조각 바로 뒤)에 끼운다. 사라진 조각은 버린다 */
export function arrange(pieces: readonly Piece[], plan: WrapPlan): Piece[] {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const out = plan.order.filter((id) => byId.has(id)).map((id) => byId.get(id)!);
  const placed = new Set(out.map((p) => p.id));
  pieces.forEach((p, i) => {
    if (placed.has(p.id)) return;
    const prev = pieces.slice(0, i).reverse().find((x) => placed.has(x.id));
    const at = prev ? out.findIndex((x) => x.id === prev.id) + 1 : 0;
    out.splice(at, 0, p);
    placed.add(p.id);
  });
  return out;
}

/** 문단 나누기 기본값: 짝 판 줄이 바뀌거나 내 문장이 시작될 때 */
export function paraDefault(prev: Piece | undefined, cur: Piece): boolean {
  return !!prev && prev.row !== cur.row;
}
export const isPara = (plan: WrapPlan, prev: Piece | undefined, cur: Piece) => !!prev && (plan.para[cur.id] ?? paraDefault(prev, cur));

/** 앞 조각과의 관계로 어울리는 접속사(앞쪽이 더 어울림). 첫 조각이면 없음 */
export function recommend(prev: Piece | undefined, cur: Piece, last: boolean): string[] {
  if (!prev) return [];
  if (cur.kind === "evidence") return prev.kind === "evidence" ? ["또한", "게다가"] : cur.counter ? ["반면에", "그러나"] : ["예를 들어", "왜냐하면"];
  if (cur.kind === "link") return cur.counter ? ["그러나", "하지만"] : ["그래서", "따라서"];
  // 새 주장·내 문장
  if (cur.counter) return ["반면에", "그러나"];
  if (last) return ["따라서", "이처럼"];
  return ["또한", "다음으로"];
}

/** 문장 끝에 마침표가 없으면 붙인다 */
const end = (t: string) => (/[.!?。」』"'”’)]$/.test(t) ? t : `${t}.`);
/** 접속사 + 조각. 근거 문장은 글자를 고치지 않는다(근거 점검이 그 문장을 그대로 찾는다) */
const join = (conn: string | undefined, t: string) => (conn ? `${conn} ${t}` : t);

/** 빼지 않은 조각을 문단(문자열 배열)으로 */
export function compose(list: readonly Piece[], plan: WrapPlan): string[] {
  const off = new Set(plan.off);
  const on = list.filter((p) => !off.has(p.id));
  const paras: string[][] = [];
  on.forEach((p, i) => {
    const s = join(plan.conn[p.id], p.kind === "evidence" ? p.text : end(p.text));
    if (!paras.length || isPara(plan, on[i - 1], p)) paras.push([s]);
    else paras[paras.length - 1].push(s);
  });
  return paras.map((ss) => ss.join(" "));
}

/** 마지막 짝 판 줄인가(맺는 접속사 추천용) */
export const isLastRow = (list: readonly Piece[], p: Piece) => p.row > 0 && p.row === Math.max(...list.map((x) => x.row));
