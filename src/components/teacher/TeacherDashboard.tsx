"use client";

import { AlertTriangle, ExternalLink, History, Monitor, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { buildTimeline, fmtClock, fmtDur, logLines, MODE_LABEL, type ActEvent, type Mode, type Timeline } from "@/lib/activity-model";
import { api } from "@/lib/client/api";
import { STAGE_COLORS } from "@/lib/colors";
import { STAGES } from "@/lib/stages";
import { Badge, Button, Empty, Modal, Notice, Section, Sections, Spinner, clsx } from "../ui";
import { GroupProgress, ProgressSummary, useIndividualView } from "./ClassroomPages";
import { LiveWork, type StudentMeta } from "./LiveWork";
import { PageHeader } from "./TeacherShell";

/* ───────────── 데이터 ───────────── */

type ActivityStudent = {
  id: string;
  name: string;
  groupId: string | null;
  lastSeenAt: number;
  events: ActEvent[];
  actions: { count: number; last: { t: number; type: string; stage: string | null } | null; byStage: Record<string, number>; minutes: [number, number][] };
};
type Activity = { now: number; date: string; today: string; days: string[]; groups: { id: string; name: string }[]; students: ActivityStudent[] };
type GroupProgress = { id: string; materials: number; runs: number; outlineSections: number; draftChars: number; namedClusters: number; clusters: number };

type Flag = { text: string; tone: "warn" | "bad" };
type Row = ActivityStudent & { tl: Timeline; group: string; flags: Flag[]; lastAction: number | null };

const REFRESH_MS = 10_000;

const stageLabel = (k: string | null) => STAGES.find((s) => s.key === k)?.label ?? "단계 모름";
const stageShort = (k: string | null) => STAGES.find((s) => s.key === k)?.short ?? "—";

/** 사건 이름 → 사람이 읽는 말 (마지막 활동 칸) */
const ACTION_LABEL: [RegExp, string][] = [
  [/^material\.(create|extract)/, "자료 등록"],
  [/^material\./, "자료 보기·고치기"],
  [/^analysis\.(run|preview)/, "분석 실행"],
  [/^analysis\./, "분석 창 사용"],
  [/^decision\./, "자료 선정·보류·제외"],
  [/^cluster\./, "묶음 정리"],
  [/^outline\./, "개요 짜기"],
  [/^(draft|write)\./, "글쓰기"],
  [/^comment\./, "댓글"],
  [/^reflection\./, "성찰 쓰기"],
  [/^plan\./, "계획 쓰기"],
  [/^generate\./, "자료 생성"],
  [/^group\./, "모둠 고르기"],
];
const actionLabel = (type: string) => ACTION_LABEL.find(([re]) => re.test(type))?.[1] ?? "활동";

const MODE_COLOR: Record<Mode | "offline", string> = {
  active: "var(--ok)",
  idle: "var(--warn)",
  blur: "var(--accent)",
  hidden: "var(--bad)",
  offline: "var(--ink-3)",
};

/* ───────────── 막힘·비활성 판단 ───────────── */

const MIN = 60_000;

function flagsOf(s: ActivityStudent, tl: Timeline, now: number, g: GroupProgress | undefined): Flag[] {
  const c = tl.current;
  if (!c.online) return [];
  const out: Flag[] = [];
  const modeFor = c.modeSince ? now - c.modeSince : 0;
  if (c.mode === "hidden" && modeFor >= 2 * MIN) out.push({ text: `화면 숨김 ${fmtDur(modeFor)}`, tone: modeFor >= 5 * MIN ? "bad" : "warn" });
  if (c.mode === "blur" && modeFor >= 2 * MIN) out.push({ text: `다른 창 ${fmtDur(modeFor)}`, tone: modeFor >= 5 * MIN ? "bad" : "warn" });
  // 입력 없음은 마지막 입력 때부터 센다(감지는 2분 뒤)
  if (c.mode === "idle") out.push({ text: `입력 없음 ${fmtDur(modeFor)}`, tone: modeFor >= 5 * MIN ? "bad" : "warn" });

  // 화면은 보고 있는데 기록할 만한 활동이 한동안 없음
  const since = Math.max(s.actions.last?.t ?? 0, tl.sessions.at(-1)?.from ?? 0);
  if ((c.mode === "active" || c.mode === "idle") && since && now - since >= 5 * MIN) out.push({ text: `활동 없음 ${fmtDur(now - since)}`, tone: now - since >= 10 * MIN ? "bad" : "warn" });

  // 한 단계에 오래 머물며 진행이 적음
  const inStage = c.stageSince ? now - c.stageSince : 0;
  if (!c.peer && c.stageSince && inStage >= 15 * MIN) {
    const from = Math.floor(c.stageSince / MIN) * MIN;
    const acts = s.actions.minutes.filter(([m]) => m >= from).reduce((a, [, n]) => a + n, 0);
    if (acts < 3) out.push({ text: `${stageShort(c.stage)} 단계 ${fmtDur(inStage)}째 진행 적음`, tone: "warn" });
  }

  // 단계별 모둠 진행 (모둠 산출물이 비어 있는데 그 단계에 오래 있음)
  if (g && !c.peer && inStage >= 5 * MIN) {
    if (c.stage === "collect" && g.materials < 3 && inStage >= 10 * MIN) out.push({ text: `모둠 자료 ${g.materials}개`, tone: "warn" });
    if (c.stage === "analyze" && g.runs === 0) out.push({ text: "아직 분석 실행 안 함", tone: "warn" });
    if (c.stage === "analyze" && g.runs > 0 && g.clusters > 0 && g.namedClusters === 0 && inStage >= 15 * MIN) out.push({ text: "묶음 이름 아직 없음", tone: "warn" });
    if (c.stage === "organize" && g.outlineSections === 0) out.push({ text: "개요 아직 없음", tone: "warn" });
    if (c.stage === "write" && g.draftChars === 0) out.push({ text: "아직 쓴 글 없음", tone: "warn" });
  }
  return out;
}

/* ───────────── 화면 ───────────── */

export function TeacherDashboard({ classroomId }: { classroomId: string }) {
  const individualView = useIndividualView();
  const [name, setName] = useState("");
  const [date, setDate] = useState<string | null>(null);
  const [data, setData] = useState<Activity | null>(null);
  const [progress, setProgress] = useState<GroupProgress[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [auto, setAuto] = useState(true);
  const [now, setNow] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [a, p] = await Promise.all([
        api<Activity>(`/api/teacher/classrooms/${classroomId}/activity${date ? `?date=${date}` : ""}`),
        api<{ groups: GroupProgress[] }>(`/api/teacher/classrooms/${classroomId}/progress`).catch(() => ({ groups: [] })),
      ]);
      setData(a);
      setProgress(p.groups);
      setNow(Date.now());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [classroomId, date]);

  useEffect(() => {
    api<{ classroom: { name: string } }>(`/api/teacher/classrooms/${classroomId}`)
      .then((r) => setName(r.classroom.name))
      .catch(() => {});
  }, [classroomId]);

  const live = !!data && data.date === data.today;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 외부 API에서 불러오기
    load();
  }, [load]);
  useEffect(() => {
    if (!auto || (data && !live)) return;
    const t = setInterval(() => document.visibilityState === "visible" && load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [auto, live, data, load]);

  if (!data) {
    return (
      <main className="flex min-h-dvh items-center justify-center gap-2 text-sm text-ink-3">
        {error ? <Notice tone="bad">{error}</Notice> : (<><Spinner /> 불러오는 중…</>)}
      </main>
    );
  }

  const dayStart = Date.parse(`${data.date}T00:00:00+09:00`);
  const dayEnd = dayStart + 86_400_000;
  const groupName = new Map(data.groups.map((g) => [g.id, g.name]));
  const prog = new Map(progress.map((g) => [g.id, g]));
  const rows: Row[] = data.students.map((s) => {
    const tl = buildTimeline(s.events, { now, lastSeenAt: s.lastSeenAt, live, dayEnd });
    return {
      ...s,
      tl,
      group: s.groupId ? (groupName.get(s.groupId) ?? "모둠 없음") : "모둠 없음",
      flags: live ? flagsOf(s, tl, now, s.groupId ? prog.get(s.groupId) : undefined) : [],
      lastAction: s.actions.last?.t ?? null,
    };
  });
  const online = rows.filter((r) => r.tl.current.online);
  const count = (m: Mode) => online.filter((r) => r.tl.current.mode === m).length;
  const needHelp = rows.filter((r) => r.flags.length).sort((a, b) => b.flags.filter((f) => f.tone === "bad").length - a.flags.filter((f) => f.tone === "bad").length || b.flags.length - a.flags.length);
  const seenToday = rows.filter((r) => r.tl.firstIn);
  const open = rows.find((r) => r.id === openId) ?? null;
  const viewHref = (r: Row) => (r.groupId ? `/teacher/c/${classroomId}/g/${r.groupId}${r.tl.current.stage ? `?stage=${r.tl.current.stage}` : ""}` : null);
  const meta: Record<string, StudentMeta> = Object.fromEntries(
    rows.map((r) => {
      const c = r.tl.current;
      const t = r.tl.totals;
      const last = r.actions.last;
      return [
        r.id,
        {
          status: (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <StatusDot mode={c.mode} />
              {MODE_LABEL[c.mode]}
              {c.modeSince ? <span className="tabular-nums text-ink-3">{fmtDur(now - c.modeSince)}</span> : null}
            </span>
          ),
          statusTitle: [
            !c.online && r.tl.firstIn ? `마지막 접속 ${fmtClock(r.lastSeenAt)}` : "",
            c.online && c.stageSince ? `${c.peer ? "둘러보기" : stageLabel(c.stage)} ${fmtDur(now - c.stageSince)}째` : "",
            r.tl.firstIn ? `첫 접속 ${fmtClock(r.tl.firstIn)}` : "오늘 접속 안 함",
            last ? `마지막 활동 ${actionLabel(last.type)} ${fmtDur(now - last.t)} 전` : "",
          ]
            .filter(Boolean)
            .join("\n"),
          time: t.online ? fmtDur(t.online) : <span className="text-ink-3">—</span>,
          inactive: t.online ? (
            <span className="inline-flex items-center gap-1" title="화면 숨김 · 다른 창 · 입력 없음">
              <Mini v={t.hidden} color={MODE_COLOR.hidden} />
              <Mini v={t.blur} color={MODE_COLOR.blur} />
              <Mini v={t.idle} color={MODE_COLOR.idle} />
            </span>
          ) : (
            <span className="text-ink-3">—</span>
          ),
          flags: r.flags.length ? (
            <span className="flex gap-1 overflow-hidden" title={r.flags.map((f) => f.text).join("\n")}>
              {r.flags.map((f) => (
                <Badge key={f.text} tone={f.tone} className="shrink-0 whitespace-nowrap px-1.5 py-0 text-[11px]">
                  {f.text}
                </Badge>
              ))}
            </span>
          ) : null,
          onOpen: () => setOpenId(r.id),
        },
      ];
    }),
  );

  return (
    <main className="mx-auto max-w-[1800px] px-4 py-7 sm:px-8 lg:py-9">
      <PageHeader
        eyebrow={name}
        title="대시보드"
        actions={
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-3">
          <label className="flex items-center gap-1.5">
            <span>날짜</span>
            <select value={data.date} onChange={(e) => setDate(e.target.value)} className="rounded-lg bg-surface-2 px-2 py-1 text-ink shadow-[0_0_0_1px_var(--line)]" aria-label="날짜">
              {data.days.map((d) => (
                <option key={d} value={d}>
                  {d === data.today ? `오늘 (${d})` : d}
                </option>
              ))}
            </select>
          </label>
          {live ? (
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="accent-[var(--accent)]" />
              10초마다 새로 고침
            </label>
          ) : null}
          <span className="tabular-nums">{now ? `${fmtClock(now, true)} 기준` : ""}</span>
          <Button size="sm" variant="ghost" onClick={load} loading={loading} aria-label="새로 고침">
            <RefreshCw size={14} />
          </Button>
        </div>
        }
      />
      {error ? <Notice tone="bad" className="mb-4">{error}</Notice> : null}

      {/* 요약 */}
      <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {live ? (
          <>
            <Tile label="접속 중" value={online.length} sub={`전체 ${rows.length}명`} color={MODE_COLOR.active} />
            <Tile label="활동 중" value={count("active")} color={MODE_COLOR.active} />
            <Tile label="입력 없음" value={count("idle")} sub="2분 넘게" color={MODE_COLOR.idle} />
            <Tile label="다른 창" value={count("blur")} sub="다른 화면을 위에 띄움" color={MODE_COLOR.blur} />
            <Tile label="화면 숨김" value={count("hidden")} sub="탭 전환·최소화" color={MODE_COLOR.hidden} />
            <Tile label="도움 필요" value={needHelp.length} sub="아래 목록 참조" color="var(--warn)" />
          </>
        ) : (
          <>
            <Tile label="접속한 학생" value={seenToday.length} sub={`전체 ${rows.length}명`} color={MODE_COLOR.active} />
            <Tile label="평균 접속 시간" value={seenToday.length ? fmtDur(avg(seenToday.map((r) => r.tl.totals.online))) : "—"} />
            <Tile label="평균 화면 숨김" value={seenToday.length ? fmtDur(avg(seenToday.map((r) => r.tl.totals.hidden))) : "—"} color={MODE_COLOR.hidden} />
            <Tile label="평균 다른 창" value={seenToday.length ? fmtDur(avg(seenToday.map((r) => r.tl.totals.blur))) : "—"} color={MODE_COLOR.blur} />
            <Tile label="평균 입력 없음" value={seenToday.length ? fmtDur(avg(seenToday.map((r) => r.tl.totals.idle))) : "—"} color={MODE_COLOR.idle} />
            <Tile label="활동 기록" value={rows.reduce((a, r) => a + r.actions.count, 0)} sub="건" />
          </>
        )}
      </div>

      <Sections>
        {live ? (
          <Section title="현재 단계">
            <StageBoard rows={online} groups={data.groups} onOpen={setOpenId} now={now} />
          </Section>
        ) : null}

        {live && needHelp.length ? (
          <Section title="도움 필요 학생" wideDesc desc="오래 화면을 벗어나 있거나, 입력·활동이 없거나, 단계에 오래 머무는데 모둠 산출물이 비어 있는 학생입니다.">
            <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {needHelp.map((r) => (
                <li key={r.id} className="flex items-start gap-3 rounded-xl bg-surface-2 px-3.5 py-3 shadow-[0_0_0_1px_var(--line)]">
                  <AlertTriangle size={16} className={clsx("mt-0.5 shrink-0", r.flags.some((f) => f.tone === "bad") ? "text-bad" : "text-warn")} />
                  <div className="min-w-0 flex-1">
                    <button className="font-semibold hover:text-accent" onClick={() => setOpenId(r.id)}>
                      {r.name}
                    </button>{" "}
                    <span className="text-[13px] text-ink-3">
                      {r.group} · {r.tl.current.peer ? "다른 모둠 둘러보기" : stageLabel(r.tl.current.stage)}
                    </span>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {r.flags.map((f) => (
                        <Badge key={f.text} tone={f.tone}>
                          {f.text}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <ViewLink href={viewHref(r)} />
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

        {live ? (
          // 오늘: 접속·활동과 단계별 작업 내용·진행 현황을 한 표에
          <Section title="학생별 현황" wideDesc desc="상태는 학생 화면에서 30초마다 확인합니다. 2분 넘게 소식이 없으면 '접속 안 함'으로 바뀝니다." actions={<ProgressSummary />}>
            <LiveWork meta={meta} />
          </Section>
        ) : (
          <Section title="학생별 현황" desc={`${data.date}의 기록이에요.`}>
            <StudentTable rows={rows} groups={data.groups} live={live} now={now} onOpen={setOpenId} viewHref={viewHref} />
          </Section>
        )}

        <Section title="활동 타임라인">
          <Swimlane rows={rows} groups={data.groups} now={live ? now : null} onOpen={setOpenId} />
        </Section>
        {live ? null : (
          <Section title={individualView ? "개별 현황" : "모둠 현황"} desc="모둠(학생)별 활동 수행 과정을 확인할 수 있습니다.">
            <GroupProgress />
          </Section>
        )}
      </Sections>

      <Modal open={!!open} onClose={() => setOpenId(null)} title={open ? `${open.name} · ${open.group}` : ""} wide>
        {open ? <Detail row={open} live={live} now={now} groups={groupName} viewHref={viewHref(open)} classroomId={classroomId} date={data.date} /> : null}
      </Modal>
    </main>
  );
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

function Tile({ label, value, sub, color }: { label: string; value: number | string; sub?: string; color?: string }) {
  return (
    <div className="card px-4 py-3.5">
      <p className="flex items-center gap-1.5 text-[13px] text-ink-3">
        {color ? <span className="h-2 w-2 rounded-full" style={{ background: color }} /> : null}
        {label}
      </p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
      {sub ? <p className="text-[12px] text-ink-3">{sub}</p> : null}
    </div>
  );
}

function StatusDot({ mode }: { mode: Mode | "offline" }) {
  return (
    <span
      className={clsx("inline-block h-2.5 w-2.5 shrink-0 rounded-full", mode === "active" && "animate-pulse")}
      style={mode === "offline" ? { boxShadow: `inset 0 0 0 1.5px ${MODE_COLOR.offline}` } : { background: MODE_COLOR[mode] }}
      aria-hidden
    />
  );
}

function ViewLink({ href, label = "화면 보기" }: { href: string | null; label?: string }) {
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="pressable inline-flex shrink-0 items-center gap-1 rounded-full bg-paper-2 px-2.5 py-1 text-[12.5px] font-medium text-ink-2 hover:bg-paper-3 hover:text-ink" title="학생이 있는 단계로 모둠 화면을 새 탭에서 열어요(실시간, 읽기 전용)">
      <Monitor size={13} /> {label}
    </a>
  );
}

/* 지금 단계별 학생 */
function StageBoard({ rows, groups, onOpen, now }: { rows: Row[]; groups: { id: string; name: string }[]; onOpen: (id: string) => void; now: number }) {
  if (!rows.length) return <Empty title="지금 접속한 학생이 없습니다">학생이 작업 화면을 열면 여기에 나타납니다.</Empty>;
  const cols = [...STAGES.map((s) => ({ key: s.key as string, label: s.label })), { key: "peer", label: "다른 모둠 둘러보기" }];
  const groupOrder = new Map(groups.map((g, i) => [g.id, i]));
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
      {cols.map((c) => {
        const here = rows
          .filter((r) => (c.key === "peer" ? !!r.tl.current.peer : !r.tl.current.peer && r.tl.current.stage === c.key))
          .sort((a, b) => (groupOrder.get(a.groupId ?? "") ?? 99) - (groupOrder.get(b.groupId ?? "") ?? 99) || a.name.localeCompare(b.name));
        return (
          <div key={c.key} className="rounded-xl bg-surface-2 p-2.5 shadow-[0_0_0_1px_var(--line)]">
            <p className="mb-2 flex items-center gap-1.5 whitespace-nowrap px-0.5 text-[13px] font-semibold">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: STAGE_COLORS[c.key] }} />
              {c.label}
              <span className="ml-auto tabular-nums text-ink-3">{here.length}</span>
            </p>
            <ul className="space-y-1">
              {here.map((r) => (
                <li key={r.id}>
                  <button onClick={() => onOpen(r.id)} className="pressable flex w-full items-center gap-2 rounded-lg bg-surface px-2 py-1.5 text-left text-[13px] hover:bg-paper-2" title={`${MODE_LABEL[r.tl.current.mode]} · 이 단계 ${r.tl.current.stageSince ? fmtDur(now - r.tl.current.stageSince) : ""}`}>
                    <StatusDot mode={r.tl.current.mode} />
                    <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
                    {r.flags.length ? <AlertTriangle size={13} className="shrink-0 text-warn" /> : null}
                    <span className="shrink-0 text-[11.5px] text-ink-3">{r.group}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/* 학생별 표 */
function StudentTable({ rows, groups, live, now, onOpen, viewHref }: { rows: Row[]; groups: { id: string; name: string }[]; live: boolean; now: number; onOpen: (id: string) => void; viewHref: (r: Row) => string | null }) {
  const sections = [...groups.map((g) => ({ id: g.id as string | null, name: g.name })), { id: null, name: "모둠 없음" }]
    .map((g) => ({ ...g, rows: rows.filter((r) => r.groupId === g.id) }))
    .filter((g) => g.rows.length);
  if (!rows.length) return <Empty title="등록된 학생이 없어요" />;
  return (
    <div className="overflow-x-auto rounded-xl shadow-[0_0_0_1px_var(--line)]">
      <table className="w-full min-w-[980px] text-[13px]">
        <thead className="bg-surface-2 text-left text-ink-3">
          <tr className="whitespace-nowrap">
            <th className="px-3 py-2 font-medium">이름</th>
            <th className="px-3 py-2 font-medium">상태</th>
            <th className="px-3 py-2 font-medium">{live ? "지금 단계" : "마지막 단계"}</th>
            <th className="px-3 py-2 font-medium">마지막 활동</th>
            <th className="px-3 py-2 font-medium">첫 접속</th>
            <th className="px-3 py-2 font-medium">접속 시간</th>
            <th className="px-3 py-2 font-medium" title="화면 숨김 / 다른 창 / 입력 없음">
              비활성 (숨김·다른 창·입력 없음)
            </th>
            <th className="px-3 py-2 font-medium">주의</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        {sections.map((g) => (
          <tbody key={g.id ?? "none"}>
            <tr>
              <th colSpan={9} className="border-t border-line bg-paper-2/60 px-3 py-1.5 text-left text-[12.5px] font-semibold text-ink-2">
                {g.name} <span className="font-normal text-ink-3">{g.rows.filter((r) => r.tl.current.online).length}/{g.rows.length}명 접속</span>
              </th>
            </tr>
            {g.rows.map((r) => {
              const c = r.tl.current;
              const lastSeg = r.tl.segments.at(-1);
              const t = r.tl.totals;
              return (
                <tr key={r.id} className="whitespace-nowrap border-t border-line">
                  <td className="px-3 py-2">
                    <button className="font-medium hover:text-accent" onClick={() => onOpen(r.id)}>
                      {r.name}
                    </button>
                  </td>
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-1.5">
                      <StatusDot mode={c.mode} />
                      {live ? MODE_LABEL[c.mode] : r.tl.firstIn ? "접속함" : "접속 안 함"}
                      {live && c.modeSince ? <span className="tabular-nums text-ink-3">{fmtDur(now - c.modeSince)}</span> : null}
                      {live && !c.online && r.tl.firstIn ? <span className="text-ink-3">(마지막 {fmtClock(r.lastSeenAt)})</span> : null}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    {live && c.online ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: STAGE_COLORS[c.peer ? "peer" : (c.stage ?? "none")] }} />
                        {c.peer ? "둘러보기" : stageLabel(c.stage)}
                        {c.stageSince ? <span className="tabular-nums text-ink-3">{fmtDur(now - c.stageSince)}째</span> : null}
                      </span>
                    ) : lastSeg ? (
                      <span className="text-ink-2">{lastSeg.peer ? "둘러보기" : stageLabel(lastSeg.stage)}</span>
                    ) : (
                      <span className="text-ink-3">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {r.actions.last ? (
                      <span title={r.actions.last.type}>
                        {actionLabel(r.actions.last.type)} <span className="tabular-nums text-ink-3">{live ? `${fmtDur(now - r.actions.last.t)} 전` : fmtClock(r.actions.last.t)}</span>
                      </span>
                    ) : (
                      <span className="text-ink-3">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{r.tl.firstIn ? fmtClock(r.tl.firstIn) : <span className="text-ink-3">—</span>}</td>
                  <td className="px-3 py-2 tabular-nums">{t.online ? fmtDur(t.online) : <span className="text-ink-3">—</span>}</td>
                  <td className="px-3 py-2 tabular-nums">
                    {t.online ? (
                      <span className="inline-flex items-center gap-2">
                        <Mini v={t.hidden} color={MODE_COLOR.hidden} />
                        <Mini v={t.blur} color={MODE_COLOR.blur} />
                        <Mini v={t.idle} color={MODE_COLOR.idle} />
                      </span>
                    ) : (
                      <span className="text-ink-3">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex max-w-[16rem] flex-wrap gap-1">
                      {r.flags.map((f) => (
                        <Badge key={f.text} tone={f.tone}>
                          {f.text}
                        </Badge>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <span className="inline-flex gap-1.5">
                      <button onClick={() => onOpen(r.id)} className="pressable inline-flex items-center gap-1 rounded-full bg-paper-2 px-2.5 py-1 text-[12.5px] font-medium text-ink-2 hover:bg-paper-3 hover:text-ink">
                        <History size={13} /> 기록
                      </button>
                      <ViewLink href={viewHref(r)} />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function Mini({ v, color }: { v: number; color: string }) {
  return (
    <span className={clsx("inline-flex items-center gap-1", !v && "text-ink-3")}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
      {v ? fmtDur(v) : "0"}
    </span>
  );
}

/* 활동 타임라인 */

function segStyle(s: { stage: string | null; peer?: string; mode: Mode }): React.CSSProperties {
  const color = STAGE_COLORS[s.peer ? "peer" : (s.stage ?? "none")] ?? STAGE_COLORS.none;
  if (s.mode === "hidden") return { background: `repeating-linear-gradient(135deg, ${color} 0 2px, transparent 2px 5px)`, opacity: 0.75 };
  if (s.mode === "blur") return { background: color, opacity: 0.32 };
  if (s.mode === "idle") return { background: `radial-gradient(${color} 1px, transparent 1.3px) 0 0 / 4px 4px`, boxShadow: `inset 0 0 0 1px ${color}55` };
  return { background: color };
}

function axis(t0: number, t1: number) {
  const span = t1 - t0;
  const step = [5, 10, 15, 30, 60, 120, 180].map((m) => m * MIN).find((s) => span / s <= 12) ?? 360 * MIN;
  const ticks: number[] = [];
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) ticks.push(t);
  return ticks;
}

function Swimlane({ rows, groups, now, onOpen }: { rows: Row[]; groups: { id: string; name: string }[]; now: number | null; onOpen: (id: string) => void }) {
  const seen = rows.filter((r) => r.tl.segments.length);
  if (!seen.length) return <Empty title="해당 날짜의 접속 기록이 존재하지 않습니다" />;
  const t0raw = Math.min(...seen.map((r) => r.tl.segments[0].from));
  const t1raw = now ?? Math.max(...seen.map((r) => r.tl.segments.at(-1)!.to));
  const t0 = Math.floor(t0raw / (5 * MIN)) * 5 * MIN;
  const t1 = Math.max(t0 + 20 * MIN, Math.ceil((t1raw + MIN) / (5 * MIN)) * 5 * MIN);
  const x = (t: number) => `${(((t - t0) / (t1 - t0)) * 100).toFixed(3)}%`;
  const w = (a: number, b: number) => `${Math.max(0.15, ((b - a) / (t1 - t0)) * 100).toFixed(3)}%`;
  const ticks = axis(t0, t1);
  const order = new Map(groups.map((g, i) => [g.id, i]));
  const sorted = [...seen].sort((a, b) => (order.get(a.groupId ?? "") ?? 99) - (order.get(b.groupId ?? "") ?? 99) || a.name.localeCompare(b.name));

  return (
    <div className="rounded-xl bg-surface p-3 shadow-[0_0_0_1px_var(--line)]">
      <Legend />
      <div className="mt-3 grid grid-cols-[8.5rem_1fr] gap-x-3">
        <div />
        <div className="relative h-5 text-[11px] tabular-nums text-ink-3">
          {ticks.map((t) => (
            <span key={t} className={clsx("absolute whitespace-nowrap", t === t0 ? "" : t >= t1 - (t1 - t0) * 0.03 ? "-translate-x-full" : "-translate-x-1/2")} style={{ left: x(t) }}>
              {fmtClock(t)}
            </span>
          ))}
        </div>
        {sorted.map((r, i) => (
          <div key={r.id} className="contents">
            <button onClick={() => onOpen(r.id)} className={clsx("flex h-7 min-w-0 items-center gap-1.5 text-left text-[12.5px] hover:text-accent", i && sorted[i - 1].groupId !== r.groupId && "mt-2")}>
              <span className="truncate font-medium">{r.name}</span>
              <span className="shrink-0 text-[11px] text-ink-3">{r.group}</span>
            </button>
            <div className={clsx("relative h-7", i && sorted[i - 1].groupId !== r.groupId && "mt-2")}>
              {ticks.map((t) => (
                <span key={t} className="absolute inset-y-0 w-px bg-line" style={{ left: x(t) }} />
              ))}
              <span className="absolute inset-x-0 top-1/2 h-px bg-line" />
              {r.tl.segments.map((s, j) => (
                <span
                  key={j}
                  className="absolute top-1 bottom-1 rounded-[3px]"
                  style={{ left: x(s.from), width: w(s.from, s.to), ...segStyle(s) }}
                  title={`${fmtClock(s.from)}–${fmtClock(s.to)} · ${s.peer ? "다른 모둠 둘러보기" : stageLabel(s.stage)} · ${MODE_LABEL[s.mode]} (${fmtDur(s.to - s.from)})`}
                />
              ))}
              {r.actions.minutes
                .filter(([m]) => m >= t0 && m <= t1)
                .map(([m, n]) => (
                  <span key={m} className="absolute bottom-0 w-[2px] rounded-full bg-ink/60" style={{ left: x(m + 30_000), height: Math.min(6, 2 + n) }} title={`${fmtClock(m)} 활동 ${n}건`} />
                ))}
              {now ? <span className="absolute inset-y-0 w-px bg-accent" style={{ left: x(now) }} /> : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-ink-2">
      {[...STAGES.map((s) => ({ key: s.key as string, label: s.short })), { key: "peer", label: "둘러보기" }].map((s) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-4 rounded-[3px]" style={{ background: STAGE_COLORS[s.key] }} />
          {s.label}
        </span>
      ))}
      <span className="mx-1 h-3 w-px bg-line" />
      {(["hidden", "blur", "idle"] as Mode[]).map((m) => (
        <span key={m} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-4 rounded-[3px]" style={segStyle({ stage: "plan", mode: m })} />
          {MODE_LABEL[m]}
        </span>
      ))}
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2 w-[2px] rounded-full bg-ink/60" /> 활동 기록
      </span>
    </div>
  );
}

/* 학생 한 명 자세히 */
function Detail({ row, live, now, groups, viewHref, classroomId, date }: { row: Row; live: boolean; now: number; groups: Map<string, string>; viewHref: string | null; classroomId: string; date: string }) {
  const t = row.tl.totals;
  const lines = logLines(row.events, stageLabel, (id) => groups.get(id) ?? "다른 모둠");
  const stageKeys = [...STAGES.map((s) => s.key as string), "peer"].filter((k) => t.byStage[k]);
  const c = row.tl.current;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusDot mode={c.mode} />
        <span className="font-medium">{live ? MODE_LABEL[c.mode] : row.tl.firstIn ? "접속함" : "접속 안 함"}</span>
        {live && c.online ? <span className="text-ink-3">· {c.peer ? "다른 모둠 둘러보기" : stageLabel(c.stage)}{c.stageSince ? ` ${fmtDur(now - c.stageSince)}째` : ""}</span> : null}
        <span className="ml-auto" />
        <ViewLink href={viewHref} label="모둠 화면 보기" />
      </div>
      {row.flags.length ? (
        <div className="flex flex-wrap gap-1">
          {row.flags.map((f) => (
            <Badge key={f.text} tone={f.tone}>
              {f.text}
            </Badge>
          ))}
        </div>
      ) : null}

      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
        {[
          ["첫 접속", row.tl.firstIn ? fmtClock(row.tl.firstIn) : "—"],
          ["접속 시간", t.online ? fmtDur(t.online) : "—"],
          ["화면 숨김", fmtDur(t.hidden)],
          ["다른 창", fmtDur(t.blur)],
          ["입력 없음", fmtDur(t.idle)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-surface-2 px-3 py-2">
            <dt className="text-[12px] text-ink-3">{k}</dt>
            <dd className="font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      {t.online ? (
        <div>
          <p className="mb-1.5 text-[13px] font-semibold">단계별 머문 시간</p>
          <div className="flex h-3 overflow-hidden rounded-full bg-paper-2">
            {stageKeys.map((k) => (
              <span key={k} style={{ width: `${(t.byStage[k] / t.online) * 100}%`, background: STAGE_COLORS[k] }} title={`${k === "peer" ? "둘러보기" : stageLabel(k)} ${fmtDur(t.byStage[k])}`} />
            ))}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink-2">
            {stageKeys.map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm" style={{ background: STAGE_COLORS[k] }} />
                {k === "peer" ? "둘러보기" : stageLabel(k)} <span className="tabular-nums text-ink-3">{fmtDur(t.byStage[k])}</span>
                {row.actions.byStage[k] ? <span className="text-ink-3">· 활동 {row.actions.byStage[k]}건</span> : null}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      <div>
        <p className="mb-1.5 text-[13px] font-semibold">시간순 기록</p>
        {lines.length ? (
          <ol className="max-h-[42vh] space-y-0.5 overflow-y-auto pr-1 text-[13px]">
            {lines.map((l, i) => (
              <li key={i} className="flex gap-3 rounded-lg px-2 py-1 odd:bg-surface-2">
                <span className="w-[8.5rem] shrink-0 tabular-nums text-ink-3">
                  {fmtClock(l.t, true)}
                  {l.to ? `–${fmtClock(l.to, true)}` : ""}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  {l.mode ? <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: MODE_COLOR[l.mode] }} /> : l.kind === "stage" ? <ExternalLink size={12} className="shrink-0 text-ink-3" /> : null}
                  <span className={clsx(l.kind === "in" && "font-medium text-ok", (l.kind === "out" || l.kind === "gap") && "text-ink-3", l.kind === "stage" && "font-medium")}>{l.text}</span>
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-ink-3">이 날 기록이 없어요.</p>
        )}
      </div>

      <EventList classroomId={classroomId} studentId={row.id} name={row.name} date={date} />
    </div>
  );
}

/* 학생 한 명의 그날 사건 전부(칸별 입력 포함) — 시각·단계·칸·글자·행동, CSV 내려받기 */
type RawEvent = { t: number; type: string; stage: string | null; payload: Record<string, unknown> | null };
function eventCells(e: RawEvent) {
  const p = e.payload ?? {};
  const str = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");
  if (e.type === "field.input") {
    const parts = [`${str(p.before)}→${str(p.after)}자`];
    if (p.typed) parts.push(`+${str(p.typed)} 입력`);
    if (p.deleted) parts.push(`-${str(p.deleted)} 지움`);
    if (p.pasted) parts.push(`+${str(p.pasted)} 붙여넣기`);
    return { field: str(p.label) || str(p.tid) || str(p.name) || str(p.field), chars: parts.join(" "), action: "입력" };
  }
  const field = str(p.field) || str(p.questionId) || str(p.sectionId) || str(p.materialId) || "";
  const chars = p.chars != null ? `${str(p.chars)}자` : "";
  return { field, chars, action: `${actionLabel(e.type)} (${e.type})` };
}
function EventList({ classroomId, studentId, name, date }: { classroomId: string; studentId: string; name: string; date: string }) {
  const [events, setEvents] = useState<RawEvent[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    setEvents(null);
    setErr("");
    api<{ events: RawEvent[] }>(`/api/teacher/classrooms/${classroomId}/events?studentId=${studentId}&date=${date}`)
      .then((r) => setEvents(r.events))
      .catch((e) => setErr(e instanceof Error ? e.message : "불러오지 못했어요"));
  }, [classroomId, studentId, date]);
  const rows = (events ?? []).map((e) => ({ time: fmtClock(e.t, true), stage: e.stage ? stageLabel(e.stage) : "", ...eventCells(e) }));
  const csv = () => {
    const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const text = "\uFEFF" + [["시각(KST)", "단계", "칸", "글자", "행동"], ...rows.map((r) => [r.time, r.stage, r.field, r.chars, r.action])].map((l) => l.map(q).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    a.download = `활동기록_${name}_${date}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div data-testid="event-list">
      <div className="mb-1.5 flex items-center gap-2">
        <p className="text-[13px] font-semibold">활동 기록 전체 <span className="font-normal text-ink-3">{events ? `${rows.length}건` : ""}</span></p>
        <span className="ml-auto" />
        <Button size="sm" variant="ghost" onClick={csv} disabled={!rows.length}>CSV 내려받기</Button>
      </div>
      {err ? <p className="text-sm text-bad">{err}</p> : !events ? <Spinner /> : rows.length ? (
        <div className="max-h-[42vh] overflow-auto">
          <table className="w-full text-[12.5px]">
            <thead className="sticky top-0 bg-surface text-left text-ink-3">
              <tr><th className="px-2 py-1">시각</th><th className="px-2 py-1">단계</th><th className="px-2 py-1">칸</th><th className="px-2 py-1">글자</th><th className="px-2 py-1">행동</th></tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="odd:bg-surface-2">
                  <td className="px-2 py-1 tabular-nums text-ink-3">{r.time}</td>
                  <td className="px-2 py-1">{r.stage}</td>
                  <td className="max-w-[12rem] truncate px-2 py-1" title={r.field}>{r.field}</td>
                  <td className="px-2 py-1 tabular-nums">{r.chars}</td>
                  <td className="px-2 py-1">{r.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-ink-3">이 날 기록이 없어요.</p>
      )}
    </div>
  );
}
