"use client";
import { useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { api } from "@/lib/client/api";
import { citation } from "@/lib/media";
import { useRoomCtx } from "../context";
import type { Material } from "../types";

type Ref = { materialId: string; sentenceNo: number; text?: string };
type Hit = Ref & { sentence: string };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** 담은 근거를 초록 카드로. onRemove 가 있으면(조직하기) 카드마다 「빼기」(5초 되돌리기), onEdit 이 있으면 ✏️ 고치기(빈 글·원문과 같으면 원문으로) */
export function OutlineEvidence({ refs, materials, onInsert, onRemove, onEdit }: { refs: readonly Ref[]; materials: Material[]; onInsert?: (html: string, what: string, payload: Record<string, unknown>) => void; onRemove?: (ref: Ref, sentence: string) => void; onEdit?: (ref: Ref, text: string | undefined) => void }) {
  const ctx = useRoomCtx();
  const [editing, setEditing] = useState<{ key: string; draft: string } | null>(null);
  const cancelled = useRef(false);
  // 서버에 보낼 땐 자리(자료·문장 번호)만 — 고친 글이 바뀔 때마다 다시 부르지 않게
  const request = JSON.stringify({ clusters: [{ id: "outline", keywords: [], materialIds: [...new Set(refs.map((r) => r.materialId))], refs: refs.map((r) => ({ materialId: r.materialId, sentenceNo: r.sentenceNo })) }], personal: ctx.space.kind === "personal" });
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
  return <div className="space-y-2 px-3">{refs.map((ref) => {
    const hit = state.hits?.find((h) => h.materialId === ref.materialId && h.sentenceNo === ref.sentenceNo);
    const material = materials.find((m) => m.id === ref.materialId);
    const key = `${ref.materialId}:${ref.sentenceNo}`;
    const shown = ref.text ?? hit?.sentence ?? "";
    const isEditing = editing?.key === key;
    const save = () => {
      if (!editing || editing.key !== key || !onEdit) return;
      const t = editing.draft.replace(/\s+/g, " ").trim();
      onEdit(ref, !t || t === hit?.sentence ? undefined : t.slice(0, 600));
      setEditing(null);
    };
    const bin = onRemove ? <button type="button" data-ev-bin={key} aria-label="담은 근거 빼기" title="담은 근거 빼기 (5초 안에 되돌릴 수 있어요. 자료는 칸에 그대로 남아요)" onClick={() => onRemove(ref, shown)} className="cursor-pointer whitespace-nowrap rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs text-ink-3 hover:bg-paper-2">빼기</button> : null;
    return <div key={key} data-ev-row={key} className="rounded-xl border border-ok bg-ok-soft px-3.5 py-3">
      <p className="truncate text-xs text-ink-3" title={material?.title}>{material?.title ?? "자료"} · {ref.sentenceNo}번 문장{ref.text ? <span data-ev-edited className="ml-1.5 rounded-full bg-surface px-1.5 text-[11px] text-ink-3" title={`자료 원문: ${hit?.sentence ?? ""}`}>✏️ 수정함</span> : null}</p>
      {isEditing ? (
        <textarea
          data-ev-edit={key}
          autoFocus
          value={editing.draft}
          maxLength={600}
          aria-label="근거 문장 고치기"
          onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
          onChange={(e) => setEditing({ key, draft: e.target.value })}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelled.current = true; setEditing(null); }
            else if (e.key === "Enter" && (e.metaKey || e.ctrlKey || !e.shiftKey)) { e.preventDefault(); save(); }
          }}
          onBlur={() => { if (cancelled.current) { cancelled.current = false; return; } save(); }}
          className="mt-1 block w-full resize-none rounded-lg border border-accent bg-surface px-2.5 py-1.5 text-[13px] leading-relaxed text-ink outline-none [field-sizing:content]"
        />
      ) : <p className="mt-1 text-[13px] leading-relaxed text-ink">{hit && material ? shown : "담은 근거를 찾을 수 없어요."}</p>}
      {isEditing ? <p className="mt-1 text-[11.5px] text-ink-3">Enter·⌘Enter 저장 · Esc 취소 · 비우면 자료 원문으로 · 출처는 그대로 남아요</p> : null}
      <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
        <span className="whitespace-nowrap text-xs font-semibold text-ok">✓ 담음</span>
        {hit && material && onInsert ? <button type="button" className="cursor-pointer whitespace-nowrap rounded-full border border-accent bg-surface px-3 py-0.5 text-xs font-semibold text-accent hover:bg-accent-soft" onMouseDown={(e) => e.preventDefault()} onClick={() => onInsert(`<blockquote><p>${esc(shown)}</p></blockquote><p>${esc(citation(material))}</p>`, "quote", { materialId: material.id, chars: shown.length, edited: !!ref.text })}>인용 넣기</button> : null}
        {hit && material && onEdit && !isEditing ? <button type="button" data-ev-pencil={key} aria-label="근거 문장 고치기" title="고치기 (Enter 저장 · Esc 취소)" onClick={() => { cancelled.current = false; setEditing({ key, draft: shown }); }} className="flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs text-ink-2 hover:bg-paper-2 hover:text-accent"><Pencil size={12} /> 고치기</button> : null}
        {bin}
      </div>
    </div>;
  })}</div>;
}
