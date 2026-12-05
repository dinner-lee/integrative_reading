"use client";

import { useClient } from "@liveblocks/react/suspense";
import { getYjsProviderForRoom } from "@liveblocks/yjs";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type * as Y from "yjs";
import { api } from "@/lib/client/api";
import { STAGE_COLORS } from "@/lib/colors";
import { colorFor, GROUP_DRAFT_FIELD, groupRoomId, personalRoomId, studentDraftField } from "@/lib/rooms";
import { STAGES, type StageKey } from "@/lib/stages";
import { clsx } from "../ui";
import { LiveProviders } from "../workspace/LiveProviders";
import type { Board } from "../workspace/Space";
import { initialStorage } from "../workspace/storage";
import type { Material } from "../workspace/types";
import { useClassroom } from "./ClassroomContext";

/**
 * 대시보드의 '실시간 작업 내용'. 모둠 화면을 열지 않고도 학생이 단계마다 무엇을 쓰고 있는지 본다.
 * - 계획·묶음·선정·개요와 지금 누가 어느 단계에 있는지는 Liveblocks 방을 읽기만 하며 바로바로 바뀐다.
 * - 글(표현하기)은 편집기의 Yjs 문서를 직접 읽어 입력하는 대로 보인다.
 * - 자료 목록은 20초마다 서버에서 받는다.
 * 개별 단계는 모둠원 개인 공간을 함께 읽어 학생마다 한 줄씩 보여 준다.
 */
export function LiveWork() {
  return (
    <LiveProviders>
      <LiveWorkInner />
    </LiveProviders>
  );
}

type Member = { id: string; name: string };
type Person = { userId: string; name: string; role: string; stage: string | null };
type RoomLive = { board: Board | null; others: Person[]; drafts: Record<string, string> };

function LiveWorkInner() {
  const { classroomId, c, groups, students } = useClassroom();
  const teams = groups
    .map((g) => ({ id: g.id, name: g.name, members: students.filter((s) => s.groupId === g.id).map((s) => ({ id: s.id, name: s.name })) }))
    .filter((g) => g.members.length);
  const materials = useGroupMaterials(teams.map((g) => g.id));
  if (!teams.length) return <p className="text-sm text-ink-3">모둠에 배정된 학생이 없습니다.</p>;
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      {teams.map((g) => (
        <GroupCard key={g.id} classroomId={classroomId} group={g} materials={materials[g.id] ?? null} modes={c.stageModes} writingMode={c.writingMode} />
      ))}
    </div>
  );
}

/** 모둠마다 자료 목록(최근 순)을 20초마다 받는다 */
function useGroupMaterials(groupIds: string[]) {
  const key = groupIds.join(",");
  const [map, setMap] = useState<Record<string, Material[]>>({});
  useEffect(() => {
    const ids = key ? key.split(",") : [];
    let alive = true;
    const load = () =>
      ids.forEach((id) =>
        api<{ materials: Material[] }>(`/api/materials?groupId=${id}`)
          .then((r) => alive && setMap((m) => ({ ...m, [id]: r.materials })))
          .catch(() => {}),
      );
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), 20000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [key]);
  return map;
}

/** 방 하나를 읽기만 하며 Storage·접속자·(fields가 있으면) 편집기 글을 실시간으로 받는다 */
function useRoomLive(roomId: string, fields: string[]): RoomLive {
  const client = useClient();
  const fkey = fields.join("|");
  const [live, setLive] = useState<RoomLive>({ board: null, others: [], drafts: {} });
  useEffect(() => {
    const fieldList = fkey ? fkey.split("|") : [];
    const { room, leave } = client.enterRoom(roomId, { initialPresence: { stage: null, focus: null }, initialStorage });
    let alive = true;
    const cleanups: (() => void)[] = [];
    room
      .getStorage()
      .then(({ root }) => {
        if (!alive) return;
        const push = () => setLive((l) => ({ ...l, board: root.toJSON() as unknown as Board }));
        push();
        cleanups.push(room.subscribe(root, push, { isDeep: true }));
      })
      .catch(() => {});
    const readOthers = () =>
      setLive((l) => ({
        ...l,
        others: room.getOthers().map((o) => ({ userId: o.id ?? "", name: String(o.info?.name ?? ""), role: String(o.info?.role ?? ""), stage: o.presence.stage })),
      }));
    readOthers();
    cleanups.push(room.subscribe("others", readOthers));
    if (fieldList.length) {
      const provider = getYjsProviderForRoom(room);
      const doc = provider.getYDoc();
      const read = () => setLive((l) => ({ ...l, drafts: Object.fromEntries(fieldList.map((f) => [f, fragmentText(doc.getXmlFragment(f))])) }));
      read();
      doc.on("update", read);
      provider.on("sync", read);
      cleanups.push(() => {
        doc.off("update", read);
        provider.off("sync", read);
      });
    }
    return () => {
      alive = false;
      cleanups.forEach((f) => f());
      leave();
    };
  }, [client, roomId, fkey]);
  return live;
}

