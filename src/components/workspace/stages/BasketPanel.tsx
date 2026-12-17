"use client";

import { Undo2 } from "lucide-react";
import { AnimatePresence, motion, useAnimationControls } from "motion/react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type CSSProperties, type Ref } from "react";
import { useFloatDrag } from "../useFloatDrag";
import { clsx, StepNum } from "../../ui";
import { BASKETS, type BasketKey, type Item } from "./Analyze2Stage";

const HUE: Record<BasketKey, string> = { use: "#1a7f4b", other: "#b45309", more: "#2563c9" };
function Bump({ n, className, style, children }: { n: number; className?: string; style?: CSSProperties; children: ReactNode }) {
  const controls = useAnimationControls();
  const prev = useRef(n);
  useEffect(() => { if (n > prev.current) void controls.start({ scale: [1, 1.06, 0.98, 1], transition: { duration: 0.4 } }); prev.current = n; }, [n, controls]);
  return <motion.div animate={controls} className={className} style={style}>{children}</motion.div>;
}
function BasketItem({ itemKey, pulse, children }: { itemKey: string; pulse: boolean; children: ReactNode }) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => { if (pulse && ref.current) { const r = ref.current.getBoundingClientRect(); if (r.top < 0 || r.bottom > window.innerHeight) ref.current.scrollIntoView({ block: "nearest", behavior: "smooth" }); } }, [pulse, itemKey]);
  return <motion.li ref={ref} layout initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0, boxShadow: pulse ? ["0 0 0 0 #D9775700", "0 0 0 3px #D97757, 0 0 14px #D97757", "0 0 0 0 #D9775700", "0 0 0 3px #D97757, 0 0 14px #D97757", "0 0 0 0 #D9775700"] : "0 0 0 0 #D9775700" }} exit={{ opacity: 0, height: 0 }} transition={{ layout: { duration: 0.2 }, opacity: { duration: 0.2 }, y: { duration: 0.2 }, boxShadow: { duration: 1 } }} className="rounded-xl">{children}</motion.li>;
}
export function BasketPanel({ items, status, onUndo, dragging, over, renderItem, className, asideRef, children, wide }: { /** 아래쪽 넓은 떠 있는 창: 세 칸을 나란히 */ wide?: boolean; items: [string, Item][]; status?: "" | "saving" | "saved" | "error"; onUndo?: () => unknown; dragging?: boolean; over?: string | null; renderItem: (key: string, item: Item) => ReactNode; className?: string; asideRef?: Ref<HTMLElement>; children?: ReactNode }) {
  const [pulse, setPulse] = useState<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const added = (event: Event) => { const key = (event as CustomEvent<{ key: string }>).detail?.key; if (!key) return; setPulse(key); clearTimeout(timer); timer = setTimeout(() => setPulse(null), 1100); };
    window.addEventListener("basket:added", added);
    return () => { clearTimeout(timer); window.removeEventListener("basket:added", added); };
  }, []);
  return <aside ref={asideRef} aria-label="문장 바구니" data-testid="basket-aside" data-pair-materials={asideRef ? "" : undefined} className={clsx("space-y-3 rounded-3xl border-2 border-line-strong bg-paper-2/60 p-3 shadow-sm", className)}>
    <Bump n={items.length} className="flex items-center justify-between rounded-2xl bg-ink px-3.5 py-2.5 text-white">
      <h2 className="flex min-w-0 items-center gap-2 whitespace-nowrap text-[18px] font-extrabold"><span aria-hidden className="text-[22px]">🧺</span>{onUndo ? <StepNum n={4} stage="analyze" className="mr-0.5" /> : null}문장 바구니<span data-testid="basket-total" className="rounded-full bg-white px-2 py-0.5 text-[12.5px] font-bold tabular-nums text-ink">{items.length}</span></h2>
      {onUndo ? <span className="flex shrink-0 items-center gap-2 text-[12px] text-gray-200" role="status">{status === "saving" ? "저장 중…" : status === "saved" ? "✓ 저장됨" : status === "error" ? <span className="text-bad">저장하지 못했어요. 다시 해 주세요</span> : null}<button type="button" onClick={() => onUndo()} className="pressable flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 hover:bg-white/15" title="직전 동작 되돌리기 (⌘Z)" aria-label="되돌리기"><Undo2 size={13} /> ⌘Z</button></span> : null}
    </Bump>
    {children}
    <div className={clsx(wide ? "grid grid-cols-3 items-start gap-3" : "space-y-3")}>
    {BASKETS.map((b) => { const mine = items.filter(([, it]) => it.basket === b.key).sort((a, z) => a[1].at - z[1].at); return <Bump key={b.key} n={mine.length} style={{ borderColor: HUE[b.key] }} className={clsx("overflow-hidden rounded-2xl border-2 bg-surface transition-[box-shadow,transform] duration-200", dragging && "drop-pulse", over === b.key && "drop-over")}><div data-drop={b.key}><div className="flex items-center justify-between px-3 py-1.5 text-white" style={{ background: HUE[b.key] }}><p className="font-bold">{b.label}</p><span data-testid={`basket-count-${b.key}`} className="min-w-[1.5rem] rounded-full bg-white px-1.5 text-center text-[12.5px] font-bold tabular-nums" style={{ color: HUE[b.key] }}>{mine.length}</span></div><div className="p-3 pt-2"><p className="text-[12.5px] text-ink-3">{b.desc}</p><ul className="mt-2 space-y-2"><AnimatePresence initial={false}>{mine.map(([key, it]) => <BasketItem key={key} itemKey={key} pulse={pulse === key}>{renderItem(key, it)}</BasketItem>)}</AnimatePresence></ul></div></div></Bump>; })}
  </div>
  </aside>;
}

