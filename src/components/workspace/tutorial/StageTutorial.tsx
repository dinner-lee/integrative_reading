"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { EXAMPLE_ME } from "@/lib/example-data";
import { track } from "@/lib/client/logger";
import { api } from "@/lib/client/api";
import type { StageKey } from "@/lib/stages";
import { useRoomCtx } from "../context";
import { TUTORIALS, type Mood } from "./tutorials";
import { pencil, W as PW, H as PH } from "./pencil";

/** 모습마다 5장. 1→5→1 로 오가며(핑퐁) 끝없이 돈다. */
export const PINGPONG = [1, 2, 3, 4, 5, 4, 3, 2];
/** 3.5단계 글자 속도와 같은 규칙: 42ms 마다 2글자 × 배속 → 글자 하나에 21/배속 ms */
export const charMs = (rate: number) => 21 / rate;
/** 튜토리얼 대사는 반 설정(3.5단계 배속)과 상관없이 늘 0.25배속(글자 하나 84ms) — 12/17 사장님 「대사 파도타기 0.25속도」 */
export const TUT_RATE = 0.25;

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
    <img src={`/tutorial/dog/${mood}_${PINGPONG[f]}.png`} alt="" data-testid="tut-dog" data-mood={mood} draggable={false} className={`tut-dog h-[80px] w-[80px] select-none object-contain md:h-[120px] md:w-[120px] ${mood === "walk" ? "tut-flip" : ""}`} style={{ transform: "scaleX(var(--s))" }} />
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
 * ← → 로 넘기고, 「건너뛰기」는 끝까지 한 번 본 사람에게만 보인다. 「다음부터 보지 않기」는 처음 보는 사람은 마지막 대사에만, 본 적 있는 사람은 첫 대사부터 건너뛰기 위에.
 * 대사 하나는 교사가 정한 시간(features.slideMinSec = 「대사 하나 최소 유지 시간」, 기본 3초) 동안 보여 준 뒤에야 다음으로 넘어간다.
 * 교사 모드(「예시 보기」 창 = 교사의 「학생 화면으로 보기」, 시험 반 88888)에서는 시간 잠금과 건너뛰기 잠금이 풀린다.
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
  const rate = TUT_RATE;
  const relaxed = uid === EXAMPLE_ME.id || !!ctx.me?.classroom.sandbox; // 교사 모드
  const minSec = relaxed ? 0 : (ctx.me?.classroom.features?.slideMinSec ?? 3);
  const [open, setOpen] = useState(() => !read(keyOff(uid, stage)));
  const [i, setI] = useState(0);
  const [typing, setTyping] = useState(true);
  const [fast, setFast] = useState(false);
  const [off, setOff] = useState(() => read(keyOff(uid, stage)));
  const [seen, setSeen] = useState(() => relaxed || read(keySeen(uid, stage)));
  const [since, setSince] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const boxRef = useRef<HTMLDivElement>(null);

  const total = tut.lines.length;
  const line = tut.lines[Math.min(i, total - 1)];
  const last = i === total - 1;
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [open]);
  // 대사(말풍선) 하나마다 정해진 시간만큼 보여 준 뒤에야 다음으로 넘어간다(12/17 사장님 「매 대사마다 3초」)
  const wait = Math.max(0, Math.ceil((since + minSec * 1000 - Math.max(now, since)) / 1000));

  // 연구 기록(12/17 사장님 「강아지 대사 보는 학생 로그도 기록되지?」): 열기·대사마다 머문 시간·건너뛰기·끝까지 보기·다음부터 안 보기·잠금에 막힌 클릭
  const log = useCallback((type: string, payload: Record<string, unknown> = {}) => track(`tutorial.${type}`, { tutStage: stage, ...payload }, { stage }), [stage]);
  const lineLog = useCallback((via: string) => { const l = tut.lines[i]; log("line", { index: i, total, slide: l?.slide, ms: Date.now() - since, via }); }, [log, tut.lines, i, total, since]);
  const close = useCallback((via = "close") => { lineLog(via); log(via === "complete" ? "complete" : "skip", { index: i, total, via, dontShowAgain: off }); setOpen(false); write(keyOff(uid, stage), off); }, [uid, stage, off, lineLog, log, i, total]);
  const finish = useCallback(() => { write(keySeen(uid, stage), true); setSeen(true); close("complete"); }, [uid, stage, close]);
  const go = useCallback((n: number, via = "next") => {
    const t = Math.max(0, Math.min(total - 1, n));
    if (t !== i) lineLog(via);
    const d = Date.now(); setSince(d); setNow(d);
    setI(t); setTyping(true); setFast(false);
  }, [total, i, lineLog]);
  const advance = useCallback((via = "next") => {
    if (typing) { setFast(true); return; } // 글자가 나오는 중이면 먼저 다 보여 준다
    if (wait > 0) { log("wait_block", { index: i, wait }); return; }
    if (last) finish(); else go(i + 1, via);
  }, [typing, wait, last, finish, go, i, log]);
  // 발문 답(12/17 사장님 「경험 발문이면 활동하기처럼 입력창」): 학생 기록 tut:ask:단계:번호 에 칠 때마다 0.7초 모아 저장, 비워도 넘어갈 수 있다
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [ansState, setAnsState] = useState<"" | "saving" | "saved" | "error">("");
  const ansTimer = useRef(0);
  useEffect(() => {
    let alive = true;
    api<{ answers: Record<string, string> }>("/api/reflection").then((r) => {
      if (!alive) return;
      const pre = `tut:ask:${stage}:`;
      setAnswers(Object.fromEntries(Object.entries(r.answers ?? {}).filter(([k]) => k.startsWith(pre)).map(([k, v]) => [Number(k.slice(pre.length)), v])));
    }).catch(() => { /* 예시 화면 등: 저장 없이 칸만 */ });
    return () => { alive = false; window.clearTimeout(ansTimer.current); };
  }, [stage]);
  const answer = (idx: number, v: string) => {
    setAnswers((a) => ({ ...a, [idx]: v })); setAnsState("saving");
    window.clearTimeout(ansTimer.current);
    ansTimer.current = window.setTimeout(() => {
      api("/api/reflection", { method: "PUT", json: { answers: { [`tut:ask:${stage}:${idx}`]: v.slice(0, 2000) } } })
        .then(() => { setAnsState("saved"); log("answer", { index: idx, len: v.trim().length }); })
        .catch(() => setAnsState("error"));
    }, 700);
  };
  const opened = useRef(false);
  useEffect(() => { if (open) { log("open", { reopen: opened.current, relaxed }); opened.current = true; } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !t.closest("[data-tutbox]")) return;
      // 발문 답 칸에서 쓰는 중: 글자·화살표·Enter 는 칸이 받고, ⌘Enter = 다음, Esc = 칸에서 나오기
      if (t && t.tagName === "TEXTAREA" && t.closest("[data-tutbox]")) {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopImmediatePropagation(); advance("key_cmd_enter"); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); t.blur(); }
        return;
      }
      const own = ["Escape", "ArrowRight", "ArrowLeft", "Enter"].includes(e.key);
      if (own) { e.stopImmediatePropagation(); e.preventDefault(); } // 맨 위 창(튜토리얼)만 키를 받는다 — 아래 안내 창이 같이 닫히지 않게
      if (e.key === "Escape") { if (seen) close("skip_esc"); }
      else if (e.key === "ArrowRight") advance("key_right");
      else if (e.key === "ArrowLeft") go(i - 1, "key_left");
      else if (e.key === "Enter" && !(t && t.tagName === "BUTTON" && t.closest("[data-tutbox]"))) advance("key_enter"); // 아래 안내 창 단추에 포커스가 있어도 Enter 는 튜토리얼이 받는다
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [open, seen, close, advance, go, i]);
  useEffect(() => { if (open) boxRef.current?.querySelector<HTMLButtonElement>("[data-tut-next]")?.focus({ preventScroll: true }); }, [open, i]);
  const onDone = useCallback(() => setTyping(false), []);

  const reopen = (
    <button type="button" data-testid="tut-reopen" onClick={() => { setI(0); setTyping(true); setFast(false); setSince(Date.now()); setOpen(true); }} className="pressable fixed bottom-4 left-4 z-40 flex items-center gap-1 rounded-full border border-line bg-surface px-3 py-2 text-sm shadow-md print:hidden">🐶 튜토리얼 다시 보기</button>
  );
  if (!open) return createPortal(reopen, document.body);

  const [bx, by, bw, bh] = line.box;
  const offBox = <label className="flex cursor-pointer items-center gap-2 text-sm text-[#6b5d52]"><input type="checkbox" data-testid="tut-off" className="cursor-pointer" checked={off} onChange={(e) => { setOff(e.target.checked); log("dont_show_again", { on: e.target.checked }); }} /> 다음부터 보지 않기</label>;
  return createPortal(
    <div data-tutbox role="dialog" aria-modal="true" aria-label={`${tut.title} 튜토리얼`} ref={boxRef} className="tut-fade fixed inset-0 z-[2000] flex flex-col items-center p-3 print:hidden" style={{ background: "rgba(30,20,12,.5)", backdropFilter: "blur(2.5px)" }}>
      <style>{`
        .tut-ch{opacity:0;display:inline-block;animation:tutwave .6s ease-out forwards}
        @keyframes tutwave{0%{opacity:0;transform:translateY(.45em)}55%{opacity:1;transform:translateY(-.22em)}100%{opacity:1;transform:translateY(0)}}
        .tut-b{color:#C8643F;font-weight:800}
        .tut-hl{position:absolute;border-radius:4px;background:transparent;transition:left .35s ease,top .35s ease,width .35s ease,height .35s ease;pointer-events:none;box-shadow:0 0 0 9999px rgba(25,15,8,.09)}
        .tut-ul2{stroke-dasharray:1;stroke-dashoffset:1;animation:tutdraw .5s ease-out forwards,tutglow 1.4s ease-in-out .5s infinite}
        @keyframes tutglow{0%,100%{opacity:.95}50%{opacity:.45}}
        .tut-ul{stroke-dasharray:1;stroke-dashoffset:1}
        .tut-on .tut-ul{animation:tutdraw .45s ease-out forwards;animation-delay:var(--d)}
        @keyframes tutdraw{to{stroke-dashoffset:0}}
        .tut-grp{--walk:0px}
        @media (min-width:768px){.tut-grp{--walk:min(320px,40vw)}}
        .tut-go{animation:tutgo 8s ease-in-out infinite}
        @keyframes tutgo{0%{transform:translateX(0)}45%{transform:translateX(calc(-1 * var(--walk)))}55%{transform:translateX(calc(-1 * var(--walk)))}100%{transform:translateX(0)}}
        .tut-flip{animation:tutflip 8s step-end infinite}
        @keyframes tutflip{0%{transform:scaleX(1)}50%{transform:scaleX(-1)}100%{transform:scaleX(1)}}
        .tut-bub{container-type:inline-size}
        .tut-txt{font-size:clamp(17px,min(calc((100cqw - 76px) / 23.5),3dvh),40px);min-height:7em;line-height:1.65}
        .tut-fade{animation:tutfade .2s ease-out}
        @keyframes tutfade{from{opacity:0}to{opacity:1}}
        @media (prefers-reduced-motion:reduce){.tut-ch{animation:tutshow .01s forwards}.tut-go,.tut-flip,.tut-fade{animation:none}.tut-hl{animation-duration:3s}.tut-ul,.tut-on .tut-ul{animation:none;stroke-dashoffset:0}}
        @keyframes tutshow{to{opacity:1}}
      `}</style>
      {/* 슬라이드: 위쪽 가운데에 크게. 아래 강아지 길·말풍선이 차지하고 남은 자리를 다 쓴다(강아지·글이 슬라이드를 가리지 않게) */}
      <div className="relative min-h-0 w-full flex-1" style={{ containerType: "size" }}>
        <div className={`absolute left-1/2 top-0 aspect-video -translate-x-1/2 overflow-hidden rounded-xl border border-white/30 bg-white shadow-2xl ${typing ? "" : "tut-on"}`} style={{ width: "min(100cqw, 100cqh * 16 / 9, 1240px)" }} data-testid="tut-slidebox">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img key={line.slide} src={`/tutorial/slides/${line.slide}.jpg`} alt="수업 슬라이드" data-testid="tut-slide" className="tut-fade block h-full w-full object-contain" />
          {/* 강조 상자는 늘 pulse(바깥 슬라이드는 옅게 어둡게), 대사가 다 나오면 핵심 낱말에 빨간 색연필 표시(밑줄·동그라미·네모·별·물음표·세모)가 그려진다 */}
          <div data-testid="tut-box" className="tut-hl" style={{ left: `${bx}%`, top: `${by}%`, width: `${bw}%`, height: `${bh}%` }} />
          <svg key={`m${i}`} className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${PW} ${PH}`} aria-hidden data-testid="tut-marks">
            <defs>
              {/* 색연필 결: 선 가장자리를 살짝 흔들고 군데군데 비게 */}
              <filter id="tut-pencil" x="-5%" y="-5%" width="110%" height="110%">
                <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={3} result="n" />
                <feDisplacementMap in="SourceGraphic" in2="n" scale={2.6} result="d" />
                <feTurbulence type="fractalNoise" baseFrequency="1.6" numOctaves={1} seed={7} result="g" />
                <feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.6 1.45" result="ga" />
                <feComposite in="d" in2="ga" operator="in" />
              </filter>
            </defs>
            {/* 강조 문장: 줄마다 주황 색연필 밑줄이 그어지고 천천히 깜빡인다(예전 둥근 상자 대신 — 12/17) */}
            <g filter="url(#tut-pencil)">
              {line.under.flatMap(([ux, uy, uw, uh], k) => pencil([ux, uy, uw, uh + 0.8, "u", 0, 0, 0], i * 97 + k + 500).map((d, n) => (
                <path key={`u${k}-${n}`} className="tut-ul2" pathLength={1} d={d} fill="none" stroke="#D97757" strokeWidth={n % 3 === 0 ? 7 : 4} strokeLinecap="round" opacity={n % 3 === 0 ? 0.95 : 0.6} style={{ animationDelay: `${k * 0.12}s, ${0.5 + k * 0.12}s` }} />
              )))}
            </g>
            <g filter="url(#tut-pencil)">
              {line.marks.flatMap((m, k) => pencil(m, i * 31 + k + 1).map((d, n, all) => (
                <path key={`${k}-${n}`} className="tut-ul" pathLength={1} d={d} fill="none" stroke={n % 3 === 1 ? "#c92a2a" : "#e8383d"} strokeWidth={n % 3 === 0 ? 8.5 : n % 3 === 1 ? 6 : 4} strokeLinecap="round" strokeLinejoin="round" opacity={n % 3 === 0 ? 0.92 : 0.75}
                  style={{ ["--d" as string]: `${k * 0.45 + (n / all.length) * 0.35}s` }} />
              )))}
            </g>
          </svg>
        </div>
      </div>
      {/* 강아지 길: 말풍선 윗변 위. 강아지는 말풍선 오른쪽 위 모서리에 서 있고, 걸을 땐 이 윗변 위를 좌우로 오간다(슬라이드와는 이 길만큼 떨어져 있다) */}
      <div className="relative h-[80px] w-[min(980px,100%)] shrink-0 md:h-[120px]" data-testid="tut-lane" aria-hidden>
        <div className={`tut-grp absolute bottom-0 right-4 ${line.mood === "walk" ? "tut-go" : ""}`} data-testid="tut-group">
          <Dog key={line.mood} mood={line.mood} />
        </div>
      </div>
      {/* 말풍선(대사창): 배화 사회적 영향 튜토리얼과 같은 모양 — 흰 바탕·주황 테두리, 단추는 말풍선 안. 오른쪽 위 꼬리가 강아지를 가리킨다 */}
      <div className="tut-bub relative w-[min(980px,100%)] shrink-0">
        <svg className="pointer-events-none absolute -top-[20px] right-[100px] h-[22px] w-[34px] md:right-[140px]" viewBox="0 0 34 22" aria-hidden data-testid="tut-tail">
          <path d="M2,21 L22,1 L30,21" fill="#fff" stroke="#D97757" strokeWidth={2} strokeLinejoin="round" />
          <rect x={3.5} y={19.5} width={25} height={4} fill="#fff" />
        </svg>
        <div className="rounded-2xl border-2 bg-white pb-3 pl-10 pr-7 pt-3 text-[#2a2118] shadow-2xl max-md:pl-4 max-md:pr-3" style={{ borderColor: "#D97757" }} data-testid="tut-bubble">
          <p className="flex items-center gap-2 text-[15px] font-bold" style={{ color: "#C8643F" }}>🐶 엮이 · {tut.title} <span className="font-normal text-[#6b5d52]">{i + 1} / {total}</span>{relaxed ? <span className="rounded-full bg-[#fff4ee] px-2 text-[12px] font-semibold">교사 모드 · 잠금 해제</span> : null}</p>
          <div className="tut-txt my-2">
            <Wave key={`${stage}-${i}-${fast}`} text={line.text} rate={rate} skip={fast} onDone={onDone} />
            {line.ask ? (
              <div className="mt-2" data-testid="tut-ask">
                <textarea value={answers[i] ?? ""} onChange={(e) => answer(i, e.target.value)} rows={2} maxLength={2000} placeholder="✍️ 내 생각이나 경험을 짧게 써 봐요 (비워도 넘어갈 수 있어요 · ⌘Enter 다음)" aria-label="엮이의 질문에 답 쓰기"
                  className="w-full resize-y rounded-xl border-2 border-[#D97757]/50 bg-[#fffaf6] px-3 py-2 text-[16px] leading-relaxed text-[#2a2118] outline-none [field-sizing:content] focus:border-[#D97757]" />
                <p className="mt-0.5 text-right text-[12px] text-[#6b5d52]" role="status">{ansState === "saving" ? "저장 중…" : ansState === "saved" ? "✓ 저장됐어요" : ansState === "error" ? "저장하지 못했어요 — 다시 써 보세요" : ""}</p>
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {last && !seen ? offBox : null}
            <span className="flex-1" />
            {/* 한 번이라도 끝까지 본 단계(12/17 사장님): 첫 대사부터 건너뛰기 단추 바로 위에 「다음부터 보지 않기」 */}
            {seen ? (
              <span className="flex flex-col items-end gap-1.5">
                {offBox}
                <button type="button" onClick={() => close("skip_button")} data-testid="tut-skip" className="pressable cursor-pointer rounded-full border px-4 py-2 text-sm font-semibold" style={{ borderColor: "#D97757", color: "#C8643F", background: "#fff4ee" }}>이미 봤어요 · 건너뛰기 <kbd className="text-[11px] opacity-70">Esc</kbd></button>
              </span>
            ) : null}
            <button type="button" onClick={() => go(i - 1, "prev")} disabled={i === 0} data-testid="tut-prev" className="pressable rounded-full border border-[#d8cfc6] px-5 py-2 text-[15px] disabled:opacity-40">◀ 이전 <kbd className="text-[11px] opacity-60">←</kbd></button>
            <button type="button" data-tut-next data-testid="tut-next" onClick={() => advance("next")} disabled={!typing && wait > 0} className="pressable rounded-full px-5 py-2 text-[15px] font-bold text-white disabled:opacity-60" style={{ background: "#D97757" }}>{!typing && wait > 0 ? `조금만 더 봐요 (${wait})` : last ? "시작하기 ▶" : "다음 ▶"} <kbd className="text-[11px] opacity-80">→</kbd></button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
