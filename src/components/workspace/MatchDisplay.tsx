"use client";

import { useSyncExternalStore } from "react";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";

export type MatchHit = { materialId: string; sentenceNumber: number; sentence: string; score: number; sharedWords: string[]; tfidfScore: number; embeddingScore: number | null };
export type MatchResult = { top: MatchHit[]; materials: Record<string, MatchHit> };

const subscribe = () => () => {};

export function useMatchSettings() {
  const search = useSyncExternalStore(subscribe, () => window.location.search, () => "");
  const params = new URLSearchParams(search);
  const mode = params.get("matchMode");
  const view = params.get("matchView");
  return { mode: mode === "tfidf" || mode === "hybrid" || mode === "emb" ? mode : SCAFFOLD_CONFIG.matchMode,
    view: view === "words" || view === "plain" ? view : SCAFFOLD_CONFIG.matchView };
}

export function MatchDisplay({ hit, view }: { hit: MatchHit; view: "words" | "plain" }) {
  return <div className="mt-1 space-y-1">
    <p>{hit.sentence}</p>
    <div className="flex items-center gap-2"><span className="whitespace-nowrap">가까움</span><progress className="min-w-0" max={1} value={Math.max(0, Math.min(1, hit.score))} aria-label="문장 가까움" /></div>
    {view === "words" ? <div className="flex flex-wrap gap-1">{hit.sharedWords?.map((word) => <span className="rounded bg-blue-100 px-2" key={word}>겹친 낱말: {word}</span>)}{hit.embeddingScore != null && hit.embeddingScore > hit.tfidfScore ? <span className="rounded bg-violet-100 px-2">뜻이 비슷함</span> : null}</div> : null}
  </div>;
}
