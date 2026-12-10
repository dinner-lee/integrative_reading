"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { EMPTY_FACTS, firstMissing, type Facts, type Req } from "@/lib/step-requirements";
import { track } from "@/lib/client/logger";
import { useRoomCtx, userKey } from "./context";
import { useMaterials } from "./hooks";
import { useStorage } from "./live";
import "./missing.css";

/** StageShell 이 듣고 단계를 바꾼다 */
export const GO_STAGE = "workspace:go-stage";

/* 그 화면만 아는 값(글자 수·성찰 답 수)은 화면이 알려 준다 */
let reported: Partial<Facts> = {};
const subs = new Set<() => void>();
export function reportFacts(patch: Partial<Facts>) {
  if ((Object.keys(patch) as (keyof Facts)[]).every((k) => reported[k] === patch[k])) return;
  reported = { ...reported, ...patch };
  subs.forEach((f) => f());
}

/** 지금 방 상태에서 「한 일」 계산 */
export function useFacts(): Facts {
  const { viewer, groupId } = useRoomCtx();
  const qft = useStorage((root) => root.qft);
  const mine = useStorage((root) => root.memberPlans?.[userKey(viewer.role, viewer.id)]?.questions ?? "");
  const selected = useStorage((root) => Object.values(root.decisions ?? {}).filter((d) => d.status === "selected").length);
  const outline = useStorage((root) => root.outline);
  const titles = useStorage((root) => Object.values(root.titles ?? {}).some((t) => t.trim()));
  const { materials } = useMaterials(groupId);
  const extra = useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => reported, () => reported);
  const qs = Object.values(qft?.questions ?? {}).filter((q) => !q.deleted);
  return {
    ...EMPTY_FACTS,
    focus: !!qft?.focus?.trim(),
    questions: qs.length,
    sorted: qs.filter((q) => q.mark !== "").length,
    picked: (qft?.selectedIds ?? []).filter(Boolean).length,
    reason: !!qft?.reason?.trim(),
    applied: !!mine.trim(),
    materials: materials?.length ?? 0,
    evidence: selected,
    placed: (outline ?? []).reduce((n, s) => n + s.materialIds.length, 0),
    points: (outline ?? []).filter((s) => s.point.trim()).length,
    sections: outline?.length ?? 0,
    title: titles,
    ...extra,
  };
}

/** 그 자리로 이동(다른 단계면 단계부터 바꾼다) + 붉은 테두리 2초 */
export function goToReq(req: Req) {
  track("missing.go", { req: req.id }, { stage: req.stage });
  window.dispatchEvent(new CustomEvent(GO_STAGE, { detail: req.stage }));
  let tries = 0;
  const find = () => {
    const el = req.target.map((s) => document.querySelector<HTMLElement>(s)).find(Boolean);
    if (!el) { if (++tries < 30) setTimeout(find, 100); return; }
    flash(el, 2000);
  };
  setTimeout(find, 60);
}

function flash(el: HTMLElement, ms: number) {
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.remove("missing-flash");
  void el.offsetWidth;
  el.classList.add("missing-flash");
  setTimeout(() => el.classList.remove("missing-flash"), ms);
}

/** 빈 칸 자리표시를 눌렀을 때: 옮겨 올 카드를 붉은 화살표(좌우 1.2초)로 가리키고 그쪽으로 스크롤 */
export function pointAt(el: HTMLElement) {
  const host = el.querySelector<HTMLElement>("[data-item]") ?? el;
  flash(el, 1200);
  host.querySelector(":scope > .point-arrow")?.remove();
  const arrow = document.createElement("span");
  arrow.className = "point-arrow";
  arrow.setAttribute("aria-hidden", "true");
  arrow.textContent = "➜";
  if (getComputedStyle(host).position === "static") host.style.position = "relative";
  host.append(arrow);
  setTimeout(() => arrow.remove(), 1200);
}

/** 「'○○'(으)로 이동해요」 작은 말풍선. 누르면 그 자리로 간다 */
export function MissingBubble({ req, onClose, className = "left-full top-1/2 ml-2 -translate-y-1/2" }: { req: Req; onClose?: () => void; className?: string }) {
  return (
    <span role="status" data-missing={req.id} className={`absolute z-30 flex items-center whitespace-nowrap rounded-full border border-bad bg-surface text-xs font-semibold shadow-lg ${className}`} style={{ animation: "enter-fade 0.2s ease-out" }}>
      <button type="button" onClick={() => { goToReq(req); onClose?.(); }} className="cursor-pointer rounded-full py-1.5 pl-3 pr-1 text-bad hover:underline">
        ‘{req.where}’(으)로 이동해요 →
      </button>
      {onClose ? <button type="button" aria-label="안내 닫기" onClick={onClose} className="cursor-pointer rounded-full px-2 py-1.5 text-ink-3 hover:text-ink">✕</button> : null}
    </span>
  );
}

/** 빈 상태 안내 옆에 늘 보이는 이동 단추(「자료가 없어요」 같은 곳) */
export function MissingLink({ action }: { action: string }) {
  const req = firstMissing(action, useFacts());
  if (!req) return null;
  return <span className="relative mt-2 inline-block h-8 w-full"><MissingBubble req={req} className="left-0 top-0" /></span>;
}

/**
 * 막힌 동작 안내. check(action) 이 true 면 빠진 것이 있어 말풍선을 띄운 것 → 동작을 멈춘다.
 * bubble(action) 을 단추 옆(relative 안)에 둔다.
 */
export function useMissing() {
  const facts = useFacts();
  const [shown, setShown] = useState<{ at: string; req: Req } | null>(null);
  useEffect(() => {
    if (!shown) return;
    const t = setTimeout(() => setShown(null), 6000);
    return () => clearTimeout(t);
  }, [shown]);
  return {
    facts,
    /** at: 같은 동작의 단추가 여럿일 때 말풍선을 띄울 자리 이름 */
    check(action: string, at = action) {
      const req = firstMissing(action, facts);
      setShown(req ? { at, req } : null);
      if (req) track("missing.blocked", { action, req: req.id });
      return !!req;
    },
    bubble(at: string, className?: string): ReactNode {
      return shown?.at === at ? <MissingBubble req={shown.req} onClose={() => setShown(null)} className={className} /> : null;
    },
  };
}
