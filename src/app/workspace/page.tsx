import { redirect } from "next/navigation";
import { StudentWorkspace } from "@/components/workspace/StudentWorkspace";
import { readSession } from "@/lib/session";

export default async function WorkspacePage() {
  const s = await readSession();
  if (!s || s.role !== "student") redirect("/");
  // 함께쓰기 서버 키가 없으면(배포판 시연 등) 끝없는 「연결하는 중」 대신 안내를 보인다
  if (!process.env.LIVEBLOCKS_SECRET_KEY) {
    return (
      <main className="flex min-h-[60vh] items-center justify-center p-6">
        <div className="max-w-md rounded-xl border border-line bg-white p-6 text-center text-sm leading-relaxed text-ink-2">
          <p className="mb-2 text-base font-semibold text-ink">모둠 공간 준비 중</p>
          <p>함께쓰기 서버가 아직 연결되지 않았어요. 연결되면 이 화면에서 바로 모둠 공간이 열려요.</p>
        </div>
      </main>
    );
  }
  return <StudentWorkspace />;
}
