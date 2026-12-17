import type { MarkKind } from "./tutorials";

/**
 * 빨간 색연필로 손으로 그은 듯한 표시(12/17 사장님 참고 그림: 2~3겹, 살짝 떨림, 끝 날림, 한 번에 안 닫히고 겹쳐 그린 별·동그라미).
 * 좌표는 슬라이드 1600×900 기준. 같은 대사면 늘 같은 모양이 나오게 씨앗으로 떨림을 정한다.
 */
export const W = 1600, H = 900;
type P = [number, number];

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}
const path = (pts: P[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");

/** 한 겹 = 점들을 조금씩 흔든 선. 겹마다 다른 씨앗 */
function strokes(make: (r: () => number, layer: number) => P[], seed: number, layers = 3) {
  return Array.from({ length: layers }, (_, l) => path(make(rng(seed * 7 + l * 131 + 1), l)));
}

function underline(x0: number, x1: number, y: number, r0: number) {
  return strokes((r, l) => {
    const n = 14, pts: P[] = [], dy = (l - 1) * 2.6 + (r() - 0.5) * 2, slope = (r() - 0.5) * 6;
    const a = x0 - 8 - r() * 10, b = x1 + 8 + r() * 14;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      pts.push([a + (b - a) * t, y + dy + slope * t + Math.sin(t * 9 + r() * 3) * 0.9 + (r() - 0.5) * 1.2]);
    }
    pts.push([b + 10 + r() * 8, y + dy + slope - 5 - r() * 5]); // 끝 날림
    return pts;
  }, r0);
}

function ellipse(cx: number, cy: number, rx: number, ry: number, r0: number) {
  return strokes((r) => {
    const pts: P[] = [], start = -2.2 + r() * 0.6, turns = 1.12 + r() * 0.15, n = 40, wob = 0.05;
    for (let k = 0; k <= n; k++) {
      const a = start + (Math.PI * 2 * turns * k) / n, f = 1 + (r() - 0.5) * wob + (k / n) * 0.06;
      pts.push([cx + Math.cos(a) * rx * f, cy + Math.sin(a) * ry * f]);
    }
    return pts;
  }, r0, 2);
}

function box(x0: number, y0: number, x1: number, y1: number, r0: number) {
  return strokes((r) => {
    const j = () => (r() - 0.5) * 5, o = 9;
    return [[x0 - o + j(), y0 + j()], [x1 + o + j(), y0 + j()], [x1 + j(), y0 - o + j()], [x1 + j(), y1 + o + j()], [x1 + o + j(), y1 + j()], [x0 - o + j(), y1 + j()], [x0 + j(), y1 + o + j()], [x0 + j(), y0 - o * 1.5 + j()]];
  }, r0, 2);
}

function star(cx: number, cy: number, s: number, r0: number) {
  return strokes((r, l) => {
    const rot = -Math.PI / 2 + (r() - 0.5) * 0.3 + l * 0.08, pts: P[] = [];
    for (let k = 0; k <= 5; k++) {
      const a = rot + (k * 4 * Math.PI) / 5;
      pts.push([cx + Math.cos(a) * s * (1 + (r() - 0.5) * 0.15), cy + Math.sin(a) * s * (1 + (r() - 0.5) * 0.15)]);
    }
    pts.push([pts[1][0] + (r() - 0.5) * 6, pts[1][1] + (r() - 0.5) * 6]); // 한 번에 안 닫히고 한 획 더
    return pts;
  }, r0, 2);
}

function question(x: number, y: number, h: number, r0: number) {
  const top = strokes((r) => {
    const pts: P[] = [], rad = h * 0.28, cx = x + rad, cy = y + rad;
    for (let k = 0; k <= 12; k++) { const a = Math.PI * (1.1 - 1.5 * (k / 12)); pts.push([cx + Math.cos(a) * rad + (r() - 0.5) * 1.5, cy - Math.sin(a) * rad + (r() - 0.5) * 1.5]); }
    pts.push([cx + (r() - 0.5) * 2, y + h * 0.75]);
    return pts;
  }, r0, 2);
  const dot = strokes((r) => [[x + h * 0.28 - 1 + r(), y + h * 0.95], [x + h * 0.28 + 1.5, y + h * 1.0]], r0 + 3, 2);
  return [...top, ...dot];
}

function triangle(cx: number, cy: number, s: number, r0: number) {
  return strokes((r) => {
    const j = () => (r() - 0.5) * s * 0.18;
    return [[cx - s + j(), cy + s * 0.8 + j()], [cx + j(), cy - s + j()], [cx + s + j(), cy + s * 0.8 + j()], [cx - s - s * 0.25 + j(), cy + s * 0.85 + j()], [cx - s * 0.5 + j(), cy + s * 0.6 + j()]];
  }, r0, 2);
}

/** [x,y,w,h](%) + 종류 → 그릴 선들(d 문자열) */
export function pencil([x, y, w, h, kind]: [number, number, number, number, MarkKind], seed: number): string[] {
  const x0 = (x / 100) * W, y0 = (y / 100) * H, x1 = ((x + w) / 100) * W, y1 = ((y + h) / 100) * H;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hh = y1 - y0;
  switch (kind) {
    case "o": return ellipse(cx, cy, (x1 - x0) / 2 + 16, hh / 2 + 10, seed);
    case "b": return box(x0 - 4, y0 - 4, x1 + 4, y1 + 4, seed);
    case "s": return [...underline(x0, x1, y1 + 6, seed), ...star(x1 + hh * 1.0, y0 - hh * 0.05, Math.max(18, hh * 0.75), seed + 5)];
    case "q": return [...underline(x0, x1, y1 + 6, seed), ...question(x1 + 10, y0 - hh * 0.2, Math.max(26, hh * 1.3), seed + 9)];
    case "t": return [...underline(x0, x1, y1 + 6, seed), ...triangle(x1 + hh * 0.9, y0 + hh * 0.1, Math.max(13, hh * 0.55), seed + 7)];
    default: return underline(x0, x1, y1 + 6, seed);
  }
}
