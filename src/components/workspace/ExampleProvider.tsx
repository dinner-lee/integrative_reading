"use client";

/*
 * 「예시 보기」 창의 가짜 공급자. 학생 화면 컴포넌트를 그대로 쓰되,
 * - Liveblocks 훅(live.ts)은 고정 예시 보드를 읽고 쓰기는 막는다.
 * - /api 요청은 이 창 안에서 가로채 예시 데이터로 답하고, 쓰기·로그는 서버로 보내지 않는다.
 * 예시 창은 따로 뜬 창(별도 window)이라 학생 화면의 fetch에는 영향이 없다.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { EXAMPLES } from "@/lib/scaffold-examples";
import { EXAMPLE_ME, EXAMPLE_MEMBERS, exampleBoard, exampleMatch, exampleMaterials, examplePhraseMap, exampleReflection, sentencesOf } from "@/lib/example-data";
import { DEFAULT_STAGE_MODES } from "@/lib/stages";
import { useToast } from "../toast";
import { RoomCtxProvider, userKey, type RoomCtx } from "./context";
import { ExampleLive, exampleClient, type ExampleLiveValue } from "./live";
import type { Material, Me } from "./types";

export const EXAMPLE_BLOCKED = "예시에서는 저장되지 않아요";
type Data = { ex: (typeof EXAMPLES)[number]; mats: Material[]; b: ReturnType<typeof exampleBoard>; live: ExampleLiveValue };
/** 가로채기가 지금 고른 예시를 읽는 자리 */
const latest: { data: Data | null } = { data: null };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** 이 창의 /api 요청을 가로챈다. 서버로 나가는 /api 요청은 0건 */
function installGuard(data: () => Data, blocked: () => void) {
  const w = window as Window & { __exampleGuard?: boolean };
  if (w.__exampleGuard) return;
  w.__exampleGuard = true;
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) return real(input, init);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const path = url.pathname;
    const { mats, ex, b } = data();
    if (path === "/api/events") return new Response(null, { status: 204 });
    if (path === "/api/match" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as { questions?: string[]; materialIds?: string[]; top?: number };
      const list = mats.filter((m) => !body.materialIds || body.materialIds.includes(m.id));
      return json({ results: (body.questions ?? []).map((q) => { const top = exampleMatch(q, list, body.top ?? 8); return { top, materials: Object.fromEntries(top.map((h) => [h.materialId, h])) }; }) });
    }
    if (path === "/api/phrase-map" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as { questions?: string[]; materialIds?: string[] };
      return json(examplePhraseMap(body.questions?.[0] ?? "", mats.filter((m) => !body.materialIds || body.materialIds.includes(m.id))));
    }
    if (path === "/api/evidence" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as { clusters?: { id: string; materialIds: string[] }[] };
      return json({ clusters: (body.clusters ?? []).map((c) => { const s = mats.filter((m) => c.materialIds.includes(m.id)).map((m) => ({ materialId: m.id, sentenceNo: 1, sentence: sentencesOf(m)[0], score: 0.6 })); return { id: c.id, sentences: s, resolved: s }; }) });
    }
    if (method === "GET") {
      if (path === "/api/materials") return json({ materials: mats });
      if (path === "/api/runs") return json({ runs: [] });
      if (path === "/api/analysis/defaults") return json({ stopwords: [], methods: ["tfidf_kmeans"], offline: false });
      if (path === "/api/reflection") return json({ answers: exampleReflection(ex, mats, b) });
      if (path === "/api/users") return json(url.searchParams.getAll("userIds").map(() => undefined));
      return json({ error: "예시에서는 쓸 수 없는 기능이에요" }, 403);
    }
    blocked();
    return json({ error: EXAMPLE_BLOCKED }, 403);
  };
  // 연구 로그(sendBeacon)도 보내지 않는다
  navigator.sendBeacon = () => true;
  // 다른 화면으로 가는 안쪽 링크(다른 모둠 보기 등)는 열지 않는다
  document.addEventListener(
    "click",
    (e) => {
      const a = (e.target as Element | null)?.closest?.("a[href^='/']");
      if (a && !a.getAttribute("href")?.startsWith("/workspace/example")) {
        e.preventDefault();
        e.stopPropagation();
        blocked();
      }
    },
    true,
  );
}

/** 예시 세트 하나로 학생 화면 컴포넌트를 채운다 */
export function ExampleProvider({ index, children }: { index: number; children: ReactNode }) {
  const toast = useToast();
  const last = useRef(0);
  const blocked = useCallback(() => {
    if (Date.now() - last.current < 1500) return;
    last.current = Date.now();
    toast({ message: `📖 ${EXAMPLE_BLOCKED}`, duration: 1800 });
  }, [toast]);
  const groupId = `example-${index}`;
  const value = useMemo(() => {
    const ex = EXAMPLES[index];
    const mats = exampleMaterials(ex, groupId);
    const b = exampleBoard(ex, mats);
    const live: ExampleLiveValue = {
      board: b,
      self: { id: userKey("student", EXAMPLE_ME.id), info: { name: EXAMPLE_ME.name, color: "#D97757", role: "student" }, presence: { stage: null, focus: null } },
      blocked,
      client: exampleClient(b),
    };
    return { ex, mats, b, live };
  }, [index, groupId, blocked]);
  // 레이아웃 효과는 자식의 데이터 요청(일반 효과)보다 먼저 돈다 → 첫 요청부터 가로챈다
  useLayoutEffect(() => {
    latest.data = value;
    installGuard(() => latest.data!, () => latest.data!.live.blocked());
  }, [value]);
  const stageModes = DEFAULT_STAGE_MODES;
  const me: Me = {
    student: EXAMPLE_ME,
    group: { id: groupId, name: "예시 모둠", roomId: "example" },
    members: EXAMPLE_MEMBERS,
    classroom: { id: "example", name: "예시 보기", openStages: [], writingMode: "group", stageModes, allowPeerView: true, selfSelectGroup: false, enabledMethods: ["tfidf_kmeans"] },
    groups: [groupId, "ex-g2", "ex-g3"].map((id, i) => ({ id, name: `${i + 1}모둠`, roomId: id, students: 3, materials: 3 })),
  };
  const ctx: RoomCtx = {
    me,
    viewer: { id: EXAMPLE_ME.id, name: EXAMPLE_ME.name, role: "student" },
    groupId,
    groupName: "예시 모둠",
    classroomId: "example",
    members: EXAMPLE_MEMBERS,
    writingMode: "group",
    stageModes,
    space: { kind: "group" },
    canEdit: true,
    // 댓글 상자는 Liveblocks 방이 있어야 떠서 예시에서는 숨긴다
    canComment: false,
    isOwnGroup: true,
  };
  return (
    <ExampleLive.Provider value={value.live}>
      <RoomCtxProvider value={ctx}>{children}</RoomCtxProvider>
    </ExampleLive.Provider>
  );
}
