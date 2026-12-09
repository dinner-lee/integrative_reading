"use client";

import { useEffect, useMemo, useState } from "react";
import { api, ClientApiError } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import { Notice, Spinner, clsx } from "../../ui";
import { useRoomCtx } from "../context";
import { Elapsed } from "../Elapsed";
import type { MatchHit } from "../MatchDisplay";
import type { Material } from "../types";
import { Graph, colors, type Link, type Node } from "./ThoughtMap";

/*
 * 낱말 지도(2.0): 자료에 자주 나온 구·서술어를 점으로, 같은 문장에 함께 나온 짝을 선으로 잇는다(옵시디언식 힘 그래프).
 * 학생 화면에는 도구 이름(n-gram·PMI) 대신 「함께 나온 말」로 쓴다. 점을 누르면 그 말이 든 실제 문장을 바구니에 담을 수 있다.
 */

type Hit = { materialId: string; sentenceNumber: number; sentence: string };
type PNode = { id: string; kind: "phrase" | "predicate"; text: string; count: number; cluster: number; inQuestion: boolean; forms: string[]; hits: Hit[] };
type PLink = { source: string; target: string; count: number; pmi: number; w: number; words: string[] };
type PhraseMap = { nodes: PNode[]; links: PLink[]; sentences: number };
type BasketOpt = { key: string; label: string };

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function Mark({ text, forms }: { text: string; forms: string[] }) {
  const re = new RegExp(`(${[...forms].sort((a, b) => b.length - a.length).map(escapeRe).join("|")})`, "g");
  return <>{text.split(re).map((part, i) => (i % 2 ? <mark key={i} className="rounded bg-[#ffd166] px-0.5 text-[#1e1e24]">{part}</mark> : part))}</>;
}

