import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireGroupedStudent } from "@/lib/auth";
import { analysisPost } from "@/lib/analysis";
import { db } from "@/lib/db";

const Body = z.object({
  questions: z.array(z.string().trim().min(1).max(1000)).max(100),
  materialIds: z.array(z.string()).max(200),
  personal: z.boolean(),
});

export const POST = handle(async (req: Request) => {
  const st = await requireGroupedStudent();
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) throw new ApiError(400, "질문과 자료를 확인해 주세요.");
  const { questions, materialIds, personal } = parsed.data;
  const materials = await db.material.findMany({
    where: { groupId: st.groupId, deletedAt: null, id: { in: materialIds }, ...(personal ? { OR: [{ authorId: st.id }, { authorId: null }] } : {}) },
    select: { id: true, title: true, content: true },
  });
  const result = await analysisPost("/thought-map", { questions, docs: materials.map((m) => ({ id: m.id, title: m.title, text: m.content })) });
  return NextResponse.json(result);
});
