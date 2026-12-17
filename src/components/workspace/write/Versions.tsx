"use client";

import { LiveMap } from "@liveblocks/client";
import { nanoid } from "nanoid";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { track } from "@/lib/client/logger";
import type { PairRow } from "@/lib/pairs";
import { Button, Modal, clsx } from "../../ui";
import { useMutation, useStorage } from "../live";
import { useToast } from "../../toast";

/*
 * 표현하기 「버전」(12/17 사장님): 글(base field)마다 여러 종이를 쌓는다. 첫 종이 = 원래 글 칸(base) 그대로라 예전 글은 그대로 남는다.
 * 새 종이의 글 칸 = `${base}~${id}`(같은 방의 Yjs 글 칸 하나 더), 제목은 원래 쓰던 titles 지도에 같이 둔다.
 * 종이 목록·지움 표시 = 방 저장소 writeVersions[base](JSON 글자), 템플릿 탭에서 고친 줄 = writeTpl[종이 field](JSON). DB 칸은 늘리지 않는다.
 */
export type Version = { id: string; at: number; trashed?: number };
export const versionField = (base: string, id: string) => (id === "0" ? base : `${base}~${id}`);
const parse = <T,>(raw: string | undefined, fallback: T): T => { try { return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; } };

export function useVersions(base: string) {
  const raw = useStorage((root) => root.writeVersions?.[base]);
  const titles = useStorage((root) => root.titles ?? null);
  const list = useMemo(() => [{ id: "0", at: 0 } as Version, ...parse<Version[]>(raw, []).filter((v) => v.id !== "0")], [raw]);
  const save = useMutation(({ storage }, next: Version[]) => {
    let m = storage.get("writeVersions");
    if (!m) { m = new LiveMap<string, string>(); storage.set("writeVersions", m); }
    m.set(base, JSON.stringify(next.filter((v) => v.id !== "0")));
  }, [base]);
  const setTitle = useMutation(({ storage }, field: string, title: string) => {
    let m = storage.get("titles");
    if (!m) { m = new LiveMap<string, string>(); storage.set("titles", m); }
    m.set(field, title);
  }, []);
  const titleOf = (id: string) => (titles?.[versionField(base, id)] ?? "").trim();
  /** 같은 제목이 있으면 「제목 (1)」「제목 (2)」 */
  const uniqueTitle = (t: string) => {
    const taken = new Set(list.filter((v) => !v.trashed).map((v) => titleOf(v.id) || "제목 없는 글"));
    const stem = (t || "제목 없는 글").replace(/\s\(\d+\)$/, "");
    if (!taken.has(stem)) return stem;
    for (let n = 1; ; n++) if (!taken.has(`${stem} (${n})`)) return `${stem} (${n})`;
  };
  const add = (title: string) => {
    const id = nanoid(8);
    save([...list, { id, at: Date.now() }]);
    setTitle(versionField(base, id), uniqueTitle(title));
    track("write.version_add", {}, { stage: "write" });
    return id;
  };
  const setTrashed = (id: string, on: boolean) => { if (id === "0") return; save(list.map((v) => (v.id === id ? { ...v, trashed: on ? Date.now() : undefined } : v))); };
  return { list, live: list.filter((v) => !v.trashed), trash: list.filter((v) => v.trashed), titleOf, add, rename: (id: string, t: string) => setTitle(versionField(base, id), t.slice(0, 80)), setTrashed };
}

