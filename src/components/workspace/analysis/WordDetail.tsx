"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Pin, SquareArrowDownLeft, X } from "lucide-react";
import { track } from "@/lib/client/logger";
import { Collapse, clsx } from "../../ui";
import type { MatchHit } from "../MatchDisplay";
import { SourceLink } from "../SourceLink";
import type { Material } from "../types";
import { BasketAddButton } from "../stages/BasketPicker";
import { FLOAT_RESET } from "../useFloatDrag";
import { groupByWords } from "./shared";

/*
 * 낱말 상세 창: 낱말 지도에서 구를 고르면 그 낱말이 든 문장 목록이 따로 떠 있는 창으로 나온다.
 * 가장 위에 뜨지만 뒤 화면을 막지 않는다(막 없음). 📌 핀을 켜면 다른 단계로 가도·새로고침해도 남고, 끄면 바깥을 누를 때 닫힌다.
 * 「붙이기」로 낱말 지도 창 안 칸에 다시 넣고, 「떼기」로 밖으로 뺀다. 창은 최대 3개.
 * 상태는 이 모듈의 저장소 하나에 두고(학생별 localStorage), 작업 공간 최상위의 <WordDetailWindows>가 그린다.
 */

export type DetailHit = { materialId: string; sentenceNumber: number; sentence: string; title?: string };
export type DetailData = { term: string; text: string; count: number; forms: string[]; hits: DetailHit[]; pairs: { other: string; count: number }[]; influence: number; distinct: number; /** LDA 방식일 때: 이 낱말이 든 주제(지도에서 구 색이 뜻하는 것) */ topic?: { no: number; name: string; color: string } | null; /** Ctrl·⌘ 로 여러 낱말을 골랐을 때: 낱말마다의 문장(든 낱말 수로 묶어 보여 준다) */ words?: { text: string; forms: string[]; hits: DetailHit[] }[] };
export type Geom = { x: number; y: number; w: number; h: number };
/** auto = 아직 안 옮긴 창: 낱말 지도 창 옆에 그 높이(·폭)로 붙어 따라간다. slot = 몇 번째로 연 창(조금씩 비켜 놓기) */
type Win = DetailData & Geom & { id: number; pinned: boolean; auto?: boolean; slot?: number };
type State = { docked: boolean; wins: Win[]; geom: Geom | null };
/** 낱말 지도가 떠 있는 동안(자료 분석하기)만 있는 것: 분류·본문 열기·최신 낱말 자료 */
export type DetailLive = {
  baskets: readonly { key: string; label: string }[];
  placedOf: (h: MatchHit) => string | undefined;
  onPut: (h: MatchHit, b: string) => void;
  onDetail?: (m: Material, sentence: string, words?: string[]) => void;
  byId: Map<string, Material>;
  dataOf: (term: string) => DetailData | undefined;
  /** 붙이기: 낱말 지도 창 안 칸에서 이 낱말을 연다 */
  dock: (term: string) => void;
};

const MAX = 3;
const MIN_W = 260, MIN_H = 200;
const EMPTY: State = { docked: false, wins: [], geom: null };
let key = "";
let state: State = EMPTY;
let live: DetailLive | null = null;
let liveVersion = 0;
let nextId = 1;
const subs = new Set<() => void>();
const liveSubs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const subscribeLive = (f: () => void) => { liveSubs.add(f); return () => { liveSubs.delete(f); }; };

function set(next: State) {
  state = next;
  // 핀 켠 창만 새로고침 뒤 되살린다
  try { if (key) localStorage.setItem(key, JSON.stringify({ docked: next.docked, geom: next.geom, wins: next.wins.filter((w) => w.pinned) })); } catch {}
  subs.forEach((f) => f());
}
function init(viewerId: string) {
  const k = `wordDetail:${viewerId}`;
  if (k === key) return;
  key = k;
  let saved: Partial<State> = {};
  try { saved = JSON.parse(localStorage.getItem(k) || "{}") as Partial<State>; } catch {}
  const wins = (Array.isArray(saved.wins) ? saved.wins : []).filter((w) => w && typeof w.term === "string" && Array.isArray(w.hits)).slice(0, MAX).map((w) => ({ ...w, id: nextId++, pinned: true }));
  state = { docked: saved.docked === true, wins, geom: saved.geom ?? null };
  subs.forEach((f) => f());
}
// 설정의 「자리 모두 처음으로」: 기억한 자리를 지운다(다음에 여는 창부터 처음 자리)
if (typeof window !== "undefined") window.addEventListener(FLOAT_RESET, () => set({ ...state, geom: null }));
export const useDetailState = () => useSyncExternalStore(subscribe, () => state, () => EMPTY);
export function setDetailLive(next: DetailLive | null) { live = next; liveVersion++; liveSubs.forEach((f) => f()); }
export const setDocked = (docked: boolean) => set({ ...state, docked, wins: docked ? state.wins.filter((w) => w.pinned) : state.wins });
export const closeUnpinned = () => { if (state.wins.some((w) => !w.pinned)) set({ ...state, wins: state.wins.filter((w) => w.pinned) }); };

