"use client";

import { useClient } from "@liveblocks/react/suspense";
import { getYjsProviderForRoom } from "@liveblocks/yjs";
import { ExternalLink, History } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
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
/** 학생 한 명의 접속·활동 칸 (대시보드의 활동 기록에서 계산해 넘겨준다) */
export type StudentMeta = {
  status: ReactNode;
  /** 상태 칸에 마우스를 올리면 보일 자세한 내용 (첫 접속, 마지막 활동 등) */
  statusTitle: string;
  time: ReactNode;
  inactive: ReactNode;
  flags: ReactNode;
  onOpen: () => void;
};

/** 학생별 현황: 접속·활동 칸과 단계별 작업 내용을 한 표에 */
export function LiveWork({ meta }: { meta: Record<string, StudentMeta> }) {
  return (
    <LiveProviders>
      <LiveWorkInner meta={meta} />
    </LiveProviders>
  );
}

type Member = { id: string; name: string };
type Person = { userId: string; name: string; role: string; stage: string | null };
type RoomLive = { board: Board | null; others: Person[]; drafts: Record<string, string> };

function LiveWorkInner({ meta }: { meta: Record<string, StudentMeta> }) {
  const { classroomId, c, groups, students } = useClassroom();
  const unassigned = students.filter((s) => !s.groupId).map((s) => ({ id: s.id, name: s.name }));
  const teams = [
    ...groups.map((g) => ({ id: g.id, name: g.name, members: students.filter((s) => s.groupId === g.id).map((s) => ({ id: s.id, name: s.name })) })),
    // 모둠이 없는 학생도 접속 상태는 보이게 (작업 내용 칸은 비움)
    { id: "", name: "모둠 없음", members: unassigned },
  ].filter((g) => g.members.length);
  const materials = useGroupMaterials(teams.map((g) => g.id).filter(Boolean));
  const cols = columnsFor(c.stageModes, c.writingMode);
  if (!teams.length) return <p className="text-sm text-ink-3">등록된 학생이 없습니다.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="w-full min-w-[1240px] table-fixed border-collapse text-[12.5px] leading-snug [&_td]:border [&_td]:border-line [&_th]:border [&_th]:border-line" aria-label="학생별 현황">
        <colgroup>
          <col className="w-[4.5rem]" />
          <col className="w-[6.2rem]" />
          <col className="w-[7.4rem]" />
          <col className="w-[3.4rem]" />
          <col className="w-[7.6rem]" />
          {cols.map((col) => (
            <col key={col.key} />
          ))}
          <col className="w-[6.5rem]" />
          <col className="w-[2rem]" />
        </colgroup>
        <thead className="sticky top-0 z-[1] bg-paper-2 text-[12px] text-ink-2">
          <tr>
            <th className="px-2 py-1 text-left font-semibold">모둠</th>
            <th className="px-2 py-1 text-left font-semibold">학생</th>
            <th className="px-2 py-1 text-left font-semibold">상태</th>
            <th className="whitespace-nowrap px-2 py-1 text-left font-semibold">접속</th>
            <th className="truncate px-2 py-1 text-left font-semibold" title="비활성 시간: 화면 숨김 · 다른 창 · 입력 없음">
              비활성
            </th>
            {cols.map((col) => (
              <th
                key={col.key}
                className="truncate px-2 py-1 text-left font-semibold"
                title={`${col.label} · ${col.scope === "group" ? "모둠으로 하는 단계(모둠 칸 하나)" : "개별로 하는 단계(학생마다)"}${col.key === "analyze" ? " · 분석 횟수 · 선정/보류/제외 · 묶음" : ""}`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-sm" style={{ background: STAGE_COLORS[col.stage] }} aria-hidden />
                  {col.label}
                  <span className="font-normal text-ink-3">{col.scope === "group" ? "모둠" : "개별"}</span>
                </span>
              </th>
            ))}
            <th className="px-2 py-1 text-left font-semibold">주의</th>
            <th className="px-1 py-1" aria-label="기록" />
          </tr>
        </thead>
        <tbody>
          {teams.map((g) => (
            <GroupRows key={g.id || "none"} classroomId={classroomId} group={g} materials={g.id ? (materials[g.id] ?? null) : []} cols={cols} writingMode={c.writingMode} anyPersonal={!!g.id && cols.some((x) => x.scope === "individual" && x.key !== "writeMine")} meta={meta} />
          ))}
        </tbody>
      </table>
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
    // 방 id가 비어 있으면(개별 단계가 없어 개인 공간을 열 필요가 없을 때) 연결하지 않는다
    if (!roomId) return undefined;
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

/* ───────── 표: 열 정의 ───────── */

type Modes = ReturnType<typeof useClassroom>["c"]["stageModes"];
type ColKey = "plan" | "collect" | "analyze" | "organize" | "writeGroup" | "writeMine";
type Col = { key: ColKey; stage: StageKey; label: string; scope: "group" | "individual" };

/** 단계마다 한 열. 모둠으로 하는 단계는 모둠의 학생 줄을 합친 칸, 개별 단계는 학생마다 칸. 표현하기가 '둘 다'면 모둠 글·개인 글 두 열 */
function columnsFor(m: Modes, writingMode: "group" | "individual" | "both"): Col[] {
  const scope = (v: "group" | "individual") => v;
  const cols: Col[] = [
    { key: "plan", stage: "plan", label: "계획", scope: scope(m.plan) },
    { key: "collect", stage: "collect", label: "수집", scope: scope(m.generate) },
    { key: "analyze", stage: "analyze", label: "분석", scope: scope(m.generate) },
    { key: "organize", stage: "organize", label: "조직", scope: scope(m.organize) },
  ];
  if (writingMode !== "individual") cols.push({ key: "writeGroup", stage: "write", label: "표현", scope: "group" });
  if (writingMode !== "group") cols.push({ key: "writeMine", stage: "write", label: writingMode === "both" ? "개인 글" : "표현", scope: "individual" });
  return cols;
}

/* ───────── 표: 모둠 하나의 줄들 ───────── */

function GroupRows({
  classroomId,
  group,
  materials,
  cols,
  writingMode,
  anyPersonal,
  meta,
}: {
  classroomId: string;
  group: { id: string; name: string; members: Member[] };
  materials: Material[] | null;
  cols: Col[];
  writingMode: "group" | "individual" | "both";
  anyPersonal: boolean;
  meta: Record<string, StudentMeta>;
}) {
  const fields = [...(writingMode !== "individual" ? [GROUP_DRAFT_FIELD] : []), ...(writingMode !== "group" ? group.members.map((m) => studentDraftField(m.id)) : [])];
  const main = useRoomLive(group.id ? groupRoomId(classroomId, group.id) : "", fields);
  const { progress } = useClassroom();
  const prog = progress?.find((p) => p.id === group.id);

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

  const view = (stage?: StageKey) => `/teacher/c/${classroomId}/g/${group.id}${stage ? `?stage=${stage}` : ""}`;
  return (
    <>
      {group.members.map((mb, i) => (
        <MemberRow
          key={mb.id}
          classroomId={classroomId}
          groupId={group.id}
          groupName={group.name}
          member={mb}
          index={i}
          rows={group.members.length}
          cols={cols}
          groupBoard={main.board}
          drafts={main.drafts}
          materials={materials}
          stageNow={where.get(mb.id)}
          online={where.has(mb.id)}
          presentAt={(stage) => group.members.filter((x) => where.get(x.id) === stage)}
          view={view}
          personal={anyPersonal}
          meta={meta[mb.id]}
          noGroup={!group.id}
          groupRuns={prog?.group.runs ?? 0}
          myRuns={prog?.members.find((x) => x.id === mb.id)?.runs ?? 0}
        />
      ))}
    </>
  );
}

function MemberRow({
  classroomId,
  groupId,
  groupName,
  member,
  index,
  rows,
  cols,
  groupBoard,
  drafts,
  materials,
  stageNow,
  online,
  presentAt,
  view,
  personal,
  meta,
  noGroup,
  groupRuns,
  myRuns,
}: {
  classroomId: string;
  groupId: string;
  groupName: string;
  member: Member;
  index: number;
  rows: number;
  cols: Col[];
  groupBoard: Board | null;
  drafts: Record<string, string>;
  materials: Material[] | null;
  stageNow: string | null | undefined;
  online: boolean;
  presentAt: (stage: StageKey) => Member[];
  view: (stage?: StageKey) => string;
  personal: boolean;
  meta: StudentMeta | undefined;
  noGroup: boolean;
  groupRuns: number;
  myRuns: number;
}) {
  // 개별 단계가 있을 때만 이 학생의 개인 공간을 연다
  const mine = useRoomLive(personal ? personalRoomId(classroomId, groupId, member.id) : "", []);
  const first = index === 0;
  const stageLabel = stageNow ? STAGES.find((s) => s.key === stageNow)?.short : null;
  return (
    <tr className={clsx("align-top", first && "[&>td]:border-t-2 [&>td]:border-t-line-strong")}>
      {first ? (
        <td rowSpan={rows} className="whitespace-nowrap bg-paper-2/60 px-2 py-1 font-semibold">
          <span className="flex items-center gap-1">
            {groupName}
            {noGroup ? null : <Link href={view()} target="_blank" className="text-ink-3 hover:text-accent" aria-label={`${groupName} 화면 보기`} title={`${groupName} 화면 보기`}>
              <ExternalLink size={11} />
            </Link>}
          </span>
        </td>
      ) : null}
      <td className="px-2 py-1">
        <span className="flex items-center gap-1.5 whitespace-nowrap" title={online ? `${member.name}: ${stageLabel ? `${stageLabel} 중` : "접속 중"}` : `${member.name}: 접속 안 함`}>
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: online ? (stageNow ? STAGE_COLORS[stageNow] : "var(--ok)") : "var(--line-strong)" }} aria-hidden />
          <button type="button" onClick={meta?.onOpen} className={clsx("truncate font-medium hover:text-accent", !online && "text-ink-3")}>
            {member.name}
          </button>
          {online && stageLabel ? <span className="text-[11px] text-ink-3">{stageLabel}</span> : null}
          <span className="sr-only">{online ? (stageLabel ? `${stageLabel} 중` : "접속 중") : "접속 안 함"}</span>
        </span>
      </td>
      <td className="truncate px-2 py-1" title={meta?.statusTitle}>
        {meta ? meta.status : <Dim />}
      </td>
      <td className="whitespace-nowrap px-2 py-1 tabular-nums">{meta ? meta.time : <Dim />}</td>
      <td className="overflow-hidden whitespace-nowrap px-2 py-1 tabular-nums">{meta ? meta.inactive : <Dim />}</td>
      {cols.map((col) => {
        if (noGroup) return <td key={col.key} className="px-2 py-1"><Dim /></td>;
        if (col.scope === "group") {
          if (!first) return null;
          const here = presentAt(col.stage);
          return (
            <Cell key={col.key} rowSpan={rows} href={view(col.stage)} present={here}>
              {cellFor(col.key, { board: groupBoard, materials, draft: drafts[GROUP_DRAFT_FIELD] ?? "", runs: groupRuns })}
            </Cell>
          );
        }
        const board = col.key === "writeMine" ? null : mine.board;
        const list = materials ? materials.filter((m) => m.author?.id === member.id) : null;
        return (
          <Cell key={col.key} href={view(col.stage)} active={stageNow === col.stage} color={STAGE_COLORS[col.stage]}>
            {cellFor(col.key, { board, materials: list, draft: drafts[studentDraftField(member.id)] ?? "", runs: myRuns })}
          </Cell>
        );
      })}
      <td className="max-w-0 px-2 py-1">{meta?.flags ?? null}</td>
      <td className="px-1 py-0 text-center align-middle">
        {meta ? (
          <button type="button" onClick={meta.onOpen} className="pressable inline-flex h-5 w-5 items-center justify-center rounded text-ink-3 hover:bg-paper-2 hover:text-ink" aria-label={`${member.name} 오늘 기록`} title="오늘 기록">
            <History size={13} />
          </button>
        ) : null}
      </td>
    </tr>
  );
}

