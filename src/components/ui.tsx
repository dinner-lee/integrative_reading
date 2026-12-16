"use client";

import clsx from "clsx";
import { Atom, Presentation, ClipboardList, ClipboardCheck, MessageCircle, Pencil, RotateCcw, Search, StickyNote, X, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion, useMotionValue, type PanInfo } from "motion/react";
import { createPortal } from "react-dom";
import { forwardRef, useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { project, rubberband, springs } from "./motion";
import { STAGE_COLORS } from "@/lib/colors";
import { useFloatDrag } from "./workspace/useFloatDrag";

export { clsx };

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  loading?: boolean;
};

/** 누르는 순간(pointer-down) 바로 반응한다. 놓을 때가 아니라. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", loading, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={clsx(
        "pressable inline-flex items-center justify-center gap-1.5 rounded-[var(--radius)] font-medium select-none",
        "disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-8 px-3.5 text-[13px]" : "h-10 px-4 text-sm",
        variant === "primary" && "bg-primary text-on-primary hover:bg-accent-hover active:bg-accent-active",
        variant === "secondary" && "bg-paper-2 text-ink hover:bg-paper-3 active:bg-paper-3",
        variant === "ghost" && "text-ink-2 hover:bg-paper-2 active:bg-paper-3",
        variant === "danger" && "bg-bad-soft text-bad hover:bg-bad/15",
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner /> : null}
      {children}
    </button>
  );
});

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={clsx("inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent", className)}
    />
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return (
    <input
      ref={ref}
      className={clsx(
        "h-11 w-full rounded-[var(--field-radius)] bg-paper-2/70 px-3.5 text-[15px] text-ink shadow-[inset_0_2px_4px_rgb(0_0_0/0.09),inset_0_0_0_1px_rgb(0_0_0/0.07)] placeholder:text-ink-3",
        "focus:outline-none focus:bg-field focus:shadow-[inset_0_2px_4px_rgb(0_0_0/0.09),0_0_0_2px_var(--focus)] disabled:bg-paper-2 disabled:shadow-none",
        className,
      )}
      {...rest}
    />
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, ...rest },
  ref,
) {
  return (
    <textarea
      ref={ref}
      className={clsx(
        "w-full rounded-[var(--field-radius)] bg-paper-2/70 px-3.5 py-2.5 text-[15px] leading-relaxed text-ink shadow-[inset_0_2px_4px_rgb(0_0_0/0.09),inset_0_0_0_1px_rgb(0_0_0/0.07)] placeholder:text-ink-3",
        "focus:outline-none focus:bg-field focus:shadow-[inset_0_2px_4px_rgb(0_0_0/0.09),0_0_0_2px_var(--focus)] disabled:bg-paper-2 disabled:shadow-none",
        className,
      )}
      {...rest}
    />
  );
});

/** 입력란: 제목(h3 크기)과 도움말은 흰 입력 상자 바깥에 둔다. 요소는 <label>이라 입력과 연결된다. */
/**
 * 떠오르는 라벨 입력란(IFTA). 라벨이 입력란 안에 있다가 포커스하거나 값이 있으면 위로 작게 올라간다.
 * placeholder는 " "로 고정해 :placeholder-shown으로 값 유무를 판단한다(전환은 globals.css .ifta).
 */
export const FloatField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode; inputClassName?: string }>(
  function FloatField({ label, hint, className, inputClassName, ...rest }, ref) {
    return (
      <div className={className}>
        <label className="ifta">
          <input
            ref={ref}
            {...rest}
            placeholder=" "
            className={clsx(
              "h-14 w-full rounded-[var(--field-radius)] bg-paper-2/70 px-3.5 pb-1.5 pt-6 text-[15px] text-ink shadow-[inset_0_2px_4px_rgb(0_0_0/0.09),inset_0_0_0_1px_rgb(0_0_0/0.07)]",
              "focus:outline-none focus:bg-field focus:shadow-[inset_0_2px_4px_rgb(0_0_0/0.09),0_0_0_2px_var(--focus)] disabled:bg-paper-2 disabled:shadow-none",
              inputClassName,
            )}
          />
          <span className="ifta-label">{label}</span>
        </label>
        {hint ? <p className="mt-1.5 text-sm text-ink-3">{hint}</p> : null}
      </div>
    );
  },
);

export function Field({ label, hint, error, children, required }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; required?: boolean }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[15px] font-semibold leading-snug text-ink">
        {label}
        {required ? <span className="ml-0.5 text-bad">*</span> : null}
      </span>
      {children}
      {hint && !error ? <span className="mt-1.5 block text-sm text-ink-3">{hint}</span> : null}
      {error ? (
        <span className="mt-1 block text-[13px] text-bad" role="alert">
          {error}
        </span>
      ) : null}
    </label>
  );
}

