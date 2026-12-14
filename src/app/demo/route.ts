import { NextResponse } from "next/server";
import { ensureDemo } from "@/lib/demo";
import { logEvent } from "@/lib/log";
import { createSession } from "@/lib/session";

/** 시연용 반 한 번 누르면 입장: 시연 학생으로 로그인하고 학생 화면으로. ?reset=1 이면 내용을 처음 상태로 다시 채운다(src/lib/demo.ts) */
export async function GET(req: Request) {
  try {
    const st = await ensureDemo(new URL(req.url).searchParams.get("reset") === "1");
    await createSession({ role: "student", studentId: st.id, classroomId: st.classroomId });
    await logEvent({ classroomId: st.classroomId, groupId: st.groupId, actorType: "student", actorId: st.id, actorName: st.name, type: "demo.enter" });
    return NextResponse.redirect(new URL("/workspace", req.url));
  } catch (e) {
    console.error("demo failed", e);
    return new NextResponse(`시연 계정을 여는 중 문제가 생겼어요: ${(e as Error).message}`, { status: 500, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
}
