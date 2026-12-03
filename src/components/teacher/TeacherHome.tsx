"use client";

import { ChevronRight, Plus, Users } from "lucide-react";
import Link from "next/link";
import { Badge, Button, Card, Empty, Spinner } from "../ui";
import { PageHeader, useTeacherShell } from "./TeacherShell";

/** 수업 목록 (왼쪽 패널에서 수업을 고르기 전의 본문). 수업 만들기 모달은 TeacherShell에 있다. */
export function TeacherHome({ teacher }: { teacher: { name: string } }) {
  const { classrooms: list, openCreate } = useTeacherShell();
  const active = list?.filter((c) => !c.archived) ?? [];
  const archived = list?.filter((c) => c.archived) ?? [];

  return (
    <main className="mx-auto max-w-5xl px-4 py-7 sm:px-8 lg:py-9">
      <PageHeader
        eyebrow={`${teacher.name} 선생님`}
        title="수업 목록"
        actions={
          <Button variant="primary" onClick={openCreate}>
            <Plus size={16} /> 수업 만들기
          </Button>
        }
      />

      {!list ? (
        <div className="flex items-center gap-2 text-sm text-ink-3">
          <Spinner /> 불러오는 중…
        </div>
      ) : list.length === 0 ? (
        <Empty title="아직 수업이 없어요" icon={<Users size={28} />}>
          수업을 만들면 학생에게 줄 초대 링크와 코드가 생겨요.
        </Empty>
      ) : (
        <div className="space-y-8">
          <ClassGrid items={active} />
          {archived.length ? (
            <section>
              <h2 className="mb-3 text-[15px] font-semibold text-ink-3">보관한 수업</h2>
              <ClassGrid items={archived} />
            </section>
          ) : null}
        </div>
      )}
    </main>
  );
}

function ClassGrid({ items }: { items: NonNullable<ReturnType<typeof useTeacherShell>["classrooms"]> }) {
  if (!items.length) return null;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {items.map((c) => (
        <li key={c.id}>
          <Link href={`/teacher/c/${c.id}`} className="group block rounded-[var(--radius-card,1.25rem)]">
            <Card className="p-4 transition-shadow group-hover:shadow-[var(--shadow)]">
              <div className="flex items-center justify-between gap-2">
                <h2 className="min-w-0 truncate font-bold">{c.name}</h2>
                {c.archived ? <Badge>보관됨</Badge> : <Badge tone="accent">{c.inviteCode}</Badge>}
              </div>
              <p className="mt-1 flex items-center justify-between text-sm text-ink-3">
                <span>
                  모둠 {c._count.groups}, 학생 {c._count.students}. {new Date(c.createdAt).toLocaleDateString("ko-KR")} 만듦
                </span>
                <ChevronRight size={16} className="shrink-0 transition-transform group-hover:translate-x-0.5" />
              </p>
            </Card>
          </Link>
        </li>
      ))}
    </ul>
  );
}
