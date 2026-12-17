import type { Features, StageModes } from "@/lib/stages";

export type Material = {
  id: string;
  groupId: string;
  isOnline: boolean;
  mediaType: string;
  title: string;
  url: string | null;
  source: string | null;
  publishedAt: string | null;
  imageUrl?: string | null;
  content: string;
  note: string | null;
  inputMethod: "manual" | "file";
  fileName: string | null;
  extractedChars: number | null;
  createdAt: string;
  updatedAt: string;
  author: { id: string; name: string } | null;
  /** 자료번호(등록 순서, 지운 자료도 세어 고정). 예시 자료처럼 없으면 목록 순서로 */
  no?: number;
};

export type Me = {
  student: { id: string; name: string; /** 사전설문을 끝냈는지(처음 들어온 학생은 사전설문부터) */ presurveyDone?: boolean };
  group: { id: string; name: string; roomId: string } | null;
  members: { id: string; name: string }[];
  /** 개인 프로젝트(학생 한 명짜리 모둠) 목록. 시험용 반은 없음(모둠으로 씀) */
  projects?: { id: string; name: string }[];
  classroom: {
    id: string;
    name: string;
    openStages: string[];
    writingMode: "group" | "individual" | "both";
    stageModes: StageModes;
    allowPeerView: boolean;
    selfSelectGroup: boolean;
    /** 시험용 반(초대 코드 88888): 학생이 모둠을 스스로 만들고 지울 수 있다 */
    sandbox?: boolean;
    enabledMethods: string[];
    /** 선생님이 켠 기능(AI 예시 문장·마이닝 딥러닝). 기본 꺼짐 */
    features?: Features;
  };
  /** seed: 시험용 반의 「예시 채우기」 상태(가장 최근 것) */
  groups: { id: string; name: string; roomId: string; students: number; materials: number; seed?: { status: "running" | "done" | "failed" | "cleared"; step: number; total: number; label: string; set?: number; scope?: "plan" | "collect" | "analyze" | "all"; mode?: "replace" | "fill"; error?: string; skipped?: string[] } }[];
};

export type Term = { term: string; weight: number; tf?: number; idf?: number; count?: number };

/** 같은 문장에 함께 나온 짝: a = 핵심 구, b = 서술어 또는 다른 핵심 구. count = 함께 나온 문장 수 */
export type Relation = { a: string; b: string; kind: "predicate" | "phrase"; count: number; pmi: number };

export type RunResult = {
  method: "tfidf_kmeans" | "lda" | "bertopic";
  k: number;
  vocabSize: number;
  docs: {
    id: string;
    title: string;
    cluster: number;
    fit: number;
    tokenCount: number;
    topTerms: Term[];
    /** 의미 있는 구(명사구) — 2026-12-09 이전 결과에는 없음 */
    topPhrases?: Term[];
    coords: [number, number];
    topicDist?: number[];
  }[];
  /** center: k-평균 묶음 중심을 자료 지도(PCA)와 같은 축에 투영한 좌표 */
  clusters: { id: number; size: number; terms: Term[]; phrases?: Term[]; relations?: Relation[]; docIds: string[]; center?: [number, number] | null }[];
  /** 서술어 기본형 → 원문에 나온 모양(원문 찾기 형광용). 2026-12-09 연결 관계 이전 결과에는 없음 */
  forms?: Record<string, string[]>;
  /** 구 점수 방식: keybert(c-TF-IDF + 뜻 임베딩) 또는 ctfidf(임베딩 없음) */
  phraseMethod?: "keybert" | "ctfidf" | "none";
  similarity: number[][];
  metrics: { silhouette?: number; inertia?: number; perplexity?: number };
  /** k-평균: 묶음 수별 관성·실루엣, LDA: 주제 수별 혼란도 */
  kCandidates: { k: number; silhouette?: number; inertia?: number; perplexity?: number }[];
  /** 문서-낱말 행렬 앞부분 (TF-IDF 또는 낱말 빈도). 2026-12 이전 결과에는 없음 */
  matrix?: { kind: "tfidf" | "count"; terms: string[]; values: number[][]; shape: [number, number] };
  /** 자료 지도 축 이름 (PCA 설명 분산 포함) */
  axes?: string[];
  /** LDA 주제 사이 거리 지도 (Jensen-Shannon 거리 + PCoA), size는 전체에서 차지하는 비중 */
  topicMap?: { id: number; x: number; y: number; size: number }[];
  preprocessing: {
    id: string;
    title: string;
    stats: PreprocessStats;
    removed: Removed;
    morphemes: Morpheme[];
    tokensPreview: string[];
  }[];
  warnings: string[];
};

export type PreprocessStats = {
  chars: number;
  morphemes: number;
  kept: number;
  removedByPos: number;
  removedByStopword: number;
  removedByLength: number;
};
export type Removed = Record<"pos" | "stopword" | "length", { word: string; count: number }[]>;
export type Morpheme = { form: string; tag: string; kept: boolean };

export type RunParams = {
  preprocess: { pos: "nouns" | "nouns_verbs" | "content"; stopwords: string[]; minLength: number };
  mining: { k: number | null; minDf: number; maxDf: number; ngram: 1 | 2 };
};

export type RunSummary = {
  id: string;
  method: RunResult["method"];
  params: RunParams;
  materialIds: string[];
  note: string | null;
  createdAt: string;
  createdBy: { id: string; name: string } | null;
  summary: { k: number; clusters: { size: number; terms: string[] }[]; metrics: RunResult["metrics"]; warnings: number };
};

export type RunFull = Omit<RunSummary, "summary"> & { result: RunResult; groupId: string };
