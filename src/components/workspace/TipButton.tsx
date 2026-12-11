"use client";

import { useRef, useState, type ReactNode } from "react";
import type { Tip } from "@/lib/tips";
import { useFloatDrag } from "./useFloatDrag";

/**
 * 모든 Tip 글의 공통 모양: 옅은 노란 바탕 + 왼쪽 세로 막대 + 진한 갈색 굵은 글씨(바탕 대비 약 9:1).
 * 학생 글·화면의 다른 글자와 한눈에 구분되게 Tip 은 어디서나 이 모양만 쓴다(밝은·어두운 화면 모두 같은 색).
 */
export const TIP_TONE = "border-l-4 border-[#E0A100] bg-[#FFF7DB] font-medium text-[#4a3800]";
export function TipBox({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div data-tip-box role="status" className={`rounded-lg px-3 py-2 text-sm leading-relaxed ${TIP_TONE} ${className}`}><strong className="mr-1.5 font-extrabold">💡 Tip</strong>{children}</div>;
}

/**
 * 「💡 Tip」 단추 + 작은 말풍선(공용). 누를 때마다 다음 Tip. 말풍선은 머리줄을 끌어 옮길 수 있고 ✕ 는 오른쪽 위.
 * tip(turn) 은 정해진 실마리를 돌려준다(src/lib/tips.ts). passage 가 있으면 글감 대목(출처·원문 링크 포함)을 먼저 보여 준다. 질문·글을 대신 써 주지 않는다 — 머리 칩을 누르면 머리 글자만 onHead 로 넘긴다.
 * onHead 가 없으면(읽기 전용·예시 창) 칩은 보기만 한다.
 * 휴대폰 폭에서는 말풍선이 단추가 든 줄(부모에 relative 를 줄 것) 아래에 줄 너비로 깔려 입력칸을 가리지 않는다.
 * AI Tip 자리: 코치 API 가 켜지고 키가 있을 때 ai() 를 넘기면 같은 말풍선에 그 글을 쓴다(지금은 아무 데서도 넘기지 않는다. 학번·이름은 보내지 않을 것).
 */
export function TipButton({ tip, onHead, onWord, headLabel = "질문 머리", up = false, ai, className = "" }: { tip: (turn: number, rand: number) => Tip; onHead?: (head: string) => void; /** 있으면 낱말을 칩으로 보여 주고, 누르면 그 낱말만 넘긴다(문장은 만들지 않는다) */ onWord?: (word: string) => void; headLabel?: string; /** 말풍선을 단추 위쪽에 띄운다(위 공간이 모자라면 아래). 아래 입력칸·카드를 가리지 않게 */ up?: boolean; ai?: (turn: number) => Promise<Tip | null>; className?: string }) {
  // 누르는 순간 Tip 을 정해 담아 둔다(무작위 글감이 다시 그릴 때 바뀌지 않게)
  const [shown, setShown] = useState<{ turn: number; tip: Tip } | null>(null);
  const [attach, float] = useFloatDrag(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [above, setAbove] = useState(false);
  const press = () => {
    if (up) setAbove((btnRef.current?.getBoundingClientRect().top ?? 0) > 380); // 말풍선 높이(약 330) + 머리 띠
    const n = shown ? shown.turn + 1 : 0;
    setShown({ turn: n, tip: tip(n, Math.random()) }); // rand: 무작위 글감 고르기용(0~1)
    if (ai) ai(n).then((t) => { if (t) setShown((cur) => (cur?.turn === n ? { turn: n, tip: t } : cur)); }).catch(() => { /* 정해진 Tip 그대로 */ });
  };
  const t = shown?.tip ?? null;
  const bold = (text: string, words: string[] = []) => {
    const ws = words.filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    if (!ws.length) return text;
    return text.split(new RegExp(`(${ws.join("|")})`, "g")).map((part, i) => (i % 2 ? <strong key={i} className="font-extrabold">{part}</strong> : part));
  };
  return (
    <span className={`inline-flex shrink-0 sm:relative ${className}`} onPointerDown={(e) => e.stopPropagation()}>
      <button ref={btnRef} type="button" data-testid="tip-button" aria-expanded={!!shown} onClick={press} title="막막할 때 실마리를 봐요. 누를 때마다 다른 Tip" className="cursor-pointer whitespace-nowrap rounded-xl border border-line px-3 py-1.5 text-sm hover:bg-paper-2">💡 Tip</button>
      {t ? (
        <span ref={attach} onKeyDown={float.onKeyDown} role="status" data-testid="tip-bubble" className={`absolute right-0 z-30 ${above ? "bottom-full mb-2" : "top-full mt-2"} block w-[min(320px,calc(100vw-2rem))] max-sm:left-0 max-sm:w-auto rounded-xl text-left text-sm shadow-lg ${TIP_TONE}`} style={{ animation: "enter-fade 0.2s ease-out", ...(float.moved ? { position: "fixed", marginTop: 0, marginBottom: 0, bottom: "auto", ...float.style } : {}) }}>
          <span {...float.handle} title="끌어서 옮겨요" className={`flex touch-none select-none items-center gap-2 px-3.5 pb-1 pt-3 ${float.dragging ? "cursor-grabbing" : "cursor-grab"}`}>
            <strong data-testid="tip-title" className="min-w-0 flex-1 font-extrabold">💡 Tip · {t.title}</strong>
            <button type="button" aria-label="Tip 닫기" onClick={() => setShown(null)} className="cursor-pointer">✕</button>
          </span>
          <span className="block px-3.5 pb-3.5">
            {t.passage ? (
              <span data-testid="tip-passage" className="mb-2 block rounded-lg bg-white/75 px-3 py-2 font-normal text-[#2b2b2b]">
                <span className="block leading-relaxed">“{bold(t.passage.text, t.words)}”</span>
                <span className="mt-1 block text-xs text-[#5c5c5c]">{t.passage.title}{t.passage.meta ? ` · ${t.passage.meta}` : ""}{t.passage.url ? <> · <a href={t.passage.url} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2">원문 보기</a></> : null}</span>
              </span>
            ) : null}
            <span className="block leading-relaxed">{t.body}</span>
            {t.heads?.length ? (
              <span data-tip-group="heads" className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="w-full text-xs text-[#6b5200]">{headLabel}{onHead ? "(누르면 입력칸에 들어가요)" : ""}</span>
                {t.heads.map((h) => <button type="button" key={h} data-tip-head={h.trim()} disabled={!onHead} onClick={() => onHead?.(h)} className="cursor-pointer rounded-full border border-[#E0A100]/50 bg-white/80 px-2.5 py-1 text-xs font-bold text-[#4a3800] hover:bg-white disabled:cursor-default">{h.trim()}…</button>)}
              </span>
            ) : null}
            {t.words?.length && !t.passage && onWord ? (
              <span data-tip-group="words" className={`flex flex-wrap items-center gap-1.5 ${t.heads?.length ? "mt-3 border-t border-[#E0A100]/30 pt-3" : "mt-3"}`}>
                <span className="w-full text-xs text-[#6b5200]">자료에 많이 나온 낱말(누르면 입력칸에 들어가요)</span>
                {t.words.map((w) => <button type="button" key={w} data-tip-word={w} onClick={() => onWord(w)} className="cursor-pointer rounded-full border border-[#E0A100]/50 bg-white/80 px-2.5 py-1 text-xs font-bold text-[#4a3800] hover:bg-white">{w}</button>)}
              </span>
            ) : t.words?.length && !t.passage ? <span className="mt-2 block text-xs text-[#6b5200]">이 낱말로 시작해 볼까요?: <span className="font-extrabold text-[#4a3800]">{t.words.join(" · ")}</span></span> : null}
            <span className="mt-2 flex items-center justify-between text-xs text-[#6b5200]"><span>문장은 내가 직접 써요.</span><button type="button" onClick={press} className="cursor-pointer underline">{t.passage ? "다른 글감 🔀" : "다른 Tip ↻"}</button></span>
          </span>
        </span>
      ) : null}
    </span>
  );
}
