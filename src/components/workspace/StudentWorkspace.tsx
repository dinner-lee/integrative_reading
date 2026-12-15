"use client";

import { Eye, LogOut, Move, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { RoomCtx } from "./context";
import { api, ClientApiError } from "@/lib/client/api";
import { startActivityTracking } from "@/lib/client/activity";
import { track } from "@/lib/client/logger";
import { MenuItem, MenuSection } from "../SettingsMenu";
import { ThemeToggle } from "../ThemeToggle";
import { Button, Card, Notice, Spinner } from "../ui";
import { PresenceBar } from "./Presence";
import { GroupRoom, LiveProviders, SoloRoom } from "./LiveProviders";
import { ExampleGuide } from "./ExampleGuide";
import { ClipboardGuard } from "./ClipboardGuard";
import { StepGuide } from "./StepGuide";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { StageShell } from "./StageShell";
import { resetAllFloats } from "./useFloatDrag";
import { SandboxGroups } from "./SandboxGroups";
import { ProjectPicker, ProjectTitleSync } from "./Projects";
import { SchoolAiPanel, SchoolAiSetting } from "./SchoolAiPanel";
import type { Me } from "./types";

const HIDE_GROUP_UI = true;

export function useMe(pollMs = 20000) {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setMe(await api<Me>("/api/me"));
      setError(null);
    } catch (e) {
      if (e instanceof ClientApiError && e.status === 401) router.replace("/");
      else setError((e as Error).message);
    }
  }, [router]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 외부 API에서 불러오기
    load();
    const t = setInterval(load, pollMs);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [load, pollMs]);
  return { me, error, reload: load };
}

export async function logout(router: ReturnType<typeof useRouter>) {
  track("auth.logout");
  await api("/api/logout", { method: "POST" });
  router.replace("/");
}

const PICKED_KEY = "eokkeo:project-picked";

export function StudentWorkspace({ solo = false }: { solo?: boolean } = {}) {
  const router = useRouter();
  const { me, error, reload } = useMe();
  useEffect(() => startActivityTracking(), []);
  // 내 프로젝트가 2개 이상이면 들어올 때(탭마다 한 번) 어느 프로젝트로 갈지 먼저 고른다. 고른 학생 id 를 sessionStorage 에
  const [picked, setPicked] = useState<string | null>(() => {
    try { return typeof window === "undefined" ? null : sessionStorage.getItem(PICKED_KEY); } catch { return null; }
  });
  const markPicked = useCallback(async () => {
    if (me) {
      try { sessionStorage.setItem(PICKED_KEY, me.student.id); } catch { /* 저장 못 해도 이번 화면에서는 넘어간다 */ }
      setPicked(me.student.id);
    }
    await reload();
  }, [me, reload]);

  if (!me) {
    return (
      <div className="flex min-h-dvh items-center justify-center gap-2 text-sm text-ink-3">
        {error ? <Notice tone="bad">{error}</Notice> : (<><Spinner /> 불러오는 중…</>)}
      </div>
    );
  }

  if (!me.group) return <NoGroup me={me} onChosen={markPicked} />;
  if ((me.projects?.length ?? 0) >= 2 && picked !== me.student.id) return <NoGroup me={me} onChosen={markPicked} />;
  // 시험용 반: 내 모둠에 예시를 넣는 동안은 모둠 공간을 닫고 기다린다(다 되면 저절로 들어간다)
  if (me.groups.some((g) => g.id === me.group!.id && g.seed?.status === "running")) {
    return (
      <main className="flex min-h-dvh items-center justify-center px-4">
        <Card className="w-full max-w-md p-6">
          <h1 className="text-lg font-bold">⏳ 「{me.group.name}」 모둠에 예시를 넣는 중이에요</h1>
          <p className="mb-4 mt-1 text-sm text-ink-2">다 되면 저절로 들어가요.</p>
          <SandboxGroups me={me} reload={reload} />
        </Card>
      </main>
    );
  }

  // 개인 프로젝트 반에서는 빈 모둠(아무도 안 든 1~6모둠·옮겨 간 프로젝트)은 빼고 친구 프로젝트만 보인다
  const others = me.groups.filter((g) => g.id !== me.group!.id && (!me.projects || g.students > 0));
  // 개인 프로젝트(내가 만든 1인 모둠)면 제목을 머리에 보이고 1위 질문을 따라 바꾼다. 선생님이 정한 모둠은 그대로
  const project = me.projects?.find((p) => p.id === me.group!.id);

  return (
    <Wrap
        solo={solo}
        roomId={me.group.roomId}
        ctx={{
          me,
          viewer: { id: me.student.id, name: me.student.name, role: "student" },
          groupId: me.group.id,
          groupName: me.group.name,
          classroomId: me.classroom.id,
          members: me.members,
          writingMode: me.classroom.writingMode,
          stageModes: me.classroom.stageModes,
          space: { kind: "group" },
          canEdit: true,
          canComment: !solo,
          isOwnGroup: true,
        }}
      >
        <ClipboardGuard />
        {project ? <ProjectTitleSync key={project.id} name={project.name} onSaved={reload} /> : null}
        <ExampleGuide />
        {SCAFFOLD_CONFIG.enabled && SCAFFOLD_CONFIG.stepGuide && <StepGuide />}
        {me.classroom.sandbox ? <SchoolAiPanel /> : null}
        <StageShell
          openStages={me.classroom.openStages}
          title={project ? project.name : me.classroom.name}
          settings={
            <>
              <MenuSection>
                <div className="flex items-center gap-3 px-1 py-1">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-on-primary">{me.student.name.slice(-2)}</span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{me.student.name}</p>
                    <p className="truncate text-[13px] text-ink-3">
                      {me.group.name}, {me.classroom.name}
                    </p>
                  </div>
                </div>
              </MenuSection>
              {/* 개인 프로젝트에서는 「함께 있는 사람」(모둠원) 칸을 뺀다 — 12/14 사장님 「모둠 구분 나사모양에서도 빼」 */}
              {project ? null : (
                <MenuSection title="지금 함께 있는 사람">
                  <div className="flex items-center gap-2 px-1 py-1">
                    <PresenceBar />
                    <span className="text-[13px] text-ink-3">{me.members.map((m) => m.name).join(", ")}</span>
                  </div>
                </MenuSection>
              )}
              {me.projects ? (
                <MenuSection title="내 프로젝트">
                  <ProjectPicker me={me} onChosen={reload} />
                </MenuSection>
              ) : null}
              {me.classroom.sandbox ? (
                <MenuSection title="시험용 반 · 모둠">
                  <SandboxGroups me={me} reload={reload} />
                  <SchoolAiSetting />
                </MenuSection>
              ) : null}
              <MenuSection title="떠 있는 창·단추">
                <MenuItem onClick={resetAllFloats}>
                  <Move size={15} /> 떠 있는 것 자리 모두 처음으로
                </MenuItem>
              </MenuSection>
              {/* 12/15 사장님 「학생 뷰에서 모둠 관련한 모든 기능 우선 다 가리라고」 — 다른 모둠·친구 보기 숨김 */}
              {HIDE_GROUP_UI ? null : me.classroom.allowPeerView && others.length ? (
                <MenuSection title={me.projects ? "다른 친구 프로젝트 보기" : "다른 모둠 보기"}>
                  {others.map((g) => (
                    <Link key={g.id} href={`/workspace/peek/${g.id}`} className="pressable flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm hover:bg-paper-2">
                      <Eye size={15} className="text-ink-3" />
                      <span className="flex-1">{g.name}</span>
                      <span className="flex items-center gap-1 text-xs text-ink-3">
                        <Users size={12} /> {g.students}
                      </span>
                    </Link>
                  ))}
                </MenuSection>
              ) : null}
              <MenuSection title="화면 모드">
                <div className="px-1 py-1">
                  <ThemeToggle />
                </div>
              </MenuSection>
              <MenuSection>
                <MenuItem onClick={() => logout(router)} className="text-bad hover:bg-bad-soft">
                  <LogOut size={15} /> 나가기
                </MenuItem>
              </MenuSection>
            </>
          }
        />
    </Wrap>
  );
}

