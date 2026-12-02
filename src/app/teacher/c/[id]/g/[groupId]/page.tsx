import { redirect } from "next/navigation";
import { TeacherGroupViewer } from "@/components/workspace/GroupViewer";
import { getTeacher } from "@/lib/auth";
import { isStageKey } from "@/lib/stages";

export default async function TeacherGroupPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; groupId: string }>;
  searchParams: Promise<{ stage?: string }>;
}) {
  const t = await getTeacher();
  if (!t) redirect("/teacher/login");
  const { groupId } = await params;
  const { stage } = await searchParams;
  return <TeacherGroupViewer groupId={groupId} teacher={{ id: t.id, name: t.name }} initialStage={isStageKey(stage) ? stage : undefined} />;
}
