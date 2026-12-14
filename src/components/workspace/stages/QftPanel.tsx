"use client";

import { stripFooter } from "@/lib/material-preview";

import { LiveMap, LiveObject } from "@liveblocks/client";
import { useMutation, useStorage } from "../live";
import { nanoid } from "nanoid";
import { useEffect, useRef, useState } from "react";
import type { QftQuestion } from "../../../../liveblocks.config";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { TipBox, TipButton } from "../TipButton";
import { Hint } from "../analysis/MiningSettings";
import { QUESTION_KINDS, classifyQuestion, focusWords, passages, questionTip, reasonTip, type Tip } from "@/lib/tips";
import { useMaterials } from "../hooks";
import { QFT_CONTENT } from "@/lib/qft-content";
import { SCENARIO_DETAILS } from "@/lib/qft-scenario-details";
import { track, trackDebounced } from "@/lib/client/logger";
import { Input, StepNum, Textarea } from "../../ui";
import { STEP_GUIDE_CONTENT } from "@/lib/step-guide-content";
import { userKey, useRoomCtx } from "../context";
import { DraggableItem, dropClass, useDragToDrop } from "../dnd";
import { pointAt, useMissing } from "../Missing";
import { SEED_AUTHOR } from "@/lib/sandbox";

/** 1-2 빈 판에 흐리게 보이는 예시(저장되지 않음). 첫 질문을 넣으면 사라진다 */
const QUESTION_PLACEHOLDERS = ["이 일로 가장 크게 달라지는 사람은 누구일까?", "왜 지금 이런 일이 생겼을까?", "문제가 생기면 누가 책임져야 할까?", "다른 나라에서는 어떻게 하고 있을까?"];
const BOARD_ROWS = 5;

const SCENARIO_PARTS = ["무슨 일", "좋다고 보는 쪽", "걱정하는 쪽", "정해지지 않은 것"];

