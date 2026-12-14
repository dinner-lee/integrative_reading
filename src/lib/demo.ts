import "server-only";
import { db } from "./db";
import { logEvent } from "./log";
import { projectTitle } from "./project";
import { runSeed, seedState } from "./sandbox-seed";
import { EXAMPLES } from "./scaffold-examples";
import { STAGE_KEYS } from "./stages";
import { surveyItems } from "./survey-items";

/*
 * 시연용 반(2026-12-14 사장님: 다른 선생님께 로그인된 채로 보여 줄 완성 예시 계정).
 * 반·학생·프로젝트·내용을 모두 서버가 만든다(배포판의 DB·Liveblocks 키로). 다른 반은 건드리지 않는다.
 *   들어가기: GET /demo         — 처음이면 만들고 채운 뒤 시연 학생으로 로그인해 /workspace 로
 *   되돌리기: GET /demo?reset=1 — 이 반의 내용만 처음 상태로 다시 채운다
 * 내용 = 예시 세트 1(생성형 AI 과제 평가). 조직하기·표현하기는 「쓰는 중」: 문단 2개 완성 + 3번째 30%.
 * 연구 데이터 내보내기에서 빠진다(export 라우트). 시험용 반(88888)과 달리 실제 학생 화면 그대로 보인다.
 */
export const DEMO_CODE = "DEMO1214";
const DEMO_NAME = "시연용(질문있는 학교)";
const DEMO_STUDENT = "20000시연학생";
const SET = 1;
export const isDemo = (c: { inviteCode: string }) => c.inviteCode === DEMO_CODE;

function demoExample() {
  const e = EXAMPLES[SET];
  return {
    ...e,
    outline: e.outline.map((s, i) =>
      i < 2 ? s : i === 2 ? { ...s, point: "그대로 베끼는 문제는 있지만,", ev: [] } : { ...s, point: "", ev: [] },
    ),
    draft: [e.draft[0], e.draft[1], ["물론 AI 문장을 그대로 낸 적이 있다는 학생이 17%였다는 조사를 보면 걱정은 당연하다. AI 사용을 마냥 허용하면"]],
    reflection: { ...e.reflection, compare: "", conditions: "", limit: "" },
  };
}

/** 반·프로젝트·학생을 찾거나 만들고, 비었거나 reset 이면 채운다. 시연 학생을 돌려준다 */
export async function ensureDemo(reset: boolean) {
  let c = await db.classroom.findUnique({ where: { inviteCode: DEMO_CODE } });
  if (!c) {
    const owner = await db.classroom.findFirst({ where: { inviteCode: { in: ["CLASSA", "88888"] } }, orderBy: { inviteCode: "desc" }, select: { teacherId: true } });
    const teacherId = owner?.teacherId ?? (await db.teacher.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } }))?.id;
    if (!teacherId) throw new Error("교사를 찾지 못했어요.");
    c = await db.classroom.create({ data: { teacherId, name: DEMO_NAME, inviteCode: DEMO_CODE, openStages: [...STAGE_KEYS, "reflect"], writingMode: "group" } });
  }
  let st = await db.student.findUnique({ where: { classroomId_name: { classroomId: c.id, name: DEMO_STUDENT } } });
  if (!st?.groupId) {
    const e = EXAMPLES[SET];
    const g = await db.group.create({ data: { classroomId: c.id, name: projectTitle(e.picks[0]), order: 0 } });
    st = st
      ? await db.student.update({ where: { id: st.id }, data: { groupId: g.id } })
      : await db.student.create({ data: { classroomId: c.id, name: DEMO_STUDENT, groupId: g.id } });
    // 개인 프로젝트 주인 기록(src/lib/project.ts myProjects)
    await logEvent({ classroomId: c.id, groupId: g.id, actorType: "student", actorId: st.id, actorName: st.name, type: "project.create", payload: { demo: true } });
  }
  const t = { classroomId: c.id, groupId: st.groupId! };
  const s = await seedState(t);
  if (s?.status === "running") return st;
  if (reset || s?.status !== "done") {
    await runSeed({ ...t, set: SET, scope: "all", mode: "replace", by: { id: st.id, name: st.name }, example: demoExample() });
    const after = await seedState(t);
    if (after?.status !== "done") throw new Error(after?.error ?? "시연 내용을 채우지 못했어요.");
    const answers = Object.fromEntries(surveyItems("pre").map((it, i) => [it.id, it.scale === "S10" ? 5 + (i % 4) : 2 + (i % 3)]));
    await db.surveyResponse.upsert({
      where: { studentId_kind: { studentId: st.id, kind: "pre" } },
      create: { studentId: st.id, classroomId: c.id, kind: "pre", answers, submittedAt: new Date() },
      update: { answers, submittedAt: new Date() },
    });
  }
  return st;
}
