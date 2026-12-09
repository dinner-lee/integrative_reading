import assert from "node:assert/strict";
import { EXAMPLES } from "../src/lib/scaffold-examples";
import { exampleBoard, exampleMatch, exampleMaterials, exampleReflection } from "../src/lib/example-data";
import { GROUP_DRAFT_FIELD } from "../src/lib/rooms";

// 「예시 보기」 창이 학생 화면 컴포넌트에 넣는 예시 데이터가 각 단계를 채우는지 본다.
assert.equal(EXAMPLES.length, 3);
for (const e of EXAMPLES) {
  assert.equal(e.questions.length, 12);
  const mats = exampleMaterials(e, "example");
  assert.equal(mats.length, 3);
  assert.ok(mats.every((m) => m.content.includes("가상")), `${e.title}: 가상 자료 표시`);
  const b = exampleBoard(e, mats);
  const qs = Object.values(b.qft.questions);
  assert.ok(qs.length >= 12, `${e.title}: 1-2 질문`);
  assert.ok(qs.some((q) => q.mark === "closed") && qs.some((q) => q.mark === "open"), `${e.title}: 1-3 닫힌·열린`);
  assert.deepEqual(b.qft.selectedIds.map((id) => b.qft.questions[id]?.text), [...e.picks], `${e.title}: 1-4 순위`);
  assert.ok(b.outline[1].evidence?.length, `${e.title}: 조직하기 근거`);
  assert.ok(b.drafts[GROUP_DRAFT_FIELD].includes(e.paragraphs[1]), `${e.title}: 표현하기 글`);
  assert.ok(exampleMatch(e.picks[0], mats).length > 0, `${e.title}: 문장 찾기`);
  const r = exampleReflection(e, mats, b);
  assert.ok(Object.keys(r).some((k) => k.startsWith("basket2:")) && r.compare, `${e.title}: 바구니·성찰`);
}
console.log("3 examples: plan·collect·analyze·organize·write·reflect data ok");
