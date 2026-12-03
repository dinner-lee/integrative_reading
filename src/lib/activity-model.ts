/**
 * 교사 대시보드: 학생 한 명의 하루 사건(접속·단계·활성 상태)을 활동 타임라인 조각과 현재 상태로 바꾼다.
 * 서버·브라우저 어디서나 쓰는 순수 함수.
 */

export type ActEvent = { t: number; type: string; stage: string | null; peer?: string; since?: number; gapFrom?: number };
export type Mode = "active" | "idle" | "blur" | "hidden";
export type Segment = { from: number; to: number; stage: string | null; peer?: string; mode: Mode };

export type Timeline = {
  segments: Segment[];
  /** 접속해 있던 구간 */
  sessions: { from: number; to: number }[];
  firstIn: number | null;
  current: { online: boolean; mode: Mode | "offline"; modeSince: number | null; stage: string | null; peer?: string; stageSince: number | null };
  totals: { online: number; active: number; idle: number; blur: number; hidden: number; byStage: Record<string, number> };
};

/** 이 시간보다 오래 소식이 없으면 접속이 끊긴 것으로 본다 (서버 events 경로와 같은 값) */
export const OFFLINE_MS = 150_000;
const IDLE_MS = 120_000;

/** 접속 시작은 작업 화면이 열린 때부터 (입장 화면에서 이름을 치는 동안은 빼고) */
const START = new Set(["session.open"]);
const END = new Set(["session.close", "auth.logout"]);
const MODE_OF: Record<string, Mode> = {
  "presence.hidden": "hidden",
  "presence.visible": "active",
  "presence.blur": "blur",
  "presence.focus": "active",
  "presence.idle": "idle",
  "presence.active": "active",
};

export function buildTimeline(events: ActEvent[], opt: { now: number; lastSeenAt: number; live: boolean; dayEnd: number }): Timeline {
  const evs = [...events].sort((a, b) => a.t - b.t);
  const segments: Segment[] = [];
  const sessions: { from: number; to: number }[] = [];
  let online = false;
  let mode: Mode = "active";
  let modeSince: number | null = null;
  let stage: string | null = null;
  let peer: string | undefined;
  let stageSince: number | null = null;
  let segStart = 0;
  let sessStart = 0;
  let firstIn: number | null = null;

  const cut = (to: number) => {
    if (online && to > segStart) segments.push({ from: segStart, to, stage, peer, mode });
    segStart = Math.max(segStart, to);
  };
  const goOnline = (t: number) => {
    if (online) return;
    online = true;
    mode = "active";
    modeSince = t;
    segStart = t;
    sessStart = t;
    firstIn ??= t;
  };
  const goOffline = (t: number) => {
    if (!online) return;
    cut(t);
    sessions.push({ from: sessStart, to: t });
    online = false;
  };
  const setMode = (m: Mode, t: number) => {
    if (m === mode) return;
    cut(t);
    mode = m;
    modeSince = t;
  };

  for (const e of evs) {
    if (e.type === "session.resume") {
      if (online && e.gapFrom) goOffline(Math.max(segStart, Math.min(e.gapFrom, e.t)));
      goOnline(e.t);
    } else if (START.has(e.type)) {
      if (online) setMode("active", e.t);
      goOnline(e.t);
    } else if (END.has(e.type)) {
      goOffline(e.t);
    } else if (e.type === "stage.enter") {
      goOnline(e.t);
      cut(e.t);
      stage = e.stage;
      peer = e.peer;
      stageSince = e.t;
    } else if (MODE_OF[e.type]) {
      goOnline(e.t);
      // '입력 없음'은 마지막 입력 때부터로 거슬러 칠한다
      const at = e.type === "presence.idle" ? Math.max(segStart, Math.min(e.t, e.since ?? e.t - IDLE_MS)) : e.t;
      setMode(MODE_OF[e.type], at);
    }
  }

  const fresh = opt.live && opt.now - opt.lastSeenAt <= OFFLINE_MS;
  if (online) {
    const lastT = evs.length ? evs[evs.length - 1].t : segStart;
    const end = fresh ? opt.now : Math.max(lastT, opt.lastSeenAt <= opt.dayEnd ? Math.min(opt.lastSeenAt, opt.live ? opt.now : opt.dayEnd) : lastT);
    if (fresh) {
      cut(end);
      sessions.push({ from: sessStart, to: end });
    } else goOffline(end);
  }
  const isOnline = online && fresh;

  const totals = { online: 0, active: 0, idle: 0, blur: 0, hidden: 0, byStage: {} as Record<string, number> };
  for (const s of segments) {
    const d = s.to - s.from;
    totals.online += d;
    totals[s.mode] += d;
    const k = s.peer ? "peer" : (s.stage ?? "none");
    totals.byStage[k] = (totals.byStage[k] ?? 0) + d;
  }

  return {
    segments,
    sessions,
    firstIn,
    current: { online: isOnline, mode: isOnline ? mode : "offline", modeSince: isOnline ? modeSince : null, stage: isOnline ? stage : null, peer: isOnline ? peer : undefined, stageSince: isOnline ? stageSince : null },
    totals,
  };
}

