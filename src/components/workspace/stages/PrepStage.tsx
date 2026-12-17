"use client";

import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { track } from "@/lib/client/logger";
import { Button, Card } from "../../ui";
import { GO_STAGE } from "../Missing";
import { useRoomCtx } from "../context";
import { PrepMining } from "./PrepMining";

/** 배화 수업 사이트의 「주제 통합적 읽기와 보고서 쓰기」 슬라이드(주제통 설명). 12/16 확인: X-Frame-Options·frame-ancestors 없음 */
const SLIDES = "https://baehwa-ai-2026.web.app/eokkeo1.html";
const slidesUrl = (rate: number) => `${SLIDES}?tw=${rate}&twlock=1`;

/**
 * 3.5 분석 준비: 자료 분석하기 전에 주제통(주제 통합적 읽기) 설명 슬라이드를 훑는 단계.
 * 강제가 아니다 — 「다 봤어요」 없이도 위의 단계 막대로 바로 넘어갈 수 있고, 아무것도 저장하지 않는다.
 */
export function PrepStage() {
  const [loaded, setLoaded] = useState(false);
  const rate = useRoomCtx().me?.classroom.features?.prepTwRate ?? 0.25;
  const url = slidesUrl(rate);
  const go = () => {
    track("prep.done", {}, { stage: "prep" });
    window.dispatchEvent(new CustomEvent(GO_STAGE, { detail: "analyze" }));
  };
  return (
    <div className="space-y-4" data-testid="prep-stage">
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold tracking-tight">📺 분석 준비 — 주제통이 뭘까요?</h2>
            <p className="mt-1 text-sm text-ink-2">자료를 분석하기 전에 「주제 통합적 읽기」 슬라이드를 한번 훑어봐요. 다 보지 않아도 다음 단계로 갈 수 있어요.</p>
          </div>
          <a href={url} target="_blank" rel="noreferrer noopener" onClick={() => track("prep.open_link", {}, { stage: "prep" })} className="inline-flex items-center gap-1 text-sm text-accent hover:underline">새 창에서 크게 보기 <ExternalLink size={14} /></a>
        </div>
        <div className="relative overflow-hidden rounded-xl border border-line bg-surface-2">
          {!loaded ? <p className="absolute inset-0 grid place-items-center text-sm text-ink-3">슬라이드를 불러오는 중…</p> : null}
          <iframe key={rate} data-testid="prep-frame" src={url} title="주제 통합적 읽기와 보고서 쓰기 슬라이드" loading="lazy" allow="fullscreen" onLoad={() => setLoaded(true)} className="block h-[min(78vh,760px)] w-full" />
        </div>
        <span className="block text-[12.5px] text-ink-3">슬라이드가 안 보이면 위의 「새 창에서 크게 보기」를 눌러요.</span>
      </Card>
      <PrepMining />
      <div className="flex justify-end">
        <Button variant="primary" onClick={go} data-testid="prep-done">다 봤어요 → 자료 분석하기</Button>
      </div>
    </div>
  );
}
