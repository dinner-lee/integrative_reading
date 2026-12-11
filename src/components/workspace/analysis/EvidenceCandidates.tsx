"use client";
import { useEffect, useState } from "react";
import { useMutation } from "../live";
import { api } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import { useRoomCtx } from "../context";
import type { ClusterImm } from "../Space";
import type { Material } from "../types";

type Hit = { materialId: string; sentenceNo: number; sentence: string; score: number };
export function EvidenceCandidates({ cluster, sectionId, materials, selectedIds, evidence, canEdit, onRemove }: { cluster: ClusterImm; sectionId: string; materials: Map<string, Material>; selectedIds: string[]; evidence: readonly { materialId: string; sentenceNo: number }[]; canEdit: boolean; onRemove?: (ref: { materialId: string; sentenceNo: number }, sentence: string) => void }) {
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
  // 같은 자료의 문장은 자료별로 묶어 자료 이름을 한 번만 머리에 둔다(처음 나온 순서 그대로)
  const groups = new Map<string, Hit[]>();
  for (const h of state.hits ?? []) groups.set(h.materialId, [...(groups.get(h.materialId) ?? []), h]);
  return <div data-ev-cands className="mb-3 space-y-3">
    <p className="text-xs text-ink-3">근거 후보예요. 읽고 쓸지 내가 판단해요.</p>
    {groups.size ? [...groups].map(([materialId, hits]) => <section key={materialId} data-ev-group={materialId} className="space-y-2">
      <p className="truncate text-xs font-semibold text-ink-3" title={materials.get(materialId)?.title}>📄 {materials.get(materialId)?.title ?? "자료"} <span className="font-normal">· 후보 {hits.length}개</span></p>
      {hits.map((h) => {
        const key = `${h.materialId}:${h.sentenceNo}`;
        const taken = evidence.some((e) => e.materialId === h.materialId && e.sentenceNo === h.sentenceNo);
        return <div key={key} data-ev-cand={key} data-taken={taken || undefined} className={`flex flex-col gap-2 rounded-xl border px-3.5 py-3 transition-colors duration-200 sm:flex-row sm:items-end ${taken ? "border-ok bg-ok-soft" : "border-line bg-surface"}`}>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-ink-3">{h.sentenceNo}번 문장</p>
            <p className="mt-1 text-sm leading-relaxed text-ink">{h.sentence}</p>
          </div>
          <div className="flex shrink-0 items-center justify-end gap-2">
            {taken
              ? <><span className="whitespace-nowrap text-xs font-semibold text-ok">✓ 담음</span>{canEdit && onRemove ? <button type="button" data-ev-untake={key} title="담은 근거 빼기 (5초 안에 되돌릴 수 있어요)" onClick={() => onRemove(h, h.sentence)} className="cursor-pointer whitespace-nowrap rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs text-ink-3 hover:bg-paper-2">빼기</button> : null}</>
              : <button type="button" data-ev-take={key} disabled={!canEdit} onClick={() => take(h)} className="cursor-pointer whitespace-nowrap rounded-full border border-accent bg-surface px-3 py-1 text-xs font-semibold text-accent hover:bg-accent-soft disabled:cursor-default disabled:opacity-50">＋ 근거로 담기</button>}
          </div>
        </div>;
      })}
    </section>) : <p className="text-sm">대표 낱말이 있는 후보 문장을 찾지 못했어요.</p>}
  </div>;
}
