"use client";

import { Check, RotateCcw, Search, Square } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/client/api";
import { markDuplicates } from "@/lib/keyword-import";
import { MAX_NEWS, type NewsHit } from "@/lib/news-search";
import { Badge, Button, Input, Notice, Spinner, clsx } from "../ui";
import type { Material } from "./types";

type Result = { title: string; chars: number; full: boolean; reason: string | null; image?: string | null };
type Row = NewsHit & { dup: boolean };
type Done = Result & { skipped?: boolean; error?: string };
/** 본문 가져오기 진행: ids 순서대로 한 건씩. done[i] 가 있으면 끝난 건. */
type Run = { ids: number[]; done: Record<number, Done>; started: number; stop: boolean };
type State = { q: string; items: Row[] | null; picked: number[]; scroll: number; run: Run | null };
type OnDone = (created: number, skipped: number, results: Result[]) => void;

const EMPTY: State = { q: "", items: null, picked: [], scroll: 0, run: null };

/*
 * 창을 닫아도(컴포넌트가 사라져도) 검색 상태와 본문 가져오기가 이어지도록 모듈에 둔다.
 * 키(모둠·단계)마다 localStorage 에도 써서 새로고침 뒤에도 남는다. 「추가」가 끝나거나 「새로 검색」을 누를 때만 비운다.
 * ponytail: 같은 모둠을 두 탭에서 동시에 열면 마지막에 쓴 탭이 이긴다. 필요해지면 storage 이벤트로 맞춘다.
 */
const states = new Map<string, State>();
const subs = new Map<string, Set<() => void>>();
const doneCbs = new Map<string, OnDone>();
const running = new Set<string>();
const LS = (key: string) => `newsSearch:${key}`;

function read(key: string): State {
  if (!states.has(key)) {
    let s = EMPTY;
    try {
      const raw = localStorage.getItem(LS(key));
      if (raw) s = { ...EMPTY, ...JSON.parse(raw) };
    } catch {
      /* 저장소가 막히면 빈 상태로 */
    }
    states.set(key, s);
  }
  return states.get(key)!;
}

function write(key: string, patch: Partial<State> | ((s: State) => Partial<State>)) {
  const cur = read(key);
  const next = { ...cur, ...(typeof patch === "function" ? patch(cur) : patch) };
  states.set(key, next);
  try {
    if (!next.items && !next.q && !next.run) localStorage.removeItem(LS(key));
    else localStorage.setItem(LS(key), JSON.stringify(next));
  } catch {
    /* 꽉 찼거나 막힘 — 화면 상태는 그대로 유지 */
  }
  subs.get(key)?.forEach((f) => f());
}

function useNewsState(key: string) {
  return useSyncExternalStore(
    (f) => {
      if (!subs.has(key)) subs.set(key, new Set());
      subs.get(key)!.add(f);
      return () => subs.get(key)!.delete(f);
    },
    () => read(key),
    () => EMPTY,
  );
}

/** 고른 기사를 한 건씩 서버에 보낸다(서버가 원문을 1초에 1건씩 읽는다). 창이 닫혀도 계속 돈다. */
async function runAdd(key: string) {
  if (running.has(key)) return;
  running.add(key);
  try {
    for (;;) {
      const s = read(key);
      if (!s.run || !s.items) return;
      const next = s.run.ids.find((i) => !s.run!.done[i]);
      if (next === undefined || s.run.stop) break;
      const it = s.items[next];
      let d: Done;
      try {
        const r = await api<{ created: number; skipped: number; results: Result[] }>("/api/materials/news", {
          method: "POST",
          json: { keyword: s.q.trim(), items: [{ title: it.title, url: it.url, source: it.source, publishedAt: it.publishedAt, summary: it.summary, image: it.image }] },
        });
        d = r.results[0] ?? { title: it.title, chars: 0, full: false, reason: "이미 있음", skipped: true };
      } catch (e) {
        d = { title: it.title, chars: 0, full: false, reason: null, error: (e as Error).message };
      }
      write(key, (cur) => (cur.run ? { run: { ...cur.run, done: { ...cur.run.done, [next]: d } } } : {}));
    }
    const done = Object.values(read(key).run?.done ?? {});
    const ok = done.filter((d) => !d.skipped && !d.error);
    write(key, EMPTY);
    doneCbs.get(key)?.(ok.length, done.length - ok.length, ok);
  } finally {
    running.delete(key);
  }
}

