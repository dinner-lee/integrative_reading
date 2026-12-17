"use client";

import { useEffect, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent as RKeyboardEvent, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent } from "react";

/**
 * 화면 맨 위 층에 떠 있는 것(창·알약·단추)을 끌어 옮기는 공용 훅.
 * - 4px 미만 움직임은 클릭(원래 동작), 그 이상은 끌기(놓아도 클릭 동작 안 함). 마우스·손가락 같음.
 * - 자리는 항목(id)마다 이 브라우저에 기억. 옮기기 전에는 원래 CSS 자리 그대로(style 이 비어 있음).
 * - 화면 밖으로 못 나감: 그릴 때마다 지금 화면·항목 크기로 다시 맞춘다(브라우저 크기를 바꿔도 안으로 들어옴).
 * - 오른쪽 클릭(옮긴 뒤에만) = 처음 자리로. ⌥+방향키 = 10px 이동. resetAllFloats() = 전부 처음 자리로.
 * - 휴대폰 폭(640 미만)은 끄기: 아래 띠에 모아 둔 자리 그대로.
 * id 가 null 이면 기억하지 않는다(가운데 뜨는 대화창처럼 열 때마다 처음 자리인 것).
 */
type Pos = { x: number; y: number };
const KEY = "floatPos:v1";
export const FLOAT_RESET = "float-reset";
const INTERACTIVE = "button, a, input, textarea, select, label, [role=button]";
const subs = new Set<() => void>();
const subscribe = (f: () => void) => {
  subs.add(f);
  window.addEventListener("resize", f);
  return () => { subs.delete(f); window.removeEventListener("resize", f); };
};
// 예시 창은 같은 주소(저장소)를 쓰므로 키를 따로 둔다
const storeKey = () => (location.pathname.startsWith("/workspace/example") ? `${KEY}:example` : KEY);
const readRaw = () => { try { return localStorage.getItem(storeKey()) ?? ""; } catch { return ""; } };
const snapshot = () => `${window.innerWidth}x${window.innerHeight}\n${readRaw()}`;
/** 크기 조절처럼 밖에서 자리를 바꿀 때(위 가장자리를 끌면 위치도 같이 옮긴다) */
export function setFloatPos(id: string, pos: Pos | null) { write(id, pos); }
function write(id: string, pos: Pos | null) {
  let all: Record<string, Pos> = {};
  try { all = JSON.parse(readRaw() || "{}") ?? {}; } catch { /* 깨진 값은 버린다 */ }
  if (pos) all[id] = { x: Math.round(pos.x), y: Math.round(pos.y) }; else delete all[id];
  try { localStorage.setItem(storeKey(), JSON.stringify(all)); } catch { /* 저장소가 막혀도 지금 화면에서는 동작 */ }
  subs.forEach((f) => f());
}
/** 떠 있는 것 자리 모두 처음으로(설정 ⚙). 자기 저장소를 따로 쓰는 창(낱말 지도·낱말 상세)은 FLOAT_RESET 을 듣는다 */
export function resetAllFloats() {
  try { localStorage.removeItem(storeKey()); } catch { /* 무시 */ }
  subs.forEach((f) => f());
  window.dispatchEvent(new Event(FLOAT_RESET));
}

export function useFloatDrag(id: string | null, { keys = true }: { keys?: boolean } = {}) {
  const snap = useSyncExternalStore(subscribe, snapshot, () => null);
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [live, setLive] = useState<Pos | null>(null); // 끄는 동안만
  const [mem, setMem] = useState<{ p: Pos; el: HTMLElement } | null>(null); // id 없는 것의 자리(그 요소가 떠 있는 동안만 — 다시 열면 처음 자리)

  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => setSize((s) => (s.w === el.offsetWidth && s.h === el.offsetHeight ? s : { w: el.offsetWidth, h: el.offsetHeight })));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);

  const nl = snap?.indexOf("\n") ?? -1;
  const W = snap ? Number(snap.slice(0, snap.indexOf("x"))) : 0;
  const off = !snap || W < 640;
  let saved = mem && mem.el === el ? mem.p : null;
  if (id && snap) try { saved = (JSON.parse(snap.slice(nl + 1) || "{}") as Record<string, Pos>)[id] ?? null; } catch { saved = null; }
  const fit = (p: Pos, w: number, h: number): Pos => ({ x: Math.min(Math.max(p.x, 0), Math.max(0, window.innerWidth - w)), y: Math.min(Math.max(p.y, 0), Math.max(0, window.innerHeight - h)) });
  const at = off ? null : live ?? saved;
  const pos = at ? fit(at, size.w, size.h) : null;
  const commit = (p: Pos | null) => (id ? write(id, p) : setMem(p && el ? { p, el } : null));
  const reset = () => commit(null);

  const onPointerDown = (e: RPointerEvent<HTMLElement>) => {
    if (off || !el || (e.pointerType === "mouse" && e.button !== 0)) return;
    const hit = (e.target as HTMLElement).closest(INTERACTIVE);
    if (hit && hit !== e.currentTarget && e.currentTarget.contains(hit)) return; // 머리줄 안의 단추는 그대로 누른다
    const r = el.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY;
    let moved: Pos | null = null;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (!moved) {
        if (Math.hypot(dx, dy) < 4) return;
        document.documentElement.style.userSelect = "none"; // 끄는 동안 뒤 화면 글자가 선택되지 않게
        window.getSelection()?.removeAllRanges();
      }
      moved = fit({ x: r.left + dx, y: r.top + dy }, el.offsetWidth, el.offsetHeight);
      setLive(moved);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (!moved) return; // 클릭: 원래 동작
      document.documentElement.style.userSelect = "";
      commit(moved);
      setLive(null);
      // 끌고 놓은 뒤 따라오는 클릭은 삼킨다(펼치기·열기가 일어나지 않게)
      const kill = (ev: MouseEvent) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener("click", kill, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", kill, true), 50);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };
  const onContextMenu = (e: RMouseEvent) => { if (pos) { e.preventDefault(); reset(); } };
  const onKeyDown = (e: RKeyboardEvent) => {
    const d = ({ ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] } as Record<string, [number, number]>)[e.key];
    if (!keys || off || !el || !e.altKey || !d) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    commit(fit({ x: r.left + d[0], y: r.top + d[1] }, el.offsetWidth, el.offsetHeight));
  };

  const style: CSSProperties = pos ? { left: pos.x, top: pos.y, right: "auto", bottom: "auto", translate: "none" } : {};
  /** [옮길 요소의 ref 에 다는 함수, 상태]. handle 은 잡는 곳(창은 머리줄, 알약·단추는 자기 자신)에 펼쳐 달고 touch-none 클래스도 같이 */
  return [setEl, { el, style, onKeyDown, handle: off ? {} : { onPointerDown, onContextMenu }, moved: !!pos, dragging: !!live, pos, reset }] as const;
}
