import assert from "node:assert/strict";
import { stripParticle } from "../src/lib/korean-particles";

// 흔한 조사·어미 떼기
for (const [w, want] of [["회사의", "회사"], ["회사가", "회사"], ["회사는", "회사"], ["제약사에서", "제약사"], ["기업으로", "기업"], ["환자를", "환자"], ["정부와", "정부"], ["안전한", "안전"], ["책임", "책임"], ["제약", "제약"]] as const) assert.equal(stripParticle(w), want, w);
// 떼고 2글자 미만이 되면 그대로
for (const w of ["회의", "나라", "약을", "AI"]) assert.equal(stripParticle(w), w, w);
// 알려진 한계(받침 규칙 없이 글자로만 봄) — 바뀌면 이 줄을 고친다
assert.equal(stripParticle("어린이"), "어린");
assert.equal(stripParticle("고양이"), "고양");
assert.equal(stripParticle("고속도로"), "고속도");
console.log("조사 떼기 OK");
// 12/17 검색 모달 「내 질문 1~3위」 낱말 칩: 조사·어미 뗀 말머리만
import { stemWord } from "../src/lib/korean-particles";
for (const [w, want] of [["일자리가", "일자리"], ["영향을", "영향"], ["공정한가?", "공정"], ["사용하는지", "사용"], ["학생들의", "학생"], ["줄어들까", "줄어들"], ["인공지능이라는", "인공지능"], ["데이터", "데이터"], ["AI는", "AI"]] as const) assert.equal(stemWord(w), want, w);
console.log("말머리 OK");
