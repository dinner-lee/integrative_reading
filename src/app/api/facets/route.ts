import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireGroupedStudent } from "@/lib/auth";
import { analysisPost } from "@/lib/analysis";
import { db } from "@/lib/db";
import { FACETS } from "@/lib/facet-content";

const Body = z.object({ mission: z.union([z.literal(1), z.literal(2)]), materialIds: z.array(z.string()).max(200), personal: z.boolean() });
export const POST = handle(async (req: Request) => {
  const st = await requireGroupedStudent();
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) throw new ApiError(400, "미션과 자료를 확인해 주세요.");
  const { mission, materialIds, personal } = parsed.data;
  const materials = await db.material.findMany({ where: { groupId: st.groupId, deletedAt: null, id: { in: materialIds }, ...(personal ? { OR: [{ authorId: st.id }, { authorId: null }] } : {}) }, select: { id: true, title: true, content: true } });
  return NextResponse.json(await analysisPost("/facets", { facets: FACETS[mission].map((f) => ({ name: f.name, words: f.words.split(" ") })), docs: materials.map((m) => ({ id: m.id, title: m.title, text: m.content })) }));
});
