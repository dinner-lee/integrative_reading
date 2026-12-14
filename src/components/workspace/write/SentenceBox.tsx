"use client";

import type { Editor } from "@tiptap/react";
import { GripVertical } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { track } from "@/lib/client/logger";
import type { MySentence } from "@/lib/pairs";
import { Spinner } from "../../ui";
import { useRoomCtx } from "../context";
import { useStorage } from "../live";
import { GO_STAGE } from "../Missing";
import { BASKETS, useBaskets, type Item } from "../stages/Analyze2Stage";
import { UNDO_BTN, useGone } from "../useGone";
import { useSentenceBoxActive, useWritePanel } from "./sentencePanel";

type Target = { kind: "inline" | "before" | "after"; pos: number; blockFrom: number; blockTo: number; rect: { left: number; top: number; width: number; height: number } };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const normalize = (s: string) => s.replace(/\s+/g, "");
let activeId: string | null = null;
const listeners = new Set<() => void>();
const subscribeActive = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const notifyActive = () => listeners.forEach((fn) => fn());
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, Math.max(min, max)));

export function PanelSwitch() {
  const [panel, setPanel] = useWritePanel();
  return <div className="flex shrink-0 rounded-full bg-[#454552] p-0.5 text-[11px]">{([ ["map", "🕸 낱말 지도"], ["sentences", "📝 문장 모음"] ] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={panel === key} onClick={() => setPanel(key)} className={`cursor-pointer whitespace-nowrap rounded-full px-2 py-1 ${panel === key ? "bg-white font-bold text-[#292933]" : "text-gray-200 hover:bg-[#5a5a68]"}`}>{label}</button>)}</div>;
}

