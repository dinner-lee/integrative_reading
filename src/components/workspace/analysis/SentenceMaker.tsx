"use client";

import { LiveList, LiveMap, LiveObject } from "@liveblocks/client";
import { AnimatePresence, motion } from "motion/react";
import { nanoid } from "nanoid";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, NotebookPen, Pencil, Sparkles, Trash2, Undo2, X } from "lucide-react";
import { diffWords } from "@/lib/word-diff";
import { api } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import type { MySentence, PairEvidence, PairRow } from "@/lib/pairs";
import { FEATURE_LOCKED } from "@/lib/stages";
import { Button, Collapse, Spinner, Textarea, clsx } from "../../ui";
import { readSiteClip } from "../ClipboardGuard";
import { useRoomCtx } from "../context";
import { useMutation, useStorage } from "../live";
import { GO_STAGE } from "../Missing";
import type { Material } from "../types";
import { groupByWords } from "./shared";
import { besideMap } from "./WordDetail";

/*
 * 낱말 지도 「✏ 문장 만들기」(시험용 반 88888 에서만): 이어진 낱말 2~4개를 고르면
 * ① 자료에서 그 낱말이 모두 든 실제 문장(AI 아님) ② AI(외부 → 로컬 순서)가 만든 예시 문장 5개 이상 ③ 직접 쓰기 중 하나를 골라
 * 「주장–근거 짝 맞추기」 판의 새 줄 ① 주장으로 보낸다. 자료 문장을 고르면 그 문장은 근거 카드로도 붙는다.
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
  return <>{text.split(re).map((part, i) => (i % 2 ? <mark key={i} className="rounded bg-accent-soft px-0.5 font-semibold text-ink">{part}</mark> : part))}</>;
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
  { n: 2, label: "중간", tip: "문장 흐름·연결을 매끄럽게, 겹치는 말을 정리해요" },
  { n: 3, label: "세련되게", tip: "뜻은 그대로, 더 정확하고 세련된 낱말·표현으로 바꿔요" },
] as const;
type PolishLevel = 1 | 2 | 3;
const readPolishLevel = (): PolishLevel => { try { const n = Number(localStorage.getItem(POLISH_LEVEL_KEY)); return n === 2 || n === 3 ? n : 1; } catch { return 1; } };
/** 이만큼(초) 넘게 걸리면 「계속 기다리기 / 그만」을 묻는다 */
const LONG_WAIT = 20;

/** 받침 있으면 「이」, 없으면 「가」(한글이 아니면 「이(가)」) */
const iGa = (w: string) => { const c = w.trim().charCodeAt(w.trim().length - 1) - 0xac00; return c < 0 || c > 11171 ? "이(가)" : c % 28 ? "이" : "가"; };
/** 만든 문장 수 작은 숫자(0 이면 안 보임) */
const Made = ({ n }: { n?: number }) => (n ? <sup data-testid="word-made" title={`이 낱말로 만든 문장 ${n}개`} className="ml-0.5 text-[10px] font-semibold tabular-nums opacity-80">{n}</sup> : null);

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

/** 짝 판 새 줄 + 「내가 만든 문장」에 넣고 조직하기 짝 판의 그 줄 ① 주장 칸으로 간다 */
function useSendToPairs() {
  const addRow = useMutation(({ storage }, row: PairRow) => {
    let list = storage.get("pairs");
    if (!list) { list = new LiveList<LiveObject<PairRow>>([]); storage.set("pairs", list); }
    list.push(new LiveObject<PairRow>(row));
    let mine = storage.get("mySentences");
    if (!mine) { mine = new LiveList<LiveObject<MySentence>>([]); storage.set("mySentences", mine); }
    mine.push(new LiveObject<MySentence>({ id: row.id, text: row.claim, words: row.words ?? [], at: Date.now() }));
  }, []);
  return (row: PairRow) => {
    addRow(row);
    window.dispatchEvent(new CustomEvent(GO_STAGE, { detail: "organize" }));
    let n = 0;
    const tick = () => {
      window.dispatchEvent(new CustomEvent("organize:tab", { detail: "pair" }));
      const el = document.getElementById(`claim-${row.id}`) as HTMLTextAreaElement | null;
      if (el && el.offsetParent) {
        el.focus({ preventScroll: true });
        el.setSelectionRange(el.value.length, el.value.length);
        // 단계를 바꾸면 화면이 맨 위로 돌아가므로 조금 뒤에 한 번 더 그 줄로
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        window.setTimeout(() => el.scrollIntoView({ block: "center", behavior: "smooth" }), 350);
        return;
      }
      if (++n < 40) window.setTimeout(tick, 100);
    };
    window.setTimeout(tick, 50);
  };
}

