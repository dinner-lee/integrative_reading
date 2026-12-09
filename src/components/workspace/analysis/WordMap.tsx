"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, type PointerEvent as RPointerEvent } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Maximize2, Minimize2, Minus, X } from "lucide-react";
import { api, ClientApiError } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import { Notice, Spinner, clsx } from "../../ui";
import { useRoomCtx } from "../context";
import { Elapsed } from "../Elapsed";
import type { MatchHit } from "../MatchDisplay";
import type { Material } from "../types";
import { Graph, colors, type Link, type Node } from "./ThoughtMap";

/*
 * 낱말 지도(2.0): 자료에 자주 나온 구·서술어를 점으로, 같은 문장에 함께 나온 짝을 선으로 잇는다(옵시디언식 힘 그래프).
 * 학생 화면에는 도구 이름(n-gram·PMI) 대신 「함께 나온 말」로 쓴다. 점을 누르면 그 말이 든 실제 문장을 바구니에 담을 수 있다.
 */

type Hit = { materialId: string; sentenceNumber: number; sentence: string };
type PNode = { id: string; kind: "phrase" | "predicate"; text: string; count: number; cluster: number; inQuestion: boolean; forms: string[]; hits: Hit[] };
type PLink = { source: string; target: string; count: number; pmi: number; w: number; words: string[] };
type PhraseMap = { nodes: PNode[]; links: PLink[]; sentences: number };
type BasketOpt = { key: string; label: string };

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function Mark({ text, forms }: { text: string; forms: string[] }) {
  const re = new RegExp(`(${[...forms].sort((a, b) => b.length - a.length).map(escapeRe).join("|")})`, "g");
  return <>{text.split(re).map((part, i) => (i % 2 ? <mark key={i} className="rounded bg-[#ffd166] px-0.5 text-[#1e1e24]">{part}</mark> : part))}</>;
}

