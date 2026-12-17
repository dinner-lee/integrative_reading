import type { LiveList, LiveMap, LiveObject } from "@liveblocks/client";

export type Decision = "undecided" | "selected" | "hold" | "excluded";

export type ClusterData = {
  id: string;
  name: string;
  /** 이 묶음의 공통점·쓸모에 대한 모둠 메모 */
  note: string;
  /** 분석이 뽑은 대표 낱말 (참고용, 고정) */
  keywords: string[];
  origin: "ai" | "human";
  materialIds: LiveList<string>;
};

export type DecisionData = {
  status: Decision;
  reason: string;
  updatedBy: string;
  updatedAt: number;
};

export type SectionData = {
  id: string;
  title: string;
  role: "intro" | "body" | "conclusion";
  /** 이 부분에서 전할 중심 내용 */
  point: string;
  /** 프로토A: 근거 묶음의 id. 예전 개요에는 없을 수 있다. */
  evidenceClusterId?: string;
  materialIds: LiveList<string>;
  /** text = 조직하기에서 ✏️ 로 고친 글(없으면 자료 원문) */
  evidence?: { materialId: string; sentenceNo: number; text?: string }[];
  /** 짝 맞추기(시험용 반)에서 보낸 칸: 그 줄의 id, 이음말, 반론 줄 여부. 그 밖의 칸에는 없다 */
  pairId?: string;
  link?: string;
  counter?: boolean;
};

export type QftQuestion = { id: string; authorId: string; authorName: string; text: string; mark: "" | "open" | "closed"; parentId?: string;
  /** 지운 질문(숨김). 기록은 남기고 학생 화면에서만 뺀다. rank·planAt = 지울 때 있던 순위 칸·내 계획 줄 번호(없으면 -1), 되돌릴 때 쓴다 */
  deleted?: { by: string; byName: string; at: number; rank: number; planAt: number } };

export type MemberPlan = { purpose: string; audience: string; questions: string };

/** 모둠이 함께 쓰는 분석 조건. 자료는 '뺀 자료'만 적어 두어, 나중에 등록한 자료는 자동으로 들어간다 */
export type SharedConditions = {
  method: "tfidf_kmeans" | "lda";
  excludedIds: string[];
  preprocess: { pos: "nouns" | "nouns_verbs" | "content"; stopwords: string[]; minLength: number };
  mining: { k: number | null; minDf: number; maxDf: number; ngram: 1 | 2 };
};

declare global {
  interface Liveblocks {
    Presence: {
      stage: string | null;
      /** 지금 보고 있는 대상(묶음 id, 개요 칸 id 등) */
      focus: string | null;
    };
    Storage: {
      qft?: LiveObject<{ focus: string; focusSource: "recommended" | "custom"; questions: LiveMap<string, LiveObject<QftQuestion>>; selectedIds: string[]; reason: string }>;
      plan: LiveObject<{ topic: string; purpose: string; audience: string; format: string }>;
      memberPlans: LiveMap<string, LiveObject<MemberPlan>>;
      board: LiveObject<{ runId: string | null; method: string | null; adoptedAt: number; adoptedBy: string }>;
      /** 배열 순서 = 우선순위 */
      clusters: LiveList<LiveObject<ClusterData>>;
      decisions: LiveMap<string, LiveObject<DecisionData>>;
      outline: LiveList<LiveObject<SectionData>>;
      /** 조직하기 「주장–근거 짝 맞추기」의 줄(시험용 반만 씀, 예전 방에는 없음). src/lib/pairs.ts */
      pairs?: LiveList<LiveObject<import("./src/lib/pairs").PairRow>>;
      /** 낱말 지도 「📝 내가 만든 문장」(시험용 반만 씀, 예전 방에는 없음). src/components/workspace/analysis/SentenceMaker.tsx */
      mySentences?: LiveList<LiveObject<import("./src/lib/pairs").MySentence>>;
      /** 낱말 지도 「직접 문장 쓰기」 쓰던 글(학생 id 마다, 칠 때마다 자동 저장). src/components/workspace/analysis/SentenceMaker.tsx */
      sentenceDrafts?: LiveMap<string, string>;
      /** 표현하기 「글로 묶기」 배치(조각 순서·접속사·문단), 글(field)마다. src/lib/wrap.ts */
      wrapPlans?: LiveMap<string, import("./src/lib/wrap").WrapPlan>;
      /** 표현하기 종이 목록(글 field 마다 JSON [{id,at,trashed?}]). 첫 종이 = 원래 글 칸. src/components/workspace/write/Versions.tsx */
      writeVersions?: LiveMap<string, string>;
      /** 표현하기 「조직하기(템플릿)」 탭에서 고친 줄(종이 field 마다 JSON {줄 key: 글}) */
      writeTpl?: LiveMap<string, string>;
      /** 편집기 field별 글 제목 (예전 방에는 없을 수 있음) */
      titles?: LiveMap<string, string>;
      /** 분석 조건 (예전 방에는 없을 수 있음) */
      analysis?: LiveObject<{ cond: SharedConditions | null }>;
      /** 시험용 반(88888): 모둠이 함께 쓰는 SchoolAI 채팅방 주소. src/components/workspace/SchoolAiPanel.tsx */
      schoolaiUrl?: string;
    };
    UserMeta: {
      id: string;
      info: { name: string; color: string; role: "student" | "teacher"; groupName?: string };
    };
    RoomEvent: { type: "materials-changed" } | { type: "runs-changed" };
    ThreadMetadata: {
      stage: string;
      /** 묶음 id, 개요 칸 id, 편집기 field 등 */
      target: string;
    };
    RoomInfo: { name: string };
  }
}

export {};
