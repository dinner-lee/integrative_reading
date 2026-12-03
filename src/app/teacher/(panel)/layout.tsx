import { redirect } from "next/navigation";
import { TeacherShell } from "@/components/teacher/TeacherShell";
import { getTeacher } from "@/lib/auth";

/** 교사 화면 틀(왼쪽 패널). 모둠 화면 보기(/teacher/c/[id]/g/...)와 로그인은 이 틀 밖에 있다. */
export default async function TeacherPanelLayout({ children }: { children: React.ReactNode }) {
  const t = await getTeacher();
  if (!t) redirect("/teacher/login");
  return <TeacherShell teacher={{ name: t.name, email: t.email }}>{children}</TeacherShell>;
}