/** 함께쓰기 키가 있으면 Liveblocks 방, 없으면 연결 단계 없이 혼자 쓰기 */
function Wrap({ solo, roomId, ctx, children }: { solo: boolean; roomId: string; ctx: RoomCtx; children: ReactNode }) {
  if (solo) return <SoloRoom ctx={ctx}>{children}</SoloRoom>;
  return (
    <LiveProviders>
      <GroupRoom roomId={roomId} ctx={ctx}>
        {children}
      </GroupRoom>
    </LiveProviders>
  );
}

function NoGroup({ me, onChosen }: { me: Me; onChosen: () => void }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  async function choose(id: string) {
    setBusy(id);
    try {
      await api("/api/me/group", { method: "POST", json: { groupId: id } });
      onChosen();
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <Card className="w-full max-w-md p-6">
        <p className="text-sm text-ink-3">{me.classroom.name}</p>
        <h1 className="mt-1 text-xl font-bold">{me.student.name}님, 반가워요</h1>
        {me.projects ? (
          <>
            {/* 12/14 사장님 「모둠 보다는 개인별이니까 프로젝트」: 시험용 반 말고는 모둠 고르기 대신 내 프로젝트 */}
            <p className="mb-4 mt-2 text-sm text-ink-2">{me.projects.length ? "들어갈 프로젝트를 골라 주세요." : "새 프로젝트를 만들어 시작해요. 1위 탐구 질문을 정하면 그 질문이 프로젝트 제목이 돼요."}</p>
            <ProjectPicker me={me} onChosen={onChosen} entry />
          </>
        ) : me.classroom.selfSelectGroup && me.groups.length ? (
          <>
            <p className="mb-4 mt-2 text-sm text-ink-2">함께할 모둠을 골라 주세요.</p>
            <div className="grid grid-cols-2 gap-2">
              {me.groups.map((g) => (
                <Button key={g.id} onClick={() => choose(g.id)} loading={busy === g.id} disabled={!!busy || g.seed?.status === "running"} title={g.seed?.status === "running" ? "아직 예시를 넣는 중이에요" : undefined}>
                  {g.name} <span className="text-xs text-ink-3">{g.students}명</span>
                </Button>
              ))}
            </div>
          </>
        ) : (
          <p className="mt-2 flex items-center gap-2 text-sm text-ink-2">
            <Spinner /> 선생님이 모둠을 정해 주실 때까지 기다려 주세요. 정해지면 자동으로 넘어가요.
          </p>
        )}
        {me.classroom.sandbox ? <div className="mt-4 border-t border-line pt-3"><SandboxGroups me={me} reload={onChosen} /></div> : null}
        {error ? <Notice tone="bad" className="mt-3">{error}</Notice> : null}
        <button onClick={() => logout(router)} className="mt-6 text-[13px] text-ink-3 hover:text-ink">
          다른 이름으로 들어가기
        </button>
      </Card>
    </main>
  );
}