/** 템플릿 줄: 조직하기 주장·근거 바구니의 줄마다 주장 → 근거들 → 이음말 */
type Line = { key: string; label: string; text: string };
export function templateLines(rows: readonly PairRow[]): Line[] {
  return rows.flatMap((r, i) => [
    { key: `${r.id}:claim`, label: `${i + 1}번 아이디어 문단 · 주장`, text: r.claim },
    ...r.evidence.map((e, j) => ({ key: `${r.id}:ev:${e.materialId}:${e.sentenceNo}`, label: `근거 ${j + 1}`, text: e.sentence })),
    { key: `${r.id}:link`, label: "이음말", text: r.link },
  ]).filter((l) => l.text.trim() || l.key.endsWith(":claim"));
}
/** 아이디어 문단 하나의 문장들(고친 뒤). k = 원래 줄 key 또는 새로 넣은 문장 id, o = 원래 글(새 문장은 없음) */
export type TplSentence = { k: string; t: string; o?: string };
type TplStore = Record<string, { list: { k: string; t: string }[]; del?: string[] }>;
/** 저장된 고침 + 조직하기의 지금 문장(뒤에 새로 생긴 근거는 끝에 붙인다, 뺀 것은 빼 둔다) */
export function mergeParagraph(row: PairRow, saved: TplStore[string] | undefined): TplSentence[] {
  const base = templateLines([row]).map((l) => ({ k: l.key, t: l.text, o: l.text }));
  if (!saved) return base.filter((x) => x.t.trim());
  const orig = new Map(base.map((b) => [b.k, b.t]));
  const del = new Set(saved.del ?? []);
  const seen = new Set(saved.list.map((x) => x.k));
  return [...saved.list.filter((x) => !del.has(x.k)).map((x) => ({ k: x.k, t: x.t, o: orig.get(x.k) })), ...base.filter((b) => !seen.has(b.k) && !del.has(b.k) && b.t.trim())];
}
export function useTemplate(field: string) {
  const rows = useStorage((root) => (root.pairs ?? []) as readonly PairRow[]);
  const raw = useStorage((root) => root.writeTpl?.[field]);
  const store = useMemo(() => { const v = parse<TplStore>(raw, {}); return v && typeof v === "object" && !Array.isArray(v) && Object.values(v).every((x) => x && Array.isArray((x as { list?: unknown }).list)) ? v : {}; }, [raw]);
  const save = useMutation(({ storage }, next: TplStore) => {
    let m = storage.get("writeTpl");
    if (!m) { m = new LiveMap<string, string>(); storage.set("writeTpl", m); }
    m.set(field, JSON.stringify(next));
  }, [field]);
  const paragraphs = rows.map((r) => ({ row: r, sentences: mergeParagraph(r, store[r.id]) })).filter((p) => p.sentences.length);
  const lines = paragraphs.flatMap((p) => p.sentences);
  /** 문단 하나를 통째로 바꿔 저장(지운 원래 문장은 del 에 남겨 다시 안 생기게) */
  const setParagraph = (row: PairRow, list: TplSentence[]) => {
    const before = mergeParagraph(row, store[row.id]);
    const gone = before.filter((b) => b.o !== undefined && !list.some((x) => x.k === b.k)).map((b) => b.k);
    const keep = new Set(list.map((x) => x.k)); // 되살린 문장(⌘Z)은 뺀 목록에서도 빼 준다
    save({ ...store, [row.id]: { list: list.map(({ k, t }) => ({ k, t })), del: [...new Set([...(store[row.id]?.del ?? []), ...gone])].filter((k) => !keep.has(k)) } });
  };
  /** 빈 종이로 가져가는 글: 아이디어 문단마다 한 문단 */
  const plain = () => paragraphs.map((p) => p.sentences.map((x) => x.t.trim()).filter(Boolean).join(" ")).filter(Boolean).join("\n\n");
  return { rows, paragraphs, lines, store, setParagraph, plain };
}

const utf8 = (s: string) => new TextEncoder().encode(s).length;
/** 한 문장이 길다고 표시하는 기준(세특 검토 사이트와 같은 350B) */
const SENT_MAX_B = 350;

/**
 * 「조직하기 (템플릿 적용)」(12/17 사장님 「생기부 검수 사이트랑 똑같이」): 아이디어(주장) 하나 = 한 문단, 문장이 이어 붙은 글.
 * 문장을 누르면 그 아래 고치기 칸(⌘Enter 저장 · Esc 취소 · 다 지우고 저장 = 빼기, 바이트 표시), 문장 사이 붉은 블록(+) = 그 자리에 새 문장,
 * 문장에 오른쪽 클릭 = 그 문장이 골라진 것처럼 바탕이 바뀌고 메뉴(고치기 · 이 문장 빼기 · 원래대로). 빼기·고치기는 ⌘Z 로 되돌린다.
 */