/** 「자세히 보기」 풀 버전(1-1 카드와 1-2 「내가 고른 상황」이 같이 쓴다): 배경 · 궁금할 수 있는 점 · 한눈에 정리 · 관련 기사 */
function ScenarioDetailBody({ x }: { x: (typeof QFT_CONTENT)[number] }) {
  const detail = SCENARIO_DETAILS[x.id];
  const sentences = x.text.replace("[가상 상황] ", "").split(/(?<=다\.) /);
  return <>
          <p className="pr-9 text-xs text-ink-3">[가상 상황] 수업용으로 지어낸 상황이에요. 아래 기사는 비슷한 주제의 실제 기사예요.</p>
          {detail ? <>
            <div><p className="mb-1 font-semibold">어떤 상황인가요</p><p className="leading-relaxed">{detail.background}</p></div>
            <div className="rounded-xl bg-paper-2 p-3"><p className="mb-1 font-semibold">이런 점이 궁금할 수 있어요</p><ul className="list-disc space-y-0.5 pl-5 leading-relaxed">{detail.hints.map((h) => <li key={h}>{h}</li>)}</ul><p className="mt-1.5 text-xs text-ink-3">방향만 적어 둔 거예요. 질문은 여러분의 말로 직접 만들어요.</p></div>
            <p className="font-semibold">한눈에 정리</p>
          </> : null}
          <dl className="space-y-1.5 leading-relaxed">{sentences.map((t, i) => <div key={i} className="flex gap-2"><dt className="w-28 shrink-0 font-semibold text-ink-2">{SCENARIO_PARTS[i] ?? ""}</dt><dd>{t}</dd></div>)}</dl>
          {x.articles.length ? <div><p className="mb-1 font-semibold">관련 기사</p><ul className="space-y-1">{x.articles.map((a) => <li key={a.url}><a href={a.url} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2">{a.title}</a> <span className="text-xs text-ink-3">{[a.source, a.date].filter(Boolean).join(" · ")}</span></li>)}</ul></div> : null}
  </>;
}

/** 추천 상황 카드: 그림 + 장면 설명(2~3문장)과 왜 고민인지 한 문장, 「자세히 보기」로 배경·실마리·한눈에 정리·관련 기사를 펼친다. */
function ScenarioCard({ x, chosen, disabled, onPick }: { x: (typeof QFT_CONTENT)[number]; chosen: boolean; disabled: boolean; onPick: () => void }) {
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [hasImg, setHasImg] = useState(true);
  const sentences = x.text.replace("[가상 상황] ", "").split(/(?<=다\.) /);
  const img = `/scenarios/${x.id}.webp`;
  const detail = SCENARIO_DETAILS[x.id];
  useEffect(() => {
    if (!zoom) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setZoom(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoom]);
  return <article data-scenario={x.id} className={`rounded-2xl border p-3 transition-colors ${chosen ? "border-accent bg-accent-soft" : "border-line bg-surface"}`}>
    <div className="flex flex-col gap-3 sm:flex-row">
      {hasImg ? <button type="button" onClick={() => setZoom(true)} aria-label={`${x.tags.join(" · ")} 그림 크게 보기`} className="shrink-0 cursor-zoom-in self-start overflow-hidden rounded-xl border border-line max-sm:w-full">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={img} alt="" width={160} height={90} loading="lazy" onError={() => setHasImg(false)} className="aspect-[16/9] w-full object-cover sm:h-[124px] sm:w-[220px]" />
      </button> : null}
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{x.tags.join(" · ")} <span className="ml-1 rounded-full bg-paper-2 px-2 py-0.5 text-[11px] font-medium text-ink-3">가상 상황</span></p>
        <p className="mt-1 leading-relaxed text-ink-2">{detail?.card ?? sentences[0]}</p>
        <div className="mt-2 flex flex-nowrap gap-2 text-[13px]">
          <button type="button" disabled={disabled} aria-pressed={chosen} onClick={onPick} className={`cursor-pointer rounded-full border px-2.5 py-1 disabled:cursor-default ${chosen ? "border-accent bg-surface font-semibold" : "border-line bg-paper-2"}`}>{chosen ? "✓ 고른 상황" : "이 상황 고르기"}</button>
          <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="cursor-pointer rounded-full border border-line bg-surface px-2.5 py-1">자세히 보기 <span aria-hidden className={`inline-block transition-transform duration-200 ${open ? "rotate-180" : ""}`}>▾</span></button>
        </div>
      </div>
    </div>
    <div className={`grid transition-[grid-template-rows] duration-200 ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
      <div className="overflow-hidden" inert={!open}>
        <div className="relative mt-3 space-y-3 border-t border-line pt-3">
          <button type="button" aria-label="자세히 보기 닫기" title="닫기" onClick={() => setOpen(false)} className="absolute right-0 top-2 h-7 w-7 cursor-pointer rounded-full border border-line bg-surface text-sm text-ink-2">✕</button>
          <ScenarioDetailBody x={x} />
        </div>
      </div>
    </div>
    {zoom ? <div role="dialog" aria-modal="true" aria-label="상황 그림 크게 보기" onClick={() => setZoom(false)} className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-black/70 p-6">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={img} alt={`${x.tags.join(" · ")} 상황 그림`} className="max-h-full max-w-full rounded-2xl" />
      <button type="button" aria-label="닫기" onClick={() => setZoom(false)} className="absolute right-4 top-4 h-9 w-9 cursor-pointer rounded-full bg-surface text-lg">✕</button>
    </div> : null}
  </article>;
}

/**
 * 「내가 고른 상황」 한 줄(읽기 전용): 1-1 에서 고르거나 직접 쓴 상황을 질문 만드는 자리에서 다시 보여 준다.
 * 접힌 높이 90px 안팎, 「자세히 ▾」로 1-1 과 똑같은 풀 버전(ScenarioDetailBody) 펼침(0.2초, 길면 화면의 60% 안에서 스크롤), 「바꾸기」는 1-1 로 이동. 지금은 1-2 에만 쓴다(1-3·1-4 에도 그대로 붙일 수 있다).
 */
function ChosenScenario({ focus }: { focus: string }) {
  const [open, setOpen] = useState(false);
  const [hasImg, setHasImg] = useState(true);
  const toFocus = () => { const el = document.querySelector<HTMLElement>('[data-guide="focus"]'); el?.scrollIntoView({ behavior: "smooth", block: "start" }); if (el) pointAt(el); };
  if (!focus.trim()) return <button type="button" data-chosen-scenario="none" onClick={toFocus} className="block w-full cursor-pointer rounded-xl border border-dashed border-line bg-paper-2 px-4 py-2.5 text-left text-ink-3">아직 상황을 고르지 않았어요 — <span className="font-semibold text-accent underline underline-offset-2">{STEP_GUIDE_CONTENT.focus.step} 에서 고르기 ↑</span></button>;
  const x = QFT_CONTENT.find((c) => c.text === focus);
  const detail = x ? SCENARIO_DETAILS[x.id] : undefined;
  const front = detail?.card ?? focus.replace("[가상 상황] ", "");
  return <div data-chosen-scenario={x ? x.id : "custom"} className="rounded-xl bg-paper-2 px-3 py-2.5">
    <div className="flex items-start gap-3">
      {x && hasImg ? <>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/scenarios/${x.id}.webp`} alt="" width={112} height={63} loading="lazy" onError={() => setHasImg(false)} className="aspect-[16/9] w-28 shrink-0 rounded-lg border border-line object-cover max-sm:hidden" />
      </> : null}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-xs font-semibold text-ink-3">내가 고른 상황</span><strong>{x ? x.tags.join(" · ") : "직접 쓴 상황"}</strong>
          <span className="ml-auto flex shrink-0 gap-1.5 text-[13px]"><button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="cursor-pointer rounded-full border border-line bg-surface px-2.5 py-0.5">자세히 <span aria-hidden className={`inline-block transition-transform duration-200 ${open ? "rotate-180" : ""}`}>▾</span></button><button type="button" onClick={toFocus} className="cursor-pointer rounded-full border border-line bg-surface px-2.5 py-0.5">바꾸기</button></span></p>
        <p className={`mt-1 leading-relaxed text-ink-2 ${open ? "" : "line-clamp-2"}`}>{front}</p>
      </div>
    </div>
    <div className={`grid transition-[grid-template-rows] duration-200 ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
      <div className="overflow-hidden" inert={!open}>
        {x ? <div className="relative mt-2.5 max-h-[60vh] space-y-3 overflow-y-auto border-t border-line pt-2.5">
          <button type="button" aria-label="자세히 보기 닫기" title="닫기" onClick={() => setOpen(false)} className="sticky top-0 float-right ml-2 h-7 w-7 cursor-pointer rounded-full border border-line bg-surface text-sm text-ink-2">✕</button>
          <ScenarioDetailBody x={x} />
        </div> : null}
      </div>
    </div>
  </div>;
}

/** 「닫힌」·「열린」 글자에 마우스를 올리면 위쪽에 뜨는 짧은 설명(고등학생 눈높이) */
const KIND_HINT = { closed: "검색·교과서로 1~2분 안에 답이 나와요. 사실을 확인하는 발판 질문.", open: "조사·토의가 필요해요. 원리·이유·『만약 ~라면』을 묻는 탐구 질문." } as const;

/**
 * 질문 카드마다 달리는 「💡 Tip」: 그 질문이 닫힌·열린 중 어느 쪽에 가까운지와 이유(규칙으로 가늠, AI 없음), 반대 꼴로 바꾸는 방법 한 줄.
 * 고치라고 하지 않고, 학생이 놓은 칸과 다르면 「한 번 더 생각해 볼까요?」만 덧붙인다. 완성 문장은 쓰지 않는다.
 */
function QuestionKindTip({ text, mark }: { text: string; mark: "" | "open" | "closed" }) {
  const [open, setOpen] = useState(false);
  const k = classifyQuestion(text);
  return <div className="mt-2" onPointerDown={(e) => e.stopPropagation()}>
    <button type="button" data-testid="card-tip" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="cursor-pointer rounded border border-line px-2 py-1 text-xs">💡 Tip</button>
    {open ? <TipBox className="mt-1.5" >
      <span style={{ animation: "enter-fade 0.2s ease-out" }}>
        {k.kind === "either" ? "둘 다 될 수 있어요 — " : <>이 질문은 <Hint fit tip={KIND_HINT[k.kind]}><strong className="font-extrabold">{QUESTION_KINDS[k.kind].name}</strong></Hint>에 가까워요 — </>}{k.reason}
        {mark && k.kind !== "either" && mark !== k.kind ? <span className="block">지금은 {QUESTION_KINDS[mark].name} 칸에 있어요. 한 번 더 생각해 볼까요?</span> : null}
        <span className="mt-1 block text-xs font-normal">{k.swap}</span>
      </span>
    </TipBox> : null}
  </div>;
}

export function QftPanel() {
  const { viewer, canEdit, groupId, me } = useRoomCtx();
  const sandbox = !!me?.classroom.sandbox;
  const { materials } = useMaterials(groupId);
  const lastPassage = useRef(-1);
  const editable = canEdit && viewer.role === "student";
  const qft = useStorage((root) => root.qft);
  const memberPlans = useStorage((root) => root.memberPlans);
  const [major, setMajor] = useState("");
  const [draft, setDraft] = useState("");
  const draftRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [rewrite, setRewrite] = useState("");
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const majorRef = useRef<HTMLSelectElement>(null);
  const [rankMessage, setRankMessage] = useState<{ text: string } | null>(null);
  useEffect(() => {
    if (!rankMessage) return;
    const timer = setTimeout(() => setRankMessage(null), 2000);
    return () => clearTimeout(timer);
  }, [rankMessage]);
  /** 지운 질문도 들어 있는 전체. 화면·개수·분류·순위는 지우지 않은 questions 만 쓴다 */
  const all = Object.values(qft?.questions ?? {});
  const questions = all.filter((q) => !q.deleted);
  const selected = qft?.selectedIds ?? [];
  const myKey = userKey(viewer.role, viewer.id);
  /** 고치기·지우기: 자기가 쓴 질문만. 시험용 반(88888)의 「예시」 질문은 누구나 */
  const mayChange = (q: { authorId: string; authorName: string }) => q.authorId === myKey || (sandbox && q.authorName === SEED_AUTHOR);
  /** 방금 지운 질문: 5초 동안 그 줄에 「↩ 되돌리기」 */
  const [gone, setGone] = useState<{ id: string; left: number; note: string }[]>([]);
  const ticking = gone.length > 0;
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setGone((g) => g.map((x) => ({ ...x, left: x.left - 1 })).filter((x) => x.left > 0)), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null);
  /** 방금 복사한 질문(그 단추 위에 「✓ 복사됨」을 잠깐 띄운다) */
  const [copied, setCopied] = useState<{ id: string; ok: boolean } | null>(null);
  /** 1-5 내 계획에서 방금 뺀 줄: 5초 동안 「↩ 되돌리기」 */
  const [cut, setCut] = useState<{ i: number; text: string; left: number } | null>(null);
  const cutting = !!cut;
  useEffect(() => {
    if (!cutting) return;
    const timer = setInterval(() => setCut((c) => (c && c.left > 1 ? { ...c, left: c.left - 1 } : null)), 1000);
    return () => clearInterval(timer);
  }, [cutting]);
  const mutate = useMutation(({ storage }, action: string, value: string, extra = "") => {
    let data = storage.get("qft");
    if (!data) {
      data = new LiveObject({ focus: "", focusSource: "custom" as const, questions: new LiveMap<string, LiveObject<QftQuestion>>(), selectedIds: [] as string[], reason: "" });
      storage.set("qft", data);
    }
    const map = data.get("questions");
    /** 내 계획 질문 칸 뒤에 없는 줄만 붙인다(같은 글은 다시 넣지 않음, 1000자 넘으면 안 넣음). 바뀌었으면 true */
    const addToMyPlan = (st: typeof storage, texts: string[]) => {
      const plans = st.get("memberPlans"); const key = userKey(viewer.role, viewer.id);
      let mine = plans.get(key); const previous = mine?.get("questions") ?? "";
      const have = new Set(previous.split(/\r?\n/).map((l) => l.trim()));
      const add = [...new Set(texts.map((t) => t.trim()))].filter((t) => t && !have.has(t));
      const next = [previous.trimEnd(), ...add].filter(Boolean).join("\n");
      if (!add.length || next.length > 1000) return false;
      if (!mine) { mine = new LiveObject({ purpose: "", audience: "", questions: "" }); plans.set(key, mine); }
      mine.set("questions", next);
      return true;
    };
    if (action === "focus") {
      data.set("focus", value); data.set("focusSource", extra === "recommended" ? "recommended" : "custom");
      trackDebounced("qft.focus", "qft.focus_set", { source: extra, chars: value.length }, { stage: "plan" });
    } else if (action === "add" || action === "rewrite") {
      const text = value.trim(); if (!text) return;
      const id = nanoid();
      map.set(id, new LiveObject<QftQuestion>({ id, authorId: userKey(viewer.role, viewer.id), authorName: viewer.name, text, mark: action === "rewrite" ? "open" : "", ...(extra ? { parentId: extra } : {}) }));
      track(action === "add" ? "qft.question_add" : "qft.rewrite", { questionId: id, ...(extra ? { originalId: extra } : {}), chars: text.length }, { stage: "plan" });
    } else if (action === "mark") {
      const q = map.get(value); if (!q || (extra !== "open" && extra !== "closed" && extra !== "")) return;
      const from = q.get("mark"); q.set("mark", extra);
      data.set("selectedIds", data.get("selectedIds").map((id) => id === value ? "" : id));
      track("qft.mark", { questionId: value, from, to: extra }, { stage: "plan" });
    } else if (action === "rank") {
      const q = map.get(value); if (!q || (q.get("mark") !== "open" && q.get("mark") !== "closed")) return;
      const rank = Number(extra); if (!Number.isInteger(rank) || rank < 0 || rank > 2) return;
      const ids = [...data.get("selectedIds")]; const old = ids.indexOf(value);
      while (ids.length < 3) ids.push("");
      const displaced = ids[rank];
      if (old >= 0) ids[old] = displaced;
      ids[rank] = value; data.set("selectedIds", ids);
      track("qft.pick", { questionId: value, fromRank: old + 1, toRank: rank + 1 }, { stage: "plan" });
      // 순위에 넣으면 내 계획에도 바로 추가(사장님 12/14). 이미 있는 줄은 건너뛰고, 학생이 쓴 글은 그대로 두고 뒤에 붙인다
      if (addToMyPlan(storage, [q.get("text")])) track("qft.apply", { questionIds: [value], mode: "auto" }, { stage: "plan" });
    } else if (action === "unpick") {
      data.set("selectedIds", data.get("selectedIds").map((id) => id === value ? "" : id));
      track("qft.pick", { questionId: value, toRank: 0 }, { stage: "plan" });
    } else if (action === "remove" || action === "edit") {
      const q = map.get(value); if (!q || q.get("deleted")) return;
      const key = userKey(viewer.role, viewer.id);
      if (q.get("authorId") !== key && !(sandbox && q.get("authorName") === SEED_AUTHOR)) { track("qft.question_denied", { questionId: value, action }, { stage: "plan" }); return; }
      const mine = storage.get("memberPlans").get(key);
      const lines = mine?.get("questions") ? mine.get("questions").split(/\r?\n/) : [];
      const planAt = lines.findIndex((l) => l.trim() === q.get("text").trim());
      if (action === "edit") {
        const text = extra.trim(); if (!text || text === q.get("text")) return;
        if (mine && planAt >= 0) { lines[planAt] = text; mine.set("questions", lines.join("\n").slice(0, 1000)); }
        q.set("text", text);
        track("qft.question_edit", { questionId: value, chars: text.length, inPlan: planAt >= 0 }, { stage: "plan" });
      } else {
        const rank = data.get("selectedIds").indexOf(value);
        if (rank >= 0) data.set("selectedIds", data.get("selectedIds").map((id) => id === value ? "" : id));
        if (mine && planAt >= 0) { lines.splice(planAt, 1); mine.set("questions", lines.join("\n")); }
        q.set("deleted", { by: key, byName: viewer.name, at: Date.now(), rank, planAt });
        track("qft.question_delete", { questionId: value, own: q.get("authorId") === key, mark: q.get("mark"), rank: rank + 1, inPlan: planAt >= 0 }, { stage: "plan" });
      }
    } else if (action === "restore") {
      const q = map.get(value); const d = q?.get("deleted"); const key = userKey(viewer.role, viewer.id);
      if (!q || !d || d.by !== key) return;
      q.delete("deleted");
      const ids = [...data.get("selectedIds")]; while (ids.length < 3) ids.push("");
      const rankBack = d.rank >= 0 && !!q.get("mark") && !ids[d.rank];
      if (rankBack) { ids[d.rank] = value; data.set("selectedIds", ids); }
      const mine = storage.get("memberPlans").get(key);
      const lines = mine?.get("questions") ? mine.get("questions").split(/\r?\n/) : [];
      const planBack = !!mine && d.planAt >= 0 && !lines.some((l) => l.trim() === q.get("text").trim()) && lines.join("\n").length + q.get("text").length < 1000;
      if (mine && planBack) { lines.splice(Math.min(d.planAt, lines.length), 0, q.get("text")); mine.set("questions", lines.join("\n")); }
      track("qft.question_restore", { questionId: value, rank: rankBack ? d.rank + 1 : 0, inPlan: planBack }, { stage: "plan" });
    } else if (action === "planCut" || action === "planPut") {
      // 1-5 내 계획에 들어간 질문 한 줄 빼기 / 되돌리기 (value = 줄 번호, extra = 되돌릴 글)
      const mine = storage.get("memberPlans").get(userKey(viewer.role, viewer.id)); if (!mine) return;
      const lines = mine.get("questions").split(/\r?\n/).map((t) => t.trim()).filter(Boolean);
      const i = Number(value); if (!Number.isInteger(i) || i < 0) return;
      if (action === "planCut") { if (i >= lines.length) return; lines.splice(i, 1); }
      else { if (!extra.trim() || lines.join("\n").length + extra.length >= 1000) return; lines.splice(Math.min(i, lines.length), 0, extra.trim()); }
      mine.set("questions", lines.join("\n"));
      track(action === "planCut" ? "qft.plan_remove" : "qft.plan_restore", { line: i + 1 }, { stage: "plan" });
    } else if (action === "reason") {
      data.set("reason", value); trackDebounced("qft.reason", "qft.reason_edit", { chars: value.length }, { stage: "plan" });
    } else if (action === "apply") {
      const texts = extra ? extra.split("\n") : data.get("selectedIds").map((id) => map.get(id)?.get("text")).filter((v): v is string => !!v);
      if (addToMyPlan(storage, texts)) track("qft.apply", { questionIds: data.get("selectedIds"), mode: "append" }, { stage: "plan" });
    }
  }, [viewer, sandbox]);
  const move = (id: string, target: string) => {
    if (!editable) return;
    const q = questions.find((item) => item.id === id); if (!q) return;
    if (target === "open" && q.mark === "closed") { setPending(id); setRewrite(""); }
    else if (target.startsWith("rank")) {
      const rank = Number(target.slice(4));
      const displaced = questions.find((item) => item.id === selected[rank]);
      if (!selected.includes(id) && displaced) {
        setRankMessage({ text: `${displaced.text}은(는) ${displaced.mark === "closed" ? "닫힌" : "열린"} 질문으로 돌아갔어요` });
      }
      mutate("rank", id, target.slice(4));
    }
    else mutate("mark", id, target === "pool" ? "" : target);
  };
  const drag = useDragToDrop(move);
  const missing = useMissing();
  /** 빈 칸 자리표시: 옮겨 올 카드가 있으면 그쪽을 붉은 화살표로 가리키고, 없으면 빠진 단계로 가는 말풍선 */
  const emptySlot = (slot: string, action: string, sources: string[], hint: string) => <span className="relative block">
    <button type="button" data-empty-slot={slot} className="empty-slot" onClick={() => {
      if (missing.check(action, slot)) return;
      const el = sources.map((s) => document.querySelector<HTMLElement>(s)).find((e) => e?.querySelector("[data-item]"));
      if (el) pointAt(el);
    }}><strong>질문 카드 없음</strong><small>{hint}</small></button>
    {missing.bubble(slot, "bottom-full left-1/2 -translate-x-1/2 -mb-1")}
  </span>;
  /** 포스트잇 카드: 맨 위에 칸 옮기기(지금 칸은 눌린 모양), 글 아래 💡 Tip, 맨 아래 가운데 1·2·3위 */
  const card = (q: (typeof questions)[number]) => <DraggableItem key={q.id} id={q.id} layoutId={`qft-${q.id}`} enabled={editable} handlers={drag.handlers(q.id)} className="my-2 rounded-xl border border-line bg-surface p-3">
    {editable && <div data-card-moves className="@container mb-2 flex flex-nowrap gap-1.5 text-xs">{([ ["", "↩ 질문 모음으로"], ["closed", "닫힌 질문"], ["open", "열린 질문"] ] as const).filter(([id]) => id !== "" || q.mark !== "").map(([id, label]) => {
      const on = id !== "" && q.mark === id;
      const b = <button type="button" key={id} aria-pressed={id ? on : undefined} aria-label={id ? undefined : "질문 모음으로"} className={`min-w-0 shrink cursor-pointer whitespace-nowrap rounded border px-1.5 py-1 @[22rem]:px-2 ${on ? "border-accent bg-accent-soft font-semibold text-accent" : "border-line"}`} onClick={() => move(q.id, id)}>{id ? label : <><span className="@[22rem]:hidden">↩ 모음</span><span className="hidden @[22rem]:inline">{label}</span></>}</button>;
      return id ? <Hint fit key={id} wrap className="min-w-0 shrink" tip={KIND_HINT[id]}>{b}</Hint> : b;
    })}</div>}
    <p>{q.text}</p><p className="text-xs text-ink-3">{q.authorName}{q.parentId ? ` · 원본에서 바꾼 질문: ${all.find((item) => item.id === q.parentId)?.text ?? ""}` : ""}</p>
    <QuestionKindTip text={q.text} mark={q.mark} />
    {editable && q.mark !== "" && <div data-card-ranks className="mt-2 flex justify-center gap-1.5 text-xs">{[0, 1, 2].map((i) => <button type="button" key={i} className="cursor-pointer rounded border border-line px-2 py-1" onClick={() => move(q.id, `rank${i}`)}>{i + 1}위</button>)}</div>}
  </DraggableItem>;
  const dragged = questions.find((q) => q.id === drag.dragging);
  const zoneClass = (valid: boolean, target: string) => SCAFFOLD_CONFIG.dropPulse && dragged ? dropClass(drag.over === target, true, valid) : "";
  const zone = (mark: "" | "closed" | "open", title: string) => <div data-drop={mark || "pool"} className={`min-h-24 rounded-xl border border-dashed border-line p-3 ${zoneClass(mark !== dragged?.mark, mark || "pool")}`}><h4 className="font-semibold">{mark ? <Hint fit tip={KIND_HINT[mark]}>{title}</Hint> : title}</h4>{mark ? <p data-kind-def={mark} className="mt-0.5 text-xs leading-relaxed text-ink-2">{QUESTION_KINDS[mark].def}<span className="mt-0.5 block italic text-ink-3">(예시 문장) {QUESTION_KINDS[mark].example}</span></p> : null}<ul>{questions.filter((q) => q.mark === mark && !selected.includes(q.id)).map(card)}</ul>{mark !== "" && !dragged && !questions.some((q) => q.mark === mark && !selected.includes(q.id)) ? emptySlot(mark, "plan.classify", ['[data-drop="pool"]'], `질문 모음의 카드를 여기로 끌거나 '${mark === "closed" ? "닫힌" : "열린"} 칸' 단추를 눌러요`) : null}</div>;
  const focus = qft?.focus ?? "";
  const writing = editing;
  /** 말풍선 단계 배지와 같은 번호·모양으로 하위 단계마다 따로 카드 */
  /**
   * 1-2 Tip: 이미 가진 글에서 질문거리가 될 만한 대목(글감)을 무작위로 하나 — 모둠이 모은 뉴스 자료 본문이 있으면 거기서, 없으면 고른 상황 글에서.
   * (상황의 「관련 기사」는 제목·언론사·날짜·링크만 저장돼 있어 대목을 뽑을 본문이 없다. 새로 긁어 오지 않는다.)
   * 방금 본 대목은 연달아 나오지 않는다. 글감이 없으면 질문 머리 Tip. 질문 문장은 만들지 않는다.
   */
  const passageTip = (n: number, rand: number): Tip => {
    const base = questionTip({ questions, focus }, n);
    const chosen = QFT_CONTENT.find((c) => c.text === focus);
    const words = [...new Set([...focusWords(focus, 5), ...(chosen?.tags ?? []).flatMap((t) => t.split(/\s+/))])].filter((w) => w.length >= 2);
    const news = (materials ?? []).filter((m) => m.mediaType === "news" && m.content.trim());
    const pool = news.length
      ? passages(news.map((m) => ({ title: m.title, meta: [m.source, m.publishedAt].filter(Boolean).join(" · "), url: m.url ?? undefined, text: stripFooter(m.content) })), words)
      : focus.trim() ? passages([{ title: chosen ? chosen.tags.join(" · ") : "직접 쓴 상황", meta: chosen ? "가상 상황 글" : "", text: [chosen ? SCENARIO_DETAILS[chosen.id]?.background ?? "" : "", focus].join(" ") }], words) : [];
    if (!pool.length) return base;
    let i = Math.min(pool.length - 1, Math.floor(rand * pool.length));
    if (pool.length > 1 && i === lastPassage.current) i = (i + 1) % pool.length;
    lastPassage.current = i;
    return { title: "글감에서 질문 찾기", body: "이 대목에서 궁금한 점을 질문으로 적어 보세요. 아래 머리로 시작해도 좋아요.", heads: base.heads, words, passage: pool[i] };
  };
  const block = (key: string, children: React.ReactNode, title?: string, status?: string) => {
    const g = STEP_GUIDE_CONTENT[key];
    return <section data-guide={key} aria-label={`${g.step} 단계 ${title ?? g.title}`} className="panel px-6 py-6 text-sm sm:px-8 sm:py-7">
      <h2 className="mb-4 flex flex-wrap items-center gap-2 text-lg font-bold tracking-tight"><StepNum n={g.step} stage="plan" />{title ?? g.title}{status ? <span data-flow-status className="ml-auto rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-ink-2">{status}</span> : null}</h2>
      {/* @container: 1-3 세 칸·1-4 순위 칸은 브라우저 폭이 아니라 이 카드가 실제로 쓰는 폭으로 가로/세로를 정한다 */}
      <div className="@container space-y-4">{children}</div>
    </section>;
  };
  /** 블록 사이: 질문 카드가 다음 블록으로 흘러간다는 걸 보여 주는 연결선 + 한 줄 */
  const flow = (text: string) => <div data-flow className="-my-2 flex flex-col items-center gap-0.5 text-xs font-medium text-ink-2"><span className="h-3 w-0.5 rounded bg-accent/50" /><span className="rounded-full border border-accent/40 bg-surface px-3 py-1">{text}</span><span aria-hidden className="text-base leading-none text-accent">↓</span></div>;
  const sorted = questions.filter((q) => q.mark !== "").length;
  const picked = selected.filter(Boolean).length;
  const myQuestions = (memberPlans?.[userKey(viewer.role, viewer.id)]?.questions ?? "").split(/\r?\n/).map((t) => t.trim()).filter(Boolean);
  /** 순위에 골랐지만 아직 내 계획에 없는 질문(모둠원이 순위를 고른 경우 등). 있으면 1-5 단추가 주황으로 깜빡인다 */
  const applyLeft = selected.map((id) => questions.find((q) => q.id === id)?.text.trim() ?? "").filter((t) => t && !myQuestions.includes(t));
  // 「내 계획에 추가」를 못 누른 학생도 열면 바로 채운다(사장님 12/14). 한 질문은 이 브라우저에서 한 번만 —
  // 학생이 🗑 로 뺀 줄을 다시 넣지 않게. ponytail: 기기를 바꾸면 뺀 줄이 한 번 다시 들어올 수 있음, 막으려면 memberPlans 에 기록
  const filledKey = `qftAutoPlan:${userKey(viewer.role, viewer.id)}`;
  const pickedTexts = selected.map((id) => questions.find((q) => q.id === id)?.text.trim() ?? "").filter(Boolean);
  const autoKey = `${pickedTexts.join("\n")}|${applyLeft.join("\n")}`;
  useEffect(() => {
    if (!editable || viewer.role !== "student" || memberPlans == null || !pickedTexts.length) return;
    let done: string[] = [];
    try { done = JSON.parse(localStorage.getItem(filledKey) ?? "[]"); } catch {}
    const todo = applyLeft.filter((t) => !done.includes(t));
    if (todo.length) mutate("apply", "", todo.join("\n"));
    // 지금 순위에 있고 계획에 들어간(또는 방금 넣은) 질문은 「한 번 넣음」으로 기억 — 나중에 학생이 빼도 다시 안 넣는다
    const seen = pickedTexts.filter((t) => myQuestions.includes(t) || todo.includes(t)).filter((t) => !done.includes(t));
    if (seen.length) try { localStorage.setItem(filledKey, JSON.stringify([...done, ...seen].slice(-50))); } catch {}
  }, [autoKey, editable, memberPlans == null]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="space-y-5">
    {block("focus", <>
      <p className="text-ink-3">상황을 읽고 떠오른 질문을 직접 만들어 자료 찾기로 이어 가요.</p>
      <label className="block font-semibold">관심 전공<select ref={majorRef} value={major} onChange={(e) => setMajor(e.target.value)} className="mt-2 block w-full cursor-pointer rounded-xl border border-line bg-surface p-3"><option value="">전공을 골라요</option>{[...new Set(QFT_CONTENT.map((x) => x.major))].map((m) => <option key={m}>{m}</option>)}</select></label>
      {major ? <div className="space-y-3" aria-label="추천 상황">{QFT_CONTENT.filter((x) => x.major === major).map((x) => <ScenarioCard key={x.id} x={x} chosen={focus === x.text} disabled={!editable} onPick={() => { mutate("focus", x.text, "recommended"); setEditing(false); }} />)}</div> : null}
      <div>
        <p className="mb-2 font-semibold">질문 초점 · {qft?.focusSource === "custom" && focus ? "직접 쓴 상황" : "추천 상황"}</p>
        {writing ? <>
          <Textarea autoFocus rows={4} aria-label="질문 초점 직접 쓰기" value={focus} disabled={!editable} onChange={(e) => mutate("focus", e.target.value, "custom")} placeholder="질문을 만들 상황을 직접 써요." />
          <button type="button" onClick={() => setEditing(false)} className="mt-2 cursor-pointer rounded-xl border border-line px-3 py-1.5">다 썼어요</button>
        </> : focus ? <blockquote className="rounded-xl border-l-4 border-accent bg-paper-2 px-4 py-3 leading-relaxed text-ink">
          <p className="whitespace-pre-line">{focus}</p>
          {editable ? <div className="mt-3 flex gap-2 text-[13px]"><button type="button" onClick={() => majorRef.current?.focus()} className="cursor-pointer rounded-full border border-line bg-surface px-3 py-1">바꾸기</button><button type="button" onClick={() => setEditing(true)} className="cursor-pointer rounded-full border border-line bg-surface px-3 py-1">✏ 직접 쓰기</button></div> : null}
        </blockquote> : <div className="rounded-xl border border-dashed border-line px-4 py-3 text-ink-3">
          위에서 전공을 고르면 추천 상황이 나와요.
          {editable ? <button type="button" onClick={() => setEditing(true)} className="ml-2 cursor-pointer rounded-full border border-line bg-surface px-3 py-1 text-ink">✏ 직접 쓰기</button> : null}
        </div>}
      </div>
    </>, "질문 만들기 · 질문 초점")}
    {flow(`질문 초점을 보고 ${STEP_GUIDE_CONTENT.questions.step}에서 질문을 쏟아내요`)}
    {block("questions", <>
      <ChosenScenario focus={focus} />
      <div><p className="font-semibold">지금 {questions.length}개 · 10개 이상을 권장해요. 10개 미만이어도 괜찮아요.</p><div className="mt-2 h-2 rounded bg-paper-3"><div className="h-2 rounded bg-primary" style={{ width: `${Math.min(questions.length * 10, 100)}%` }} /></div></div>
      <ul className="grid gap-2 sm:grid-cols-2"><li><StepNum n={1} className="mr-1.5" />최대한 많이 만들기</li><li><StepNum n={2} className="mr-1.5" />토론·판단·정답 말하기 금지</li><li><StepNum n={3} className="mr-1.5" />말한 그대로 적기</li><li><StepNum n={4} className="mr-1.5" />진술문은 질문으로 바꾸기</li></ul>
      <div className="relative flex gap-2"><Input ref={draftRef} aria-label="새 질문" value={draft} disabled={!editable} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.nativeEvent.isComposing || e.key !== "Enter" || e.shiftKey) return; e.preventDefault(); if (draft.trim()) { mutate("add", draft); setDraft(""); } }} />{/* 막막할 때: 질문을 대신 쓰지 않는 실마리. 머리 칩은 머리 글자만 넣는다 */}<TipButton tip={passageTip} onHead={editable ? (h) => { setDraft((d) => h + d.replace(/^\s+/, "")); draftRef.current?.focus(); track("qft.tip_head", { head: h.trim() }, { stage: "plan" }); } : undefined} /><button type="button" disabled={!editable || !draft.trim()} onClick={() => { mutate("add", draft); setDraft(""); }} className="shrink-0 whitespace-nowrap rounded-xl border border-line px-3">질문 추가</button></div>
      <div data-qboard className="rounded-xl border border-line bg-surface px-4 py-3">
        <p className="mb-1 flex flex-wrap items-baseline justify-between gap-2 font-semibold">질문 목록 <span className="text-xs font-normal text-ink-3">{questions.length ? `여기 쌓인 질문이 ${STEP_GUIDE_CONTENT.classify.step} 질문 모음으로 가요` : "아직 비어 있어요. 흐린 글 「(예시 문장)」은 보기일 뿐, 저장되지 않아요."}</span></p>
        <ol className="q-board">
          {all.filter((q) => !q.deleted || gone.some((g) => g.id === q.id)).map((q) => {
            const g = gone.find((x) => x.id === q.id);
            if (q.deleted) return <li key={q.id} data-q-gone={q.id} className="text-ink-3" style={{ animation: "enter-fade 0.2s ease-out" }}>
              <span className="n" /><span className="min-w-0 flex-1"><span className="line-through">{q.text}</span>{g?.note ? <span className="ml-2 text-xs">{g.note}</span> : null}</span>
              <button type="button" onClick={() => { mutate("restore", q.id); setGone((x) => x.filter((y) => y.id !== q.id)); }} className="shrink-0 cursor-pointer whitespace-nowrap rounded-full border border-accent bg-surface px-2.5 py-0.5 text-xs font-semibold text-ink">↩ 되돌리기 {g?.left}초</button>
            </li>;
            const can = editable && mayChange(q);
            const save = () => { if (edit?.id === q.id) { mutate("edit", q.id, edit.text); setEdit(null); } };
            return <li key={q.id} data-q-row={q.id} className="group">
              <span className="n">{questions.findIndex((x) => x.id === q.id) + 1}.</span>
              {edit?.id === q.id
                ? <input autoFocus aria-label="질문 고치기" value={edit.text} maxLength={300} onChange={(e) => setEdit({ id: q.id, text: e.target.value })} onBlur={save} onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === "Enter") save(); else if (e.key === "Escape") setEdit(null); }} className="min-w-0 flex-1 rounded-lg border border-accent bg-surface px-2 py-0.5" />
                : <span className="min-w-0 flex-1" title={can ? "두 번 누르면 고칠 수 있어요" : undefined} onDoubleClick={can ? () => setEdit({ id: q.id, text: q.text }) : undefined}>{q.text}</span>}
              {edit?.id !== q.id ? <span className="flex shrink-0 gap-1.5 self-center opacity-0 transition-opacity duration-200 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                <span className="relative"><button type="button" aria-label="질문 복사" title="질문 복사" onClick={() => { const show = (ok: boolean) => { setCopied({ id: q.id, ok }); setTimeout(() => setCopied((c) => (c?.id === q.id ? null : c)), ok ? 1200 : 2500); }; void navigator.clipboard.writeText(q.text).then(() => show(true), () => show(false)); }} className="cursor-pointer rounded-md border border-line bg-surface px-1.5 py-0.5 text-xs">📋</button>
                  {copied?.id === q.id ? <span role="status" data-copied className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2 py-0.5 text-[11px] text-paper shadow" style={{ animation: "enter-fade 0.5s ease-out" }}>{copied.ok ? "✓ 복사됨" : "복사 못 함 — 글을 골라 복사해요"}</span> : null}</span>
                {can ? <><button type="button" aria-label="질문 고치기" title="질문 고치기" onClick={() => setEdit({ id: q.id, text: q.text })} className="cursor-pointer rounded-md border border-line bg-surface px-1.5 py-0.5 text-xs">✏</button>
                <button type="button" aria-label="질문 지우기" title="질문 지우기 (5초 안에 되돌릴 수 있어요)" onClick={() => {
                  const where = [selected.includes(q.id) ? "순위" : "", myQuestions.includes(q.text.trim()) ? "내 계획" : ""].filter(Boolean);
                  mutate("remove", q.id);
                  setGone((x) => [...x.filter((y) => y.id !== q.id), { id: q.id, left: 5, note: where.length ? `${where.join("·")}에서도 빠져요` : "" }]);
                }} className="cursor-pointer rounded-md border border-line bg-surface px-1.5 py-0.5 text-xs">🗑</button></> : null}
              </span> : null}
            </li>;
          })}
          {Array.from({ length: Math.max(0, BOARD_ROWS - questions.length) }, (_, i) => <li key={`blank${i}`} aria-hidden><span className="n">{questions.length + i + 1}.</span>{!questions.length && QUESTION_PLACEHOLDERS[i] ? <span className="ph">(예시 문장) {QUESTION_PLACEHOLDERS[i]}</span> : null}</li>)}
        </ol>
        {viewer.role === "teacher" && all.some((q) => q.deleted) ? <details data-q-trash className="mt-2 text-xs text-ink-3"><summary className="cursor-pointer">학생이 지운 질문 {all.filter((q) => q.deleted).length}개 (선생님에게만 보여요)</summary>
          <ul className="mt-1 space-y-0.5 pl-4">{all.filter((q) => q.deleted).map((q) => <li key={q.id}><span className="line-through">{q.text}</span> — 쓴 사람 {q.authorName} · 지운 사람 {q.deleted?.byName} · {new Date(q.deleted?.at ?? 0).toLocaleString("ko-KR")}</li>)}</ul>
        </details> : null}
      </div>
    </>, undefined, `만든 질문 ${questions.length}개 → 다음: ${STEP_GUIDE_CONTENT.classify.step} 분류`)}
    {flow(`${STEP_GUIDE_CONTENT.questions.step}에서 만든 질문이 여기 ${STEP_GUIDE_CONTENT.classify.step} 질문 모음으로 와요`)}
    {block("classify", <>
      <div><p>질문 카드를 끌거나 버튼을 눌러 분류해요. 카드마다 있는 「💡 Tip」을 누르면 그 질문이 어느 쪽에 가까운지와 이유를 볼 수 있어요.</p>
        <details data-kind-help className="mt-1.5"><summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs font-semibold"><span aria-hidden className="flex h-4 w-4 items-center justify-center rounded-full bg-ink-3 text-[11px] text-white">?</span>닫힌 질문·열린 질문이 뭐예요</summary>
          <div className="mt-2 space-y-1.5 rounded-xl bg-paper-2 p-3 leading-relaxed" style={{ animation: "enter-fade 0.2s ease-out" }}>
            {(["closed", "open"] as const).map((k) => <p key={k}><strong>{QUESTION_KINDS[k].name}</strong>: {QUESTION_KINDS[k].def}. <span className="italic text-ink-3">(예시 문장) {QUESTION_KINDS[k].example}</span></p>)}
            <p>헷갈리면 이렇게 물어보세요: 「이 질문에 한마디(예/아니오, 이름, 숫자)로 답할 수 있나?」 그렇다면 닫힌 질문, 이유를 풀어 말해야 하면 열린 질문이에요.</p>
            <p className="text-ink-2">{QUESTION_KINDS.note}</p>
          </div>
        </details></div>{/* 카드 안쪽 폭 800px 이상: 질문 모음 | → | 닫힌 | 열린 (4:3:3, 같은 높이). 그보다 좁으면 질문 모음이 위, 닫힌·열린이 아래 */}
      <div data-zones className="grid gap-3 @[800px]:grid-cols-[4fr_auto_3fr_3fr]">
        {zone("", "질문 모음")}
        <div className="@[800px]:hidden">{flow("여기 카드를 아래 닫힌/열린 칸으로 옮겨요")}</div>
        <div data-flow-side aria-hidden className="hidden flex-col items-center justify-center gap-1 text-xs font-medium text-ink-2 @[800px]:flex"><span className="[writing-mode:vertical-rl]">옆 칸으로 옮겨요</span><span className="text-base leading-none text-accent">→</span></div>
        <div className="grid gap-3 sm:grid-cols-2 @[800px]:contents">{zone("closed", "닫힌 질문")}{zone("open", "열린 질문")}</div>
      </div>
      {pending && <div className="rounded-xl bg-paper-2 p-3"><label className="block font-semibold">열린 질문으로 바꿔 써 보세요 <span className="block font-normal">{questions.find((q) => q.id === pending)?.text}</span><Input value={rewrite} onChange={(e) => setRewrite(e.target.value)} /></label><button type="button" disabled={!rewrite.trim()} onClick={() => { mutate("rewrite", rewrite, pending); setPending(null); }} className="mr-3 mt-2 underline">변환본 만들기</button><button type="button" onClick={() => setPending(null)} className="underline">취소</button></div>}
    </>, undefined, `들어온 질문 ${questions.length}개 · 분류 ${sorted}개 → 다음: ${STEP_GUIDE_CONTENT.priority.step}`)}
    {flow(`${STEP_GUIDE_CONTENT.classify.step}에서 닫힌·열린 칸으로 나눈 질문이 ${STEP_GUIDE_CONTENT.priority.step} 순위 칸으로 와요`)}
    {block("priority", <>
      <p className="font-semibold"><Hint fit tip={KIND_HINT.closed}>닫힌</Hint>·<Hint fit tip={KIND_HINT.open}>열린</Hint> 질문의 우선순위 1~3위</p>
      <p data-priority-guide className="text-xs leading-relaxed text-ink-2">💡 ① 검색으로 바로 답이 안 나오고 ② 오늘 꼭 풀어야 다음으로 갈 수 있는 질문 3개를 골라요. 꼭 필요한 닫힌 질문도 OK!</p>
      <details data-why-split className="text-xs"><summary className="inline-flex cursor-pointer list-none items-center gap-1 text-ink-2 [&::-webkit-details-marker]:hidden">왜 나누나요? <span aria-hidden className="inline-block transition-transform duration-200 [details[open]_&]:rotate-180">▾</span></summary>
        <div className="mt-1 space-y-0.5 rounded-lg bg-paper-2 px-3 py-2 leading-relaxed" style={{ animation: "enter-fade 0.2s ease-out" }}>
          <p>닫힌 질문으로 사실(발판)을 다지고, 열린 질문으로 원리까지 생각을 넓혀요.</p>
          <p className="text-ink-3">예: 「이 알고리즘에서 조건문은 몇 번 실행되나요?」(닫힌) → 「조건문 순서를 바꾸면 결과와 효율은?」(열린)</p>
        </div>
      </details><div data-ranks className="grid gap-3 @[800px]:grid-cols-3">{[0, 1, 2].map((i) => { const q = questions.find((item) => item.id === selected[i]); return <div key={i} data-drop={`rank${i}`} className={`min-h-24 rounded-xl border border-dashed border-line p-3 ${zoneClass(!!dragged?.mark, `rank${i}`)}`}><strong>{i + 1}위</strong>{q ? <><ul>{card(q)}</ul>{editable && <button type="button" className="underline" onClick={() => mutate("unpick", q.id)}>순위에서 빼기</button>}</> : !dragged ? emptySlot(`rank${i}`, "plan.rank", ['[data-drop="closed"]', '[data-drop="open"]'], `위 닫힌·열린 칸의 카드를 여기로 끌거나 '${i + 1}위' 단추를 눌러요`) : null}</div>; })}</div>
      <p aria-live="polite">{rankMessage?.text}</p><div className="relative flex items-end gap-2"><label className="block min-w-0 flex-1 font-semibold">고른 이유<Input aria-label="고른 이유" value={qft?.reason ?? ""} disabled={!editable} onChange={(e) => mutate("reason", e.target.value)} /></label><TipButton className="mb-1" tip={reasonTip} onHead={editable ? (h) => mutate("reason", h + (qft?.reason ?? "").replace(/^\s+/, "")) : undefined} /></div>
    </>, undefined, `분류된 질문 ${sorted}개 · 고름 ${picked}/3 → 다음: ${STEP_GUIDE_CONTENT.apply.step}`)}
    {flow(`${STEP_GUIDE_CONTENT.priority.step}에서 고른 1~3위 질문이 ${STEP_GUIDE_CONTENT.apply.step}로 와요`)}
    {block("apply", <>
      {selected.some(Boolean) && !applyLeft.length ? <p data-apply-done className="text-sm text-ink-2">✓ 고른 질문이 이미 내 계획에 모두 들어 있어요.</p> : <span className="relative inline-block">{applyLeft.length && editable ? <span aria-hidden data-apply-pulse className="pointer-events-none absolute -inset-1 rounded-2xl ring-4 ring-[#D97757] animate-ping motion-reduce:animate-none" /> : null}<button type="button" disabled={!editable} data-blocked={!selected.some(Boolean)} data-apply-left={applyLeft.length} onClick={() => { if (missing.check("plan.apply")) return; if (!applyLeft.length) { setMessage("고른 질문이 이미 내 계획에 모두 들어 있어요."); return; } const previous = memberPlans?.[userKey(viewer.role, viewer.id)]?.questions ?? ""; if ([previous.trimEnd(), ...applyLeft].filter(Boolean).join("\n").length > 1000) { setMessage("질문 칸의 1000자 한도를 넘어 추가하지 못했어요. 기존 내용을 확인해 주세요."); return; } mutate("apply", ""); setMessage("고른 질문을 내 계획에 추가했어요."); }} className={`relative cursor-pointer rounded-xl px-4 py-2 transition-all duration-200 ease-out disabled:opacity-50 data-[blocked=true]:opacity-50 ${applyLeft.length ? "bg-[#D97757] font-semibold text-white shadow-[0_0_0_4px_rgba(217,119,87,0.35)]" : "bg-primary text-on-primary"}`}>{applyLeft.length ? `👉 고른 질문 ${applyLeft.length}개를 내 계획에 추가` : "고른 질문을 내 계획에 추가"}</button>{missing.bubble("plan.apply")}</span>}<p role="status">{selected.some(Boolean) && !applyLeft.length && message === "고른 질문이 이미 내 계획에 모두 들어 있어요." ? "" : message}</p>
      {myQuestions.length || cut ? <div data-my-plan className="rounded-xl bg-paper-2 px-4 py-3"><p className="mb-1 font-semibold">내 계획에 들어간 질문 {myQuestions.length}개</p>
        <ol className="list-decimal space-y-0.5 pl-5">{myQuestions.map((t, i) => <li key={i} className="group"><span className="flex items-baseline gap-2"><span className="min-w-0 flex-1">{t}</span>
          {editable ? <button type="button" aria-label="내 계획에서 빼기" title="내 계획에서 빼기 (5초 안에 되돌릴 수 있어요. 질문 목록에는 그대로 남아요)" onClick={() => { mutate("planCut", String(i)); setCut({ i, text: t, left: 5 }); }} className="shrink-0 cursor-pointer rounded-md border border-line bg-surface px-1.5 py-0.5 text-xs opacity-0 transition-opacity duration-200 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">🗑</button> : null}</span></li>)}</ol>
        {cut ? <p data-plan-gone className="mt-1.5 flex items-baseline gap-2 text-ink-3" style={{ animation: "enter-fade 0.2s ease-out" }}><span className="min-w-0 flex-1 line-through">{cut.text}</span><button type="button" onClick={() => { mutate("planPut", String(cut.i), cut.text); setCut(null); }} className="shrink-0 cursor-pointer whitespace-nowrap rounded-full border border-accent bg-surface px-2.5 py-0.5 text-xs font-semibold text-ink">↩ 되돌리기 {cut.left}초</button></p> : null}
      </div> : null}
    </>, undefined, `고른 질문 ${picked}개 → 내 계획`)}
  </div>;
}
