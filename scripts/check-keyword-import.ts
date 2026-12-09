// 키 없이 도는 「키워드로 한꺼번에 불러오기」 파서 시험 (가짜 응답 fixture)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readSheet } from "read-excel-file/node";
import { bigkindsItems, guessBigkindsColumns, inRange, markDuplicates, normDate, parseKci, parseNaverNews, parseRiss } from "../src/lib/keyword-import";

const fx = (f: string) => readFileSync(`scripts/fixtures/${f}`, "utf8");

const naver = parseNaverNews(JSON.parse(fx("naver-news.json")));
assert.equal(naver.length, 2);
assert.equal(naver[0].title, '청소년 스마트폰 "과의존" 늘어');
assert.equal(naver[0].content, "조사 결과 청소년의 과의존 위험군이 & 늘었다.");
assert.equal(naver[0].url, "https://www.example-news.co.kr/a/1");
assert.equal(naver[0].source, "example-news.co.kr");
assert.equal(naver[0].publishedAt, "2026-12-08");
assert.equal(naver[1].url, "https://n.news.naver.com/a/2"); // 원문 링크가 없으면 네이버 링크
assert.equal(naver[1].content, "학교 휴대폰 수거 논쟁"); // 요약이 비면 제목
assert.equal(naver[1].publishedAt, "2026-03-02");

const kci = parseKci(fx("kci-article.xml"));
assert.equal(kci.total, 2);
assert.equal(kci.items[0].title, "청소년 스마트폰 과의존 연구");
assert.equal(kci.items[0].content, "이 연구는 <과의존>을 살핀다.");
assert.equal(kci.items[0].source, "교육연구 · 가나다, 라마바");
assert.equal(kci.items[0].publishedAt, "2025-03");
assert.match(kci.items[0].url!, /ART000001/);
assert.equal(kci.items[1].content, "휴대폰 규제의 효과 (초록 없음)");
assert.equal(kci.items[1].publishedAt, "2024");
assert.equal(parseKci("<MetaData><outputData><result><resultMsg>등록되지 않은 key 입니다.</resultMsg></result></outputData></MetaData>").error, "등록되지 않은 key 입니다.");

const riss = parseRiss(fx("riss.xml"));
assert.equal(riss.error, null);
assert.equal(riss.items[0].title, "스마트폰 사용 시간과 학업");
assert.match(riss.items[0].content, /가나다, 교육논총, 12\(3\), 2023/);
assert.equal(parseRiss("<record><head><totalcount>0</totalcount><Error>004</Error><ErrorMessage>인증 오류</ErrorMessage></head></record>").error, "인증 오류");

async function main() {
const table = (await readSheet(readFileSync("scripts/fixtures/bigkinds-sample.xlsx"))).map((r) => r.map((c) => (c == null ? "" : String(c))));
const cols = guessBigkindsColumns(table[0]);
assert.deepEqual(cols, { title: 4, content: 7, date: 1, press: 2, writer: 3, url: 8 });
const bk = bigkindsItems(table, cols);
assert.equal(bk.length, 3);
assert.deepEqual(bk[0], { provider: "bigkinds", title: "청소년 스마트폰 과의존 늘어", content: "과의존 위험군이 늘었다는 조사가 나왔다.", url: "https://example.com/n1", source: "가상일보 · 홍길동 기자", publishedAt: "2026-12-01", mediaType: "news" });
assert.equal(bk[1].content, "학교 휴대폰 수거 논쟁");
assert.equal(bk[1].url, null);

const marked = markDuplicates(bk, [{ title: "학교 휴대폰  수거 논쟁", url: null }]);
assert.deepEqual(marked.map((m) => m.dup), [false, true, true]); // 기존과 같은 제목 · 목록 안 같은 제목

assert.equal(normDate("2026.12.09"), "2026-12-09");
assert.ok(inRange("2026-03-02", "2026-01-01", "2026-12-31"));
assert.ok(!inRange("2025-12-31", "2026-01-01"));
assert.ok(inRange("2026", "2026-05-01", "2026-06-01"));

console.log("키워드 불러오기: 네이버 2건·KCI 2건·RISS 1건·빅카인즈 3행 파싱, 중복·날짜 거르기 모두 통과");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
