"use client";

import { LiveList, LiveObject } from "@liveblocks/client";
import { AnimatePresence, motion } from "motion/react";
import { nanoid } from "nanoid";
import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { diffWords } from "@/lib/word-diff";
import { api } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import type { PairEvidence, PairRow } from "@/lib/pairs";
import { Button, Modal, Spinner, Textarea, clsx } from "../../ui";
import { useMutation, useStorage } from "../live";
import { GO_STAGE } from "../Missing";
import type { Material } from "../types";

/*
 * 낱말 지도 「✏ 문장 만들기」(시험용 반 88888 에서만): 이어진 낱말 2~4개를 고르면
 * ① 자료에서 그 낱말이 모두 든 실제 문장(AI 아님) ② AI(외부 → 로컬 순서)가 만든 예시 문장 5개 이상 ③ 직접 쓰기 중 하나를 골라
 * 「주장–근거 짝 맞추기」 판의 새 줄 ① 주장으로 보낸다. 자료 문장을 고르면 그 문장은 근거 카드로도 붙는다.
 */
type Hit = { materialId: string; sentenceNumber: number; sentence: string };
export type PickWord = { id: string; text: string; kind: "phrase" | "predicate"; forms: string[]; hits: Hit[] };
type Choice = { kind: "data"; hit: Hit } | { kind: "ai"; text: string } | { kind: "own" };
type Ai = { state: "loading" } | { state: "ok"; batches: string[][]; at: number; model: string } | { state: "fail"; message: string };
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
/** 이만큼(초) 넘게 걸리면 「계속 기다리기 / 그만」을 묻는다 */
const LONG_WAIT = 20;

/** 받침 있으면 「이」, 없으면 「가」(한글이 아니면 「이(가)」) */
const iGa = (w: string) => { const c = w.trim().charCodeAt(w.trim().length - 1) - 0xac00; return c < 0 || c > 11171 ? "이(가)" : c % 28 ? "이" : "가"; };
/** 만든 문장 수 작은 숫자(0 이면 안 보임) */
const Made = ({ n }: { n?: number }) => (n ? <sup data-testid="word-made" title={`이 낱말로 만든 문장 ${n}개`} className="ml-0.5 text-[10px] font-semibold tabular-nums opacity-80">{n}</sup> : null);

/** 고른 낱말 칩 줄(지도 위) */
export function PickBar({ words, linked, onRemove, onClear, onOpen }: { words: PickWord[]; linked: boolean; onRemove: (id: string) => void; onClear: () => void; onOpen: () => void }) {
  const made = usePairWordCounts();
  return (
    <motion.div data-testid="sentence-pickbar" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }} className="absolute inset-x-2 top-11 z-10 rounded-[12px] bg-[#292933]/95 p-2.5 text-[12px] text-white shadow-lg">
      {words.length ? (
        <div className="flex flex-wrap items-center gap-1" title="구를 다시 누르면 빼요 · 4개까지">
          {words.map((w, i) => (
            <span key={w.id} className="flex items-center gap-0.5 rounded-full bg-[#D97757] py-0.5 pl-2 pr-0.5 font-semibold">
              <span className="tabular-nums opacity-80">{i + 1}</span> {w.text}<Made n={made.get(w.text)} />
              <button type="button" onClick={() => onRemove(w.id)} aria-label={`${w.text} 빼기`} title="빼기" className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full hover:bg-black/20"><X size={11} /></button>
            </span>
          ))}
          {words.length >= 2 ? (
            <span data-testid="sentence-linked" className={clsx("rounded-full px-2 py-0.5", linked ? "bg-[#2f4a3a] text-[#9fe0b4]" : "bg-[#4a3a26] text-[#ffd166]")} title={linked ? "지도에서 선으로 이어진 낱말 = 자료의 같은 문장에 함께 나온 말이에요" : "지도에서 선으로 이어지지 않은 낱말이에요. 그래도 문장을 만들어 볼 수 있어요"}>
              {linked ? "🔗 이어진 낱말" : "서로 이어지지 않은 낱말이에요"}
            </span>
          ) : null}
          <span className="flex-1" />
          <button type="button" onClick={onClear} className="cursor-pointer rounded-full px-2 py-0.5 text-gray-300 hover:bg-[#454552] hover:text-white">모두 빼기</button>
          <button type="button" data-testid="sentence-open" disabled={words.length < 2} onClick={onOpen} title={words.length < 2 ? "낱말을 2개 이상 골라요" : "이 낱말이 모두 든 예시 문장 보기"} className="cursor-pointer rounded-full bg-[#D97757] px-3 py-1 font-semibold hover:bg-[#C8643F] disabled:cursor-default disabled:opacity-40">예시 문장 보기</button>
        </div>
      ) : <p className="text-gray-300">✏ 구를 눌러 문장에 넣을 낱말을 2~4개 골라 보세요</p>}
    </motion.div>
  );
}

