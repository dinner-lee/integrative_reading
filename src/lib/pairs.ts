/**
 * 조직하기 「주장–근거 짝 맞추기」(짝 판). 한 줄 = 한 문단 = 주장 + 근거(바구니 문장) + 이음말.
 * 모둠 방 저장소(Liveblocks)의 pairs 목록에만 둔다(DB 스키마는 그대로).
 * 「개요로 보내기」는 다 채운 줄마다 개요의 가운데 칸 하나를 만들거나(이미 보낸 줄이면) 고친다.
 */
import { sameRef, type EvidenceRef } from "./evidence-refs";

export type PairBasket = "use" | "other" | "more";
/** 근거 한 장: 바구니 문장을 그대로 들고 온다(다른 모둠원 화면에서도 글이 보이게 문장도 같이 적어 둔다) */
export type PairEvidence = EvidenceRef & { basket: PairBasket; sentence: string };
export type PairRow = { id: string; claim: string; link: string; evidence: PairEvidence[]; /** 마지막으로 개요에 보낸 근거(다음에 보낼 때 뺀 근거를 개요에서도 빼려고) */ sent?: EvidenceRef[]; /** 낱말 지도 「문장 만들기」로 시작한 줄: 고른 낱말과 고른 문장 종류 */ words?: string[]; from?: "data" | "ai" | "own" };

/** 낱말 지도 「문장 만들기」로 「글에 넣기」 한 문장 모음(「📝 내가 만든 문장」). 지워도 짝 판에 들어간 줄은 그대로 */
export type MySentence = { id: string; text: string; words: string[]; at: number };

export type PairSection = { id: string; role: "intro" | "body" | "conclusion"; title: string; point: string; materialIds: readonly string[]; evidence?: readonly EvidenceRef[]; pairId?: string; link?: string; counter?: boolean };

const ref = (e: EvidenceRef): EvidenceRef => ({ materialId: e.materialId, sentenceNo: e.sentenceNo });
/** 개요 칸에 이미 있던 근거는 ✏️ 로 고친 글도 그대로 */
const keepRef = (e: EvidenceRef): EvidenceRef => ({ ...ref(e), ...(e.text ? { text: e.text } : {}) });

/** 덜 채운 것(비었으면 다 채운 줄) */
export function pairMissing(r: Pick<PairRow, "claim" | "link" | "evidence">): ("주장" | "근거" | "이음말")[] {
  return [!r.claim.trim() && ("주장" as const), !r.evidence.length && ("근거" as const), !r.link.trim() && ("이음말" as const)].filter((x) => !!x);
}
/** 「다른 관점」 카드가 든 줄 = 반론 줄 */
export const isCounter = (r: Pick<PairRow, "evidence">) => r.evidence.some((e) => e.basket === "other");

/** 그 줄이 개요에 어떻게 가 있나: none = 아직 안 보냄, same = 개요와 같음, changed = 보낸 뒤 고침 */
export function pairSentState(r: PairRow, outline: readonly PairSection[]): "none" | "same" | "changed" {
  const s = outline.find((x) => x.pairId === r.id);
  if (!s) return "none";
  const refs = r.evidence.map(ref);
  const same = s.point === r.claim.trim() && (s.link ?? "") === r.link.trim() && !!s.counter === isCounter(r) && refs.every((e) => (s.evidence ?? []).some((x) => sameRef(x, e))) && (r.sent ?? []).every((e) => refs.some((x) => sameRef(x, e)) || !(s.evidence ?? []).some((x) => sameRef(x, e)));
  return same ? "same" : "changed";
}

export type SendOp = {
  pairId: string;
  /** 고칠 칸. null 이면 새 가운데 칸을 만든다(끝 칸 앞에) */
  sectionId: string | null;
  point: string;
  link: string;
  counter: boolean;
  /** 칸의 근거 전체(이 줄의 근거 + 개요에서 따로 담아 둔 근거) */
  evidence: EvidenceRef[];
  /** 칸에 더 넣을 자료 */
  addMaterialIds: string[];
  sent: EvidenceRef[];
};

/**
 * 개요로 보낼 계획. 다 채운 줄만 보낸다.
 * - 이미 보낸 줄(칸의 pairId) → 그 칸을 고친다(칸이 또 생기지 않는다)
 * - 처음 보내는 줄 → 아무것도 안 든 빈 가운데 칸이 있으면 그 칸에, 없으면 새 가운데 칸
 * - 처음·끝 칸, 다른 줄의 칸, 내용이 든 칸은 건드리지 않는다
 */
export function planSend(rows: readonly PairRow[], outline: readonly PairSection[]): { ops: SendOp[]; waiting: { id: string; n: number; missing: string[] }[] } {
  const ops: SendOp[] = [];
  const waiting: { id: string; n: number; missing: string[] }[] = [];
  const taken = new Set(outline.filter((s) => s.pairId).map((s) => s.id));
  rows.forEach((r, i) => {
    const missing = pairMissing(r);
    if (missing.length) return void waiting.push({ id: r.id, n: i + 1, missing });
    const empty = (s: PairSection) => s.role === "body" && !taken.has(s.id) && !s.point.trim() && !s.materialIds.length && !s.evidence?.length;
    const target = outline.find((s) => s.pairId === r.id) ?? outline.find(empty) ?? null;
    if (target) taken.add(target.id);
    const refs = r.evidence.map(ref).filter((e, j, all) => all.findIndex((x) => sameRef(x, e)) === j).map((e) => keepRef({ ...e, text: target?.evidence?.find((x) => sameRef(x, e))?.text }));
    const kept = (target?.evidence ?? []).filter((e) => !refs.some((x) => sameRef(x, e)) && !(r.sent ?? []).some((x) => sameRef(x, e))).map(keepRef);
    ops.push({
      pairId: r.id,
      sectionId: target?.id ?? null,
      point: r.claim.trim(),
      link: r.link.trim(),
      counter: isCounter(r),
      evidence: [...refs, ...kept],
      addMaterialIds: [...new Set(refs.map((e) => e.materialId))].filter((id) => !target?.materialIds.includes(id)),
      sent: refs,
    });
  });
  return { ops, waiting };
}