const BLOCKS = new Set(["paragraph", "heading", "listItem", "blockquote", "codeBlock"]);
/** 편집기(ProseMirror) Yjs 조각을 줄글로 */
function fragmentText(f: Y.XmlFragment) {
  const out: string[] = [];
  const walk = (n: unknown) => {
    const node = n as { toDelta?: () => { insert: unknown }[]; nodeName?: string; toArray?: () => unknown[] };
    if (typeof node.toDelta === "function") {
      out.push(node.toDelta().map((d) => (typeof d.insert === "string" ? d.insert : "")).join(""));
    } else if (typeof node.toArray === "function") {
      node.toArray().forEach(walk);
      if (node.nodeName && BLOCKS.has(node.nodeName)) out.push("\n");
    }
  };
  f.toArray().forEach(walk);
  return out.join("").replace(/\n{2,}/g, "\n").trim();
}

/* ───────── 모둠 카드 ───────── */

type Modes = ReturnType<typeof useClassroom>["c"]["stageModes"];

function GroupCard({
  classroomId,
  group,
  materials,
  modes,
  writingMode,
}: {
  classroomId: string;
  group: { id: string; name: string; members: Member[] };
  materials: Material[] | null;
  modes: Modes;
  writingMode: "group" | "individual" | "both";
}) {
  const fields = [...(writingMode !== "individual" ? [GROUP_DRAFT_FIELD] : []), ...(writingMode !== "group" ? group.members.map((m) => studentDraftField(m.id)) : [])];
  const main = useRoomLive(groupRoomId(classroomId, group.id), fields);
  const anyInd = modes.plan === "individual" || modes.generate === "individual" || modes.organize === "individual";
  const view = (stage: StageKey) => `/teacher/c/${classroomId}/g/${group.id}?stage=${stage}`;

  // 지금 이 모둠 방에 있는 학생과 그 단계 (선생님·대시보드 연결은 빼고, 단계가 있는 연결을 앞세움)
  const where = useMemo(() => {
    const m = new Map<string, string | null>();
    for (const o of main.others) {
      if (o.role === "teacher" || !o.userId.startsWith("s:")) continue;
      const id = o.userId.slice(2);
      if (!m.has(id) || (!m.get(id) && o.stage)) m.set(id, o.stage);
    }
    return m;
  }, [main.others]);
  const at = (stage: StageKey) => group.members.filter((mb) => where.get(mb.id) === stage);

  return (
    <article className="rounded-2xl bg-surface p-4 shadow-[0_0_0_1px_var(--line)]" aria-label={`${group.name} 실시간 작업 내용`}>
      <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <h3 className="text-[15px] font-bold">{group.name}</h3>
        <ul className="flex flex-wrap items-center gap-1.5">
          {group.members.map((mb) => {
            const st = where.get(mb.id);
            const on = where.has(mb.id);
            const label = st ? STAGES.find((s) => s.key === st)?.short : null;
            return (
              <li key={mb.id} className={clsx("flex items-center gap-1 rounded-full py-0.5 pl-1 pr-2 text-[12px]", on ? "bg-paper-2 text-ink" : "text-ink-3")} title={on ? `${mb.name}: ${label ?? "접속 중"}` : `${mb.name}: 접속 안 함`}>
                <span className="h-2 w-2 rounded-full" style={{ background: on ? (st ? STAGE_COLORS[st] : "var(--ok)") : "var(--line-strong)" }} aria-hidden />
                {mb.name}
                {label ? <span className="text-ink-3">· {label}</span> : null}
              </li>
            );
          })}
        </ul>
        <Link href={`/teacher/c/${classroomId}/g/${group.id}`} target="_blank" className="ml-auto inline-flex items-center gap-1 text-[12.5px] text-accent hover:underline">
          화면 보기 <ExternalLink size={12} />
        </Link>
      </header>

      {anyInd ? (
        <PersonalLines classroomId={classroomId} group={group} modes={modes} groupBoard={main.board} materials={materials} at={at} view={view} />
      ) : (
        <dl className="space-y-2">
          <PlanLine board={main.board} at={at("plan")} href={view("plan")} />
          <CollectLine list={materials} at={at("collect")} href={view("collect")} />
          <AnalyzeLine board={main.board} at={at("analyze")} href={view("analyze")} />
          <OrganizeLine board={main.board} at={at("organize")} href={view("organize")} />
        </dl>
      )}
      <dl className="mt-2">
        <WriteLine drafts={main.drafts} members={group.members} writingMode={writingMode} at={at("write")} href={view("write")} />
      </dl>
    </article>
  );
}

