"use client";

import { useEffect, useState } from "react";
import { focusWords } from "@/lib/tips";

export function SearchSuggestions({ topic, focus, questions, onSearch }: { topic: string; focus: string; questions: string; onSearch: (word: string) => void }) {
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
  const suggestions = current?.suggestions ?? fallback;
  const chip = "cursor-pointer rounded-full border border-line bg-paper px-2.5 py-1 text-xs hover:bg-accent/10";
  return <div className="space-y-2" data-testid="search-suggestions">
    {topic && <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-ink-3">우리 화제</span><button type="button" title={topic} className={chip} onClick={() => onSearch(topic)}>{topic}</button></div>}
    {(suggestions.length > 0 || current) && <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-ink-3">추천 검색어 · AI</span>{suggestions.map((w) => <button type="button" key={w} title={`${w} 검색`} className={chip} onClick={() => onSearch(w)}>{w}</button>)}{current && !current.suggestions && <span className="text-xs text-ink-3">AI 추천 꺼짐</span>}</div>}
  </div>;
}
