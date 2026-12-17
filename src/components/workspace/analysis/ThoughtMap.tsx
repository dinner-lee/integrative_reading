"use client";

import { useStorage } from "../live";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from "d3-force";
import { api, ClientApiError } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import { userKey, useRoomCtx } from "../context";
import { useSource } from "../Space";
import { Collapse, clsx } from "../../ui";
import type { Material } from "../types";
import { showKwic } from "./Relations";
import { usePairWordCounts } from "./SentenceMaker";

/** size = 점 크기 기준(없으면 연결 수), ring = 강조 테두리(낱말 지도: 내 질문에 든 말), kind = 읽어 주는 이름.
 *  낱말 지도(구 모양): r = 반지름(화면 픽셀), color = 구 색, tone = 진하기 0~1(낮으면 회색에 가깝게) */
export type Node = { id: string; type: "q" | "s"; text: string; title?: string; cluster?: number; size?: number; ring?: boolean; kind?: string; r?: number; color?: string; tone?: number; /** 이름 없이 작은 점으로만(낱말 지도: 숨긴 낱말 자리) */ ghost?: boolean; /** 흐리게 + 회색 점선 테두리(마이닝 설정 미리보기: 최소 횟수 미만이라 지도에 안 들어가는 낱말) */ dashed?: boolean; group?: number };
/** width = 선 굵기 0~1(없으면 같은 굵기) */
/** dashed = 점선(낱말 지도: 뜻이 가까워서 이은 선) */
export type Link = { source: string; target: string; w: number; words: string[]; width?: number; dashed?: boolean; /** dotted = 짧은 점 선, faint = 옅게, title = 마우스를 올리면 나오는 말 */ dotted?: boolean; faint?: boolean; title?: string };
type MapData = { nodes: Node[]; links: Link[]; clusters: { id: number; name: string }[]; fallback: boolean };
export const colors = ["#4e79a7", "#f28e2b", "#e15759", "#76b7b2", "#59a14f", "#edc949", "#af7aa1", "#ff9da7", "#9c755f", "#bab0ac"];

/** k = 원근 배율(앞 > 1 > 뒤), f = 자르지 않은 원근 배율, depth = 0(맨 뒤)~1(맨 앞). 낱말 지도(3D)에서만 채운다 */
type Point = Node & SimulationNodeDatum & { x: number; y: number; degree: number; /** 마지막으로 옮겨 둔 고정 값(같은 값을 두 번 놓지 않게) */ placed?: { x: number; y: number; loose?: boolean }; k?: number; f?: number; depth?: number };
type SimLink = { source: string | Point; target: string | Point };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
/** 화면 픽셀 기준 점 반지름(16~38): 창이 작아도 점이 잘 보이고 누르기 쉽게. 확대하면 조금 더 커진다(최대 1.6배). */
const radiusPx = (p: { degree: number; size?: number; r?: number }) => p.r ?? clamp(Math.sqrt((p.size ?? p.degree) + 1) * 5, 16, 38);
/** 가장 작은 배율: 낱말 지도 세계 좌표는 수만 단위까지 커져 1/128 이면 작은 창에서 「맞춤」이 다 못 담았다 */
const MIN_SCALE = 1 / 1024;
const zoomBoost = (scale: number) => clamp(Math.pow(scale, 0.3), 1, 1.6);
// 낱말 지도(구 모양) 바탕 끌기 = 세로축 둘레로 3D 돌리기(지구본·턴테이블을 옆에서 보며 돌리듯).
// 1 = 오른쪽→왼쪽으로 끌면 위에서 내려다봤을 때 시계 방향(앞쪽 구가 손을 따라 왼쪽으로 온다 — 지구본을 손으로 미는 방향). 반대로 하려면 -1
const ROTATE_DIR = 1;
const ROTATE_PX_PER_DEG = 3; // 가로 3px ≈ 1도
const DEPTH = 0.7; // 깊이(z) 범위 = 지도 반폭의 0.7배
const CAMERA = 3.2; // 보는 거리 = 지도 반폭의 3.2배(작을수록 원근이 세다)
/** 낱말마다 고정된 깊이 -1(뒤)~1(앞): 절반은 이름으로(새로고침해도 같다), 절반은 크기로(영향력 큰 낱말이 처음에 앞쪽에 온다) */
function zOf(p: { id: string; r?: number }) {
  let h = 2166136261;
  for (let i = 0; i < p.id.length; i++) h = Math.imul(h ^ p.id.charCodeAt(i), 16777619);
  const byName = ((h >>> 0) / 4294967295) * 2 - 1;
  return p.r === undefined ? byName : 0.5 * byName + 0.5 * clamp(((p.r - 16) / 28) * 2 - 1, -1, 1);
}
/** 구 반지름 정규화(화면 px): 슬라이더를 최소로 해도 글자가 들어가는 구 크기 아래로는 안 내려가고, 너무 커지지도 않는다. 숨긴 낱말 점(ghost)은 그대로 작게 */
const MIN_R = 21, MAX_R = 64, WINREF = 620;
const shownR = (p: { ghost?: boolean }, raw: number, k = 1) => (p.ghost ? raw : clamp(raw, MIN_R * k, MAX_R));
// 창이 작을수록 구를 줄인다(넓이 기준). 30구가 560×420 에 겹치지 않으려면 최소 반지름도 같이 줄어야 한다(MIN_R 21px 고정이 겹침의 원인)
const winK = (w: number, h: number) => clamp(Math.sqrt(w * h) / WINREF, 0.6, 1);
/** 「선택 노드 확대」 거미줄: 가운데 구(0) · 1칸 이웃(안쪽 타원) · 2칸 이웃(바깥 타원). 모두 화면 px, 가운데 구가 (0,0) */
const WEB_R = { c: 46, a: 36, b: 30 };
function webLayout(center: string, adj: Map<string, string[]>, areaW: number, areaH: number) {
  const seen = new Set([center]), d1: string[] = [], d2: string[] = [];
  for (const n of adj.get(center) ?? []) if (!seen.has(n)) { seen.add(n); d1.push(n); }
  for (const a of d1) for (const n of adj.get(a) ?? []) if (!seen.has(n)) { seen.add(n); d2.push(n); }
  const out = new Map<string, { x: number; y: number; r: number; d: number }>([[center, { x: 0, y: 0, r: WEB_R.c, d: 0 }]]);
  const ax = Math.max(60, areaW / 2 - WEB_R.b - 10), ay = Math.max(60, areaH / 2 - WEB_R.b - 10);
  const gap = WEB_R.c + WEB_R.a + 14;
  const k1 = d2.length ? 0.46 : 0.8;
  const rx1 = Math.max(ax * k1, Math.min(gap, ax)), ry1 = Math.max(ay * k1, Math.min(gap, ay));
  const ring = (ids: string[], angles: number[], rx: number, ry: number, r0: number, d: number, fac: number[]) => {
    const n = ids.length; if (!n) return;
    const per = 2 * Math.PI * Math.sqrt((rx * rx + ry * ry) / 2), cap = Math.max(1, Math.floor(per / (2 * r0 + 6))), tracks = clamp(Math.ceil(n / cap), 1, 3);
    const r = n > cap * tracks ? Math.max(16, r0 * Math.sqrt((cap * tracks) / n)) : r0;
    ids.forEach((id, i) => { const f = fac[i % tracks] ?? 1, a = angles[i]; out.set(id, { x: Math.cos(a) * rx * f, y: Math.sin(a) * ry * f, r, d }); });
  };
  const a1 = d1.map((_, i) => -Math.PI / 2 + (i * 2 * Math.PI) / d1.length);
  ring(d1, a1, rx1, ry1, WEB_R.a, 1, [1, 0.84, 0.68]);
  // 2칸 이웃은 이어진 1칸 이웃의 방향(원 평균) 쪽으로 — 거미줄처럼 가지 끝에 붙는다
  const ang1 = new Map(d1.map((id, i) => [id, a1[i]]));
  const want = d2.map((id) => { let sx = 0, sy = 0; for (const n of adj.get(id) ?? []) { const a = ang1.get(n); if (a !== undefined) { sx += Math.cos(a); sy += Math.sin(a); } } return { id, a: Math.atan2(sy, sx) }; }).sort((p, q) => p.a - q.a);
  if (want.length) { const start = want[0].a; ring(want.map((w) => w.id), want.map((_, i) => start + (i * 2 * Math.PI) / want.length), ax, ay, WEB_R.b, 2, [1, 0.88, 0.76]); }
  return out;
}
const DRAG_PX = 4; // 이보다 많이 움직이면 끌기(클릭 아님)
const MIN_LABEL_PX = 11; // 구 이름을 줄여도 이보다 작게는 안 쓴다
const textW = (s: string, font: number) => [...s].reduce((w, ch) => w + (/[\u1100-\uffff]/.test(ch) ? 1 : ch === " " ? 0.3 : 0.58), 0) * font;
/** 구 위 이름 놓기: 한 줄 → 띄어쓰기에서 두 줄 → 글자를 최소 크기까지 줄이기 → 그래도 넘치면 구 아래에 쓴다 */
function fitLabel(text: string, font: number, diameter: number, minPx = MIN_LABEL_PX) {
  const room = diameter - 6, words = text.split(" ");
  let two: string[] | null = null;
  for (let i = 1; i < words.length; i++) {
    const cut = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    if (!two || Math.max(textW(cut[0], 1), textW(cut[1], 1)) < Math.max(textW(two[0], 1), textW(two[1], 1))) two = cut;
  }
  for (const f of font > minPx ? [font, minPx] : [font]) {
    if (textW(text, f) <= room) return { lines: [text], font: f, below: false };
    if (two && Math.max(textW(two[0], f), textW(two[1], f)) <= room * 0.92) return { lines: two, font: f, below: false }; // 위아래 줄은 구가 좁아진다
  }
  return { lines: [text], font: Math.min(font, minPx), below: true };
}
const LABEL_PX = 15; // 라벨 글자 크기(화면 픽셀)
const LABEL_W = 260; // 라벨 줄 폭(화면 픽셀)

/** sphere = 점을 입체 구로 그리고 이름을 구 위에 쓴다(낱말 지도). onBackground = 빈 곳을 (끌지 않고) 눌렀을 때 */
/** 볼록 껍질(Andrew 단조 사슬). 점이 1~2개면 그대로 돌려준다(둥근 굵은 선으로 점·캡슐 모양이 된다) */
function convexHull<T extends { x: number; y: number }>(points: T[]): T[] {
  const ps = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (ps.length < 3) return ps;
  const cross = (o: T, a: T, b: T) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: T[]) => { const out: T[] = []; for (const p of list) { while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop(); out.push(p); } out.pop(); return out; };
  return [...half(ps), ...half([...ps].reverse())];
}