/**
 * 문장 바구니 떠 있는 창(12/17 사장님 「바구니 아래 하단 넓게 기본 위치 고정팝업, 드래그해서 어디든」).
 * 처음 자리 = 화면 아래쪽 가운데, 넓게. 머리 띠를 끌면 옮기고 그 자리는 분석·짝 맞추기 등 모든 단계가 같이 기억한다(오른쪽 클릭 = 처음 자리).
 * 끄는 동안(dragging)은 안 스크롤을 풀어 끄는 카드가 잘리지 않게. 본문이 창에 가리지 않게 같은 높이의 빈 칸(spacer)을 돌려준다.
 */
export function FloatingBasket({ dragging, children }: { dragging?: boolean; children: ReactNode }) {
  const [ref, fl] = useFloatDrag("basket-float", { keys: false });
  // 낱말 지도 창이 바구니 위에 자리를 다시 잡게 알린다(지도는 화면 크기 바뀜을 듣는다)
  useEffect(() => { if (fl.el) window.dispatchEvent(new Event("resize")); }, [fl.el, fl.moved]);
  // 처음 자리(아래)에 있는 동안 본문 끝이 창에 가리지 않게 쪽 아래를 창 높이만큼 비운다
  useEffect(() => {
    const el = fl.el;
    if (!el || fl.moved) return;
    const set = () => { document.body.style.paddingBottom = `${el.offsetHeight + 24}px`; };
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => { ro.disconnect(); document.body.style.paddingBottom = ""; };
  }, [fl.el, fl.moved]);
  return <>
    <div ref={ref} data-testid="basket-float" className={clsx("fixed bottom-3 left-1/2 z-40 w-[min(1100px,calc(100vw-24px))] -translate-x-1/2 rounded-3xl shadow-2xl", !dragging && "max-h-[40dvh] overflow-auto")} style={fl.style}>
      <div {...fl.handle} className="sticky top-0 z-10 flex cursor-move touch-none select-none items-center justify-center rounded-t-3xl bg-ink/90 py-1 text-[11.5px] text-gray-200" title="끌어서 옮기기 · 오른쪽 클릭: 처음 자리(아래쪽)로">✥ 끌어 옮기기</div>
      {children}
    </div>
  </>;
}

