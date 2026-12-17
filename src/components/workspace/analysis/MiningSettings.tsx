"use client";

import { Ban, Brain, ChevronDown, ChevronRight, CircleHelp, Eye, EyeOff, Layers, Maximize2, Minimize2, RotateCcw, Sigma, Table2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Hint } from "./Hint";
export { Hint } from "./Hint";
import { api, ClientApiError } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import { FEATURE_LOCKED } from "@/lib/stages";
import { useToast } from "../../toast";
import { Button, Collapse, Modal, Notice, Spinner, clsx } from "../../ui";
import { useRoomCtx } from "../context";
import { useScopedMaterials } from "../Space";
import { useMyQuestions } from "../stages/Analyze2Stage";
import { Graph, type Link, type Node } from "./ThoughtMap";
import { MIN_GROUP_WORDS, SPHERE_COLORS, TOPIC_COLORS as MAP_TOPIC_COLORS, graphGroupLevels } from "./WordMap";
import { Canvas, LAYOUT_GAP as G, ToolPalette, WindowFrame, extentOf, useLayout, type Layout, type Win } from "./Workspace";

/*
 * 텍스트 마이닝 설정(모둠별) — 자료 분석하기 1.0의 CODAP식 작업대와 같은 틀(위 도구 띠 · 왼쪽 도구 막대 · 점 격자 바탕 위 창).
 * 창: 낱말 표(한 줄 = 낱말 하나, 열 머리로 정렬, 열 머리에서 바로 기준·계수 조정) · 낱말 지도 미리보기(점 그림) · 뺀 낱말.
 * 값을 바꾸면 곧바로 표가 다시 정렬되고 흐려진다(저장 전 미리보기). 「적용」을 눌러야 모둠에 저장된다.
 */
type Settings = { method: "tfidf" | "lda" | "deep"; ratio: number; min: number; a: number; b: number; exclude: string[]; show: string[]; hide: string[]; merge: boolean; noise: boolean; top: number; phraseShare: number; phraseBoost: number; topics: number; seed: number; ldaAlpha: number; ldaEta: number; ldaMinDf: number; ldaLambda: number; byQuestion: boolean; longPhrase: number };
/** deepAllowed: 선생님이 반 설정에서 「텍스트 마이닝 딥러닝」을 켰나(기본 꺼짐 — 꺼지면 딥러닝 카드 🔒) */
type Saved = { settings: Settings; prev: Settings | null; defaults: Settings; deepAllowed?: boolean };
type Status = "map" | "rank" | "hidden" | "below" | "excluded" | "folded" | "noise";
type Row = { text: string; kind: string; count: number; total: number; distinctiveness: number; influence: number; status: Status; rank: number | null; into: string | null; topic?: number | null; words?: number; /** 낱말 개성을 이 자료 안에서 순위 백분위(0~1)로 늘린 표시값 */ dn?: number };
type Side = { /** 분석 서버가 「보이기·숨기기」(show·hide)를 아는 판이면 true — 옛 서버면 단추를 숨긴다 */ pins?: boolean; nodes: { id?: string; text: string }[]; links?: { source: string; target: string; w: number; semantic?: boolean }[]; table: Row[]; top: number; phraseStages?: { all: number; twoPlus: number; kept: number; afterNoise: number; afterFold: number; onMap: number; longAll: number; longTwoPlus: number; longAfterFold: number; longOnMap: number }; threshold: number; docs: number; method: string; methodUsed?: string; notice?: string | null; sentences?: number; ldaBlocked?: string | null; topics?: { id: number; name: string; size: number; words: { text: string }[]; sentences: { sentence: string }[] }[]; backgroundDocs: number };
type Preview = { before: Side; after: Side };
type Tool = "table";
type Col = "rank" | "text" | "count" | "distinctiveness" | "influence" | "status";

const TOOLS: Record<Tool, { label: string; icon: typeof Table2 }> = {
  table: { label: "낱말 표", icon: Table2 },
};
const STATUS: Record<Status, { label: string; tone: string; order: number }> = {
  map: { label: "지도에 보임", tone: "bg-ok/15 text-ok", order: 0 },
  rank: { label: "순위 밖", tone: "bg-paper-3 text-ink-2", order: 1 },
  hidden: { label: "숨김", tone: "bg-paper-3 text-ink-3", order: 1.5 },
  below: { label: "기준 미달", tone: "bg-warn/15 text-warn", order: 2 },
  folded: { label: "접힌 말", tone: "bg-accent/12 text-accent", order: 3 },
  noise: { label: "잡음", tone: "bg-paper-3 text-ink-3", order: 4 },
  excluded: { label: "뺀 낱말", tone: "bg-bad/12 text-bad", order: 5 },
};
const same = (a: Settings, b: Settings) => JSON.stringify(a) === JSON.stringify(b);
const squash = (s: string) => s.replace(/\s+/g, "");
const errorText = (e: unknown, fallback: string) => (e instanceof ClientApiError && e.status < 500 ? e.message : fallback);
/** 설정 값 이름(되돌리기 알림·바뀐 것 세기에 쓴다) */
const LABELS: Record<keyof Settings, string> = { method: "방식", ratio: "기준 비율", min: "기준 최솟값", a: "횟수 계수 a", b: "개성 계수 b", exclude: "뺀 낱말", show: "지도에 보이기", hide: "지도에서 숨기기", merge: "겹치는 말 접기", noise: "잡음 빼기", top: "지도에 올릴 개수", phraseShare: "구 우선", phraseBoost: "구 가산", topics: "주제 수", seed: "난수 씨앗", ldaAlpha: "주제 섞임(α)", ldaEta: "낱말 몰림(β)", ldaMinDf: "LDA 최소 출현", ldaLambda: "개성 기준(λ)", byQuestion: "내 질문 우선", longPhrase: "긴 구 보이기" };
const show = (k: keyof Settings, v: Settings[keyof Settings]) => (k === "ratio" ? `글 ${Math.round(1 / (v as number))}개당 1` : k === "phraseShare" || k === "longPhrase" || k === "ldaLambda" ? `${Math.round((v as number) * 100)}%` : typeof v === "boolean" ? (v ? "켬" : "끔") : Array.isArray(v) ? `${v.length}개` : String(v));
/** 두 설정 사이에 바뀐 것: [이름, 앞 값, 뒤 값]. 뺀 낱말은 낱말 하나를 하나로 센다. */
function changes(from: Settings, to: Settings) {
  const out: { label: string; text: string }[] = [];
  for (const k of Object.keys(LABELS) as (keyof Settings)[]) {
    if (k === "exclude" || k === "show" || k === "hide") {
      const [on, off] = k === "exclude" ? ["빼기", "되살리기"] : k === "show" ? ["지도에 보이기", "보이기 풀기"] : ["지도에서 숨기기", "숨기기 풀기"];
      const a = new Set((from[k] ?? []).map(squash)), b = new Set((to[k] ?? []).map(squash));
      (to[k] ?? []).filter((w) => !a.has(squash(w))).forEach((w) => out.push({ label: LABELS[k], text: `「${w}」 ${on}` }));
      (from[k] ?? []).filter((w) => !b.has(squash(w))).forEach((w) => out.push({ label: LABELS[k], text: `「${w}」 ${off}` }));
    } else if (from[k] !== to[k]) out.push({ label: LABELS[k], text: `${LABELS[k]} ${show(k, from[k])} → ${show(k, to[k])}` });
  }
  return out;
}
const nowMs = () => Date.now();
/** 글자(빈칸 빼고) n 개까지만, 넘으면 「…」. 「투약 오류 예방 시스템」 → 「투약 오류 예방…」 */
const cutWord = (s: string, n: number) => { let k = 0; const c = [...s]; for (let i = 0; i < c.length; i++) if (!/\s/.test(c[i]) && ++k > n) return `${c.slice(0, i).join("").trimEnd()}…`; return s; };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v) || lo));

/** 이보다 좁으면(휴대폰) 한 번에 한 창씩 꽉 채운다. 1.0 작업대(860)보다 낮춘 까닭: 이 화면은 안내 창 사이 좁은 칸에 들어가서. */
const NARROW = 520;

function presetFor(_: "default", W: number, H: number): Layout<Tool> {
  // 낱말 표 하나가 작업대를 꽉 채우고, 지도 미리보기·뺀 낱말은 그 안(표 옆·표 위 띠)에 들어 있다
  return { wins: { table: { x: G, y: G, w: W - G * 2, h: H - G * 2 } }, order: ["table"], max: null };
}
const homeOf = (tool: Tool, W: number, H: number): Win => presetFor("default", W, H).wins[tool]!;

/** 칸 안 가로 막대: 값 크기를 길이로. mark = 기준 선 위치(0~1) */
function Bar({ value, mark, tone = "bg-accent/25" }: { value: number; mark?: number; tone?: string }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-y-1 left-1 right-1">
      <span className={clsx("absolute inset-y-0 left-0 rounded-[5px] transition-[width] duration-200", tone)} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
      {mark !== undefined ? <span className="absolute inset-y-[-3px] w-[2px] rounded bg-[#D97757]" style={{ left: `${Math.min(1, mark) * 100}%` }} /> : null}
    </span>
  );
}

/**
 * 낱말 지도 미리보기(읽기 전용): 낱말 지도 창과 같은 그리기(ThoughtMap Graph sphere — 구 안 글자, 화면 겹침 풀기, 3D 기본·2D 전환).
 * 색·크기·진하기도 WordMap 과 같은 규칙: 묶음 색(연결선 모듈성, 자동 묶음 수) · LDA 면 주제 색 · 크기 = 영향력 · 진하기 = 낱말 개성.
 * 끌어 고정·숨기기·문장 만들기는 미리보기라 뺐다.
 */
