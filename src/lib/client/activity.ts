"use client";

import { flush, getLogStage, track } from "./logger";

/**
 * 교사 대시보드용 접속·활성 상태 기록 (학생 자기 모둠 화면에서만).
 *
 * 상태는 넷 중 하나:
 *  - active  화면을 보고 있고 입력이 있음
 *  - idle    화면은 보이지만 2분 넘게 마우스·키보드 입력이 없음
 *  - blur    화면은 보이지만 다른 창(다른 앱, 다른 브라우저 창)으로 옮겨 감
 *  - hidden  화면이 가려짐 — 다른 탭으로 바꿨거나 창을 최소화함(브라우저는 둘을 구분해 주지 않음)
 *
 * 상태가 바뀔 때만 사건을 남기고(presence.*), 30초마다 presence.ping을 보내 서버의 '마지막 접속'을 갱신한다.
 * ping은 연구 로그에 쌓지 않는다.
 */
const IDLE_MS = 120_000;
const PING_MS = 30_000;

type Mode = "active" | "idle" | "blur" | "hidden";

let started = false;
let opened = false;

/**
 * 칸별 입력 기록(field.input): 어느 칸에 몇 글자를 쓰고 지우고 붙여 넣었는지.
 * 글 내용은 남기지 않는다(본문은 각 단계 표에 이미 저장됨). 칸마다 2초 쉬면(길어도 15초마다),
 * 칸을 떠날 때, 화면을 떠날 때 한 줄로 묶어 보낸다.
 */
type FieldBuf = { key: string; meta: Record<string, string>; before: number; after: number; typed: number; deleted: number; pasted: number; n: number; start: number; stage: string | null; timer: ReturnType<typeof setTimeout> | null };
const FIELD_IDLE_MS = 2000;
const FIELD_MAX_MS = 15_000;
const SKIP_TYPES = new Set(["password", "checkbox", "radio", "range", "file", "color", "button", "submit"]);
const fieldLen = new WeakMap<Element, number>();
const fieldBufs = new Map<Element, FieldBuf>();

function textField(t: EventTarget | null): HTMLElement | null {
  if (t instanceof HTMLTextAreaElement) return t;
  if (t instanceof HTMLInputElement) return SKIP_TYPES.has(t.type) ? null : t;
  if (t instanceof HTMLElement && t.isContentEditable) return (t.closest("[contenteditable='true']") as HTMLElement) ?? t;
  return null;
}
const lenOf = (el: HTMLElement) => (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value.length : (el.textContent ?? "").length);
const cut = (v: string | null | undefined) => (v ? v.slice(0, 40) : "");

function fieldMeta(el: HTMLElement) {
  const meta: Record<string, string> = {};
  const tid = el.getAttribute("data-testid");
  const host = (el.parentElement?.closest("[data-testid]") as HTMLElement | null)?.getAttribute("data-testid");
  if (tid) meta.tid = tid;
  if (host && host !== tid) meta.host = host;
  const name = el.getAttribute("name") || el.id;
  if (name) meta.name = cut(name);
  const labelEl = (el as HTMLInputElement).labels?.[0]?.textContent?.replace(/\d+\s*\/\s*\d+\s*자/g, "").trim();
  const label = el.getAttribute("aria-label") || labelEl || el.getAttribute("placeholder") || el.getAttribute("data-placeholder");
  if (label) meta.label = cut(label);
  meta.tag = el.isContentEditable ? "editor" : el.tagName.toLowerCase();
  return { key: [meta.host, meta.tid, meta.name, meta.label, meta.tag].filter(Boolean).join("|"), meta };
}

function flushField(el: Element) {
  const b = fieldBufs.get(el);
  if (!b) return;
  fieldBufs.delete(el);
  if (b.timer) clearTimeout(b.timer);
  track("field.input", { field: b.key, ...b.meta, before: b.before, after: b.after, typed: b.typed, deleted: b.deleted, pasted: b.pasted, n: b.n, start: b.start, ms: Date.now() - b.start }, { stage: b.stage });
}
export function flushFields() {
  [...fieldBufs.keys()].forEach(flushField);
}

