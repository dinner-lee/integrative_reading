"use client";

import { focusWords } from "@/lib/tips";

export function SearchSuggestions({ topic, focus, questions, onSearch }: { topic: string; focus: string; questions: string; onSearch: (word: string) => void }) {
  const words = focusWords([topic, focus, questions].join(" "), 10);
  const aliases = /인공지능/i.test(topic + focus + questions) ? ["AI"] : /\bAI\b/i.test(topic + focus + questions) ? ["인공지능"] : [];
  const suggestions = [...new Set([...aliases, ...words])].filter((w) => w !== topic).slice(0, 10);
  const chip = "cursor-pointer rounded-full border border-line bg-paper px-2.5 py-1 text-xs hover:bg-accent/10";
  return <div className="space-y-2" data-testid="search-suggestions">
    {topic && <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-ink-3">우리 화제</span><button type="button" title={topic} className={chip} onClick={() => onSearch(topic)}>{topic}</button></div>}
    {suggestions.length > 0 && <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-ink-3">추천 검색어</span>{suggestions.map((w) => <button type="button" key={w} title={`${w} 검색`} className={chip} onClick={() => onSearch(w)}>{w}</button>)}</div>}
  </div>;
}
