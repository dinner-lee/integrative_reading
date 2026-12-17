"use client";

import { LiveList, LiveObject } from "@liveblocks/client";
import { useRoom } from "@liveblocks/react";
import { getYjsProviderForRoom } from "@liveblocks/yjs";
import { useMutation, useStorage, useUpdateMyPresence } from "../live";
import { ArrowDown, ArrowUp, Check, Ellipsis, GripVertical, Link2, ListTree, MessageCircle, Plus, Trash2, X } from "lucide-react";
import { AnimatePresence, Reorder, motion } from "motion/react";
import { nanoid } from "nanoid";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EvidenceCandidates } from "../analysis/EvidenceCandidates";
import { dropRef, putRef, textHas, type EvidenceRef } from "@/lib/evidence-refs";
import { GROUP_DRAFT_FIELD, studentDraftField } from "@/lib/rooms";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { SCAFFOLD_CONTENT } from "@/lib/scaffold-content";
import { track, trackDebounced } from "@/lib/client/logger";
import { springs } from "../../motion";
import { MenuItem, MenuSection, PopMenu } from "../../SettingsMenu";
import { Button, Collapse, Empty, SectionTitle, Segmented, Spinner, StepNum, Textarea, clsx, clusterColor } from "../../ui";
import { useRoomCtx, useGroupWord } from "../context";
import { Discussion } from "../Discussion";
import { OutlineEvidence } from "../write/OutlineEvidence";
import { BasketCards, useBasketItems } from "./BasketEvidence";
import { FloatingBasket, useWideScreen } from "./BasketPanel";
import { PairBoard } from "./PairBoard";
import { PREFIX, type Item } from "./Analyze2Stage";
import { DraggableItem, dropClass, useDragToDrop } from "../dnd";
import { mergeClusters, mergeDecisions, useScopedMaterials, useSource, type ClusterImm } from "../Space";
import { MaterialDetail } from "../MaterialDetail";
import { PlanSummary } from "../PlanSummary";
import { FocusDots } from "../Presence";
import type { Material } from "../types";
import type { SectionData } from "../../../../liveblocks.config";
import { MissingLink } from "../Missing";
import { UNDO_BTN, useGone } from "../useGone";

const ROLES = { intro: "처음", body: "가운데", conclusion: "끝" } as const;
type Role = keyof typeof ROLES;

/** 표현하기 초안(모둠 글·내 글)에 그 문장이 인용돼 있나. 초안은 읽기만 한다. 「예시 보기」 창(방 없음)에서는 늘 false */
function useDraftHas() {
  const room = useRoom({ allowOutsideRoom: true });
  const { viewer } = useRoomCtx();
  const has = useRef<(sentence: string) => boolean>(() => false);
  useEffect(() => {
    if (!room) return;
    const doc = getYjsProviderForRoom(room).getYDoc();
    const plain = (field: string) => doc.getXmlFragment(field).toString().replace(/<[^>]+>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
    has.current = (sentence) => [GROUP_DRAFT_FIELD, studentDraftField(viewer.id)].some((f) => textHas(plain(f), sentence));
  }, [room, viewer.id]);
  return useCallback((sentence: string) => has.current(sentence), []);
}

/** 짝 맞추기 ↔ 개요 탭 바꾸기: window.dispatchEvent(new CustomEvent(ORGANIZE_TAB, { detail: "pair" })) */
const ORGANIZE_TAB = "organize:tab";
const ORGANIZE_TABS = [
  { key: "pair", label: "짝 맞추기", icon: Link2 },
  { key: "outline", label: "개요", icon: ListTree },
] as const;

/**
 * 조직하기. 시험용 반(88888)에서만 맨 앞에 「주장–근거 짝 맞추기」 탭이 붙는다(다른 반은 개요 화면 그대로).
 * 탭을 옮겨도 두 화면을 없애지 않고 숨겨 둔다(쓰던 글·펼친 것 유지).
 */
export function OrganizeStage() {
  const sandbox = !!useRoomCtx().me?.classroom.sandbox;
  const [tab, setTab] = useState<(typeof ORGANIZE_TABS)[number]["key"]>("pair");
  // 개요로 보낸 뒤 알림: 탭 바로 아래 작은 줄로 4초(떠 있는 알림이 자료·개요 글을 덮지 않게)
  const [sentMsg, setSentMsg] = useState("");
  useEffect(() => {
    if (!sentMsg) return;
    const t = setTimeout(() => setSentMsg(""), 4000);
    return () => clearTimeout(t);
  }, [sentMsg]);
  useEffect(() => {
    const on = (e: Event) => setTab((e as CustomEvent<"pair" | "outline">).detail);
    window.addEventListener(ORGANIZE_TAB, on);
    return () => window.removeEventListener(ORGANIZE_TAB, on);
  }, []);
  // 낱말 지도: 분석 2.0 과 같은 떠 있는 창(시험용 반은 구를 누르면 「문장 만들기」로)
  if (!sandbox) return <OutlineStage />;
  return (
    <div className="mx-auto max-w-6xl">
      {/* 분석하기 2.0 과 같은 큰 알약 탭 */}
      <div role="tablist" aria-label="조직하기 메뉴" className="mx-auto mb-5 flex w-fit max-w-full gap-1 rounded-full bg-paper-2 p-1.5 shadow-[0_0_0_1px_var(--line)]" data-testid="organize-tabs">
        {ORGANIZE_TABS.map((t, i) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => {
              setTab(t.key);
              track("organize.tab", { tab: t.key }, { stage: "organize" });
            }}
            className={clsx("pressable flex cursor-pointer items-center gap-2 rounded-full px-5 py-2.5 text-[15.5px] font-semibold transition-colors duration-200 max-sm:px-3.5 max-sm:text-[14px]", tab === t.key ? "bg-primary text-on-primary shadow" : "text-ink-2 hover:bg-paper-3 hover:text-ink")}
          >
            <t.icon size={17} aria-hidden />
            {i + 1}. {t.label}
          </button>
        ))}
      </div>
      <AnimatePresence>
        {sentMsg ? (
          <motion.p key="sent" data-pair-sent-msg role="status" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="-mt-2 mb-4 overflow-hidden text-center">
            <span className="inline-block rounded-full bg-ok-soft px-4 py-1.5 text-[13px] font-medium text-ink">{sentMsg}</span>
          </motion.p>
        ) : null}
      </AnimatePresence>
      <div hidden={tab !== "pair"}>
        <PairBoard onSent={(m) => { setTab("outline"); setSentMsg(m); window.scrollTo({ top: 0 }); }} />
      </div>
      <div hidden={tab !== "outline"}>
        <OutlineStage />
      </div>
    </div>
  );
}

