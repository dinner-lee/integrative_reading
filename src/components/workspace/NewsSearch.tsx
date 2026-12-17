"use client";

import { Check, ChevronDown, ExternalLink, RotateCcw, Search, Square, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { api } from "@/lib/client/api";
import { markDuplicates } from "@/lib/keyword-import";
import { stemWord } from "@/lib/korean-particles";
import { MAX_NEWS, MAX_PAGES, buildNewsQuery, hitMatch, hlSegments, hlSentences, moveItem, orderHits, queryWords, hasAllWords, variantQueries, type NewsHit } from "@/lib/news-search";
import { Badge, Button, Collapse, Modal, Notice, Spinner, clsx } from "../ui";
import type { Material } from "./types";
import { SearchSuggestions } from "./SearchSuggestions";
import { HL_SENT, HL_WORD } from "./MaterialDetail";
import { useOptionalRoomCtx } from "./context";

type Result = { title: string; chars: number; full: boolean; reason: string | null; image?: string | null };
type Row = NewsHit & { dup: boolean };
type Done = Result & { skipped?: boolean; error?: string };
/** 본문 가져오기 진행: ids 순서대로 한 건씩. done[i] 가 있으면 끝난 건. */
type Run = { ids: number[]; done: Record<number, Done>; started: number; stop: boolean };
type Removed = { title: string; url: string; source: string | null; hit: string };
/** terms = 검색 단어 칩, mode = 모두 포함/하나라도 포함, ex = 제외할 단어 칩, removed = 제외 단어로 뺀 기사. q 는 불러온 자료의 메모에 적는 글(검색 단어를 이은 것). */
type State = { q: string; terms: string[]; mode: "all" | "any"; ex: string[]; removed: Removed[]; items: Row[] | null; picked: number[]; scroll: number; run: Run | null; next?: number | null; cuts?: number[]; partialOut?: number;
  /** 비슷한 말도 찾기(기본 켬) · syn = 이번 검색에 쓴 비슷한 말 · synOff = ✕로 뺀 「낱말:비슷한말」 · queries = 실제로 돌린 질의(첫째가 원래 검색어) · synNote = 비슷한 말 없이 찾은 까닭 */
  expand?: boolean; sort?: "rel" | "new"; syn?: Record<string, string[]> | null; synOff?: string[]; queries?: string[]; synNote?: string | null };
type OnDone = (created: number, skipped: number, results: Result[]) => void;

const EMPTY: State = { q: "", terms: [], mode: "all", ex: [], removed: [], items: null, picked: [], scroll: 0, run: null };
/** 「새로 검색」·추가 끝: 검색어·결과만 비운다(next 는 undefined = 처음부터). 제외할 단어와 포함 방식은 모둠의 설정처럼 남긴다. */
const RESET = { q: "", terms: [], removed: [], items: null, picked: [], scroll: 0, run: null, next: undefined, cuts: [], syn: undefined, synOff: [], queries: undefined, synNote: null, partialOut: 0 } satisfies Partial<State>;

/*
 * 창을 닫아도(컴포넌트가 사라져도) 검색 상태와 본문 가져오기가 이어지도록 모듈에 둔다.
 * 키(모둠·단계)마다 localStorage 에도 써서 새로고침 뒤에도 남는다. 「추가」가 끝나거나 「새로 검색」을 누를 때만 비운다.
 * ponytail: 같은 모둠을 두 탭에서 동시에 열면 마지막에 쓴 탭이 이긴다. 필요해지면 storage 이벤트로 맞춘다.
 */
const states = new Map<string, State>();
const subs = new Map<string, Set<() => void>>();
const doneCbs = new Map<string, OnDone>();
const running = new Set<string>();
/** 끝난 가져오기 결과(키마다 마지막 한 번) — 화면 아래 알림(NewsRunDock)이 「완료」·「실패 이유」를 잠깐 보여 준다 */
type Finished = { at: number; ok: number; full: number; skipped: number; failed: { title: string; error: string }[]; stopped: boolean };
const finished = new Map<string, Finished>();
/** 지금 화면에 열린 검색 창(키마다 개수) — 열려 있으면 창 안 진행 줄이 보이므로 아래 알림은 숨긴다 */
const openViews = new Map<string, number>();
const LS = (key: string) => `newsSearch:${key}`;

function read(key: string): State {
  if (!states.has(key)) {
    let s = EMPTY;
    try {
      const raw = localStorage.getItem(LS(key));
      if (raw) s = { ...EMPTY, ...JSON.parse(raw) };
      if (s.q && !s.terms.length) s = { ...s, terms: [s.q] }; // 예전에 저장한 검색어(글 한 줄)를 칩 하나로
    } catch {
      /* 저장소가 막히면 빈 상태로 */
    }
    states.set(key, s);
  }
  return states.get(key)!;
}

function write(key: string, patch: Partial<State> | ((s: State) => Partial<State>)) {
  const cur = read(key);
  const next = { ...cur, ...(typeof patch === "function" ? patch(cur) : patch) };
  states.set(key, next);
  try {
    if (!next.items && !next.q && !next.run && !next.ex.length && next.mode === "all") localStorage.removeItem(LS(key));
    else localStorage.setItem(LS(key), JSON.stringify(next));
  } catch {
    /* 꽉 찼거나 막힘 — 화면 상태는 그대로 유지 */
  }
  subs.get(key)?.forEach((f) => f());
}

function useNewsState(key: string) {
  return useSyncExternalStore(
    (f) => {
      if (!subs.has(key)) subs.set(key, new Set());
      subs.get(key)!.add(f);
      return () => subs.get(key)!.delete(f);
    },
    () => read(key),
    () => EMPTY,
  );
}

/**
 * 검색 차례(step): 원래 검색어 1쪽 → 비슷한 말 검색어들 1쪽씩 → 원래 검색어 2쪽, 3쪽 … MAX_PAGES 쪽.
 * step 부터 차례로 받아 새 기사 MAX_NEWS 건을 모은다. seen 에 든 주소(이미 받은 기사)는 뺀다. next = 다음 step(null = 더 없음)
 * ponytail: 「다음 20건」은 원래 검색어만 더 넘긴다(비슷한 말 검색어는 1쪽씩만). 더 필요하면 질의마다 쪽 번호를 따로 둔다.
 */
async function fetchPages(queries: string[], ex: string[], step: number, seen: Set<string>, onFound: (n: number) => void, signal: AbortSignal, keep?: (h: NewsHit) => boolean) {
  const hits: NewsHit[] = [];
  const removed: Removed[] = [];
  let partial = 0;
  const nq = queries.length, total = nq + MAX_PAGES - 1;
  const at = (k: number) => (k < nq ? { q: queries[k], page: 0, main: k === 0 } : { q: queries[0], page: k - nq + 1, main: true });
  let next: number | null = step;
  while (next !== null && next < total && hits.length < MAX_NEWS) {
    const { q, page, main } = at(next);
    const r = await api<{ items: NewsHit[]; removed: (NewsHit & { hit: string })[]; received: number }>(`/api/materials/news?${new URLSearchParams({ q, exclude: ex.join("\n"), page: String(page) })}`, { signal });
    signal.throwIfAborted();
    if (!r.received && main && page > 0) { next = null; break; } // 원래 검색어의 쪽이 끝남
    hits.push(...r.items.filter((h) => { if (seen.has(h.url)) return false; seen.add(h.url); if (keep && !keep(h)) { partial++; return false; } return true; }));
    removed.push(...r.removed.filter((h) => !seen.has(h.url) && seen.add(h.url)).map((h) => ({ title: h.title, url: h.url, source: h.source, hit: h.hit })));
    next = next + 1 < total ? next + 1 : null;
    onFound(Math.min(hits.length, MAX_NEWS));
  }
  // 20건을 넘게 받은 쪽의 나머지는 버리지 않고 다음 묶음에서 다시 받는다(같은 쪽은 서버 캐시라 빠르다)
  if (hits.length > MAX_NEWS) { for (const h of hits.slice(MAX_NEWS)) seen.delete(h.url); next = next !== null ? next - 1 : total - 1; }
  return { hits: hits.slice(0, MAX_NEWS), removed, next, partial };
}

/** 고른 기사를 한 건씩 서버에 보낸다(서버가 원문을 1초에 1건씩 읽는다). 창이 닫혀도 계속 돈다. */
async function runAdd(key: string) {
  if (running.has(key)) return;
  running.add(key);
  try {
    for (;;) {
      const s = read(key);
      if (!s.run || !s.items) return;
      const next = s.run.ids.find((i) => !s.run!.done[i]);
      if (next === undefined || s.run.stop) break;
      const it = s.items[next];
      let d: Done;
      try {
        const r = await api<{ created: number; skipped: number; results: Result[] }>("/api/materials/news", {
          method: "POST",
          json: { keyword: s.q.trim().slice(0, 100), items: [{ title: it.title, url: it.url, source: it.source, publishedAt: it.publishedAt, summary: it.summary, image: it.image }] },
        });
        d = r.results[0] ?? { title: it.title, chars: 0, full: false, reason: "이미 있음", skipped: true };
      } catch (e) {
        d = { title: it.title, chars: 0, full: false, reason: null, error: (e as Error).message };
      }
      write(key, (cur) => (cur.run ? { run: { ...cur.run, done: { ...cur.run.done, [next]: d } } } : {}));
    }
    const done = Object.values(read(key).run?.done ?? {});
    const ok = done.filter((d) => !d.skipped && !d.error);
    const failed = done.flatMap((d) => (d.error ? [{ title: d.title, error: d.error }] : []));
    finished.set(key, { at: Date.now(), ok: ok.length, full: ok.filter((d) => d.full).length, skipped: done.length - ok.length - failed.length, failed, stopped: !!read(key).run?.stop });
    write(key, RESET);
    doneCbs.get(key)?.(ok.length, done.length - ok.length, ok);
  } finally {
    running.delete(key);
  }
}

/**
 * 본문 가져오기 알림(12/17 사장님 「본문 가져오는중은 하단에 계속 띄워져 있어야지 완료되다고도 뜨고」): 검색 창을 닫아도 화면 오른쪽 아래에
 * 「본문 가져오는 중 k/n」이 끝날 때까지 떠 있고, 끝나면 「본문 가져오기 완료(n건)」로 바뀌었다 5초 뒤 사라진다. 실패가 있으면 이유를 보여 주고 ✕ 로 닫을 때까지(최대 15초) 남는다.
 * 검색 창이 열려 있으면 창 안 진행 줄이 같은 것을 보여 주므로 숨긴다. 새로고침으로 끊긴 가져오기도 여기서 이어 간다(창을 안 열어도).
 * 단계와 상관없이 늘 떠 있게 StageShell 이 모둠의 두 검색(자료 모으기·자료 분석하기)을 한 자리에 쌓아 단다(NewsRunDocks).
 */
export function NewsRunDocks({ groupId }: { groupId: string }) {
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[65] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2 print:hidden">
      <NewsRunDock storeKey={`${groupId}:collect`} />
      <NewsRunDock storeKey={`${groupId}:analyze2`} />
    </div>
  );
}
function NewsRunDock({ storeKey }: { storeKey: string }) {
  const s = useNewsState(storeKey);
  const hidden = useSyncExternalStore((f) => { if (!subs.has(storeKey)) subs.set(storeKey, new Set()); subs.get(storeKey)!.add(f); return () => subs.get(storeKey)!.delete(f); }, () => (openViews.get(storeKey) ?? 0) > 0, () => true);
  const [now, setNow] = useState(() => Date.now());
  const [closedAt, setClosedAt] = useState(0);
  useEffect(() => { if (read(storeKey).run) runAdd(storeKey); }, [storeKey]);
  const fin = finished.get(storeKey);
  const finFor = fin ? (fin.failed.length ? 15000 : 5000) : 0;
  const finOn = !!fin && !s.run && fin.at > closedAt && now - fin.at < finFor;
  useEffect(() => {
    if (!s.run && !finOn) return;
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [s.run, finOn]);
  const run = s.run;
  if (hidden || (!run && !finOn)) return null;
  const doneN = run ? run.ids.filter((i) => run.done[i]).length : 0;
  const cur = run ? run.ids.find((i) => !run.done[i]) : undefined;
  const per = doneN && now > run!.started ? (now - run!.started) / 1000 / doneN : 1.2;
  return (
    <div role="status" aria-live="polite" data-testid="news-dock" className="material-heavy pointer-events-auto rounded-xl px-4 py-3 text-[13px] shadow-card" style={{ animation: "enter-fade .25s ease-out" }}>
      {run ? (
        <>
          <div className="flex items-center gap-2">
            <Spinner />
            <b className="shrink-0">본문 가져오는 중 {Math.min(doneN + 1, run.ids.length)}/{run.ids.length}</b>
            <span className="ml-auto shrink-0 text-ink-3">{run.stop ? "멈추는 중…" : `약 ${Math.max(0, Math.round((run.ids.length - doneN) * per))}초 남음`}</span>
          </div>
          {cur !== undefined && s.items?.[cur] ? <p className="mt-1 truncate text-ink-2" title={s.items[cur].title}>‘{s.items[cur].title}’</p> : null}
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden><div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${Math.round((doneN / run.ids.length) * 100)}%` }} /></div>
        </>
      ) : fin ? (
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className={clsx("font-bold", fin.failed.length && !fin.ok ? "text-bad" : "text-ok")}>
              {fin.stopped ? "⏹ 멈춤 — " : "✓ "}본문 가져오기 {fin.stopped ? `${fin.ok}건만 넣었어요` : `완료(${fin.ok}건)`}
            </p>
            <p className="text-ink-2">본문 {fin.full}건 · 요약만 {fin.ok - fin.full}건{fin.skipped ? ` · 이미 있던 ${fin.skipped}건 건너뜀` : ""}</p>
            {fin.failed.length ? (
              <ul className="mt-1 space-y-0.5 text-bad" data-testid="news-dock-failed">
                <li className="font-semibold">⚠ {fin.failed.length}건 실패</li>
                {fin.failed.slice(0, 3).map((f, i) => <li key={i} className="truncate" title={`${f.title} — ${f.error}`}>‘{f.title}’ — {f.error}</li>)}
              </ul>
            ) : null}
          </div>
          <button type="button" onClick={() => setClosedAt(Date.now())} aria-label="알림 닫기" className="shrink-0 cursor-pointer rounded-full p-1 text-ink-3 hover:bg-paper-2 hover:text-ink"><X size={14} /></button>
        </div>
      ) : null}
    </div>
  );
}

const thumbCache = new Map<string, Promise<string | null>>();
let thumbActive = 0;
const thumbQueue: (() => void)[] = [];
function loadThumb(url: string) {
  if (!thumbCache.has(url)) {
    const promise = new Promise<string | null>((resolve) => {
      let attempts = 0;
      const enqueue = () => { if (thumbActive < 4) start(); else thumbQueue.push(start); };
      const start = () => {
        thumbActive++;
        attempts++;
        api<{ image: string | null }>(`/api/materials/news/article?${new URLSearchParams({ url, thumb: "1" })}`)
          .then((r) => r.image, () => null)
          .then((image) => {
            if (image) resolve(image);
            else if (attempts < 2) setTimeout(enqueue, 1500);
            else { thumbCache.delete(url); resolve(null); }
          })
          .finally(() => { thumbActive--; thumbQueue.shift()?.(); });
      };
      enqueue();
    });
    thumbCache.set(url, promise);
  }
  return thumbCache.get(url)!;
}

/** 기사 썸네일. 그림이 없거나 깨지면 언론사 첫 글자 자리 그림. */
export function NewsThumb({ src, label, url, size = 72, className }: { src?: string | null; label?: string | null; url?: string; size?: number; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<{ url: string; image: string | null } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (src || !url || !ref.current) return;
    let active = true;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      loadThumb(url).then((image) => { if (active) setLoaded({ url, image }); });
    }, { rootMargin: "200px" });
    observer.observe(ref.current);
    return () => { active = false; observer.disconnect(); };
  }, [src, url]);
  const image = src || (loaded && loaded.url === url ? loaded.image : null);
  const style = { width: size, height: size * 0.75 };
  if (image && broken !== image)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- 언론사 그림 주소를 그대로 쓴다
      <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(image)} style={style} className={clsx("shrink-0 rounded-lg bg-paper-2 object-cover", className)} />
    );
  return (
    <span ref={ref} aria-hidden style={{ ...style, fontSize: size * 0.3 }} className={clsx("grid shrink-0 place-items-center rounded-lg bg-accent/12 font-bold text-accent", className)}>
      {(label ?? "").trim().charAt(0) || "📰"}
    </span>
  );
}

/** 작은 말풍선(12/14 사장님 「아주작게 팝업」): 대상 아래(up = 위)에 꼬리 달린 어두운 풍선, ✕ 로 닫는다 */
function Bubble({ children, onClose, at = "below", className, testid }: { children: ReactNode; onClose?: () => void; at?: "below" | "above" | "inline"; className?: string; testid?: string }) {
  return (
    <span role="status" data-testid={testid} style={{ animation: "enter-fade 0.2s ease-out" }} className={clsx("z-30 flex w-max max-w-[min(260px,80vw)] items-start gap-1 rounded-lg bg-[#292933] py-1 pl-2.5 pr-1 text-[12px] font-normal leading-snug text-white shadow-lg", at === "inline" ? "relative ml-1" : "absolute", at === "above" ? "bottom-full mb-2" : at === "below" ? "top-full mt-2" : "", className)}>
      <span aria-hidden className={clsx("absolute h-2 w-2 rotate-45 bg-[#292933]", at === "inline" ? "-left-1 top-1/2 -translate-y-1/2" : at === "above" ? "-bottom-1 right-6" : "-top-1 left-4")} />
      <span className="relative">{children}</span>
      {onClose ? <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClose(); }} aria-label="닫기" title="닫기" className="relative flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-gray-300 hover:bg-white/15 hover:text-white"><X size={10} /></button> : null}
    </span>
  );
}

/** 낱말 칩 입력: Enter·쉼표로 칩이 되고 ✕ 로 뺀다. 칸이 비었을 때 ⌫ 는 마지막 칩을 뺀다. 치던 글은 pending 으로 올려 「찾기」 때 함께 쓴다. */
function Chips({ label, words, onChange, pending, onPending, placeholder, disabled, tone, autoFocus, bubble, inputRef }: { label: string; words: string[]; onChange: (w: string[]) => void; pending: string; onPending: (s: string) => void; placeholder: string; disabled?: boolean; tone?: "bad"; autoFocus?: boolean; bubble?: ReactNode; inputRef?: React.Ref<HTMLInputElement> }) {
  const id = useId();
  const [dragged, setDragged] = useState<number | null>(null);
  const [slot, setSlot] = useState<number | null>(null);
  const add = (raw: string) => {
    const fresh = raw.split(",").map((w) => w.trim()).filter((w) => w && !words.includes(w));
    if (fresh.length) onChange([...words, ...fresh].slice(0, 12));
    onPending("");
  };
  return (
    <label htmlFor={id} className={clsx("relative flex min-w-0 flex-1 cursor-text flex-wrap items-center gap-1.5 rounded-[var(--radius)] bg-surface px-2.5 py-1.5 text-sm", tone === "bad" ? "min-h-10 border border-bad/25 focus-within:border-accent" : "min-h-11 border-2 border-accent focus-within:border-accent focus-within:shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_18%,transparent)]", disabled && "opacity-60")}
      onDragOver={(e) => {
        if (disabled || dragged === null) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const chips = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-chip-index]"));
        const index = chips.findIndex((chip) => {
          const rect = chip.getBoundingClientRect();
          return rect.top > e.clientY || (e.clientY >= rect.top && e.clientY <= rect.bottom && e.clientX < rect.left + rect.width / 2);
        });
        setSlot(index === -1 ? words.length : index);
      }}
      onDrop={(e) => { e.preventDefault(); if (dragged !== null && slot !== null) onChange(moveItem(words, dragged, slot)); setDragged(null); setSlot(null); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSlot(null); }}>
      <span className={clsx("shrink-0", tone === "bad" ? "text-[12px] font-semibold text-bad" : "text-[14px] font-bold text-ink")}>{label}</span>
      {words.map((w, index) => (
        <span key={w} data-chip-index={index} draggable={!disabled} title="끌어서 순서 바꾸기"
          onDragStart={(e) => { setDragged(index); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", w); }}
          onDragEnd={() => { setDragged(null); setSlot(null); }}
          className={clsx("relative inline-flex cursor-grab items-center gap-0.5 rounded-full py-0.5 pl-2.5 pr-1 text-[13px]", tone === "bad" ? "bg-bad-soft text-bad" : "bg-accent/12 text-ink", dragged === index && "opacity-40", dragged !== null && slot !== dragged && slot !== dragged + 1 && slot === index && "shadow-[-2px_0_0_var(--accent)]", dragged !== null && slot !== dragged && slot !== dragged + 1 && slot === words.length && index === words.length - 1 && "shadow-[2px_0_0_var(--accent)]")}>
          {w}
          <button type="button" disabled={disabled} onClick={() => onChange(words.filter((x) => x !== w))} aria-label={`${w} 빼기`} title="빼기" className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full hover:bg-paper-3"><X size={12} /></button>
        </span>
      ))}
      {bubble}
      <input
        id={id}
        ref={inputRef}
        value={pending}
        disabled={disabled}
        autoFocus={autoFocus}
        maxLength={40}
        aria-label={label}
        placeholder={words.length ? "" : placeholder}
        onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : onPending(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === "Enter" && pending.trim() && !e.nativeEvent.isComposing) { e.preventDefault(); add(pending); }
          else if (e.key === "Backspace" && !pending && words.length) onChange(words.slice(0, -1));
        }}
        onBlur={() => pending.trim() && add(pending)}
        className={clsx("min-w-[7rem] flex-1 bg-transparent py-0.5 outline-none placeholder:text-ink-3", tone === "bad" && "text-[13px]")}
      />
    </label>
  );
}

/** 자료 불러오기 › 🔎 뉴스 검색 — 키워드를 치면 바로 기사 목록, 고른 기사만 원문에서 본문을 가져와 추가한다. */
export function NewsSearch({ existing, onDone, storeKey, topic = "", focus = "", questions = "", ranked }: { existing: Material[]; onDone: OnDone; storeKey: string; topic?: string; focus?: string; questions?: string; ranked?: string[] }) {
  const viewer = useOptionalRoomCtx()?.viewer;
  const s = useNewsState(storeKey);
  const [busy, setBusy] = useState<string | null>(null);
  const [found, setFound] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelNote, setCancelNote] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => { if (!cancelNote) return; const t = window.setTimeout(() => setCancelNote(false), 3000); return () => window.clearTimeout(t); }, [cancelNote]);
  const lastClick = useRef<number | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [now, setNow] = useState(0);
  const [typing, setTyping] = useState({ terms: "", ex: "" }); // 아직 칩이 안 된, 치고 있는 글
  const [showRemoved, setShowRemoved] = useState(false);
  const [problemOpen, setProblemOpen] = useState(false);
  const searchId = useRef(0);
  const [synBusy, setSynBusy] = useState(false);
  const [showLow, setShowLow] = useState(false);
  // 요약에 마우스를 0.2초 올리면 검색 낱말이 든 문장을 형광펜으로(본문 창과 같은 칠)
  const [hov, setHov] = useState<number | null>(null);
  const hovT = useRef<number | undefined>(undefined);
  // 12/14 사장님 작은 말풍선 셋: 하나라도 포함 설명 · 1~3위 낱말 눌러 보기(한 번만) · 빈 검색 단어로 찾기
  const [anyTip, setAnyTip] = useState(true);
  const [emptyTip, setEmptyTip] = useState(false);
  const termsInput = useRef<HTMLInputElement>(null);
  const [rankTip, setRankTip] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => { try { setRankTip(!localStorage.getItem("newsRankTipSeen")); } catch { setRankTip(true); } }, 0); return () => window.clearTimeout(t); }, []);
  const closeRankTip = () => { setRankTip(false); try { localStorage.setItem("newsRankTipSeen", "1"); } catch { /* 이번 창에서만 닫힘 */ } };
  useEffect(() => { if (!emptyTip) return; const t = window.setTimeout(() => setEmptyTip(false), 4000); return () => window.clearTimeout(t); }, [emptyTip]);
  const [fullOf, setFullOf] = useState<Row | null>(null);
  const [fullResult, setFullResult] = useState<{ url: string; text: string; reason: string | null } | null>(null);
  const fullCache = useRef(new Map<string, { text: string; reason: string | null }>());
  const fullBody = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!fullOf) return;
    let active = true;
    const url = fullOf.url;
    const cached = fullCache.current.get(url);
    if (cached) setFullResult({ url, ...cached });
    else {
      setFullResult(null);
      api<{ text: string; reason: string | null }>(`/api/materials/news/article?${new URLSearchParams({ url })}`)
        .catch(() => ({ text: "", reason: "원본에 연결하지 못했어요" }))
        .then((result) => { fullCache.current.set(url, result); if (active) setFullResult({ url, ...result }); });
    }
    return () => { active = false; };
  }, [fullOf]);
  useEffect(() => {
    if (!fullOf) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopImmediatePropagation(); e.preventDefault(); setFullOf(null); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [fullOf]);
  useEffect(() => {
    if (!fullOf || fullResult?.url !== fullOf.url) return;
    const timer = window.setTimeout(() => fullBody.current?.querySelector("mark")?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }), 250);
    return () => window.clearTimeout(timer);
  }, [fullOf, fullResult]);
  const [scrollBatch, setScrollBatch] = useState<number | null>(null);
  const [openSnip, setOpenSnip] = useState<Set<number>>(new Set());
  const [history, setHistory] = useState<{ term: string; terms?: string[]; ex?: string[]; mode?: "all" | "any"; items?: NewsHit[]; removed?: Removed[]; time: number }[]>([]);
  const [undo, setUndo] = useState<typeof history | null>(null);
  const historyKey = viewer?.id ? `newsHistory:v2:${viewer.id}` : `newsHistory:${storeKey}`;
  useEffect(() => { const t = window.setTimeout(() => { try { setHistory(JSON.parse(localStorage.getItem(historyKey) || localStorage.getItem(`newsHistory:${storeKey}`) || "[]")); } catch { setHistory([]); } }, 0); return () => window.clearTimeout(t); }, [historyKey, storeKey]);
  function saveHistory(next: typeof history) {
    setHistory(next);
    try { localStorage.setItem(historyKey, JSON.stringify(next)); }
    catch {
      try { localStorage.setItem(historyKey, JSON.stringify(next.map(({ term, terms, ex, mode, time }) => ({ term, terms, ex, mode, time })))); }
      catch (error) { console.warn("검색 이력을 저장하지 못했습니다.", error); }
    }
  }
  function removeHistory(next: typeof history) { setUndo(history); saveHistory(next); window.setTimeout(() => setUndo(null), 5000); }

  useEffect(() => {
    doneCbs.set(storeKey, onDone);
  });
  // 새로고침으로 끊긴 가져오기는 남은 것부터 이어서
  useEffect(() => {
    if (read(storeKey).run) runAdd(storeKey);
  }, [storeKey]);
  // 창이 열린 동안 아래 알림(NewsRunDock)은 숨긴다
  useEffect(() => {
    openViews.set(storeKey, (openViews.get(storeKey) ?? 0) + 1);
    subs.get(storeKey)?.forEach((f) => f());
    return () => { openViews.set(storeKey, (openViews.get(storeKey) ?? 1) - 1); subs.get(storeKey)?.forEach((f) => f()); };
  }, [storeKey]);
  // 다시 열면 목록 스크롤도 그 자리로
  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = read(storeKey).scroll;
  }, [storeKey, !!s.items]); // eslint-disable-line react-hooks/exhaustive-deps
  // 남은 시간 글자를 1초마다 다시 그린다
  useEffect(() => {
    if (!s.run) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [s.run]);

  const items = s.items;
  const mode = s.mode;
  const picked = new Set(s.picked);
  const run = s.run;
  const selectable = items ? items.flatMap((it, i) => (it.dup ? [] : [i])) : [];
  const allOn = selectable.length > 0 && selectable.every((i) => picked.has(i));
  // 보여 줄 순서: 원래 낱말(조사 뗀)이 많이 든 기사가 위, 하나도 없으면 「관련 낮음」(접힘). 목록 자체(고른 번호)는 그대로 두고 보이는 순서만 바꾼다
  const synWords = s.expand !== false && s.syn ? Object.entries(s.syn).flatMap(([w, l]) => l.filter((x) => !(s.synOff ?? []).includes(`${w}:${x}`))) : [];
  const qWords = queryWords(s.terms).map((w) => w.replace(/"/g, ""));
  const boundaries = [0, ...(s.cuts ?? []).filter((cut) => cut > 0 && cut < (items?.length ?? 0)), items?.length ?? 0];
  const batches = boundaries.slice(0, -1).map((start, n) => {
    const batch = orderHits((items ?? []).slice(start, boundaries[n + 1]), qWords, synWords, s.sort ?? "rel");
    return { main: batch.main.map((i) => i + start), low: batch.low.map((i) => i + start), sc: batch.sc };
  });
  const view = { main: batches.flatMap((b) => b.main), low: batches.flatMap((b) => b.low), sc: batches.flatMap((b) => b.sc) };
  const batchStarts = new Map(batches.slice(1).flatMap((b, n) => {
    const first = b.main[0] ?? b.low[0];
    return first === undefined ? [] : [[first, { count: (items ?? []).slice(boundaries[n + 1], boundaries[n + 2]).filter((it) => !it.dup).length, last: n === batches.length - 2 }] as const];
  }));
  useLayoutEffect(() => {
    if (scrollBatch === null) return;
    const batch = batches[scrollBatch];
    const first = batch?.main[0] ?? batch?.low[0];
    if (first !== undefined) listRef.current?.querySelector(`[data-row="${first}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    setScrollBatch(null);
  });
  const order = [...view.main, ...view.low];

  /**
   * 비슷한 말로 더 찾기(뒤에서): 로컬 AI 가 낱말을 같은 뜻으로 바꿔 쓸 말을 주면(큰 모델 10초 → 작은 모델 3초),
   * 낱말 하나를 바꾼 검색어마다 1쪽씩 받아 원래 낱말이나 바꾼 말이 제목·요약에 실제로 든 기사만 목록 아래에 붙인다(앞 결과·고른 것 그대로).
   * 그사이 새로 검색했으면 버린다.
   */
  async function expandMore(id: number, terms: string[], words: string[], ex: string[]) {
    setSynBusy(true);
    try {
      const r = await api<{ syn: Record<string, string[]> | null; model: "big" | "small" | null; reason: "timeout" | "fail" | null; bigMissed: "missing" | "timeout" | "fail" | null }>("/api/materials/news/expand", { method: "POST", json: { phrase: terms.join(" ").slice(0, 120), words: words.slice(0, 6) } })
        .catch(() => ({ syn: null, model: null, reason: "fail" as const, bigMissed: null }));
      if (id !== searchId.current) return;
      const small = r.model === "small" ? ` · 작은 AI로 만든 말이에요(큰 AI가 ${r.bigMissed === "missing" ? "이 컴퓨터에 없어서" : r.bigMissed === "timeout" ? "10초 안에 못 만들어서" : "못 만들어서"})` : "";
      if (!r.syn) {
        write(storeKey, { syn: null, synNote: `비슷한 말 없이 찾았어요 — AI가 ${r.reason === "timeout" ? "제때 못 만들었어요(다음 검색부터 쓸 수 있어요)" : "바꿔 쓸 말을 못 찾았어요"}` });
        return;
      }
      const off = new Set(read(storeKey).synOff ?? []);
      const use = Object.fromEntries(Object.entries(r.syn).map(([w, l]) => [w, l.filter((x) => !off.has(`${w}:${x}`))]));
      write(storeKey, { syn: r.syn, synNote: `비슷한 말로 찾는 중…${small}` });
      const all = queryWords(terms);
      const cur = read(storeKey);
      const seen = new Set([...(cur.items ?? []).map((it) => it.url), ...cur.removed.map((x) => x.url)]);
      const found: NewsHit[] = [];
      for (const v of variantQueries(all, use)) {
        const got = await api<{ items: NewsHit[] }>(`/api/materials/news?${new URLSearchParams({ q: v.q, exclude: ex.join("\n"), page: "0" })}`).catch(() => ({ items: [] as NewsHit[] }));
        if (id !== searchId.current) return;
        found.push(...got.items.filter((h) => !seen.has(h.url) && hasAllWords(h, all.map((w) => w.replace(/"/g, ""))) && seen.add(h.url)));
      }
      write(storeKey, (c) => ({ items: [...(c.items ?? []), ...markDuplicates(found, existing)], cuts: found.length && c.items?.length ? [...(c.cuts ?? []), c.items.length] : c.cuts, synNote: (found.length ? `비슷한 말로 ${found.length}건 더 찾았어요(목록 아래)` : "비슷한 말로 더 찾은 기사는 없어요") + small }));
    } finally {
      if (id === searchId.current) setSynBusy(false);
    }
  }

  async function search(e?: React.FormEvent, selected?: string) {
    e?.preventDefault();
    // 치던 글도 칩으로 넣고 찾는다
    const more = (cur: string[], raw: string) => [...cur, ...raw.split(",").map((w) => w.trim()).filter((w) => w && !cur.includes(w))];
    const terms = selected ? [selected] : more(s.terms, typing.terms), ex = more(s.ex, typing.ex);
    if (!terms.length && !run) { setEmptyTip(true); termsInput.current?.focus(); return; }
    if (!terms.length || run || busy || controller.current) return;
    setEmptyTip(false);
    setTyping({ terms: "", ex: "" });
    write(storeKey, { terms, ex, q: terms.join(mode === "any" ? " | " : " ") });
    // 제외할 단어는 질의에 -단어 로 붙이지 않는다: 시험해 보니 Bing 뉴스 RSS 는 -단어 를 붙이면 결과가 2건으로 줄고 그마저 제외 단어가 든 기사였다.
    // 대신 검색 단어만으로 받아 와 서버가 제목·요약에서 거르고, 20건이 찰 때까지 다음 쪽을 더 받는다.
    const query = buildNewsQuery(terms, mode, []);
    // 결과는 원래 검색어로 바로 보여 주고, 비슷한 말(로컬 AI)은 뒤에서 만들어 오면 그 말로 찾은 기사를 목록 아래에 덧붙인다(expandMore)
    // 하나라도 포함: Bing 뉴스 RSS 는 OR·| 묶음을 제대로 못 받아(9낱말 → 0~1건, 12/11 실측) 낱말이 모두 든 질의를 먼저, 그다음 낱말 하나씩 따로 찾아 합친다. 순서는 orderHits 가 「든 낱말 수」로 다시 매긴다
    const ws = queryWords(terms);
    const queries = mode === "any" && ws.length > 1 ? [ws.join(" "), ...ws] : [query];
    const id = ++searchId.current;
    write(storeKey, { syn: null, synNote: null, queries });
    setBusy("기사 찾는 중");
    setFound(0);
    setError(null);
    setCancelNote(false);
    const request = new AbortController();
    controller.current = request;
    try {
      // 쪽(약 10건)마다 받아 진행률을 올린다. 20건이 차거나 더 없으면 멈춘다.
      const { hits: result, removed, next, partial } = await fetchPages(queries, ex, 0, new Set(), setFound, request.signal, mode === "all" && ws.length >= 2 ? (h) => hasAllWords(h, ws.map((w) => w.replace(/"/g, ""))) : undefined);
      request.signal.throwIfAborted();
      write(storeKey, { items: markDuplicates(result, existing), cuts: [], removed, picked: [], scroll: 0, next, partialOut: partial });
      const words = queryWords(terms).filter((w) => !w.startsWith('"'));
      if (s.expand !== false && mode === "all" && words.length) void expandMore(id, terms, words, ex);
      const term = terms.join(mode === "any" ? " | " : " ");
      saveHistory([{ term, terms, ex, mode, items: result, removed, time: Date.now() }, ...history.filter((h) => !(h.term.replace(/\s/g, "") === term.replace(/\s/g, "") && JSON.stringify(h.ex ?? []) === JSON.stringify(ex) && (h.mode ?? "all") === mode))].slice(0, 20));
      lastClick.current = null;
    } catch (err) {
      if ((err as Error).name === "AbortError") setCancelNote(true);
      else setError((err as Error).message);
    } finally {
      if (controller.current === request) controller.current = null;
      setBusy(null);
      setFound(null);
    }
  }

  /** 「다음 20건」: 같은 검색어로 다음 쪽부터 새 기사 20건을 받아 목록 아래에 붙인다(이미 받은 기사는 빼고, 고른 것은 그대로) */
  async function more() {
    if (!items || s.next === null || run || busy || controller.current) return;
    const queries = s.queries?.length ? s.queries : [buildNewsQuery(s.terms, mode, [])];
    setBusy("다음 기사 찾는 중");
    setFound(0);
    setError(null);
    setCancelNote(false);
    const request = new AbortController();
    controller.current = request;
    try {
      const seen = new Set([...items.map((it) => it.url), ...s.removed.map((r) => r.url)]);
      const words = queryWords(s.terms);
      const r = await fetchPages(queries, s.ex, s.next ?? 0, seen, setFound, request.signal, mode === "all" && words.length >= 2 ? (h) => hasAllWords(h, words.map((w) => w.replace(/"/g, ""))) : undefined);
      request.signal.throwIfAborted();
      const before = read(storeKey);
      if (r.hits.length && before.items?.length) {
        const batch = orderHits(r.hits, qWords, synWords, s.sort ?? "rel");
        if (!batch.main.length) setShowLow(true);
        setScrollBatch((before.cuts ?? []).length + 1);
      }
      write(storeKey, (cur) => ({ items: [...(cur.items ?? []), ...markDuplicates(r.hits, existing)], cuts: r.hits.length && cur.items?.length ? [...(cur.cuts ?? []), cur.items.length] : cur.cuts, removed: [...cur.removed, ...r.removed], next: r.hits.length ? r.next : null, partialOut: (cur.partialOut ?? 0) + r.partial }));
    } catch (err) {
      if ((err as Error).name === "AbortError") setCancelNote(true);
      else setError((err as Error).message);
    } finally {
      if (controller.current === request) controller.current = null;
      setBusy(null);
      setFound(null);
    }
  }

  function start() {
    const ids = s.picked.filter((i) => items?.[i] && !items[i].dup).sort((a, b) => a - b);
    if (!ids.length) return;
    setError(null);
    write(storeKey, { run: { ids, done: {}, started: Date.now(), stop: false } });
    runAdd(storeKey);
  }

  /** 체크 하나. ⇧ 를 누르고 누르면 앞에 누른 줄부터 여기까지 같은 상태로(이미 있음은 건너뜀). */
  function toggle(i: number, shift: boolean) {
    const on = !picked.has(i);
    const next = new Set(picked);
    // ⇧ 범위는 화면에 보이는 순서대로
    const a = order.indexOf(i), b = shift && lastClick.current !== null ? order.indexOf(lastClick.current) : -1;
    for (const k of b >= 0 ? order.slice(Math.min(a, b), Math.max(a, b) + 1) : [i]) {
      if (items![k].dup) continue;
      if (on) next.add(k);
      else next.delete(k);
    }
    lastClick.current = i;
    write(storeKey, { picked: [...next] });
  }

  const current = run ? run.ids.find((i) => !run.done[i]) : undefined;
  // 가져오는 줄이 목록 밖에 있으면 보이게 굴린다
  useEffect(() => {
    if (current !== undefined) listRef.current?.querySelector(`[data-row="${current}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [current]);

  const doneN = run ? run.ids.filter((i) => run.done[i]).length : 0;
  const elapsed = run && now > run.started ? (now - run.started) / 1000 : 0;
  const per = doneN ? elapsed / doneN : 1.2;
  const left = run ? Math.max(0, Math.round((run.ids.length - doneN) * per)) : 0;

  const addTerm = (word: string) => { setEmptyTip(false); if (!run && !s.terms.includes(word)) write(storeKey, { terms: [...s.terms, word].slice(0, 12) }); };

  return (
    <div className="relative space-y-4" data-testid="news-search">
      {focus.trim() ? <div data-testid="news-problem" className="rounded-xl border border-line bg-paper-2 px-3.5 py-2.5 text-sm">
        <button type="button" aria-expanded={problemOpen} onClick={() => setProblemOpen((open) => !open)} className="flex w-full cursor-pointer items-center gap-2 text-left">
          <span className="shrink-0 text-xs font-semibold text-ink-2">문제 상황</span>
          {!problemOpen ? <span className="min-w-0 flex-1 truncate">{focus}</span> : <span className="flex-1" />}
          <ChevronDown size={16} className={clsx("shrink-0 transition-transform duration-200", problemOpen && "rotate-180")} />
        </button>
        <Collapse open={problemOpen}><p className="mt-2 whitespace-pre-wrap">{focus}</p></Collapse>
      </div> : null}
      {ranked ? (   /* 12/14 사장님 「뉴스 기사 검색 모달에 1위~3위 질문을 띄워놔야지. 보고 좀 영감받아서 검색단어 쓰지」 */
        <div data-testid="news-my-questions" className="relative rounded-xl border border-line bg-paper-2 px-3.5 py-2.5 text-sm">
          <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-ink-2">
            내 질문 1~3위
            {ranked.some(Boolean) && rankTip ? <Bubble testid="news-rank-tip" at="inline" onClose={closeRankTip}>👆 낱말을 눌러 보세요 → 검색 단어에 들어가요</Bubble> : null}
          </div>
          {ranked.some(Boolean) ? (
            <ol className="space-y-1">
              {ranked.map((q, i) => q ? (
                <li key={i} className="flex gap-2 leading-relaxed">
                  <span className="shrink-0 font-semibold text-accent">{i + 1}위</span>
                  <span>{q.split(/\s+/).map((w, j) => {
                    const word = stemWord(w); // 12/17 사장님 「형태소 단위로」: 조사·어미 뗀 말머리만 넣는다
                    return <span key={j}>{word.length >= 2 ? <button type="button" disabled={!!run} title={`「${word}」만 검색 단어에 넣어요`} onClick={() => { addTerm(word); if (rankTip) closeRankTip(); }} className="cursor-pointer rounded hover:bg-accent/10 hover:text-accent disabled:cursor-default">{w.startsWith(word) ? <><b className="font-semibold">{word}</b><span className="text-ink-3">{w.slice(word.length)}</span></> : w}</button> : w}{" "}</span>;
                  })}</span>
                </li>
              ) : null)}
            </ol>
          ) : <p className="text-xs text-ink-3">계획하기에서 질문 순위를 정하면 여기에 보여요</p>}
        </div>
      ) : null}
      <form onSubmit={(e) => search(e)} className="flex flex-wrap gap-2">
        <Chips label="검색 단어" words={s.terms} onChange={(terms) => write(storeKey, { terms })} pending={typing.terms} onPending={(v) => setTyping((t) => ({ ...t, terms: v }))} placeholder="(예시) 필터버블 — Enter·쉼표로 여러 개" disabled={!!run} autoFocus inputRef={termsInput}
          bubble={emptyTip ? <Bubble testid="news-empty-tip" onClose={() => setEmptyTip(false)} className="left-2">✍️ 여기에 검색 단어를 채워 주세요</Bubble> : null} />
        {queryWords([...s.terms, typing.terms]).length > 1 ? (   /* 12/11 사장님 「모든 단어가 포함, 일부 단어포함 사라졌어?」 — 칩 하나에 띄어 쓴 「제약 회사의 책임」도 낱말이 여럿이면 보인다 */
          <span className="relative shrink-0">
          {mode === "any" && anyTip ? <Bubble testid="news-any-tip" at="above" onClose={() => setAnyTip(false)} className="right-0">앞에 쓴 낱말일수록 더 중요하게 봐요. 그 낱말이 들어간 기사를 먼저 보여 줘요.</Bubble> : null}
          <select value={mode} disabled={!!run} onChange={(e) => { setAnyTip(true); write(storeKey, { mode: e.target.value as State["mode"] }); }} aria-label="검색 단어 포함 방식" title="검색 단어가 여러 개일 때" className="select-pill h-10 shrink-0 cursor-pointer rounded-full bg-paper-2 pl-3 text-[13px] font-medium">
            <option value="all">모두 포함</option>
            <option value="any">하나라도 포함</option>
          </select>
          </span>
        ) : null}
        <Button type="submit" variant="primary" className="shrink-0 cursor-pointer whitespace-nowrap" disabled={!!busy || !!run}>
          <Search size={15} /> 찾기
        </Button>
        {cancelNote ? <span className="text-ink-3 text-[12px]" data-testid="news-cancel-note">취소했어요</span> : null}
        <div className="order-last flex basis-full">
          <Chips label="제외할 단어" tone="bad" words={s.ex} onChange={(ex) => write(storeKey, { ex })} pending={typing.ex} onPending={(v) => setTyping((t) => ({ ...t, ex: v }))} placeholder="이 말이 든 기사는 빼요 — Enter·쉼표로 여러 개" disabled={!!run} />
        </div>
        {/* 치는 중에도 미리 보인다: 칸을 떠날 때(칩이 될 때) 이 단추가 새로 생기면 「찾기」가 왼쪽으로 밀려 누른 게 빗나갔다(12/14 실측) */}
        {items || s.terms.length || typing.terms.trim() ? (
          <Button
            type="button"
            className="shrink-0 whitespace-nowrap"
            disabled={!!run}
            title="검색어·결과·고른 것을 모두 지우고 처음부터"
            onClick={() => {
              write(storeKey, RESET);
              setError(null);
            }}
          >
            <RotateCcw size={14} /> 새로 검색
          </Button>
        ) : null}
      </form>
      {mode === "all" ? (
        <div className="-mt-2 flex flex-wrap items-center gap-1.5 text-[12px]" data-testid="news-expand">
          <label className="flex cursor-pointer items-center gap-1.5 text-ink-2" title="로컬 AI가 낱말마다 비슷한 말(예: 제약 → 제약사)을 만들어 그 말로도 찾아요. 3초 안에 못 만들면 원래 낱말로만 찾아요">
            <input type="checkbox" role="switch" className="cursor-pointer" checked={s.expand !== false} disabled={!!run} onChange={(e) => write(storeKey, { expand: e.target.checked })} />
            비슷한 말도 찾기
          </label>
          {s.expand !== false && s.syn
            ? Object.entries(s.syn).flatMap(([w, list]) => list.filter((x) => !(s.synOff ?? []).includes(`${w}:${x}`)).map((x) => (
                <span key={`${w}:${x}`} title={`「${w}」 대신 「${x}」로도 찾아요`} className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-line py-0.5 pl-2 pr-0.5 text-ink-3">
                  {w} → {x}
                  <button type="button" disabled={!!run} onClick={() => write(storeKey, (c) => ({ synOff: [...(c.synOff ?? []), `${w}:${x}`] }))} aria-label={`${x} 빼기`} title="이 비슷한 말 빼기(다음 「찾기」부터)" className="flex h-4 w-4 cursor-pointer items-center justify-center rounded-full hover:bg-paper-3"><X size={10} /></button>
                </span>
              )))
            : null}
          {s.expand !== false && synBusy && !s.syn ? <span className="inline-flex items-center gap-1 text-ink-3"><Spinner /> 비슷한 말 만드는 중…</span> : null}
          {s.expand !== false && s.synNote ? <span className="text-ink-3" data-testid="news-expand-note">{s.synNote}</span> : null}
        </div>
      ) : null}
      <SearchSuggestions topic={topic} focus={focus} questions={questions} onPick={addTerm} />
      {history.length > 0 || undo ? <div data-testid="search-history" className="space-y-2 text-xs"><div className="flex items-center gap-3"><b>최근 검색</b>{undo ? <button type="button" className="cursor-pointer text-accent" onClick={() => { saveHistory(undo); setUndo(null); }}>되돌리기</button> : <button type="button" className="cursor-pointer text-ink-3" onClick={() => removeHistory([])}>전체 지우기</button>}</div><div className="flex flex-wrap gap-2">{history.map((h) => <span key={`${h.term}-${h.time}`} className="inline-flex items-center rounded-full border border-line"><button type="button" title={h.term} className="cursor-pointer px-2 py-1" onClick={() => { if (!h.items || Date.now() - h.time > 86400000) { search(undefined, h.term); return; } write(storeKey, { q: h.term, terms: h.terms ?? [h.term], ex: h.ex ?? [], mode: h.mode ?? "all", items: markDuplicates(h.items, existing), cuts: [], removed: h.removed ?? [], picked: [], scroll: 0, next: 0, syn: undefined, queries: undefined, synNote: null }); setError(null); }}>{h.term}{Array.isArray(h.items) ? <span data-testid="history-count" className={clsx("ml-1 tabular-nums", h.items.length ? "text-ink-3" : "text-ink-3/70")}>({h.items.length ? `${h.items.length}건` : "검색 결과 0건"})</span> : null}</button><button type="button" aria-label={`${h.term} 지우기`} className="cursor-pointer px-2" onClick={() => removeHistory(history.filter((x) => x !== h))}>✕</button></span>)}</div></div> : null}
      {!items ? (
        <Notice>
          엑셀 없이 바로 찾아요(한 번에 20건, 「다음 20건 더 보기」로 더 불러와요). 고른 기사만 언론사 원문 페이지에서 본문을 가져와 <b>수업 안에서 분석용으로만</b> 써요. 언론사가 막아 둔 곳(robots.txt)은 요약과 원문 링크만 들어가요. 글에 옮길 땐 출처를 밝혀요.
        </Notice>
      ) : null}

      {error ? <Notice tone="bad">{error}</Notice> : null}
      {items && !items.length ? <Notice tone="warn">찾은 기사가 없어요. 다른 낱말로 찾아봐요.{s.removed.length ? ` (제외 단어로 ${s.removed.length}건을 뺐어요)` : ""}</Notice> : null}
      {items && s.removed.length ? (
        <div className="rounded-lg bg-paper-2 px-3 py-2 text-[13px]" data-testid="news-removed">
          <button type="button" onClick={() => setShowRemoved((v) => !v)} aria-expanded={showRemoved} className="flex w-full cursor-pointer items-center gap-1.5 text-left text-ink-2 hover:text-ink">
            <span>
              받은 {items.length + s.removed.length}건 중 <b className="text-bad">제외 단어로 {s.removed.length}건</b> 뺌
            </span>
            <span className="ml-auto flex items-center gap-0.5 text-[12px]">뺀 기사 보기 <ChevronDown size={14} className={clsx("transition-transform duration-200", showRemoved && "rotate-180")} /></span>
          </button>
          <Collapse open={showRemoved}>
            <ul className="mt-1.5 max-h-40 space-y-1 overflow-auto text-ink-2">
              {s.removed.map((r) => (
                <li key={r.url} className="flex items-baseline gap-2">
                  <span className="shrink-0 rounded-full bg-bad-soft px-1.5 text-[11.5px] font-semibold text-bad">{r.hit}</span>
                  <a href={r.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:text-accent" title={r.title}>{r.title}</a>
                  <span className="shrink-0 text-[12px] text-ink-3">{r.source}</span>
                </li>
              ))}
            </ul>
          </Collapse>
        </div>
      ) : null}

      {items && items.length ? (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm text-ink-2">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                aria-label="전체 선택"
                checked={allOn}
                disabled={!!run || !selectable.length}
                onChange={() => write(storeKey, { picked: allOn ? [] : selectable })}
              />
              전체 선택/해제
            </label>
            <span className="flex items-center gap-1 text-[12px]" role="group" aria-label="정렬" data-testid="news-sort">
              {(["rel", "new"] as const).map((k, n) => (
                <span key={k} className="flex items-center gap-1">
                  {n ? <span className="text-ink-3">·</span> : null}
                  <button type="button" onClick={() => write(storeKey, { sort: k })} aria-pressed={(s.sort ?? "rel") === k} className={clsx("cursor-pointer", (s.sort ?? "rel") === k ? "font-semibold text-ink" : "text-ink-3 hover:text-ink")}>{k === "rel" ? "관련도 순" : "최신순"}</button>
                </span>
              ))}
            </span>
            <span data-testid="news-picked">
              {view.main.length + (showLow ? view.low.length : 0)}건 중 <b className="text-ink">{picked.size}건</b> 골랐어요
              {!showLow && view.low.length ? ` (관련 낮음 ${view.low.length}건 접힘)` : ""}
              {items.length - selectable.length ? ` · 이미 있음 ${items.length - selectable.length}건` : ""}
              <span className="ml-2 text-[12px] text-ink-3">⇧ 누르고 클릭하면 범위로 골라요</span>
            </span>
          </div>
          {(s.partialOut ?? 0) > 0 ? <p className="mb-2 text-[12px] text-ink-3">모든 낱말이 든 기사만 보여요 · 일부 낱말만 든 {s.partialOut}건은 뺐어요</p> : null}
          <ul
            ref={listRef}
            onScroll={(e) => write(storeKey, { scroll: e.currentTarget.scrollTop })}
            className="max-h-[max(9rem,calc(90dvh-21rem))] divide-y divide-line overflow-auto rounded-lg border border-line text-[13px]"
          >
            {(() => { const row = (i: number) => {
              const it = items[i];
              const d = run?.done[i];
              const inRun = run?.ids.includes(i);
              const m = view.sc[i] && hitMatch(view.sc[i], qWords, synWords);
              return (
                <li key={it.url} data-row={i} className={clsx("p-2.5", it.dup && "opacity-55", i === current && "bg-accent/6")}>
                  {batchStarts.has(i) ? <div data-testid="news-new-batch" className="mb-2 flex items-center gap-2 text-[12px] text-accent"><span className="h-px flex-1 bg-current opacity-30" />여기부터 새 {batchStarts.get(i)!.count}건{batchStarts.get(i)!.last && s.next === null ? <small>(더 없음)</small> : null}<span className="h-px flex-1 bg-current opacity-30" /></div> : null}
                  <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-1 cursor-pointer"
                    aria-label={`${it.title} 고르기`}
                    checked={picked.has(i)}
                    disabled={it.dup || !!run}
                    onChange={(e) => toggle(i, (e.nativeEvent as MouseEvent).shiftKey)}
                  />
                  <NewsThumb src={it.image} label={it.source} url={it.url} />
                  <div className="min-w-0 flex-1">
                    <button type="button" data-testid="news-title-open" onClick={() => setFullOf(it)} className="cursor-pointer text-left font-semibold text-ink hover:text-accent" title={it.title}>
                      {it.title}
                    </button>{" "}
                    {m && m.total ? (
                      <span data-testid="news-match" aria-label={`검색 낱말 ${m.total}개 중 ${m.n}개 포함`} className="mr-1.5 inline-flex flex-wrap items-center gap-1">
                        <span className="text-[11px] tabular-nums text-ink-3">{m.n}/{m.total}</span>
                        {([[m.title, "제목에 든 낱말"], [m.summary, "요약에만 든 낱말"], [m.syn, "비슷한 말"], [m.missing, "없는 낱말"]] as const).map(([words, label]) => words.map((word, index) => (
                          <span key={`${label}-${index}`} data-testid="news-match-word" title={label} className={clsx("inline-flex items-center rounded-full bg-accent/12 px-2 py-0.5 text-[12px] text-ink", label === "없는 낱말" && "opacity-45 line-through")}>{word}</span>
                        )))}
                      </span>
                    ) : null}
                    {it.dup ? <Badge tone="warn">이미 있음</Badge> : null}
                    {d ? (
                      d.error ? (
                        <Badge tone="bad">실패</Badge>
                      ) : d.skipped ? (
                        <Badge tone="warn">이미 있음</Badge>
                      ) : d.full ? (
                        <Badge tone="ok">
                          <Check size={12} /> 본문 {d.chars.toLocaleString()}자
                        </Badge>
                      ) : (
                        <span title={d.reason ?? undefined}>
                          <Badge tone="warn">요약만</Badge>
                        </span>
                      )
                    ) : i === current ? (
                      <span className="inline-flex items-center gap-1 text-[12px] text-accent">
                        <Spinner /> 가져오는 중
                      </span>
                    ) : inRun ? (
                      <span className="text-[12px] text-ink-3">대기</span>
                    ) : null}
                    <div className="flex items-center gap-3 text-ink-3">
                      <span>{[it.source, it.publishedAt].filter(Boolean).join(" · ")}</span>
                      <a href={it.url} target="_blank" rel="noreferrer" data-testid="news-open-original" onClick={(e) => e.stopPropagation()} className="inline-flex cursor-pointer items-center gap-0.5 text-[12px] text-accent">원본 사이트로 이동 <ExternalLink size={12} /></a>
                    </div>
                    {(() => {
                      // 12/14 사장님: 검색 낱말이 든 문장이 여럿이면 첫 문장 + 「외 N건」(누르면 나머지 문장이 펼쳐지고, 낱말은 똑같이 칠함)
                      const hit = hlSentences(it.summary, [...qWords, ...synWords]).filter((x) => x.some((g) => g.hl));
                      const paint = (segs: { text: string; word: boolean }[]) => segs.map((g, k) => (g.word ? <b key={k} className={HL_WORD}>{g.text}</b> : <span key={k}>{g.text}</span>));
                      if (hit.length) {
                        const open = openSnip.has(i);
                        const flip = () => setOpenSnip((o) => { const n = new Set(o); if (n.has(i)) n.delete(i); else n.add(i); return n; });
                        return (
                          <div data-testid="news-summary" onClick={() => setFullOf(it)} className="cursor-pointer text-ink-2 hover:bg-accent/5" title={it.summary}>
                            <p><mark className={HL_SENT}>{paint(hit[0])}</mark>
                              {hit.length > 1 ? <button type="button" data-testid="news-snip-more" aria-expanded={open} onClick={(e) => { e.stopPropagation(); flip(); }} className="ml-1 cursor-pointer whitespace-nowrap text-[12px] font-semibold text-accent underline decoration-dotted underline-offset-2 hover:decoration-solid">{open ? "접기" : `외 ${hit.length - 1}건`} <ChevronDown size={11} className={clsx("inline transition-transform duration-200", open && "rotate-180")} /></button> : null}
                            </p>
                            {hit.length > 1 ? <Collapse open={open}><div data-testid="news-snip-rest" className="mt-1 space-y-1 border-l-2 border-accent/30 pl-2">{hit.slice(1).map((segs, k) => <p key={k}><mark className={HL_SENT}>{paint(segs)}</mark></p>)}</div></Collapse> : null}
                          </div>
                        );
                      }
                      return (
                        <div
                          data-testid="news-summary"
                          className={clsx("cursor-pointer text-ink-2 hover:bg-accent/5", hov !== i && "line-clamp-2")}
                          title={it.summary}
                          onClick={() => setFullOf(it)}
                          onMouseEnter={() => { window.clearTimeout(hovT.current); hovT.current = window.setTimeout(() => setHov(i), 200); }}
                          onMouseLeave={() => { window.clearTimeout(hovT.current); setHov(null); }}
                        >
                          {hov === i
                            ? hlSegments(it.summary, [...qWords, ...synWords]).map((g, k) => (g.word ? <b key={k} className={HL_WORD}>{g.text}</b> : g.hl ? <mark key={k} className={HL_SENT}>{g.text}</mark> : g.text))
                            : it.summary}
                        </div>
                      );
                    })()}
                  </div>
                  </div>
                </li>
              );
            };
            return (
              <>
                {view.main.map(row)}
                {view.low.length ? (
                  <li className="bg-paper-2/60">
                    <button type="button" data-testid="news-low" onClick={() => setShowLow((v) => !v)} aria-expanded={showLow} title="검색 낱말이 제목·요약에 하나도 없는 기사(비슷한 말로만 걸린 것 포함)" className="flex w-full cursor-pointer items-center gap-1.5 px-2.5 py-2 text-left text-[12.5px] text-ink-3 hover:text-ink">
                      관련 낮음 {view.low.length}건 <ChevronDown size={14} className={clsx("transition-transform duration-200", showLow && "rotate-180")} />
                    </button>
                    <Collapse open={showLow}><ul className="divide-y divide-line border-t border-line opacity-80">{view.low.map(row)}</ul></Collapse>
                  </li>
                ) : null}
              </>
            ); })()}
          </ul>
          {/* 낮은 화면에서도 단추가 창 안에 보이게 아래에 붙인다(목록만 스크롤) */}
          <div className="sticky bottom-0 z-10 -mx-1 mt-3 rounded-b-lg border-t border-line bg-surface/95 px-3 pb-2.5 pt-2.5 backdrop-blur-md">
            {run ? (
              <div className="space-y-1.5" role="status" data-testid="news-progress">
                <div className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="min-w-0 truncate">
                    <b>
                      본문 가져오는 중 {Math.min(doneN + 1, run.ids.length)}/{run.ids.length}
                    </b>
                    {current !== undefined ? (
                      <span className="text-ink-2">
                        {" "}
                        — {items[current].source ? `${items[current].source} ` : ""}‘{items[current].title}’
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-ink-3">{run.stop ? "멈추는 중…" : `약 ${left}초 남음`}</span>
                  <Button className="shrink-0" disabled={run.stop} onClick={() => write(storeKey, (c) => (c.run ? { run: { ...c.run, stop: true } } : {}))}>
                    <Square size={13} /> 멈추기
                  </Button>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-line" aria-hidden>
                  <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${Math.round((doneN / run.ids.length) * 100)}%` }} />
                </div>
                <p className="text-[12px] text-ink-3">1초에 1건씩 가져와요. 창을 닫아도 계속 가져오고, 멈추면 지금까지 가져온 것만 들어가요.</p>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-end gap-2">
                {s.next !== null ? (
                  <Button className="mr-auto cursor-pointer" onClick={more} disabled={!!busy} title="같은 검색어로 다음 기사 20건을 목록 아래에 더 불러와요(고른 것은 그대로)" data-testid="news-more">
                    다음 20건 더 보기 <ChevronDown size={14} />
                  </Button>
                ) : (
                  <span className="mr-auto text-[12px] text-ink-3" data-testid="news-more-end">더 불러올 기사가 없어요</span>
                )}
                <Button variant="primary" onClick={start} disabled={!picked.size || !!busy}>
                  선택한 {picked.size}건 본문 가져와 추가
                </Button>
              </div>
            )}
          </div>
        </div>
      ) : null}

      <Modal open={!!fullOf} onClose={() => setFullOf(null)} title={fullOf?.title ?? ""} wide>
        {fullOf ? <div data-testid="news-full-modal" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink-3">
            <span>{[fullOf.source, fullOf.publishedAt].filter(Boolean).join(" · ")}</span>
            <a href={fullOf.url} target="_blank" rel="noreferrer" data-testid="news-full-original" className="inline-flex items-center gap-1 text-accent">원본 사이트로 이동 <ExternalLink size={14} /></a>
          </div>
          {fullResult?.url !== fullOf.url ? <div className="flex items-center gap-2 text-sm text-ink-3"><Spinner /> 원문에서 기사 전문을 가져오는 중…</div> : (() => {
            const sentences = hlSentences(fullResult.text || fullOf.summary, [...qWords, ...synWords]);
            return <>
              {!fullResult.text ? <Notice tone="warn">전문을 못 가져와 요약만 보여요 · {fullResult.reason}</Notice> : null}
              <p data-testid="news-full-count" className="text-sm text-ink-3">검색 낱말이 든 문장 {sentences.filter((sentence) => sentence.some((g) => g.hl)).length}개</p>
              <div ref={fullBody} data-testid="news-full-body" className="max-h-[60vh] overflow-y-auto whitespace-pre-wrap rounded-xl bg-surface-2 p-4 text-[15px] leading-relaxed">{sentences.map((sentence, i) => sentence.some((g) => g.hl) ? <mark key={i} data-testid="news-full-hl" className={HL_SENT}>{sentence.map((g, j) => g.word ? <b key={j} className={HL_WORD}>{g.text}</b> : g.text)}</mark> : sentence.map((g) => g.text).join(""))}</div>
            </>;
          })()}
        </div> : null}
      </Modal>

      {busy ? (
        <div className="absolute inset-0 z-20 grid place-items-center rounded-lg bg-paper/70 backdrop-blur-[1px]" role="status">
          <span className="w-72 space-y-2 rounded-2xl bg-paper px-4 py-3 text-sm font-medium shadow" data-testid="news-search-progress">
            <span className="flex items-center gap-2">
              <Spinner /> {busy}
              {found !== null ? (
                <span className="ml-auto tabular-nums text-ink-2">
                  {found}/{MAX_NEWS}건 ({Math.round((found / MAX_NEWS) * 100)}%)
                </span>
              ) : null}
            </span>
            {found !== null ? (
              <span className="block h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
                <span className="block h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.max(4, (found / MAX_NEWS) * 100)}%` }} />
              </span>
            ) : null}
            <Button type="button" className="cursor-pointer" aria-label="취소" onClick={() => controller.current?.abort()}>✕ 취소</Button>
          </span>
        </div>
      ) : null}
    </div>
  );
}
