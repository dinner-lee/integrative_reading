"use client";

import { LiveList, LiveObject } from "@liveblocks/client";
import { useMutation, useStorage, useUpdateMyPresence } from "@liveblocks/react/suspense";
import { ArrowRight, Ban, Check, ChartBarBig, ChartBarStacked, ChartColumn, ChartLine, ChartScatter, Gauge, GitCompare, Grid3x3, ListOrdered, Orbit, Sheet, Maximize2, Minimize2, Play, Settings2, Table2, Tags, Type, type LucideIcon } from "lucide-react";
import { nanoid } from "nanoid";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import { METHODS } from "@/lib/stages";
import { useDialog } from "../../dialogs";
import { Badge, Button, Collapse, Empty, Notice, SectionTitle, Spinner, clsx } from "../../ui";
import { ClusterSettings, StopwordEditor } from "../analysis/Conditions";
import { ClusterTermsWindow, KChoiceWindow, LabelsWindow, MapWindow, MatrixWindow, SimilarityWindow, TermsWindow, TopicDistWindow, TopicMapWindow } from "../analysis/notebook";
import { useSharedConditions } from "../analysis/shared";
import { HistoryWindow, MaterialTable, NoRun, PreprocessWindow, SummaryWindow, describeParams } from "../analysis/windows";
import { Canvas, LAYOUT_GAP as G, MenuButton, NARROW, ToolPalette, WindowFrame, extentOf, useLayout, type Layout, type Win } from "../analysis/Workspace";
import { useRoomCtx } from "../context";
import { FALLBACK_METHODS, FALLBACK_STOPWORDS } from "@/lib/analysis-fallback";
import { primeRunCache, useAnalysisDefaults, useMaterials, useRun, useRuns } from "../hooks";
import { MaterialDetail } from "../MaterialDetail";
import { ClusterBoard } from "./GenerateStage";
import type { Material, RunFull } from "../types";

export { describeParams };

/* 작업대의 창(도구) */
type Tool = "table" | "prep" | "stopwords" | "method" | "summary" | "matrix" | "terms" | "similarity" | "kchoice" | "clusters" | "map" | "labels" | "topicDist" | "topicMap" | "history" | "board";
type Preset = "prep" | "method" | "result" | "compare" | "name";

const TOOLS: Record<Tool, { label: string; icon: LucideIcon }> = {
  table: { label: "자료 표", icon: Table2 },
  prep: { label: "형태소·전처리", icon: Type },
  stopwords: { label: "불용어", icon: Ban },
  method: { label: "묶기 조건", icon: Settings2 },
  summary: { label: "결과 요약", icon: Gauge },
  matrix: { label: "TF-IDF 행렬", icon: Sheet },
  terms: { label: "낱말 점수", icon: ChartBarBig },
  similarity: { label: "자료 사이 거리", icon: Grid3x3 },
  kchoice: { label: "묶음 수 고르기", icon: ChartLine },
  clusters: { label: "묶음 낱말", icon: ChartColumn },
  map: { label: "자료 지도", icon: ChartScatter },
  labels: { label: "묶음 표", icon: ListOrdered },
  topicDist: { label: "자료-주제 비중", icon: ChartBarStacked },
  topicMap: { label: "주제 거리 지도", icon: Orbit },
  history: { label: "분석 기록·비교", icon: GitCompare },
  board: { label: "묶음 판", icon: Tags },
};

const GROUPS: { step: number; label: string; tools: Tool[] }[] = [
  { step: 1, label: "준비", tools: ["table", "stopwords", "prep"] },
  { step: 2, label: "묶기", tools: ["method"] },
  { step: 3, label: "결과", tools: ["summary", "matrix", "terms", "similarity", "kchoice", "clusters", "map", "labels", "topicDist", "topicMap"] },
  { step: 4, label: "비교", tools: ["history"] },
  { step: 5, label: "선별", tools: ["board"] },
];

/** LDA 결과에서만 뜻이 있는 창 (k-평균 결과를 볼 때는 도구 막대에서 숨긴다) */
const LDA_ONLY: Tool[] = ["topicDist", "topicMap"];

