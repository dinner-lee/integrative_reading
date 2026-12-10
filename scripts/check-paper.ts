import assert from "node:assert/strict";
import { findDoi, fromCrossref, looksScanned, pdfPages, plainAbstract } from "../src/lib/paper";

assert.equal(findDoi("https://doi.org/10.1038/nature12373"), "10.1038/nature12373");
assert.equal(findDoi("DOI: 10.5392/JKCA.2013.13.11.739."), "10.5392/JKCA.2013.13.11.739");
assert.equal(findDoi("https://x.kr/a?doi=10.1234%2Fabc.5&x=1"), "10.1234/abc.5");
assert.equal(findDoi("https://www.dbpia.co.kr/journal/articleDetail?nodeId=NODE99999999"), null);
assert.equal(plainAbstract("<jats:title>Abstract</jats:title><jats:p>가 &amp; 나</jats:p>"), "가 & 나");
const p = fromCrossref("10.1/x", { title: ["제목"], author: [{ family: "김", given: "하늘" }, { family: "Lee", given: "B." }], "container-title": ["학술지"], issued: { "date-parts": [[2024, 3]] } });
assert.deepEqual([p.title, p.authors, p.journal, p.year, p.abstract], ["제목", "김하늘, B. Lee", "학술지", "2024", ""]);
assert.equal(fromCrossref("10.1/x", {}).year, "");
const enc = (s: string) => new TextEncoder().encode(s);
assert.equal(pdfPages(enc("%PDF-1.4 <</Type /Pages /Count 2>> <</Type /Page>> <</Type/Page >>")), 2);
assert.equal(pdfPages(enc("%PDF-1.7 <</Type /Pages /Kids [] /Count 7>>")), 7);
assert.equal(pdfPages(enc("%PDF-1.7 stream")), null);
assert.equal(looksScanned(0, 1), true);
assert.equal(looksScanned(2900, 2), false);
assert.equal(looksScanned(40, null), true);
console.log("논문 도우미 검증 통과");
