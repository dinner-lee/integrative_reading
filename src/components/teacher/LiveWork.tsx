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
  const cols = columnsFor(c.stageModes, c.writingMode);
  if (!teams.length) return <p className="text-sm text-ink-3">모둠에 배정된 학생이 없습니다.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="w-full min-w-[1180px] table-fixed border-collapse text-[12.5px] leading-snug [&_td]:border [&_td]:border-line [&_th]:border [&_th]:border-line" aria-label="실시간 작업 내용">
        <colgroup>
          <col className="w-[4.5rem]" />
          <col className="w-[6.5rem]" />
          {cols.map((col) => (
            <col key={col.key} className={col.width} />
          ))}
        </colgroup>
        <thead className="sticky top-0 z-[1] bg-paper-2 text-[12px] text-ink-2">
          <tr>
            <th className="px-2 py-1.5 text-left font-semibold">모둠</th>
            <th className="px-2 py-1.5 text-left font-semibold">학생</th>
            {cols.map((col) => (
              <th key={col.key} className="whitespace-nowrap px-2 py-1.5 text-left font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-sm" style={{ background: STAGE_COLORS[col.stage] }} aria-hidden />
                  {col.label}
                  <span className="font-normal text-ink-3">{col.scope === "group" ? "모둠" : "개별"}</span>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {teams.map((g) => (
            <GroupRows key={g.id} classroomId={classroomId} group={g} materials={materials[g.id] ?? null} cols={cols} writingMode={c.writingMode} anyPersonal={cols.some((x) => x.scope === "individual" && x.key !== "writeMine")} />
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
type Col = { key: ColKey; stage: StageKey; label: string; scope: "group" | "individual"; width: string };

/** 단계마다 한 열. 모둠으로 하는 단계는 모둠의 학생 줄을 합친 칸, 개별 단계는 학생마다 칸. 표현하기가 '둘 다'면 모둠 글·개인 글 두 열 */
function columnsFor(m: Modes, writingMode: "group" | "individual" | "both"): Col[] {
  const scope = (v: "group" | "individual") => v;
  const cols: Col[] = [
    { key: "plan", stage: "plan", label: "계획", scope: scope(m.plan), width: "w-[18%]" },
    { key: "collect", stage: "collect", label: "수집", scope: scope(m.generate), width: "w-[14%]" },
    { key: "analyze", stage: "analyze", label: "분석", scope: scope(m.generate), width: "w-[18%]" },
    { key: "organize", stage: "organize", label: "조직", scope: scope(m.organize), width: "w-[15%]" },
  ];
  if (writingMode !== "individual") cols.push({ key: "writeGroup", stage: "write", label: "표현", scope: "group", width: "w-[18%]" });
  if (writingMode !== "group") cols.push({ key: "writeMine", stage: "write", label: writingMode === "both" ? "표현(개인 글)" : "표현", scope: "individual", width: "w-[18%]" });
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
}: {
  classroomId: string;
  group: { id: string; name: string; members: Member[] };
  materials: Material[] | null;
  cols: Col[];
  writingMode: "group" | "individual" | "both";
  anyPersonal: boolean;
}) {
  const fields = [...(writingMode !== "individual" ? [GROUP_DRAFT_FIELD] : []), ...(writingMode !== "group" ? group.members.map((m) => studentDraftField(m.id)) : [])];
  const main = useRoomLive(groupRoomId(classroomId, group.id), fields);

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
}) {
  // 개별 단계가 있을 때만 이 학생의 개인 공간을 연다
  const mine = useRoomLive(personal ? personalRoomId(classroomId, groupId, member.id) : "", []);
  const first = index === 0;
  const stageLabel = stageNow ? STAGES.find((s) => s.key === stageNow)?.short : null;
  return (
    <tr className={clsx("align-top", first && "[&>td]:border-t-2 [&>td]:border-t-line-strong")}>
      {first ? (
        <td rowSpan={rows} className="whitespace-nowrap bg-paper-2/60 px-2 py-1.5 font-semibold">
          <span className="block">{groupName}</span>
          <Link href={view()} target="_blank" className="mt-0.5 inline-flex items-center gap-0.5 text-[11.5px] font-normal text-accent hover:underline" title={`${groupName} 화면 보기`}>
            보기 <ExternalLink size={11} />
          </Link>
        </td>
      ) : null}
      <td className="px-2 py-1.5">
        <span className="flex items-center gap-1.5 font-medium" title={online ? `${member.name}: ${stageLabel ?? "접속 중"}` : `${member.name}: 접속 안 함`}>
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: online ? (stageNow ? STAGE_COLORS[stageNow] : "var(--ok)") : "var(--line-strong)" }} aria-hidden />
          <span className={clsx("truncate", !online && "text-ink-3")}>{member.name}</span>
        </span>
        <span className="block whitespace-nowrap pl-3.5 text-[11.5px] text-ink-3">{online ? (stageLabel ? `${stageLabel} 중` : "접속 중") : "접속 안 함"}</span>
      </td>
      {cols.map((col) => {
        if (col.scope === "group") {
          if (!first) return null;
          const here = presentAt(col.stage);
          return (
            <Cell key={col.key} rowSpan={rows} href={view(col.stage)} present={here}>
              {cellFor(col.key, { board: groupBoard, materials, draft: drafts[GROUP_DRAFT_FIELD] ?? "" })}
            </Cell>
          );
        }
        const board = col.key === "writeMine" ? null : mine.board;
        const list = materials ? materials.filter((m) => m.author?.id === member.id) : null;
        return (
          <Cell key={col.key} href={view(col.stage)} active={stageNow === col.stage} color={STAGE_COLORS[col.stage]}>
            {cellFor(col.key, { board, materials: list, draft: drafts[studentDraftField(member.id)] ?? "" })}
          </Cell>
        );
      })}
    </tr>
  );
}

/** 표 칸 하나. 지금 이 단계에 있는 학생의 칸은 단계 색 왼쪽 줄로, 합친 칸은 지금 있는 학생 머리글자로 표시 */
function Cell({ children, rowSpan, href, active, color, present }: { children: React.ReactNode; rowSpan?: number; href: string; active?: boolean; color?: string; present?: Member[] }) {
  return (
    <td rowSpan={rowSpan} className={clsx("group/cell relative px-2 py-1.5", active && "bg-accent-soft/40")} style={active ? { boxShadow: `inset 3px 0 0 ${color}` } : undefined}>
      {present?.length ? (
        <span className="float-right ml-1 flex gap-0.5" aria-label={`지금 이 단계: ${present.map((m) => m.name).join(", ")}`}>
          {present.map((m) => (
            <span key={m.id} className="rounded-full px-1 text-[10px] font-bold leading-[15px] text-white" style={{ background: colorFor(m.id) }} title={`${m.name} 지금 이 단계`}>
              {m.name.slice(-2)}
            </span>
          ))}
        </span>
      ) : null}
      {children}
      <Link href={href} target="_blank" className="absolute right-1 bottom-1 hidden rounded p-0.5 text-ink-3 hover:text-accent group-hover/cell:block" aria-label="이 단계 화면 보기" title="이 단계 화면 보기">
        <ExternalLink size={11} />
      </Link>
    </td>
  );
}

const Dim = ({ children = "—" }: { children?: React.ReactNode }) => <span className="text-ink-3">{children}</span>;

/** 열마다 칸 내용 (두 줄 안팎) */
function cellFor(key: ColKey, d: { board: Board | null; materials: Material[] | null; draft: string }) {
  switch (key) {
    case "plan": {
      const p = d.board?.plan;
      if (!p || !(p.topic || p.purpose || p.audience)) return <Dim />;
      return (
        <span title={[p.topic && `화제: ${p.topic}`, p.format && `형식: ${p.format}`, p.purpose && `목적: ${p.purpose}`, p.audience && `독자: ${p.audience}`].filter(Boolean).join("\n")}>
          <span className="block truncate font-semibold">
            {p.topic || <Dim>화제 없음</Dim>}
            {p.format ? <span className="font-normal text-ink-3"> · {p.format}</span> : null}
          </span>
          <span className="block truncate text-ink-2">{p.purpose || p.audience || ""}</span>
        </span>
      );
    }
    case "collect": {
      if (d.materials === null) return <Dim>…</Dim>;
      if (!d.materials.length) return <Dim>0개</Dim>;
      const recent = [...d.materials].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return (
        <span title={recent.map((m) => `· ${m.title}`).join("\n")}>
          <span className="block font-semibold tabular-nums">{d.materials.length}개</span>
          <span className="block truncate text-ink-2">{recent.slice(0, 2).map((m) => m.title).join(" / ")}</span>
        </span>
      );
    }
    case "analyze": {
      const cls = d.board?.clusters ?? [];
      const ds = Object.values(d.board?.decisions ?? {});
      const n = (st: string) => ds.filter((x) => x.status === st).length;
      if (!cls.length) return <Dim />;
      const names = cls.map((c) => `${c.name.trim() || "이름 없음"}(${c.materialIds.length})`).join(" · ");
      return (
        <span title={names}>
          <span className="block truncate">
            <span className="text-ink-3">묶음 {cls.length}</span> {names}
          </span>
          <span className="block tabular-nums text-ink-2">
            선정 <b className="font-semibold text-ok">{n("selected")}</b> · 보류 <b className="font-semibold text-warn">{n("hold")}</b> · 제외 <b className="font-semibold text-bad">{n("excluded")}</b>
          </span>
        </span>
      );
    }
    case "organize": {
      const ol = d.board?.outline ?? [];
      if (!ol.length || !ol.some((s) => s.materialIds.length || s.point.trim())) return <Dim />;
      const placed = new Set(ol.flatMap((s) => s.materialIds)).size;
      const text = ol.map((s) => `${s.title}(${s.materialIds.length})`).join(" · ");
      return (
        <span title={ol.map((s) => `${s.title}: 자료 ${s.materialIds.length}${s.point ? ` · ${s.point}` : ""}`).join("\n")}>
          <span className="block tabular-nums">
            <span className="font-semibold">{ol.length}칸</span> <span className="text-ink-3">· 자료 {placed}</span>
          </span>
          <span className="block truncate text-ink-2">{text}</span>
        </span>
      );
    }
    default: {
      const t = d.draft.trim();
      if (!t) return <Dim />;
      const lines = t.split("\n").map((l) => l.trim()).filter(Boolean);
      return (
        <span title={lines.slice(-8).join("\n")}>
          <span className="block tabular-nums">
            <span className="font-semibold">{t.replace(/\s/g, "").length.toLocaleString()}자</span> <span className="text-ink-3">· {lines.length}문단</span>
          </span>
          <span className="block truncate text-ink-2">{lines[lines.length - 1]}</span>
        </span>
      );
    }
  }
}