/** 작업대 위 단계 막대: 단계를 누르면 그 단계에 쓰는 창이 한 번에 놓인다 */
const STEPS: { key: Preset; n: number; label: string; guide: string }[] = [
  { key: "prep", n: 1, label: "준비", guide: "분석에 넣을 자료를 고르고, 불용어와 형태소 결과를 살펴봐요." },
  { key: "method", n: 2, label: "묶기", guide: "묶는 방법과 묶음 수를 정하고 분석하기를 눌러요." },
  { key: "result", n: 3, label: "결과", guide: "묶음 낱말과 자료 지도를 보고, 자료가 왜 그렇게 묶였는지 생각해 봐요." },
  { key: "compare", n: 4, label: "비교", guide: "조건을 바꿔 다시 분석한 결과와 견주어 보고, 이름을 붙일 결과를 골라요." },
  { key: "name", n: 5, label: "선별", guide: "묶음에 이름을 붙이고, 자료마다 선정·보류·제외를 정해요." },
];
const isPreset = (v: unknown): v is Preset => STEPS.some((x) => x.key === v);

/** 단계별 배치: 작업 공간 크기에 맞춰 창을 나눠 놓는다 */
function presetFor(name: Preset, W: number, H: number): Layout<Tool> {
  const w = Math.max(W, 760);
  const h = Math.max(H, 480);
  const wins: Partial<Record<Tool, Win>> = {};
  let order: Tool[];
  if (name === "prep") {
    const inner = w - G * 4;
    const c1 = Math.round(inner * 0.42);
    const c2 = Math.round(inner * 0.32);
    const c3 = inner - c1 - c2;
    wins.table = { x: G, y: G, w: c1, h: h - G * 2 };
    wins.prep = { x: G * 2 + c1, y: G, w: c2, h: h - G * 2 };
    wins.stopwords = { x: G * 3 + c1 + c2, y: G, w: c3, h: h - G * 2 };
    order = ["stopwords", "prep", "table"];
  } else if (name === "method") {
    const lw = Math.round((w - G * 3) * 0.42);
    const rw = w - G * 3 - lw;
    const th = Math.round((h - G * 3) * 0.5);
    wins.method = { x: G, y: G, w: lw, h: h - G * 2 };
    wins.kchoice = { x: G * 2 + lw, y: G, w: rw, h: th };
    wins.table = { x: G * 2 + lw, y: G * 2 + th, w: rw, h: h - G * 3 - th };
    order = ["table", "kchoice", "method"];
  } else if (name === "compare") {
    const lw = Math.round((w - G * 3) * 0.55);
    const rw = w - G * 3 - lw;
    const sh = 168;
    wins.history = { x: G, y: G, w: lw, h: h - G * 2 };
    wins.summary = { x: G * 2 + lw, y: G, w: rw, h: sh };
    wins.clusters = { x: G * 2 + lw, y: G * 2 + sh, w: rw, h: h - G * 3 - sh };
    order = ["clusters", "summary", "history"];
  } else if (name === "result") {
    const sh = 168;
    const half = Math.round((w - G * 3) / 2);
    const rest = h - sh - G * 3;
    const rh = Math.round((rest - G) / 2);
    wins.summary = { x: G, y: G, w: w - G * 2, h: sh };
    wins.map = { x: G, y: sh + G * 2, w: half, h: rest };
    wins.clusters = { x: G * 2 + half, y: sh + G * 2, w: w - G * 3 - half, h: rh };
    wins.matrix = { x: G * 2 + half, y: sh + G * 3 + rh, w: w - G * 3 - half, h: rest - G - rh };
    order = ["matrix", "clusters", "map", "summary"];
  } else {
    const lw = Math.round((w - G * 3) * 0.5);
    const rw = w - G * 3 - lw;
    const th = Math.round((h - G * 3) * 0.56);
    wins.board = { x: G, y: G, w: lw, h: h - G * 2 };
    wins.table = { x: G * 2 + lw, y: G, w: rw, h: th };
    wins.map = { x: G * 2 + lw, y: G * 2 + th, w: rw, h: h - G * 3 - th };
    order = ["map", "table", "board"];
  }
  return { wins, order, max: null };
}

/** 창 하나를 처음 열 때의 자리: 기본 배치에 들어 있는 창은 그 자리, 아니면 가운데쯤 계단식 */
function homeOf(tool: Tool, W: number, H: number, n: number): Win {
  for (const p of ["prep", "method", "result", "compare", "name"] as Preset[]) {
    const win = presetFor(p, W, H).wins[tool];
    if (win) return win;
  }
  const w = Math.min(680, Math.max(360, Math.round(W * 0.5)));
  const h = Math.min(560, Math.max(320, Math.round(H * 0.78)));
  const off = (n % 5) * 28;
  return { x: Math.max(G, Math.round((W - w) / 2) + off), y: G * 2 + off, w, h };
}

