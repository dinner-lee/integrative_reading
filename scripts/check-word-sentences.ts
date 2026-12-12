/** 낱말 지도 「문장 만들기」 거르기 점검: npx tsx scripts/check-word-sentences.ts */
import assert from "node:assert/strict";
import { resetAiBreakers } from "../src/lib/ai-providers";
import { aiPolish, aiSentences, cleanSentences, editRatio, hasWord } from "../src/lib/word-sentences";
import { diffWords } from "../src/lib/word-diff";

const W = [{ text: "건축사", kind: "phrase" as const }, { text: "서명하다", kind: "predicate" as const, forms: ["서명한"] }];
assert.ok(hasWord("건축사가 도면에 서명했다.", W[1]));
assert.ok(hasWord("건축사에게", W[0]));
assert.ok(!hasWord("설계사가 확인했다.", W[1]));
const ctx = "AI 설계 비용이 12% 줄었다";
const out = cleanSentences([
  "건축사가 서명하면 책임이 그에게 몰린다.", // 통과
  "건축사가 서명하면 책임이 그에게 몰린다", // 겹침
  "건축사는 30% 더 자주 서명한다.", // 지어낸 숫자
  "건축사가 12% 아낀 도면에 서명했다.", // 자료 숫자는 통과
  "건축사가 서명하는 建築 도면.", // 한자
  "건축사는 'sign' 서명한다.", // 따옴표·영어
  "건축사의 책임이 크다.", // 서명 빠짐
  "건축사는 도면에 서명하다.", // 기본형 그대로
  "건축사는 도면에 서명해야 한다는 법이 있다.", // 자료 베낌(아래 evidence)
  42,
], W, ctx, ["건축사는 도면에 서명해야 한다는 법이 있다."]);
assert.deepEqual(out, ["건축사가 서명하면 책임이 그에게 몰린다.", "건축사가 12% 아낀 도면에 서명했다."]);
// 「다른 표현 다시 생성」: 이전 묶음(avoid)에 있던 문장은 다시 안 나온다
assert.deepEqual(cleanSentences(["건축사가 서명하면 책임이 그에게 몰린다.", "건축사는 서명한 뒤에 책임을 진다."], W, "", ["건축사가 서명하면 책임이 그에게 몰린다."]), ["건축사는 서명한 뒤에 책임을 진다."]);
// 「내 문장 다듬기」: 띄어쓰기만 고친 것은 0, 많이 바꾸면 비율이 크다
assert.equal(editRatio("학교에갔다", "학교에 갔다"), 0);
assert.ok(editRatio("AI는 건축사를 돕는다.", "인공지능 기술은 미래 건축 산업을 완전히 바꿀 것이다.") > 0.25);
assert.deepEqual(diffWords("나는 학교을 갔다", "나는 학교에 갔다"), [{ op: "same", text: "나는" }, { op: "del", text: "학교을" }, { op: "add", text: "학교에" }, { op: "same", text: "갔다" }]);

(async () => {
  // 모델 서버가 꺼졌으면 null(화면은 「AI 예시를 불러올 수 없어요」)
  const down = await aiSentences({ words: W, topic: "", question: "", evidence: [] }, { fetcher: async () => { throw new TypeError("fetch failed"); } });
  assert.equal(down, null);
  resetAiBreakers(); // 위에서 꺼진 공급자는 몇 분 쉬게 되므로 시험에선 비운다
  // 5개가 안 되면 한 번 더 부르고, 모은 것을 돌려준다
  let calls = 0;
  const fake: typeof fetch = async () => { calls++; return new Response(JSON.stringify({ message: { content: JSON.stringify({ sentences: [`건축사가 ${calls}번째로 서명했다.`, "건축사가 서명한 도면이 문제였다.", "건축사만 남았다."] }) } })); };
  const r = await aiSentences({ words: W, topic: "t1", question: "", evidence: [] }, { fetcher: fake });
  assert.equal(calls, 2);
  assert.ok(r && r.sentences.length === 2, JSON.stringify(r)); // 「1번째」「2번째」는 지어낸 숫자로 빠지고 겹친 문장은 하나
  resetAiBreakers();
  const ollama = (fixed: string): typeof fetch => async () => new Response(JSON.stringify({ message: { content: JSON.stringify({ fixed }) } }));
  assert.deepEqual(await aiPolish("나는 학교을 갔다.", { fetcher: ollama("나는 학교에 갔다.") }), { state: "ok", text: "나는 학교에 갔다.", model: "qwen2.5:7b" });
  assert.deepEqual(await aiPolish("나는 학교에 갔다.", { fetcher: ollama("나는 학교에 갔다.") }), { state: "same" });
  assert.deepEqual(await aiPolish("나는 학교을 갔다.", { fetcher: ollama("오늘 아침 나는 친구와 함께 즐겁게 학교에 갔다. 날씨가 좋았다.") }), { state: "far" }); // 새 내용·문장 수 바뀜 → 버림
  // 3단계(세련되게)는 낱말을 바꿔도 받는다. 1단계면 너무 많이 바꿨다고 버린다. 말투(~다→~습니다)는 모든 단계에서 버린다
  const smart = "인공지능 활용이 확대되면 일자리가 크게 감소할 것이다.";
  assert.deepEqual(await aiPolish("AI를 많이 쓰면 일자리가 엄청 줄어들 것이다.", { fetcher: ollama(smart), level: 3 }), { state: "ok", text: smart, model: "qwen2.5:7b" });
  assert.deepEqual(await aiPolish("AI를 많이 쓰면 일자리가 엄청 줄어들 것이다.", { fetcher: ollama(smart) }), { state: "far" });
  assert.deepEqual(await aiPolish("AI를 많이 쓰면 일자리가 줄어든다.", { fetcher: ollama("인공지능 활용이 늘면 일자리가 줄어듭니다."), level: 3 }), { state: "far" });
  console.log("check-word-sentences OK");
})();
