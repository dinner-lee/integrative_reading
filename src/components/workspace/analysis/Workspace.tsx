"use client";

import { ChevronDown, ChevronUp, Maximize2, Minimize2, X, type LucideIcon } from "lucide-react";
import { Suspense, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Spinner, clsx } from "../../ui";
import { revealSoon } from "../reveal";

/*
 * CODAP처럼 한 화면을 작업대로 쓰는 틀.
 * - 위: 메뉴 막대, 왼쪽: 도구 막대, 가운데: 창을 띄우는 작업 공간
 * - 창 배치(위치·크기·순서·접힘·최대화)는 학생마다 따로, 이 브라우저에 저장한다.
 *   분석 조건과 결과는 Liveblocks와 서버로 모둠이 함께 쓴다(이 파일은 배치만 다룬다).
 */

/** restore: 가장자리에 붙이기 전 크기 (붙인 창을 다시 끌어내면 이 크기로 돌아간다) */
export type Win = { x: number; y: number; w: number; h: number; collapsed?: boolean; restore?: { w: number; h: number } };
export type Layout<K extends string> = { wins: Partial<Record<K, Win>>; order: K[]; max: K | null };

const GAP = 12;
const MIN_W = 260;
const MIN_H = 140;
const TITLE_H = 40;
/** 가장자리 붙이기: 포인터가 작업 공간 가장자리에서 이만큼 안쪽이면 붙는다 */
const SNAP_EDGE = 28;
/** 모서리(4분의 1) 영역: 옆 가장자리이면서 위·아래 끝에서 이만큼 안 */
const SNAP_CORNER = 90;
/** 크기 바꿀 때 작업 공간 가장자리에 끌려 붙는 거리 */
const SNAP_PULL = 16;

type SnapZone = "left" | "right" | "top" | "tl" | "tr" | "bl" | "br";
type Rect = { x: number; y: number; w: number; h: number };

/** 보이는 작업 공간(스크롤 포함) 안에서 붙일 자리 */
function snapRect(zone: SnapZone, view: Rect): Rect {
  const g = GAP;
  const hw = Math.round((view.w - g * 3) / 2);
  const hh = Math.round((view.h - g * 3) / 2);
  const L = view.x + g;
  const R = view.x + g * 2 + hw;
  const T = view.y + g;
  const B = view.y + g * 2 + hh;
  const fullH = view.h - g * 2;
  switch (zone) {
    case "left":
      return { x: L, y: T, w: hw, h: fullH };
    case "right":
      return { x: R, y: T, w: view.w - g * 3 - hw, h: fullH };
    case "top":
      return { x: L, y: T, w: view.w - g * 2, h: fullH };
    case "tl":
      return { x: L, y: T, w: hw, h: hh };
    case "tr":
      return { x: R, y: T, w: view.w - g * 3 - hw, h: hh };
    case "bl":
      return { x: L, y: B, w: hw, h: view.h - g * 3 - hh };
    case "br":
      return { x: R, y: B, w: view.w - g * 3 - hw, h: view.h - g * 3 - hh };
  }
}

function zoneAt(px: number, py: number, w: number, h: number): SnapZone | null {
  const nearL = px <= SNAP_EDGE;
  const nearR = px >= w - SNAP_EDGE;
  const nearT = py <= SNAP_EDGE;
  if (nearL || nearR) {
    if (py <= SNAP_CORNER) return nearL ? "tl" : "tr";
    if (py >= h - SNAP_CORNER) return nearL ? "bl" : "br";
    return nearL ? "left" : "right";
  }
  if (nearT) return "top";
  return null;
}

/** 이보다 좁으면 창을 띄우지 않고 한 번에 한 창씩 꽉 채워 보여 준다 */
export const NARROW = 860;

function readLayout<K extends string>(key: string): Layout<K> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw) as Layout<K>;
    return v && typeof v === "object" && v.wins && Array.isArray(v.order) ? v : null;
  } catch {
    return null;
  }
}

