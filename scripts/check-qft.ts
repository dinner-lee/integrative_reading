import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { QFT_CONTENT } from "../src/lib/qft-content";

const source = readFileSync("../서술문/서술문.md", "utf8");
const matches = [...source.matchAll(/### \d+\. (.+?) — .*?\n태그: (.+?) · (.+?)\n(\[가상 상황\][^\n]+)/g)];
assert.equal(matches.length, 42);
assert.equal(QFT_CONTENT.length, 42);
assert.equal(new Set(QFT_CONTENT.map((x) => x.major)).size, 14);
for (const major of new Set(QFT_CONTENT.map((x) => x.major))) assert.equal(QFT_CONTENT.filter((x) => x.major === major).length, 3);
for (const [i, item] of QFT_CONTENT.entries()) {
  assert.deepEqual([item.major, ...item.tags, item.text], matches[i].slice(1));
  assert.ok(!/[?？]/.test([...item.tags, item.text].join(" ")));
}
console.log("QFT: 14개 분야, 42개 서술문과 태그가 원본과 일치하며 물음표가 없습니다.");
