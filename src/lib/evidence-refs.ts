/** 개요 칸에 「근거로 담은」 문장(자료 id + 문장 번호) 한 개씩 빼기·되돌리기 */
/** text = 조직하기에서 ✏️ 로 고친 글(없으면 자료 원문 그대로). 출처(자료·문장 번호)는 그대로 둔다 */
export type EvidenceRef = { materialId: string; sentenceNo: number; text?: string };
export const sameRef = (a: EvidenceRef, b: EvidenceRef) => a.materialId === b.materialId && a.sentenceNo === b.sentenceNo;

/** 빼기: 남은 목록과, 되돌릴 때 쓸 원래 자리(없으면 -1) */
export function dropRef(list: readonly EvidenceRef[], ref: EvidenceRef) {
  const at = list.findIndex((e) => sameRef(e, ref));
  return { at, next: at < 0 ? [...list] : list.filter((_, i) => i !== at) };
}

/** 되돌리기: 원래 자리에 다시 넣는다(이미 있으면 그대로) */
export function putRef(list: readonly EvidenceRef[], ref: EvidenceRef, at: number) {
  if (list.some((e) => sameRef(e, ref))) return [...list];
  const next = [...list];
  next.splice(Math.max(0, Math.min(at, next.length)), 0, { materialId: ref.materialId, sentenceNo: ref.sentenceNo, ...(ref.text ? { text: ref.text } : {}) });
  return next;
}

/** 초안 글에 그 문장이 들어 있나(띄어쓰기·줄바꿈 무시). 너무 짧은 문장은 우연히 맞을 수 있어 뺀다 */
export function textHas(text: string, sentence: string) {
  const squash = (t: string) => t.replace(/\s+/g, "");
  const s = squash(sentence);
  return s.length >= 8 && squash(text).includes(s);
}
