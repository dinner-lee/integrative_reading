"use client";

import { useEffect, useState } from "react";
import { track } from "@/lib/client/logger";
import { clsx } from "../../ui";
import { MiningSettings } from "../analysis/MiningSettings";
import { Analyze2Stage } from "./Analyze2Stage";

/**
 * 자료 분석하기 2.0의 서브메뉴: 자료 찾기 | 텍스트 마이닝 설정.
 * 설정 탭에 가도 자료 찾기 화면은 없애지 않고 숨겨 둔다(고른 질문·펼친 목록 유지).
 * 설정을 실제로 적용·되돌리면 낱말 지도만 새 설정으로 다시 받는다(자료 찾기 화면은 그대로).
 */
const TABS = [
  { key: "find", label: "자료 찾기" },
  { key: "settings", label: "텍스트 마이닝 설정" },
] as const;

export function Analyze2Tabs() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("find");
  const [applied, setApplied] = useState(0);
  // 설정 탭에서는 작업 칸을 넓게 쓰려고 왼쪽 단계 안내 창·오른쪽 체크리스트 창을 접어 두고, 나갈 때 내가 접은 것만 다시 편다.
  // ponytail: 두 창이 접힘 상태를 밖에서 받지 않아 「접기」 단추를 대신 누른다. 그 창들이 접힘 값을 받게 되면 이 효과는 지운다.
  useEffect(() => {
    if (tab !== "settings") return;
    const mine: string[] = [];
    const timer = setTimeout(() => {
      for (const [panel, pill] of [['aside[aria-label="단계 안내"]', 'button[aria-label="단계 안내 다시 보기"]'], ['[data-testid="checklist"]', '[data-testid="checklist-pill"]']]) {
        const fold = [...document.querySelectorAll<HTMLButtonElement>(`${panel} button`)].find((b) => b.textContent?.trim() === "접기");
        if (fold) {
          fold.click();
          mine.push(pill);
        }
      }
    }, 0);
    return () => {
      clearTimeout(timer);
      mine.forEach((pill) => document.querySelector<HTMLButtonElement>(pill)?.click());
    };
  }, [tab]);
  return (
    <div className="mx-auto max-w-6xl">
      <div role="tablist" aria-label="자료 분석 메뉴" className="mb-4 flex gap-1 border-b border-line" data-testid="analyze2-tabs">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => {
              setTab(t.key);
              track("analyze2.tab", { tab: t.key }, { stage: "analyze" });
            }}
            className={clsx("-mb-px cursor-pointer border-b-2 px-4 py-2.5 text-[14.5px] transition-colors duration-200", tab === t.key ? "border-accent font-semibold text-ink" : "border-transparent text-ink-2 hover:text-ink")}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div hidden={tab !== "find"}>
        <Analyze2Stage refresh={applied} />
      </div>
      {tab === "settings" ? (
        <>
          {/* ponytail: 낱말 지도 창은 body 로 나가 있어 숨긴 칸 밖에 남는다 → 설정 탭에서는 CSS로 가린다. WordMap 이 visible 값을 받게 되면 이 줄은 지운다. */}
          <style>{"[data-testid=wordmap-window],[data-testid=wordmap-pill]{display:none}"}</style>
          <MiningSettings onClose={() => setTab("find")} onSaved={() => setApplied((n) => n + 1)} />
        </>
      ) : null}
    </div>
  );
}
