"use client";

import { LiveMap } from "@liveblocks/client";
import type { Editor } from "@tiptap/react";
import { ArrowDown, ArrowUp, Blocks, ChevronDown, Eye, EyeOff, GripVertical, Pilcrow, RotateCcw } from "lucide-react";
import { Reorder, motion, useDragControls, type PanInfo } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { track } from "@/lib/client/logger";
import type { MySentence, PairRow } from "@/lib/pairs";
import { CONNECTORS, EMPTY_PLAN, arrange, buildPieces, compose, isLastRow, isPara, recommend, type Piece, type WrapPlan } from "@/lib/wrap";
import { Button, Modal, clsx } from "../../ui";
import { useMutation, useStorage } from "../live";
import { GO_STAGE } from "../Missing";
import { UNDO_BTN, useGone } from "../useGone";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const KIND = { claim: "① 주장", evidence: "② 근거", link: "③ 이음말", mine: "📝 내 문장" } as const;
const ICON_BTN = "pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-ink-3 transition-colors duration-200 hover:bg-paper-2 hover:text-ink disabled:cursor-default disabled:opacity-30";
const CHIP = "cursor-pointer whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold transition-colors duration-200";
/** 가장자리 이만큼(px) 안에 끄는 조각이 머물면 그쪽으로 저절로 스크롤 */
const EDGE = 48;

/**
 * 표현하기 「글로 묶기」: 짝 판 줄(주장·근거·이음말)과 내가 만든 문장을 차례로 불러와
 * 끌어서 순서 바꾸기 · 문장 사이 접속사 고르기 · 문단 나누기 → 「글에 넣기」로 편집기 끝에 한 번에 넣는다.
 * 배치는 모둠 방 저장소 wrapPlans 에 글(field)마다 저장(새로고침해도 남음).
 */
