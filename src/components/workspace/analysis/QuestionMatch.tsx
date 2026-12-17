"use client";

import { useStorage } from "../live";
import { useEffect, useMemo, useState } from "react";
import { ClientApiError } from "@/lib/client/api";
import { cachedMatch } from "@/lib/match-cache";
import { track } from "@/lib/client/logger";
import { userKey, useRoomCtx } from "../context";
import { MaterialDetail } from "../MaterialDetail";
import { useSource } from "../Space";
import { MatchDisplay, useMatchSettings, type MatchHit, type MatchResult } from "../MatchDisplay";
import type { Material } from "../types";

type Hit = MatchHit;
type Result = MatchResult;
const THRESHOLD = 0.1;

export function QuestionMatch({ materials }: { materials: Material[] }) {
  const ctx = useRoomCtx();
  const { mode, view } = useMatchSettings();
  const source = useSource("plan");
  const decisions = useStorage((root) => root.decisions);
  const questions = useMemo(() => source.parts.flatMap(({ owner, board }) => {
    const id = owner?.id ?? (ctx.space.kind === "personal" ? ctx.space.owner.id : ctx.viewer.id);
    return (board.memberPlans?.[userKey("student", id)]?.questions ?? "").split(/\r?\n/).map((q) => q.trim()).filter(Boolean);
  }), [source.parts, ctx.space, ctx.viewer.id]);
  const eligible = materials.filter((m) => decisions?.[m.id]?.status !== "excluded");
  const request = JSON.stringify({ questions, materialIds: eligible.map((m) => m.id), personal: ctx.space.kind === "personal", mode });
  const [state, setState] = useState<{ key: string; results?: Result[]; error?: string }>({ key: "" });
  const [opened, setOpened] = useState<{ material: Material; hit: Hit } | null>(null);
  useEffect(() => {
    if (!source.ready || !questions.length || !ctx.canEdit) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      cachedMatch<{ results: Result[] }>(JSON.parse(request), eligible, controller.signal)
        .then(({ results }) => { setState({ key: request, results }); track("match.view", { questionCount: questions.length, materialCount: eligible.length }, { stage: "analyze" }); })
        .catch((err) => { if (!controller.signal.aborted) setState({ key: request, error: err instanceof ClientApiError && err.status < 500 ? err.message : "분석 서버가 꺼져 있어요" }); });
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [request, source.ready, ctx.canEdit, questions.length, eligible.length]);
  if (!source.ready) return <p>계획을 불러오는 중…</p>;
  if (!questions.length) return <p>아직 연결할 질문이 없어요. 위쪽 「계획하기」 단계로 돌아가 「독자가 궁금해할 것, 찾아야 할 자료」 칸에 한 줄에 하나씩 쓰거나, 「질문 만들기」에서 질문을 1~3위에 고르면(내 계획에 바로 들어가요) 여기서 자료와 이어져요.</p>;
  if (!ctx.canEdit) return <p>내 활동 공간에서 질문과 자료를 연결할 수 있어요.</p>;
  if (state.key !== request) return <p>질문과 자료를 연결하는 중…</p>;
  if (state.error) return <p>{state.error}</p>;
  return <div className="space-y-3 text-sm">
    <p>이 문장이 내 질문과 가까워요. 정말 답이 되는지는 내가 읽고 판단해요.</p>
    <div className="overflow-auto"><table className="w-full border-collapse text-left [word-break:keep-all]"><thead><tr><th className="whitespace-nowrap p-2">질문</th>{eligible.map((m) => <th className="min-w-[9em] p-2 align-bottom" key={m.id}>{m.title}</th>)}<th className="whitespace-nowrap p-2">확인</th></tr></thead>
      <tbody>{questions.map((q, i) => <tr key={`${i}:${q}`}><th className="min-w-[12em] border-t p-2 align-top">{q}</th>{eligible.map((m) => {
        const hit = state.results?.[i]?.materials[m.id];
        const level = !hit || hit.score < THRESHOLD ? "낮음" : hit.score < 0.35 ? "보통" : "높음";
        return <td className="border-t p-1 align-top" key={m.id}>{hit ? <><button type="button" className={`rounded px-3 py-2 ${level === "높음" ? "bg-blue-300" : level === "보통" ? "bg-blue-200" : "bg-blue-50"}`} onClick={() => { setOpened({ material: m, hit }); track("match.open_sentence", { materialId: m.id, questionIndex: i, sentenceNumber: hit.sentenceNumber }, { stage: "analyze" }); }}>{level}</button><MatchDisplay hit={hit} view={view} /></> : "—"}</td>;
      })}<td className="min-w-[12em] border-t p-2 align-top">{(state.results?.[i]?.top[0]?.score ?? 0) < THRESHOLD ? "이 질문에 답이 될 자료가 아직 없어요 → 찾아야 할 자료" : ""}</td></tr>)}</tbody></table></div>
    <MaterialDetail material={opened?.material ?? null} highlight={opened?.hit.sentence} onClose={() => setOpened(null)} stage="analyze" />
  </div>;
}
