import assert from "node:assert/strict";
import { isFooterLine, previewSnippet, stripFooter } from "../src/lib/material-preview";

const footer = "제호 : YTN 사이언스 | 주소 : 서울 | 등록번호 : 서울 | 발행인 : 홍길동 | Copyright";
assert.equal(isFooterLine(footer), true);
assert.equal(isFooterLine("삼성전자가 새로운 반도체 기술을 선보였다고 밝혔습니다."), false);
assert.equal(isFooterLine("홍길동 기자 (a@b.com)"), true);
const body = "첫 번째 문장은 오늘 일어난 소식을 간단하게 전하고 있습니다. 두 번째 문장은 반도체 기술과 삼성전자의 계획을 자세하게 설명합니다.";
const result = previewSnippet(`${body}\n${footer}`, ["반도체", "삼성전자"]);
assert.equal(result.hit, true);
assert.ok(result.text.startsWith("두 번째") && !result.text.includes("제호"));
assert.equal(stripFooter(`본문 문장입니다. ${footer}`), "본문 문장입니다.");
// 한겨레 004: 오디오 대체 문구·「광고」가 본문 앞에 붙어 미리보기가 깨졌다(12/15)
const audio = "0:00Your browser does not support theaudio element.\n2025년 국제학업성취도평가 결과\n광고\n공부할 때 인공지능(AI)에 요약이나 초안 작성을 맡긴 학생은 그렇지 않은 학생보다 성적이 낮은 것으로 나타났다.";
assert.ok(previewSnippet(audio, []).text.startsWith("공부할 때"));
assert.ok(!stripFooter(audio).includes("browser") && !stripFooter(audio).includes("광고"));
console.log("material-preview OK");