export function fmtDur(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}초`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 && m < 10 ? `${m}분 ${s % 60}초` : `${m}분`;
  return `${Math.floor(m / 60)}시간 ${m % 60}분`;
}

export function fmtClock(t: number, withSec = false) {
  return new Date(t).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", ...(withSec ? { second: "2-digit" } : {}), hour12: false, timeZone: "Asia/Seoul" });
}

export const MODE_LABEL: Record<Mode | "offline", string> = {
  active: "활동 중",
  idle: "입력 없음",
  blur: "다른 창",
  hidden: "화면 숨김",
  offline: "접속 안 함",
};

/** 하루 기록을 사람이 읽는 줄로 (숨김→돌아옴처럼 짝이 맞는 사건은 한 줄로 합침) */
export type LogLine = { t: number; to?: number; kind: "in" | "out" | "stage" | "away" | "gap"; text: string; mode?: Mode };

export function logLines(events: ActEvent[], stageLabel: (k: string | null) => string, peerName: (id: string) => string): LogLine[] {
  const evs = [...events].sort((a, b) => a.t - b.t);
  const out: LogLine[] = [];
  const open: Partial<Record<Mode, LogLine>> = {};
  const closeAway = (t: number) => {
    (Object.keys(open) as Mode[]).forEach((m) => {
      const l = open[m]!;
      l.to = t;
      l.text += ` · ${fmtDur(t - l.t)}`;
      delete open[m];
    });
  };
  let lastStage: { key: string; t: number } | null = null;
  for (const e of evs) {
    switch (e.type) {
      case "auth.join":
        out.push({ t: e.t, kind: "in", text: "처음 입장" });
        break;
      case "auth.rejoin":
        out.push({ t: e.t, kind: "in", text: "다시 입장(이름으로 로그인)" });
        break;
      case "session.open":
        out.push({ t: e.t, kind: "in", text: "작업 화면 열기" });
        break;
      case "session.resume":
        closeAway(e.gapFrom ?? e.t);
        out.push({ t: e.gapFrom ?? e.t, to: e.t, kind: "gap", text: `연결 끊김 · ${fmtDur(e.t - (e.gapFrom ?? e.t))} 뒤 다시 연결` });
        break;
      case "session.close":
        closeAway(e.t);
        out.push({ t: e.t, kind: "out", text: "화면 닫음(탭 닫기·새로고침·다른 주소로 이동)" });
        break;
      case "auth.logout":
        closeAway(e.t);
        out.push({ t: e.t, kind: "out", text: "나가기" });
        break;
      case "stage.enter": {
        // 같은 단계로 곧바로 다시 들어온 기록(화면 다시 그리기·재연결)은 한 줄로
        const key = `${e.peer ?? ""}:${e.stage}`;
        if (lastStage && lastStage.key === key && e.t - lastStage.t < 3000) break;
        lastStage = { key, t: e.t };
        out.push({ t: e.t, kind: "stage", text: e.peer ? `${peerName(e.peer)} 둘러보기 · ${stageLabel(e.stage)}` : `${stageLabel(e.stage)} 단계` });
        break;
      }
      case "presence.hidden": {
        closeAway(e.t);
        const l: LogLine = { t: e.t, kind: "away", mode: "hidden", text: "화면 숨김(다른 탭으로 바꾸거나 창 최소화)" };
        out.push(l);
        open.hidden = l;
        break;
      }
      case "presence.blur": {
        closeAway(e.t);
        const l: LogLine = { t: e.t, kind: "away", mode: "blur", text: "다른 창으로 이동(다른 화면을 위에 띄움)" };
        out.push(l);
        open.blur = l;
        break;
      }
      case "presence.idle": {
        closeAway(e.t);
        const from = e.since ?? e.t - IDLE_MS;
        const l: LogLine = { t: from, kind: "away", mode: "idle", text: "입력 없음(마우스·키보드)" };
        out.push(l);
        open.idle = l;
        break;
      }
      case "presence.visible":
      case "presence.focus":
      case "presence.active":
        closeAway(e.t);
        break;
    }
  }
  (Object.keys(open) as Mode[]).forEach((m) => (open[m]!.text += " · 지금까지"));
  return out.sort((a, b) => a.t - b.t);
}
