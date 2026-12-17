import { z } from "zod";
import { hasExternalAiKey } from "@/lib/ai-providers";
import { requireGroupedStudent } from "@/lib/auth";
import { redactCoachText } from "@/lib/coach";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";
import { isSandbox } from "@/lib/sandbox";
import { FEATURE_LOCKED, normalizeFeatures } from "@/lib/stages";
import { aiPolish, aiRefine, aiSentences, POLISH_FAILURE, POLISH_TOO_FAR, SENTENCE_FAILURE, SENTENCE_PER_MINUTE } from "@/lib/word-sentences";

const Word = z.object({ text: z.string().trim().min(1).max(40), forms: z.array(z.string().max(40)).max(12).optional(), kind: z.enum(["phrase", "predicate"]).optional() });
const Body = z.object({ words: z.array(Word).min(2).max(4), topic: z.string().max(200), question: z.string().max(300), evidence: z.array(z.string().max(400)).max(3), avoid: z.array(z.string().max(200)).max(40).optional() });
const Polish = z.object({ polish: z.string().trim().min(2).max(300), level: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1) });
const POLISH_NO_KEY = "문장 다듬기 준비 중이에요(AI 키 미설정) — 지금 문장 그대로 써도 돼요";
const failure = () => Response.json({ ok: false, message: SENTENCE_FAILURE });

/**
 * 낱말 지도 「✏ 문장 만들기」: AI 예시 문장(시험용 반만). 실패는 늘 200 + 안내 문구(화면이 자료 문장·직접 쓰기로 이어 가게).
 * AI 예시 문장은 선생님이 반 설정에서 켠 반만(기본 꺼짐 → 403, AI 를 부르지 않는다). 「내 문장 다듬기」는 늘 켜짐.
 */
export async function POST(req: Request) {
  try {
    const st = await requireGroupedStudent();
    if (!isSandbox(st.classroom)) return failure();
    const json = await req.json();
    const polish = json && typeof json === "object" && "polish" in json ? Polish.safeParse(json) : null;
    const body = Body.safeParse(json);
    if (polish ? !polish.success : !body.success) return polish ? Response.json({ ok: false, message: POLISH_FAILURE }) : failure();
    const base = { classroomId: st.classroomId, groupId: st.groupId, actorType: "student" as const, actorId: st.id, actorName: st.name, stage: "analyze" };
    if (polish?.success) {
      // 「✨ 내 문장 다듬기」: 학생 글 그대로 보내되 이름·학번·모둠 이름은 지운다. 다듬기는 예시 문장과 따로 센다(1분에 10번)
      const recent = await db.eventLog.count({ where: { classroomId: st.classroomId, actorId: st.id, type: "wordsentence.polish", createdAt: { gte: new Date(Date.now() - 60_000) } } });
      if (recent >= 10) return Response.json({ ok: false, message: "조금 뒤에 다시 눌러 주세요 (1분에 10번까지)" });
      const t = Date.now();
      const clean = (await identityCleaner(st.classroomId, st.classroom.name))(polish.data.polish);
      if (polish.data.level === 3) { // 「세련되게」: 구절마다 고급 표현 후보(학생이 팝업에서 골라 바꿈)
        const rf = await aiRefine(clean);
        await logEvent({ ...base, type: "wordsentence.polish", payload: { state: rf ? "options" : "failed", level: 3, n: rf?.options.length ?? 0, ms: Date.now() - t } });
        if (!rf) return Response.json({ ok: false, message: !hasExternalAiKey() ? POLISH_NO_KEY : POLISH_FAILURE });
        return Response.json({ ok: true, options: rf.options, model: rf.model });
      }
      const r = await aiPolish(clean, { level: polish.data.level });
      await logEvent({ ...base, type: "wordsentence.polish", payload: { state: r?.state ?? "failed", level: polish.data.level, ms: Date.now() - t } });
      if (!r) return Response.json({ ok: false, message: !hasExternalAiKey() ? POLISH_NO_KEY : POLISH_FAILURE });
      if (r.state === "far") return Response.json({ ok: false, message: POLISH_TOO_FAR });
      return Response.json(r.state === "same" ? { ok: true, same: true } : { ok: true, fixed: r.text, model: r.model });
    }
    if (!body.success) return failure();
    if (!normalizeFeatures(st.classroom.features).aiSentences) return Response.json({ ok: false, locked: true, message: FEATURE_LOCKED }, { status: 403 });
    const minute = await db.eventLog.count({ where: { classroomId: st.classroomId, actorId: st.id, type: "wordsentence.request", createdAt: { gte: new Date(Date.now() - 60_000) } } });
    if (minute >= SENTENCE_PER_MINUTE) return Response.json({ ok: false, message: "조금 뒤에 다시 눌러 주세요 (1분에 6번까지)" });
    const words = body.data.words.map((w) => w.text);
    await logEvent({ ...base, type: "wordsentence.request", payload: { words } });
    const clean = await identityCleaner(st.classroomId, st.classroom.name);
    const [topic, question, ...rest] = [body.data.topic, body.data.question, ...body.data.evidence, ...(body.data.avoid ?? [])].map(clean);
    const t = Date.now();
    const result = await aiSentences({ words: body.data.words, topic, question, evidence: rest.slice(0, body.data.evidence.length), avoid: rest.slice(body.data.evidence.length) });
    await logEvent({ ...base, type: "wordsentence.response", payload: { words, shown: result?.sentences.length ?? 0, model: result?.model ?? null, provider: result?.provider ?? null, kept: result?.kept ?? 0, raw: result?.raw ?? 0, ms: Date.now() - t, cached: !!result?.cached, failed: !result } });
    return result ? Response.json({ ok: true, sentences: result.sentences, model: result.model }) : failure();
  } catch {
    return failure();
  }
}

/** 학생 이름·학번·모둠 이름은 모델에 보내지 않는다 */
async function identityCleaner(classroomId: string, classroomName: string) {
  const students = await db.student.findMany({ where: { classroomId }, select: { name: true } });
  const groups = await db.group.findMany({ where: { classroomId }, select: { name: true } });
  const identities = [classroomName, ...groups.map((g) => g.name), ...students.flatMap((s) => [s.name, s.name.replace(/^\d{5}\s*/, "")])];
  return (text: string) => redactCoachText(text, identities);
}
