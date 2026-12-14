"use client";

import { ClientSideSuspense } from "@liveblocks/react";
import { RoomProvider } from "@liveblocks/react/suspense";
import { useClient } from "./live";
import { User, Users } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { setLogSpace } from "@/lib/client/logger";
import { colorFor, groupRoomId, personalRoomId } from "@/lib/rooms";
import { isIndividualStage, processOf, type ModeProcess, type StageKey } from "@/lib/stages";
import { Notice, Spinner, clsx } from "../ui";
import { RoomCtxProvider, useRoomCtx, useGroupWord } from "./context";
import { useMaterials } from "./hooks";
import { initialStorage } from "./storage";
import type { Material } from "./types";

/*
 * 개별 단계의 개인 공간과, 단계 사이에서 결과를 이어 받는 방법.
 *
 * - 개별 단계(계획·자료 모으기·자료 분석하기·조직하기)는 모둠원마다 개인 방(personalRoomId)에서 한다.
 *   내 공간은 쓰고, 모둠원의 공간은 위 막대에서 골라 읽기만 한다. 교사는 모둠원을 골라 본다.
 * - 앞 단계 결과는 그 단계를 한 곳에서 읽는다(useSource).
 *   개별 → 모둠: 모둠원 각자의 결과를 모은다 / 모둠 → 개별: 모둠의 결과를 출발점으로 쓴다 /
 *   개별 → 개별: 같은 학생의 개인 공간 / 모둠 → 모둠: 모둠 공간.
 */

type Owner = { id: string; name: string };

/** 고쳐쓰기·성찰은 서버(DB)에 따로 저장하므로 개인 방을 열지 않는다 */
const ROOM_STAGES: StageKey[] = ["plan", "collect", "analyze", "organize"];

export function StageSpace({ stage, children }: { stage: StageKey; children: ReactNode }) {
  const ctx = useRoomCtx();
  const gw = useGroupWord();
  const individual = ROOM_STAGES.includes(stage) && isIndividualStage(stage, ctx.stageModes);
  const isMember = ctx.viewer.role === "student" && ctx.isOwnGroup;
  const [picked, setPicked] = useState<string | null>(null);
  const ownerId = picked ?? (isMember ? ctx.viewer.id : (ctx.members[0]?.id ?? null));
  const owner = ctx.members.find((m) => m.id === ownerId) ?? null;
  const mine = isMember && owner?.id === ctx.viewer.id;

  // 연구 로그: 내 개인 공간에서 한 일에 표시
  useEffect(() => {
    setLogSpace(individual && mine && owner ? owner.id : null);
    return () => setLogSpace(null);
  }, [individual, mine, owner]);

  if (!individual) return <>{children}</>;
  if (!owner) return <Notice>이 {gw}에는 아직 학생이 없어요.</Notice>;

  const roomId = personalRoomId(ctx.classroomId, ctx.groupId, owner.id);
  const process = processOf(stage);
  return (
    <>
      <SpaceBar
        owner={owner}
        mine={mine}
        members={ctx.members}
        viewerId={isMember ? ctx.viewer.id : null}
        onPick={setPicked}
        note={process ? HANDOFF_NOTE[process] : undefined}
      />
      <RoomProvider key={roomId} id={roomId} initialPresence={{ stage, focus: null }} initialStorage={initialStorage}>
        <RoomCtxProvider
          value={{
            ...ctx,
            space: { kind: "personal", owner },
            // 내 공간만 고칠 수 있다. 교사는 댓글만, 모둠원의 공간은 읽기만
            canEdit: ctx.canEdit && mine,
            canComment: mine || ctx.viewer.role === "teacher",
          }}
        >
          <ClientSideSuspense
            fallback={
              <div className="flex h-[40vh] items-center justify-center gap-2 text-sm text-ink-3">
                <Spinner /> 개인 공간에 연결하는 중…
              </div>
            }
          >
            {children}
          </ClientSideSuspense>
        </RoomCtxProvider>
      </RoomProvider>
    </>
  );
}

const HANDOFF_NOTE: Partial<Record<ModeProcess, string>> = {
  plan: "글의 화제·목적·독자를 각자 정해요.",
  generate: "자료를 각자 모으고, 내 자료로 분석하고 골라요.",
  organize: "개요를 각자 짜요.",
};