const MAP_INSET = { top: 36, bottom: 40, right: 0 }; // 3D/2D 단추·아래 설명 줄 자리는 비워 두고 맞춘다
function MiniMap({ rows, below = [], focus, onPick, topics, side, onOut }: { rows: Row[]; /** 최소 횟수 미만 낱말: 흐린 점선 구로 같이 보인다 */ below?: Row[]; focus: string | null; onPick: (t: string) => void; topics?: Side["topics"]; side?: Side; onOut?: (w: string) => void }) {
  const [dimension, setDimension] = useState<2 | 3>(3);
  const graph = useMemo(() => {
    const idOf = new Map((side?.nodes ?? []).map((n) => [n.text, n.id ?? n.text]));
    const spread = (pick: (r: Row) => number) => { const v = rows.map(pick), lo = Math.min(...v), hi = Math.max(...v); return (x: number) => (hi > lo ? (x - lo) / (hi - lo) : 1); };
    const sizeOf = spread((r) => r.influence), toneOf = spread((r) => r.distinctiveness);
    const lda = !!topics?.length;
    const nodes: Node[] = rows.map((r, i) => ({ id: idOf.get(r.text) ?? r.text, type: "s", text: r.text, kind: r.kind === "predicate" ? "서술어" : "낱말", size: r.count, r: 16 + 28 * sizeOf(r.influence), tone: 0.35 + 0.65 * toneOf(r.distinctiveness),
      color: lda ? (typeof r.topic === "number" ? MAP_TOPIC_COLORS[Math.max(0, topics!.findIndex((t) => t.id === r.topic)) % MAP_TOPIC_COLORS.length] : "#8a8a96") : SPHERE_COLORS[i % SPHERE_COLORS.length] }));
    const ids = new Set(nodes.map((n) => n.id));
    const faint: Node[] = below.filter((r) => !ids.has(idOf.get(r.text) ?? r.text)).map((r) => ({ id: idOf.get(r.text) ?? r.text, type: "s", text: r.text, kind: `최소 횟수 미만 (${r.count}회)`, size: r.count, r: 9, tone: 1, color: "#8a8a96", dashed: true }));
    const links: Link[] = (side?.links ?? []).filter((l) => ids.has(l.source) && ids.has(l.target)).map((l) => ({ source: l.source, target: l.target, w: l.w, words: [], width: l.w, dashed: l.semantic }));
    // 묶기: 낱말 지도 기본값(자동 묶음 수)과 같게. LDA 면 주제 색을 그대로 둔다
    if (nodes.length >= MIN_GROUP_WORDS) {
      const { levels, auto } = graphGroupLevels(nodes, links);
      const level = levels.get(auto);
      if (level) return { links, nodes: [...nodes.map((n) => { const g = level.assign.get(n.id); return g === undefined ? n : { ...n, group: g, color: lda ? n.color : MAP_TOPIC_COLORS[g % MAP_TOPIC_COLORS.length] }; }), ...faint] };
    }
    return { nodes: [...nodes, ...faint], links };
  }, [rows, below, side, topics]);
  const byText = useMemo(() => new Map(graph.nodes.map((n) => [n.text, n.id])), [graph]);
  if (!rows.length && !below.length) return <p className="p-4 text-[13px] text-ink-3">지도에 올라갈 낱말이 없어요. 기준을 낮추거나 올릴 개수를 늘려 보세요.</p>;
  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#292933] text-white">
      <div className="relative min-h-0 flex-1 overflow-hidden" data-testid="ms-map" data-graph-keys tabIndex={0}>
        <Graph data={graph} dimension={dimension} label={`낱말 지도 미리보기: 낱말 ${rows.length}개`} sphere fitInset={MAP_INSET} ballScale={below.length ? 0.7 : 1} selected={focus ? byText.get(focus) ?? null : null} select={(n) => onPick(n.text)} />
        <button type="button" data-testid="ms-map-dim" onClick={() => setDimension((d) => (d === 3 ? 2 : 3))} title={dimension === 3 ? "2D(평면)로 보기" : "3D(돌리기)로 보기"} className="absolute right-2 top-2 cursor-pointer rounded-full bg-[#454552]/90 px-2.5 py-1 text-[11.5px] font-semibold hover:bg-[#5a5a68]">{dimension === 3 ? "3D → 2D" : "2D → 3D"}</button>
        <p className="pointer-events-none absolute inset-x-0 bottom-0 bg-[#292933]/85 px-3 py-1 text-[11.5px] text-gray-300">크기 = 영향력 · 진하기 = 낱말 개성 · 색 = {topics?.length ? "주제" : "묶음"}{below.length ? <> · <span data-testid="ms-map-below-legend" className="whitespace-nowrap"><span aria-hidden className="mr-0.5 inline-block size-2.5 rounded-full border border-dashed border-[#c4c4cf] align-[-1px] opacity-80" />흐린 점선 = 최소 횟수 미만(지도에 안 들어감)</span></> : null}</p>
      </div>
      {topics?.length ? (
        <ul className="max-h-[38%] shrink-0 space-y-0.5 overflow-auto px-3 pb-1 pt-1 text-[11.5px]" data-testid="ms-topics">
          {topics.map((t, i) => <li key={t.id} title={t.sentences.map((x) => x.sentence).join("\n\n")}><span style={{ color: MAP_TOPIC_COLORS[i % MAP_TOPIC_COLORS.length] }}>●</span> <b>주제 {t.id + 1}</b> ({Math.round(t.size * 100)}%) {t.words.slice(0, 6).map((w, j) => <span key={w.text}>{j ? " · " : ""}{onOut ? <button type="button" data-testid="ms-topic-word" onClick={() => onOut(w.text)} title={`「${w.text}」 빼기 — 눌러서 이 낱말을 분석에서 빼요(「뺀 낱말」에서 되살릴 수 있어요)`} className="cursor-pointer rounded px-0.5 hover:bg-white/15 hover:line-through">{w.text}</button> : w.text}</span>)}</li>)}
        </ul>
      ) : null}
    </div>
  );
}

/** 말풍선 글: 굵은 제목 · 쉬운 설명 줄들 · 예시 한 칸 */
function TipBody({ title, lines, ex }: { title: ReactNode; lines: ReactNode[]; ex?: ReactNode }) {
  return (
    <>
      <b className="block text-[13.5px] text-[#C8643F]">{title}</b>
      {lines.map((l, i) => <span key={i} className="mt-1 block">{l}</span>)}
      {ex ? <span className="mt-2 block rounded-lg bg-[#D97757]/10 px-2.5 py-1.5 text-ink-2"><b className="text-[#C8643F]">예)</b> {ex}</span> : null}
    </>
  );
}
/** 공식 한 줄(고정폭 느낌으로 눈에 띄게) */
const F = ({ children }: { children: ReactNode }) => <span className="mt-1 block rounded-md bg-paper-2 px-2 py-1 font-semibold tabular-nums text-ink">{children}</span>;
const f2 = (v: number) => v.toFixed(2);
const lg = (v: number) => Math.log1p(v);

/** 낱말 뽑는 방식 3가지(카드로 크게). 말풍선 = 원리 + 예시 */
const METHODS = [
  { key: "tfidf", name: "TF-IDF", line: "자주 나오고, 다른 글엔 드문 말", icon: Sigma,
    tip: <TipBody title="TF-IDF — 많이 + 이 자료에만" lines={["TF = 이 자료에 얼마나 자주 나오나, IDF = 다른 글에는 얼마나 드무나.", "둘을 섞어 「이 주제를 대표하는 말」을 위로 올려요. 이 화면에선 횟수와 낱말 개성을 a·b 비율로 섞은 값이 영향력이에요."]} ex="「AI」는 많이 나오지만 다른 기사에도 흔해요 → 횟수 점수는 높고 개성은 낮아요. 「후보 물질」은 몇 번 안 나와도 이 주제에만 나와 개성이 높아요." /> },
  { key: "lda", name: "LDA", line: "숨은 주제별로 고루 (시험판)", icon: Layers,
    tip: <TipBody title="LDA — 숨은 주제 찾기" lines={["문장 3개씩을 한 묶음 글로 보고, 같은 묶음에 자주 함께 나오는 낱말끼리 「주제」로 나눠요.", "주제마다 대표 낱말을 돌아가며 뽑아서 한쪽 이야기만 지도에 몰리지 않아요.", "시험판: 돌릴 때마다 주제가 조금 달라질 수 있고, 문장이 90개는 넘어야 골라져요."]} ex="「건축사 · 서명 · 책임」이 한 주제, 「학습 · 지진 · 지반」이 다른 주제로 묶여 지도에 색이 갈려요." /> },
  { key: "deep", name: "딥러닝", line: "뜻이 가까운 말", icon: Brain,
    tip: <TipBody title="딥러닝 — 뜻으로 고르기" lines={["한국어 문장 모델(KR-SBERT)이 낱말과 자료 전체(또는 내 질문)를 숫자 벡터로 바꿔, 뜻이 가까운 말일수록 점수를 높게 줘요(KeyBERT 방식).", "비슷한 말이 줄줄이 오르지 않게 이미 고른 말과 닮은 말은 덜어 내요(MMR).", "같은 문장에 안 나와도 뜻이 가까운 말끼리 지도에서 선으로 이어져요."]} ex="질문이 「책임은 누가 지나?」면 「법적 책임」 「서명한 건축사」처럼 뜻이 가까운 말이 위로 올라와요." /> },
] as const;

/** 설정을 불러온 뒤에 작업대를 그린다(작업대는 처음 그려질 때 작업 공간 크기를 재야 해서). */
export function MiningSettings(props: { onClose: () => void; onSaved?: () => void }) {
  const [initial, setInitial] = useState<Saved | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Saved>("/api/mining-settings").then(setInitial).catch((e) => setError(errorText(e, "설정을 불러오지 못했어요.")));
  }, []);
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!initial) return <p className="flex items-center gap-2 py-10 text-sm text-ink-3"><Spinner /> 설정을 불러오는 중…</p>;
  return <Bench {...props} initial={initial} />;
}

