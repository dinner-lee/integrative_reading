/** 사전·사후 설문 문항 (원본: 설문문항_20261213.md, 78문항). 사전 = A~G 전체, 사후 = A 빼고 73문항. */
export type SurveyScale = "L5a" | "L5" | "S10";
export type SurveyItem = { id: string; section: string; scale: SurveyScale; text: string; reverse?: boolean };
export type SurveyKind = "pre" | "post";

export const SCALE_LABELS: Record<SurveyScale, string[]> = {
  L5a: ["매우 낮은 편이다", "낮은 편이다", "보통이다", "높은 편이다", "매우 높은 편이다"],
  L5: ["전혀 그렇지 않다", "그렇지 않다", "보통이다", "그렇다", "매우 그렇다"],
  S10: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"],
};

export const SURVEY_SECTIONS: { key: string; title: string }[] = [{"key": "A", "title": "쓰기 기본 질문"}, {"key": "B", "title": "쓰기 효능감"}, {"key": "C", "title": "자료 통합적 쓰기"}, {"key": "D", "title": "쓰기 불안"}, {"key": "E", "title": "쓰기 상위 인지"}, {"key": "F", "title": "쓰기 신념"}, {"key": "G", "title": "디지털 리터러시"}];

export const SURVEY_ITEMS: SurveyItem[] = [
  { id: "A1", section: "A", scale: "L5a", text: "자신의 지난 국어 과목 성적은 어느 정도인가요?" },
  { id: "A2", section: "A", scale: "L5a", text: "평소 자신의 글쓰기 능력은 어느 정도라고 생각하나요?" },
  { id: "A3", section: "A", scale: "L5", text: "나는 학교에서 주제통합적 글쓰기에 대한 교육을 받은 적이 있다." },
  { id: "A4", section: "A", scale: "L5", text: "나는 사교육(학원, 과외)를 통해 주제통합적 글쓰기에 대한 교육을 받은 적이 있다." },
  { id: "A5", section: "A", scale: "L5", text: "나는 주제통합적 글쓰기를 수행한 경험이 있다." },
  { id: "B1", section: "B", scale: "L5", text: "글을 쓸 때, 나는 아이디어를 쉽게 얻을 수 있다." },
  { id: "B2", section: "B", scale: "L5", text: "글을 쓸 때, 나는 내 생각을 쉽게 조직할 수 있다." },
  { id: "B3", section: "B", scale: "L5", text: "수업시간에 설명하는 글(보고서 등)을 쓰면, 내가 쓴 글은 좋은 글로 뽑힐 것이다." },
  { id: "B4", section: "B", scale: "L5", text: "글을 쓸 때, 나는 글쓰기를 쉽게 시작할 수 있다." },
  { id: "B5", section: "B", scale: "L5", text: "글을 쓸 때, 나는 고쳐야 할 곳을 쉽게 찾아낼 수 있다." },
  { id: "B6", section: "B", scale: "L5", text: "글을 쓸 때, 나는 내 생각을 좋은 문장으로 쉽게 쓸 수 있다." },
  { id: "B7", section: "B", scale: "L5", text: "수업 시간에 이야기(소설, 동화 등)를 쓰면, 내가 쓴 글은 좋은 글로 뽑힐 것이다." },
  { id: "B8", section: "B", scale: "L5", text: "글을 쓸 때, 나는 글을 계속 써 나가는 것이 어렵지 않다." },
  { id: "B9", section: "B", scale: "L5", text: "수업 시간에 독서 결과 보고서(독후감, 독서 일지 등)를 쓰면, 내가 쓴 글은 좋은 글로 뽑힐 것이다." },
  { id: "B10", section: "B", scale: "L5", text: "글을 쓸 때, 나는 내가 실수한 것을 쉽게 바로 잡을 수 있다." },
  { id: "C1", section: "C", scale: "S10", text: "나는 여러 출처들의 내용을 통합하여 글을 쓸 수 있다." },
  { id: "C2", section: "C", scale: "S10", text: "내가 읽은 여러 자료들의 정보를 결합하고, 이를 바탕으로 새로운 독창적인 글을 쓸 수 있다." },
  { id: "C3", section: "C", scale: "S10", text: "읽은 자료의 내용이 통일성이 적더라도(관점이 복잡하더라도), 이를 바탕으로 나는 통일성 있는 글을 쓸 수 있다." },
  { id: "C4", section: "C", scale: "S10", text: "글을 쓸 때, 주제에 대해 읽은 다양한 자료들을 기반으로 주제에 대한 통합된(전체적인) 관점을 제시할 수 있다." },
  { id: "C5", section: "C", scale: "S10", text: "글을 쓸 때, 읽은 자료들에서 제시된 문제에 대한 다양한 주장을 평가하고 통합할 수 있다." },
  { id: "C6", section: "C", scale: "S10", text: "여러 출처 자료들을 기반으로 글을 쓸 때, 독자가 내가 쓴 내용을 쉽게 이해할 수 있도록 글을 구성할 수 있다." },
  { id: "C7", section: "C", scale: "S10", text: "여러 출처를 기반으로 글을 쓸 때, 다양한 관점 간의 차이점과 유사점을 설명할 수 있다." },
  { id: "D1", section: "D", scale: "L5", text: "짧은 에세이(글) 쓰기는 날 불안하게 만든다." },
  { id: "D2", section: "D", scale: "L5", text: "나는 짧은 에세이에 관한 시험을 완료해야 할 때 불안하고 서둘러야 하는 감정을 느낀다." },
  { id: "E1", section: "E", scale: "L5", text: "나는 누구에게 글을 쓰는지 그 독자에 대해 생각한다." },
  { id: "E2", section: "E", scale: "L5", text: "나는 수정을 글쓰기 과정의 일부로 생각한다." },
  { id: "E3", section: "E", scale: "L5", text: "나는 글쓰기 과제의 목적을 잊어버리는 경향이 있다.", reverse: true },
  { id: "E4", section: "E", scale: "L5", text: "나는 내 아이디어들을 정리하는 데 어려움을 겪는다.", reverse: true },
  { id: "E5", section: "E", scale: "L5", text: "나는 근거를 통해 내 주장을 뒷받침한다." },
  { id: "E6", section: "E", scale: "L5", text: "나는 글쓰기 과정을 여러 부분으로 나눈다." },
  { id: "E7", section: "E", scale: "L5", text: "나는 내 글의 대상 독자를 고려하는 것을 잊어버리는 경향이 있다.", reverse: true },
  { id: "E8", section: "E", scale: "L5", text: "나는 글쓰기에 필요한 정보를 수집하는 데 익숙하다." },
  { id: "E9", section: "E", scale: "L5", text: "나는 내 아이디어를 글로 써야 할 때 좌절감을 느낀다.", reverse: true },
  { id: "E10", section: "E", scale: "L5", text: "나는 글쓰기를 시작하기 전에 과제의 목적을 고려한다." },
  { id: "E11", section: "E", scale: "L5", text: "나는 내 주장이 잘 뒷받침되지 않는 부분을 탐색, 발견한다." },
  { id: "E12", section: "E", scale: "L5", text: "나는 쓰기 과제를 적시에 완료한다." },
  { id: "F1", section: "F", scale: "L5", text: "나는 글쓰기에서 가능한 한 자주 권위 있는 사람의 말을 인용하려고 노력한다." },
  { id: "F2", section: "F", scale: "L5", text: "글쓰기의 주된 목적은 다른 사람에게 정보를 그대로 제공하는 것이다." },
  { id: "F3", section: "F", scale: "L5", text: "내 글쓰기의 목표 중 하나는 가능한 한 적게 고치는 것이다." },
  { id: "F4", section: "F", scale: "L5", text: "나는 글을 쓸 때 책이나 기사 등에 대부분 의존한다." },
  { id: "F5", section: "F", scale: "L5", text: "성공적인 글쓰기의 열쇠는 권위 있는 사람들이 생각한 것을 정확하게 보고 하는 것이다." },
  { id: "F6", section: "F", scale: "L5", text: "내 글쓰기의 목적은 권위 있는 사람들이 그 주제에 대해 어떻게 생각하는지 전달하는 것이다." },
  { id: "F7", section: "F", scale: "L5", text: "나는 나의 글을 더 좋게 만들기 위해 글을 쓰다가 다시 읽어보며 검토한다." },
  { id: "F8", section: "F", scale: "L5", text: "나에게 글쓰기는 많은 감정이 개입되는 과정이다." },
  { id: "F9", section: "F", scale: "L5", text: "나는 필자(글을 쓰는 사람)로서 나만의 스타일(개성)을 발달시키려고 노력한다." },
  { id: "F10", section: "F", scale: "L5", text: "나는 가능한 나만의 특색이 있는 방식으로 글을 쓰려고 노력한다." },
  { id: "F11", section: "F", scale: "L5", text: "나는 내 글을 수정하기 위해 다시 돌아가는 것을 원한다." },
  { id: "F12", section: "F", scale: "L5", text: "나의 최고의 경험 중 몇몇은 내가 글을 쓰는 동안에 다가 왔다." },
  { id: "F13", section: "F", scale: "L5", text: "글쓰기는 내가 생각하고 있는 것에 대해 더욱 잘 이해할 수 있도록 돕는다." },
  { id: "F14", section: "F", scale: "L5", text: "나는 한 번 더 글을 수정할 수 있다면 나의 글을 더욱 향상시킬 수 있을 것 이라고 느낀다." },
  { id: "F15", section: "F", scale: "L5", text: "글쓰기는 아이디어들의 복잡성을 파악하는 데 도움이 된다." },
  { id: "F16", section: "F", scale: "L5", text: "나의 생각과 아이디어는 글을 쓰고 또 쓸수록 점점 더 명확해진다." },
  { id: "F17", section: "F", scale: "L5", text: "글을 쓰는 사람(필자)의 관점이 글에 나타나야 한다." },
  { id: "F18", section: "F", scale: "L5", text: "글쓰기는 종종 감정적인 경험이다." },
  { id: "F19", section: "F", scale: "L5", text: "글을 쓰는 사람(필자)은 자신의 글쓰기에 몰입해야 한다." },
  { id: "G1", section: "G", scale: "L5", text: "나는 학습에 필요한 정보를 수집할 수 있다." },
  { id: "G2", section: "G", scale: "L5", text: "나는 문제해결에 적절한 정보를 찾아 활용할 수 있다." },
  { id: "G3", section: "G", scale: "L5", text: "나는 수집한 정보를 기준을 세워 분류할 수 있다." },
  { id: "G4", section: "G", scale: "L5", text: "나는 학습을 위해 수집한 정보를 효과적으로 관리(보관하고 활용)할 수 있다." },
  { id: "G5", section: "G", scale: "L5", text: "나는 내가 수집한 정보를 활용하여 새로운 정보를 만들어 낼 수 있다." },
  { id: "G6", section: "G", scale: "L5", text: "나는 학습을 위해 온라인 정보를 찾아 활용할 수 있다." },
  { id: "G7", section: "G", scale: "L5", text: "나는 학습을 위해 정보를 수집한 후 정보의 정확성을 평가하여 활용한다." },
  { id: "G8", section: "G", scale: "L5", text: "나는 학습을 위해 수집한 자료를 정리하여 그래프나 도표를 만들어 관리한다." },
  { id: "G9", section: "G", scale: "L5", text: "나는 새로운 아이디어를 얻기 위해 다양한 미디어(인터넷, 모바일 기기 등)를 활용할 수 있다." },
  { id: "G10", section: "G", scale: "L5", text: "나는 미디어를 통해 전달되는 다양한 정보를 비판적으로 이해할 수 있다." },
  { id: "G11", section: "G", scale: "L5", text: "나는 화제 해결을 위해 적절한 미디어를 선택할 수 있다." },
  { id: "G12", section: "G", scale: "L5", text: "나는 미디어를 통해 전달되는 문제에 대한 정보를 비판적으로 이해할 수 있다." },
  { id: "G13", section: "G", scale: "L5", text: "나는 학습에 도움이 되는 애플리케이션을 찾아 활용한다." },
  { id: "G14", section: "G", scale: "L5", text: "나는 인터넷 등에서 정보를 수집할 때 각 매체가 가지고 있는 장점과 단점을 알고 있다." },
  { id: "G15", section: "G", scale: "L5", text: "나는 학습을 위해 온라인을 통해 다른 사람들과 정보를 교환할 수 있다." },
  { id: "G16", section: "G", scale: "L5", text: "나는 다른 사람의 사진이나 이미지, 아이디어를 사용할 때 그 출처를 밝힌다." },
  { id: "G17", section: "G", scale: "L5", text: "나는 다른 사람의 글을 그대로 사용하지 않고 내 말로 바꾸어 쓴다." },
  { id: "G18", section: "G", scale: "L5", text: "나는 다른 사람들의 저작권을 침해할 때 일어날 수 있는 문제점들에 대해 알고 있다." },
  { id: "G19", section: "G", scale: "L5", text: "나는 온라인 상에서 상대방에게 나쁜 말을 하거나 근거 없이 공격하지 않는다." },
  { id: "G20", section: "G", scale: "L5", text: "나는 정보에 접근하고 이용할 때 저작권을 침해해서는 안된다고 생각한다." },
  { id: "G21", section: "G", scale: "L5", text: "나는 온라인에서 지켜야 할 예절(네티켓)에 대해 알고 있다." },
  { id: "G22", section: "G", scale: "L5", text: "나는 정보를 수집해서 과제를 할 때 지켜야 하는 윤리에 대해서 알고 있다." },
  { id: "G23", section: "G", scale: "L5", text: "나는 내가 한 과제에 대한 저작권을 보호받아야 한다고 생각한다." },
];

export function surveyItems(kind: SurveyKind) {
  return kind === "pre" ? SURVEY_ITEMS : SURVEY_ITEMS.filter((i) => i.section !== "A");
}

/** 답이 그 문항 척도 안의 값인지 */
export function validAnswer(item: SurveyItem, v: unknown): v is number {
  return Number.isInteger(v) && (v as number) >= 1 && (v as number) <= SCALE_LABELS[item.scale].length;
}
