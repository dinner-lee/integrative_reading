import { NextResponse } from "next/server";
import { ensureTry } from "@/lib/demo";
import { logEvent } from "@/lib/log";
import { createSession, readSession } from "@/lib/session";

/** 빈 상태로 직접 써 보는 체험 계정: 열 때마다(이미 체험 중이면 그 계정으로) 입장. ?new=1 이면 새 학생을 또 만든다(src/lib/demo.ts ensureTry) */
export async function GET(req: Request) {
  try {
    const ses = await readSession();
    const fresh = new URL(req.url).searchParams.get("new") === "1";
    const st = await ensureTry(!fresh && ses?.role === "student" ? ses.studentId : undefined);
    await createSession({ role: "student", studentId: st.id, classroomId: st.classroomId });
    await logEvent({ classroomId: st.classroomId, groupId: st.groupId, actorType: "student", actorId: st.id, actorName: st.name, type: "demo.try" });
    return NextResponse.redirect(new URL("/workspace", req.url));
  } catch (e) {
    console.error("demo try failed", e);
    return new NextResponse(`체험 계정을 여는 중 문제가 생겼어요: ${(e as Error).message}`, { status: 500, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
}
