"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { StageKey } from "@/lib/stages";
import { EXAMPLE_ME } from "@/lib/example-data";
import { useRoomCtx } from "../context";
import { TUTORIALS, type Mood } from "./tutorials";

const FRAMES: Record<Mood, string[]> = {
  talk: ["talk1", "talk2"],
  walk: ["walk1", "walk2"],
  smile: ["smile"],
  cry: ["cry"],
  surprised: ["surprised"],
  think: ["think"],
};
/** 3.5단계 글자 속도와 같은 규칙: 42ms 마다 2글자 × 배속 → 글자 하나에 21/배속 ms */
export const charMs = (rate: number) => 21 / rate;

const keyOff = (uid: string, s: string) => `ws_tut_off_v1:${uid}:${s}`;
const keySeen = (uid: string, s: string) => `ws_tut_seen_v1:${uid}:${s}`;
const read = (k: string) => { try { return localStorage.getItem(k) === "1"; } catch { return false; } };
const write = (k: string, on: boolean) => { try { if (on) localStorage.setItem(k, "1"); else localStorage.removeItem(k); } catch { /* 저장이 막혀도 튜토리얼은 그대로 쓴다 */ } };

function Dog({ mood, typing }: { mood: Mood; typing: boolean }) {
  const frames = FRAMES[mood];
  const [f, setF] = useState(0);
  const run = mood === "walk" || typing; // 걸을 땐 늘, 말할 땐 글자가 나오는 동안 두 장을 번갈아
  useEffect(() => {
    if (frames.length < 2 || !run) return;
    const t = setInterval(() => setF((x) => (x + 1) % frames.length), 220);
    return () => clearInterval(t);
  }, [run, frames.length]);
  // 그림 8장은 모두 왼쪽(슬라이드 쪽)을 보게 뒤집어 두었다. 걷다 돌아올 때만 CSS 로 잠깐 오른쪽을 본다.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/tutorial/dog/${frames[f % frames.length]}.png`} alt="" data-testid="tut-dog" data-mood={mood} draggable={false} className={`tut-dog ${mood === "walk" ? "tut-flip" : ""} h-[110px] w-[110px] shrink-0 select-none object-contain md:h-[150px] md:w-[150px]`} style={{ marginBottom: "-3.5%" }} />
  );
}

/** 글자가 파도처럼 차례로 나타난다(CSS 애니메이션 지연 = 글자 번호 × 글자 간격). 다 나왔는지는 전체 시간으로 센다. */
function Wave({ text, rate, skip, onDone }: { text: string; rate: number; skip: boolean; onDone: () => void }) {
  const ms = charMs(rate);
  const chars = useMemo(() => Array.from(text), [text]);
  useEffect(() => {
    if (skip) { onDone(); return; }
    const t = setTimeout(onDone, chars.length * ms + 450);
    return () => clearTimeout(t);
  }, [chars.length, ms, skip, onDone]);
  return (
    <span aria-label={text}>
      {chars.map((c, i) => (
        <span key={i} aria-hidden className={skip ? undefined : "tut-ch"} style={skip ? undefined : { animationDelay: `${i * ms}ms` }}>{c}</span>
      ))}
    </span>
  );
}

/**
 * 단계에 처음 들어오면 슬라이드 그림 옆에서 강아지 「엮이」가 말풍선으로 설명한다.
 * ← → 로 넘기고 Esc 는 건너뛰기. 「다음부터 보지 않기」는 마지막 대사에만 있고, 한 번 끝까지 본 단계는 처음부터 「건너뛰기」가 도드라진다.
 * 입력(textarea·input)에 쓰는 중에는 키를 가로채지 않는다.
 */
export function StageTutorial({ stage }: { stage: StageKey }) {
  const { viewer, canEdit } = useRoomCtx();
  const mounted = useSyncExternalStore(subscribeNone, () => true, () => false); // 서버 그리기에는 아무것도 없다
  if (!mounted || !TUTORIALS[stage] || !canEdit || viewer.role !== "student") return null;
  if (viewer.id === EXAMPLE_ME.id && !location.search.includes("tut=1")) return null; // 「예시 보기」 창에는 띄우지 않는다(?tut=1 로만)
  return <TutorialBox key={`${viewer.id}:${stage}`} stage={stage} uid={viewer.id} />; // 단계가 바뀌면 처음부터
}
const subscribeNone = () => () => {};

