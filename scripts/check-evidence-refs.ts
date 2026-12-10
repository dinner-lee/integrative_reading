import assert from "node:assert/strict";
import { dropRef, putRef, textHas } from "../src/lib/evidence-refs";

const a = { materialId: "m1", sentenceNo: 2 }, b = { materialId: "m1", sentenceNo: 5 }, c = { materialId: "m2", sentenceNo: 2 };
const list = [a, b, c];
const cut = dropRef(list, b);
assert.equal(cut.at, 1);
assert.deepEqual(cut.next, [a, c]);
assert.deepEqual(list, [a, b, c], "원래 목록은 그대로");
assert.deepEqual(putRef(cut.next, b, cut.at), list, "되돌리면 같은 자리");
assert.deepEqual(putRef(list, b, 0), list, "이미 있으면 두 번 안 들어감");
assert.deepEqual(putRef([a], c, 9), [a, c], "자리가 넘치면 맨 끝");
assert.equal(dropRef(list, { materialId: "m9", sentenceNo: 1 }).at, -1);
assert.deepEqual(dropRef(list, { materialId: "m9", sentenceNo: 1 }).next, list);
assert.ok(textHas("앞 글.\n학교는  보관함을 운영한다.\n뒤 글", "학교는 보관함을 운영한다."));
assert.ok(!textHas("앞 글. 뒤 글", "학교는 보관함을 운영한다."));
assert.ok(!textHas("가나다", "가나"), "짧은 문장은 판단하지 않음");
console.log("check-evidence-refs: ok");
