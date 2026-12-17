"use client";

import { revealSoon } from "../reveal";
import { LiveObject } from "@liveblocks/client";
import { useExampleLive, useMutation, useStorage } from "../live";
import type { MySentence } from "@/lib/pairs";
import { ChevronDown, Search, X } from "lucide-react";
import { nanoid } from "nanoid";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { api, ClientApiError } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import { useToast } from "../../toast";
import { hlSegments } from "@/lib/news-search";
import { focusWords } from "@/lib/tips";
import { Button, Collapse, Modal, Notice, Segmented, Spinner, StepNum, clsx } from "../../ui";
import { userKey, useRoomCtx, useGroupWord } from "../context";
import { DraggableItem, useDragToDrop } from "../dnd";
import { KeywordImport } from "../KeywordImport";
import { NewsSearch, NewsThumb } from "../NewsSearch";
import { Elapsed } from "../Elapsed";
import { MaterialDetail } from "../MaterialDetail";
import { SourceLink } from "../SourceLink";
import { useMaterialSelect } from "../MaterialSelect";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { useMatchSettings, type MatchHit } from "../MatchDisplay";
import { useScopedMaterials, useSource } from "../Space";
import type { Material } from "../types";
import { AnalyzeStage } from "./AnalyzeStage";
import { FloatingWordMap } from "../analysis/WordMap";
import { MissingLink } from "../Missing";
import { BasketPicker } from "./BasketPicker";
import { BasketPanel, FloatingBasket, useWideScreen } from "./BasketPanel";
import { OwnMaker } from "./OwnMaker";

/*
 * 3단계 자료 분석하기 2.0 — 내 질문에서 시작해 실제 문장을 고르고 바구니 3개에 나눠 담는다.
 * 학생 화면에는 도구 이름(TF-IDF 등)을 쓰지 않는다. 문장 찾기는 로컬 분석 서버(/api/match, KR-SBERT)만 쓴다.
 * 바구니는 학생 기록 장치(/api/reflection, 보낸 키만 합치기)에 「basket2:자료id:문장번호」 키로 한 장씩 저장한다.
 */

export type BasketKey = "use" | "other" | "more";
export const BASKETS: { key: BasketKey; label: string; desc: string; tone: string }[] = [
  { key: "use", label: "✅ 쓸 근거", desc: "내 생각을 받쳐 주는 문장", tone: "border-ok/50" },
  { key: "other", label: "↔ 다른 관점", desc: "반대되거나 다르게 보는 문장", tone: "border-accent/50" },
  { key: "more", label: "❓ 더 알아볼 것", desc: "궁금하거나 확인이 필요한 문장", tone: "border-warn/50" },
];
/** words: 그 문장을 찾을 때 쓴 낱말(카드에서 굵게). 예전 카드는 없을 수 있다 */
export type Item = { own?: "own" | "ai"; basket: BasketKey; materialId: string; sentenceNumber: number; sentence: string; question: string; why: string; at: number; words?: string[] };
export const PREFIX = "basket2:";
/** 낱말 지도 「내가 만든 문장」을 바구니로 옮겼다는 표시 키 앞머리 */
const MOVED = "mymoved:";
const keyOf = (h: { materialId: string; sentenceNumber: number }) => `${PREFIX}${h.materialId}:${h.sentenceNumber}`;
const CARDS = 8;

export function parse(v: string | undefined): Item | null {
  if (!v) return null;
  try {
    const x = JSON.parse(v) as Item;
    return BASKETS.some((b) => b.key === x.basket) ? x : null;
  } catch {
    return null;
  }
}

/** 계획하기에서 1~3위로 고른 질문, 없으면 계획 칸에 쓴 질문 */
export function useMyQuestions() {
  const ctx = useRoomCtx();
  const source = useSource("plan");
  const questions = useMemo(() => {
    const ranked = source.parts.flatMap(({ board }) => (board.qft?.selectedIds ?? []).map((id) => board.qft?.questions?.[id]?.text?.trim() ?? "")).filter(Boolean);
    if (ranked.length) return [...new Set(ranked)];
    const lines = source.parts.flatMap(({ owner, board }) => {
      const id = owner?.id ?? (ctx.space.kind === "personal" ? ctx.space.owner.id : ctx.viewer.id);
      return (board.memberPlans?.[userKey("student", id)]?.questions ?? "").split(/\r?\n/).map((q) => q.trim()).filter(Boolean);
    });
    return [...new Set(lines)];
  }, [source.parts, ctx.space, ctx.viewer.id]);
  const focus = source.parts.map(({ board }) => {
    const value = (board.qft as { focus?: unknown } | undefined)?.focus;
    return typeof value === "string" ? value : "";
  }).find((value) => value.trim()) ?? "";
  return { questions, focus, ready: source.ready };
}

/** 문장 찾기: 질문(또는 문장) 하나와 뜻이 가까운 실제 문장 */
function useSentences(query: string | null, materials: Material[], top: number) {
  const ctx = useRoomCtx();
  const { mode } = useMatchSettings();
  const request = query && materials.length ? JSON.stringify({ questions: [query], materialIds: materials.map((m) => m.id), personal: ctx.space.kind === "personal", mode, top }) : "";
  const [state, setState] = useState<{ key: string; hits?: MatchHit[]; error?: string }>({ key: "" });
  useEffect(() => {
    if (!request || !ctx.canEdit) return;
    const controller = new AbortController();
    api<{ results: { top: MatchHit[] }[] }>("/api/match", { method: "POST", json: JSON.parse(request), signal: controller.signal })
      .then(({ results }) => setState({ key: request, hits: results[0]?.top ?? [] }))
      .catch((err) => {
        if (!controller.signal.aborted) setState({ key: request, error: err instanceof ClientApiError && err.status < 500 ? err.message : "문장 찾기 서버가 쉬고 있어요. 잠시 뒤 다시 열어 주세요." });
      });
    return () => controller.abort();
  }, [request, ctx.canEdit]);
  return { loading: !!request && state.key !== request, hits: state.key === request ? state.hits : undefined, error: state.key === request ? state.error : undefined };
}

