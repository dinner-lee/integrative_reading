import { z } from "zod";
import { requireGroupedStudent } from "@/lib/auth";
import { redactCoachText } from "@/lib/coach";
import { db } from "@/lib/db";
import { expandWords } from "@/lib/news-expand";

const Body = z.object({ phrase: z.string().trim().max(120).default(""), words: z.array(z.string().trim().min(1).max(20)).min(1).max(6) });

/** POST {phrase, words} — 검색어 낱말을 같은 뜻으로 바꿔 쓸 말(로컬 AI: 큰 모델 10초 → 안 되면 작은 모델 3초). 실패하면 syn: null + reason(화면은 「비슷한 말 없이 찾았어요」) */
export async function POST(req: Request) {
  try {
    const st = await requireGroupedStudent();
    const body = Body.safeParse(await req.json());
    if (!body.success) return Response.json({ syn: null, reason: "fail" });
    // 학생 이름·학번·모둠·반 이름이 섞여 있으면 그 낱말은 AI 에 보내지 않는다
    const students = await db.student.findMany({ where: { classroomId: st.classroomId }, select: { name: true } });
    const groups = await db.group.findMany({ where: { classroomId: st.classroomId }, select: { name: true } });
    const identities = [st.classroom.name, ...groups.map((g) => g.name), ...students.flatMap((s) => [s.name, s.name.replace(/^\d{5}\s*/, "")])];
    const words = [...new Set(body.data.words)].filter((w) => redactCoachText(w, identities) === w && !/\d{5,}/.test(w));
    if (!words.length) return Response.json({ syn: null, reason: "fail" });
    // 검색어 전체(문맥)도 같은 기준으로: 이름이 섞였으면 낱말만 이어서 보낸다
    const phrase = body.data.phrase && redactCoachText(body.data.phrase, identities) === body.data.phrase && !/\d{5,}/.test(body.data.phrase) ? body.data.phrase : words.join(" ");
    return Response.json(await expandWords(phrase, words));
  } catch {
    return Response.json({ syn: null, reason: "fail" });
  }
}
