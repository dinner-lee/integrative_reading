"use client";

/* eslint-disable react-hooks/set-state-in-effect */

import { LiveList, LiveMap, LiveObject } from "@liveblocks/client";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, NotebookPen, Pencil, Sparkles, Trash2, Undo2, X } from "lucide-react";
import { diffWords } from "@/lib/word-diff";
import { api } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import type { MySentence } from "@/lib/pairs";
import { FEATURE_LOCKED } from "@/lib/stages";
import { Button, Collapse, Modal, Spinner, Textarea, clsx } from "../../ui";
import { useRoomCtx } from "../context";
import { useMutation, useStorage } from "../live";
import type { MatchHit } from "../MatchDisplay";
import { BasketAddButton } from "../stages/BasketPicker";
import { dragToBasket } from "../stages/BasketPanel";
import { SourceLink } from "../SourceLink";
import type { Material } from "../types";
import { groupByWords } from "./shared";
import { FLOAT_RESET } from "../useFloatDrag";
import { CopyButton, DarkPane, fit, paneDrag, topLeftPane, type Geom, type PaneDrag } from "./WordDetail";

/*
 * 낱말 지도 「✏ 문장 만들기」(시험용 반 88888 에서만): 이어진 낱말 2~4개를 고르면
 * ① 자료에서 그 낱말이 모두 든 실제 문장(AI 아님) ② AI(외부 → 로컬 순서)가 만든 예시 문장 5개 이상 ③ 직접 쓰기 중 하나를 골라
 * 고른 문장을 바구니에 담아 조직하기에서 꺼내 쓴다.
 * ② AI 예시는 선생님이 반 설정 「AI 예시 문장」을 켠 반만(기본 꺼짐 → 🔒 안내). ③ 직접 쓰기·「내 문장 다듬기」(1·2·3단계)는 늘 쓸 수 있다.
 */
type Hit = { materialId: string; sentenceNumber: number; sentence: string };
export type PickWord = { id: string; text: string; kind: "phrase" | "predicate"; forms: string[]; hits: Hit[] };
type Choice = { kind: "data"; hit: Hit } | { kind: "ai"; text: string } | { kind: "own" };
type Ai = { state: "locked" } | { state: "loading" } | { state: "ok"; batches: string[][]; at: number; model: string } | { state: "fail"; message: string };
type Polish = { state: "idle" } | { state: "loading" } | { state: "ok"; from: string; fixed: string } | { state: "same" } | { state: "fail"; message: string };
type SentenceRes = { ok: boolean; sentences?: string[]; model?: string; message?: string };
const AI_FAIL = "AI 예시를 불러올 수 없어요 — 자료 문장이나 직접 쓰기를 골라 주세요";

