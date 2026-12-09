"use client";

import { FileSpreadsheet, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client/api";
import { readTable } from "@/lib/client/sheet";
import {
  BIGKINDS_COLUMNS,
  MAX_IMPORT,
  PROVIDERS,
  bigkindsItems,
  guessBigkindsColumns,
  markDuplicates,
  type BigkindsKey,
  type ImportItem,
  type Provider,
} from "@/lib/keyword-import";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { Badge, Button, Field, Input, Notice, Spinner, clsx } from "../ui";
import type { Material } from "./types";

/** scaffold-config 에서 켠 출처만 칩으로 보인다 */
const SOURCES = (Object.keys(PROVIDERS) as Provider[]).filter((p) => SCAFFOLD_CONFIG.importSources.includes(p));

const COL_LABEL: Record<BigkindsKey, string> = { title: "제목", content: "본문", date: "일자", press: "언론사", writer: "기고자", url: "URL" };

/** 자료 모으기 › 키워드로 한꺼번에 불러오기 (네이버 뉴스 · KCI · RISS · 빅카인즈 엑셀) */
export function KeywordImport({ existing, onDone }: { existing: Material[]; onDone: (created: number, skipped: number) => void }) {
  const [provider, setProvider] = useState<Provider>(SOURCES[0] ?? "bigkinds");
  const [available, setAvailable] = useState<Record<string, boolean> | null>(null);
  const [q, setQ] = useState("");
  const [n, setN] = useState(50);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<(ImportItem & { dup: boolean })[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [table, setTable] = useState<string[][] | null>(null);
  const [cols, setCols] = useState<Record<BigkindsKey, number> | null>(null);

  useEffect(() => {
    api<{ available: Record<string, boolean> }>("/api/materials/search")
      .then((r) => setAvailable(r.available))
      .catch((e) => setError((e as Error).message));
  }, []);

  const locked = provider !== "bigkinds" && available !== null && !available[provider];

  function show(list: ImportItem[]) {
    const marked = markDuplicates(list, existing);
    setItems(marked);
    setPicked(new Set(marked.flatMap((it, i) => (it.dup ? [] : [i]))));
  }

  // 빅카인즈: 표나 열을 바꿀 때마다 미리보기를 다시 만든다
  function setColumns(t: string[][], c: Record<BigkindsKey, number>) {
    setTable(t);
    setCols(c);
    show(bigkindsItems(t, c).slice(0, MAX_IMPORT));
  }

  function choose(p: Provider) {
    setProvider(p);
    setItems(null);
    setTable(null);
    setError(null);
  }

  async function search() {
    if (!q.trim()) return setError("키워드를 적어 주세요.");
    setBusy(`${PROVIDERS[provider].label}에서 불러오는 중…`);
    setError(null);
    try {
      const p = new URLSearchParams({ provider, q: q.trim(), n: String(n) });
      if (from) p.set("from", from);
      if (to) p.set("to", to);
      const r = await api<{ items: ImportItem[] }>(`/api/materials/search?${p}`);
      show(r.items);
      if (!r.items.length) setError("찾은 자료가 없어요. 키워드나 기간을 바꿔 보세요.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function readFile(file: File) {
    setBusy("엑셀을 읽는 중…");
    setError(null);
    try {
      const t = await readTable(file);
      if (t.length < 2) throw new Error("머리글 아래에 자료 줄이 없어요.");
      setColumns(t, guessBigkindsColumns(t[0]));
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
      const r = await api<{ created: number; skipped: number }>("/api/materials/bulk", { method: "POST", json: { provider, keyword: provider === "bigkinds" ? "" : q.trim(), items: list } });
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
          const off = p !== "bigkinds" && available !== null && !available[p];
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
              {p === "bigkinds" ? <FileSpreadsheet size={14} /> : <Search size={14} />}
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

      {provider === "bigkinds" ? (
        <div className="space-y-3">
          <Notice>
            빅카인즈(bigkinds.or.kr)에서 뉴스를 검색한 뒤 「검색결과 다운로드」로 받은 엑셀(.xlsx)을 올려요. 열 이름은 자동으로 맞추고, 틀리면 아래에서 고를 수 있어요.
          </Notice>
          <input type="file" accept=".xlsx,.csv,.tsv" aria-label="빅카인즈 엑셀 파일" onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} className="block text-sm" />
          {table && cols ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {(Object.keys(BIGKINDS_COLUMNS) as BigkindsKey[]).map((k) => (
                <label key={k} className="text-[13px] text-ink-2">
                  {COL_LABEL[k]} 열
                  <select
                    value={cols[k]}
                    onChange={(e) => setColumns(table, { ...cols, [k]: Number(e.target.value) })}
                    className={clsx("mt-1 block w-full rounded-md bg-field px-2 py-1.5 text-sm text-ink", cols[k] < 0 && (k === "title" || k === "content") && "ring-2 ring-bad")}
                  >
                    <option value={-1}>(없음)</option>
                    {table[0].map((h, i) => (
                      <option key={i} value={i}>
                        {h || `${i + 1}번째 열`}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <form
          className="grid gap-3 sm:grid-cols-[1fr_7rem]"
          onSubmit={(e) => {
            e.preventDefault();
            search();
          }}
        >
          <Field label="키워드">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="예: 청소년 스마트폰 사용" disabled={locked} />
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
      )}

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
                      <div className="line-clamp-2 text-ink-3" title={it.content}>
                        {it.content}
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
