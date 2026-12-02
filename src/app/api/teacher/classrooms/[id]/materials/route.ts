import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireOwnClassroom } from "@/lib/auth";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";
import { mediaKeyFromLabel } from "@/lib/media";

type Ctx = { params: Promise<{ id: string }> };

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

const Row = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(200_000),
  source: text(200),
  url: text(2000).refine((v) => !v || /^https?:\/\//i.test(v), "링크는 http:// 또는 https://로 시작해야 해요."),
  publishedAt: text(50),
  mediaType: text(60),
  group: text(30),
});

const Body = z.object({
  /** all: 모든 모둠에 똑같이, column: 줄마다 '모둠' 열을 따른다 */
  target: z.enum(["all", "column"]),
  rows: z.array(Row).min(1, "올릴 자료가 없어요.").max(300, "한 번에 300개까지 올릴 수 있어요."),
});

/**
 * 교사가 엑셀(또는 CSV)로 분석할 자료 원문을 한꺼번에 올린다.
 * 링크가 있으면 온라인 자료, 없으면 오프라인 자료. 작성자는 비워 두어 '교사가 올린 자료'로 남긴다.
 */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { teacher } = await requireOwnClassroom(id);
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "자료 표를 확인해 주세요.");
  const { target, rows } = parsed.data;

  const groups = await db.group.findMany({ where: { classroomId: id }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] });
  if (!groups.length) throw new ApiError(400, "먼저 모둠을 하나 이상 만들어 주세요.");
  const byName = new Map(groups.map((g) => [g.name.trim(), g.id]));

  const data: Prisma.MaterialCreateManyInput[] = [];
  const skipped: { row: number; reason: string }[] = [];
  rows.forEach((r, i) => {
    const targets =
      target === "all"
        ? groups.map((g) => g.id)
        : r.group && byName.has(r.group)
          ? [byName.get(r.group)!]
          : [];
    if (!targets.length) {
      skipped.push({ row: i + 1, reason: r.group ? `'${r.group}' 모둠이 없어요` : "모둠 칸이 비어 있어요" });
      return;
    }
    const isOnline = !!r.url;
    targets.forEach((groupId) =>
      data.push({
        classroomId: id,
        groupId,
        authorId: null,
        isOnline,
        mediaType: mediaKeyFromLabel(r.mediaType, isOnline),
        title: r.title,
        url: r.url,
        source: r.source,
        publishedAt: r.publishedAt,
        content: r.content,
        inputMethod: "teacher_bulk",
      }),
    );
  });

  const created = data.length ? (await db.material.createMany({ data })).count : 0;
  await logEvent({
    classroomId: id,
    actorType: "teacher",
    actorId: teacher.id,
    actorName: teacher.name,
    type: "teacher.materials_bulk",
    payload: { target, rows: rows.length, created, skipped: skipped.length, titles: rows.map((r) => r.title).slice(0, 50) },
  });
  return NextResponse.json({ created, rows: rows.length, groups: target === "all" ? groups.length : null, skipped });
});
