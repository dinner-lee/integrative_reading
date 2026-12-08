import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireGroupedStudent } from "@/lib/auth";
import { analysisPost } from "@/lib/analysis";
import { db } from "@/lib/db";

const Body = z.object({ clusters: z.array(z.object({ id: z.string().max(200), keywords: z.array(z.string().max(100)).max(40), materialIds: z.array(z.string()).max(200), refs: z.array(z.object({ materialId: z.string(), sentenceNo: z.number().int().positive() })).max(500).optional() })).max(100), personal: z.boolean() });
export const POST = handle(async (req: Request) => {
  const st = await requireGroupedStudent();
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) throw new ApiError(400, "묶음과 자료를 확인해 주세요.");
  const { clusters, personal } = parsed.data;
  const materials = await db.material.findMany({ where: { groupId: st.groupId, deletedAt: null, id: { in: [...new Set(clusters.flatMap((c) => c.materialIds))] }, ...(personal ? { OR: [{ authorId: st.id }, { authorId: null }] } : {}) }, select: { id: true, title: true, content: true } });
  return NextResponse.json(await analysisPost("/evidence", { clusters: clusters.map((c) => ({ id: c.id, keywords: c.keywords, refs: c.refs ?? [], docs: materials.filter((m) => c.materialIds.includes(m.id)).map((m) => ({ id: m.id, title: m.title, text: m.content })) })) }));
});
