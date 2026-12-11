import { z } from "zod";
import { requireGroupedStudent } from "@/lib/auth";
import { redactCoachText } from "@/lib/coach";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";
import { isSandbox } from "@/lib/sandbox";
import { aiSentences, SENTENCE_FAILURE, SENTENCE_PER_MINUTE } from "@/lib/word-sentences";

const Word = z.object({ text: z.string().trim().min(1).max(40), forms: z.array(z.string().max(40)).max(12).optional(), kind: z.enum(["phrase", "predicate"]).optional() });
const Body = z.object({ words: z.array(Word).min(2).max(4), topic: z.string().max(200), question: z.string().max(300), evidence: z.array(z.string().max(400)).max(3) });
const failure = () => Response.json({ ok: false, message: SENTENCE_FAILURE });

/** 낱말 지도 「✏ 문장 만들기」: AI 예시 문장(시험용 반만). 실패는 늘 200 + 안내 문구(화면이 자료 문장·직접 쓰기로 이어 가게) */
export async function POST(req: Request) {
  try {
    const st = await requireGroupedStudent();
    if (!isSandbox(st.classroom)) return failure();
    const body = Body.safeParse(await req.json());
    if (!body.success) return failure();
    const base = { classroomId: st.classroomId, groupId: st.groupId, actorType: "student" as const, actorId: st.id, actorName: st.name, stage: "analyze" };
    const minute = await db.eventLog.count({ where: { classroomId: st.classroomId, actorId: st.id, type: "wordsentence.request", createdAt: { gte: new Date(Date.now() - 60_000) } } });
    if (minute >= SENTENCE_PER_MINUTE) return Response.json({ ok: false, message: "조금 뒤에 다시 눌러 주세요 (1분에 6번까지)" });
    const words = body.data.words.map((w) => w.text);
    await logEvent({ ...base, type: "wordsentence.request", payload: { words } });
    // 학생 이름·학번·모둠 이름은 모델에 보내지 않는다
    const students = await db.student.findMany({ where: { classroomId: st.classroomId }, select: { name: true } });
    const groups = await db.group.findMany({ where: { classroomId: st.classroomId }, select: { name: true } });
    const identities = [st.classroom.name, ...groups.map((g) => g.name), ...students.flatMap((s) => [s.name, s.name.replace(/^\d{5}\s*/, "")])];
    const clean = (s: string) => redactCoachText(s, identities);
    const t = Date.now();
    const result = await aiSentences({ words: body.data.words, topic: clean(body.data.topic), question: clean(body.data.question), evidence: body.data.evidence.map(clean) });
    await logEvent({ ...base, type: "wordsentence.response", payload: { words, shown: result?.sentences.length ?? 0, model: result?.model ?? null, provider: result?.provider ?? null, kept: result?.kept ?? 0, raw: result?.raw ?? 0, ms: Date.now() - t, cached: !!result?.cached, failed: !result } });
    return result ? Response.json({ ok: true, sentences: result.sentences, model: result.model }) : failure();
  } catch {
    return failure();
  }
}
