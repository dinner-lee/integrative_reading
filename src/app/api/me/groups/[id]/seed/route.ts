import { after, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireStudent } from "@/lib/auth";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";
import { isSandbox } from "@/lib/sandbox";
import { clearGroup, hasContent, runSeed, SEED_SCOPES, seedState } from "@/lib/sandbox-seed";
import { EXAMPLES } from "@/lib/scaffold-examples";

type Ctx = { params: Promise<{ id: string }> };
const Body = z.object({ set: z.number().int().min(0).max(EXAMPLES.length - 1), scope: z.enum(SEED_SCOPES), mode: z.enum(["replace", "fill"]).optional() });

/** 시험용 반(88888)의 살아 있는 모둠만. 다른 반·다른 반 모둠은 여기서 막는다 */
async function own(id: string) {
  const st = await requireStudent();
  if (!isSandbox(st.classroom)) throw new ApiError(403, "예시 채우기는 시험용 반(88888)에서만 할 수 있어요.");
  const group = await db.group.findFirst({ where: { id, classroomId: st.classroomId, order: { gte: 0 } } });
  if (!group) throw new ApiError(404, "모둠을 찾을 수 없어요.");
  const t = { classroomId: st.classroomId, groupId: group.id };
  if ((await seedState(t))?.status === "running") throw new ApiError(409, "아직 예시를 넣는 중이에요.");
  return { st, group, t };
}

/** 예시 채우기 시작. 내용이 있는 모둠인데 mode 가 없으면 넣지 않고 needMode 를 돌려준다(확인 없이 덮지 않는다) */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { st, t } = await own((await params).id);
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) throw new ApiError(400, "예시 세트와 범위를 골라 주세요.");
  const { set, scope, mode } = parsed.data;
  if (!mode && (await hasContent(t))) return NextResponse.json({ needMode: true });
  const job = { ...t, set, scope, mode: mode ?? "replace", by: { id: st.id, name: st.name } };
  // 「넣는 중」 첫 줄을 먼저 적어 두고(바로 들어가기를 막는다), 나머지는 응답 뒤에 단계별로
  await logEvent({ classroomId: t.classroomId, groupId: t.groupId, actorType: "student", actorId: st.id, actorName: st.name, type: "sandbox.seed", payload: { status: "running", step: 0, total: scope === "all" ? 6 : SEED_SCOPES.indexOf(scope) + 1, label: "준비", set, scope, mode: job.mode } });
  after(() => runSeed(job));
  return NextResponse.json({ ok: true });
});

/** 예시 지우기(빈 모둠으로) */
export const DELETE = handle(async (_req: Request, { params }: Ctx) => {
  const { st, t } = await own((await params).id);
  await clearGroup(t);
  await logEvent({ classroomId: t.classroomId, groupId: t.groupId, actorType: "student", actorId: st.id, actorName: st.name, type: "sandbox.seed", payload: { status: "cleared", step: 0, total: 0, label: "비움" } });
  return NextResponse.json({ ok: true });
});
