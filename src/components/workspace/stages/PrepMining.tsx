"use client";

/* eslint-disable react-hooks/set-state-in-effect */

import { useEffect, useMemo, useState } from "react";
import { track } from "@/lib/client/logger";
import { buildSentences, docCounts, groupSentences } from "@/lib/prep-mining";
import { Button, Card, Input, clsx } from "../../ui";
import { useRoomCtx } from "../context";

type Saved = { mine: string; stage: number; names: Record<number, string>; done?: boolean };

/**
 * 3.5 분석 준비 활동: 「손으로 해 보는 텍스트 마이닝」 (배화 수업 사이트 theory.html 39차시 활동을 옮김).
 * 내 문장 1개 + 예시 9개를 낱말 세기 → 특징어(한 문장에만 나온 말) → 비슷한 문장 묶기 순서로 직접 눌러 본다.
 * 저장: 기존 활동 로그(track)에 남기고, 새로고침 대비로 이 브라우저에 초안을 둔다. 새 DB 칸은 쓰지 않는다.
 */
export function PrepMining() {
  const vid = useRoomCtx().viewer?.id ?? "anon";
  const key = `prep.mining.${vid}`;
  const [mine, setMine] = useState("");
  const [started, setStarted] = useState("");
  const [stage, setStage] = useState(1);
  const [names, setNames] = useState<Record<number, string>>({});
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    try {
      const s: Saved | null = JSON.parse(localStorage.getItem(key) ?? "null");
      if (s?.mine) { setMine(s.mine); setStarted(s.mine); setStage(s.stage || 1); setNames(s.names ?? {}); setDone(!!s.done); }
    } catch { /* 저장본이 없거나 깨짐 — 처음부터 */ }
  }, [key]);
  const save = (p: Partial<Saved>) => {
    try { localStorage.setItem(key, JSON.stringify({ mine: started, stage, names, done, ...p })); } catch (e) { setErr("이 기기에 임시 저장을 못 했어요(" + (e instanceof Error ? e.message : "오류") + ")."); }
  };

  const sens = useMemo(() => (started ? buildSentences(started) : []), [started]);
  const counts = useMemo(() => docCounts(sens), [sens]);
  const max = Math.max(1, ...counts.values());
  const groups = useMemo(() => (stage >= 4 && sens.length ? groupSentences(sens) : []), [stage, sens]);
  const myFeat = sens[0]?.words.filter((w) => (counts.get(w) ?? 0) <= 1) ?? [];

  const start = () => {
    if (mine.trim().split(/\s+/).length < 2) { setErr("두 낱말 이상으로 한 문장을 써 주세요."); return; }
    setErr(""); setStarted(mine.trim()); setStage(1); setNames({}); setDone(false);
    save({ mine: mine.trim(), stage: 1, names: {}, done: false });
  };
  const go = (k: number) => { if (k > stage) { setStage(k); save({ stage: k }); } };
  const finish = () => {
    const named = groups.map((g, i) => ({ ids: g, name: (names[i] ?? "").trim() })).filter((x) => x.name);
    if (!named.length) { setErr("묶음 하나 이상에 이름을 붙여 주세요."); return; }
    setErr(""); setDone(true); save({ done: true });
    track("prep.mining_done", { sentence: started, myFeatures: myFeat, groups: named.map((x) => ({ name: x.name, sentences: x.ids.map((i) => sens[i].text) })) }, { stage: "prep" });
  };

  const steps = ["1 내 주말 한 문장", "2 많이 나온 낱말", "3 특징어 찾기", "4 비슷한 문장 묶기"];
  const topWords = [...counts.entries()].filter(([, c]) => c === max).map(([w]) => w);
  const msg = !started ? "① 내 주말을 한 문장으로 써 봐요. 예시 문장 9개와 함께 분석합니다."
    : stage === 1 ? "① 문장이 들어갔어요. 이제 「2 많이 나온 낱말」을 눌러 낱말을 모아 봐요."
    : stage === 2 ? `② 가장 많이 나온 낱말은 「${topWords.join(", ")}」(${max}번) — 모두에게 흔한 말이라 글을 구별해 주진 못해요. 이제 「3 특징어 찾기」!`
    : stage === 3 ? `③ 한 문장에만 나온 낱말이 특징어예요. ${myFeat.length ? `내 문장의 특징어: ${myFeat.join(", ")}` : "내 문장에는 특징어가 없네요 — 다른 문장과 겹치는 말만 썼어요."} 이제 「4 비슷한 문장 묶기」!`
    : "④ 겹치는 낱말이 많은 문장끼리 묶였어요. 각 묶음에 이름을 붙여 보세요 — 컴퓨터는 이름까지는 못 붙여요. 그건 사람의 몫!";

  return (
    <Card className="space-y-3 p-4" data-testid="prep-mining">
      <div>
        <h2 className="text-lg font-bold tracking-tight">✋ 손으로 해 보는 텍스트 마이닝</h2>
        <p className="mt-1 text-sm text-ink-2">방금 슬라이드에서 본 일을 직접 해 봐요. 컴퓨터가 하는 일이 바로 이거예요.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {steps.map((s, i) => {
          const k = i + 1, enabled = k === 1 || (!!started && k <= stage + 1);
          return <button key={k} type="button" disabled={!enabled} onClick={() => (k === 1 ? undefined : go(k))} className={clsx("rounded-full border px-3 py-1 text-[13px] transition", stage === k && started ? "border-accent bg-accent/10 font-semibold text-accent" : "border-line text-ink-2", !enabled && "opacity-40")}>{s}</button>;
        })}
      </div>
      <p className="text-sm font-semibold text-ink" aria-live="polite">{msg}</p>
      <div className="flex gap-2">
        <Input value={mine} onChange={(e) => setMine(e.target.value)} placeholder="예) 주말에 친구와 노래방에 갔다" maxLength={60} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) start(); }} />
        <Button variant="primary" onClick={start} className="whitespace-nowrap">문장 넣기 ▶</Button>
      </div>
      {err ? <p className="text-sm text-red-600" role="alert">{err}</p> : null}

      {started && stage < 4 ? (
        <div className="grid gap-2 sm:grid-cols-2" data-testid="mining-board">
          {sens.map((s, i) => (
            <div key={i} className={clsx("rounded-lg border p-2 text-[13px] transition-all duration-200", s.mine ? "border-accent bg-accent/5" : "border-line")}>
              <div className="mb-1 text-[11px] text-ink-3">{s.mine ? "🙋 나" : `친구 ${i}`}</div>
              <div className="flex flex-wrap gap-1">
                {s.words.map((w, j) => {
                  const c = counts.get(w) ?? 0;
                  return <span key={j} className={clsx("rounded px-1.5 py-0.5 transition-colors duration-200", stage >= 3 && c <= 1 ? "bg-accent text-white" : stage >= 2 && c === max ? "bg-amber-200 text-ink" : stage >= 3 ? "bg-surface-2 text-ink-3" : "bg-surface-2")}>{w}</span>;
                })}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {started && stage >= 2 && stage < 4 ? (
        <div className="flex flex-wrap items-baseline gap-2 rounded-lg border border-line p-3" data-testid="mining-cloud">
          {[...counts.entries()].sort((a, b) => b[1] - a[1]).filter(([, c]) => stage < 3 || c > 1).map(([w, c]) => (
            <span key={w} style={{ fontSize: 12 + Math.round((c / max) * 20) }} className={c === max ? "font-bold text-amber-700" : "text-ink-2"}>{w}<sup className="ml-0.5 text-[10px] text-ink-3">×{c}</sup></span>
          ))}
        </div>
      ) : null}
      {started && stage === 3 ? (
        <div className="rounded-lg border border-accent/50 bg-accent/5 p-3" data-testid="mining-feat">
          <h3 className="mb-1 text-sm font-bold">✨ 특징어 — 한 문장에만 나온 낱말</h3>
          <div className="flex flex-wrap gap-1.5">{[...counts.entries()].filter(([, c]) => c <= 1).map(([w]) => <span key={w} className="rounded-full bg-accent px-2 py-0.5 text-[12px] text-white">{w}</span>)}</div>
        </div>
      ) : null}

      {stage >= 4 && started ? (
        <div className="grid gap-2 sm:grid-cols-2" data-testid="mining-groups">
          {groups.map((g, k) => (
            <div key={k} className="space-y-1.5 rounded-lg border border-line p-2">
              <Input value={names[k] ?? ""} onChange={(e) => { const n = { ...names, [k]: e.target.value }; setNames(n); save({ names: n }); }} placeholder={`묶음 ${k + 1} 이름 붙이기`} maxLength={30} />
              {g.map((i) => <div key={i} className={clsx("rounded border px-2 py-1 text-[12.5px]", sens[i].mine ? "border-accent bg-accent/5" : "border-line")}>{sens[i].mine ? "🙋 " : ""}{sens[i].text}</div>)}
            </div>
          ))}
        </div>
      ) : null}
      {stage >= 4 && started ? (
        <div className="flex items-center gap-3">
          <Button variant="primary" onClick={finish} data-testid="mining-done">다 했어요</Button>
          {done ? <span className="text-sm text-green-700">✅ 방금 한 일 — 낱말 세기 → 특징어 → 비슷한 글 묶기 — 이게 바로 텍스트 마이닝이에요! (저장됐어요)</span> : null}
        </div>
      ) : null}
    </Card>
  );
}
