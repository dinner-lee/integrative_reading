"use client";

import { useState } from "react";
import { track } from "@/lib/client/logger";
import { clsx } from "../../ui";
import { MiningSettings } from "../analysis/MiningSettings";
import { Analyze2Stage } from "./Analyze2Stage";

/** 자료 분석하기 2.0의 서브메뉴: 자료 찾기 | 텍스트 마이닝 설정. 설정을 적용하고 돌아오면 낱말 지도를 새 설정으로 다시 받는다. */
const TABS = [
  { key: "find", label: "자료 찾기" },
  { key: "settings", label: "텍스트 마이닝 설정" },
] as const;

export function Analyze2Tabs() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("find");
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
      {tab === "find" ? <Analyze2Stage /> : <MiningSettings onClose={() => setTab("find")} />}
    </div>
  );
}
