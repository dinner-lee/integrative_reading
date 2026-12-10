import assert from "node:assert/strict";
import { QFT_CONTENT } from "../src/lib/qft-content";
import { focusWords, questionTip, reasonTip } from "../src/lib/tips";

const q = (text: string, mark: "" | "open" | "closed" = "") => ({ text, mark });
assert.equal(questionTip({ questions: [], focus: "" }, 0).title, "일단 하나");
assert.equal(questionTip({ questions: [q("왜 a"), q("왜 b"), q("왜 c")], focus: "" }, 0).title, "다른 머리로도 물어보기");
assert.ok(!questionTip({ questions: [q("왜 a"), q("왜 b"), q("왜 c")], focus: "" }, 0).heads!.includes("왜 "));
assert.equal(questionTip({ questions: [q("누가 a", "closed"), q("왜 b")], focus: "" }, 0).title, "닫힌 질문을 열린 질문으로");
// 누를 때마다 다른 Tip: 8번 누르면 8가지
assert.equal(new Set(Array.from({ length: 8 }, (_, i) => questionTip({ questions: [q("누가 a"), q("왜 b")], focus: "" }, i).title)).size, 8);
assert.equal(new Set(Array.from({ length: 4 }, (_, i) => reasonTip(i).title)).size, 4);
// 상황 글마다 낱말 1~3개, 문장(마침표·물음표)은 만들지 않는다
for (const x of QFT_CONTENT) {
  const w = focusWords(x.text);
  assert.ok(w.length >= 1 && w.length <= 3 && w.every((v) => !/[?.\s]/.test(v)), `${x.id}: ${w}`);
}
console.log("Tip 검증 통과 · 예:", focusWords(QFT_CONTENT[0].text).join(" · "), "/", focusWords(QFT_CONTENT[5].text).join(" · "));

// 글감: 상황 글만으로도 후보가 나오고, 한 대목은 120자 이하·출처가 붙는다
import { SCENARIO_DETAILS } from "../src/lib/qft-scenario-details";
import { passages } from "../src/lib/tips";
const counts = QFT_CONTENT.slice(0, 3).map((x) => {
  const ps = passages([{ title: x.tags.join(" · "), meta: "가상 상황 글", text: `${SCENARIO_DETAILS[x.id]?.background ?? ""} ${x.text}` }], focusWords(x.text, 5));
  assert.ok(ps.length >= 1 && ps.every((p) => p.text.length <= 120 && p.title), x.id);
  return `${x.id}:${ps.length}`;
});
console.log("글감 후보 수(상황 3개):", counts.join(" "));

// 질문 유형 가늠: 대표 문장 20개
import { classifyQuestion } from "../src/lib/tips";
const KIND: [string, "open" | "closed" | "either"][] = [
  ["이 건물은 안전 검사를 받았을까?", "closed"], ["AI가 설계한 건물이 안전한지 어떻게 확인할 수 있을까?", "open"],
  ["왜 지금 이런 일이 생겼을까?", "open"], ["문제가 생기면 누가 책임져야 할까?", "closed"],
  ["이 기술은 언제부터 쓰였나요?", "closed"], ["전기 요금은 얼마나 올랐나?", "closed"],
  ["데이터센터는 어디에 지어졌을까", "closed"], ["주민들은 찬성인가 반대인가", "closed"],
  ["회사가 책임져야 할까, 아니면 개발자가 책임져야 할까?", "closed"], ["이 약은 안전한가요?", "closed"],
  ["세포를 부품처럼 써도 되는 이유는 무엇일까?", "open"], ["안전하다고 말하려면 무엇이 필요할까?", "open"],
  ["사람마다 결과가 다르게 나오면 어떤 점에서 불공평할까", "open"], ["확인을 건너뛰면 무엇이 달라질까?", "open"],
  ["규칙이 있나?", "closed"], ["AI는 틀릴 수 있습니까?", "closed"],
  ["몇 명이 피해를 입었을까", "closed"], ["다른 나라에서는 어떻게 하고 있을까?", "open"],
  ["오가노이드", "either"], ["설계 AI가 배운 자료", "either"],
];
for (const [text, want] of KIND) assert.equal(classifyQuestion(text).kind, want, text);
console.log(`질문 유형 가늠 ${KIND.length}/${KIND.length} 통과`);
