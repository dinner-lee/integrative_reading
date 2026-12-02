"use client";

import { flush, track } from "./logger";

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
    track("session.close", { mode });
    flush(true);
  };

  const inputs = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"] as const;
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("blur", onBlur);
  window.addEventListener("focus", onFocus);
  window.addEventListener("pagehide", onHide);
  inputs.forEach((t) => window.addEventListener(t, onInput, { passive: true, capture: true }));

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
  };
}
