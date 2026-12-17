import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { normalizeFeatures } from "@/lib/stages";

let features;
vi.mock("../context", () => ({ useRoomCtx: () => ({ me: { classroom: { features } } }) }));
vi.mock("@/lib/client/logger", () => ({ track: () => {} }));
vi.mock("../Missing", () => ({ GO_STAGE: "go-stage" }));

import { PrepStage } from "./PrepStage";

describe("분석 준비 글자 속도", () => {
  it("기본값과 잘못된 값을 0.25로 정규화하고 유효한 값을 유지한다", () => {
    expect(normalizeFeatures(null).prepTwRate).toBe(0.25);
    expect(normalizeFeatures({ prepTwRate: 2 }).prepTwRate).toBe(0.25);
    expect(normalizeFeatures({ prepTwRate: 0.5 }).prepTwRate).toBe(0.5);
  });

  it.each([[undefined, "0.25"], [{ prepTwRate: 0.5 }, "0.5"]])("iframe과 링크에 속도 %s를 적용한다", (value, rate) => {
    features = value;
    const html = renderToStaticMarkup(<PrepStage />);
    const url = `https://baehwa-ai-2026.web.app/eokkeo1.html?tw=${rate}&amp;twlock=1`;
    expect(html).toContain(`src="${url}"`);
    expect(html).toContain(`href="${url}"`);
  });
});
