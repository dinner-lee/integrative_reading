"use client";

import type { Editor } from "@tiptap/react";
import { useState } from "react";
import { api } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import { useRoomCtx } from "../context";
import { mergeClusters, mergeDecisions, useSource } from "../Space";
import { MatchDisplay, useMatchSettings, type MatchResult } from "../MatchDisplay";
import type { Material } from "../types";

const MIN_MATCH_SCORE = 0.1;

type Result = MatchResult;

export function WriteCheck({ editor, materials, owner }: { editor: Editor | null; materials: Material[]; owner: { id: string; name: string } | null }) {
  const ctx = useRoomCtx();
  const { mode, view } = useMatchSettings();
  const gen = useSource("generate", owner);
  const decisions = mergeDecisions(gen.parts, materials);
  const clusters = mergeClusters(gen.parts);
  const selected = materials.filter((m) => decisions?.[m.id]?.status === "selected");
  const [state, setState] = useState<{ results?: Result[]; text?: string; error?: string; loading?: boolean }>({});
  async function check() {
    if (!editor) return;
    const { from, to, empty } = editor.state.selection;
    const text = editor.state.doc.textBetween(from, to, "\n").trim();
    if (empty || !text) { setState({ error: "글에서 문장이나 문단을 선택해 주세요." }); return; }
    setState({ loading: true });
    try {
      const questions = text.split(/(?<=[.!?。！？])\s+|\n+/u).map((s) => s.trim()).filter(Boolean).slice(0, 100);
      const result = await api<{ results: Result[] }>("/api/match", { method: "POST", json: { questions, materialIds: selected.map((m) => m.id), personal: ctx.space.kind === "personal", mode } });
      setState({ results: result.results, text: questions.join("\n") });
      track("check.run", { sentenceCount: questions.length, materialCount: selected.length }, { stage: "write" });
    } catch { setState({ error: "분석 서버에 연결할 수 없어요. 나중에 다시 확인해 주세요." }); }
  }
  const used = new Set(state.results?.flatMap((r) => r.top.filter((h) => h.score >= MIN_MATCH_SCORE).map((h) => h.materialId)) ?? []);
  return <div className="mx-6 mt-3 rounded-xl border border-line p-3 text-sm sm:mx-10">
    <button type="button" className="rounded border border-line px-3 py-1" onMouseDown={(e) => e.preventDefault()} onClick={check} disabled={!gen.ready || state.loading}>근거 점검</button>
    <p className="mt-1 text-xs text-ink-3">글에서 문장이나 문단을 선택해 점검해요. 자료와의 가까움은 참고이며 판단은 내가 해요.</p>
    {state.error ? <p>{state.error}</p> : null}
    {state.results?.map((r, i) => {
      const hits = r.top.filter((h) => h.score >= MIN_MATCH_SCORE).slice(0, state.results!.length > 1 ? 2 : 3);
      return <details key={i} className="mt-3" open><summary className="cursor-pointer font-semibold">{state.text?.split("\n")[i]}</summary>{hits.length === 0 ? <p>이 문장의 근거가 자료에서 안 보여요. 근거를 찾거나 내 생각이라고 표시해 볼까요?</p> : <ul>{hits.map((h, j) => <li key={j}>{materials.find((m) => m.id === h.materialId)?.title ?? "자료"} · {h.sentenceNumber}번 문장 · {h.score < 0.35 ? "보통" : "높음"}<MatchDisplay hit={h} view={view} /></li>)}</ul>}</details>;
    })}
    {state.results ? <p className="mt-3">아직 안 쓴 묶음: {clusters.filter((c) => c.materialIds.some((id) => selected.some((m) => m.id === id)) && !c.materialIds.some((id) => used.has(id))).map((c) => c.name || "이름 없는 묶음").join(", ") || "없음"}. 아직 안 쓴 자료: {selected.filter((m) => !used.has(m.id)).map((m) => m.title).join(", ") || "없음"}. (선택한 글과 가까운 문장을 기준으로 살펴본 결과예요.)</p> : null}
  </div>;
}
