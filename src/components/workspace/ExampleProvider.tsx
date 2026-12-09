"use client";

/*
 * 「예시 보기」 창의 가짜 공급자. 학생 화면 컴포넌트를 그대로 쓰되,
 * - Liveblocks 훅(live.ts)은 고정 예시 보드를 읽고 쓰기는 막는다.
 * - /api 요청은 이 창 안에서 가로채 예시 데이터로 답하고, 쓰기·로그는 서버로 보내지 않는다.
 * 예시 창은 따로 뜬 창(별도 window)이라 학생 화면의 fetch에는 영향이 없다.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { EXAMPLES } from "@/lib/scaffold-examples";
import { EXAMPLE_ME, EXAMPLE_MEMBERS, exampleBoard, exampleMatch, exampleMaterials, examplePhraseMap, exampleReflection, exampleRun, sentencesOf, type ExampleRuns } from "@/lib/example-data";
import { DEFAULT_STAGE_MODES } from "@/lib/stages";
import { useToast } from "../toast";
import { RoomCtxProvider, userKey, type RoomCtx } from "./context";
import { ExampleLive, exampleClient, type ExampleLiveValue } from "./live";
import type { Material, Me } from "./types";

export const EXAMPLE_BLOCKED = "예시에서는 저장되지 않아요";
type Data = { ex: (typeof EXAMPLES)[number]; mats: Material[]; b: ReturnType<typeof exampleBoard>; live: ExampleLiveValue };
/** 가로채기가 지금 고른 예시를 읽는 자리 */
const latest: { data: Data | null } = { data: null };

/** 분석 1.0 고정 결과(분석 서버로 한 번 계산해 둔 것). 1.0 창을 열 때만 불러온다 */
const loadRuns = async (ex: (typeof EXAMPLES)[number]) => ((await import("@/lib/example-runs.json")).default as unknown as ExampleRuns[])[EXAMPLES.indexOf(ex)];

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
    const { mats, ex } = data();
    if (path === "/api/events") return new Response(null, { status: 204 });
    if (path === "/api/match" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as { questions?: string[]; materialIds?: string[]; top?: number };
      const list = mats.filter((m) => !body.materialIds || body.materialIds.includes(m.id));
      return json({ results: (body.questions ?? []).map((q) => { const top = exampleMatch(q, list, body.top ?? 8, ex); return { top, materials: Object.fromEntries(top.map((h) => [h.materialId, h])) }; }) });
    }
    if (path === "/api/phrase-map" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as { questions?: string[]; materialIds?: string[] };
      return json(examplePhraseMap(body.questions?.[0] ?? "", mats.filter((m) => !body.materialIds || body.materialIds.includes(m.id))));
    }
    if (path === "/api/evidence" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as { clusters?: { id: string; materialIds: string[]; refs?: { materialId: string; sentenceNo: number }[] }[] };
      // 후보 = 묶음 자료의 모든 문장, resolved = 요청한 근거(자료·문장 번호) 그대로
      return json({ clusters: (body.clusters ?? []).map((c) => {
        const all = mats.filter((m) => c.materialIds.includes(m.id)).flatMap((m) => sentencesOf(m).map((sentence, i) => ({ materialId: m.id, sentenceNo: i + 1, sentence, score: i === 0 ? 0.6 : 0.5 })));
        return { id: c.id, sentences: all, resolved: (c.refs ?? []).flatMap((r) => all.filter((h) => h.materialId === r.materialId && h.sentenceNo === r.sentenceNo)) };
      }) });
    }
    if (method === "GET") {
      if (path === "/api/materials") return json({ materials: mats });
      if (path.startsWith("/api/runs")) {
        const r = await loadRuns(ex);
        const both = [exampleRun(ex, mats, r.adopted), exampleRun(ex, mats, r.first, true)];
        if (path === "/api/runs") return json({ runs: both.map((x) => x.summary) });
        return json({ run: (both.find((x) => path.endsWith(`/${x.full.id}`)) ?? both[0]).full });
      }
      if (path === "/api/analysis/defaults") return json({ stopwords: [], methods: ["tfidf_kmeans"], offline: false });
      if (path === "/api/reflection") return json({ answers: exampleReflection(ex, mats) });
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

/**
 * 컴포넌트 안 상태로만 쓰는 칸을 「다 해 둔」 모습으로 맞춘다: 고르기 칸(라벨 글 → 옵션 글),
 * 분석 1.0 작업대는 처음 한 번 마지막 단계(선별) 창을 펼친다.
 * ponytail: 글자로 찾는 DOM 채우기. 그 칸들이 저장 값이 되면 예시 보드에 넣고 이 함수는 지운다.
 */
function exampleAutofill(pairs: [label: string, option: string][]) {
  let opened = false;
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
  const run = () => {
    for (const [label, option] of pairs) {
      for (const l of document.querySelectorAll("label")) {
        const sel = l.querySelector("select");
        if (!sel || sel.value || !l.textContent?.trim().startsWith(label)) continue;
        const opt = [...sel.options].find((o) => o.text === option);
        if (!opt) continue;
        set.call(sel, opt.value);
        sel.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    // 분석 1.0 작업대가 빈 창으로 열리면 마지막 단계(선별: 묶음 이름·선정)를 펼쳐 둔다
    const step = opened ? null : [...document.querySelectorAll("button")].find((b) => /^\d?\s*선별$/.test(b.innerText.trim()));
    if (step) { opened = true; step.click(); }
  };
  run();
  const mo = new MutationObserver(run);
  mo.observe(document.body, { childList: true, subtree: true });
  return () => mo.disconnect();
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
  // 학생 화면에서 그 자리에만 있는 칸(관심 전공·근거 점검 칸·1.0 작업대 창)도 「해 둔 상태」로 보여 준다
  useEffect(() => exampleAutofill([["관심 전공", value.ex.major], ["근거를 고른 개요 칸", value.ex.outline[1].title]]), [value]);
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
