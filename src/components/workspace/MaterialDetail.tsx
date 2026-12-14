"use client";

import { stripFooter } from "@/lib/material-preview";

import { ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import { citation, mediaLabel } from "@/lib/media";
import { Badge, Modal } from "../ui";
import { SourceLink } from "./SourceLink";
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

/** 저장된 본문이 일부뿐인 자료인가: 뉴스 본문을 못 가져와 요약만 저장 · 링크로만 넣은 논문(초록만) */
const isPartial = (m: Material) => m.content.includes("(본문을 가져오지 못했어요") || /\(요약만\)/.test(m.note ?? "") || (m.mediaType === "paper" && m.inputMethod !== "file");
const isVirtual = (m: Material) => /^\[예시/.test(m.note ?? "") || /^\[예시\]/.test(m.source ?? "");
/** 띄어쓰기·줄바꿈이 달라도 같은 문장으로 찾는다(분석 서버가 문장을 나누며 빈칸을 하나로 줄이기 때문) */
/** 형광펜: 칠한 문장 · 그 안의 낱말(뉴스 검색 요약도 같은 것을 쓴다) */
export const HL_SENT = "rounded bg-[#ffe066] px-0.5 text-[#1e1e24]";
export const HL_WORD = "rounded bg-[#ff9f1c] px-0.5 font-extrabold text-[#1e1e24]";
const looseRe = (h: string) => new RegExp(h.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"), "g");
function marked(text: string, hits: string[]) {
  const ranges: [number, number][] = [];
  for (const h of hits) {
    const m = looseRe(h).exec(text) ?? (h.length > 24 ? looseRe(h.slice(0, 24)).exec(text) : null); // 끝이 달라도 앞 24자로
    if (m && !ranges.some(([a, b]) => m.index < b && a < m.index + m[0].length)) ranges.push([m.index, m.index + m[0].length]);
  }
  ranges.sort((x, y) => x[0] - y[0]);
  return ranges;
}

/** 원문 대조용 자료 보기 (여러 단계에서 공통으로 사용). highlight 가 있으면 그 문장을 칠하고 열자마자 그 자리로 스크롤 + 잠깐 깜빡 */
export function MaterialDetail({ material, onClose, stage, highlight, words }: { material: Material | null; onClose: () => void; stage: string; highlight?: string | string[]; /** 그 문장에서 형광펜 친 낱말: 칠한 문장 안에서 더 진하게, 스크롤은 이 낱말로. 문장을 못 찾으면 본문 첫 자리로 */ words?: string[] }) {
  useEffect(() => {
    if (material) track("material.view", { materialId: material.id }, { stage });
  }, [material, stage]);
  // 본문이 일부뿐이면 원본에서 다시 가져와 보여 준다(저장은 안 함). 결과는 자료 id 와 함께 들고 있다.
  const [fetched, setFetched] = useState<{ id: string; text: string; reason: string | null } | null>(null);
  const want = material && isPartial(material) && material.url && material.mediaType !== "paper" ? material.id : null;
  useEffect(() => {
    if (!want) return;
    let alive = true;
    api<{ text: string; reason: string | null }>(`/api/materials/${want}/fulltext`)
      .then((r) => { if (alive) setFetched({ id: want, ...r }); })
      .catch(() => { if (alive) setFetched({ id: want, text: "", reason: "원본에 연결하지 못했어요" }); });
    return () => { alive = false; };
  }, [want]);
  const got = fetched && material && fetched.id === material.id ? fetched : null;
  const text = stripFooter(got?.text || material?.content || "");
  const hits = (Array.isArray(highlight) ? highlight : highlight ? [highlight] : []).filter((h) => h.trim());
  const ranges = marked(text, hits);
  const ws = [...new Set((words ?? []).map((w) => w.trim()).filter((w) => w.length >= 1))].sort((a, b) => b.length - a.length);
  const wordRe = ws.length ? new RegExp(`(${ws.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g") : null;
  // 문장을 못 찾았으면 본문 전체에서 그 낱말이 처음 나온 자리를 칠할 자리로
  const wordOnly = !ranges.length && wordRe ? (() => { wordRe.lastIndex = 0; const m = wordRe.exec(text); return m ? ([[m.index, m.index + m[0].length]] as [number, number][]) : []; })() : [];
  const spots = ranges.length ? ranges : wordOnly;
  const first = useRef<HTMLElement | null>(null);
  const firstWord = useRef<HTMLElement | null>(null);
  // 열리고(창 애니메이션 뒤) 칠한 문장으로 스크롤. 본문이 바뀌면(원본에서 받아 옴) 다시
  useEffect(() => {
    if (!material || !spots.length) return;
    const t = window.setTimeout(() => (firstWord.current?.isConnected ? firstWord.current : first.current)?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }), 280);
    return () => window.clearTimeout(t);
  }, [material, text, spots.length]);

  const loading = !!want && !got;
  const partial = material ? isPartial(material) && !got?.text : false;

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
          <div className="flex flex-wrap items-center gap-2" data-testid="material-body-status">
            <SourceLink url={material.url} materialId={material.id} stage={stage} className="border border-line px-3.5 py-1.5 text-sm" />
            {loading ? <span className="text-[13px] text-ink-3">저장된 본문이 일부뿐이라 원본에서 전체 본문을 가져오는 중…</span>
              : got?.text ? <span className="rounded-full bg-ok/12 px-2.5 py-1 text-[12.5px] font-semibold text-ok">저장된 본문은 일부라, 원본에서 방금 가져온 전체 본문이에요 · {text.length.toLocaleString()}자 (자료는 바뀌지 않아요)</span>
              : partial ? <span data-testid="material-partial" className="rounded-full bg-warn/15 px-2.5 py-1 text-[12.5px] font-semibold text-warn">⚠ 본문 일부만 있어요{got?.reason ? ` · ${got.reason}` : ""} · 전체는 「원본 사이트로 이동」에서 봐요</span>
              : isVirtual(material) ? <span className="rounded-full bg-paper-2 px-2.5 py-1 text-[12.5px] text-ink-2">가상 예시 자료라 본문이 이만큼이 전부예요 · 원본 사이트가 없어요</span>
              : <span className="text-[12.5px] text-ink-3">전체 본문 · {text.length.toLocaleString()}자</span>}
            {hits.length && !ranges.length && !loading ? <span className="text-[12.5px] text-ink-3">고른 문장을 이 본문에서 찾지 못했어요{wordOnly.length ? " — 형광펜 낱말이 처음 나온 자리로 갔어요" : ""}.</span> : null}
          </div>
          <style>{"@keyframes md-flash{0%,30%{background:#ff9f1c;box-shadow:0 0 0 4px #ff9f1c66}100%{background:#ffe066;box-shadow:0 0 0 0 transparent}}@keyframes md-flash-w{0%,30%{background:#ff7a00;box-shadow:0 0 0 5px #ff7a0077}100%{background:#ff9f1c;box-shadow:0 0 0 0 transparent}}"}</style>
          <div data-testid="material-full-content" className="max-h-[60vh] overflow-y-auto whitespace-pre-wrap rounded-xl bg-surface-2 p-4 text-[15px] leading-relaxed">
            {(() => {
              const parts: React.ReactNode[] = [];
              let cursor = 0;
              // 칠한 문장 안의 형광펜 낱말은 더 진하게. 스크롤·깜빡 목표 = 첫 문장의 첫 낱말(없으면 문장 전체)
              let target = false;
              const strong = (seg: string, key: number) => {
                if (!wordRe) return seg;
                return seg.split(wordRe).map((part, j) => {
                  if (j % 2 === 0) return part;
                  const isFirst = !target;
                  target = true;
                  return <b key={`${key}-${j}`} ref={isFirst ? (el) => { firstWord.current = el; } : undefined} data-testid={isFirst ? "material-hl-word" : undefined} className={HL_WORD} style={isFirst ? { animation: "md-flash-w 1.6s ease-out 0.45s both" } : undefined}>{part}</b>;
                });
              };
              spots.forEach(([a, b], i) => {
                const seg = text.slice(a, b);
                parts.push(text.slice(cursor, a), <mark key={a} ref={i === 0 ? (el) => { first.current = el; } : undefined} data-testid={i === 0 ? "material-hl" : undefined} className={HL_SENT} style={i === 0 && !(wordRe && seg.search(wordRe) >= 0) ? { animation: "md-flash 1.6s ease-out 0.45s both" } : undefined}>{strong(seg, a)}</mark>);
                cursor = b;
              });
              parts.push(text.slice(cursor));
              return parts;
            })()}
          </div>
          <p className="text-[13px] text-ink-3">출처 표기: {citation(material)}</p>
        </div>
      ) : null}
    </Modal>
  );
}
