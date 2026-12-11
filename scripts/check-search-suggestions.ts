import assert from "node:assert/strict";
import { cleanSuggestions } from "../src/lib/search-suggestions";

assert.deepEqual(cleanSuggestions(["AI 설계 책임", "AI 설계 책임", "인공지능 건축 안전 검증 절차", "AI", "바나나 가격 상승", "AI 어떻게 할까", "AI 건축 안전"], "인공지능 건축 설계"), ["AI 설계 책임", "AI 건축 안전"]);
console.log("추천 검색어 필터 확인");
