import { NextResponse } from "next/server";
import { z } from "zod";
import { handle, requireOwnClassroom } from "@/lib/auth";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";
import { STAGE_KEYS, normalizeFeatures, normalizeOpenStages, normalizeStageModes } from "@/lib/stages";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { classroom } = await requireOwnClassroom(id);
  const [groups, students] = await Promise.all([
    db.group.findMany({ where: { classroomId: id }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] }),
    db.student.findMany({
      where: { classroomId: id },
      orderBy: { name: "asc" },
      select: { id: true, name: true, groupId: true, createdAt: true, lastSeenAt: true, reflection: { select: { answers: true } }, surveys: { where: { submittedAt: { not: null } }, select: { kind: true } } },
    }),
  ]);
  return NextResponse.json({ classroom: { ...classroom, openStages: normalizeOpenStages(classroom.openStages), stageModes: normalizeStageModes(classroom.stageModes), features: normalizeFeatures(classroom.features) }, groups, students: students.map(({ reflection, surveys, ...student }) => { const a = (reflection?.answers ?? {}) as Record<string, string>; const sent = (k: string) => surveys.some((s) => s.kind === k); return { ...student, surveys: { pre: a["survey:presurvey"] === "done" || sent("pre"), post: a["survey:postsurvey"] === "done" || sent("post") } }; }) });
});

const Patch = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  // 예전 학급의 'generate'(분석에 합쳐짐)는 받아서 걸러낸다
  openStages: z
    .array(z.string())
    .transform((v) => normalizeOpenStages(v).filter((k) => (STAGE_KEYS as string[]).includes(k)))
    .optional(),
  writingMode: z.enum(["group", "individual", "both"]).optional(),
  /** 단계별 활동 방식. 바꾼 과정만 보내도 된다 */
  stageModes: z
    .object({
      plan: z.enum(["group", "individual"]),
      generate: z.enum(["group", "individual"]),
      organize: z.enum(["group", "individual"]),
      reflect: z.enum(["group", "individual"]),
      surveys: z.object({ pre: z.string().max(500).regex(/^https:\/\//).url().or(z.literal("")).optional(), post: z.string().max(500).regex(/^https:\/\//).url().or(z.literal("")).optional() }).optional(),
    })
    .partial()
    .optional(),
  allowPeerView: z.boolean().optional(),
  selfSelectGroup: z.boolean().optional(),
  // 예전 학급의 'bertopic'(지금은 없는 방법)은 받아서 걸러낸다
  enabledMethods: z
    .array(z.string())
    .transform((v) => v.filter((m) => m === "tfidf_kmeans" || m === "lda"))
    .optional(),
  archived: z.boolean().optional(),
  /** 반마다 켜는 기능. 바꾼 것만 보내도 된다 */
  features: z.object({ aiSentences: z.boolean(), deepMining: z.boolean(), prepTwRate: z.union([z.literal(0.25), z.literal(0.5), z.literal(0.75), z.literal(1)]), slideMinSec: z.number().int().min(0).max(60) }).partial().optional(),
});

export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { teacher, classroom: before } = await requireOwnClassroom(id);
  const { stageModes, features, ...rest } = Patch.parse(await req.json());
  const data = {
    ...rest,
    ...(stageModes ? { stageModes: { ...normalizeStageModes(before.stageModes), ...stageModes } } : {}),
    ...(features ? { features: { ...normalizeFeatures(before.features), ...features } } : {}),
  };
  const updated = await db.classroom.update({ where: { id }, data });
  const classroom = { ...updated, stageModes: normalizeStageModes(updated.stageModes), features: normalizeFeatures(updated.features) };
  await logEvent({
    classroomId: id,
    actorType: "teacher",
    actorId: teacher.id,
    actorName: teacher.name,
    type: "teacher.classroom_update",
    payload: data,
  });
  return NextResponse.json({ classroom });
});

export const DELETE = handle(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  await requireOwnClassroom(id);
  await db.classroom.delete({ where: { id } });
  return NextResponse.json({ ok: true });
});