/** 바구니 저장: 처음에 한 번 읽고, 바뀐 카드 한 장만 보낸다. ⌘Z로 직전 동작 되돌리기 */
export function useBaskets(enabled: boolean) {
  const [items, setItems] = useState<Record<string, Item> | null>(null);
  const [status, setStatus] = useState<"" | "saving" | "saved" | "error">("");
  const [moved, setMoved] = useState<Set<string> | null>(null); // 낱말 지도 「내가 만든 문장」에서 바구니로 옮긴 문장 id
  const undo = useRef<{ key: string; prev: Item | null }[]>([]);
  const example = useExampleLive();
  const source = useRef(nanoid());
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    let active = true;
    const load = () => api<{ answers: Record<string, string> }>("/api/reflection")
      .then((r) => { if (active) { setItems(Object.fromEntries(Object.entries(r.answers ?? {}).flatMap(([k, v]) => (k.startsWith(PREFIX) && parse(v) ? [[k, parse(v)!]] : [])))); setMoved(new Set(Object.keys(r.answers ?? {}).filter((k) => k.startsWith(MOVED) && r.answers[k]).map((k) => k.slice(MOVED.length)))); } })
      .catch(() => { if (active) setStatus("error"); });
    load();
    const changed = (event: Event) => {
      if ((event as CustomEvent<{ source: string }>).detail?.source === source.current) return;
      clearTimeout(timer);
      timer = setTimeout(load, 300);
    };
    window.addEventListener("basket:changed", changed);
    return () => { active = false; clearTimeout(timer); window.removeEventListener("basket:changed", changed); };
  }, [enabled]);
  const write = useCallback(async (key: string, next: Item | null, record = true) => {
    // 「예시 보기」: 바구니를 바꾸지 않고 알리기만
    if (example) return example.blocked();
    const prev = items?.[key] ?? null;
    if (record) undo.current.push({ key, prev });
    setItems((cur) => {
      if (!cur) return cur;
      const copy = { ...cur };
      if (next) copy[key] = next;
      else delete copy[key];
      return copy;
    });
    setStatus("saving");
    try {
      // 빈 값 = 바구니에서 뺌 (다른 기록은 건드리지 않음)
      await api("/api/reflection", { method: "PUT", json: { answers: { [key]: next ? JSON.stringify(next) : "" } } });
      setStatus("saved");
      window.dispatchEvent(new CustomEvent("basket:changed", { detail: { key, source: source.current } }));
      if (next && (!prev || prev.basket !== next.basket)) window.dispatchEvent(new CustomEvent("basket:added", { detail: { key } }));
    } catch {
      setStatus("error");
    }
  }, [example, items]);
  const back = useCallback(() => {
    const last = undo.current.pop();
    if (!last) return false;
    write(last.key, last.prev, false);
    track("analyze2.undo", {}, { stage: "analyze" });
    return true;
  }, [write]);
  const putText = useCallback((text: string, basket: BasketKey, kind: "own" | "ai", question: string) => {
    const key = `${PREFIX}own:${nanoid(8)}`;
    void write(key, { own: kind, basket, materialId: "own", sentenceNumber: 0, sentence: text, question, why: "", at: Date.now() });
    return key;
  }, [write]);
  /** 낱말 지도 「내가 만든 문장」(방 저장소) → 내 문장 바구니 「쓸 근거」 칸으로 한 번만 옮긴다. 원래 목록은 지우지 않는다(표현하기 「글로 묶기」가 아직 읽음).
   *  옮긴 표시(mymoved:id)를 같이 남겨, 학생이 바구니에서 뺀 문장이 다시 들어오지 않게 한다 */
  const moveMine = useCallback(async (list: readonly { id: string; text: string; words: string[]; at: number }[]) => {
    if (example || !items || !moved) return 0;
    const todo = list.filter((m) => m.text.trim() && !moved.has(m.id) && !items[`${PREFIX}own:my-${m.id}`]);
    if (!todo.length) return 0;
    const answers: Record<string, string> = {};
    for (const m of todo) {
      answers[`${PREFIX}own:my-${m.id}`] = JSON.stringify({ own: "own", basket: "use", materialId: "own", sentenceNumber: 0, sentence: m.text, question: "", why: "", at: m.at || Date.now(), words: m.words } satisfies Item);
      answers[`${MOVED}${m.id}`] = "1";
    }
    setMoved(new Set([...moved, ...todo.map((m) => m.id)]));
    try {
      await api("/api/reflection", { method: "PUT", json: { answers } });
      window.dispatchEvent(new CustomEvent("basket:changed", { detail: { key: "", source: "" } }));
      track("analyze2.mine_moved", { n: todo.length }, { stage: "analyze" });
    } catch { setStatus("error"); }
    return todo.length;
  }, [example, items, moved]);
  return { items, status, write, putText, back, moveMine, canUndo: () => undo.current.length > 0 };
}

