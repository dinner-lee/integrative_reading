"use client";

import { LiveList, LiveObject } from "@liveblocks/client";
import { ArrowDown, ArrowUp, Check, GripVertical, Plus, Send, Trash2, X } from "lucide-react";
import { Reorder, useDragControls } from "motion/react";
import { nanoid } from "nanoid";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { track, trackDebounced } from "@/lib/client/logger";
import { sameRef } from "@/lib/evidence-refs";
import { isCounter, pairMissing, pairSentState, planSend, type PairEvidence, type PairRow, type PairSection } from "@/lib/pairs";
import { claimTip } from "@/lib/tips";
import { Button, Empty, SectionTitle, Spinner, Textarea, clsx } from "../../ui";
import { userKey, useRoomCtx } from "../context";
import { DraggableItem, dropClass, useDragToDrop } from "../dnd";
import { useMutation, useStorage } from "../live";
import { MaterialDetail } from "../MaterialDetail";
import { GO_STAGE } from "../Missing";
import { useScopedMaterials } from "../Space";
import { TipButton } from "../TipButton";
import type { Material } from "../types";
import { UNDO_BTN, useGone } from "../useGone";
import type { SectionData } from "../../../../liveblocks.config";
import { BASKETS, type BasketKey, type Item } from "./Analyze2Stage";
import { useBasketItems } from "./BasketEvidence";

/** 새 줄을 만드는 놓을 자리 */
const NEW = "_pair_new";
const squash = (t: string) => t.replace(/\s+/g, "").toLowerCase();
const toEvidence = (it: Item): PairEvidence => ({ materialId: it.materialId, sentenceNo: it.sentenceNumber, basket: it.basket, sentence: it.sentence });
const basketOf = (key: BasketKey) => BASKETS.find((b) => b.key === key)!;
/** 재료 칸·짝 판을 나란히 놓는 최소 폭(그보다 좁으면 위아래로) */
const TWO_COL = 700;
const ICON_BTN = "pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-ink-3 hover:bg-paper-2 hover:text-ink disabled:cursor-default disabled:opacity-30";

/**
 * 조직하기 맨 앞 「주장–근거 짝 맞추기」(시험용 반 88888 에서만 보인다).
 * 왼쪽 재료 칸 = 분석하기 바구니의 문장 카드, 오른쪽 짝 판 = 한 줄이 한 문단(주장 · 근거 · 이음말).
 * 주장·이음말은 학생이 직접 쓴다(대신 써 주지 않는다). 다 채운 줄은 「개요로 보내기」로 개요의 가운데 칸이 된다.
 */
