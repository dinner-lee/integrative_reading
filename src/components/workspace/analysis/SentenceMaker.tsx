"use client";

import { LiveList, LiveObject } from "@liveblocks/client";
import { AnimatePresence, motion } from "motion/react";
import { nanoid } from "nanoid";
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { api } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import type { PairEvidence, PairRow } from "@/lib/pairs";
import { Button, Modal, Spinner, Textarea, clsx } from "../../ui";
import { useMutation, useStorage } from "../live";
import { GO_STAGE } from "../Missing";
import type { Material } from "../types";

/*
 * 낱말 지도 「✏ 문장 만들기」(시험용 반 88888 에서만): 이어진 낱말 2~4개를 고르면
 * ① 자료에서 그 낱말이 모두 든 실제 문장(AI 아님) ② 작은 로컬 모델이 만든 예시 문장 5개 이상 ③ 직접 쓰기 중 하나를 골라
 * 「주장–근거 짝 맞추기」 판의 새 줄 ① 주장으로 보낸다. 자료 문장을 고르면 그 문장은 근거 카드로도 붙는다.
 */
type Hit = { materialId: string; sentenceNumber: number; sentence: string };
export type PickWord = { id: string; text: string; kind: "phrase" | "predicate"; forms: string[]; hits: Hit[] };
type Choice = { kind: "data"; hit: Hit } | { kind: "ai"; text: string } | { kind: "own" };
type Ai = { state: "loading" } | { state: "ok"; sentences: string[]; model: string } | { state: "fail"; message: string };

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

