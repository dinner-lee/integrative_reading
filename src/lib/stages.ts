/** 과정 중심 쓰기 모형(계획하기-생성하기-조직하기-표현하기-고쳐쓰기)에 맞춘 활동 단계 */
export const STAGES = [
  { key: "presurvey", label: "사전 설문", short: "사전", process: "설문", desc: "활동 전 설문에 참여해요." },
  { key: "plan", label: "계획하기", short: "계획", process: "계획하기", desc: "화제, 글의 목적, 예상 독자를 정해요." },
  { key: "collect", label: "자료 모으기", short: "수집", process: "생성하기", desc: "자료를 찾아 등록하고 출처를 적어요." },
  { key: "analyze", label: "자료 분석하기", short: "분석", process: "생성하기", desc: "텍스트 마이닝으로 자료를 묶어 보고, 묶음에 이름을 붙이고 선정·보류·제외를 정해요." },
  { key: "organize", label: "조직하기", short: "조직", process: "조직하기", desc: "개요를 짜고 자료를 어디에 쓸지 정해요." },
  { key: "write", label: "표현하기", short: "표현", process: "표현하기", desc: "개요와 자료를 보며 함께 글을 쓰고 댓글을 남겨요." },
  { key: "postsurvey", label: "사후 설문", short: "사후", process: "설문", desc: "활동 후 설문에 참여해요." },
] as const;

/**
 * (12/17 부터 TAB_STAGES 에서 빠짐 — 사전설문 튜토리얼로 이동) 3.5단계 「분석 준비」: 기존 단계 번호·id 는 그대로 두려고 STAGES 에 넣지 않고, 탭·표시용 TAB_STAGES 에만 3번과 4번 사이로 끼운다.
 * 선생님이 여닫는 단계가 아니라 늘 열려 있다(openStages 에 없어도 학생이 들어갈 수 있다).
 */
export const PREP_STAGE = { key: "prep", label: "분석 준비", short: "준비", process: "생성하기", desc: "자료를 분석하기 전에 주제 통합적 읽기 슬라이드로 개념을 훑어봐요." } as const;
export type StageKey = (typeof STAGES)[number]["key"] | "prep";
export type StageDef = { key: StageKey; label: string; short: string; process: string; desc: string };
export const TAB_STAGES: readonly StageDef[] = STAGES; // 3.5 는 12/17 에 1단계 사전설문 튜토리얼로 옮겼다(예전 링크·기록을 위해 PREP_STAGE·isStageKey 는 그대로)
/** 단계 번호 표시: 3.5 는 소수, 나머지는 예전 그대로 */
export const stageNum = (key: string): number | string => (key === PREP_STAGE.key ? "3.5" : STAGES.findIndex((s) => s.key === key) + 1);

export const STAGE_KEYS = STAGES.map((s) => s.key) as StageKey[];

export function isStageKey(v: unknown): v is StageKey {
  return typeof v === "string" && (v === PREP_STAGE.key || (STAGE_KEYS as string[]).includes(v));
}

export const METHODS = [
  {
    key: "tfidf_kmeans",
    label: "TF-IDF → k-평균",
    short: "TF-IDF → k-평균",
    desc: "먼저 TF-IDF로 자료마다 '그 자료에서 자주 나오지만 다른 자료에는 드문 낱말'에 점수를 매겨 숫자(벡터)로 바꾸고, k-평균으로 점수 모양이 비슷한 자료끼리 묶어요. 한 자료는 한 묶음에만 들어가요.",
  },
  {
    key: "lda",
    label: "LDA 주제 모형",
    short: "LDA",
    desc: "낱말 빈도를 바탕으로 자료 전체에 숨어 있는 주제 몇 개를 찾고, 자료마다 주제가 얼마씩 섞여 있는지 보여 줘요. 한 자료에 여러 주제가 섞일 수 있어요.",
  },
] as const;

export type MethodKey = (typeof METHODS)[number]["key"];

export const WRITING_MODES = {
  group: "모둠이 한 편을 함께 쓰기",
  individual: "각자 쓰고 모둠원이 댓글 달기",
  both: "모둠 글과 개인 글 모두",
} as const;

export type WritingMode = keyof typeof WRITING_MODES;

/*
 * 단계별 활동 방식. 과정(계획·생성·조직·고쳐쓰기)마다 모둠으로 할지 개별로 할지 정한다.
 * 표현하기는 따로 writingMode(모둠·개별·둘 다)를 쓴다.
 * 개별 단계는 학생마다 개인 공간(Liveblocks 개인 방)에서 하고, 모둠원은 읽기만 한다.
 */