/** 표 칸 하나. 지금 이 단계에 있는 학생의 칸은 단계 색 왼쪽 줄로, 합친 칸은 지금 있는 학생 머리글자로 표시 */
function Cell({ children, rowSpan, href, active, color, present }: { children: React.ReactNode; rowSpan?: number; href: string; active?: boolean; color?: string; present?: Member[] }) {
  return (
    <td rowSpan={rowSpan} className={clsx("group/cell relative max-w-0 px-2 py-1", active && "bg-accent-soft/40")} style={active ? { boxShadow: `inset 3px 0 0 ${color}` } : undefined}>
      {present?.length ? (
        <span className="float-right ml-1 flex gap-0.5 leading-none" aria-label={`지금 이 단계: ${present.map((m) => m.name).join(", ")}`}>
          {present.map((m) => (
            <span key={m.id} className="rounded-full px-1 text-[10px] font-bold leading-[15px] text-white" style={{ background: colorFor(m.id) }} title={`${m.name} 지금 이 단계`}>
              {m.name.slice(-2)}
            </span>
          ))}
        </span>
      ) : null}
      {children}
      <Link href={href} target="_blank" className="absolute right-0.5 top-1/2 hidden -translate-y-1/2 rounded bg-surface p-0.5 text-ink-3 hover:text-accent group-hover/cell:block" aria-label="이 단계 화면 보기" title="이 단계 화면 보기">
        <ExternalLink size={11} />
      </Link>
    </td>
  );
}