/** 개별 단계가 있으면: 모둠으로 하는 단계는 모둠 값, 개별로 하는 단계는 학생마다 */
function PersonalLines({
  classroomId,
  group,
  modes,
  groupBoard,
  materials,
  at,
  view,
}: {
  classroomId: string;
  group: { id: string; members: Member[] };
  modes: Modes;
  groupBoard: Board | null;
  materials: Material[] | null;
  at: (s: StageKey) => Member[];
  view: (s: StageKey) => string;
}) {
  return (
    <dl className="space-y-2">
      {modes.plan === "group" ? <PlanLine board={groupBoard} at={at("plan")} href={view("plan")} /> : null}
      {modes.generate === "group" ? (
        <>
          <CollectLine list={materials} at={at("collect")} href={view("collect")} />
          <AnalyzeLine board={groupBoard} at={at("analyze")} href={view("analyze")} />
        </>
      ) : null}
      {modes.organize === "group" ? <OrganizeLine board={groupBoard} at={at("organize")} href={view("organize")} /> : null}
      <div className="space-y-1.5 rounded-xl bg-paper-2/60 p-2.5">
        {group.members.map((m) => (
          <MemberLines key={m.id} classroomId={classroomId} groupId={group.id} member={m} modes={modes} materials={materials} at={at} view={view} />
        ))}
      </div>
    </dl>
  );
}

function MemberLines({
  classroomId,
  groupId,
  member,
  modes,
  materials,
  at,
  view,
}: {
  classroomId: string;
  groupId: string;
  member: Member;
  modes: Modes;
  materials: Material[] | null;
  at: (s: StageKey) => Member[];
  view: (s: StageKey) => string;
}) {
  const live = useRoomLive(personalRoomId(classroomId, groupId, member.id), []);
  const mine = (materials ?? null) && (materials ?? []).filter((m) => m.author?.id === member.id);
  const here = (s: StageKey) => at(s).filter((x) => x.id === member.id);
  return (
    <div>
      <p className="mb-1 flex items-center gap-1.5 text-[12.5px] font-semibold">
        <span className="h-2 w-2 rounded-full" style={{ background: colorFor(member.id) }} aria-hidden />
        {member.name}
      </p>
      <dl className="space-y-1.5 pl-3.5">
        {modes.plan === "individual" ? <PlanLine board={live.board} at={here("plan")} href={view("plan")} /> : null}
        {modes.generate === "individual" ? (
          <>
            <CollectLine list={mine} at={here("collect")} href={view("collect")} />
            <AnalyzeLine board={live.board} at={here("analyze")} href={view("analyze")} />
          </>
        ) : null}
        {modes.organize === "individual" ? <OrganizeLine board={live.board} at={here("organize")} href={view("organize")} /> : null}
      </dl>
    </div>
  );
}

/* ───────── 단계 한 줄 ───────── */

function Line({ stage, at, href, children }: { stage: StageKey; at: Member[]; href: string; children: React.ReactNode }) {
  const s = STAGES.find((x) => x.key === stage)!;
  return (
    <div className="grid grid-cols-[4.2rem_1fr] gap-x-2 text-[13px] leading-snug">
      <dt>
        <Link href={href} target="_blank" className="inline-flex items-center gap-1.5 font-semibold text-ink-2 hover:text-accent" title={`${s.label} 화면 보기`}>
          <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: STAGE_COLORS[stage] }} aria-hidden />
          {s.short}
        </Link>
        {at.length ? (
          <span className="mt-0.5 flex flex-wrap gap-0.5" aria-label={`지금 ${s.label}: ${at.map((m) => m.name).join(", ")}`}>
            {at.map((m) => (
              <span key={m.id} className="rounded-full px-1 text-[10.5px] font-bold text-white" style={{ background: colorFor(m.id) }} title={`${m.name} 지금 이 단계`}>
                {m.name.slice(-2)}
              </span>
            ))}
          </span>
        ) : null}
      </dt>
      <dd className="min-w-0 text-ink">{children}</dd>
    </div>
  );
}

const Empty = ({ children = "아직 없음" }: { children?: React.ReactNode }) => <span className="text-ink-3">{children}</span>;

function PlanLine({ board, at, href }: { board: Board | null; at: Member[]; href: string }) {
  const p = board?.plan;
  return (
    <Line stage="plan" at={at} href={href}>
      {p && (p.topic || p.purpose || p.audience) ? (
        <span className="block space-y-0.5">
          <span className="block truncate">
            <b className="font-semibold">{p.topic || "화제 없음"}</b>
            {p.format ? <span className="text-ink-3"> · {p.format}</span> : null}
          </span>
          {p.purpose ? <span className="block truncate text-ink-2">목적: {p.purpose}</span> : null}
          {p.audience ? <span className="block truncate text-ink-2">독자: {p.audience}</span> : null}
        </span>
      ) : (
        <Empty />
      )}
    </Line>
  );
}