export function Graph({ data, selected, select, label = "생각 지도", sphere, dimension = 3, onBackground, ballScale = 1, onContext, faded, picked, fitInset, pins, onPin, onReset, resetKey = 0, nodeDrag = true, focusMode = false, seek = null }: { /** 낱말 지도 검색: 이 구로 화면을 옮겨 확대하고 맥박 고리로 강조. null 로 돌아오면 검색 전 보기로 */ seek?: string | null; /** 낱말 지도 「선택 노드 확대」: 구를 누르면 그 구를 가운데로, 2~3칸 이웃까지 화면에 꽉 차게 확대(나머지는 흐리게). 가운데 구를 다시 누르면 앞 보기로 */ focusMode?: boolean; /** false = 구를 끌어도 옮기지 않고 빈 곳 끌기처럼 지도를 돌리기·옮기기(누르기·오른쪽 클릭은 그대로) */ nodeDrag?: boolean; /** 끌어 놓아 고정한 점(세계 좌표). 주면 놓은 자리에 고정되고(onPin, from = 끌기 전 자리), 안 주면 놓으면 다시 풀린다(생각 지도). loose = 그 자리에 두기만 하고 고정은 안 함(⌘Z 로 원래 자리에 돌려놓을 때) */ pins?: ReadonlyMap<string, { x: number; y: number; loose?: boolean }>; onPin?: (id: string, at: { x: number; y: number }, from: { x: number; y: number }) => void; /** 「⟲ 처음으로」 단추를 보이고 누르면 부른다. resetKey 가 바뀌면 처음 배치·확대·회전으로 다시 그린다 */ onReset?: () => void; resetKey?: number; /** 맞출 때 비워 둘 아래·오른쪽 화면 픽셀(지도 위에 떠 있는 설정 띠·확대 단추 자리) */ fitInset?: { bottom: number; right: number; top?: number }; data: Pick<MapData, "nodes" | "links">; selected: string | null; select: (node: Node) => void; label?: string; sphere?: boolean; dimension?: 2 | 3; onBackground?: () => void; /** 구 크기 배율(서로의 상대 크기는 그대로) */ ballScale?: number; /** 구를 오른쪽 마우스로 누르거나(터치: 길게) 했을 때 */ onContext?: (node: Node, x: number, y: number) => void; /** 흐리게 둘 점(낱말 지도: 고른 주제가 아닌 낱말) */ faded?: Set<string>; /** 주황 고리로 표시할 점(낱말 지도 「문장 만들기」에서 고른 낱말) */ picked?: ReadonlySet<string> }) {
  const dimensionRef = useRef(dimension);
  useEffect(() => { dimensionRef.current = dimension; }, [dimension]);
  const projection = useRef(dimension === 3 ? 1 : 0);
  const press = useRef(0); // 터치 길게 누르기 타이머
  const made = usePairWordCounts(); // 낱말 지도: 이 낱말로 만든 문장 수(구 오른쪽 위 작은 숫자)
  const lightId = `sphere${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const svg = useRef<SVGSVGElement>(null);
  const sim = useRef<Simulation<Point, SimLink> | null>(null);
  const model = useRef<{ points: Point[]; byId: Map<string, Point>; opacity: Map<string, number>; links: number[]; label: Map<string, number> } | null>(null);
  const view = useRef({ x: 0, y: 0, scale: 1, target: 1, anchorX: 0, anchorY: 0, angle: 0, tilt: 0, spin: 0, tspin: 0, ext: 1, px: 0, py: 0 });
  const [turning, setTurning] = useState(false); // 바탕을 끌어 돌리는 중(커서)
  const gesture = useRef<{ id: string | null; x: number; y: number; lastX: number; lastY: number; moved: boolean; t?: number; from?: { x: number; y: number }; /** 오른쪽 버튼 끌기 = 평행 이동(안 끌고 떼면 메뉴) */ right?: boolean } | null>(null);
  const rightUp = useRef(0); // 오른쪽 버튼을 뗀 시각 — 윈도처럼 뗀 뒤에 오는 contextmenu 는 버린다
  /** 검색으로 옮겨 간 보기: prev = 검색 전 카메라(Esc 로 돌아갈 자리), back = 돌아가는 중 */
  const seekRef = useRef<{ id: string; frames: number; scale: number; back?: boolean; prev: { x: number; y: number; scale: number; autoFit: boolean } } | null>(null);
  const pointer = useRef({ clientX: 0, clientY: 0, inside: false });
  const reduced = useRef(false);
  const stretchX = useRef(1); // 3D: 낱말 지도 칸이 가로로 길면 구름도 가로로 늘려(위치만, 구는 둥글게) 칸을 채운다 — 둥근 구름은 짧은 쪽 길이에 묶여 구가 겹쳤다
  const autoFit = useRef(true); // 처음 열 때 그래프 전체를 창에 맞춘다. 학생이 줌·이동하면 멈춘다.
  const sizeRef = useRef({ width: 600, height: 440 });
  const insetRef = useRef(fitInset);
  const pinsRef = useRef(pins);
  const ballRef = useRef(ballScale);
  useEffect(() => { ballRef.current = ballScale; }, [ballScale]);
  const resetSeen = useRef(resetKey);
  // 「선택 노드 확대」: frames 동안 카메라를 목표로 끌어간다. prev = 누르기 전 보기(되돌릴 때 그대로)
  type Cam = { x: number; y: number; scale: number; angle: number; tilt: number };
  type Web = Map<string, { x: number; y: number; r: number; d: number }>;
  const focusRef = useRef<{ id: string; set: Set<string>; prev: Cam & { autoFit: boolean }; pos: Map<string, { x: number; y: number }>; frames: number; restoring?: boolean; goal?: Cam; to?: Map<string, { x: number; y: number }> } | null>(null);
  const [focusState, setFocusView] = useState<{ id: string; set: Set<string>; web: Web; data: unknown; resetKey: number } | null>(null);
  const focusView = focusState && focusState.data === data && focusState.resetKey === resetKey ? focusState : null; // 지도가 바뀌거나 「처음으로」면 저절로 풀린다
  useEffect(() => { insetRef.current = fitInset; }, [fitInset]);
  // 2D↔3D 를 바꾸면 원근이 달라져 화면 겹침이 바뀐다 → 살짝 다시 움직여 맞춘다
  useEffect(() => { if (dimension === 3) sim.current?.alpha(Math.max(sim.current.alpha(), 0.3)); }, [dimension]);
  // 고정이 바뀌면(놓기·고정 풀기·⌘Z) 지금 점들에 그대로 옮기고 살짝 다시 움직여 둘레가 맞춰지게 한다
  useEffect(() => {
    pinsRef.current = pins;
    const m = model.current;
    if (!m) return;
    for (const p of m.points) { const at = pins?.get(p.id); const fixed = at && !at.loose; p.fx = fixed ? at.x : null; p.fy = fixed ? at.y : null; if (at && (fixed || p.placed !== at)) { p.x = at.x; p.y = at.y; p.vx = 0; p.vy = 0; p.placed = at; } }
    sim.current?.alpha(Math.max(sim.current.alpha(), 0.3));
  }, [pins]);
  const [hover, setHover] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<{ model: { points: Point[]; byId: Map<string, Point>; opacity: Map<string, number>; links: number[]; label: Map<string, number> } | null; view: { x: number; y: number; scale: number; angle: number; tilt: number; bk?: number } }>({ model: null, view: { x: 0, y: 0, scale: 1, angle: 0, tilt: 0 } });
  const [size, setSize] = useState({ width: 600, height: 440 });
  // 구는 창이 작으면(떠 있는 작은 창) 같이 줄여서 서로 덜 가린다
  const rpx = (p: { degree: number; size?: number; r?: number; k?: number; ghost?: boolean; id?: string }) => { const fr = p.id ? focusView?.web.get(p.id)?.r : undefined; return fr ?? shownR(p, radiusPx(p) * (p.k ?? 1) * ballScale * (sphere ? winK(size.width, size.height) : 1), winK(size.width, size.height)); };
  const active = useRef<string | null>(null);
  useEffect(() => { active.current = hover ?? seek ?? selected; }, [hover, seek, selected]);

  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => { sizeRef.current = { width: entry.contentRect.width, height: entry.contentRect.height }; setSize(sizeRef.current); });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const box = svg.current; if (box?.clientWidth) sizeRef.current = { width: box.clientWidth, height: box.clientHeight }; // 열리는 애니메이션의 확대·축소에 안 흔들리는 배치 크기 // 미리 돌릴 때 진짜 창 크기로
    let seed = 1;
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    // 「처음으로」: 앞 자리를 버리고 처음 배치(같은 씨앗)부터 다시. 확대·회전도 처음으로
    const fresh = resetSeen.current !== resetKey;
    resetSeen.current = resetKey;
    focusRef.current = null;
    if (fresh) { autoFit.current = true; Object.assign(view.current, { angle: 0, tilt: 0, spin: 0, tspin: 0, px: 0, py: 0 }); }
    const previous = fresh ? undefined : model.current?.byId;
    const radius = Math.sqrt(data.nodes.length * 3600 / Math.PI);
    const spread = Math.sqrt(data.nodes.length * 3600);
    const degrees = new Map(data.nodes.map((n) => [n.id, new Set<string>()]));
    for (const link of data.links) { degrees.get(link.source)?.add(link.target); degrees.get(link.target)?.add(link.source); }
    const points: Point[] = data.nodes.map((n) => {
      const old = previous?.get(n.id);
      const r = Math.sqrt(random()) * radius, angle = random() * Math.PI * 2;
      const pin = pinsRef.current?.get(n.id), fixed = pin && !pin.loose; // 고정한 점은 묶음 수·숨기기로 다시 그려도 그 자리
      return { ...n, x: (fixed ? pin.x : undefined) ?? old?.x ?? pin?.x ?? r * Math.cos(angle), y: (fixed ? pin.y : undefined) ?? old?.y ?? pin?.y ?? r * Math.sin(angle), fx: fixed ? pin.x : null, fy: fixed ? pin.y : null, placed: pin, degree: degrees.get(n.id)?.size ?? 0 };
    });
    const byId = new Map(points.map((p) => [p.id, p]));
    for (const p of points) if (p.type === "s" && !previous?.has(p.id)) {
      const neighbors = [...(degrees.get(p.id) ?? [])].map((id) => byId.get(id)).filter((n): n is Point => !!n && n.type === "q");
      if (neighbors.length) { p.x = neighbors.reduce((sum, n) => sum + n.x, 0) / neighbors.length + (random() - 0.5) * spread; p.y = neighbors.reduce((sum, n) => sum + n.y, 0) / neighbors.length + (random() - 0.5) * spread; }
    }
    const links: SimLink[] = data.links.filter((l) => byId.has(l.source) && byId.has(l.target)).map((l) => ({ source: l.source, target: l.target }));
    model.current = { points, byId, opacity: new Map(points.map((p) => [p.id, 1])), links: data.links.map(() => 1), label: new Map() };
    // 묶음이 있으면(낱말 지도 묶기) 묶음마다 제자리로 당기고, 다른 묶음끼리 잇는 선은 약하게 → 같은 묶음 낱말이 한곳에 모인다.
    // 제자리: 가장 큰 묶음은 가운데, 나머지는 그 둘레 원 위에. 원 반지름 = 큰 묶음 반지름 + 둘레 묶음 중 가장 큰 반지름(묶음 반지름 ≈ 낱말 간격 × √낱말 수) — 큰 묶음이 다른 묶음을 감싸지 않게
    const groupSize = new Map<number, number>();
    for (const p of points) if (p.group !== undefined) groupSize.set(p.group, (groupSize.get(p.group) ?? 0) + 1);
    const groupIds = [...groupSize.keys()].sort((a, b) => groupSize.get(b)! - groupSize.get(a)! || a - b); // 큰 묶음부터
    const unit = sphere ? 240 : 120, radOf = (g: number) => unit * Math.sqrt(groupSize.get(g) ?? 1);
    const ring = groupIds.slice(1);
    const anchorR = groupIds.length > 1 ? Math.max(1.15 * (radOf(groupIds[0]) + Math.max(...ring.map(radOf))), (1.2 * ring.reduce((sum, g) => sum + 2 * radOf(g), 0)) / (2 * Math.PI)) : 0;
    // ringK: 자리 잡은 뒤 묶음끼리 영역이 겹치면 둘레 원을 35%씩 넓힌다(아래 tick, 최대 4배)
    // ringDone: 한 번 겹침 없이 자리 잡으면 이 배치에서는 다시 넓히지 않는다. 예전엔 화면 맞춤(autoFit)일 때만 재서, 확대한 사이 멈췄던 넓히기가 「맞춤」 누를 때마다 한 칸씩(1.35배) 이어져 지도가 작아졌다
    let ringK = 1, ringDone = false;
    const anchor = (p: Point, axis: "x" | "y") => { const g = p.group === undefined ? -1 : ring.indexOf(p.group); if (g < 0 || !anchorR) return 0; const a = (2 * Math.PI * g) / ring.length - Math.PI / 2; return anchorR * ringK * (axis === "x" ? Math.cos(a) : Math.sin(a)); };
    // d3 는 선을 준비할 때 이름을 점으로 바꿔 넘긴다(그래서 idOf)
    const linkStrength = (l: SimLink) => { const idOf = (x: unknown) => (typeof x === "string" ? x : (x as Point).id); const a = byId.get(idOf(l.source)), b = byId.get(idOf(l.target)); const base = 1 / Math.max(1, Math.min(degrees.get(idOf(l.source))?.size ?? 1, degrees.get(idOf(l.target))?.size ?? 1)); return a?.group !== undefined && b?.group !== undefined && a.group !== b.group ? base * 0.15 : base; };
    // 묶음 당김은 큰 묶음일수록 약하게(묶음 크기 4개 기준 0.3, 20개면 약 0.13) → 큰 묶음이 한 점에 짓눌려 구가 겹치지 않게 넓게 퍼진다
    const pull = (p: Point) => (anchorR && p.group !== undefined ? clamp(0.3 / Math.sqrt((groupSize.get(p.group) ?? 1) / 4), 0.05, 0.3) : 0.1);
    // 겹침 막기: 큰 구일수록 넓게(반지름 30px 구 = 150), 세게(강도 1) 여러 번(3회)
    const collideR = (p: Point) => (sphere ? 150 * Math.max(1, (p.r ?? 30) / 30) : 80);
    const regroup = !!previous && points.some((p) => previous.get(p.id)?.group !== p.group);
    const simulation = forceSimulation<Point>(points).force("x", forceX<Point>((p) => anchor(p, "x")).strength(pull)).force("y", forceY<Point>((p) => anchor(p, "y")).strength(pull)).force("link", forceLink<Point, SimLink>(links).id((p) => p.id).distance(sphere ? 420 : 340).strength(linkStrength)).force("charge", forceManyBody<Point>().strength(sphere ? -3200 : -1800).distanceMin(30)).force("collide", forceCollide<Point>(collideR).strength(sphere ? 1 : 0.5).iterations(sphere ? 3 : 1)).alpha(regroup ? 0.9 : previous ? 0.3 : 1).alphaMin(0.001).alphaDecay(1 - Math.pow(0.001, 1 / 300)).alphaTarget(0).velocityDecay(0.4).stop();
    // 화면 기준 겹침 막기(낱말 지도): 구 크기는 화면 픽셀로 고정이라 세계 좌표 충돌만으로는 확대 배율·3D 원근에 따라 겹친다.
    // 지금 맞춤 배율로 화면에서 두 구가 반지름 합 + 4px 보다 가까우면 세계 좌표에서 밀어낸다(3D 는 처음 보는 방향의 원근 f 까지 넣어서)
    // ponytail: separateScreen 은 아래에 선언되지만 힘은 tick 때(선언 뒤) 불리므로 괜찮다
    let warming = false; // 미리 돌리는 동안(창 크기·배율이 아직 맞춰지기 전)에는 화면 기준 밀기를 끈다
    // flatW: 2D 평면에서 구 1화면픽셀 = 세계 좌표 몇(0 = 3D)
    let flatW = 0;
    if (sphere) simulation.force("screen", (alpha: number) => { if (warming || focusRef.current) return; if (flatW) sepFlat(1, 0.5); else if (view.current.target && autoFit.current && alpha <= 0.2) separateScreen(view.current.target, 1, 0.4, 4); });
    sim.current = simulation;
    // 3D 낱말 지도 첫 배치: 화면에서 실제로 겹친 구를 프레임을 그리기 직전에 몇 번 더 밀어낸다.
    // 시뮬레이션 힘(충돌·묶음 당김)만으로는 30구가 45쌍 겹친 채 6~8초 걸리므로, 첫 2.5초는 여러 번·세게,
    // 그 뒤에도 시뮬레이션이 도는 동안 약하게 돌려 「겹침 0쌍」을 유지한다. 2D(dimension 2)에는 쓰지 않는다.
    // 2D 평면: 구 크기는 세계 좌표로 고정(flatW)이라 겹침을 세계 좌표에서 끝까지 풀 수 있다(지도 테두리 제한 없음 — 넓어지면 화면 맞춤이 같이 작아진다)
    const sepFlat = (passes: number, strength: number) => {
      if (!flatW) return false;
      const pk = winK(sizeRef.current.width, sizeRef.current.height) * ballRef.current;
      const list = points.filter((p) => !p.ghost).map((p) => ({ p, r: shownR(p, radiusPx(p) * pk, winK(sizeRef.current.width, sizeRef.current.height)) * flatW }));
      let moved = false;
      for (let pass = 0; pass < passes; pass++) {
        let passMoved = false;
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
          const a = list[i], b = list[j], dx = b.p.x - a.p.x, dy = b.p.y - a.p.y, d = Math.hypot(dx, dy) || 0.01, need = a.r + b.r + 5 * flatW;
          if (d >= need) continue;
          const af = a.p.fx == null, bf = b.p.fx == null;
          if (!af && !bf) continue;
          const push = (need - d) * strength * (af && bf ? 0.5 : 1), ux = dx / d, uy = dy / d;
          if (af) { a.p.x -= ux * push; a.p.y -= uy * push; }
          if (bf) { b.p.x += ux * push; b.p.y += uy * push; }
          moved = passMoved = true;
        }
        if (!passMoved) break;
      }
      return moved;
    };
    let warmup = false; // 미리 돌리는 동안만 겹침을 여러 번·세게 푼다
    let tween: { f: number; from: Map<string, { x: number; y: number }>; to: Map<string, { x: number; y: number }> } | null = null; // 다시 배치될 때 옛 자리 → 새 자리로 부드럽게
    const separateScreen = (s: number, passes: number, strength: number, margin: number) => {
      const proj = projection.current, ext = view.current.ext || 1, cam = ext * CAMERA; const sx = stretchX.current;
      const pk = winK(sizeRef.current.width, sizeRef.current.height) * ballRef.current;
      const list = points.filter((p) => !p.ghost).map((p) => { const f = cam / (cam - zOf(p) * ext * DEPTH * proj); return { p, f, r: shownR(p, radiusPx(p) * clamp(f, 0.7, 1.4) * pk, winK(sizeRef.current.width, sizeRef.current.height)) * zoomBoost(s) }; });
      // 밀어내도 지금 낱말 무리의 테두리(세계 좌표) 밖으로는 못 나간다. 화면 맞춤이 켜져 있으면 테두리가 커질수록 배율이 같은 비율로 작아져
      // 화면 거리는 그대로라 다시 겹치고 또 밀어 → 무리가 끝없이 커지고 지도는 「맞춤」 누를 때마다 작아졌다(배율 하한 1/128 까지)
      let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
      for (const { p } of list) { bx0 = Math.min(bx0, p.x); bx1 = Math.max(bx1, p.x); by0 = Math.min(by0, p.y); by1 = Math.max(by1, p.y); }
      const keep = (p: Point) => { p.x = clamp(p.x, bx0, bx1); p.y = clamp(p.y, by0, by1); };
      let moved = false;
      for (let pass = 0; pass < passes; pass++) {
        let passMoved = false;
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
          const a = list[i], b = list[j];
          const dx = (b.p.x * b.f - a.p.x * a.f) * s * sx, dy = (b.p.y * b.f - a.p.y * a.f) * s, d = Math.hypot(dx, dy) || 0.01, need = a.r + b.r + margin;
          if (d >= need) continue;
          const push = ((need - d) / 2 / s) * strength, ux = dx / d, uy = dy / d;
          if (a.p.fx == null) { a.p.x -= (ux * push) / (a.f * sx); a.p.y -= (uy * push) / a.f; keep(a.p); moved = passMoved = true; }
          if (b.p.fx == null) { b.p.x += (ux * push) / (b.f * sx); b.p.y += (uy * push) / b.f; keep(b.p); moved = passMoved = true; }
        }
        if (!passMoved) break; // 더 밀 것이 없으면 그만(풀린 상태 유지)
      }
      return moved;
    };
    // 묶음 영역끼리 겹치면 둘레 원을 넓혀 시뮬레이션을 다시 깨운다. 겹쳐서 다시 깨웠으면 true
    const ringStep = (m: NonNullable<typeof model.current>) => {
      if (anchorR && !ringDone && simulation.alpha() < 0.08 && ringK < 4) {
        const geo = groupIds.map((g) => { const ms = m.points.filter((p) => p.group === g && !p.ghost && !(p.fx != null)); const cx = ms.reduce((t, p) => t + p.x, 0) / (ms.length || 1), cy = ms.reduce((t, p) => t + p.y, 0) / (ms.length || 1); return { cx, cy, r: Math.max(0, ...ms.map((p) => Math.hypot(p.x - cx, p.y - cy))) + 150 }; });
        let clash = false;
        for (let i = 0; i < geo.length && !clash; i++) for (let j = i + 1; j < geo.length; j++) if (Math.hypot(geo[i].cx - geo[j].cx, geo[i].cy - geo[j].cy) < geo[i].r + geo[j].r) { clash = true; break; }
        if (!clash) ringDone = true;
        else { ringK *= 1.35; simulation.force("x", forceX<Point>((p) => anchor(p, "x")).strength(pull)).force("y", forceY<Point>((p) => anchor(p, "y")).strength(pull)); simulation.alpha(0.3); return true; }
      }
      return false;
    };
    let raf = 0;
    const step = () => {
      const m = model.current;
      if (!m) return;
      if (!reduced.current && simulation.alpha() > simulation.alphaMin()) simulation.tick();
      if (tween) { // 0.4초(24프레임) 동안 옛 자리에서 새 자리로
        const t = ++tween.f / 24, k = t >= 1 ? 1 : 1 - Math.pow(1 - t, 3);
        for (const p of m.points) { const a = tween.from.get(p.id), b = tween.to.get(p.id); if (a && b && p.fx == null) { p.x = a.x + (b.x - a.x) * k; p.y = a.y + (b.y - a.y) * k; } }
        if (t >= 1) tween = null;
      }
      const v = view.current;
      // 돌린 각도만큼 위치만 돌린다(글자·구의 빛 방향은 그대로). 그릴 때는 이 돌린 좌표만 쓴다
      // 방향키로 옮긴 거리를 0.1초쯤에 걸쳐 따라간다
      if (v.px || v.py) { const dx = Math.abs(v.px) < 0.5 || reduced.current ? v.px : v.px * 0.4, dy = Math.abs(v.py) < 0.5 || reduced.current ? v.py : v.py * 0.4; v.x += dx; v.y += dy; v.px -= dx; v.py -= dy; }
      // 놓은 뒤 살짝 더 돌다 멈춘다(0.3초 안)
      if (sphere && !gesture.current && Math.abs(v.spin) > 1e-4) { v.angle += v.spin; v.spin = reduced.current ? 0 : v.spin * 0.75; }
      if (sphere && !gesture.current && Math.abs(v.tspin) > 1e-4) { v.tilt += v.tspin; v.tspin = reduced.current ? 0 : v.tspin * 0.75; }
      // 3D: 낱말마다 깊이 z 를 주고 세로축(angle)·가로축(tilt)으로 돌린 뒤 원근으로 화면에 옮긴다. 그릴 때는 이 좌표만 쓴다(글자·구의 빛은 안 돈다)
      const webOn = !!focusRef.current && !focusRef.current.restoring; // 거미줄 배치 중엔 평면(원근 없음)
      projection.current += ((dimensionRef.current === 3 && !webOn ? 1 : 0) - projection.current) * (reduced.current ? 1 : 0.24);
      const ext = v.ext = Math.max(1, ...m.points.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))));
      const ca = Math.cos(v.angle * projection.current), sa = Math.sin(v.angle * projection.current), ct = Math.cos(v.tilt * projection.current), st = Math.sin(v.tilt * projection.current), cam = ext * CAMERA;
      { const { width: sw, height: sh } = sizeRef.current, ins = insetRef.current ?? { bottom: 0, right: 0 }; const aw = sw - ins.right, ah = sh - (44 + (ins.top ?? 0)) - (ins.bottom + 26); stretchX.current = sphere ? 1 + (clamp(aw / Math.max(60, ah), 1, 2.4) - 1) * projection.current : 1; }
      const sx = stretchX.current;
      const turn = () => !sphere ? m.points.map((p) => ({ ...p })) : m.points.map((p) => {
        const z = zOf(p) * ext * DEPTH * projection.current;
        const x1 = p.x * ca + z * sa, z1 = -p.x * sa + z * ca;
        const y2 = p.y * ct - z1 * st, z2 = p.y * st + z1 * ct;
        const f = cam / (cam - z2);
        return { ...p, x: x1 * f * sx, y: y2 * f, f, k: clamp(f, 0.7, 1.4), depth: projection.current < 0.01 ? undefined : clamp((z2 / (ext * DEPTH) + 1) / 2, 0, 1) };
      }).sort((a, b) => (a.depth ?? 0) - (b.depth ?? 0)); // 뒤에 있는 구부터 그린다
      let turned: Point[] = turn();
      if (autoFit.current && m.points.some((p) => !p.ghost)) {
        const { width, height } = sizeRef.current, inset = insetRef.current ?? { bottom: 0, right: 0 };
        const top = 44 + (inset.top ?? 0), bottom = inset.bottom + 8 + 18, right = inset.right;
        const areaW = width - right, areaH = height - top - bottom, ox = -right / 2, oy = (top - bottom) / 2;
        const winf = sphere ? winK(width, height) : 1;
        const bounds = (s: number) => {
          let L = Infinity, R = -Infinity, T = Infinity, B = -Infinity;
          for (const p of turned) if (!p.ghost) {
            const r = shownR(p, radiusPx(p) * (p.k ?? 1) * ballRef.current * winf, winK(width, height)) * (flatW ? flatW * s : zoomBoost(s));
            L = Math.min(L, p.x * s - r); R = Math.max(R, p.x * s + r);
            T = Math.min(T, p.y * s - r); B = Math.max(B, p.y * s + r);
          }
          return { L, R, T, B };
        };
        let lo = MIN_SCALE, hi = 3;
        for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2, { L, R, T, B } = bounds(mid); if (R - L <= areaW - 24 && B - T <= areaH - 24) lo = mid; else hi = mid; }
        const { L, R, T, B } = bounds(lo);
        v.scale = v.target = lo; v.x = ox - (L + R) / 2; v.y = oy - (T + B) / 2;
      }
      // 묶음 영역끼리 겹치면(중심 거리 < 두 묶음 반지름 합) 둘레 원을 넓혀 다시 민다 — 큰 묶음이 작은 묶음을 감싸지 않게
      // (화면 겹침 풀기보다 먼저 — 둘레 원을 넓히며 시뮬레이션을 다시 깨워도 같은 프레임에서 겹침을 풀기 위해)
      if (sphere && dimensionRef.current === 2) { if (!flatW) flatW = zoomBoost(v.scale) / v.scale; } else flatW = 0;
      ringStep(m);
      // 3D 낱말 지도: 화면 맞춤 배율로 실제 겹친 쌍을 그리기 전에 밀어낸다.
      // 힘들이 구를 다시 밀어 넣으므로 2.5초에서 끊지 않고, 시뮬레이션이 도는 동안(alpha > alphaMin)은 계속 여러 번·세게 민다.
      // (autoFit 은 학생이 끌거나 확대하면 꺼지므로 그때의 동작은 그대로다)
      if (tween || focusRef.current) { /* 옮겨 가는 동안은 밀지 않는다 */ }
      else if (flatW) { if (sepFlat(10, 0.9)) turned = turn(); }
      else if (sphere && autoFit.current && m.points.length) {
        const strong = warmup || simulation.alpha() > simulation.alphaMin();
        if (separateScreen(v.scale, strong ? 10 : 1, strong ? 0.9 : 0.4, strong ? 8 : 4)) turned = turn();
      }
      // 선택한 점들을 거미줄 자리로 옮기고, 해제하면 원래 자리로 되돌린다.
      const fo = focusRef.current;
      if (fo) {
        const k = reduced.current ? 1 : 0.2;
        for (const p of m.points) {
          if (gesture.current?.id === p.id && gesture.current.moved) continue;
          const q = fo.restoring ? (fo.set.has(p.id) || fo.to?.has(p.id) ? fo.pos.get(p.id) : undefined) : fo.to?.get(p.id);
          if (q) { p.x += (q.x - p.x) * k; p.y += (q.y - p.y) * k; p.fx = p.x; p.fy = p.y; p.vx = 0; p.vy = 0; }
        }
        if (fo.frames > 0) {
          fo.frames--;
          const goal = fo.restoring ? fo.prev : fo.goal;
          if (goal) { v.x += (goal.x - v.x) * k; v.y += (goal.y - v.y) * k; v.scale += (goal.scale - v.scale) * k; v.angle += (goal.angle - v.angle) * k; v.tilt += (goal.tilt - v.tilt) * k; v.target = v.scale; v.anchorX = 0; v.anchorY = 0; v.spin = 0; v.tspin = 0; }
        } else if (fo.restoring) {
          Object.assign(v, { x: fo.prev.x, y: fo.prev.y, scale: fo.prev.scale, target: fo.prev.scale, angle: fo.prev.angle, tilt: fo.prev.tilt });
          for (const p of m.points) { const q = fo.pos.get(p.id); if (q && (fo.set.has(p.id) || fo.to?.has(p.id))) { p.x = q.x; p.y = q.y; } const at = pinsRef.current?.get(p.id); p.fx = at && !at.loose ? at.x : null; p.fy = at && !at.loose ? at.y : null; }
          autoFit.current = fo.prev.autoFit; focusRef.current = null;
        }
        turned = turn();
      }
      // 검색: 찾은 구를 이번 프레임의 화면 좌표(3D 돌림·움직임 반영)로 쫓아 가운데로 옮기고 확대, Esc 면 검색 전 보기로
      const sk = seekRef.current;
      if (sk && sk.frames > 0 && !focusRef.current) {
        const ins = insetRef.current ?? { bottom: 0, right: 0 };
        const top = 44 + (ins.top ?? 0), bottom = ins.bottom + 8, tp = sk.back ? undefined : turned.find((p) => p.id === sk.id);
        const goal = sk.back ? sk.prev : tp ? { x: -ins.right / 2 - tp.x * sk.scale, y: (top - bottom) / 2 - tp.y * sk.scale, scale: sk.scale } : null;
        const k = reduced.current || sk.frames === 1 ? 1 : 0.2;
        if (goal) { v.x += (goal.x - v.x) * k; v.y += (goal.y - v.y) * k; v.scale += (goal.scale - v.scale) * k; v.target = v.scale; v.anchorX = 0; v.anchorY = 0; v.spin = 0; v.tspin = 0; v.px = 0; v.py = 0; }
        if (--sk.frames <= 0 && sk.back) { autoFit.current = sk.prev.autoFit; seekRef.current = null; }
      }
      const next = reduced.current ? v.target : v.scale * 0.85 + v.target * 0.15;
      const ratio = next / v.scale;
      v.x = v.anchorX - (v.anchorX - v.x) * ratio; v.y = v.anchorY - (v.anchorY - v.y) * ratio; v.scale = next;
      const highlighted = active.current;
      const adjacent = new Set(highlighted ? [highlighted] : []);
      data.links.forEach((l) => { if (l.source === highlighted) adjacent.add(l.target); if (l.target === highlighted) adjacent.add(l.source); });
      for (const p of m.points) { const target = !highlighted || adjacent.has(p.id) ? 1 : 0.2; const old = m.opacity.get(p.id) ?? 1; m.opacity.set(p.id, reduced.current ? target : old * 0.9 + target * 0.1); const labelTarget = p.id === highlighted ? 15 : 0; m.label.set(p.id, reduced.current ? labelTarget : (m.label.get(p.id) ?? 0) * 0.9 + labelTarget * 0.1); }
      data.links.forEach((l, i) => { const target = !highlighted || l.source === highlighted || l.target === highlighted ? 1 : 0.2; m.links[i] = reduced.current ? target : m.links[i] * 0.9 + target * 0.1; });
      const copiedPoints = turned;
      setSnapshot({ model: { points: copiedPoints, byId: new Map(copiedPoints.map((p) => [p.id, p])), opacity: new Map(m.opacity), links: [...m.links], label: new Map(m.label) }, view: { x: v.x, y: v.y, scale: v.scale, angle: v.angle, tilt: v.tilt, bk: flatW && !focusRef.current ? flatW * v.scale : undefined } });
    };
    const tick = () => { step(); raf = requestAnimationFrame(tick); };
    // 화면에 그리기 전에 배치를 미리 끝까지 돌려 자리 잡은 상태로 보여 준다(예전엔 흩어진 점이 5초쯤 요동치고, 자료가 바뀔 때마다 다시 요동쳤다).
    // 묶음 둘레 원 넓히기·겹침 풀기도 미리 끝낸다. 앞 자리가 있으면(다시 배치) 옛 자리에서 새 자리로 0.4초에 걸쳐 부드럽게 옮긴다.
    const before = previous ? new Map(points.map((p) => [p.id, { x: p.x, y: p.y }])) : null;
    warming = true;
    for (let round = 0; round < 8; round++) { if (round) simulation.alpha(0.3); simulation.tick(300); if (!ringStep(model.current!)) break; }
    warming = false;
    if (!reduced.current) { warmup = true; step(); if (flatW) sepFlat(120, 0.9); else for (let i = 0; i < 8; i++) { simulation.alpha(0.2); for (let k = 0; k < 4; k++) step(); } simulation.alpha(0); for (let i = 0; i < 6; i++) step(); warmup = false; } // 3D: 화면 겹침 풀기와 시뮬레이션을 번갈아(서로 밀어 줘야 더 잘 풀린다)
    if (before && !reduced.current) {
      const to = new Map(points.map((p) => [p.id, { x: p.x, y: p.y }])), from = new Map<string, { x: number; y: number }>();
      for (const p of points) { const o = before.get(p.id); if (o) { from.set(p.id, o); if (p.fx == null) { p.x = o.x; p.y = o.y; } } }
      tween = { f: 0, from, to };
    }
    simulation.alphaDecay(1 - Math.pow(0.001, 1 / 150));
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); simulation.stop(); sim.current = null; };
  }, [data, sphere, resetKey]);

  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      autoFit.current = false;
      const v = view.current, rect = element.getBoundingClientRect();
      const delta = event.deltaY * (event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 800 : 1);
      v.anchorX = event.clientX - rect.left - rect.width / 2;
      v.anchorY = event.clientY - rect.top - rect.height / 2;
      v.target = clamp(v.target * Math.pow(1.5, -delta / 120), MIN_SCALE, 8);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  // 낱말 지도: 지도 칸([data-graph-keys])에 초점이 있을 때 ←→ = 40px씩 좌우 평행 이동(⇧ = 120px), ↑ = 확대·↓ = 축소(마우스가 지도 위면 그 자리 중심, 밖이면 가운데. 1.4배, ⇧ = 두 번 치). 입력칸에서는 먹지 않는다
  useEffect(() => {
    const host = sphere ? svg.current?.closest<HTMLElement>("[data-graph-keys]") : null;
    if (!host) return;
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: 1, ArrowDown: -1 };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement, d = steps[e.key];
      if (!d || e.metaKey || e.ctrlKey || e.altKey || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable) return;
      e.preventDefault(); // 페이지가 같이 스크롤되지 않게
      autoFit.current = false;
      const vv = view.current;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") { vv.px += d * (e.shiftKey ? 120 : 40); return; }
      const el = svg.current, rect = el?.getBoundingClientRect();
      const p = pointer.current;
      if (el && rect && p.clientX >= rect.left && p.clientX <= rect.right && p.clientY >= rect.top && p.clientY <= rect.bottom) { vv.anchorX = p.clientX - rect.left - rect.width / 2; vv.anchorY = p.clientY - rect.top - rect.height / 2; }
      else { vv.anchorX = 0; vv.anchorY = 0; }
      vv.target = clamp(vv.target * Math.pow(1.4, d * (e.shiftKey ? 2 : 1)), MIN_SCALE, 8);
    };
    const onPointerMove = (e: PointerEvent) => { pointer.current.clientX = e.clientX; pointer.current.clientY = e.clientY; };
    window.addEventListener("pointermove", onPointerMove, true);
    host.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("pointermove", onPointerMove, true); host.removeEventListener("keydown", onKey); };
  }, [sphere]);

  const m = snapshot.model, v = snapshot.view;
  const boost = v.bk ?? zoomBoost(v.scale); // 2D 평면: 구는 세계 좌표 크기로 고정(확대·축소에 비례) — 많아도 서로 안 겹치게 지도가 넓어진다
  const nodeScale = boost / v.scale; // 화면 픽셀 → 세계 좌표
  const pos = (event: React.PointerEvent) => { const rect = event.currentTarget.getBoundingClientRect(); return { x: (event.clientX - rect.left - rect.width / 2 - v.x) / v.scale, y: (event.clientY - rect.top - rect.height / 2 - v.y) / v.scale }; };
  /** 구를 끌 때: 화면에서 가리킨 자리 → 돌리기 전 x,y (그 구의 깊이는 그대로 둔다) */
  const unproject = (at: { x: number; y: number }, id: string) => {
    const cur = model.current?.byId.get(id), f = m?.byId.get(id)?.f;
    if (!sphere || dimension === 2 || !cur || !f) return at;
    const vv = view.current, ca = Math.cos(vv.angle), sa = Math.sin(vv.angle), z = zOf(cur) * vv.ext * DEPTH;
    // ponytail: 옆에서 볼 때(cos ≈ 0)는 가로 끌기가 깊이 방향이라 x 를 못 정한다 → 그때는 x 그대로
    const x = Math.abs(ca) > 0.2 ? (at.x / (f * stretchX.current) - z * sa) / ca : cur.x;
    // 위아래로 거의 옆면일 때(cos ≈ 0)는 세로 끌기가 깊이 방향이라 y 를 못 정한다 → 그때는 y 그대로
    return { x, y: Math.abs(Math.cos(vv.tilt)) > 0.2 ? (at.y / f + (-x * sa + z * ca) * Math.sin(vv.tilt)) / Math.cos(vv.tilt) : cur.y };
  };
  const fade = (id: string) => (focusView && !focusView.set.has(id) ? 0.1 : faded?.has(id) ? 0.15 : m?.byId.get(id)?.dashed ? 0.25 : 1);
  const dim = (p: Point) => (m?.opacity.get(p.id) ?? 1) * fade(p.id) * (p.depth === undefined ? 1 : 0.4 + 0.6 * p.depth); // 뒤로 간 구는 흐리게
  const emphasized = hover ?? seek ?? selected;
  const labelFont = (p: Point) => LABEL_PX + (p.type === "q" ? 1 : 0);
  const labelLines = (p: Point) => {
    // 줄 폭 300px(명세): 띄어쓰기 단위로 줄을 나누고, 너무 긴 낱말만 글자 단위로 자른다.
    const max = Math.max(4, Math.floor(LABEL_W / labelFont(p))), lines: string[] = [];
    for (const word of p.text.split(/\s+/).filter(Boolean)) {
      const last = lines.length - 1;
      if (last >= 0 && lines[last].length + 1 + word.length <= max) lines[last] += ` ${word}`;
      else lines.push(...(word.match(new RegExp(`.{1,${max}}`, "gu")) ?? []));
    }
    return lines;
  };
  // 기본 라벨은 앞 14자 한 줄. 다른 라벨이나 점과 겹치면 숨긴다.
  // 우선순위: 질문 점 > 묶음마다 연결이 가장 많은 대표 점 > 나머지(연결 많은 순). 마우스를 올리거나 누른 점은 아래 말풍선에 전체 문장.
  const shortLabel = (p: Point) => (p.text.length > 14 ? `${p.text.slice(0, 14)}…` : p.text);
  const shownLabels = new Set<string>();
  if (m) {
    const rep = new Map<number, Point>();
    for (const p of m.points) if (p.type === "s" && (!rep.has(p.cluster ?? 0) || p.degree > rep.get(p.cluster ?? 0)!.degree)) rep.set(p.cluster ?? 0, p);
    const reps = new Set([...rep.values()].map((p) => p.id));
    const rank = (p: Point) => (p.type === "q" ? 0 : reps.has(p.id) ? 1 : 2);
    const order = [...m.points].sort((a, b) => rank(a) - rank(b) || b.degree - a.degree);
    const circles = m.points.map((p) => ({ id: p.id, x: p.x * v.scale, y: p.y * v.scale, r: rpx(p) * boost + 2 }));
    const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
    for (const p of order) {
      if (p.id === emphasized) continue;
      const font = labelFont(p) * boost, text = shortLabel(p);
      const w = text.length * font + 6, h = font * 1.25;
      const cx = p.x * v.scale, top = sphere ? p.y * v.scale - h / 2 : p.y * v.scale + (rpx(p) + 5) * boost;
      const box = { x0: cx - w / 2, x1: cx + w / 2, y0: top, y1: top + h };
      const hitsLabel = placed.some((o) => box.x0 < o.x1 && o.x0 < box.x1 && box.y0 < o.y1 && o.y0 < box.y1);
      const hitsPoint = circles.some((c) => c.id !== p.id && c.x + c.r > box.x0 && c.x - c.r < box.x1 && c.y + c.r > box.y0 && c.y - c.r < box.y1);
      if (!hitsLabel && !hitsPoint) { placed.push(box); shownLabels.add(p.id); }
    }
  }
  const bubble = emphasized ? m?.byId.get(emphasized) : undefined;
  const visible = (p: Point, margin = 30) => Math.abs(p.x * v.scale + v.x) < size.width / 2 + margin && Math.abs(p.y * v.scale + v.y) < size.height / 2 + margin;
  const zoomBy = (f: number) => { autoFit.current = false; const vv = view.current; vv.anchorX = 0; vv.anchorY = 0; vv.target = clamp(vv.target * f, MIN_SCALE, 8); };
  const unfocus = () => { const f = focusRef.current; if (!f || f.restoring) return; focusRef.current = { ...f, restoring: true, frames: 42 }; setFocusView(null); };
  /** 「선택 노드 확대」 켜짐(Ctrl·⌘ 없이): 구 누르기 = 그 구로 확대, 가운데 구 다시 누르기 = 앞 보기로. 꺼짐: 원래대로 고르기 */
  const click = (p: Point, mod = false) => {
    if (!focusMode || mod) return select(p); // Ctrl·⌘ + 누르기 = 여러 낱말 함께 보기(확대와 따로)
    const f = focusRef.current, vv = view.current;
    if (f && !f.restoring && f.id === p.id) return unfocus();
    select(p); // 12/17 사장님: 확대하면 그 낱말이 든 관련 기사·문장 창도 바로 연다
    const adj = new Map<string, string[]>();
    for (const l of data.links) { adj.set(l.source, [...(adj.get(l.source) ?? []), l.target]); adj.set(l.target, [...(adj.get(l.target) ?? []), l.source]); }
    const { width, height } = sizeRef.current, inset = insetRef.current ?? { bottom: 0, right: 0 };
    const top = 44 + (inset.top ?? 0), bottom = inset.bottom + 8, right = inset.right;
    const web = webLayout(p.id, adj, width - right, height - top - bottom), set = new Set(web.keys());
    const cur = model.current?.byId.get(p.id); if (!cur || !model.current) return;
    const to = new Map([...web].map(([id, q]) => [id, { x: cur.x + q.x, y: cur.y + q.y }]));
    const goal = { x: -right / 2 - cur.x, y: (top - bottom) / 2 - cur.y, scale: 1, angle: vv.angle, tilt: vv.tilt };
    const pos = f?.pos ?? new Map(model.current.points.map((q) => [q.id, { x: q.x, y: q.y }]));
    for (const q of model.current.points) { q.fx = q.x; q.fy = q.y; }
    focusRef.current = { id: p.id, set, prev: f?.prev ?? { x: vv.x, y: vv.y, scale: vv.scale, angle: vv.angle, tilt: vv.tilt, autoFit: autoFit.current }, pos, frames: 42, goal, to };
    autoFit.current = false;
    setFocusView({ id: p.id, set, web, data, resetKey });
    track("analyze2.wordmap_focus", { term: p.id, size: set.size }, { stage: "analyze" });
  };
  useEffect(() => { if (!focusMode) unfocus(); }, [focusMode]);
  useEffect(() => {
    const s = seekRef.current, vv = view.current, f = focusRef.current;
    if (seek) {
      const prev = s?.prev ?? (f ? { x: f.prev.x, y: f.prev.y, scale: f.prev.scale, autoFit: f.prev.autoFit } : { x: vv.x, y: vv.y, scale: vv.scale, autoFit: autoFit.current });
      if (f) unfocus();
      autoFit.current = false;
      seekRef.current = { id: seek, frames: 42, scale: Math.max(prev.scale, 1), prev };
    } else if (s && !s.back) seekRef.current = { ...s, back: true, frames: 30 };
  }, [seek]);
  // 12/14 사장님 「고른 낱말 배지를 클릭하면 맞춤상태로 화살표로 보여지도록」: 「문장 만드는 중」 배지가 보내는 wordmap:locate 를 듣고 맞춤으로 돌린 뒤 그 구를 화살표로 가리킨다(3.5초)
  const [locate, setLocate] = useState<{ id: string; at: number } | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const id = (e as CustomEvent<{ id?: string }>).detail?.id;
      if (!id || !model.current?.byId.has(id)) return;
      focusRef.current = null; setFocusView(null); autoFit.current = true;
      Object.assign(view.current, { angle: 0, tilt: 0, spin: 0, tspin: 0 });
      setLocate({ id, at: Date.now() });
    };
    window.addEventListener("wordmap:locate", on);
    return () => window.removeEventListener("wordmap:locate", on);
  }, []);
  useEffect(() => { if (!locate) return; const t = window.setTimeout(() => setLocate(null), 3500); return () => window.clearTimeout(t); }, [locate]);
  const fitAll = () => { focusRef.current = null; setFocusView(null); autoFit.current = true; view.current.angle = 0; view.current.tilt = 0; view.current.spin = 0; view.current.tspin = 0; };
  const zoomBtn = "flex h-10 min-w-10 cursor-pointer items-center justify-center rounded-full bg-[#343440] px-2 font-semibold text-white shadow-lg hover:bg-[#454552] focus-visible:outline-2 focus-visible:outline-orange-300";
  return <>
  <div className="absolute bottom-3 right-3 z-10 flex flex-col gap-1.5" role="group" aria-label={`${label} 확대·축소`}>
    <button type="button" className={clsx(zoomBtn, "text-[20px]")} onClick={() => zoomBy(1.4)} aria-label="확대" title="확대">+</button>
    <button type="button" className={clsx(zoomBtn, "text-[20px]")} onClick={() => zoomBy(1 / 1.4)} aria-label="축소" title="축소">−</button>
    <button type="button" className={clsx(zoomBtn, "text-[12px]")} onClick={fitAll} aria-label="전체 맞춤" title="전체가 보이게 맞추기">맞춤</button>
    {onReset ? <button type="button" data-testid="graph-reset" className={clsx(zoomBtn, "text-[12px]")} onClick={onReset} aria-label="처음으로" title="⟲ 처음으로 (0) — 옮긴 자리·확대·회전을 처음 배치로 (숨긴 낱말은 그대로)">⟲처음</button> : null}
  </div>
  <svg ref={svg} className={clsx("h-full min-h-[300px] w-full touch-none", turning && "cursor-grabbing")} data-angle={Math.round(v.angle * 1800 / Math.PI) / 10} data-tilt={Math.round(v.tilt * 1800 / Math.PI) / 10} aria-label={label} onContextMenu={(e) => e.preventDefault()} onPointerEnter={(e) => { pointer.current = { clientX: e.clientX, clientY: e.clientY, inside: true }; }} onPointerLeave={() => { pointer.current.inside = false; }} onPointerDown={(e) => { pointer.current = { clientX: e.clientX, clientY: e.clientY, inside: true }; if (e.target !== e.currentTarget || (e.button !== 0 && e.button !== 2)) return; view.current.spin = 0; view.current.tspin = 0; gesture.current = { id: null, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false, right: e.button === 2 }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => {
    pointer.current = { clientX: e.clientX, clientY: e.clientY, inside: true };
    const g = gesture.current; if (!g) return;
    if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > DRAG_PX) g.moved = true;
    // 오른쪽 버튼 끌기 = 2D·3D 모두 평행 이동(구 위에서 시작해도)
    if (g.right) { if (g.moved) { autoFit.current = false; view.current.x += e.clientX - g.lastX; view.current.y += e.clientY - g.lastY; if (!turning) setTurning(true); } g.lastX = e.clientX; g.lastY = e.clientY; return; }
    if (g.id && g.moved && nodeDrag) { autoFit.current = false; /* 옮기는 동안 화면 맞춤이 따라 움직이면 놓은 자리가 화면에서 밀린다 */ const p = model.current?.byId.get(g.id), point = unproject(pos(e), g.id); if (p) { p.fx = point.x; p.fy = point.y; if (!reduced.current) sim.current?.alphaTarget(0.3).alpha(Math.max(sim.current.alpha(), 0.3)); else { p.x = point.x; p.y = point.y; } } }
    else if ((!g.id || !nodeDrag) && g.moved) {
      autoFit.current = false;
      // 낱말 지도: 그냥 끌기 = 돌리기, ⇧ 누르고 끌기 = 옮기기. 생각 지도는 예전처럼 옮기기
      if (sphere && dimension === 3 && !e.shiftKey) {
        const vv = view.current, step = ROTATE_DIR * (e.clientX - g.lastX) / ROTATE_PX_PER_DEG * Math.PI / 180;
        vv.angle += step; vv.spin = clamp(step, -0.03, 0.03); g.t = performance.now();
        // 세로 끌기 = 위아래로 굴리기. 가로와 같은 감도로 끝까지 돈다(글자는 위치만 돌고 늘 바로 서 있다)
        const tstep = -(e.clientY - g.lastY) / ROTATE_PX_PER_DEG * Math.PI / 180;
        vv.tilt += tstep; vv.tspin = clamp(tstep, -0.03, 0.03);
        if (!turning) setTurning(true);
      }
      else { view.current.x += e.clientX - g.lastX; view.current.y += e.clientY - g.lastY; }
    }
    g.lastX = e.clientX; g.lastY = e.clientY;
  }} onPointerUp={(e) => { window.clearTimeout(press.current); const g = gesture.current; if (!g) return; if (g.right) { rightUp.current = e.timeStamp; const p = g.id ? model.current?.byId.get(g.id) : undefined; if (!g.moved && p && onContext) onContext(p, e.clientX, e.clientY); gesture.current = null; setTurning(false); if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); return; } const p = g.id ? model.current?.byId.get(g.id) : undefined; if (p) { if (g.moved && onPin && p.fx != null && p.fy != null) onPin(p.id, { x: p.fx, y: p.fy }, g.from ?? { x: p.x, y: p.y }); else { const at = pinsRef.current?.get(p.id); p.fx = at && !at.loose ? at.x : null; p.fy = at && !at.loose ? at.y : null; } sim.current?.alphaTarget(0); if (!g.moved) click(p, e.ctrlKey || e.metaKey || e.shiftKey); } else if (!g.id && !g.moved) onBackground?.(); if (g.id || e.timeStamp - (g.t ?? 0) > 80) { view.current.spin = 0; view.current.tspin = 0; } /* 멈췄다 놓으면 관성 없음 */ gesture.current = null; setTurning(false); if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }} onPointerCancel={() => { window.clearTimeout(press.current); const p = gesture.current?.id ? model.current?.byId.get(gesture.current.id) : undefined; if (p) { const at = pinsRef.current?.get(p.id); p.fx = at && !at.loose ? at.x : null; p.fy = at && !at.loose ? at.y : null; } sim.current?.alphaTarget(0); gesture.current = null; setTurning(false); }}>
    {sphere ? (
      <defs>
        {/* 왼쪽 위에서 빛을 받는 구: 밝은 점 → 본래 색 → 가장자리 그늘. 어떤 색 위에도 겹쳐 쓴다 */}
        <radialGradient id={lightId} cx="0.34" cy="0.28" r="0.82">
          <stop offset="0" stopColor="#fff" stopOpacity="0.8" />
          <stop offset="0.28" stopColor="#fff" stopOpacity="0.16" />
          <stop offset="0.62" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.55" />
        </radialGradient>
      </defs>
    ) : null}
    <g transform={`translate(${size.width / 2 + v.x} ${size.height / 2 + v.y}) scale(${v.scale})`}>
      {/* 묶음 영역: 묶음 가운데 쪽 낱말들(중심에서 먼 외톨이는 빼고)의 볼록 껍질을 둥글게 부풀려 옅게 칠한다 — 다른 묶음 낱말을 덮지 않게 */}
      {m && [...new Set(m.points.flatMap((p) => p.group === undefined || p.ghost ? [] : [p.group]))].map((group) => {
        const members = m.points.filter((p) => p.group === group && !p.ghost);
        const cx = members.reduce((sum, p) => sum + p.x, 0) / members.length, cy = members.reduce((sum, p) => sum + p.y, 0) / members.length;
        const dist = members.map((p) => Math.hypot(p.x - cx, p.y - cy)), median = [...dist].sort((a, b) => a - b)[Math.floor(dist.length / 2)];
        const isPinned = (p: Point) => !!pins?.get(p.id) && !pins.get(p.id)!.loose;
        const base = members.filter((p, i) => !isPinned(p) && (members.length <= 3 || dist[i] <= median * 1.8 + 1e-6));
        const reach = Math.max(0, ...base.map((p) => Math.hypot(p.x - cx, p.y - cy)));
        // 끌어 고정한 낱말: 묶음 반지름의 1.5배 안이면 영역이 따라가고, 더 멀면 영역에서 빼고 그 구에 묶음 색 고리만(긴 띠가 지도를 가로지르지 않게)
        const far = members.filter((p, i) => isPinned(p) && base.length > 0 && dist[i] > reach * 1.5);
        const core = members.filter((p) => base.includes(p) || (isPinned(p) && !far.includes(p)));
        const hull = convexHull(core);
        const pad = (core.reduce((sum, p) => sum + rpx(p), 0) / core.length) * nodeScale + 8 / v.scale;
        const color = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#0072B2", "#D55E00", "#CC79A7", "#BBBBBB"][group % 8];
        return <g key={group}>{far.map((p) => <circle key={p.id} data-group-ring={group} cx={p.x} cy={p.y} r={rpx(p) * nodeScale + 5 / v.scale} fill="none" stroke={color} strokeWidth={4 / v.scale} opacity={0.85} pointerEvents="none" />)}<path data-group-region={group} d={`M${hull.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" L")}Z`} fill={color} stroke={color} strokeWidth={pad * 2} strokeLinejoin="round" strokeLinecap="round" opacity={0.13} pointerEvents="none" /></g>;
      })}
      {data.links.map((l, i) => { const a = m?.byId.get(l.source), b = m?.byId.get(l.target); if (!a || !b || (!visible(a, 300) && !visible(b, 300))) return null; const highlighted = (hover ?? selected) && (l.source === (hover ?? selected) || l.target === (hover ?? selected)); const inWeb = focusView && focusView.set.has(l.source) && focusView.set.has(l.target), centerLink = inWeb && (l.source === focusView.id || l.target === focusView.id); return <g key={i}><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={inWeb ? (centerLink ? "#D97757" : "rgba(255,210,180,.85)") : highlighted ? "#D97757" : l.dotted ? "rgba(215,225,240,.9)" : "rgba(170,170,180,.5)"} style={{ transition: "stroke 160ms" }} pointerEvents="none" strokeWidth={(inWeb ? (centerLink ? 2.8 : 2) : (highlighted ? 2.5 : l.dotted ? 2.2 : 1.2) + (l.width ?? 0) * 5) / v.scale} strokeDasharray={l.dotted ? `${0.1 / v.scale} ${6 / v.scale}` : l.dashed ? `${7 / v.scale} ${6 / v.scale}` : undefined} strokeLinecap={l.dotted ? "round" : undefined} data-dotted={l.dotted || undefined} data-link={`${l.source}\t${l.target}`} data-dashed={l.dashed || undefined} opacity={focusView ? (inWeb ? 1 : 0.04) : (l.faint ? 0.6 : 1) * (m?.links[i] ?? 1) * Math.min(fade(l.source), fade(l.target)) * (a.depth === undefined ? 1 : 0.35 + 0.65 * ((a.depth + (b.depth ?? 0)) / 2))} />{l.title ? <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={12 / v.scale} pointerEvents="stroke"><title>{l.title}</title></line> : null}</g>; })}
      {m?.points.map((p) => { if (!visible(p, 300)) return null; const radius = rpx(p), emphasis = (hover ?? selected) === p.id; return <g key={p.id} role="button" tabIndex={0} aria-label={`${p.kind ?? (p.type === "q" ? "질문" : "자료 문장")}: ${p.text}`} className="cursor-pointer outline-none" onPointerEnter={() => setHover(p.id)} onPointerLeave={() => { if (gesture.current?.id !== p.id) setHover(null); }} onFocus={() => setHover(p.id)} onBlur={() => setHover(null)} onContextMenu={(e) => { if (!onContext) return; e.preventDefault(); if (gesture.current || e.timeStamp - rightUp.current < 500) return; /* 마우스 오른쪽은 뗄 때(안 끌었으면) 연다 — 여기는 키보드 메뉴 키 */ const r = e.currentTarget.getBoundingClientRect(); onContext(p, e.clientX || r.left + r.width / 2, e.clientY || r.top + r.height / 2); }} onPointerDown={(e) => { e.stopPropagation(); if (e.button === 2) { gesture.current = { id: p.id, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false, right: true }; svg.current?.setPointerCapture(e.pointerId); return; } if (e.button !== 0) return; if (onContext && e.pointerType === "touch") { const x = e.clientX, y = e.clientY; window.clearTimeout(press.current); press.current = window.setTimeout(() => { const g = gesture.current; if (g && g.id === p.id && !g.moved) { g.moved = true; onContext(p, x, y); } }, 550); } const cur = model.current?.byId.get(p.id); gesture.current = { id: p.id, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false, from: cur ? { x: cur.x, y: cur.y } : undefined }; svg.current?.setPointerCapture(e.pointerId); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); click(p, e.ctrlKey || e.metaKey || e.shiftKey); } }}>
        <circle cx={p.x} cy={p.y} r={(radius + 12) * nodeScale} fill="transparent" />
        {p.color ? (
          // 색은 낱말마다, 진하기(tone)가 낮으면 회색 쪽으로 섞는다
          <circle data-sphere={p.id} data-color={p.color} data-ghost={p.ghost || undefined} data-group={p.group} cx={p.x} cy={p.y} r={radius * nodeScale} style={{ fill: `color-mix(in oklab, ${p.color} ${Math.round(clamp(p.tone ?? 1, 0, 1) * 100)}%, #5d5d6b)` }} opacity={dim(p)} data-depth={p.depth?.toFixed(3)} stroke={emphasis ? "#ffffff" : p.ring ? "#ffd166" : "rgba(255,255,255,.25)"} strokeWidth={(emphasis ? 3 : p.ring ? 4 : 1.5) / v.scale} />
        ) : (
          <circle cx={p.x} cy={p.y} r={radius * nodeScale} fill={p.degree === 0 ? "#9a9aa5" : p.type === "q" ? "#D97757" : colors[(((p.cluster ?? 0) % colors.length) + colors.length) % colors.length]} style={p.type === "s" && p.degree ? { filter: "saturate(0.65)" } : undefined} fillOpacity={p.degree === 0 ? 0.5 : 1} opacity={m.opacity.get(p.id)} stroke={emphasis ? "#ffffff" : p.ring ? "#ffd166" : "rgba(255,255,255,.25)"} strokeWidth={(emphasis ? 3 : p.ring ? 4 : 1.5) / v.scale} />
        )}
        {sphere ? <circle cx={p.x} cy={p.y} r={radius * nodeScale} fill={`url(#${lightId})`} opacity={dim(p)} pointerEvents="none" /> : null}
        {p.dashed ? <circle data-below={p.id} cx={p.x} cy={p.y} r={radius * nodeScale} fill="none" stroke="#c4c4cf" strokeWidth={1.6 / v.scale} strokeDasharray={`${5 / v.scale} ${4 / v.scale}`} opacity={0.9} pointerEvents="none" /> : null}
        {pins?.get(p.id) && !pins.get(p.id)!.loose && !p.ghost ? <text data-pinned={p.id} x={p.x + radius * 0.62 * nodeScale} y={p.y - radius * 0.62 * nodeScale} fontSize={13 * nodeScale} textAnchor="middle" dominantBaseline="central" pointerEvents="none">📌</text> : null}
        {focusView?.id === p.id ? <circle data-focus-center={p.id} cx={p.x} cy={p.y} r={radius * nodeScale + 7 / v.scale} fill="none" stroke="#D97757" strokeWidth={4 / v.scale} pointerEvents="none"><title>한 번 더 누르면 앞 보기로 돌아가요</title><animate attributeName="opacity" values="1;0.25;1" dur="1.4s" repeatCount="indefinite" /></circle> : null}
        {/* 12/14 사장님 「고른 낱말 구가 좀 더 눈에 띄게 pulse 크게 강렬하게」: 굵은 주황 고리 + 밖으로 크게 퍼지는 두 겹 물결 */}
        {picked?.has(p.id) ? (
          <g pointerEvents="none">
            <circle data-picked={p.id} cx={p.x} cy={p.y} r={radius * nodeScale + 5 / v.scale} fill="none" stroke="#FF7A45" strokeWidth={6 / v.scale} style={{ filter: "drop-shadow(0 0 6px rgba(255,122,69,.9))" }} />
            {[0, 0.6].map((d) => (
              <circle key={d} className="motion-reduce:hidden" cx={p.x} cy={p.y} r={radius * nodeScale + 5 / v.scale} fill="none" stroke="#FF7A45" strokeWidth={5 / v.scale}>
                <animate attributeName="r" values={`${radius * nodeScale + 5 / v.scale};${radius * nodeScale + 30 / v.scale}`} dur="1.2s" begin={`${d}s`} repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.95;0" dur="1.2s" begin={`${d}s`} repeatCount="indefinite" />
              </circle>
            ))}
          </g>
        ) : null}
        {sphere && made.get(p.text) ? <g data-made={p.id} pointerEvents="none" opacity={m.opacity.get(p.id) ?? 1}><title>{`이 낱말로 만든 문장 ${made.get(p.text)}개`}</title><circle cx={p.x + radius * nodeScale * 0.72} cy={p.y - radius * nodeScale * 0.72} r={8 / v.scale} fill="#292933" stroke="#D97757" strokeWidth={1.5 / v.scale} /><text x={p.x + radius * nodeScale * 0.72} y={p.y - radius * nodeScale * 0.72} textAnchor="middle" dominantBaseline="central" fontSize={10 / v.scale} fontWeight={700} fill="#ffffff">{made.get(p.text)}</text></g> : null}
        {p.ghost ? <title>{`숨긴 낱말 「${p.text}」 — 누르면 되살릴 수 있어요`}</title> : null}
        {(sphere || shownLabels.has(p.id)) && !emphasis && !p.ghost ? (
          sphere ? (
            // 구 위 글자: 흰 글자 + 어두운 테두리라 어떤 색 구 위에서도, 구 밖으로 넘쳐도 읽힌다
            (() => {
              const minPx = focusView ? 10 : MIN_LABEL_PX * clamp(ballScale, 0.82, 1), fit = fitLabel(shortLabel(p), focusView ? 12 : Math.max(minPx, labelFont(p) * clamp(p.k ?? 1, 0.85, 1.15) * clamp(ballScale, 0.4, 1.6)), radius * 2, minPx); // 구가 작으면 글자도 줄이되 약 9px 아래로는 안 줄인다
              return (
                <text data-label={p.id} data-below={fit.below || undefined} x={p.x} y={fit.below ? p.y + (radius + 3) * nodeScale : p.y} textAnchor="middle" dominantBaseline={fit.below ? "hanging" : "central"} fontSize={fit.font * nodeScale} fontWeight={700} fill="#ffffff" stroke="#16161b" strokeWidth={3.5 * nodeScale} strokeLinejoin="round" paintOrder="stroke" opacity={Math.max(0.5, p.depth === undefined ? 1 : 0.4 + 0.6 * p.depth) * (m.opacity.get(p.id) ?? 1) * fade(p.id)} pointerEvents="none">
                  {fit.lines.length > 1 ? fit.lines.map((line, i) => <tspan key={i} x={p.x} dy={i ? "1.15em" : "-0.575em"}>{line}</tspan>) : fit.lines[0]}
                </text>
              );
            })()
          ) : (
            <text data-label={p.id} x={p.x} y={p.y + (radius + 5) * nodeScale} textAnchor="middle" dominantBaseline="hanging" fontSize={labelFont(p) * nodeScale} fill="#dcddde" opacity={m.opacity.get(p.id) ?? 1} pointerEvents="none">{shortLabel(p)}</text>
          )
        ) : null}
      </g>; })}
      {/* 배지로 가리킨 구: 맥박 고리 + 화살표(구가 화면 위쪽 끝이면 아래에서 위로) */}
      {locate && m?.byId.get(locate.id) ? (() => {
        const p = m.byId.get(locate.id)!, u = nodeScale, r = rpx(p) * u, below = p.y * v.scale + v.y + size.height / 2 < 90;
        return <g key={locate.at} data-locate={locate.id} pointerEvents="none">
          <circle cx={p.x} cy={p.y} r={r + 7 * u} fill="none" stroke="#D97757" strokeWidth={4 * u}><animate attributeName="r" values={`${r + 5 * u};${r + 14 * u};${r + 5 * u}`} dur="1s" repeatCount="indefinite" /></circle>
          <g transform={`translate(${p.x} ${below ? p.y + r + 14 * u : p.y - r - 14 * u}) scale(${u}${below ? " -" : " "}${u})`}>
            <polygon points="0,0 -17,-22 -7,-22 -7,-50 7,-50 7,-22 17,-22" fill="#D97757" stroke="#fff" strokeWidth={2.5} strokeLinejoin="round" />
          </g>
        </g>;
      })() : null}
      {/* 검색으로 찾은 구: 맥박 고리 */}
      {seek && m?.byId.get(seek) ? (() => {
        const p = m.byId.get(seek)!, u = nodeScale, r = rpx(p) * u;
        return <circle key={seek} data-seek={seek} cx={p.x} cy={p.y} r={r + 7 * u} fill="none" stroke="#D97757" strokeWidth={4 * u} pointerEvents="none"><animate attributeName="r" values={`${r + 5 * u};${r + 14 * u};${r + 5 * u}`} dur="1s" repeatCount="indefinite" /></circle>;
      })() : null}
      {/* 마우스를 올리거나 누른 점: 전체 문장 말풍선(맨 위에 그린다) */}
      {bubble ? (() => {
        const lines = labelLines(bubble), font = labelFont(bubble), pad = 10;
        const w = Math.max(...lines.map((l) => l.length), 1) * font + pad * 2, h = lines.length * font * 1.35 + pad * 2;
        const x = bubble.x - (w / 2) * nodeScale, y = bubble.y + (rpx(bubble) + 8) * nodeScale;
        return <g data-bubble={bubble.id} pointerEvents="none">
          <rect x={x} y={y} width={w * nodeScale} height={h * nodeScale} rx={10 * nodeScale} fill="#343440" stroke="#D97757" strokeWidth={1.5 * nodeScale} opacity={0.97} />
          <text x={bubble.x} y={y + pad * nodeScale} textAnchor="middle" dominantBaseline="hanging" fontSize={font * nodeScale} fill="#ffffff">{lines.map((line, i) => <tspan key={i} x={bubble.x} dy={i ? "1.35em" : 0}>{line}</tspan>)}</text>
        </g>;
      })() : null}
    </g>
  </svg>
  </>;
}

