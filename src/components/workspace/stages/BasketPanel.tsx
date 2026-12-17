"use client";

import { Undo2 } from "lucide-react";
import { AnimatePresence, motion, useAnimationControls } from "motion/react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type CSSProperties, type Ref } from "react";
import { setFloatPos, useFloatDrag } from "../useFloatDrag";
import { pulseInto } from "../reveal";
import { isBlankTarget, isRealClick, nextPinned } from "@/lib/basket-pin";
import { clsx, StepNum } from "../../ui";
import { BASKETS, type BasketKey, type Item } from "./Analyze2Stage";

const HUE: Record<BasketKey, string> = { use: "#1a7f4b", other: "#b45309", more: "#2563c9" };
function Bump({ n, className, style, children }: { n: number; className?: string; style?: CSSProperties; children: ReactNode }) {
  const controls = useAnimationControls();
  const prev = useRef(n);
  useEffect(() => { if (n > prev.current) void controls.start({ scale: [1, 1.06, 0.98, 1], transition: { duration: 0.4 } }); prev.current = n; }, [n, controls]);
  return <motion.div animate={controls} className={className} style={style}>{children}</motion.div>;
}
function BasketItem({ itemKey, pulse, children }: { itemKey: string; pulse: number; children: ReactNode }) {
  const ref = useRef<HTMLLIElement>(null);
  // 새로 담긴 카드: 떠 있는 바구니가 펼쳐질 때(0.25초)를 기다렸다가 그 카드로 스크롤 + pulse. 떠 있는 창 안은 머리 띠(끌어 옮기기) 밑으로
  useEffect(() => { if (pulse) pulseInto(ref.current, { delay: 280, margin: ref.current?.closest("[data-testid=basket-float]") ? 40 : 80 }); }, [pulse, itemKey]);
  return <motion.li ref={ref} layout data-basket-item={itemKey} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }} transition={{ layout: { duration: 0.2 }, opacity: { duration: 0.2 }, y: { duration: 0.2 } }} className="rounded-xl">{children}</motion.li>;
}
/** 칸 순서(쓸 근거·다른 관점·더 알아볼 것): 이 브라우저에 학생별 저장. 모든 문장 바구니가 같이 쓴다 */
const ORDER_KEY = "basketOrder:v1";
const orderSubs = new Set<() => void>();
const parseOrder = (raw: string | null): BasketKey[] => {
  try { const v = JSON.parse(raw ?? "null") as BasketKey[] | null; if (Array.isArray(v) && v.length === BASKETS.length && BASKETS.every((b) => v.includes(b.key))) return v; } catch { /* 처음 순서 */ }
  return BASKETS.map((b) => b.key);
};
const readOrder = () => parseOrder(typeof localStorage === "undefined" ? null : localStorage.getItem(ORDER_KEY));
const orderHistory: BasketKey[][] = [];
export function setBasketOrder(next: BasketKey[], record = true) {
  if (record) orderHistory.push(readOrder());
  try { localStorage.setItem(ORDER_KEY, JSON.stringify(next)); } catch { /* 저장이 막혀도 지금 화면은 바뀐다 */ }
  orderSubs.forEach((f) => f());
}
/** 칸 순서 되돌리기(⌘Z). 되돌릴 것이 없으면 false */
export function undoBasketOrder() { const prev = orderHistory.pop(); if (!prev) return false; setBasketOrder(prev, false); return true; }
export function useBasketOrder() {
  const raw = useSyncExternalStore((f) => { orderSubs.add(f); return () => { orderSubs.delete(f); }; }, () => localStorage.getItem(ORDER_KEY) ?? "", () => "");
  return useMemo(() => parseOrder(raw || null).map((k) => BASKETS.find((b) => b.key === k)!), [raw]);
}
/** 칸 a 를 to 번째로 옮긴 순서(to = 옮긴 뒤 앞에서부터 자리) */
export function moveKey(order: BasketKey[], a: BasketKey, to: number) {
  const rest = order.filter((k) => k !== a);
  rest.splice(Math.max(0, Math.min(rest.length, to)), 0, a);
  return rest;
}

