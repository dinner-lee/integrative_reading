"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { EXAMPLE_ME } from "@/lib/example-data";
import type { StageKey } from "@/lib/stages";
import { useRoomCtx } from "../context";
import { TUTORIALS, type Mood } from "./tutorials";

/** 모습마다 5장. 1→5→1 로 오가며(핑퐁) 끝없이 돈다. */
export const PINGPONG = [1, 2, 3, 4, 5, 4, 3, 2];
/** 3.5단계 글자 속도와 같은 규칙: 42ms 마다 2글자 × 배속 → 글자 하나에 21/배속 ms */
export const charMs = (rate: number) => 21 / rate;

const keyOff = (uid: string, s: string) => `ws_tut_off_v1:${uid}:${s}`;
const keySeen = (uid: string, s: string) => `ws_tut_seen_v1:${uid}:${s}`;
const read = (k: string) => { try { return localStorage.getItem(k) === "1"; } catch { return false; } };
const write = (k: string, on: boolean) => { try { if (on) localStorage.setItem(k, "1"); else localStorage.removeItem(k); } catch { /* 저장이 막혀도 튜토리얼은 그대로 쓴다 */ } };

/** 「**굵게**」 표시와 줄바꿈을 글자 목록으로 바꾼다(한 글자씩 파도처럼 나오게). */
export function parseLines(text: string): { c: string; b: boolean }[][] {
  return text.split("\n").map((ln) => {
    const out: { c: string; b: boolean }[] = [];
    ln.split("**").forEach((seg, i) => { for (const c of Array.from(seg)) out.push({ c, b: i % 2 === 1 }); });
    return out;
  });
}

function Dog({ mood }: { mood: Mood }) {
  const [f, setF] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setF((x) => (x + 1) % PINGPONG.length), mood === "walk" ? 110 : 150);
    return () => clearInterval(t);
  }, [mood]);
  // 그림은 원본대로 왼쪽을 본다. 걷다 돌아올 때만 CSS 로 좌우 반전한다.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/tutorial/dog/${mood}_${PINGPONG[f]}.png`} alt="" data-testid="tut-dog" data-mood={mood} draggable={false} className={`tut-dog h-[120px] w-[120px] select-none object-contain md:h-[170px] md:w-[170px] ${mood === "walk" ? "tut-flip" : ""}`} style={{ marginBottom: "-2%", transform: "scaleX(var(--s))" }} />
  );
}

/** 글자가 파도처럼 차례로 나타난다(글자 번호 × 글자 간격만큼 늦게 시작). */
function Wave({ text, rate, skip, onDone }: { text: string; rate: number; skip: boolean; onDone: () => void }) {
  const ms = charMs(rate);
  const lines = useMemo(() => parseLines(text), [text]);
  const total = useMemo(() => lines.reduce((n, l) => n + l.length, 0), [lines]);
  useEffect(() => {
    if (skip) { onDone(); return; }
    const t = setTimeout(onDone, total * ms + 450);
    return () => clearTimeout(t);
  }, [total, ms, skip, onDone]);
  let k = 0;
  // 낱말은 한 덩어리로 묶어 줄 끝에서 낱말 중간이 잘리지 않게, 낱말 사이는 보통 띄어쓰기로 둔다
  const ch = (c: { c: string; b: boolean; i: number }, key: number) => {
    const i = c.i;
    return <span key={key} className={`${skip ? "" : "tut-ch"} ${c.b ? "tut-b" : ""}`} style={skip ? undefined : { animationDelay: `${i * ms}ms` }}>{c.c}</span>;
  };
  return (
    <div aria-label={text.replace(/\*\*/g, "")}>
      {lines.map((l, li) => {
        const words: { c: string; b: boolean; i: number }[][] = [[]];
        for (const c of l) { const i = k++; if (c.c === " ") words.push([]); else words[words.length - 1].push({ ...c, i }); }
        return (
          <div key={li} aria-hidden className={l.length ? "" : "h-[0.7em]"}>
            {words.map((w, wi) => <span key={wi}>{wi > 0 ? " " : null}<span className="whitespace-nowrap">{w.map((c, ci) => ch(c, ci))}</span></span>)}
          </div>
        );
      })}
    </div>
  );
}