/** 붙여 넣기 직후의 input 은 inputType 이 브라우저마다 달라 paste 사건으로 표시해 둔다 */
let pasteEl: Element | null = null;
function onFieldPaste(e: Event) {
  pasteEl = textField(e.target);
}
function onFieldFocus(e: Event) {
  const el = textField(e.target);
  if (el) fieldLen.set(el, lenOf(el));
}
function onFieldBlur(e: Event) {
  const el = textField(e.target);
  if (el) flushField(el);
}
function onFieldInput(e: Event) {
  try {
    const el = textField(e.target);
    if (!el) return;
    const len = lenOf(el);
    const it = (e as InputEvent).inputType ?? "";
    const prev = fieldLen.get(el) ?? len - ((e as InputEvent).data?.length ?? 0);
    fieldLen.set(el, len);
    const d = len - prev;
    let b = fieldBufs.get(el);
    if (!b) {
      const { key, meta } = fieldMeta(el);
      b = { key, meta, before: prev, after: len, typed: 0, deleted: 0, pasted: 0, n: 0, start: Date.now(), stage: getLogStage(), timer: null };
      fieldBufs.set(el, b);
    }
    b.after = len;
    b.n++;
    const pasted = it === "insertFromPaste" || it === "insertFromDrop" || pasteEl === el;
    pasteEl = null;
    if (pasted) b.pasted += Math.max(d, 0);
    else if (d > 0) b.typed += d;
    if (d < 0) b.deleted -= d;
    if (b.timer) clearTimeout(b.timer);
    const buf = b;
    if (Date.now() - buf.start >= FIELD_MAX_MS) flushField(el);
    else buf.timer = setTimeout(() => flushField(el), FIELD_IDLE_MS);
  } catch (err) {
    console.warn("field log", err);
  }
}

export function startActivityTracking() {
  if (started || typeof window === "undefined") return () => {};
  started = true;

  let mode: Mode = document.visibilityState === "hidden" ? "hidden" : document.hasFocus() ? "active" : "blur";
  let modeSince = Date.now();
  let lastInput = Date.now();

  const set = (next: Mode, type: string, payload: Record<string, unknown> = {}) => {
    const now = Date.now();
    track(type, { ...payload, from: mode, ms: now - modeSince });
    mode = next;
    modeSince = now;
  };

  // 한 번 불러온 페이지 안에서 화면을 옮겨 다닐 때는 다시 남기지 않는다
  if (!opened) track("session.open", { mode, w: window.innerWidth, h: window.innerHeight });
  opened = true;

  const onVisibility = () => {
    if (document.visibilityState === "hidden") {
      flushFields();
      if (mode !== "hidden") set("hidden", "presence.hidden");
    } else if (mode === "hidden") {
      lastInput = Date.now();
      set(document.hasFocus() ? "active" : "blur", "presence.visible");
    }
  };

  let blurTimer: ReturnType<typeof setTimeout> | null = null;
  const onBlur = () => {
    // 탭을 바꿀 때도 blur가 먼저 온다. 잠깐 기다려 화면이 그대로 보일 때만 '다른 창'으로 본다.
    if (blurTimer) clearTimeout(blurTimer);
    blurTimer = setTimeout(() => {
      if (document.visibilityState === "visible" && !document.hasFocus() && (mode === "active" || mode === "idle")) set("blur", "presence.blur");
    }, 400);
  };
  const onFocus = () => {
    lastInput = Date.now();
    if (mode === "blur") set("active", "presence.focus");
  };

  let lastMove = 0;
  const onInput = (e: Event) => {
    const now = Date.now();
    if (e.type === "pointermove") {
      if (now - lastMove < 1000) return;
      lastMove = now;
    }
    lastInput = now;
    if (mode === "idle") set("active", "presence.active");
  };

  const tick = setInterval(() => {
    if (mode === "active" && Date.now() - lastInput >= IDLE_MS) set("idle", "presence.idle", { lastInput });
  }, 10_000);
  const ping = setInterval(() => track("presence.ping"), PING_MS);

  const onHide = () => {
    flushFields();
    track("session.close", { mode });
    flush(true);
  };

  const inputs = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"] as const;
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("blur", onBlur);
  window.addEventListener("focus", onFocus);
  window.addEventListener("pagehide", onHide);
  inputs.forEach((t) => window.addEventListener(t, onInput, { passive: true, capture: true }));
  document.addEventListener("focusin", onFieldFocus, true);
  document.addEventListener("focusout", onFieldBlur, true);
  document.addEventListener("input", onFieldInput, true);
  document.addEventListener("paste", onFieldPaste, true);

  return () => {
    started = false;
    clearInterval(tick);
    clearInterval(ping);
    if (blurTimer) clearTimeout(blurTimer);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("focus", onFocus);
    window.removeEventListener("pagehide", onHide);
    inputs.forEach((t) => window.removeEventListener(t, onInput, { capture: true }));
    flushFields();
    document.removeEventListener("focusin", onFieldFocus, true);
    document.removeEventListener("focusout", onFieldBlur, true);
    document.removeEventListener("input", onFieldInput, true);
    document.removeEventListener("paste", onFieldPaste, true);
  };
}