/** 고른 낱말 칩 줄(지도 위) */
export function PickBar({ words, linked, onRemove, onClear, onOpen }: { words: PickWord[]; linked: boolean; onRemove: (id: string) => void; onClear: () => void; onOpen: () => void }) {
  return (
    <motion.div data-testid="sentence-pickbar" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }} className="absolute inset-x-2 top-11 z-10 rounded-[12px] bg-[#292933]/95 p-2.5 text-[12px] text-white shadow-lg">
      {words.length ? (
        <div className="flex flex-wrap items-center gap-1" title="구를 다시 누르면 빼요 · 4개까지">
          {words.map((w, i) => (
            <span key={w.id} className="flex items-center gap-0.5 rounded-full bg-[#D97757] py-0.5 pl-2 pr-0.5 font-semibold">
              <span className="tabular-nums opacity-80">{i + 1}</span> {w.text}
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
  const topic = useStorage((root) => (root.plan as unknown as { topic?: string } | undefined)?.topic ?? "");
  const data = sharedHits(words).slice(0, 3);
  const [ai, setAi] = useState<Ai>({ state: "loading" });
  const [pick, setPick] = useState<string>("");
  const [own, setOwn] = useState("");
  const req = JSON.stringify({ words: words.map((w) => ({ text: w.text, forms: w.forms.slice(0, 12), kind: w.kind })), topic: topic.slice(0, 200), question: question.slice(0, 300), evidence: data.slice(0, 2).map((h) => h.sentence.slice(0, 400)) });
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    api<{ ok: boolean; sentences?: string[]; model?: string; message?: string }>("/api/word-sentences", { method: "POST", json: JSON.parse(req), signal: controller.signal })
      .then((r) => setAi(r.ok && r.sentences?.length ? { state: "ok", sentences: r.sentences, model: r.model ?? "" } : { state: "fail", message: r.message || "AI 예시를 불러올 수 없어요 — 자료 문장이나 직접 쓰기를 골라 주세요" }))
      .catch(() => { if (!controller.signal.aborted) setAi({ state: "fail", message: "AI 예시를 불러올 수 없어요 — 자료 문장이나 직접 쓰기를 골라 주세요" }); });
    return () => controller.abort();
  }, [open, req]);
  const choices: Record<string, Choice> = {
    ...Object.fromEntries(data.map((h) => [`d:${key(h)}`, { kind: "data", hit: h } as Choice])),
    ...(ai.state === "ok" ? Object.fromEntries(ai.sentences.map((s, i) => [`a:${i}`, { kind: "ai", text: s } as Choice])) : {}),
    own: { kind: "own" },
  };
  const chosen = choices[pick];
  const text = !chosen ? "" : chosen.kind === "data" ? chosen.hit.sentence : chosen.kind === "ai" ? chosen.text : own.trim();

  const addRow = useMutation(({ storage }, row: PairRow) => {
    let list = storage.get("pairs");
    if (!list) { list = new LiveList<LiveObject<PairRow>>([]); storage.set("pairs", list); }
    list.push(new LiveObject<PairRow>(row));
  }, []);
  const start = () => {
    if (!chosen || !text) return;
    const id = nanoid(8);
    const ev: PairEvidence[] = chosen.kind === "data" ? [{ materialId: chosen.hit.materialId, sentenceNo: chosen.hit.sentenceNumber, basket: "use", sentence: chosen.hit.sentence }] : [];
    addRow({ id, claim: text.slice(0, 300), link: "", evidence: ev, words: words.map((w) => w.text), from: chosen.kind });
    track("wordsentence.pick", { words: words.map((w) => w.text), kind: chosen.kind, shownData: data.length, shownAi: ai.state === "ok" ? ai.sentences.length : 0, model: ai.state === "ok" ? ai.model : null, rowId: id }, { stage: "analyze" });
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

  const RADIO = "flex cursor-pointer items-start gap-2.5 rounded-[12px] border border-line px-3.5 py-2.5 transition-colors duration-200 hover:bg-paper-2 has-[:checked]:border-primary has-[:checked]:bg-accent-soft";
  return (
    <Modal open={open} onClose={onClose} title="낱말로 문장 만들기" wide>
      <div data-testid="sentence-chooser" className="space-y-4 text-[14px]">
        <p className="flex flex-wrap items-center gap-1 text-ink-2">
          고른 낱말 {words.map((w) => <span key={w.id} className="rounded-full bg-accent-soft px-2 py-0.5 text-[12.5px] font-semibold text-ink">{w.text}</span>)} 이 모두 든 문장 중 하나를 골라요. 고른 문장은 짝 판의 새 줄 「① 내 주장」으로 들어가요.
        </p>
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-semibold text-ink-2">① 자료에서 찾은 문장 <span className="font-normal text-ink-3">· 지도의 선이 바로 이 문장에서 나왔어요 (AI 아님)</span></legend>
          {data.length ? (
            <div className="space-y-1.5">
              {data.map((h) => (
                <label key={key(h)} className={RADIO} data-choice="data">
                  <input type="radio" name="sentence" value={`d:${key(h)}`} checked={pick === `d:${key(h)}`} onChange={() => setPick(`d:${key(h)}`)} className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#D97757]" />
                  <span className="min-w-0"><span className="block">{h.sentence}</span><span className="text-[12px] text-ink-3">📄 {byId.get(h.materialId)?.title ?? "자료"} · {h.sentenceNumber}번째 문장 · 고르면 근거 카드로도 붙어요</span></span>
                </label>
              ))}
            </div>
          ) : <p className="rounded-[12px] bg-paper-2 px-3.5 py-2.5 text-[13px] text-ink-3">이 낱말이 한 문장에 모두 나온 자료 문장은 없어요.</p>}
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-semibold text-ink-2">② AI 예시 문장 <span className="font-normal text-ink-3">· 그대로 쓰지 말고 골라서 내 말로 고쳐 써요</span></legend>
          <AnimatePresence mode="wait" initial={false}>
            {ai.state === "loading" ? (
              <motion.div key="l" data-testid="sentence-loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="flex flex-col items-center justify-center gap-2 rounded-[12px] bg-paper-2 py-8 text-ink-2" role="status">
                <Spinner /> ⏳ 문장 만드는 중… <span className="text-[12px] text-ink-3">이 컴퓨터의 작은 AI가 만들어요 (몇 초)</span>
              </motion.div>
            ) : ai.state === "fail" ? (
              <motion.p key="f" data-testid="sentence-ai-fail" role="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="rounded-[12px] bg-warn-soft px-3.5 py-2.5 text-[13px] text-ink">{ai.message}</motion.p>
            ) : (
              <motion.div key="ok" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className="space-y-1.5">
                {ai.sentences.map((s, i) => (
                  <label key={i} className={RADIO} data-choice="ai">
                    <input type="radio" name="sentence" value={`a:${i}`} checked={pick === `a:${i}`} onChange={() => setPick(`a:${i}`)} className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#D97757]" />
                    <span className="min-w-0 flex-1">{s} <span className="ml-1 inline-block whitespace-nowrap rounded-full border border-line px-2 py-0.5 align-middle text-[11px] text-ink-3" title={`이 컴퓨터의 작은 AI(${ai.model})가 만든 예시예요`}>예시 · AI가 만든 문장</span></span>
                  </label>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-semibold text-ink-2">③ 기타 — 직접 쓰기</legend>
          <label className={RADIO} data-choice="own">
            <input type="radio" name="sentence" value="own" checked={pick === "own"} onChange={() => setPick("own")} className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#D97757]" />
            <Textarea rows={2} value={own} maxLength={300} onFocus={() => setPick("own")} onChange={(e) => { setOwn(e.target.value); setPick("own"); }} placeholder="고른 낱말을 넣어 내 문장을 직접 써요" className="block min-h-[3.25rem] flex-1 [field-sizing:content]" />
          </label>
        </fieldset>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
          <Button variant="ghost" onClick={onClose}>닫기</Button>
          <Button variant="primary" data-testid="sentence-start" disabled={!text} onClick={start} title={!text ? "문장을 하나 골라요" : "짝 판에 새 줄을 만들고 이 문장을 ① 내 주장에 넣어요"}>이 문장으로 문단 시작</Button>
        </div>
      </div>
    </Modal>
  );
}
