"use client";

import { Search, Settings } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { track } from "@/lib/client/logger";
import { clsx } from "../../ui";
import { MiningSettings, useLdaWarmup } from "../analysis/MiningSettings";
import { WORDMAP_FOLD, WORDMAP_UNFOLD } from "../analysis/WordMap";
import { Analyze2Stage } from "./Analyze2Stage";

/**
 * 자료 분석하기 2.0의 서브메뉴: 자료 찾기 | 텍스트 마이닝 설정.
 * 설정 탭에 가도 자료 찾기 화면은 없애지 않고 숨겨 둔다(고른 질문·펼친 목록 유지).
 * 설정을 실제로 적용·되돌리면 낱말 지도만 새 설정으로 다시 받는다(자료 찾기 화면은 그대로).
 */
const TABS = [
  { key: "find", label: "자료 찾기", icon: Search },
  { key: "settings", label: "텍스트 마이닝 설정", icon: Settings },
] as const;

export function Analyze2Tabs() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("find");
  const [applied, setApplied] = useState(0);
  useLdaWarmup(); // 들어오자마자 LDA 를 뒤에서 미리 돌려 둔다(적용 안 해도)
  // 「텍스트 마이닝 설정」 탭이 눈에 잘 안 띈다(사장님 12/11) → 이 화면에 들어올 때마다 은은한 고리(pulse), 이번에 한 번 열면 멈춘다.
  // 처음엔 localStorage 로 「한 번 열면 영원히 멈춤」이었는데, 한 번 열어 본 브라우저에선 다시는 안 떠서 「펄스 안 뜬다」가 됐다(12/11) → 저장하지 않는다.
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (tab === "settings") setSeen(true);
  }, [tab]);
  // 낱말 지도 창 등 다른 곳에서 「설정 열기」를 부를 수 있게: window.dispatchEvent(new Event("analyze2:open-settings"))
  useEffect(() => {
    const open = () => {
      window.dispatchEvent(new Event(WORDMAP_FOLD));
      setTab("settings");
    };
    window.addEventListener("analyze2:open-settings", open);
    return () => window.removeEventListener("analyze2:open-settings", open);
  }, []);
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
  // 낱말 지도 창도 같은 방식: 설정 탭으로 가기 직전(위 단추·analyze2:open-settings)에 알약으로 접고, 자료 찾기로 돌아오거나 이 화면을 떠나면 접기 전 모양으로 되살린다.
  // 학생이 먼저 접어 둔 지도는 그대로 접힌 채 둔다(WordMap 이 판단).
  useEffect(() => {
    if (tab !== "settings") return;
    return () => {
      window.dispatchEvent(new Event(WORDMAP_UNFOLD));
    };
  }, [tab]);
  // 본문 칸의 왼쪽 끝(단계 안내 창을 접고 펴면 바뀐다)
  const wrap = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const f = () => setLeft(Math.round(el.getBoundingClientRect().left));
    const ro = new ResizeObserver(f);
    ro.observe(el);
    f();
    return () => ro.disconnect();
  }, []);
  return (
    // 낱말 지도가 왼쪽에 붙어 펼쳐져 있으면(--wm-dock = 지도 오른쪽 끝 + 16px, WordMap) 본문이 그 오른쪽에서 시작하게 비킨다(왼쪽 단계 안내 자리만큼은 이미 비어 있어 그만큼 덜)
    <div ref={wrap} className="transition-[padding] duration-200" style={{ paddingLeft: `max(0px, calc(var(--wm-dock, 0px) - ${left}px))` }}>
    <div className="mx-auto max-w-6xl">
      {/* 화면 가운데 큰 알약 탭 두 개(고른 쪽 채움) */}
      <div role="tablist" aria-label="자료 분석 메뉴" className="mx-auto mb-5 flex w-fit max-w-full gap-1 rounded-full bg-paper-2 p-1.5 shadow-[0_0_0_1px_var(--line)]" data-testid="analyze2-tabs">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => {
              if (t.key === "settings") window.dispatchEvent(new Event(WORDMAP_FOLD)); // 탭이 바뀌기 전에: 지금 보이는 자리·크기를 기억시킨다
              setTab(t.key);
              track("analyze2.tab", { tab: t.key }, { stage: "analyze" });
            }}
            className={clsx("pressable relative flex cursor-pointer items-center gap-2 rounded-full px-5 py-2.5 text-[15.5px] font-semibold transition-colors duration-200 max-sm:px-3.5 max-sm:text-[14px]", tab === t.key ? "bg-primary text-on-primary shadow" : "text-ink-2 hover:bg-paper-3 hover:text-ink")}
          >
            <t.icon size={17} aria-hidden />
            {t.label}
            {t.key === "settings" && !seen ? (
              <>
                {/* 1.6초마다 퍼졌다 사라지는 고리(12/14 사장님 「펄스 좀 더 강하게」 → 두께 3px·불투명·더 멀리·번짐 + 두 번째 고리 엇박자). 움직임 줄이기 설정이면 고리는 숨기고 점만 */}
                {/* ponytail: animate-ping 은 2배로 커져 알약에는 너무 커서 작은 keyframes 를 여기 둔다. globals.css 를 쓸 수 있게 되면 그리로 옮긴다. */}
                <style>{"@keyframes a2-pulse{0%{transform:scale(1);opacity:1;box-shadow:0 0 0 0 color-mix(in srgb,var(--color-primary) 55%,transparent)}70%{opacity:.25}100%{transform:scale(1.22,1.7);opacity:0;box-shadow:0 0 18px 6px color-mix(in srgb,var(--color-primary) 0%,transparent)}}@keyframes a2-dot{0%,100%{box-shadow:0 0 0 0 color-mix(in srgb,var(--color-primary) 60%,transparent)}50%{box-shadow:0 0 0 5px color-mix(in srgb,var(--color-primary) 0%,transparent)}}"}</style>
                <span aria-hidden data-testid="settings-pulse" className="pointer-events-none absolute inset-0 rounded-full ring-[3px] ring-primary [animation:a2-pulse_1.6s_ease-out_infinite] motion-reduce:hidden" />
                <span aria-hidden className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-primary/80 [animation:a2-pulse_1.6s_ease-out_0.8s_infinite] motion-reduce:hidden" />
                <span aria-hidden data-testid="settings-pulse-dot" className="absolute right-1.5 top-1 size-2.5 rounded-full bg-primary ring-2 ring-surface [animation:a2-dot_1.6s_ease-out_infinite] motion-reduce:animate-none" />
              </>
            ) : null}
          </button>
        ))}
      </div>
      <div hidden={tab !== "find"}>
        <Analyze2Stage refresh={applied} />
      </div>
      {tab === "settings" ? <MiningSettings onClose={() => setTab("find")} onSaved={() => setApplied((n) => n + 1)} /> : null}
    </div>
    </div>
  );
}
