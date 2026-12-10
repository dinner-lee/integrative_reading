"use client";

import { ExternalLink } from "lucide-react";
import { useEffect, useRef } from "react";
import { track } from "@/lib/client/logger";
import { citation, mediaLabel } from "@/lib/media";
import { Badge, Modal } from "../ui";
import type { Material } from "./types";

export function MaterialMeta({ m }: { m: Material }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge tone={m.isOnline ? "accent" : "neutral"}>{m.isOnline ? "온라인" : "오프라인"}</Badge>
      <Badge>{mediaLabel(m.mediaType)}</Badge>
      {m.mediaType === "paper" ? (
        m.inputMethod === "file" ? (
          <Badge tone="ok">원문 있음{/ \((\d+쪽)\)$/.test(m.fileName ?? "") ? ` · ${(m.fileName ?? "").match(/ \((\d+쪽)\)$/)?.[1]}` : ""}</Badge>
        ) : (
          <Badge>초록만 있음</Badge>
        )
      ) : m.inputMethod === "file" ? (
        <Badge tone="warn">파일 변환</Badge>
      ) : null}
    </div>
  );
}

/** 원문 대조용 자료 보기 (여러 단계에서 공통으로 사용) */
export function MaterialDetail({ material, onClose, stage, highlight }: { material: Material | null; onClose: () => void; stage: string; highlight?: string | string[] }) {
  useEffect(() => {
    if (material) track("material.view", { materialId: material.id }, { stage });
  }, [material, stage]);

  // 표시할 문장이 있으면 창이 열린 뒤 그 자리로 스크롤
  const body = useRef<HTMLDivElement>(null);
  const first = Array.isArray(highlight) ? highlight[0] : highlight;
  useEffect(() => {
    if (!material || !first) return;
    const t = window.setTimeout(() => body.current?.querySelector("mark")?.scrollIntoView({ block: "center" }), 250);
    return () => window.clearTimeout(t);
  }, [material, first]);

  return (
    <Modal open={!!material} onClose={onClose} title={material?.title ?? ""} wide>
      {material ? (
        <div className="space-y-4">
          <MaterialMeta m={material} />
          <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-[auto_1fr]">
            {material.source ? (
              <>
                <dt className="text-ink-3">출처</dt>
                <dd>{material.source}</dd>
              </>
            ) : null}
            {material.publishedAt ? (
              <>
                <dt className="text-ink-3">발행일</dt>
                <dd>{material.publishedAt}</dd>
              </>
            ) : null}
            {material.url ? (
              <>
                <dt className="text-ink-3">링크</dt>
                <dd className="min-w-0">
                  <a
                    href={material.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    onClick={() => track("material.open_link", { materialId: material.id }, { stage })}
                    className="inline-flex max-w-full items-center gap-1 text-accent hover:underline"
                  >
                    <span className="truncate">{material.url}</span> <ExternalLink size={13} className="shrink-0" />
                  </a>
                </dd>
              </>
            ) : null}
            {material.fileName ? (
              <>
                <dt className="text-ink-3">원본 파일</dt>
                <dd>{material.fileName}</dd>
              </>
            ) : null}
            <dt className="text-ink-3">올린 사람</dt>
            <dd>{material.author?.name ?? "없음"}</dd>
          </dl>
          {material.note ? (
            <div className="rounded-lg bg-accent-soft/60 px-3 py-2 text-sm">
              <span className="font-semibold">고른 까닭 · </span>
              {material.note}
            </div>
          ) : null}
          <div ref={body} className="max-h-[50vh] overflow-y-auto whitespace-pre-wrap rounded-xl bg-surface-2 p-4 text-[15px] leading-relaxed">
            {(() => { const hits = (Array.isArray(highlight) ? highlight : highlight ? [highlight] : []).filter(Boolean); const parts: React.ReactNode[] = []; let cursor = 0; while (cursor < material.content.length) { const next = hits.map((h) => ({ h, i: material.content.indexOf(h, cursor) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i)[0]; if (!next) break; parts.push(material.content.slice(cursor, next.i), <mark key={next.i} className="rounded bg-[#ffe066] px-0.5 text-[#1e1e24]">{next.h}</mark>); cursor = next.i + next.h.length; } parts.push(material.content.slice(cursor)); return parts; })()}
          </div>
          <p className="text-[13px] text-ink-3">출처 표기: {citation(material)}</p>
        </div>
      ) : null}
    </Modal>
  );
}