/** 글칸 안 커서(글자 입력 위치)의 좌표: 같은 글꼴·폭의 보이지 않는 거울 상자에 커서 앞 글을 넣고 잰다 */
function caretXY(ta: HTMLTextAreaElement) {
  const cs = getComputedStyle(ta);
  const div = document.createElement("div");
  for (const p of ["box-sizing", "width", "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "padding-top", "padding-right", "padding-bottom", "padding-left", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width", "border-style", "word-break", "overflow-wrap"]) div.style.setProperty(p, cs.getPropertyValue(p));
  Object.assign(div.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre-wrap", top: "0", left: "-9999px" });
  div.textContent = ta.value.slice(0, ta.selectionStart ?? ta.value.length);
  const mark = document.createElement("span");
  mark.textContent = "​";
  div.appendChild(mark);
  document.body.appendChild(div);
  const at = { x: Math.min(mark.offsetLeft, ta.clientWidth - 8), y: mark.offsetTop + mark.offsetHeight - ta.scrollTop };
  div.remove();
  return at;
}
/** 말풍선을 이미 보였거나 붙여 넣은 사이트 클립보드 글(복사 시각) — 같은 복사로 다시 뜨지 않게 */
let pasteSeenAt = 0;

/** 직접 문장 쓰기 칸: 자동 저장 · 「저장됨」 · 📋 로 복사한 뒤 칸을 누르면 커서 밑에 작은 「붙여넣기: 「…」」 말풍선(누르거나 ⌘V) */
function DraftBox({ draft, words, onSend, dark }: { draft: ReturnType<typeof useSentenceDraft>; words: PickWord[]; onSend?: () => void; dark?: boolean }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const [hint, setHint] = useState<{ text: string; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!hint) return;
    const t = window.setTimeout(() => setHint(null), 6000);
    return () => window.clearTimeout(t);
  }, [hint]);
  const maybeHint = () => {
    const el = ta.current, clip = readSiteClip();
    if (!el || !clip?.text?.trim() || clip.at <= pasteSeenAt || Date.now() - clip.at > 10 * 60_000) return;
    pasteSeenAt = clip.at;
    const at = caretXY(el);
    setHint({ text: clip.text.trim(), x: el.offsetLeft + at.x, y: el.offsetTop + at.y + 2 });
  };
  const paste = () => {
    const el = ta.current;
    if (!el || !hint) return;
    el.focus();
    document.execCommand("insertText", false, hint.text); // 되돌리기(⌘Z)가 살아 있고 onChange 로 저장된다
    setHint(null);
    track("wordsentence.paste_hint", { len: hint.text.length }, { stage: "analyze" });
  };
  return (
    <div className="relative">
      <textarea
        ref={ta}
        data-testid="sentence-draft"
        rows={1}
        maxLength={300}
        value={draft.text}
        onChange={(e) => { draft.change(e.target.value); setHint(null); }}
        onFocus={() => window.setTimeout(maybeHint, 0)}
        onClick={maybeHint}
        onKeyDown={(e) => { if (e.key === "Escape" && hint) { e.stopPropagation(); setHint(null); } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && onSend) { e.preventDefault(); onSend(); } }}
        aria-label="직접 문장 쓰기 (칠 때마다 저장돼요)"
        placeholder={words.length ? `${words.map((w) => w.text).join(", ")}${iGa(words[words.length - 1].text)} 들어간 내 문장을 직접 써요` : "고른 낱말을 넣어 내 문장을 직접 써요"}
        className={clsx("block w-full resize-none rounded-[10px] border px-2.5 py-1 text-[13px] leading-5 outline-none focus:ring-1 focus:ring-[#D97757]", dark ? "border-[#454552] bg-[#1e1e24] text-white placeholder:text-gray-400" : "border-line bg-paper-2 text-ink placeholder:text-ink-3")}
      />
      <AnimatePresence>
        {hint ? (
          <motion.button
            key="paste-hint"
            type="button"
            data-testid="paste-hint"
            onMouseDown={(e) => e.preventDefault()} // 글칸 초점·커서 자리를 잃지 않게
            onClick={paste}
            title="눌러서 붙여넣기 (⌘V 도 돼요)"
            initial={{ opacity: 0, y: -2, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{ duration: 0.18 }}
            style={{ left: hint.x, top: hint.y }}
            className="absolute z-30 flex max-w-[16rem] cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-[#D97757] px-2 py-0.5 text-[10.5px] font-semibold text-white shadow-lg animate-[wm-pulse_1.4s_ease-out_infinite] motion-reduce:animate-none"
          >
            📋 붙여넣기: 「{[...hint.text].slice(0, 10).join("")}{[...hint.text].length > 10 ? "…" : ""}」
          </motion.button>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/** 고른 낱말 칩 줄(지도 위). 끝에 해시태그식 입력칸: 치면 지도 낱말 자동완성, 목록에 없는 말·문장도 Enter 로 칩 */
export function PickBar({ words, linked, all, onRemove, onClear, onOpen, onRelated, onAdd, onAddText, below, onHeight }: { /** 고른 낱말 줄 바로 밑(지도 쪽)에 띄울 안내 */ below?: ReactNode; words: PickWord[]; linked: boolean; all: PickWord[]; onRemove: (id: string) => void; onClear: () => void; /** 작은 「🔒 예시 문장」: 예전 창(자료·AI 예시·직접 쓰기)을 지도 옆 창으로 */ onOpen: () => void; /** 「관련 문장 보기」: 고른 낱말이 든 자료 문장을 지도 옆 창으로(여러 구 고르기 창과 같은 창) */ onRelated: () => void; onAdd: (id: string) => void; onAddText: (text: string) => void; /** 이 줄의 높이(지도 맞춤이 그 밑으로 구를 놓게) */ onHeight?: (h: number) => void }) {
  const made = usePairWordCounts();
  const draft = useSentenceDraft();
  const send = useSendToPairs();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || !onHeight) return;
    const ro = new ResizeObserver(() => onHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [onHeight]);
  const sendDraft = () => {
    const claim = draft.text.trim().slice(0, 300);
    if (!claim) return;
    const id = nanoid(8);
    send({ id, claim, link: "", evidence: [], words: words.map((w) => w.text), from: "own" });
    track("wordsentence.pick", { words: words.map((w) => w.text), kind: "own", count: 1, via: "pickbar", rowId: id }, { stage: "analyze" });
    draft.clear();
  };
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
  return (
    <motion.div ref={box} data-testid="sentence-pickbar" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }} className="absolute inset-x-2 top-[54px] z-10 rounded-[12px] border border-line bg-surface p-2.5 text-[12px] text-ink shadow-lg">
      {below}
      {/* 12/14 사장님 「같은 문장에 함께 나온말 옆 키워드 배지랑 헷갈려 줄바꿈해」: 윗줄 = 고른 낱말, 아랫줄 = 두 낱말 관계·단추 */}
      <div className="flex flex-wrap items-center gap-1.5" title="구를 다시 누르면 빼요 · 4개까지">
        <span className="mr-0.5 text-[11px] font-semibold text-ink-3">고른 낱말</span>
        {words.map((w, i) => (
          <span key={w.id} data-testid="sentence-chip" className="flex items-center gap-0.5 rounded-full bg-[#D97757] py-0.5 pl-2 pr-0.5 font-semibold text-white">
            <span className="tabular-nums opacity-80">{i + 1}</span> {w.id.startsWith("c:") ? <span title="지도에 없는 말 — 직접 쳤어요">#{w.text}</span> : w.text}<Made n={made.get(w.text)} />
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
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-line pt-1.5">
        {words.length >= 2 ? <span className="mr-0.5 text-[11px] font-semibold text-ink-3">자료에서</span> : null}
        {words.length >= 2 ? (
          <span data-testid="sentence-linked" className={clsx("rounded-full px-2 py-0.5", linked ? "bg-ok-soft text-ok" : "bg-warn-soft text-ink")} title={linked ? "지도에서 선으로 이어진 낱말 = 자료의 같은 문장에 함께 나온 말이에요" : "자료의 한 문장에 함께 나온 적이 없는 낱말이에요(지도에서 선으로 이어지지 않아요). 그래도 문장을 만들어 볼 수 있어요"}>
            {linked ? "🔗 같은 문장에 함께 나온 낱말" : "함께 나온 적 없는 낱말이에요"}
          </span>
        ) : null}
        <span className="flex-1" />
        {words.length ? <button type="button" onClick={onClear} className="cursor-pointer rounded-full px-2 py-0.5 text-ink-3 hover:bg-paper-2 hover:text-ink">모두 빼기</button> : null}
        {/* 12/14 사장님: 예시 문장 보기는 아주 작게·잠긴 것처럼(그래도 눌림 → 예전 창을 지도 옆 창으로), 그 자리엔 「관련 문장 보기」 */}
        <button type="button" data-testid="sentence-open" disabled={words.length < 2} onClick={onOpen} title={words.length < 2 ? "낱말을 2개 이상 골라요" : "예시 문장 보기 — 자료 문장·AI 예시·직접 쓰기 창을 지도 옆에 열어요"} className="flex cursor-pointer items-center gap-0.5 rounded-full border border-dashed border-line px-1.5 py-0.5 text-[10px] text-ink-3 opacity-60 transition-opacity duration-200 hover:opacity-100 disabled:cursor-default disabled:opacity-30">🔒 예시 문장</button>
        <button type="button" data-testid="sentence-related" disabled={!words.length} onClick={onRelated} title={words.length ? "고른 낱말이 든 자료 문장을 지도 옆 창에 모아 봐요 — 📋 로 복사해 아래 칸에 붙여 넣을 수 있어요" : "낱말을 먼저 골라요"} className={clsx("flex cursor-pointer items-center gap-1.5 rounded-full bg-[#D97757] px-4 py-1.5 text-[13.5px] font-bold text-white shadow-[0_2px_10px_rgba(217,119,87,0.55)] ring-2 ring-[#D97757]/40 transition-[background-color,box-shadow] duration-200 hover:bg-[#C8643F] hover:shadow-[0_2px_14px_rgba(217,119,87,0.8)] disabled:cursor-default disabled:opacity-40 disabled:shadow-none disabled:ring-0", words.length >= 1 && "animate-[pulse_2s_ease-in-out_2]")}><Sparkles size={15} /> 관련 문장 보기</button>
      </div>
      {/* 12/14 사장님 「같은 문장에 함께 나온 낱말 거기에 문장을 직접 쓸 수 있는 칸 · 타이핑할 때마다 자동 저장」 */}
      {/* 지도 창이 작아도 구가 보이게 한 줄짜리 칸(넘치면 칸 안에서 스크롤) */}
      <div className="mt-1.5 flex items-start gap-1.5 border-t border-line pt-1.5" data-testid="sentence-draft-row">
        <div className="flex w-[4.5rem] shrink-0 flex-col pt-0.5 leading-tight">
          <span className="text-[11px] font-semibold text-ink-3">✏ 직접 쓰기</span>
          <span data-testid="draft-status" role="status" className={clsx("text-[10px] transition-opacity duration-200", draft.status === "idle" ? "opacity-0" : "opacity-100", draft.status === "fail" ? "text-bad" : "text-ok")}>{draft.status === "saving" ? "저장 중…" : draft.status === "fail" ? "⚠ 저장 실패" : "✓ 저장됨"}</span>
        </div>
        <div className="min-w-0 flex-1"><DraftBox draft={draft} words={words} onSend={sendDraft} /></div>
        <button type="button" data-testid="draft-send" disabled={!draft.text.trim()} onClick={sendDraft} title={draft.text.trim() ? "짝 판에 새 줄을 만들고 이 문장을 ① 내 주장에 넣어요 (⌘Enter)" : "먼저 문장을 써요"} className="mt-0.5 shrink-0 cursor-pointer rounded-full bg-[#292933] px-2.5 py-1 text-[11.5px] font-semibold text-white hover:bg-[#454552] disabled:cursor-default disabled:opacity-35">글에 넣기</button>
      </div>
    </motion.div>
  );
}

/** 「📝 내가 만든 문장」: 「글에 넣기」로 보낸 문장 모음. 줄마다 고치기(⌘Enter 저장)·지우기(몇 초 되돌리기). 짝 판의 줄과는 따로 */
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
      <button type="button" data-testid="mine-toggle" disabled={!list.length} onClick={() => setOpen((v) => !v)} aria-expanded={open && list.length > 0} title={list.length ? "내가 만든 문장 보기·고치기" : "「글에 넣기」로 보낸 문장이 여기에 모여요"} className="flex cursor-pointer items-center gap-1 rounded-full bg-[#292933]/90 px-2.5 py-1 hover:bg-[#454552] disabled:cursor-default disabled:opacity-45 disabled:hover:bg-[#292933]/90">
        <NotebookPen size={12} /> 내가 만든 문장 {list.length}
      </button>
      <AnimatePresence initial={false}>
        {open && list.length ? (
          <motion.div data-testid="mine-list" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }} className="absolute right-0 top-8 max-h-64 w-[min(22rem,80vw)] overflow-auto rounded-[12px] bg-[#292933]/95 p-2.5 text-left shadow-lg">
            <p className="mb-1.5 text-[11px] text-gray-400">지워도 짝 판에 이미 넣은 문장은 그대로예요.</p>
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
export function SentenceChooser({ open, onClose, words, byId, question, onRemoveWord }: { open: boolean; onClose: () => void; words: PickWord[]; byId: Map<string, Material>; question: string; /** 직접 쓰기 위 「고른 낱말」 배지의 ✕ */ onRemoveWord?: (id: string) => void }) {
  const made = usePairWordCounts();
  const topic = useStorage((root) => (root.plan as unknown as { topic?: string } | undefined)?.topic ?? "");
  const data = sharedHits(words).slice(0, 3);
  // 12/14 사장님 「모두 나온 문장 없어도 부분적으로라도 등장한 문장들은 나와야지 · folded」
  const partial = useMemo(() => (data.length ? [] : partialHits(words)), [data.length, words]);
  const [unfoldN, setUnfoldN] = useState<number[]>([]);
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
    api<{ ok: boolean; fixed?: string; same?: boolean; message?: string }>("/api/word-sentences", { method: "POST", json: { polish: from, level } })
      .then((r) => setPolish(r.ok && r.same ? { state: "same" } : r.ok && r.fixed ? { state: "ok", from, fixed: r.fixed } : { state: "fail", message: r.message || "AI 다듬기를 불러올 수 없어요 — 지금 문장 그대로 써도 돼요" }))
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
  const text = picked.map(choiceText).join(" ").trim();

  const send = useSendToPairs();
  const start = () => {
    if (!picked.length || !text) return;
    const id = nanoid(8);
    const ev: PairEvidence[] = picked.flatMap((c) => c.kind === "data" ? [{ materialId: c.hit.materialId, sentenceNo: c.hit.sentenceNumber, basket: "use" as const, sentence: c.hit.sentence }] : []);
    const kinds = picked.map((c) => c.kind);
    const from: PairRow["from"] = kinds.length === 1 ? kinds[0] : kinds.includes("own") ? "own" : kinds.includes("ai") ? "ai" : "data";
    const row: PairRow = { id, claim: text.slice(0, 300), link: "", evidence: ev, words: words.map((w) => w.text), from };
    track("wordsentence.pick", { words: words.map((w) => w.text), kind: from, count: picked.length, shownData: data.length, shownAi: shown.length, batches: ai.state === "ok" ? ai.batches.length : 0, model: ai.state === "ok" ? ai.model : null, rowId: id }, { stage: "analyze" });
    send(row);
    if (picks.includes("own")) draft.clear(); // 짝 판으로 보낸 직접 쓰기 글은 비운다
    onClose();
  };

  const PICK = "flex cursor-pointer items-start gap-2.5 rounded-[12px] border px-3.5 py-2.5 transition-colors duration-200 hover:bg-paper-2";
  const pickedCls = "border-[#D97757] bg-accent-soft shadow-[0_0_0_1px_#D97757]";
  const idleCls = "border-line";
  return (
    <SidePanel open={open} onClose={onClose} title="낱말로 문장 만들기 · 예시 문장">
      <div data-testid="sentence-chooser" className="space-y-4 text-[14px]">
        <p className="flex flex-wrap items-center gap-1 text-ink-2">
          고른 낱말 {words.map((w) => <span key={w.id} className="rounded-full bg-accent-soft px-2 py-0.5 text-[12.5px] font-semibold text-ink">{w.text}<Made n={made.get(w.text)} /></span>)}<span className="-ml-1">{iGa(words[words.length - 1]?.text ?? "")}</span> 모두 든 문장 중 하나를 골라요. 고른 문장은 짝 판의 새 줄 「① 내 주장」으로 들어가요.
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
                const on = unfoldN.includes(g.n);
                return (
                  <div key={g.n} data-testid="sentence-partial-group" data-n={g.n}>
                    <button type="button" onClick={() => setUnfoldN((u) => (on ? u.filter((x) => x !== g.n) : [...u, g.n]))} aria-expanded={on} className="flex w-full cursor-pointer items-center gap-1.5 rounded-[10px] border border-line px-3 py-1.5 text-left text-[13px] text-ink-2 hover:bg-paper-2">
                      <span className={clsx("inline-block transition-transform duration-200", on && "rotate-90")}>▸</span>
                      <b className="font-semibold">{g.n}개 낱말이 나온 문장</b> <span className="tabular-nums text-ink-3">{g.items.length}</span>
                    </button>
                    <Collapse open={on}>
                      <div className="space-y-1.5 pt-1.5">
                        {g.items.map((e) => {
                          const id = `d:${key(e.hit)}`;
                          const sel = picks.includes(id);
                          return (
                            <label key={id} className={clsx(PICK, sel ? pickedCls : idleCls)} data-choice="data" data-selected={sel || undefined}>
                              <input type="checkbox" checked={sel} onChange={() => togglePick(id)} className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#D97757]" />
                              <span className="min-w-0"><span className="block"><Marked text={e.hit.sentence} words={e.words} /></span><span className="text-[12px] text-ink-3">📄 {byId.get(e.hit.materialId)?.title ?? "자료"} · {e.hit.sentenceNumber}번째 문장 · 나온 낱말: {e.words.map((w) => w.text).join(", ")}</span></span>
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
                  <label key={key(h)} className={clsx(PICK, on ? pickedCls : idleCls)} data-choice="data" data-selected={on || undefined}>
                    <input type="checkbox" checked={on} onChange={() => togglePick(id)} className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#D97757]" />
                    <span className="min-w-0"><span className="block">{h.sentence}</span><span className="text-[12px] text-ink-3">📄 {byId.get(h.materialId)?.title ?? "자료"} · {h.sentenceNumber}번째 문장 · 고르면 근거 카드로도 붙어요</span></span>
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
                    <label key={i} className={clsx(PICK, on ? pickedCls : idleCls)} data-choice="ai" data-selected={on || undefined}>
                      <input type="checkbox" checked={on} onChange={() => togglePick(id)} className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#D97757]" />
                      <span className="min-w-0 flex-1">{s} <span className="ml-1 inline-block whitespace-nowrap rounded-full border border-line px-2 py-0.5 align-middle text-[11px] text-ink-3" title={`AI(${ai.model})가 만든 예시예요`}>예시 · AI가 만든 문장</span></span>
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
        {/* 12/14 사장님 「직접 쓰기는 하단 고정 · 위에 그림자 살짝」: ③ 과 단추 줄을 한 덩어리로 창 바닥에 붙인다(흐름 안이라 마지막 항목을 가리지 않음) */}
        <div data-testid="own-sticky" className="sticky -bottom-5 z-10 -mx-5 -mb-5 border-t border-line bg-surface px-5 pb-5 pt-3 shadow-[0_-8px_16px_-8px_rgba(0,0,0,0.18)]">
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-semibold text-ink-2">③ 직접 쓰기</legend>
          {/* 12/14 사장님 「문장 직접만들기 할때 어떤 키워드 누른상태인지 보여줘야지」: 고른 낱말 배지, 내 글에 넣은 낱말은 ✓ */}
          <div data-testid="own-words" className="mb-1.5 flex flex-wrap items-center gap-1.5 pl-[2.375rem] text-[12.5px]">
            <span className="font-semibold text-ink-2">고른 낱말</span>
            {words.map((w) => {
              const used = !!own.trim() && [w.text, ...w.forms].some((f) => !!norm(f) && norm(own).includes(norm(f)));
              return (
                <span key={w.id} data-own-word={w.text} data-used={used || undefined} className={clsx("inline-flex items-center gap-0.5 rounded-full border py-0.5 pl-2.5 font-semibold transition-colors duration-200", onRemoveWord && words.length > 2 ? "pr-1" : "pr-2.5", used ? "border-ok bg-ok-soft text-ok" : "border-[#D97757]/50 bg-accent-soft text-ink")} title={used ? "내 문장에 넣었어요" : "아직 내 문장에 없어요"}>
                  {used ? "✓ " : ""}{w.text}
                  {onRemoveWord && words.length > 2 ? <button type="button" onClick={() => onRemoveWord(w.id)} aria-label={`${w.text} 빼기`} title="이 낱말 빼기(2개는 남겨요)" className="flex h-4 w-4 cursor-pointer items-center justify-center rounded-full hover:bg-black/10"><X size={10} /></button> : null}
                </span>
              );
            })}
          </div>
          <label className={clsx(PICK, picks.includes("own") ? pickedCls : idleCls)} data-choice="own" data-selected={picks.includes("own") || undefined}>
            <input type="checkbox" checked={picks.includes("own")} onChange={() => togglePick("own")} className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#D97757]" />
            <Textarea rows={2} value={own} maxLength={300} onFocus={() => setPicks((ps) => (ps.includes("own") ? ps : [...ps, "own"]))} onChange={(e) => { setOwn(e.target.value); setPicks((ps) => (ps.includes("own") ? ps : [...ps, "own"])); if (polish.state !== "loading") setPolish({ state: "idle" }); }} placeholder="고른 낱말을 넣어 내 문장을 직접 써요" className="block min-h-[3.25rem] flex-1 [field-sizing:content]" />
          </label>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-[2.375rem]">
            <div role="group" aria-label="다듬기 정도" data-testid="polish-level" className="flex items-center gap-2 rounded-full bg-paper-2 py-1 pl-3 pr-1 text-[12.5px]">
              <span className="text-ink-2">다듬기 정도</span>
              <input type="range" min={1} max={3} step={1} value={level} onChange={(e) => setLevel(Number(e.target.value) as PolishLevel)} aria-label="다듬기 정도 (1 살짝 · 2 중간 · 3 세련되게)" aria-valuetext={`${level} ${POLISH_LEVELS[level - 1].label}`} className="w-20 cursor-pointer accent-[#D97757]" />
              {POLISH_LEVELS.map((l) => (
                <button key={l.n} type="button" role="radio" aria-checked={level === l.n} data-testid={`polish-level-${l.n}`} onClick={() => setLevel(l.n)} title={l.tip} className={clsx("cursor-pointer rounded-full px-2 py-0.5 transition-colors duration-200", level === l.n ? "bg-[#D97757] font-semibold text-white" : "text-ink-3 hover:bg-black/5")}>{l.n} {l.label}</button>
              ))}
            </div>
            <Button variant="ghost" data-testid="polish-run" disabled={own.trim().length < 2 || polish.state === "loading"} onClick={runPolish} title={own.trim().length < 2 ? "먼저 문장을 써요" : POLISH_LEVELS[level - 1].tip}>
              {polish.state === "loading" ? <><Spinner /> 다듬는 중…</> : "✨ 내 문장 다듬기"}
            </Button>
            {polish.state === "same" ? <span role="status" data-testid="polish-same" className="rounded-full bg-[#e7f4ec] px-2.5 py-0.5 text-[12.5px] text-[#2f6b45]">고칠 곳이 없어요 👍</span> : null}
            {polish.state === "fail" ? <span role="status" data-testid="polish-fail" className="rounded-full bg-warn-soft px-2.5 py-0.5 text-[12.5px] text-ink">{polish.message}</span> : null}
          </div>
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
        <div data-testid="sentence-footer" className="mt-3 flex flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>닫기</Button>
          <Button variant="primary" data-testid="sentence-start" disabled={!text} onClick={start} title={!text ? "문장을 하나 이상 골라요" : picked.length > 1 ? `고른 ${picked.length}개 문장을 이어 붙여 짝 판 ① 내 주장에 넣어요` : "짝 판에 새 줄을 만들고 이 문장을 ① 내 주장에 넣어요"}>글에 넣기{picked.length > 1 ? ` (${picked.length})` : ""}</Button>
        </div>
        </div>
      </div>
    </SidePanel>
  );
}

/**
 * 12/14 사장님 「예시 문장 보기 원래 모달 창을 고정 뷰 옆쪽 새끼 뷰처럼」: 낱말 지도 창 옆(왼쪽, 모자라면 오른쪽, 지도 창과 같은 높이)에 붙는 창.
 * 지도 창을 옮기거나 크기를 바꾸면 따라간다. 자리가 없으면(지도 「크게」) 화면 왼쪽 위
 */
function SidePanel({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const [, relayout] = useState(0);
  useEffect(() => {
    if (!open) return;
    const f = () => { relayout((n) => n + 1); window.setTimeout(() => relayout((n) => n + 1), 350); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && document.documentElement.dataset.modal !== "open") onClose(); };
    window.addEventListener("resize", f);
    window.addEventListener("pointerup", f);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("resize", f); window.removeEventListener("pointerup", f); window.removeEventListener("keydown", onKey); };
  }, [open, onClose]);
  if (!open || typeof document === "undefined") return null;
  const g = besideMap();
  const W = window.innerWidth, H = window.innerHeight;
  // 폭: 옆 자리만큼(380px 보다 좁으면 지도를 조금 덮는다). 높이: 지도 창보다 작으면 위로 늘려 600px 까지(아래 끝은 지도 창과 맞춤)
  const w = Math.min(Math.max(g?.w ?? 520, 380), W - 16), h = Math.min(Math.max(g?.h ?? H - 32, 600), H - 16);
  const x = !g ? 16 : g.x < W / 2 ? Math.max(8, g.x + g.w - w) : Math.min(g.x, W - w - 8), y = g ? Math.min(Math.max(8, g.y + g.h - h), H - h - 8) : 16;
  return createPortal(
    <motion.section
      role="dialog"
      aria-label={title}
      data-testid="sentence-side"
      initial={{ opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.2 }}
      className="fixed z-[59] flex flex-col overflow-hidden rounded-2xl border border-line bg-surface text-ink shadow-2xl"
      style={{ left: x, top: y, width: w, height: h }}
    >
      <header className="flex shrink-0 items-center gap-1 border-b border-line bg-paper-2 py-1.5 pl-4 pr-1.5">
        <p className="min-w-0 flex-1 truncate text-[14px] font-semibold" title={title}>{title}</p>
        <button type="button" onClick={onClose} aria-label="닫기" title="닫기 (Esc)" className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-ink-3 hover:bg-black/5 hover:text-ink"><X size={15} /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-5">{children}</div>
    </motion.section>,
    document.body,
  );
}
