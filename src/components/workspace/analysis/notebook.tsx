"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { clusterColor } from "@/lib/colors";
import { Empty, clsx } from "../../ui";
import type { RunResult } from "../types";
import { Think, type Sel } from "./ResultView";
import { showKwic } from "./Relations";

/*
 * 노트북(Jupyter)에서 pandas·matplotlib·scikit-learn을 돌렸을 때 보이는 결과 모양을 그대로 따른 표와 그림.
 * 코드는 보여 주지 않고 'Out[n]:' 출력 칸만 보여 준다. 그림은 브라우저가 SVG로 그려서
 * 다른 창과 이어진 선택(자료 하나를 고르면 모든 그림에서 강조)과 밝은·어두운 모드를 따른다.
 */

const FONT = '"DejaVu Sans", "Helvetica Neue", Helvetica, Arial, "Apple SD Gothic Neo", Pretendard, sans-serif';
const INK = "var(--ink)";
const GRID = "var(--line)";

/* ───────────── 출력 칸 ───────────── */

/** 노트북 출력 칸: 왼쪽에 Out[n]:, 오른쪽에 표나 그림 */
export function NbOut({ n, children, note }: { n: number; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="grid grid-cols-[52px_1fr] gap-2 py-2">
      <span className="select-none pt-1 text-right font-mono text-[11px] text-[#e0592a]" aria-hidden>
        Out[{n}]:
      </span>
      <div className="min-w-0">
        {children}
        {note ? <p className="mt-1.5 text-[12px] text-ink-3">{note}</p> : null}
      </div>
    </div>
  );
}

