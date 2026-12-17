"use client";

import { Check, ChevronDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { flyToBasket } from "./BasketPanel";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { clsx } from "../../ui";
import { Hint } from "../analysis/Hint";

// 고른 조각의 채움 색(흰 글자 대비 4.5:1 이상, 밝은·어두운 화면 공통)
const FILL: Record<string, string> = { use: "bg-[#1a7f4b]", other: "bg-[#b45309]", more: "bg-[#2563c9]" };

/**
 * 문장을 바구니 셋 중 하나로 분류하는 단추: 「분류」 라벨 + 이어 붙은 조각 3개.
 * 고른 조각은 색 채움 + ✓. 고른 조각을 한 번 더 누르면 분류가 풀린다(풀기는 onPick을 받는 쪽이 처리).
 */
export function BasketPicker<B extends string>({ options, value, onPick, dark, small }: { options: readonly { key: B; label: string }[]; value: B | undefined; onPick: (b: B) => void; dark?: boolean; small?: boolean }) {
  return (
    <span role="group" aria-label="셋 중 하나로 분류" data-testid="basket-picker" className="inline-flex max-w-full flex-wrap items-center gap-1.5">
      <span className={clsx("shrink-0 font-semibold", small ? "text-[11px]" : "text-[12px]", dark ? "text-gray-300" : "text-ink-3")}>분류</span>
      <span className={clsx("inline-flex overflow-hidden rounded-full border divide-x", dark ? "divide-[#6b6b78] border-[#6b6b78]" : "divide-line-strong border-line-strong")}>
        {options.map((o) => {
          const on = value === o.key;
          const name = o.label.replace(/^\S+\s+/, ""); // 앞 그림 글자는 뺀다(✓와 겹쳐 보여서)
          return (
            <button
              key={o.key}
              type="button"
              aria-pressed={on}
              title={on ? "한 번 더 누르면 분류가 풀려요" : `「${name}」(으)로 분류`}
              onClick={() => onPick(o.key)}
              className={clsx(
                "flex cursor-pointer items-center gap-0.5 whitespace-nowrap transition-colors duration-200",
                small ? "px-2 py-0.5 text-[11.5px]" : "px-2.5 py-1 text-[12.5px]",
                on ? clsx(FILL[o.key] ?? "bg-accent", "font-semibold text-white") : dark ? "text-gray-200 hover:bg-[#454552]" : "text-ink-2 hover:bg-paper-2 hover:text-ink",
              )}
            >
              {on ? <Check size={small ? 11 : 12} strokeWidth={3} aria-hidden /> : null}
              {name}
            </button>
          );
        })}
      </span>
    </span>
  );
}

/**
 * 「바구니에 넣기」 단추: 누르면 단추 옆에 작은 팝업이 떠서 바구니 셋(options = 바구니 단일 출처) 중 하나를 고른다.
 * 고르면 닫히고 단추가 「○○에 담음」으로 바뀐다. 담긴 분류를 한 번 더 고르면 풀린다(onPick 쪽 처리). Esc·바깥 누르기로 닫힘.
 */
export function BasketAddButton<B extends string>({ options, value, onPick, dark, disabled, title, label, testId }: { options: readonly { key: B; label: string }[]; value: B | undefined; onPick: (b: B) => void; dark?: boolean; disabled?: boolean; title?: string; label?: string; testId?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { const t = e.target as Node; if (!pop.current?.contains(t) && !btn.current?.contains(t)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); btn.current?.focus(); } };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("pointerdown", down, true); document.removeEventListener("keydown", key, true); };
  }, [open]);
  const toggle = () => {
    if (!open && btn.current) {
      const r = btn.current.getBoundingClientRect();
      const up = r.bottom + 150 > window.innerHeight; // 아래 자리가 모자라면 위로
      setPos({ x: Math.min(r.left, window.innerWidth - 200), y: up ? r.top - 6 : r.bottom + 6, up });
    }
    setOpen((v) => !v);
  };
  const cur = options.find((o) => o.key === value);
  return (
    <>
      <Hint wrap tip={<BasketHint />}>
      <button
        ref={btn}
        type="button"
        data-testid={testId ?? "basket-add"}
        disabled={disabled}
        title={title}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
        className={clsx(
          "flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-50",
          cur ? clsx(FILL[cur.key] ?? "bg-accent", "border-transparent text-white") : dark ? "border-[#6b6b78] text-gray-100 hover:bg-[#454552]" : "border-line-strong text-ink-2 hover:bg-paper-2",
        )}
      >
        {cur ? <><Check size={12} strokeWidth={3} aria-hidden />{cur.label.replace(/^\S+\s+/, "")}에 담음</> : <>{label ?? "🧺 문장 바구니에 넣기"}</>}
        <ChevronDown size={11} aria-hidden className={clsx("transition-transform duration-200", open && "rotate-180")} />
      </button>
      </Hint>
      {typeof document !== "undefined" ? createPortal(
        <AnimatePresence>
          {open && pos ? (
            <motion.div
              ref={pop}
              role="menu"
              aria-label="어느 문장 바구니에 넣을까요"
              data-testid="basket-add-pop"
              data-word-detail=""
              initial={{ opacity: 0, scale: 0.94, y: pos.up ? 4 : -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.15 }}
              style={{ position: "fixed", left: pos.x, top: pos.y, transform: pos.up ? "translateY(-100%)" : undefined, zIndex: 100000, transformOrigin: pos.up ? "bottom left" : "top left" }}
              className="w-[190px] rounded-xl border border-line-strong bg-surface p-1.5 text-[13px] text-ink shadow-xl"
            >
              {options.map((o) => {
                const on = value === o.key;
                return (
                  <button key={o.key} type="button" role="menuitemradio" aria-checked={on} onClick={() => { setOpen(false); if (!on) flyToBasket(btn.current); onPick(o.key); }} className={clsx("flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-paper-2", on && "font-semibold")}>
                    <span className={clsx("h-2.5 w-2.5 shrink-0 rounded-full", FILL[o.key] ?? "bg-accent")} aria-hidden />
                    <span className="flex-1">{o.label}</span>
                    {on ? <Check size={13} strokeWidth={3} aria-hidden /> : null}
                  </button>
                );
              })}
            </motion.div>
          ) : null}
        </AnimatePresence>,
        document.body,
      ) : null}
    </>
  );
}

function BasketHint() {
  const [failedImage, setFailedImage] = useState(false);
  const [loadedImage, setLoadedImage] = useState(false);
  return <>
    고른 문장을 문장 바구니에 모아 두고, 조직하기·표현하기에서 꺼내 써요.
    {!failedImage && (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/guide/basket_hint.png" alt="문장 바구니 위치 안내" onLoad={() => setLoadedImage(true)} onError={() => setFailedImage(true)} className={clsx("mt-2 w-full rounded-md border border-line", loadedImage ? "block" : "hidden")} />
    )}
  </>;
}
