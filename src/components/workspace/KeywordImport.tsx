"use client";

import { stripFooter } from "@/lib/material-preview";

import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client/api";
import { MAX_IMPORT, PROVIDERS, markDuplicates, type ImportItem, type Provider } from "@/lib/keyword-import";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { Badge, Button, Field, Input, Notice, Spinner, clsx } from "../ui";
import type { Material } from "./types";
import { SearchSuggestions } from "./SearchSuggestions";

/** scaffold-config 에서 켠 출처만 칩으로 보인다 */
const SOURCES = (Object.keys(PROVIDERS) as Provider[]).filter((p) => SCAFFOLD_CONFIG.importSources.includes(p));

/** 자료 모으기 › 뉴스 기사 검색 (네이버 뉴스 · KCI · RISS — 키가 필요해서 지금은 숨김) */
export function KeywordImport({ existing, onDone, topic = "", focus = "", questions = "", storeKey = "default" }: { existing: Material[]; onDone: (created: number, skipped: number) => void; topic?: string; focus?: string; questions?: string; storeKey?: string }) {
  const [provider, setProvider] = useState<Provider>(SOURCES[0] ?? "naver");
  const [available, setAvailable] = useState<Record<string, boolean> | null>(null);
  const [q, setQ] = useState("");
  const [n, setN] = useState(50);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<(ImportItem & { dup: boolean })[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  type History = { q: string; provider: Provider; from: string; to: string; n: number; items: ImportItem[]; at: number }[];
  const [history, setHistory] = useState<History>([]);
  const [undo, setUndo] = useState<History | null>(null);
  useEffect(() => { const t = window.setTimeout(() => { try { setHistory(JSON.parse(localStorage.getItem(`keywordHistory:${storeKey}`) || "[]")); } catch { /* 저장소가 막히면 빈 목록 */ } }, 0); return () => window.clearTimeout(t); }, [storeKey]);
  function saveHistory(next: History) { setHistory(next); try { localStorage.setItem(`keywordHistory:${storeKey}`, JSON.stringify(next)); } catch { /* 화면에서는 유지 */ } }
  function removeHistory(next: History) { setUndo(history); saveHistory(next); window.setTimeout(() => setUndo(null), 5000); }

  useEffect(() => {
    api<{ available: Record<string, boolean> }>("/api/materials/search")
      .then((r) => setAvailable(r.available))
      .catch((e) => setError((e as Error).message));
  }, []);

  const locked = available !== null && !available[provider];

  function show(list: ImportItem[]) {
    const marked = markDuplicates(list, existing);
    setItems(marked);
    setPicked(new Set(marked.flatMap((it, i) => (it.dup ? [] : [i]))));
  }

  function choose(p: Provider) {
    setProvider(p);
    setItems(null);
    setError(null);
  }

  async function search(selected = q) {
    if (!selected.trim()) return setError("키워드를 적어 주세요.");
    setBusy(`${PROVIDERS[provider].label}에서 불러오는 중…`);
    setError(null);
    try {
      const p = new URLSearchParams({ provider, q: selected.trim(), n: String(n) });
      if (from) p.set("from", from);
      if (to) p.set("to", to);
      const r = await api<{ items: ImportItem[] }>(`/api/materials/search?${p}`);
      show(r.items);
      saveHistory([{ q: selected.trim(), provider, from, to, n, items: r.items, at: Date.now() }, ...history.filter((h) => !(h.q.replace(/\s/g, "") === selected.replace(/\s/g, "") && h.provider === provider && h.from === from && h.to === to && h.n === n))].slice(0, 20));
      if (!r.items.length) setError("찾은 자료가 없어요. 키워드나 기간을 바꿔 보세요.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function add() {
    if (!items) return;
    const list = items.filter((_, i) => picked.has(i)).map((it) => ({ title: it.title, content: it.content, url: it.url, source: it.source, publishedAt: it.publishedAt, mediaType: it.mediaType }));
    setBusy(`${list.length}개 자료를 추가하는 중…`);
    setError(null);
    try {
      const r = await api<{ created: number; skipped: number }>("/api/materials/bulk", { method: "POST", json: { provider, keyword: q.trim(), items: list } });
      onDone(r.created, r.skipped);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const allOn = useMemo(() => !!items && items.length > 0 && picked.size === items.length, [items, picked]);

  return (
    <div className="relative space-y-4" data-testid="keyword-import">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="출처">
        {SOURCES.map((p) => {
          const off = available !== null && !available[p];
          return (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={provider === p}
              onClick={() => choose(p)}
              title={off ? `관리자가 키를 넣어야 해요. ${PROVIDERS[p].keyHelp}` : undefined}
              className={clsx(
                "pressable flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium",
                provider === p ? "border-accent bg-accent/10 text-ink" : "border-line text-ink-2 hover:text-ink",
                off && "opacity-45",
              )}
            >
              <Search size={14} />
              {PROVIDERS[p].label}
              {off ? <span className="text-[11px]">· 키 없음</span> : null}
            </button>
          );
        })}
      </div>

      {locked ? (
        <Notice tone="warn">
          <b>관리자가 키를 넣어야 해요.</b> {PROVIDERS[provider].keyHelp}
          <br />
          <span className="text-[13px]">서버의 .env.local 에 {PROVIDERS[provider].env.join(", ")} 를 넣으면 켜져요. (안내: docs/자료불러오기_키발급.md)</span>
        </Notice>
      ) : null}

      <form
        className="grid gap-3 sm:grid-cols-[1fr_7rem]"
        onSubmit={(e) => {
          e.preventDefault();
          search();
        }}
      >
        <Field label="키워드">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="(예시) 청소년 스마트폰 사용" disabled={locked} />
        </Field>
        <Field label={`개수(최대 ${MAX_IMPORT})`}>
          <Input type="number" min={1} max={MAX_IMPORT} value={n} onChange={(e) => setN(Math.min(MAX_IMPORT, Math.max(1, Number(e.target.value) || 1)))} disabled={locked} />
        </Field>
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
          <Field label="기간(선택)">
            <span className="flex items-center gap-2">
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="시작일" disabled={locked} className="w-40" />
              ~
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="끝일" disabled={locked} className="w-40" />
            </span>
          </Field>
          <Button type="submit" variant="primary" disabled={locked || !!busy}>
            <Search size={15} /> 불러오기
          </Button>
        </div>
      </form>

      <SearchSuggestions topic={topic} focus={focus} questions={questions} onPick={(word) => setQ((cur) => (cur.split(/\s+/).includes(word) ? cur : `${cur.trim()} ${word}`.trim()))} />

      {history.length > 0 || undo ? <div className="space-y-2 text-xs"><div className="flex gap-3"><b>최근 검색</b>{undo ? <button type="button" className="cursor-pointer text-accent" onClick={() => { saveHistory(undo); setUndo(null); }}>되돌리기</button> : <button type="button" className="cursor-pointer" onClick={() => removeHistory([])}>전체 지우기</button>}</div><div className="flex flex-wrap gap-2">{history.map((h, i) => <span key={`${h.q}-${i}`} className="inline-flex rounded-full border border-line"><button type="button" title={`${PROVIDERS[h.provider].label} · ${h.from || "전체"} ~ ${h.to || "전체"}`} className="cursor-pointer px-2 py-1" onClick={() => { setQ(h.q); setProvider(h.provider); setFrom(h.from); setTo(h.to); setN(h.n); if (Date.now() - h.at < 86400000) { show(h.items); setError(null); } else setError("저장된 결과가 만료됐어요. 불러오기를 눌러 다시 검색해 주세요."); }}>{h.q}</button><button type="button" className="cursor-pointer px-2" aria-label={`${h.q} 지우기`} onClick={() => removeHistory(history.filter((_, index) => index !== i))}>✕</button></span>)}</div></div> : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}

      {items && items.length ? (
        <div>
          <div className="mb-2 flex items-center justify-between text-sm text-ink-2">
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={allOn} onChange={() => setPicked(allOn ? new Set() : new Set(items.map((_, i) => i)))} />
              전체 선택 ({items.length}개 중 {picked.size}개, 이미 있는 자료 {items.filter((x) => x.dup).length}개)
            </label>
          </div>
          <div className="max-h-[42vh] overflow-auto rounded-lg border border-line">
            <table className="w-full text-left text-[13px]">
              <thead className="sticky top-0 bg-paper-2 text-ink-2">
                <tr>
                  <th className="w-8 p-2" />
                  <th className="p-2">제목 · 내용</th>
                  <th className="w-36 p-2">출처</th>
                  <th className="w-24 p-2">날짜</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, i) => (
                  <tr key={i} className={clsx("border-t border-line align-top", it.dup && "opacity-55")}>
                    <td className="p-2">
                      <input
                        type="checkbox"
                        aria-label={`${it.title} 고르기`}
                        checked={picked.has(i)}
                        onChange={() => {
                          const s = new Set(picked);
                          if (s.has(i)) s.delete(i);
                          else s.add(i);
                          setPicked(s);
                        }}
                      />
                    </td>
                    <td className="p-2">
                      <div className="font-semibold text-ink">
                        {it.url ? (
                          <a href={it.url} target="_blank" rel="noreferrer" className="hover:text-accent" title={it.title}>
                            {it.title}
                          </a>
                        ) : (
                          it.title
                        )}{" "}
                        {it.dup ? <Badge tone="warn">이미 있음</Badge> : null}
                      </div>
                      <div className="line-clamp-2 text-ink-3" title={stripFooter(it.content)}>
                        {stripFooter(it.content)}
                      </div>
                    </td>
                    <td className="p-2 text-ink-2">{it.source ?? "-"}</td>
                    <td className="p-2 text-ink-2">{it.publishedAt ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex justify-end">
            <Button variant="primary" onClick={add} disabled={!picked.size || !!busy}>
              선택한 {picked.size}개 자료로 추가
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
