import assert from "node:assert";
import { uniqueQuestions } from "../src/components/workspace/CollectSidePanel";
const q = "감독 기관은 AI 신약을 기존 약과 같은 기준으로 심사하나?\n동물 실험을 AI 예측으로 대신할 수 있는가?\n감독 기관은 AI 신약을 기존 약과  같은 기준으로 심사하나?\n\n1. AI가 찾은 성분의 부작용은 어떻게 확인하는가?\n임상 시험 기간이 줄어들 때 환자의 안전은 어떤 방법으로 지킬 수 있는가?";
const r = uniqueQuestions(q);
assert.equal(r.length, 4); assert.equal(r[2], "AI가 찾은 성분의 부작용은 어떻게 확인하는가?");
console.log("계획 질문 중복 빼기 OK", r.length);