/** 구를 누름: 핀 안 켠 창이 있으면 내용만 바꾸고, 없으면 새 창(3개가 넘으면 가장 오래된 것을 닫는다). 핀 켠 창은 그대로 둔다 */
export function openDetail(d: DetailData) {
  if (state.wins.some((w) => w.pinned && w.term === d.term)) return closeUnpinned(); // 이미 고정해 둔 낱말
  const at = state.wins.findIndex((w) => !w.pinned);
  if (at >= 0) return set({ ...state, wins: state.wins.map((w, i) => (i === at ? { ...w, ...d } : w)) });
  const n = state.wins.length;
  // 12/17 사장님 「키워드 들어간 문장 완전 왼쪽 위에 고정, 너비는 좁게」: 새 창은 늘 화면 왼쪽 위, 폭 380(끌어 옮긴 창은 그 창만 그 자리)
  const g = topLeftPane();
  const wins = [...state.wins.slice(n >= MAX ? 1 : 0), { ...d, ...g, x: g.x + 28 * n, y: g.y + 28 * n, id: nextId++, pinned: false, slot: n }];
  set({ ...state, wins });
}

/** 고른 낱말이 든 문장 창(낱말 상세·관련 문장 보기)의 처음 자리: 화면 왼쪽 위, 폭 380, 화면 높이만큼 */
export const topLeftPane = (): Geom => ({ x: 8, y: 8, w: Math.min(380, window.innerWidth - 16), h: Math.max(MIN_H, window.innerHeight - 16) });

/** 12/14 사장님 「새끼 문장 모음 창 높이·폭도 낱말 지도 크기랑 맞춰」: 지도 창 옆 자리(같은 위·같은 높이, 폭은 지도만큼·남은 자리까지) */
export function besideMap(): Geom | null {
  const map = document.querySelector("[data-testid=wordmap-window]")?.getBoundingClientRect();
  if (!map || map.height < MIN_H) return null;
  // 「문장 만드는 중」 새끼창이 지도 옆에 붙어 있으면 그 바깥쪽이 옆 창 자리(겹치지 않게)
  const comp = document.querySelector("[data-testid=sentence-pickbar]")?.getBoundingClientRect();
  const lx = comp && comp.width > 0 && comp.right <= map.left + 1 ? comp.left : map.left, rx = comp && comp.width > 0 && comp.left >= map.right - 1 ? comp.right : map.right;
  const left = lx - 16, right = window.innerWidth - rx - 16;
  if (left >= MIN_W) { const w = Math.min(map.width, left); return { w, h: map.height, x: lx - 8 - w, y: map.top }; }
  if (right >= MIN_W) return { w: Math.min(map.width, right), h: map.height, x: rx + 8, y: map.top };
  return null;
}

