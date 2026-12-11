import { z } from "zod";
import { requireGroupedStudent } from "@/lib/auth";
import { redactCoachText } from "@/lib/coach";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";
import { aiSearchSuggestions } from "@/lib/search-suggestions";

const Body = z.object({ topic: z.string().max(200), focus: z.string().max(5000), questions: z.string().max(5000) });

export async function POST(req: Request) {
  try {
    const st = await requireGroupedStudent();
    const body = Body.safeParse(await req.json());
    if (!body.success || !Object.values(body.data).some((s) => s.trim())) return Response.json({ suggestions: null });
    const students = await db.student.findMany({ where: { classroomId: st.classroomId }, select: { name: true } });
    const groups = await db.group.findMany({ where: { classroomId: st.classroomId }, select: { name: true } });
    const identities = [st.classroom.name, ...groups.map((g) => g.name), ...students.flatMap((s) => [s.name, s.name.replace(/^\d{5}\s*/, "")])];
    const clean = (s: string) => redactCoachText(s, identities).replace(/\d{5,}/g, "[삭제]");
    // 학생 이름·학번·모둠·반 이름은 지우고 화제·상황·질문 글만 보낸다
    const t = Date.now();
    const result = await aiSearchSuggestions({ topic: clean(body.data.topic), focus: clean(body.data.focus), questions: clean(body.data.questions) });
    await logEvent({ classroomId: st.classroomId, groupId: st.groupId, actorType: "student", actorId: st.id, actorName: st.name, stage: "collect", type: "searchsuggest.response", payload: { provider: result?.provider ?? null, shown: result?.suggestions.length ?? 0, ms: Date.now() - t, failed: !result } });
    return Response.json({ suggestions: result?.suggestions ?? null, provider: result ? (result.provider === "ollama" ? "local" : "external") : null });
  } catch { return Response.json({ suggestions: null }); }
}
