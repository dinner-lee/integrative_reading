"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as RPointerEvent } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDown, ArrowLeft, ChevronDown, CircleHelp, EyeOff, Maximize2, Minimize2, Minus, Pencil, Search, Settings, SquareArrowOutUpRight, Undo2, X } from "lucide-react";
import { api, ClientApiError } from "@/lib/client/api";
import { cachedWordMap, rememberWordMap, wordMapCacheKey } from "@/lib/wordmap-cache";
import { track } from "@/lib/client/logger";
import { Collapse, Notice, Spinner, clsx } from "../../ui";
import { useToast } from "../../toast";
import { useRoomCtx } from "../context";
import { searchWords } from "@/lib/word-search";
import { useExampleLive } from "../live";
import { Elapsed } from "../Elapsed";
import { FLOAT_RESET, useFloatDrag } from "../useFloatDrag";
import type { MatchHit } from "../MatchDisplay";
import type { Material } from "../types";
import { Graph, type Link, type Node } from "./ThoughtMap";
import { PickBar, SentenceChooser, customWord, type ColorOf } from "./SentenceMaker";
import { DetailBody, closeUnpinned, openDetail, setDetailLive, setDocked, useDetailState, type DetailData, type DetailLive } from "./WordDetail";

/*
 * 낱말 지도(2.0): 자료에 자주 나온 구·서술어를 점으로, 같은 문장에 함께 나온 짝을 선으로 잇는다(옵시디언식 힘 그래프).
 * 학생 화면에는 도구 이름(n-gram·PMI) 대신 「함께 나온 말」로 쓴다. 점을 누르면 그 말이 든 실제 문장을 바구니에 담을 수 있다.
 */

type Hit = { materialId: string; sentenceNumber: number; sentence: string };
/** distinctiveness(낱말 개성 0~1)·influence(영향력)는 분석 서버가 주면 쓰고, 없으면 wordScores가 대신 계산 */
type PNode = { id: string; kind: "phrase" | "predicate"; text: string; count: number; cluster: number; inQuestion: boolean; forms: string[]; hits: Hit[]; distinctiveness?: number; influence?: number; /** LDA 방식일 때 주제 번호 */ topic?: number | null };
type PLink = { source: string; target: string; count: number; pmi: number; w: number; words: string[]; /** 딥러닝 방식: 뜻이 가까워서 이은 선 */ semantic?: boolean };
type PhraseMap = { nodes: PNode[]; links: PLink[]; sentences: number; methodUsed?: string; /** 고른 방식을 못 써서 다른 방식으로 뽑았을 때의 한 줄 */ notice?: string | null; topics?: { id: number; name: string }[] };
type BasketOpt = { key: string; label: string };
/** groups: 0 = 끄기, "auto" = 모듈성이 가장 큰 묶음 수, 2~8 = 손으로 고른 수. settingsOn = 지도 아래 「보기 설정」 펼침(기본 펼침 — 옛 키 settingsOpen 은 읽지 않아 접어 둔 브라우저도 한 번은 펼쳐 시작). v = 저장 판(2 부터 자동 묶기·작은 점이 기본) */
type ViewPrefs = { v: 3; dimension: 2 | 3; groups: number | "auto"; settingsOn: boolean; /** 끌어 고정한 낱말 자리(세계 좌표) — 분석·조직하기 지도가 같이 쓴다 */ pins: Record<string, { x: number; y: number }>; colorBy: "topic" | "group"; ball: number; /** 「선택 노드 확대」 학생이 마지막으로 고른 값(기본 끔) — 문장 만들기 중엔 잠시 꺼지고 끝나면 이 값으로 돌아온다. 켜면 구 끌어 고정도 된다 */ nodeDrag: boolean; legendOpen: boolean; bridge: boolean; dots: boolean; via: Record<string, { t: string; w: number }[]> };
type MiningSaved = { settings: { exclude: string[] } & Record<string, unknown> };

// 색약도 구분되는 색(Okabe–Ito + Paul Tol). 낱말 순서대로 하나씩, 12개가 넘으면 처음부터 다시
// LDA 방식: 주제마다 한 색(2~8개, 색약 구분). 같은 주제 안에서는 낱말 개성에 따라 진하기만 달라진다
export const TOPIC_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#0072B2", "#D55E00", "#CC79A7", "#BBBBBB"];
const openSettings = () => window.dispatchEvent(new Event("analyze2:open-settings")); // 받는 쪽: Analyze2Tabs
export const SPHERE_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#0072B2", "#D55E00", "#CC79A7", "#44AA99", "#DDCC77", "#AA4499", "#88CCEE", "#EE8866"];
/** 구 크기 처음 값(12/17 사장님 「기본 구크기 70」) */
export const BALL_DEFAULT = 70;
const clampBall = (v: number) => (Number.isFinite(v) ? Math.round(Math.max(30, Math.min(200, v))) : BALL_DEFAULT); // 구 크기 30~200%
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** ? 단추 안내: [키·동작, 하는 일, 언제만(3d·2d·edit)]. ThoughtMap Graph 의 실제 손놀림과 맞춘다 */
const HELP: [string, string, ("3d" | "2d" | "edit")?][] = [
  ["빈 곳 끌기", "지도 돌리기 (옆 = 좌우, 위아래 = 굴리기)", "3d"],
  ["⇧ + 빈 곳 끌기", "지도 옮기기", "3d"],
  ["오른쪽 버튼 끌기", "지도 옮기기 (2D·3D 모두, 안 끌고 떼면 메뉴)"],
  ["⌘F", "낱말 찾기 — 맞는 구로 옮겨 확대 · Enter·↓ 다음 · ↑ 앞 · Esc 원래 보기"],
  ["빈 곳 끌기", "지도 옮기기", "2d"],
  ["구 누르기 (「선택 노드 확대」 켜짐)", "그 낱말을 가운데로 확대 · 이웃 2~3칸만 또렷하게 · 가운데를 다시 누르면 앞 보기로"],
  ["구 끌기", "그 낱말 옮겨 고정 (📌) — 「선택 노드 확대」 켰을 때만"],
  ["⌘Z", "마지막 옮기기 되돌리기"],
  ["⟲ 또는 0", "처음 배치·확대·회전으로 (숨긴 낱말은 그대로)"],
  ["구 누르기 (「선택 노드 확대」 꺼짐)", "그 낱말이 든 문장 자세히 보기"],
  ["오른쪽 클릭 (길게 누르기)", "메뉴: 이 낱말 보지 않기 · 문장 보기", "edit"],
  ["작은 회색 점 누르기", "보지 않던 낱말 되살리기", "edit"],
  ["휠", "확대·축소 (마우스 자리 중심)"],
  ["← →", "좌우로 옮기기 (⇧ 같이 = 크게)"],
  ["↑ ↓", "확대·축소 (마우스 자리 중심, ⇧ 같이 = 두 번)"],
  ["+ − 맞춤", "확대 · 축소 · 전체가 보이게"],
  ["[ ]", "구 크기 줄이기 · 키우기"],
  ["빈 곳 누르기 · Esc", "돌아가기 (고른 낱말 닫기)"],
  ["Tab → Enter", "구를 키보드로 골라 열기"],
  ["?", "이 안내 열기·닫기"],
];

/** 묶기를 켜려면 낱말이 적어도 이만큼(그보다 적으면 묶음이 낱말 한두 개씩이라 뜻이 없다) */
export const MIN_GROUP_WORDS = 6;
type GroupLevel = { assign: Map<string, number>; q: number };
/**
 * 연결선 가중치로 낱말을 묶는다(모듈성 욕심쟁이 응집, Clauset–Newman–Moore): 낱말 하나씩에서 시작해
 * 모듈성 Q 가 가장 많이 늘어나는 두 묶음을 합치기를 2개가 남을 때까지 되풀이하고, 묶음 수 2~8 마다 그때의 묶음과 Q 를 남긴다.
 * 「자동」 = Q 가 가장 큰 묶음 수(같으면 적은 쪽). 무작위가 없어서 같은 입력이면 늘 같은 결과.
 * ponytail: 낱말 n 개에 O(n³)(합칠 때마다 모든 짝을 본다). 낱말 지도는 수십 개라 충분 — 수백 개가 되면 짝 힙으로 바꾼다
 */
export function graphGroupLevels(nodes: Node[], links: Link[]): { levels: Map<number, GroupLevel>; auto: number } {
  const n = nodes.length, at = new Map(nodes.map((nd, i) => [nd.id, i]));
  const e = Array.from({ length: n }, () => new Float64Array(n)), deg = new Float64Array(n), inner = new Float64Array(n);
  let m = 0;
  for (const l of links) {
    const i = at.get(l.source), j = at.get(l.target);
    if (i === undefined || j === undefined || i === j) continue;
    const w = Math.max(0, l.w); e[i][j] += w; e[j][i] += w; deg[i] += w; deg[j] += w; m += w;
  }
  const levels = new Map<number, GroupLevel>();
  if (n < 2 || !m) return { levels, auto: 0 };
  const members = nodes.map((_, i) => [i]), alive = nodes.map(() => true);
  const record = () => {
    const slots = members.map((_, s) => s).filter((s) => alive[s]); // 묶음 번호 = 첫 낱말 순서(색이 늘 같게)
    let q = 0;
    for (const s of slots) q += inner[s] / m - (deg[s] / (2 * m)) ** 2;
    levels.set(slots.length, { assign: new Map(slots.flatMap((s, g) => members[s].map((i) => [nodes[i].id, g] as const))), q });
  };
  for (let count = n; ; count--) {
    if (count <= 8) record();
    if (count <= 2) break;
    let best = -Infinity, bi = -1, bj = -1;
    for (let i = 0; i < n; i++) if (alive[i]) for (let j = i + 1; j < n; j++) if (alive[j]) {
      const gain = e[i][j] / m - (deg[i] * deg[j]) / (2 * m * m);
      if (gain > best) { best = gain; bi = i; bj = j; }
    }
    inner[bi] += inner[bj] + e[bi][bj]; deg[bi] += deg[bj]; members[bi].push(...members[bj]); alive[bj] = false;
    for (let k = 0; k < n; k++) { e[bi][k] += e[bj][k]; e[k][bi] = e[bi][k]; }
    e[bi][bi] = 0;
  }
  let auto = 0;
  for (const [k, lv] of levels) if (!auto || lv.q > levels.get(auto)!.q + 1e-9 || (Math.abs(lv.q - levels.get(auto)!.q) <= 1e-9 && k < auto)) auto = k;
  return { levels, auto };
}

/**
 * 낱말마다 개성(0~1)·영향력(0~1, 가장 큰 낱말 = 1). 이 화면의 크기·진하기는 모두 여기서 나온다.
 * 서버 값(distinctiveness·influence)이 있으면 그대로, 없으면 influence = 0.5×정규화 횟수 + 0.5×개성.
 */
