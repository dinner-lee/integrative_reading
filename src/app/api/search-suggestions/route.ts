import { z } from "zod";
import { requireGroupedStudent } from "@/lib/auth";
import { redactCoachText } from "@/lib/coach";
import { db } from "@/lib/db";
import { aiSearchSuggestions } from "@/lib/search-suggestions";

const Body = z.object({ topic: z.string().max(200), focus: z.string().max(5000), questions: z.string().max(5000) });

export async function POST(req: Request) {
  try {
    if (process.env.NODE_ENV === "production") return Response.json({ suggestions: null });
    const st = await requireGroupedStudent();
    const body = Body.safeParse(await req.json());
    if (!body.success || !Object.values(body.data).some((s) => s.trim())) return Response.json({ suggestions: null });
    const students = await db.student.findMany({ where: { classroomId: st.classroomId }, select: { name: true } });
    const groups = await db.group.findMany({ where: { classroomId: st.classroomId }, select: { name: true } });
    const identities = [st.classroom.name, ...groups.map((g) => g.name), ...students.flatMap((s) => [s.name, s.name.replace(/^\d{5}\s*/, "")])];
    const clean = (s: string) => redactCoachText(s, identities).replace(/\d{5,}/g, "[삭제]");
    const suggestions = await aiSearchSuggestions({ topic: clean(body.data.topic), focus: clean(body.data.focus), questions: clean(body.data.questions) });
    return Response.json({ suggestions });
  } catch { return Response.json({ suggestions: null }); }
}