export function Badge({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "accent" | "ok" | "warn" | "bad"; className?: string }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        tone === "neutral" && "bg-paper-2 text-ink-2",
        tone === "accent" && "bg-accent-soft text-accent",
        tone === "ok" && "bg-ok-soft text-ok",
        tone === "warn" && "bg-warn-soft text-warn",
        tone === "bad" && "bg-bad-soft text-bad",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** 단계 선 아이콘(한 가지 색 = 글자색). 학생 단계 탭·교사 「단계 열기」가 같이 쓴다. */
export const STAGE_ICONS: Record<string, LucideIcon> = { presurvey: ClipboardList, postsurvey: ClipboardCheck, plan: MessageCircle, collect: Search, analyze: Atom, prep: Presentation, organize: StickyNote, write: Pencil, reflect: RotateCcw };

/** 원문자 대신 쓰는 둥근 단계 번호. 글자 크기는 둘레 글자와 같고, 「1-4」처럼 길면 알약 모양이 된다. */
export function StepNum({ n, stage = "plan", className }: { n: ReactNode; stage?: string; className?: string }) {
  return (
    <span
      className={clsx("inline-flex h-[1.5em] min-w-[1.5em] shrink-0 items-center justify-center rounded-full px-[0.4em] align-middle font-bold leading-none tabular-nums text-white [text-shadow:0_0_2px_rgb(0_0_0/0.35)]", className)}
      style={{ background: STAGE_COLORS[stage] ?? STAGE_COLORS.plan }}
    >
      {n}
    </span>
  );
}

export function Card({ children, className, ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={clsx("card", className)} {...rest}>
      {children}
    </div>
  );
}

export function Notice({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "warn" | "bad" | "ok"; className?: string }) {
  return (
    <div
      role={tone === "bad" ? "alert" : undefined}
      className={clsx(
        "rounded-[var(--field-radius)] px-4 py-3 text-sm leading-relaxed",
        tone === "neutral" && "bg-paper-2 text-ink-2",
        tone === "warn" && "bg-warn-soft text-warn-ink",
        tone === "bad" && "bg-bad-soft text-bad",
        tone === "ok" && "bg-ok-soft text-ok",
        className,
      )}
    >
      {children}
    </div>
  );
}

function useMediaQuery(q: string) {
  // 처음부터 실제 값으로: false 로 시작하면 휴대폰 폭에서 모달이 데스크톱 등장(투명)으로 시작했다가 시트로 바뀌며 투명한 채 남았다
  const [match, setMatch] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [q]);
  return match;
}

/**
 * 모달.
 * 데스크톱: 가운데 재질 패널이 흐림+축소에서 또렷해지며 등장하고, 뒤 화면은 어두워지며 살짝 물러난다.
 * 모바일: 아래에서 올라오는 시트. 손가락에 1:1로 따라오고, 놓는 속도로 닫힐지 돌아올지 정한다.
 */
