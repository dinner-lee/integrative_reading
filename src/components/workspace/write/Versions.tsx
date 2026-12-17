"use client";

import { LiveMap } from "@liveblocks/client";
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
    const id = Math.random().toString(36).slice(2, 10);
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
export function useTemplate(field: string) {
  const rows = useStorage((root) => (root.pairs ?? []) as readonly PairRow[]);
  const raw = useStorage((root) => root.writeTpl?.[field]);
  const edits = useMemo(() => parse<Record<string, string>>(raw, {}), [raw]);
  const save = useMutation(({ storage }, next: Record<string, string>) => {
    let m = storage.get("writeTpl");
    if (!m) { m = new LiveMap<string, string>(); storage.set("writeTpl", m); }
    m.set(field, JSON.stringify(next));
  }, [field]);
  const lines = templateLines(rows);
  const textOf = (l: Line) => edits[l.key] ?? l.text;
  /** 빈 종이로 가져가는 글: 아이디어 문단마다 한 문단(주장·근거·이음말을 이어 씀) */
  const plain = () => rows.map((r) => templateLines([r]).map(textOf).filter((x) => x.trim()).join(" ")).filter(Boolean).join("\n\n");
  return { rows, lines, edits, textOf, save, plain };
}

/** 「조직하기 (템플릿 적용)」: 생기부 검수 사이트처럼 한 줄씩 고쳐 쓰기. 칠 때마다 0.4초 모아 자동 저장, 바뀐 줄은 표시와 「↺ 원래대로」 */
export function TemplateView({ field, editable }: { field: string; editable: boolean }) {
  const t = useTemplate(field);
  const [local, setLocal] = useState<Record<string, string>>(t.edits);
  const [status, setStatus] = useState<"" | "saving" | "saved">("");
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const change = (key: string, v: string, orig: string) => {
    const next = { ...local };
    if (v === orig) delete next[key]; else next[key] = v;
    setLocal(next); setStatus("saving");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { t.save(next); setStatus("saved"); track("write.template_edit", {}, { stage: "write" }); }, 400);
  };
  if (!t.lines.length) return <p className="rounded-xl bg-paper-2 px-4 py-6 text-center text-sm text-ink-3" data-testid="tpl-empty">조직하기 「주장·근거 바구니」에 넣은 문장이 아직 없어요. 조직하기에서 아이디어 문단을 채우면 여기에 한 줄씩 나와요.</p>;
  return (
    <div data-testid="tpl-view" className="space-y-1.5">
      <p className="mb-2 flex items-center gap-2 text-[12.5px] text-ink-3">조직하기에서 넣은 문장이에요. 줄마다 고쳐 쓰면 바로 저장돼요.<span className="ml-auto" role="status" data-testid="tpl-status">{status === "saving" ? "저장 중…" : status === "saved" ? "✓ 저장됨" : ""}</span></p>
      {t.lines.map((l) => {
        const v = local[l.key] ?? l.text, changed = v !== l.text;
        const head = l.key.endsWith(":claim");
        return (
          <div key={l.key} data-tpl-line={l.key} className={clsx("grid grid-cols-[9.5rem_minmax(0,1fr)_auto] items-start gap-2 rounded-xl border px-3 py-2", head ? "mt-3 border-[#D97757]/40 bg-[#fff7f2]" : "border-line", changed && "border-l-4 border-l-[#D97757]")}>
            <span className={clsx("pt-1.5 text-[12px]", head ? "font-bold text-[#C8643F]" : "text-ink-3")}>{l.label}</span>
            {editable ? (
              <textarea value={v} rows={1} onChange={(e) => change(l.key, e.target.value, l.text)} aria-label={`${l.label} 고쳐 쓰기`} className="w-full resize-none rounded-md bg-transparent px-1 py-1 text-[15px] leading-relaxed outline-none [field-sizing:content] focus:bg-surface-2" />
            ) : <p className="py-1 text-[15px] leading-relaxed">{v}</p>}
            {changed ? <span className="flex flex-col items-end gap-0.5 pt-1"><span className="rounded-full bg-[#D97757] px-1.5 text-[10.5px] font-bold text-white">고침</span>{editable ? <button type="button" onClick={() => change(l.key, l.text, l.text)} title={`원래 글: ${l.text}`} className="cursor-pointer text-[11px] text-ink-3 hover:text-ink">↺ 원래대로</button> : null}</span> : <span />}
          </div>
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
