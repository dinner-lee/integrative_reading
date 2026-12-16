import { STAGES, type StageKey } from "./stages";

/** 화면 상태에서 계산한 「한 일」. 체크리스트·빠진 곳 안내가 같은 값을 본다. */
export type Facts = {
  focus: boolean; questions: number; sorted: number; picked: number; reason: boolean; applied: boolean;
  materials: number; evidence: number; placed: number; points: number; sections: number;
  title: boolean; writeChars: number; reflect: number; reflectTotal: number;
};
export const EMPTY_FACTS: Facts = { focus: false, questions: 0, sorted: 0, picked: 0, reason: false, applied: false, materials: 0, evidence: 0, placed: 0, points: 0, sections: 0, title: false, writeChars: 0, reflect: 0, reflectTotal: 0 };

export type Req = {
  id: string;
  /** 이 일을 하는 단계(다른 단계에서 빠졌다고 알릴 때 이 단계로 옮긴다) */
  stage: StageKey;
  /** 체크리스트 한 줄 */
  label: string;
  /** 말풍선의 「'○○'으로 이동해요」에 들어갈 이름 */
  where: string;
  /** 이동해서 붉게 표시할 자리. 앞에서부터 처음 찾은 것 */
  target: string[];
  required: boolean;
  done: (f: Facts) => boolean;
};

const g = (key: string) => `[data-guide="${key}"]`;
const R = (id: string, stage: StageKey, label: string, where: string, target: string[], done: Req["done"], required = true): Req => ({ id, stage, label, where, target, required, done });

/** 단계별 필수 조건(required) + 권장 항목. 순서 = 하는 순서 */
export const REQS: Req[] = [
  R("focus", "plan", `${STAGES.findIndex((s) => s.key === "plan") + 1}-1 질문 초점 정하기`, `${STAGES.findIndex((s) => s.key === "plan") + 1}-1 질문 초점`, [g("focus")], (f) => f.focus),
  R("questions", "plan", `${STAGES.findIndex((s) => s.key === "plan") + 1}-2 질문 1개 이상 만들기`, `${STAGES.findIndex((s) => s.key === "plan") + 1}-2 질문 쏟아내기`, [g("questions")], (f) => f.questions >= 1),
  R("questions10", "plan", "질문 10개 이상 만들기", `${STAGES.findIndex((s) => s.key === "plan") + 1}-2 질문 쏟아내기`, [g("questions")], (f) => f.questions >= 10, false),
  R("sorted", "plan", `${STAGES.findIndex((s) => s.key === "plan") + 1}-3 닫힌·열린 칸으로 나누기`, `${STAGES.findIndex((s) => s.key === "plan") + 1}-3 질문 분류`, [g("classify")], (f) => f.sorted >= 1),
  R("picked", "plan", `${STAGES.findIndex((s) => s.key === "plan") + 1}-4 순위 1개 이상 정하기`, `${STAGES.findIndex((s) => s.key === "plan") + 1}-4 우선순위`, [g("priority")], (f) => f.picked >= 1),
  R("picked3", "plan", "1~3위 모두 채우기", `${STAGES.findIndex((s) => s.key === "plan") + 1}-4 우선순위`, [g("priority")], (f) => f.picked >= 3, false),
  R("reason", "plan", "고른 이유 쓰기", `${STAGES.findIndex((s) => s.key === "plan") + 1}-4 우선순위`, [g("priority")], (f) => f.reason, false),
  R("applied", "plan", `${STAGES.findIndex((s) => s.key === "plan") + 1}-5 고른 질문을 내 계획에 추가`, `${STAGES.findIndex((s) => s.key === "plan") + 1}-5 계획에 넣기`, [g("apply")], (f) => f.applied),

  R("materials", "collect", "자료 1개 이상 등록하기", `${STAGES.findIndex((s) => s.key === "collect") + 1} 자료 모으기`, [g("collect")], (f) => f.materials >= 1),
  R("materials4", "collect", "자료 4개 이상 모으기", `${STAGES.findIndex((s) => s.key === "collect") + 1} 자료 모으기`, [g("collect")], (f) => f.materials >= 4, false),

  R("evidence", "analyze", "「쓸 근거」에 1개 이상 담기", `${STAGES.findIndex((s) => s.key === "analyze") + 1} 자료 분석하기`, ['[data-drop="use"]', g("analyze")], (f) => f.evidence >= 1),
  R("evidence3", "analyze", "쓸 근거 3개 이상 담기", `${STAGES.findIndex((s) => s.key === "analyze") + 1} 자료 분석하기`, ['[data-drop="use"]', g("analyze")], (f) => f.evidence >= 3, false),

  R("placed", "organize", "근거를 개요 칸에 1개 이상 넣기", `${STAGES.findIndex((s) => s.key === "organize") + 1} 조직하기`, [g("organize")], (f) => f.placed >= 1),
  R("points", "organize", "칸마다 중심 내용 쓰기", `${STAGES.findIndex((s) => s.key === "organize") + 1} 조직하기`, [g("organize")], (f) => f.sections > 0 && f.points >= f.sections, false),

  R("title", "write", "글 제목 쓰기", `${STAGES.findIndex((s) => s.key === "write") + 1} 표현하기`, [g("write")], (f) => f.title, false),
  R("write450", "write", "글 450자 이상 쓰기", `${STAGES.findIndex((s) => s.key === "write") + 1} 표현하기`, [g("write")], (f) => f.writeChars >= 450),
  R("write600", "write", "권장 분량(600자 이상) 채우기", `${STAGES.findIndex((s) => s.key === "write") + 1} 표현하기`, [g("write")], (f) => f.writeChars >= 600, false),

];
const byId = new Map(REQS.map((r) => [r.id, r]));

/** 그 단계에 들어오기 전에 앞 단계에서 해 두어야 하는 것 */
const BEFORE: Record<StageKey, string[]> = { presurvey: [], postsurvey: [], plan: [], collect: [], prep: [], analyze: ["picked", "materials"], organize: ["evidence"], write: ["placed"] };

/** 체크리스트 창에 보일 그 단계의 줄(앞 단계에서 넘어와야 하는 것 + 이 단계 것) */
export const checklistOf = (stage: StageKey): Req[] => [...BEFORE[stage].map((id) => byId.get(id)!), ...REQS.filter((r) => r.stage === stage)];

/** 동작마다 먼저 되어 있어야 하는 것(순서대로). 처음 빠진 것을 말풍선으로 알린다 */
export const ACTION_NEEDS: Record<string, string[]> = {
  "plan.classify": ["questions"],
  "plan.rank": ["questions", "sorted"],
  "plan.apply": ["questions", "sorted", "picked"],
  "analyze.find": ["picked", "materials"],
  "organize.place": ["evidence"],
  "write.start": ["placed"],
  ...Object.fromEntries((Object.keys(BEFORE) as StageKey[]).map((s) => [`next.${s}`, checklistOf(s).filter((r) => r.required).map((r) => r.id)])),
};

export function firstMissing(action: string, f: Facts): Req | null {
  for (const id of ACTION_NEEDS[action] ?? []) { const r = byId.get(id); if (r && !r.done(f)) return r; }
  return null;
}