/** 화면 밖으로 나가지 않게 */
export function fit(g: Geom): Geom {
  const W = window.innerWidth, H = window.innerHeight;
  const w = Math.min(Math.max(g.w, MIN_W), W - 16), h = Math.min(Math.max(g.h, MIN_H), H - 16);
  return { w, h, x: Math.min(Math.max(g.x, 0), W - w), y: Math.min(Math.max(g.y, 0), H - h) };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function Mark({ text, forms }: { text: string; forms: string[] }) {
  const re = new RegExp(`(${[...forms].sort((a, b) => b.length - a.length).map(escapeRe).join("|")})`, "g");
  return <>{text.split(re).map((part, i) => (i % 2 ? <mark key={i} className="rounded bg-[#ffd166] px-0.5 text-[#1e1e24]">{part}</mark> : part))}</>;
}

/** 「함께 나온 말 N」 배지 하나. 마우스를 올리면(누르면 고정) 세로 스크롤 목록이 뜨고, 항목을 누르면 그 낱말로 옮겨 간다 */
function PairsBadge({ pairs, onGo }: { pairs: { other: string; count: number }[]; onGo: (term: string) => void }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const btn = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = () => {
    clearTimeout(timer.current);
    const r = btn.current?.getBoundingClientRect();
    if (r) setPos({ x: Math.min(r.left, window.innerWidth - 210), y: r.bottom + 4 });
    setOpen(true);
  };
  const hide = () => { timer.current = setTimeout(() => setOpen(false), 150); };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", k, true);
    return () => document.removeEventListener("keydown", k, true);
  }, [open]);
  return (
    <div className="mt-2">
      <button ref={btn} type="button" data-testid="pairs-badge" aria-haspopup="listbox" aria-expanded={open} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onClick={() => (open ? setOpen(false) : show())} title="같은 문장에 함께 나온 낱말 목록" className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#454552] px-2.5 py-0.5 text-[12px] font-semibold hover:bg-[#5a5a68]">
        🔗 함께 나온 말 <span className="rounded-full bg-white/90 px-1.5 text-[11px] text-[#292933]">{pairs.length}</span>
      </button>
      {typeof document !== "undefined" ? createPortal(
        <AnimatePresence>
          {open ? (
            <motion.ul data-word-detail="" data-testid="pairs-list" role="listbox" onMouseEnter={show} onMouseLeave={hide} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} style={{ position: "fixed", left: pos.x, top: pos.y, zIndex: 100000 }} className="max-h-48 w-[200px] overflow-y-auto rounded-xl border border-[#6b6b78] bg-[#292933] p-1 text-[12.5px] text-white shadow-xl">
              {pairs.map((l) => (
                <li key={l.other} role="option" aria-selected={false}>
                  <button type="button" onClick={() => { setOpen(false); onGo(l.other); }} title="이 말로 옮겨 가기" className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-left hover:bg-[#454552]">
                    <span className="truncate">{l.other}</span><span className="shrink-0 text-gray-300">{l.count}번</span>
                  </button>
                </li>
              ))}
            </motion.ul>
          ) : null}
        </AnimatePresence>,
        document.body,
      ) : null}
    </div>
  );
}

