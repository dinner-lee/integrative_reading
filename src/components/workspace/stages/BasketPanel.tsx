"use client";

import { Undo2 } from "lucide-react";
import { AnimatePresence, motion, useAnimationControls } from "motion/react";
import { useEffect, useRef, useState, type ReactNode, type CSSProperties, type Ref } from "react";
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
export function BasketPanel({ items, status, onUndo, dragging, over, renderItem, className, asideRef, children }: { items: [string, Item][]; status?: "" | "saving" | "saved" | "error"; onUndo?: () => unknown; dragging?: boolean; over?: string | null; renderItem: (key: string, item: Item) => ReactNode; className?: string; asideRef?: Ref<HTMLElement>; children?: ReactNode }) {
  const [pulse, setPulse] = useState<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const added = (event: Event) => { const key = (event as CustomEvent<{ key: string }>).detail?.key; if (!key) return; setPulse(key); clearTimeout(timer); timer = setTimeout(() => setPulse(null), 1100); };
    window.addEventListener("basket:added", added);
    return () => { clearTimeout(timer); window.removeEventListener("basket:added", added); };
  }, []);
  return <aside ref={asideRef} aria-label="문장 재료 바구니" data-testid="basket-aside" data-pair-materials={asideRef ? "" : undefined} className={clsx("space-y-3 rounded-3xl border-2 border-line-strong bg-paper-2/60 p-3 shadow-sm", className)}>
    <Bump n={items.length} className="flex items-center justify-between rounded-2xl bg-ink px-3.5 py-2.5 text-white">
      <h2 className="flex min-w-0 items-center gap-2 whitespace-nowrap text-[16px] font-extrabold"><span aria-hidden className="text-[22px]">🧺</span>{onUndo ? <StepNum n={4} stage="analyze" className="mr-0.5" /> : null}문장 재료 바구니<span data-testid="basket-total" className="rounded-full bg-white px-2 py-0.5 text-[12.5px] font-bold tabular-nums text-ink">{items.length}</span></h2>
      {onUndo ? <span className="flex shrink-0 items-center gap-2 text-[12px] text-gray-200" role="status">{status === "saving" ? "저장 중…" : status === "saved" ? "✓ 저장됨" : status === "error" ? <span className="text-bad">저장하지 못했어요. 다시 해 주세요</span> : null}<button type="button" onClick={() => onUndo()} className="pressable flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 hover:bg-white/15" title="직전 동작 되돌리기 (⌘Z)" aria-label="되돌리기"><Undo2 size={13} /> ⌘Z</button></span> : null}
    </Bump>
    {children}
    {BASKETS.map((b) => { const mine = items.filter(([, it]) => it.basket === b.key).sort((a, z) => a[1].at - z[1].at); return <Bump key={b.key} n={mine.length} style={{ borderColor: HUE[b.key] }} className={clsx("overflow-hidden rounded-2xl border-2 bg-surface transition-[box-shadow,transform] duration-200", dragging && "drop-pulse", over === b.key && "drop-over")}><div data-drop={b.key}><div className="flex items-center justify-between px-3 py-1.5 text-white" style={{ background: HUE[b.key] }}><p className="font-bold">{b.label}</p><span data-testid={`basket-count-${b.key}`} className="min-w-[1.5rem] rounded-full bg-white px-1.5 text-center text-[12.5px] font-bold tabular-nums" style={{ color: HUE[b.key] }}>{mine.length}</span></div><div className="p-3 pt-2"><p className="text-[12.5px] text-ink-3">{b.desc}</p><ul className="mt-2 space-y-2"><AnimatePresence initial={false}>{mine.map(([key, it]) => <BasketItem key={key} itemKey={key} pulse={pulse === key}>{renderItem(key, it)}</BasketItem>)}</AnimatePresence></ul></div></div></Bump>; })}
  </aside>;
}