export function wordScores(nodes: PNode[], docs: number) {
  const maxCount = Math.max(1, ...nodes.map((n) => n.count));
  const raw = nodes.map((n) => {
    // ponytail: 서버 값이 없을 때 개성 = 적은 자료에만 몰려 나올수록 높게. hits가 앞 20개뿐이라 대략값 — 서버가 distinctiveness를 주면 안 쓰인다
    const distinct = clamp01(n.distinctiveness ?? 1 - (new Set(n.hits.map((h) => h.materialId)).size - 1) / Math.max(1, docs - 1));
    return { distinct, influence: n.influence ?? 0.5 * (n.count / maxCount) + 0.5 * distinct };
  });
  const top = Math.max(1e-9, ...raw.map((r) => r.influence));
  return new Map(nodes.map((n, i) => [n.id, { distinct: raw[i].distinct, influence: clamp01(raw[i].influence / top) }]));
}

const MULTI = "∗";
export function WordMap<B extends string>({ question, materials, baskets, placedOf, onPut, onPutText, onDetail, refresh = 0, composeFirst = false, offstage = false, minDocs = 1 }: { /** 자료가 이만큼 모여야 지도를 만든다(자료 모으기 단계 = 2) */ minDocs?: number; question: string | null; materials: Material[]; baskets: readonly BasketOpt[]; placedOf: (h: MatchHit) => B | undefined; onPut: (h: MatchHit, b: B) => void; onPutText?: (text: string, b: B, kind: "own" | "ai") => void; onDetail?: (m: Material, sentence: string) => void; refresh?: number; /** 조직하기: 처음부터 「문장 만들기」 — 구를 누르면 그 낱말이 문장 만들기에 들어간다 */ composeFirst?: boolean; /** 지도가 단계를 넘어 계속 떠 있는 동안 다른 단계(자료 찾기·계획 등)에서는 숨김 — 상태는 그대로 */ offstage?: boolean }) {
  const ctx = useRoomCtx();
  const request = materials.length >= Math.max(1, minDocs) ? JSON.stringify({ questions: question ? [question] : [], materialIds: materials.map((m) => m.id), personal: ctx.space.kind === "personal" }) : "";
  const cacheKey = useMemo(() => wordMapCacheKey(ctx.groupId, request, materials), [ctx.groupId, request, materials]);
  const [state, setState] = useState<{ key: string; req: string; data?: PhraseMap; error?: string }>(() => { const hit = request ? cachedWordMap<PhraseMap>(ctx.groupId, cacheKey, refresh) : undefined; return hit ? { key: "", req: request, data: hit } : { key: "", req: "" }; });
  const loadedOnce = useRef(!!state.data);
  const lastBump = useRef(0); // 숨기기·되살리기(bump)는 이 창에서만 — 바뀌면 기억이 있어도 다시 받는다
  // 숨긴 낱말 = 모둠 텍스트 마이닝 설정의 「뺀 낱말」과 같은 목록(/api/mining-settings 의 exclude). 지도에서 숨기면 바로 저장·적용한다
  const example = useExampleLive();
  const toast = useToast();
  // 예시 보기에서도 숨길 수 있다 — 저장하지 않고 이 창 안에서만(새로고침하면 처음대로)
  const canHide = ctx.canEdit;
  const [hidden, setHidden] = useState<string[]>([]);
  const [bump, setBump] = useState(0); // 숨기기·되살리기 뒤 지도 다시 받기
  const [undoTerm, setUndoTerm] = useState<string | null>(null); // 숨긴 직후 3초 「숨기기 취소」
  const [menu, setMenu] = useState<{ id: string; text: string; x: number; y: number; ghost?: boolean } | null>(null);
  const [hiddenOpen, setHiddenOpen] = useState(false);
  // ? 단추: 조작 안내 상자. 처음엔 닫힘, 열고 닫은 상태는 이 브라우저에 기억(한 번 닫으면 다시 안 뜬다)
  const [helpOpen, setHelpOpenState] = useState(() => { try { return typeof window !== "undefined" && localStorage.getItem("wordmapHelp") === "1"; } catch { return false; } });
  const setHelpOpen = (f: boolean | ((v: boolean) => boolean)) => setHelpOpenState((cur) => { const next = typeof f === "function" ? f(cur) : f; try { localStorage.setItem("wordmapHelp", next ? "1" : "0"); } catch {} return next; });
  // 맞춤: 아래 「보기 설정」 띠(실제 높이를 잰다)와 오른쪽 +/− 단추 줄(폭 52px)에 구가 깔리지 않게 그 자리를 비우고 맞춘다
  const [fitInset, setFitInset] = useState({ bottom: 44, right: 52 });
  const barObserver = useRef<ResizeObserver | null>(null);
  const barRef = useCallback((el: HTMLDivElement | null) => {
    barObserver.current?.disconnect();
    if (!el) return;
    barObserver.current = new ResizeObserver(() => setFitInset((cur) => { const bottom = Math.round(el.offsetHeight + 12); return cur.bottom === bottom ? cur : { bottom, right: 52 }; }));
    barObserver.current.observe(el);
  }, []);
  useEffect(() => {
    if (!helpOpen) return;
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as Element | null)?.closest?.("[data-wordmap-help], [data-testid=wordmap-help-toggle]")) setHelpOpen(false); };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", close);
    return () => { window.removeEventListener("pointerdown", close, true); window.removeEventListener("keydown", close); };
  }, [helpOpen]);
  // ✏ 문장 만들기(시험용 반만): 구를 눌러 낱말 2~4개를 고르고 예시 문장 중 하나로 짝 판 새 줄을 시작한다
  const canCompose = canHide && !example && !!ctx.me?.classroom.sandbox;
  const [compose, setCompose] = useState(composeFirst);
  const [picked, setPicked] = useState<string[]>([]);
  const [chooser, setChooser] = useState(false);
  /** 문장 만들기를 켠 뒤 첫 구를 누르기 전까지 「낱말 구 아무거나 눌러 보세요 ↘」 */
  const [tapHint, setTapHint] = useState(composeFirst);
  // 지도가 단계를 넘어 그대로 살아 있으므로, 조직하기로 들어올 때(composeFirst 가 켜질 때) 문장 만들기를 켠다. 끄는 건 학생 몫(✕)
  useEffect(() => {
    if (!composeFirst) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCompose(true);
    setTapHint(true);
  }, [composeFirst]);
  // 우선순위: 문장 만들기가 켜져 있으면 「선택 노드 확대」는 잠시 끈다(학생이 고른 값 prefs.nodeDrag 는 그대로 → 끝나면 돌아온다)
  const pickedSet = useMemo(() => new Set(picked), [picked]);
  const [, refreshSphereColors] = useState(0);
  useEffect(() => {
    let raf = 0, last = "";
    const tick = () => {
      const sig = [...document.querySelectorAll<SVGCircleElement>('[data-testid="wordmap"] circle[data-sphere]')].map((circle) => `${circle.dataset.sphere}|${circle.style.fill}`).join(";");
      if (sig !== last) { last = sig; refreshSphereColors((n) => n + 1); }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  /** 켜져 있는 동안 계속 도는 주황 고리(문장 만들기 · 선택 노드 확대) */
  const pulseRing = <span aria-hidden className="pointer-events-none absolute -inset-1 rounded-full animate-[wm-pulse_1.4s_ease-out_infinite] motion-reduce:animate-none motion-reduce:ring-2 motion-reduce:ring-[#D97757]" />;
  useEffect(() => {
    if (!canHide || example) return;
    api<MiningSaved>("/api/mining-settings").then((r) => setHidden(r.settings.exclude)).catch(() => {});
  }, [refresh, canHide, example]);
  /** 설정의 다른 값은 그대로 두고 제외 목록만 바꿔 저장 */
  const saveHidden = async (change: (cur: string[]) => string[]) => {
    if (example) return; // 예시: 화면에서만 숨긴다(hidden 상태는 부른 쪽이 바꿈)
    try {
      const cur = await api<MiningSaved>("/api/mining-settings");
      const next = await api<MiningSaved>("/api/mining-settings", { method: "PUT", json: { settings: { ...cur.settings, exclude: change(cur.settings.exclude) } } });
      setHidden(next.settings.exclude);
      setBump((n) => n + 1);
    } catch {
      toast({ message: "숨긴 낱말을 저장하지 못했어요. 다시 해 주세요." });
      api<MiningSaved>("/api/mining-settings").then((r) => setHidden(r.settings.exclude)).catch(() => {});
    }
  };
  const restore = (texts: string[] | "all") => {
    setHidden((cur) => (texts === "all" ? [] : cur.filter((t) => !texts.includes(t))));
    setUndoTerm(null);
    void saveHidden((cur) => (texts === "all" ? [] : cur.filter((t) => !texts.includes(t))));
    track("analyze2.wordmap_restore", { count: texts === "all" ? -1 : texts.length }, { stage: "analyze" });
  };
  useEffect(() => {
    if (!undoTerm) return;
    const t = window.setTimeout(() => setUndoTerm(null), 3000);
    return () => window.clearTimeout(t);
  }, [undoTerm]);
  // 메뉴: 바깥 누르기·Esc·스크롤로 닫는다
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as Element | null)?.closest?.("[data-wordmap-menu]")) setMenu(null); };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", close);
    window.addEventListener("wheel", close, true);
    return () => { window.removeEventListener("pointerdown", close, true); window.removeEventListener("keydown", close); window.removeEventListener("wheel", close, true); };
  }, [menu]);
  const stateKey = `${refresh}:${bump}:${request}`; // 텍스트 마이닝 설정을 적용·되돌리면(refresh) 지도만 다시 받는다
  // 눌러 들어간 길: 맨 끝이 지금 고른 낱말. 돌아가기 = 한 칸 앞으로(없으면 전체 지도)
  // 「붙이기」(지도 창 안 칸) 일 때만 쓴다. 「떼기」(따로 떠 있는 창, 기본)일 때 고른 낱말 = 핀 안 켠 상세 창의 낱말
  const [trail, setTrail] = useState<string[]>([]);
  // 보기 설정(구 크기 %, 범례 펼침): 학생별로 이 브라우저에 기억
  const viewKey = `wordmapView:${ctx.viewer.id}:${ctx.groupId}`;
  // bridge = 숨긴 낱말을 거친 연결 보이기, dots = 이어 주는 선 대신 숨긴 낱말 자리에 작은 점, via = 숨길 때 기억해 둔 그 낱말의 이웃(선 굵은 순 4개)
  const [prefs, setPrefsState] = useState<ViewPrefs>(() => {
    try { const v = JSON.parse((typeof window !== "undefined" && (localStorage.getItem(viewKey) ?? localStorage.getItem(`wordmapView:${ctx.viewer.id}`))) || "{}") as Partial<Omit<ViewPrefs, "v">> & { v?: number }; const v2 = (v.v ?? 0) >= 2; return { v: 3, dimension: v.dimension === 2 ? 2 : 3, groups: v2 && (v.groups === 0 || (Number.isInteger(v.groups) && (v.groups as number) >= 2 && (v.groups as number) <= 8)) ? v.groups! : "auto", settingsOn: v.settingsOn !== false, pins: v.pins && typeof v.pins === "object" ? v.pins : {}, colorBy: v.colorBy === "topic" ? "topic" : "group", ball: clampBall(v.v === 3 ? (v.ball ?? BALL_DEFAULT) : v.ball && v.ball !== 100 ? v.ball : BALL_DEFAULT) /* 예전 기본값 100 은 새 기본값 70 으로 */, nodeDrag: v.nodeDrag === true, legendOpen: v.legendOpen === true, bridge: v.bridge !== false, dots: v2 ? v.dots !== false : true, via: v.via && typeof v.via === "object" ? v.via : {} }; } catch { return { v: 3, dimension: 3, groups: "auto", settingsOn: true, pins: {}, colorBy: "group", ball: BALL_DEFAULT, nodeDrag: false, legendOpen: false, bridge: true, dots: true, via: {} }; }
  });
  const focusOn = prefs.nodeDrag && !compose;
  const setPrefs = (next: Partial<ViewPrefs>) => setPrefsState((cur) => { const v = { ...cur, ...next, ball: clampBall(next.ball ?? cur.ball) }; try { localStorage.setItem(viewKey, JSON.stringify(v)); } catch {} return v; });
  // 끌어 놓은 구는 그 자리에 고정(이 창이 열려 있는 동안). ⌘Z = 마지막 옮기기 되돌리기, ⟲ 처음으로 = 고정·확대·회전 모두 처음으로(숨긴 낱말은 그대로)
  type At = { x: number; y: number; loose?: boolean };
  const [pins, setPinsState] = useState<ReadonlyMap<string, At>>(() => new Map(Object.entries(prefs.pins)));
  const setPins = (f: (cur: ReadonlyMap<string, At>) => ReadonlyMap<string, At>) => setPinsState((cur) => { const next = f(cur); setPrefs({ pins: Object.fromEntries([...next].filter(([, a]) => !a.loose).map(([k, a]) => [k, { x: a.x, y: a.y }])) }); return next; });
  const [moves, setMoves] = useState<{ id: string; before: At }[]>([]);
  const [resetKey, setResetKey] = useState(0);
  /** before = 옮기기 전 값(고정돼 있었으면 그 고정, 아니면 끌기 시작한 자리를 loose 로 — ⌘Z 가 원래 자리로 돌려놓고 풀어 둔다) */
  const pin = (id: string, at: At | null, before?: At) => {
    if (before) setMoves((m) => [...m.slice(-49), { id, before }]);
    setPins((cur) => { const next = new Map(cur); if (at) next.set(id, at); else next.delete(id); return next; });
  };
  const undoMove = () => {
    const last = moves[moves.length - 1];
    if (!last) return false;
    setMoves(moves.slice(0, -1));
    pin(last.id, last.before);
    return true;
  };
  const resetLayout = () => { setPins(() => new Map()); setMoves([]); setResetKey((k) => k + 1); track("analyze2.wordmap_reset", {}, { stage: "analyze" }); };
  const [ballText, setBallText] = useState<string | null>(null); // 숫자칸에 치는 중인 글자(Enter 로 적용)
  const detail = useDetailState();
  const docked = detail.docked;
  const selected = docked ? (trail[trail.length - 1] ?? null) : (detail.wins.find((w) => !w.pinned)?.term ?? null);
  const back = useCallback(() => (docked ? setTrail((t) => t.slice(0, -1)) : closeUnpinned()), [docked]);
  // 12/14 사장님 「ctrl 누른 상태로 여러 개 선택」: 구를 누를 때 Ctrl·⌘ 를 눌렀는지(Graph 는 누른 구만 알려 준다)
  const modRef = useRef(false);
  useEffect(() => {
    const f = (e: PointerEvent) => { modRef.current = e.ctrlKey || e.metaKey || e.shiftKey; }; // ⇧ 도 여러 낱말 고르기(12/17)
    window.addEventListener("pointerdown", f, true);
    return () => window.removeEventListener("pointerdown", f, true);
  }, []);
  /** 여러 개 고른 상태 = 상세 창의 낱말 id 가 MULTI + 「id\u0001id…」 */
  const multiIds = selected?.startsWith(MULTI) ? selected.slice(MULTI.length).split("\u0001") : [];
  useEffect(() => {
    if (!selected || offstage) return;
    const onKey = (e: KeyboardEvent) => {
      // 자료 창(Modal)이 열려 있으면 Esc는 그 창 몫
      if (e.key === "Escape" && document.documentElement.dataset.modal !== "open") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, back, offstage]);
  // 숨겨지는 순간 옆 창(관련 문장·핀 안 켠 낱말 창)은 닫는다
  useEffect(() => {
    if (!offstage) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setChooser(false);
    closeUnpinned();
  }, [offstage]);
  useEffect(() => {
    if (!request || !ctx.canEdit) return;
    const hit = cachedWordMap<PhraseMap>(ctx.groupId, cacheKey, refresh);
    if (hit && lastBump.current === bump) { setState({ key: stateKey, req: request, data: hit }); loadedOnce.current = true; return; }
    lastBump.current = bump;
    const controller = new AbortController();
    // 자료를 연달아 넣고 뺄 때(자료 모으기) 매번 부르지 않게, 처음 지도 다음부터는 0.5초 모았다가 부른다
    const t = window.setTimeout(() => api<PhraseMap>("/api/phrase-map", { method: "POST", json: JSON.parse(request), signal: controller.signal })
      .then((data) => {
        loadedOnce.current = true;
        rememberWordMap(ctx.groupId, cacheKey, data);
        setState({ key: stateKey, req: request, data });
        track("analyze2.wordmap_view", { nodes: data.nodes.length, links: data.links.length }, { stage: "analyze" });
      })
      .catch((err) => {
        if (!controller.signal.aborted) setState({ key: stateKey, req: request, error: err instanceof ClientApiError && err.status < 500 ? err.message : "낱말 지도를 만들지 못했어요. 분석 서버를 확인해 주세요." });
      }), loadedOnce.current ? 500 : 0);
    return () => { window.clearTimeout(t); controller.abort(); };
  }, [request, stateKey, ctx.canEdit, ctx.groupId, cacheKey, refresh, bump]);
  // 같은 질문·자료면 다시 받는 동안에도 앞 지도를 그대로 보여 준다(설정 적용·숨기기 뒤 깜박이지 않게)
  const data = state.req === request ? state.data : undefined;
  // Graph는 data가 바뀔 때만 다시 배치한다 → 같은 결과면 같은 객체
  const docs = materials.length;
  // LDA 방식일 때만 주제가 온다 → 주제별 색. 범례에서 주제를 누르면 그 주제 낱말만 또렷하게
  const topics = useMemo(() => (data?.methodUsed === "lda" ? (data.topics ?? []) : []), [data]);
  const [topicFocus, setTopicFocus] = useState<number | null>(null);
  const faded = useMemo(() => (data && topics.some((t) => t.id === topicFocus) ? new Set(data.nodes.filter((n) => n.topic !== topicFocus).map((n) => n.id)) : undefined), [data, topics, topicFocus]);
  // 낱말 찾기(⌘F): 띄어쓰기 무시·부분 일치·조사 뗀 말머리. 맞는 구로 화면을 옮겨 확대하고, 안 맞는 구는 흐리게
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [hitIdx, setHitIdx] = useState(0);
  const hasSemantic = !!data?.links.some((l) => l.semantic);
  const scores = useMemo(() => wordScores(data?.nodes ?? [], docs), [data, docs]);
  // 구: 색 = 낱말마다, 크기(반지름 16~44px) = 영향력, 진하기(35~100%) = 낱말 개성.
  // 둘 다 이 지도 안에서 가장 낮은 값~가장 높은 값으로 펼쳐서 차이가 눈에 보이게 한다
  const baseGraph = useMemo<{ nodes: Node[]; links: Link[] } | null>(
    () => { const all = [...scores.values()]; const spread = (pick: (v: { distinct: number; influence: number }) => number) => { const lo = Math.min(...all.map(pick)), hi = Math.max(...all.map(pick)); return (v: number) => (hi > lo ? (v - lo) / (hi - lo) : 1); }; const sizeOf = spread((v) => v.influence), toneOf = spread((v) => v.distinct); const off = new Set(hidden); return (data ? { nodes: data.nodes.filter((n) => !off.has(n.text)).map((n, i) => { const sc = scores.get(n.id)!; return { id: n.id, type: "s" as const, text: n.text, cluster: n.cluster, size: n.count, ring: n.inQuestion, kind: n.kind === "predicate" ? "서술어" : "낱말", r: 16 + 28 * sizeOf(sc.influence), color: topics.length ? (topics.some((t) => t.id === n.topic) ? TOPIC_COLORS[topics.findIndex((t) => t.id === n.topic) % TOPIC_COLORS.length] : "#8a8a96") : SPHERE_COLORS[i % SPHERE_COLORS.length], tone: 0.35 + 0.65 * toneOf(sc.distinct) }; }), links: data.links.filter((l) => !off.has(l.source) && !off.has(l.target)).map((l) => ({ source: l.source, target: l.target, w: l.w, words: [], width: l.w, dashed: l.semantic })) } : null); },
    [data, scores, hidden, topics],
  );
  // 숨긴 낱말을 거친 연결: 숨긴 낱말 W 의 이웃끼리 가는 점 선으로 잇는다(이미 직접 선이 있으면 안 그림, W 하나에 최대 6선·모두 합쳐 20선).
  // dots 보기면 선 대신 W 자리에 이름 없는 작은 회색 점과 원래 선을 옅게 남긴다
  const graph = useMemo<{ nodes: Node[]; links: Link[] } | null>(() => {
    if (!baseGraph || !prefs.bridge) return baseGraph;
    const ids = new Set(baseGraph.nodes.map((n) => n.id));
    const direct = new Set(baseGraph.links.flatMap((l) => [`${l.source}\t${l.target}`, `${l.target}\t${l.source}`]));
    const nodes = [...baseGraph.nodes], links = [...baseGraph.links];
    let added = 0;
    for (const w of hidden) {
      const all = (prefs.via[w] ?? []).filter((v) => ids.has(v.t)), near = all.slice(0, 4);
      if (prefs.dots) {
        // 「보지 않기」: 이웃이 둘 이상이면 선은 그대로 두고 점만 아주 작은 회색으로. 이웃이 하나뿐인 끝 낱말은 선까지 같이 지운다
        if (all.length < 2 || ids.has(w)) continue;
        nodes.push({ id: w, type: "s", text: w, kind: "보지 않는 낱말", r: 4, color: "#8a8a96", tone: 1, ghost: true });
        for (const v of all) links.push({ source: w, target: v.t, w: v.w, words: [], width: 0, faint: true });
        continue;
      }
      for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length && added < 20; j++) {
        if (direct.has(`${near[i].t}\t${near[j].t}`)) continue;
        direct.add(`${near[i].t}\t${near[j].t}`); direct.add(`${near[j].t}\t${near[i].t}`);
        links.push({ source: near[i].t, target: near[j].t, w: Math.min(near[i].w, near[j].w), words: [], width: 0, dotted: true, faint: true, title: `숨긴 낱말 「${w}」를 거쳐 이어져요` });
        added++;
      }
    }
    return { nodes, links };
  }, [baseGraph, hidden, prefs.bridge, prefs.dots, prefs.via]);
  // 묶기: 숨긴 낱말 자리 점·보조선은 빼고 계산. 낱말이 MIN_GROUP_WORDS 개보다 적거나 연결이 없으면 묶지 않는다
  const grouping = useMemo(() => {
    if (!graph || !prefs.groups) return null;
    const real = graph.nodes.filter((n) => !n.ghost);
    if (real.length < MIN_GROUP_WORDS) return { few: true as const };
    const { levels, auto } = graphGroupLevels(real, graph.links.filter((l) => !l.faint));
    const k = prefs.groups === "auto" ? auto : Math.min(prefs.groups, real.length);
    const level = levels.get(k);
    return level ? { few: false as const, k, auto, q: level.q, assign: level.assign } : { few: true as const };
  }, [graph, prefs.groups]);
  const groupedGraph = useMemo(() => {
    if (!graph || !grouping || grouping.few) return graph;
    return { ...graph, nodes: graph.nodes.map((n) => {
      const group = grouping.assign.get(n.id);
      return group === undefined ? n : { ...n, group, color: topics.length && prefs.colorBy === "topic" ? n.color : TOPIC_COLORS[group % TOPIC_COLORS.length] };
    }) };
  }, [graph, grouping, prefs.colorBy, topics.length]);
  const hits = useMemo(() => {
    const shown = new Set((groupedGraph ?? graph)?.nodes.filter((n) => !n.ghost).map((n) => n.id));
    return searchWords((data?.nodes ?? []).filter((n) => shown.has(n.id)), query);
  }, [data, graph, groupedGraph, query]);
  const hit = hits.length ? hits[Math.min(hitIdx, hits.length - 1)] : null;
  const searchFaded = useMemo(() => (hits.length ? new Set((data?.nodes ?? []).flatMap((n) => (hits.includes(n) ? [] : [n.id]))) : undefined), [data, hits]);
  const stepHit = (d: number) => { if (hits.length) setHitIdx((i) => (Math.min(i, hits.length - 1) + d + hits.length) % hits.length); };
  const hasBridge = !!graph?.links.some((l) => l.dotted);
  const byId = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const hide = (id: string, text: string) => {
    // 그 구만 0.2초로 흐려진 뒤 지도에서 뺀다
    const g = document.querySelector<SVGCircleElement>(`[data-testid=wordmap] circle[data-sphere="${CSS.escape(id)}"]`)?.parentElement;
    if (g) { g.style.transition = "opacity .2s"; g.style.opacity = "0"; }
    // 이 낱말에 붙어 있던 이웃(선 굵은 순 12개까지)을 기억 → 숨긴 뒤에도 그 자리에 작은 점과 선을 남긴다(서버는 숨긴 낱말을 아예 안 보내서)
    const near = (data?.links ?? []).filter((l) => l.source === id || l.target === id).map((l) => ({ t: l.source === id ? l.target : l.source, w: l.w })).sort((a, b) => b.w - a.w).slice(0, 12);
    setPrefs({ via: { ...prefs.via, [text]: near } });
    // 작은 점(보지 않는 낱말)은 같은 이름이라 같은 그림 자리를 다시 쓴다 → 흐리게 한 것을 되돌려 둔다
    window.setTimeout(() => { setHidden((cur) => (cur.includes(text) ? cur : [...cur, text])); if (g) g.style.opacity = ""; }, 200);
    setUndoTerm(text);
    void saveHidden((cur) => (cur.includes(text) ? cur : [...cur, text]));
    track("analyze2.wordmap_hide", { term: text }, { stage: "analyze" });
  };
  /** 낱말 하나의 상세 자료(문장·함께 나온 말·점수). 떠 있는 창은 고정할 때 이 값을 통째로 기억한다 */
  const dataOf = (term: string): DetailData | undefined => {
    if (term.startsWith(MULTI)) {
      const parts = term.slice(MULTI.length).split("\u0001").map((t) => dataOf(t)).filter((d): d is DetailData => !!d);
      if (parts.length < 2) return parts[0];
      const hits = [...new Map(parts.flatMap((d) => d.hits).map((h) => [`${h.materialId}:${h.sentenceNumber}`, h])).values()];
      return { term, text: parts.map((d) => d.text).join(" · "), count: hits.length, forms: parts.flatMap((d) => d.forms), hits, pairs: [], influence: 0, distinct: 0, topic: null, words: parts.map((d) => ({ text: d.text, forms: [d.text, ...d.forms], hits: d.hits })) };
    }
    if (term.startsWith("c:")) {
      // 직접 친 말(지도에 없는 말): 지도 낱말들의 문장에서 그 글이 든 문장(띄어쓰기·기호 무시)
      const w = customWord(term.slice(2), data?.nodes.flatMap((x) => x.hits) ?? []);
      return { term, text: w.text, count: w.hits.length, forms: w.forms, hits: w.hits.map((h) => ({ ...h, title: byId.get(h.materialId)?.title })), pairs: [], influence: 0, distinct: 0, topic: null };
    }
    const n = data?.nodes.find((x) => x.id === term);
    if (!n || !data) return undefined;
    const sc = scores.get(n.id);
    const ti = topics.findIndex((t) => t.id === n.topic); // LDA 일 때만: 이 낱말의 주제(색이 뜻하는 것)
    return { term: n.id, text: n.text, count: n.count, forms: n.forms, hits: n.hits.map((h) => ({ ...h, title: byId.get(h.materialId)?.title })), pairs: data.links.filter((l) => l.source === n.id || l.target === n.id).slice(0, 6).map((l) => ({ other: l.source === n.id ? l.target : l.source, count: l.count })), influence: sc?.influence ?? 0, distinct: sc?.distinct ?? 0, topic: ti >= 0 ? { no: ti + 1, name: topics[ti].name, color: TOPIC_COLORS[ti % TOPIC_COLORS.length] } : null };
  };
  const go = (id: string) => {
    if (docked) return setTrail((t) => (t[t.length - 1] === id ? t : [...t, id]));
    const d = dataOf(id);
    if (d) openDetail(d);
  };
  const liveCtx: DetailLive = { baskets, placedOf: placedOf as DetailLive["placedOf"], onPut: onPut as DetailLive["onPut"], onDetail, byId, dataOf, dock: (term) => { setDocked(true); setTrail([term]); } };
  // 떠 있는 상세 창(작업 공간 최상위)이 쓸 것을 매번 넘기고, 이 화면을 떠나면 거둔다
  useEffect(() => { setDetailLive(liveCtx); });
  useEffect(() => () => setDetailLive(null), []);
  // 「관련 문장 보기」 창이 열려 있는 동안 낱말을 더 고르거나 빼면 그 창도 같이 바뀐다
  const relTerm = picked.length === 1 ? picked[0] : MULTI + picked.join("\u0001");
  const [related, setRelated] = useState(false);
  useEffect(() => {
    if (!related || !compose) return;
    if (!picked.length) return closeUnpinned();
    const d = !docked && detail.wins.some((w) => !w.pinned) ? dataOf(relTerm) : undefined; // 창을 닫았으면 그만 따라간다
    if (d) openDetail(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relTerm]);
  if (!materials.length) return <Notice className="m-3">자료가 아직 없어요. 「자료 불러오기」로 뉴스를 찾아 넣어 주세요.</Notice>;
  if (materials.length < minDocs) return <Notice className="m-3" data-testid="wordmap-need-more">자료를 {minDocs}개 이상 모으면 낱말 지도가 생겨요. (지금 {materials.length}개)</Notice>;
  if (state.req !== request) return <p className="m-4 flex items-center gap-2 text-sm text-ink-3"><Spinner /> 함께 나온 말을 세는 중… <Elapsed typical="2~5초" /></p>;
  if (state.error || !data || !graph) return <Notice tone="bad" className="m-3">{state.error}</Notice>;
  if (!data.nodes.length) return <Notice className="m-3">자료에 두 번 넘게 나온 말이 아직 없어요. 자료를 더 넣어 주세요.</Notice>;
  const node = docked && selected ? dataOf(selected) : undefined;
  // 「c:글」 = 입력칸에 직접 친 지도에 없는 말
  const hitPool = data.nodes.flatMap((n) => n.hits);
  const pickedWords = picked.map((id) => (id.startsWith("c:") ? customWord(id.slice(2), hitPool) : data.nodes.find((n) => n.id === id))).filter((n) => !!n);
  // 「문장 만드는 중」 고른 낱말 배지 색 = 지도 구 색(진하기 tone 도 같이 섞는다)
  const colorOf: ColorOf = (id) => {
    const nodes = (groupedGraph ?? graph).nodes;
    const word = id.startsWith("c:") ? id.slice(2) : data.nodes.find((item) => item.id === id)?.text;
    const matching = data.nodes.find((item) => item.id === id || (word && [item.text, ...item.forms].includes(word)));
    const n = nodes.find((item) => item.id === matching?.id);
    if (!n?.color) return undefined;
    const circle = typeof document === "undefined" ? null : document.querySelector<SVGCircleElement>(`[data-testid="wordmap"] circle[data-sphere="${CSS.escape(n.id)}"]`);
    const tone = Math.round(Math.min(1, Math.max(0, n.tone ?? 1)) * 100), hex = /^#[0-9a-f]{6}$/i.test(n.color) ? n.color : "#d97757";
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) * (tone / 100) + [0x5d, 0x5d, 0x6b][(i - 1) / 2] * (1 - tone / 100));
    return { bg: circle?.style.fill || `color-mix(in oklab, ${n.color} ${tone}%, #5d5d6b)`, dark: (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 };
  };
  const addPick = (id: string) => {
    if (picked.includes(id)) return;
    if (picked.length >= 4) return toast({ message: "낱말은 4개까지 고를 수 있어요" });
    setPicked((cur) => [...cur, id]);
    track("wordsentence.word", { term: id, on: true, typed: true }, { stage: "analyze" });
  };
  return (
    <div
      className="@container h-full min-h-0 text-sm outline-none transition-shadow duration-200 focus-within:shadow-[inset_0_0_0_2px_rgba(217,119,87,.5)]"
      data-testid="wordmap"
      data-graph-keys
      tabIndex={0}
      // 어디든 한 번 누르면 이 칸에 초점 → 방향키·[ ] 가 먹는다
      onPointerDown={(e) => { if (!(e.target as HTMLElement).closest("input, textarea, button, [role=button]")) e.currentTarget.focus({ preventScroll: true }); }}
      onPointerUp={(e) => { if (e.target instanceof HTMLInputElement && e.target.type === "range") e.currentTarget.focus({ preventScroll: true }); }}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "f") { e.preventDefault(); e.stopPropagation(); searchRef.current?.focus(); searchRef.current?.select(); return; } // ⌘F = 낱말 찾기(지도에 초점이 있을 때)
        const t = e.target as HTMLElement;
        if (t.tagName === "INPUT" || t.tagName === "TEXTAREA") return;
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z") { if (undoMove()) { e.preventDefault(); e.stopPropagation(); } return; } // 바구니 ⌘Z(창 전체)까지 같이 되돌리지 않게
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.key === "0") { e.preventDefault(); resetLayout(); }
        if (e.key === "[" || e.key === "]") { e.preventDefault(); setPrefs({ ball: prefs.ball + (e.key === "]" ? 10 : -10) }); }
        if (e.key === "?") { e.preventDefault(); setHelpOpen((v) => !v); }
      }}
    >
      {/* 창이 넓으면 문장 목록은 오른쪽 칸, 좁으면 아래로 */}
      <div className="flex h-full min-h-0 flex-col overflow-hidden @[600px]:flex-row" style={{ background: "rgba(30,30,36,0.4)" }}>
        <div className="flex min-h-[140px] min-w-0 flex-1 flex-col overflow-hidden">
        <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
          {/* 지도 위에는 작은 단추 둘만(구·낱말을 가리지 않게). 범례는 지도 밖 아래에 펼친다 — 기본 접힘 */}
          <div className="absolute left-2 top-2 z-10 flex items-center gap-1 text-[12px] text-white">
            <button type="button" data-testid="wordmap-legend-toggle" onClick={() => setPrefs({ legendOpen: !prefs.legendOpen })} aria-expanded={prefs.legendOpen} aria-label="범례" title={prefs.legendOpen ? "범례 접기" : "범례 보기 (크기·진하기·색이 뜻하는 것) — 지도 아래에 펼쳐져요"} className={clsx("flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors duration-200 hover:bg-[#454552]", prefs.legendOpen ? "bg-[#D97757]" : "bg-[#292933]/90")}>🎨</button>
            <style>{"@keyframes wm-pulse{0%{box-shadow:0 0 0 0 rgba(217,119,87,.8)}100%{box-shadow:0 0 0 8px rgba(217,119,87,0)}}"}</style>
            {canCompose ? <button type="button" data-testid="wordmap-compose" onClick={() => {
              const on = !compose; setCompose(on); setTapHint(on); track("wordsentence.mode", { on }, { stage: "analyze" });
              // 12/17 사장님: 이미 고른 낱말(하나든 여럿이든)이 있으면 배지로 넣고 「관련 문장 보기」를 바로 연다
              const pre = multiIds.length ? multiIds : selected && !selected.startsWith(MULTI) ? [selected] : [];
              if (on && pre.length) { setPicked(pre); setTapHint(false); closeUnpinned(); setChooser(true); track("wordsentence.related", { words: pre, auto: true }, { stage: "analyze" }); }
            }} aria-pressed={compose} title={compose ? "문장 만드는 중 — 다시 누르면 끝나요 (고른 낱말은 남아요)" : "낱말을 골라 그 낱말이 모두 든 문장 만들기"} className={clsx("relative flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-bold transition-[background-color,box-shadow] duration-200", compose ? "bg-white text-[#C8643F] ring-2 ring-[#D97757] hover:bg-[#fff3ee]" : "bg-[#D97757] text-white shadow-[0_0_0_3px_rgba(217,119,87,0.35),0_4px_14px_rgba(217,119,87,0.6)] hover:bg-[#C8643F] animate-[pulse_1.6s_ease-in-out_3]")}>{compose ? pulseRing : null}<Pencil size={14} /> {compose ? "문장 만드는 중" : "문장 만들기"}</button> : null}
            <button type="button" data-testid="wordmap-help-toggle" onClick={() => setHelpOpen((v) => !v)} aria-expanded={helpOpen} aria-label="조작 안내" title="조작 안내 (키보드·마우스) · ? 키" className={clsx("flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors duration-200 hover:bg-[#454552]", helpOpen ? "bg-[#D97757] text-white" : "bg-[#292933]/90 text-gray-300")}><CircleHelp size={14} /></button>
            <span className="relative flex items-center">
              <Search size={13} aria-hidden className="pointer-events-none absolute left-2 text-gray-300" />
              <input ref={searchRef} type="search" data-testid="wordmap-search" value={query} placeholder="낱말 찾기 ⌘F" aria-label="낱말 찾기" title="낱말 찾기 (⌘F) — 띄어쓰기·조사는 신경 안 써도 돼요 · Enter·↓ 다음 · ↑ 앞 · Esc 원래 보기"
                onChange={(e) => { setQuery(e.target.value); setHitIdx(0); }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setQuery(""); setHitIdx(0); e.currentTarget.closest<HTMLElement>("[data-graph-keys]")?.focus({ preventScroll: true }); }
                  else if (e.key === "Enter" || e.key === "ArrowDown") { e.preventDefault(); stepHit(e.key === "Enter" && e.shiftKey ? -1 : 1); if (e.key === "Enter" && hit) track("analyze2.wordmap_search", { q: query, hits: hits.length }, { stage: "analyze" }); }
                  else if (e.key === "ArrowUp") { e.preventDefault(); stepHit(-1); }
                }}
                className="h-7 w-[7.5rem] rounded-full bg-[#292933]/90 pl-6 pr-2 text-[12.5px] text-white outline-none transition-[width,box-shadow] duration-200 placeholder:text-gray-400 focus:w-[10rem] focus:ring-2 focus:ring-[#D97757]" />
              {query.trim() ? <span data-testid="wordmap-search-count" aria-live="polite" className="ml-1 whitespace-nowrap rounded-full bg-[#292933]/90 px-1.5 py-0.5 tabular-nums text-gray-200">{hits.length ? `${Math.min(hitIdx, hits.length - 1) + 1}/${hits.length}` : "없음"}</span> : null}
            </span>
          </div>
          <AnimatePresence>
            {helpOpen ? (
              <motion.div data-testid="wordmap-help" data-wordmap-help role="dialog" aria-label="낱말 지도 조작 안내" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }} className="absolute right-2 top-11 z-20 max-h-[min(60%,22rem)] w-[min(250px,calc(100%-1rem))] overflow-auto rounded-[12px] bg-[#292933]/90 p-2.5 pr-8 text-[11px] leading-snug text-white shadow-xl">
                <button type="button" onClick={() => setHelpOpen(false)} aria-label="조작 안내 닫기" title="닫기 (Esc)" className="absolute right-2 top-2 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-gray-300 hover:bg-[#454552] hover:text-white"><X size={13} /></button>
                <p className="mb-1 text-[12px] font-semibold">⌨ 조작 안내</p>
                <ul className="space-y-0.5">
                  {HELP.filter(([, , only]) => !only || only === `${prefs.dimension}d` || (only === "edit" && canHide)).map(([keys, what]) => (
                    <li key={keys} className="flex gap-2"><span className="w-[6rem] shrink-0 font-semibold text-[#ffd6c7]">{keys}</span><span className="text-gray-200">{what}</span></li>
                  ))}
                </ul>
                <p className="mt-2 text-[11px] text-gray-400">키보드는 지도를 한 번 누른 뒤에 먹어요.</p>
              </motion.div>
            ) : null}
          </AnimatePresence>
          {/* 숨긴 낱말(오른쪽 위): 설정의 「뺀 낱말」과 같은 목록. 누르면 펼쳐서 낱말마다 되살리기 */}
          {canHide ? (
            <div data-testid="wordmap-hidden" className="absolute right-2 top-2 z-20 flex max-w-[60%] flex-col items-end gap-1 text-[11.5px] text-white">
              <div className="relative flex items-center gap-1.5">
                {/* 「내가 만든 문장」 칸은 12/17 사장님 지시로 없앰 — 그 문장들은 문장 바구니로 옮겨진다(StageWordMap) */}
                {undoTerm ? (
                  <button type="button" onClick={() => restore([undoTerm])} title={`「${undoTerm}」 숨기기 취소`} className="flex cursor-pointer items-center gap-1 rounded-full bg-[#D97757] px-2.5 py-1 font-semibold hover:bg-[#C8643F]">
                    <Undo2 size={12} /> 숨기기 취소
                  </button>
                ) : null}
                <button type="button" disabled={!hidden.length} onClick={() => setHiddenOpen((v) => !v)} aria-expanded={hiddenOpen && hidden.length > 0} title={hidden.length ? "숨긴 낱말 보기·되살리기 (텍스트 마이닝 설정의 「뺀 낱말」과 같아요)" : "숨긴 낱말이 없어요. 구를 오른쪽 마우스로 눌러 숨길 수 있어요"} className="flex cursor-pointer items-center gap-1 rounded-full bg-[#292933]/90 px-2.5 py-1 hover:bg-[#454552] disabled:cursor-default disabled:opacity-45 disabled:hover:bg-[#292933]/90">
                  <EyeOff size={12} /> 숨긴 낱말 {hidden.length}
                </button>
              </div>
              <AnimatePresence initial={false}>
                {hiddenOpen && hidden.length ? (
                  <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }} className="max-h-48 w-max max-w-full overflow-auto rounded-[12px] bg-[#292933]/95 p-2.5 shadow-lg">
                    <ul className="flex flex-wrap justify-end gap-1">
                      {hidden.map((t) => (
                        <li key={t} className="flex items-center gap-0.5 rounded-full bg-[#454552] py-0.5 pl-2 pr-0.5">
                          {t}
                          <button type="button" onClick={() => restore([t])} aria-label={`${t} 되살리기`} title="되살리기" className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full hover:bg-[#5a5a68]"><X size={11} /></button>
                        </li>
                      ))}
                    </ul>
                    <label className="mt-2 flex cursor-pointer items-center justify-end gap-1.5 border-t border-[#454552] pt-2">
                      <input type="checkbox" checked={prefs.bridge} onChange={(e) => setPrefs({ bridge: e.target.checked })} className="h-3.5 w-3.5 cursor-pointer accent-[#D97757]" /> 숨긴 낱말을 거친 연결 보이기
                    </label>
                    {prefs.bridge ? (
                      <div role="radiogroup" aria-label="연결 보이는 방식" className="mt-1 flex justify-end gap-1">
                        {([[true, "작은 점으로 남기기"], [false, "이어 주는 선"]] as const).map(([v, label]) => (
                          <button key={label} type="button" role="radio" aria-checked={prefs.dots === v} onClick={() => setPrefs({ dots: v })} className={clsx("cursor-pointer rounded-full px-2 py-0.5 transition-colors duration-200", prefs.dots === v ? "bg-[#D97757] font-semibold" : "bg-[#454552] hover:bg-[#5a5a68]")}>{label}</button>
                        ))}
                      </div>
                    ) : null}
                    <button type="button" onClick={() => { restore("all"); setHiddenOpen(false); }} className="mt-2 block w-full cursor-pointer rounded-full px-2 py-0.5 text-right text-gray-300 hover:bg-[#454552] hover:text-white">모두 되살리기</button>
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </div>
          ) : null}
          {menu ? createPortal(
            <div data-wordmap-menu role="menu" aria-label={`「${menu.text}」 메뉴`} className="fixed z-[61] min-w-[170px] rounded-[12px] border border-[#5a5a68] bg-[#292933] p-1 text-[13px] text-white shadow-2xl" style={{ left: Math.min(menu.x, window.innerWidth - 190), top: Math.min(menu.y, window.innerHeight - 160) }}>
              {menu.ghost ? (
                <>
                  <p className="px-2.5 py-1 text-[12px] text-gray-300">숨긴 낱말 「{menu.text}」</p>
                  <button type="button" role="menuitem" onClick={() => { restore([menu.text]); setMenu(null); }} className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[#454552]">↩ 되살리기</button>
                </>
              ) : (
              <>
              <button type="button" role="menuitem" onClick={() => { hide(menu.id, menu.text); setMenu(null); }} className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[#454552]">🙈 이 낱말 보지 않기</button>
              {pins.has(menu.id) ? <button type="button" role="menuitem" onClick={() => { pin(menu.id, null); setMenu(null); }} className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[#454552]">📌 고정 풀기</button> : null}
              <button type="button" role="menuitem" onClick={() => { go(menu.id); setMenu(null); }} className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[#454552]">📄 이 낱말 문장 보기</button>
              {example ? null : <button type="button" role="menuitem" onClick={() => { setMenu(null); openSettings(); }} className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[#454552]">⚙ 설정에서 보기</button>}
              </>
              )}
            </div>,
            document.body,
          ) : null}
          {/* 보기 설정(차원·묶음 수·구 크기): 「⚙ 보기 설정」을 누르면 펼친다 — 기본 접힘, 펼침 상태는 학생별로 기억 */}
          <div ref={barRef} className="absolute bottom-3 right-16 z-10 flex max-w-[calc(100%-5rem)] flex-col items-end gap-1.5 text-[11.5px] text-white">
          <AnimatePresence initial={false}>
          {prefs.settingsOn ? (
          <motion.div key="bar" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.2 }} data-testid="wordmap-ball" className="flex max-w-full flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[14px] bg-[#292933]/90 px-3 py-1.5" title="구 크기 ( [ 줄이기 · ] 키우기 )">
            <label title="2D는 평면 이동, 3D는 회전해요. 4차원에 해당하는 데이터가 없어 제공하지 않아요." className="flex items-center gap-1">차원 2D<input type="range" min={2} max={3} step={1} value={prefs.dimension} onChange={(e) => setPrefs({ dimension: Number(e.target.value) as 2 | 3 })} aria-label="차원" className="w-12 cursor-pointer accent-[#D97757]" />3D</label>
            <label title={`함께 나온 연결이 촘촘한 낱말끼리 묶어요. 끄기 · 자동(묶음이 가장 또렷한 수) · 2~8개${grouping && !grouping.few ? ` — 또렷함(모듈성) ${grouping.q.toFixed(3)}` : ""}`} className="flex items-center gap-1">묶음 수 <input type="range" min={0} max={8} step={1} data-scale="v2" value={prefs.groups === "auto" ? 1 : prefs.groups} onChange={(e) => { const x = Number(e.target.value); setPrefs({ groups: x === 1 ? "auto" : x }); }} aria-label="묶음 수" aria-valuetext={!prefs.groups ? "끄기" : prefs.groups === "auto" ? `자동${grouping && !grouping.few ? `(${grouping.k}개)` : ""}` : `${prefs.groups}개`} className="w-16 cursor-pointer accent-[#D97757]" /><span className="tabular-nums">{!prefs.groups ? "끄기" : grouping && grouping.few ? <span data-testid="wordmap-groups-note" className="text-gray-300">낱말이 {MIN_GROUP_WORDS}개보다 적어 묶지 않아요</span> : prefs.groups === "auto" ? `자동(k=${grouping && !grouping.few ? grouping.k : "–"})` : prefs.groups}</span></label>
            {topics.length && prefs.groups ? <label title="구의 색이 나타내는 기준">색 기준 <select aria-label="색 기준" value={prefs.colorBy} onChange={(e) => setPrefs({ colorBy: e.target.value as "topic" | "group" })} className="cursor-pointer bg-[#292933]"><option value="topic">주제</option><option value="group">묶음</option></select></label> : null}
            <span className="flex items-center gap-1.5"><label className="flex items-center gap-1.5">
              구 크기
              <input type="range" min={30} max={200} step={10} value={prefs.ball} onChange={(e) => setPrefs({ ball: Number(e.target.value) })} aria-label="구 크기" className="w-20 cursor-pointer accent-[#D97757]" />
            </label>
            <input
              type="number" min={30} max={200} step={10} aria-label="구 크기 퍼센트"
              value={ballText ?? prefs.ball}
              onChange={(e) => setBallText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { setPrefs({ ball: Number(ballText ?? prefs.ball) }); setBallText(null); } }}
              onBlur={() => { if (ballText !== null) { setPrefs({ ball: Number(ballText) }); setBallText(null); } }}
              className="w-12 rounded-md border border-[#5a5a68] bg-[#1e1e24] px-1 py-0.5 text-right tabular-nums"
            />%
            <button type="button" disabled={prefs.ball === BALL_DEFAULT} onClick={() => setPrefs({ ball: BALL_DEFAULT })} title="구 크기를 처음으로" className="cursor-pointer rounded-full px-1.5 py-0.5 hover:bg-[#454552] disabled:cursor-default disabled:opacity-40">{BALL_DEFAULT}%</button></span>
            <button type="button" role="switch" aria-checked={prefs.nodeDrag} data-testid="wordmap-node-drag" onClick={() => { const on = !prefs.nodeDrag; setPrefs({ nodeDrag: on }); track("analyze2.wordmap_focus_mode", { on }, { stage: "analyze" }); }} title={focusOn ? "선택 노드 확대 켜짐: 구를 누르면 그 낱말을 가운데로 확대(가운데를 다시 누르면 앞 보기로) · 구를 끌면 그 자리에 고정(📌, ⌘Z)" : compose ? (prefs.nodeDrag ? "문장 만들기 중이라 잠시 꺼졌어요 — 문장 만들기를 끝내면 다시 켜져요" : "꺼짐 — 눌러 켜 두면 문장 만들기를 끝낸 뒤 켜져요") : "선택 노드 확대 꺼짐: 구를 누르면 그 낱말 문장 보기"} className={clsx("relative flex cursor-pointer items-center gap-1.5 rounded-full px-1", compose && "opacity-50")}>
              {focusOn ? pulseRing : null}선택 노드 확대
              <span className={clsx("relative h-4 w-7 rounded-full transition-colors duration-200", prefs.nodeDrag ? "bg-[#D97757]" : "bg-[#5a5a68]")}><span className={clsx("absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all duration-200", prefs.nodeDrag ? "left-3.5" : "left-0.5")} /></span>
            </button>
          </motion.div>
          ) : null}
          </AnimatePresence>
          <button type="button" data-testid="wordmap-settings-toggle" onClick={() => setPrefs({ settingsOn: !prefs.settingsOn })} aria-expanded={prefs.settingsOn} title={prefs.settingsOn ? "보기 설정 접기" : "보기 설정 펼치기 (차원 · 묶음 수 · 구 크기 · 선택 노드 확대)"} className="flex cursor-pointer items-center gap-1 rounded-full bg-[#292933]/90 px-3 py-1.5 hover:bg-[#454552]">
            ⚙ 보기 설정 <ChevronDown size={13} className={clsx("transition-transform duration-200", prefs.settingsOn && "rotate-180")} />
          </button>
          </div>
          <Graph
            data={groupedGraph ?? graph}
            dimension={prefs.dimension}
            label="낱말 지도"
            sphere
            ballScale={prefs.ball / 100}
            nodeDrag={focusOn}
            focusMode={focusOn}
            pins={pins}
            onPin={(id, at, from) => { const was = pins.get(id); pin(id, at, was && !was.loose ? was : { ...from, loose: true }); track("analyze2.wordmap_pin", { term: id }, { stage: "analyze" }); }}
            onReset={resetLayout}
            resetKey={resetKey}
            fitInset={fitInset}
            faded={searchFaded ?? faded}
            seek={hit?.id ?? null}
            picked={compose ? pickedSet : multiIds.length ? new Set(multiIds) : undefined}
            onContext={canHide ? (n, x, y) => setMenu({ id: n.id, text: n.text, x, y, ghost: n.ghost }) : undefined}
            selected={selected}
            select={(n) => {
              if (n.ghost) {
                // 숨긴 낱말 자리의 작은 점: 이름과 「되살리기」
                const r = document.querySelector(`[data-testid=wordmap] circle[data-sphere="${CSS.escape(n.id)}"]`)?.getBoundingClientRect();
                return setMenu({ id: n.id, text: n.text, x: r ? r.right : 0, y: r ? r.bottom : 0, ghost: true });
              }
              if (compose) {
                setTapHint(false);
                if (!picked.includes(n.id) && picked.length >= 4) return toast({ message: "낱말은 4개까지 고를 수 있어요" });
                setPicked((cur) => (cur.includes(n.id) ? cur.filter((x) => x !== n.id) : [...cur, n.id]));
                track("wordsentence.word", { term: n.id, on: !picked.includes(n.id) }, { stage: "analyze" });
                return;
              }
              if (modRef.current && selected) {
                // Ctrl·⌘ + 누르기: 고른 낱말에 넣거나 빼기(4개까지). 1개가 남으면 보통 상세로
                const base = multiIds.length ? multiIds : [selected];
                const next = base.includes(n.id) ? base.filter((x) => x !== n.id) : [...base, n.id];
                if (next.length > 4) return toast({ message: "낱말은 4개까지 함께 볼 수 있어요" });
                if (!next.length) return back();
                go(next.length === 1 ? next[0] : MULTI + next.join("\u0001"));
                track("analyze2.wordmap_multi", { terms: next }, { stage: "analyze" });
                return;
              }
              go(n.id);
              track("analyze2.wordmap_node", { term: n.id }, { stage: "analyze" });
            }}
            onBackground={() => {
              if (!selected) return;
              back();
              track("analyze2.wordmap_back", { via: "background" }, { stage: "analyze" });
            }}
          />
          <AnimatePresence>
            {!compose && selected && !multiIds.length ? (
              <motion.p key="multi-hint" data-testid="wordmap-multi-hint" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="pointer-events-none absolute inset-x-0 top-[50px] z-10 mx-auto w-fit max-w-[92%] rounded-full bg-[#D97757] px-3.5 py-1.5 text-center text-[14px] font-bold text-white shadow-lg">
                💡 ⇧ 또는 ⌘(Ctrl)를 누른 채 다른 낱말도 누르면, 고른 낱말이 모두 든 기사·문장만 볼 수 있어요
              </motion.p>
            ) : null}
            {compose ? <PickBar key="pickbar" words={pickedWords} colorOf={colorOf} all={data.nodes} onAdd={addPick} onAddText={(t) => addPick(`c:${t}`)} onRemove={(id) => setPicked((cur) => cur.filter((x) => x !== id))} onClear={() => setPicked([])} hidden={offstage} onClose={() => { setCompose(false); setTapHint(false); }} onRelated={() => { closeUnpinned(); setRelated(false); setChooser(true); track("wordsentence.related", { words: pickedWords.map((w) => w.text) }, { stage: "analyze" }); }} below={tapHint ? <span data-testid="wordmap-compose-hint" className="pointer-events-none absolute left-1 top-full mt-2 flex items-center gap-1 rounded-full bg-[#292933] px-2.5 py-1 text-[11.5px] font-semibold text-[#ffb59a] shadow-lg ring-1 ring-[#D97757] animate-[wm-pulse_1.4s_ease-out_infinite] motion-reduce:animate-none"><ArrowDown size={13} aria-hidden className="animate-bounce motion-reduce:animate-none" />낱말 구 아무거나 눌러 보세요</span> : null} /> : null}
          </AnimatePresence>
          {chooser ? <SentenceChooser baskets={baskets} placedOf={placedOf} onPut={(h, b) => onPut(h, b as B)} onPutText={onPutText ? (t, b, k) => onPutText(t, b as B, k) : undefined} colorOf={colorOf} open={chooser} onClose={() => setChooser(false)} words={pickedWords} byId={byId} question={question ?? ""} onRemoveWord={(id) => setPicked((cur) => cur.filter((x) => x !== id))} /> : null}
        </div>
        {data.notice ? <p data-testid="wordmap-notice" role="status" title={data.notice} className="shrink-0 truncate border-t border-[#454552] bg-[#3a3326] px-3 py-1.5 text-[12px] text-[#ffd166]">ⓘ {data.notice}</p> : null}
        <Collapse open={prefs.legendOpen} className="shrink-0">
          <div data-testid="wordmap-legend" className="relative flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#454552] bg-[#292933] py-2 pl-3.5 pr-10 text-[11.5px] text-white">
                <span className="flex items-center gap-1" title="영향력 = 많이 나오고 개성이 높은 말일수록 커요">
                  <span className="inline-block h-2 w-2 rounded-full bg-gray-300" /><span className="inline-block h-3.5 w-3.5 rounded-full bg-gray-300" /> 크기 = 영향력
                </span>
                <span className="flex items-center gap-1" title="낱말 개성 = 몇몇 자료에만 나오는 말일수록 진해요">
                  <span className="inline-block h-3 w-3 rounded-full bg-[#56B4E9]/35" /><span className="inline-block h-3 w-3 rounded-full bg-[#56B4E9]" /> 진하기 = 낱말 개성
                </span>
                {question ? <span><span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-[#ffd166] align-middle" /> 내 질문에 있는 말</span> : null}
                {hasBridge ? <span data-testid="wordmap-legend-bridge" title="숨긴 낱말에 함께 붙어 있던 낱말끼리 이은 선이에요"><span className="mr-1 inline-block w-5 border-t-2 border-dotted border-gray-400 align-middle" />가는 점 선 = 숨긴 낱말을 거친 연결</span> : null}
                {hasSemantic ? <span data-testid="wordmap-legend-semantic" title="같은 문장에 같이 나오지 않아도 뜻이 가까운 말끼리 이은 선이에요"><span className="mr-1 inline-block w-5 border-t-2 border-dashed border-gray-300 align-middle" />점선 = 뜻이 가까운 말</span> : null}
                {topics.length && (!prefs.groups || prefs.colorBy === "topic") ? (
                  <span data-testid="wordmap-legend-topics" className="flex basis-full flex-wrap items-center gap-1">
                    <span className="text-gray-300">색 = 주제</span>
                    {topics.map((t, i) => (
                      <button key={t.id} type="button" aria-pressed={topicFocus === t.id} onClick={() => setTopicFocus(topicFocus === t.id ? null : t.id)} title={topicFocus === t.id ? "한 번 더 누르면 모두 보여요" : "이 주제 낱말만 또렷하게"} className={clsx("flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 transition-colors duration-200", topicFocus === t.id ? "bg-white/20 font-semibold" : "hover:bg-[#454552]")}>
                        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: TOPIC_COLORS[i % TOPIC_COLORS.length] }} /> {t.name}
                      </button>
                    ))}
                  </span>
                ) : null}
            <button type="button" onClick={() => setPrefs({ legendOpen: false })} aria-label="범례 접기" title="범례 접기" className="absolute right-2 top-1.5 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-gray-300 hover:bg-[#454552] hover:text-white"><X size={13} /></button>
          </div>
        </Collapse>
        </div>
        {/* 「붙이기」: 상세를 지도 창 안 칸에. 「떼기」(기본): 따로 떠 있는 창(WordDetailWindows)이라 지도가 창을 다 쓴다 */}
        {docked ? (
        <aside className={clsx("w-full shrink-0 overflow-auto bg-[#292933] p-3.5 text-white transition-[max-height] duration-200 @[600px]:max-h-none @[600px]:w-[300px]", node ? "max-h-[55%]" : "max-h-[30%]")} aria-label="고른 말이 든 문장">
          {/* 낱말을 고르거나 돌아갈 때 0.2초로 바뀐다 */}
          <AnimatePresence mode="wait" initial={false}>
          <motion.div key={node?.term ?? ""} initial={{ opacity: 0, x: node ? 10 : -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            {node ? (
              <button type="button" data-testid="wordmap-back" onClick={() => { back(); track("analyze2.wordmap_back", { via: "button" }, { stage: "analyze" }); }} title="앞 화면으로 돌아가기 (Esc · 지도의 빈 곳을 눌러도 돼요)" className="flex cursor-pointer items-center gap-1 rounded-full bg-[#454552] px-3 py-1 text-[12.5px] font-semibold hover:bg-[#5a5a68]">
                <ArrowLeft size={13} /> 돌아가기
              </button>
            ) : null}
            <button type="button" data-testid="wordmap-undock" onClick={() => { setDocked(false); setTrail([]); if (node) openDetail(node); track("analyze2.detail_window", { action: "undock" }, { stage: "analyze" }); }} title="상세 보기를 따로 떠 있는 창으로 떼기" className="ml-auto flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[12px] text-gray-200 hover:bg-[#454552]">
              <SquareArrowOutUpRight size={13} /> 떼기
            </button>
          </div>
          {!node ? (
            <p className="text-[12.5px] text-gray-300">구를 눌러 보세요. 그 말이 든 실제 문장을 읽고 분류할 수 있어요.</p>
          ) : (
            <>
              <p className="text-[15px] font-semibold">「{node.text}」</p>
              <DetailBody d={node} ctx={liveCtx} onGo={go} />
            </>
          )}
          </motion.div>
          </AnimatePresence>
        </aside>
        ) : null}
      </div>
    </div>
  );
}

/*
 * 낱말 지도 떠 있는 창(PIP 모니터처럼): 2.0 화면 오른쪽 아래에 기본으로 뜬다.
 * 머리를 끌면 이동, 왼쪽·위 가장자리와 왼쪽 위 모서리를 끌면 크기 조절. ⤢ 크게(가운데 큰 창) · — 최소화(알약) · ✕ 닫기(다시 열기 알약).
 * 위치·크기·상태는 학생별로 이 브라우저에 기억한다(예시 창은 예시 학생 키라 따로).
 */
type WinMode = "win" | "big" | "min" | "closed";
type Win = { r: number; b: number; w: number; h: number; mode: WinMode; /** 학생이 직접 끌어 옮기거나 크기를 바꿨으면 true — 그 자리를 지킨다. 아니면 늘 기본 자리(DEFAULT_WIN) */ user?: true };
/** 「텍스트 마이닝 설정」 탭이 열리면 창을 알약으로 접고(FOLD), 자료 찾기로 돌아오면 접기 전 모양으로 되돌린다(UNFOLD) */
export const WORDMAP_FOLD = "wordmap:fold";
export const WORDMAP_UNFOLD = "wordmap:unfold";
const MIN_W = 300;
const MIN_H = 220;
// 오른쪽 아래 「예시 보기 · 읽기 전용」 띠(높이 28px)·알림 위로 띄운다
// 기본 자리·크기: ④ 바구니(data-testid=basket-aside) 왼쪽 빈 곳 안에서 가장 크게(최대 560×420), 왼쪽 아래.
// 바구니가 옆에 없으면(조직하기·좁은 화면) 옛 기본값. 저장된 값이 없을 때만 쓰고, 화면 크기가 바뀌면 다시 계산한다.
const basketLeft = () => {
  if (typeof document === "undefined") return 0;
  const r = document.querySelector("[data-testid=basket-aside]")?.getBoundingClientRect();
  // 분석 → 조직·표현으로 가도 지도 자리·크기는 그대로: 바구니가 없는 단계는 마지막으로 본 바구니 자리를 쓴다
  if (r && r.width > 0) keptBasketLeft = r.left > window.innerWidth / 2 ? Math.round(r.left) : 0;
  return keptBasketLeft;
};
let keptBasketLeft = 0;
const FLOAT_WIN = (): Win => {
  if (typeof window === "undefined") return { r: 16, b: 48, w: 420, h: 320, mode: "win" };
  const W = window.innerWidth, H = window.innerHeight, bl = basketLeft();
  const mode: WinMode = W < 900 ? "min" : "win";
  // 문장 바구니가 아래쪽 넓은 떠 있는 창이면 그 위에 앉는다(12/17)
  const fb = document.querySelector("[data-testid=basket-float]")?.getBoundingClientRect();
  if (fb && fb.height > 0 && fb.top > H / 2) return { r: 16, b: Math.round(H - fb.top + 12), w: 420, h: Math.max(MIN_H, Math.min(320, fb.top - 100)), mode };
  if (!bl) return { r: 16, b: 48, w: 420, h: 320, mode };
  const w = Math.min(560, bl - 32), h = Math.min(420, H - 48 - 100);
  return { r: W - (bl - 16), b: 48, w: Math.max(w, MIN_W), h: Math.max(h, MIN_H), mode: w < MIN_W ? "min" : mode };
};

// 기본 자리 = 항상 오른쪽 아래(12/14 사장님 「낱말지도는 오른쪽에 계속 유지」). 관련 문장·예시 문장 창은 지도 왼쪽(besideMap)
const DEFAULT_WIN = FLOAT_WIN;
function parseWin(raw: string): Win {
  try {
    const v = JSON.parse(raw || "null") as Partial<Win> | null;
    if (v && typeof v.r === "number" && typeof v.b === "number" && typeof v.w === "number" && typeof v.h === "number" && ["win", "big", "min", "closed"].includes(v.mode as string)) return v as Win;
  } catch {}
  return DEFAULT_WIN();
}
/** 화면 밖으로 나가지 않게 */
function fit(v: Win): Win {
  const W = window.innerWidth, H = window.innerHeight;
  const w = Math.min(Math.max(v.w, MIN_W), W - 16), h = Math.min(Math.max(v.h, MIN_H), H - 80);
  return { ...v, w, h, r: Math.min(Math.max(v.r, 0), W - w), b: Math.min(Math.max(v.b, 0), H - h) };
}
const winSubs = new Set<() => void>();
const subscribeWin = (f: () => void) => {
  winSubs.add(f);
  window.addEventListener("resize", f);
  return () => {
    winSubs.delete(f);
    window.removeEventListener("resize", f);
  };
};

export function FloatingWordMap<B extends string>(props: Parameters<typeof WordMap<B>>[0] & { headerExtra?: React.ReactNode }) {
  const { headerExtra, ...mapProps } = props;
  const { viewer } = useRoomCtx();
  const exampleView = useExampleLive();
  const key = `wordmapWin:${viewer.id}`;
  // 저장값 + 창 크기(창 크기가 바뀌면 다시 맞춘다). 서버 렌더에서는 null → 아무것도 안 그림
  const snap = useSyncExternalStore(subscribeWin, () => `${localStorage.getItem(key) ?? ""}\n${window.innerWidth}x${window.innerHeight}x${basketLeft()}x${Math.round(document.querySelector("[data-testid=basket-float]")?.getBoundingClientRect().top ?? 0)}`, () => null);
  const [live, setLive] = useState<Win | null>(null); // 끄는 동안만
  const stored = snap === null ? null : parseWin(snap.split("\n")[0]);
  const win = stored === null ? null : fit(live ?? (stored.user ? stored : { ...DEFAULT_WIN(), mode: stored.mode }));
  const setWin = (next: Win, log?: string) => {
    try { localStorage.setItem(key, JSON.stringify(next)); } catch {}
    winSubs.forEach((f) => f());
    if (log) track("analyze2.wordmap_window", { action: log }, { stage: "analyze" });
  };
  // 알약도 끌어 옮긴다(자기 자리를 따로 기억). 낱말 지도는 방향키를 쓰므로 ⌥+방향키 이동은 넣지 않는다.
  const [pillFAttach, pillF] = useFloatDrag("wordmap-pill", { keys: false });
  // 설정의 「자리 모두 처음으로」: 창 자리·크기를 기본으로(펼침 상태는 그대로)
  useEffect(() => {
    const f = () => {
      try { localStorage.setItem(key, JSON.stringify({ ...DEFAULT_WIN(), mode: parseWin(localStorage.getItem(key) ?? "").mode })); } catch {}
      winSubs.forEach((g) => g());
    };
    window.addEventListener(FLOAT_RESET, f);
    return () => window.removeEventListener(FLOAT_RESET, f);
  }, [key]);
  // 설정 탭을 열기 직전에 창(win·big)만 알약으로 접어 둔다(신호는 탭이 바뀌기 전에 온다 — 바뀐 뒤엔 바구니가 숨어 기본 자리가 다시 계산된다).
  // 학생이 이미 접었거나 닫은 상태면 건드리지 않는다. 돌아올 때는 「우리가 접은 것」이고 아직 알약이면 접기 직전 자리·크기 그대로 펼친다
  // (설정 안에서 학생이 직접 펼쳤으면 그대로 둔다). 학생이 최소화 → 펼치기를 한 것과 같은 저장이라 기본 자리 재계산은 그때부터 멈춘다.
  const shown = useRef<Win | null>(null);
  useEffect(() => {
    shown.current = win;
  });
  const folded = useRef<Win | null>(null);
  useEffect(() => {
    const put = (next: Win, log: string) => {
      try { localStorage.setItem(key, JSON.stringify(next)); } catch {}
      winSubs.forEach((g) => g());
      track("analyze2.wordmap_window", { action: log }, { stage: "analyze" });
    };
    const fold = () => {
      const cur = shown.current;
      if (!cur || (cur.mode !== "win" && cur.mode !== "big")) return;
      folded.current = cur;
      put({ ...cur, mode: "min" }, "auto_fold");
    };
    const unfold = () => {
      const was = folded.current;
      folded.current = null;
      if (was && parseWin(localStorage.getItem(key) ?? "").mode === "min") put(was, "auto_unfold");
    };
    window.addEventListener(WORDMAP_FOLD, fold);
    window.addEventListener(WORDMAP_UNFOLD, unfold);
    return () => {
      window.removeEventListener(WORDMAP_FOLD, fold);
      window.removeEventListener(WORDMAP_UNFOLD, unfold);
    };
  }, [key]);
  if (!win) return null;
  const hide = !!props.offstage;

  /** 끌기: move = 위치, 나머지 = 왼쪽(dx)·위(dy) 가장자리로 크기 조절(오른쪽 아래 모서리는 그대로) */
  const drag = (kind: "move" | "left" | "top" | "corner") => (e: RPointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    const start = { x: e.clientX, y: e.clientY, ...win };
    let last: Win = win;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
      const next = kind === "move" ? { ...start, r: start.r - dx, b: start.b - dy } : { ...start, w: kind === "top" ? start.w : start.w - dx, h: kind === "left" ? start.h : start.h - dy };
      last = fit({ r: next.r, b: next.b, w: next.w, h: next.h, mode: start.mode, user: true });
      setLive(last);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setWin(last, kind === "move" ? "move" : "resize");
      setLive(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  const big = win.mode === "big";
  const iconBtn = "pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-gray-200 hover:bg-[#454552] hover:text-white";
  // 알약은 처음에 오른쪽 아래 구석(창 자리는 기억해 두었다가 펼칠 때 돌아간다). 끌어 옮기면 그 자리를 기억한다
  const pillStyle = { right: FLOAT_WIN().r, bottom: FLOAT_WIN().b, ...pillF.style };

  return createPortal(
    <div hidden={hide}>
    <AnimatePresence mode="wait" initial={false}>
      {win.mode === "min" || win.mode === "closed" ? (
        <motion.button
          key="pill"
          type="button"
          data-testid="wordmap-pill"
          ref={pillFAttach}
          {...pillF.handle}
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.9 }}
          transition={{ duration: 0.2 }}
          onClick={() => setWin({ ...win, mode: "win" }, win.mode === "min" ? "restore" : "reopen")}
          className={clsx("fixed z-[45] touch-none whitespace-nowrap rounded-full px-5 py-2.5 text-[14px] font-semibold shadow-lg", pillF.dragging ? "cursor-grabbing" : "cursor-pointer", win.mode === "min" ? "bg-[#D97757] px-6 py-3 text-[15.5px] font-bold text-white shadow-[0_6px_22px_rgba(217,119,87,.55)] ring-[3px] ring-white hover:bg-[#C8643F]" : "border border-line bg-surface text-ink-2 hover:bg-paper-2")}
          style={pillStyle}
          title={`${win.mode === "min" ? "낱말 지도 펼치기" : "낱말 지도 다시 열기"} · 끌어서 옮겨요 · 오른쪽 클릭: 처음 자리로`}
        >
          🕸 낱말 지도 {win.mode === "min" ? "펼치기 ▴" : "열기"}
        </motion.button>
      ) : (
        <motion.section
          key="win"
          role="dialog"
          aria-label="낱말 지도"
          data-testid="wordmap-window"
          initial={{ opacity: 0, y: 12, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.97 }}
          transition={{ duration: 0.2 }}
          className={clsx("fixed rounded-2xl shadow-2xl", big ? "z-[58]" : "z-[45]")}
          style={big ? { left: "4vw", top: "7vh", width: "92vw", height: "86vh" } : { right: win.r, bottom: win.b, width: win.w, height: win.h, transformOrigin: "bottom right" }}
        >
          {!big ? (
            <>
              {/* 크기 조절 손잡이: 둥근 모서리에 잘리지 않게 창 테두리 바깥쪽으로 조금 걸친다 */}
              <div aria-hidden onPointerDown={drag("left")} className="absolute inset-y-4 -left-1.5 z-20 w-3 cursor-ew-resize" />
              <div aria-hidden onPointerDown={drag("top")} className="absolute inset-x-4 -top-1.5 z-20 h-3 cursor-ns-resize" />
              <div aria-hidden onPointerDown={drag("corner")} className="absolute -left-1.5 -top-1.5 z-30 h-5 w-5 cursor-nwse-resize" />
            </>
          ) : null}
          <div className={clsx("flex h-full flex-col overflow-hidden rounded-2xl border border-[#454552] transition-colors duration-200", big ? "bg-[#1e1e24]/85 backdrop-blur-md" : "bg-[#1e1e24]/40")}>{/* 크게 모드는 뒤 화면이 비쳐 어지러우니 거의 불투명 + 뒤 흐림, 작은 창은 바구니가 비치게 */}
            <header onPointerDown={big ? undefined : drag("move")} onDoubleClick={() => setWin({ ...win, mode: big ? "win" : "big" }, big ? "shrink" : "enlarge")} className={clsx("flex shrink-0 items-center gap-1 bg-[#292933] py-1.5 pl-3.5 pr-1.5 text-white select-none", !big && "cursor-move")}>
              <p className="min-w-0 flex-1 truncate text-[13px] font-semibold" title="자료에서 같은 문장에 함께 나온 말">🕸 낱말 지도 <span className="font-normal text-gray-300">· 함께 나온 말</span></p>
              {headerExtra}
              {!exampleView ? <button type="button" className={clsx(iconBtn, "w-auto gap-1 px-2 text-[12px]")} onClick={openSettings} title="텍스트 마이닝 설정 열기" aria-label="설정"><Settings size={14} /> 설정</button> : null}
              <button type="button" className={iconBtn} onClick={() => setWin({ ...win, mode: big ? "win" : "big" }, big ? "shrink" : "enlarge")} title={big ? "작게 (원래 자리로)" : "크게 (가운데 큰 창)"} aria-label={big ? "작게" : "크게"}>{big ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</button>
              <button type="button" className={iconBtn} onClick={() => setWin({ ...win, mode: "min" }, "minimize")} title="최소화" aria-label="최소화"><Minus size={15} /></button>
              <button type="button" className={iconBtn} onClick={() => setWin({ ...win, mode: "closed" }, "close")} title="닫기" aria-label="닫기"><X size={15} /></button>
            </header>
            <div className="min-h-0 flex-1 bg-transparent">
              <WordMap {...mapProps} />
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
    </div>,
    document.body,
  );
}