/**
 * 창 배치 상태. presetFor(name, w, h)는 기본 배치를, homeOf(tool, w, h)는 한 창을 처음 열 때의 자리를 준다.
 * 저장된 배치가 없으면 작업 공간 크기를 안 순간 initialPreset으로 시작한다.
 */
export function useLayout<K extends string, P extends string>({
  storageKey,
  initialPreset,
  presetFor,
  homeOf,
}: {
  storageKey: string;
  /** null이면 창을 하나도 열지 않고 시작한다(CODAP처럼 도구를 눌러야 창이 뜬다) */
  initialPreset: P | null;
  presetFor: (name: P, w: number, h: number) => Layout<K>;
  homeOf: (tool: K, w: number, h: number, openCount: number) => Win;
}) {
  const [layout, setLayout] = useState<Layout<K> | null>(() => readLayout<K>(storageKey));
  const [size, setSize] = useState({ w: 0, h: 0 });
  const init = useRef({ initialPreset, presetFor });
  const sizeRef = useRef(size);
  const homeRef = useRef(homeOf);
  // 작업대 크기를 일부러 바꿀 때(크게/원래대로) 잠시 동안 창 배치를 새 크기에 비례해 맞춘다
  const fitUntil = useRef(0);
  useEffect(() => {
    init.current = { initialPreset, presetFor };
    homeRef.current = homeOf;
  });

  // 작업 공간 크기를 재고, 처음이면 기본 배치로 시작
  const canvasRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      const prev = sizeRef.current;
      if (performance.now() < fitUntil.current && prev.w > 0 && prev.h > 0 && (prev.w !== w || prev.h !== h)) {
        const sx = w / prev.w;
        const sy = h / prev.h;
        setLayout((l) => {
          if (!l) return l;
          const wins: typeof l.wins = {};
          (Object.keys(l.wins) as K[]).forEach((k) => {
            const v = l.wins[k]!;
            wins[k] = { ...v, x: v.x * sx, y: v.y * sy, w: v.w * sx, h: v.h * sy };
          });
          return { ...l, wins };
        });
      }
      sizeRef.current = { w, h };
      setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
      if (w > 0 && h > 0) setLayout((l) => l ?? (init.current.initialPreset ? init.current.presetFor(init.current.initialPreset, w, h) : { wins: {}, order: [], max: null }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!layout) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(layout, (k, v) => (typeof v === "number" && ["x", "y", "w", "h"].includes(k) ? Math.round(v) : v)));
    } catch {
      /* 개인 브라우저 저장이 막혀 있어도 작업은 계속된다 */
    }
  }, [layout, storageKey]);

  const update = useCallback((fn: (l: Layout<K>) => Layout<K>) => setLayout((l) => (l ? fn(l) : l)), []);
  // 도구를 눌러 연 창이 화면(작업대 스크롤·페이지 스크롤) 밖이면 그 창 자리로 부드럽게 스크롤한다(이미 보이면 그대로)
  const reveal = useRef<K | null>(null);
  useEffect(() => {
    const t = reveal.current, canvas = canvasRef.current, win = t ? layout?.wins[t] : undefined;
    if (!t || !canvas || !layout) return;
    reveal.current = null;
    if (layout.max) return revealSoon(() => canvas, 50);
    if (!win) return;
    // 창 자리에 보이지 않는 표지를 잠깐 두고 그걸 보이게 한다(작업대 안 좌표라 작업대와 페이지가 함께 움직인다)
    const mark = document.createElement("div");
    Object.assign(mark.style, { position: "absolute", left: `${win.x}px`, top: `${win.y}px`, width: `${Math.min(win.w, canvas.clientWidth)}px`, height: `${Math.min(win.collapsed ? TITLE_H : win.h, Math.max(TITLE_H, window.innerHeight - 160))}px`, pointerEvents: "none", visibility: "hidden" });
    canvas.appendChild(mark);
    revealSoon(() => mark, 50);
    window.setTimeout(() => mark.remove(), 1500);
  }, [layout]);
  const front = (order: K[], t: K) => [...order.filter((x) => x !== t), t];

  const api = {
    open: (t: K) => {
      reveal.current = t;
      update((l) => {
        const cur = l.wins[t];
        const { w, h } = sizeRef.current;
        const win = cur ? { ...cur, collapsed: false } : homeRef.current(t, w, h, l.order.length);
        return { ...l, wins: { ...l.wins, [t]: win }, order: front(l.order, t), max: l.max ? t : null };
      });
    },
    ensureOpen: (tools: K[]) =>
      update((l) => {
        const { w, h } = sizeRef.current;
        const wins = { ...l.wins };
        let order = l.order;
        tools.forEach((t, i) => {
          wins[t] = wins[t] ? { ...wins[t]!, collapsed: false } : homeRef.current(t, w, h, l.order.length + i);
          order = front(order, t);
        });
        return { ...l, wins, order };
      }),
    close: (t: K) =>
      update((l) => {
        const wins = { ...l.wins };
        delete wins[t];
        const order = l.order.filter((x) => x !== t);
        return { wins, order, max: l.max === t ? (order[order.length - 1] ?? null) : l.max };
      }),
    focus: (t: K) => update((l) => (l.order[l.order.length - 1] === t ? l : { ...l, order: front(l.order, t), max: l.max ? t : null })),
    place: (t: K, patch: Partial<Win>) => update((l) => (l.wins[t] ? { ...l, wins: { ...l.wins, [t]: { ...l.wins[t]!, ...patch } } } : l)),
    toggleCollapse: (t: K) => update((l) => (l.wins[t] ? { ...l, wins: { ...l.wins, [t]: { ...l.wins[t]!, collapsed: !l.wins[t]!.collapsed } } } : l)),
    toggleMax: (t: K) => update((l) => ({ ...l, max: l.max ? null : t, order: front(l.order, t) })),
    preset: (name: P) => setLayout(() => init.current.presetFor(name, sizeRef.current.w || 1200, sizeRef.current.h || 700)),
    closeAll: () => update(() => ({ wins: {}, order: [], max: null })),
    /** 곧 작업대 크기가 바뀌니 창 배치를 따라 맞추라고 알린다 (전환 애니메이션 동안) */
    fitNextResize: (ms = 700) => {
      fitUntil.current = performance.now() + ms;
    },
  };

  return { layout, size, canvasRef, ...api };
}