/** 기사 썸네일. 그림이 없거나 깨지면 언론사 첫 글자 자리 그림. 그림은 주소로만 보여 주고 복사하지 않는다. */
export function NewsThumb({ src, label, size = 72, className }: { src?: string | null; label?: string | null; size?: number; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const style = { width: size, height: size * 0.75 };
  if (src && broken !== src)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- 언론사 그림 주소를 그대로 쓴다(next/image 원격 도메인을 미리 알 수 없음)
      <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(src)} style={style} className={clsx("shrink-0 rounded-lg bg-paper-2 object-cover", className)} />
    );
  return (
    <span aria-hidden style={{ ...style, fontSize: size * 0.3 }} className={clsx("grid shrink-0 place-items-center rounded-lg bg-accent/12 font-bold text-accent", className)}>
      {(label ?? "").trim().charAt(0) || "📰"}
    </span>
  );
}

/** 자료 불러오기 › 🔎 뉴스 검색 — 키워드를 치면 바로 기사 목록, 고른 기사만 원문에서 본문을 가져와 추가한다. */
export function NewsSearch({ existing, onDone, storeKey }: { existing: Material[]; onDone: OnDone; storeKey: string }) {
  const s = useNewsState(storeKey);
  const [busy, setBusy] = useState<string | null>(null);
  const [found, setFound] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastClick = useRef<number | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    doneCbs.set(storeKey, onDone);
  });
  // 새로고침으로 끊긴 가져오기는 남은 것부터 이어서
  useEffect(() => {
    if (read(storeKey).run) runAdd(storeKey);
  }, [storeKey]);
  // 다시 열면 목록 스크롤도 그 자리로
  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = read(storeKey).scroll;
  }, [storeKey, !!s.items]); // eslint-disable-line react-hooks/exhaustive-deps
  // 남은 시간 글자를 1초마다 다시 그린다
  useEffect(() => {
    if (!s.run) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [s.run]);

  const items = s.items;
  const picked = new Set(s.picked);
  const run = s.run;
  const selectable = items ? items.flatMap((it, i) => (it.dup ? [] : [i])) : [];
  const allOn = selectable.length > 0 && selectable.every((i) => picked.has(i));

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!s.q.trim() || run) return;
    setBusy("기사 찾는 중");
    setFound(0);
    setError(null);
    try {
      // 쪽(약 10건)마다 받아 진행률을 올린다. 20건이 차거나 더 없으면 멈춘다.
      const hits: NewsHit[] = [];
      const seen = new Set<string>();
      for (let page = 0; page < 5 && hits.length < MAX_NEWS; page++) {
        const r = await api<{ items: NewsHit[] }>(`/api/materials/news?${new URLSearchParams({ q: s.q.trim(), page: String(page) })}`);
        const fresh = r.items.filter((h) => !seen.has(h.url) && seen.add(h.url));
        if (!fresh.length) break;
        hits.push(...fresh);
        setFound(Math.min(hits.length, MAX_NEWS));
      }
      write(storeKey, { items: markDuplicates(hits.slice(0, MAX_NEWS), existing), picked: [], scroll: 0 });
      lastClick.current = null;
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
      setFound(null);
    }
  }

  function start() {
    const ids = s.picked.filter((i) => items?.[i] && !items[i].dup).sort((a, b) => a - b);
    if (!ids.length) return;
    setError(null);
    write(storeKey, { run: { ids, done: {}, started: Date.now(), stop: false } });
    runAdd(storeKey);
  }

  /** 체크 하나. ⇧ 를 누르고 누르면 앞에 누른 줄부터 여기까지 같은 상태로(이미 있음은 건너뜀). */
  function toggle(i: number, shift: boolean) {
    const on = !picked.has(i);
    const next = new Set(picked);
    const from = shift && lastClick.current !== null ? Math.min(lastClick.current, i) : i;
    const to = shift && lastClick.current !== null ? Math.max(lastClick.current, i) : i;
    for (let k = from; k <= to; k++) {
      if (items![k].dup) continue;
      if (on) next.add(k);
      else next.delete(k);
    }
    lastClick.current = i;
    write(storeKey, { picked: [...next] });
  }

  const current = run ? run.ids.find((i) => !run.done[i]) : undefined;
  // 가져오는 줄이 목록 밖에 있으면 보이게 굴린다
  useEffect(() => {
    if (current !== undefined) listRef.current?.querySelector(`[data-row="${current}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [current]);

  const doneN = run ? run.ids.filter((i) => run.done[i]).length : 0;
  const elapsed = run && now > run.started ? (now - run.started) / 1000 : 0;
  const per = doneN ? elapsed / doneN : 1.2;
  const left = run ? Math.max(0, Math.round((run.ids.length - doneN) * per)) : 0;

  return (
    <div className="relative space-y-4" data-testid="news-search">
      <form onSubmit={search} className="flex gap-2">
        <Input value={s.q} onChange={(e) => write(storeKey, { q: e.target.value })} placeholder="(예시) 필터버블" aria-label="검색 키워드" maxLength={100} autoFocus disabled={!!run} />
        <Button type="submit" variant="primary" className="shrink-0 whitespace-nowrap" disabled={!!busy || !!run || !s.q.trim()}>
          <Search size={15} /> 찾기
        </Button>
        {items || s.q ? (
          <Button
            type="button"
            className="shrink-0 whitespace-nowrap"
            disabled={!!run}
            title="검색어·결과·고른 것을 모두 지우고 처음부터"
            onClick={() => {
              write(storeKey, EMPTY);
              setError(null);
            }}
          >
            <RotateCcw size={14} /> 새로 검색
          </Button>
        ) : null}
      </form>
      {!items ? (
        <Notice>
          엑셀 없이 바로 찾아요(최대 20건). 고른 기사만 언론사 원문 페이지에서 본문을 가져와 <b>모둠 안에서 분석용으로만</b> 써요. 언론사가 막아 둔 곳(robots.txt)은 요약과 원문 링크만 들어가요. 글에 옮길 땐 출처를 밝혀요.
        </Notice>
      ) : null}

      {error ? <Notice tone="bad">{error}</Notice> : null}
      {items && !items.length ? <Notice tone="warn">찾은 기사가 없어요. 다른 낱말로 찾아봐요.</Notice> : null}

      {items && items.length ? (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm text-ink-2">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                aria-label="전체 선택"
                checked={allOn}
                disabled={!!run || !selectable.length}
                onChange={() => write(storeKey, { picked: allOn ? [] : selectable })}
              />
              전체 선택/해제
            </label>
            <span data-testid="news-picked">
              {items.length}건 중 <b className="text-ink">{picked.size}건</b> 골랐어요
              {items.length - selectable.length ? ` · 이미 있음 ${items.length - selectable.length}건` : ""}
              <span className="ml-2 text-[12px] text-ink-3">⇧ 누르고 클릭하면 범위로 골라요</span>
            </span>
          </div>
          <ul
            ref={listRef}
            onScroll={(e) => write(storeKey, { scroll: e.currentTarget.scrollTop })}
            className="max-h-[max(9rem,calc(90dvh-21rem))] divide-y divide-line overflow-auto rounded-lg border border-line text-[13px]"
          >
            {items.map((it, i) => {
              const d = run?.done[i];
              const inRun = run?.ids.includes(i);
              return (
                <li key={it.url} data-row={i} className={clsx("flex items-start gap-3 p-2.5", it.dup && "opacity-55", i === current && "bg-accent/6")}>
                  <input
                    type="checkbox"
                    className="mt-1 cursor-pointer"
                    aria-label={`${it.title} 고르기`}
                    checked={picked.has(i)}
                    disabled={it.dup || !!run}
                    onChange={(e) => toggle(i, (e.nativeEvent as MouseEvent).shiftKey)}
                  />
                  <NewsThumb src={it.image} label={it.source} />
                  <div className="min-w-0 flex-1">
                    <a href={it.url} target="_blank" rel="noreferrer" className="font-semibold text-ink hover:text-accent" title={it.title}>
                      {it.title}
                    </a>{" "}
                    {it.dup ? <Badge tone="warn">이미 있음</Badge> : null}
                    {d ? (
                      d.error ? (
                        <Badge tone="bad">실패</Badge>
                      ) : d.skipped ? (
                        <Badge tone="warn">이미 있음</Badge>
                      ) : d.full ? (
                        <Badge tone="ok">
                          <Check size={12} /> 본문 {d.chars.toLocaleString()}자
                        </Badge>
                      ) : (
                        <span title={d.reason ?? undefined}>
                          <Badge tone="warn">요약만</Badge>
                        </span>
                      )
                    ) : i === current ? (
                      <span className="inline-flex items-center gap-1 text-[12px] text-accent">
                        <Spinner /> 가져오는 중
                      </span>
                    ) : inRun ? (
                      <span className="text-[12px] text-ink-3">대기</span>
                    ) : null}
                    <div className="text-ink-3">{[it.source, it.publishedAt].filter(Boolean).join(" · ")}</div>
                    <div className="line-clamp-2 text-ink-2" title={it.summary}>
                      {it.summary}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          {/* 낮은 화면에서도 단추가 창 안에 보이게 아래에 붙인다(목록만 스크롤) */}
          <div className="sticky bottom-0 z-10 mt-3 pt-1">
            {run ? (
              <div className="space-y-1.5" role="status" data-testid="news-progress">
                <div className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="min-w-0 truncate">
                    <b>
                      본문 가져오는 중 {Math.min(doneN + 1, run.ids.length)}/{run.ids.length}
                    </b>
                    {current !== undefined ? (
                      <span className="text-ink-2">
                        {" "}
                        — {items[current].source ? `${items[current].source} ` : ""}‘{items[current].title}’
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-ink-3">{run.stop ? "멈추는 중…" : `약 ${left}초 남음`}</span>
                  <Button className="shrink-0" disabled={run.stop} onClick={() => write(storeKey, (c) => (c.run ? { run: { ...c.run, stop: true } } : {}))}>
                    <Square size={13} /> 멈추기
                  </Button>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-line" aria-hidden>
                  <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${Math.round((doneN / run.ids.length) * 100)}%` }} />
                </div>
                <p className="text-[12px] text-ink-3">1초에 1건씩 가져와요. 창을 닫아도 계속 가져오고, 멈추면 지금까지 가져온 것만 들어가요.</p>
              </div>
            ) : (
              <div className="flex justify-end">
                <Button variant="primary" onClick={start} disabled={!picked.size || !!busy}>
                  선택한 {picked.size}건 본문 가져와 추가
                </Button>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {busy ? (
        <div className="absolute inset-0 z-20 grid place-items-center rounded-lg bg-paper/70 backdrop-blur-[1px]" role="status">
          <span className="w-72 space-y-2 rounded-2xl bg-paper px-4 py-3 text-sm font-medium shadow" data-testid="news-search-progress">
            <span className="flex items-center gap-2">
              <Spinner /> {busy}
              {found !== null ? (
                <span className="ml-auto tabular-nums text-ink-2">
                  {found}/{MAX_NEWS}건 ({Math.round((found / MAX_NEWS) * 100)}%)
                </span>
              ) : null}
            </span>
            {found !== null ? (
              <span className="block h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
                <span className="block h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.max(4, (found / MAX_NEWS) * 100)}%` }} />
              </span>
            ) : null}
          </span>
        </div>
      ) : null}
    </div>
  );
}