/** 여러 낱말: 모두 든 문장 → N-1개 → … → 1개 묶음. 모두 든 묶음만 펼치고 나머지는 접어 둔다 */
function MultiBody({ words, ctx }: { words: NonNullable<DetailData["words"]>; ctx: DetailLive | null }) {
  const groups = groupByWords(words);
  const all = groups[0]?.n === words.length;
  const [toggled, setOpen] = useState<number[]>([]); // 눌러 바꾼 묶음 — 기본: 낱말 2개 이상 든 문장 묶음은 펼침, 1개는 접힘(12/14 사장님)
  return (
    <div data-testid="detail-multi">
      {!all ? <p data-testid="detail-multi-none" className="mt-1 rounded-lg bg-[#343440] px-2.5 py-1.5 text-[12.5px] text-gray-200">{words.map((w) => w.text).join(", ")} 단어를 모두 다 포함하는 문장은 없어요.</p> : null}
      <div className="mt-2 flex flex-col gap-1.5">
        {groups.map((g) => {
          const on = (g.n >= 2) !== toggled.includes(g.n);
          return (
            <div key={g.n} data-testid="detail-multi-group" data-n={g.n}>
              <button type="button" aria-expanded={on} onClick={() => setOpen((o) => (o.includes(g.n) ? o.filter((x) => x !== g.n) : [...o, g.n]))} title={on ? "눌러서 접기" : "눌러서 펼치기"} className="flex w-full cursor-pointer items-center gap-1.5 rounded-lg bg-[#343440] px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[#454552]">
                <span className={clsx("inline-block transition-transform duration-200", on && "rotate-90")}>▸</span>
                <b className="font-semibold">{g.n === words.length ? `${g.n}개 낱말이 모두 나온 문장` : `${g.n}개 낱말이 나온 문장`}</b> <span className="tabular-nums text-gray-300">{g.items.length}</span>
                <span className="ml-auto text-[11.5px] text-gray-400">{on ? "접기" : "눌러서 펼치기"} {on ? "▴" : "▾"}</span>
              </button>
              <Collapse open={on}>
                <ol className="flex flex-col gap-2 pt-2">
                  {g.items.map((e) => <HitItem key={`${e.hit.materialId}:${e.hit.sentenceNumber}`} h={e.hit} forms={e.words.flatMap((w) => [w.text, ...w.forms])} ctx={ctx} note={g.n < words.length ? `나온 낱말: ${e.words.map((w) => w.text).join(", ")}` : undefined} />)}
                </ol>
              </Collapse>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 문장 하나: 낱말 표시 · 자료 이름 · 바구니 넣기 · 본문으로 자세히 */
function HitItem({ h, forms, ctx, note }: { h: DetailHit; forms: string[]; ctx: DetailLive | null; note?: string }) {
  const hit: MatchHit = { ...h, score: 0, sharedWords: forms, tfidfScore: 0, embeddingScore: null };
  const placed = ctx?.placedOf(hit);
  const material = ctx?.byId.get(h.materialId);
  const title = material?.title ?? h.title ?? "자료";
  return (
    <li className={clsx("rounded-[12px] border-l-4 bg-[#343440] p-2.5", placed ? "border-[#59a14f]" : "border-[#D97757]")}>
      <p className="leading-relaxed">
        <Mark text={h.sentence} forms={forms} />
      </p>
      <p className="mt-1 truncate text-[11.5px] text-gray-300" title={title}>{title}{note ? ` · ${note}` : ""}</p>
      {ctx ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <BasketAddButton dark options={ctx.baskets} value={placed} onPick={(b) => ctx.onPut(hit, b)} />
          {ctx.onDetail && material ? (
            <button type="button" onClick={() => ctx.onDetail!(material, h.sentence, forms)} title="이 문장이 든 기사 본문 전체를 열고, 그 문장 자리로 가요" className="cursor-pointer rounded-full px-2 py-0.5 text-[11.5px] text-gray-200 underline decoration-dotted underline-offset-2 hover:bg-[#454552]">
              본문으로 자세히
            </button>
          ) : null}
          <SourceLink dark url={material?.url} materialId={material?.id} stage="analyze" className="px-2 py-0.5 text-[12px]" />
          <CopyButton text={h.sentence} />
        </div>
      ) : null}
    </li>
  );
}

/** 📋 문장 복사 — ClipboardGuard 가 진짜 글을 사이트 클립보드에 두므로 앱 안 글칸에는 ⌘V·「붙여넣기」 말풍선으로 들어간다 */
export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(0);
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setDone(0), 1600);
    return () => window.clearTimeout(t);
  }, [done]);
  const copy = () => {
    // 지킴이가 사이트 클립보드에 먼저 저장하므로 시스템 클립보드가 거절해도 앱 안에선 붙여넣을 수 있다
    void navigator.clipboard?.writeText(text).catch(() => {});
    setDone(Date.now());
    track("wordsentence.copy", { len: text.length }, { stage: "analyze" });
  };
  return (
    <span className="relative ml-auto">
      <button type="button" data-testid="hit-copy" onClick={(e) => { e.preventDefault(); e.stopPropagation(); copy(); }} aria-label="문장 복사" title="이 문장 복사 — 문장 쓰기 칸에 붙여 넣을 수 있어요" className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[14px] hover:bg-[#454552]">{done ? "✓" : "📋"}</button>
      <AnimatePresence>
        {done ? <motion.span key={done} data-testid="copy-toast" role="status" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="pointer-events-none absolute bottom-full right-0 mb-1 whitespace-nowrap rounded-full bg-[#59a14f] px-2 py-0.5 text-[11.5px] font-semibold text-white shadow-lg">복사됨</motion.span> : null}
      </AnimatePresence>
    </span>
  );
}

/** 낱말 하나의 상세: 횟수·영향력·함께 나온 말·문장 목록(분류·본문으로 자세히). 낱말 지도 안 칸과 떠 있는 창이 같이 쓴다 */
export function DetailBody({ d, ctx, onGo }: { d: DetailData; ctx: DetailLive | null; onGo?: (term: string) => void }) {
  if (d.words && d.words.length > 1) return <MultiBody key={d.term} words={d.words} ctx={ctx} />;
  return (
    <>
      <p className="mt-0.5 text-[12px] text-gray-300">
        문장 {d.count}개에 나왔어요{d.count > d.hits.length ? ` · 앞 ${d.hits.length}개` : ""}
      </p>
      <p className="mt-0.5 text-[12px] text-gray-300">영향력 {Math.round(d.influence * 100)} · 낱말 개성 {Math.round(d.distinct * 100)}</p>
      {d.topic ? <p data-testid="detail-topic" className="mt-0.5 flex items-center gap-1.5 text-[12px] text-gray-300" title="지도에서 구의 색 = 주제. 같은 색 낱말은 같은 주제예요."><span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: d.topic.color }} />주제 {d.topic.no} · 대표 낱말 {d.topic.name}</p> : null}
      {onGo && d.pairs.length ? <PairsBadge pairs={d.pairs} onGo={onGo} /> : null}
      {!ctx ? <p className="mt-2 rounded-lg bg-[#343440] px-2.5 py-1.5 text-[12px] text-gray-300">읽기만 돼요. 분류는 「3 자료 분석하기」에서 할 수 있어요.</p> : null}
      <ol className="mt-3 flex flex-col gap-2">
        {d.hits.map((h) => <HitItem key={`${h.materialId}:${h.sentenceNumber}`} h={h} forms={d.forms} ctx={ctx} />)}
      </ol>
    </>
  );
}