function Bench({ onClose, onSaved, initial }: { onClose: () => void; onSaved?: () => void; initial: Saved }) {
  const ctx = useRoomCtx();
  const editable = ctx.canEdit && ctx.viewer.role === "student";
  const { materials } = useScopedMaterials();
  const { questions } = useMyQuestions();
  const toast = useToast();
  const [saved, setSaved] = useState<Saved>(initial);
  const [draft, setDraft] = useState<Settings>({ ...initial.defaults, ...initial.settings });
  const [busy, setBusy] = useState<"apply" | "revert" | null>(null);
  const [view, setView] = useState<{ key: string; data?: Preview; error?: string }>({ key: "" });
  const [word, setWord] = useState("");
  const [how, setHow] = useState(false);
  const [sort, setSort] = useState<{ col: Col; asc: boolean }>({ col: "rank", asc: true });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [onlyOut, setOnlyOut] = useState(false); // 거름: 뺀 낱말만
  const [onlyPhrases, setOnlyPhrases] = useState<0 | 2 | 3>(0); // 거름: 0 전체, 2 구만, 3 세 묶음 넘는 구만
  const [wide, setWide] = useState(true);
  const [ask, setAsk] = useState<{ kind: "discard" } | { kind: "leave"; go: () => void } | null>(null); // 확인 창
  const pass = useRef(false); // 확인 뒤 다시 누르는 동안은 지킴이를 건너뛴다 // 작업대 크게: 페이지 칸을 벗어나 화면 폭(최대 1280)까지
  const L = useLayout<Tool, "default">({ storageKey: `miningWin4:${ctx.viewer.id}`, initialPreset: "default", presetFor, homeOf });

  const ids = useMemo(() => (materials ?? []).map((m) => m.id), [materials]);
  const request = materials ? JSON.stringify({ settings: draft, materialIds: ids, personal: ctx.space.kind === "personal", questions, applied: saved.settings }) : "";
  // 값을 바꾸면 0.2초 뒤 표를 다시 받는다(서버 캐시라 금방 온다). 그동안은 앞의 표를 흐리게 둔다.
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const { settings, materialIds, personal, questions } = JSON.parse(request);
      api<Preview>("/api/mining-settings/preview", { method: "POST", json: { settings, materialIds, personal, questions }, signal: controller.signal })
        .then((data) => {
          setView({ key: request, data });
          // 이미 LDA 로 돼 있는데 자료가 기준보다 적으면: TF-IDF 로 돌리고 알린다(조용히 바꾸지 않는다. 「적용」을 눌러야 저장)
          if (data.after.ldaBlocked && settings.method === "lda") {
            setDraft((d) => (d.method === "lda" ? { ...d, method: "tfidf" } : d));
            toast({ message: `${data.after.ldaBlocked}. TF-IDF 계열로 바꿨어요(「적용」을 눌러야 저장돼요).`, duration: 8000 });
          }
        })
        .catch((e) => { if (!controller.signal.aborted) setView({ key: request, error: errorText(e, "미리보기를 만들지 못했어요. 분석 서버를 확인해 주세요.") }); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- toast 는 알림을 띄우는 데만 쓴다(바뀌어도 다시 받지 않는다)
  }, [request]);

  const preview = view.data;
  // LDA 는 자료가 기준보다 적으면 못 고른다(기준·안내 글은 분석 서버가 정해서 준다). 이미 LDA 로 돼 있으면 TF-IDF 로 돌리고 알린다(적용을 눌러야 저장).
  const ldaBlocked = preview?.after.ldaBlocked ?? null;
  const deepLocked = !saved.deepAllowed;
  const need = Math.max(draft.min, Math.ceil(ids.length * draft.ratio - 1e-9));
  const table = useMemo(() => {
    const rows = preview?.after.table ?? [];
    const before = new Set(preview?.before.nodes.map((n) => n.text));
    // 서버 답이 오기 전에도 기준 손잡이를 끄는 대로 흐려지게: 한 낱말인데 횟수가 기준 아래면 미리 「기준 미달」로
    const live = (r: Row): Status => ((r.status === "map" || r.status === "rank") && r.kind !== "predicate" && !r.text.includes(" ") && r.count < need ? "below" : r.status === "below" && r.count >= need ? "rank" : r.status);
    // 낱말 개성은 0.99~1 에 몰리기 쉬워서, 표에는 이 자료 안 순위 백분위(0~1)로 늘려 보인다(정렬 순서는 그대로). 뺀·잡음 줄은 제외한 후보끼리 견준다.
    const ref = rows.filter((r) => r.status !== "excluded" && r.status !== "noise").map((r) => r.distinctiveness).sort((x, y) => x - y);
    const pct = (v: number) => { if (ref.length < 2) return v; let lo = 0, eq = 0; for (const x of ref) { if (x < v - 1e-9) lo++; else if (Math.abs(x - v) <= 1e-9) eq++; } return (lo + Math.max(0, eq - 1) / 2) / (ref.length - 1); };
    const all = rows.map((r) => ({ ...r, dn: pct(r.distinctiveness), status: live(r), mark: (live(r) === "map") === before.has(r.text) ? null : before.has(r.text) ? ("gone" as const) : ("new" as const) }));
    const texts = new Set(all.map((r) => r.text));
    const kids = new Map<string, typeof all>();
    for (const r of all) if (r.status === "folded" && r.into && texts.has(r.into)) kids.set(r.into, [...(kids.get(r.into) ?? []), r]);
    const isPhrase = (r: Row) => r.kind !== "predicate" && r.text.includes(" ");
    const tops = all.filter((r) => !(r.status === "folded" && r.into && texts.has(r.into)) && (!onlyPhrases || (isPhrase(r) && (r.words ?? 2) >= onlyPhrases)) && (!onlyOut || r.status === "excluded"));
    const dir = sort.asc ? 1 : -1;
    const val = (r: (typeof all)[number]) => (sort.col === "rank" ? (r.rank ?? 9999) : sort.col === "status" ? STATUS[r.status].order : r[sort.col]);
    if (sort.col !== "rank" || !sort.asc) tops.sort((x, y) => { const a = val(x), b = val(y); return (typeof a === "string" ? a.localeCompare(b as string, "ko") : (a as number) - (b as number)) * dir; });
    const tally = Object.fromEntries((Object.keys(STATUS) as Status[]).map((k) => [k, all.filter((r) => r.status === k).length])) as Record<Status, number>;
    return { tops, kids, tally, most: Math.max(1, ...all.map((r) => r.count)), onMap: all.filter((r) => r.status === "map"), below: all.filter((r) => r.status === "below").sort((x, y) => y.count - x.count).slice(0, 20) }; // ponytail: 미리보기엔 미달 낱말 20개까지(작은 창이라 많으면 지도가 화면 밖으로 퍼진다)
  }, [preview, sort, need, onlyPhrases, onlyOut]);

  // 되돌리기(⌘Z)·다시 하기(⌘⇧Z): 설정을 바꿀 때마다 앞 상태를 쌓는다. 슬라이더를 끄는 동안(0.6초 안 같은 값)은 한 단계로 묶는다.
  const history = useRef<{ undo: Settings[]; redo: Settings[]; last: { key: string; at: number } | null }>({ undo: [], redo: [], last: null });
  const change = (next: Settings, key: string) => {
    if (same(next, draft)) return;
    const h = history.current, now = nowMs();
    if (!(h.last && h.last.key === key && now - h.last.at < 600)) h.undo.push(draft);
    h.last = { key, at: now };
    h.redo = [];
    setDraft(next);
  };
  const set = (patch: Partial<Settings>) => change({ ...draft, ...patch }, Object.keys(patch).join());
  const step = (back: boolean) => {
    const h = history.current;
    const next = (back ? h.undo : h.redo).pop();
    if (!next) return toast({ message: back ? "더 되돌릴 것이 없어요." : "다시 할 것이 없어요." });
    (back ? h.redo : h.undo).push(draft);
    h.last = null;
    toast({ message: `${back ? "되돌림" : "다시 함"}: ${changes(draft, next).map((c) => c.text).join(" · ")}` });
    setDraft(next);
  };
  const applied = { ...saved.defaults, ...saved.settings };
  const changed = changes(applied, draft);
  const dirty = changed.length > 0;
  const loading = view.key !== request;
  // LDA 는 처음 한 번 몇 초 걸린다 → 기다리는 동안 가운데 안내 카드(막지 않음: 닫거나 다른 단계로 가도 분석 서버는 끝까지 돌리고 캐시에 남긴다)
  const [hideWait, setHideWait] = useState("");
  // 12/17 사장님 「첫 TF-IDF 적용할 때도 LDA 처럼 로딩 토스트」: 방식과 상관없이 같은 안내 카드(문구만 방식에 맞게)
  const ldaWait = editable && (draft.method === "lda" || draft.method === "tfidf") && loading && !!request && hideWait !== request;
  const per = Math.round(1 / draft.ratio);
  const isOut = (w: string) => draft.exclude.some((x) => squash(x) === squash(w));
  const exclude = (w: string) => { const t = w.trim(); if (t && !isOut(t)) set({ exclude: [...draft.exclude, t] }); };
  const restore = (w: string) => set({ exclude: draft.exclude.filter((x) => squash(x) !== squash(w)) });
  // 지도에 보이기·숨기기(사장님 12/17 「30위 밖이라 안 보이는 낱말도 낱말마다 보이기」): 순위와 상관없이 지도에 올리거나 내린다. 한쪽에 넣으면 다른 쪽에서는 뺀다.
  const inList = (k: "show" | "hide", w: string) => draft[k].some((x) => squash(x) === squash(w));
  const without = (k: "show" | "hide", w: string) => draft[k].filter((x) => squash(x) !== squash(w));
  const pin = (k: "show" | "hide" | null, w: string) => set({ show: k === "show" ? [...without("show", w), w] : without("show", w), hide: k === "hide" ? [...without("hide", w), w] : without("hide", w) });
  /** 기준 손잡이: 기준 횟수를 바로 T로. 비율로 나온 값이 T보다 크면 비율도 T에 맞춘다. */
  const setNeed = (T: number) => set({ min: T, ratio: Math.ceil(ids.length * draft.ratio - 1e-9) <= T ? draft.ratio : Math.min(1, T / Math.max(ids.length, 1)) });
  const save = async (body: { settings: Settings } | { revert: true }, kind: "apply" | "revert") => {
    setBusy(kind);
    try {
      const r = await api<Saved>("/api/mining-settings", { method: "PUT", json: body });
      setSaved(r);
      setDraft({ ...r.defaults, ...r.settings });
      history.current = { undo: [], redo: [], last: null };
      onSaved?.();
      track("analyze2.mining_settings", { action: kind, ratio: r.settings.ratio, min: r.settings.min, a: r.settings.a, b: r.settings.b, top: r.settings.top, excluded: r.settings.exclude.length }, { stage: "analyze" });
      toast({ message: kind === "apply" ? "적용했어요. 낱말 지도가 새 설정으로 바뀌어요." : "직전 설정으로 되돌렸어요.", tone: "ok" });
      return true;
    } catch (e) {
      toast({ message: errorText(e, "저장하지 못했어요. 잠시 뒤 다시 해 보세요."), tone: "bad" });
      return false;
    } finally {
      setBusy(null);
    }
  };
  // 단축키와 나가기 지킴이는 늘 최신 값을 봐야 해서 ref 로 넘긴다
  const live = useRef({ dirty, step, apply: () => save({ settings: draft }, "apply"), editable, asking: !!ask });
  useEffect(() => {
    live.current = { dirty, step, apply: () => save({ settings: draft }, "apply"), editable, asking: !!ask };
  });
  useEffect(() => {
    // ⌘Z 되돌리기 · ⌘⇧Z 다시 하기 · ⌘Enter 적용 · Esc 취소(확인 뒤). 글자·숫자 칸에 초점이 있으면 ⌘Z 는 글자 되돌리기 그대로.
    const onKey = (e: KeyboardEvent) => {
      const l = live.current, t = e.target as HTMLElement | null;
      if (l.asking) return;
      const typing = !!t && (t.tagName === "TEXTAREA" || t.isContentEditable || (t.tagName === "INPUT" && !["range", "checkbox"].includes((t as HTMLInputElement).type)));
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        e.stopImmediatePropagation(); // 숨겨 둔 자료 찾기 화면의 ⌘Z(바구니 되돌리기)가 같이 움직이지 않게
        if (l.editable) l.step(!e.shiftKey);
      } else if (mod && e.key === "Enter") {
        e.preventDefault();
        if (l.editable && l.dirty) void l.apply();
      } else if (e.key === "Escape" && l.dirty && !typing) {
        e.preventDefault();
        e.stopImmediatePropagation(); // 방금 뜨는 확인 창이 같은 Esc 로 바로 닫히지 않게
        setAsk({ kind: "discard" });
      }
    };
    // 화면 안 이동(단계 탭·자료 찾기 탭)을 누르면 먼저 물어본다. 브라우저 닫기·새로고침은 브라우저의 확인 창.
    const onClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest<HTMLElement>("ol.pill-bar button, [data-testid=analyze2-tabs] [role=tab][aria-selected=false]");
      if (!el || !live.current.dirty || pass.current) return;
      e.preventDefault();
      e.stopPropagation();
      setAsk({ kind: "leave", go: () => { pass.current = true; el.click(); pass.current = false; } });
    };
    const onUnload = (e: BeforeUnloadEvent) => { if (live.current.dirty) e.preventDefault(); };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onUnload);
    return () => { window.removeEventListener("keydown", onKey, true); document.removeEventListener("click", onClick, true); window.removeEventListener("beforeunload", onUnload); };
  }, []);
  const focus = hover ?? picked;
  // ── 낱말 개성·영향력이 어떻게 나왔나(말풍선). 공식은 분석 서버 analysis/phrases.py 그대로 옮겨 적었다 ──
  const used = preview?.after.methodUsed ?? "tfidf";
  const raw = preview?.after.table ?? [];
  // 가장 많은 횟수: 서버의 most(= 기준·잡음을 통과한 후보 가운데 가장 큰 횟수)는 표에 따로 안 오므로 지도·순위 밖·접힌 말 줄에서 찾는다
  const mostRow = raw.filter((r) => r.status === "map" || r.status === "rank" || r.status === "folded").reduce<Row | null>((m, r) => (!m || r.count > m.count ? r : m), null);
  const most = Math.max(1, mostRow?.count ?? 1);
  const nWords = (r: Row) => (r.kind !== "predicate" && r.text.includes(" ") ? r.words ?? 2 : 1);
  const boostOf = (r: Row) => { const n = nWords(r); return n < 2 ? 1 : n === 2 ? draft.phraseBoost : 1 + ((draft.phraseBoost - 1) * 5) / 3 + draft.longPhrase * 0.5 * (n - 2); };
  const bgDocs = preview?.after.backgroundDocs ?? 0;
  const basis = <span className="mt-2 block text-[11.5px] text-ink-3">바탕: 지금 자료 {ids.length}개 · 문장 {preview?.after.sentences ?? 0}개{used !== "lda" ? ` · 주제가 다른 배경 글 ${bgDocs}편` : ""} (분석 서버 analysis/phrases.py 계산 그대로)</span>;
  const relNote = (r: Row) => <span key="rel" className="block">표에 보이는 숫자 <b>{f2(r.dn ?? r.distinctiveness)}</b> = 이 자료의 후보들 가운데 순위 백분위(0 맨 아래~1 맨 위). 값이 0.99~1 에 몰려 차이가 안 보여서 순위로 늘려 보여요. 원래 값은 <b>{f2(r.distinctiveness)}</b>.</span>;
  const distinctTip = (r?: Row) => {
    const k = preview?.after.topics?.length ?? 0;
    if (used === "lda" && (!r || typeof r.topic === "number")) {
      const lam = draft.ldaLambda;
      return <TipBody title={`낱말 개성 (LDA)${r ? ` · ${r.text}` : ""}`} lines={["= 이 낱말이 어느 한 주제에만 몰려 나오는 정도(0~1)", <F key="f">(가장 큰 주제 몫 − 1/k) ÷ (1 − 1/k) ÷ (가장 몰린 낱말의 값), k = 주제 수 {k}</F>, "낱말이 나온 글 묶음마다 그 묶음의 주제 비중으로 주제별 횟수를 세고, 가짜 1번(주제 크기대로)을 더해 한두 번 나온 말이 우연히 100%가 되지 않게 해요. 그래서 자주 나왔다고 높아지지도, 드물다고 낮아지지도 않아요.", "1이면 가장 한 주제에만, 0이면 모든 주제에 고루 나와요. 「치료」「평가」처럼 어느 이야기에나 쓰이는 말은 낮고, 한 맥락에서만 쓰는 말(구)은 높아요.", ...(lam < 1 ? [`개성 기준 λ = ${lam.toFixed(2)} → 이 값에 (1−λ) 만큼 「주제가 다른 글과 비교한 개성」을 섞었어요.`] : []), ...(r ? [<span key="v">이 낱말 <b>{f2(r.distinctiveness)}</b> → 주제 {(r.topic ?? 0) + 1} 쪽으로 몰려 있어요.</span>, relNote(r), basis] : [basis])]} />;
    }
    return (
      <TipBody title={`낱말 개성${used === "lda" ? " (TF-IDF 계열 — 흔한 말이라 주제 모형에서 뺌)" : ""}${r ? ` · ${r.text}` : ""}`} lines={[
        "= 이 자료에만 유난히 많이 나오는 정도(0~1). 지금 자료와 주제가 다른 배경 글을 견줘서 구해요.",
        <F key="f">1 − (배경 글에서 나온 비율 ÷ 지금 자료에서 나온 비율)</F>,
        <span key="b">· 배경 글 = 주제가 다른 글 {bgDocs}편 + 흔한 뉴스 말 목록(공식·사업·발표…). 지금 자료 = {ids.length}개.<br />· 지금 자료에서 드문 말(10편 중 3편 아래)은 30%와 견줘요. 0보다 작으면 0.<br />· 구(여러 낱말)는 그 안에서 개성이 가장 큰 낱말을 따라요.</span>,
        ...(r ? [<span key="v">이 낱말 <b>{f2(r.distinctiveness)}</b> → {r.distinctiveness <= 0 ? "배경 글에도 지금 자료만큼(또는 더) 흔하게 나와요." : <>배경 글에서 나오는 비율이 지금 자료의 약 <b>{Math.round((1 - r.distinctiveness) * 100)}%</b>뿐이라는 뜻이에요.</>}<br /><span className="text-ink-3">(낱말마다 배경 글 몇 편에 나왔는지는 서버만 알아서 여기엔 결과만 보여요.)</span></span>] : []),
        ...(r ? [relNote(r)] : []),
        basis,
      ]} />
    );
  };
  const influenceTip = (r?: Row) => {
    if (used === "lda" && (!r || typeof r.topic === "number")) {
      return <TipBody title={`영향력 (LDA)${r ? ` · ${r.text}` : ""}`} lines={["= 주제 안에서 이 낱말이 차지하는 힘", <F key="f">√( 이 낱말의 (주제 안 비중 × 주제 크기) ÷ 그 값이 가장 큰 낱말의 값 )</F>, ...(r ? [<span key="v">이 낱말 <b>{f2(r.influence)}</b> → 가장 센 낱말의 약 <b>{Math.round(r.influence ** 2 * 100)}%</b> 세기예요({f2(r.influence)}² = {f2(r.influence ** 2)}).</span>] : []), basis]} />;
    }
    if (used === "deep") {
      const norm = r ? lg(r.count) / lg(most) : 0;
      return <TipBody title={`영향력 (딥러닝)${r ? ` · ${r.text}` : ""}`} lines={[
        <F key="f">뜻 가까움 × (0.5 + 0.5 × 횟수 점수)</F>,
        <span key="b">· 뜻 가까움 = 이 말과 {draft.byQuestion && questions.length ? "내 질문" : "자료 전체"}의 뜻 벡터가 닮은 정도를 0~1로 맞춘 값<br />· 횟수 점수 = log(1+횟수) ÷ log(1+가장 많은 횟수)</span>,
        ...(r ? [<span key="v">이 낱말: 횟수 {r.count}, 가장 많은 횟수 {most}{mostRow ? `(「${mostRow.text}」)` : ""} → 횟수 점수 {f2(norm)}<br />영향력 <b>{f2(r.influence)}</b> ÷ (0.5 + 0.5 × {f2(norm)}) → 뜻 가까움 약 <b>{f2(r.influence / (0.5 + 0.5 * norm))}</b>(거꾸로 푼 값)</span>] : []),
        basis,
      ]} />;
    }
    const { a, b } = draft;
    const calc = (x: Row) => { const c = Math.min(x.count * boostOf(x), most); const n = lg(c) / lg(most); return { c, n, v: Math.round(((a * n + b * x.distinctiveness) / (a + b || 1)) * 1000) / 1000 }; };
    const k = r ? calc(r) : null;
    const ok = !!(r && k && Math.abs(k.v - r.influence) <= 0.002); // 지금 화면 값(a·b·구 가산)과 서버 계산이 맞을 때만 숫자를 넣어 보인다
    return <TipBody title={`영향력${used === "lda" ? " (TF-IDF 계열)" : ""}${r ? ` · ${r.text}` : ""}`} lines={[
      "= 많이 나오고(횟수) 이 자료에만 유난한(낱말 개성) 말일수록 커요. 지도에서 점 크기.",
      <F key="f">(a × 횟수 점수 + b × 낱말 개성) ÷ (a + b)</F>,
      <span key="b">· 횟수 점수 = log(1 + 횟수 × 구 가산) ÷ log(1 + 가장 많은 횟수) — 많이 나올수록 크지만 log 로 눌러 천천히 커져요.<br />· 구 가산: 한 낱말 ×1, 2낱말 ×{draft.phraseBoost.toFixed(1)}, 3낱말 ×{(1 + ((draft.phraseBoost - 1) * 5) / 3 + draft.longPhrase * 0.5).toFixed(2)}</span>,
      ...(r && k && ok ? [<span key="v">이 낱말: 횟수 {r.count}{boostOf(r) !== 1 ? ` × 구 가산 ${boostOf(r).toFixed(2)} = ${f2(k.c)}` : ""}, 가장 많은 횟수 {most}{mostRow ? `(「${mostRow.text}」)` : ""}<br />횟수 점수 = log(1+{f2(k.c)}) ÷ log(1+{most}) = <b>{f2(k.n)}</b><F>({f2(a)} × {f2(k.n)} + {f2(b)} × {f2(r.distinctiveness)}) ÷ {f2(a + b)} = {r.influence.toFixed(3)}</F></span>]
        : r ? [<span key="v" className="text-ink-3">바꾼 값으로 다시 세는 중이라 숫자 대입은 잠시 뒤에 보여요.</span>] : []),
      basis,
    ]} />;
  };
  // 설정 이름표 말풍선(학생 눈높이 + 예시 하나). 지금 값으로 예시 숫자를 채운다.
  const slots = Math.round(draft.top * draft.phraseShare);
  const T = {
    topics: <TipBody title="주제 수" lines={["LDA가 자료를 몇 개의 주제로 나눌지 정해요.", "「자동」이면 자료 양에 맞춰 3~6개."]} ex="3개 → 「책임」 「안전 검증」 「설계 효율」처럼 세 묶음으로 나뉘어 지도 색이 셋이 돼요." />,
    ldaAlpha: <TipBody title="주제 섞임 (α)" lines={["한 글 묶음에 주제가 몇 가지 섞여도 되는지 정해요.", "작게 하면 한 묶음이 한 주제로 모이고, 크게 하면 여러 주제가 고루 섞여요. 기본 1."]} ex="0.3 → 한 묶음이 거의 한 주제. 3 → 어느 묶음이나 주제가 비슷하게 섞여 낱말 개성이 흐려져요." />,
    ldaEta: <TipBody title="낱말 몰림 (β)" lines={["주제마다 쓰는 낱말이 얼마나 뚜렷이 갈리는지 정해요.", "작게 하면 주제마다 대표 낱말이 뚜렷해지고, 크게 하면 모든 주제가 비슷한 낱말을 써요. 기본 1."]} ex="0.1 → 주제끼리 낱말이 잘 안 겹쳐요. 3 → 거의 겹쳐요." />,
    ldaMinDf: <TipBody title="LDA 최소 출현" lines={["글 묶음(문장 3개씩) 이 수보다 적게 나온 낱말은 주제 모형에서 빼요.", "올리면 드문 말의 잡음이 줄지만, 한두 번 나온 구는 주제에 못 들어가요. 기본 1(안 뺌)."]} ex="2 → 한 묶음에서만 나온 낱말은 주제를 정하는 데 안 써요(개성은 그래도 매겨요)." />,
    ldaLambda: <TipBody title="개성 기준 (λ)" lines={["낱말 개성을 무엇으로 매길지 섞는 비율이에요.", "100% = 한 주제에 몰린 정도만. 0% = 주제가 다른 글과 비교한 개성만(TF-IDF 방식). 기본 100%."]} ex="50% → 「주제에 몰린 정도」와 「다른 글에는 안 나오는 정도」를 반반 섞어요." />,
    byQuestion: <TipBody title="내 질문과 가까운 말 우선" lines={["켜면 내가 고른 질문과 뜻이 가까운 말을 앞세워요.", "끄면 자료 전체와 뜻이 가까운 말을 앞세워요.", ...(questions.length ? [] : ["(아직 고른 질문이 없어 자료 전체 기준이에요.)"])]} ex="질문이 「책임은 누가 지나?」면 「책임」 「건축사」가 위로 올라와요." />,
    merge: <TipBody title="겹치는 말 접기" lines={["뜻이 같은 말은 하나로 합치고, 같은 낱말을 품은 구는 2개까지만 지도에 올려요.", "나머지는 표에서 그 줄 아래 「접힌 말」로 들어가요(▸ 눌러 펼치기)."]} ex="「인공지능 AI」 → 「AI」 하나로. 「후보 물질」 「새 후보 물질」 「후보 물질 발굴」 → 2개만 지도에." />,
    noise: <TipBody title="잡음 빼기" lines={["기사 틀에서 늘 나오는 말과 뜻이 너무 넓은 서술어를 빼요.", "표에서 「잡음」 상태로 보여요."]} ex="「본문」 「기자」 「제공」, 「맞다」 「지나다」 같은 말이 지도에서 빠져요." />,
    top: <TipBody title="지도에 올릴 개수" lines={["영향력이 큰 말부터 이만큼만 낱말 지도에 점으로 올려요.", "많으면 자세하지만 복잡하고, 적으면 핵심만 보여요."]} ex={`지금 ${draft.top} → 영향력 1~${draft.top}위만 지도에. 나머지는 표에서 「${draft.top}위 밖」.`} />,
    phraseShare: <TipBody title="구 우선" lines={["구 = 두 낱말 넘게 붙어 다니는 말(「생성 모델」 「후보 물질」).", "구는 한 낱말보다 덜 나와서 순위에서 밀리기 쉬워요. 지도 자리 가운데 이 비율만큼은 구가 먼저 차지해요.", "0%면 영향력 순서 그대로예요."]} ex={`지금 지도 ${draft.top}자리 × ${Math.round(draft.phraseShare * 100)}% = ${slots}자리는 구가 먼저. 남은 ${draft.top - slots}자리는 영향력 순.`} />,
    longPhrase: <TipBody title="긴 구 보이기" lines={["세 낱말 넘는 긴 구(「AI 설계 책임」)를 얼마나 드러낼지 정해요. 올리면:", "· 4낱말짜리 구까지 세어요(0%면 3낱말까지).", "· 조사가 달라도 같은 구로 합쳐요(「생성 모델을 개선」 = 「생성 모델의 개선」).", "· 긴 구가 자주 나오면 짧은 구 대신 대표로 올리고, 영향력과 지도 자리 몫을 키워요."]} ex={`지금 ${Math.round(draft.longPhrase * 100)}% → 구 자리 ${slots}개 중 ${Math.round(slots * draft.longPhrase)}자리는 3낱말 넘는 구가 먼저.`} />,
    need: <TipBody title="최소 횟수" lines={["한 낱말이 이 횟수(문장 수)보다 적게 나오면 지도에서 빠져요(표에선 「기준 미달」).", "= 자료 수 ÷ 「글 몇 개마다」(올림). 그래도 「적어도」 값보다 작아지지는 않아요.", "구는 문장 2개 이상이면 돼요."]} ex={`자료 ${ids.length}개 ÷ ${per} = ${(ids.length / per).toFixed(1)} → 올림 ${Math.ceil(ids.length / per - 1e-9)}, 최소 ${draft.min} → 최소 ${need}회`} />,
    per: <TipBody title="글 몇 개마다 1번" lines={["자료가 많아질수록 최소 횟수도 함께 올라가게 하는 비율이에요."]} ex={`${per}이면 자료 ${per * 2}개일 때 2번, ${per * 3}개일 때 3번 나와야 지도에.`} />,
    min: <TipBody title="적어도 몇 번" lines={["자료가 적어도 최소 횟수가 이 값 아래로는 내려가지 않아요."]} ex={`적어도 ${draft.min} → 자료가 몇 개든 ${draft.min}번은 나와야 지도에.`} />,
    a: <TipBody title="횟수 계수 a" lines={["영향력에서 「많이 나온 정도(횟수 점수)」에 주는 무게예요."]} ex="a를 올리면 「AI」처럼 자주 나온 말이 위로 올라와요." />,
    b: <TipBody title="개성 계수 b" lines={["영향력에서 「이 자료에만 유난한 정도(낱말 개성)」에 주는 무게예요."]} ex="b를 올리면 몇 번 안 나와도 이 주제에만 나오는 말이 위로 올라와요." />,
    phraseBoost: <TipBody title="구 가산" lines={["구는 한 낱말보다 덜 나오게 마련이라 횟수에 곱해 줘요.", `2낱말 ×${draft.phraseBoost.toFixed(1)}, 3낱말은 더 크게(×${(1 + ((draft.phraseBoost - 1) * 5) / 3 + draft.longPhrase * 0.5).toFixed(2)}).`]} ex={`3번 나온 2낱말 구는 영향력을 셀 때 ${(3 * draft.phraseBoost).toFixed(1)}번처럼 쳐요.`} />,
    filter: <TipBody title="보기" lines={["표에서 구만 골라 볼 수 있어요. 설정 값은 바뀌지 않아요."]} ex="「긴 구만」 → 「AI 설계 책임」처럼 3낱말 넘는 구만 표에 남아요." />,
    rank: <TipBody title="순위" lines={["영향력이 큰 순서예요. 1위부터 「지도에 올릴 개수」까지가 지도에 올라요."]} ex="순위 3 = 영향력 세 번째." />,
    text: <TipBody title="낱말" lines={["자료에서 뽑은 낱말·구·서술어예요. 「구2」 「구3」 = 몇 낱말짜리 구."]} ex="「후보 물질 구2」 = 두 낱말이 붙어 다니는 말." />,
    status: <TipBody title="상태" lines={["지도에 보임 · 순위 밖(개수 넘침) · 기준 미달(횟수 모자람) · 접힌 말(다른 말 아래로) · 잡음 · 뺀 낱말"]} ex="「기준 미달」 = 기준 횟수보다 적게 나와 빠졌어요." />,
    count: <TipBody title="횟수" lines={["이 말이 나온 문장 수예요(한 문장에 두 번 나와도 1).", "한 낱말은 더 긴 구 안에 든 자리는 빼고 세요."]} ex="「생성 모델」 속 「생성」은 「생성」의 횟수에 안 들어가요." />,
  };
  // 표 머리 설정 행: 모두 같은 모양(이름표 52px · 손잡이 · 값), 손잡이·값은 테마 오렌지. 문장 안 숫자칸은 같은 높이·폭, 화살표 없음.
  const num = "mx-1 inline-block h-5 w-9 rounded border border-line bg-surface px-1 text-center align-middle text-[11.5px] font-semibold tabular-nums text-ink [appearance:textfield] disabled:opacity-50 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";
  const sRow = "flex items-center gap-1.5 text-[11.5px] font-normal text-ink-2";
  const sSlider = "block h-4 min-w-0 flex-1 cursor-pointer accent-[#C8643F] disabled:cursor-not-allowed";
  const sVal = "w-10 shrink-0 text-right font-semibold tabular-nums text-[#C8643F]";
  /** 열 이름 줄: 모든 열이 같은 선 아래 같은 높이에 */
  const title = (node: ReactNode, justify = "") => <span className={clsx("mt-2 flex min-h-[22px] items-end border-t border-line pt-1.5", justify)}>{node}</span>;
  const head = (col: Col, label: string, tip: ReactNode | (() => ReactNode)) => (
    <Hint wrap tip={tip}>
      <button type="button" onClick={() => setSort((s) => ({ col, asc: s.col === col ? !s.asc : col === "text" || col === "rank" || col === "status" }))} aria-label={`${label} — 눌러서 정렬`} className={clsx("flex cursor-pointer items-center gap-0.5 whitespace-nowrap font-semibold hover:text-ink", sort.col === col ? "text-ink" : "text-ink-2")}>
        <span className="underline decoration-ink-3/60 decoration-dotted underline-offset-[3px]">{label}</span>
        <span className="text-[10px]" aria-hidden>{sort.col === col ? (sort.asc ? "▲" : "▼") : "↕"}</span>
      </button>
    </Hint>
  );
  const line = (r: (typeof table.tops)[number], child = false) => {
    const kids = table.kids.get(r.text);
    const dim = r.status !== "map";
    return (
      <tr key={(child ? "c:" : "") + r.text} data-status={r.status} onClick={() => setPicked(picked === r.text ? null : r.text)} onMouseEnter={() => setHover(r.text)} onMouseLeave={() => setHover(null)}
        className={clsx("cursor-pointer border-t border-line transition-colors duration-200", picked === r.text ? "bg-accent/12" : hover === r.text ? "bg-paper-2" : child ? "bg-paper-2/40" : "")}>
        <td className={clsx("px-2 py-1.5 text-right tabular-nums text-ink-3", dim && "opacity-45")}>{r.status === "map" || r.status === "rank" || r.status === "hidden" ? r.rank : "–"}</td>
        <td className="px-2 py-1.5">
          <span className={clsx("flex items-center gap-1 whitespace-nowrap", child && "pl-4")}>
            {kids ? (
              <button type="button" onClick={(e) => { e.stopPropagation(); setOpen((o) => { const n = new Set(o); if (!n.delete(r.text)) n.add(r.text); return n; }); }} aria-expanded={open.has(r.text)} aria-label={`${r.text}에 접힌 말 ${kids.length}개 ${open.has(r.text) ? "접기" : "펼치기"}`} title={`접힌 말 ${kids.length}개`} className="flex h-5 shrink-0 cursor-pointer items-center rounded-full bg-accent/12 pl-0.5 pr-1.5 text-[11px] font-semibold text-accent hover:bg-accent/20">
                {open.has(r.text) ? <ChevronDown size={13} /> : <ChevronRight size={13} />}{kids.length}
              </button>
            ) : null}
            {(() => { // 낱말 칸은 줄바꿈 없이: 6글자 넘으면 6글자 + 「…」, 마우스를 올리면 위쪽 말풍선에 전체 낱말(사장님 12/11)
              const short = cutWord(r.text, 6), cut = short !== r.text;
              const word = <span data-testid="ms-word" data-cut={cut || undefined} className={clsx("whitespace-nowrap font-medium", dim && "opacity-45", r.status === "excluded" && "line-through")}>{short}</span>;
              return cut ? <Hint wrap tip={<b className="text-[13px]">{r.text}</b>}>{word}</Hint> : word;
            })()}
            {r.kind === "predicate" ? <span className="shrink-0 text-[10.5px] text-ink-3">서술어</span> : r.text.includes(" ") ? <span className="shrink-0 rounded bg-accent/12 px-1 text-[10.5px] font-semibold text-accent" title={`${r.words ?? 2}묶음짜리 말(구)`}>구{r.words ?? 2}</span> : null}
            {r.mark ? <span className={clsx("shrink-0 rounded-full px-1.5 text-[10.5px] font-semibold", r.mark === "new" ? "bg-ok/20 text-ok" : "bg-bad/15 text-bad")}>{r.mark === "new" ? "＋새로" : "－빠짐"}</span> : null}
          </span>
        </td>
        <td className="px-1 py-1.5">
          {editable ? (
            <span className="flex items-center gap-1.5">
              <button type="button" onClick={(e) => { e.stopPropagation(); if (isOut(r.text)) restore(r.text); else exclude(r.text); }} className="cursor-pointer whitespace-nowrap rounded-full border border-line px-2 py-0.5 text-[11.5px] text-ink-2 hover:bg-paper-3">{isOut(r.text) ? "되살리기" : "빼기"}</button>
              {(() => { // 지도 보이기 토글: 순위 밖 → 보이기, 지도에 있음 → 숨기기, 고정한 것 → 풀기
                const shown = inList("show", r.text), hidden = inList("hide", r.text);
                if (!preview?.after.pins) return null; // 분석 서버가 아직 옛 판이면 눌러도 반응이 없으니 숨긴다(서버 재시작 뒤 저절로 보임)
                if (!shown && !hidden && r.status !== "map" && r.status !== "rank") return null;
                const [next, label, tip] = hidden ? [null, "숨김 풀기", "다시 순위대로 지도에 올라가요"] : shown ? [null, "보이기 풀기", "다시 순위대로 — 순위 밖이면 지도에서 빠져요"] : r.status === "rank" ? ["show" as const, "보이기", `${draft.top}위 밖이어도 이 낱말을 지도에 올려요`] : ["hide" as const, "숨기기", "분석엔 남기고 지도에서만 내려요(다음 순위 낱말이 올라와요)"];
                return (
                  <button type="button" data-testid="ms-pin" title={tip} aria-pressed={shown || hidden} onClick={(e) => { e.stopPropagation(); pin(next, r.text); }}
                    className={clsx("flex cursor-pointer items-center gap-0.5 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[11.5px] hover:bg-paper-3", shown ? "border-ok/50 bg-ok/12 text-ok" : hidden ? "border-line bg-paper-3 text-ink-3" : "border-line text-ink-2")}>
                    {next === "hide" || shown ? <EyeOff size={12} aria-hidden /> : <Eye size={12} aria-hidden />}{label}
                  </button>
                );
              })()}
            </span>
          ) : null}
        </td>
        <td className="whitespace-nowrap px-1 py-1.5"><span className={clsx("rounded-full px-1.5 py-0.5 text-[11.5px] font-semibold", STATUS[r.status].tone)}>{r.status === "rank" ? `${draft.top}위 밖` : r.status === "map" && inList("show", r.text) ? "📌 보이기" : STATUS[r.status].label}</span></td>
        <td className={clsx("relative px-2 py-1.5 text-right tabular-nums", dim && "opacity-45")} title={r.total !== r.count ? `긴 말에 든 자리를 빼기 전 ${r.total}회` : undefined}><Bar value={r.count / table.most} mark={need / table.most} /><span className="relative">{r.count}</span></td>
        <td className={clsx("relative px-2 py-1.5 text-right tabular-nums", dim && "opacity-45")}><Bar value={r.dn ?? r.distinctiveness} tone="bg-[#59a14f]/25" /><Hint className="relative" tip={() => distinctTip(r)}>{(r.dn ?? r.distinctiveness).toFixed(2)}</Hint></td>
        <td className={clsx("relative px-2 py-1.5 text-right tabular-nums", dim && "opacity-45")}><Bar value={r.influence} tone="bg-[#f59e0b]/25" /><Hint className="relative" tip={() => influenceTip(r)}>{r.influence.toFixed(2)}</Hint></td>
      </tr>
    );
  };

  const layout = L.layout;
  const top = layout?.order[layout.order.length - 1] ?? null;
  const narrow = L.size.w > 0 && L.size.w < NARROW;
  const tableEl = (
      <div className={clsx("transition-opacity duration-200", loading && "opacity-60")} data-testid="ms-table">
        <p className="border-b border-line bg-paper-2 px-3 py-1.5 text-[12px] text-ink-2"><b className="text-[#C8643F]">최소 횟수</b> — 이보다 적게 나온 낱말은 지도에서 뺍니다. 열 머리를 누르면 정렬, 줄의 「빼기」로 낱말을 뺄 수 있어요. 「보이기」는 순위 밖 낱말도 지도에 올리고, 「숨기기」는 지도에서만 내려요.
          <label className="ml-2 inline-flex cursor-pointer items-center gap-1 whitespace-nowrap font-semibold text-ink"><Hint tip={T.filter}>보기</Hint>
            <select value={onlyPhrases} onChange={(e) => setOnlyPhrases(Number(e.target.value) as 0 | 2 | 3)} aria-label="묶음 수로 거르기" className="h-6 cursor-pointer rounded-md border border-line bg-surface px-1 text-[12px]">
              <option value={0}>전체</option><option value={2}>구만(2묶음 이상)</option><option value={3}>긴 구만(3묶음 이상)</option>
            </select>
          </label>
          {preview?.after.phraseStages ? <span className="mt-0.5 block text-ink-3" data-testid="ms-stages">구(두 묶음 넘는 말) 후보 {preview.after.phraseStages.all}개 → 문장 2개 이상 {preview.after.phraseStages.twoPlus} → 더 긴 구에 묻힌 것·잡음 빼고 {preview.after.phraseStages.afterNoise} → 겹치는 말 접고 {preview.after.phraseStages.afterFold} → 지도에 {preview.after.phraseStages.onMap}개. 그중 긴 구(3묶음 이상): 후보 {preview.after.phraseStages.longAll} → 문장 2개 이상 {preview.after.phraseStages.longTwoPlus} → 접고 {preview.after.phraseStages.longAfterFold} → 지도에 {preview.after.phraseStages.longOnMap}개. 구는 문장 2개 이상, 한 낱말은 구 밖에서 {need}회 이상 나와야 지도에 올라요.</span> : null}</p>
        <table className="w-full min-w-[850px] table-fixed border-separate border-spacing-0 text-[13px]">
          {/* 빼기·상태는 낱말 바로 옆(좁은 폭에서 가로로 밀지 않아도 뺄 수 있게), 숫자 열 3개는 같은 폭 */}
          <colgroup><col style={{ width: 40 }} /><col /><col style={{ width: 160 }} /><col style={{ width: 88 }} /><col style={{ width: 180 }} /><col style={{ width: 110 }} /><col style={{ width: 160 }} /></colgroup>
          <thead className="sticky top-0 z-10 bg-surface-2 text-left align-bottom text-[12px] text-ink-3">
            <tr>
              <th className="w-10 px-2 py-2 text-right">{title(head("rank", "순위", T.rank), "justify-end")}</th>
              <th className="px-2 py-2">{title(head("text", "낱말", T.text))}</th>
              <th className="px-1 py-2">{title(null)}</th>
              <th className="px-1 py-2">{title(head("status", "상태", T.status))}</th>
              <th className="px-2 py-2">
                {/* 설정 행 = 이름표 · 손잡이 · 값 한 줄. 그 아래 회색 문장 안에 숫자칸. 맨 아래 선 밑이 열 이름(사장님 12/11) */}
                <span className={sRow}>
                  <Hint tip={T.need} className="w-[52px] shrink-0">최소 횟수</Hint>
                  <input type="range" min={1} max={Math.max(12, need)} step={1} value={need} disabled={!editable} onChange={(e) => setNeed(Number(e.target.value))} aria-label="최소 횟수 손잡이" data-testid="ms-need" className={sSlider} />
                  <span className={sVal}>{need}회</span>
                </span>
                <span className="mt-1 block text-[11px] font-normal leading-[22px] text-ink-3">
                  <span className="whitespace-nowrap"><Hint tip={T.per}>글</Hint><input type="number" min={1} max={1000} value={per} disabled={!editable} onChange={(e) => set({ ratio: 1 / clamp(Number(e.target.value), 1, 1000) })} className={num} aria-label="글 몇 개마다 1번" />개마다 1번,</span>{" "}
                  <span className="whitespace-nowrap"><Hint tip={T.min}>적어도</Hint><input type="number" min={1} max={50} value={draft.min} disabled={!editable} onChange={(e) => set({ min: clamp(Number(e.target.value), 1, 50) })} className={num} aria-label="최소 횟수 최솟값" />번 나온 낱말만</span>
                </span>
                {title(head("count", "횟수", T.count), "justify-end")}
              </th>
              <th className="px-2 py-2">{title(head("distinctiveness", "낱말 개성", () => distinctTip()), "justify-end")}</th>
              <th className="px-2 py-2">
                {(["a", "b", "phraseBoost"] as const).map((k) => (
                  <label key={k} className={clsx(sRow, "mb-1")}>
                    <Hint tip={T[k]} className="w-[52px] shrink-0">{k === "a" ? "횟수 a" : k === "b" ? "개성 b" : "구 가산"}</Hint>
                    <input type="range" min={k === "phraseBoost" ? 1 : 0} max={k === "phraseBoost" ? 2 : 1} step={0.05} value={draft[k]} disabled={!editable} onChange={(e) => set({ [k]: Number(e.target.value) })} className={sSlider} aria-label={k === "a" ? "횟수 계수 a" : k === "b" ? "낱말 개성 계수 b" : "구 길이 가산"} />
                    <span className={sVal}>{k === "phraseBoost" ? "×" : ""}{draft[k].toFixed(k === "phraseBoost" ? 1 : 2)}</span>
                  </label>
                ))}
                {title(head("influence", "영향력", () => influenceTip()), "justify-end")}
              </th>
            </tr>
          </thead>
          <tbody>
            {table.tops.flatMap((r) => [line(r), ...(open.has(r.text) ? (table.kids.get(r.text) ?? []).map((k) => line(k, true)) : [])])}
            {!table.tops.length ? <tr><td colSpan={7} className="px-3 py-6 text-ink-3">{preview ? "두 번 넘게 나온 말이 아직 없어요." : "낱말을 세는 중…"}</td></tr> : null}
          </tbody>
        </table>
      </div>
  );
  const side = L.size.w >= 900;
  const content: Record<Tool, React.ReactNode> = {
    table: (
      <div className="flex h-full min-h-0 flex-col">
        {/* 뺀 낱말: 따로 창 없이 표 위 띠에 — 직접 쓰기 · 칩(✕ 되살리기) · 「뺀 것만 보기」 */}
        <div data-testid="ms-excluded" className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line bg-surface px-3 py-1.5">
          <Ban size={14} aria-hidden className="text-bad" />
          <b className="text-[12.5px]">뺀 낱말 {draft.exclude.length}개</b>
          <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); exclude(word); setWord(""); }}>
            <input value={word} onChange={(e) => setWord(e.target.value)} maxLength={40} disabled={!editable} placeholder="뺄 낱말 (예: 공식)" aria-label="뺄 낱말" className="h-7 w-36 rounded-lg border border-line bg-surface px-2 text-[12.5px] disabled:opacity-50" />
            <Button size="sm" type="submit" className="cursor-pointer" disabled={!editable || !word.trim()}>빼기</Button>
          </form>
          {draft.exclude.map((w) => (
            <span key={w} className="inline-flex items-center gap-1 rounded-full bg-bad/10 py-0.5 pl-2.5 pr-1 text-[12.5px]">
              {w}
              <button type="button" disabled={!editable} onClick={() => restore(w)} aria-label={`${w} 되살리기`} title="되살리기" className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-ink-3 hover:bg-paper-3 hover:text-ink"><X size={12} /></button>
            </span>
          ))}
          <label className="ml-auto flex cursor-pointer items-center gap-1 whitespace-nowrap text-[12px]"><input type="checkbox" checked={onlyOut} onChange={(e) => setOnlyOut(e.target.checked)} />뺀 낱말만 보기</label>
        </div>
        <div className={clsx("flex min-h-0 flex-1", !side && "flex-col")}>
          <div className="min-h-0 min-w-0 flex-1 overflow-auto">{tableEl}</div>
          <div data-testid="ms-map-pane" className={clsx("flex shrink-0 flex-col border-line", side ? "w-[320px] border-l" : "h-60 border-t")}>
            <MiniMap rows={table.onMap} below={table.below} focus={focus} onPick={(t) => setPicked(t)} topics={preview?.after.topics} side={preview?.after} onOut={editable ? exclude : undefined} />
          </div>
        </div>
      </div>
    ),
  };
  const check = "flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-[12.5px]";

  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} aria-label="텍스트 마이닝 설정" data-testid="mining-settings" className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface transition-[width,margin] duration-300 ease-out max-sm:mb-24 motion-reduce:transition-none"
      style={{ height: "min(860px, calc(100vh - 170px))", minHeight: 520, ...(wide ? { width: "min(1280px, calc(100vw - 2rem))", marginLeft: "calc(50% - min(640px, 50vw - 1rem))" } : {}) }}>
      {/* 위 도구 띠 */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-panel py-2.5 pl-4 pr-2">
        <h2 className="text-[15px] font-bold">텍스트 마이닝 설정</h2>
        {/* 방식: 연구팀이 넣고 싶어 한 세 방식을 드롭다운 대신 카드로 크게(사장님 12/11). 고른 카드는 오렌지 테두리·채움 */}
        <div role="radiogroup" aria-label="낱말 뽑는 방식" className="flex flex-wrap items-center gap-1.5" data-testid="ms-methods">
          <span className="text-[12.5px] font-semibold">방식</span>
          {METHODS.map((m) => {
            const on = draft.method === m.key, teacherLock = m.key === "deep" && deepLocked, locked = (m.key === "lda" && !!ldaBlocked) || teacherLock;
            return (
              <Hint key={m.key} wrap tip={teacherLock ? <>{m.tip}<span data-testid="ms-deep-locked-tip" className="mt-2 block font-semibold text-warn">🔒 {FEATURE_LOCKED}</span></> : locked ? <>{m.tip}<span className="mt-2 block font-semibold text-warn">🔒 {ldaBlocked}. 자료를 더 모으면 고를 수 있어요.</span></> : m.tip}>
                <button type="button" role="radio" aria-checked={on} aria-disabled={!editable || locked} data-testid={`ms-method-${m.key}`} onClick={() => { if (editable && !locked) set({ method: m.key }); else if (editable && locked && m.key === "lda") toast({ message: `${ldaBlocked}. 자료를 더 모으면 LDA 를 고를 수 있어요.`, duration: 8000 }); }}
                  className={clsx("flex w-[205px] items-center gap-2 rounded-xl border-2 px-2.5 py-1.5 text-left transition-colors duration-200", on ? "border-[#D97757] bg-[#D97757]/12 shadow-sm" : "border-line bg-surface hover:border-[#D97757]/55 hover:bg-[#D97757]/5", editable && !locked ? "cursor-pointer" : "cursor-not-allowed", locked && "opacity-60")}>
                  <span className={clsx("flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors duration-200", on ? "bg-[#D97757] text-white" : "bg-[#D97757]/12 text-[#C8643F]")}><m.icon size={17} aria-hidden /></span>
                  <span className="min-w-0">
                    <b className={clsx("block text-[13.5px] leading-tight", on ? "text-[#C8643F]" : "text-ink")}>{m.name}{on ? " ✓" : ""}</b>
                    {teacherLock ? <span data-testid="ms-deep-locked" role="note" className="block truncate text-[11px] leading-snug text-ink-3">🔒 {FEATURE_LOCKED}</span> : locked ? <span data-testid="ms-lda-blocked" role="note" className="block truncate text-[11px] leading-snug text-ink-3">🔒 문장 {preview?.after.sentences ?? 0}개라 아직 못 골라요</span> : <span className="block truncate text-[11.5px] leading-snug text-ink-2">{m.line}</span>}
                  </span>
                </button>
              </Hint>
            );
          })}
        </div>
        {draft.method === "lda" ? (
          <label className={check}>
            <Hint tip={T.topics}>주제 수</Hint>
            <select value={draft.topics} disabled={!editable} onChange={(e) => set({ topics: Number(e.target.value) })} aria-label="주제 수" className="select-pill h-8 cursor-pointer rounded-full bg-paper-2 pl-3 text-[12.5px] font-medium">
              {[0, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n ? `${n}개` : "자동"}</option>)}
            </select>
          </label>
        ) : null}
        {draft.method === "lda" ? (
          <>
            <label className={check} data-testid="ms-lda-alpha">
              <Hint tip={T.ldaAlpha}>주제 섞임 α</Hint>
              <input type="range" min={0.05} max={3} step={0.05} value={draft.ldaAlpha} disabled={!editable} onChange={(e) => set({ ldaAlpha: Number(e.target.value) })} className="w-24 cursor-pointer accent-[#C8643F]" aria-label="주제 섞임 α" />
              <b className="w-8 tabular-nums">{draft.ldaAlpha.toFixed(2)}</b>
            </label>
            <label className={check} data-testid="ms-lda-eta">
              <Hint tip={T.ldaEta}>낱말 몰림 β</Hint>
              <input type="range" min={0.05} max={3} step={0.05} value={draft.ldaEta} disabled={!editable} onChange={(e) => set({ ldaEta: Number(e.target.value) })} className="w-24 cursor-pointer accent-[#C8643F]" aria-label="낱말 몰림 β" />
              <b className="w-8 tabular-nums">{draft.ldaEta.toFixed(2)}</b>
            </label>
            <label className={check} data-testid="ms-lda-mindf">
              <Hint tip={T.ldaMinDf}>LDA 최소 출현</Hint>
              <select value={draft.ldaMinDf} disabled={!editable} onChange={(e) => set({ ldaMinDf: Number(e.target.value) })} aria-label="LDA 최소 출현" className="select-pill h-8 cursor-pointer rounded-full bg-paper-2 pl-3 text-[12.5px] font-medium">
                {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n}번</option>)}
              </select>
            </label>
            <label className={check} data-testid="ms-lda-lambda">
              <Hint tip={T.ldaLambda}>개성 기준 λ</Hint>
              <input type="range" min={0} max={1} step={0.05} value={draft.ldaLambda} disabled={!editable} onChange={(e) => set({ ldaLambda: Number(e.target.value) })} className="w-24 cursor-pointer accent-[#C8643F]" aria-label="개성 기준 λ" />
              <b className="w-9 tabular-nums">{Math.round(draft.ldaLambda * 100)}%</b>
            </label>
          </>
        ) : null}
        {draft.method === "deep" ? (
          <label className={check}><input type="checkbox" checked={draft.byQuestion} disabled={!editable} onChange={(e) => set({ byQuestion: e.target.checked })} className="h-4 w-4 cursor-pointer accent-[var(--accent)]" aria-label="내 질문과 뜻이 가까운 말 우선" /><Hint tip={T.byQuestion}>내 질문과 가까운 말 우선</Hint></label>
        ) : null}
        <label className={check}><input type="checkbox" checked={draft.merge} disabled={!editable} onChange={(e) => set({ merge: e.target.checked })} className="h-4 w-4 cursor-pointer accent-[var(--accent)]" aria-label="겹치는 말 접기" /><Hint tip={T.merge}>겹치는 말 접기</Hint></label>
        <label className={check}><input type="checkbox" checked={draft.noise} disabled={!editable} onChange={(e) => set({ noise: e.target.checked })} className="h-4 w-4 cursor-pointer accent-[var(--accent)]" aria-label="잡음 빼기" /><Hint tip={T.noise}>잡음 빼기</Hint></label>
        <label className={check}>
          <Hint tip={T.top}>지도에 올릴 개수</Hint>
          <input type="range" min={10} max={60} step={1} value={draft.top} disabled={!editable} onChange={(e) => set({ top: Number(e.target.value) })} className="w-24 cursor-pointer accent-[#C8643F]" aria-label="지도에 올릴 개수" />
          <b className="w-5 tabular-nums">{draft.top}</b>
        </label>
        <label className={check}>
          <Hint tip={T.phraseShare}>구 우선</Hint>
          <input type="range" min={0} max={1} step={0.05} value={draft.phraseShare} disabled={!editable} onChange={(e) => set({ phraseShare: Number(e.target.value) })} className="w-24 cursor-pointer accent-[#C8643F]" aria-label="구 우선 정도" />
          <b className="w-9 tabular-nums">{Math.round(draft.phraseShare * 100)}%</b>
        </label>
        <label className={check}>
          <Hint tip={T.longPhrase}>긴 구 보이기</Hint>
          <input type="range" min={0} max={1} step={0.1} value={draft.longPhrase} disabled={!editable} onChange={(e) => set({ longPhrase: Number(e.target.value) })} className="w-24 cursor-pointer accent-[#C8643F]" aria-label="긴 구 보이기" />
          <b className="w-9 tabular-nums">{Math.round(draft.longPhrase * 100)}%</b>
        </label>
        <span className="ml-auto flex flex-wrap items-center justify-end gap-1.5" data-testid="ms-actions">
          {dirty ? <span className="rounded-full bg-warn/15 px-2.5 py-1 text-[12.5px] font-semibold text-warn" title={changed.map((c) => c.text).join("\n")} data-testid="ms-changed">바뀐 것 {changed.length}개</span> : null}
          <Button size="sm" variant={dirty ? "primary" : "secondary"} className={clsx("cursor-pointer", !dirty && "opacity-50")} disabled={!editable || !dirty} loading={busy === "apply"} onClick={() => save({ settings: draft }, "apply")} title="적용 (⌘Enter)">적용</Button>
          <Button size="sm" className="cursor-pointer" disabled={!dirty || !!busy} onClick={() => setAsk({ kind: "discard" })} title="바꾼 것 버리기 (Esc)">취소</Button>
          <Button size="sm" variant="ghost" className="cursor-pointer" disabled={!editable || !saved.prev || !!busy} loading={busy === "revert"} onClick={() => save({ revert: true }, "revert")} title={saved.prev ? "적용하기 직전 설정으로 돌아가요" : "아직 되돌릴 설정이 없어요"}><RotateCcw size={13} /> 되돌리기</Button>
          <Button size="sm" variant="ghost" className="cursor-pointer" disabled={!editable || same(draft, saved.defaults)} onClick={() => change(saved.defaults, "defaults")} title="처음 값으로 채워요(적용을 눌러야 저장)">기본값</Button>
          <span className="mx-0.5 h-5 w-px bg-line" aria-hidden />
          {loading ? <span className="flex items-center gap-1.5 text-[12.5px] text-ink-3"><Spinner /> 다시 세는 중…</span> : null}
          <button type="button" onClick={() => setHow((v) => !v)} aria-expanded={how} aria-label="지금 실제로 어떻게 뽑나요?" title="지금 실제로 어떻게 뽑나요?" className="pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-ink-2 hover:bg-paper-2 hover:text-ink"><CircleHelp size={17} /></button>
          <button type="button" onClick={() => { L.fitNextResize(); setWide((v) => !v); }} aria-label={wide ? "작업대 원래 크기로" : "작업대 크게"} title={wide ? "원래 크기로" : "작업대 크게 (화면 폭까지)"} className="pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-ink-2 hover:bg-paper-2 hover:text-ink">{wide ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
          <button type="button" onClick={() => (dirty ? setAsk({ kind: "leave", go: onClose }) : onClose())} aria-label="닫기" title="닫고 자료 찾기로" className="pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-ink-2 hover:bg-paper-2 hover:text-ink"><X size={17} /></button>
        </span>
      </div>
      <Collapse open={how} className="shrink-0">
        <p className="border-b border-line bg-paper-2 px-4 py-2.5 text-[12.5px] leading-relaxed text-ink-2" data-testid="ms-method">
          <b>지금:</b> {preview?.after.method ?? "띄어쓰기 묶음 빈도 + 배경 문서 빈도"}.
          <br />세 방식 모두 후보는 같아요: 글을 형태소로 쪼개기 전에 띄어쓰기 단위로 1~3묶음을 세고(「생성 모델」=「생성모델」, 끝의 조사는 뗌), 기준 횟수·잡음·겹치는 말 접기를 거쳐요. 방식에 따라 달라지는 것은 그 후보의 영향력과 순서예요. TF-IDF 계열의 낱말 개성은 주제가 다른 글 {preview?.after.backgroundDocs ?? 0}편과 흔한 뉴스 말 목록으로 계산해요. LDA 는 문장 3개씩을 한 문서로 묶어 주제를 찾고, 문장이 기준보다 적으면 고를 수 없어요. 기준을 넘어도 돌릴 때마다 주제가 달라질 수 있는 시험판이에요.
        </p>
      </Collapse>
      {!editable ? <Notice className="m-2 shrink-0">내 활동 공간에서만 바꿀 수 있어요. 지금은 보기만 돼요.</Notice> : null}
      {preview?.after.notice && !loading ? <Notice tone="warn" className="m-2 shrink-0">{preview.after.notice}</Notice> : null}
      {view.key === request && view.error ? <Notice tone="bad" className="m-2 shrink-0">{view.error}</Notice> : null}

      <div className="flex min-h-0 flex-1">
        <ToolPalette
          groups={[{ step: 1, label: "조정", tools: [{ key: "table" as Tool, ...TOOLS.table }] }]}
          openTools={new Set(layout?.order ?? [])}
          topTool={top}
          onPick={(t) => L.open(t)}
        />
        <Canvas canvasRef={L.canvasRef} extent={layout && !layout.max && !narrow ? extentOf(layout.wins) : { w: 0, h: 0 }}>
          {layout && !layout.order.length ? <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-ink-3">왼쪽 도구를 눌러 창을 열어요.</div> : null}
          {(Object.keys(TOOLS) as Tool[]).map((t) => {
            const win = layout?.wins[t];
            const i = layout ? layout.order.indexOf(t) : -1;
            if (!layout || !win || i < 0) return null;
            const isTop = t === top;
            return (
              <WindowFrame key={t} title={`낱말 표 · 후보 ${preview?.after.table.length ?? 0}개 중 지도에 ${table.tally.map}개`} icon={TOOLS[t].icon} win={win} z={i + 1} top={isTop}
                maximized={narrow || layout.max === t || (!!layout.max && isTop)} hidden={(narrow || !!layout.max) && !isTop} bounds={L.size}
                onFocus={() => L.focus(t)} onPlace={(p) => L.place(t, p)} onClose={() => L.close(t)} onCollapse={() => L.toggleCollapse(t)} onMax={() => L.toggleMax(t)} bodyClassName="p-0">
                {!ids.length ? <Notice className="m-3">자료가 아직 없어요. 「자료 찾기」에서 자료를 넣으면 볼 수 있어요.</Notice> : content[t]}
              </WindowFrame>
            );
          })}
        </Canvas>
      </div>

      {/* 아래 띠: 요약 (적용·취소·되돌리기·기본값은 늘 보이게 위 도구 띠로 올렸다) */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-line bg-panel py-2.5 pl-4 pr-4 sm:pl-44">{/* 왼쪽 아래 떠 있는 단추(예시 보기·단계 안내)에 가리지 않게 왼쪽을 비운다 */}
        <p className="ml-auto text-[12.5px] text-ink-2" data-testid="ms-threshold" aria-live="polite">
          자료 <b>{ids.length}개</b> · 기준 <b>{need}회</b> · 지도에 <b>{table.tally.map}개</b>
          <span className="text-ink-3"> · 순위 밖 {table.tally.rank} · 기준 미달 {table.tally.below} · 접힌 말 {table.tally.folded} · 잡음 {table.tally.noise} · 뺀 낱말 {table.tally.excluded}{draft.show.length ? ` · 📌 보이기 ${draft.show.length}` : ""}{table.tally.hidden ? ` · 숨김 ${table.tally.hidden}` : ""}</span>
          {dirty ? <span className="ml-1.5 rounded-full bg-warn/15 px-2 py-0.5 font-semibold text-warn">아직 적용 안 함</span> : null}
        </p>
      </div>
      {/* 확인 창: 안 적용한 변경이 있는 채로 나가려 할 때 / 취소(Esc)로 버리려 할 때. Esc·✕ = 계속 고치기 */}
      <Modal open={!!ask} onClose={() => setAsk(null)} title={ask?.kind === "leave" ? `바꾼 설정 ${changed.length}개를 아직 적용하지 않았어요` : `바꾼 설정 ${changed.length}개를 버릴까요?`} size="sm">
        <div data-testid="ms-ask" onKeyDown={(e) => {
          // 초점 가두기: Tab 이 이 창의 단추 안에서만 돈다
          if (e.key !== "Tab") return;
          const els = [...e.currentTarget.querySelectorAll<HTMLElement>("button")];
          const i = els.indexOf(document.activeElement as HTMLElement);
          e.preventDefault();
          els[(i + (e.shiftKey ? -1 : 1) + els.length) % els.length]?.focus();
        }}>
          <ul className="max-h-40 space-y-0.5 overflow-auto rounded-xl bg-paper-2 px-3.5 py-2.5 text-[13px] text-ink-2">
            {changed.map((c, i) => <li key={i}>· {c.text}</li>)}
          </ul>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            {ask?.kind === "leave" ? (
              <>
                <Button variant="primary" className="cursor-pointer" disabled={!editable} loading={busy === "apply"} onClick={async () => { const go = ask.go; if (await save({ settings: draft }, "apply")) { setAsk(null); go(); } }}>적용하고 이동</Button>
                <Button className="cursor-pointer" onClick={() => { const go = ask.go; setDraft(applied); history.current = { undo: [], redo: [], last: null }; setAsk(null); live.current.dirty = false; go(); }}>적용 안 하고 이동</Button>
              </>
            ) : (
              <Button variant="danger" className="cursor-pointer" onClick={() => { change(applied, "cancel"); setAsk(null); }}>바꾼 것 버리기</Button>
            )}
            <Button variant="ghost" className="cursor-pointer" onClick={() => setAsk(null)}>계속 고치기</Button>
          </div>
        </div>
      </Modal>
      {createPortal(
        <AnimatePresence>
          {ldaWait ? (
            <motion.div key="lda-wait" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1, transition: { duration: 0.2, delay: 0.6 } }} exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.2 } }}
              className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-4">
              <div role="status" aria-live="polite" data-testid="lda-wait" className="pointer-events-auto relative w-[min(420px,100%)] rounded-2xl border border-line bg-surface px-6 pb-5 pt-6 text-center shadow-xl">
                <button type="button" aria-label="안내 닫기" title="닫기(분석은 계속돼요)" onClick={() => setHideWait(request)} className="absolute right-2.5 top-2.5 flex size-8 cursor-pointer items-center justify-center rounded-full text-ink-3 hover:bg-paper-2 hover:text-ink"><X size={16} aria-hidden /></button>
                <span className="mx-auto mb-3 flex size-11 items-center justify-center rounded-full bg-[#D97757]/12 text-[#C8643F]"><Spinner /></span>
                <b className="block text-[15px]">{draft.method === "lda" ? "LDA 주제 분석 중…" : "TF-IDF 특징어 세는 중…"}</b>
                <p className="mt-2 text-[13px] leading-relaxed text-ink-2">다른 단계로 이동해도 계속 진행돼요.<br />끝나면 여기서 바로 볼 수 있어요.</p>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>,
        document.body,
      )}
    </motion.section>
  );
}

