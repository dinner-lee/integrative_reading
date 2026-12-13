"use client";

import { Check, Copy, Download, ExternalLink, Pencil, Plus, RefreshCw, Trash2, UserMinus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { api } from "@/lib/client/api";
import { ACTIVITY_MODE_LABEL, FEATURE_LIST, METHODS, MODE_PROCESSES, STAGES, WRITING_MODES, type ActivityMode, type WritingMode } from "@/lib/stages";
import { useDialog } from "../dialogs";
import { Badge, Button, Card, Notice, STAGE_ICONS, Section, Sections, Segmented, clsx } from "../ui";
import { MaterialsImport, StudentsImport } from "./BulkImport";
import { useClassroom, type Group, type Student } from "./ClassroomContext";
import { PageHeader } from "./TeacherShell";

/** 고른 수업의 세 설정 화면: 기본 설정, 학급 설정, 활동 설정 (그리고 대시보드 아래의 모둠 현황) */

const EXPORTS = [
  { type: "events", label: "활동 로그", ext: "CSV" },
  { type: "materials", label: "수집 자료", ext: "CSV" },
  { type: "runs", label: "분석 기록", ext: "JSON" },
  { type: "boards", label: "모둠 보드", ext: "JSON" },
  { type: "drafts", label: "초고", ext: "CSV" },
  { type: "reflections", label: "성찰", ext: "CSV" },
  { type: "surveys", label: "설문 결과", ext: "CSV" },
];

function ago(iso: string | null) {
  if (!iso) return "아직 없음";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "방금";
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return new Date(iso).toLocaleDateString("ko-KR");
}

const useOrigin = () =>
  useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  const { c, error } = useClassroom();
  return (
    <main className="mx-auto max-w-[1280px] px-4 py-7 sm:px-8 lg:py-9">
      <PageHeader eyebrow={c.name} title={title} badge={c.archived ? <Badge>보관됨 · 학생 입장 불가</Badge> : null} />
      {error ? (
        <Notice tone="bad" className="mb-4">
          {error}
        </Notice>
      ) : null}
      {children}
    </main>
  );
}

