import assert from "node:assert/strict";
import { isCounter, pairMissing, pairSentState, planSend, type PairRow, type PairSection } from "../src/lib/pairs";

const ev = (materialId: string, sentenceNo: number, basket: "use" | "other" | "more" = "use") => ({ materialId, sentenceNo, basket, sentence: `${materialId}-${sentenceNo}` });
const sec = (id: string, role: PairSection["role"], extra: Partial<PairSection> = {}): PairSection => ({ id, role, title: id, point: "", materialIds: [], ...extra });
const outline = [sec("i", "intro"), sec("b1", "body"), sec("b2", "body", { point: "이미 쓴 칸" }), sec("c", "conclusion")];
const r1: PairRow = { id: "r1", claim: " 주장1 ", link: "이음1", evidence: [ev("m1", 2), ev("m2", 3)] };
const r2: PairRow = { id: "r2", claim: "주장2", link: "답", evidence: [ev("m3", 1, "other")] };
const r3: PairRow = { id: "r3", claim: "주장3", link: "", evidence: [] };

assert.deepEqual(pairMissing(r1), []);
assert.deepEqual(pairMissing(r3), ["근거", "이음말"]);
assert.equal(isCounter(r1), false);
assert.equal(isCounter(r2), true);

// 처음 보내기: 빈 가운데 칸 b1 을 쓰고, 내용 있는 b2 는 건드리지 않고 새 칸 하나. 처음·끝은 그대로. 덜 채운 줄은 안 보냄
const first = planSend([r1, r2, r3], outline);
assert.deepEqual(first.ops.map((o) => o.sectionId), ["b1", null]);
assert.equal(first.ops[0].point, "주장1");
assert.deepEqual(first.ops[0].addMaterialIds, ["m1", "m2"]);
assert.equal(first.ops[1].counter, true);
assert.deepEqual(first.waiting, [{ id: "r3", n: 3, missing: ["근거", "이음말"] }]);
assert.equal(pairSentState(r1, outline), "none");

// 보낸 뒤 모습
const after: PairSection[] = [sec("i", "intro"), sec("b1", "body", { pairId: "r1", point: "주장1", link: "이음1", materialIds: ["m1", "m2"], evidence: [{ materialId: "m1", sentenceNo: 2 }, { materialId: "m2", sentenceNo: 3 }, { materialId: "m9", sentenceNo: 9 }] }), sec("b2", "body", { point: "이미 쓴 칸" }), sec("n", "body", { pairId: "r2", point: "주장2", link: "답", counter: true, materialIds: ["m3"], evidence: [{ materialId: "m3", sentenceNo: 1 }] }), sec("c", "conclusion")];
const sent1 = { ...r1, sent: first.ops[0].sent }, sent2 = { ...r2, sent: first.ops[1].sent };
assert.equal(pairSentState(sent1, after), "same");

// 다시 보내기: 새 칸이 생기지 않고 같은 칸을 고친다
const again = planSend([sent1, sent2], after);
assert.deepEqual(again.ops.map((o) => o.sectionId), ["b1", "n"], "중복 칸 없음");
assert.deepEqual(again.ops[0].addMaterialIds, []);
// 개요에서 따로 담은 근거(m9)는 남는다
assert.deepEqual(again.ops[0].evidence, [{ materialId: "m1", sentenceNo: 2 }, { materialId: "m2", sentenceNo: 3 }, { materialId: "m9", sentenceNo: 9 }]);

// 줄에서 근거 하나를 빼고 다시 보내면 개요에서도 빠진다(따로 담은 것은 남음)
const trimmed = { ...sent1, claim: "주장1 고침", evidence: [ev("m1", 2)] };
assert.equal(pairSentState(trimmed, after), "changed");
const upd = planSend([trimmed], after).ops[0];
assert.equal(upd.point, "주장1 고침");
assert.deepEqual(upd.evidence, [{ materialId: "m1", sentenceNo: 2 }, { materialId: "m9", sentenceNo: 9 }]);

// 보낸 칸을 개요에서 지웠으면 새로 만든다
assert.equal(planSend([sent2], after.filter((s) => s.id !== "n")).ops[0].sectionId, null);
console.log("check-pairs: ok");
