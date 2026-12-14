"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { clsx } from "../../ui";

/**
 * 마우스를 올리거나(초점을 두면) 그 위쪽에 뜨는 설명 말풍선. 위에 자리가 모자라면 아래.
 * 작업대가 overflow-hidden·스크롤 창 안이라 잘리지 않게 body 로 띄운다(position: fixed).
 * wrap: 안에 단추가 있으면 그 단추가 초점을 받으므로 따로 초점·밑줄을 두지 않는다.
 */
export function Hint({ tip, children, className, wrap, fit }: { tip: ReactNode | (() => ReactNode); children: ReactNode; className?: string; wrap?: boolean; /** 짧은 글: 말풍선 폭을 글에 맞춘다(넓은 상자가 대상에서 떨어져 보이지 않게) */ fit?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<DOMRect | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!at || !box.current) return;
    const el = box.current;
    const measure = () => {
      const { offsetWidth: w, offsetHeight: h } = el;
      setPos({ left: Math.min(window.innerWidth - w - 8, Math.max(8, at.left + at.width / 2 - w / 2)), top: at.top - h - 8 >= 8 ? at.top - h - 8 : at.bottom + 8 });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [at]);
  const show = () => { if (ref.current) setAt(ref.current.getBoundingClientRect()); };
  const hide = () => { setAt(null); setPos(null); };
  return (
    <span ref={ref} tabIndex={wrap ? undefined : 0} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}
      className={clsx(!wrap && "cursor-help underline decoration-ink-3/60 decoration-dotted underline-offset-[3px]", className)}>
      {children}
      {at ? createPortal(
        <div ref={box} role="tooltip" data-testid="ms-hint" style={{ position: "fixed", left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? "visible" : "hidden", animation: "enter-fade 0.18s ease-out" }}
          className={clsx("pointer-events-none z-[1000] whitespace-normal", fit ? "w-max max-w-[min(260px,calc(100vw-1rem))]" : "w-[min(340px,calc(100vw-1rem))]", " rounded-xl border border-[#D97757]/45 bg-surface px-3.5 py-3 text-left text-[12.5px] font-normal leading-relaxed text-ink shadow-xl")}>
          {typeof tip === "function" ? tip() : tip}
        </div>,
        document.body,
      ) : null}
    </span>
  );
}
