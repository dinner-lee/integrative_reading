import { redirect } from "next/navigation";
import { StudentWorkspace } from "@/components/workspace/StudentWorkspace";
import { readSession } from "@/lib/session";

export default async function WorkspacePage() {
  const s = await readSession();
  if (!s || s.role !== "student") redirect("/");
  // 함께쓰기 키가 없으면(배포판 시연 등) 모둠 공간 연결 없이 혼자 쓰기로 바로 연다
  return <StudentWorkspace solo={!process.env.LIVEBLOCKS_SECRET_KEY} />;
}