function CollectLine({ list, at, href }: { list: Material[] | null; at: Member[]; href: string }) {
  const recent = [...(list ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3);
  return (
    <Line stage="collect" at={at} href={href}>
      {list === null ? (
        <Empty>불러오는 중…</Empty>
      ) : list.length === 0 ? (
        <Empty>자료 없음</Empty>
      ) : (
        <span className="block truncate">
          <b className="font-semibold tabular-nums">{list.length}개</b>
          <span className="text-ink-2"> · 최근 {recent.map((m) => m.title).join(" / ")}</span>
        </span>
      )}
    </Line>
  );
}

function AnalyzeLine({ board, at, href }: { board: Board | null; at: Member[]; href: string }) {
  const clusters = board?.clusters ?? [];
  const ds = Object.values(board?.decisions ?? {});
  const n = (s: string) => ds.filter((d) => d.status === s).length;
  return (
    <Line stage="analyze" at={at} href={href}>
      {clusters.length ? (
        <span className="block">
          <span className="flex flex-wrap gap-1">
            {clusters.slice(0, 5).map((cl) => (
              <span key={cl.id} className="rounded-full bg-paper-2 px-2 py-px text-[12px]">
                {cl.name.trim() || <i className="text-ink-3">이름 없음</i>} <span className="text-ink-3">{cl.materialIds.length}</span>
              </span>
            ))}
            {clusters.length > 5 ? <span className="text-[12px] text-ink-3">외 {clusters.length - 5}</span> : null}
          </span>
          <span className="mt-1 block text-[12.5px] text-ink-2">
            선정 <b className="text-ok">{n("selected")}</b> · 보류 <b className="text-warn">{n("hold")}</b> · 제외 <b className="text-bad">{n("excluded")}</b>
          </span>
        </span>
      ) : (
        <Empty>채택한 분석 없음</Empty>
      )}
    </Line>
  );
}

function OrganizeLine({ board, at, href }: { board: Board | null; at: Member[]; href: string }) {
  const outline = board?.outline ?? [];
  const used = outline.some((s) => s.materialIds.length || s.point.trim());
  return (
    <Line stage="organize" at={at} href={href}>
      {outline.length && used ? (
        <span className="block truncate">
          {outline.map((s, i) => (
            <span key={s.id}>
              {i ? <span className="text-ink-3"> · </span> : null}
              {s.title}
              <span className="text-ink-3">({s.materialIds.length})</span>
            </span>
          ))}
        </span>
      ) : (
        <Empty>아직 비어 있음</Empty>
      )}
    </Line>
  );
}

/** 방금 쓴 곳이 보이도록 글의 마지막 몇 줄 */
const lastLines = (t: string, n = 3) => {
  const lines = t.split("\n").map((l) => l.trim()).filter(Boolean);
  return { lines: lines.slice(-n), more: lines.length > n };
};

function WriteLine({ drafts, members, writingMode, at, href }: { drafts: Record<string, string>; members: Member[]; writingMode: string; at: Member[]; href: string }) {
  const docs = [
    ...(writingMode !== "individual" ? [{ key: GROUP_DRAFT_FIELD, label: "모둠 글" }] : []),
    ...(writingMode !== "group" ? members.map((m) => ({ key: studentDraftField(m.id), label: m.name })) : []),
  ];
  const any = docs.some((d) => drafts[d.key]);
  return (
    <Line stage="write" at={at} href={href}>
      {any ? (
        <span className="block space-y-1">
          {docs
            .filter((d) => drafts[d.key])
            .map((d) => (
              <span key={d.key} className="block">
                <span className="text-[12px] font-semibold text-ink-2">
                  {d.label} <span className="font-normal text-ink-3">{drafts[d.key].replace(/\s/g, "").length.toLocaleString()}자</span>
                </span>
                {(() => {
                  const { lines, more } = lastLines(drafts[d.key]);
                  return (
                    <span className="block text-ink-2">
                      {more ? <span className="block text-ink-3">…</span> : null}
                      {lines.map((l, i) => (
                        <span key={i} className={clsx("block truncate", i === lines.length - 1 && "text-ink")}>
                          {l}
                        </span>
                      ))}
                    </span>
                  );
                })()}
              </span>
            ))}
        </span>
      ) : (
        <Empty>아직 쓴 글 없음</Empty>
      )}
    </Line>
  );
}
