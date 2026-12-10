"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { checklistOf, firstMissing } from "@/lib/step-requirements";
import { STAGES, type StageKey } from "@/lib/stages";
import { track } from "@/lib/client/logger";
import { StepNum } from "../ui";
import { useRoomCtx } from "./context";
import { GO_STAGE, MissingBubble, goToReq, useFacts } from "./Missing";

const WIDTH = 264;
type Saved = { closed?: boolean; r?: number; t?: number };

/**
 * 오른쪽에 떠 있는 「체크리스트」 창(왼쪽 단계 안내 말풍선의 짝).
 * 지금 단계의 필수·권장 할 일을 상태에서 계산해 ✓ 하고, 줄을 누르면 그 자리로 간다. 다 하면 「다음 단계로 →」.
 * 머리를 끌어 옮기고(위치 기억), 접으면 알약. 좁은 화면(1200px 미만)은 알약으로 시작. 기본 자리에 펼쳐져 있으면 본문을 그만큼 밀어 가리지 않는다. 낱말 지도 창·단계 안내와 겹치면 높이를 줄인다.
 */
export function StepChecklist({ stage, next, nextOpen }: { stage: StageKey; next?: StageKey; nextOpen: boolean }) {
  const { viewer } = useRoomCtx();
  const facts = useFacts();
  const key = `checklistWin:${viewer.id}${typeof location !== "undefined" && location.pathname.startsWith("/workspace/example") ? ":example" : ""}`;
  const [saved, setSaved] = useState<Saved | null>(null); // null = 아직 저장소를 안 읽음(서버 렌더와 같게 아무것도 안 그림)
  const [box, setBox] = useState({ top: 84, maxH: 600, narrow: false, phone: false });
  const [blocked, setBlocked] = useState<StageKey | null>(null); // 「다음 단계로」가 막힌 단계(단계를 옮기면 말풍선도 사라진다)
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 저장된 위치·접힘을 외부 저장소에서 복원
    try { setSaved(JSON.parse(localStorage.getItem(key) ?? "{}") ?? {}); } catch { setSaved({}); }
  }, [key]);
  const save = (patch: Saved) => {
    const v = { ...saved, ...patch };
    setSaved(v);
    try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* 저장소가 막혀도 지금 화면에서는 동작 */ }
  };

  const narrow = box.narrow;
  const closed = saved?.closed ?? narrow;
  const right = saved?.r ?? 12;
  const top = saved?.t ?? box.top;

  // 머리띠(헤더) 아래에서 시작하고, 아래쪽에 겹치는 떠 있는 창(낱말 지도·단계 안내)이 있으면 그 위까지만
  useLayoutEffect(() => {
    const measure = () => {
      const head = document.querySelector("header")?.getBoundingClientRect().bottom ?? 64;
      const me = ref.current?.getBoundingClientRect();
      let limit = window.innerHeight - 12;
      if (me) for (const el of document.querySelectorAll('[data-testid="wordmap-window"], aside[aria-label="단계 안내"], [data-testid="wordmap-pill"]')) {
        const o = el.getBoundingClientRect();
        if (o.right > me.left && o.left < me.right && o.bottom > me.top) limit = Math.min(limit, o.top - 8);
      }
      const t = Math.max(head, 56) + 8;
      setBox((b) => { const n = { top: t, maxH: Math.max(120, limit - (me?.top ?? t)), narrow: window.innerWidth < 1200, phone: window.innerWidth < 640 }; return n.top === b.top && n.maxH === b.maxH && n.narrow === b.narrow && n.phone === b.phone ? b : n; });
    };
    measure();
    const timers = [250, 700].map((ms) => setTimeout(measure, ms)); // 낱말 지도 창이 뜨는 애니메이션 뒤
    window.addEventListener("resize", measure);
    window.addEventListener("pointerup", measure);
    return () => { timers.forEach(clearTimeout); window.removeEventListener("resize", measure); window.removeEventListener("pointerup", measure); };
  }, [stage, closed, right, top]);

  // 기본 자리(옮기지 않음)에 펼쳐져 있으면 본문(main)을 왼쪽으로 밀어 창이 본문을 가리지 않게 한다
  const docked = !closed && !narrow && saved?.r === undefined && !!saved;
  useLayoutEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const base = (window.innerWidth - Math.min(window.innerWidth, 1400)) / 2; // main(max-w 1400, 가운데)의 오른쪽 여백
      root.style.setProperty("--check-inset", docked ? `${Math.max(0, WIDTH + 24 - base)}px` : "0px");
    };
    apply();
    window.addEventListener("resize", apply);
    return () => { window.removeEventListener("resize", apply); root.style.removeProperty("--check-inset"); };
  }, [docked]);

  const items = checklistOf(stage);
  const required = items.filter((r) => r.required);
  const doneCount = items.filter((r) => r.done(facts)).length;
  const missing = firstMissing(`next.${stage}`, facts);
  // 빠진 것을 채우면 말풍선을 거둔다
  const showBlocked = blocked === stage && !!missing;

  const drag = (e: RPointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    const start = { x: e.clientX, y: e.clientY, r: right, t: top };
    let last = { r: right, t: top };
    const onMove = (ev: PointerEvent) => {
      last = { r: Math.min(Math.max(start.r - (ev.clientX - start.x), 0), window.innerWidth - WIDTH), t: Math.min(Math.max(start.t + (ev.clientY - start.y), 0), window.innerHeight - 80) };
      setSaved((s) => ({ ...s, ...last }));
    };
    const onUp = () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); save(last); };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  if (!saved) return null;
  const label = STAGES.find((s) => s.key === stage)?.short ?? "";
  const allDone = !missing;
  if (closed) return (
    <button type="button" data-testid="checklist-pill" aria-label="체크리스트 펼치기" onClick={() => { save({ closed: false }); track("checklist.toggle", { open: true }, { stage }); }}
      className={`fixed z-30 flex cursor-pointer items-center gap-1.5 rounded-full border bg-surface px-3 py-2 text-xs font-semibold shadow-lg ${allDone ? "border-ok text-ok" : "border-line"}`} style={{ right: narrow ? 12 : right, ...(box.phone ? { bottom: 12 } : { top: narrow ? box.top : top }), animation: "enter-fade 0.2s ease-out" }}>
      {allDone ? "✓" : "☑"} 체크리스트 {doneCount}/{items.length}
    </button>
  );
  return (
    <aside ref={ref} data-testid="checklist" aria-label="체크리스트" className="fixed z-30 flex flex-col rounded-xl border border-line bg-surface text-sm shadow-lg" style={{ right: narrow ? 12 : right, top: narrow ? box.top : top, width: WIDTH, maxWidth: "calc(100vw - 24px)", maxHeight: box.maxH, animation: "enter-fade 0.2s ease-out" }}>
      <div onPointerDown={narrow ? undefined : drag} className={`flex shrink-0 items-center gap-2 px-3.5 pb-1.5 pt-3 ${narrow ? "" : "cursor-move select-none"}`} title={narrow ? undefined : "끌어서 옮겨요"}>
        <StepNum n={STAGES.findIndex((s) => s.key === stage) + 1} stage={stage} />
        <strong className="min-w-0 flex-1 truncate">{label} 체크리스트</strong>
        <span className="text-xs tabular-nums text-ink-3">{doneCount}/{items.length}</span>
        <button type="button" onClick={() => { save({ closed: true }); track("checklist.toggle", { open: false }, { stage }); }} className="cursor-pointer text-xs underline">접기</button>
        <button type="button" aria-label="체크리스트 닫기" onClick={() => save({ closed: true })} className="cursor-pointer">✕</button>
      </div>
      <div className="mx-3.5 h-1.5 shrink-0 rounded bg-paper-3"><div className="h-1.5 rounded bg-ok transition-[width] duration-200" style={{ width: `${(doneCount / items.length) * 100}%` }} /></div>
      <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 py-2">
        {items.map((r) => {
          const done = r.done(facts);
          return (
            <li key={r.id}>
              <button type="button" data-check={r.id} data-done={done} onClick={() => goToReq(r)} title={`‘${r.where}’(으)로 이동`} className="flex w-full cursor-pointer items-start gap-2 rounded-lg px-1.5 py-1.5 text-left hover:bg-paper-2">
                <span aria-hidden className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md border text-[12px] font-bold transition-colors duration-200 ${done ? "border-ok bg-ok text-white" : r.required ? "border-ink-3" : "border-dashed border-ink-3"}`}>{done ? "✓" : ""}</span>
                <span className={done ? "text-ink-3 line-through decoration-ink-3/50" : ""}>{r.label}{r.required ? "" : <span className="ml-1 rounded-full bg-paper-2 px-1.5 py-0.5 text-[10px] text-ink-3">권장</span>}{r.stage !== stage ? <span className="ml-1 text-[11px] text-ink-3">(앞 단계)</span> : null}</span>
                <span className="sr-only">{done ? "함" : "아직"}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="relative shrink-0 border-t border-line px-3.5 py-2.5">
        {showBlocked && missing ? <MissingBubble req={missing} onClose={() => setBlocked(null)} className="right-2 top-full mt-1" /> : null}
        {next ? (
          <button type="button" data-testid="checklist-next" data-blocked={!allDone || !nextOpen} onClick={() => {
            if (missing) { setBlocked(stage); track("missing.blocked", { action: `next.${stage}`, req: missing.id }, { stage }); return; }
            if (nextOpen) { window.dispatchEvent(new CustomEvent(GO_STAGE, { detail: next })); track("checklist.next", { to: next }, { stage }); }
          }} className={`w-full cursor-pointer rounded-xl px-3 py-2 text-sm font-semibold ${allDone && nextOpen ? "bg-primary text-on-primary" : "bg-paper-2 text-ink-3"}`}>
            {allDone && !nextOpen ? "다 했어요! 다음 단계는 선생님이 열어 줘요" : `다음 단계로 → ${STAGES.find((s) => s.key === next)?.short ?? ""}`}
          </button>
        ) : <p className="text-center text-sm font-semibold">{allDone ? "🎉 필수 할 일을 모두 했어요" : `필수 ${required.filter((r) => r.done(facts)).length}/${required.length}`}</p>}
      </div>
    </aside>
  );
}