function TutorialBox({ stage, uid }: { stage: StageKey; uid: string }) {
  const tut = TUTORIALS[stage]!;
  const [open, setOpen] = useState(() => !read(keyOff(uid, stage))); // 안 보기로 한 단계가 아니면 연다
  const [i, setI] = useState(0);
  const [typing, setTyping] = useState(true);
  const [fast, setFast] = useState(false);
  const [off, setOff] = useState(() => read(keyOff(uid, stage)));
  const [seen, setSeen] = useState(() => read(keySeen(uid, stage)));
  const rate = useRoomCtx().me?.classroom.features?.prepTwRate ?? 0.25;
  const boxRef = useRef<HTMLDivElement>(null);

  const total = tut.lines.length;
  const last = i === total - 1;
  const close = useCallback(() => {
    setOpen(false);
    write(keyOff(uid, stage), off);
  }, [uid, stage, off]);
  const finish = useCallback(() => { write(keySeen(uid, stage), true); setSeen(true); close(); }, [uid, stage, close]);
  const go = useCallback((n: number) => { setI(Math.max(0, Math.min(total - 1, n))); setTyping(true); setFast(false); }, [total]);
  const next = useCallback(() => {
    if (typing) { setFast(true); return; } // 글자가 나오는 중이면 먼저 다 보여 준다
    if (last) finish(); else go(i + 1);
  }, [typing, last, finish, go, i]);

  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !t.closest("[data-tutbox]")) return;
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); next(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); go(i - 1); }
      else if (e.key === "Enter" && !(t && t.tagName === "BUTTON")) { e.preventDefault(); next(); }
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [open, close, next, go, i]);
  useEffect(() => { if (open) boxRef.current?.querySelector<HTMLButtonElement>("[data-tut-next]")?.focus({ preventScroll: true }); }, [open, i]);

  const onDone = useCallback(() => setTyping(false), []);
  const line = tut.lines[Math.min(i, total - 1)];

  const reopen = (
    <button type="button" data-testid="tut-reopen" onClick={() => { setI(0); setTyping(true); setFast(false); setOpen(true); }} className="pressable fixed bottom-4 left-4 z-40 flex items-center gap-1 rounded-full border border-line bg-surface px-3 py-2 text-sm shadow-md print:hidden">🐶 튜토리얼 다시 보기</button>
  );
  if (!open) return createPortal(reopen, document.body);

  return createPortal(
    <div data-tutbox role="dialog" aria-modal="true" aria-label={`${tut.title} 튜토리얼`} ref={boxRef} className="tut-fade fixed inset-0 z-[80] overflow-y-auto bg-black/55 p-3 print:hidden">
      <style>{`
        .tut-ch{opacity:0;display:inline-block;animation:tutwave .55s ease-out forwards}
        @keyframes tutwave{0%{opacity:0;transform:translateY(7px)}55%{opacity:1;transform:translateY(-4px)}100%{opacity:1;transform:translateY(0)}}
        .tut-grp{--walk:0px}
        @media (min-width:768px){.tut-grp{--walk:min(28vw,340px)}}
        .tut-go{animation:tutgo 6s ease-in-out infinite}
        @keyframes tutgo{0%{transform:translateX(0)}45%{transform:translateX(calc(-1 * var(--walk)))}55%{transform:translateX(calc(-1 * var(--walk)))}100%{transform:translateX(0)}}
        .tut-flip{animation:tutflip 6s step-end infinite}
        @keyframes tutflip{0%{transform:scaleX(1)}50%{transform:scaleX(-1)}100%{transform:scaleX(1)}}
        .tut-fade{animation:tutfade .2s ease-out}
        @keyframes tutfade{from{opacity:0}to{opacity:1}}
        @media (prefers-reduced-motion:reduce){.tut-ch,.tut-go,.tut-flip,.tut-fade{animation:none;opacity:1}}
      `}</style>
      {/* 위쪽 여백은 강아지가 창 윗변에 서 있을 자리. 화면이 낮으면 이 덮개가 스크롤된다 */}
      <div className="relative mx-auto mt-[300px] w-[min(96vw,1240px)] rounded-2xl border border-line bg-surface p-3 shadow-2xl md:mt-[190px]">
        <div className={`tut-grp absolute right-4 bottom-full flex flex-col items-end gap-1 md:flex-row md:items-end md:gap-2 ${line.mood === "walk" ? "tut-go" : ""}`} data-testid="tut-group">
          <div className="relative mb-2 w-[min(88vw,560px)] rounded-2xl border border-line bg-surface p-3 text-[15px] leading-relaxed shadow-lg md:mb-8 md:w-[min(52vw,560px)]" data-testid="tut-bubble">
            <Wave key={`${stage}-${i}-${fast}`} text={line.text} rate={rate} skip={fast} onDone={onDone} />
            <span aria-hidden className="absolute -right-[7px] bottom-6 hidden h-3.5 w-3.5 rotate-45 border-r border-t border-line bg-surface md:block" />
          </div>
          <Dog key={line.mood} mood={line.mood} typing={typing} />
        </div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-sm font-semibold">🐶 엮이와 함께 · {tut.title} <span className="font-normal text-ink-3">{i + 1} / {total}</span></p>
          <button type="button" onClick={close} data-testid="tut-skip" className={`pressable rounded-full border px-3 py-1 text-sm ${seen ? "border-accent bg-accent/10 font-semibold text-accent" : "border-line text-ink-2"}`}>{seen ? "이미 봤어요 · 건너뛰기" : "건너뛰기"} <kbd className="text-[11px] text-ink-3">Esc</kbd></button>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={line.slide} src={`/tutorial/slides/${line.slide}.jpg`} alt="수업 슬라이드" data-testid="tut-slide" className="tut-fade mx-auto aspect-video w-full rounded-xl border border-line bg-surface-2 object-contain" />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          {last ? (
            <label className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" data-testid="tut-off" checked={off} onChange={(e) => setOff(e.target.checked)} /> 다음부터 보지 않기</label>
          ) : <span />}
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => go(i - 1)} disabled={i === 0} className="pressable rounded-full border border-line px-4 py-2 text-sm disabled:opacity-40">◀ 이전 <kbd className="text-[11px] text-ink-3">←</kbd></button>
            <button type="button" data-tut-next data-testid="tut-next" onClick={next} className="pressable rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white">{last ? "시작하기 ▶" : "다음 ▶"} <kbd className="text-[11px] opacity-80">→</kbd></button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