const iconBtn = "pressable flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-gray-200 hover:bg-[#454552] hover:text-white";

function DetailWindow({ win, ctx }: { win: Win; ctx: DetailLive | null }) {
  const [dragging, setDragging] = useState<Geom | null>(null); // 끄는 동안만
  const auto = win.auto && !dragging ? besideMap() : null;
  const g = fit(dragging ?? (auto ? { ...auto, x: auto.x - 28 * (win.slot ?? 0), y: auto.y + 28 * (win.slot ?? 0) } : win));
  const d = ctx?.dataOf(win.term) ?? win; // 분석 화면에서는 최신 자료, 다른 단계에서는 고정할 때의 자료
  const patch = (p: Partial<Win>, geom = false) => set({ ...state, geom: geom ? { x: g.x, y: g.y, w: g.w, h: g.h, ...p } as Geom : state.geom, wins: state.wins.map((w) => (w.id === win.id ? { ...w, ...p } : w)) });
  /** move = 머리를 끌어 옮기기, 나머지 = 오른쪽·아래 가장자리로 크기 조절 */
  const drag = paneDrag(g, setDragging, (last) => { patch({ ...last, auto: false }, true); setDragging(null); });
  return (
    <DarkPane g={g} drag={drag} label={`낱말 상세: ${d.text}`} rootProps={{ "data-word-detail": win.term, "data-pinned": win.pinned }} pinned={win.pinned} title={`「${d.text}」`} onClose={() => set({ ...state, wins: state.wins.filter((w) => w.id !== win.id) })} tools={<>
      {ctx ? (
        <button type="button" className={clsx(iconBtn, "w-auto gap-1 px-2 text-[12px]")} title="낱말 지도 창 안에 붙이기" onClick={() => { ctx.dock(win.term); track("analyze2.detail_window", { action: "dock" }, { stage: "analyze" }); }}>
          <SquareArrowDownLeft size={14} /> 붙이기
        </button>
      ) : null}
      <button type="button" aria-pressed={win.pinned} title={win.pinned ? "화면에 고정됨 (누르면 풀려요)" : "화면에 고정"} aria-label="화면에 고정" className={clsx(iconBtn, win.pinned && "bg-[#D97757] text-white hover:bg-[#C8643F]")} onClick={() => { patch({ pinned: !win.pinned }); track("analyze2.detail_window", { action: win.pinned ? "unpin" : "pin" }, { stage: "analyze" }); }}>
        <Pin size={14} className={clsx("transition-transform duration-200", !win.pinned && "rotate-45")} fill={win.pinned ? "currentColor" : "none"} />
      </button>
    </>}>
      <div className="min-h-0 flex-1 overflow-auto p-3.5">
        <DetailBody d={d} ctx={ctx} onGo={ctx ? (term) => { const next = ctx.dataOf(term); if (next) openDetail(next); } : undefined} />
      </div>
    </DarkPane>
  );
}

export type PaneDrag = (kind: "move" | "right" | "bottom" | "corner") => (e: RPointerEvent) => void;
/**
 * 어두운 떠 있는 창 틀(낱말 상세 창과 「관련 문장 보기」 창이 같이 쓴다): 머리 끌어 옮기기, 오른쪽·아래·모서리로 크기 조절, 머리 오른쪽 단추 + ✕
 * word-dark = 안쪽의 밝은 테마 글자·바탕 토큰을 이 창 색으로 바꾼다(globals.css)
 */