function SpaceBar({
  owner,
  mine,
  members,
  viewerId,
  onPick,
  note,
}: {
  owner: Owner;
  mine: boolean;
  members: Owner[];
  viewerId: string | null;
  onPick: (id: string) => void;
  note?: string;
}) {
  // 나를 맨 앞에
  const list = viewerId ? [...members.filter((m) => m.id === viewerId), ...members.filter((m) => m.id !== viewerId)] : members;
  return (
    <div className="mx-auto mb-5 flex max-w-[1400px] flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line px-4 py-2.5" role="region" aria-label="개별 활동 공간">
      <span className="flex items-center gap-1.5 text-[13.5px] font-semibold">
        <User size={15} className="text-accent" aria-hidden />
        개별 활동
      </span>
      <span className="text-[13px] text-ink-3">
        {mine ? "나의 공간이에요." : `${owner.name}의 공간을 보고 있어요(읽기 전용).`} {note}
      </span>
      <span className="ml-auto flex flex-wrap items-center gap-1" role="group" aria-label="누구의 공간 보기">
        <Users size={14} className="mr-0.5 text-ink-3" aria-hidden />
        {list.map((m) => {
          const on = m.id === owner.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onPick(m.id)}
              aria-pressed={on}
              className={clsx(
                "pressable flex h-8 items-center gap-1.5 rounded-full pl-1 pr-3 text-[13px]",
                on ? "bg-ink font-semibold text-surface" : "bg-paper-2 text-ink-2 hover:bg-paper-3 hover:text-ink",
              )}
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold text-white" style={{ background: colorFor(m.id) }} aria-hidden>
                {m.name.slice(-2)}
              </span>
              {m.id === viewerId ? "나" : m.name}
            </button>
          );
        })}
      </span>
    </div>
  );
}

/* ───────────────── 앞 단계 결과 이어 받기 ───────────────── */

/** 방 Storage의 읽기 전용 스냅숏 (예전 방에는 빠진 키가 있을 수 있다) */
export type DecisionImm = { status: "undecided" | "selected" | "hold" | "excluded"; reason: string; updatedBy: string; updatedAt: number };
export type ClusterImm = { id: string; name: string; note: string; keywords: readonly string[]; origin: "ai" | "human"; materialIds: readonly string[] };
export type SectionImm = { id: string; title: string; role: "intro" | "body" | "conclusion"; point: string; evidenceClusterId?: string; materialIds: readonly string[]; evidence?: readonly { materialId: string; sentenceNo: number }[]; pairId?: string; link?: string; counter?: boolean };
export type Board = {
  plan?: { topic: string; purpose: string; audience: string; format: string };
  memberPlans?: Record<string, { purpose: string; audience: string; questions: string }>;
  clusters?: readonly ClusterImm[];
  decisions?: Record<string, DecisionImm>;
  outline?: readonly SectionImm[];
  qft?: { questions?: Record<string, { id: string; text: string; mark: string }>; selectedIds?: string[] };
};
export type BoardPart = { owner: Owner | null; board: Board };

/** 여러 방의 Storage를 읽기 전용 스냅숏으로 받아 두고, 바뀌면 다시 그린다 */
function useRoomBoards(ids: string[]) {
  const client = useClient();
  const key = ids.join("|");
  const [boards, setBoards] = useState<Record<string, Board>>({});
  useEffect(() => {
    const list = key ? key.split("|") : [];
    const cleanups = list.map((id) => {
      const { room, leave } = client.enterRoom(id, { initialPresence: { stage: null, focus: null }, initialStorage });
      let alive = true;
      let unsub = () => {};
      room
        .getStorage()
        .then(({ root }) => {
          if (!alive) return;
          const push = () => setBoards((b) => ({ ...b, [id]: root.toJSON() as unknown as Board }));
          push();
          unsub = room.subscribe(root, push, { isDeep: true });
        })
        .catch(() => {
          if (alive) setBoards((b) => ({ ...b, [id]: {} }));
        });
      return () => {
        alive = false;
        unsub();
        leave();
      };
    });
    return () => cleanups.forEach((f) => f());
  }, [client, key]);
  return boards;
}

/**
 * process(계획·생성·조직) 단계의 결과를 그 단계를 한 곳에서 읽는다.
 * owner를 주면 그 학생 기준(예: 표현하기의 '내 글' 탭), 주지 않으면 지금 공간 기준.
 * 결과 parts: 모둠이면 하나(owner=null), 개별인데 기준 학생이 없으면 모둠원마다 하나씩.
 */