/** 섹션 두 개를 나란히(화면 1280px 이상, 왼쪽 패널을 빼고도 본문이 넉넉할 때). 줄 사이는 Sections의 구분선, 줄 안의 섹션은 위아래 여백 없이 */
function Row({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-x-14 gap-y-8 py-8 first:pt-0 last:pb-0 xl:grid-cols-2 [&>section]:py-0">{children}</div>;
}

/* ───────── 기본 설정: 수업 이름, 초대 링크, 수업 설정, 내보내기, 보관 ───────── */

export function BasicSettings() {
  const router = useRouter();
  const { classroomId, c, patch, action } = useClassroom();
  const { confirm, prompt } = useDialog();
  const origin = useOrigin();
  const [copied, setCopied] = useState<string | null>(null);
  const link = `${origin}/join/${c.inviteCode}`;

  function copy(text: string, key: string) {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    });
  }

  return (
    <Shell title="기본 설정">
      <Sections>
        <Row>
        <Section title="수업 이름">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-lg font-semibold">{c.name}</p>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                const name = await prompt({ title: "수업 이름 바꾸기", label: "수업 이름", defaultValue: c.name, confirmLabel: "바꾸기" });
                if (name) patch({ name });
              }}
            >
              <Pencil size={14} /> 이름 바꾸기
            </Button>
          </div>
        </Section>

        <Section title="초대 링크" desc="학생은 이 링크로 들어오거나, 첫 화면의 '수업 참여하기'에 초대 코드를 입력합니다.">
          <div className="flex flex-wrap items-center gap-4">
            <div className="shrink-0 rounded-xl bg-paper-2 px-4 py-3 text-center">
              <p className="text-[11px] text-ink-3">초대 코드</p>
              <p className="font-mono text-3xl font-bold tracking-[0.18em]">{c.inviteCode}</p>
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{link}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => copy(link, "link")}>
                  {copied === "link" ? <Check size={14} /> : <Copy size={14} />} 링크 복사
                </Button>
                <Button size="sm" onClick={() => copy(c.inviteCode, "code")}>
                  {copied === "code" ? <Check size={14} /> : <Copy size={14} />} 코드 복사
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const ok = await confirm({
                      title: "초대 코드를 새로 만들까요?",
                      body: "지금 코드와 링크로는 더 들어올 수 없어요. 이미 들어온 학생은 그대로예요.",
                      confirmLabel: "새 코드 만들기",
                    });
                    if (ok) action(() => api(`/api/teacher/classrooms/${classroomId}/invite`, { method: "POST" }));
                  }}
                >
                  <RefreshCw size={14} /> 새 코드
                </Button>
              </div>
            </div>
          </div>
        </Section>
        </Row>

        <Row>
        <Section title="활동 방식" desc="단계별 활동 형태를 결정합니다.">
          <ActivityModes />
        </Section>

        <Section title="수업 설정">
          <div className="space-y-6">
            <div>
              <h3 className="mb-2 text-[15px] font-semibold">학생에게 보일 분석 방법</h3>
              <div className="space-y-1">
                {METHODS.map((m) => (
                  <label key={m.key} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="accent-[var(--accent)]"
                      checked={c.enabledMethods.includes(m.key)}
                      onChange={(e) => patch({ enabledMethods: e.target.checked ? [...c.enabledMethods, m.key] : c.enabledMethods.filter((x) => x !== m.key) })}
                    />
                    {m.label}
                  </label>
                ))}
              </div>
            </div>
            <div data-testid="feature-switches">
              <h3 className="mb-2 text-[15px] font-semibold">AI 기능 <span className="text-xs font-normal text-ink-3">· 처음엔 모두 꺼져 있어요</span></h3>
              <ul className="space-y-2">
                {FEATURE_LIST.map((f) => {
                  const on = c.features[f.key];
                  return (
                    <li key={f.key} className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{f.label}</span>
                        <span className="block text-xs leading-snug text-ink-3">{f.desc}</span>
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={on}
                        aria-label={f.label}
                        data-testid={`feature-${f.key}`}
                        title={on ? "켜짐 — 누르면 꺼요" : "꺼짐 — 누르면 켜요"}
                        onClick={() => patch({ features: { ...c.features, [f.key]: !on } })}
                        className={clsx("relative h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors duration-200", on ? "bg-[#D97757]" : "bg-line-strong")}
                      >
                        <span className={clsx("absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200", on && "translate-x-5")} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div>
              <h3 className="mb-2 text-[15px] font-semibold">다른 모둠 보기</h3>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="accent-[var(--accent)]" checked={c.allowPeerView} onChange={(e) => patch({ allowPeerView: e.target.checked })} />
                다른 모둠의 진행 상황 보기 허용 (읽기 전용)
              </label>
            </div>
          </div>
        </Section>

        </Row>

        <Row>
        <Section title="데이터 내보내기" desc="연구용 기록을 파일로 받습니다.">
          <ul className="grid gap-2 sm:grid-cols-2">
            {EXPORTS.map((e) => (
              <li key={e.type}>
                <a href={`/api/teacher/classrooms/${classroomId}/export?type=${e.type}`} className="pressable flex h-full items-start gap-2 rounded-xl bg-surface-2 px-3 py-2.5 hover:bg-paper-2">
                  <Download size={15} className="mt-0.5 shrink-0 text-ink-3" />
                  <span className="text-sm font-semibold">
                    {e.label} <span className="text-xs font-normal text-ink-3">{e.ext}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="수업 보관" desc="보관하면 학생이 더 들어올 수 없고, 기록은 그대로 남습니다. 지우면 모든 자료와 기록이 사라집니다.">
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => patch({ archived: !c.archived })}>
              {c.archived ? "보관 풀기" : "수업 보관하기 (학생 입장 막기)"}
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                const typed = await prompt({
                  title: "수업을 지울까요?",
                  body: "수업과 모든 자료, 분석 기록, 활동 로그가 지워져요. 먼저 내보내기를 받아 두세요.",
                  label: "수업 이름",
                  mustMatch: c.name,
                  confirmLabel: "수업 지우기",
                  danger: true,
                });
                if (typed !== c.name) return;
                await api(`/api/teacher/classrooms/${classroomId}`, { method: "DELETE" });
                router.replace("/teacher");
                router.refresh();
              }}
            >
              <Trash2 size={15} /> 수업 지우기
            </Button>
          </div>
        </Section>
        </Row>
      </Sections>
    </Shell>
  );
}

const WRITING_SHORT: Record<WritingMode, string> = { group: "모둠", individual: "개별", both: "둘 다" };

/** 과정마다 모둠·개별(표현하기는 모둠 글·개인 글·둘 다)을 고르는 표 */
function ActivityModes() {
  const { c, patch } = useClassroom();
  const row = "grid items-center gap-x-6 gap-y-2 py-3 sm:grid-cols-[13rem_1fr]";
  const rows = [
    ...MODE_PROCESSES.filter((p) => p.key !== "reflect").map((p) => ({ key: p.key, label: p.label, detail: "detail" in p ? p.detail : undefined })),
    { key: "write" as const, label: "표현하기", detail: undefined },
  ];
  return (
    <div className="divide-y divide-line [&_[role=radio]]:whitespace-nowrap" role="list" aria-label="단계별 활동 방식">
      {rows.map((r) => (
        <div key={r.key} className={row} role="listitem">
          <p className="text-[15px] font-semibold">
            {r.label}
            {r.detail ? <span className="ml-1.5 text-[13px] font-normal text-ink-3">{r.detail}</span> : null}
          </p>
          {r.key === "write" ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <div aria-label="표현하기 활동 방식" className="w-fit">
                <Segmented<WritingMode>
                  size="sm"
                  value={c.writingMode}
                  onChange={(v) => patch({ writingMode: v })}
                  options={(Object.keys(WRITING_SHORT) as WritingMode[]).map((v) => ({ value: v, label: WRITING_SHORT[v] }))}
                />
              </div>
              <span className="text-[13px] text-ink-3">{WRITING_MODES[c.writingMode]}</span>
            </div>
          ) : (
            <div aria-label={`${r.label} 활동 방식`} className="w-fit">
              <Segmented<ActivityMode>
                size="sm"
                value={c.stageModes[r.key]}
                onChange={(v) => patch({ stageModes: { [r.key]: v } })}
                options={(["group", "individual"] as ActivityMode[]).map((v) => ({ value: v, label: ACTIVITY_MODE_LABEL[v] }))}
              />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/* ───────── 학급 설정: 학생 명단 등록, 모둠 편성 ───────── */

export function ClassSettings() {
  const { classroomId, c, groups, students, patch, action } = useClassroom();
  const { confirm, prompt } = useDialog();
  const unassigned = students.filter((s) => !s.groupId);

  return (
    <Shell title="학급 설정">
      <Sections>
        <Row>
        <Section title="학생 명단 등록">
          <div>
            <StudentsImport classroomId={classroomId} groups={groups} students={students} onDone={() => action(async () => {})} />
          </div>
        </Section>

        <Section
          title="모둠 편성"
          desc={`학생 ${students.length}명, 모둠 ${groups.length}개`}
          actions={
            <Button size="sm" onClick={() => action(() => api(`/api/teacher/classrooms/${classroomId}/groups`, { method: "POST", json: {} }))}>
              <Plus size={14} /> 모둠 더하기
            </Button>
          }
        >
          <label className="mb-4 flex items-center gap-2 text-sm">
            <input type="checkbox" className="accent-[var(--accent)]" checked={c.selfSelectGroup} onChange={(e) => patch({ selfSelectGroup: e.target.checked })} />
            학생이 직접 모둠 고르기
          </label>
          {unassigned.length ? (
            <Card className="mb-4 border-warn/40 bg-warn-soft/40 p-4">
              <p className="mb-2 text-sm font-semibold">모둠이 없는 학생 {unassigned.length}명</p>
              <ul className="flex flex-wrap gap-2">
                {unassigned.map((s) => (
                  <StudentChip key={s.id} s={s} groups={groups} action={action} />
                ))}
              </ul>
            </Card>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            {groups.map((g) => {
              const members = students.filter((s) => s.groupId === g.id);
              return (
                <Card key={g.id} className="p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="font-bold">
                      {g.name} <span className="text-sm font-normal text-ink-3">{members.length}명</span>
                    </h3>
                    <span className="flex">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label="모둠 이름 바꾸기"
                        onClick={async () => {
                          const name = await prompt({ title: "모둠 이름 바꾸기", label: "모둠 이름", defaultValue: g.name, confirmLabel: "바꾸기", maxLength: 30 });
                          if (name) action(() => api(`/api/teacher/groups/${g.id}`, { method: "PATCH", json: { name } }));
                        }}
                      >
                        <Pencil size={14} />
                      </Button>
                      {members.length === 0 ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label="모둠 지우기"
                          onClick={async () => {
                            if (await confirm({ title: `${g.name}을 지울까요?`, confirmLabel: "지우기", danger: true })) action(() => api(`/api/teacher/groups/${g.id}`, { method: "DELETE" }));
                          }}
                        >
                          <Trash2 size={14} />
                        </Button>
                      ) : null}
                    </span>
                  </div>
                  <ul className="flex flex-wrap gap-2">
                    {members.map((s) => (
                      <StudentChip key={s.id} s={s} groups={groups} action={action} />
                    ))}
                    {!members.length ? <li className="text-[13px] text-ink-3">아직 학생이 없어요.</li> : null}
                  </ul>
                </Card>
              );
            })}
          </div>
        </Section>
        </Row>
      </Sections>
    </Shell>
  );
}

function StudentChip({ s, groups, action }: { s: Student; groups: Group[]; action: (fn: () => Promise<unknown>) => void }) {
  const { confirm } = useDialog();
  return (
    <li className="flex items-center gap-1 rounded-full bg-paper-2 py-1 pl-3 pr-1 text-sm">
      <span className="font-medium" title={`마지막 접속 ${new Date(s.lastSeenAt).toLocaleString("ko-KR")}`}>
        {s.name}
      </span>
      <select
        value={s.groupId ?? ""}
        onChange={(e) => action(() => api(`/api/teacher/students/${s.id}`, { method: "PATCH", json: { groupId: e.target.value || null } }))}
        className="h-7 rounded-full bg-surface px-2 text-[13px]"
        aria-label={`${s.name} 모둠`}
      >
        <option value="">모둠 없음</option>
        {groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </select>
      <button
        onClick={async () => {
          if (await confirm({ title: `${s.name} 학생을 학급에서 뺄까요?`, body: "이 학생이 올린 자료는 남아요.", confirmLabel: "빼기", danger: true }))
            action(() => api(`/api/teacher/students/${s.id}`, { method: "DELETE" }));
        }}
        className="p-1 text-ink-3 hover:text-bad"
        aria-label={`${s.name} 빼기`}
      >
        <UserMinus size={14} />
      </button>
    </li>
  );
}

function SurveySettings() {
  const { c, classroomId, load } = useClassroom();
  const [pre, setPre] = useState(c.stageModes.surveys?.pre ?? "");
  const [post, setPost] = useState(c.stageModes.surveys?.post ?? "");
  const [status, setStatus] = useState("");
  return <Section title="설문 주소">
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault();
      for (const value of [pre, post]) {
        if (value && (value.length > 500 || !/^https:\/\//.test(value) || !URL.canParse(value))) { setStatus("https 주소를 500자 이내로 입력해 주세요."); return; }
      }
      setStatus("저장 중...");
      try { await api(`/api/teacher/classrooms/${classroomId}`, { method: "PATCH", json: { stageModes: { surveys: { pre, post } } } }); await load(); setStatus("저장됨"); } catch { setStatus("저장하지 못했어요."); }
    }}>
      {([ ["사전 설문 주소", pre, setPre], ["사후 설문 주소", post, setPost] ] as const).map(([label, value, change]) => <label key={label} className="block text-sm">{label}<input type="url" maxLength={500} value={value} onChange={(e) => { change(e.target.value); setStatus(""); }} className="mt-1 block w-full rounded-lg border border-line bg-surface p-2" placeholder="https://" /></label>)}
      <Button type="submit" size="sm">저장</Button> <span role="status">{status}</span>
    </form>
  </Section>;
}

/* ───────── 활동 설정: 단계 열기, 자료 일괄 등록 ───────── */

export function ActivitySettings() {
  const { classroomId, c, groups, patch, action } = useClassroom();
  return (
    <Shell title="활동 설정">
      <Sections>
        <Row>
        <Section title="단계 열기" desc="연 단계만 학생 화면에서 들어갈 수 있습니다.">
          <div className="flex flex-wrap gap-1.5">
            {STAGES.map((s, i) => {
              const on = c.openStages.includes(s.key);
              return (
                <button
                  key={s.key}
                  aria-pressed={on}
                  onClick={() => patch({ openStages: on ? c.openStages.filter((x) => x !== s.key) : [...c.openStages, s.key] })}
                  className={clsx(
                    "pressable inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm",
                    on ? "border-primary bg-primary font-semibold text-on-primary" : "border-line bg-surface text-ink-2 hover:bg-paper-2",
                  )}
                >
                  {(() => { const Icon = STAGE_ICONS[s.key]; return <Icon aria-hidden size={14} strokeWidth={1.75} className="shrink-0" />; })()}
                  {i + 1}. {s.label}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => patch({ openStages: STAGES.map((s) => s.key) })}>
              모두 열기
            </Button>
          </div>
        </Section>

        <SurveySettings />

        <Section title="자료 일괄 등록">
          <div>
            <MaterialsImport classroomId={classroomId} groups={groups} onDone={() => action(async () => {})} />
          </div>
        </Section>
        </Row>
      </Sections>
    </Shell>
  );
}

/* ───────── 대시보드 아래: 모둠 현황 / 개별 현황 ───────── */

/** 계획·생성·조직 중 하나라도 개별이거나 표현하기가 개인 글이면 학생별로 본다 */
export function useIndividualView() {
  const { c } = useClassroom();
  const m = c.stageModes;
  return m.plan === "individual" || m.generate === "individual" || m.organize === "individual" || c.writingMode === "individual";
}

/** 학급 전체 진행 요약을 한 줄로 (학생별 현황 머리 오른쪽) */
export function ProgressSummary() {
  const { c, students, progress } = useClassroom();
  if (!progress) return null;
  const genInd = c.stageModes.generate === "individual";
  const adopted = genInd ? progress.reduce((a, g) => a + g.members.filter((m) => m.adoptedRun).length, 0) : progress.filter((g) => g.adoptedRun).length;
  const sum = (f: (g: NonNullable<typeof progress>[number]) => number) => progress.reduce((a, g) => a + f(g), 0);
  const items = [
    ["학생", `${students.length}`],
    ["자료", `${sum((g) => g.materials)}`],
    ["분석", `${sum((g) => g.runs)}회 · 채택 ${adopted}${genInd ? "명" : "모둠"}`],
    ["선정", `${sum((g) => g.decisions.selected)} · 제외 ${sum((g) => g.decisions.excluded)}`],
  ];
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink-3" aria-label="학급 요약">
      {items.map(([k, v]) => (
        <span key={k} className="whitespace-nowrap">
          {k} <b className="font-semibold tabular-nums text-ink">{v}</b>
        </span>
      ))}
    </p>
  );
}

export function GroupProgress() {
  const { classroomId, c, students, groups, progress, loadProgress } = useClassroom();
  const individualView = useIndividualView();
  const unassigned = students.filter((s) => !s.groupId);
  const genInd = c.stageModes.generate === "individual";
  const adopted = genInd ? (progress ?? []).reduce((a, g) => a + g.members.filter((m) => m.adoptedRun).length, 0) : (progress ?? []).filter((g) => g.adoptedRun).length;
  return (
    <div>
      {progress ? (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="학급 요약">
          {[
            { label: "학생", value: students.length, sub: `모둠 없음 ${unassigned.length}` },
            { label: "수집 자료", value: progress.reduce((a, g) => a + g.materials, 0), sub: `모둠 ${groups.length}개` },
            { label: "분석 실행", value: progress.reduce((a, g) => a + g.runs, 0), sub: `채택 ${adopted}${genInd ? "명" : "모둠"}` },
            { label: "선정한 자료", value: progress.reduce((a, g) => a + g.decisions.selected, 0), sub: `제외 ${progress.reduce((a, g) => a + g.decisions.excluded, 0)}` },
          ].map((s) => (
            <Card key={s.label} className="px-5 py-4">
              <p className="text-sm text-ink-3">{s.label}</p>
              <div className="mt-2 flex items-end justify-between gap-2">
                <p className="text-3xl font-semibold tabular-nums tracking-tight">{s.value}</p>
                <Badge>{s.sub}</Badge>
              </div>
            </Card>
          ))}
        </div>
      ) : null}
      <div className="mb-2 flex items-center justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={loadProgress}>
          <RefreshCw size={14} /> 새로 고침
        </Button>
      </div>
      <Card className="mb-4 overflow-x-auto p-4">
        <h3 className="font-semibold">설문 완료 현황</h3>
        <table className="mt-2 w-full text-sm"><thead><tr><th className="text-left">학생</th><th>사전 설문</th><th>사후 설문</th></tr></thead><tbody>
          {students.map((s) => <tr key={s.id} className="border-t border-line"><td>{s.name}</td><td className="text-center">{s.surveys?.pre ? "했음" : "안 했음"}</td><td className="text-center">{s.surveys?.post ? "했음" : "안 했음"}</td></tr>)}
        </tbody></table>
      </Card>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-surface-2 text-left text-[13px] text-ink-3">
            <tr>
              <th className="px-3 py-2 font-semibold">{individualView ? "모둠 · 학생" : "모둠"}</th>
              <th className="px-3 py-2 font-semibold">화제</th>
              <th className="px-3 py-2 text-right font-semibold">자료</th>
              <th className="px-3 py-2 text-right font-semibold">분석</th>
              <th className="px-3 py-2 font-semibold">묶음 이름</th>
              <th className="px-3 py-2 font-semibold">선정·보류·제외</th>
              <th className="px-3 py-2 font-semibold">개요</th>
              <th className="px-3 py-2 text-right font-semibold">초고</th>
              <th className="px-3 py-2 font-semibold">최근 활동</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(progress ?? []).map((g) =>
              individualView ? (
                <IndividualRows key={g.id} g={g} classroomId={classroomId} />
              ) : (
                <tr key={g.id} className="border-t border-line">
                  <td className="px-3 py-2">
                    <p className="font-semibold">{g.name}</p>
                    <p className="text-xs text-ink-3">{g.students.map((s) => s.name).join(", ") || "학생 없음"}</p>
                  </td>
                  <SpaceCells p={g} show={{ plan: true, generate: true, organize: true, write: true }} />
                  <td className="px-3 py-2 text-ink-2">{ago(g.lastActivity)}</td>
                  <td className="px-3 py-2">
                    <ViewGroup classroomId={classroomId} groupId={g.id} />
                  </td>
                </tr>
              ),
            )}
            {progress && progress.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-3 py-6 text-center text-ink-3">
                  모둠이 없어요. 학급 설정에서 모둠을 만들어 주세요.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

type Show = { plan: boolean; generate: boolean; organize: boolean; write: boolean };

/** 개별 현황: 모둠 줄(모둠으로 하는 단계의 값) + 학생 줄(개별로 하는 단계의 값) */
function IndividualRows({ g, classroomId }: { g: NonNullable<ReturnType<typeof useClassroom>["progress"]>[number]; classroomId: string }) {
  const { c } = useClassroom();
  const m = c.stageModes;
  const groupShow: Show = { plan: m.plan === "group", generate: m.generate === "group", organize: m.organize === "group", write: c.writingMode !== "individual" };
  const memberShow: Show = { plan: m.plan === "individual", generate: m.generate === "individual", organize: m.organize === "individual", write: c.writingMode !== "group" };
  return (
    <>
      <tr className="border-t border-line bg-paper-2/50">
        <td className="px-3 py-2">
          <p className="font-semibold">{g.name}</p>
          <p className="text-xs text-ink-3">{g.students.length ? `학생 ${g.students.length}명` : "학생 없음"}</p>
        </td>
        <SpaceCells p={g.group} show={groupShow} />
        <td className="px-3 py-2 text-ink-2">{ago(g.lastActivity)}</td>
        <td className="px-3 py-2">
          <ViewGroup classroomId={classroomId} groupId={g.id} />
        </td>
      </tr>
      {g.members.map((s) => (
        <tr key={s.id} className="border-t border-line/60">
          <td className="py-2 pl-7 pr-3">
            <span className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ink-3/50" aria-hidden />
              <span className="font-medium">{s.name}</span>
            </span>
          </td>
          <SpaceCells p={s} show={memberShow} />
          <td className="px-3 py-2 text-ink-2">{ago(s.lastActivity)}</td>
          <td />
        </tr>
      ))}
    </>
  );
}

/** 화제·자료·분석·묶음 이름·선정·개요·초고 칸. 이 줄에서 보이지 않는 단계는 '—' */
function SpaceCells({ p, show }: { p: { topic: string; materials: number; runs: number; clusters: number; namedClusters: number; decisions: { selected: number; hold: number; excluded: number }; outlineSections: number; outlinePlaced: number; draftChars: number }; show: Show }) {
  const none = <span className="text-ink-3/60" aria-label="해당 없음">—</span>;
  return (
    <>
      <td className="max-w-[12rem] truncate px-3 py-2">{show.plan ? p.topic || <span className="text-ink-3">아직 없음</span> : none}</td>
      <td className="px-3 py-2 text-right tabular-nums">{show.generate ? p.materials : none}</td>
      <td className="px-3 py-2 text-right tabular-nums">{show.generate ? p.runs : none}</td>
      <td className="px-3 py-2 tabular-nums">{show.generate ? (p.clusters ? `${p.namedClusters}/${p.clusters}` : "아직 없음") : none}</td>
      <td className="px-3 py-2">
        {show.generate ? (
          <span className="flex gap-1">
            <Badge tone="ok">{p.decisions.selected}</Badge>
            <Badge tone="warn">{p.decisions.hold}</Badge>
            <Badge tone="bad">{p.decisions.excluded}</Badge>
          </span>
        ) : (
          none
        )}
      </td>
      <td className="px-3 py-2 tabular-nums">{show.organize ? `${p.outlineSections}칸, 자료 ${p.outlinePlaced}` : none}</td>
      <td className="px-3 py-2 text-right tabular-nums">{show.write ? `${p.draftChars.toLocaleString()}자` : none}</td>
    </>
  );
}

function ViewGroup({ classroomId, groupId }: { classroomId: string; groupId: string }) {
  return (
    <Link href={`/teacher/c/${classroomId}/g/${groupId}`} className="inline-flex items-center gap-1 whitespace-nowrap text-accent hover:underline">
      들어가 보기 <ExternalLink size={13} />
    </Link>
  );
}
