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
  /** 「3단계 자료 분석하기 2.0」(내 질문 → 문장 카드 → 바구니 3개). false면 1.0 화면 그대로. 연구 비교용 */
  analyzeV2: true,
  /** 자료 불러오기 창의 「🔎 뉴스 검색」(키 없이 Bing 뉴스 RSS → 고른 기사만 원문 본문 추출). false면 숨김 */
  newsSearch: true,
  /** 키워드로 불러오기(키 필요)에 보일 출처. 비면 그 탭 자체를 숨긴다. 사장님 12/9 빅카인즈 엑셀 삭제 — 네이버·KCI·RISS 코드는 숨긴 채 남김 */
  importSources: [] as readonly ("naver" | "kci" | "riss")[],
  // 수업용 실제 영상 주소가 준비되면 교체한다. 준비 전에는 외부 이동하지 않는다.
  demoVideoUrl: "https://example.com/proto-a-demo",
  demoVideoReady: false,
} as const;

/** 학생 입장에 학번을 요구한다. */
export const requireStudentId: boolean = true;