// 모달이 겹치거나 다시 그려져도 바탕 스크롤이 잠긴 채 남지 않게 — 열린 모달 수를 세서 0이 되면 푼다
let scrollLocks = 0;
export function lockBodyScroll() {
  if (scrollLocks++ === 0) { document.body.style.overflow = "hidden"; document.documentElement.dataset.modal = "open"; }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--scrollLocks <= 0) { scrollLocks = 0; document.body.style.overflow = ""; delete document.documentElement.dataset.modal; }
  };
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
  size,
  morphId,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
  size?: "sm";
  /** 같은 layoutId 를 가진 단추에서 창이 자라 나오고, 닫으면 그 단추로 줄어든다(데스크톱만, 움직임 줄이기 설정이면 그냥 열림) */
  morphId?: string;
}) {
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const mobile = useMediaQuery("(max-width: 639px)");
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  // 가운데 뜨는 창도 머리줄을 끌어 옮긴다(기억은 안 함 — 다시 열면 가운데). 휴대폰 폭은 아래 시트라 끄기
  const [floatAttach, float] = useFloatDrag(null);
  const floatRef = floatAttach;
  const setPanel = useCallback((n: HTMLDivElement | null) => { panelRef.current = n; floatRef(n); }, [floatRef]);
  const y = useMotionValue(0);
  const morph = morphId && !mobile ? morphId : undefined;

  // 열려 있는 동안: 바탕 스크롤 잠금, Esc로 닫기, 첫 입력 요소로 초점
  useEffect(() => {
    if (!open) return;
    const unlock = lockBodyScroll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const t = window.setTimeout(() => {
      const el = panelRef.current?.querySelector<HTMLElement>("[autofocus], input, textarea, select, button:not([aria-label='닫기'])");
      el?.focus();
    }, 50);
    return () => {
      unlock();
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(t);
    };
  }, [open, onClose]);

  function onSheetDragEnd(_: unknown, info: PanInfo) {
    const h = panelRef.current?.offsetHeight ?? 400;
    // 놓는 순간의 속도로 어디까지 갈지 투영한 뒤, 절반을 넘기면 닫는다
    const projected = y.get() + project(info.velocity.y);
    if (projected > h * 0.5 || info.velocity.y > 900) onClose();
  }

  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-4" role="presentation">
          <motion.div
            className="absolute inset-0 bg-black/40 dark-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
          />
          <motion.div
            ref={setPanel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className={clsx(
              "material-panel relative flex w-full flex-col overflow-hidden text-ink",
              "max-h-[92dvh] rounded-t-[var(--radius-panel)] sm:max-h-[90dvh] sm:rounded-[var(--radius-panel)]",
              size === "sm" ? "sm:max-w-md" : wide ? "sm:max-w-4xl" : "sm:max-w-xl",
            )}
            style={mobile ? { y } : float.moved ? { position: "fixed", margin: 0, width: float.el?.offsetWidth, ...float.style } : undefined}
            layoutId={morph}
            initial={mobile ? { y: "100%" } : morph ? { opacity: 0 } : { opacity: 0, scale: 0.96, filter: "blur(8px)" }}
            animate={mobile ? { y: 0 } : morph ? { opacity: 1, borderRadius: 28 } : { opacity: 1, scale: 1, filter: "blur(0px)" }}
            exit={mobile ? { y: "100%" } : morph ? { opacity: 0 } : { opacity: 0, scale: 0.98, filter: "blur(6px)" }}
            transition={mobile ? springs.sheet : morph ? { duration: 0.3, ease: [0.22, 1, 0.36, 1] } : springs.default}
            drag={mobile ? "y" : false}
            dragDirectionLock
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.04, bottom: 0.9 }}
            dragMomentum={false}
            onDragEnd={onSheetDragEnd}
          >
            {mobile ? (
              <div className="flex justify-center pt-2.5" aria-hidden>
                <span className="h-1 w-9 rounded-full bg-line-strong" />
              </div>
            ) : null}
            <div {...float.handle} title={mobile ? undefined : "끌어서 옮겨요"} className={clsx("flex touch-none select-none items-center justify-between px-5 py-3.5", !mobile && (float.dragging ? "cursor-grabbing" : "cursor-grab"))}>
              <h2 id={titleId} className="text-base font-bold">
                {title}
              </h2>
              <button onClick={onClose} className="pressable flex h-9 w-9 items-center justify-center rounded-full bg-paper-2 text-ink-2 hover:bg-paper-3 hover:text-ink" aria-label="닫기">
                <X size={18} />
              </button>
            </div>
            <div className="scroll-edge-top min-h-0 overflow-y-auto px-5 pb-5 pt-1">{children}</div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[var(--radius-card)] bg-surface-2 px-6 py-10 text-center">
      {icon ? <div className="mb-3 text-ink-3">{icon}</div> : null}
      <p className="font-semibold text-ink">{title}</p>
      {children ? <div className="mt-1.5 max-w-md text-sm text-ink-3">{children}</div> : null}
    </div>
  );
}

/** 단계(화면) 제목 */
/** 단계 제목 띠: 바탕보다 살짝 밝은 채움 사각형(테두리·그림자 없음) 안에 제목(고운바탕)과 안내 문구 */
export function SectionTitle({ title, desc, actions }: { title: string; desc?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3 rounded-[var(--radius-card)] bg-panel px-6 py-5 sm:px-7">
      <div>
        <h1 className="stage-title text-[26px] leading-tight">{title}</h1>
        {desc ? <p className="mt-1 max-w-[65ch] text-sm text-ink-3">{desc}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

/** 섹션 묶음: 카드 대신 divider로 나눈다 */
export function Sections({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx("divide-y divide-line", className)}>{children}</div>;
}

/** 섹션: h2 제목 + 설명, 그 아래 입력란들 */
/** wideDesc: 설명을 65자에서 끊지 않고 한 줄로 */
export function Section({ title, desc, actions, children, className, panel, wideDesc }: { title: string; desc?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; panel?: boolean; wideDesc?: boolean }) {
  return (
    <section className={clsx(panel ? "panel px-6 py-6 sm:px-8 sm:py-7" : "py-8 first:pt-0 last:pb-0", className)}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight">{title}</h2>
          {desc ? <p className={clsx("mt-0.5 text-sm text-ink-3", wideDesc ? "lg:whitespace-nowrap" : "max-w-[65ch]")}>{desc}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** 선택 표시가 스프링으로 미끄러지는 분할 선택 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "md",
  disabled,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
  size?: "sm" | "md";
  disabled?: boolean;
}) {
  const group = useId();
  return (
    <div role="radiogroup" className="inline-flex rounded-full bg-paper-2 p-1">
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={clsx(
              "pressable relative rounded-full font-medium disabled:cursor-not-allowed",
              size === "sm" ? "px-3 py-1 text-[13px]" : "px-4 py-1.5 text-sm",
              active ? "text-ink" : "text-ink-2 hover:text-ink",
            )}
          >
            {active ? (
              <motion.span layoutId={`seg-${group}`} className="pill-thumb absolute inset-0 rounded-full" transition={springs.quick} aria-hidden />
            ) : null}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** 보이기/숨기기를 높이 스프링으로 (고급 조건, 논의 패널 등) */
export function Collapse({ open, children, className }: { open: boolean; children: ReactNode; className?: string }) {
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          key="c"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={springs.default}
          className={clsx("overflow-hidden", className)}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export { rubberband };
export { CLUSTER_COLORS, clusterColor } from "@/lib/colors";
