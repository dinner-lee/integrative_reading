import { buildSentences, docCounts, groupSentences, tokenize } from "./prep-mining";

describe("prep-mining", () => {
  it("조사를 떼고 낱말로 나눈다", () => expect(tokenize("주말에 친구와 노래방에 갔다")).toEqual(["주말", "친구", "노래방", "갔다"]));
  it("문장당 한 번씩 센다", () => {
    const m = docCounts(buildSentences("주말에 주말에 혼자 게임을 했다"));
    expect(m.get("주말")).toBe(10);
    expect(m.get("게임")).toBe(1);
  });
  it("묶음은 6개 이하·모든 문장이 한 번씩만 들어간다", () => {
    const sens = buildSentences("주말에 친구와 영화를 봤다");
    const g = groupSentences(sens);
    expect(g.length).toBeLessThanOrEqual(6);
    expect(g.flat().length).toBeLessThanOrEqual(sens.length);
    expect(new Set(g.flat()).size).toBe(g.flat().length);
    expect(g.some((x) => x.includes(0) && x.includes(1))).toBe(true);
  });
});
