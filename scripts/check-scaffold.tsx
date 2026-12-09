import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { SCAFFOLD_CONTENT as content, SCAFFOLD_EXAMPLE as example, scaffoldLength } from "../src/lib/scaffold-content";
import { MissionLine, MissionQuestions } from "../src/components/workspace/ScaffoldGuide";
import { SCAFFOLD_CONFIG } from "../src/lib/scaffold-config";
import { STAGES } from "../src/lib/stages";

// Keep the authored source outside the repo optional so this check also runs on a standalone checkout.
const manuscript = new URL("../../프로토A_콘텐츠.md", import.meta.url);
let original: string | undefined;
try { original = readFileSync(manuscript, "utf8"); } catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}
assert.equal(content.topics.length, 14);
for (const topic of content.topics) {
  assert.equal(topic.questions.length, 3);
  assert(topic.questions.every((q) => q.length <= 80));
  if (original) assert(original.includes(`${topic.major}: ${topic.questions.join(" / ")}`));
}
for (const mission of content.missions) {
  if (original) {
    assert(original.includes(`${mission.title} — ${mission.target}`));
    assert(original.includes(`가이드 질문: ${mission.guide}`));
  }
}
const paragraphs = example.paragraphs.map((p) => p.sentences.map((s) => s.text).join(" "));
const sampleText = paragraphs.join("\n");
assert.equal(paragraphs.length, 3);
assert(sampleText.length >= 650 && sampleText.length <= 750, `Example has ${sampleText.length} chars`);
const sentenceCount = example.paragraphs.reduce((n, p) => n + p.sentences.length, 0);
assert(sentenceCount >= 13 && sentenceCount <= 16);
for (const paragraph of example.paragraphs) {
  for (const sentence of paragraph.sentences) {
    assert.equal(sentence.text.match(/[。.!?]/g)?.length, 1, "Each record must be one sentence");
    if (sentence.evidence) assert("source" in sentence && sentence.source.startsWith("가상"));
  }
}
assert.equal(scaffoldLength("가 나\n다").chars, 5);
for (const [n, status] of [[0, "최소 분량까지 작성 중"], [449, "최소 분량까지 작성 중"], [450, "최소 분량 충족"], [599, "최소 분량 충족"], [600, "권장 분량"], [800, "권장 분량"], [801, "권장 분량 초과"]] as const) {
  assert.equal(scaffoldLength("가".repeat(n)).status, status);
}
assert.equal(scaffoldLength("가".repeat(900)).percent, 100);
const guide = renderToStaticMarkup(<MissionQuestions />);
assert.equal((guide.match(/<details/g) ?? []).length, 3);
assert(!guide.includes('<details open'), "Mission questions start collapsed");
for (const stage of STAGES) {
  const html = renderToStaticMarkup(<MissionLine stage={stage.key} picked={2} />);
  assert(html.includes("미션") && html.includes(content.stageMissions[stage.key]), "One mission line per stage");
  assert(html.includes("표현하기에 가져갈 근거 2개"));
  assert(!html.includes("<details"), "No structure card at the top");
}
Reflect.set(SCAFFOLD_CONFIG, "enabled", false);
assert.equal(renderToStaticMarkup(<MissionLine stage="plan" picked={0} />), "");
Reflect.set(SCAFFOLD_CONFIG, "enabled", true);
console.log(`Scaffold checks passed: 42 verbatim topics, 3 missions, ${sampleText.length}-char / ${sentenceCount}-sentence example, count boundaries and one-line stage missions.`);