export function WrapTool({ editor, field, canInsert }: { editor: Editor | null; field: string; canInsert: boolean }) {
  const [open, setOpen] = useState(false);
  const rows = useStorage((root) => (root.pairs ?? []) as readonly PairRow[]);
  const mine = useStorage((root) => (root.mySentences ?? []) as readonly MySentence[]);
  // 함께쓰기면 ReadonlyMap, 혼자 쓰기(SoloRoom)면 보통 객체로 온다
  const saved = useStorage((root) => {
    const m = root.wrapPlans as unknown as ({ get?: (k: string) => WrapPlan | undefined } & Record<string, WrapPlan | undefined>) | undefined;
    return (typeof m?.get === "function" ? m.get(field) : m?.[field]) ?? null;
  });
  const plan = useMemo<WrapPlan>(() => ({ ...EMPTY_PLAN, ...saved }), [saved]);
  const pieces = useMemo(() => buildPieces(rows, mine), [rows, mine]);
  const list = useMemo(() => arrange(pieces, plan), [pieces, plan]);

  const write = useMutation(({ storage }, next: WrapPlan) => {
    let m = storage.get("wrapPlans");
    if (!m) { m = new LiveMap<string, WrapPlan>(); storage.set("wrapPlans", m); }
    m.set(field, next);
  }, [field]);
  // ⌘Z: 이 창에서 바꾼 것(순서·접속사·문단·빼기)을 하나씩 되돌린다
  const history = useRef<WrapPlan[]>([]);
  const save = useCallback((next: WrapPlan) => {
    history.current = [...history.current.slice(-49), plan];
    write(next);
  }, [plan, write]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, [contenteditable=true]")) return;
      const prev = history.current.pop();
      if (!prev) return;
      e.preventDefault();
      write(prev);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, write]);

  // 끄는 동안은 로컬 순서, 놓으면 한 번만 저장
  const [localOrder, setLocalOrder] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const order = localOrder ?? list.map((p) => p.id);
  const shown = order.map((id) => list.find((p) => p.id === id)).filter((p): p is Piece => !!p);
  const move = (id: string, to: number) => {
    const ids = list.map((p) => p.id);
    const from = ids.indexOf(id);
    if (from < 0 || to < 0 || to >= ids.length || from === to) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    save({ ...plan, order: ids });
    track("wrap.reorder", { piece: id, from, to }, { stage: "write" });
  };
  const commit = (id: string) => {
    if (localOrder && localOrder.join() !== list.map((p) => p.id).join()) {
      save({ ...plan, order: localOrder });
      track("wrap.reorder", { piece: id, to: localOrder.indexOf(id), via: "drag" }, { stage: "write" });
    }
    setLocalOrder(null);
    setDragging(null);
  };

  // 가장자리 자동 스크롤: 끄는 조각이 목록 위·아래 가장자리에 머물면 그쪽으로(가까울수록 빠르게)
  const scrollRef = useRef<HTMLDivElement>(null);
  const pointerY = useRef<number | null>(null);
  useEffect(() => {
    if (!dragging) return;
    let raf = 0;
    const tick = () => {
      const el = scrollRef.current;
      const y = pointerY.current;
      if (el && y !== null) {
        const r = el.getBoundingClientRect();
        const d = y < r.top + EDGE ? -(r.top + EDGE - y) : y > r.bottom - EDGE ? y - (r.bottom - EDGE) : 0;
        if (d) el.scrollTop += Math.sign(d) * Math.min(18, 3 + Math.abs(d) / 3);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); pointerY.current = null; };
  }, [dragging]);
  const onDrag = (_: unknown, info: PanInfo) => { pointerY.current = info.point.y - window.scrollY; };

  const setConn = (id: string, conn: string) => {
    const next = { ...plan.conn };
    if (!conn || next[id] === conn) delete next[id];
    else next[id] = conn;
    save({ ...plan, conn: next });
    track("wrap.connector", { piece: id, conn: next[id] ?? null }, { stage: "write" });
  };
  const setPara = (id: string, on: boolean) => save({ ...plan, para: { ...plan.para, [id]: on } });
  const toggleOff = (id: string) => save({ ...plan, off: plan.off.includes(id) ? plan.off.filter((x) => x !== id) : [...plan.off, id] });
  const reset = () => { save(EMPTY_PLAN); track("wrap.reset", {}, { stage: "write" }); };

  const paras = compose(list, plan);
  const inserted = useGone<{ n: number; at: number }>();
  const insertSeq = useRef(0);
  const insert = () => {
    if (!editor || !canInsert || !paras.length) return;
    const html = paras.map((p) => `<p>${esc(p)}</p>`).join("");
    const size = editor.state.doc.content.size;
    // 빈 글이면 그 자리를 채우고, 쓴 글이 있으면 끝에 이어 붙인다(한 번에 넣어 ⌘Z 한 번으로 되돌아감)
    if (editor.isEmpty) editor.chain().focus().insertContentAt({ from: 0, to: size }, html).run();
    else editor.chain().focus("end").insertContentAt(size, html).run();
    track("wrap.insert", { paragraphs: paras.length, pieces: list.length - plan.off.length, connectors: Object.keys(plan.conn).length, field }, { stage: "write" });
    setOpen(false);
    inserted.gone.forEach(inserted.drop);
    inserted.push({ n: paras.length, at: ++insertSeq.current });
  };
  const undoInsert = (g: (typeof inserted.gone)[number]) => {
    editor?.chain().focus().undo().run();
    inserted.drop(g);
    track("wrap.undo_insert", {}, { stage: "write" });
  };

  if (!canInsert) return null;
  return (
    <>
      <button type="button" data-wrap-open onClick={() => { setOpen(true); track("wrap.open", { pieces: pieces.length }, { stage: "write" }); }} title="주장·근거 바구니 줄과 내가 만든 문장을 순서·접속사만 골라 글로 이어요" className="pressable flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-primary px-3.5 text-sm font-semibold text-on-primary transition-opacity duration-200 hover:opacity-90">
        <Blocks size={16} aria-hidden /> 글로 묶기
      </button>
      {inserted.gone.map((g) => (
        <span key={g.at} role="status" data-wrap-done className="flex items-center gap-2 rounded-full bg-ok-soft px-3 py-1 text-[13px] font-medium text-ink" style={{ animation: "enter-fade 0.2s ease-out" }}>
          글에 문단 {g.n}개를 넣었어요
          <button type="button" onClick={() => undoInsert(g)} className={UNDO_BTN}>↩ 되돌리기 {g.left}초</button>
        </span>
      ))}
      <Modal open={open} onClose={() => setOpen(false)} title="글로 묶기" wide>
        <div data-wrap-tool className="flex min-h-0 flex-col gap-4">
          <p className="text-sm leading-relaxed text-ink-2">
            조직하기 주장·근거 바구니의 줄(주장 · 근거 · 이음말)과 내가 만든 문장을 차례로 불러왔어요. <b className="text-ink">끌어서 순서</b>를 바꾸고, 문장 사이의 <b className="text-ink">접속사</b>를 고르고, 필요하면 <b className="text-ink">문단</b>을 나눈 뒤 「글에 넣기」를 눌러요. <span className="text-ink-3">⌘Z 로 방금 바꾼 것을 되돌려요.</span>
          </p>
          {!shown.length ? (
            <div className="rounded-xl bg-paper-2/60 px-5 py-8 text-center text-sm text-ink-3">
              아직 불러올 문장이 없어요. 조직하기 「짝 맞추기」에서 줄을 채우거나, 낱말 지도 「문장 만들기」로 문장을 만들어 보세요.
              <button type="button" onClick={() => { setOpen(false); window.dispatchEvent(new CustomEvent(GO_STAGE, { detail: "organize" })); }} className="mx-auto mt-3 block cursor-pointer rounded-full bg-paper-3 px-4 py-2 font-semibold text-ink transition-colors duration-200 hover:bg-line">→ 조직하기로 가기</button>
            </div>
          ) : (
            <motion.div ref={scrollRef} layoutScroll data-wrap-list className={clsx("max-h-[52vh] overflow-y-auto rounded-2xl p-1 pr-2 transition-shadow duration-200", dragging && "shadow-[0_0_0_2px_var(--accent)]")}>
              <Reorder.Group as="ol" axis="y" values={order} onReorder={setLocalOrder} className="space-y-1">
                {shown.map((p, i) => (
                  <PieceItem
                    key={p.id}
                    piece={p}
                    prev={shown.slice(0, i).reverse().find((x) => !plan.off.includes(x.id))}
                    i={i}
                    total={shown.length}
                    plan={plan}
                    last={isLastRow(list, p)}
                    dragging={dragging === p.id}
                    onDragStart={() => { setLocalOrder(list.map((x) => x.id)); setDragging(p.id); }}
                    onDrag={onDrag}
                    onDragEnd={() => commit(p.id)}
                    onMove={(dir) => move(p.id, list.findIndex((x) => x.id === p.id) + dir)}
                    onConn={(c) => setConn(p.id, c)}
                    onPara={(on) => setPara(p.id, on)}
                    onOff={() => toggleOff(p.id)}
                  />
                ))}
              </Reorder.Group>
            </motion.div>
          )}
          {paras.length ? (
            <details className="group rounded-xl bg-paper-2/60 px-4 py-3 text-sm">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-ink-2">
                <ChevronDown size={15} className="-rotate-90 transition-transform duration-200 group-open:rotate-0" aria-hidden /> 미리 보기 · 문단 {paras.length}개
              </summary>
              <div data-wrap-preview className="mt-2 max-h-[22vh] space-y-2 overflow-y-auto leading-relaxed text-ink">
                {paras.map((t, i) => <p key={i}>{t}</p>)}
              </div>
            </details>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={reset} disabled={!saved} className="flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-2 text-sm text-ink-3 transition-colors duration-200 hover:bg-paper-2 hover:text-ink disabled:cursor-default disabled:opacity-40">
              <RotateCcw size={14} aria-hidden /> 처음 순서로
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12.5px] text-ink-3">{editor && !editor.isEmpty ? "지금 글 끝에 이어 붙여요" : "빈 글에 넣어요"}</span>
              <Button variant="primary" onClick={insert} disabled={!paras.length || !editor} data-wrap-insert>글에 넣기</Button>
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
}

function PieceItem({ piece, prev, i, total, plan, last, dragging, onDragStart, onDrag, onDragEnd, onMove, onConn, onPara, onOff }: {
  piece: Piece;
  /** 바로 앞의 빼지 않은 조각(추천·문단 기준) */
  prev: Piece | undefined;
  i: number;
  total: number;
  plan: WrapPlan;
  last: boolean;
  dragging: boolean;
  onDragStart: () => void;
  onDrag: (e: unknown, info: PanInfo) => void;
  onDragEnd: () => void;
  onMove: (dir: -1 | 1) => void;
  onConn: (c: string) => void;
  onPara: (on: boolean) => void;
  onOff: () => void;
}) {
  const controls = useDragControls();
  const [more, setMore] = useState(false);
  const off = plan.off.includes(piece.id);
  const conn = plan.conn[piece.id];
  const rec = recommend(prev, piece, last);
  const para = isPara(plan, prev, piece);
  const chips = more ? [...CONNECTORS] : [...new Set([...rec, ...(conn ? [conn] : [])])];
  return (
    <Reorder.Item
      as="li"
      value={piece.id}
      dragListener={false}
      dragControls={controls}
      onDragStart={onDragStart}
      onDrag={onDrag}
      onDragEnd={onDragEnd}
      whileDrag={{ scale: 1.01, boxShadow: "0 16px 36px -18px rgb(0 0 0 / 0.4)", zIndex: 10 }}
      data-wrap-piece={piece.id}
      className="relative list-none"
    >
      {/* 앞 조각과의 사이: 문단 나누기 + 접속사 칩 */}
      {prev && !off ? (
        <div data-wrap-gap={piece.id} className={clsx("flex flex-wrap items-center gap-1.5 py-1.5 pl-9", para && "mt-3 border-t border-dashed border-line pt-3")}>
          <button type="button" data-wrap-para={piece.id} aria-pressed={para} onClick={() => onPara(!para)} title={para ? "문단을 합쳐요" : "여기서 새 문단을 시작해요"} className={clsx(CHIP, "flex items-center gap-1", para ? "bg-ink text-surface" : "bg-paper-2 text-ink-3 hover:bg-paper-3 hover:text-ink")}>
            <Pilcrow size={12} aria-hidden /> {para ? "새 문단" : "문단 나누기"}
          </button>
          <span className="mx-0.5 h-4 w-px bg-line" aria-hidden />
          {chips.map((c) => {
            const on = conn === c;
            const best = rec.includes(c);
            return (
              <button key={c} type="button" data-wrap-conn={c} aria-pressed={on} onClick={() => onConn(c)} title={on ? "한 번 더 누르면 빼요" : best ? "앞뒤 관계에 어울리는 접속사예요" : undefined} className={clsx(CHIP, on ? "bg-primary text-on-primary" : best ? "bg-accent-soft text-ink shadow-[0_0_0_1px_var(--accent)] hover:bg-paper-3" : "bg-paper-2 text-ink-2 hover:bg-paper-3")}>
                {best && !on ? <span className="mr-1 text-[10.5px] text-accent">추천</span> : null}{c}
              </button>
            );
          })}
          <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more} className={clsx(CHIP, "flex items-center gap-0.5 bg-transparent text-ink-3 hover:bg-paper-2 hover:text-ink")}>
            {more ? "접기" : "다른 접속사"} <ChevronDown size={12} className={clsx("transition-transform duration-200", more && "rotate-180")} aria-hidden />
          </button>
        </div>
      ) : null}
      <div className={clsx("card flex items-start gap-1.5 px-3 py-2.5 transition-[opacity,box-shadow] duration-200", off && "opacity-45", dragging && "shadow-[0_0_0_2px_var(--accent)]")}>
        <button type="button" onPointerDown={(e) => controls.start(e)} aria-label="끌어서 순서 바꾸기" title="끌어서 순서 바꾸기" className="flex h-8 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-ink-3 hover:bg-paper-2 active:cursor-grabbing">
          <GripVertical size={16} />
        </button>
        <div className="min-w-0 flex-1 py-1">
          <p className="mb-0.5 text-[11.5px] font-semibold text-ink-3">
            {KIND[piece.kind]}{piece.row ? ` · ${piece.row}번 아이디어 문단` : ""}{piece.counter ? " · 반론" : ""}{off ? " · 뺌" : ""}
          </p>
          <p className={clsx("text-[14.5px] leading-relaxed text-ink", off && "line-through")}>
            {conn && !off ? <b className="mr-1 text-accent">{conn}</b> : null}
            {piece.text}
          </p>
          {dragging ? <p className="mt-1 text-xs font-medium text-accent">놓으면 이 자리에 들어가요</p> : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" className={ICON_BTN} onClick={() => onMove(-1)} disabled={i === 0} aria-label="위로" title="위로"><ArrowUp size={15} /></button>
          <button type="button" className={ICON_BTN} onClick={() => onMove(1)} disabled={i === total - 1} aria-label="아래로" title="아래로"><ArrowDown size={15} /></button>
          <button type="button" className={ICON_BTN} onClick={onOff} aria-label={off ? "글에 다시 넣기" : "글에서 빼기"} title={off ? "글에 다시 넣기" : "이 문장은 글에 넣지 않아요(지우지 않아요)"}>{off ? <Eye size={15} /> : <EyeOff size={15} />}</button>
        </div>
      </div>
    </Reorder.Item>
  );
}