export function SentenceBox({ editor, canInsert }: { editor: Editor | null; canInsert: boolean }) {
  const [panel] = useWritePanel();
  const boxActive = useSentenceBoxActive();
  const visible = panel === "sentences" && boxActive;
  const id = useId();
  const active = useSyncExternalStore(subscribeActive, () => activeId, () => null) === id;
  useEffect(() => {
    if (!visible) return;
    activeId = id;
    notifyActive();
    return () => { if (activeId === id) { activeId = null; notifyActive(); } };
  }, [id, visible]);
  const { viewer } = useRoomCtx();
  const [host] = useState<HTMLDivElement | null>(() => typeof document === "undefined" ? null : document.createElement("div"));
  const [attached, setAttached] = useState(false);
  useEffect(() => {
    if (!host || !visible) return;
    host.setAttribute("data-sentbox-host", "");
    document.body.appendChild(host);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAttached(true);
    return () => { host.remove(); };
  }, [host, visible]);
  const mine = useStorage((root) => (root.mySentences ?? []) as readonly MySentence[]);
  const baskets = useBaskets(canInsert);
  const [minimized, setMinimized] = useState(false);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const [dragText, setDragText] = useState<string | null>(null);
  const [mark, setMark] = useState<Target | null>(null);
  const [, setBodyKey] = useState(0);
  const lastPos = useRef<number | null>(null);
  const target = useRef<Target | null>(null);
  const inserted = useGone<{ id: number }>();
  const insertedRef = useRef(inserted);
  useEffect(() => { insertedRef.current = inserted; }, [inserted]);
  const sequence = useRef(0);
  const undoAvailable = useRef(false);
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(`sentbox:${viewer.id}`) ?? "null");
      if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setPosition({ x: saved.x, y: saved.y });
      }
    } catch {}
  }, [viewer.id]);
  useEffect(() => {
    if (!active || !visible) return;
    lastPos.current = null;
    undoAvailable.current = false;
    if (!editor) return;
    const update = () => { if (editor.isFocused) lastPos.current = editor.state.selection.to; setBodyKey((n) => n + 1); };
    editor.on("selectionUpdate", update).on("focus", update).on("update", update);
    return () => { editor.off("selectionUpdate", update).off("focus", update).off("update", update); };
  }, [active, visible, editor]);
  const insert = useCallback((text: string, t: Pick<Target, "kind" | "pos" | "blockFrom" | "blockTo">, via: "drag" | "button") => {
    if (!editor || !canInsert) return;
    const doc = editor.state.doc;
    let content = `<p>${esc(text)}</p>`;
    const at = t.kind === "before" ? t.blockFrom : t.kind === "after" ? t.blockTo : t.pos;
    if (t.kind === "inline") {
      const before = at > 0 ? doc.textBetween(at - 1, at) : "";
      const after = at < doc.content.size ? doc.textBetween(at, at + 1) : "";
      content = (before && !/\s/.test(before) ? " " : "") + text + (after && !/\s/.test(after) ? " " : "");
    }
    if (!editor.chain().focus().insertContentAt(at, content).run()) return;
    track("sentbox.insert", { via, kind: t.kind, length: text.length }, { stage: "write" });
    insertedRef.current.gone.forEach(insertedRef.current.drop);
    insertedRef.current.push({ id: ++sequence.current });
    undoAvailable.current = true;
  }, [editor, canInsert]);
  const undo = useCallback(() => {
    if (editor && undoAvailable.current && editor.can().undo()) {
      editor.chain().focus().undo().run();
      undoAvailable.current = false;
      insertedRef.current.gone.forEach(insertedRef.current.drop);
    }
  }, [editor]);
  useEffect(() => {
    if (!active || !visible) return;
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !el?.closest("input, textarea, [contenteditable]:not([contenteditable='false'])") && undoAvailable.current && editor?.can().undo()) { e.preventDefault(); undo(); }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [active, visible, editor, undo]);
  useEffect(() => {
    if (!active || !visible || !dragText || !editor || !canInsert) return;
    let frame = 0, renderFrame = 0, y: number | null = null, edgeSince = 0, edge = 0;
    const show = (next: Target | null) => {
      target.current = next;
      if (!renderFrame) renderFrame = requestAnimationFrame(() => { renderFrame = 0; setMark((old) => JSON.stringify(old) === JSON.stringify(target.current) ? old : target.current); });
    };
    const over = (e: DragEvent) => {
      y = e.clientY;
      const dom = editor.view.dom, bounds = dom.getBoundingClientRect();
      if (e.clientX < bounds.left - 24 || e.clientX > bounds.right + 24 || e.clientY < bounds.top - 12 || e.clientY > bounds.bottom + 12) { show(null); return; }
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      const pos = editor.view.posAtCoords({ left: clamp(e.clientX, bounds.left + 1, bounds.right - 1), top: clamp(e.clientY, bounds.top + 1, bounds.bottom - 1) })?.pos ?? editor.state.doc.content.size;
      const $p = editor.state.doc.resolve(pos);
      const blockFrom = $p.depth >= 1 ? $p.before(1) : 0, blockTo = $p.depth >= 1 ? $p.after(1) : editor.state.doc.content.size;
      const node = editor.view.nodeDOM(blockFrom);
      const r = node instanceof Element ? node.getBoundingClientRect() : bounds;
      const empty = $p.depth >= 1 && $p.node(1).content.size === 0;
      const kind = empty ? "inline" : e.clientY < r.top + 10 ? "before" : e.clientY > r.bottom - 10 ? "after" : "inline";
      const caret = kind === "inline" ? editor.view.coordsAtPos(pos) : null;
      show({ kind, pos, blockFrom, blockTo, rect: caret ? { left: caret.left, top: caret.top, width: 3, height: Math.max(3, caret.bottom - caret.top) } : { left: r.left, top: kind === "before" ? r.top - 3 : r.bottom + 1, width: r.width, height: 3 } });
    };
    const end = () => { target.current = null; setMark(null); setDragText(null); };
    const drop = (e: DragEvent) => { if (target.current) { e.preventDefault(); e.stopPropagation(); insert(dragText, target.current, "drag"); } end(); };
    const tick = (time: number) => {
      const nextEdge = y === null ? 0 : y < 90 ? -1 : y > window.innerHeight - 90 ? 1 : 0;
      if (nextEdge !== edge) { edge = nextEdge; edgeSince = time; }
      if (edge && y !== null && time - edgeSince >= 300) { const distance = edge < 0 ? y : window.innerHeight - y; window.scrollBy(0, edge * clamp(3 + (90 - distance) / 90 * 19, 3, 22)); }
      frame = requestAnimationFrame(tick);
    };
    document.addEventListener("dragover", over, true); document.addEventListener("drop", drop, true); document.addEventListener("dragend", end, true);
    frame = requestAnimationFrame(tick);
    return () => { document.removeEventListener("dragover", over, true); document.removeEventListener("drop", drop, true); document.removeEventListener("dragend", end, true); cancelAnimationFrame(frame); cancelAnimationFrame(renderFrame); };
  }, [active, visible, dragText, editor, canInsert, insert]);
  if (!visible || !host || !attached || !host.isConnected || !active) return null;
  const startMove = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    const r = box.current?.getBoundingClientRect(); if (!r) return;
    e.preventDefault();
    const startX = e.clientX, startY = e.clientY;
    let next = { x: r.left, y: r.top };
    const move = (ev: PointerEvent) => { next = { x: clamp(r.left + ev.clientX - startX, 0, window.innerWidth - r.width), y: clamp(r.top + ev.clientY - startY, 0, window.innerHeight - r.height) }; setPosition(next); };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); try { localStorage.setItem(`sentbox:${viewer.id}`, JSON.stringify(next)); } catch {} };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  const buttonInsert = (text: string) => {
    if (!editor) return;
    const pos = lastPos.current;
    if (pos !== null && pos >= 0 && pos <= editor.state.doc.content.size && editor.state.doc.resolve(pos).parent.isTextblock) insert(text, { kind: "inline", pos, blockFrom: 0, blockTo: 0 }, "button");
    else insert(text, { kind: "after", pos: 0, blockFrom: 0, blockTo: editor.state.doc.content.size }, "button");
  };
  const body = normalize(editor?.getText() ?? "");
  const myItems = [...mine].filter((s) => s.text.trim()).sort((a, b) => b.at - a.at);
  const items: Item[] = Object.values(baskets.items ?? {}).filter((s) => s.sentence.trim()).sort((a, b) => b.at - a.at);
  const card = (text: string, key: string) => {
    const used = !!normalize(text) && body.includes(normalize(text));
    return <div key={key} draggable={!!editor && canInsert} onDragStart={(e) => { e.dataTransfer.setData("application/x-sentbox", text); e.dataTransfer.setData("text/plain", text); e.dataTransfer.effectAllowed = "copy"; setDragText(text); }} onDragEnd={() => { setDragText(null); setMark(null); target.current = null; }} className={`flex items-start gap-2 rounded-xl border border-line bg-surface p-3 ${used ? "opacity-65" : ""}`}><GripVertical size={18} className="mt-0.5 shrink-0 cursor-grab text-ink-3" aria-hidden /><p className="min-w-0 flex-1 text-sm">{text} {used ? <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-700">넣음</span> : null}</p><button type="button" aria-label="이 문장을 글에 넣기" disabled={!editor || !canInsert} onClick={() => buttonInsert(text)} className="shrink-0 cursor-pointer rounded-full bg-paper-2 px-2 py-1 text-xs font-semibold disabled:opacity-50">＋ 넣기</button></div>;
  };
  const style = position && !minimized ? { left: clamp(position.x, 0, window.innerWidth - Math.min(420, window.innerWidth - 32)), top: clamp(position.y, 0, window.innerHeight - Math.min(520, window.innerHeight * 0.7)) } : { right: 16, bottom: 48 };
  return createPortal(<>{minimized ? <motion.button key="pill" type="button" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }} onClick={() => setMinimized(false)} className="fixed bottom-12 right-4 z-[45] cursor-pointer rounded-full bg-[#D97757] px-5 py-3 font-bold text-white shadow-lg">📝 문장 모음 펼치기</motion.button> : <motion.section ref={box} key="box" role="dialog" aria-label="문장 모음" data-sentbox={id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }} style={style} className="fixed z-[45] flex h-[min(520px,70vh)] w-[min(420px,calc(100vw-32px))] flex-col overflow-hidden rounded-2xl border border-[#454552] bg-surface shadow-2xl"><header onPointerDown={startMove} className="flex cursor-move items-center gap-1 bg-[#292933] px-3.5 py-2 text-white"><span className="min-w-0 flex-1 truncate text-sm font-semibold">문장 모음</span><PanelSwitch /><button type="button" onClick={() => setMinimized(true)} className="cursor-pointer rounded-full px-2 py-1 text-xs hover:bg-[#454552]">최소화</button></header><div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4"><section><h2 className="mb-2 font-bold">📝 내가 만든 문장</h2><div className="space-y-2">{myItems.map((s) => card(s.text, s.id))}</div></section>{BASKETS.map((b) => { const list = items.filter((s) => s.basket === b.key); return <section key={b.key}><h2 className="mb-2 font-bold">{b.label}</h2>{!baskets.items ? <p className="flex items-center gap-2 text-sm text-ink-3"><Spinner /> 불러오는 중…</p> : list.length ? <div className="space-y-2">{list.map((s) => card(s.sentence, `${s.materialId}:${s.sentenceNumber}`))}</div> : <p className="text-sm text-ink-3">아직 담은 문장이 없어요</p>}</section>; })}{baskets.items && !myItems.length && !items.length ? <div className="text-center text-sm text-ink-3"><p>문장을 만들어 보거나 바구니에 담아 보세요.</p><button type="button" onClick={() => window.dispatchEvent(new CustomEvent(GO_STAGE, { detail: "organize" }))} className="mt-2 cursor-pointer rounded-full bg-paper-2 px-4 py-2 font-semibold">→ 조직하기로 가기</button></div> : null}</div><AnimatePresence>{inserted.gone.slice(-1).map((g) => <motion.div key={g.id} role="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="flex items-center justify-center gap-2 border-t border-line p-4 text-sm">문장을 글에 넣었어요 · <button type="button" className={UNDO_BTN} onClick={undo}>↩ 되돌리기 {g.left}초</button></motion.div>)}</AnimatePresence></motion.section>}<AnimatePresence>{mark ? <motion.div key="mark" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="pointer-events-none fixed z-[70] rounded-full bg-[#D97757]" style={mark.rect}><span className="absolute bottom-full right-0 whitespace-nowrap rounded-full bg-[#D97757] px-2.5 py-1 text-xs text-white">여기에 놓으면 들어가요</span></motion.div> : null}</AnimatePresence></>, host);
}
