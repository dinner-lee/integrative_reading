"use client";

import { Search } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/client/api";
import { markDuplicates } from "@/lib/keyword-import";
import type { NewsHit } from "@/lib/news-search";
import { Badge, Button, Input, Notice, Spinner, clsx } from "../ui";
import type { Material } from "./types";

type Result = { title: string; chars: number; full: boolean; reason: string | null };

/** 자료 불러오기 › 🔎 뉴스 검색 — 키워드를 치면 바로 기사 목록, 고른 기사만 원문에서 본문을 가져와 추가한다. */
export function NewsSearch({ existing, onDone }: { existing: Material[]; onDone: (created: number, skipped: number, results: Result[]) => void }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<(NewsHit & { dup: boolean })[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    setBusy("기사를 찾는 중…");
    setError(null);
    try {
      const r = await api<{ items: NewsHit[] }>(`/api/materials/news?${new URLSearchParams({ q: q.trim() })}`);
      setItems(markDuplicates(r.items, existing));
      setPicked(new Set());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function add() {
    const list = items!.filter((_, i) => picked.has(i)).map((it) => ({ title: it.title, url: it.url, source: it.source, publishedAt: it.publishedAt, summary: it.summary }));
    setBusy(`원문에서 본문을 가져오는 중… (${list.length}건, 1초에 1건씩)`);
    setError(null);
    try {
      const r = await api<{ created: number; skipped: number; results: Result[] }>("/api/materials/news", { method: "POST", json: { keyword: q.trim(), items: list } });
      onDone(r.created, r.skipped, r.results);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const toggle = (i: number) => {
    const s = new Set(picked);
    if (s.has(i)) s.delete(i);
    else s.add(i);
    setPicked(s);
  };

  return (
    <div className="relative space-y-4">
      <form onSubmit={search} className="flex gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="예: 필터버블" aria-label="검색 키워드" maxLength={100} autoFocus />
        <Button type="submit" variant="primary" className="shrink-0 whitespace-nowrap" disabled={!!busy || !q.trim()}>
          <Search size={15} /> 찾기
        </Button>
      </form>
      <Notice>
        엑셀 없이 바로 찾아요(최대 20건). 고른 기사만 언론사 원문 페이지에서 본문을 가져와 <b>모둠 안에서 분석용으로만</b> 써요. 언론사가 막아 둔 곳(robots.txt)은 요약과 원문 링크만 들어가요. 글에 옮길 땐 출처를 밝혀요.
      </Notice>

      {error ? <Notice tone="bad">{error}</Notice> : null}
      {items && !items.length ? <Notice tone="warn">찾은 기사가 없어요. 다른 낱말로 찾아봐요.</Notice> : null}

      {items && items.length ? (
        <div>
          <p className="mb-2 text-sm text-ink-2">
            {items.length}건 중 {picked.size}건 골랐어요
          </p>
          <ul className="max-h-[46vh] divide-y divide-line overflow-auto rounded-lg border border-line text-[13px]">
            {items.map((it, i) => (
              <li key={it.url} className={clsx("flex gap-3 p-2.5", it.dup && "opacity-55")}>
                <input type="checkbox" className="mt-1" aria-label={`${it.title} 고르기`} checked={picked.has(i)} disabled={it.dup} onChange={() => toggle(i)} />
                <div className="min-w-0 flex-1">
                  <a href={it.url} target="_blank" rel="noreferrer" className="font-semibold text-ink hover:text-accent" title={it.title}>
                    {it.title}
                  </a>{" "}
                  {it.dup ? <Badge tone="warn">이미 있음</Badge> : null}
                  <div className="text-ink-3">{[it.source, it.publishedAt].filter(Boolean).join(" · ")}</div>
                  <div className="line-clamp-2 text-ink-2" title={it.summary}>
                    {it.summary}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex justify-end">
            <Button variant="primary" onClick={add} disabled={!picked.size || !!busy}>
              선택한 {picked.size}건 본문 가져와 추가
            </Button>
          </div>
        </div>
      ) : null}

      {busy ? (
        <div className="absolute inset-0 z-10 grid place-items-center rounded-lg bg-paper/70 backdrop-blur-[1px]" role="status">
          <span className="flex items-center gap-2 rounded-full bg-paper px-4 py-2 text-sm font-medium shadow">
            <Spinner /> {busy}
          </span>
        </div>
      ) : null}
    </div>
  );
}