/** 객관식 창: ① 자료 문장 ② AI 예시 ③ 직접 쓰기 → 고른 문장으로 짝 판 새 줄 */
export function SentenceChooser({ open, onClose, words, byId, question }: { open: boolean; onClose: () => void; words: PickWord[]; byId: Map<string, Material>; question: string }) {
  const made = usePairWordCounts();
  const topic = useStorage((root) => (root.plan as unknown as { topic?: string } | undefined)?.topic ?? "");
  const data = sharedHits(words).slice(0, 3);
  const [ai, setAi] = useState<Ai>({ state: "loading" });
  const [picks, setPicks] = useState<string[]>([]);
  const [own, setOwn] = useState("");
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
  const polishRef = useRef<HTMLDivElement>(null); // 다듬은 결과가 바닥 단추 줄에 가리지 않게 펼쳐지면 그 자리로
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    api<SentenceRes>("/api/word-sentences", { method: "POST", json: JSON.parse(req), signal: controller.signal })
      .then((r) => setAi(r.ok && r.sentences?.length ? { state: "ok", batches: [r.sentences], at: 0, model: r.model ?? "" } : { state: "fail", message: r.message || AI_FAIL }))
      .catch(() => { if (!controller.signal.aborted) setAi({ state: "fail", message: AI_FAIL }); });
    return () => controller.abort();
  }, [open, req]);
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
    api<{ ok: boolean; fixed?: string; same?: boolean; message?: string }>("/api/word-sentences", { method: "POST", json: { polish: from } })
      .then((r) => setPolish(r.ok && r.same ? { state: "same" } : r.ok && r.fixed ? { state: "ok", from, fixed: r.fixed } : { state: "fail", message: r.message || "AI 다듬기를 불러올 수 없어요 — 지금 문장 그대로 써도 돼요" }))
      .catch(() => setPolish({ state: "fail", message: "AI 다듬기를 불러올 수 없어요 — 지금 문장 그대로 써도 돼요" }));
  };
  const choices: Record<string, Choice> = {
    ...Object.fromEntries(data.map((h) => [`d:${key(h)}`, { kind: "data", hit: h } as Choice])),
    ...(ai.state === "ok" ? Object.fromEntries(shown.map((s, i) => [`a:${ai.at}:${i}`, { kind: "ai", text: s } as Choice])) : {}),
    own: { kind: "own" },
  };
  const choiceText = (c: Choice) => (c.kind === "data" ? c.hit.sentence : c.kind === "ai" ? c.text : own.trim());
  const picked = picks.map((id) => choices[id]).filter((c): c is Choice => !!c && !!choiceText(c));
  const text = picked.map(choiceText).join(" ").trim();

  const addRow = useMutation(({ storage }, row: PairRow) => {
    let list = storage.get("pairs");
    if (!list) { list = new LiveList<LiveObject<PairRow>>([]); storage.set("pairs", list); }
    list.push(new LiveObject<PairRow>(row));
  }, []);
  const start = () => {
    if (!picked.length || !text) return;
    const id = nanoid(8);
    const ev: PairEvidence[] = picked.flatMap((c) => c.kind === "data" ? [{ materialId: c.hit.materialId, sentenceNo: c.hit.sentenceNumber, basket: "use" as const, sentence: c.hit.sentence }] : []);
    const kinds = picked.map((c) => c.kind);
    const from: PairRow["from"] = kinds.length === 1 ? kinds[0] : kinds.includes("own") ? "own" : kinds.includes("ai") ? "ai" : "data";
    addRow({ id, claim: text.slice(0, 300), link: "", evidence: ev, words: words.map((w) => w.text), from });
    track("wordsentence.pick", { words: words.map((w) => w.text), kind: from, count: picked.length, shownData: data.length, shownAi: shown.length, batches: ai.state === "ok" ? ai.batches.length : 0, model: ai.state === "ok" ? ai.model : null, rowId: id }, { stage: "analyze" });
    onClose();
    // 조직하기 → 짝 판 탭으로. 새 줄 ① 주장 칸에 커서(고쳐 쓰게, 글 끝으로)
    window.dispatchEvent(new CustomEvent(GO_STAGE, { detail: "organize" }));
    let n = 0;
    const tick = () => {
      window.dispatchEvent(new CustomEvent("organize:tab", { detail: "pair" }));
      const el = document.getElementById(`claim-${id}`) as HTMLTextAreaElement | null;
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

  const PICK = "flex cursor-pointer items-start gap-2.5 rounded-[12px] border px-3.5 py-2.5 transition-colors duration-200 hover:bg-paper-2";
  const pickedCls = "border-[#D97757] bg-accent-soft shadow-[0_0_0_1px_#D97757]";
  const idleCls = "border-line";
  return (
    <Modal open={open} onClose={onClose} title="낱말로 문장 만들기" wide>
      <div data-testid="sentence-chooser" className="space-y-4 text-[14px]">
        <p className="flex flex-wrap items-center gap-1 text-ink-2">
          고른 낱말 {words.map((w) => <span key={w.id} className="rounded-full bg-accent-soft px-2 py-0.5 text-[12.5px] font-semibold text-ink">{w.text}<Made n={made.get(w.text)} /></span>)}<span className="-ml-1">{iGa(words[words.length - 1]?.text ?? "")}</span> 모두 든 문장 중 하나를 골라요. 고른 문장은 짝 판의 새 줄 「① 내 주장」으로 들어가요.
        </p>
        <fieldset>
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
          ) : <p className="rounded-[12px] bg-paper-2 px-3.5 py-2.5 text-[13px] text-ink-3">이 낱말이 한 문장에 모두 나온 자료 문장은 없어요.</p>}
        </fieldset>
        <fieldset>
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
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-semibold text-ink-2">③ 기타 — 직접 쓰기</legend>
          <label className={clsx(PICK, picks.includes("own") ? pickedCls : idleCls)} data-choice="own" data-selected={picks.includes("own") || undefined}>
            <input type="checkbox" checked={picks.includes("own")} onChange={() => togglePick("own")} className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#D97757]" />
            <Textarea rows={2} value={own} maxLength={300} onFocus={() => setPicks((ps) => (ps.includes("own") ? ps : [...ps, "own"]))} onChange={(e) => { setOwn(e.target.value); setPicks((ps) => (ps.includes("own") ? ps : [...ps, "own"])); if (polish.state !== "loading") setPolish({ state: "idle" }); }} placeholder="고른 낱말을 넣어 내 문장을 직접 써요" className="block min-h-[3.25rem] flex-1 [field-sizing:content]" />
          </label>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-[2.375rem]">
            <Button variant="ghost" data-testid="polish-run" disabled={own.trim().length < 2 || polish.state === "loading"} onClick={runPolish} title={own.trim().length < 2 ? "먼저 문장을 써요" : "뜻·낱말·말투는 그대로 두고 맞춤법·띄어쓰기·어색한 조사만 조금 고쳐요"}>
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
        {/* 목록이 길어 스크롤해도 늘 보이게: 창 오른쪽 아래에 붙여 둔다 */}
        <div data-testid="sentence-footer" className="sticky -bottom-5 z-10 -mx-5 -mb-5 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface/95 px-5 pb-5 pt-3 backdrop-blur">
          <Button variant="ghost" onClick={onClose}>닫기</Button>
          <Button variant="primary" data-testid="sentence-start" disabled={!text} onClick={start} title={!text ? "문장을 하나 이상 골라요" : picked.length > 1 ? `고른 ${picked.length}개 문장을 이어 붙여 짝 판 ① 내 주장에 넣어요` : "짝 판에 새 줄을 만들고 이 문장을 ① 내 주장에 넣어요"}>글에 넣기{picked.length > 1 ? ` (${picked.length})` : ""}</Button>
        </div>
      </div>
    </Modal>
  );
}
