import { redirect } from "next/navigation";
import { TeacherDashboard } from "@/components/teacher/TeacherDashboard";
import { getTeacher } from "@/lib/auth";

export default async function LivePage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getTeacher();
  if (!t) redirect("/teacher/login");
  const { id } = await params;
  return <TeacherDashboard classroomId={id} />;
}
