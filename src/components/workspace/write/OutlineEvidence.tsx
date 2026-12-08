"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { citation } from "@/lib/media";
import { useRoomCtx } from "../context";
import type { Material } from "../types";

type Ref = { materialId: string; sentenceNo: number };
type Hit = Ref & { sentence: string };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export function OutlineEvidence({ refs, materials, onInsert }: { refs: readonly Ref[]; materials: Material[]; onInsert?: (html: string, what: string, payload: Record<string, unknown>) => void }) {
  const ctx = useRoomCtx();
  const request = JSON.stringify({ clusters: [{ id: "outline", keywords: [], materialIds: [...new Set(refs.map((r) => r.materialId))], refs }], personal: ctx.space.kind === "personal" });
  const [state, setState] = useState<{ key: string; hits?: Hit[]; error?: boolean }>({ key: "" });
  useEffect(() => {
    if (!refs.length) return;
    const controller = new AbortController();
    api<{ clusters: { resolved: Hit[] }[] }>("/api/evidence", { method: "POST", json: JSON.parse(request), signal: controller.signal }).then((r) => setState({ key: request, hits: r.clusters[0]?.resolved ?? [] })).catch(() => { if (!controller.signal.aborted) setState({ key: request, error: true }); });
    return () => controller.abort();
  }, [request, refs.length]);
  if (!refs.length) return null;
  if (state.key !== request) return <p className="px-3 text-xs">근거를 불러오는 중…</p>;
  if (state.error) return <p className="px-3 text-xs">분석 서버에 연결할 수 없어 근거를 불러오지 못했어요.</p>;
  return <div className="space-y-2 px-3 text-xs">{refs.map((ref) => {
    const hit = state.hits?.find((h) => h.materialId === ref.materialId && h.sentenceNo === ref.sentenceNo);
    const material = materials.find((m) => m.id === ref.materialId);
    if (!hit || !material) return <p key={`${ref.materialId}:${ref.sentenceNo}`}>담은 근거를 찾을 수 없어요.</p>;
    return <div key={`${ref.materialId}:${ref.sentenceNo}`}><p>{material.title} · {ref.sentenceNo}번 문장: {hit.sentence}</p>{onInsert ? <button className="text-accent underline" onMouseDown={(e) => e.preventDefault()} onClick={() => onInsert(`<blockquote><p>${esc(hit.sentence)}</p></blockquote><p>${esc(citation(material))}</p>`, "quote", { materialId: material.id, chars: hit.sentence.length })}>인용 넣기</button> : null}</div>;
  })}</div>;
}
