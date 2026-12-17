"use client";

/* eslint-disable react-hooks/set-state-in-effect */

import { useEffect, useRef, useState } from "react";
import { Collapse } from "../../ui";
import { BasketAddButton } from "./BasketPicker";
import { BASKETS, type BasketKey } from "./Analyze2Stage";
import { useTopWords } from "./useTopWords";

export function OwnMaker({ viewerId, materialIds, personal, onPut }: { viewerId: string; materialIds: string[]; personal: boolean; onPut: (text: string, b: BasketKey) => void }) {
  const storageKey = `ownmaker:${viewerId}`;
  const [text, setText] = useState("");
  const [more, setMore] = useState(false);
  const [notice, setNotice] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { words, loading } = useTopWords(materialIds, personal, true, 12);
  useEffect(() => { try { setText(localStorage.getItem(storageKey) ?? ""); } catch { setText(""); } }, [storageKey]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const change = (value: string) => { setText(value); try { localStorage.setItem(storageKey, value); } catch { /* 저장 실패 무시 */ } };
  const insert = (word: string) => {
    const el = input.current;
    const start = el?.selectionStart ?? text.length, end = el?.selectionEnd ?? text.length;
    const next = (text.slice(0, start) + word + text.slice(end)).slice(0, 300);
    change(next);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(Math.min(start + word.length, next.length), Math.min(start + word.length, next.length)); });
  };
  const chip = (word: string, i: number) => <button key={`${word}-${i}`} type="button" data-testid="own-top-chip" onClick={() => insert(word)} className="cursor-pointer rounded-full bg-accent-soft px-3.5 py-1.5 text-sm text-ink hover:bg-paper-2">{word}</button>;
  return <div data-testid="own-make" className="mt-4 rounded-2xl border border-line p-3.5">
    <h3 className="font-bold">✍️ 직접 만들기</h3>
    <p className="mt-1 text-sm text-ink-2">문장을 직접 쓰거나 낱말을 눌러 힌트로 삼아 내 말로 한 문장을 써 보세요. 문장 재료 바구니에 담아 조직하기에서 써요</p>
    <p className="mt-3 text-sm font-semibold">낱말 지도에서 많이 나온 낱말</p>
    {loading ? <p className="mt-1 text-sm text-ink-3">낱말 불러오는 중…</p> : !words.length ? <p className="mt-1 text-sm text-ink-3">아직 낱말이 없어요 — 자료가 더 있으면 나와요</p> : <div className="mt-1.5"><div className="flex flex-wrap gap-1.5">{words.slice(0, 3).map(chip)}</div><Collapse open={more}><div className="flex flex-wrap gap-1.5 pt-1.5">{words.slice(3).map((w, i) => chip(w, i + 3))}</div></Collapse>{words.length > 3 ? <button type="button" data-testid="own-top-more" aria-expanded={more} onClick={() => setMore(!more)} className="mt-1.5 cursor-pointer rounded-full px-3.5 py-1 text-sm text-ink-2 hover:bg-paper-2">{more ? "접기 ▴" : "더 보기 ▾"}</button> : null}</div>}
    <textarea ref={input} data-testid="own-make-text" rows={2} maxLength={300} value={text} onChange={(e) => change(e.target.value)} onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && text.trim()) { e.preventDefault(); picker.current?.querySelector("button")?.click(); } }} className="mt-3 block w-full rounded-xl border border-line bg-surface px-3.5 py-2 text-sm [field-sizing:content]" placeholder="내 말로 한 문장을 써 보세요" />
    <div className="mt-2 flex flex-wrap items-center gap-1.5" ref={picker}><BasketAddButton options={BASKETS} value={undefined} testId="own-make-put" disabled={!text.trim()} title={!text.trim() ? "먼저 문장을 써요" : "문장 재료 바구니를 골라요"} onPick={(b) => { if (!text.trim()) return; onPut(text.trim(), b); change(""); setNotice(true); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => setNotice(false), 2000); }} />{notice ? <span role="status" className="text-sm text-ink-2">🧺 담았어요</span> : null}</div>
  </div>;
}