/** 개요: 왼쪽은 선정한 자료 목록, 오른쪽은 처음·가운데·끝 개요 칸 */
function OutlineStage() {
  const { canEdit, viewer } = useRoomCtx();
  const gw = useGroupWord();
  // 선정한 자료·묶음은 생성 단계를 한 곳에서 이어 받는다 (개별 생성 → 모둠 조직이면 모둠원 것을 모음)
  const { materials } = useScopedMaterials();
  const gen = useSource("generate");
  const clusters = mergeClusters(gen.parts);
  const decisions = mergeDecisions(gen.parts, materials);
  const outlineRaw = useStorage((root) => root.outline ?? null);
  const outline = useMemo(() => outlineRaw ?? [], [outlineRaw]);
  const updatePresence = useUpdateMyPresence();
  const draftHas = useDraftHas();
  const [filter, setFilter] = useState<"selected" | "hold">("selected");
  const [viewing, setViewing] = useState<Material | null>(null);
  const byId = useMemo(() => new Map((materials ?? []).map((m) => [m.id, m])), [materials]);
  // 분석하기 2.0: 바구니 문장 카드를 그대로 왼쪽에 (1.0이면 빈 목록 → 지금처럼 묶음별 자료)
  const basket = useBasketItems(SCAFFOLD_CONFIG.analyzeV2 && viewer.role === "student");
  const wideBasket = useWideScreen(); // 넓은 화면: 자료·문장 바구니 칸은 아래쪽 떠 있는 창

  const placedCount = useMemo(() => {
    const m = new Map<string, number>();
    outline.forEach((s) => s.materialIds.forEach((id) => m.set(id, (m.get(id) ?? 0) + 1)));
    return m;
  }, [outline]);

  const addSection = useMutation(({ storage }) => {
    const id = nanoid(8);
    const list = storage.get("outline");
    let at = list.length;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list.get(i)!.get("role") === "conclusion") at = i;
      else break;
    }
    let n = 1;
    list.forEach((s) => {
      if (s.get("role") === "body") n++;
    });
    list.insert(new LiveObject({ id, title: `가운데 ${n}`, role: "body" as Role, point: "", materialIds: new LiveList<string>([]) }), at);
    track("outline.add_section", { sectionId: id }, { stage: "organize" });
  }, []);

  const place = useMutation(({ storage }, sectionId: string, materialId: string) => {
    const s = storage.get("outline").find((x) => x.get("id") === sectionId);
    if (!s || s.get("materialIds").indexOf(materialId) >= 0) return;
    s.get("materialIds").push(materialId);
    track("outline.place", { sectionId, materialId, via: "drag" }, { stage: "organize" });
  }, []);

  // 문장 카드: 자료를 칸에 넣고 그 문장을 칸의 근거(evidence)로 담는다 → 표현하기 개요 탭에 그대로 이어짐
  const placeSentence = useMutation(({ storage }, sectionId: string, it: Item) => {
    const s = storage.get("outline").find((x) => x.get("id") === sectionId);
    if (!s) return;
    if (s.get("materialIds").indexOf(it.materialId) < 0) s.get("materialIds").push(it.materialId);
    const ev = s.get("evidence") ?? [];
    if (!ev.some((e) => e.materialId === it.materialId && e.sentenceNo === it.sentenceNumber)) s.set("evidence", [...ev, { materialId: it.materialId, sentenceNo: it.sentenceNumber }]);
    track("outline.place", { sectionId, materialId: it.materialId, sentenceNo: it.sentenceNumber, basket: it.basket, via: "basket" }, { stage: "organize" });
  }, []);

  // 칸 지우기: 확인 창 없이 바로 지우고, 그 자리에 5초 동안 「↩ 되돌리기」
  const cutSections = useGone<{ at: number; data: SectionView }>();
  const removeSection = useMutation(({ storage }, data: SectionView) => {
    const list = storage.get("outline");
    const at = list.findIndex((x) => x.get("id") === data.id);
    if (at >= 0) list.delete(at);
    track("outline.delete_section", { sectionId: data.id, materials: data.materialIds.length, evidence: data.evidence?.length ?? 0 }, { stage: "organize" });
  }, []);
  const restoreSection = useMutation(({ storage }, at: number, data: SectionView) => {
    const list = storage.get("outline");
    if (list.some((x) => x.get("id") === data.id)) return;
    const plain = JSON.parse(JSON.stringify(data)) as Omit<SectionData, "materialIds"> & { materialIds: string[] };
    list.insert(new LiveObject<SectionData>({ ...plain, materialIds: new LiveList<string>(plain.materialIds) }), Math.min(at, list.length));
    track("outline.restore_section", { sectionId: data.id, at }, { stage: "organize" });
  }, []);
  const onRemoveSection = (id: string) => {
    const at = outline.findIndex((x) => x.id === id);
    if (at < 0) return;
    const data = outline[at] as SectionView;
    removeSection(data);
    cutSections.push({ at, data });
  };
  const goneSection = (g: (typeof cutSections.gone)[number]) => (
    <li key={`gone-${g.data.id}`} data-sec-gone={g.data.id} className="flex flex-wrap items-baseline gap-2 rounded-xl border border-dashed border-line px-5 py-3 text-sm text-ink-3" style={{ animation: "enter-fade 0.2s ease-out" }}>
      <span className="min-w-0 flex-1"><span className="line-through">‘{g.data.title || "이름 없는 칸"}’ 칸</span>을 지웠어요.{g.data.materialIds.length ? ` 넣어 둔 자료 ${g.data.materialIds.length}개는 왼쪽 목록에 그대로 남아요.` : ""}</span>
      <button type="button" onClick={() => { restoreSection(g.at, g.data); cutSections.drop(g); }} className={UNDO_BTN}>↩ 되돌리기 {g.left}초</button>
    </li>
  );

  const onDrop = useCallback((id: string, sectionId: string) => {
    if (!id.startsWith(PREFIX)) return place(sectionId, id);
    const it = basket.find(([k]) => k === id)?.[1];
    if (it) placeSentence(sectionId, it);
  }, [place, placeSentence, basket]);
  const dnd = useDragToDrop(onDrop);
  // 끄는 카드가 왼쪽 목록(스크롤 칸)에 잘려 안 보이지 않게, 목록이 한 화면에 다 들어올 때는 끄는 동안 넘침을 풀어 준다
  // ponytail: 목록이 길어 스크롤되는 경우는 그대로 잘린다 — 필요해지면 끄는 카드를 body 로 옮겨 그리기(portal)
  const listRef = useRef<HTMLDivElement>(null);
  const [spill, setSpill] = useState(false);
  const lift = {
    ...dnd,
    handlers: (id: string) => {
      const h = dnd.handlers(id);
      return {
        ...h,
        onDragStart: () => { const el = listRef.current; setSpill(!!el && el.scrollHeight <= el.clientHeight + 1); h.onDragStart(); },
        onDragEnd: (...a: Parameters<typeof h.onDragEnd>) => { setSpill(false); h.onDragEnd(...a); },
      };
    },
  };

  if (!materials || !gen.ready) {
    return (
      <div className="flex items-center gap-2 py-10 text-sm text-ink-3">
        <Spinner /> 불러오는 중…
      </div>
    );
  }

  const status = (id: string) => decisions?.[id]?.status ?? "undecided";
  const visible = (id: string) => status(id) === "selected" || (filter === "hold" && status(id) === "hold");
  const selectedTotal = materials.filter((m) => status(m.id) === "selected").length;
  const unplacedSelected = materials.filter((m) => status(m.id) === "selected" && !placedCount.get(m.id)).length;
  const useCards = basket.filter(([, it]) => it.basket === "use" && byId.has(it.materialId));
  const sentencePlaced = (key: string) => {
    const it = basket.find(([k]) => k === key)?.[1];
    return !!it && outline.some((s) => s.evidence?.some((e) => e.materialId === it.materialId && e.sentenceNo === it.sentenceNumber));
  };
  const unplacedCards = useCards.filter(([k]) => !sentencePlaced(k)).length;
  // 묶음에 안 든 선정 자료도 보여 준다 (문장 카드로 이미 보이는 자료는 빼고)
  const inCluster = new Set(clusters.flatMap((c) => c.materialIds));
  const asCard = new Set(useCards.map(([, it]) => it.materialId));
  const loose = materials.filter((m) => !inCluster.has(m.id) && !asCard.has(m.id)).map((m) => m.id);
  const groups = loose.length ? [...clusters, { id: "_loose", name: "묶음에 넣지 않은 자료", keywords: [], materialIds: loose }] : clusters;

  // 넓은 화면: 자료·문장 바구니 칸은 아래쪽 넓은 떠 있는 창(분석하기·짝 맞추기와 자리 공유) — 12/17 사장님
  // 끄는 카드가 오른쪽 개요 칸 밑으로 숨지 않게, 끄는 동안 이 칸을 위로 올린다
  const materialsPanel = (
        <aside className={clsx("panel p-5", wideBasket ? "rounded-t-none" : "@[760px]:sticky @[760px]:top-24 @[760px]:self-start", dnd.dragging && "z-30")}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold tracking-tight">🧺 문장 바구니 · 자료</h2>
            <Segmented
              size="sm"
              value={filter}
              onChange={setFilter}
              options={[
                { value: "selected", label: "선정" },
                { value: "hold", label: "보류까지" },
              ]}
            />
          </div>
          <p className="mb-4 text-sm text-ink-3">
            {useCards.length ? (
              <>쓸 근거 {useCards.length}개 중 아직 넣지 않은 문장 <b className={unplacedCards ? "text-warn" : "text-ink"}>{unplacedCards}</b>개</>
            ) : (
              <>선정 {selectedTotal}개 중 아직 넣지 않은 자료 <b className={unplacedSelected ? "text-warn" : "text-ink"}>{unplacedSelected}</b>개</>
            )}
          </p>
          {selectedTotal === 0 && !basket.length && filter === "selected" ? (
            <Empty title="선정한 자료가 없어요">자료 분석하기의 <StepNum n={5} stage="analyze" /> 이름·선별에서 자료를 ‘선정’해 주세요.<MissingLink action="organize.place" /></Empty>
          ) : (
            <div ref={listRef} className={clsx("max-h-[65vh] space-y-5 pr-1", spill ? "overflow-visible" : "overflow-y-auto")}>
              <BasketCards items={basket} byId={byId} placed={sentencePlaced} canEdit={canEdit} dnd={lift} onOpen={setViewing} />
              {groups.map((c, i) => {
                const ids = c.materialIds.filter(visible);
                if (!ids.length) return null;
                return (
                  <div key={c.id}>
                    <p className="mb-1.5 flex items-center gap-2 text-[13px] font-semibold text-ink-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: clusterColor(i) }} />
                      {c.name || `이름 없는 묶음 ${i + 1}`}
                    </p>
                    {SCAFFOLD_CONFIG.enabled && c.keywords?.length ? (
                      <div className="mb-2 flex flex-wrap gap-1" aria-label="저장된 대표 낱말">
                        {c.keywords.map((word, j) => <span key={`${word}-${j}`} className="rounded-full bg-paper-2 px-2 py-1 text-xs text-ink-2">{word}</span>)}
                      </div>
                    ) : null}
                    <ul className="space-y-1">
                      {ids.map((id) => {
                        const m = byId.get(id);
                        if (!m) return null;
                        const n = placedCount.get(id) ?? 0;
                        return (
                          <DraggableItem
                            key={id}
                            id={id}
                            enabled={canEdit}
                            handlers={lift.handlers(id)}
                            className={clsx("flex items-center gap-2 rounded-xl px-3 py-2 text-sm", canEdit && "cursor-grab active:cursor-grabbing", n ? "text-ink-3" : "card-sm")}
                          >
                            {canEdit ? <GripVertical size={14} className="shrink-0 text-ink-3/70" aria-hidden /> : null}
                            <button onClick={() => setViewing(m)} onPointerDown={(e) => e.stopPropagation()} className="min-w-0 flex-1 truncate text-left hover:text-accent">
                              {m.title}
                            </button>
                            {status(id) === "hold" ? <span className="text-[11px] font-medium text-warn">보류</span> : null}
                            {n ? <Check size={14} className="shrink-0 text-ok" aria-label={`${n}곳에 넣음`} /> : null}
                          </DraggableItem>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
  );
  return (
    // @container: 왼쪽 안내 칸이 열리면 화면이 넓어도 쓸 폭이 좁아진다 → 화면 폭(lg)이 아니라 실제 폭으로 두 칸/한 칸을 정한다
    <div className="@container mx-auto max-w-6xl">
      <SectionTitle title="조직하기" desc="선정한 자료를 개요의 어느 칸에 쓸지 정해요. 왼쪽 자료를 오른쪽 칸으로 끌어다 놓아요." />
      <PlanSummary className={gen.merged ? "mb-3" : "mb-8"} />
      {gen.merged ? <p className="mb-8 text-[13px] text-ink-3">{gw === "모둠" ? "자료 모으기·분석하기를 각자 했어요. 모둠원 각자가 선정한 자료를 모아 보여 줘요." : "내가 선정한 자료를 모아 보여 줘요."}</p> : null}
      {wideBasket ? <FloatingBasket draggingOut={!!lift.dragging || !!dnd.dragging}>{materialsPanel}</FloatingBasket> : null}
      <div className={clsx("grid gap-10", !wideBasket && "@[760px]:grid-cols-[300px_minmax(0,1fr)]")}>
        {wideBasket ? null : materialsPanel}

        <section>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold tracking-tight">개요</h2>
            {canEdit ? (
              <Button size="sm" onClick={addSection}>
                <Plus size={14} /> 가운데 칸 더하기
              </Button>
            ) : null}
          </div>
          <ol className="space-y-4">
            {outline.map((s, i) => (
              <Fragment key={s.id}>
              {cutSections.gone.filter((g) => g.at === i).map(goneSection)}
              <SectionCard
                section={s}
                index={i}
                total={outline.length}
                byId={byId}
                clusters={clusters}
                selectedIds={materials.filter((m) => status(m.id) === "selected").map((m) => m.id)}
                canEdit={canEdit}
                dragging={dnd.dragging}
                over={dnd.over === s.id && !!dnd.dragging && !s.materialIds.includes(dnd.dragging)}
                candidates={materials.filter((m) => visible(m.id) && !s.materialIds.includes(m.id))}
                onPlace={(mid) => place(s.id, mid)}
                onOpen={setViewing}
                onFocus={() => updatePresence({ focus: s.id })}
                onRemove={() => onRemoveSection(s.id)}
                draftHas={draftHas}
              />
              </Fragment>
            ))}
            {cutSections.gone.filter((g) => g.at >= outline.length).map(goneSection)}
          </ol>
        </section>
      </div>
      <MaterialDetail material={viewing} onClose={() => setViewing(null)} stage="organize" />
    </div>
  );
}

type SectionView = { id: string; title: string; role: Role; point: string; evidenceClusterId?: string; materialIds: readonly string[]; evidence?: readonly { materialId: string; sentenceNo: number }[]; pairId?: string; link?: string; counter?: boolean };

function SectionCard({
  section: s,
  index,
  total,
  byId,
  clusters,
  selectedIds,
  canEdit,
  over,
  dragging,
  candidates,
  onPlace,
  onOpen,
  onFocus,
  onRemove,
  draftHas,
}: {
  section: SectionView;
  index: number;
  total: number;
  byId: Map<string, Material>;
  clusters: ClusterImm[];
  selectedIds: string[];
  canEdit: boolean;
  over: boolean;
  dragging: string | null;
  candidates: Material[];
  onPlace: (materialId: string) => void;
  onOpen: (m: Material) => void;
  onFocus: () => void;
  onRemove: () => void;
  draftHas: (sentence: string) => boolean;
}) {
  const gw = useGroupWord();
  const [talk, setTalk] = useState(false);

  const update = useMutation(({ storage }, field: "title" | "point" | "role", value: string) => {
    storage.get("outline").find((x) => x.get("id") === s.id)?.set(field, value as never);
    trackDebounced(`outline.${field}.${s.id}`, "outline.edit", { sectionId: s.id, field, value }, { stage: "organize" });
  }, [s.id]);

  const selectEvidence = useMutation(({ storage }, clusterId: string) => {
    if (!canEdit || (clusterId && !clusters.some((c) => c.id === clusterId))) return;
    const section = storage.get("outline").find((x) => x.get("id") === s.id);
    if (!section) return;
    section.set("evidenceClusterId", clusterId);
    track("outline.evidence_cluster", { sectionId: s.id, clusterId: clusterId || null }, { stage: "organize" });
  }, [s.id, canEdit, clusters]);

  const unplace = useMutation(({ storage }, materialId: string) => {
    const ids = storage.get("outline").find((x) => x.get("id") === s.id)?.get("materialIds");
    const idx = ids?.indexOf(materialId) ?? -1;
    if (ids && idx >= 0) ids.delete(idx);
    // 칸에서 자료를 빼면 그 자료에서 담은 근거 문장도 같이 뺀다
    const section = storage.get("outline").find((x) => x.get("id") === s.id);
    const ev = section?.get("evidence");
    if (section && ev?.some((e) => e.materialId === materialId)) section.set("evidence", ev.filter((e) => e.materialId !== materialId));
    track("outline.unplace", { sectionId: s.id, materialId }, { stage: "organize" });
  }, [s.id]);
  // 자료 ✕ 빼기 되돌리기: 자료를 원래 자리에, 같이 빠진 근거 문장도 원래 자리에. 그 줄 아래 5초 동안 「↩ 되돌리기」
  const cutMaterials = useGone<{ materialId: string; at: number; evidence: (EvidenceRef & { at: number })[] }>();
  const replaceMaterial = useMutation(({ storage }, materialId: string, at: number, evidence: (EvidenceRef & { at: number })[]) => {
    const section = storage.get("outline").find((x) => x.get("id") === s.id);
    if (!section) return;
    const ids = section.get("materialIds");
    if (ids.indexOf(materialId) < 0) ids.insert(materialId, Math.min(at, ids.length));
    if (evidence.length) section.set("evidence", evidence.reduce((ev, e) => putRef(ev, e, e.at), [...(section.get("evidence") ?? [])]));
    track("outline.unplace_undo", { sectionId: s.id, materialId, at, evidence: evidence.length }, { stage: "organize" });
  }, [s.id]);
  const onUnplace = (materialId: string) => {
    const at = s.materialIds.indexOf(materialId);
    if (!canEdit || at < 0) return;
    const evidence = (s.evidence ?? []).map((e, i) => ({ materialId: e.materialId, sentenceNo: e.sentenceNo, at: i })).filter((e) => e.materialId === materialId);
    unplace(materialId);
    cutMaterials.push({ materialId, at, evidence });
  };
  // 다른 길(다시 끌어다 놓기 등)로 이미 돌아온 자료는 되돌리기 줄을 치운다
  const goneMaterials = cutMaterials.gone.filter((g) => !s.materialIds.includes(g.materialId));

  // 담은 근거 문장 하나만 빼기 / 되돌리기 (자료는 칸에 그대로). 지우면 그 줄에 5초 동안 「↩ 되돌리기」
  const [gone, setGone] = useState<(EvidenceRef & { at: number; sentence: string; left: number; note: string })[]>([]);
  const ticking = gone.length > 0;
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setGone((g) => g.map((x) => ({ ...x, left: x.left - 1 })).filter((x) => x.left > 0)), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  const cutEvidence = useMutation(({ storage }, ref: EvidenceRef, quoted: boolean) => {
    const section = storage.get("outline").find((x) => x.get("id") === s.id);
    const { at, next } = dropRef(section?.get("evidence") ?? [], ref);
    if (!section || at < 0) return;
    section.set("evidence", next);
    track("evidence.remove", { sectionId: s.id, materialId: ref.materialId, sentenceNo: ref.sentenceNo, at, quotedInDraft: quoted }, { stage: "organize" });
  }, [s.id]);
  const putEvidence = useMutation(({ storage }, ref: EvidenceRef, at: number) => {
    const section = storage.get("outline").find((x) => x.get("id") === s.id);
    if (!section) return;
    // 그 사이 자료를 칸에서 뺐으면 자료도 다시 넣는다(문장 카드를 칸에 놓을 때와 같게)
    if (section.get("materialIds").indexOf(ref.materialId) < 0) section.get("materialIds").push(ref.materialId);
    section.set("evidence", putRef(section.get("evidence") ?? [], ref, at));
    track("evidence.restore", { sectionId: s.id, materialId: ref.materialId, sentenceNo: ref.sentenceNo, at }, { stage: "organize" });
  }, [s.id]);
  // ✏️ 담은 근거 문장 고치기: 자리(자료·문장 번호)는 그대로, 글만 text 로. undefined = 자료 원문으로
  const editEvidence = useMutation(({ storage }, ref: EvidenceRef, text: string | undefined) => {
    const section = storage.get("outline").find((x) => x.get("id") === s.id);
    const ev = section?.get("evidence");
    if (!section || !ev) return;
    section.set("evidence", ev.map((e) => (e.materialId === ref.materialId && e.sentenceNo === ref.sentenceNo ? { materialId: e.materialId, sentenceNo: e.sentenceNo, ...(text ? { text } : {}) } : e)));
    track("evidence.edit", { sectionId: s.id, materialId: ref.materialId, sentenceNo: ref.sentenceNo, reverted: !text, chars: text?.length ?? 0 }, { stage: "organize" });
  }, [s.id]);
  const onCutEvidence = (ref: EvidenceRef, sentence: string) => {
    if (!canEdit) return;
    const at = (s.evidence ?? []).findIndex((e) => e.materialId === ref.materialId && e.sentenceNo === ref.sentenceNo);
    if (at < 0) return;
    const quoted = draftHas(sentence);
    cutEvidence({ materialId: ref.materialId, sentenceNo: ref.sentenceNo }, quoted);
    setGone((g) => [...g.filter((x) => !(x.materialId === ref.materialId && x.sentenceNo === ref.sentenceNo)), { materialId: ref.materialId, sentenceNo: ref.sentenceNo, ...(ref.text ? { text: ref.text } : {}), at, sentence, left: 5, note: quoted ? "표현하기 초안의 인용은 그대로 남아요" : "" }]);
  };
  // 다른 길(문장 카드를 다시 놓기·근거로 담기)로 이미 돌아온 문장은 되돌리기 줄을 치운다
  const goneRows = gone.filter((g) => !(s.evidence ?? []).some((e) => e.materialId === g.materialId && e.sentenceNo === g.sentenceNo));

  const moveMaterialTo = useMutation(({ storage }, materialId: string, to: number) => {
    const ids = storage.get("outline").find((x) => x.get("id") === s.id)?.get("materialIds");
    if (!ids) return;
    const from = ids.indexOf(materialId);
    if (from >= 0 && to >= 0 && to < ids.length && from !== to) {
      ids.move(from, to);
      track("outline.reorder_material", { sectionId: s.id, materialId, from, to }, { stage: "organize" });
    }
  }, [s.id]);

  const reorder = useMutation(({ storage }, dir: -1 | 1) => {
    const list = storage.get("outline");
    const from = list.findIndex((x) => x.get("id") === s.id);
    const to = from + dir;
    if (from < 0 || to < 0 || to >= list.length) return;
    list.move(from, to);
    track("outline.reorder", { sectionId: s.id, from, to }, { stage: "organize" });
  }, [s.id]);

  // 칸 안 자료 순서: 끄는 동안은 로컬 순서, 놓으면 한 번만 저장
  const [localOrder, setLocalOrder] = useState<string[] | null>(null);
  const order = localOrder ?? [...s.materialIds];
  const commit = (id: string) => {
    if (localOrder) moveMaterialTo(id, localOrder.indexOf(id));
    setLocalOrder(null);
  };

  return (
    <motion.li layout transition={springs.default} data-drop={s.id} onMouseEnter={onFocus} onFocusCapture={onFocus} className={clsx("card", dropClass(over, !!dragging, !dragging || !s.materialIds.includes(dragging)))}>
      <div className="flex items-start gap-3 px-5 pt-4">
        <span className={clsx("mt-2 shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold", s.role === "intro" ? "bg-accent-soft text-accent" : s.role === "conclusion" ? "bg-ok-soft text-ok" : "bg-paper-2 text-ink-2")}>
          {ROLES[s.role]}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {/* 한 줄 입력칸이면 긴 소제목이 잘려서, 글 길이만큼 줄이 늘어나는 칸(줄바꿈은 막음) */}
            <textarea
              rows={1}
              value={s.title}
              onChange={(e) => update("title", e.target.value.replace(/\n/g, " "))}
              onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && e.preventDefault()}
              disabled={!canEdit}
              maxLength={60}
              aria-label="칸 제목"
              placeholder="소제목"
              className="w-full resize-none bg-transparent text-lg font-bold tracking-tight outline-none [field-sizing:content] placeholder:text-ink-3 disabled:text-ink"
            />
            <FocusDots stage="organize" focus={s.id} />
          </div>
          {SCAFFOLD_CONFIG.enabled ? <label htmlFor={`point-${s.id}`} className="mt-2 block text-xs font-semibold text-ink-3">{SCAFFOLD_CONTENT.pointLabel}</label> : null}
          <Textarea
            id={`point-${s.id}`}
            rows={2}
            value={s.point}
            onChange={(e) => update("point", e.target.value)}
            disabled={!canEdit}
            maxLength={800}
            placeholder={SCAFFOLD_CONFIG.enabled ? SCAFFOLD_CONTENT.pointExamples[s.role] : s.role === "intro" ? "화제를 어떻게 소개하고 독자의 관심을 끌까요?" : s.role === "conclusion" ? "무엇을 정리하고 강조할까요?" : "이 부분에서 전할 중심 내용"}
            // 모든 반: 글(또는 예시 문장) 길이에 맞춰 칸이 스스로 커진다, 최소 2줄. ponytail: field-sizing 을 모르는 브라우저(Firefox)는 2줄 + 스크롤
            className="mt-1 block min-h-[3.25rem] !bg-transparent !px-0 py-1 text-sm text-ink-2 !shadow-none [field-sizing:content] focus:!shadow-none"
          />
          {/* 짝 맞추기에서 보낸 칸(시험용 반): 주장 = 위 핵심 문장, 이음말은 여기 보여 주고 짝 맞추기에서 고친다 */}
          {s.pairId ? (
            <p data-pair-link={s.pairId} className="mt-1 rounded-lg bg-paper-2/60 px-3 py-2 text-[13px] leading-relaxed text-ink-2">
              <b className="mr-1.5 text-ink">{s.counter ? "↔ 반대에 대한 내 답" : "이음말"}</b>{s.link}
              <button type="button" onClick={() => window.dispatchEvent(new CustomEvent(ORGANIZE_TAB, { detail: "pair" }))} className="ml-2 cursor-pointer whitespace-nowrap text-xs text-accent underline underline-offset-2" title="이 칸은 짝 맞추기에서 보낸 칸이에요. 거기서 고치고 다시 보내면 여기도 바뀌어요">짝 맞추기에서 고치기</button>
            </p>
          ) : null}
        </div>
        <PopMenu icon={Ellipsis} label="칸 메뉴">
          <MenuSection>
            <MenuItem onClick={() => setTalk((v) => !v)}>
              <MessageCircle size={15} /> {talk ? "논의 닫기" : `${gw} 논의`}
            </MenuItem>
          </MenuSection>
          {canEdit ? (
            <>
              <MenuSection title="위치">
                <MenuItem onClick={() => reorder(-1)} disabled={index === 0} className="disabled:opacity-40">
                  <ArrowUp size={15} /> 위로
                </MenuItem>
                <MenuItem onClick={() => reorder(1)} disabled={index === total - 1} className="disabled:opacity-40">
                  <ArrowDown size={15} /> 아래로
                </MenuItem>
              </MenuSection>
              <MenuSection title="역할">
                {(Object.keys(ROLES) as Role[]).map((r) => (
                  <MenuItem key={r} onClick={() => update("role", r)} aria-pressed={s.role === r}>
                    <span className="w-[15px]">{s.role === r ? <Check size={15} /> : null}</span> {ROLES[r]}
                  </MenuItem>
                ))}
              </MenuSection>
              <MenuSection>
                <MenuItem onClick={onRemove} className="text-bad hover:bg-bad-soft" title="5초 안에 되돌릴 수 있어요">
                  <Trash2 size={15} /> 칸 지우기
                </MenuItem>
              </MenuSection>
            </>
          ) : null}
        </PopMenu>
      </div>

      <div className="px-5 pb-4 pt-3">
        {SCAFFOLD_CONFIG.enabled ? (
          <label className="mb-3 block text-sm font-semibold">
            이 문단의 근거 묶음
            <select value={s.evidenceClusterId ?? ""} disabled={!canEdit} onChange={(e) => selectEvidence(e.target.value)} className="mt-1 block w-full rounded-xl border border-line bg-surface p-2 text-sm font-normal text-ink">
              <option value="">선택하지 않음</option>
              {s.evidenceClusterId && !clusters.some((c) => c.id === s.evidenceClusterId) ? <option value={s.evidenceClusterId} disabled>이전 묶음 (현재 목록에 없음)</option> : null}
              {clusters.map((c, i) => <option key={c.id} value={c.id}>{c.name || `이름 없는 묶음 ${i + 1}`}</option>)}
            </select>
            <span className="mt-1 block text-xs font-normal text-ink-3">묶음만 연결해요. 문장이나 자료를 자동으로 넣지 않아요.</span>
          </label>
        ) : null}
        {s.evidence?.length || goneRows.length ? <div className="mb-3" data-ev-box={s.id}>
          <p data-ev-count className="mb-1.5 px-3 text-xs font-semibold text-ok">✓ 담은 근거 {s.evidence?.length ?? 0}개</p>
          {s.evidence?.length ? <OutlineEvidence refs={s.evidence} materials={[...byId.values()]} onRemove={canEdit ? onCutEvidence : undefined} onEdit={canEdit ? editEvidence : undefined} /> : null}
          {goneRows.map((g) => <p key={`${g.materialId}:${g.sentenceNo}`} data-ev-gone={`${g.materialId}:${g.sentenceNo}`} className="mt-2 flex items-baseline gap-2 px-3 text-xs text-ink-3" style={{ animation: "enter-fade 0.2s ease-out" }}>
            <span className="min-w-0 flex-1"><span className="line-through">{byId.get(g.materialId)?.title ?? "자료"} · {g.sentenceNo}번 문장{g.sentence ? `: ${g.sentence}` : ""}</span>{g.note ? <span className="ml-2">{g.note}</span> : null}</span>
            <button type="button" onClick={() => { putEvidence({ materialId: g.materialId, sentenceNo: g.sentenceNo, ...(g.text ? { text: g.text } : {}) }, g.at); setGone((x) => x.filter((y) => y !== g)); }} className="shrink-0 cursor-pointer whitespace-nowrap rounded-full border border-accent bg-surface px-2.5 py-0.5 text-xs font-semibold text-ink">↩ 되돌리기 {g.left}초</button>
          </p>)}
        </div> : null}
        {SCAFFOLD_CONFIG.enabled && SCAFFOLD_CONFIG.evidenceScaffold && s.evidenceClusterId && clusters.find((c) => c.id === s.evidenceClusterId) ? <EvidenceCandidates cluster={clusters.find((c) => c.id === s.evidenceClusterId)!} sectionId={s.id} materials={byId} selectedIds={selectedIds} evidence={s.evidence ?? []} canEdit={canEdit} onRemove={onCutEvidence} /> : null}
        <AnimatePresence initial={false}>
          {order.length ? (
            <Reorder.Group as="ol" axis="y" values={order} onReorder={setLocalOrder} className="space-y-1.5">
              {order.map((id, j) => {
                const m = byId.get(id);
                return (
                  <Reorder.Item
                    key={id}
                    as="li"
                    value={id}
                    dragListener={canEdit}
                    onDragStart={() => setLocalOrder([...s.materialIds])}
                    onDragEnd={() => commit(id)}
                    whileDrag={{ scale: 1.01, boxShadow: "0 12px 30px -16px rgb(0 0 0 / 0.35)", zIndex: 10 }}
                    className={clsx("group flex items-center gap-2.5 rounded-xl bg-paper-2/70 px-3 py-2 text-sm", canEdit && "cursor-grab active:cursor-grabbing")}
                  >
                    <span className="w-4 text-xs tabular-nums text-ink-3">{j + 1}</span>
                    <button onClick={() => m && onOpen(m)} onPointerDown={(e) => e.stopPropagation()} className="min-w-0 flex-1 truncate text-left hover:text-accent">
                      {m?.title ?? "지워진 자료"}
                    </button>
                    {canEdit ? (
                      <button onClick={() => onUnplace(id)} onPointerDown={(e) => e.stopPropagation()} className="pressable rounded-full p-1 text-ink-3 opacity-0 hover:bg-paper-3 hover:text-bad focus:opacity-100 group-hover:opacity-100" aria-label="칸에서 빼기">
                        <X size={14} />
                      </button>
                    ) : null}
                  </Reorder.Item>
                );
              })}
            </Reorder.Group>
          ) : (
            <motion.p key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="rounded-xl bg-paper-2/50 py-3 text-center text-[13px] text-ink-3">
              {canEdit ? (over ? "여기에 놓으세요" : "왼쪽에서 자료를 끌어다 놓아요.") : "넣은 자료 없음"}
            </motion.p>
          )}
        </AnimatePresence>
        {goneMaterials.map((g) => (
          <p key={g.materialId} data-mat-gone={g.materialId} className="mt-2 flex items-baseline gap-2 px-3 text-xs text-ink-3" style={{ animation: "enter-fade 0.2s ease-out" }}>
            <span className="min-w-0 flex-1"><span className="line-through">{byId.get(g.materialId)?.title ?? "자료"}</span>{g.evidence.length ? <span className="ml-2">담은 근거 {g.evidence.length}개도 같이 빠졌어요</span> : null}</span>
            <button type="button" onClick={() => { replaceMaterial(g.materialId, g.at, g.evidence); cutMaterials.drop(g); }} className={UNDO_BTN}>↩ 되돌리기 {g.left}초</button>
          </p>
        ))}
        {canEdit && candidates.length ? (
          <label className="mt-2 inline-flex items-center">
            <select value="" onChange={(e) => e.target.value && onPlace(e.target.value)} className="pressable h-8 cursor-pointer appearance-none rounded-full bg-paper-2 pl-3 pr-3 text-[13px] font-medium text-ink-2 hover:bg-paper-3" aria-label="이 칸에 자료 넣기">
              <option value="">+ 자료 넣기</option>
              {candidates.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      <Collapse open={talk}>
        <div className="border-t border-line px-5 py-4">
          <Discussion stage="organize" target={s.id} placeholder="이 칸에 어떤 자료를 어떤 순서로 쓸지 의견을 남겨요" />
        </div>
      </Collapse>
    </motion.li>
  );
}