export function AnalyzeStage() {
  const { groupId, canEdit, viewer, me } = useRoomCtx();
  const { materials } = useMaterials(groupId);
  const { runs, notify: notifyRuns } = useRuns(groupId);
  const board = useStorage((root) => root.board);
  const namedCount = useStorage((root) => root.clusters?.filter((c) => c.name.trim()).length ?? 0);
  const sortedAll = useStorage((root) => {
    const cs = root.clusters ?? [];
    const ids = cs.flatMap((c) => c.materialIds);
    if (!cs.length || !ids.length || cs.some((c) => !c.name.trim())) return false;
    return ids.every((id) => {
      const d = root.decisions?.[id];
      return !!d && d.status !== "undecided";
    });
  });
  const updatePresence = useUpdateMyPresence();

  const { defaults: fetched, error: defaultsError } = useAnalysisDefaults(canEdit);
  // 둘러보기(교사·다른 모둠)는 서버 기본값 없이 학급에서 켠 방법만
  const enabled = me?.classroom.enabledMethods;
  // 분석 서버가 꺼져 있어도(기본값을 못 받거나 offline) 화면은 내장 기본값으로 연다
  const defaults = useMemo(() => {
    if (!canEdit) return { stopwords: [], methods: enabled ?? FALLBACK_METHODS };
    if (fetched) return fetched;
    return defaultsError ? { stopwords: FALLBACK_STOPWORDS, methods: (enabled ?? FALLBACK_METHODS).filter((m) => FALLBACK_METHODS.includes(m)) } : null;
  }, [canEdit, fetched, enabled, defaultsError]);
  const offline = canEdit && (!!fetched?.offline || (!fetched && !!defaultsError));
  const [cond, setCond] = useSharedConditions(materials, defaults);
  const [selectedRun, setSelectedRun] = useState<string | null>(null);
  const [compareWith, setCompareWith] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Material | null>(null);
  // 창끼리 이어지는 선택(자료 하나)
  const [picked, setPicked] = useState<string | null>(null);
  const { confirm } = useDialog();


  const activeId = selectedRun ?? runs?.[0]?.id ?? null;
  const { run } = useRun(activeId);
  const { run: other } = useRun(compareWith);

  useEffect(() => {
    updatePresence({ focus: `analyze:${activeId ?? ""}` });
  }, [activeId, updatePresence]);

  const select = useCallback((id: string) => {
    setPicked((cur) => (cur === id ? cur : id));
    track("analysis.select_material", { materialId: id }, { stage: "analyze" });
  }, []);

  const ready = !!materials && !!defaults && runs !== null && !!cond;
  if (!ready) {
    return (
      <div className="flex items-center gap-2 py-10 text-sm text-ink-3">
        <Spinner /> 불러오는 중…
      </div>
    );
  }
  if (materials.length < 2) {
    return (
      <div className="mx-auto max-w-3xl">
        <SectionTitle title="자료 분석하기" />
        <Empty title="자료가 2개 이상 있어야 분석할 수 있어요">자료 모으기 단계에서 자료를 더 등록해 주세요. 4개 이상이면 결과가 더 안정적이에요.</Empty>
      </div>
    );
  }

  const initialPreset: Preset = board?.runId ? "name" : runs.length ? "result" : canEdit ? "prep" : "result";

  return (
    <AnalyzeWorkbench
      key={groupId}
      storageKey={`iwl.analyze.layout.${groupId}.${viewer.role}.${viewer.id}`}
      initialPreset={initialPreset}
      materials={materials}
      defaults={defaults}
      cond={cond}
      setCond={setCond}
      runs={runs}
      run={run}
      other={other}
      activeId={activeId}
      compareWith={compareWith}
      running={running}
      error={error}
      offline={offline}
      canEdit={canEdit}
      canAdopt={canEdit && viewer.role === "student"}
      adoptedId={board?.runId ?? null}
      namedCount={namedCount}
      sortedAll={sortedAll}
      picked={picked}
      onPick={select}
      onOpenMaterial={setViewing}
      onSelectRun={(id) => {
        setSelectedRun(id);
        if (compareWith === id) setCompareWith(null);
        track("analysis.select_run", { runId: id }, { stage: "analyze" });
      }}
      onCompare={(id) => {
        setCompareWith(id === compareWith ? null : id);
        if (id !== compareWith) track("analysis.compare", { a: activeId, b: id }, { stage: "analyze" });
      }}
      runAnalysis={async () => {
        setRunning(true);
        setError(null);
        try {
          const body = { ...cond, mining: { ...cond.mining, k: cond.method === "tfidf_kmeans" ? cond.mining.k : (cond.mining.k ?? 3) } };
          const r = await api<{ run: RunFull }>("/api/runs", { method: "POST", json: body });
          primeRunCache(r.run);
          setSelectedRun(r.run.id);
          setCompareWith(null);
          notifyRuns();
          return true;
        } catch (e) {
          setError((e as Error).message);
          return false;
        } finally {
          setRunning(false);
        }
      }}
      confirm={confirm}
    >
      <MaterialDetail material={viewing} onClose={() => setViewing(null)} stage="analyze" />
    </AnalyzeWorkbench>
  );
}

