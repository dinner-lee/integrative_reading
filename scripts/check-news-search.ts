// 「🔎 뉴스 검색」 순수 함수 시험 (네트워크 없이)
import assert from "node:assert/strict";
import { decodeHtml, extractArticle, parseBingRss, robotsAllows } from "../src/lib/news-search";

const rss = `<rss><channel><item><title>필터버블 &apos;네&apos;</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;url=https%3a%2f%2fwww.ajunews.com%2fview%2f1&amp;c=1</link><description>요약 &amp; 설명</description><pubDate>Wed, 26 Jan 2022 07:48:00 GMT</pubDate><News:Source>아주경제</News:Source></item><item><title>x</title><link>javascript:1</link></item></channel></rss>`;
const hits = parseBingRss(rss);
assert.equal(hits.length, 1);
assert.deepEqual(hits[0], { title: "필터버블 '네'", url: "https://www.ajunews.com/view/1", source: "아주경제", publishedAt: "2022-01-26", summary: "요약 & 설명" });

const robots = "User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /news/\nAllow: /news/view/\nDisallow: /*.pdf$\n";
assert.equal(robotsAllows(robots, "/news/view/1"), true);
assert.equal(robotsAllows(robots, "/news/list"), false);
assert.equal(robotsAllows(robots, "/a.pdf"), false);
assert.equal(robotsAllows(robots, "/a.pdfx"), true);
assert.equal(robotsAllows("", "/x"), true);
assert.equal(robotsAllows("User-agent: *\nDisallow: /\n", "/x"), false);

const long = "필터버블은 알고리즘이 이용자가 좋아할 만한 정보만 골라 보여 주면서 생기는 현상이다. ".repeat(6);
assert.equal(extractArticle(`<script type="application/ld+json">{"articleBody":"${long}"}</script>`), long.trim());
const box = `<div class="nav">메뉴</div><div id="article_body"><p>${long}</p><figure><figcaption>사진 설명</figcaption></figure><div>둘째 줄</div></div><footer>저작권</footer>`;
const got = extractArticle(box);
assert.ok(got.startsWith("필터버블은") && got.includes("둘째 줄") && !got.includes("사진 설명") && !got.includes("저작권"), got);
assert.equal(extractArticle("<p>짧다</p>"), "");

const euc = new Uint8Array([0xc7, 0xca]); // "필" in EUC-KR
assert.equal(decodeHtml(euc.buffer, "text/html; charset=euc-kr"), "필");
console.log("news-search OK");
