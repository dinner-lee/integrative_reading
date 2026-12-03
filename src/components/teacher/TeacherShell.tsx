"use client";

import { Activity, ChevronRight, LogOut, Menu, Plus, Settings2, SlidersHorizontal, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/client/api";
import { Logo } from "../Logo";
import { ThemeToggle } from "../ThemeToggle";
import { Button, Field, Input, Modal, Notice, clsx } from "../ui";

/**
 * 교사 화면 틀: 왼쪽 패널(수업 목록 → 고른 수업의 기본 설정·학급 설정·활동 설정·대시보드)과 오른쪽 본문.
 * 1024px보다 좁으면 패널은 위 막대의 메뉴 단추로 여는 서랍이 된다.
 */

export type ClassroomItem = {
  id: string;
  name: string;
  inviteCode: string;
  archived: boolean;
  createdAt: string;
  _count: { students: number; groups: number };
};

type ShellCtx = { classrooms: ClassroomItem[] | null; refreshClassrooms: () => Promise<void>; openCreate: () => void };
const Ctx = createContext<ShellCtx | null>(null);
export function useTeacherShell() {
  const v = useContext(Ctx);
  if (!v) throw new Error("TeacherShell 안에서만 쓸 수 있어요.");
  return v;
}

/** 고른 수업 안의 메뉴. href는 /teacher/c/[id] 뒤에 붙는 경로 */
export const CLASS_MENU = [
  { key: "basic", href: "", label: "기본 설정", icon: Settings2 },
  { key: "class", href: "/class", label: "학급 설정", icon: Users },
  { key: "activity", href: "/activity", label: "활동 설정", icon: SlidersHorizontal },
  { key: "live", href: "/live", label: "대시보드", icon: Activity },
] as const;

export function TeacherShell({ teacher, children }: { teacher: { name: string; email: string }; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [classrooms, setClassrooms] = useState<ClassroomItem[] | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [creating, setCreating] = useState(false);

  const refreshClassrooms = useCallback(async () => {
    const r = await api<{ classrooms: ClassroomItem[] }>("/api/teacher/classrooms");
    setClassrooms(r.classrooms);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 처음 열 때 서버에서 불러온다
    refreshClassrooms().catch(() => setClassrooms([]));
  }, [refreshClassrooms]);

  // 다른 화면으로 옮기면 서랍을 닫는다
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setDrawer(false);
  }

  const current = /^\/teacher\/c\/([^/]+)/.exec(pathname)?.[1] ?? null;
  const currentName = classrooms?.find((c) => c.id === current)?.name;

  const panel = (inDrawer: boolean) => (
    <nav aria-label="교사 메뉴" className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 px-4 pb-4 pt-5">
        <Link href="/teacher" className="rounded-lg" aria-label="수업 목록으로">
          <Logo size={26} wordmark />
        </Link>
        {inDrawer ? (
          <button type="button" onClick={() => setDrawer(false)} className="pressable flex h-9 w-9 items-center justify-center rounded-full hover:bg-paper-2" aria-label="메뉴 닫기">
            <X size={18} />
          </button>
        ) : (
          <span className="rounded-full bg-paper-2 px-2.5 py-1 text-[11.5px] font-semibold text-ink-2">교사</span>
        )}
      </div>

      <div className="flex items-center justify-between px-4 pb-1.5 pt-2">
        <Link href="/teacher" className={clsx("text-[12.5px] font-semibold hover:text-ink", pathname === "/teacher" ? "text-ink" : "text-ink-3")}>
          수업 목록
        </Link>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="pressable flex h-7 w-7 items-center justify-center rounded-full text-ink-2 hover:bg-paper-2 hover:text-ink"
          aria-label="수업 만들기"
          title="수업 만들기"
        >
          <Plus size={16} />
        </button>
      </div>

      <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-4">
        {classrooms === null ? (
          <li className="px-3 py-2 text-[13px] text-ink-3">불러오는 중…</li>
        ) : classrooms.length === 0 ? (
          <li className="px-3 py-2 text-[13px] text-ink-3">아직 수업이 없어요.</li>
        ) : (
          classrooms.map((c) => {
            const selected = c.id === current;
            return (
              <li key={c.id}>
                <Link
                  href={`/teacher/c/${c.id}`}
                  aria-expanded={selected}
                  className={clsx(
                    "flex items-center gap-2 rounded-xl px-3 py-2 text-[14px] transition-colors",
                    selected ? "font-semibold text-ink" : "text-ink-2 hover:bg-paper-2 hover:text-ink",
                  )}
                >
                  <ChevronRight size={14} className={clsx("shrink-0 text-ink-3 transition-transform duration-200", selected && "rotate-90")} aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  {c.archived ? <span className="shrink-0 rounded-full bg-paper-2 px-1.5 py-px text-[10.5px] text-ink-3">보관</span> : null}
                </Link>
                {selected ? (
                  <ul className="mb-1 ml-[18px] mt-0.5 space-y-0.5 border-l border-line pl-2">
                    {CLASS_MENU.map((m) => {
                      const href = `/teacher/c/${c.id}${m.href}`;
                      const active = pathname === href;
                      return (
                        <li key={m.key}>
                          <Link
                            href={href}
                            aria-current={active ? "page" : undefined}
                            className={clsx(
                              "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13.5px] transition-colors",
                              active ? "bg-accent-soft font-semibold text-accent" : "text-ink-2 hover:bg-paper-2 hover:text-ink",
                            )}
                          >
                            <m.icon size={15} aria-hidden />
                            {m.label}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </li>
            );
          })
        )}
      </ul>

      <div className="space-y-2.5 border-t border-line px-4 py-3">
        <p className="min-w-0">
          <span className="block truncate text-[13px] font-semibold">{teacher.name} 선생님</span>
          <span className="block truncate text-[11.5px] text-ink-3">{teacher.email}</span>
        </p>
        <div className="flex items-center justify-between gap-2">
        <ThemeToggle />
        <button
          type="button"
          className="pressable flex h-9 w-9 items-center justify-center rounded-full text-ink-2 hover:bg-paper-2 hover:text-ink"
          aria-label="로그아웃"
          title="로그아웃"
          onClick={async () => {
            await api("/api/logout", { method: "POST" });
            router.replace("/teacher/login");
          }}
        >
          <LogOut size={16} />
        </button>
        </div>
      </div>
    </nav>
  );

  return (
    <Ctx.Provider value={{ classrooms, refreshClassrooms, openCreate: () => setCreating(true) }}>
      <div className="min-h-dvh lg:flex">
        {/* 넓은 화면: 고정 패널 */}
        <aside className="sticky top-0 hidden h-dvh w-[264px] shrink-0 border-r border-line bg-surface lg:block">{panel(false)}</aside>

        {/* 좁은 화면: 위 막대 + 서랍 */}
        <div className="sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-surface/90 px-3 py-2 backdrop-blur lg:hidden">
          <button type="button" onClick={() => setDrawer(true)} className="pressable flex h-10 w-10 items-center justify-center rounded-full hover:bg-paper-2" aria-label="메뉴 열기">
            <Menu size={19} />
          </button>
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{currentName ?? "수업 목록"}</span>
        </div>
        {drawer ? (
          <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="교사 메뉴">
            <div className="absolute inset-0 bg-black/40" onClick={() => setDrawer(false)} />
            <div className="absolute inset-y-0 left-0 w-[min(300px,86vw)] bg-surface shadow-xl">
              {panel(true)}
            </div>
          </div>
        ) : null}

        <div className="min-w-0 flex-1">{children}</div>
      </div>

      <CreateClassroom open={creating} onClose={() => setCreating(false)} onCreated={refreshClassrooms} />
    </Ctx.Provider>
  );
}

function CreateClassroom({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => Promise<void> }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [groupCount, setGroupCount] = useState(6);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ classroom: { id: string } }>("/api/teacher/classrooms", { method: "POST", json: { name, groupCount } });
      await onCreated();
      onClose();
      setName("");
      router.push(`/teacher/c/${r.classroom.id}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="수업 만들기">
      <form onSubmit={create} className="space-y-4">
        <Field label="수업 이름">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 2학년 3반 국어" required maxLength={60} />
        </Field>
        <Field label="처음 만들 모둠 수">
          <Input type="number" min={0} max={20} value={groupCount} onChange={(e) => setGroupCount(Number(e.target.value))} />
        </Field>
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            취소
          </Button>
          <Button type="submit" variant="primary" loading={busy}>
            만들기
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** 본문 위 제목: 작은 수업 이름 + 큰 화면 이름 + 오른쪽 도구 */
export function PageHeader({ eyebrow, title, badge, actions }: { eyebrow?: ReactNode; title: string; badge?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-7 flex flex-wrap items-end gap-3">
      <div className="min-w-0">
        {eyebrow ? <p className="mb-1 truncate text-[13px] font-semibold text-ink-3">{eyebrow}</p> : null}
        <h1 className="flex flex-wrap items-center gap-2.5 text-2xl font-bold">
          {title}
          {badge}
        </h1>
      </div>
      {actions ? <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