export function WordMap<B extends string>({ question, materials, baskets, placedOf, onPut }: { question: string | null; materials: Material[]; baskets: readonly BasketOpt[]; placedOf: (h: MatchHit) => B | undefined; onPut: (h: MatchHit, b: B) => void }) {
  const ctx = useRoomCtx();
  const request = materials.length ? JSON.stringify({ questions: question ? [question] : [], materialIds: materials.map((m) => m.id), personal: ctx.space.kind === "personal" }) : "";
  const [state, setState] = useState<{ key: string; data?: PhraseMap; error?: string }>({ key: "" });
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    if (!request || !ctx.canEdit) return;
    const controller = new AbortController();
    api<PhraseMap>("/api/phrase-map", { method: "POST", json: JSON.parse(request), signal: controller.signal })
      .then((data) => {
        setState({ key: request, data });
        track("analyze2.wordmap_view", { nodes: data.nodes.length, links: data.links.length }, { stage: "analyze" });
      })
      .catch((err) => {
        if (!controller.signal.aborted) setState({ key: request, error: err instanceof ClientApiError && err.status < 500 ? err.message : "낱말 지도를 만들지 못했어요. 분석 서버를 확인해 주세요." });
      });
    return () => controller.abort();
  }, [request, ctx.canEdit]);
  const data = state.key === request ? state.data : undefined;
  // Graph는 data가 바뀔 때만 다시 배치한다 → 같은 결과면 같은 객체
  const graph = useMemo<{ nodes: Node[]; links: Link[] } | null>(
    () => (data ? { nodes: data.nodes.map((n) => ({ id: n.id, type: "s", text: n.text, cluster: n.cluster, size: n.count, ring: n.inQuestion, kind: n.kind === "predicate" ? "서술어" : "낱말" })), links: data.links.map((l) => ({ source: l.source, target: l.target, w: l.w, words: [], width: l.w })) } : null),
    [data],
  );
  const byTitle = useMemo(() => new Map(materials.map((m) => [m.id, m.title])), [materials]);
  if (!materials.length) return <Notice className="mt-3">자료가 아직 없어요. 「자료 불러오기」로 뉴스를 찾아 넣어 주세요.</Notice>;
  if (state.key !== request) return <p className="mt-4 flex items-center gap-2 text-sm text-ink-3"><Spinner /> 함께 나온 말을 세는 중… <Elapsed typical="2~5초" /></p>;
  if (state.error || !data || !graph) return <Notice tone="bad" className="mt-3">{state.error}</Notice>;
  if (!data.nodes.length) return <Notice className="mt-3">자료에 두 번 넘게 나온 말이 아직 없어요. 자료를 더 넣어 주세요.</Notice>;
  const node = data.nodes.find((n) => n.id === selected);
  const pairs = node ? data.links.filter((l) => l.source === node.id || l.target === node.id).slice(0, 6) : [];
  return (
    <div className="mt-3 text-sm" data-testid="wordmap">
      <p className="text-[13px] text-ink-3">
        점이 클수록 자료에 자주 나온 말이고, 선은 <b className="text-ink-2">같은 문장에 함께 나온 말</b>끼리 이어요(굵을수록 자주). 점을 누르면 그 말이 든 실제 문장이 나와요.
      </p>
      <div className="mt-2 flex h-[560px] overflow-hidden rounded-[12px]" style={{ background: "#1e1e24" }}>
        <div className="relative min-w-[240px] flex-1 overflow-hidden">
          <div className="absolute left-2 top-2 z-10 flex flex-wrap gap-x-3 gap-y-1 rounded-[12px] bg-[#292933]/90 px-2.5 py-1.5 text-[12px] text-white">
            <span><span style={{ color: colors[0] }}>●</span> 이름 말(구)</span>
            <span><span style={{ color: colors[1] }}>●</span> 서술어(~하다)</span>
            {question ? <span><span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-[#ffd166] align-middle" /> 내 질문에 있는 말</span> : null}
          </div>
          <Graph
            data={graph}
            label="낱말 지도"
            selected={selected}
            select={(n) => {
              setSelected(n.id);
              track("analyze2.wordmap_node", { term: n.id }, { stage: "analyze" });
            }}
          />
        </div>
        <aside className="w-[300px] shrink-0 overflow-auto bg-[#292933] p-3 text-white" aria-label="고른 말이 든 문장">
          {!node ? (
            <p className="text-gray-300">점을 눌러 보세요. 그 말이 실제로 어떤 문장에 쓰였는지 읽고 바구니에 담을 수 있어요.</p>
          ) : (
            <>
              <p className="text-[15px] font-semibold">「{node.text}」</p>
              <p className="mt-0.5 text-[12px] text-gray-300">
                문장 {node.count}개에 나왔어요{node.count > node.hits.length ? ` · 앞 ${node.hits.length}개` : ""}
              </p>
              {pairs.length ? (
                <div className="mt-2 flex flex-wrap gap-1">
                  {pairs.map((l) => {
                    const other = l.source === node.id ? l.target : l.source;
                    return (
                      <button key={other} type="button" onClick={() => setSelected(other)} title="이 말로 옮겨 가기" className="cursor-pointer rounded-full bg-[#454552] px-2 py-0.5 text-[12px] hover:bg-[#5a5a68]">
                        함께 나온 말: {other} · {l.count}번
                      </button>
                    );
                  })}
                </div>
              ) : null}
              <ol className="mt-3 flex flex-col gap-2">
                {node.hits.map((h) => {
                  const hit: MatchHit = { ...h, score: 0, sharedWords: node.forms, tfidfScore: 0, embeddingScore: null };
                  const placed = placedOf(hit);
                  return (
                    <li key={`${h.materialId}:${h.sentenceNumber}`} className={clsx("rounded-[12px] border-l-4 bg-[#343440] p-2.5", placed ? "border-[#59a14f]" : "border-[#D97757]")}>
                      <p className="leading-relaxed">
                        <Mark text={h.sentence} forms={node.forms} />
                      </p>
                      <p className="mt-1 truncate text-[11.5px] text-gray-300" title={byTitle.get(h.materialId)}>
                        {byTitle.get(h.materialId) ?? "자료"}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {baskets.map((b) => (
                          <button
                            key={b.key}
                            type="button"
                            aria-pressed={placed === b.key}
                            onClick={() => onPut(hit, b.key as B)}
                            className={clsx("cursor-pointer rounded-full border px-2 py-0.5 text-[11.5px]", placed === b.key ? "border-[#59a14f] bg-[#59a14f]/25 font-semibold" : "border-[#5a5a68] text-gray-200 hover:bg-[#454552]")}
                          >
                            {b.label}
                          </button>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
