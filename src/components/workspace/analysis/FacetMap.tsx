"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import { FACETS } from "@/lib/facet-content";
import { useRoomCtx } from "../context";
import { MaterialDetail } from "../MaterialDetail";
import type { Material } from "../types";

type Hit = { sentenceNumber: number; sentence: string };
type Row = { name: string; materials: Record<string, Hit[]> };

export function FacetMap({ materials }: { materials: Material[] }) {
  const ctx = useRoomCtx();
  const [mission, setMission] = useState<1 | 2>(1);
  const [state, setState] = useState<{ key: string; rows?: Row[]; error?: string }>({ key: "" });
  const [opened, setOpened] = useState<{ material: Material; hits: Hit[] } | null>(null);
  const request = JSON.stringify({ mission, materialIds: materials.map((m) => m.id), personal: ctx.space.kind === "personal" });
  useEffect(() => {
    if (!ctx.canEdit) return;
    const controller = new AbortController();
    api<{ rows: Row[] }>("/api/facets", { method: "POST", json: JSON.parse(request), signal: controller.signal })
      .then(({ rows }) => { setState({ key: request, rows }); track("facet.view", { mission, materialCount: materials.length }, { stage: "analyze" }); })
      .catch(() => { if (!controller.signal.aborted) setState({ key: request, error: "분석 서버에 연결할 수 없어요. 나중에 다시 확인해 주세요." }); });
    return () => controller.abort();
  }, [request, mission, materials.length, ctx.canEdit]);
  return <div className="space-y-3 text-sm">
    <p>정답이 아니라 자료에서 어디를 읽을지 안내해요. 직접 읽고 판단해요.</p>
    <label>미션 <select value={mission} onChange={(e) => setMission(Number(e.target.value) as 1 | 2)} className="rounded border border-line p-1"><option value={1}>1 · 인공지능 기술 탐구</option><option value={2}>2 · 기술적·윤리적 문제</option></select></label>
    {!ctx.canEdit ? <p>내 활동 공간에서 근거 지도를 볼 수 있어요.</p> : state.key !== request ? <p>자료를 살펴보는 중…</p> : state.error ? <p>{state.error}</p> : <div className="overflow-auto"><table className="w-full border-collapse text-left [word-break:keep-all]"><thead><tr><th className="whitespace-nowrap p-2">살펴볼 내용</th>{materials.map((m) => <th className="min-w-[9em] p-2 align-bottom" key={m.id}>{m.title}</th>)}<th className="whitespace-nowrap p-2">확인</th></tr></thead><tbody>{FACETS[mission].map((facet) => { const row = state.rows?.find((r) => r.name === facet.name); return <tr key={facet.name}><th className="min-w-[12em] border-t p-2 align-top">{facet.name}</th>{materials.map((m) => { const hits = row?.materials[m.id] ?? []; return <td className="border-t p-2 align-top" key={m.id}>{hits.length ? <button type="button" className="rounded bg-blue-100 px-3 py-2" onClick={() => setOpened({ material: m, hits })}>{hits.length}</button> : null}</td>; })}<td className="min-w-[12em] border-t p-2 align-top">{materials.every((m) => !row?.materials[m.id]?.length) ? "이 자료들에선 안 나와요 → 더 찾아볼 자료" : ""}</td></tr>; })}</tbody></table></div>}
    <MaterialDetail material={opened?.material ?? null} highlight={opened?.hits.map((h) => h.sentence)} onClose={() => setOpened(null)} stage="analyze" />
  </div>;
}