const key = (h: Hit) => `${h.materialId}:${h.sentenceNumber}`;
/** 고른 낱말이 지도의 선으로 모두 이어져 있나(고른 낱말끼리만 보고) */
export function connected(ids: string[], links: { source: string; target: string }[]) {
  if (ids.length < 2) return true;
  const seen = new Set([ids[0]]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const l of links) for (const [a, b] of [[l.source, l.target], [l.target, l.source]]) if (seen.has(a) && ids.includes(b) && !seen.has(b)) { seen.add(b); grew = true; }
  }
  return ids.every((i) => seen.has(i));
}
/** 고른 낱말이 모두 든 실제 자료 문장(지도의 선이 바로 이 문장들에서 나온다) */
export const sharedHits = (words: PickWord[]) => (words.length ? words[0].hits.filter((h) => words.every((w) => w.hits.some((x) => key(x) === key(h)))) : []);
/** 고른 낱말 중 일부만 든 자료 문장: 든 낱말 수(많은 순)로 묶음. 모두 든 문장은 뺀다 */
export const partialHits = (words: PickWord[]) => groupByWords(words).filter((g) => g.n < words.length);
/** 문장 안의 낱말(형태 포함)을 굵게 */
function Marked({ text, words }: { text: string; words: PickWord[] }) {
  const forms = [...new Set(words.flatMap((w) => [w.text, ...w.forms]).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!forms.length) return <>{text}</>;
  const re = new RegExp(`(${forms.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  return <>{text.split(re).map((part, i) => (i % 2 ? <mark key={i} className="rounded bg-[#ffd166] px-0.5 font-semibold text-[#1e1e24]">{part}</mark> : part))}</>;
}

/** 띄어쓰기·대소문자·문장 부호·특수 기호(「」『』"'·-/()… 등) 무시 비교용 — 12/14 사장님 「검색어 특수기호도 무시한 결과도 같이」 */
export const norm = (s: string) => s.replace(/[\s\p{P}\p{S}]+/gu, "").toLowerCase();
/**
 * 지도에 없는 말(직접 친 칩): id 「c:글」, 자료 문장 = 그 글이 든 문장(띄어쓰기 무시).
 * ponytail: 찾는 범위는 지도 낱말들의 문장(서버가 번호 붙인 것)뿐 — 지도 낱말이 하나도 없는 문장은 못 찾는다. 다 찾아야 하면 서버에 문장 검색 API 를 둔다
 */
export function customWord(text: string, pool: Hit[]): PickWord {
  const n = norm(text), raw = text.trim();
  const seen = new Set<string>();
  // 기호만 친 말(n 이 빔)은 모든 문장에 걸리므로 찾지 않는다. 글자 그대로 든 문장을 먼저, 기호를 무시해야 걸리는 문장은 뒤에
  const hits = n ? pool.filter((h) => !seen.has(key(h)) && (seen.add(key(h)), norm(h.sentence).includes(n))).sort((a, b) => Number(!a.sentence.includes(raw)) - Number(!b.sentence.includes(raw))) : [];
  return { id: `c:${text}`, text, kind: "phrase", forms: [text], hits };
}

/** 짝 판에서 그 낱말로 시작한 줄(만든 문장) 수 — 낱말 지도 구·칩 옆 작은 숫자 */
export function usePairWordCounts() {
  const joined = useStorage((root) => (root.pairs ?? []).flatMap((r) => r.words ?? []).join("\u0001"));
  return useMemo(() => {
    const m = new Map<string, number>();
    for (const w of joined ? joined.split("\u0001") : []) m.set(w, (m.get(w) ?? 0) + 1);
    return m;
  }, [joined]);
}
/** 「다른 표현 다시 생성」에 실제로 걸린 시간(이 브라우저에 최근 10번) → 「보통 N초 · 최대 M초」. 처음엔 기본값 */
const REGEN_KEY = "wordsentence.regenMs";
const regenStats = () => {
  let ms: number[] = [];
  try { ms = JSON.parse(localStorage.getItem(REGEN_KEY) || "[]"); } catch { /* 처음 */ }
  if (!ms.length) return { avg: 5, max: 20 };
  return { avg: Math.max(1, Math.round(ms.reduce((a, b) => a + b, 0) / ms.length / 1000)), max: Math.max(1, Math.ceil(Math.max(...ms) / 1000)) };
};
const saveRegenMs = (ms: number) => { try { localStorage.setItem(REGEN_KEY, JSON.stringify([...JSON.parse(localStorage.getItem(REGEN_KEY) || "[]"), ms].slice(-10))); } catch { /* 저장 못 해도 기본값으로 */ } };
/** 「✨ 내 문장 다듬기」 단계(1 살짝 · 2 중간 · 3 세련되게). 마지막에 고른 값을 이 브라우저에 기억 */
const POLISH_LEVEL_KEY = "wordsentence.polishLevel";
const POLISH_LEVELS = [
  { n: 1, label: "살짝", tip: "맞춤법·띄어쓰기·어색한 조사만 조금 고쳐요" },
  { n: 2, label: "중간", tip: "뜻은 그대로, 더 정확한 낱말·표현으로 한 번에 바꿔 써요" },
  { n: 3, label: "세련되게", tip: "바꿀 만한 표현마다 고급 표현 후보를 여러 개 보여 줘요 — 골라서 바꿔요" },
] as const;
type PolishLevel = 1 | 2 | 3;
const readPolishLevel = (): PolishLevel => { try { const n = Number(localStorage.getItem(POLISH_LEVEL_KEY)); return n === 2 || n === 3 ? n : 1; } catch { return 1; } };
/** 이만큼(초) 넘게 걸리면 「계속 기다리기 / 그만」을 묻는다 */
const LONG_WAIT = 20;

/** 받침 있으면 「이」, 없으면 「가」(한글이 아니면 「이(가)」) */
const iGa = (w: string) => { const c = w.trim().charCodeAt(w.trim().length - 1) - 0xac00; return c < 0 || c > 11171 ? "이(가)" : c % 28 ? "이" : "가"; };
/** 만든 문장 수 작은 숫자(0 이면 안 보임) */
const Made = ({ n }: { n?: number }) => (n ? <sup data-testid="word-made" title={`이 낱말로 만든 문장 ${n}개`} className="ml-0.5 text-[10px] font-semibold tabular-nums opacity-80">{n}</sup> : null);

/** 지도 구 색(color-mix 포함) 배지 스타일 — 12/14 사장님 「고른낱말 배지 색은 낱말지도 구체 색이랑 맞추고」. 밝은 색이면 글자를 어둡게 */
export type ColorOf = (id: string) => { bg: string; dark: boolean } | undefined;
const badgeStyle = (c?: { bg: string; dark: boolean }) => (c ? { backgroundColor: c.bg, color: c.dark ? "#1d1d24" : "#fff" } : undefined);
/** 배지 누르기 = 지도를 「맞춤」으로 돌리고 그 구를 화살표로 가리킨다(ThoughtMap Graph 가 듣는다). 지도에 없는 말(#)은 가리킬 곳이 없다 */
const locateOnMap = (id: string) => { if (!id.startsWith("c:")) window.dispatchEvent(new CustomEvent("wordmap:locate", { detail: { id } })); };

/**
 * 「직접 문장 쓰기」 쓰던 글: Liveblocks 방 저장소 sentenceDrafts[학생 id] 에 칠 때마다(0.4초 모아서) 저장.
 * 고른 낱말 줄의 칸과 「예시 문장 보기」 옆 창의 ③ 직접 쓰기가 같은 글을 쓴다
 */
function useSentenceDraft() {
  const me = useRoomCtx().viewer.id;
  const stored = useStorage((root) => root.sentenceDrafts?.[me] ?? "");
  const write = useMutation(({ storage }, text: string) => {
    let m = storage.get("sentenceDrafts");
    if (!m) { m = new LiveMap<string, string>(); storage.set("sentenceDrafts", m); }
    if (text) m.set(me, text); else m.delete(me);
  }, [me]);
  const [pending, setPending] = useState<string | null>(null); // 아직 저장 안 한 글(0.4초 안)
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "fail">("idle");
  const timer = useRef(0);
  const latest = useRef<string | null>(null);
  const flush = () => {
    window.clearTimeout(timer.current);
    const v = latest.current;
    if (v === null) return;
    latest.current = null;
    try { write(v); setStatus("saved"); } catch { setStatus("fail"); }
    setPending(null);
  };
  useEffect(() => () => { window.clearTimeout(timer.current); if (latest.current !== null) try { write(latest.current); } catch { /* 방을 떠나는 중 */ } }, [write]);
  const change = (v: string) => {
    latest.current = v;
    setPending(v);
    setStatus("saving");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 400);
  };
  return { text: pending ?? stored, change, status, clear: () => { latest.current = ""; flush(); setStatus("idle"); } };
}

/** 고른 낱말 칩 줄(지도 위). 끝에 해시태그식 입력칸: 치면 지도 낱말 자동완성, 목록에 없는 말·문장도 Enter 로 칩 */
export function PickBar({ words, all, colorOf, onRemove, onClear, onRelated, onAdd, onAddText, below, hidden, onClose }: { /** 고른 낱말 줄 바로 밑(지도 쪽)에 띄울 안내 */ below?: ReactNode; words: PickWord[]; /** 지도 구 색(배지 색) */ colorOf?: ColorOf; /** (안 씀) */ linked?: boolean; all: PickWord[]; onRemove: (id: string) => void; onClear: () => void; /** 「관련 문장 보기」: 예시 문장 창(① 자료 ② AI 예시 ③ 직접 쓰기)을 지도 옆 창으로 */ onRelated: () => void; onAdd: (id: string) => void; onAddText: (text: string) => void; /** 지도가 다른 단계로 숨겨진 동안 */ hidden?: boolean; /** ✕: 문장 만들기 닫기 */ onClose?: () => void }) {
  const made = usePairWordCounts();
  // 12/14 사장님 「문장 만드는 중 — 지도 왼쪽에 새끼창으로」: 지도 창 안이 아니라 지도 바로 옆(왼쪽, 자리가 없으면 오른쪽)에 붙는 따로 창. 지도를 옮기거나 키우면 따라간다
  const [, relayout] = useState(0);
  const [fold, setFold] = useState(false);
  useEffect(() => {
    let raf = 0, last = "";
    const tick = () => {
      const rects = ["wordmap-window", "basket-aside", "sentence-pickbar"].map((id) => document.querySelector(`[data-testid=${id}]`)?.getBoundingClientRect());
      const sig = rects.map((r) => r ? `${r.left}|${r.top}|${r.width}|${r.height}` : "").join(";") + `|${window.innerWidth}|${window.innerHeight}`;
      if (sig !== last) { last = sig; relayout((n) => n + 1); }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const [sugOpen, setSugOpen] = useState(false);
  const full = words.length >= 4;
  const sug = useMemo(() => {
    const n = norm(q);
    if (!n) return [];
    const on = new Set(words.map((w) => w.id));
    return all
      .filter((w) => !on.has(w.id) && [w.text, ...w.forms].some((f) => norm(f).includes(n)))
      .sort((a, b) => Number(![a.text, ...a.forms].some((f) => f.includes(q.trim()))) - Number(![b.text, ...b.forms].some((f) => f.includes(q.trim()))) || Number(!norm(a.text).startsWith(n)) - Number(!norm(b.text).startsWith(n)) || a.text.length - b.text.length)
      .slice(0, 8);
  }, [q, all, words]);
  const add = (pick?: PickWord) => {
    const text = q.trim();
    if (pick) onAdd(pick.id);
    else if (text) {
      const same = all.find((w) => norm(w.text) === norm(text)); // 지도에 있는 말을 그대로 쳤으면 그 낱말로
      if (same) onAdd(same.id); else onAddText(text);
    } else return;
    setQ(""); setAt(0); setSugOpen(false);
  };
  const side = useSide();
  if (typeof document === "undefined") return null;
  const map = document.querySelector("[data-testid=wordmap-window]")?.getBoundingClientRect();
  const W = window.innerWidth, H = window.innerHeight;
  const pickHeight = document.querySelector("[data-testid=sentence-pickbar]")?.getBoundingClientRect().height || 160;
  let pw: number, x: number, y: number;
  if (side) {
    // 12/17 사장님 「문장 만들기 창도 그룹처럼 한몸처럼」: 관련 문장 창이 열려 있으면 그 오른쪽 위에 붙는다(자리가 없으면 그 아래)
    pw = Math.min(380, W - 16);
    const right = side.x + side.w + 8 + pw <= W - 8;
    x = right ? side.x + side.w + 8 : Math.max(8, Math.min(side.x, W - pw - 8));
    y = right ? side.y : Math.min(side.y + side.h + 8, H - pickHeight - 8);
  } else {
    const leftWidth = map ? Math.min(380, map.left - 16) : 0;
    pw = leftWidth >= 280 ? leftWidth : Math.min(380, W - 16);
    const aboveMap = !!map && leftWidth < 280 && map.top - 8 - pickHeight >= 8;
    x = map && leftWidth >= 280 ? map.left - 8 - pw : map && aboveMap ? Math.max(8, Math.min(map.left, W - pw - 8)) : map && map.right + 8 + pw <= W - 8 ? map.right + 8 : Math.max(8, W - pw - 16);
    y = map && aboveMap ? Math.max(8, map.top - 8 - pickHeight) : map && map.height > 0 ? Math.max(8, map.top) : 80;
  }

  return createPortal(
    <motion.section role="dialog" aria-label="문장 만드는 중" data-testid="sentence-pickbar" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }} transition={{ duration: 0.2 }} className="fixed z-[58] text-[12px] text-ink" style={{ left: x, top: y, width: pw, display: hidden ? "none" : undefined }}>
      {below}
      <div className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl" style={{ maxHeight: H - y - 16 }}>
        <header onPointerDown={dragGroup} title="끌면 붙어 있는 창과 같이 옮겨져요" className="flex shrink-0 cursor-move select-none items-center gap-1 border-b border-line bg-paper-2 py-1 pl-3.5 pr-1.5">
          <p className="min-w-0 flex-1 truncate text-[13px] font-semibold">✏ 문장 만드는 중</p>
          <button type="button" onClick={() => setFold((v) => !v)} aria-expanded={!fold} aria-label={fold ? "펼치기" : "접기"} title={fold ? "펼치기" : "접기"} className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-ink-3 hover:bg-black/5 hover:text-ink"><ChevronDown size={15} className={clsx("transition-transform duration-200", fold && "-rotate-90")} /></button>
          {onClose ? <button type="button" onClick={onClose} aria-label="닫기" title="문장 만들기 닫기" className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-ink-3 hover:bg-black/5 hover:text-ink"><X size={15} /></button> : null}
        </header>
        <Collapse open={!fold} className="min-h-0 overflow-y-auto">
        <div className="p-2.5">
      {/* 12/14 사장님 「같은 문장에 함께 나온말 옆 키워드 배지랑 헷갈려 줄바꿈해」: 윗줄 = 고른 낱말, 아랫줄 = 두 낱말 관계·단추 */}
      <div className="flex flex-wrap items-center gap-1.5" title="구를 다시 누르면 빼요 · 4개까지">
        <span className="mr-0.5 text-[11px] font-semibold text-ink-3">고른 낱말</span>
        {words.map((w, i) => (
          <span key={w.id} data-testid="sentence-chip" style={badgeStyle(colorOf?.(w.id))} className="flex items-center gap-0.5 rounded-full bg-[#D97757] py-0.5 pl-2 pr-0.5 font-semibold text-white">
            <button type="button" data-testid="sentence-chip-locate" onClick={() => locateOnMap(w.id)} disabled={w.id.startsWith("c:")} title={w.id.startsWith("c:") ? "지도에 없는 말 — 직접 쳤어요" : "누르면 지도를 전체 맞춤으로 돌리고 이 낱말을 화살표로 가리켜요"} className="flex cursor-pointer items-center gap-1 rounded-full disabled:cursor-default"><span className="tabular-nums opacity-80">{i + 1}</span> {w.id.startsWith("c:") ? <span>#{w.text}</span> : w.text}<Made n={made.get(w.text)} /></button>
            <button type="button" onClick={() => onRemove(w.id)} aria-label={`${w.text} 빼기`} title="빼기" className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full hover:bg-black/20"><X size={11} /></button>
          </span>
        ))}
        <span className="relative">
          <input
            data-testid="sentence-input"
            value={q}
            maxLength={40}
            disabled={full}
            onChange={(e) => { setQ(e.target.value); setAt(0); setSugOpen(true); }}
            onFocus={() => setSugOpen(true)}
            onBlur={() => window.setTimeout(() => setSugOpen(false), 120)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return; // 한글 조합 중 Enter 는 글자 확정
              if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (sug.length) { setSugOpen(true); setAt((a) => (a + (e.key === "ArrowDown" ? 1 : sug.length - 1)) % sug.length); } }
              else if (e.key === "Enter") { e.preventDefault(); add(sugOpen && sug.length ? sug[at] : undefined); }
              else if (e.key === "Escape") { e.stopPropagation(); if (sugOpen && sug.length) setSugOpen(false); else (e.target as HTMLInputElement).blur(); }
              else if (e.key === "Backspace" && !q && words.length) onRemove(words[words.length - 1].id);
            }}
            role="combobox"
            aria-expanded={sugOpen && sug.length > 0}
            aria-controls="sentence-sug"
            aria-label="낱말·말 치기"
            placeholder={full ? "4개까지 골랐어요" : words.length ? "＋ 낱말 치기" : "✏ 구를 누르거나 낱말을 쳐서 2~4개 골라요"}
            className={clsx("h-6 rounded-full border border-line bg-paper-2 px-2.5 text-[12px] text-ink outline-none placeholder:text-ink-3 focus:ring-1 focus:ring-[#D97757] disabled:opacity-50", words.length ? "w-28" : "w-64")}
          />
          <AnimatePresence>
            {sugOpen && q.trim() ? (
              <motion.ul id="sentence-sug" role="listbox" data-testid="sentence-sug" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.15 }} className="absolute left-0 top-7 z-20 max-h-56 w-56 overflow-auto rounded-[10px] border border-line bg-surface p-1 shadow-xl">
                {sug.map((w, i) => (
                  <li key={w.id} role="option" aria-selected={i === at} onMouseDown={(e) => { e.preventDefault(); add(w); }} onMouseEnter={() => setAt(i)} className={clsx("flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1", i === at ? "bg-paper-2" : "")}>
                    <span>{w.text}</span><span className="text-[10.5px] text-ink-3">{w.kind === "predicate" ? "서술어" : "낱말"}</span>
                  </li>
                ))}
                <li role="option" aria-selected={!sug.length} onMouseDown={(e) => { e.preventDefault(); add(); }} className={clsx("cursor-pointer rounded-lg px-2 py-1 text-ink-2", !sug.length && "bg-paper-2 text-ink")}>
                  ↵ 「{q.trim()}」 그대로 넣기 <span className="text-[10.5px] text-ink-3">(지도에 없는 말)</span>
                </li>
              </motion.ul>
            ) : null}
          </AnimatePresence>
        </span>
        {words.length ? <button type="button" data-testid="sentence-clear" onClick={onClear} title="고른 낱말 모두 빼기" className="cursor-pointer rounded-full px-2 py-0.5 text-ink-3 hover:bg-paper-2 hover:text-ink">모두 빼기</button> : null}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-line pt-1.5">
        <span className="flex-1" />
        {/* 12/14 사장님 「관련 문장 보기 = 예전 예시 문장 창 형태」: 창은 하나(🔒 예시 문장 단추는 없앰) */}
        <button type="button" data-testid="sentence-related" disabled={!words.length} onClick={onRelated} title={words.length ? "고른 낱말의 자료 문장·AI 예시·직접 쓰기를 지도 옆 창에 열어요 — 📋 로 문장을 복사할 수 있어요" : "낱말을 먼저 골라요"} className={clsx("flex cursor-pointer items-center gap-1.5 rounded-full bg-[#D97757] px-4 py-1.5 text-[13.5px] font-bold text-white shadow-[0_2px_10px_rgba(217,119,87,0.55)] ring-2 ring-[#D97757]/40 transition-[background-color,box-shadow] duration-200 hover:bg-[#C8643F] hover:shadow-[0_2px_14px_rgba(217,119,87,0.8)] disabled:cursor-default disabled:opacity-40 disabled:shadow-none disabled:ring-0", words.length >= 1 && "animate-[pulse_2s_ease-in-out_2]")}><Sparkles size={15} /> 관련 문장 보기</button>
      </div>
      {/* 12/14 사장님 「관련문장보기 아래에 직접쓰기칸은 없애」: 직접 쓰기는 관련 문장 보기 창 ③ 에만 둔다(저장된 sentenceDrafts 는 그 칸이 그대로 읽는다) */}
        </div>
        </Collapse>
      </div>
    </motion.section>,
    document.body,
  );
}

/** 「📝 내가 만든 문장」: 예전에 짝 판으로 보낸 문장 모음. 줄마다 고치기(⌘Enter 저장)·지우기(몇 초 되돌리기). 짝 판의 줄과는 따로 */
export function MySentences() {
  const list = useStorage((root) => (root.mySentences ?? []) as readonly MySentence[]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [gone, setGone] = useState<{ item: MySentence; at: number } | null>(null);
  useEffect(() => {
    if (!gone) return;
    const t = window.setTimeout(() => setGone(null), 5000);
    return () => window.clearTimeout(t);
  }, [gone]);
  const save = useMutation(({ storage }, id: string, text: string) => {
    const l = storage.get("mySentences");
    const i = l?.findIndex((o) => o.get("id") === id) ?? -1;
    if (l && i >= 0) l.get(i)?.set("text", text);
  }, []);
  const remove = useMutation(({ storage }, id: string) => {
    const l = storage.get("mySentences");
    const i = l?.findIndex((o) => o.get("id") === id) ?? -1;
    if (l && i >= 0) l.delete(i);
  }, []);
  const putBack = useMutation(({ storage }, item: MySentence, at: number) => {
    let l = storage.get("mySentences");
    if (!l) { l = new LiveList<LiveObject<MySentence>>([]); storage.set("mySentences", l); }
    l.insert(new LiveObject<MySentence>({ ...item, words: [...item.words] }), Math.min(at, l.length));
  }, []);
  const commit = () => { if (editing && editing.text.trim()) { save(editing.id, editing.text.trim().slice(0, 300)); track("wordsentence.mine.edit", {}, { stage: "analyze" }); } setEditing(null); };
  return (
    <>
      {gone ? (
        <button type="button" data-testid="mine-undo" onClick={() => { putBack(gone.item, gone.at); setGone(null); }} title="방금 지운 문장 되살리기" className="flex cursor-pointer items-center gap-1 rounded-full bg-[#D97757] px-2.5 py-1 font-semibold hover:bg-[#C8643F]">
          <Undo2 size={12} /> 지우기 취소
        </button>
      ) : null}
      <button type="button" data-testid="mine-toggle" disabled={!list.length} onClick={() => setOpen((v) => !v)} aria-expanded={open && list.length > 0} title={list.length ? "내가 만든 문장 보기·고치기" : "예전에 주장·근거 바구니으로 보낸 문장이 여기에 있어요"} className="flex cursor-pointer items-center gap-1 rounded-full bg-[#292933]/90 px-2.5 py-1 hover:bg-[#454552] disabled:cursor-default disabled:opacity-45 disabled:hover:bg-[#292933]/90">
        <NotebookPen size={12} /> 내가 만든 문장 {list.length}
      </button>
      <AnimatePresence initial={false}>
        {open && list.length ? (
          <motion.div data-testid="mine-list" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }} className="absolute right-0 top-8 max-h-64 w-[min(22rem,80vw)] overflow-auto rounded-[12px] bg-[#292933]/95 p-2.5 text-left shadow-lg">
            <p className="mb-1.5 text-[11px] text-gray-400">지워도 주장·근거 바구니에 이미 넣은 문장은 그대로예요.</p>
            <ul className="space-y-1.5">
              {list.map((m) => (
                <li key={m.id} data-testid="mine-row" className="rounded-[10px] bg-[#1e1e24] px-2.5 py-1.5">
                  {editing?.id === m.id ? (
                    <textarea
                      ref={(el) => el?.focus({ preventScroll: true })} // autoFocus 는 페이지를 스크롤시킨다
                      onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
                      value={editing.text}
                      maxLength={300}
                      onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
                      onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); commit(); } else if (e.key === "Escape") { e.stopPropagation(); setEditing(null); } }}
                      onBlur={commit}
                      aria-label="문장 고치기 (⌘Enter 저장 · Esc 취소)"
                      className="block w-full resize-none rounded-md bg-[#292933] p-1.5 text-[12px] leading-5 text-white outline-none ring-1 ring-[#D97757] [field-sizing:content]"
                    />
                  ) : (
                    <div className="flex items-start gap-1.5">
                      <p className="min-w-0 flex-1 select-text leading-5">{m.text}</p>
                      <button type="button" data-testid="mine-edit" onClick={() => setEditing({ id: m.id, text: m.text })} aria-label="고치기" title="고치기 (⌘Enter 저장)" className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-gray-300 hover:bg-[#454552] hover:text-white"><Pencil size={12} /></button>
                      <button type="button" data-testid="mine-delete" onClick={() => { setGone({ item: m, at: list.indexOf(m) }); remove(m.id); track("wordsentence.mine.delete", {}, { stage: "analyze" }); }} aria-label="지우기" title="지우기 (5초 안에 되돌릴 수 있어요)" className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-gray-300 hover:bg-[#454552] hover:text-white"><Trash2 size={12} /></button>
                    </div>
                  )}
                  {m.words.length ? <p className="mt-0.5 text-[10.5px] text-gray-400">{m.words.join(" · ")}</p> : null}
                </li>
              ))}
            </ul>
            {editing ? <p className="mt-1.5 text-[10.5px] text-gray-400">⌘Enter 저장 · Esc 취소</p> : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}

/** 객관식 창: ① 자료 문장 ② AI 예시 ③ 직접 쓰기 → 고른 문장으로 짝 판 새 줄 */
export function SentenceChooser({ open, onClose, words, byId, question, onRemoveWord, colorOf, baskets = [], placedOf, onPut, onPutText }: { baskets?: readonly { key: string; label: string }[]; placedOf?: (hit: MatchHit) => string | undefined; onPut?: (hit: MatchHit, b: string) => void; onPutText?: (text: string, b: string, kind: "own" | "ai") => void; open: boolean; onClose: () => void; words: PickWord[]; byId: Map<string, Material>; question: string; /** 직접 쓰기 위 「고른 낱말」 배지의 ✕ */ onRemoveWord?: (id: string) => void; colorOf?: ColorOf }) {
  const made = usePairWordCounts();
  const topic = useStorage((root) => (root.plan as unknown as { topic?: string } | undefined)?.topic ?? "");
  const data = sharedHits(words).slice(0, 3);
  // 12/14 사장님 「모두 나온 문장 없어도 부분적으로라도 등장한 문장들은 나와야지 · folded」
  const partial = useMemo(() => (data.length ? [] : partialHits(words)), [data.length, words]);
  const [toggled, setToggled] = useState<number[]>([]); // 눌러 바꾼 묶음(기본: 2개 이상 낱말 묶음은 펼침, 1개는 접힘)
  // AI 예시 문장은 선생님이 반 설정에서 켠 반만(기본 꺼짐). 꺼져 있으면 서버에 묻지도 않는다(서버도 403 으로 막는다)
  const aiOn = !!useRoomCtx().me?.classroom.features?.aiSentences;
  const [ai, setAi] = useState<Ai>(aiOn ? { state: "loading" } : { state: "locked" });
  const [picks, setPicks] = useState<string[]>([]);
  // 12/14 사장님 「기능잠금중일때 … folded로」: 빈 ① · 잠긴 ② 는 한 줄로 접어 두고 ▾ 로 펼친다
  const [unfold, setUnfold] = useState({ data: false, ai: false });
  const draft = useSentenceDraft(); // ③ 직접 쓰기 = 고른 낱말 줄의 「직접 문장 쓰기」와 같은 글
  const own = draft.text, setOwn = draft.change;
  const togglePick = (id: string) => setPicks((ps) => (ps.includes(id) ? ps.filter((x) => x !== id) : [...ps, id]));
  const req = JSON.stringify({ words: words.map((w) => ({ text: w.text, forms: w.forms.slice(0, 12), kind: w.kind })), topic: topic.slice(0, 200), question: question.slice(0, 300), evidence: data.slice(0, 2).map((h) => h.sentence.slice(0, 400)) });
  const [regen, setRegen] = useState<{ busy: boolean; message?: string }>({ busy: false });
  const regenAbort = useRef<AbortController | null>(null);
  const [wait, setWait] = useState({ sec: 0, keep: false, est: { avg: 5, max: 20 } }); // 흐르는 초·「계속 기다리기」·예상
  useEffect(() => {
    if (!regen.busy) return;
    const t0 = Date.now();
    const id = window.setInterval(() => setWait((w) => ({ ...w, sec: Math.floor((Date.now() - t0) / 1000) })), 1000);
    return () => window.clearInterval(id);
  }, [regen.busy]);
  useEffect(() => () => regenAbort.current?.abort(), []);
  const [polish, setPolish] = useState<Polish>({ state: "idle" });
  /** 「세련되게」 팝업: 구절마다 고를 고급 표현(고른 것 없음 = 원문 그대로) */
  const [refine, setRefine] = useState<{ from: string; options: { phrase: string; candidates: string[] }[]; pick: Record<string, string> } | null>(null);
  const [level, setLevelState] = useState<PolishLevel>(1);
  useEffect(() => setLevelState(readPolishLevel()), []);
  const setLevel = (n: PolishLevel) => { setLevelState(n); try { localStorage.setItem(POLISH_LEVEL_KEY, String(n)); } catch { /* 기억 못 해도 지금 값으로 */ } if (polish.state !== "loading") setPolish({ state: "idle" }); };
  const polishRef = useRef<HTMLDivElement>(null); // 다듬은 결과가 바닥 단추 줄에 가리지 않게 펼쳐지면 그 자리로
  useEffect(() => {
    if (!aiOn) return setAi({ state: "locked" });
    if (!open) return;
    setAi({ state: "loading" });
    const controller = new AbortController();
    api<SentenceRes>("/api/word-sentences", { method: "POST", json: JSON.parse(req), signal: controller.signal })
      .then((r) => setAi(r.ok && r.sentences?.length ? { state: "ok", batches: [r.sentences], at: 0, model: r.model ?? "" } : { state: "fail", message: r.message || AI_FAIL }))
      .catch(() => { if (!controller.signal.aborted) setAi({ state: "fail", message: AI_FAIL }); });
    return () => controller.abort();
  }, [open, req, aiOn]);
  const shown = ai.state === "ok" ? ai.batches[ai.at] : [];
  /** 「🔄 다른 표현 다시 생성」: 지금까지 보여 준 문장을 모두 피해서 새 묶음. 실패하면 지금 묶음은 그대로 두고 이유만 */
  const regenerate = () => {
    if (ai.state !== "ok" || regen.busy) return;
    setRegen({ busy: true });
    setWait({ sec: 0, keep: false, est: regenStats() });
    const controller = new AbortController();
    regenAbort.current = controller;
    const t0 = Date.now();
    api<SentenceRes>("/api/word-sentences", { method: "POST", json: { ...JSON.parse(req), avoid: ai.batches.flat().slice(-40) }, signal: controller.signal })
      .then((r) => {
        if (!r.ok || !r.sentences?.length) return setRegen({ busy: false, message: r.message || "새 표현을 만들지 못했어요 — 지금 문장에서 골라 주세요" });
        saveRegenMs(Date.now() - t0);
        setAi((a) => (a.state === "ok" ? { ...a, batches: [...a.batches, r.sentences!], at: a.batches.length, model: r.model ?? a.model } : a));
        setRegen({ busy: false });
        track("wordsentence.regen", { words: words.map((w) => w.text), shown: r.sentences.length }, { stage: "analyze" });
      })
      .catch(() => setRegen({ busy: false, message: controller.signal.aborted ? "그만뒀어요 — 지금 문장에서 고르거나 다시 눌러 보세요" : "새 표현을 만들지 못했어요 — 지금 문장에서 골라 주세요" }));
  };
  const goBatch = (at: number) => setAi((a) => (a.state === "ok" ? { ...a, at } : a));
  /** 「✨ 내 문장 다듬기」: 맞춤법·띄어쓰기·어색한 조사/어순만. 바꾼 곳만 보여 주고 학생이 적용/그대로 고른다 */
  const runPolish = () => {
    const from = own.trim();
    if (from.length < 2 || polish.state === "loading") return;
    setPolish({ state: "loading" });
    api<{ ok: boolean; fixed?: string; same?: boolean; message?: string; options?: { phrase: string; candidates: string[] }[] }>("/api/word-sentences", { method: "POST", json: { polish: from, level } })
      .then((r) => {
        if (r.ok && r.options?.length) { setPolish({ state: "idle" }); setRefine({ from, options: r.options, pick: {} }); track("wordsentence.refine_open", { n: r.options.length }, { stage: "analyze" }); return; }
        setPolish(r.ok && r.same ? { state: "same" } : r.ok && r.fixed ? { state: "ok", from, fixed: r.fixed } : { state: "fail", message: r.message || "AI 다듬기를 불러올 수 없어요 — 지금 문장 그대로 써도 돼요" });
      })
      .catch(() => setPolish({ state: "fail", message: "AI 다듬기를 불러올 수 없어요 — 지금 문장 그대로 써도 돼요" }));
  };
  const choices: Record<string, Choice> = {
    ...Object.fromEntries(data.map((h) => [`d:${key(h)}`, { kind: "data", hit: h } as Choice])),
    ...Object.fromEntries(partial.flatMap((g) => g.items).map((e) => [`d:${key(e.hit)}`, { kind: "data", hit: e.hit } as Choice])),
    ...(ai.state === "ok" ? Object.fromEntries(shown.map((s, i) => [`a:${ai.at}:${i}`, { kind: "ai", text: s } as Choice])) : {}),
    own: { kind: "own" },
  };
  const choiceText = (c: Choice) => (c.kind === "data" ? c.hit.sentence : c.kind === "ai" ? c.text : own.trim());
  const picked = picks.map((id) => choices[id]).filter((c): c is Choice => !!c && !!choiceText(c));
  const [notice, setNotice] = useState<number | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (noticeTimer.current) clearTimeout(noticeTimer.current); }, []);
  const hitOf = (h: Hit): MatchHit => ({ ...h, score: 0, sharedWords: [], tfidfScore: 0, embeddingScore: null });
  const put = (b: string) => {
    let count = 0;
    for (const c of picked) {
      if (c.kind === "data") { const hit = hitOf(c.hit); if (onPut && placedOf?.(hit) !== b) { onPut(hit, b); count++; } }
      else if (onPutText) { onPutText(choiceText(c), b, c.kind); count++; }
    }
    if (picked.some((c) => c.kind === "own") && onPutText) draft.clear();
    setPicks([]);
    setNotice(count);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 2000);
  };
  const [aiPlaced, setAiPlaced] = useState<Record<string, string>>({});
  const rowBasket = (hit: Hit) => <span onClick={(e) => { e.preventDefault(); e.stopPropagation(); }} onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); }}><BasketAddButton dark options={baskets} value={placedOf?.(hitOf(hit))} onPick={(b) => { const h = hitOf(hit); if (placedOf?.(h) !== b) onPut?.(h, b); }} /></span>;

  const PICK = "flex cursor-pointer items-start gap-2.5 rounded-[12px] border border-l-4 p-2.5 transition-colors duration-200";
  const pickedCls = "border-[#D97757] bg-accent-soft";
  const idleCls = "border-line border-l-[#D97757] bg-paper-2 hover:bg-paper-3";
  return (
    <SidePanel open={open} onClose={onClose} title="낱말로 문장 만들기 · 예시 문장">
      <Modal open={!!refine} onClose={() => setRefine(null)} title="✨ 세련되게 — 바꿀 표현 고르기">
        {refine ? <div data-testid="refine-popup" className="space-y-3 text-[14px]">
          <p className="text-ink-2">표현마다 마음에 드는 것을 골라요. 고르지 않으면 원래 말 그대로예요.</p>
          <div className="max-h-[50dvh] space-y-3 overflow-auto pr-1">
            {refine.options.map((o) => (
              <fieldset key={o.phrase} className="rounded-xl border border-line p-2.5">
                <legend className="px-1 text-[13px] font-semibold text-ink-2">「<b className="text-ink">{o.phrase}</b>」 바꾸기</legend>
                <div className="max-h-40 space-y-1 overflow-auto">
                  {["", ...o.candidates].map((c) => (
                    <label key={c || "_keep"} className={clsx("flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-paper-2", (refine.pick[o.phrase] ?? "") === c && "bg-accent-soft")}>
                      <input type="radio" name={`rf-${o.phrase}`} checked={(refine.pick[o.phrase] ?? "") === c} onChange={() => setRefine({ ...refine, pick: { ...refine.pick, [o.phrase]: c } })} className="accent-[#D97757]" />
                      {c ? c : <span className="text-ink-3">원래 말 그대로 ({o.phrase})</span>}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
          {(() => { const next = refine.options.reduce((t, o) => (refine.pick[o.phrase] ? t.replace(o.phrase, refine.pick[o.phrase]) : t), refine.from); return <>
            <p className="rounded-xl bg-paper-2 px-3 py-2 leading-7" data-testid="refine-preview">{next}</p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setRefine(null)}>그만두기</Button>
              <Button variant="primary" data-testid="refine-apply" disabled={next === refine.from} onClick={() => { setOwn(next); setPicks((ps) => (ps.includes("own") ? ps : [...ps, "own"])); track("wordsentence.refine_apply", { changed: Object.values(refine.pick).filter(Boolean).length }, { stage: "analyze" }); setRefine(null); }}>이렇게 바꾸기</Button>
            </div>
          </>; })()}
        </div> : null}
      </Modal>
      <div data-testid="sentence-chooser" className="space-y-4 text-[14px]">
        {/* 12/17 사장님 「직접쓰기는 상단부로 · 그 창의 상단 고정」: ③ 과 단추 줄을 한 덩어리로 창 맨 위에 붙인다(스크롤해도 위에 남음, 아래로 그림자) */}
        {/* 12/17 사장님 「직접쓰기 섹션은 분리시켜서 문장 만드는 중 아래에 붙여」: ③ 직접 쓰기는 따로 작은 창(OwnWindow) — 「문장 만드는 중」 창 바로 아래에 붙어 같이 움직인다 */}
        <div data-testid="chooser-bar" className="sticky -top-4 z-10 -mx-4 -mt-4 flex items-center justify-end gap-1 border-b border-line bg-surface px-4 py-2 shadow-[0_8px_16px_-8px_rgba(0,0,0,0.35)]">
          <div data-testid="sentence-footer" className="flex shrink-0 items-center gap-1">
              <Button variant="ghost" className="whitespace-nowrap !px-1.5 text-[12px]" onClick={onClose} aria-label="닫기" title="닫기"><X size={14} className="@[340px]:hidden" /><span className="hidden @[340px]:inline">닫기</span></Button>
              <div className="relative"><AnimatePresence>{notice !== null ? <motion.p role="status" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="absolute bottom-full right-0 mb-1 whitespace-nowrap rounded-full bg-[#59a14f] px-3 py-1 text-xs text-white">🧺 {notice}개를 문장 바구니에 담았어요</motion.p> : null}</AnimatePresence><BasketAddButton dark options={baskets} value={undefined} onPick={put} disabled={!picked.length} title={!picked.length ? "문장을 하나 이상 골라요" : undefined} label={`🧺 문장 바구니에 넣기${picked.length > 1 ? ` (${picked.length})` : ""}`} testId="sentence-start" /></div>
            </div>
        </div>
        <OwnWindow>
        <fieldset>
          <legend className="sr-only">③ 직접 쓰기</legend>
          {/* 12/14 사장님 「문장 직접만들기 할때 어떤 키워드 누른상태인지 보여줘야지」: 고른 낱말 배지, 내 글에 넣은 낱말은 ✓ */}
          <div data-testid="own-words" className="mb-1.5 flex flex-wrap items-center gap-1.5 pl-[2.375rem] text-[12.5px]">
            <span className="font-semibold text-ink-2">고른 낱말</span>
            {words.map((w) => {
              const used = !!own.trim() && [w.text, ...w.forms].some((f) => !!norm(f) && norm(own).includes(norm(f)));
              return (
                <span key={w.id} data-own-word={w.text} data-used={used || undefined} style={badgeStyle(colorOf?.(w.id))} className={clsx("inline-flex items-center gap-0.5 rounded-full py-0.5 pl-2.5 font-semibold transition-[opacity,box-shadow] duration-200", onRemoveWord && words.length > 2 ? "pr-1" : "pr-2.5", !colorOf?.(w.id) && "bg-[#D97757] text-white", used ? "ring-2 ring-ok ring-offset-1 ring-offset-surface" : "opacity-70")} title={used ? "내 문장에 넣었어요" : "아직 내 문장에 없어요"}>
                  <button type="button" data-testid="own-word-locate" onClick={() => locateOnMap(w.id)} disabled={w.id.startsWith("c:")} title={w.id.startsWith("c:") ? "지도에 없는 말" : "누르면 지도를 전체 맞춤으로 돌리고 이 낱말을 화살표로 가리켜요"} className="cursor-pointer disabled:cursor-default">{used ? "✓ " : ""}{w.text}</button>
                  {onRemoveWord && words.length > 2 ? <button type="button" onClick={() => onRemoveWord(w.id)} aria-label={`${w.text} 빼기`} title="이 낱말 빼기(2개는 남겨요)" className="flex h-4 w-4 cursor-pointer items-center justify-center rounded-full hover:bg-black/10"><X size={10} /></button> : null}
                </span>
              );
            })}
          </div>
          <label className={clsx(PICK, picks.includes("own") ? pickedCls : idleCls)} data-choice="own" data-selected={picks.includes("own") || undefined}>
            <input type="checkbox" checked={picks.includes("own")} onChange={() => togglePick("own")} className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#D97757]" />
            <Textarea rows={2} value={own} maxLength={300} onFocus={() => setPicks((ps) => (ps.includes("own") ? ps : [...ps, "own"]))} onChange={(e) => { setOwn(e.target.value); setPicks((ps) => (ps.includes("own") ? ps : [...ps, "own"])); if (polish.state !== "loading") setPolish({ state: "idle" }); }} placeholder="고른 낱말을 넣어 내 문장을 직접 써요" className="block min-h-[3.25rem] flex-1 [field-sizing:content]" />
          </label>
          <div className="mt-1.5 flex flex-nowrap items-center gap-1">
            <div role="group" aria-label="다듬기 정도" data-testid="polish-level" className="flex shrink-0 items-center gap-1 rounded-full bg-paper-2 px-1.5 py-1" title={POLISH_LEVELS[level - 1].tip}>
              <input type="range" min={1} max={3} step={1} value={level} onChange={(e) => setLevel(Number(e.target.value) as PolishLevel)} aria-label="다듬기 정도 (1 살짝 · 2 중간 · 3 세련되게)" aria-valuetext={`${level} ${POLISH_LEVELS[level - 1].label}`} className="w-12 cursor-pointer accent-[#D97757]" />
              <span data-testid={`polish-level-${level}`} className="whitespace-nowrap rounded-full bg-[#D97757] px-1.5 py-0.5 text-center text-[11px] font-semibold text-white">{level}<span className="hidden @[340px]:inline"> {POLISH_LEVELS[level - 1].label}</span></span>
            </div>
            <Button variant="ghost" className="shrink-0 whitespace-nowrap !px-1 text-[12px]" data-testid="polish-run" disabled={own.trim().length < 2 || polish.state === "loading"} onClick={runPolish} title={own.trim().length < 2 ? "먼저 문장을 써요" : POLISH_LEVELS[level - 1].tip}>
              {polish.state === "loading" ? <><Spinner /> 다듬는 중…</> : <>✨<span className="hidden @[340px]:inline"> 다듬기</span></>}
            </Button>
            <span className="flex-1" />
            {onPutText ? <BasketAddButton options={baskets} value={undefined} onPick={(b) => { onPutText(own.trim(), b, "own"); draft.clear(); setPicks((ps) => ps.filter((x) => x !== "own")); setNotice(1); if (noticeTimer.current) clearTimeout(noticeTimer.current); noticeTimer.current = setTimeout(() => setNotice(null), 2000); }} disabled={own.trim().length < 2} title={own.trim().length < 2 ? "먼저 문장을 써요" : "내가 쓴 문장을 문장 바구니에 넣어요"} label="🧺 넣기" testId="own-put" /> : null}
          </div>
          {polish.state === "same" ? <p role="status" data-testid="polish-same" className="mt-1.5 w-fit rounded-full bg-[#e7f4ec] px-2.5 py-0.5 text-[12.5px] text-[#2f6b45]">고칠 곳이 없어요 👍</p> : null}
          {polish.state === "fail" ? <p role="status" data-testid="polish-fail" className="mt-1.5 w-fit rounded-full bg-warn-soft px-2.5 py-0.5 text-[12.5px] text-ink">{polish.message}</p> : null}
          <AnimatePresence initial={false}>
            {polish.state === "ok" ? (
              <motion.div data-testid="polish-result" onAnimationComplete={(def) => { if ((def as { opacity?: number }).opacity === 1) polishRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }} ref={polishRef} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.2 }} className="ml-[2.375rem] mt-2 scroll-mb-24 overflow-hidden rounded-[12px] border border-line bg-paper-2 px-3.5 py-2.5">
                <p className="mb-1 text-[12px] text-ink-3">바꾼 곳만 표시했어요 · <del className="text-[#b5473a]">지운 글</del> <ins className="font-semibold text-[#2f6b45] no-underline [text-decoration:underline_2px]">새 글</ins></p>
                <p className="leading-7">
                  {diffWords(polish.from, polish.fixed).map((d, i) => (
                    <span key={i}>
                      {i ? " " : ""}
                      {d.op === "same" ? d.text : d.op === "del" ? <del className="rounded bg-[#fbe4e0] px-0.5 text-[#b5473a]">{d.text}</del> : <ins className="rounded bg-[#e1f2e6] px-0.5 font-semibold text-[#2f6b45] no-underline [text-decoration:underline_2px]">{d.text}</ins>}
                    </span>
                  ))}
                </p>
                <div className="mt-2 flex flex-wrap justify-end gap-2">
                  <Button variant="ghost" data-testid="polish-keep" onClick={() => setPolish({ state: "idle" })}>그대로 두기</Button>
                  <Button variant="primary" data-testid="polish-apply" onClick={() => { setOwn(polish.fixed); setPicks((ps) => (ps.includes("own") ? ps : [...ps, "own"])); setPolish({ state: "idle" }); track("wordsentence.polish.apply", {}, { stage: "analyze" }); }}>적용</Button>
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </fieldset>
        </OwnWindow>
        <p className="flex flex-wrap items-center gap-1 text-ink-2">
          고른 낱말 {words.map((w) => <span key={w.id} className="rounded-full bg-accent-soft px-2 py-0.5 text-[12.5px] font-semibold text-ink">{w.text}<Made n={made.get(w.text)} /></span>)}<span className="-ml-1">{iGa(words[words.length - 1]?.text ?? "")}</span> 모두 든 문장 중 하나를 골라요. 고른 문장은 문장 바구니에 담겨요. 조직하기에서 꺼내 써요
        </p>
        {!data.length && !partial.length ? (
          <div data-testid="sentence-data-folded">
            <button type="button" onClick={() => setUnfold((u) => ({ ...u, data: !u.data }))} aria-expanded={unfold.data} className="flex w-full cursor-pointer items-center gap-1.5 rounded-[10px] bg-paper-2 px-3 py-1.5 text-left text-[13px] text-ink-3 hover:text-ink-2">
              <b className="font-semibold text-ink-2">① 자료에서 찾은 문장</b> · 없음 <ChevronDown size={14} className={clsx("ml-auto transition-transform duration-200", unfold.data && "rotate-180")} />
            </button>
            <Collapse open={unfold.data}><p className="px-3 pt-1.5 text-[12.5px] text-ink-3">이 낱말이 한 문장에 모두 나온 자료 문장은 없어요. 지도의 선이 바로 이런 문장에서 나와요(AI 아님).</p></Collapse>
          </div>
        ) : null}
        {!data.length && partial.length ? (
          <fieldset data-testid="sentence-partial">
            <legend className="mb-1.5 text-[13px] font-semibold text-ink-2">① 자료에서 찾은 문장 <span className="font-normal text-ink-3">(AI 아님)</span></legend>
            <p className="mb-1.5 rounded-[10px] bg-paper-2 px-3 py-1.5 text-[12.5px] text-ink-3">이 낱말이 한 문장에 모두 나온 자료 문장은 없어요. 대신 일부 낱말이 나온 문장이에요.</p>
            <div className="space-y-1.5">
              {partial.map((g) => {
                const on = (g.n >= 2) !== toggled.includes(g.n);
                return (
                  <div key={g.n} data-testid="sentence-partial-group" data-n={g.n}>
                    <button type="button" onClick={() => setToggled((u) => (u.includes(g.n) ? u.filter((x) => x !== g.n) : [...u, g.n]))} aria-expanded={on} title={on ? "눌러서 접기" : "눌러서 펼치기"} className="flex w-full cursor-pointer items-center gap-1.5 rounded-[10px] border border-line px-3 py-1.5 text-left text-[13px] text-ink-2 hover:bg-paper-2">
                      <span className={clsx("inline-block transition-transform duration-200", on && "rotate-90")}>▸</span>
                      <b className="font-semibold">{g.n}개 낱말이 나온 문장</b> <span className="tabular-nums text-ink-3">{g.items.length}</span>
                      <span className="ml-auto flex items-center gap-1 text-[12px] text-ink-3">{on ? "접기" : "눌러서 펼치기"}<ChevronDown size={14} className={clsx("transition-transform duration-200", on && "rotate-180")} /></span>
                    </button>
                    <Collapse open={on}>
                      <div className="space-y-1.5 pt-1.5">
                        {g.items.map((e) => {
                          const id = `d:${key(e.hit)}`;
                          const sel = picks.includes(id);
                          return (
                            <label key={id} className={clsx(PICK, sel ? pickedCls : idleCls)} data-choice="data" data-selected={sel || undefined} title="끌어서 문장 바구니 칸에 놓을 수 있어요" onPointerDown={(ev) => onPut && dragToBasket(ev, (b) => { if (placedOf?.(hitOf(e.hit)) !== b) onPut(hitOf(e.hit), b); })}>
                              <input type="checkbox" checked={sel} onChange={() => togglePick(id)} className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#D97757]" />
                              <span className="min-w-0 flex-1"><span className="block leading-relaxed"><Marked text={e.hit.sentence} words={e.words} /></span><span className="mt-1 block text-[11.5px] text-ink-3">{byId.get(e.hit.materialId)?.title ?? "자료"} · {e.hit.sentenceNumber}번째 문장 · 나온 낱말: {e.words.map((w) => w.text).join(", ")}</span><span className="mt-1 flex items-center gap-2"><SourceLink dark url={byId.get(e.hit.materialId)?.url} materialId={e.hit.materialId} stage="analyze" className="-ml-2 px-2 py-0.5 text-[12px]" /><CopyButton text={e.hit.sentence} />{rowBasket(e.hit)}</span></span>
                            </label>
                          );
                        })}
                      </div>
                    </Collapse>
                  </div>
                );
              })}
            </div>
          </fieldset>
        ) : null}
        {data.length ? <fieldset>
          <legend className="mb-1.5 text-[13px] font-semibold text-ink-2">① 자료에서 찾은 문장 <span className="font-normal text-ink-3">· 지도의 선이 바로 이 문장에서 나왔어요 (AI 아님)</span></legend>
          {data.length ? (
            <div className="space-y-1.5">
              {data.map((h) => {
                const id = `d:${key(h)}`;
                const on = picks.includes(id);
                return (
                  <label key={key(h)} className={clsx(PICK, on ? pickedCls : idleCls)} data-choice="data" data-selected={on || undefined} title="끌어서 문장 바구니 칸에 놓을 수 있어요" onPointerDown={(ev) => onPut && dragToBasket(ev, (b) => { if (placedOf?.(hitOf(h)) !== b) onPut(hitOf(h), b); })}>
                    <input type="checkbox" checked={on} onChange={() => togglePick(id)} className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#D97757]" />
                    <span className="min-w-0 flex-1"><span className="block leading-relaxed"><Marked text={h.sentence} words={words} /></span><span className="mt-1 block text-[11.5px] text-ink-3">{byId.get(h.materialId)?.title ?? "자료"} · {h.sentenceNumber}번째 문장</span><span className="mt-1 flex items-center gap-2"><SourceLink dark url={byId.get(h.materialId)?.url} materialId={h.materialId} stage="analyze" className="-ml-2 px-2 py-0.5 text-[12px]" /><CopyButton text={h.sentence} />{rowBasket(h)}</span></span>
                  </label>
                );
              })}
            </div>
          ) : null}
        </fieldset> : null}
        {ai.state === "locked" ? (
          <div data-testid="sentence-ai-folded">
            <button type="button" onClick={() => setUnfold((u) => ({ ...u, ai: !u.ai }))} aria-expanded={unfold.ai} className="flex w-full cursor-pointer items-center gap-1.5 rounded-[10px] bg-paper-2 px-3 py-1.5 text-left text-[13px] text-ink-3 hover:text-ink-2">
              <b className="font-semibold text-ink-2">② AI 예시 문장</b> 🔒 잠김 <ChevronDown size={14} className={clsx("ml-auto transition-transform duration-200", unfold.ai && "rotate-180")} />
            </button>
            <Collapse open={unfold.ai}><p data-testid="sentence-ai-locked" role="note" className="px-3 pt-1.5 text-[12.5px] text-ink-3">🔒 {FEATURE_LOCKED} · 자료 문장을 고르거나 아래에 직접 써 보세요. 「내 문장 다듬기」는 쓸 수 있어요.</p></Collapse>
          </div>
        ) : null}
        {ai.state !== "locked" ? <fieldset>
          <legend className="mb-1.5 text-[13px] font-semibold text-ink-2">② AI 예시 문장 <span className="font-normal text-ink-3">· 그대로 쓰지 말고 골라서 내 말로 고쳐 써요</span></legend>
          <AnimatePresence mode="wait" initial={false}>
            {ai.state === "loading" ? (
              <motion.div key="l" data-testid="sentence-loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="flex flex-col items-center justify-center gap-2 rounded-[12px] bg-paper-2 py-8 text-ink-2" role="status">
                <Spinner /> ⏳ 문장 만드는 중… <span className="text-[12px] text-ink-3">AI가 만들어요 (몇 초)</span>
              </motion.div>
            ) : ai.state === "fail" ? (
              <motion.p key="f" data-testid="sentence-ai-fail" role="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="rounded-[12px] bg-warn-soft px-3.5 py-2.5 text-[13px] text-ink">{ai.message}</motion.p>
            ) : (
              <motion.div key={`ok${ai.at}`} data-testid="sentence-ai-list" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="space-y-1.5">
                {shown.map((s, i) => {
                  const id = `a:${ai.at}:${i}`;
                  const on = picks.includes(id);
                  return (
                    <label key={i} className={clsx(PICK, on ? pickedCls : idleCls)} data-choice="ai" data-selected={on || undefined} title="끌어서 문장 바구니 칸에 놓을 수 있어요" onPointerDown={(ev) => onPutText && dragToBasket(ev, (b) => { onPutText(s, b, "ai"); })}>
                      <input type="checkbox" checked={on} onChange={() => togglePick(id)} className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#D97757]" />
                      <span className="min-w-0 flex-1">{s} <span className="ml-1 inline-block whitespace-nowrap rounded-full border border-line px-2 py-0.5 align-middle text-[11px] text-ink-3" title={`AI(${ai.model})가 만든 예시예요`}>예시 · AI가 만든 문장</span></span>
                      <CopyButton text={s} /><span onClick={(e) => { e.preventDefault(); e.stopPropagation(); }} onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); }}><BasketAddButton options={baskets} value={aiPlaced[s]} onPick={(b) => { if (onPutText && aiPlaced[s] !== b) { onPutText(s, b, "ai"); setAiPlaced((v) => ({ ...v, [s]: b })); } }} /></span>
                    </label>
                  );
                })}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ai.at > 0 ? <Button variant="ghost" data-testid="sentence-prev" onClick={() => goBatch(ai.at - 1)} title="앞에 보던 문장 묶음으로">← 이전 표현</Button> : null}
                    {ai.at < ai.batches.length - 1 ? <Button variant="ghost" onClick={() => goBatch(ai.at + 1)} title="뒤에 만든 문장 묶음으로">다음 표현 →</Button> : null}
                    {ai.batches.length > 1 ? <span className="text-[12px] tabular-nums text-ink-3">{ai.at + 1} / {ai.batches.length} 묶음</span> : null}
                  </div>
                  <span className="flex-1" />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button variant="ghost" data-testid="sentence-regen" disabled={regen.busy} onClick={regenerate} title="같은 낱말로, 앞에 나온 문장과 겹치지 않는 새 문장을 만들어요">
                      {regen.busy ? <><Spinner /> 새 표현 만드는 중…</> : "🔄 다른 표현 다시 생성"}
                    </Button>
                    {regen.busy ? (
                      <span data-testid="sentence-regen-wait" role="status" className="text-[12px] tabular-nums text-ink-3">보통 {wait.est.avg}초 · 최대 {wait.est.max}초 걸려요 · <b className="font-semibold text-ink-2">{wait.sec}초 지남…</b></span>
                    ) : <span className="text-[12px] text-ink-3" title="이 컴퓨터에서 최근에 걸린 시간">{(() => { const e = regenStats(); return `보통 ${e.avg}초 · 최대 ${e.max}초`; })()}</span>}
                  </div>
                  {regen.busy && wait.sec >= LONG_WAIT && !wait.keep ? (
                    <span data-testid="sentence-regen-long" role="alert" className="flex items-center gap-1.5 rounded-full bg-warn-soft py-0.5 pl-2.5 pr-1 text-[12px] text-ink">
                      오래 걸려요
                      <button type="button" onClick={() => setWait((w) => ({ ...w, keep: true }))} className="cursor-pointer rounded-full px-2 py-0.5 hover:bg-black/5">계속 기다리기</button>
                      <button type="button" data-testid="sentence-regen-stop" onClick={() => regenAbort.current?.abort()} className="cursor-pointer rounded-full bg-[#292933] px-2 py-0.5 text-white hover:bg-[#454552]">그만</button>
                    </span>
                  ) : null}
                  {regen.message ? <span role="status" data-testid="sentence-regen-fail" className="rounded-full bg-warn-soft px-2.5 py-0.5 text-[12px] text-ink">{regen.message}</span> : null}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </fieldset> : null}
      </div>
    </SidePanel>
  );
}

/**
 * 「관련 문장 보기」 창(고른 낱말이 든 문장): 12/17 사장님 「키워드 들어간 문장 완전 왼쪽 위에 고정, 너비는 좁게」 + 「하나 골랐을 때처럼 어둡게」
 * → 낱말 상세 창과 같은 어두운 창 틀(DarkPane), 처음 자리 화면 왼쪽 위·폭 380. 끌어 옮기거나 크기를 바꾸면 이 브라우저에 기억.
 * 「문장 만드는 중」 창은 이 창 오른쪽 위에 붙어 다니고, 둘 중 어느 머리를 끌어도 같이 움직인다(한몸).
 */
const SIDE_KEY = "sentenceSide:geom";
let sideGeom: Geom | null = null;
let sideOpen = false;
const sideSubs = new Set<() => void>();
const emitSide = () => sideSubs.forEach((f) => f());
const sideSnap = () => (sideOpen ? sideGeom : null);
/** 열려 있으면 그 자리, 닫혀 있으면 null */
const useSide = () => useSyncExternalStore((f) => { sideSubs.add(f); return () => { sideSubs.delete(f); }; }, sideSnap, () => null);
function setSide(open: boolean) {
  if (open && !sideGeom) { try { const v = JSON.parse(localStorage.getItem(SIDE_KEY) || "null") as Geom | null; sideGeom = v && [v.x, v.y, v.w, v.h].every(Number.isFinite) ? fit(v) : topLeftPane(); } catch { sideGeom = topLeftPane(); } }
  if (sideOpen !== open) { sideOpen = open; emitSide(); }
}
if (typeof window !== "undefined") window.addEventListener(FLOAT_RESET, () => { try { localStorage.removeItem(SIDE_KEY); } catch {} sideGeom = topLeftPane(); emitSide(); });
/** 관련 문장 창 끌기(그 창 머리·가장자리, 그리고 붙어 있는 「문장 만드는 중」 머리가 같이 쓴다) */
const dragSide: PaneDrag = (kind) => (e) => {
  if (!sideGeom) return;
  paneDrag(sideGeom, (g) => { sideGeom = g; emitSide(); }, (g) => { sideGeom = g; emitSide(); try { localStorage.setItem(SIDE_KEY, JSON.stringify(g)); } catch {} })(kind)(e);
};

/** 그룹 머리 끌기: 관련 문장 창이 열려 있으면 그 창을(문장 만드는 중·직접 쓰기 창은 거기 붙어 따라감), 아니면 낱말 지도 창을 옮긴다 */
const dragGroup = (e: React.PointerEvent) => {
  if (e.button !== 0 || (e.target as HTMLElement).closest("button, input, textarea")) return;
  if (sideOpen && sideGeom) return dragSide("move")(e);
  const head = document.querySelector<HTMLElement>("[data-testid=wordmap-window] header");
  if (!head) return;
  e.preventDefault();
  head.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: true }));
};

/** ③ 직접 쓰기 작은 창: 「문장 만드는 중」 창 바로 아래, 같은 폭. 그 창이 움직이면 따라간다 */
function OwnWindow({ children }: { children: ReactNode }) {
  const [, relayout] = useState(0);
  useEffect(() => {
    let raf = 0, last = "";
    const tick = () => {
      const r = document.querySelector("[data-testid=sentence-pickbar]")?.getBoundingClientRect();
      const sig = (r ? `${r.left}|${r.bottom}|${r.width}` : "") + `|${window.innerWidth}|${window.innerHeight}`;
      if (sig !== last) { last = sig; relayout((n) => n + 1); }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  const side = useSide();
  if (typeof document === "undefined") return null;
  const pb = document.querySelector("[data-testid=sentence-pickbar]")?.getBoundingClientRect();
  const W = window.innerWidth, H = window.innerHeight, on = !!pb && pb.width > 0;
  const w = on ? pb.width : Math.min(380, W - 16);
  const x = on ? pb.left : side ? Math.min(side.x + side.w + 8, W - w - 8) : 8;
  const y = on ? pb.bottom + 8 : side ? side.y : 8;
  return createPortal(
    <section role="dialog" aria-label="③ 직접 쓰기" data-testid="own-window" className="fixed z-[58] flex flex-col overflow-hidden rounded-2xl border border-line bg-surface text-[14px] text-ink shadow-2xl" style={{ left: x, top: y, width: w, maxHeight: Math.max(160, H - y - 8) }}>
      <header onPointerDown={dragGroup} title="끌면 붙어 있는 창과 같이 옮겨져요" className="flex shrink-0 cursor-move select-none items-center border-b border-line bg-paper-2 py-1.5 pl-3.5 pr-1.5">
        <p className="min-w-0 flex-1 truncate text-[13px] font-semibold">✍ ③ 직접 쓰기</p>
      </header>
      <div className="@container min-h-0 overflow-auto p-3">{children}</div>
    </section>,
    document.body,
  );
}

function SidePanel({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const g = useSide();
  useEffect(() => {
    if (!open) return;
    setSide(true);
    const onResize = () => { if (sideGeom) { sideGeom = fit(sideGeom); emitSide(); } };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && document.documentElement.dataset.modal !== "open") onClose(); };
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey);
    return () => { setSide(false); window.removeEventListener("resize", onResize); window.removeEventListener("keydown", onKey); };
  }, [open, onClose]);
  if (!open || !g || typeof document === "undefined") return null;
  return createPortal(
    <DarkPane g={g} drag={dragSide} label={title} title={title} onClose={onClose} rootProps={{ "data-testid": "sentence-side" }}>
      <div className="@container min-h-0 flex-1 overflow-auto p-4">{children}</div>
    </DarkPane>,
    document.body,
  );
}
