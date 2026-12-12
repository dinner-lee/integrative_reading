import assert from "node:assert/strict";
import { ACTION_NEEDS, EMPTY_FACTS, REQS, checklistOf, firstMissing } from "../src/lib/step-requirements";
import { STAGE_KEYS, normalizeOpenStages, normalizeStageModes } from "../src/lib/stages";

for (const ids of Object.values(ACTION_NEEDS)) for (const id of ids) assert.ok(REQS.some((r) => r.id === id), `없는 조건: ${id}`);
for (const s of STAGE_KEYS.filter((s) => s !== "presurvey" && s !== "postsurvey")) assert.ok(checklistOf(s).some((r) => r.required), `${s}: 필수 조건 없음`);
assert.equal(firstMissing("plan.apply", EMPTY_FACTS)?.id, "questions");
assert.equal(firstMissing("plan.apply", { ...EMPTY_FACTS, questions: 2 })?.id, "sorted");
assert.equal(firstMissing("plan.apply", { ...EMPTY_FACTS, questions: 2, sorted: 1 })?.id, "picked");
assert.equal(firstMissing("plan.apply", { ...EMPTY_FACTS, questions: 2, sorted: 1, picked: 1 }), null);
assert.equal(firstMissing("analyze.find", { ...EMPTY_FACTS, picked: 1 })?.stage, "collect");
assert.equal(firstMissing("next.organize", { ...EMPTY_FACTS, evidence: 1 })?.id, "placed");
assert.equal(firstMissing("next.plan", EMPTY_FACTS)?.id, "focus");
console.log("단계 필수 조건: 활동 단계 조건표와 빠진 곳 찾기 검사 통과.");

assert.deepEqual(normalizeOpenStages(["plan", "reflect", "postsurvey"]), ["plan", "postsurvey"]);
assert.equal(normalizeStageModes({ surveys: { pre: "https://example.com", post: "http://example.com" } }).surveys?.pre, "https://example.com");
assert.equal(normalizeStageModes({ surveys: { post: "http://example.com" } }).surveys?.post, undefined);
