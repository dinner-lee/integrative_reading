/**
 * 시험용 반(초대 코드 88888) 만들기. 이미 있으면 아무것도 바꾸지 않고 알려 준다.
 *   node --env-file=.env.local --import tsx scripts/make-sandbox.ts [교사 이메일]
 * 교사를 안 주면 「프로토 A 시험반」(RGJ8A6)의 교사, 없으면 첫 교사 밑에 만든다.
 * ★ 헤드리스 시험·시험 학생은 앞으로 이 반(http://127.0.0.1:3000/join/88888)을 쓴다. 다른 반에 시험 학생을 만들지 않는다.
 *   이 반 학생은 모둠을 스스로 만들고 지울 수 있고(src/lib/sandbox.ts), 연구 데이터 내보내기에서 빠진다.
 */
import { PrismaClient } from "@prisma/client";
import { SANDBOX_CODE } from "../src/lib/sandbox";
import { STAGE_KEYS } from "../src/lib/stages";

const db = new PrismaClient();
async function main() {
const had = await db.classroom.findUnique({ where: { inviteCode: SANDBOX_CODE }, include: { _count: { select: { groups: true, students: true } } } });
if (had) {
  console.log(`이미 있음: ${had.name} (${had.id}) 모둠 ${had._count.groups} 학생 ${had._count.students} — 바꾸지 않음`);
} else {
  const email = process.argv[2];
  const teacher = email
    ? await db.teacher.findUnique({ where: { email } })
    : (await db.classroom.findUnique({ where: { inviteCode: "RGJ8A6" }, include: { teacher: true } }))?.teacher ?? (await db.teacher.findFirst({ orderBy: { createdAt: "asc" } }));
  if (!teacher) throw new Error("교사를 찾지 못했어요.");
  const c = await db.classroom.create({
    data: {
      teacherId: teacher.id, name: "시험용 88888", inviteCode: SANDBOX_CODE, openStages: STAGE_KEYS, selfSelectGroup: true,
      groups: { create: [{ name: "시험 1모둠", order: 0 }, { name: "시험 2모둠", order: 1 }] },
    },
  });
  console.log(`만듦: ${c.name} (${c.id}) 초대 코드 ${c.inviteCode} · 교사 ${teacher.name}`);
}
}
main().finally(() => db.$disconnect());
