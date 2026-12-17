import { existsSync } from "node:fs";
import { TUTORIALS } from "./tutorials";
import { charMs } from "./StageTutorial";
import { TAB_STAGES, stageNum, isStageKey } from "@/lib/stages";

const MOODS = ["talk", "smile", "cry", "walk", "surprised", "think"];

describe("단계 튜토리얼 자료", () => {
  it("2~6단계(plan·collect·analyze·organize·write)마다 대사가 있다", () => {
    for (const k of ["presurvey", "plan", "collect", "analyze", "organize", "write", "postsurvey"]) expect(TUTORIALS[k]?.lines.length).toBeGreaterThan(3);
    expect(TUTORIALS.prep).toBeUndefined(); // 3.5 는 건드리지 않는다
  });
  it("3.5 단계는 단계 목록에서 빠지고 번호는 1~7 그대로, 예전 prep 링크·기록 키는 그대로 받는다", () => {
    expect(TAB_STAGES.map((s) => s.key)).toEqual(["presurvey", "plan", "collect", "analyze", "organize", "write", "postsurvey"]);
    expect(TAB_STAGES.map((s) => stageNum(s.key))).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(isStageKey("prep")).toBe(true);
  });
  it("쓰는 슬라이드 그림과 강아지 그림 파일이 모두 있다", () => {
    for (const t of Object.values(TUTORIALS)) for (const l of t.lines) expect(existsSync(`public/tutorial/slides/${l.slide}.jpg`)).toBe(true);
    for (const m of MOODS) for (let n = 1; n <= 5; n++) expect(existsSync(`public/tutorial/dog/${m}_${n}.png`)).toBe(true); // 모습마다 5장
  });
  it("강조 상자는 슬라이드 안에 있고, 대사마다 상자가 있다", () => {
    for (const t of Object.values(TUTORIALS)) for (const l of t.lines) {
      const [x, y, w, h] = l.box;
      expect(w).toBeGreaterThan(1); expect(h).toBeGreaterThan(1);
      expect(x).toBeGreaterThanOrEqual(0); expect(y).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(100.01); expect(y + h).toBeLessThanOrEqual(100.01);
      expect(MOODS).toContain(l.mood);
    }
  });
  it("쪽→단계 배분(12/17 사장님 확정, 적은 순서대로): 11·15·19·22·24·25쪽은 안 쓴다", () => {
    // 원본 쪽 → 슬라이드 그림 이름
    const SID = { 1: "p1", 2: "p2", 3: "p3", 4: "q4", 5: "q5", 6: "q6", 7: "p4", 8: "p5", 9: "p6", 10: "p7", 12: "p9", 13: "p10", 14: "p11", 16: "p13", 17: "p14", 18: "p15", 20: "p17", 21: "p18", 23: "p20", 26: "p23", 27: "p24", 28: "p25" };
    const want = { presurvey: [1], plan: [2, 7, 8, 9], collect: [10, 3, 4, 5, 6, 18], analyze: [14, 12, 13, 16, 17], organize: [20, 21], write: [23, 26, 27], postsurvey: [28] };
    for (const [k, pages] of Object.entries(want)) {
      const order = TUTORIALS[k].lines.map((l) => l.slide).filter((s, i, a) => a[i - 1] !== s); // 연달아 같은 장은 한 번
      expect(order).toEqual(pages.map((p) => SID[p]));
    }
  });
  it("글자 속도: 0.25배속이면 3.5단계와 같이 글자 하나에 84ms", () => {
    expect(charMs(0.25)).toBe(84);
    expect(charMs(1)).toBe(21);
  });
});
