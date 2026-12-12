"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/client/api";
import type { Features, StageModes, WritingMode } from "@/lib/stages";
import { Notice, Spinner } from "../ui";
import { useTeacherShell } from "./TeacherShell";

/**
 * 고른 수업 하나의 데이터(수업·모둠·학생·모둠 진행)를 한 번 불러와 기본 설정·학급 설정·활동 설정·대시보드가 함께 쓴다.
 * 메뉴를 옮겨 다녀도 다시 불러오지 않고, 30초마다 새로 고친다.
 */

export type Classroom = {
  id: string;
  name: string;
  inviteCode: string;
  openStages: string[];
  writingMode: WritingMode;
  stageModes: StageModes;
  allowPeerView: boolean;
  selfSelectGroup: boolean;
  enabledMethods: string[];
  /** 반마다 켜는 기능. 바꿀 땐 두 값을 다 보낸다(patch 는 얕게 합침) */
  features: Features;
  archived: boolean;
};
export type Group = { id: string; name: string; order: number };
export type Student = { id: string; name: string; groupId: string | null; lastSeenAt: string; surveys: { pre: boolean; post: boolean } };
/** 한 공간(모둠 또는 학생 개인)의 산출물 요약 */
export type SpaceProgress = {
  topic: string;
  adoptedRun: string | null;
  clusters: number;
  namedClusters: number;
  decisions: { selected: number; hold: number; excluded: number };
  outlineSections: number;
  outlinePlaced: number;
  materials: number;
  runs: number;
  draftChars: number;
};
export type Progress = {
  /** 모둠 공간 자체의 값 (개별 현황 표의 모둠 줄) */
  group: SpaceProgress;
  /** 학생별 개인 공간의 값 (개별 현황 표의 학생 줄) */
  members: (SpaceProgress & { id: string; name: string; lastActivity: string | null })[];
  id: string;
  name: string;
  students: { id: string; name: string }[];
  materials: number;
  runs: number;
  topic: string;
  adoptedRun: string | null;
  clusters: number;
  namedClusters: number;
  decisions: { selected: number; hold: number; excluded: number };
  outlineSections: number;
  outlinePlaced: number;
  draftChars: number;
  lastActivity: string | null;
};

type Ctx = {
  classroomId: string;
  c: Classroom;
  groups: Group[];
  students: Student[];
  progress: Progress[] | null;
  error: string | null;
  setError: (e: string | null) => void;
  load: () => Promise<void>;
  loadProgress: () => Promise<void>;
  patch: (data: Partial<Omit<Classroom, "stageModes">> & { stageModes?: Partial<StageModes> }) => Promise<void>;
  action: (fn: () => Promise<unknown>) => Promise<void>;
};
const C = createContext<Ctx | null>(null);
export function useClassroom() {
  const v = useContext(C);
  if (!v) throw new Error("ClassroomProvider 안에서만 쓸 수 있어요.");
  return v;
}

export function ClassroomProvider({ classroomId, children }: { classroomId: string; children: ReactNode }) {
  const { refreshClassrooms } = useTeacherShell();
  const [c, setC] = useState<Classroom | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [progress, setProgress] = useState<Progress[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ classroom: Classroom; groups: Group[]; students: Student[] }>(`/api/teacher/classrooms/${classroomId}`);
      setC(r.classroom);
      setGroups(r.groups);
      setStudents(r.students);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [classroomId]);

  const loadProgress = useCallback(async () => {
    try {
      const r = await api<{ groups: Progress[] }>(`/api/teacher/classrooms/${classroomId}/progress`);
      setProgress(r.groups);
    } catch {
      /* 진행 현황은 실패해도 관리 기능은 쓸 수 있게 */
    }
  }, [classroomId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 처음 열 때 서버에서 불러온다
    load();
    loadProgress();
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      load();
      loadProgress();
    }, 30000);
    return () => clearInterval(t);
  }, [load, loadProgress]);

  const patch = useCallback(
    async (data: Partial<Omit<Classroom, "stageModes">> & { stageModes?: Partial<StageModes> }) => {
      setC((prev) => (prev ? { ...prev, ...data, stageModes: { ...prev.stageModes, ...data.stageModes } } : prev));
      try {
        await api(`/api/teacher/classrooms/${classroomId}`, { method: "PATCH", json: data });
        // 이름·보관 상태는 왼쪽 패널 목록에도 보인다
        if ("name" in data || "archived" in data) refreshClassrooms().catch(() => {});
      } catch (e) {
        setError((e as Error).message);
        load();
      }
    },
    [classroomId, load, refreshClassrooms],
  );

  const action = useCallback(
    async (fn: () => Promise<unknown>) => {
      setError(null);
      try {
        await fn();
        await load();
        loadProgress();
        refreshClassrooms().catch(() => {});
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [load, loadProgress, refreshClassrooms],
  );

  if (!c) {
    return (
      <div className="flex min-h-[60dvh] items-center justify-center gap-2 text-sm text-ink-3">
        {error ? <Notice tone="bad">{error}</Notice> : (<><Spinner /> 불러오는 중…</>)}
      </div>
    );
  }

  return <C.Provider value={{ classroomId, c, groups, students, progress, error, setError, load, loadProgress, patch, action }}>{children}</C.Provider>;
}