function Highlight({ text, words }: { text: string; words: string[] }) {
  const parts = useMemo(() => {
    const ws = words.filter((w) => w.length > 0).sort((a, b) => b.length - a.length);
    if (!ws.length) return [text];
    const re = new RegExp(`(${ws.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
    return text.split(re);
  }, [text, words]);
  return <>{parts.map((p, i) => (i % 2 ? <b key={i} className="font-extrabold text-ink">{p}</b> : <span key={i}>{p}</span>))}</>; // 검색 낱말은 굵게(12/17 사장님)
}

/** 원문에서 그 문장 바로 앞뒤 */
function around(content: string, sentence: string) {
  const at = content.indexOf(sentence.trim());
  if (at < 0) return null;
  const before = content.slice(Math.max(0, at - 220), at).split(/(?<=[.!?。])\s+/).filter(Boolean).pop() ?? "";
  const after = content.slice(at + sentence.trim().length, at + sentence.trim().length + 220).split(/(?<=[.!?。])\s+/).filter((s) => s.trim())[0] ?? "";
  return { before: before.trim(), after: after.trim() };
}

/** 바구니에 담기(같은 분류 한 번 더 = 풀기). 쓸 근거면 1.0 「선정」에도 표시. 분석 2.0 화면과 조직하기 낱말 지도가 같이 쓴다 */
function useBasketPut(baskets: ReturnType<typeof useBaskets>, question: string | null) {
  const ctx = useRoomCtx();
  // 쓸 근거에 담으면 1.0의 「선정」 자리에도 표시한다 (이미 정한 판단은 덮지 않음)
  const markSelected = useMutation(({ storage }, materialId: string, why: string) => {
    const decisions = storage.get("decisions");
    const cur = decisions.get(materialId);
    if (cur && cur.get("status") !== "undecided") return;
    decisions.set(materialId, new LiveObject({ status: "selected" as const, reason: why || "2.0 쓸 근거", updatedBy: ctx.viewer.name, updatedAt: Date.now() }));
  }, [ctx.viewer.name]);

  return useCallback(
    (hit: MatchHit, basket: BasketKey) => {
      const key = keyOf(hit);
      const prev = baskets.items?.[key];
      // 같은 분류를 한 번 더 누르면 풀린다(바구니에서 뺌)
      if (prev?.basket === basket) {
        baskets.write(key, null);
        track("analyze2.unput", { materialId: hit.materialId, sentenceNumber: hit.sentenceNumber, basket }, { stage: "analyze" });
        return;
      }
      baskets.write(key, { basket, materialId: hit.materialId, sentenceNumber: hit.sentenceNumber, sentence: hit.sentence, question: prev?.question ?? question ?? "", why: prev?.why ?? "", at: Date.now(), words: hit.sharedWords?.length ? hit.sharedWords : prev?.words });
      if (basket === "use") markSelected(hit.materialId, prev?.why ?? "");
      track("analyze2.put", { materialId: hit.materialId, sentenceNumber: hit.sentenceNumber, basket, from: prev?.basket ?? null }, { stage: "analyze" });
    },
    [baskets, question, markSelected],
  );
}

/**
 * 낱말 지도는 단계(분석·조직·표현)를 오가도 다시 만들지 않게 StageShell 에 한 번만 떠 있다(StageWordMap).
 * 단계 안에서만 아는 것 — 고른 질문·「본문으로 자세히」 열기·설정 적용 횟수 — 는 이 다리로 넘긴다.
 */
type WordMapBridge = { detail?: (m: Material, sentence: string, words?: string[]) => void; refresh: number; question: string | null };
let wordMapBridge: WordMapBridge = { refresh: 0, question: null };
const bridgeSubs = new Set<() => void>();
const setBridge = (p: Partial<WordMapBridge>) => { wordMapBridge = { ...wordMapBridge, ...p }; bridgeSubs.forEach((f) => f()); };
const useBridge = () => useSyncExternalStore((f) => { bridgeSubs.add(f); return () => { bridgeSubs.delete(f); }; }, () => wordMapBridge, () => wordMapBridge);

/** 조직하기에도 분석 2.0 과 같은 낱말 지도. 숨긴 낱말·고정 자리·묶음 수·보기 설정은 같은 모둠 저장값을 이어받고, 구를 누르면 「문장 만들기」에 그 낱말이 들어간다 */
export function StageWordMap({ composeFirst = false, hidden = false, headerExtra, minDocs }: { composeFirst?: boolean; hidden?: boolean; headerExtra?: React.ReactNode; minDocs?: number }) {
  const ctx = useRoomCtx();
  const editable = ctx.canEdit && ctx.viewer.role === "student";
  const { materials } = useScopedMaterials();
  const { questions } = useMyQuestions();
  const list = useMemo(() => materials ?? [], [materials]);
  const bridge = useBridge();
  const question = bridge.question && questions.includes(bridge.question) ? bridge.question : (questions[0] ?? null);
  const baskets = useBaskets(editable);
  const put = useBasketPut(baskets, question);
  const mine = useStorage((root) => (root.mySentences ?? []) as readonly MySentence[]);
  const { moveMine } = baskets;
  useEffect(() => { if (editable && mine.length) void moveMine(mine); }, [editable, mine, moveMine]);
  if (!editable) return null;
  return <FloatingWordMap question={question} materials={list} baskets={BASKETS} placedOf={(h) => baskets.items?.[keyOf(h)]?.basket} onPut={put} onPutText={(t, b, k) => baskets.putText(t, b as BasketKey, k, question ?? "")} onDetail={bridge.detail} refresh={bridge.refresh} composeFirst={composeFirst} offstage={hidden} headerExtra={headerExtra} minDocs={minDocs} />;
}

/** refresh = 텍스트 마이닝 설정을 적용·되돌린 횟수(낱말 지도만 다시 받는다 — 고른 질문·펼친 목록은 그대로) */
export function Analyze2Stage({ refresh = 0 }: { refresh?: number }) {
  const ctx = useRoomCtx();
  const gw = useGroupWord();
  const editable = ctx.canEdit && ctx.viewer.role === "student";
  const { materials, notify } = useScopedMaterials();
  const { questions, focus, ready } = useMyQuestions();
  const [picked, setPicked] = useState<string | null>(null);
  const question = picked && questions.includes(picked) ? picked : (questions[0] ?? null);
  const list = useMemo(() => materials ?? [], [materials]);
  const byId = useMemo(() => new Map(list.map((m) => [m.id, m])), [list]);
  const found = useSentences(question, list, CARDS);
  const baskets = useBaskets(editable);
  const [importing, setImporting] = useState(false);
  const [importFrom, setImportFrom] = useState<"news" | "keyword">(SCAFFOLD_CONFIG.newsSearch ? "news" : "keyword");
  const [deep, setDeep] = useState(false);
  const [showList, setShowList] = useState(false);
  const [viewing, setViewing] = useState<Material | null>(null);
  const [viewHl, setViewHl] = useState<string>(); // 「본문으로 자세히」: 본문에서 표시할 문장
  const [viewWords, setViewWords] = useState<string[]>(); // 그 문장에서 형광펜 친 낱말(본문 창에서 더 진하게, 스크롤 목표)
  const openPlain = useCallback((m: Material) => { setViewHl(undefined); setViewWords(undefined); setViewing(m); }, []);
  const openAt = useCallback((m: Material, sentence: string, words?: string[]) => {
    setViewHl(sentence.trim());
    setViewWords(words);
    setViewing(m);
    track("analyze2.detail", { materialId: m.id }, { stage: "analyze" });
  }, []);
  // 떠 있는 낱말 지도(StageShell)에 이 단계의 고른 질문·본문 열기·설정 적용을 알린다
  useEffect(() => { setBridge({ detail: openAt }); return () => setBridge({ detail: undefined }); }, [openAt]);
  useEffect(() => { if (question) setBridge({ question }); }, [question]);
  const lastRefresh = useRef(refresh);
  useEffect(() => { if (refresh !== lastRefresh.current) { lastRefresh.current = refresh; setBridge({ refresh: wordMapBridge.refresh + 1 }); } }, [refresh]);
  const [listError, setListError] = useState<string | null>(null);
  const toast = useToast();
  const pick = useMaterialSelect({
    list,
    canDelete: (m) => editable && (ctx.space.kind === "group" || !!m.author),
    notify,
    onOpen: openPlain,
    onError: setListError,
  });

  const wideBasket = useWideScreen();
  const put = useBasketPut(baskets, question);

  // 끌어 놓기: 카드 id = 「basket2:자료:문장」, 놓을 자리 = 바구니 key
  const [hitsByKey] = useState(() => new Map<string, MatchHit>());
  const drag = useDragToDrop((id, target) => {
    const hit = hitsByKey.get(id);
    if (hit && BASKETS.some((b) => b.key === target)) put(hit, target as BasketKey);
  });

  // ⌘Z: 입력칸 밖에서 누르면 직전 바구니 동작을 되돌린다
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (baskets.back()) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [baskets]);

  const items = Object.entries(baskets.items ?? {});
  const [menu, setMenu] = useState<{ key: string; x: number; y: number } | null>(null); // 바구니 카드 오른쪽 클릭 메뉴
  const [editing, setEditing] = useState<string | null>(null);
  const useCount = items.filter(([, it]) => it.basket === "use").length;

  if (!materials || !ready) {
    return (
      <div className="flex items-center gap-2 py-10 text-sm text-ink-3">
        <Spinner /> 불러오는 중…
      </div>
    );
  }

  const basketEl = <BasketPanel items={items} status={baskets.status} onUndo={baskets.back} dragging={!!drag.dragging} over={drag.over} wide={wideBasket} className={wideBasket ? "rounded-t-none" : "max-lg:order-last lg:sticky lg:top-24 lg:self-start"} renderItem={(key, it) => <div data-own={it.own || undefined} className={clsx("relative rounded-xl p-2.5 pr-8 text-[13px] shadow-sm", it.own ? "border-2 border-dashed border-[#D97757] bg-[#fff7f2]" : "bg-surface")}>
          {it.own ? <span data-testid="own-badge" className="absolute right-8 top-1.5 rounded-full bg-[#D97757] px-2 py-0.5 text-[10.5px] font-bold text-white">{it.own === "own" ? "직접 만든 문장" : "AI 예시 → 내 말로"}</span> : null}
          {it.own ? <div className="h-4" aria-hidden /> : null}
          <button type="button" aria-label="문장 바구니에서 빼기" title="문장 바구니에서 빼기" onClick={() => baskets.write(key, null)} className="pressable absolute right-1.5 top-1.5 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-ink-3 hover:bg-paper-2 hover:text-ink"><X size={13} /></button>
          {editing === key ? (
            <textarea autoFocus defaultValue={it.sentence} data-testid="basket-edit" rows={3} className="w-full resize-y rounded-lg border border-accent bg-surface-2 p-1.5 text-[13px] leading-snug"
              onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== it.sentence) baskets.write(key, { ...it, sentence: v }); setEditing(null); }}
              onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setEditing(null); } if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) (e.target as HTMLTextAreaElement).blur(); }} />
          ) : (
            <p className="cursor-context-menu leading-snug" title="오른쪽 클릭: 고치기·복제·순서 옮기기·지우기" onContextMenu={(e) => { e.preventDefault(); setMenu({ key, x: e.clientX, y: e.clientY }); }}>
              {hlSegments(it.sentence, it.words?.length ? it.words : focusWords(it.question)).map((g, k) => g.word ? <b key={k} className="font-extrabold">{g.text}</b> : g.text)}
            </p>
          )}
          <p className="mt-1 text-[11.5px] text-ink-3">{it.own ? (it.own === "own" ? "✍️ 내가 쓴 문장" : "🤖 AI 예시 문장(내 말로 고쳐 써요)") : byId.get(it.materialId)?.title ?? "지운 자료"}</p>
          <WhyInput value={it.why} onSave={(why) => baskets.write(key, { ...it, why })} />
          <div className="mt-1.5"><BasketPicker small options={BASKETS} value={it.basket} onPick={(o) => baskets.write(key, o === it.basket ? null : { ...it, basket: o, at: Date.now() })} /></div>
        </div>} />;
  return (
    <div className="mx-auto max-w-6xl space-y-5" data-testid="analyze2">
      {/* 미션 줄 */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-paper-2 px-4 py-3" role="status" aria-label="미션">
        <span className="text-[15px] font-semibold">🎯 미션: 쓸 근거 2~3개 고르기</span>
        <span className="flex gap-1" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span key={i} className={clsx("h-2.5 w-8 rounded-full transition-colors duration-200", i < useCount ? "bg-ok" : "bg-line")} />
          ))}
        </span>
        <span className="text-sm text-ink-2">
          {useCount}개 골랐어요{useCount >= 2 ? <> · 좋아요! 담은 근거는 <StepNum n={4} stage="organize" /> 조직하기·<StepNum n={5} stage="write" /> 표현하기에서 「선정」 자료로 이어져요.</> : ""}
        </span>
      </div>

      {/* 1. 내 질문 */}
      <section aria-labelledby="a2-q" className="rounded-2xl border border-line p-4">
        <h2 id="a2-q" className="text-[17px] font-bold"><StepNum n={1} stage="analyze" className="mr-1.5" />내 질문</h2>
        {questions.length ? (
          <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="질문 고르기">
            {questions.map((q, i) => (
              <button
                key={q}
                type="button"
                role="radio"
                aria-checked={q === question}
                onClick={() => {
                  setPicked(q);
                  track("analyze2.question", { index: i }, { stage: "analyze" });
                }}
                className={clsx(
                  "pressable cursor-pointer rounded-2xl border px-3.5 py-2 text-left text-[14px] transition-colors duration-200",
                  q === question ? "border-accent bg-accent/10 font-semibold text-ink" : "border-line text-ink-2 hover:text-ink",
                )}
              >
                <span className="mr-1.5 text-ink-3">{i + 1}</span>
                {q}
              </button>
            ))}
          </div>
        ) : (
          <Notice className="mt-2">
            아직 고른 질문이 없어요. 위쪽 단계 막대의 <b><StepNum n={1} stage="plan" /> 계획하기</b>에서 「질문 만들기」로 질문을 1~3위로 골라 오면 여기서 바로 문장을 찾아 줘요.
            <MissingLink action="analyze.find" />
          </Notice>
        )}
      </section>

      {/* 2. 자료 넣기 */}
      <section aria-labelledby="a2-m" className="flex flex-wrap items-center gap-3 rounded-2xl border border-line p-4">
        <h2 id="a2-m" className="text-[17px] font-bold"><StepNum n={2} stage="analyze" className="mr-1.5" />자료</h2>
        <button type="button" onClick={(e) => { const sec = e.currentTarget.closest("section"); if (!showList) revealSoon(() => sec); setShowList((v) => !v); }} aria-expanded={showList} className="pressable flex cursor-pointer items-center gap-1 text-sm text-ink-2 hover:text-ink">
          {gw} 자료 {list.length}개 <ChevronDown size={14} className={clsx("transition-transform duration-200", showList && "rotate-180")} />
        </button>
        {list.length < 10 ? <span className="text-sm text-warn">자료가 많을수록 잘 찾아요</span> : null}
        {editable ? (
          <Button className="ml-auto cursor-pointer" onClick={() => setImporting(true)}>
            <Search size={15} /> 자료 불러오기
          </Button>
        ) : null}
        <Collapse open={showList && list.length > 0} className="basis-full">
          <div className="space-y-2 pt-1">
            {listError ? <Notice tone="bad">{listError}</Notice> : null}
            {pick.toolbar}
            {/* 줄 사이·아래 빈 곳에서 끌면 네모로 고르기 */}
            <div {...pick.areaProps} className="relative max-h-72 select-none overflow-auto rounded-lg border border-line pb-6">
            {pick.areaBox}
            <ul className="divide-y divide-line text-[13px]">
              {list.map((m) => (
                <li key={m.id} {...pick.itemProps(m)} className={clsx("flex items-center gap-2.5 px-2.5 py-1.5", pick.sel.has(m.id) && "bg-accent/8")}>
                  {pick.checkbox(m)}
                  <NewsThumb src={m.imageUrl} label={m.source ?? m.title} size={32} className="rounded-md" />
                  <button type="button" onClick={() => openPlain(m)} className="min-w-0 flex-1 cursor-pointer truncate text-left font-medium hover:text-accent" title={m.title}>
                    {m.title}
                  </button>
                  <span className="shrink-0 text-ink-3">{[m.source, m.publishedAt?.slice(0, 10)].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
            </div>
          </div>
        </Collapse>
      </section>
      {pick.menuEl}
      <MaterialDetail material={viewing} onClose={() => setViewing(null)} stage="analyze" highlight={viewHl} words={viewWords} />

      {/* 낱말 지도는 오른쪽 아래 떠 있는 창(PIP) — StageShell 에 한 번만 떠 있어 단계를 오가도 그대로(③은 문장 카드만) */}
      {menu && baskets.items?.[menu.key] ? <BasketMenu at={menu} item={baskets.items[menu.key]} items={baskets.items} onClose={() => setMenu(null)}
        onEdit={() => setEditing(menu.key)}
        onCopy={(it) => { const k = baskets.putText(it.sentence, it.basket, "own", it.question); toast({ message: "내 문장으로 복제했어요. 고쳐 써 보세요." }); setEditing(k); }}
        onMove={(other) => { const a = baskets.items![menu.key], b = baskets.items![other]; void baskets.write(menu.key, { ...a, at: b.at }); void baskets.write(other, { ...b, at: a.at }); }}
        onDelete={() => { void baskets.write(menu.key, null); toast({ message: "문장 바구니에서 뺐어요.", action: { label: "되살리기", onClick: () => { void baskets.back(); } } }); }} /> : null}
      {wideBasket ? <FloatingBasket dragging={!!drag.dragging}>{basketEl}</FloatingBasket> : null}
      <div className={clsx("grid gap-5", !wideBasket && "lg:grid-cols-[340px_minmax(0,1fr)]")}>
        {wideBasket ? null : basketEl}
        {/* 3. 질문별 문장 카드 */}
        <section aria-labelledby="a2-c" className="max-lg:order-first">
          <h2 id="a2-c" className="text-[17px] font-bold"><StepNum n={3} stage="analyze" className="mr-1.5" />내 질문과 뜻이 가까운 문장</h2>
          <p className="mt-0.5 text-[13px] text-ink-3">정말 답이 되는지는 내가 읽고 판단해요. 카드를 왼쪽 문장 바구니로 끌거나 아래 단추를 눌러 담아요.</p>
          {!editable ? (
            <Notice className="mt-3">내 활동 공간에서 문장을 찾고 문장 바구니에 담을 수 있어요.</Notice>
          ) : !question ? null : !list.length ? (
            <Notice className="mt-3">자료가 아직 없어요. 「자료 불러오기」로 뉴스를 찾아 넣어 주세요.<MissingLink action="analyze.find" /></Notice>
          ) : found.loading ? (
            <p className="mt-4 flex items-center gap-2 text-sm text-ink-3"><Spinner /> 뜻이 가까운 문장을 찾는 중… <Elapsed typical="1~2초" note="처음 한 번은 뜻 모델을 불러오느라 10초쯤 걸려요" /></p>
          ) : found.error ? (
            <Notice tone="bad" className="mt-3">{found.error}</Notice>
          ) : (
            <ul className="mt-3 space-y-3">
              {(found.hits ?? []).map((hit) => {
                hitsByKey.set(keyOf(hit), hit);
                return <SentenceCard key={keyOf(hit)} hit={hit} material={byId.get(hit.materialId)} placedOf={(h) => baskets.items?.[keyOf(h)]?.basket} onPut={put} onDetail={openAt} drag={drag} byId={byId} list={list} hitsByKey={hitsByKey} />;
              })}
            </ul>
          )}
          {editable && question ? <OwnMaker viewerId={ctx.viewer.id} materialIds={list.map((m) => m.id)} personal={ctx.space.kind === "personal"} onPut={(text, b) => baskets.putText(text, b, "own", question ?? "")} /> : null}
        </section>


      </div>

      {/* 6. 더 깊이 보기: 1.0 작업대(묶음·연결 관계·생각 지도)를 그대로 펼친다 */}
      <section className="rounded-2xl border border-line">
        <button type="button" onClick={(e) => { const sec = e.currentTarget.closest("section"); if (!deep) revealSoon(() => sec); setDeep((v) => !v); }} aria-expanded={deep} className="pressable flex w-full cursor-pointer items-center gap-2 px-4 py-3 text-left">
          <ChevronDown size={16} className={clsx("transition-transform duration-200", deep && "rotate-180")} />
          <span className="font-semibold">더 깊이 보기</span>
          <span className="text-[13px] text-ink-3">자료를 묶어 보고, 말과 말의 연결·생각 지도를 살펴봐요</span>
        </button>
        <Collapse open={deep}>{deep ? <div className="border-t border-line p-3"><AnalyzeStage /></div> : null}</Collapse>
      </section>

      <Modal open={importing} onClose={() => setImporting(false)} title="🔎 자료 불러오기" wide>
        {importing && SCAFFOLD_CONFIG.newsSearch && SCAFFOLD_CONFIG.importSources.length ? (
          <div className="mb-4">
            <Segmented
              value={importFrom}
              onChange={setImportFrom}
              options={[
                { value: "news", label: "🔎 뉴스 검색" },
                { value: "keyword", label: "🔑 키워드로 불러오기" },
              ]}
            />
          </div>
        ) : null}
        {importing && importFrom === "news" ? (
          <NewsSearch
            storeKey={`${ctx.groupId}:analyze2`}
            focus={focus}
            ranked={[0, 1, 2].map((i) => questions[i] ?? "")}
            existing={list}
            onDone={(created, skipped, results) => {
              setImporting(false);
              notify();
              const full = results.filter((r) => r.full).length;
              toast({ message: `기사 ${created}건을 넣었어요(본문 ${full}건, 요약만 ${created - full}건).${skipped ? ` 이미 있던 ${skipped}건은 건너뛰었어요.` : ""}` });
            }}
          />
        ) : importing ? (
          <KeywordImport
            existing={list}
            onDone={(created, skipped) => {
              setImporting(false);
              notify();
              toast({ message: `자료 ${created}개를 넣었어요.${skipped ? ` 이미 있던 ${skipped}개는 건너뛰었어요.` : ""}` });
            }}
          />
        ) : null}
      </Modal>
    </div>
  );
}

function WhyInput({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [text, setText] = useState(value);
  const save = () => text !== value && onSave(text.trim());
  return (
    <input
      aria-label="왜 골랐는지 한 줄"
      value={text}
      maxLength={200}
      placeholder="왜 골랐는지 한 줄 (⌘Enter 저장)"
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && save()}
      className="mt-1.5 w-full rounded-lg border border-line bg-paper px-2 py-1 text-[12.5px]"
    />
  );
}

function SentenceCard({
  hit,
  material,
  placedOf,
  onPut,
  onDetail,
  drag,
  byId,
  list,
  hitsByKey,
  nested,
}: {
  hit: MatchHit;
  material?: Material;
  placedOf: (h: MatchHit) => BasketKey | undefined;
  onPut: (hit: MatchHit, b: BasketKey) => void;
  onDetail: (m: Material, sentence: string, words?: string[]) => void;
  drag: ReturnType<typeof useDragToDrop>;
  byId: Map<string, Material>;
  list: Material[];
  hitsByKey: Map<string, MatchHit>;
  nested?: boolean;
}) {
  const [ctxOpen, setCtxOpen] = useState(false);
  const [similar, setSimilar] = useState(false);
  const near = useMemo(() => (ctxOpen && material ? around(material.content, hit.sentence) : null), [ctxOpen, material, hit.sentence]);
  const key = keyOf(hit);
  const placed = placedOf(hit);
  const pct = Math.round(Math.max(0, Math.min(1, hit.score)) * 100);
  return (
    <DraggableItem id={key} enabled handlers={drag.handlers(key)} className={clsx("cursor-grab list-none rounded-2xl border bg-surface p-3.5 active:cursor-grabbing", placed ? "border-ok/60" : "border-line", nested && "bg-paper")}>
      <p className="text-[15px] leading-relaxed">
        <Highlight text={hit.sentence} words={hit.sharedWords ?? []} />
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink-3">
        <span className="flex min-w-0 items-center gap-1.5 font-medium text-ink-2">
          {material?.imageUrl ? <NewsThumb src={material.imageUrl} label={material.source} size={28} className="rounded-md" /> : null}
          {material?.title ?? "자료"}
        </span>
        {material?.source ? <span>{material.source}</span> : null}
        {material?.publishedAt ? <span>{material.publishedAt.slice(0, 10)}</span> : null}
        <span className="flex items-center gap-1.5" title="내 질문(또는 고른 문장)과 뜻이 얼마나 가까운지예요. 근거로 맞는지는 내가 판단해요.">
          뜻 가까움
          <span className="h-1.5 w-16 overflow-hidden rounded-full bg-line" aria-hidden>
            <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
          </span>
          <b className="tabular-nums text-ink-2">{pct}%</b>
        </span>
        {placed ? <span className="text-ok">{BASKETS.find((b) => b.key === placed)?.label}에 담음</span> : null}
      </div>
      <Collapse open={ctxOpen}>
        {near ? (
          <p className="mt-2 rounded-xl bg-paper-2 p-2.5 text-[13.5px] leading-relaxed text-ink-2">
            <span className="text-ink-3">{near.before} </span>
            <mark className="rounded bg-accent/15 px-0.5 text-ink">{hit.sentence}</mark>
            <span className="text-ink-3"> {near.after}</span>
          </p>
        ) : ctxOpen ? (
          <p className="mt-2 text-[13px] text-ink-3">원문에서 앞뒤 문장을 찾지 못했어요.</p>
        ) : null}
      </Collapse>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5" onPointerDownCapture={(e) => e.stopPropagation()}>
        <BasketPicker options={BASKETS} value={placed} onPick={(b) => onPut(hit, b)} />
        <span className="mx-1 h-5 w-px bg-line" />
        <button type="button" onClick={(e) => { const card = e.currentTarget.parentElement?.parentElement; if (!ctxOpen) revealSoon(() => card); setCtxOpen((v) => !v); }} aria-expanded={ctxOpen} className="pressable cursor-pointer rounded-full px-2.5 py-1 text-[12.5px] text-ink-2 hover:bg-paper-2 hover:text-ink">
          앞뒤 문장 보기
        </button>
        {material ? (
          <button type="button" onClick={() => onDetail(material, hit.sentence, hit.sharedWords)} title="이 문장이 든 기사 본문 전체를 열고, 그 문장 자리로 가요" className="pressable cursor-pointer rounded-full px-2.5 py-1 text-[12.5px] text-ink-2 hover:bg-paper-2 hover:text-ink">
            본문으로 자세히
          </button>
        ) : null}
        <SourceLink url={material?.url} materialId={material?.id} stage="analyze" />
        {!nested ? (
          <button
            type="button"
            onClick={(e) => {
              const card = e.currentTarget.parentElement?.parentElement;
              if (!similar) revealSoon(() => card, 700); // 비슷한 문장은 받아 온 뒤 커진다
              setSimilar((v) => !v);
              if (!similar) track("analyze2.similar", { materialId: hit.materialId, sentenceNumber: hit.sentenceNumber }, { stage: "analyze" });
            }}
            aria-expanded={similar}
            className="pressable flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[12.5px] text-ink-2 hover:bg-paper-2 hover:text-ink"
          >
            <Search size={12} /> 비슷한 문장 더 찾기
          </button>
        ) : null}
      </div>
      {!nested ? (
        <Collapse open={similar}>
          {similar ? <Similar hit={hit} placedOf={placedOf} onPut={onPut} onDetail={onDetail} drag={drag} byId={byId} list={list} hitsByKey={hitsByKey} /> : null}
        </Collapse>
      ) : null}
    </DraggableItem>
  );
}

function Similar({ hit, placedOf, onPut, onDetail, drag, byId, list, hitsByKey }: { hit: MatchHit; placedOf: (h: MatchHit) => BasketKey | undefined; onPut: (hit: MatchHit, b: BasketKey) => void; onDetail: (m: Material, sentence: string) => void; drag: ReturnType<typeof useDragToDrop>; byId: Map<string, Material>; list: Material[]; hitsByKey: Map<string, MatchHit> }) {
  const found = useSentences(hit.sentence, list, 6);
  const hits = (found.hits ?? []).filter((h) => !(h.materialId === hit.materialId && h.sentenceNumber === hit.sentenceNumber)).slice(0, 4);
  return (
    <div className="mt-3 border-l-2 border-accent/40 pl-3" onPointerDownCapture={(e) => e.stopPropagation()}>
      <p className="text-[13px] font-semibold text-ink-2">이 문장과 뜻이 비슷한 다른 문장</p>
      {found.loading ? (
        <p className="mt-2 flex items-center gap-2 text-[13px] text-ink-3"><Spinner /> 찾는 중… <Elapsed typical="1~2초" /></p>
      ) : found.error ? (
        <p className="mt-2 text-[13px] text-bad">{found.error}</p>
      ) : !hits.length ? (
        <p className="mt-2 text-[13px] text-ink-3">비슷한 문장을 더 찾지 못했어요.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {hits.map((h) => {
            hitsByKey.set(keyOf(h), h);
            return <SentenceCard key={keyOf(h)} hit={h} material={byId.get(h.materialId)} placedOf={placedOf} onPut={onPut} onDetail={onDetail} drag={drag} byId={byId} list={list} hitsByKey={hitsByKey} nested />;
          })}
        </ul>
      )}
    </div>
  );
}

/** 바구니 카드 오른쪽 클릭 메뉴: 고치기 · 복제(내 문장으로) · 위로/아래로(같은 바구니 안 순서) · 지우기(되살리기). Esc·바깥 누르면 닫힘 */
function BasketMenu({ at, item, items, onClose, onEdit, onCopy, onMove, onDelete }: { at: { key: string; x: number; y: number }; item: Item; items: Record<string, Item>; onClose: () => void; onEdit: () => void; onCopy: (it: Item) => void; onMove: (otherKey: string) => void; onDelete: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const c = () => onClose();
    window.addEventListener("keydown", k); window.addEventListener("pointerdown", c); window.addEventListener("scroll", c, true);
    return () => { window.removeEventListener("keydown", k); window.removeEventListener("pointerdown", c); window.removeEventListener("scroll", c, true); };
  }, [onClose]);
  const same = Object.entries(items).filter(([, it]) => it.basket === item.basket).sort((a, z) => a[1].at - z[1].at).map(([k]) => k);
  const idx = same.indexOf(at.key);
  const row = "flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-1.5 text-left text-[13px] hover:bg-paper-2 disabled:cursor-default disabled:opacity-40";
  const act = (f: () => void) => () => { f(); onClose(); };
  return (
    <div role="menu" data-testid="basket-menu" onPointerDown={(e) => e.stopPropagation()} className="fixed z-[90] min-w-[170px] rounded-xl border border-line bg-surface p-1 shadow-xl" style={{ left: Math.min(at.x, window.innerWidth - 190), top: Math.min(at.y, window.innerHeight - 230) }}>
      <button type="button" role="menuitem" className={row} onClick={act(onEdit)}>✏️ 고치기</button>
      <button type="button" role="menuitem" className={row} onClick={act(() => onCopy(item))}>📄 복제(내 문장으로)</button>
      <button type="button" role="menuitem" className={row} disabled={idx <= 0} onClick={act(() => onMove(same[idx - 1]))}>⬆️ 위로</button>
      <button type="button" role="menuitem" className={row} disabled={idx < 0 || idx >= same.length - 1} onClick={act(() => onMove(same[idx + 1]))}>⬇️ 아래로</button>
      <button type="button" role="menuitem" className={clsx(row, "text-bad")} onClick={act(onDelete)}>🗑️ 지우기</button>
    </div>
  );
}
