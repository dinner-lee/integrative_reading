import assert from "node:assert/strict";
import { cleanSuggestions } from "../src/lib/search-suggestions";

// 2~3낱말만, 4낱말 이상·한 낱말·질문 말투·관계없는 것·띄어쓰기만 다른 중복 빼기
assert.deepEqual(cleanSuggestions(["AI 설계 책임", "AI설계 책임", "인공지능 건축 안전 검증 절차", "AI", "바나나 가격 상승", "AI 어떻게 할까", "AI 건축 안전", "건축물 책임 소재"], "인공지능이 설계한 건축물의 안전은 누가 책임져야 하는가"), ["AI 설계 책임", "AI 건축 안전", "건축물 책임 소재"]);
// 「AI」「안전」 같은 흔한 말만 겹치면 관계없는 것으로 본다
assert.deepEqual(cleanSuggestions(["AI 안전", "전기차 배터리", "신약 후보 검증"], "AI 신약 후보 물질의 안전"), ["신약 후보 검증"]);
console.log("추천 검색어 필터 확인");
