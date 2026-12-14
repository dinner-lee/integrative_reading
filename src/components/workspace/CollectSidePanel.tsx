"use client";

import { previewSnippet } from "@/lib/material-preview";

import { ChevronDown, ChevronUp, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, useSyncExternalStore, type PointerEvent as RPointerEvent } from "react";
import { createPortal } from "react-dom";
import { Collapse, clsx } from "../ui";
import { useRoomCtx } from "./context";
import { NewsThumb } from "./NewsSearch";
import { FLOAT_RESET } from "./useFloatDrag";
import type { Material } from "./types";

/*
 * 자료 모으기 오른쪽 떠 있는 창: 위 = 우리 글 계획(짧게), 아래 = 모은 자료 목록(누르면 그 카드로).
 * 낱말 지도 창과 같은 방식 — 머리를 끌면 이동, 왼쪽·아래 가장자리와 왼쪽 아래 모서리로 크기 조절,
 * ▴ 접기(머리만), ✕ 닫기(화면 오른쪽 끝 세로 탭). 자리·크기·상태는 학생별로 이 브라우저에 기억한다.
 */
type Mode = "win" | "fold" | "closed";
type Win = { r: number; t: number; w: number; h: number; mode: Mode };
const MIN_W = 260;
const MIN_H = 240;
const DEFAULT_WIN = (): Win => {
  const W = typeof window !== "undefined" ? window.innerWidth : 1440;
  const H = typeof window !== "undefined" ? window.innerHeight : 900;
  // 오른쪽 위 단계 체크리스트가 있으면 그 아래에서 시작(겹치지 않게). ponytail: 체크리스트를 접어도 다시 그릴 때까지는 그 자리
  const c = typeof document !== "undefined" ? document.querySelector("[data-testid=checklist], [data-testid=checklist-pill]")?.getBoundingClientRect() : undefined;
  // 아래 76px 는 오른쪽 아래 SchoolAI 단추 자리(창 밑에 깔리지 않게)
  const t = c && c.left > W / 2 ? Math.round(c.bottom + 12) : 84;
  return { r: 12, t, w: 320, h: Math.max(MIN_H, Math.min(640, H - t - 76)), mode: W < 768 ? "closed" : "win" /* 우리 글 계획은 처음부터 펼쳐 둔다(사장님 12/14). 휴대폰 폭만 오른쪽 탭으로 */ };
};
function parseWin(raw: string): Win {
  try {
    const v = JSON.parse(raw || "null") as Partial<Win> | null;
    if (v && [v.r, v.t, v.w, v.h].every((n) => typeof n === "number") && ["win", "fold", "closed"].includes(v.mode as string)) return v as Win;
  } catch {}
  return DEFAULT_WIN();
}
function fit(v: Win): Win {
  const W = window.innerWidth, H = window.innerHeight;
  const w = Math.min(Math.max(v.w, MIN_W), W - 16), h = Math.min(Math.max(v.h, MIN_H), H - 24);
  return { ...v, w, h, r: Math.min(Math.max(v.r, 0), W - w), t: Math.min(Math.max(v.t, 0), H - (v.mode === "fold" ? 44 : h)) };
}
const subs = new Set<() => void>();
const subscribe = (f: () => void) => {
  subs.add(f);
  window.addEventListener("resize", f);
  return () => { subs.delete(f); window.removeEventListener("resize", f); };
};