export function TemplateView({ field, editable }: { field: string; editable: boolean }) {
  const t = useTemplate(field);
  const toast = useToast();
  const [edit, setEdit] = useState<{ row: string; k: string; text: string; isNew?: boolean } | null>(null);
  const [menu, setMenu] = useState<{ row: string; k: string; x: number; y: number } | null>(null);
  const undo = useRef<{ row: PairRow; list: TplSentence[] }[]>([]);
  useEffect(() => {
    if (!menu) return;
    const c = () => setMenu(null), k = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    window.addEventListener("pointerdown", c); window.addEventListener("keydown", k);
    return () => { window.removeEventListener("pointerdown", c); window.removeEventListener("keydown", k); };
  }, [menu]);
  const apply = (row: PairRow, list: TplSentence[]) => { undo.current.push({ row, list: mergeParagraph(row, t.store[row.id]) }); t.setParagraph(row, list); track("write.template_edit", {}, { stage: "write" }); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.key.toLowerCase() !== "z" || (el && /^(INPUT|TEXTAREA)$/.test(el.tagName)) || el?.isContentEditable) return;
      const last = undo.current.pop(); if (!last) return;
      e.preventDefault(); t.setParagraph(last.row, last.list);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [t]);
  if (!t.paragraphs.length) return <p className="rounded-xl bg-paper-2 px-4 py-6 text-center text-sm text-ink-3" data-testid="tpl-empty">조직하기 「주장·근거 바구니」에 넣은 문장이 아직 없어요. 조직하기에서 아이디어 문단을 채우면 여기에 문단으로 나와요.</p>;
  const save = (row: PairRow, list: TplSentence[], k: string, text: string, isNew?: boolean) => {
    const v = text.replace(/\s+/g, " ").trim();
    const i = list.findIndex((x) => x.k === k);
    if (!v) { if (!isNew) { apply(row, list.filter((x) => x.k !== k)); toast({ message: "문장을 뺐어요. ⌘Z 로 되돌릴 수 있어요." }); } }
    else if (isNew) apply(row, [...list.slice(0, Number(k.split("@")[1])), { k: `n${nanoid(7)}`, t: v }, ...list.slice(Number(k.split("@")[1]))]);
    else if (i >= 0 && list[i].t !== v) apply(row, list.map((x) => (x.k === k ? { ...x, t: v } : x)));
    setEdit(null);
  };
  return (
    <div data-testid="tpl-view" className="rounded-xl bg-[oklch(99.5%_0.005_250)] px-6 py-6 sm:px-10" style={{ fontFamily: '"Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif' }}>
      <p className="mb-3 text-[13px] text-ink-3">문장을 누르면 고쳐 써요 · 문장 사이 <span className="inline-block h-3.5 w-3 rounded-[3px] bg-[#e03131] align-middle" /> 를 누르면 그 자리에 새 문장 · 문장에 오른쪽 클릭 = 빼기 · ⌘Z 되돌리기</p>
      {t.paragraphs.map(({ row, sentences }, pi) => {
        const total = utf8(sentences.map((x) => x.t).join(" "));
        const gap = (at: number) => editable ? <button key={`g${at}`} type="button" data-tpl-gap={`${row.id}@${at}`} onClick={() => setEdit({ row: row.id, k: `new@${at}`, text: "", isNew: true })} aria-label="여기에 문장 넣기" title="여기에 새 문장 넣기" className="mx-[3px] inline-block h-[18px] w-[12px] cursor-pointer rounded-[3px] bg-[#e03131]/80 align-[-3px] text-[0px] transition-[width,background] duration-150 hover:w-[22px] hover:bg-[#e03131]" /> : null;
        const editor = edit && edit.row === row.id ? (
          <div className="sent-edit my-2.5 rounded-lg border border-[#d7dce4] border-l-4 border-l-[#1e9e55] bg-[#f7fcf9] p-3.5" data-testid="tpl-edit">
            <p className="mb-2 text-[13px] font-bold text-[#0b5c32]">{edit.isNew ? "✏️ 새 문장 넣기" : "✏️ 문장 고치기"}</p>
            <textarea autoFocus rows={3} defaultValue={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(row, sentences, edit.k, (e.target as HTMLTextAreaElement).value, edit.isNew); } else if (e.key === "Escape") { e.preventDefault(); setEdit(null); } }}
              placeholder="문장을 쓴 뒤 ⌘Enter 로 저장 · 다 지우고 저장하면 「이 문장 빼기」 · Esc 로 취소" aria-label="문장 고치기"
              className="w-full rounded-md border border-[#c9ced6] bg-white p-2 text-[16px] leading-relaxed outline-none focus:border-[#1e9e55]" />
            <p className="mt-2 text-[13px] text-[#44506a]">이 문장 <mark className={clsx("rounded-[3px] px-1.5 font-bold", utf8(edit.text) >= SENT_MAX_B ? "bg-[#ffb3b3] text-[#7a0000]" : "bg-[#fff07a] text-[#3b3200]")}>{utf8(edit.text.trim())}B</mark> · 문단 합계 {total.toLocaleString("en-US")}B</p>
            <div className="mt-2 flex justify-end gap-2"><Button variant="ghost" onClick={() => setEdit(null)}>취소 (Esc)</Button><Button variant="primary" data-testid="tpl-save" onClick={() => save(row, sentences, edit.k, edit.text, edit.isNew)}>저장 (⌘Enter)</Button></div>
          </div>
        ) : null;
        return (
          <section key={row.id} className={clsx(pi > 0 && "mt-10 border-t border-[oklch(79%_0.011_250)] pt-6")} data-tpl-para={row.id}>
            <h3 className="mb-3 text-[16px] font-bold leading-relaxed text-[oklch(46%_0.18_264)]">{pi + 1}번 아이디어 문단 <span className="ml-2 text-[12px] font-normal text-ink-3">{total.toLocaleString("en-US")}B</span></h3>
            <p className="max-w-[65ch] text-[18px] leading-[2.45] [word-break:keep-all] [overflow-wrap:anywhere]">
              {gap(0)}
              {sentences.flatMap((x, i) => {
                const sel = menu?.row === row.id && menu.k === x.k, changed = x.o !== undefined && x.o !== x.t, added = x.o === undefined;
                return [
                  <span key={x.k} data-tpl-sentence={x.k} role={editable ? "button" : undefined} tabIndex={editable ? 0 : undefined} title={changed ? `원래 문장: ${x.o}` : undefined}
                    onClick={() => editable && setEdit({ row: row.id, k: x.k, text: x.t })}
                    onKeyDown={(e) => { if (editable && e.key === "Enter") setEdit({ row: row.id, k: x.k, text: x.t }); }}
                    onContextMenu={(e) => { if (!editable) return; e.preventDefault(); setMenu({ row: row.id, k: x.k, x: e.clientX, y: e.clientY }); }}
                    className={clsx("cursor-pointer rounded-[4px] py-1 [box-decoration-break:clone] transition-colors duration-150", sel ? "bg-[oklch(93%_0.16_97)]" : "hover:bg-[oklch(93%_0.04_264)]", (changed || added) && "underline decoration-[#1e9e55] decoration-2 underline-offset-[6px]", utf8(x.t) >= SENT_MAX_B && "decoration-wavy decoration-[#e03131]")}>{x.t}</span>,
                  " ",
                  gap(i + 1),
                ];
              })}
            </p>
            {editor}
            {menu && menu.row === row.id && typeof document !== "undefined" ? createPortal(
              <div role="menu" data-testid="tpl-menu" onPointerDown={(e) => e.stopPropagation()} className="fixed z-[90] min-w-[180px] rounded-xl border border-line bg-surface p-1 shadow-xl" style={{ left: Math.min(menu.x, window.innerWidth - 200), top: Math.min(menu.y, window.innerHeight - 140) }}>
                {(() => { const x = sentences.find((s2) => s2.k === menu.k); const row2 = "flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-1.5 text-left text-[13px] hover:bg-paper-2"; return <>
                  <button type="button" role="menuitem" className={row2} onClick={() => { if (x) setEdit({ row: row.id, k: x.k, text: x.t }); setMenu(null); }}>✏️ 문장 고치기</button>
                  <button type="button" role="menuitem" className={clsx(row2, "text-bad")} onClick={() => { apply(row, sentences.filter((s2) => s2.k !== menu.k)); setMenu(null); toast({ message: "문장을 뺐어요. ⌘Z 로 되돌릴 수 있어요." }); }}>🗑 이 문장 빼기</button>
                  {x && x.o !== undefined && x.o !== x.t ? <button type="button" role="menuitem" className={row2} onClick={() => { apply(row, sentences.map((s2) => (s2.k === x.k ? { ...s2, t: x.o! } : s2))); setMenu(null); }}>↩ 원래 문장으로</button> : null}
                </>; })()}
              </div>, document.body) : null}
          </section>
        );
      })}
    </div>
  );
}