const Dim = ({ children = "—" }: { children?: React.ReactNode }) => <span className="text-ink-3">{children}</span>;

const one = "block truncate";

/** 열마다 칸 내용: 한 줄로, 자세한 것은 마우스를 올리면 */
function cellFor(key: ColKey, d: { board: Board | null; materials: Material[] | null; draft: string; runs: number }) {
  switch (key) {
    case "plan": {
      const p = d.board?.plan;
      if (!p || !(p.topic || p.purpose || p.audience)) return <Dim />;
      return (
        <span className={one} title={[p.topic && `화제: ${p.topic}`, p.format && `형식: ${p.format}`, p.purpose && `목적: ${p.purpose}`, p.audience && `독자: ${p.audience}`].filter(Boolean).join("\n")}>
          <b className="font-semibold">{p.topic || "화제 없음"}</b>
          {p.format ? <span className="text-ink-3"> · {p.format}</span> : null}
          {p.purpose ? <span className="text-ink-2"> · {p.purpose}</span> : null}
        </span>
      );
    }
    case "collect": {
      if (d.materials === null) return <Dim>…</Dim>;
      if (!d.materials.length) return <Dim>0</Dim>;
      const recent = [...d.materials].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return (
        <span className={one} title={recent.map((m) => `· ${m.title}`).join("\n")}>
          <b className="font-semibold tabular-nums">{d.materials.length}</b>
          <span className="text-ink-2"> · {recent[0].title}</span>
        </span>
      );
    }
    case "analyze": {
      const cls = d.board?.clusters ?? [];
      const ds = Object.values(d.board?.decisions ?? {});
      const n = (st: string) => ds.filter((x) => x.status === st).length;
      if (!cls.length) return d.runs ? <span className={one}><b className="font-semibold tabular-nums">{d.runs}회</b><span className="text-ink-3"> · 채택 전</span></span> : <Dim />;
      const names = cls.map((c) => `${c.name.trim() || "이름 없음"}(${c.materialIds.length})`).join(" · ");
      return (
        <span className={clsx(one, "tabular-nums")} title={`분석 ${d.runs}회 · 묶음 ${cls.length}: ${names}\n선정 ${n("selected")} · 보류 ${n("hold")} · 제외 ${n("excluded")}`}>
          <span className="text-ink-3">{d.runs}회 · </span>
          <b className="font-semibold text-ok">{n("selected")}</b>
          <span className="text-ink-3">/</span>
          <b className="font-semibold text-warn">{n("hold")}</b>
          <span className="text-ink-3">/</span>
          <b className="font-semibold text-bad">{n("excluded")}</b>
          <span className="text-ink-2"> · {names}</span>
        </span>
      );
    }
    case "organize": {
      const ol = d.board?.outline ?? [];
      if (!ol.length || !ol.some((s) => s.materialIds.length || s.point.trim())) return <Dim />;
      return (
        <span className={clsx(one, "tabular-nums")} title={ol.map((s) => `${s.title}: 자료 ${s.materialIds.length}${s.point ? ` · ${s.point}` : ""}`).join("\n")}>
          {ol.map((s, i) => (
            <span key={s.id}>
              {i ? <span className="text-ink-3"> · </span> : null}
              {s.title}
              <span className={s.materialIds.length ? "font-semibold text-ink" : "text-ink-3"}>({s.materialIds.length})</span>
            </span>
          ))}
        </span>
      );
    }
    default: {
      const t = d.draft.trim();
      if (!t) return <Dim />;
      const lines = t.split("\n").map((l) => l.trim()).filter(Boolean);
      return (
        <span className={one} title={lines.slice(-8).join("\n")}>
          <b className="font-semibold tabular-nums">{t.replace(/\s/g, "").length.toLocaleString()}자</b>
          <span className="text-ink-2"> · {lines[lines.length - 1]}</span>
        </span>
      );
    }
  }
}
