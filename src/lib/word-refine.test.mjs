import { aiRefine } from "./word-sentences";
// 세련되게(3단계) 응답 거르기: 글에 없는 구절·숫자 구절·후보 2개 미만은 버리고, 후보는 6개까지
describe("aiRefine", () => {
  it("글에 있는 구절만, 후보 2~6개만 남긴다", async () => {
    process.env.UPSTAGE_API_KEY = "test";
    const content = JSON.stringify({ options: [
      { phrase: "도와줘서", candidates: ["긍정적인 영향을 줘서", "힘을 보태 주어", "조력해 주어", "도와줘서"] },
      { phrase: "마음이 좋았다", candidates: ["안심이 되었다", "마음이 든든했다", "a", "b", "c", "d", "e"] },
      { phrase: "없는 말", candidates: ["x", "y"] },
      { phrase: "3명", candidates: ["세 사람", "셋"] },
    ] });
    const fetcher = async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
    const r = await aiRefine("친구 3명이 도와줘서 마음이 좋았다.", { fetcher });
    expect(r.options.map((o) => o.phrase)).toEqual(["도와줘서", "마음이 좋았다"]);
    expect(r.options[0].candidates).toEqual(["긍정적인 영향을 줘서", "힘을 보태 주어", "조력해 주어"]);
    expect(r.options[1].candidates.length).toBe(6);
  });
});
