import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireStudent } from "@/lib/auth";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";
import { surveyItems, validAnswer, type SurveyKind } from "@/lib/survey-items";
import { isSandbox } from "@/lib/sandbox";

const Kind = z.enum(["pre", "post"]);

function kindOf(req: Request): SurveyKind {
  return Kind.parse(new URL(req.url).searchParams.get("kind"));
}

/** 내 설문 답 { answers, submittedAt } */
export const GET = handle(async (req: Request) => {
  const st = await requireStudent();
  const kind = kindOf(req);
  let r = await db.surveyResponse.findUnique({ where: { studentId_kind: { studentId: st.id, kind } } });
  // 시험용 반(88888): 사전 설문은 예시 답으로 이미 제출된 상태로 시작한다(시연·시험 때 78문항을 매번 누르지 않게). 연구 내보내기에서는 이 반이 빠진다.
  if (!r && kind === "pre" && isSandbox(st.classroom)) {
    const answers = Object.fromEntries(surveyItems("pre").map((it, i) => [it.id, it.scale === "S10" ? 5 + (i % 4) : 2 + (i % 3)]));
    r = await db.surveyResponse.create({ data: { studentId: st.id, classroomId: st.classroomId, kind, answers, submittedAt: new Date() } });
  }
  return NextResponse.json({ answers: (r?.answers as Record<string, number>) ?? {}, submittedAt: r?.submittedAt ?? null });
});

const Body = z.object({ kind: Kind, answers: z.record(z.string(), z.number()), submit: z.boolean().optional() });

/** 보낸 문항만 합쳐 저장. submit=true면 모든 문항이 답해졌는지 보고 제출 시각을 남긴다(다시 제출 가능). */
export const PUT = handle(async (req: Request) => {
  const st = await requireStudent();
  const { kind, answers, submit } = Body.parse(await req.json());
  const items = surveyItems(kind);
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const [k, v] of Object.entries(answers)) {
    const it = byId.get(k);
    if (!it || !validAnswer(it, v)) throw new ApiError(400, `잘못된 답이에요 (${k}).`);
  }
  const r = await db.$transaction(async (tx) => {
    const where = { studentId_kind: { studentId: st.id, kind } };
    const cur = await tx.surveyResponse.findUnique({ where });
    const merged = { ...((cur?.answers as Record<string, number>) ?? {}), ...answers };
    let submittedAt = cur?.submittedAt ?? null;
    if (submit) {
      const missing = items.filter((i) => merged[i.id] == null).map((i) => i.id);
      if (missing.length) throw new ApiError(400, `아직 답하지 않은 문항이 ${missing.length}개 있어요.`);
      submittedAt = new Date();
    }
    return tx.surveyResponse.upsert({
      where,
      create: { studentId: st.id, classroomId: st.classroomId, kind, answers: merged, submittedAt },
      update: { answers: merged, submittedAt },
    });
  });
  if (submit) {
    await logEvent({ classroomId: st.classroomId, groupId: st.groupId, actorType: "student", actorId: st.id, actorName: st.name, stage: kind === "pre" ? "presurvey" : "postsurvey", type: "survey.submit", payload: { kind } });
  }
  return NextResponse.json({ answers: r.answers, submittedAt: r.submittedAt });
});