/** 작업 공간에 뜨는 창 하나. 제목 막대로 옮기고 오른쪽 아래 모서리로 크기를 바꾼다. */
export function WindowFrame({
  title,
  icon: Icon,
  win,
  z,
  top,
  maximized,
  hidden,
  bounds,
  onFocus,
  onPlace,
  onClose,
  onCollapse,
  onMax,
  bodyClassName,
  children,
}: {
  title: string;
  icon: LucideIcon;
  win: Win;
  z: number;
  top: boolean;
  maximized: boolean;
  hidden?: boolean;
  bounds: { w: number; h: number };
  onFocus: () => void;
  onPlace: (patch: Partial<Win>) => void;
  onClose: () => void;
  onCollapse: () => void;
  onMax: () => void;
  bodyClassName?: string;
  children: ReactNode;
}) {
  // 끄는 동안의 이동·크기 변화는 이 창 안에서만 그리고, 놓을 때 한 번 저장한다(다른 창은 다시 그리지 않음)
  // snap: 놓으면 붙을 자리(미리 보기), size: 붙였던 창을 끌어내 원래 크기로 돌린 크기와 그에 맞춘 왼쪽 위치
  const [drag, setDrag] = useState<{ dx: number; dy: number; dw: number; dh: number; snap: Rect | null; size: { w: number; h: number; x: number } | null } | null>(null);
  const start = useRef<{ x: number; y: number; mode: "move" | "size"; canvas: HTMLElement | null; grabX: number } | null>(null);
  const headingId = useId();

  function begin(e: React.PointerEvent, mode: "move" | "size") {
    if (maximized || e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const canvas = (e.currentTarget as HTMLElement).closest<HTMLElement>("[data-workbench-canvas]");
    // 제목 막대에서 잡은 가로 위치(비율): 원래 크기로 돌아갈 때 손가락 아래 같은 자리가 오게
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    start.current = { x: e.clientX, y: e.clientY, mode, canvas, grabX: Math.min(1, Math.max(0, (e.clientX - box.left) / Math.max(1, box.width))) };
    setDrag({ dx: 0, dy: 0, dw: 0, dh: 0, snap: null, size: null });
  }
  /** 보이는 작업 공간(스크롤 포함, 작업 공간 좌표) */
  function view(c: HTMLElement | null): Rect {
    return c ? { x: c.scrollLeft, y: c.scrollTop, w: c.clientWidth, h: c.clientHeight } : { x: 0, y: 0, w: bounds.w, h: bounds.h };
  }
  function moveTo(e: React.PointerEvent) {
    const s = start.current;
    if (!s) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (s.mode === "move") {
      const moved = Math.abs(dx) + Math.abs(dy) > 6;
      // 붙여 둔 창을 끌어내면 붙이기 전 크기로
      const size = moved && win.restore ? { ...win.restore, x: win.x + s.grabX * win.w - s.grabX * win.restore.w } : null;
      let snap: Rect | null = null;
      if (moved && s.canvas) {
        const r = s.canvas.getBoundingClientRect();
        const zone = zoneAt(e.clientX - r.left, e.clientY - r.top, s.canvas.clientWidth, s.canvas.clientHeight);
        snap = zone ? snapRect(zone, view(s.canvas)) : null;
      }
      setDrag({ dx, dy, dw: 0, dh: 0, snap, size });
    } else {
      // 크기 바꾸기: 오른쪽·아래 가장자리가 작업 공간 끝 가까이 오면 끝에 맞춘다
      const v = view(s.canvas);
      let dw = dx;
      let dh = dy;
      const right = win.x + win.w + dw;
      const bottom = win.y + win.h + dh;
      if (Math.abs(v.x + v.w - GAP - right) <= SNAP_PULL) dw = v.x + v.w - GAP - win.x - win.w;
      if (Math.abs(v.y + v.h - GAP - bottom) <= SNAP_PULL) dh = v.y + v.h - GAP - win.y - win.h;
      setDrag({ dx: 0, dy: 0, dw, dh, snap: null, size: null });
    }
  }
  function end() {
    const s = start.current;
    start.current = null;
    if (!s || !drag) return setDrag(null);
    if (s.mode === "move") {
      if (drag.snap) {
        // 붙이기: 자리와 크기를 바꾸고, 붙이기 전 크기를 기억해 둔다
        onPlace({ ...drag.snap, collapsed: false, restore: win.restore ?? { w: win.w, h: win.h } });
      } else {
        const baseX = drag.size ? drag.size.x : win.x;
        const x = Math.max(0, Math.min(Math.max(0, bounds.w - 80), baseX + drag.dx));
        const y = Math.max(0, win.y + drag.dy);
        onPlace(drag.size ? { x: Math.round(x), y: Math.round(y), w: drag.size.w, h: drag.size.h, restore: undefined } : { x: Math.round(x), y: Math.round(y) });
      }
    } else {
      onPlace({ w: Math.round(Math.max(MIN_W, win.w + drag.dw)), h: Math.round(Math.max(MIN_H, win.h + drag.dh)), restore: undefined });
    }
    setDrag(null);
  }

  const size = drag?.size;
  const style: React.CSSProperties = maximized
    ? { left: 8, top: 8, right: 8, bottom: 8, zIndex: z }
    : {
        left: size ? size.x : win.x,
        top: win.y,
        width: Math.max(MIN_W, (size ? size.w : win.w) + (drag?.dw ?? 0)),
        height: win.collapsed ? TITLE_H : Math.max(MIN_H, (size ? size.h : win.h) + (drag?.dh ?? 0)),
        transform: drag && (drag.dx || drag.dy) ? `translate(${drag.dx}px, ${drag.dy}px)` : undefined,
        zIndex: drag ? 999 : z,
      };

  return (
    <>
    {drag?.snap ? (
      // 놓으면 붙을 자리 미리 보기
      <div
        aria-hidden
        className="pointer-events-none absolute rounded-2xl bg-accent/12 shadow-[inset_0_0_0_2px_var(--accent)] transition-[left,top,width,height] duration-150 ease-out motion-reduce:transition-none"
        style={{ left: drag.snap.x, top: drag.snap.y, width: drag.snap.w, height: drag.snap.h, zIndex: 998 }}
      />
    ) : null}
    <section
      aria-labelledby={headingId}
      onPointerDownCapture={top ? undefined : onFocus}
      className={clsx(
        "absolute flex flex-col overflow-hidden rounded-2xl bg-surface",
        top || drag ? "shadow-[0_0_0_1px_var(--line-strong),0_22px_50px_-22px_rgb(0_0_0/0.4)]" : "shadow-[0_0_0_1px_var(--line),0_10px_30px_-20px_rgb(0_0_0/0.3)]",
        hidden && "hidden",
      )}
      style={style}
    >
      <header
        onPointerDown={(e) => begin(e, "move")}
        onPointerMove={moveTo}
        onPointerUp={end}
        onPointerCancel={end}
        onDoubleClick={onMax}
        className={clsx("flex shrink-0 select-none items-center gap-2 border-b border-line pl-3 pr-1.5", !maximized && "cursor-grab active:cursor-grabbing", top ? "bg-surface" : "bg-paper-2/50")}
        style={{ height: TITLE_H }}
      >
        <Icon size={15} className={top ? "text-accent" : "text-ink-3"} aria-hidden />
        <h2 id={headingId} className="min-w-0 flex-1 truncate text-[13px] font-semibold">
          {title}
        </h2>
        <WinButton label={win.collapsed ? "창 펴기" : "창 접기"} onClick={onCollapse} hidden={maximized}>
          {win.collapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </WinButton>
        <WinButton label={maximized ? "창 원래대로" : "창 크게"} onClick={onMax}>
          {maximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </WinButton>
        <WinButton label="창 닫기" onClick={onClose}>
          <X size={15} />
        </WinButton>
      </header>
      {!win.collapsed || maximized ? (
        <div className={clsx("min-h-0 flex-1 overflow-auto", bodyClassName ?? "p-4")}>
          {/* 창 안의 데이터가 처음 불러와지는 동안 화면 전체가 아니라 이 창만 기다린다 */}
          <Suspense
            fallback={
              <div className="flex items-center gap-2 py-6 text-sm text-ink-3">
                <Spinner /> 불러오는 중…
              </div>
            }
          >
            {children}
          </Suspense>
        </div>
      ) : null}
      {!maximized && !win.collapsed ? (
        <span
          onPointerDown={(e) => begin(e, "size")}
          onPointerMove={moveTo}
          onPointerUp={end}
          onPointerCancel={end}
          className="absolute bottom-0 right-0 h-4 w-4 cursor-nwse-resize touch-none"
          style={{ background: "linear-gradient(135deg, transparent 50%, var(--line-strong) 50% 58%, transparent 58% 70%, var(--line-strong) 70% 78%, transparent 78%)" }}
          aria-hidden
        />
      ) : null}
    </section>
    </>
  );
}

function WinButton({ label, onClick, hidden, children }: { label: string; onClick: () => void; hidden?: boolean; children: ReactNode }) {
  if (hidden) return null;
  return (
    <button
      type="button"
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={onClick}
      aria-label={label}
      title={label}
      className="pressable flex h-7 w-7 items-center justify-center rounded-full text-ink-3 hover:bg-paper-2 hover:text-ink"
    >
      {children}
    </button>
  );
}

/** 작업 공간: 점 격자 바탕. 창이 가장자리를 넘으면 스크롤된다. */
export function Canvas({ canvasRef, extent, children }: { canvasRef: React.RefObject<HTMLDivElement | null>; extent: { w: number; h: number }; children: ReactNode }) {
  return (
    <div
      ref={canvasRef}
      data-workbench-canvas
      className="relative min-h-0 min-w-0 flex-1 overflow-auto bg-paper"
      style={{ backgroundImage: "radial-gradient(var(--line-strong) 1px, transparent 1px)", backgroundSize: "20px 20px" }}
    >
      <div aria-hidden style={{ width: extent.w, height: extent.h }} />
      {children}
    </div>
  );
}

export function extentOf(wins: Partial<Record<string, Win>>) {
  let w = 0;
  let h = 0;
  Object.values(wins).forEach((v) => {
    if (!v) return;
    w = Math.max(w, v.x + v.w + GAP);
    h = Math.max(h, v.y + (v.collapsed ? TITLE_H : v.h) + GAP);
  });
  return { w, h };
}

/** 왼쪽 도구 막대: 단계 번호별로 묶은 아이콘. 누르면 그 창을 열거나 맨 앞으로 가져온다. */
export function ToolPalette<K extends string>({
  groups,
  openTools,
  topTool,
  onPick,
}: {
  groups: { step: number; label: string; tools: { key: K; label: string; icon: LucideIcon }[] }[];
  openTools: Set<K>;
  topTool: K | null;
  onPick: (k: K) => void;
}) {
  return (
    <nav aria-label="분석 도구" className="flex w-[84px] shrink-0 flex-col gap-1 overflow-y-auto border-r border-line bg-panel px-2 py-3">
      {groups.map((g, gi) => (
        <div key={g.step} className={clsx("flex flex-col gap-1", gi > 0 && "mt-1 border-t border-line pt-2")}>
          <p className="flex items-center justify-center gap-1 text-[10.5px] font-semibold text-ink-3" title={g.label}>
            <span className="flex h-[15px] w-[15px] items-center justify-center rounded-full bg-ink/55 text-[9.5px] text-surface">{g.step}</span>
            <span className="truncate">{g.label}</span>
          </p>
          {g.tools.map((t) => {
            const open = openTools.has(t.key);
            const Icon = t.icon;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => onPick(t.key)}
                aria-label={t.label}
                aria-pressed={open}
                title={t.label}
                className={clsx(
                  "pressable relative flex flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[10.5px] leading-[1.2]",
                  topTool === t.key ? "bg-surface font-semibold text-ink shadow-[0_0_0_1px_var(--line)]" : open ? "text-ink hover:bg-paper-2" : "text-ink-3 hover:bg-paper-2 hover:text-ink-2",
                )}
              >
                <Icon size={19} strokeWidth={1.8} aria-hidden />
                <span className="line-clamp-2 w-full break-keep text-center">{t.label}</span>
                {open ? <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-accent" aria-hidden /> : null}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/** 메뉴 막대의 내림 메뉴 */
export function MenuButton({ label, items }: { label: string; items: ({ label: string; onSelect: () => void; disabled?: boolean } | "sep")[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={clsx("pressable flex h-8 items-center gap-0.5 rounded-lg px-2.5 text-[13px] font-medium", open ? "bg-paper-2 text-ink" : "text-ink-2 hover:bg-paper-2 hover:text-ink")}
      >
        {label} <ChevronDown size={13} className="text-ink-3" />
      </button>
      {open ? (
        <div role="menu" className="absolute left-0 top-9 z-[1000] min-w-52 rounded-xl bg-surface p-1 shadow-[0_0_0_1px_var(--line),0_18px_40px_-16px_rgb(0_0_0/0.35)]">
          {items.map((it, i) =>
            it === "sep" ? (
              <div key={i} className="my-1 border-t border-line" />
            ) : (
              <button
                key={it.label}
                role="menuitem"
                type="button"
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false);
                  it.onSelect();
                }}
                className="flex w-full items-center rounded-lg px-3 py-2 text-left text-[13px] text-ink hover:bg-paper-2 disabled:cursor-not-allowed disabled:text-ink-3 disabled:hover:bg-transparent"
              >
                {it.label}
              </button>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}

export const LAYOUT_GAP = GAP;
