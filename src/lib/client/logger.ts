"use client";

/**
 * 연구용 활동 로그를 브라우저에서 모아 5초마다(또는 화면을 떠날 때) 보낸다.
 * 서버 API가 직접 기록하는 사건(자료 등록, 분석 실행 등)은 여기서 다시 보내지 않는다.
 */
type Pending = {
  type: string;
  stage?: string | null;
  payload?: Record<string, unknown>;
  at: number;
  groupId?: string | null;
};

let queue: Pending[] = [];
let timer: ReturnType<typeof setInterval> | null = null;
let classroomId: string | undefined;
/** 지금 학생이 보고 있는 자기 모둠 단계. 단계를 따로 적지 않은 사건에 붙인다. */
let currentStage: string | null = null;
/** 개별 단계의 개인 공간에서 일할 때 그 공간 주인 학생 id (연구 로그에서 모둠 활동과 구분) */
let currentSpace: string | null = null;

export function flush(useBeacon = false) {
  if (!queue.length) return;
  const events = queue.splice(0, 100);
  const body = JSON.stringify({ events, classroomId });
  if (useBeacon && typeof navigator !== "undefined" && navigator.sendBeacon) {
    navigator.sendBeacon("/api/events", new Blob([body], { type: "text/plain" }));
    return;
  }
  fetch("/api/events", { method: "POST", body, keepalive: true }).catch(() => {
    queue = events.concat(queue).slice(0, 1000); // 실패하면 다시 넣는다
  });
}

function ensureTimer() {
  if (timer || typeof window === "undefined") return;
  timer = setInterval(() => flush(), 5000);
  window.addEventListener("pagehide", () => flush(true));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush(true);
  });
}

export function setLogStage(stage: string | null) {
  currentStage = stage;
}

export function getLogStage() {
  return currentStage;
}

export function setLogSpace(ownerId: string | null) {
  currentSpace = ownerId;
}

/** 교사 화면에서 로그를 남길 때 학급을 지정 */
export function setLogClassroom(id: string) {
  classroomId = id;
}

export function track(type: string, payload?: Record<string, unknown>, opts?: { stage?: string | null; groupId?: string | null }) {
  ensureTimer();
  const withSpace = currentSpace ? { ...payload, space: "personal", spaceOwner: currentSpace } : payload;
  queue.push({ type, payload: withSpace, stage: opts?.stage ?? currentStage, groupId: opts?.groupId, at: Date.now() });
  if (queue.length >= 50) flush();
}

/** 같은 대상에 대한 연속 입력(이름 고치기 등)을 마지막 값 하나로 묶어 기록 */
const debounced = new Map<string, ReturnType<typeof setTimeout>>();
export function trackDebounced(
  key: string,
  type: string,
  payload: Record<string, unknown>,
  opts?: { stage?: string | null; delay?: number },
) {
  const prev = debounced.get(key);
  if (prev) clearTimeout(prev);
  debounced.set(
    key,
    setTimeout(() => {
      debounced.delete(key);
      track(type, payload, opts);
    }, opts?.delay ?? 1500),
  );
}
