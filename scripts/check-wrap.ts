import assert from "node:assert/strict";
import type { MySentence, PairRow } from "../src/lib/pairs";
import { arrange, buildPieces, compose, EMPTY_PLAN, isLastRow, recommend } from "../src/lib/wrap";

const ev = (m: string, n: number, basket: "use" | "other" = "use") => ({ materialId: m, sentenceNo: n, basket, sentence: `${m}-${n} 문장` });
const rows: PairRow[] = [
  { id: "r1", claim: "주장 하나", link: "그러므로 받쳐 준다", evidence: [ev("a", 1), ev("a", 2)] },
  { id: "r2", claim: "주장 둘", link: "답", evidence: [ev("b", 1, "other")] },
];
const mine: MySentence[] = [{ id: "r1", text: "주장 하나", words: [], at: 1 }, { id: "x", text: "내가 만든 문장", words: [], at: 2 }];
const pieces = buildPieces(rows, mine);
// 짝 판에 든 내 문장(r1)은 빠지고 x 만 남는다
assert.deepEqual(pieces.map((p) => p.id), ["r1:c", "r1:e:a:1", "r1:e:a:2", "r1:l", "r2:c", "r2:e:b:1", "r2:l", "m:x"]);
// 추천
assert.deepEqual(recommend(undefined, pieces[0], false), []);
assert.equal(recommend(pieces[0], pieces[1], false)[0], "예를 들어");
assert.equal(recommend(pieces[1], pieces[2], false)[0], "또한");
assert.equal(recommend(pieces[2], pieces[3], false)[0], "그래서");
assert.equal(recommend(pieces[3], pieces[4], isLastRow(pieces, pieces[4]))[0], "반면에"); // 반론 줄
assert.equal(recommend(pieces[4], pieces[6], false)[0], "그러나");
// 기본: 줄마다 문단, 접속사 없음, 끝에 마침표
assert.deepEqual(compose(pieces, EMPTY_PLAN), ["주장 하나. a-1 문장 a-2 문장 그러므로 받쳐 준다.", "주장 둘. b-1 문장 답.", "내가 만든 문장."]);
// 새 조각은 원래 앞 조각 바로 뒤에 끼운다. 순서 바꾸기·접속사·문단 합치기·빼기
const plan = { order: ["r2:c", "r1:c"], conn: { "r1:e:a:1": "예를 들어" }, para: { "r2:e:b:1": true, "m:x": false }, off: ["r1:e:a:2", "r2:l", "r1:l"] };
const list = arrange(pieces, plan);
assert.deepEqual(list.map((p) => p.id), ["r2:c", "r2:e:b:1", "r2:l", "m:x", "r1:c", "r1:e:a:1", "r1:e:a:2", "r1:l"]);
assert.deepEqual(compose(list, plan), ["주장 둘.", "b-1 문장 내가 만든 문장.", "주장 하나. 예를 들어 a-1 문장"]);
console.log("check-wrap ok");
