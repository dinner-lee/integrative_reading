/** false로 바꾸면 프로토A의 새 UI 전체를 숨긴다. 기존 산출물은 보존한다. */
export const SCAFFOLD_CONFIG = {
  enabled: true,
  questionMatch: true,
  matchMode: "hybrid" as "tfidf" | "hybrid" | "emb",
  matchView: "words" as "words" | "plain",
  evidenceScaffold: true,
  writeCheck: true,
  facetMap: true,
  thoughtMap: true,
  qftPanel: true,
  dropPulse: true,
  exampleGuide: true,
  stepGuide: true,
  coachApi: false,
  // 수업용 실제 영상 주소가 준비되면 교체한다. 준비 전에는 외부 이동하지 않는다.
  demoVideoUrl: "https://example.com/proto-a-demo",
  demoVideoReady: false,
} as const;

/** 학생 입장에 학번을 요구한다. */
export const requireStudentId: boolean = true;
