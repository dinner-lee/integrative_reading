import { STAGES } from "./stages";
const number = (key: string) => String(STAGES.findIndex((s) => s.key === key) + 1);
/** step = 배지에 보이는 단계 번호, stage = 단계 색(STAGE_COLORS) 열쇠 */
export const STEP_GUIDE_CONTENT: Record<string, { step: string; stage: string; title: string; how: string }> = {
  focus: { step: `${number("plan")}-1`, stage: "plan", title: "질문 초점", how: "관심 전공의 상황을 고르거나 직접 상황을 써요." },
  questions: { step: `${number("plan")}-2`, stage: "plan", title: "질문 쏟아내기", how: "상황을 보고 떠오르는 질문을 자유롭게 적어 추가해요." },
  classify: { step: `${number("plan")}-3`, stage: "plan", title: "질문 분류", how: "질문 카드를 끌거나 단추를 눌러 닫힌 질문과 열린 질문으로 나눠요. 닫힌 질문은 답이 짧게 정해져 있는 질문, 열린 질문은 이유나 설명이 필요하고 사람마다 답이 다를 수 있는 질문이에요." },
  priority: { step: `${number("plan")}-4`, stage: "plan", title: "우선순위", how: "닫힌 질문과 열린 질문에서 우선순위를 정해 1위·2위·3위 칸으로 옮겨요. 카드를 끌어 놓거나 순위 단추를 눌러요." },
  apply: { step: `${number("plan")}-5`, stage: "plan", title: "계획에 넣기", how: "순위에 고른 질문은 내 계획에 바로 들어가요. 주황색으로 깜빡이는 단추가 보이면 눌러 빠진 질문을 넣어요." },
  collect: { step: number("collect"), stage: "collect", title: "자료 모으기", how: "질문과 관련된 자료를 찾아 모아요. 자료의 출처도 함께 살펴봐요." },
  analyze: { step: number("analyze"), stage: "analyze", title: "자료 분석하기", how: "자료를 분석하고 묶음을 살펴본 뒤 글에 쓸 자료를 골라요." },
  organize: { step: number("organize"), stage: "organize", title: "조직하기", how: "선정한 자료를 개요의 알맞은 칸으로 옮기고 글의 흐름을 정해요." },
  write: { step: number("write"), stage: "write", title: "글쓰기", how: "개요와 자료를 참고해 직접 글을 쓰고 근거를 확인해요." },
  presurvey: { step: number("presurvey"), stage: "presurvey", title: "사전 설문", how: "글쓰기 활동 전에 설문에 답해요. 문항마다 답을 고르고(자동 저장), 다 답했으면 『제출하기』를 눌러요." },
  postsurvey: { step: number("postsurvey"), stage: "postsurvey", title: "사후 설문", how: "활동을 마치고 설문에 답해요. 돌아보며 솔직하게 써요." },
};