export function DarkPane({ g, drag, label, title, tools, onClose, pinned, rootProps, z = "z-[59]", children }: { g: Geom; drag: PaneDrag; label: string; title: ReactNode; tools?: ReactNode; onClose: () => void; pinned?: boolean; rootProps?: Record<string, string | boolean | undefined>; z?: string; children: ReactNode }) {
  return (
    <motion.section
      role="dialog"
      aria-label={label}
      {...rootProps}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.2 }}
      className={clsx("fixed rounded-2xl shadow-2xl", z)}
      style={{ left: g.x, top: g.y, width: g.w, height: g.h }}
    >
      <div aria-hidden onPointerDown={drag("right")} className="absolute inset-y-4 -right-1.5 z-20 w-3 cursor-ew-resize" />
      <div aria-hidden onPointerDown={drag("bottom")} className="absolute inset-x-4 -bottom-1.5 z-20 h-3 cursor-ns-resize" />
      <div aria-hidden onPointerDown={drag("corner")} className="absolute -bottom-1.5 -right-1.5 z-30 h-5 w-5 cursor-nwse-resize" />
      <div className={clsx("word-dark flex h-full flex-col overflow-hidden rounded-2xl border bg-[#292933] text-sm text-white", pinned ? "border-[#D97757]" : "border-[#5a5a68]")}>
        <header onPointerDown={drag("move")} className="flex shrink-0 cursor-move select-none items-center gap-1 bg-[#343440] py-1.5 pl-3.5 pr-1.5" title="끌어서 옮겨요">
          <p className="min-w-0 flex-1 truncate text-[14px] font-semibold">{title}</p>
          {tools}
          <button type="button" className={iconBtn} title="닫기 (Esc)" aria-label="닫기" onClick={onClose}><X size={15} /></button>
        </header>
        {children}
      </div>
    </motion.section>
  );
}

/** 끌기 손잡이 공통: 화면 밖으로 안 나가게 맞추며 move(옮기기)·크기 조절. onLive = 끄는 동안, onDone = 놓을 때 */
export const paneDrag = (g: Geom, onLive: (g: Geom) => void, onDone: (g: Geom) => void): PaneDrag => (kind) => (e) => {
  if (e.button !== 0 || (e.target as HTMLElement).closest("button, input, textarea, select, a")) return;
  e.preventDefault();
  const sx = e.clientX, sy = e.clientY, s = g;
  let last = s;
  const onMove = (ev: PointerEvent) => {
    const dx = ev.clientX - sx, dy = ev.clientY - sy;
    last = fit(kind === "move" ? { ...s, x: s.x + dx, y: s.y + dy } : { ...s, w: kind === "bottom" ? s.w : s.w + dx, h: kind === "right" ? s.h : s.h + dy });
    onLive(last);
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    onDone(last);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
};

/** 작업 공간 최상위에 한 번 둔다(단계가 바뀌어도 남는다) */
export function WordDetailWindows({ viewerId }: { viewerId: string }) {
  const s = useDetailState();
  useSyncExternalStore(subscribeLive, () => liveVersion, () => 0);
  const [, resized] = useState(0);
  useEffect(() => {
    init(viewerId);
    const onResize = () => resized((n) => n + 1);
    // 핀 안 켠 창: 창 바깥을 누르면 닫는다(그 클릭은 막지 않아 뒤 화면에도 그대로 간다).
    // 자료 창(Modal)이 열려 있을 때와, 낱말 지도의 다른 구를 누를 때(내용만 바뀜)는 빼고.
    // 「문장 만들기」 단추도 뺀다 — 먼저 닫아 버리면 그 단추가 고른 낱말(창의 낱말)을 못 읽어 배지가 안 들어갔다(12/17 사장님 「여러개 선택하고 문장만들기 하면 배지가 들어가도록」)
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (document.documentElement.dataset.modal === "open" || t?.closest?.("[data-word-detail], [data-testid=wordmap] svg g[role=button], [data-testid=sentence-pickbar], [data-testid=sentence-side], [data-testid=own-window], [data-testid=wordmap-compose]")) return;
      closeUnpinned();
    };
    window.addEventListener("resize", onResize);
    // 낱말 지도 창을 옮기거나 크기를 바꾸면(⤢ 크게 애니메이션 뒤까지) 옆에 붙은 창도 따라간다
    const onUp = () => { onResize(); window.setTimeout(onResize, 350); };
    window.addEventListener("pointerup", onUp);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [viewerId]);
  if (typeof document === "undefined" || !key) return null;
  return createPortal(<AnimatePresence initial={false}>{s.wins.map((w) => <DetailWindow key={w.id} win={w} ctx={live} />)}</AnimatePresence>, document.body);
}
