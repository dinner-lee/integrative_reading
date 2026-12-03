import { ClassroomProvider } from "@/components/teacher/ClassroomContext";

/** 고른 수업의 네 화면(기본 설정·학급 설정·활동 설정·대시보드)이 수업 데이터를 함께 쓴다. */
export default async function ClassroomLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ClassroomProvider classroomId={id}>{children}</ClassroomProvider>;
}