/** 왼쪽 사이드바: 종이 목록. 오른쪽 클릭 = 새 종이 · 제목 고치기 · 지우기(휴지통, 되살리기 7초) */
export function VersionSidebar({ v, active, onOpen, editable, onNew }: { v: ReturnType<typeof useVersions>; active: string; onOpen: (id: string) => void; editable: boolean; onNew: () => void }) {
  const toast = useToast();
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  useEffect(() => {
    if (!menu) return;
    const c = () => setMenu(null), k = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    window.addEventListener("pointerdown", c); window.addEventListener("keydown", k);
    return () => { window.removeEventListener("pointerdown", c); window.removeEventListener("keydown", k); };
  }, [menu]);
  const trash = (id: string) => {
    v.setTrashed(id, true);
    if (active === id) onOpen("0");
    toast({ message: `「${v.titleOf(id) || "제목 없는 글"}」을 휴지통에 넣었어요.`, action: { label: "되살리기", onClick: () => v.setTrashed(id, false) } });
  };
  // ⌘Z: 방금 지운 종이 되살리기
  const lastTrashed = useRef<string | null>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || e.shiftKey || (t && /^(INPUT|TEXTAREA)$/.test(t.tagName)) || t?.isContentEditable || !lastTrashed.current) return;
      e.preventDefault(); v.setTrashed(lastTrashed.current, false); lastTrashed.current = null;
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [v]);
  const row = "flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-1.5 text-left text-[13px] hover:bg-paper-2 disabled:cursor-default disabled:opacity-40";
  return (
    <nav aria-label="내 종이" data-testid="version-sidebar" className="flex h-full flex-col p-3" onContextMenu={(e) => { if (!editable) return; e.preventDefault(); setMenu({ id: "", x: e.clientX, y: e.clientY }); }}>
      <p className="mb-2 px-1 text-[13px] font-bold text-ink-2">📄 내 종이 <span className="font-normal text-ink-3">{v.live.length}</span></p>
      <ul className="min-h-0 flex-1 space-y-0.5 overflow-auto">
        {v.live.map((x) => (
          <li key={x.id}>
            {renaming === x.id ? (
              <input autoFocus defaultValue={v.titleOf(x.id)} aria-label="제목 고치기" className="w-full rounded-md border border-accent bg-surface px-2 py-1.5 text-[13px]"
                onBlur={(e) => { v.rename(x.id, e.target.value.trim()); setRenaming(null); }} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setRenaming(null); }} />
            ) : (
              <button type="button" data-version={x.id} aria-current={active === x.id || undefined} onClick={() => onOpen(x.id)} onContextMenu={(e) => { if (!editable) return; e.preventDefault(); e.stopPropagation(); setMenu({ id: x.id, x: e.clientX, y: e.clientY }); }}
                className={clsx("flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13.5px] transition-colors duration-200", active === x.id ? "bg-accent-soft font-semibold text-ink" : "text-ink-2 hover:bg-paper-2")}>
                <span aria-hidden>{x.id === "0" ? "📝" : "📄"}</span><span className="min-w-0 flex-1 truncate" title={v.titleOf(x.id) || "제목 없는 글"}>{v.titleOf(x.id) || "제목 없는 글"}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
      {menu && typeof document !== "undefined" ? createPortal(
        <div role="menu" data-testid="version-menu" onPointerDown={(e) => e.stopPropagation()} className="fixed z-[90] min-w-[170px] rounded-xl border border-line bg-surface p-1 shadow-xl" style={{ left: Math.min(menu.x, window.innerWidth - 190), top: Math.min(menu.y, window.innerHeight - 140) }}>
          <button type="button" role="menuitem" className={row} onClick={() => { setMenu(null); onNew(); }}>＋ 새 종이 추가</button>
          <button type="button" role="menuitem" className={row} disabled={!menu.id} onClick={() => { setRenaming(menu.id); setMenu(null); }}>✏️ 제목 고치기</button>
          <button type="button" role="menuitem" className={clsx(row, "text-bad")} disabled={!menu.id || menu.id === "0"} title={menu.id === "0" ? "첫 종이는 지울 수 없어요" : undefined} onClick={() => { lastTrashed.current = menu.id; trash(menu.id); setMenu(null); }}>🗑️ 휴지통으로</button>
        </div>, document.body) : null}
    </nav>
  );
}

/** ⚙ 메뉴 → 휴지통: 지운 종이 되살리기 */
export function TrashModal({ open, onClose, v }: { open: boolean; onClose: () => void; v: ReturnType<typeof useVersions> }) {
  return (
    <Modal open={open} onClose={onClose} title="🗑️ 휴지통" size="sm">
      {v.trash.length ? (
        <ul className="space-y-1.5" data-testid="version-trash">
          {v.trash.map((x) => (
            <li key={x.id} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate">{v.titleOf(x.id) || "제목 없는 글"}</span>
              <span className="text-[11.5px] text-ink-3">{x.trashed ? new Date(x.trashed).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : ""}</span>
              <Button variant="ghost" className="!px-2 text-[12.5px]" onClick={() => v.setTrashed(x.id, false)}>되살리기</Button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-ink-3">휴지통이 비어 있어요.</p>}
    </Modal>
  );
}
