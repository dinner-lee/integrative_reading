import assert from "node:assert/strict";
import { normalizeJoinName } from "../src/lib/join-name";

assert.equal(normalizeJoinName(" 20610 홍 길동 ", true), "20610홍길동");
assert.equal(normalizeJoinName("12345Alice", true), "12345Alice");
for (const name of ["홍길동", "1234홍길동", "123456홍길동", "12345김", "12345홍길동!", "12345가" + "나".repeat(10)]) {
  assert.equal(normalizeJoinName(name, true), null, name);
}
assert.equal(normalizeJoinName(" 김  하늘 ", false), "김 하늘");
assert.equal(normalizeJoinName(" ", false), null);
console.log("입장 이름 검증 통과");
