"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { citation } from "@/lib/media";
import { useRoomCtx } from "../context";
import type { Material } from "../types";

type Ref = { materialId: string; sentenceNo: number };
type Hit = Ref & { sentence: string };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** onRemove 가 있으면(조직하기) 문장마다 🗑 — 마우스를 올리면 보이고, 터치 화면에서는 항상 보인다 */
export function OutlineEvidence({ refs, materials, onInsert, onRemove }: { refs: readonly Ref[]; materials: Material[]; onInsert?: (html: string, what: string, payload: Record<string, unknown>) => void; onRemove?: (ref: Ref, sentence: string) => void }) {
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
  // 하나를 빼서 요청이 바뀌어도, 남은 문장을 이미 다 받아 두었으면 그대로 보여 준다(목록이 깜빡이지 않게)
  const have = (r: Ref) => !!state.hits?.some((h) => h.materialId === r.materialId && h.sentenceNo === r.sentenceNo);
  if (state.key !== request && !refs.every(have)) return <p className="px-3 text-xs">근거를 불러오는 중…</p>;
  if (state.key === request && state.error) return <p className="px-3 text-xs">분석 서버에 연결할 수 없어 근거를 불러오지 못했어요.</p>;
  return <div className="space-y-2 px-3 text-xs">{refs.map((ref) => {
    const hit = state.hits?.find((h) => h.materialId === ref.materialId && h.sentenceNo === ref.sentenceNo);
    const material = materials.find((m) => m.id === ref.materialId);
    const key = `${ref.materialId}:${ref.sentenceNo}`;
    const bin = onRemove ? <button type="button" data-ev-bin={key} aria-label="담은 근거 빼기" title="담은 근거 빼기 (5초 안에 되돌릴 수 있어요. 자료는 칸에 그대로 남아요)" onClick={() => onRemove(ref, hit?.sentence ?? "")} className="shrink-0 cursor-pointer self-start rounded-md border border-line bg-surface px-1.5 py-0.5 text-xs opacity-0 transition-opacity duration-200 group-focus-within/ev:opacity-100 group-hover/ev:opacity-100 [@media(hover:none)]:opacity-100">🗑</button> : null;
    if (!hit || !material) return <div key={key} data-ev-row={key} className="group/ev flex items-baseline gap-2"><p className="min-w-0 flex-1">담은 근거를 찾을 수 없어요.</p>{bin}</div>;
    return <div key={key} data-ev-row={key} className="group/ev flex items-baseline gap-2"><div className="min-w-0 flex-1"><p>{material.title} · {ref.sentenceNo}번 문장: {hit.sentence}</p>{onInsert ? <button className="text-accent underline" onMouseDown={(e) => e.preventDefault()} onClick={() => onInsert(`<blockquote><p>${esc(hit.sentence)}</p></blockquote><p>${esc(citation(material))}</p>`, "quote", { materialId: material.id, chars: hit.sentence.length })}>인용 넣기</button> : null}</div>{bin}</div>;
  })}</div>;
}