function AnalyzeWorkbench({
  storageKey,
  initialPreset,
  materials,
  defaults,
  cond,
  setCond,
  runs,
  run,
  other,
  activeId,
  compareWith,
  running,
  error,
  offline,
  canEdit,
  canAdopt,
  adoptedId,
  namedCount,
  sortedAll,
  picked,
  onPick,
  onOpenMaterial,
  onSelectRun,
  onCompare,
  runAnalysis,
  confirm,
  children,
}: {
  storageKey: string;
  initialPreset: Preset;
  materials: Material[];
  defaults: { stopwords: string[]; methods: string[] };
  cond: NonNullable<ReturnType<typeof useSharedConditions>[0]>;
  setCond: ReturnType<typeof useSharedConditions>[1];
  runs: NonNullable<ReturnType<typeof useRuns>["runs"]>;
  run: RunFull | null;
  other: RunFull | null;
  activeId: string | null;
  compareWith: string | null;
  running: boolean;
  error: string | null;
  offline: boolean;
  canEdit: boolean;
  canAdopt: boolean;
  adoptedId: string | null;
  namedCount: number;
  sortedAll: boolean;
  picked: string | null;
  onPick: (id: string) => void;
  onOpenMaterial: (m: Material) => void;
  onSelectRun: (id: string) => void;
  onCompare: (id: string) => void;
  runAnalysis: () => Promise<boolean>;
  confirm: ReturnType<typeof useDialog>["confirm"];
  children: React.ReactNode;
}) {
  const L = useLayout<Tool, Preset>({ storageKey, initialPreset, presetFor, homeOf });
  // 작업대 크게: 위 안내 띠를 접고 작업대를 화면 높이에 맞춘다
  const fullKey = `${storageKey}.full`;
  const [full, setFull] = useState(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem(fullKey) === "1";
    } catch {
      return false;
    }
  });
  const toggleFull = () => {
    const next = !full;
    L.fitNextResize();
    setFull(next);
    try {
      window.localStorage.setItem(fullKey, next ? "1" : "0");
    } catch {
      /* 저장이 막혀도 이번 화면에서는 바뀐다 */
    }
    track("analysis.workbench_full", { on: next }, { stage: "analyze" });
  };
  const stepKey = `${storageKey}.step`;
  const [step, setStep] = useState<Preset>(() => {
    try {
      const saved = typeof window !== "undefined" ? window.localStorage.getItem(stepKey) : null;
      return isPreset(saved) ? saved : initialPreset;
    } catch {
      return initialPreset;
    }
  });
  const narrow = L.size.w > 0 && L.size.w < NARROW;
  const top = L.layout?.order[L.layout.order.length - 1] ?? null;
  const openSet = new Set(L.layout?.order ?? []);
  const openMaterial = (id: string) => {
    const m = materials.find((x) => x.id === id);
    if (m) onOpenMaterial(m);
  };

  const openTool = (t: Tool, via: string) => {
    if (!openSet.has(t)) track("analysis.window_open", { tool: t, via }, { stage: "analyze" });
    L.open(t);
  };
  const applyPreset = (p: Preset, via: string) => {
    L.preset(p);
    setStep(p);
    try {
      window.localStorage.setItem(stepKey, p);
    } catch {
      /* 저장이 막혀도 이번 화면에서는 바뀐다 */
    }
    track("analysis.layout_preset", { preset: p, via }, { stage: "analyze" });
  };

  const adopt = useMutation(
    ({ storage, self }, r: RunFull, allMaterialIds: string[]) => {
      const clusters = storage.get("clusters");
      clusters.clear();
      const inRun = new Set(r.result.docs.map((d) => d.id));
      r.result.clusters.forEach((c) =>
        clusters.push(
          new LiveObject({
            id: nanoid(8),
            name: "",
            note: "",
            keywords: c.terms.slice(0, 6).map((t) => t.term),
            origin: "ai" as const,
            materialIds: new LiveList(c.docIds),
          }),
        ),
      );
      const leftOut = allMaterialIds.filter((id) => !inRun.has(id));
      if (leftOut.length) {
        clusters.push(new LiveObject({ id: nanoid(8), name: "분석에 넣지 않은 자료", note: "", keywords: [], origin: "human" as const, materialIds: new LiveList(leftOut) }));
      }
      storage.get("board").update({ runId: r.id, method: r.method, adoptedAt: Date.now(), adoptedBy: self.info.name });
    },
    [],
  );

  async function onAdopt() {
    if (!run) return;
    if (adoptedId && namedCount > 0) {
      const ok = await confirm({
        title: "이 결과로 묶음을 다시 만들까요?",
        body: "이미 이름을 붙인 묶음이 있어요. 바꾸면 묶음 이름과 메모가 사라져요. 선정·보류·제외 판단은 남아요.",
        confirmLabel: "다시 만들기",
        danger: true,
      });
      if (!ok) return;
    }
    adopt(
      run,
      materials.map((m) => m.id),
    );
    track("analysis.adopt", { runId: run.id, method: run.method, replaced: adoptedId }, { stage: "analyze" });
    applyPreset("name", "adopt");
  }

  async function onRun() {
    track("analysis.run_click", { method: cond.method, k: cond.mining.k }, { stage: "analyze" });
    const ok = await runAnalysis();
    if (ok) applyPreset("result", "auto_run");
  }

  function addStopword(w: string) {
    setCond({ ...cond, preprocess: { ...cond.preprocess, stopwords: [...new Set([...cond.preprocess.stopwords, w])] } });
    track("analysis.add_stopword_from_result", { word: w, runId: activeId }, { stage: "analyze" });
  }

  const sel = { selected: picked, onSelect: onPick };
  const resultBody = (render: (r: RunFull) => React.ReactNode) => (run ? render(run) : <NoRun loading={!!runs.length} canEdit={canEdit} />);

  const content: Record<Tool, { node: React.ReactNode; body?: string }> = {
    table: { node: <MaterialTable materials={materials} cond={cond} setCond={setCond} canEdit={canEdit} run={run} onOpen={onOpenMaterial} {...sel} />, body: "p-3" },
    prep: { node: <PreprocessWindow cond={cond} setCond={setCond} materials={materials} canEdit={canEdit} {...sel} /> },
    stopwords: {
      node: (
        <fieldset disabled={!canEdit || running}>
          <StopwordEditor value={cond} onChange={setCond} defaultStopwords={defaults.stopwords} />
        </fieldset>
      ),
    },
    method: {
      node: (
        <fieldset disabled={!canEdit || running}>
          <ClusterSettings value={cond} onChange={setCond} methods={defaults.methods} />
        </fieldset>
      ),
    },
    summary: { node: resultBody((r) => <SummaryWindow run={r} adoptedId={adoptedId} />) },
    matrix: { node: resultBody((r) => <MatrixWindow key={r.id} result={r.result} {...sel} />) },
    terms: { node: resultBody((r) => <TermsWindow key={r.id} result={r.result} {...sel} />) },
    similarity: { node: resultBody((r) => <SimilarityWindow key={r.id} result={r.result} {...sel} />) },
    kchoice: { node: resultBody((r) => <KChoiceWindow key={r.id} result={r.result} />) },
    clusters: { node: resultBody((r) => <ClusterTermsWindow key={r.id} result={r.result} onAddStopword={canEdit ? addStopword : undefined} />) },
    map: { node: resultBody((r) => <MapWindow key={r.id} result={r.result} open={openMaterial} {...sel} />) },
    labels: { node: resultBody((r) => <LabelsWindow key={r.id} result={r.result} {...sel} />) },
    topicDist: { node: resultBody((r) => <TopicDistWindow key={r.id} result={r.result} {...sel} />) },
    topicMap: { node: resultBody((r) => <TopicMapWindow key={r.id} result={r.result} />) },
    history: {
      node: (
        <HistoryWindow
          runs={runs}
          run={run}
          other={other}
          compareWith={compareWith}
          adoptedId={adoptedId}
          materials={materials}
          canEdit={canEdit}
          canAdopt={canAdopt}
          onSelectRun={onSelectRun}
          onCompare={onCompare}
          onAdopt={onAdopt}
        />
      ),
    },
    board: { node: <ClusterBoard onStartAnalysis={canEdit ? () => openTool("method", "board_empty") : undefined} onOpen={onOpenMaterial} {...sel} />, body: "p-3" },
  };

  const lda = run?.method === "lda";
  const titleOf = (t: Tool) =>
    lda ? ({ matrix: "낱말 빈도 행렬", kchoice: "주제 수 고르기", clusters: "주제 낱말", labels: "주제 표" } as Partial<Record<Tool, string>>)[t] ?? TOOLS[t].label : TOOLS[t].label;
  const kChoices = cond.method === "tfidf_kmeans" ? [null, 2, 3, 4, 5, 6] : [2, 3, 4, 5, 6];
  const layout = L.layout;

  return (
    // 작업대 크게: 페이지 최대 폭을 벗어나 화면 가로폭(양옆 1rem)까지 넓힌다 (부모 가운데 정렬 기준으로 왼쪽을 화면 끝에 맞춤)
    <div
      className={clsx(
        "transition-[width,margin] duration-300 ease-out motion-reduce:transition-none",
        full ? "ml-[calc(50%-50vw+1rem)] w-[calc(100vw-2rem)] max-w-none" : "mx-auto w-full max-w-[1400px]",
      )}
    >
      <Collapse open={!full}>
        <SectionTitle title="자료 분석하기" desc="자료를 낱말로 바꾸고, 묶고, 결과를 읽고 비교한 뒤, 묶음에 이름을 붙이고 자료를 골라요." />
      </Collapse>
      {offline ? (
        <Notice tone="warn" className="mb-3">
          분석 서버에 연결할 수 없어요. 지난 분석 결과 보기, 묶음 이름 붙이기, 자료 판단은 그대로 할 수 있어요. 새로 분석하기와 형태소 미리보기는 서버가 다시 켜지면 돼요.
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="bad" className="mb-3">
          {error}
        </Notice>
      ) : null}

      <div className={clsx("card flex min-h-[560px] flex-col overflow-clip transition-[height] duration-300 ease-out motion-reduce:transition-none", full ? "h-[calc(100dvh-112px)]" : "h-[calc(100dvh-236px)]")}>
        <StepBar
          step={step}
          done={{ prep: cond.materialIds.length >= 2, method: runs.length > 0, result: !!adoptedId, compare: runs.length >= 2, name: sortedAll }}
          locked={{ result: !runs.length, compare: !runs.length }}
          onStep={(p) => applyPreset(p, "stepbar")}
          next={
            step === "method"
              ? canEdit
                ? { label: "분석하기", icon: "play", onClick: onRun, disabled: offline || running || cond.materialIds.length < 2, loading: running }
                : null
              : step === "compare" && canAdopt && run && adoptedId !== run.id
                ? { label: "이 결과로 이름 붙이기", onClick: onAdopt }
                : step === "name"
                  ? null
                  : (() => {
                      const i = STEPS.findIndex((x) => x.key === step);
                      const nx = STEPS[i + 1];
                      const blocked = (nx.key === "result" || nx.key === "compare") && !runs.length;
                      return { label: `다음: ${nx.label}`, onClick: () => applyPreset(nx.key, "next"), disabled: blocked };
                    })()
          }
        />
        {/* 메뉴 막대 */}
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line px-2 py-1.5">
          <MenuButton
            label="분석"
            items={[
              { label: "분석하기", onSelect: onRun, disabled: !canEdit || offline || running || cond.materialIds.length < 2 },
              { label: "조건을 기본값으로", onSelect: () => setCond({ ...cond, method: (defaults.methods[0] as typeof cond.method) ?? "tfidf_kmeans", materialIds: materials.map((m) => m.id), preprocess: { pos: "nouns", stopwords: defaults.stopwords, minLength: 1 }, mining: { k: null, minDf: 1, maxDf: 1, ngram: 1 } }), disabled: !canEdit },
            ]}
          />
          <MenuButton
            label="보기"
            items={[
              { label: "이 단계 창 배치로 되돌리기", onSelect: () => applyPreset(step, "menu_reset") },
              "sep" as const,
              ...STEPS.map((x) => ({ label: `${x.n} ${x.label} 단계 화면`, onSelect: () => applyPreset(x.key, "menu") })),
              "sep" as const,
              { label: "열린 창 모두 닫기", onSelect: () => L.closeAll() },
            ]}
          />
          <MenuButton label="기록" items={[{ label: "분석 기록·비교 열기", onSelect: () => openTool("history", "menu") }]} />
          <span className="mx-1.5 h-5 w-px bg-line" aria-hidden />
          <select
            aria-label="묶는 방법"
            value={cond.method}
            disabled={!canEdit || running}
            onChange={(e) => {
              const m = e.target.value as typeof cond.method;
              setCond({ ...cond, method: m, mining: { ...cond.mining, k: m === "tfidf_kmeans" ? cond.mining.k : (cond.mining.k ?? 3) } });
            }}
            className="select-pill h-8 rounded-full bg-paper-2 pl-3 text-[13px] font-medium disabled:opacity-60"
          >
            {METHODS.filter((m) => defaults.methods.includes(m.key)).map((m) => (
              <option key={m.key} value={m.key}>
                {m.short}
              </option>
            ))}
          </select>
          <select
            aria-label={cond.method === "lda" ? "주제 수" : "묶음 수"}
            value={String(cond.mining.k ?? "auto")}
            disabled={!canEdit || running}
            onChange={(e) => setCond({ ...cond, mining: { ...cond.mining, k: e.target.value === "auto" ? null : Number(e.target.value) } })}
            className="select-pill h-8 rounded-full bg-paper-2 pl-3 text-[13px] font-medium disabled:opacity-60"
          >
            {kChoices.map((k) => (
              <option key={String(k)} value={String(k ?? "auto")}>
                {k ? `${cond.method === "lda" ? "주제" : "묶음"} ${k}개` : "묶음 수 자동"}
              </option>
            ))}
          </select>
          <Button size="sm" variant="primary" onClick={onRun} loading={running} disabled={!canEdit || offline || cond.materialIds.length < 2} title={offline ? "분석 서버에 연결할 수 없어요" : undefined} className="h-8">
            {running ? null : <Play size={13} />}
            분석하기
          </Button>
          <span className="hidden text-[12px] text-ink-3 xl:inline">
            자료 {cond.materialIds.length}개 · 불용어 {cond.preprocess.stopwords.length}개
          </span>

          <span className="ml-auto flex items-center gap-1.5">
            {runs.length > 1 && run ? (
              <select value={run.id} onChange={(e) => onSelectRun(e.target.value)} className="select-pill h-8 max-w-[18rem] rounded-full bg-paper-2 pl-3 text-[12.5px] font-medium text-ink-2" aria-label="볼 결과 고르기">
                {runs.map((r, i) => (
                  <option key={r.id} value={r.id}>
                    #{runs.length - i} {describeParams(r)}
                  </option>
                ))}
              </select>
            ) : null}
            {run && adoptedId === run.id ? <Badge tone="ok">채택된 결과</Badge> : null}
            {canAdopt && run && adoptedId !== run.id ? (
              <Button size="sm" variant="secondary" onClick={onAdopt} className="h-8">
                이 결과로 이름 붙이기 <ArrowRight size={13} />
              </Button>
            ) : null}
            <span className="mx-0.5 h-5 w-px bg-line" aria-hidden />
            <button
              type="button"
              onClick={toggleFull}
              aria-pressed={full}
              aria-label={full ? "작업대 원래 크기로" : "작업대 크게"}
              title={full ? "안내 띠를 다시 펴고 원래 크기로" : "안내 띠를 접고 작업대를 화면에 맞추기"}
              className="pressable flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium text-ink-2 hover:bg-paper-2 hover:text-ink"
            >
              {full ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              <span className="hidden lg:inline">{full ? "원래대로" : "작업대 크게"}</span>
            </button>
          </span>
        </div>

        <div className="flex min-h-0 flex-1">
          <ToolPalette
            groups={GROUPS.map((g) => ({ ...g, tools: g.tools.filter((k) => lda || !LDA_ONLY.includes(k)).map((k) => ({ key: k, ...TOOLS[k], label: titleOf(k) })) }))}
            openTools={openSet}
            topTool={top}
            onPick={(t) => openTool(t, "palette")}
          />
          <Canvas canvasRef={L.canvasRef} extent={layout && !layout.max && !narrow ? extentOf(layout.wins) : { w: 0, h: 0 }}>
            {layout && !layout.order.length ? (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-ink-3">위 단계를 누르면 그 단계에 쓰는 창이 열려요. 왼쪽 도구로 창을 하나씩 열 수도 있어요.</div>
            ) : null}
            {/* DOM 순서는 고정하고 겹침 순서는 z-index로만 바꾼다: 누르는 도중 노드가 옮겨지면 click이 사라진다 */}
            {(Object.keys(TOOLS) as Tool[]).map((t) => {
              const win = layout?.wins[t];
              const i = layout ? layout.order.indexOf(t) : -1;
              if (!layout || !win || i < 0) return null;
              const isTop = t === top;
              const maximized = narrow || layout.max === t || (!!layout.max && isTop);
              return (
                <WindowFrame
                  key={t}
                  title={titleOf(t)}
                  icon={TOOLS[t].icon}
                  win={win}
                  z={i + 1}
                  top={isTop}
                  maximized={maximized}
                  hidden={(narrow || !!layout.max) && !isTop}
                  bounds={L.size}
                  onFocus={() => L.focus(t)}
                  onPlace={(p) => L.place(t, p)}
                  onClose={() => {
                    L.close(t);
                    track("analysis.window_close", { tool: t }, { stage: "analyze" });
                  }}
                  onCollapse={() => L.toggleCollapse(t)}
                  onMax={() => L.toggleMax(t)}
                  bodyClassName={clsx(content[t].body ?? "p-4")}
                >
                  {content[t].node}
                </WindowFrame>
              );
            })}
          </Canvas>
        </div>
      </div>
      {children}
    </div>
  );
}

