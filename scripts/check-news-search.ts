// 「🔎 뉴스 검색」 순수 함수 시험 (네트워크 없이)
import assert from "node:assert/strict";
import { hasAllWords, decodeHtml, extractArticle, ogImage, parseBingRss, robotsAllows, trimTail, buildNewsQuery, splitExcluded, queryWords, cleanSynonyms, variantQueries, relevantHit, orderHits, scoreHit, hitMatch, hlSegments, hlSentences, moveItem } from "../src/lib/news-search";

const rss = `<rss><channel><item><title>필터버블 &apos;네&apos;</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;url=https%3a%2f%2fwww.ajunews.com%2fview%2f1&amp;c=1</link><description>요약 &amp; 설명</description><pubDate>Wed, 26 Jan 2022 07:48:00 GMT</pubDate><News:Source>아주경제</News:Source><News:Image>http://www.bing.com/th?id=ONUT.abc&amp;pid=News</News:Image></item><item><title>x</title><link>javascript:1</link></item></channel></rss>`;
const hits = parseBingRss(rss);
assert.equal(hits.length, 1);
assert.deepEqual(hits[0], { title: "필터버블 '네'", url: "https://www.ajunews.com/view/1", source: "아주경제", publishedAt: "2022-01-26", summary: "요약 & 설명", image: "https://www.bing.com/th?id=ONUT.abc&pid=News" });

const robots = "User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /news/\nAllow: /news/view/\nDisallow: /*.pdf$\n";
assert.equal(robotsAllows(robots, "/news/view/1"), true);
assert.equal(robotsAllows(robots, "/news/list"), false);
assert.equal(robotsAllows(robots, "/a.pdf"), false);
assert.equal(robotsAllows(robots, "/a.pdfx"), true);
assert.equal(robotsAllows("", "/x"), true);
assert.equal(robotsAllows("User-agent: *\nDisallow: /\n", "/x"), false);

const long = "필터버블은 알고리즘이 이용자가 좋아할 만한 정보만 골라 보여 주면서 생기는 현상이다. ".repeat(6);
assert.equal(extractArticle(`<script type="application/ld+json">{"articleBody":"${long}"}</script>`), long.trim());
const box = `<div class="nav">메뉴</div><div id="article_body"><p>${long}</p><figure><figcaption>사진 설명</figcaption></figure><div>둘째 줄도 본문이다.</div></div><footer>저작권</footer>`;
const got = extractArticle(box);
assert.ok(got.startsWith("필터버블은") && got.includes("둘째 줄") && !got.includes("사진 설명") && !got.includes("저작권"), got);
assert.equal(extractArticle("<p>짧다</p>"), "");

// 꼬리 정리: 실제 필터버블 기사(아주경제·주간동아·아시아경제·연합) 끝 모양을 줄인 것
const para = (n: number) => `${n}번째 문단은 필터버블이 이용자의 시야를 좁힌다는 점을 여러 신문 기사와 연구 자료로 차근차근 보여 주며 마지막에 이렇게 끝난다.`;
const body = [para(1), "소제목 한 줄", para(2), para(3)];
const tails: [string, string[]][] = [
  ["아주경제", ["0 / 300", "추천 기사", "시한 지났는데 전공의 복귀 '미미한 수준'...271명 추가돼 누적 565명", "한동훈 \"함께 정치하고 싶다\"…김영주 \"늦지 않게 답할 것\""]],
  ["주간동아", ["투(投)벤저스", "연말에 해외 주식 손익 점검하면 인당 55만 원 아낀다", "한국예탁결제원에 따르면 국내 투자자의 미국 주식 보유액은 11월 26일 기준 1590억 달러(약 214조 원)다. 해외 주식 …"]],
  ["아시아경제", ["최일권 기자 igchoi@asiae.co.kr", "함께 보면 좋은 기사", "어딘가 낯선 12월…우리가 알던 겨울이 아니다", "정청래 \"김민석과 갈등, 나도 갑갑하다…빨리 해결됐으면 좋겠다\""]],
  ["연합", ["[email protected]", "(끝)", "<저작권자(c) 연합뉴스, 무단 전재-재배포, AI 학습 및 활용 금지>"]],
  ["오마이뉴스", ["이 기사가 마음에 드시나요?", "독자의견0"]],
];
for (const [name, tail] of tails) assert.equal(trimTail([...body, ...tail].join("\n")), body.join("\n"), name);
// 본문 사이에 끼어든 제목 목록(짧은 줄 4개 이상)은 빼고, 마침표로 끝나는 짧은 마지막 문장은 남긴다
const mid = [para(1), "꼭 봐야 할 주요 뉴스", "\"스타벅스, 그렇게 늘리더니 결국\"…남 좋은 일", "\"내일 0시30분부터 풀립니다\"…200만원어치", "'이 자격증' 연봉 10% 올려준다", para(2), "그는 이렇게 말했다."];
assert.equal(trimTail(mid.join("\n")), [para(1), para(2), "그는 이렇게 말했다."].join("\n"));
// 상자 추출에도 적용된다
assert.ok(!extractArticle(`<div id="article_body"><p>${long}</p><p>관련기사</p><p>다른 기사 제목</p></div>`).includes("관련기사"));

