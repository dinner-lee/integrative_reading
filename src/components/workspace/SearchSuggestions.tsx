"use client";

import { useEffect, useState } from "react";
import { focusWords } from "@/lib/tips";

export function SearchSuggestions({ topic, focus, questions, onPick }: { topic: string; focus: string; questions: string; onPick: (word: string) => void }) {
  const [result, setResult] = useState<{ key: string; suggestions: string[] | null } | null>(null);
  const key = JSON.stringify({ topic, focus, questions });
  useEffect(() => {
    if (![topic, focus, questions].some((value) => value.trim())) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch("/api/search-suggestions", { method: "POST", headers: { "Content-Type": "application/json" }, body: key, signal: controller.signal })
        .then((r) => r.json()).then((data: { suggestions?: string[] | null }) => setResult({ key, suggestions: data.suggestions ?? null }))
        .catch(() => { if (!controller.signal.aborted) setResult({ key, suggestions: null }); });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [key, topic, focus, questions]);
  const words = focusWords([topic, focus, questions].join(" "), 10);
  const aliases = /인공지능/i.test(topic + focus + questions) ? ["AI"] : /\bAI\b/i.test(topic + focus + questions) ? ["인공지능"] : [];
  const fallback = [...new Set([...aliases, ...words])].filter((w) => w !== topic).slice(0, 10);
  const current = result?.key === key ? result : null;
  const ai = current?.suggestions?.length ? current.suggestions : null;
  const suggestions = ai ?? fallback;
  const loading = !current && [topic, focus, questions].some((value) => value.trim());
  const chip = "cursor-pointer rounded-full border border-line bg-paper px-2.5 py-1 text-xs hover:bg-accent/10";
  return <div className="space-y-2" data-testid="search-suggestions" data-source={ai ? "ai" : current ? "rule" : "loading"}>
    {topic && <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-ink-3">우리 화제</span><button type="button" title={`${topic} — 검색 칸에 넣기`} className={chip} onClick={() => onPick(topic)}>{topic}</button></div>}
    {suggestions.length > 0 && <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-ink-3" title={ai ? "AI가 계획을 읽고 만든 검색어예요" : "계획 글에서 자주 나온 낱말이에요"}>{ai ? "추천 검색어 · AI" : "추천 낱말"}</span>{suggestions.map((w) => <button type="button" key={w} title={`${w} — 검색 칸에 넣기`} className={chip} onClick={() => onPick(w)}>{w}</button>)}{loading && <span className="text-xs text-ink-3">AI 추천 불러오는 중…</span>}{current && !ai && <span className="text-xs text-ink-3">AI 추천을 지금은 못 불러와요</span>}</div>}
  </div>;
}