export function PairBoard({ onSent }: { onSent: (message: string) => void }) {
  const ctx = useRoomCtx();
  const gw = ctx.me?.projects ? "프로젝트" : "모둠";
  const { canEdit, viewer } = ctx;
  const { materials } = useScopedMaterials();
  const byId = useMemo(() => new Map((materials ?? []).map((m) => [m.id, m])), [materials]);
  const basket = useBasketItems(viewer.role === "student");
  // 쓸 근거 → 다른 관점 → 더 알아볼 것 순으로
  const cards = useMemo(() => basket.filter(([, it]) => byId.has(it.materialId)).sort((a, b) => BASKETS.findIndex((x) => x.key === a[1].basket) - BASKETS.findIndex((x) => x.key === b[1].basket)), [basket, byId]);
  const rowsRaw = useStorage((root) => root.pairs ?? null);
  const rows = useMemo(() => [...(rowsRaw ?? [])] as PairRow[], [rowsRaw]);
  const outlineRaw = useStorage((root) => root.outline ?? null);
  const outline = useMemo(() => (outlineRaw ?? []) as readonly PairSection[], [outlineRaw]);
  // 1-5 내 계획 질문의 첫 줄: 「이 질문에 대한 내 답이 주장」
  const myKey = userKey(viewer.role, viewer.id);
  const myQuestion = useStorage((root) => {
    const plans = root.memberPlans as unknown as ({ get?: (k: string) => { questions?: string } | undefined } & Record<string, { questions?: string } | undefined>) | undefined;
    const mine = typeof plans?.get === "function" ? plans.get(myKey) : plans?.[myKey];
    return (mine?.questions ?? "").split(/\r?\n/).map((t) => t.trim()).filter(Boolean)[0] ?? "";
  });
  const [viewing, setViewing] = useState<Material | null>(null);
  const [filter, setFilter] = useState<"all" | BasketKey>("all");
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const active = rows.find((r) => r.id === activeId) ?? rows[rows.length - 1] ?? null;

  // 주장 Tip 의 낱말 칩: 낱말 지도에서 많이 나온 낱말 5개(못 받으면 칩 없이)
  const [words, setWords] = useState<string[]>([]);
  const ids = (materials ?? []).map((m) => m.id).join(",");
  const personal = ctx.space.kind === "personal";
  useEffect(() => {
    if (!ids || !canEdit) return;
    const controller = new AbortController();
    api<{ nodes: { text: string; count: number; kind: string }[] }>("/api/phrase-map", { method: "POST", json: { questions: [], materialIds: ids.split(","), personal }, signal: controller.signal })
      .then((r) => setWords(r.nodes.filter((n) => n.kind === "phrase").sort((a, b) => b.count - a.count).slice(0, 5).map((n) => n.text)))
      .catch(() => { /* 낱말 없이 머리말만 */ });
    return () => controller.abort();
  }, [ids, canEdit, personal]);

  const addRow = useMutation(({ storage }, id: string, first?: PairEvidence) => {
    let list = storage.get("pairs");
    if (!list) { list = new LiveList<LiveObject<PairRow>>([]); storage.set("pairs", list); }
    list.push(new LiveObject<PairRow>({ id, claim: "", link: "", evidence: first ? [first] : [] }));
    track("pair.add_row", { rowId: id, withEvidence: !!first }, { stage: "organize" });
    if (first) track("pair.place", { rowId: id, materialId: first.materialId, sentenceNo: first.sentenceNo, basket: first.basket, via: "new_row" }, { stage: "organize" });
  }, []);
  const setField = useMutation(({ storage }, id: string, field: "claim" | "link", value: string) => {
    storage.get("pairs")?.find((r) => r.get("id") === id)?.set(field, value);
    trackDebounced(`pair.${field}.${id}`, "pair.edit", { rowId: id, field, value }, { stage: "organize" });
  }, []);
  const put = useMutation(({ storage }, id: string, e: PairEvidence, via: "drag" | "button") => {
    const row = storage.get("pairs")?.find((r) => r.get("id") === id);
    if (!row || row.get("evidence").some((x) => sameRef(x, e))) return;
    row.set("evidence", [...row.get("evidence"), e]);
    track("pair.place", { rowId: id, materialId: e.materialId, sentenceNo: e.sentenceNo, basket: e.basket, via }, { stage: "organize" });
  }, []);
  const cut = useMutation(({ storage }, id: string, e: PairEvidence) => {
    const row = storage.get("pairs")?.find((r) => r.get("id") === id);
    if (!row) return;
    row.set("evidence", row.get("evidence").filter((x) => !sameRef(x, e)));
    track("pair.unplace", { rowId: id, materialId: e.materialId, sentenceNo: e.sentenceNo }, { stage: "organize" });
  }, []);
  const moveRow = useMutation(({ storage }, id: string, to: number) => {
    const list = storage.get("pairs");
    const from = list?.findIndex((r) => r.get("id") === id) ?? -1;
    if (!list || from < 0 || to < 0 || to >= list.length || from === to) return;
    list.move(from, to);
    track("pair.reorder", { rowId: id, from, to }, { stage: "organize" });
  }, []);
  // 줄 지우기: 바로 지우고 5초 동안 「↩ 되돌리기」
  const cutRows = useGone<{ at: number; data: PairRow }>();
  const removeRow = useMutation(({ storage }, id: string) => {
    const list = storage.get("pairs");
    const at = list?.findIndex((r) => r.get("id") === id) ?? -1;
    if (list && at >= 0) list.delete(at);
    track("pair.delete_row", { rowId: id }, { stage: "organize" });
  }, []);
  const restoreRow = useMutation(({ storage }, at: number, data: PairRow) => {
    const list = storage.get("pairs");
    if (!list || list.some((r) => r.get("id") === data.id)) return;
    list.insert(new LiveObject<PairRow>(JSON.parse(JSON.stringify(data)) as PairRow), Math.min(at, list.length));
    track("pair.restore_row", { rowId: data.id, at }, { stage: "organize" });
  }, []);
  const onRemoveRow = (id: string) => {
    const at = rows.findIndex((r) => r.id === id);
    if (!canEdit || at < 0) return;
    cutRows.push({ at, data: rows[at] });
    removeRow(id);
  };

  // 개요로 보내기: 다 채운 줄마다 가운데 칸 하나(이미 보낸 줄은 그 칸을 고친다). 처음·끝 칸은 건드리지 않는다
  const send = useMutation(({ storage }) => {
    const list = storage.get("pairs");
    const out = storage.get("outline");
    if (!list) return 0;
    const plan = planSend(list.map((r) => r.toJSON() as unknown as PairRow), out.map((s) => s.toJSON() as unknown as PairSection));
    for (const op of plan.ops) {
      let s = op.sectionId ? out.find((x) => x.get("id") === op.sectionId) : undefined;
      if (!s) {
        let at = out.length;
        for (let i = out.length - 1; i >= 0; i--) {
          if (out.get(i)!.get("role") === "conclusion") at = i;
          else break;
        }
        let n = 1;
        out.forEach((x) => { if (x.get("role") === "body") n++; });
        s = new LiveObject<SectionData>({ id: nanoid(8), title: `가운데 ${n}`, role: "body", point: "", materialIds: new LiveList<string>([]) });
        out.insert(s, at);
      }
      s.update({ point: op.point, link: op.link, counter: op.counter, pairId: op.pairId, evidence: op.evidence });
      const mats = s.get("materialIds");
      op.addMaterialIds.forEach((id) => mats.push(id));
      list.find((r) => r.get("id") === op.pairId)?.set("sent", op.sent);
    }
    track("pair.send", { sent: plan.ops.length, created: plan.ops.filter((o) => !o.sectionId).length, updated: plan.ops.filter((o) => o.sectionId).length, waiting: plan.waiting.length, rowIds: plan.ops.map((o) => o.pairId) }, { stage: "organize" });
    return plan.ops.length;
  }, []);

  const onDrop = useCallback((key: string, target: string) => {
    const it = cards.find(([k]) => k === key)?.[1];
    if (!it) return;
    if (target === NEW) {
      const id = nanoid(8);
      addRow(id, toEvidence(it));
      setActiveId(id);
    } else {
      put(target, toEvidence(it), "drag");
      setActiveId(target);
    }
  }, [cards, addRow, put]);
  const dnd = useDragToDrop(onDrop);
  // 재료 칸은 안에서 따로 스크롤하지 않는다(끄는 카드가 잘리지 않게). 한 화면에 다 들어올 때만 옆에 붙여 두고(sticky), 길면 쪽과 함께 흐른다.
  // 좁은 칸·터치 화면에서는 끌기를 끄고(목록을 손가락으로 밀 수 있게) 카드의 「줄에 넣기」 단추를 쓴다.
  // 두 칸/한 칸은 화면 폭이 아니라 실제 폭으로(양옆 안내 칸이 열리면 1200px 화면에서도 짝 판이 176px 로 눌렸다)
  const asideRef = useRef<HTMLElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const loaded = !!materials;
  const [fits, setFits] = useState(true);
  const [canDrag, setCanDrag] = useState(true);
  useEffect(() => {
    const el = asideRef.current;
    if (!el) return;
    const mq = window.matchMedia("(min-width: 1024px) and (pointer: fine)");
    const measure = () => { setFits(el.offsetHeight <= window.innerHeight - 120); setCanDrag(mq.matches && (gridRef.current?.clientWidth ?? 0) >= TWO_COL); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (gridRef.current) ro.observe(gridRef.current);
    window.addEventListener("resize", measure);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); };
  }, [loaded]);

  // 줄 순서: 끄는 동안은 로컬 순서, 놓으면 한 번만 저장
  const [localOrder, setLocalOrder] = useState<string[] | null>(null);
  const order = (localOrder ?? rows.map((r) => r.id)).filter((id) => rows.some((r) => r.id === id));
  const commit = (id: string) => {
    if (localOrder) moveRow(id, localOrder.indexOf(id));
    setLocalOrder(null);
  };

  if (!materials) {
    return (
      <div className="flex items-center gap-2 py-10 text-sm text-ink-3">
        <Spinner /> 불러오는 중…
      </div>
    );
  }

  const usedIn = (it: Item) => rows.flatMap((r, i) => (r.evidence.some((e) => e.materialId === it.materialId && e.sentenceNo === it.sentenceNumber) ? [i + 1] : []));
  const q = squash(query);
  const shown = cards.filter(([, it]) => (filter === "all" || it.basket === filter) && (!q || squash(`${it.sentence} ${byId.get(it.materialId)?.title ?? ""}`).includes(q)));
  const ready = rows.filter((r) => !pairMissing(r).length);
  const waiting = rows.length - ready.length;
  const activeN = active ? rows.indexOf(active) + 1 : 0;
  const putToActive = (it: Item) => {
    if (active) return put(active.id, toEvidence(it), "button");
    const id = nanoid(8);
    addRow(id, toEvidence(it));
    setActiveId(id);
  };
  const onSend = () => {
    const n = send();
    if (!n) return;
    onSent(`✅ 다 채운 줄 ${n}개를 개요의 가운데 칸으로 보냈어요.${waiting ? ` 덜 채운 줄 ${waiting}개는 짝 맞추기에 그대로 있어요.` : ""}`);
  };
  const goAnalyze = () => window.dispatchEvent(new CustomEvent(GO_STAGE, { detail: "analyze" }));

  return (
    <div className="@container">
      <SectionTitle title="주장–근거 짝 맞추기" desc="한 줄이 글의 한 문단이 돼요. 줄마다 ① 내 주장을 쓰고 ② 왼쪽 문장 카드를 근거로 끌어다 놓고 ③ 둘을 잇는 이음말을 써요. 다 채운 줄은 「개요로 보내기」를 누르면 개요 칸이 돼요." />
      {myQuestion ? (
        <p data-pair-question className="mb-6 rounded-xl bg-accent-soft px-4 py-3 text-sm leading-relaxed text-ink">
          <b className="mr-1.5">내 질문</b>{myQuestion}
          <span className="mt-0.5 block text-[13px] text-ink-2">이 질문에 대한 내 답이 곧 「주장」이에요.</span>
        </p>
      ) : null}
      <div ref={gridRef} className="grid grid-cols-1 gap-8 @[700px]:grid-cols-[minmax(240px,300px)_minmax(0,1fr)]">
        {/* 재료 칸: 끄는 카드가 오른쪽 줄 밑으로 숨지 않게, 끄는 동안 위로 올린다 */}
        <aside ref={asideRef} data-pair-materials className={clsx("panel min-w-0 p-5 @[700px]:self-start", fits && "@[700px]:sticky @[700px]:top-24", dnd.dragging && "relative z-30")}>
          <h2 className="text-lg font-bold tracking-tight">재료 칸</h2>
          <p className="mb-3 mt-0.5 text-[13px] text-ink-3">분석하기에서 바구니에 담은 문장이에요.</p>
          {cards.length === 0 ? (
            <Empty title="아직 담은 문장이 없어요">
              {basket.length ? <>예전에 담은 문장 {basket.length}개는 다른 {gw}·예전 자료의 문장이라 여기에 나오지 않아요. 지금 {gw} 자료에서 다시 담아 주세요.</> : "분석하기에서 문장을 바구니에 담으면 여기에 나와요."}
              <button type="button" onClick={goAnalyze} className="mt-3 block w-full cursor-pointer rounded-full bg-paper-2 px-4 py-2 text-sm font-semibold text-ink hover:bg-paper-3">→ 분석으로 가기</button>
            </Empty>
          ) : (
            <>
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="카드 찾기" aria-label="카드 찾기" className="mb-2 h-9 w-full rounded-full bg-paper-2/70 px-3.5 text-sm text-ink placeholder:text-ink-3 focus:outline-none focus:shadow-[0_0_0_2px_var(--focus)]" />
              <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="딱지로 거르기">
                {([{ key: "all" as const, label: "전체" }, ...BASKETS]).map((b) => {
                  const n = b.key === "all" ? cards.length : cards.filter(([, it]) => it.basket === b.key).length;
                  if (b.key !== "all" && !n) return null;
                  return (
                    <button key={b.key} type="button" aria-pressed={filter === b.key} onClick={() => setFilter(b.key)} className={clsx("cursor-pointer rounded-full px-2.5 py-1 text-xs font-semibold transition-colors duration-200", filter === b.key ? "bg-primary text-on-primary" : "bg-paper-2 text-ink-2 hover:bg-paper-3")}>
                      {b.label} {n}
                    </button>
                  );
                })}
              </div>
              <div className="pt-2 @max-[700px]:max-h-[46vh] @max-[700px]:overflow-y-auto @max-[700px]:pr-1">
                {shown.length ? (
                  <ul className="space-y-3">
                    {shown.map(([key, it]) => {
                      const m = byId.get(it.materialId)!;
                      const b = basketOf(it.basket);
                      const used = usedIn(it);
                      const inActive = !!active && used.includes(activeN);
                      return (
                        <DraggableItem key={key} id={key} enabled={canEdit && canDrag} handlers={dnd.handlers(key)} className={clsx("flex gap-2 rounded-xl border-l-4 px-3 py-2.5 text-sm card-sm", b.tone, canEdit && canDrag && "cursor-grab active:cursor-grabbing")}>
                          {canEdit && canDrag ? <GripVertical size={14} className="mt-0.5 shrink-0 text-ink-3/70" aria-hidden /> : null}
                          <div className="min-w-0 flex-1">
                            <span className="mb-1 inline-block rounded-full bg-surface/80 px-2 py-0.5 text-[11px] font-semibold text-ink-2">{b.label}</span>
                            <p className="line-clamp-4" title={it.sentence}>{it.sentence}</p>
                            <button type="button" onClick={() => setViewing(m)} onPointerDown={(e) => e.stopPropagation()} title={`${m.title} — 자료 열어 보기`} className="mt-1 block max-w-full cursor-pointer truncate text-left text-xs text-ink-3 hover:text-accent">
                              {m.title} · {it.sentenceNumber}번 문장
                            </button>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              {canEdit ? (
                                <button type="button" data-pair-put={key} disabled={inActive} onClick={() => putToActive(it)} onPointerDown={(e) => e.stopPropagation()} title={active ? "지금 고른 줄(테두리가 진한 줄)의 근거로 넣어요" : "새 줄을 만들고 근거로 넣어요"} className="cursor-pointer whitespace-nowrap rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-ink shadow-[0_0_0_1px_var(--line)] hover:bg-paper-2 disabled:cursor-default disabled:opacity-50">
                                  {inActive ? "이 줄에 넣었어요" : active ? `＋ ${activeN}번 줄에 넣기` : "＋ 새 줄에 넣기"}
                                </button>
                              ) : null}
                              {used.length ? <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-ok"><Check size={13} aria-hidden /> {used.join("·")}번 줄</span> : null}
                            </div>
                          </div>
                        </DraggableItem>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="py-4 text-center text-[13px] text-ink-3">찾는 카드가 없어요.</p>
                )}
              </div>
            </>
          )}
        </aside>

        <section data-pair-board className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold tracking-tight">짝 판 <span className="ml-1 text-sm font-normal text-ink-3">줄 {rows.length}개 · 다 채운 줄 {ready.length}개</span></h2>
          </div>
          <Reorder.Group as="ol" axis="y" values={order} onReorder={setLocalOrder} className="space-y-4">
            {order.map((id) => {
              const row = rows.find((r) => r.id === id)!;
              const n = rows.indexOf(row) + 1;
              return (
                <PairRowCard
                  key={id}
                  row={row}
                  n={n}
                  total={rows.length}
                  canEdit={canEdit}
                  active={active?.id === id}
                  dragging={dnd.dragging}
                  over={dnd.over === id}
                  words={words}
                  sent={pairSentState(row, outline)}
                  byId={byId}
                  onActive={() => setActiveId(id)}
                  onField={(f, v) => setField(id, f, v)}
                  onCut={(e) => cut(id, e)}
                  onMove={(dir) => moveRow(id, n - 1 + dir)}
                  onRemove={() => onRemoveRow(id)}
                  onOpen={setViewing}
                  onDragStart={() => setLocalOrder(rows.map((r) => r.id))}
                  onDragEnd={() => commit(id)}
                />
              );
            })}
          </Reorder.Group>
          {cutRows.gone.filter((g) => !rows.some((r) => r.id === g.data.id)).map((g) => (
            <p key={g.data.id} data-pair-gone={g.data.id} className="mt-3 flex flex-wrap items-baseline gap-2 rounded-xl border border-dashed border-line px-5 py-3 text-sm text-ink-3" style={{ animation: "enter-fade 0.2s ease-out" }}>
              <span className="min-w-0 flex-1"><span className="line-through">{g.data.claim.trim() || "주장을 아직 안 쓴 줄"}</span> 줄을 지웠어요.</span>
              <button type="button" onClick={() => { restoreRow(g.at, g.data); cutRows.drop(g); }} className={UNDO_BTN}>↩ 되돌리기 {g.left}초</button>
            </p>
          ))}
          {canEdit ? (
            <div data-drop={NEW} className={clsx("mt-4 rounded-2xl border-2 border-dashed border-line px-5 py-5 text-center", dropClass(dnd.over === NEW, !!dnd.dragging))}>
              {rows.length === 0 ? (
                <div data-pair-example aria-label="예시" className="mx-auto mb-4 max-w-xl rounded-xl bg-paper-2/60 px-4 py-3.5 text-left text-[13px] leading-relaxed text-ink-3">
                  <p className="mb-1.5 font-semibold text-ink-2">(예시) 한 줄은 이렇게 생겼어요</p>
                  <p><b className="mr-1 text-ink-2">① 주장</b>급식 잔반을 줄이려면 먹을 양을 스스로 고르게 해야 한다.</p>
                  <p><b className="mr-1 text-ink-2">② 근거</b>「자율 배식을 한 학교는 잔반이 30% 줄었다.」 <span className="whitespace-nowrap">(왼쪽 카드)</span></p>
                  <p><b className="mr-1 text-ink-2">③ 이음말</b>스스로 고른 양은 남기지 않으려 하기 때문에, 이 결과가 내 주장을 받쳐 준다.</p>
                </div>
              ) : null}
              <Button variant={rows.length ? "secondary" : "primary"} onClick={() => { const id = nanoid(8); addRow(id); setActiveId(id); }} data-pair-add>
                <Plus size={15} /> {rows.length ? "줄 더하기" : "첫 줄 만들기"}
              </Button>
              <p className="mt-2 text-xs text-ink-3">왼쪽 문장 카드를 여기에 놓아도 새 줄이 생겨요.</p>
            </div>
          ) : rows.length === 0 ? (
            <p className="rounded-xl bg-paper-2/50 py-6 text-center text-sm text-ink-3">아직 만든 줄이 없어요.</p>
          ) : null}

          {canEdit && rows.length ? (
            <div data-pair-sendbar className="panel mt-5 flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <p className="min-w-0 flex-1 text-sm text-ink-2">
                {ready.length ? <>다 채운 줄 <b className="text-ink">{ready.length}</b>개를 개요의 가운데 칸으로 보내요. 이미 보낸 줄은 칸이 또 생기지 않고 고쳐져요.</> : <>줄마다 <b className="text-ink">주장 · 근거 1개 이상 · 이음말</b>을 채우면 개요로 보낼 수 있어요.</>}
                {waiting && ready.length ? <span className="block text-[13px] text-warn">덜 채운 줄 {waiting}개는 보내지 않아요.</span> : null}
              </p>
              <Button variant="primary" disabled={!ready.length} onClick={onSend} data-pair-send title={ready.length ? "다 채운 줄을 개요의 가운데 칸으로 보내요" : "아직 다 채운 줄이 없어요"}>
                <Send size={15} /> 개요로 보내기
              </Button>
            </div>
          ) : null}
        </section>
      </div>
      <MaterialDetail material={viewing} onClose={() => setViewing(null)} stage="organize" />
    </div>
  );
}

function PairRowCard({
  row,
  n,
  total,
  canEdit,
  active,
  dragging,
  over,
  words,
  sent,
  byId,
  onActive,
  onField,
  onCut,
  onMove,
  onRemove,
  onOpen,
  onDragStart,
  onDragEnd,
}: {
  row: PairRow;
  n: number;
  total: number;
  canEdit: boolean;
  active: boolean;
  /** 지금 끌고 있는 문장 카드(없으면 null) */
  dragging: string | null;
  over: boolean;
  words: string[];
  sent: "none" | "same" | "changed";
  byId: Map<string, Material>;
  onActive: () => void;
  onField: (field: "claim" | "link", value: string) => void;
  onCut: (e: PairEvidence) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
  onOpen: (m: Material) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const controls = useDragControls();
  const counter = isCounter(row);
  const missing = pairMissing(row);
  const claimRef = useRef<HTMLTextAreaElement>(null);
  const LABEL = "mb-1 flex items-center gap-2 text-[13px] font-semibold text-ink-2";
  // 글이 길어지면 칸이 스스로 커진다(field-sizing). ponytail: 이 CSS 를 모르는 브라우저(Firefox)에서는 3줄 높이 + 스크롤
  const FIELD = "block min-h-[3.25rem] [field-sizing:content]";
  // Tip 의 머리말·낱말 칩: 문장은 만들지 않고 그 글자만 주장 칸에 넣는다
  const addHead = (h: string) => { if (!row.claim.startsWith(h.trim())) onField("claim", `${h}${row.claim}`.slice(0, 300)); claimRef.current?.focus(); };
  const addWord = (w: string) => { onField("claim", `${row.claim}${row.claim && !/\s$/.test(row.claim) ? " " : ""}${w}`.slice(0, 300)); claimRef.current?.focus(); };
  return (
    <Reorder.Item
      as="li"
      value={row.id}
      dragListener={false}
      dragControls={controls}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      whileDrag={{ scale: 1.01, boxShadow: "0 16px 36px -18px rgb(0 0 0 / 0.4)", zIndex: 10 }}
      data-drop={row.id}
      data-pair-row={row.id}
      onPointerDownCapture={onActive}
      onFocusCapture={onActive}
      className={clsx("card relative px-5 pb-4 pt-3.5 transition-shadow duration-200", active && canEdit && "shadow-[0_0_0_2px_var(--accent)]", dropClass(over, !!dragging))}
    >
      <div className="mb-2 flex items-center gap-1.5">
        {canEdit ? (
          <button type="button" onPointerDown={(e) => controls.start(e)} aria-label="끌어서 줄 순서 바꾸기" title="끌어서 줄 순서 바꾸기" className="-ml-2 flex h-8 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-ink-3 hover:bg-paper-2 active:cursor-grabbing">
            <GripVertical size={16} />
          </button>
        ) : null}
        <span className="shrink-0 whitespace-nowrap rounded-full bg-paper-2 px-2.5 py-0.5 text-xs font-bold tabular-nums text-ink-2">{n}번 줄</span>
        {counter ? <span data-pair-counter className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent" title="「다른 관점」 카드가 든 줄이에요. 그 의견에 내가 어떻게 답하는지 써요">↔ 반론 줄</span> : null}
        {row.words?.length ? (
          <span data-pair-words className="flex min-w-0 flex-wrap items-center gap-1" title={row.from === "ai" ? "낱말 지도에서 고른 낱말 · AI 예시 문장에서 시작했어요 — 내 말로 고쳐 써요" : "낱말 지도에서 고른 낱말로 시작한 줄이에요"}>
            {row.words.map((w) => <span key={w} className="rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px] font-medium text-ink-2">{w}</span>)}
            {row.from === "ai" ? <span className="rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-3">AI 예시에서 시작</span> : null}
          </span>
        ) : null}
        <span className="flex-1" />
        {canEdit ? (
          <>
            <button type="button" className={ICON_BTN} onClick={() => onMove(-1)} disabled={n === 1} aria-label="위로" title="위로"><ArrowUp size={15} /></button>
            <button type="button" className={ICON_BTN} onClick={() => onMove(1)} disabled={n === total} aria-label="아래로" title="아래로"><ArrowDown size={15} /></button>
            <button type="button" className={clsx(ICON_BTN, "hover:!bg-bad-soft hover:!text-bad")} onClick={onRemove} aria-label="줄 지우기" title="줄 지우기 (5초 안에 되돌릴 수 있어요)"><Trash2 size={15} /></button>
          </>
        ) : null}
      </div>

      <div className="relative">
        <div className={LABEL}>
          <label htmlFor={`claim-${row.id}`} className="flex-1">① 내 주장 <span className="font-normal text-ink-3">한 문장으로 직접 써요</span></label>
          {canEdit ? <TipButton up tip={(turn) => claimTip(turn, words)} onHead={addHead} onWord={addWord} headLabel="주장 머리" /> : null}
        </div>
        <Textarea ref={claimRef} id={`claim-${row.id}`} rows={2} value={row.claim} onChange={(e) => onField("claim", e.target.value)} disabled={!canEdit} maxLength={300} placeholder="(예시 문장) 급식 잔반을 줄이려면 먹을 양을 스스로 고르게 해야 한다." className={FIELD} />
      </div>

      <p className={clsx(LABEL, "mt-3.5")}>② 근거 <span className="font-normal text-ink-3">{row.evidence.length ? `${row.evidence.length}장` : "왼쪽 문장 카드"}</span></p>
      {row.evidence.length ? (
        <ul className="mb-2 space-y-1.5">
          {row.evidence.map((e) => {
            const m = byId.get(e.materialId);
            const b = basketOf(e.basket);
            return (
              <li key={`${e.materialId}:${e.sentenceNo}`} data-pair-ev={`${e.materialId}:${e.sentenceNo}`} className={clsx("flex items-start gap-2 rounded-xl border-l-4 bg-paper-2/70 px-3 py-2 text-sm", b.tone)}>
                <div className="min-w-0 flex-1">
                  <p>{e.sentence}</p>
                  <button type="button" onClick={() => m && onOpen(m)} className="mt-0.5 block max-w-full cursor-pointer truncate text-left text-xs text-ink-3 hover:text-accent" title={m ? `${m.title} — 자료 열어 보기` : undefined}>
                    {b.label} · {m?.title ?? "지워진 자료"} · {e.sentenceNo}번 문장
                  </button>
                </div>
                {canEdit ? <button type="button" onClick={() => onCut(e)} className={clsx(ICON_BTN, "h-7 w-7 shrink-0")} aria-label="이 줄에서 근거 빼기" title="이 줄에서 빼기 (재료 칸에는 그대로 남아요)"><X size={14} /></button> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {canEdit ? (
        <p className={clsx("rounded-xl border-2 border-dashed border-line text-center text-[13px] text-ink-3", row.evidence.length ? "py-1.5" : "py-4")}>
          {over ? "여기에 놓으세요" : row.evidence.length ? <>근거를 더 넣으려면 카드를 끌어다 놓거나 <b className="whitespace-nowrap">「＋ {n}번 줄에 넣기」</b>를 눌러요</> : <>왼쪽 문장 카드를 여기로 끌어다 놓거나, 카드의 <b className="whitespace-nowrap">「＋ {n}번 줄에 넣기」</b>를 눌러요</>}
        </p>
      ) : !row.evidence.length ? (
        <p className="rounded-xl bg-paper-2/50 py-3 text-center text-[13px] text-ink-3">넣은 근거 없음</p>
      ) : null}

      <label htmlFor={`link-${row.id}`} className={clsx(LABEL, "mt-3.5")}>
        ③ 이음말 <span data-pair-linkhint className="font-normal text-ink-3">{counter ? "이 반대에 나는 어떻게 답하나" : "이 근거가 왜 내 주장을 받쳐 주나"}</span>
      </label>
      <Textarea id={`link-${row.id}`} rows={2} value={row.link} onChange={(e) => onField("link", e.target.value)} disabled={!canEdit} maxLength={500} placeholder={counter ? "(예시 문장) 그런 걱정도 있지만, 남은 음식을 더 받을 수 있게 하면 해결할 수 있다." : "(예시 문장) 스스로 고른 양은 남기지 않으려 하기 때문에, 이 결과가 내 주장을 받쳐 준다."} className={FIELD} />

      <p data-pair-state={missing.length ? "waiting" : sent} className={clsx("mt-3 text-[13px] font-medium", missing.length ? "text-warn" : sent === "changed" ? "text-accent" : "text-ok")}>
        {missing.length ? `아직 빈 곳: ${missing.join(" · ")}` : sent === "same" ? "✓ 개요에 보냈어요" : sent === "changed" ? "✎ 보낸 뒤에 고쳤어요. 「개요로 보내기」를 다시 누르면 개요도 바뀌어요" : "✓ 다 채웠어요. 개요로 보낼 수 있어요"}
      </p>
    </Reorder.Item>
  );
}
