import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EXAMPLES } from "../src/lib/scaffold-examples";
import { QFT_CONTENT } from "../src/lib/qft-content";
import { exampleBoard, exampleDraftHtml, exampleMatch, exampleMaterials, examplePhraseMap, exampleReflection, exampleRun, sentencesOf } from "../src/lib/example-data";
import { GROUP_DRAFT_FIELD } from "../src/lib/rooms";
import { scaffoldLength } from "../src/lib/scaffold-content";
import type { ExampleRuns } from "../src/lib/example-data";

// 「예시 보기」 모범작: 3세트 × 6단계 필수 칸이 모두 「완성」 상태로 채워졌는지 본다.
const runs = JSON.parse(readFileSync(new URL("../src/lib/example-runs.json", import.meta.url), "utf8")) as ExampleRuns[];
const full = (s: unknown, min = 1) => typeof s === "string" && s.trim().length >= min;
const textOf = (html: string) => html.replace(/<\/p>|<\/blockquote>/g, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

assert.equal(EXAMPLES.length, 3);
assert.equal(new Set(EXAMPLES.map((e) => e.title)).size, 3, "세트마다 주제가 다르다");
EXAMPLES.forEach((e, i) => {
  const t = e.title;
  const mats = exampleMaterials(e, "example");
  const b = exampleBoard(e, mats);

  // ① 계획: 1-1 전공·추천 상황, 1-2 질문 12~15, 1-3 분류, 1-4 순위(닫힌·열린 섞임)+이유, 1-5 계획·나의 생각
  assert.ok(QFT_CONTENT.some((c) => c.major === e.major && c.text === e.focus), `${t}: 1-1 추천 상황이 전공 목록에 있다`);
  assert.equal(b.qft.focusSource, "recommended");
  const qs = Object.values(b.qft.questions);
  assert.ok(qs.length >= 12 && qs.length <= 15, `${t}: 1-2 질문 ${qs.length}개`);
  assert.ok(qs.every((q) => q.text.endsWith("?")), `${t}: 1-2 진술문 없이 질문으로`);
  assert.equal(new Set(qs.map((q) => q.text)).size, qs.length, `${t}: 1-2 같은 질문 없음`);
  assert.ok(qs.every((q) => q.mark === "open" || q.mark === "closed"), `${t}: 1-3 모든 질문 분류`);
  assert.ok(qs.some((q) => q.parentId), `${t}: 1-3 닫힌→열린 바꿔 쓰기`);
  const picked = b.qft.selectedIds.map((id) => b.qft.questions[id]);
  assert.equal(picked.length, 3, `${t}: 1-4 1~3위`);
  assert.ok(picked.every(Boolean) && new Set(picked.map((q) => q.mark)).size === 2, `${t}: 1-4 닫힌·열린 섞임`);
  assert.ok(full(b.qft.reason, 60), `${t}: 1-4 고른 이유`);
  assert.ok(Object.values(b.plan).every((v) => full(v)), `${t}: 1-5 계획 칸`);
  assert.equal(Object.keys(b.memberPlans).length, 3, `${t}: 1-5 모둠원 셋의 생각`);
  assert.ok(Object.values(b.memberPlans).every((p) => full(p.purpose) && full(p.audience) && full(p.questions)), `${t}: 1-5 나의 생각 칸`);

  // ② 자료: 6~8개, 출처·날짜·요약·썸네일, [예시] 가상 표시
  assert.ok(mats.length >= 6 && mats.length <= 8, `${t}: 자료 ${mats.length}개`);
  for (const m of mats) {
    assert.ok(full(m.title) && full(m.publishedAt) && full(m.content, 60) && full(m.imageUrl), `${t}: ${m.title} 칸`);
    assert.ok(m.source?.startsWith("[예시]") && m.note?.includes("가상"), `${t}: ${m.title} 가상 표시`);
  }

  // ③ 분석 2.0 바구니(쓸 근거 3·다른 관점 2·더 알아볼 것 1, 왜 골랐는지) + 1.0 결과(묶음·핵심 구·연결 관계)
  const r = exampleReflection(e, mats);
  const cards = Object.entries(r).filter(([k]) => k.startsWith("basket2:")).map(([, v]) => JSON.parse(v));
  const count = (k: string) => cards.filter((c) => c.basket === k).length;
  assert.deepEqual([count("use"), count("other"), count("more")], [3, 2, 1], `${t}: 바구니 3·2·1`);
  for (const c of cards) {
    assert.ok(full(c.sentence) && full(c.why, 20) && e.picks.includes(c.question), `${t}: 바구니 카드 칸`);
    assert.ok(exampleMatch(c.question, mats, 8, e).some((h) => h.materialId === c.materialId && h.sentenceNumber === c.sentenceNumber), `${t}: 담은 문장이 그 질문 찾기 결과에 보인다`);
  }
  assert.ok(examplePhraseMap(e.picks[0], mats).nodes.length > 0, `${t}: 낱말 지도`);
  const run = runs[i].adopted;
  assert.equal(runs[i].first.clusters.length, 3, `${t}: 1.0 처음 결과(비교용)`);
  assert.equal(run.clusters.length, e.clusters.length, `${t}: 1.0 묶음 수`);
  run.clusters.forEach((c, k) => {
    assert.deepEqual(c.docIds, e.clusters[k].docs.map((d) => mats[d].id), `${t}: 1.0 묶음 ${k + 1} 자료 = 실제 결과`);
    assert.deepEqual(c.terms.slice(0, 5).map((x) => x.term), e.clusters[k].keywords, `${t}: 1.0 묶음 ${k + 1} 대표 낱말 = 실제 결과`);
    assert.ok(c.phrases?.length && c.relations?.length, `${t}: 1.0 핵심 구·연결 관계`);
  });
  assert.ok(b.clusters.every((c) => full(c.name) && full(c.note) && c.materialIds.length), `${t}: 1.0 묶음 이름·메모`);
  assert.equal(Object.keys(b.decisions).length, mats.length, `${t}: 자료마다 선정·보류`);
  assert.ok(Object.values(b.decisions).every((d) => full(d.reason)), `${t}: 선정·보류 까닭`);
  assert.equal(exampleRun(e, mats, run).full.result.docs.length, mats.length);
  assert.ok(e.stopwords.every((w) => !run.clusters.some((c) => c.terms.slice(0, 5).some((x) => x.term === w))), `${t}: 채택 결과 대표 낱말에 불용어 없음`);

  // ④ 조직: 처음·가운데1·2·끝, 핵심 문장 + 근거 카드, 쓸 근거 3개 모두 배치
  assert.deepEqual(b.outline.map((s) => s.role), ["intro", "body", "body", "conclusion"], `${t}: 개요 4칸`);
  for (const s of b.outline) {
    assert.ok(full(s.point, 20) && s.evidence.length && s.evidenceClusterId, `${t}: ${s.title} 핵심 문장·근거·묶음`);
    for (const ev of s.evidence) assert.ok(sentencesOf(mats.find((m) => m.id === ev.materialId)!)[ev.sentenceNo - 1], `${t}: ${s.title} 근거 문장 있음`);
  }
  for (const c of cards.filter((c) => c.basket === "use")) assert.ok(b.outline.some((s) => s.evidence.some((x) => x.materialId === c.materialId && x.sentenceNo === c.sentenceNumber)), `${t}: 쓸 근거가 개요에 배치됨`);

  // ⑤ 표현: 제목 + 글(근거 인용 표시)
  const html = b.drafts[GROUP_DRAFT_FIELD];
  assert.equal(html, exampleDraftHtml(e, mats));
  assert.ok(full(b.titles[GROUP_DRAFT_FIELD]), `${t}: 글 제목`);
  assert.ok(html.includes("<blockquote>") && html.includes("「"), `${t}: 근거 인용 + 출처`);
  const len = textOf(html).length;
  // 앱 분량 기준(scaffoldLength): 600~800자가 「권장 분량」. 모범작은 760~795자, 13~16문장
  assert.ok(len >= 760 && len <= 795, `${t}: 글 ${len}자 (760~795)`);
  assert.equal(scaffoldLength(textOf(html)).status, "권장 분량", `${t}: 진행 표시 권장 분량`);
  const sentences = (textOf(html).match(/[.?!](?=\s|$)/g) ?? []).length;
  assert.ok(sentences >= 13 && sentences <= 16, `${t}: ${sentences}문장 (13~16)`);

  // ⑥ 성찰: 질문 다섯 답 전부 + 고쳐쓰기 전후
  for (const k of ["compare", "conditions", "limit", "peer", "role"]) assert.ok(full(r[k], 80), `${t}: 성찰 ${k}`);
  assert.ok(r.peer.includes("고치기 전") && r.peer.includes("고친 뒤"), `${t}: 고쳐쓰기 전후`);
  console.log(`${i + 1}. ${t}: 질문 ${qs.length} · 자료 ${mats.length} · 바구니 ${cards.length} · 개요 ${b.outline.length}칸 · 글 ${len}자 ${sentences}문장`);
});
console.log("3 examples × 6 stages: 필수 칸 모두 채움");