type StepNext = { label: string; onClick: () => void; disabled?: boolean; loading?: boolean; icon?: "play" } | null;

/** 작업대 위 단계 막대: ① 준비 ─ ② 묶기 ─ ③ 결과 ─ ④ 비교 ─ ⑤ 선별, 이번 단계 안내 한 줄, 다음 단추 */
function StepBar({
  step,
  done,
  locked,
  onStep,
  next,
}: {
  step: Preset;
  done: Record<Preset, boolean>;
  locked: Partial<Record<Preset, boolean>>;
  onStep: (p: Preset) => void;
  next: StepNext;
}) {
  const cur = STEPS.find((x) => x.key === step) ?? STEPS[0];
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-line bg-surface-2/60 px-3 py-2">
      <ol className="flex items-center" aria-label="분석 단계">
        {STEPS.map((x, i) => {
          const active = x.key === step;
          const isLocked = !!locked[x.key];
          return (
            <li key={x.key} className="flex items-center">
              {i ? <span className={clsx("mx-1 h-px w-3 sm:w-5", done[STEPS[i - 1].key] ? "bg-accent/50" : "bg-line")} aria-hidden /> : null}
              <button
                type="button"
                onClick={() => onStep(x.key)}
                disabled={isLocked}
                aria-current={active ? "step" : undefined}
                title={isLocked ? "먼저 분석하기를 눌러요" : `${x.n}단계 ${x.label}: ${x.guide}`}
                className={clsx(
                  "pressable flex h-8 items-center gap-1.5 rounded-full pl-1 pr-3 text-[13px] font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45",
                  active ? "bg-accent text-on-accent shadow-sm" : "text-ink-2 hover:bg-paper-2 hover:text-ink",
                )}
              >
                <span
                  className={clsx(
                    "flex h-6 w-6 items-center justify-center rounded-full text-[12px] tabular-nums",
                    active ? "bg-on-accent/20" : done[x.key] ? "bg-accent-soft text-accent" : "bg-paper-2 text-ink-3",
                  )}
                >
                  {done[x.key] && !active ? <Check size={13} strokeWidth={3} aria-label="마침" /> : x.n}
                </span>
                {x.label}
              </button>
            </li>
          );
        })}
      </ol>
      <p className="min-w-0 flex-1 truncate text-[13px] text-ink-2" title={cur.guide}>
        <span className="mr-1.5 font-semibold text-ink">이번 단계</span>
        {cur.guide}
      </p>
      {next ? (
        <Button size="sm" variant="primary" onClick={next.onClick} disabled={next.disabled} loading={next.loading} className="h-8 shrink-0">
          {next.icon === "play" && !next.loading ? <Play size={13} /> : null}
          {next.label}
          {next.icon ? null : <ArrowRight size={13} />}
        </Button>
      ) : null}
    </div>
  );
}