export type ActivityMode = "group" | "individual";
export const MODE_PROCESSES = [
  { key: "plan", label: "계획하기", stages: ["plan"] },
  { key: "generate", label: "생성하기", detail: "자료 모으기·자료 분석하기", stages: ["collect", "analyze"] },
  { key: "organize", label: "조직하기", stages: ["organize"] },
  { key: "reflect", label: "고쳐쓰기", detail: "고쳐쓰기·성찰", stages: ["reflect"] },
] as const;
export type ModeProcess = (typeof MODE_PROCESSES)[number]["key"];
export type StageModes = Record<ModeProcess, ActivityMode> & { surveys?: { pre?: string; post?: string } };

/** 지금까지의 동작과 같은 기본값: 계획·생성·조직은 모둠, 성찰은 각자 */
export const DEFAULT_STAGE_MODES: StageModes = { plan: "group", generate: "group", organize: "group", reflect: "individual" };

export const ACTIVITY_MODE_LABEL: Record<ActivityMode, string> = { group: "모둠", individual: "개별" };

/** DB의 JSON 값을 빠짐없는 설정으로 */
export function normalizeStageModes(v: unknown): StageModes {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const out: StageModes = { ...DEFAULT_STAGE_MODES };
  for (const p of MODE_PROCESSES) {
    if (o[p.key] === "group" || o[p.key] === "individual") out[p.key] = o[p.key] as ActivityMode;
  }
  const surveys = o.surveys;
  if (surveys && typeof surveys === "object") {
    const v = surveys as Record<string, unknown>;
    out.surveys = Object.fromEntries(["pre", "post"].filter((k) => typeof v[k] === "string" && (v[k] as string).length <= 500 && /^https:\/\//.test(v[k] as string)).map((k) => [k, v[k]]));
  }
  return out;
}

/** 반마다 선생님이 켜는 기능. 기본은 모두 꺼짐(빠졌거나 true 가 아니면 꺼짐) */
export type PrepTwRate = 0.25 | 0.5 | 0.75 | 1;
/** slideMinSec: 튜토리얼 대사(말풍선) 하나를 최소 몇 초 보여 줄지(0~60, 기본 3). 이름은 예전 저장값과 맞추려고 그대로 둔다 */
export type Features = { aiSentences: boolean; deepMining: boolean; prepTwRate: PrepTwRate; slideMinSec: number };
export const FEATURE_LIST = [
  { key: "aiSentences", label: "AI 예시 문장", desc: "문장 만들기에서 AI가 고른 낱말로 예시 문장을 여러 개 만들어 줘요. 꺼 두면 학생은 자료 문장·직접 쓰기·다듬기만 써요." },
  { key: "deepMining", label: "텍스트 마이닝 딥러닝", desc: "텍스트 마이닝 설정에서 뜻 임베딩(딥러닝) 방식을 고를 수 있어요. 꺼 두면 TF-IDF·LDA 만 보여요." },
] as const satisfies readonly { key: { [K in keyof Features]: Features[K] extends boolean ? K : never }[keyof Features]; label: string; desc: string }[];
export function normalizeFeatures(v: unknown): Features {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const prepTwRate = o.prepTwRate === 0.5 || o.prepTwRate === 0.75 || o.prepTwRate === 1 ? o.prepTwRate : 0.25;
  const slideMinSec = typeof o.slideMinSec === "number" && Number.isFinite(o.slideMinSec) ? Math.min(60, Math.max(0, Math.round(o.slideMinSec))) : 3;
  return { aiSentences: o.aiSentences === true, deepMining: o.deepMining === true, prepTwRate, slideMinSec };
}
/** 꺼진 기능 자리에 학생에게 보이는 말 */
export const FEATURE_LOCKED = "선생님이 이 기능을 제한했어요";

/** 단계(collect, analyze 등)가 속한 과정 */
export function processOf(stage: StageKey): ModeProcess | null {
  return MODE_PROCESSES.find((p) => (p.stages as readonly string[]).includes(stage))?.key ?? null;
}

/** 이 단계를 개별로 하는지 (표현하기는 writingMode가 따로 정한다) */
export function isIndividualStage(stage: StageKey, modes: StageModes) {
  const p = processOf(stage);
  return p ? modes[p] === "individual" : false;
}

export function normalizeOpenStages(stages: string[]): string[] {
  return [...new Set(stages.map((s) => s === "reflect" ? "postsurvey" : s))];
}