/** pandas DataFrame 표 모양 */
export function DataFrame({
  index,
  indexName,
  columns,
  rows,
  footer,
  activeRow,
  onRow,
}: {
  index: string[];
  indexName?: string;
  columns: string[];
  rows: (string | number | ReactNode)[][];
  footer?: string;
  activeRow?: number;
  onRow?: (i: number) => void;
}) {
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="border-collapse font-mono text-[12px] leading-tight text-ink [font-variant-numeric:tabular-nums]">
          <thead>
            <tr className="border-b border-ink/70">
              <th className="px-2 py-1 text-left font-bold">{indexName ?? ""}</th>
              {columns.map((c) => (
                <th key={c} className="whitespace-nowrap px-2 py-1 text-right font-bold">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr
                key={index[i] + i}
                onClick={onRow ? () => onRow(i) : undefined}
                aria-selected={activeRow === i}
                className={clsx(i % 2 === 0 && "bg-paper-2/60", activeRow === i && "!bg-accent-soft", onRow && "cursor-pointer hover:bg-paper-3/60")}
              >
                <th className="max-w-[14rem] truncate whitespace-nowrap px-2 py-1 text-left font-bold" title={index[i]}>
                  {index[i]}
                </th>
                {r.map((v, j) => (
                  <td key={j} className="whitespace-nowrap px-2 py-1 text-right">
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {footer ? <p className="mt-1.5 font-mono text-[11.5px] text-ink-3">{footer}</p> : null}
    </div>
  );
}

/* ───────────── 축과 눈금 ───────────── */

function niceStep(range: number, count: number) {
  const raw = range / Math.max(1, count);
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  const f = raw / p;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
}

function ticks(min: number, max: number, count = 5) {
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const s = niceStep(max - min, count);
  const out: number[] = [];
  for (let v = Math.ceil(min / s - 1e-9) * s; v <= max + 1e-9; v += s) out.push(Number(v.toFixed(10)));
  const digits = Math.max(0, -Math.floor(Math.log10(s)));
  return out.map((v) => ({ v, label: v.toFixed(digits) }));
}

/** 글자 폭 어림 (한글은 1em, 나머지 0.6em) */
function textWidth(s: string, size: number) {
  let w = 0;
  for (const ch of s) w += /[ㄱ-힝]/.test(ch) ? size : size * 0.6;
  return w;
}

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

type Scale = (v: number) => number;
const linear = (d0: number, d1: number, r0: number, r1: number): Scale => (v) => (d1 === d0 ? (r0 + r1) / 2 : r0 + ((v - d0) / (d1 - d0)) * (r1 - r0));

/** matplotlib 모양의 그림 틀: 네 변 테두리, 바깥쪽 눈금, 제목·축 이름 */
function Axes({
  W,
  H,
  m,
  title,
  xlabel,
  ylabel,
  xTicks,
  yTicks,
  xs,
  ys,
  grid,
  children,
  label,
}: {
  W: number;
  H: number;
  m: { l: number; r: number; t: number; b: number };
  title?: string;
  xlabel?: string;
  ylabel?: string;
  xTicks: { v: number; label: string }[];
  yTicks: { v: number; label: string }[];
  xs: Scale;
  ys: Scale;
  grid?: boolean;
  children: ReactNode;
  label: string;
}) {
  const x0 = m.l;
  const x1 = W - m.r;
  const y0 = m.t;
  const y1 = H - m.b;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" style={{ maxWidth: W * 1.3, fontFamily: FONT }} role="img" aria-label={label}>
      {title ? (
        <text x={(x0 + x1) / 2} y={m.t - 10} textAnchor="middle" fontSize={13} fill={INK}>
          {title}
        </text>
      ) : null}
      {grid
        ? yTicks.map((t) => <line key={`g${t.v}`} x1={x0} x2={x1} y1={ys(t.v)} y2={ys(t.v)} stroke={GRID} strokeWidth={0.8} />)
        : null}
      {children}
      <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill="none" stroke={INK} strokeWidth={0.8} />
      {xTicks.map((t) => (
        <g key={`x${t.v}${t.label}`}>
          <line x1={xs(t.v)} x2={xs(t.v)} y1={y1} y2={y1 + 3.5} stroke={INK} strokeWidth={0.8} />
          <text x={xs(t.v)} y={y1 + 15} textAnchor="middle" fontSize={10} fill={INK}>
            {t.label}
          </text>
        </g>
      ))}
      {yTicks.map((t) => (
        <g key={`y${t.v}${t.label}`}>
          <line x1={x0 - 3.5} x2={x0} y1={ys(t.v)} y2={ys(t.v)} stroke={INK} strokeWidth={0.8} />
          <text x={x0 - 6} y={ys(t.v) + 3.5} textAnchor="end" fontSize={10} fill={INK}>
            {t.label}
          </text>
        </g>
      ))}
      {xlabel ? (
        <text x={(x0 + x1) / 2} y={H - 6} textAnchor="middle" fontSize={11} fill={INK}>
          {xlabel}
        </text>
      ) : null}
      {ylabel ? (
        <text transform={`translate(13 ${(y0 + y1) / 2}) rotate(-90)`} textAnchor="middle" fontSize={11} fill={INK}>
          {ylabel}
        </text>
      ) : null}
    </svg>
  );
}

/* ───────────── 그림 ───────────── */

/** 가로 막대 (plt.barh): 위에서부터 큰 값 */
export function BarH({
  items,
  title,
  xlabel,
  color = clusterColor(0),
  onLabel,
  labelHint,
  onBar,
}: {
  items: { label: string; value: number }[];
  title?: string;
  xlabel?: string;
  color?: string;
  onLabel?: (label: string) => void;
  labelHint?: string;
  /** 막대를 눌렀을 때 (원문에서 찾기 등) */
  onBar?: (label: string) => void;
}) {
  const labels = items.map((i) => cut(i.label, 12));
  const lw = Math.max(40, ...labels.map((l) => textWidth(l, 10))) + 14;
  const m = { l: lw + 8, r: 16, t: title ? 30 : 12, b: xlabel ? 40 : 26 };
  const bh = 22;
  const W = 460;
  const H = m.t + m.b + items.length * bh + 8;
  const max = Math.max(...items.map((i) => i.value), 0);
  const end = max * 1.05 || 1;
  const xt = ticks(0, end, 4).filter((t) => t.v <= end + 1e-9);
  const xs = linear(0, end, m.l, W - m.r);
  const yc = (i: number) => m.t + 4 + i * bh + bh / 2;
  return (
    <Axes W={W} H={H} m={m} title={title} xlabel={xlabel} xTicks={xt} yTicks={[]} xs={xs} ys={(v) => v} label={title ?? "막대 그림"}>
      {items.map((it, i) => (
        <g key={it.label + i}>
          <rect
            data-bar={it.label}
            x={xs(0)}
            y={yc(i) - bh * 0.4}
            width={Math.max(0, xs(it.value) - xs(0))}
            height={bh * 0.8}
            fill={color}
            className={onBar ? "cursor-pointer hover:opacity-80" : undefined}
            onClick={onBar ? () => onBar(it.label) : undefined}
          >
            <title>{onBar ? `${it.label}: ${it.value} — 눌러서 원문 보기` : `${it.label}: ${it.value}`}</title>
          </rect>
          <line x1={m.l - 3.5} x2={m.l} y1={yc(i)} y2={yc(i)} stroke={INK} strokeWidth={0.8} />
          <text
            x={m.l - 6}
            y={yc(i) + 3.5}
            textAnchor="end"
            fontSize={10}
            fill={INK}
            className={onLabel ? "cursor-pointer hover:underline" : undefined}
            onClick={onLabel ? () => onLabel(it.label) : undefined}
          >
            {labels[i]}
            {onLabel && labelHint ? <title>{labelHint}</title> : null}
          </text>
        </g>
      ))}
    </Axes>
  );
}

/** 꺾은선 (plt.plot, marker='o'), 고른 값에 빨간 점선 */
export function LinePlot({
  x,
  y,
  title,
  xlabel,
  ylabel,
  mark,
  color = clusterColor(0),
}: {
  x: number[];
  y: number[];
  title?: string;
  xlabel?: string;
  ylabel?: string;
  mark?: number;
  color?: string;
}) {
  const W = 360;
  const H = 250;
  const m = { l: 52, r: 14, t: 30, b: 40 };
  const yMin = Math.min(...y);
  const yMax = Math.max(...y);
  const pad = (yMax - yMin || Math.abs(yMax) || 1) * 0.08;
  const lo = yMin - pad;
  const hi = yMax + pad;
  const yt = ticks(lo, hi, 5).filter((t) => t.v >= lo && t.v <= hi);
  const xs = linear(Math.min(...x) - 0.3, Math.max(...x) + 0.3, m.l, W - m.r);
  const ys = linear(lo, hi, H - m.b, m.t);
  const xt = x.map((v) => ({ v, label: String(v) }));
  return (
    <Axes W={W} H={H} m={m} title={title} xlabel={xlabel} ylabel={ylabel} xTicks={xt} yTicks={yt} xs={xs} ys={ys} grid label={title ?? "꺾은선 그림"}>
      {mark !== undefined ? <line x1={xs(mark)} x2={xs(mark)} y1={m.t} y2={H - m.b} stroke="#d62728" strokeDasharray="4 3" strokeWidth={1.2} /> : null}
      <polyline points={x.map((v, i) => `${xs(v)},${ys(y[i])}`).join(" ")} fill="none" stroke={color} strokeWidth={1.6} />
      {x.map((v, i) => (
        <circle key={v} cx={xs(v)} cy={ys(y[i])} r={3.6} fill={color}>
          <title>{`k=${v}: ${y[i]}`}</title>
        </circle>
      ))}
    </Axes>
  );
}

/** 흩뿌림 (plt.scatter) + 묶음 중심 'x' 표시 + 범례 + 점 이름 (plt.annotate) */
export function Scatter({
  points,
  centers,
  legend,
  title,
  xlabel,
  ylabel,
  selected,
  onSelect,
  onOpen,
}: {
  points: { id: string; x: number; y: number; color: string; label: string }[];
  centers?: { x: number; y: number; color: string }[];
  legend: { label: string; color: string }[];
  title?: string;
  xlabel?: string;
  ylabel?: string;
  selected?: string | null;
  onSelect?: (id: string) => void;
  onOpen?: (id: string) => void;
}) {
  const W = 560;
  const H = 400;
  const m = { l: 48, r: 16, t: 30, b: 42 };
  const all = [...points, ...(centers ?? [])];
  const pad = 0.15;
  const xmin = Math.min(...all.map((p) => p.x)) - pad;
  const xmax = Math.max(...all.map((p) => p.x)) + pad;
  const ymin = Math.min(...all.map((p) => p.y)) - pad;
  const ymax = Math.max(...all.map((p) => p.y)) + pad;
  const xt = ticks(xmin, xmax, 5);
  const yt = ticks(ymin, ymax, 5);
  const xs = linear(xmin, xmax, m.l, W - m.r);
  const ys = linear(ymin, ymax, H - m.b, m.t);
  // 같은 자리에 겹친 점은 작은 원을 따라 벌려 그린다
  const seen = new Map<string, number>();
  const placed = points.map((p) => {
    const key = `${Math.round(xs(p.x) / 6)}:${Math.round(ys(p.y) / 6)}`;
    const k = seen.get(key) ?? 0;
    seen.set(key, k + 1);
    const a = k * 2.1;
    return { ...p, px: xs(p.x) + (k ? Math.cos(a) * 12 : 0), py: ys(p.y) + (k ? Math.sin(a) * 12 : 0) };
  });
  const order = [...placed].sort((a, b) => Number(a.id === selected) - Number(b.id === selected));
  return (
    <Axes W={W} H={H} m={m} title={title} xlabel={xlabel} ylabel={ylabel} xTicks={xt.filter((t) => t.v >= xmin && t.v <= xmax)} yTicks={yt.filter((t) => t.v >= ymin && t.v <= ymax)} xs={xs} ys={ys} label={title ?? "흩뿌림 그림"}>
      {order.map((p) => {
        const on = p.id === selected;
        return (
          <g
            key={p.id}
            aria-label={p.label}
            tabIndex={0}
            className="cursor-pointer"
            onClick={() => (onSelect ? onSelect(p.id) : onOpen?.(p.id))}
            onDoubleClick={() => onOpen?.(p.id)}
            onKeyDown={(e) => e.key === "Enter" && (onSelect ? onSelect(p.id) : onOpen?.(p.id))}
          >
            {on ? <circle cx={p.px} cy={p.py} r={12} fill="none" stroke="var(--accent)" strokeWidth={2} /> : null}
            <circle cx={p.px} cy={p.py} r={on ? 7 : 5.5} fill={p.color} fillOpacity={0.9} stroke="var(--surface)" strokeWidth={0.8} />
            {(() => {
              const text = on ? p.label : cut(p.label, 12);
              const left = p.px + 8 + textWidth(text, on ? 11 : 9.5) > W - m.r - 4;
              return (
                <text x={left ? p.px - 8 : p.px + 8} y={p.py - 6} textAnchor={left ? "end" : "start"} fontSize={on ? 11 : 9.5} fontWeight={on ? 700 : 400} fill={INK} pointerEvents="none">
                  {text}
                </text>
              );
            })()}
            <title>{p.label}</title>
          </g>
        );
      })}
      {centers?.map((c, i) => (
        <g key={`c${i}`} pointerEvents="none">
          <line x1={xs(c.x) - 6} x2={xs(c.x) + 6} y1={ys(c.y) - 6} y2={ys(c.y) + 6} stroke={INK} strokeWidth={2.2} />
          <line x1={xs(c.x) - 6} x2={xs(c.x) + 6} y1={ys(c.y) + 6} y2={ys(c.y) - 6} stroke={INK} strokeWidth={2.2} />
        </g>
      ))}
      <Legend x={W - m.r - 8} y={m.t + 8} items={[...legend.map((l) => ({ ...l, marker: "dot" as const })), ...(centers?.length ? [{ label: "묶음 중심", color: INK, marker: "x" as const }] : [])]} />
    </Axes>
  );
}

function Legend({ x, y, items }: { x: number; y: number; items: { label: string; color: string; marker: "dot" | "x" | "box" }[] }) {
  const w = Math.max(...items.map((i) => textWidth(i.label, 10))) + 34;
  const h = items.length * 17 + 8;
  return (
    <g transform={`translate(${x - w} ${y})`} pointerEvents="none">
      <rect width={w} height={h} rx={3} fill="var(--surface)" fillOpacity={0.85} stroke={GRID} />
      {items.map((it, i) => (
        <g key={it.label} transform={`translate(10 ${14 + i * 17})`}>
          {it.marker === "x" ? (
            <path d="M-4 -8 L4 0 M4 -8 L-4 0" stroke={it.color} strokeWidth={2} transform="translate(4 0)" />
          ) : it.marker === "box" ? (
            <rect x={0} y={-9} width={10} height={10} fill={it.color} />
          ) : (
            <circle cx={5} cy={-4} r={4.5} fill={it.color} />
          )}
          <text x={18} y={0} fontSize={10} fill={INK}>
            {it.label}
          </text>
        </g>
      ))}
    </g>
  );
}

/** viridis 색 지도 */
const VIRIDIS = ["#440154", "#482878", "#3e4989", "#31688e", "#26828e", "#1f9e89", "#35b779", "#6ece58", "#b5de2b", "#fde725"];
function viridis(t: number) {
  const v = Math.max(0, Math.min(1, t)) * (VIRIDIS.length - 1);
  const i = Math.min(VIRIDIS.length - 2, Math.floor(v));
  const f = v - i;
  const a = VIRIDIS[i];
  const b = VIRIDIS[i + 1];
  const mix = (o: number) => Math.round(parseInt(a.slice(o, o + 2), 16) * (1 - f) + parseInt(b.slice(o, o + 2), 16) * f);
  return `rgb(${mix(1)}, ${mix(3)}, ${mix(5)})`;
}

/** 히트맵 (plt.imshow + colorbar), 칸마다 값 */
export function Heatmap({
  matrix,
  labels,
  title,
  selected,
  onSelectIndex,
}: {
  matrix: number[][];
  labels: string[];
  title?: string;
  selected?: number;
  onSelectIndex?: (i: number) => void;
}) {
  const n = matrix.length;
  const short = labels.map((l, i) => `${i + 1}. ${cut(l, 10)}`);
  const lw = Math.max(...short.map((l) => textWidth(l, 10))) + 12;
  const cell = Math.max(26, Math.min(44, 320 / Math.max(1, n)));
  const m = { l: lw + 8, r: 70, t: title ? 30 : 12, b: 30 };
  const W = m.l + n * cell + m.r;
  const H = m.t + n * cell + m.b;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" style={{ maxWidth: W * 1.3, fontFamily: FONT }} role="img" aria-label={title ?? "히트맵"}>
      {title ? (
        <text x={m.l + (n * cell) / 2} y={m.t - 10} textAnchor="middle" fontSize={13} fill={INK}>
          {title}
        </text>
      ) : null}
      {matrix.map((row, i) =>
        row.map((v, j) => {
          const hot = selected !== undefined && selected >= 0 && (i === selected || j === selected);
          return (
            <g key={`${i}-${j}`}>
              <rect x={m.l + j * cell} y={m.t + i * cell} width={cell} height={cell} fill={viridis(v)} stroke={hot ? "var(--accent)" : "none"} strokeWidth={hot ? 1.6 : 0}>
                <title>{`${labels[i]} ↔ ${labels[j]}: ${v.toFixed(3)}`}</title>
              </rect>
              <text x={m.l + j * cell + cell / 2} y={m.t + i * cell + cell / 2 + 3.5} textAnchor="middle" fontSize={cell > 32 ? 9.5 : 8} fill={v > 0.6 ? "#000" : "#fff"} pointerEvents="none">
                {v.toFixed(2)}
              </text>
            </g>
          );
        }),
      )}
      <rect x={m.l} y={m.t} width={n * cell} height={n * cell} fill="none" stroke={INK} strokeWidth={0.8} />
      {short.map((l, i) => (
        <g key={`r${i}`}>
          <text
            x={m.l - 6}
            y={m.t + i * cell + cell / 2 + 3.5}
            textAnchor="end"
            fontSize={10}
            fill={i === selected ? "var(--accent)" : INK}
            fontWeight={i === selected ? 700 : 400}
            className={onSelectIndex ? "cursor-pointer hover:underline" : undefined}
            onClick={onSelectIndex ? () => onSelectIndex(i) : undefined}
          >
            {l}
          </text>
          <text x={m.l + i * cell + cell / 2} y={m.t + n * cell + 15} textAnchor="middle" fontSize={10} fill={INK}>
            {i + 1}
          </text>
        </g>
      ))}
      {/* 색 막대(colorbar) */}
      <defs>
        <linearGradient id="viridis-bar" x1="0" y1="1" x2="0" y2="0">
          {VIRIDIS.map((c, i) => (
            <stop key={c} offset={`${(i / (VIRIDIS.length - 1)) * 100}%`} stopColor={c} />
          ))}
        </linearGradient>
      </defs>
      <rect x={m.l + n * cell + 16} y={m.t} width={12} height={n * cell} fill="url(#viridis-bar)" stroke={INK} strokeWidth={0.8} />
      {[0, 0.25, 0.5, 0.75, 1].map((t) => (
        <g key={t}>
          <line x1={m.l + n * cell + 28} x2={m.l + n * cell + 31} y1={m.t + (1 - t) * n * cell} y2={m.t + (1 - t) * n * cell} stroke={INK} strokeWidth={0.8} />
          <text x={m.l + n * cell + 34} y={m.t + (1 - t) * n * cell + 3.5} fontSize={9.5} fill={INK}>
            {t.toFixed(2)}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** 누적 가로 막대 (자료별 주제 비중) */
export function StackedBarH({
  rows,
  series,
  title,
  selected,
  onSelect,
}: {
  rows: { id: string; label: string; values: number[] }[];
  series: string[];
  title?: string;
  selected?: string | null;
  onSelect?: (id: string) => void;
}) {
  const labels = rows.map((r) => cut(r.label, 12));
  const lw = Math.max(...labels.map((l) => textWidth(l, 10))) + 14;
  const bh = 24;
  const m = { l: lw + 8, r: 16, t: title ? 30 : 12, b: 70 };
  const W = 520;
  const H = m.t + rows.length * bh + 8 + m.b;
  const xs = linear(0, 1, m.l, W - m.r);
  const xt = ticks(0, 1, 5);
  return (
    <Axes W={W} H={H} m={m} title={title} xlabel="주제 비중" xTicks={xt} yTicks={[]} xs={xs} ys={(v) => v} label={title ?? "누적 막대 그림"}>
      {rows.map((r, i) => {
        let acc = 0;
        const y = m.t + 4 + i * bh;
        return (
          <g key={r.id} className={onSelect ? "cursor-pointer" : undefined} onClick={onSelect ? () => onSelect(r.id) : undefined}>
            {r.values.map((v, t) => {
              const x = xs(acc);
              acc += v;
              return (
                <rect key={t} x={x} y={y + bh * 0.1} width={Math.max(0, xs(acc) - x)} height={bh * 0.8} fill={clusterColor(t)}>
                  <title>{`${r.label} · ${series[t]}: ${Math.round(v * 100)}%`}</title>
                </rect>
              );
            })}
            {r.id === selected ? <rect x={m.l} y={y + bh * 0.1} width={W - m.r - m.l} height={bh * 0.8} fill="none" stroke="var(--accent)" strokeWidth={2} /> : null}
            <line x1={m.l - 3.5} x2={m.l} y1={y + bh / 2} y2={y + bh / 2} stroke={INK} strokeWidth={0.8} />
            <text x={m.l - 6} y={y + bh / 2 + 3.5} textAnchor="end" fontSize={10} fill={r.id === selected ? "var(--accent)" : INK} fontWeight={r.id === selected ? 700 : 400}>
              {labels[i]}
            </text>
          </g>
        );
      })}
      <g transform={`translate(${m.l} ${H - m.b + 38})`}>
        {series.map((s, t) => (
          <g key={s} transform={`translate(${t * 74} 0)`}>
            <rect y={-9} width={10} height={10} fill={clusterColor(t)} />
            <text x={14} fontSize={10} fill={INK}>
              {s}
            </text>
          </g>
        ))}
      </g>
    </Axes>
  );
}

/** 거품 그림 (주제 거리 지도, pyLDAvis 왼쪽 그림과 같은 방식) */
export function Bubble({ points, title, xlabel, ylabel }: { points: { id: number; x: number; y: number; size: number; label: string }[]; title?: string; xlabel?: string; ylabel?: string }) {
  const W = 460;
  const H = 400;
  const m = { l: 48, r: 16, t: 30, b: 42 };
  const lim = 1.5;
  const xs = linear(-lim, lim, m.l, W - m.r);
  const ys = linear(-lim, lim, H - m.b, m.t);
  const xt = ticks(-lim, lim, 6);
  const maxR = 56;
  return (
    <Axes W={W} H={H} m={m} title={title} xlabel={xlabel} ylabel={ylabel} xTicks={xt} yTicks={xt} xs={xs} ys={ys} label={title ?? "거품 그림"}>
      <line x1={xs(0)} x2={xs(0)} y1={m.t} y2={H - m.b} stroke={GRID} strokeDasharray="3 3" />
      <line x1={m.l} x2={W - m.r} y1={ys(0)} y2={ys(0)} stroke={GRID} strokeDasharray="3 3" />
      {points.map((p) => (
        <g key={p.id}>
          <circle cx={xs(p.x)} cy={ys(p.y)} r={Math.max(10, Math.sqrt(p.size) * maxR)} fill={clusterColor(p.id)} fillOpacity={0.45} stroke={clusterColor(p.id)} strokeWidth={1.2}>
            <title>{`${p.label}: 전체의 ${Math.round(p.size * 100)}%`}</title>
          </circle>
          <text x={xs(p.x)} y={ys(p.y) + 4} textAnchor="middle" fontSize={12} fontWeight={700} fill={INK} pointerEvents="none">
            {p.id + 1}
          </text>
        </g>
      ))}
    </Axes>
  );
}

/* ───────────── 결과 창 내용 ───────────── */

const isLda = (r: RunResult) => r.method === "lda";
const kwic = (from: string) => (label: string) => showKwic([label], from);
const groupName = (r: RunResult, i: number) => `${isLda(r) ? "주제" : "묶음"} ${i + 1}`;
const phraseNote = (r: RunResult) =>
  r.phraseMethod === "keybert" ? "구 점수 = 묶음 안에서 드문 정도(c-TF-IDF)와 뜻이 가까운 정도(KR-SBERT)를 합한 값" : "구 점수 = 묶음 안에서 자주·드물게 나온 정도(c-TF-IDF)";
const Missing = () => <Empty title="이 결과에는 없는 그림이에요">같은 조건으로 다시 분석하면 볼 수 있어요.</Empty>;

/** 낱말/구 보기 (기본: 구). 여러 창이 같은 값을 쓰고 브라우저에 기억한다. */
type TermView = "phrase" | "word";
const viewSubs = new Set<() => void>();
const readView = (): TermView => {
  try {
    return window.localStorage.getItem("iwl.termView") === "word" ? "word" : "phrase";
  } catch {
    return "phrase";
  }
};
function useTermView(): [TermView, (v: TermView) => void] {
  const v = useSyncExternalStore((f) => (viewSubs.add(f), () => viewSubs.delete(f)), readView, () => "phrase" as TermView);
  const set = (next: TermView) => {
    try {
      window.localStorage.setItem("iwl.termView", next);
    } catch {
      /* 저장이 막혀도 지금 화면에서는 바뀐다 */
    }
    viewSubs.forEach((f) => f());
  };
  return [v, set];
}
function TermViewSwitch({ view, onChange, hasPhrases }: { view: TermView; onChange: (v: TermView) => void; hasPhrases: boolean }) {
  return (
    <div className="mb-2 flex items-center gap-2 text-[12px]">
      <div role="radiogroup" aria-label="낱말 또는 구로 보기" className="inline-flex rounded-full bg-paper-2 p-0.5">
        {([["phrase", "구(의미 덩어리)"], ["word", "낱말(형태소)"]] as const).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={view === k}
            disabled={k === "phrase" && !hasPhrases}
            onClick={() => onChange(k)}
            className={clsx("cursor-pointer rounded-full px-3 py-1 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40", view === k ? "bg-surface text-ink shadow-sm" : "text-ink-3 hover:text-ink-2")}
          >
            {label}
          </button>
        ))}
      </div>
      {!hasPhrases ? <span className="text-ink-3">이 결과에는 구가 없어요. 다시 분석하면 생겨요.</span> : null}
    </div>
  );
}

/** 문서-낱말 행렬 (TF-IDF 또는 낱말 빈도) */
export function MatrixWindow({ result, selected, onSelect }: { result: RunResult } & Sel) {
  const mx = result.matrix;
  if (!mx) return <Missing />;
  const active = result.docs.findIndex((d) => d.id === selected);
  return (
    <div>
      <NbOut n={1} note={mx.kind === "tfidf" ? "칸 값 = 그 자료에서 낱말의 TF-IDF 점수(자료마다 길이 1로 맞춤). 평균 점수가 큰 낱말부터 보여요." : "칸 값 = 그 자료에 낱말이 나온 횟수. LDA는 이 빈도 행렬로 주제를 찾아요."}>
        <DataFrame
          indexName="자료"
          index={result.docs.map((d) => d.title)}
          columns={mx.terms}
          rows={mx.values.map((r) => r.map((v) => (mx.kind === "tfidf" ? v.toFixed(3) : String(v))))}
          footer={`${mx.shape[0]} rows × ${mx.shape[1]} columns${mx.shape[1] > mx.terms.length ? ` (앞 ${mx.terms.length}개 열만 보임)` : ""}`}
          activeRow={active >= 0 ? active : undefined}
          onRow={onSelect ? (i) => onSelect(result.docs[i].id) : undefined}
        />
      </NbOut>
    </div>
  );
}

/** 자료별 상위 낱말 (TF-IDF 점수 또는 빈도) */
export function TermsWindow({ result, selected, onSelect }: { result: RunResult } & Sel) {
  const [local, setLocal] = useState(result.docs[0]?.id);
  const [view, setView] = useTermView();
  const id = selected && result.docs.some((d) => d.id === selected) ? selected : local;
  const d = result.docs.find((x) => x.id === id) ?? result.docs[0];
  if (!d) return null;
  const tfidf = result.method === "tfidf_kmeans";
  const phrases = view === "phrase" && d.topPhrases?.length ? d.topPhrases : null;
  return (
    <div>
      <TermViewSwitch view={phrases ? "phrase" : "word"} onChange={setView} hasPhrases={!!d.topPhrases?.length} />
      <div className="mb-1 flex flex-wrap gap-1.5">
        {result.docs.map((x) => (
          <button
            key={x.id}
            onClick={() => (onSelect ? onSelect(x.id) : setLocal(x.id))}
            className={clsx("max-w-[14rem] truncate rounded-full px-2.5 py-0.5 text-[12px]", x.id === d.id ? "bg-primary font-semibold text-on-primary" : "bg-paper-2 text-ink-2 hover:bg-paper-3")}
          >
            {x.title}
          </button>
        ))}
      </div>
      {phrases ? (
        <>
          <NbOut n={1} note={phraseNote(result)}>
            <BarH title={`${cut(d.title, 18)} — 핵심 구`} xlabel="구 점수" items={phrases.map((t) => ({ label: t.term, value: t.weight }))} color={clusterColor(d.cluster)} onBar={kwic("terms")} onLabel={kwic("terms")} labelHint="눌러서 원문 보기" />
          </NbOut>
          <NbOut n={2}>
            <DataFrame indexName="구" index={phrases.map((t) => t.term)} columns={["나온 횟수", "구 점수"]} rows={phrases.map((t) => [String(t.count ?? ""), t.weight.toFixed(3)])} />
          </NbOut>
          <Think>낱말 하나보다 구가 이 자료의 핵심을 더 잘 말해 주나요? 내 글의 근거로 쓸 구를 골라 보세요.</Think>
        </>
      ) : (
      <>
      <NbOut n={1}>
        <BarH
          title={`${cut(d.title, 18)} — ${tfidf ? "TF-IDF 상위 낱말" : "자주 나온 낱말"}`}
          xlabel={tfidf ? "TF-IDF" : "빈도"}
          items={d.topTerms.map((t) => ({ label: t.term, value: t.weight }))}
          color={clusterColor(d.cluster)}
          onBar={kwic("terms")}
          onLabel={kwic("terms")}
          labelHint="눌러서 원문 보기"
        />
      </NbOut>
      {tfidf ? (
        <NbOut n={2}>
          <DataFrame
            indexName="낱말"
            index={d.topTerms.map((t) => t.term)}
            columns={["TF(횟수)", "IDF(드묾)", "TF-IDF"]}
            rows={d.topTerms.map((t) => [String(t.tf ?? ""), (t.idf ?? 0).toFixed(3), t.weight.toFixed(4)])}
          />
        </NbOut>
      ) : null}
      <Think>
        {tfidf ? "TF는 이 자료에 낱말이 나온 횟수, IDF는 다른 자료에 드물수록 커지는 값이에요. TF-IDF가 높은 낱말이 이 자료의 특징을 잘 보여 주나요?" : "자주 나온 낱말이 곧 그 자료의 핵심일까요?"}
      </Think>
      </>
      )}
    </div>
  );
}

/** 자료 사이 코사인 유사도 */
export function SimilarityWindow({ result, selected, onSelect }: { result: RunResult } & Sel) {
  const si = result.docs.findIndex((d) => d.id === selected);
  return (
    <div>
      <NbOut n={1} note={result.method === "lda" ? "자료별 주제 비중 사이의 코사인 유사도예요." : "자료별 TF-IDF 벡터 사이의 코사인 유사도예요. 1에 가까울수록 낱말 점수 모양이 비슷해요."}>
        <Heatmap
          matrix={result.similarity}
          labels={result.docs.map((d) => d.title)}
          title="코사인 유사도"
          selected={si}
          onSelectIndex={onSelect ? (i) => onSelect(result.docs[i].id) : undefined}
        />
      </NbOut>
      <Think>가장 비슷하다고 나온 두 자료가 실제로도 같은 내용을 다루나요? 내용이 겹친다면 둘 다 쓸 필요가 있을까요?</Think>
    </div>
  );
}

/** 몇 개로 나눌까: 엘보·실루엣(k-평균) 또는 혼란도(LDA) */
export function KChoiceWindow({ result }: { result: RunResult }) {
  const c = result.kCandidates ?? [];
  if (isLda(result)) {
    const pts = c.filter((x) => x.perplexity !== undefined);
    if (!pts.length) return <Missing />;
    return (
      <div>
        <NbOut n={1} note={`빨간 점선 = 지금 결과의 주제 수(${result.k}개). 혼란도는 낮을수록 자료를 잘 설명하지만, 글에 필요한 하위 주제 수와 꼭 같지는 않아요.`}>
          <LinePlot x={pts.map((p) => p.k)} y={pts.map((p) => p.perplexity!)} title="주제 수에 따른 혼란도" xlabel="주제 수 (k)" ylabel="혼란도" mark={result.k} />
        </NbOut>
      </div>
    );
  }
  const pts = c.filter((x) => x.inertia !== undefined || x.silhouette !== undefined);
  if (!pts.length) return <Empty title="자료가 4개 이상이어야 그릴 수 있어요" />;
  const hasInertia = pts.every((p) => p.inertia !== undefined);
  return (
    <div>
      {hasInertia ? (
        <NbOut n={1} note="엘보 방법: 묶음 수를 늘릴수록 관성(묶음 안 흩어짐)은 줄어들어요. 줄어드는 속도가 갑자기 느려지는 '팔꿈치' 지점이 알맞은 묶음 수의 후보예요.">
          <LinePlot x={pts.map((p) => p.k)} y={pts.map((p) => p.inertia!)} title="엘보 방법" xlabel="묶음 수 (k)" ylabel="관성 (inertia)" mark={result.k} />
        </NbOut>
      ) : null}
      <NbOut n={hasInertia ? 2 : 1} note={`실루엣 점수는 -1~1이고 높을수록 묶음이 또렷해요. 빨간 점선 = 지금 결과의 묶음 수(${result.k}개).`}>
        <LinePlot x={pts.map((p) => p.k)} y={pts.map((p) => p.silhouette ?? 0)} title="실루엣 점수" xlabel="묶음 수 (k)" ylabel="실루엣 점수" mark={result.k} color={clusterColor(1)} />
      </NbOut>
    </div>
  );
}

/** 묶음(주제)마다 대표 낱말 */
export function ClusterTermsWindow({ result, onAddStopword }: { result: RunResult; onAddStopword?: (w: string) => void }) {
  const [view, setView] = useTermView();
  const has = result.clusters.some((c) => c.phrases?.length);
  if (view === "phrase" && has)
    return (
      <div>
        <TermViewSwitch view="phrase" onChange={setView} hasPhrases />
        {result.clusters.map((c, i) => (
          <NbOut key={c.id} n={i + 1} note={`자료 ${c.size}개 · ${phraseNote(result)}`}>
            <BarH title={`${groupName(result, c.id)} — 묶음을 대표하는 구`} xlabel="구 점수" items={(c.phrases ?? []).slice(0, 8).map((t) => ({ label: t.term, value: t.weight }))} color={clusterColor(c.id)} onBar={kwic("clusters")} onLabel={kwic("clusters")} labelHint="눌러서 원문 보기" />
          </NbOut>
        ))}
        <p className="pl-[60px] text-[12px] text-ink-3">구나 막대를 누르면 그 구가 나온 원문이 보여요. 불용어를 넣으려면 「낱말(형태소)」 보기로 바꿔 낱말 이름을 눌러요.</p>
      </div>
    );
  return (
    <div>
      <TermViewSwitch view="word" onChange={setView} hasPhrases={has} />
      {result.clusters.map((c, i) => (
        <NbOut key={c.id} n={i + 1} note={`자료 ${c.size}개`}>
          <BarH
            title={`${groupName(result, c.id)} — ${isLda(result) ? "주제에서 나올 확률이 높은 낱말" : "묶음 중심의 TF-IDF 상위 낱말"}`}
            xlabel={isLda(result) ? "확률" : "평균 TF-IDF"}
            items={c.terms.slice(0, 8).map((t) => ({ label: t.term, value: t.weight }))}
            color={clusterColor(c.id)}
            onLabel={onAddStopword}
            labelHint="눌러서 이 낱말을 불용어(분석에서 뺄 낱말)에 넣기"
            onBar={kwic("clusters")}
          />
        </NbOut>
      ))}
      <p className="pl-[60px] text-[12px] text-ink-3">{onAddStopword ? "낱말 이름을 누르면 불용어에 넣어요. 다음 분석부터 빠져요. " : ""}막대를 누르면 그 낱말이 나온 원문이 보여요.</p>
    </div>
  );
}

/** 자료 지도: PCA 2차원 흩뿌림 (+ k-평균 묶음 중심) */
export function MapWindow({ result, selected, onSelect, open }: { result: RunResult; open: (id: string) => void } & Sel) {
  const centers = !isLda(result) ? result.clusters.filter((c) => c.center).map((c) => ({ x: c.center![0], y: c.center![1], color: clusterColor(c.id) })) : undefined;
  return (
    <div>
      <NbOut n={1}>
        <Scatter
          title={isLda(result) ? "자료 지도 (주제 비중, PCA)" : "자료 지도 (TF-IDF, PCA)"}
          xlabel={result.axes?.[0] ?? "PC1"}
          ylabel={result.axes?.[1] ?? "PC2"}
          points={result.docs.map((d) => ({ id: d.id, x: d.coords[0], y: d.coords[1], color: clusterColor(d.cluster), label: d.title }))}
          centers={centers}
          legend={result.clusters.map((c) => ({ label: groupName(result, c.id), color: clusterColor(c.id) }))}
          selected={selected}
          onSelect={onSelect}
          onOpen={open}
        />
      </NbOut>
      <Think>색이 다른데 가까운 자료나, 같은 색인데 멀리 떨어진 자료를 찾아 원문을 비교해 보세요.</Think>
    </div>
  );
}

/** 묶음 표: 자료마다 묶음(주제)과 가까움(비중) */
export function LabelsWindow({ result, selected, onSelect }: { result: RunResult } & Sel) {
  const active = result.docs.findIndex((d) => d.id === selected);
  const lda = isLda(result);
  return (
    <NbOut n={1} note={lda ? "주제 = 비중이 가장 큰 주제, 비중 = 그 주제가 차지하는 몫" : "가까움 = 자료와 묶음 중심 사이의 코사인 유사도(1에 가까울수록 대표적인 자료)"}>
      <DataFrame
        indexName="자료"
        index={result.docs.map((d) => d.title)}
        columns={lda ? ["주제", "비중", ...result.clusters.map((c) => `주제${c.id + 1}`)] : ["묶음", "가까움", "낱말 수"]}
        rows={result.docs.map((d) =>
          lda
            ? [
                <span key="c" style={{ color: clusterColor(d.cluster) }}>{d.cluster + 1}</span>,
                d.fit.toFixed(3),
                ...(d.topicDist ?? []).map((v) => v.toFixed(3)),
              ]
            : [<span key="c" style={{ color: clusterColor(d.cluster) }}>{d.cluster + 1}</span>, d.fit.toFixed(3), String(d.tokenCount)],
        )}
        footer={`${result.docs.length} rows × ${lda ? result.clusters.length + 2 : 3} columns`}
        activeRow={active >= 0 ? active : undefined}
        onRow={onSelect ? (i) => onSelect(result.docs[i].id) : undefined}
      />
    </NbOut>
  );
}

/** LDA: 자료별 주제 비중 (누적 막대) */
export function TopicDistWindow({ result, selected, onSelect }: { result: RunResult } & Sel) {
  if (!isLda(result)) return <Empty title="LDA 결과에서 볼 수 있어요">묶는 방법을 LDA로 바꿔 분석하면 자료마다 주제가 얼마씩 섞였는지 볼 수 있어요.</Empty>;
  return (
    <div>
      <NbOut n={1}>
        <StackedBarH
          title="자료별 주제 비중"
          series={result.clusters.map((c) => `주제 ${c.id + 1}`)}
          rows={result.docs.map((d) => ({ id: d.id, label: d.title, values: d.topicDist ?? [] }))}
          selected={selected}
          onSelect={onSelect}
        />
      </NbOut>
      <Think>한 주제가 대부분인 자료와 여러 주제가 섞인 자료를 찾아보세요. 섞인 자료는 글의 어느 부분에 쓰면 좋을까요?</Think>
    </div>
  );
}

/** LDA: 주제 사이 거리 지도 */
export function TopicMapWindow({ result }: { result: RunResult }) {
  if (!isLda(result)) return <Empty title="LDA 결과에서 볼 수 있어요" />;
  if (!result.topicMap) return <Missing />;
  return (
    <div>
      <NbOut n={1} note="원 하나가 주제 하나예요. 원이 클수록 자료 전체에서 그 주제의 비중이 크고, 가까운 원일수록 낱말 분포가 비슷한 주제예요(Jensen-Shannon 거리 + PCoA).">
        <Bubble title="주제 사이 거리 지도" xlabel="PC1" ylabel="PC2" points={result.topicMap.map((p) => ({ ...p, label: `주제 ${p.id + 1}` }))} />
      </NbOut>
    </div>
  );
}
