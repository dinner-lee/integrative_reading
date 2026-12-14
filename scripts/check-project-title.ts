/** 개인 프로젝트 제목 규칙 점검: node --import tsx scripts/check-project-title.ts */
import assert from "node:assert/strict";
import { projectTitle } from "../src/lib/project-title";

assert.equal(projectTitle(""), "제목없음");
assert.equal(projectTitle(null), "제목없음");
assert.equal(projectTitle("   "), "제목없음");
assert.equal(projectTitle("  AI 의사는 책임을\n질 수 있을까? "), "AI 의사는 책임을 질 수 있을까?");
const long = "자율주행 자동차가 사고를 내면 그 책임은 운전자와 제조사 중 누구에게 있을까?";
const t = projectTitle(long);
assert.equal(Array.from(t).length, 30);
assert.ok(t.endsWith("…") && long.startsWith(t.slice(0, -1)));
assert.equal(projectTitle("가".repeat(30)), "가".repeat(30)); // 딱 30자는 안 자른다
console.log("project-title ok:", t);