export function WordMap<B extends string>({ question, materials, baskets, placedOf, onPut }: { question: string | null; materials: Material[]; baskets: readonly BasketOpt[]; placedOf: (h: MatchHit) => B | undefined; onPut: (h: MatchHit, b: B) => void }) {
  const ctx = useRoomCtx();
  const request = materials.length ? JSON.stringify({ questions: question ? [question] : [], materialIds: materials.map((m) => m.id), personal: ctx.space.kind === "personal" }) : "";
  const [state, setState] = useState<{ key: string; data?: PhraseMap; error?: string }>({ key: "" });
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    if (!request || !ctx.canEdit) return;
    const controller = new AbortController();
    api<PhraseMap>("/api/phrase-map", { method: "POST", json: JSON.parse(request), signal: controller.signal })
      .then((data) => {
        setState({ key: request, data });
        track("analyze2.wordmap_view", { nodes: data.nodes.length, links: data.links.length }, { stage: "analyze" });
      })
      .catch((err) => {
        if (!controller.signal.aborted) setState({ key: request, error: err instanceof ClientApiError && err.status < 500 ? err.message : "낱말 지도를 만들지 못했어요. 분석 서버를 확인해 주세요." });
      });
    return () => controller.abort();
  }, [request, ctx.canEdit]);
  const data = state.key === request ? state.data : undefined;
  // Graph는 data가 바뀔 때만 다시 배치한다 → 같은 결과면 같은 객체
  const graph = useMemo<{ nodes: Node[]; links: Link[] } | null>(
    () => (data ? { nodes: data.nodes.map((n) => ({ id: n.id, type: "s", text: n.text, cluster: n.cluster, size: n.count, ring: n.inQuestion, kind: n.kind === "predicate" ? "서술어" : "낱말" })), links: data.links.map((l) => ({ source: l.source, target: l.target, w: l.w, words: [], width: l.w })) } : null),
    [data],
  );
  const byTitle = useMemo(() => new Map(materials.map((m) => [m.id, m.title])), [materials]);
  if (!materials.length) return <Notice className="m-3">자료가 아직 없어요. 「자료 불러오기」로 뉴스를 찾아 넣어 주세요.</Notice>;
  if (state.key !== request) return <p className="m-4 flex items-center gap-2 text-sm text-ink-3"><Spinner /> 함께 나온 말을 세는 중… <Elapsed typical="2~5초" /></p>;
  if (state.error || !data || !graph) return <Notice tone="bad" className="m-3">{state.error}</Notice>;
  if (!data.nodes.length) return <Notice className="m-3">자료에 두 번 넘게 나온 말이 아직 없어요. 자료를 더 넣어 주세요.</Notice>;
  const node = data.nodes.find((n) => n.id === selected);
  const pairs = node ? data.links.filter((l) => l.source === node.id || l.target === node.id).slice(0, 6) : [];
  return (
    <div className="@container h-full min-h-0 text-sm" data-testid="wordmap">
      {/* 창이 넓으면 문장 목록은 오른쪽 칸, 좁으면 아래로 */}
      <div className="flex h-full min-h-0 flex-col overflow-hidden @[600px]:flex-row" style={{ background: "#1e1e24" }}>
        <div className="relative min-h-[140px] min-w-0 flex-1 overflow-hidden">
          <div className="absolute left-2 top-2 z-10 flex flex-wrap gap-x-3 gap-y-1 rounded-[12px] bg-[#292933]/90 px-2.5 py-1 text-[11.5px] text-white" title="점이 클수록 자주 나온 말, 선은 같은 문장에 함께 나온 말(굵을수록 자주)">
            <span><span style={{ color: colors[0] }}>●</span> 이름 말(구)</span>
            <span><span style={{ color: colors[1] }}>●</span> 서술어(~하다)</span>
            {question ? <span><span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-[#ffd166] align-middle" /> 내 질문에 있는 말</span> : null}
          </div>
          <Graph
            data={graph}
            label="낱말 지도"
            selected={selected}
            select={(n) => {
              setSelected(n.id);
              track("analyze2.wordmap_node", { term: n.id }, { stage: "analyze" });
            }}
          />
        </div>
        <aside className={clsx("w-full shrink-0 overflow-auto bg-[#292933] p-3 text-white @[600px]:max-h-none @[600px]:w-[300px]", node ? "max-h-[55%]" : "max-h-[30%]")} aria-label="고른 말이 든 문장">
          {!node ? (
            <p className="text-[12.5px] text-gray-300">점을 눌러 보세요. 그 말이 든 실제 문장을 읽고 바구니에 담을 수 있어요.</p>
          ) : (
            <>
              <p className="text-[15px] font-semibold">「{node.text}」</p>
              <p className="mt-0.5 text-[12px] text-gray-300">
                문장 {node.count}개에 나왔어요{node.count > node.hits.length ? ` · 앞 ${node.hits.length}개` : ""}
              </p>
              {pairs.length ? (
                <div className="mt-2 flex flex-wrap gap-1">
                  {pairs.map((l) => {
                    const other = l.source === node.id ? l.target : l.source;
                    return (
                      <button key={other} type="button" onClick={() => setSelected(other)} title="이 말로 옮겨 가기" className="cursor-pointer rounded-full bg-[#454552] px-2 py-0.5 text-[12px] hover:bg-[#5a5a68]">
                        함께 나온 말: {other} · {l.count}번
                      </button>
                    );
                  })}
                </div>
              ) : null}
              <ol className="mt-3 flex flex-col gap-2">
                {node.hits.map((h) => {
                  const hit: MatchHit = { ...h, score: 0, sharedWords: node.forms, tfidfScore: 0, embeddingScore: null };
                  const placed = placedOf(hit);
                  return (
                    <li key={`${h.materialId}:${h.sentenceNumber}`} className={clsx("rounded-[12px] border-l-4 bg-[#343440] p-2.5", placed ? "border-[#59a14f]" : "border-[#D97757]")}>
                      <p className="leading-relaxed">
                        <Mark text={h.sentence} forms={node.forms} />
                      </p>
                      <p className="mt-1 truncate text-[11.5px] text-gray-300" title={byTitle.get(h.materialId)}>
                        {byTitle.get(h.materialId) ?? "자료"}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {baskets.map((b) => (
                          <button
                            key={b.key}
                            type="button"
                            aria-pressed={placed === b.key}
                            onClick={() => onPut(hit, b.key as B)}
                            className={clsx("cursor-pointer rounded-full border px-2 py-0.5 text-[11.5px]", placed === b.key ? "border-[#59a14f] bg-[#59a14f]/25 font-semibold" : "border-[#5a5a68] text-gray-200 hover:bg-[#454552]")}
                          >
                            {b.label}
                          </button>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </aside>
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
type Win = { r: number; b: number; w: number; h: number; mode: WinMode };
const MIN_W = 300;
const MIN_H = 220;
// 오른쪽 아래 「예시 보기 · 읽기 전용」 띠(높이 28px)·알림 위로 띄운다
const DEFAULT_WIN = (): Win => ({ r: 16, b: 48, w: 420, h: 320, mode: typeof window !== "undefined" && window.innerWidth < 900 ? "min" : "win" });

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

export function FloatingWordMap<B extends string>(props: Parameters<typeof WordMap<B>>[0]) {
  const { viewer } = useRoomCtx();
  const key = `wordmapWin:${viewer.id}`;
  // 저장값 + 창 크기(창 크기가 바뀌면 다시 맞춘다). 서버 렌더에서는 null → 아무것도 안 그림
  const snap = useSyncExternalStore(subscribeWin, () => `${localStorage.getItem(key) ?? ""}\n${window.innerWidth}x${window.innerHeight}`, () => null);
  const [live, setLive] = useState<Win | null>(null); // 끄는 동안만
  const win = snap === null ? null : fit(live ?? parseWin(snap.split("\n")[0]));
  const setWin = (next: Win, log?: string) => {
    try { localStorage.setItem(key, JSON.stringify(next)); } catch {}
    winSubs.forEach((f) => f());
    if (log) track("analyze2.wordmap_window", { action: log }, { stage: "analyze" });
  };
  if (!win) return null;

  /** 끌기: move = 위치, 나머지 = 왼쪽(dx)·위(dy) 가장자리로 크기 조절(오른쪽 아래 모서리는 그대로) */
  const drag = (kind: "move" | "left" | "top" | "corner") => (e: RPointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    const start = { x: e.clientX, y: e.clientY, ...win };
    let last: Win = win;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
      const next = kind === "move" ? { ...start, r: start.r - dx, b: start.b - dy } : { ...start, w: kind === "top" ? start.w : start.w - dx, h: kind === "left" ? start.h : start.h - dy };
      last = fit({ r: next.r, b: next.b, w: next.w, h: next.h, mode: start.mode });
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
  // 알약은 늘 오른쪽 아래 구석(창 자리는 기억해 두었다가 펼칠 때 돌아간다)
  const pillStyle = { right: DEFAULT_WIN().r, bottom: DEFAULT_WIN().b };

  return createPortal(
    <AnimatePresence mode="wait" initial={false}>
      {win.mode === "min" || win.mode === "closed" ? (
        <motion.button
          key="pill"
          type="button"
          data-testid="wordmap-pill"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.9 }}
          transition={{ duration: 0.2 }}
          onClick={() => setWin({ ...win, mode: "win" }, win.mode === "min" ? "restore" : "reopen")}
          className={clsx("fixed z-[45] cursor-pointer rounded-full px-4 py-2 text-[13px] font-semibold shadow-lg", win.mode === "min" ? "bg-[#292933] text-white hover:bg-[#343440]" : "border border-line bg-surface text-ink-2 hover:bg-paper-2")}
          style={pillStyle}
          title={win.mode === "min" ? "낱말 지도 펼치기" : "낱말 지도 다시 열기"}
        >
          🕸 낱말 지도 {win.mode === "min" ? "▴" : "열기"}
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
          className={clsx("fixed rounded-2xl shadow-2xl", big ? "z-[60]" : "z-[45]")}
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
          <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#454552] bg-[#1e1e24]">
            <header onPointerDown={big ? undefined : drag("move")} onDoubleClick={() => setWin({ ...win, mode: big ? "win" : "big" }, big ? "shrink" : "enlarge")} className={clsx("flex shrink-0 items-center gap-1 bg-[#292933] py-1.5 pl-3.5 pr-1.5 text-white select-none", !big && "cursor-move")}>
              <p className="min-w-0 flex-1 truncate text-[13px] font-semibold" title="자료에서 같은 문장에 함께 나온 말">🕸 낱말 지도 <span className="font-normal text-gray-300">· 함께 나온 말</span></p>
              <button type="button" className={iconBtn} onClick={() => setWin({ ...win, mode: big ? "win" : "big" }, big ? "shrink" : "enlarge")} title={big ? "작게 (원래 자리로)" : "크게 (가운데 큰 창)"} aria-label={big ? "작게" : "크게"}>{big ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</button>
              <button type="button" className={iconBtn} onClick={() => setWin({ ...win, mode: "min" }, "minimize")} title="최소화" aria-label="최소화"><Minus size={15} /></button>
              <button type="button" className={iconBtn} onClick={() => setWin({ ...win, mode: "closed" }, "close")} title="닫기" aria-label="닫기"><X size={15} /></button>
            </header>
            <div className="min-h-0 flex-1 bg-surface">
              <WordMap {...props} />
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>,
    document.body,
  );
}