export function ThoughtMap({ materials }: { materials: Material[] }) {
  const ctx = useRoomCtx();
  const source = useSource("plan");
  const decisions = useStorage((root) => root.decisions);
  const questions = useMemo(() => source.parts.flatMap(({ owner, board }) => {
    const id = owner?.id ?? (ctx.space.kind === "personal" ? ctx.space.owner.id : ctx.viewer.id);
    return (board.memberPlans?.[userKey("student", id)]?.questions ?? "").split(/\r?\n/).map((q) => q.trim()).filter(Boolean);
  }), [source.parts, ctx.space, ctx.viewer.id]);
  const eligible = materials.filter((m) => decisions?.[m.id]?.status !== "excluded");
  const request = JSON.stringify({ questions, materialIds: eligible.map((m) => m.id), personal: ctx.space.kind === "personal" });
  const [state, setState] = useState<{ key: string; data?: MapData; error?: string }>({ key: "" });
  const [selected, setSelected] = useState<string | null>(null);
  const [legend, setLegend] = useState(false); // 묶음 범례(지도 아래) 펼침 — 기본 접힘
  useEffect(() => {
    if (!source.ready || !questions.length || eligible.length < 2 || !ctx.canEdit) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api<MapData>("/api/thought-map", { method: "POST", json: JSON.parse(request), signal: controller.signal })
        .then((data) => { setState({ key: request, data }); track("map.view", {}, { stage: "analyze" }); })
        .catch((err) => { if (!controller.signal.aborted) setState({ key: request, error: err instanceof ClientApiError && err.status < 500 ? err.message : "생각 지도를 불러오지 못했어요. 분석 서버를 확인해 주세요." }); });
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [request, source.ready, questions.length, eligible.length, ctx.canEdit]);
  const data = state.key === request ? state.data : undefined;
  if (!source.ready) return <p>계획을 불러오는 중…</p>;
  if (!questions.length || eligible.length < 2) return <p>생각 지도를 보려면 계획에 질문을 쓰고 자료를 2개 이상 모아 주세요.</p>;
  if (!ctx.canEdit) return <p>내 활동 공간에서 생각 지도를 볼 수 있어요.</p>;
  if (state.key !== request) return <p>생각 지도를 만드는 중…</p>;
  if (state.error || !data) return <p>{state.error}</p>;
  const node = data.nodes.find((n) => n.id === selected);
  const linked = node ? data.links.filter((l) => l.source === node.id || l.target === node.id) : [];
  return <div className="flex h-full min-h-[320px] flex-col gap-2 text-sm">
    <p>질문과 가까운 문장을 이어요. 연결이 답이나 근거로 적절한지는 직접 확인해요. {data.fallback && "뜻 임베딩을 사용할 수 없어 낱말 유사도로 표시해요."}</p>
    <div className="flex min-h-0 flex-1 overflow-x-auto rounded-[12px]" style={{ background: "#1e1e24" }}>
      <div className="relative min-h-[300px] min-w-[250px] flex-1 overflow-hidden">
        {/* 지도 위에는 작은 단추만(점·글자를 가리지 않게). 묶음 범례는 지도 밖 아래에 펼친다 — 기본 접힘 */}
        <button type="button" data-testid="thoughtmap-legend-toggle" onClick={() => setLegend((v) => !v)} aria-expanded={legend} aria-label="범례" title={legend ? "범례 접기" : "범례 보기 (색 = 묶음) — 지도 아래에 펼쳐져요"} className={clsx("absolute left-2 top-2 z-10 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[12px] transition-colors duration-200 hover:bg-[#454552]", legend ? "bg-[#D97757]" : "bg-[#292933]/90")}>🎨</button>
        <Graph data={data} selected={selected} select={(n) => { setSelected(n.id); track("map.node_click", { kind: n.type === "q" ? "question" : "sentence" }, { stage: "analyze" }); }} />
      </div>
      <aside className="w-[280px] shrink-0 overflow-auto bg-[#292933] p-3 text-white" aria-label="선택한 점의 내용">
        {!node ? "점을 눌러 보세요" : <><p className="font-semibold">{node.type === "q" ? "❓ " : "자료 문장 · "}{node.text}</p>{node.type === "s" && <p className="mt-2 text-xs text-gray-300">자료: {node.title}</p>}{(() => { const words = [...new Set([...(node.type === "s" ? data.clusters.find((c) => c.id === node.cluster)?.name.split(" · ") ?? [] : []), ...linked.flatMap((l) => l.words)])].filter((w) => w && w !== "이름 없는 묶음").slice(0, 6); return words.length ? <div className="mt-2 flex flex-wrap gap-1">{words.map((w) => <button key={w} type="button" aria-label={`원문에서 보기: ${w}`} onClick={() => showKwic([w], "thought_map_node")} className="cursor-pointer rounded-full bg-[#D97757] px-2 py-0.5 text-xs font-semibold text-white hover:bg-[#C8643F]">🔎 {w}</button>)}</div> : null; })()}{linked.map((l, i) => { const other = data.nodes.find((n) => n.id === (l.source === node.id ? l.target : l.source)); if (!other) return null; return <div key={`${other.id}-${i}`} className="mt-3 rounded-[12px] border-l-4 border-orange-400 bg-[#343440] p-2"><p>{other.text}</p><p className="mt-1 text-xs text-gray-300">{other.title ? `자료: ${other.title} · ` : ""}뜻 가까움 {Math.round(l.w * 100)}%</p><div className="mt-1 flex flex-wrap gap-1">{l.words.length ? l.words.map((w, j) => <button type="button" key={`${w}-${j}`} onClick={() => showKwic([w], "thought_map_link")} title="눌러서 원문 보기" className="cursor-pointer rounded-full bg-[#454552] px-2 py-0.5 text-xs hover:bg-[#5a5a68]">겹친 낱말: {w}</button>) : <span className="rounded-full bg-violet-700/70 px-2 py-0.5 text-xs">겹친 낱말 없음 → 뜻이 비슷해서 이어짐</span>}</div></div>; })}</>}
      </aside>
    </div>
    <Collapse open={legend} className="shrink-0">
      <div data-testid="thoughtmap-legend" className="flex max-h-32 flex-wrap gap-x-4 gap-y-1 overflow-auto rounded-[12px] bg-[#292933] px-3.5 py-2 text-xs text-white">
          {data.clusters.map((c) => <div key={c.id} className="flex items-start gap-1 break-words"><span style={{ color: colors[((c.id % colors.length) + colors.length) % colors.length] }}>●</span><span>묶음 {c.id + 1}: {c.name.split(" · ").map((w, i) => <span key={w}>{i ? " · " : ""}<button type="button" className="cursor-pointer underline decoration-dotted underline-offset-2 hover:text-orange-300" title={`「${w}」가 나온 원문 보기`} onClick={() => showKwic([w], "thought_map_legend")}>{w}</button></span>)}</span></div>)}
      </div>
    </Collapse>
  </div>;
}
