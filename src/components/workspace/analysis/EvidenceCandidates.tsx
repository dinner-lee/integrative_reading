"use client";
import { useEffect, useState } from "react";
import { useMutation } from "@liveblocks/react/suspense";
import { api } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import { useRoomCtx } from "../context";
import type { ClusterImm } from "../Space";
import type { Material } from "../types";

type Hit = { materialId: string; sentenceNo: number; sentence: string; score: number };
export function EvidenceCandidates({ cluster, sectionId, materials, selectedIds, evidence, canEdit }: { cluster: ClusterImm; sectionId: string; materials: Map<string, Material>; selectedIds: string[]; evidence: readonly { materialId: string; sentenceNo: number }[]; canEdit: boolean }) {
  const ctx = useRoomCtx();
  const request = JSON.stringify({ clusters: [{ id: cluster.id, keywords: cluster.keywords, materialIds: cluster.materialIds.filter((id) => selectedIds.includes(id)) }], personal: ctx.space.kind === "personal" });
  const [state, setState] = useState<{ key: string; hits?: Hit[]; error?: boolean }>({ key: "" });
  useEffect(() => {
    const controller = new AbortController();
    api<{ clusters: { sentences: Hit[] }[] }>("/api/evidence", { method: "POST", json: JSON.parse(request), signal: controller.signal }).then((r) => { setState({ key: request, hits: r.clusters[0]?.sentences ?? [] }); track("evidence.view", { clusterId: cluster.id, sectionId }, { stage: "organize" }); }).catch(() => { if (!controller.signal.aborted) setState({ key: request, error: true }); });
    return () => controller.abort();
  }, [request, cluster.id, sectionId]);
  const take = useMutation(({ storage }, hit: Hit) => {
    const section = storage.get("outline").find((x) => x.get("id") === sectionId);
    if (!section) return;
    const current = section.get("evidence") ?? [];
    if (current.some((e) => e.materialId === hit.materialId && e.sentenceNo === hit.sentenceNo)) return;
    section.set("evidence", [...current, { materialId: hit.materialId, sentenceNo: hit.sentenceNo }]);
    track("evidence.take", { sectionId, materialId: hit.materialId, sentenceNo: hit.sentenceNo }, { stage: "organize" });
  }, [sectionId]);
  if (state.key !== request) return <p className="text-xs">근거 후보를 불러오는 중…</p>;
  if (state.error) return <p className="text-xs">분석 서버에 연결할 수 없어 후보를 보여 줄 수 없어요.</p>;
  return <div className="mb-3 space-y-2 text-sm"><p>근거 후보예요. 읽고 쓸지 내가 판단해요.</p>{state.hits?.length ? state.hits.map((h) => <div key={`${h.materialId}:${h.sentenceNo}`}><p>{materials.get(h.materialId)?.title} · {h.sentenceNo}번 문장: {h.sentence}</p><button type="button" disabled={!canEdit || evidence.some((e) => e.materialId === h.materialId && e.sentenceNo === h.sentenceNo)} onClick={() => take(h)} className="text-accent underline">{evidence.some((e) => e.materialId === h.materialId && e.sentenceNo === h.sentenceNo) ? "담음" : "근거로 담기"}</button></div>) : <p>대표 낱말이 있는 후보 문장을 찾지 못했어요.</p>}</div>;
}