export function useSource(process: ModeProcess, owner?: Owner | null) {
  const ctx = useRoomCtx();
  const base = owner !== undefined ? owner : ctx.space.kind === "personal" ? ctx.space.owner : null;
  const individual = ctx.stageModes[process] === "individual";
  const targets: { id: string; owner: Owner | null }[] = useMemo(() => {
    if (!individual) return [{ id: groupRoomId(ctx.classroomId, ctx.groupId), owner: null }];
    const who = base ? [base] : ctx.members;
    return who.map((m) => ({ id: personalRoomId(ctx.classroomId, ctx.groupId, m.id), owner: m }));
  }, [individual, base, ctx.classroomId, ctx.groupId, ctx.members]);
  const boards = useRoomBoards(targets.map((t) => t.id));
  const ready = targets.every((t) => boards[t.id]);
  const parts: BoardPart[] = targets.map((t) => ({ owner: t.owner, board: boards[t.id] ?? {} }));
  return { parts, ready, individual, merged: parts.length > 1 };
}

/**
 * 낱말 지도처럼 단계를 오가도 다시 만들지 않고 그대로 떠 있어야 하는 것의 자리(StageShell 에 한 번).
 * 개별 단계면 내 개인 공간을(StageSpace 와 같은 방 id 라 같은 방을 함께 쓴다), 아니면 모둠 공간을 연다. 남의 공간·교사에겐 아무것도 안 씌운다.
 */
export function KeepSpace({ stage, children }: { stage: StageKey; children: ReactNode }) {
  const ctx = useRoomCtx();
  const me = ctx.members.find((m) => m.id === ctx.viewer.id);
  if (!isIndividualStage(stage, ctx.stageModes) || !me || ctx.viewer.role !== "student" || !ctx.isOwnGroup) return <>{children}</>;
  return (
    <RoomProvider key={personalRoomId(ctx.classroomId, ctx.groupId, me.id)} id={personalRoomId(ctx.classroomId, ctx.groupId, me.id)} initialPresence={{ stage, focus: null }} initialStorage={initialStorage}>
      <RoomCtxProvider value={{ ...ctx, space: { kind: "personal", owner: me }, canEdit: ctx.canEdit, canComment: true }}>
        <ClientSideSuspense fallback={null}>{children}</ClientSideSuspense>
      </RoomCtxProvider>
    </RoomProvider>
  );
}

const RANK: Record<string, number> = { selected: 3, hold: 2, excluded: 1, undecided: 0 };

/** 여러 공간의 선정·보류·제외를 하나로: 자료를 모은 학생의 판단을 따르고, 선생님이 준 자료는 누구라도 선정하면 선정 */
export function mergeDecisions(parts: BoardPart[], materials: Material[] | null) {
  if (parts.length === 1) return parts[0].board.decisions ?? {};
  const author = new Map((materials ?? []).map((m) => [m.id, m.author?.id ?? null]));
  const out: Record<string, DecisionImm> = {};
  for (const p of parts) {
    for (const [id, d] of Object.entries(p.board.decisions ?? {})) {
      const a = author.get(id);
      const ownersCall = a && p.owner && a === p.owner.id;
      const cur = out[id];
      if (ownersCall || !cur || (!(a && cur) && (RANK[d.status] ?? 0) > (RANK[cur.status] ?? 0))) out[id] = d;
    }
  }
  return out;
}

/** 여러 공간의 묶음을 이어 붙인다 (이름 앞에 모둠원 이름) */
export function mergeClusters(parts: BoardPart[]): ClusterImm[] {
  if (parts.length === 1) return [...(parts[0].board.clusters ?? [])];
  return parts.flatMap((p) =>
    (p.board.clusters ?? []).map((c) => ({ ...c, id: `${p.owner?.id}:${c.id}`, name: `${p.owner?.name ?? ""} · ${c.name || "이름 없는 묶음"}` })),
  );
}

/** 여러 공간의 개요를 이어 붙인다 (칸 제목 앞에 모둠원 이름) */
export function mergeOutline(parts: BoardPart[]): SectionImm[] {
  if (parts.length === 1) return [...(parts[0].board.outline ?? [])];
  return parts.flatMap((p) => (p.board.outline ?? []).map((s) => ({ ...s, id: `${p.owner?.id}:${s.id}`, title: `${p.owner?.name ?? ""} · ${s.title}` })));
}

/**
 * 생성 단계의 자료 범위. 개별 생성이고 기준 학생이 있으면 그 학생이 모은 자료 + 선생님이 준 자료,
 * 아니면 모둠 자료 전체.
 */
export function useScopedMaterials(owner?: Owner | null) {
  const ctx = useRoomCtx();
  const r = useMaterials(ctx.groupId);
  const base = owner !== undefined ? owner : ctx.space.kind === "personal" ? ctx.space.owner : null;
  const scoped = ctx.stageModes.generate === "individual" && base;
  const materials = useMemo(
    () => (r.materials && scoped ? r.materials.filter((m) => !m.author || m.author.id === base.id) : r.materials),
    [r.materials, scoped, base],
  );
  return { ...r, materials, all: r.materials, scopedTo: scoped ? base : null };
}