const subscribeNone = () => () => {};

/**
 * 단계에 들어오면 슬라이드 그림과 함께 강아지 「엮이」가 슬라이드의 문장 요소를 하나씩 짚어 설명한다(배화 「사회적 영향」 첫 튜토리얼과 같은 큰 말풍선 모양).
 * ← → 로 넘기고, 「다음부터 보지 않기」는 마지막 대사에만 있고, 「건너뛰기」는 끝까지 한 번 본 사람에게만 보인다.
 * 한 장은 교사가 정한 시간(features.slideMinSec, 기본 5초) 동안 보여 준 뒤에야 다른 장으로 넘어간다.
 */
export function StageTutorial({ stage }: { stage: StageKey }) {
  const { viewer, canEdit } = useRoomCtx();
  const mounted = useSyncExternalStore(subscribeNone, () => true, () => false);
  if (!mounted || !TUTORIALS[stage] || !canEdit || viewer.role !== "student") return null;
  if (viewer.id === EXAMPLE_ME.id && !location.search.includes("tut=1")) return null; // 「예시 보기」 창에는 ?tut=1 로만
  return <TutorialBox key={`${viewer.id}:${stage}`} stage={stage} uid={viewer.id} />;
}

function TutorialBox({ stage, uid }: { stage: StageKey; uid: string }) {
  const tut = TUTORIALS[stage]!;
  const ctx = useRoomCtx();
  const rate = ctx.me?.classroom.features?.prepTwRate ?? 0.25;
  const minSec = ctx.me?.classroom.features?.slideMinSec ?? 5;
  const [open, setOpen] = useState(() => !read(keyOff(uid, stage)));
  const [i, setI] = useState(0);
  const [typing, setTyping] = useState(true);
  const [fast, setFast] = useState(false);
  const [off, setOff] = useState(() => read(keyOff(uid, stage)));
  const [seen, setSeen] = useState(() => read(keySeen(uid, stage)));
  const [since, setSince] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const boxRef = useRef<HTMLDivElement>(null);
  const slideRef = useRef<HTMLDivElement>(null);
  const bubRef = useRef<HTMLDivElement>(null);
  const grpRef = useRef<HTMLDivElement>(null);
  /** 강아지 자리: 말풍선 윗변 오른쪽. 강조 상자를 가리면 왼쪽 끝으로, 거기도 가리면 말풍선 안 오른쪽 위로 내려온다(글은 그만큼 비켜 씀) */
  const [side, setSide] = useState<"right" | "left" | "in">("right");

  const total = tut.lines.length;
  const line = tut.lines[Math.min(i, total - 1)];
  const next = tut.lines[i + 1];
  const last = i === total - 1;
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [open]);
  // 다른 장으로 넘어가려면(또는 마지막 장을 마치려면) 이 장을 정해진 시간만큼 보여 준 뒤여야 한다
  const leaving = last || next?.slide !== line.slide;
  const wait = leaving ? Math.max(0, Math.ceil((since + minSec * 1000 - Math.max(now, since)) / 1000)) : 0;

  const close = useCallback(() => { setOpen(false); write(keyOff(uid, stage), off); }, [uid, stage, off]);
  const finish = useCallback(() => { write(keySeen(uid, stage), true); setSeen(true); close(); }, [uid, stage, close]);
  const go = useCallback((n: number) => {
    const t = Math.max(0, Math.min(total - 1, n));
    if (tut.lines[t].slide !== tut.lines[i].slide) { const d = Date.now(); setSince(d); setNow(d); }
    setI(t); setTyping(true); setFast(false);
  }, [total, tut.lines, i]);
  const advance = useCallback(() => {
    if (typing) { setFast(true); return; } // 글자가 나오는 중이면 먼저 다 보여 준다
    if (wait > 0) return;
    if (last) finish(); else go(i + 1);
  }, [typing, wait, last, finish, go, i]);

  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !t.closest("[data-tutbox]")) return;
      const own = ["Escape", "ArrowRight", "ArrowLeft", "Enter"].includes(e.key);
      if (own) { e.stopImmediatePropagation(); e.preventDefault(); } // 맨 위 창(튜토리얼)만 키를 받는다 — 아래 안내 창이 같이 닫히지 않게
      if (e.key === "Escape") { if (seen) close(); }
      else if (e.key === "ArrowRight") advance();
      else if (e.key === "ArrowLeft") go(i - 1);
      else if (e.key === "Enter" && !(t && t.tagName === "BUTTON")) advance();
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [open, seen, close, advance, go, i]);
  useEffect(() => { if (open) boxRef.current?.querySelector<HTMLButtonElement>("[data-tut-next]")?.focus({ preventScroll: true }); }, [open, i]);
  const onDone = useCallback(() => setTyping(false), []);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const sl = slideRef.current?.getBoundingClientRect(), bu = bubRef.current?.getBoundingClientRect(), g = grpRef.current;
      if (!sl || !bu || !g) return;
      const [x, y, w, h] = tut.lines[Math.min(i, total - 1)].box;
      const b = { l: sl.left + (sl.width * x) / 100, t: sl.top + (sl.height * y) / 100, r: sl.left + (sl.width * (x + w)) / 100, b: sl.top + (sl.height * (y + h)) / 100 };
      const dw = g.offsetWidth * 0.8, dh = g.offsetHeight * 0.85; // 그림 둘레의 빈 곳은 빼고 잰다
      const hit = (l: number) => l < b.r && l + dw > b.l && bu.top - dh < b.b && bu.top > b.t;
      const rx = bu.right - 12 - g.offsetWidth * 0.9, lx = bu.left + 12 + g.offsetWidth * 0.1;
      setSide(!hit(rx) ? "right" : !hit(lx) ? "left" : "in");
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, i, tut.lines, total]);

  const reopen = (
    <button type="button" data-testid="tut-reopen" onClick={() => { setI(0); setTyping(true); setFast(false); setSince(Date.now()); setOpen(true); }} className="pressable fixed bottom-4 left-4 z-40 flex items-center gap-1 rounded-full border border-line bg-surface px-3 py-2 text-sm shadow-md print:hidden">🐶 튜토리얼 다시 보기</button>
  );
  if (!open) return createPortal(reopen, document.body);

  const [bx, by, bw, bh] = line.box;
  return createPortal(
    <div data-tutbox role="dialog" aria-modal="true" aria-label={`${tut.title} 튜토리얼`} ref={boxRef} className="tut-fade fixed inset-0 z-[80] flex flex-col items-center gap-3 p-3 print:hidden" style={{ background: "rgba(30,20,12,.5)", backdropFilter: "blur(2.5px)" }}>
      <style>{`
        .tut-ch{opacity:0;display:inline-block;animation:tutwave .55s ease-out forwards}
        @keyframes tutwave{0%{opacity:0;transform:translateY(7px)}55%{opacity:1;transform:translateY(-4px)}100%{opacity:1;transform:translateY(0)}}
        .tut-b{color:#C8643F;font-weight:800}
        .tut-hl{position:absolute;border:3px solid #D97757;border-radius:12px;background:transparent;transition:left .35s ease,top .35s ease,width .35s ease,height .35s ease;animation:tutpulse 1.1s ease-in-out infinite;pointer-events:none}
        @keyframes tutpulse{0%,100%{box-shadow:0 0 0 0 rgba(217,119,87,.55)}50%{box-shadow:0 0 0 8px rgba(217,119,87,0)}}
        .tut-grp{--walk:0px;--dir:-1;--s:1;transition:opacity .25s}
        .tut-grp[data-side=left]{--dir:1;--s:-1}
        .tut-grp[data-side=in]{--walk:0px}
        @media (min-width:768px){.tut-grp{--walk:min(34vw,420px)}}
        .tut-go{animation:tutgo 7s ease-in-out infinite}
        @keyframes tutgo{0%{transform:translateX(0)}45%{transform:translateX(calc(var(--dir) * var(--walk)))}55%{transform:translateX(calc(var(--dir) * var(--walk)))}100%{transform:translateX(0)}}
        .tut-flip{animation:tutflip 7s step-end infinite}
        @keyframes tutflip{0%{transform:scaleX(var(--s))}50%{transform:scaleX(calc(-1 * var(--s)))}100%{transform:scaleX(var(--s))}}
        .tut-txt{font-size:clamp(19px,2.4dvh,24px);min-height:8.75em}
        @media (max-width:767px){.tut-txt{font-size:16px;min-height:6em}}
        .tut-fade{animation:tutfade .2s ease-out}
        @keyframes tutfade{from{opacity:0}to{opacity:1}}
        @media (prefers-reduced-motion:reduce){.tut-ch,.tut-hl,.tut-go,.tut-flip,.tut-fade{animation:none;opacity:1}}
      `}</style>
      {/* 슬라이드: 위쪽 가운데에 크게. 말풍선이 차지하고 남은 자리를 다 쓴다(말풍선 글자가 커져도 겹치지 않게) */}
      <div className="relative min-h-0 w-full flex-1" style={{ containerType: "size" }}>
        <div ref={slideRef} className="absolute left-1/2 top-0 aspect-video -translate-x-1/2 overflow-hidden rounded-xl border border-white/30 bg-white shadow-2xl" style={{ width: "min(100cqw, 100cqh * 16 / 9, 1240px)" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img key={line.slide} src={`/tutorial/slides/${line.slide}.jpg`} alt="수업 슬라이드" data-testid="tut-slide" className="tut-fade block h-full w-full object-contain" />
          <div data-testid="tut-box" className="tut-hl" style={{ left: `${bx}%`, top: `${by}%`, width: `${bw}%`, height: `${bh}%` }} />
        </div>
      </div>
      {/* 말풍선(대사창): 배화 사회적 영향 튜토리얼과 같은 모양 — 흰 바탕·주황 테두리·큰 글자, 단추는 말풍선 안. 강아지는 오른쪽 아래 */}
      <div ref={bubRef} className="relative w-[min(980px,100%)] shrink-0">
        <div ref={grpRef} data-side={side} className={`tut-grp absolute ${side === "in" ? "top-2" : "bottom-full"} ${side === "left" ? "left-3" : "right-3"} ${line.mood === "walk" ? "tut-go" : ""}`} data-testid="tut-group">
          <Dog key={line.mood} mood={line.mood} />
        </div>
        <div className="rounded-2xl border-2 bg-white px-5 pb-3 pt-3 text-[#2a2118] shadow-2xl max-md:px-3" style={{ borderColor: "#D97757" }} data-testid="tut-bubble">
          <p className="flex items-center gap-2 text-[15px] font-bold" style={{ color: "#C8643F" }}>🐶 엮이 · {tut.title} <span className="font-normal text-[#6b5d52]">{i + 1} / {total}</span></p>
          <div className={`tut-txt my-2 leading-[1.75] ${side === "in" ? "pr-[130px] md:pr-[180px]" : ""}`}>
            <Wave key={`${stage}-${i}-${fast}`} text={line.text} rate={rate} skip={fast} onDone={onDone} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {last ? <label className="flex cursor-pointer items-center gap-2 text-sm text-[#6b5d52]"><input type="checkbox" data-testid="tut-off" checked={off} onChange={(e) => setOff(e.target.checked)} /> 다음부터 보지 않기</label> : null}
            <span className="flex-1" />
            {seen ? <button type="button" onClick={close} data-testid="tut-skip" className="pressable rounded-full border px-4 py-2 text-sm font-semibold" style={{ borderColor: "#D97757", color: "#C8643F", background: "#fff4ee" }}>이미 봤어요 · 건너뛰기 <kbd className="text-[11px] opacity-70">Esc</kbd></button> : null}
            <button type="button" onClick={() => go(i - 1)} disabled={i === 0} data-testid="tut-prev" className="pressable rounded-full border border-[#d8cfc6] px-5 py-2 text-[15px] disabled:opacity-40">◀ 이전 <kbd className="text-[11px] opacity-60">←</kbd></button>
            <button type="button" data-tut-next data-testid="tut-next" onClick={advance} disabled={!typing && wait > 0} className="pressable rounded-full px-5 py-2 text-[15px] font-bold text-white disabled:opacity-60" style={{ background: "#D97757" }}>{!typing && wait > 0 ? `조금만 더 봐요 (${wait})` : last ? "시작하기 ▶" : "다음 ▶"} <kbd className="text-[11px] opacity-80">→</kbd></button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