export function BasketPanel({ items, status, onUndo, dragging, over, renderItem, className, asideRef, children, wide }: { /** 아래쪽 넓은 떠 있는 창: 넓으면 세 칸 나란히, 좁으면 책갈피 탭 */ wide?: boolean; items: [string, Item][]; status?: "" | "saving" | "saved" | "error"; onUndo?: () => unknown; dragging?: boolean; over?: string | null; renderItem: (key: string, item: Item) => ReactNode; className?: string; asideRef?: Ref<HTMLElement>; children?: ReactNode }) {
  /**
   * 담기(basket:added — 뉴스·논문·낱말 지도·문장 만들기·직접 쓰기·칸 옮기기·되살리기 모두 useBaskets.write 한 곳에서 보낸다)를 들으면:
   * 그 카드가 이 바구니에 나타날 때까지(다른 단계·창의 바구니는 다시 읽어 오느라 늦게 들어온다, 최대 6초) 기다렸다가
   * 좁은 책갈피면 그 칸 탭으로 · 떠 있는 창이면 펼치고(basket:reveal) · 그 카드로 스크롤 + pulse.
   */
  const [want, setWant] = useState<{ key: string; until: number } | null>(null);
  const [pulse, setPulse] = useState<{ key: string; n: number } | null>(null);
  useEffect(() => {
    const added = (event: Event) => { const key = (event as CustomEvent<{ key: string }>).detail?.key; if (key) setWant({ key, until: Date.now() + 6000 }); };
    window.addEventListener("basket:added", added);
    return () => window.removeEventListener("basket:added", added);
  }, []);
  const order = useBasketOrder();
  const [tab, setTab] = useState<BasketKey>(order[0].key);
  useEffect(() => {
    if (!want) return;
    const hit = items.find(([k]) => k === want.key);
    const t = setTimeout(() => {
      setWant(null);
      if (!hit) return; // 6초 안에 안 들어오면 포기
      setTab(hit[1].basket);
      window.dispatchEvent(new Event("basket:reveal"));
      setPulse((p) => ({ key: want.key, n: (p?.n ?? 0) + 1 }));
    }, hit ? 0 : Math.max(0, want.until - Date.now()));
    return () => clearTimeout(t);
  }, [want, items]);
  useEffect(() => { // 2.5초 뒤 지워서, 나중에 탭을 오가다 다시 그려질 때 또 깜빡이지 않게
    if (!pulse) return;
    const t = setTimeout(() => setPulse(null), 2500);
    return () => clearTimeout(t);
  }, [pulse]);
  // 너비: 좁으면(560px 미만) 두루마리 폴더처럼 책갈피 탭 줄 + 고른 칸만
  const [box, setBox] = useState<HTMLElement | null>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    if (!box) return;
    const ro = new ResizeObserver(() => setNarrow(box.offsetWidth < 560));
    ro.observe(box);
    return () => ro.disconnect();
  }, [box]);
  // 칸 끌어 순서 바꾸기: 끄는 칸과 놓일 자리(그 칸 앞)를 점선으로
  const [dragKey, setDragKey] = useState<BasketKey | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const onKey = (e: React.KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z" && undoBasketOrder()) e.preventDefault(); };
  const reorderProps = (key: BasketKey, i: number) => ({
    draggable: true,
    title: "끌어서 칸 순서 바꾸기 (⌘Z 되돌리기)",
    onDragStart: (e: React.DragEvent) => { setDragKey(key); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", key); },
    onDragOver: (e: React.DragEvent) => { if (!dragKey) return; e.preventDefault(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setDropAt(i + ((narrow || wide) ? (e.clientX > r.left + r.width / 2 ? 1 : 0) : (e.clientY > r.top + r.height / 2 ? 1 : 0))); },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); if (dragKey && dropAt !== null) { const from = order.findIndex((b) => b.key === dragKey); setBasketOrder(moveKey(order.map((b) => b.key), dragKey, dropAt > from ? dropAt - 1 : dropAt)); } setDragKey(null); setDropAt(null); },
    onDragEnd: () => { setDragKey(null); setDropAt(null); },
  });
  const ph = (i: number) => (dragKey && dropAt === i ? <div key={`ph${i}`} aria-hidden data-testid="basket-order-ph" className={clsx("rounded-2xl border-2 border-dashed border-[#D97757] bg-[#fff4ee]", narrow || wide ? "w-2 self-stretch" : "h-3")} /> : null);
  const shown = narrow ? order.filter((b) => b.key === tab) : order;
  return <aside ref={asideRef} onKeyDown={onKey} aria-label="문장 바구니" data-testid="basket-aside" data-pair-materials={asideRef ? "" : undefined} className={clsx("space-y-3 rounded-3xl border-2 border-line-strong bg-paper-2/60 p-3 shadow-sm", className)}>
    <Bump n={items.length} className="flex items-center justify-between rounded-2xl bg-ink px-3.5 py-2.5 text-white">
      <h2 className="flex min-w-0 items-center gap-2 whitespace-nowrap text-[18px] font-extrabold"><span aria-hidden className="text-[22px]">🧺</span>{onUndo ? <StepNum n={3} stage="analyze" className="mr-0.5" /> : null}문장 바구니<span data-testid="basket-total" className="rounded-full bg-white px-2 py-0.5 text-[12.5px] font-bold tabular-nums text-ink">{items.length}</span></h2>
      {onUndo ? <span className="flex shrink-0 items-center gap-2 text-[12px] text-gray-200" role="status">{status === "saving" ? "저장 중…" : status === "saved" ? "✓ 저장됨" : status === "error" ? <span className="text-bad">저장하지 못했어요. 다시 해 주세요</span> : null}<button type="button" onClick={() => onUndo()} className="pressable flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 hover:bg-white/15" title="직전 동작 되돌리기 (⌘Z)" aria-label="되돌리기"><Undo2 size={13} /> ⌘Z</button></span> : null}
    </Bump>
    {children}
    {narrow ? (
      <div role="tablist" aria-label="문장 바구니 칸" data-testid="basket-tabs" className="-mb-3 flex items-end gap-1 overflow-x-auto px-1">
        {order.map((b, i) => { const n = items.filter(([, it]) => it.basket === b.key).length; const on = b.key === tab; return [ph(i), (
          <button key={b.key} type="button" role="tab" aria-selected={on} data-basket-tab={b.key} onClick={() => setTab(b.key)} {...reorderProps(b.key, i)}
            className={clsx("flex shrink-0 cursor-pointer items-center gap-1 rounded-t-xl border-2 border-b-0 px-3 py-1.5 text-[13px] font-bold transition-[background,transform] duration-200", on ? "z-10 translate-y-[2px] bg-surface" : "bg-paper-2 text-ink-3 hover:bg-surface/70", dragging && "drop-pulse", over === b.key && "drop-over")} style={{ borderColor: HUE[b.key], color: on ? HUE[b.key] : undefined }}>
            <span data-drop={b.key} className="flex items-center gap-1">{b.label}<span className="rounded-full px-1.5 text-[11.5px] tabular-nums text-white" style={{ background: HUE[b.key] }}>{n}</span></span>
          </button>
        )]; })}
        {ph(order.length)}
      </div>
    ) : null}
    <div ref={setBox} className={clsx(wide && !narrow ? "flex items-start gap-3 [&>*]:min-w-0 [&>*]:flex-1" : "space-y-3")}>
    {shown.flatMap((b, i) => { const mine = items.filter(([, it]) => it.basket === b.key).sort((a, z) => a[1].at - z[1].at); return [narrow ? null : ph(i), <Bump key={b.key} n={mine.length} style={{ borderColor: HUE[b.key] }} className={clsx("overflow-hidden rounded-2xl border-2 bg-surface transition-[box-shadow,transform,opacity] duration-200", narrow && "rounded-tl-none", dragging && "drop-pulse", over === b.key && "drop-over", dragKey === b.key && "opacity-50")}><div data-drop={b.key}><div className={clsx("flex items-center justify-between px-3 py-1.5 text-white", !narrow && "cursor-grab active:cursor-grabbing")} style={{ background: HUE[b.key] }} {...(narrow ? {} : reorderProps(b.key, i))}><p className="font-bold">{narrow ? null : <span aria-hidden className="mr-1 opacity-70">⠿</span>}{b.label}</p><span data-testid={`basket-count-${b.key}`} className="min-w-[1.5rem] rounded-full bg-white px-1.5 text-center text-[12.5px] font-bold tabular-nums" style={{ color: HUE[b.key] }}>{mine.length}</span></div><div className="p-3 pt-2"><p className="text-[12.5px] text-ink-3">{b.desc}</p><ul className="mt-2 space-y-2"><AnimatePresence initial={false}>{mine.map(([key, it]) => <BasketItem key={key} itemKey={key} pulse={pulse?.key === key ? pulse.n : 0}>{renderItem(key, it)}</BasketItem>)}</AnimatePresence></ul></div></div></Bump>]; })}
    {narrow ? null : ph(order.length)}
  </div>
  </aside>;
}

