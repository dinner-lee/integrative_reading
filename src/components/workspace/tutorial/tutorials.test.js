import { existsSync } from "node:fs";
import { TUTORIALS } from "./tutorials";
import { charMs } from "./StageTutorial";
import { TAB_STAGES, stageNum, isStageKey } from "@/lib/stages";

const MOODS = ["talk", "smile", "cry", "walk", "surprised", "think"];

describe("단계 튜토리얼 자료", () => {
  it("2~6단계(plan·collect·analyze·organize·write)마다 대사가 있다", () => {
    for (const k of ["presurvey", "plan", "collect", "analyze", "organize", "write"]) expect(TUTORIALS[k]?.lines.length).toBeGreaterThan(3);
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
  it("쪽→단계 배분: 사전설문은 표지(p1)로 시작, 자료 모으기는 11쪽(p8)을 안 쓴다", () => {
    expect(TUTORIALS.presurvey.lines[0].slide).toBe("p1");
    expect(TUTORIALS.collect.lines.some((l) => l.slide === "p8")).toBe(false);
    expect(new Set(TUTORIALS.collect.lines.map((l) => l.slide))).toEqual(new Set(["p7", "p9", "p10"]));
  });
  it("글자 속도: 0.25배속이면 3.5단계와 같이 글자 하나에 84ms", () => {
    expect(charMs(0.25)).toBe(84);
    expect(charMs(1)).toBe(21);
  });
});
