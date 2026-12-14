"use client";

import { FolderOpen, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { projectTitle } from "@/lib/project-title";
import { useStorage } from "./live";
import { Button, Notice } from "../ui";
import type { Me } from "./types";

/** 내 프로젝트 고르기 + 「＋ 새 프로젝트」(제목없음). 들어가는 화면과 설정 메뉴에서 같이 쓴다 */
export function ProjectPicker({ me, onChosen, entry = false }: { me: Me; onChosen: () => void | Promise<void>; entry?: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const projects = me.projects ?? [];
  async function go(id?: string) {
    setBusy(id ?? "new");
    setError(null);
    try {
      // 들어오는 화면에서 지금 프로젝트를 고르면 옮길 것 없이 그대로 들어간다
      if (!(entry && id && id === me.group?.id)) await api("/api/me/project", { method: "POST", json: id ? { id } : {} });
      await onChosen();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="space-y-2" data-testid="project-picker">
      {projects.map((p) => (
        <Button key={p.id} onClick={() => go(p.id)} loading={busy === p.id} disabled={!!busy || (!entry && p.id === me.group?.id)} className="w-full justify-start" title={p.name}>
          <FolderOpen size={15} /> <span className="truncate">{p.name}</span>
          {p.id === me.group?.id ? <span className="ml-auto shrink-0 whitespace-nowrap text-xs text-ink-3">{entry ? "마지막에 쓴 것" : "지금 여기"}</span> : null}
        </Button>
      ))}
      <Button onClick={() => go()} loading={busy === "new"} disabled={!!busy} className="w-full justify-start">
        <Plus size={15} /> 새 프로젝트 만들기
      </Button>
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </div>
  );
}

/** 1위 질문이 바뀌면 프로젝트 제목을 그 질문으로 바꾼다(내 프로젝트일 때만 그려 넣는다) */
export function ProjectTitleSync({ name, onSaved }: { name: string; onSaved: () => void }) {
  const first = useStorage((root) => {
    const id = root.qft?.selectedIds?.[0];
    return (id && root.qft?.questions?.[id]?.text) || "";
  });
  const want = projectTitle(first);
  const sent = useRef(name);
  useEffect(() => {
    if (want === name || want === sent.current) return;
    // 글을 고치는 중에는 기다렸다가 한 번만 보낸다
    const t = setTimeout(() => {
      sent.current = want;
      api("/api/me/project", { method: "PATCH", json: { title: first } }).then(onSaved, (e) => console.error("project title", e));
    }, 1500);
    return () => clearTimeout(t);
  }, [want, name, first, onSaved]);
  return null;
}