const euc = new Uint8Array([0xc7, 0xca]); // "필" in EUC-KR
assert.equal(decodeHtml(euc.buffer, "text/html; charset=euc-kr"), "필");
// 원문 대표 그림: og:image(상대 주소·http → https), 없으면 null
assert.equal(ogImage(`<meta content="/img/a.jpg" property="og:image">`, "http://news.example.com/v/1"), "https://news.example.com/img/a.jpg");
assert.equal(ogImage(`<meta name="twitter:image" content="https://x.com/b.png">`, "https://a.com/"), "https://x.com/b.png");
assert.equal(ogImage(`<meta property="og:title" content="제목">`, "https://a.com/"), null);
// RSS 요약의 HTML 기호(두 번 감싼 것 포함)
assert.equal(parseBingRss(`<item><title>&amp;lsquo;필터&amp;rsquo; &amp;middot; 버블</title><link>https://a.com/1</link><description>x</description></item>`)[0].title, "‘필터’ · 버블");
// 검색 단어 여러 개 + 제외할 단어 → 질의, 받은 결과에서 제외 단어가 든 기사 거르기
{
  // 띄어쓴 검색어도 낱말로 나눠 조사를 떼고 찾는다(따옴표로 묶지 않음). 사용자가 "…" 로 감싼 것만 그대로
  assert.equal(buildNewsQuery(["필터버블", "추천 알고리즘"], "all", ["부동산", "해외 주식"]), '필터버블 추천 알고리즘 -부동산 -"해외 주식"');
  assert.equal(buildNewsQuery(["제약 회사의 책임"], "all", []), "제약 회사 책임");
  assert.equal(buildNewsQuery(['"제약 회사의 책임"', "윤리"], "all", []), '"제약 회사의 책임" 윤리');
  assert.equal(buildNewsQuery(["제약 회사의 책임", "윤리"], "any", []), "(제약 | 회사 | 책임 | 윤리)");   // 12/11 하나라도 = 낱말마다 OR
  assert.equal(buildNewsQuery(["제약 회사의 책임"], "any", []), "(제약 | 회사 | 책임)");
  assert.deepEqual(queryWords(["제약 회사의 책임", "회사가"]), ["제약", "회사", "책임"]);
  // 비슷한 말 거르기·바꾼 검색어
  assert.deepEqual(cleanSynonyms("책임", ["불명료", "무책임", "책임", "의무", "약", "법적 책임", "긴 문장으로 된 설명입니다", "제약사"]), ["의무", "제약사"]);
  assert.deepEqual(variantQueries(["제약", "회사", "책임"], { 제약: ["제약사", "의약품"], 회사: ["기업"] }, 4).map((v) => v.q), ["제약사 회사 책임", "제약 기업 책임", "의약품 회사 책임"]);
  // 바꾼 검색어로 찾은 기사: 원래 낱말이나 바꾼 말이 실제로 든 것만
  assert.equal(relevantHit({ title: "의약품 업계 윤리", summary: "" }, ["제약", "회사", "책임"], "의약품"), true);
  assert.equal(relevantHit({ title: "주식 병합 승부수", summary: "경영 정상화" }, ["제약", "회사", "책임"], "의약품"), false);
  // 관련도 순서: 원래 낱말이 다 든 것 맨 위, 넓힌 말로만 걸린 것은 「관련 낮음」
  {
    const w = ["제약", "회사", "책임"];
    const list = [
      { title: "영진약품 주식 병합", summary: "경영 정상화", publishedAt: "2026-12-04" },
      { title: "제약 회사의 책임 논란", summary: "", publishedAt: "2026-11-01" },
      { title: "AI 의무기록 공급", summary: "병원", publishedAt: "2026-12-10" },
      { title: "제약바이오 책임경영", summary: "자사주", publishedAt: "2026-12-05" },
    ];
    const v = orderHits(list, w, ["의무"], "rel");
    assert.deepEqual(v.main, [1, 3]);
    assert.deepEqual(v.low, [2, 0]);
    assert.deepEqual(orderHits(list, w, ["의무"], "new").main, [3, 1]);
    // 칩·말풍선: 제목에 든 것 / 요약에만 든 것 / 비슷한 말 / 없는 낱말
    assert.deepEqual(hitMatch(scoreHit({ title: "제약 책임", summary: "의약품 회사 의무" }, [...w, "윤리"], ["의약품", "의무"]), [...w, "윤리"], ["의약품", "의무"]), { n: 3, total: 4, title: ["제약", "책임"], summary: ["회사"], syn: ["의약품", "의무"], missing: ["윤리"] });
  }
  // 요약 형광펜: 낱말 든 문장만 칠하고 낱말(띄어쓰기·대소문자 무시)은 진하게
  {
    const seg = hlSegments("날씨가 맑다. 제약 회사가 책임을 졌다. AI는 끝!", ["제약회사", "ai"]);
    assert.equal(seg.map((x) => x.text).join(""), "날씨가 맑다. 제약 회사가 책임을 졌다. AI는 끝!");
    assert.deepEqual(seg.filter((x) => x.word).map((x) => x.text), ["제약 회사", "AI"]);
    assert.deepEqual(seg.filter((x) => !x.hl).map((x) => x.text), ["날씨가 맑다. "]);
    assert.deepEqual(hlSegments("낱말 없음", ["제약"]), [{ text: "낱말 없음", hl: false, word: false }]);
    // 「첫 문장 외 N건」: 낱말 든 문장만 골라 센다
    assert.equal(hlSentences("제약 회사. 날씨. AI 이야기. 제약 끝", ["제약", "ai"]).filter((x) => x.some((g) => g.hl)).length, 3);
    // 앞에 쓴 낱말이 든 기사가 점수가 같으면 위로
    assert.deepEqual(orderHits([{ title: "회사", summary: "", publishedAt: "2026-12-10" }, { title: "제약", summary: "", publishedAt: "2026-12-01" }], ["제약", "회사"], [], "rel").main, [1, 0]);
  }
  assert.equal(buildNewsQuery(["필터버블", " 유튜브 ", "필터버블"], "any", []), "(필터버블 | 유튜브)");
  const hits = [{ title: "필터버블과 부동산 시장", summary: "x" }, { title: "필터 버블이란", summary: "해외  주식 이야기" }, { title: "유튜브 추천", summary: "알고리즘" }];
  const { kept, removed } = splitExcluded(hits, ["부동산", "해외 주식"]);
  assert.deepEqual(kept.map((h) => h.title), ["유튜브 추천"]);
  assert.deepEqual(removed.map((h) => h.hit), ["부동산", "해외 주식"]); // 띄어쓰기가 달라도 걸린다
  assert.equal(splitExcluded(hits, []).kept.length, 3);
}
console.log("news-search OK");

assert.equal(hasAllWords({ title: "AI 제약 회사", summary: "책임과 윤리" }, ["ai", "제약 회사", "책임", "윤리"]), true);
assert.equal(hasAllWords({ title: "제약 회사", summary: "책임" }, ["제약", "회사", "책임", "윤리"]), false);

const items = ["a", "b", "c", "d"];
assert.deepEqual(moveItem(items, 3, 0), ["d", "a", "b", "c"]);
assert.deepEqual(moveItem(items, 0, 4), ["b", "c", "d", "a"]);
assert.deepEqual(moveItem(items, 2, 1), ["a", "c", "b", "d"]);
assert.deepEqual(moveItem(items, 0, 2), ["b", "a", "c", "d"]);
assert.deepEqual(moveItem(items, 1, 1), items);
assert.deepEqual(moveItem(items, 1, 2), items);