/**
 * 4단계(자료 분석하기)에 들어오면 LDA 를 미리 한 번 돌려 둔다(학생이 TF-IDF 그대로여도·「적용」을 안 눌러도).
 * 결과는 분석 서버 캐시(phrases.py 의 lda-fit)에 남아, 나중에 LDA 로 바꾸면 바로 나온다. 화면은 기다리지 않는다.
 * ponytail: 탭마다 같은 자료 묶음은 한 번만(sessionStorage). 반 전체가 동시에 들어오면 같은 계산이 겹칠 수 있다 — 붐비면 서버에 진행 중 잠금을 둔다.
 */
export function useLdaWarmup() {
  const ctx = useRoomCtx();
  const { materials } = useScopedMaterials();
  const ids = useMemo(() => (materials ?? []).map((m) => m.id).join(","), [materials]);
  const student = ctx.viewer.role === "student";
  const personal = ctx.space.kind === "personal";
  useEffect(() => {
    if (!ids || !student) return;
    const key = `ldaWarm:${ctx.groupId}:${personal ? "p" : "g"}:${ids}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {}
    // 되돌리지(abort) 않는다: 다른 단계로 가도 끝까지
    api<Saved>("/api/mining-settings")
      .then((s) => (s.settings.method === "lda" ? null : api("/api/mining-settings/preview", { method: "POST", json: { settings: { ...s.defaults, ...s.settings, method: "lda" }, materialIds: ids.split(","), personal, questions: [] } })))
      .catch(() => { try { sessionStorage.removeItem(key); } catch {} });
  }, [ids, student, personal, ctx.groupId]);
}