/** 계획 질문 글을 줄마다 나누고 같은 질문(띄어쓰기·물음표 차이 무시)은 하나만 */
export function uniqueQuestions(text: string) {
  const seen = new Set<string>();
  return text.split(/\n+/).map((q) => q.replace(/^\s*(\d+[.)]|[-•·])\s*/, "").trim()).filter((q) => {
    const k = q.replace(/[\s?？.]/g, "");
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
export const pad3 = (n: number) => String(n).padStart(3, "0");

export function CollectSidePanel({ plan, scenario, focus, questions, materials, onJump, menuProps, column, onPush }: {
  plan: { topic?: string; purpose?: string; audience?: string } | null | undefined;
  scenario: { id: string; tags: readonly string[] } | undefined;
  focus: string;
  questions: string;
  materials: (Material & { no: number })[];
  onJump: (m: Material) => void;
  /** 오른쪽 클릭·길게 누르기 메뉴(카드와 같은 메뉴) */
  menuProps?: (m: Material) => object;
  /** 본문 열 요소. 창이 오른쪽에서 이 열을 덮으면 그만큼 onPush(px) 로 알려 본문을 왼쪽으로 줄이게 한다 */
  column: HTMLElement | null;
  onPush: (px: number) => void;
}) {
  const { viewer } = useRoomCtx();
  const key = `collectPanel:${viewer.id}`;
  const snap = useSyncExternalStore(subscribe, () => `${localStorage.getItem(key) ?? ""}\n${window.innerWidth}x${window.innerHeight}`, () => null);
  const [live, setLive] = useState<Win | null>(null);
  const [purposeOpen, setPurposeOpen] = useState(true);
  const [qOpen, setQOpen] = useState(true);
  const win = snap === null ? null : fit(live ?? parseWin(snap.split("\n")[0]));
  const setWin = (next: Win) => {
    try { localStorage.setItem(key, JSON.stringify(next)); } catch {}
    subs.forEach((f) => f());
  };
  // 설정의 「자리 모두 처음으로」
  useEffect(() => {
    const f = () => {
      try { localStorage.setItem(key, JSON.stringify({ ...DEFAULT_WIN(), mode: parseWin(localStorage.getItem(key) ?? "").mode })); } catch {}
      subs.forEach((g) => g());
    };
    window.addEventListener(FLOAT_RESET, f);
    return () => window.removeEventListener(FLOAT_RESET, f);
  }, [key]);
  // 창이 본문 열 오른쪽을 덮으면 덮인 만큼(+여백 12) 본문 오른쪽을 비운다. 닫혔거나 창을 왼쪽으로 옮겼으면 0
  const pushKey = win ? `${win.mode}:${win.r}:${win.w}` : "";
  useEffect(() => {
    if (!column || !win) return;
    const f = () => {
      const W = window.innerWidth, left = W - win.r - win.w, col = column.getBoundingClientRect();
      onPush(win.mode === "closed" || W < 640 || left < col.left + col.width / 2 ? 0 : Math.max(0, Math.ceil(col.right - left + 12)));
    };
    f();
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, [pushKey, column]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!win) return null;

  /** move = 위치, left = 너비(왼쪽 가장자리), bottom = 높이, corner = 둘 다 */
  const drag = (kind: "move" | "left" | "bottom" | "corner") => (e: RPointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    const start = { x: e.clientX, y: e.clientY, ...win };
    let last = win;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
      last = fit(kind === "move" ? { ...win, r: start.r - dx, t: start.t + dy } : { ...win, w: kind === "bottom" ? start.w : start.w - dx, h: kind === "left" ? start.h : start.h + dy });
      setLive(last);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setWin(last);
      setLive(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const qs = uniqueQuestions(questions);
  const none = <span className="text-ink-3">아직 정하지 않았어요</span>;
  const iconBtn = "flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-ink-2 hover:bg-paper-3 hover:text-ink";
  const fold = win.mode === "fold";

  return createPortal(
    <AnimatePresence mode="wait" initial={false}>
      {win.mode === "closed" ? (
        <motion.button
          key="tab"
          type="button"
          data-testid="collect-panel-tab"
          initial={{ x: 40, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 40, opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={() => setWin({ ...win, mode: "win" })}
          title="우리 글 계획과 모은 자료 목록 열기"
          className="fixed right-0 top-1/3 z-[45] cursor-pointer rounded-l-xl border border-r-0 border-line bg-surface px-1.5 py-3 text-[12.5px] font-semibold text-ink-2 shadow-lg [writing-mode:vertical-rl] hover:bg-paper-2 hover:text-ink"
        >
          📋 계획 · 자료 {materials.length}
        </motion.button>
      ) : (
        <motion.aside
          key="win"
          aria-label="우리 글 계획과 모은 자료"
          data-testid="collect-panel"
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 24 }}
          transition={{ duration: 0.2 }}
          className="fixed z-[45] rounded-2xl shadow-2xl"
          style={{ right: win.r, top: win.t, width: win.w, height: fold ? "auto" : win.h }}
        >
          {!fold ? (
            <>
              <div aria-hidden onPointerDown={drag("left")} className="absolute inset-y-4 -left-1.5 z-20 w-3 cursor-ew-resize" />
              <div aria-hidden onPointerDown={drag("bottom")} className="absolute inset-x-4 -bottom-1.5 z-20 h-3 cursor-ns-resize" />
              <div aria-hidden onPointerDown={drag("corner")} className="absolute -bottom-1.5 -left-1.5 z-30 h-5 w-5 cursor-nesw-resize" />
            </>
          ) : null}
          <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface">
            <header onPointerDown={drag("move")} onDoubleClick={() => setWin({ ...win, mode: fold ? "win" : "fold" })} className="flex shrink-0 cursor-move select-none items-center gap-1 border-b border-line bg-paper-2 py-1.5 pl-3.5 pr-1.5">
              <p className="min-w-0 flex-1 truncate text-[13px] font-semibold">📋 우리 글 계획 · 모은 자료</p>
              <button type="button" className={iconBtn} onClick={() => setWin({ ...win, mode: fold ? "win" : "fold" })} title={fold ? "펼치기" : "접기"} aria-label={fold ? "펼치기" : "접기"}>{fold ? <ChevronDown size={15} /> : <ChevronUp size={15} />}</button>
              <button type="button" className={iconBtn} onClick={() => setWin({ ...win, mode: "closed" })} title="닫기 (오른쪽 탭으로)" aria-label="닫기"><X size={15} /></button>
            </header>
            {!fold ? (
              <div className="flex min-h-0 flex-1 flex-col">
                {/* 위: 계획 — 길면 이 칸만 스크롤 */}
                <section data-testid="collect-panel-plan" className="max-h-[48%] shrink-0 space-y-1.5 overflow-auto border-b border-line px-3.5 py-3 text-[12.5px] leading-snug">
                  <p className="truncate text-[14px] font-bold text-ink" title={plan?.topic || undefined}>{plan?.topic || none}</p>
                  <div className="flex items-start gap-1.5">
                    <span className="shrink-0 font-semibold text-ink-3">목적</span>
                    <button type="button" onClick={() => setPurposeOpen((v) => !v)} aria-expanded={purposeOpen} title={purposeOpen ? "접기" : plan?.purpose || undefined} className={clsx("min-w-0 flex-1 cursor-pointer text-left text-ink-2", !purposeOpen && "line-clamp-2")}>{plan?.purpose || none}</button>
                  </div>
                  <p className="flex gap-1.5"><span className="shrink-0 font-semibold text-ink-3">독자</span><span className="min-w-0 truncate text-ink-2" title={plan?.audience || undefined}>{plan?.audience || none}</span></p>
                  {focus ? (
                    <p className="flex items-center gap-2">
                      {/* eslint-disable-next-line @next/next/no-img-element -- 기존 상황 그림 경로를 그대로 사용 */}
                      {scenario ? <img src={`/scenarios/${scenario.id}.webp`} alt="" width={44} height={25} className="h-[25px] w-11 shrink-0 rounded object-cover" /> : null}
                      <span className="min-w-0 truncate text-ink-2" title={focus}><span className="font-semibold text-ink-3">상황</span> {scenario ? scenario.tags.join(" · ") : focus}</span>
                    </p>
                  ) : null}
                  <div>
                    <p className="font-semibold text-ink-3">내 계획 질문{qs.length ? ` ${qs.length}` : ""}</p>
                    {qs.length ? (
                      <>
                        <ol className="mt-0.5 list-decimal space-y-0.5 pl-5 text-ink-2">{qs.slice(0, 3).map((q) => <li key={q}>{q}</li>)}</ol>
                        <Collapse open={qOpen}><ol start={4} className="mt-0.5 list-decimal space-y-0.5 pl-5 text-ink-2">{qs.slice(3).map((q) => <li key={q}>{q}</li>)}</ol></Collapse>
                        {qs.length > 3 ? <button type="button" onClick={() => setQOpen((v) => !v)} className="mt-0.5 cursor-pointer text-[12px] text-accent hover:underline">{qOpen ? "▴ 접기" : `▾ ${qs.length - 3}개 더 보기`}</button> : null}
                      </>
                    ) : <p className="text-ink-3">아직 정하지 않았어요</p>}
                  </div>
                </section>
                {/* 아래: 모은 자료 */}
                <p className="shrink-0 px-3.5 pb-1 pt-2.5 text-[12px] font-semibold text-ink-3">모은 자료 {materials.length}개</p>
                <ul data-testid="collect-panel-list" className="min-h-0 flex-1 space-y-0.5 overflow-auto px-1.5 pb-2">
                  {materials.length ? materials.map((m) => (
                    <li key={m.id}>
                      <button type="button" {...menuProps?.(m)} onClick={() => { onJump(m); if (window.innerWidth < 640) setWin({ ...win, mode: "closed" }); /* 휴대폰 폭: 창이 카드를 가리지 않게 접는다 */ }} title={`${m.title} — 눌러서 카드로 가기 · 오른쪽 클릭: 메뉴`} className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-paper-2">
                        <NewsThumb src={m.imageUrl} label={m.source || m.title} size={36} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline gap-1.5">
                            <span className="shrink-0 font-mono text-[10px] tabular-nums text-ink-3">{pad3(m.no)}</span>
                            <span className="truncate text-[12.5px] font-semibold text-ink">{m.title}</span>
                          </span>
                          <span className="block truncate text-[11.5px] text-ink-3">{previewSnippet(m.content, []).text}</span>
                        </span>
                      </button>
                    </li>
                  )) : <li className="px-2 py-3 text-[12px] text-ink-3">아직 모은 자료가 없어요.</li>}
                </ul>
              </div>
            ) : null}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>,
    document.body,
  );
}