/** 문장 바구니를 아래쪽 떠 있는 창으로 쓸 만큼 넓고 마우스인 화면인지(좁은·터치 화면은 예전처럼 본문 안에) */
export function useWideScreen() {
  return useSyncExternalStore((f) => { const m = window.matchMedia("(min-width: 1024px) and (pointer: fine)"); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, () => window.matchMedia("(min-width: 1024px) and (pointer: fine)").matches, () => false);
}

/**
 * 「문장 바구니에 넣기」를 누르면 그 카드가 바구니로 쏙 날아 들어가는 그림(12/17 사장님). 카드를 본떠 화면 맨 위층에서 바구니 쪽으로 줄어들며 사라진다.
 * 바구니가 화면에 없으면(다른 단계·접힘) 아무것도 안 한다. 들어간 뒤의 자동 스크롤·pulse 는 basket:added 가 한다.
 */
export function flyToBasket(from: HTMLElement | null) {
  if (!from || typeof document === "undefined" || typeof from.animate !== "function" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const card = (from.closest("label, li, [data-choice], [data-fly-card]") as HTMLElement | null) ?? from;
  const target = document.querySelector("[data-testid=basket-aside]")?.getBoundingClientRect();
  if (!target || !target.width) return;
  const r = card.getBoundingClientRect();
  const ghost = card.cloneNode(true) as HTMLElement;
  Object.assign(ghost.style, { position: "fixed", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: "0", zIndex: "100", pointerEvents: "none", boxShadow: "0 8px 24px rgba(0,0,0,.25)", borderRadius: "12px", background: "var(--surface, #fff)", overflow: "hidden" });
  document.body.appendChild(ghost);
  const dx = target.left + target.width / 2 - (r.left + r.width / 2), dy = target.top + Math.min(80, target.height / 2) - (r.top + r.height / 2);
  const a = ghost.animate([{ transform: "translate(0,0) scale(1)", opacity: 1 }, { transform: `translate(${dx * 0.6}px,${dy * 0.6 - 40}px) scale(.6)`, opacity: 0.9, offset: 0.6 }, { transform: `translate(${dx}px,${dy}px) scale(.12)`, opacity: 0 }], { duration: 650, easing: "cubic-bezier(.5,0,.3,1)" });
  a.onfinish = () => ghost.remove();
  a.oncancel = () => ghost.remove();
}

/**
 * 바구니 밖 카드(「관련 문장 보기」 창 등)를 끌어 문장 바구니 칸에 놓기(12/17 사장님).
 * 6px 넘게 움직이면 끌기 시작 — 카드 모양이 손을 따라오고, 놓을 수 있는 칸(data-drop)은 테두리로 표시, 그 위면 더 강하게.
 * 칸 가장자리 40px 에 머물면 바구니 창이 그쪽으로 스크롤된다. 놓으면 onDrop(칸 key). 끌지 않고 뗀 것은 원래 클릭 그대로.
 */
export function dragToBasket(e: React.PointerEvent, onDrop: (basket: string) => void) {
  if (e.button !== 0 || (e.target as HTMLElement).closest("input, button, a, textarea")) return;
  const card = e.currentTarget as HTMLElement;
  const sx = e.clientX, sy = e.clientY;
  let ghost: HTMLElement | null = null, over: HTMLElement | null = null, raf = 0;
  const drops = () => [...document.querySelectorAll<HTMLElement>("[data-testid=basket-aside] [data-drop]")];
  const scroller = () => document.querySelector<HTMLElement>("[data-testid=basket-float]") ?? document.querySelector<HTMLElement>("[data-testid=basket-aside]");
  let last = { x: sx, y: sy };
  const tick = () => { // 가장자리 자동 스크롤
    const sc = scroller(); if (sc && ghost) { const r = sc.getBoundingClientRect(); if (last.x > r.left && last.x < r.right) { if (last.y < r.top + 40 && last.y > r.top - 10) sc.scrollTop -= 8; else if (last.y > r.bottom - 40 && last.y < r.bottom + 10) sc.scrollTop += 8; } }
    raf = requestAnimationFrame(tick);
  };
  const move = (ev: PointerEvent) => {
    last = { x: ev.clientX, y: ev.clientY };
    if (!ghost) {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6 || !drops().length) return;
      const r = card.getBoundingClientRect();
      ghost = card.cloneNode(true) as HTMLElement;
      Object.assign(ghost.style, { position: "fixed", left: `${r.left}px`, top: `${r.top}px`, width: `${Math.min(r.width, 360)}px`, zIndex: "100", pointerEvents: "none", opacity: "0.9", boxShadow: "0 10px 28px rgba(0,0,0,.28)", borderRadius: "12px", background: "var(--surface, #fff)", transform: "rotate(-2deg)" });
      document.body.appendChild(ghost);
      document.documentElement.style.userSelect = "none";
      drops().forEach((d) => d.parentElement?.classList.add("drop-pulse"));
      raf = requestAnimationFrame(tick);
    }
    ghost.style.translate = `${ev.clientX - sx}px ${ev.clientY - sy}px`;
    const hit = document.elementsFromPoint(ev.clientX, ev.clientY).find((el) => (el as HTMLElement).dataset?.drop) as HTMLElement | undefined;
    if (hit !== over) { over?.parentElement?.classList.remove("drop-over"); over = hit ?? null; over?.parentElement?.classList.add("drop-over"); }
  };
  const up = () => {
    window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
    cancelAnimationFrame(raf);
    if (!ghost) return;
    ghost.remove(); document.documentElement.style.userSelect = "";
    drops().forEach((d) => d.parentElement?.classList.remove("drop-pulse", "drop-over"));
    const kill = (ev: MouseEvent) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener("click", kill, { capture: true, once: true }); setTimeout(() => window.removeEventListener("click", kill, true), 50);
    if (over?.dataset.drop) onDrop(over.dataset.drop);
  };
  window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
}