/**
 * 문장 바구니 떠 있는 창(12/17 사장님): 처음 자리 = 화면 아래 가운데·넓게. 기본은 높이의 절반만 보이게 걸쳐 있다가
 * 마우스를 올리거나·안을 누르거나·카드를 끌면 0.25초 동안 위로 미끄러져 끝까지 올라온다(옮긴 뒤에도 아랫변이 화면 아래에 붙어 있으면 같게). 머리 띠로 옮기기(자리는 모든 단계가 같이 기억, 오른쪽 클릭 = 처음 자리),
 * 왼쪽·오른쪽·위 가장자리와 위 두 모서리로 크기 조절(낱말 지도처럼, 크기도 기억). 기본 높이 = 카드 3장이 보이는 만큼.
 * draggingOut: 바구니 카드를 밖(주장·근거 바구니·개요)으로 끄는 중 — 놓을 자리를 가리지 않게 창은 손 아래에서 빠진다(pointer-events 끔)·안 스크롤 위치는 그대로.
 */
const SIZE_KEY = "basketFloatSize:v2"; // v2: 기본 높이를 카드 3장 기준으로 다시 잰다(12/17)
const MIN_W = 320, MIN_H = 200;
const DEFAULT_H = 430;
export function FloatingBasket({ dragging, draggingOut, children }: { dragging?: boolean; draggingOut?: boolean; children: ReactNode }) {
  const [ref, fl] = useFloatDrag("basket-float", { keys: false });
  const [userSized] = useState(() => { try { return !!localStorage.getItem(SIZE_KEY); } catch { return false; } });
  const [size, setSize] = useState<{ w: number; h: number }>(() => { try { const v = JSON.parse(localStorage.getItem(SIZE_KEY) ?? "null"); if (v && v.w > 0 && v.h > 0) return v; } catch {} return { w: Math.min(1100, window.innerWidth - 24), h: Math.min(DEFAULT_H, Math.round(window.innerHeight * 0.6)) }; });
  // 기본 펼친 높이 = 칸마다 카드 3장이 다 보이는 높이(실제 카드 높이를 재서, 카드가 바뀌면 다시). 학생이 크기를 바꿨으면 그 크기
  const [sized, setSized] = useState(userSized);
  // 좁은 화면의 걸침 높이 = 머리줄 + 카드 1장(첫 카드 아래 끝까지)
  const [firstH, setFirstH] = useState(0);
  useEffect(() => {
    const el = fl.el;
    if (!el) return;
    const f = () => {
      const top = el.getBoundingClientRect().top - el.scrollTop;
      const first = el.querySelector<HTMLElement>("[data-testid=basket-aside] ul > li");
      const v = Math.ceil((first ? first.getBoundingClientRect().bottom : (el.querySelector("[data-testid=basket-aside] ul")?.getBoundingClientRect().top ?? top + 120)) - top + 12);
      setFirstH((x) => (Math.abs(x - v) > 2 ? v : x));
    };
    f();
    const ro = new ResizeObserver(f);
    el.querySelectorAll("[data-testid=basket-aside]").forEach((a) => ro.observe(a));
    return () => ro.disconnect();
  }, [fl.el]);
  useEffect(() => {
    const el = fl.el;
    if (!el || sized) return;
    const fit = () => {
      const top = el.getBoundingClientRect().top - el.scrollTop;
      const uls = [...el.querySelectorAll("[data-testid=basket-aside] ul")];
      let need = 0;
      for (const ul of uls) {
        const lis = [...ul.children] as HTMLElement[];
        const third = lis[Math.min(2, lis.length - 1)];
        need = Math.max(need, (third ? third.getBoundingClientRect().bottom : ul.getBoundingClientRect().top + 40) - top);
      }
      if (!uls.length) need = el.scrollHeight;
      const h = Math.max(MIN_H, Math.min(window.innerHeight - 40, Math.ceil(need + 20)));
      setSize((s0) => (Math.abs(s0.h - h) > 2 ? { ...s0, h } : s0));
    };
    fit();
    const ro = new ResizeObserver(fit);
    el.querySelectorAll("[data-testid=basket-aside]").forEach((a) => ro.observe(a));
    return () => ro.disconnect();
  }, [fl.el, sized]);
  const [hover, setHover] = useState(false);
  const [raised, setRaised] = useState(false); // 밖에서 끌어 오는 중(dragToBasket)
  // 새 카드가 담기면(BasketPanel 이 basket:reveal) 2.6초 동안 펼쳐서 그 카드로 스크롤·pulse 를 보여 준다. 마우스를 올리고 있으면 그대로 펼친 채
  const [revealing, setRevealing] = useState(false);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const on = () => { setRevealing(true); clearTimeout(t); t = setTimeout(() => setRevealing(false), 2600); };
    window.addEventListener("basket:reveal", on);
    return () => { clearTimeout(t); window.removeEventListener("basket:reveal", on); };
  }, []);
  useEffect(() => {
    const up = () => setRaised(true), down = () => setRaised(false);
    window.addEventListener("basket:raise", up); window.addEventListener("basket:lower", down);
    return () => { window.removeEventListener("basket:raise", up); window.removeEventListener("basket:lower", down); };
  }, []);
  // 펼침 고정(12/17 사장님): 바구니 빈 곳을 누르면 마우스가 나가도 펼친 채 — 바구니 밖 빈 곳을 누르면 풀린다
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    const el = fl.el;
    if (!el) return;
    let down: { t: unknown; x: number; y: number } | null = null;
    const pd = (e: PointerEvent) => { down = { t: e.target, x: e.clientX, y: e.clientY }; };
    const on = (e: MouseEvent) => { const t = e.target as Element | null; if (!isRealClick(down, { t, x: e.clientX, y: e.clientY })) return; setPinned((p) => nextPinned(p, !!t && el.contains(t), isBlankTarget(t) && getComputedStyle(t as Element).cursor !== "pointer")); };
    document.addEventListener("pointerdown", pd, true); document.addEventListener("click", on, true);
    return () => { document.removeEventListener("pointerdown", pd, true); document.removeEventListener("click", on, true); };
  }, [fl.el]);
  const [resizing, setResizing] = useState(false);
  // 옮긴 뒤에도 창 아랫변이 화면 아래(48px 안)에 붙어 있으면 처음 자리처럼 걸쳐 있다가 올라온다. 위로 띄워 둔 창은 늘 펼친 채(내려가면 손에서 도망가므로)
  const tucked = !fl.moved || (!!fl.pos && fl.pos.y + Math.min(size.h, window.innerHeight - 40) >= window.innerHeight - 48);
  const open = pinned || !tucked || hover || raised || revealing || resizing || fl.dragging || !!dragging || !!draggingOut;
  // 걸쳐 있을 때 아래로 내려 두는 만큼: 넓으면 절반, 좁으면(1024px 미만) 머리줄+카드 1장만 보이게(12/17 사장님 「카드 하나라도 보이게」)
  const narrowWin = typeof window !== "undefined" && window.innerWidth < 1024;
  const peek = narrowWin && firstH > 0 ? Math.max(0, Math.min(size.h, window.innerHeight - 40) - firstH) : Math.round(size.h / 2);
  // 낱말 지도 창이 바구니 위에 자리를 다시 잡게 알린다(지도는 화면 크기 바뀜을 듣는다)
  useEffect(() => { if (fl.el) window.dispatchEvent(new Event("resize")); }, [fl.el, fl.moved, size.h]);
  // 처음 자리(아래)에 있는 동안 본문 끝이 보이는 부분(절반)에 가리지 않게 쪽 아래를 비운다
  useEffect(() => {
    if (fl.moved) return;
    document.body.style.paddingBottom = `${Math.min(size.h, window.innerHeight - 40) - peek + 24}px`;
    return () => { document.body.style.paddingBottom = ""; };
  }, [fl.moved, size.h, peek]);
  const w = Math.min(size.w, window.innerWidth - 16), h = Math.min(size.h, window.innerHeight - 40);
  /**
   * 가장자리 끌어 크기 조절 — 끄는 변만 움직이고 반대편 변은 그 자리에 고정(12/17 사장님 「윗변 끌었는데 아랫변이 줄어듦」 고침).
   * 처음 자리(아래 가운데)는 아랫변이 붙어 있어 윗변을 끌면 높이만 바뀐다. 옮긴 뒤(위·왼쪽 기준)에는 윗변·왼쪽 변을 끌면 위치도 같이 옮긴다.
   */
  const resize = (dx: -1 | 0 | 1, dy: -1 | 0) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const sx = e.clientX, sy = e.clientY, start = { w, h }, both = !fl.moved && dx !== 0 ? 2 : 1;
    const r = fl.el?.getBoundingClientRect();
    let last = start;
    const mv = (ev: PointerEvent) => {
      last = { w: dx ? Math.max(MIN_W, Math.min(window.innerWidth - 16, start.w + dx * (ev.clientX - sx) * both)) : start.w, h: dy ? Math.max(MIN_H, Math.min(window.innerHeight - 40, start.h - (ev.clientY - sy))) : start.h };
      setSize(last);
      if (fl.moved && r) setFloatPos("basket-float", { x: dx < 0 ? r.left + (start.w - last.w) : r.left, y: dy ? r.top + (start.h - last.h) : r.top });
    };
    const end = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", end); setResizing(false); setSized(true); try { localStorage.setItem(SIZE_KEY, JSON.stringify(last)); } catch {} };
    setResizing(true);
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", end);
  };
  const edge = "absolute z-20";
  return (
    <div ref={ref} data-testid="basket-float" data-open={open || undefined} data-pinned={pinned || undefined} onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)} onFocusCapture={() => setHover(true)}
      className={clsx("fixed bottom-3 left-1/2 z-40 -translate-x-1/2 rounded-3xl shadow-2xl", draggingOut && "pointer-events-none")}
      // 걸침↔펼침은 transform 만 0.25초 미끄러진다. 예전 transition-transform 은 Tailwind v4 에서 translate 까지 묶어서, 끌기 시작할 때 -50%→none 이 0.2초 옆으로 미끄러지고
      // 옮긴 창은 늘 펼친 채라 미끄러질 일이 없었다(12/17 사장님 「슬라이딩 애니메이션」). 끌기·크기 조절 중에는 손을 바로 따라가게 transition 을 끈다
      style={{ width: w, height: h, transform: open ? undefined : `translateY(${peek}px)`, transition: fl.dragging || resizing ? "none" : "transform 250ms ease", ...fl.style }}>
      <div aria-hidden onPointerDown={resize(0, -1)} className={clsx(edge, "inset-x-6 -top-1.5 h-3 cursor-ns-resize")} />
      <div aria-hidden onPointerDown={resize(-1, 0)} className={clsx(edge, "inset-y-6 -left-1.5 w-3 cursor-ew-resize")} />
      <div aria-hidden onPointerDown={resize(1, 0)} className={clsx(edge, "inset-y-6 -right-1.5 w-3 cursor-ew-resize")} />
      <div aria-hidden onPointerDown={(e) => resizeBoth(e, -1)} className={clsx(edge, "-left-1.5 -top-1.5 h-5 w-5 cursor-nwse-resize")} />
      <div aria-hidden onPointerDown={(e) => resizeBoth(e, 1)} className={clsx(edge, "-right-1.5 -top-1.5 h-5 w-5 cursor-nesw-resize")} />
      <div className={clsx("h-full rounded-3xl", draggingOut ? "overflow-visible" : "overflow-auto")}>
        <div {...fl.handle} className="sticky top-0 z-10 flex cursor-move touch-none select-none items-center justify-center rounded-t-3xl bg-ink/90 py-1 text-[11.5px] text-gray-200" title="끌어서 옮기기 · 오른쪽 클릭: 처음 자리(아래쪽)로 · 가장자리를 끌면 크기 조절">✥ 끌어 옮기기 {open ? (pinned || fl.moved ? "" : "· 빈 곳을 누르면 펼친 채 고정") : "· 마우스를 올리면 올라와요"}{pinned ? <button type="button" data-testid="basket-pin" onPointerDown={(e) => e.stopPropagation()} onClick={() => setPinned(false)} title="펼침 고정 풀기 (바구니 밖 빈 곳을 눌러도 풀려요)" aria-label="펼침 고정 풀기" className="pressable ml-2 cursor-pointer rounded-full bg-white/15 px-2 py-0.5 hover:bg-white/25">📌 고정됨</button> : null}</div>
        {children}
      </div>
    </div>
  );
  /** 위 모서리: 너비와 높이를 같이 — 반대편(아랫변·반대쪽 옆변)은 고정 */
  function resizeBoth(e: React.PointerEvent, dx: -1 | 1) {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const sx = e.clientX, sy = e.clientY, start = { w, h }, k = !fl.moved ? 2 : 1;
    const r = fl.el?.getBoundingClientRect();
    let last = start;
    const mv = (ev: PointerEvent) => {
      last = { w: Math.max(MIN_W, Math.min(window.innerWidth - 16, start.w + dx * (ev.clientX - sx) * k)), h: Math.max(MIN_H, Math.min(window.innerHeight - 40, start.h - (ev.clientY - sy))) };
      setSize(last);
      if (fl.moved && r) setFloatPos("basket-float", { x: dx < 0 ? r.left + (start.w - last.w) : r.left, y: r.top + (start.h - last.h) });
    };
    const end = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", end); setResizing(false); setSized(true); try { localStorage.setItem(SIZE_KEY, JSON.stringify(last)); } catch {} };
    setResizing(true);
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", end);
  }
}

/** 문장 바구니를 아래쪽 떠 있는 창으로 쓸 만큼 넓고 마우스인 화면인지(좁은·터치 화면은 예전처럼 본문 안에) */
export function useWideScreen() {
  // 12/17 사장님 「좁게 보는 학생도 바구니는 아래 고정」: 휴대폰 폭(640px 미만)만 본문 안에
  const q = "(min-width: 640px)";
  return useSyncExternalStore((f) => { const m = window.matchMedia(q); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, () => window.matchMedia(q).matches, () => false);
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
      window.dispatchEvent(new Event("basket:raise")); // 아래에 걸쳐 있던 바구니가 올라온다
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
    window.dispatchEvent(new Event("basket:lower"));
    ghost.remove(); document.documentElement.style.userSelect = "";
    drops().forEach((d) => d.parentElement?.classList.remove("drop-pulse", "drop-over"));
    const kill = (ev: MouseEvent) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener("click", kill, { capture: true, once: true }); setTimeout(() => window.removeEventListener("click", kill, true), 50);
    if (over?.dataset.drop) onDrop(over.dataset.drop);
  };
  window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
}
