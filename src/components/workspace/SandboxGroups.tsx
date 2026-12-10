"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/client/api";
import { useDialog } from "../dialogs";
import { useToast } from "../toast";
import type { Me } from "./types";

/**
 * 시험용 반(초대 코드 88888)에서만 보이는 모둠 관리: ＋ 새 모둠 · 들어가기(옮기기) · 지우기(확인 + 5초 되돌리기).
 * 지우기는 숨기기라 자료는 남는다. 권한은 서버(/api/me/groups)가 검사한다 — 다른 반은 403.
 */
export function SandboxGroups({ me, reload }: { me: Me; reload: () => void | Promise<void> }) {
  const { confirm, prompt } = useDialog();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!me.classroom.sandbox) return null;
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    try { await f(); await reload(); } catch (e) { toast({ message: (e as Error).message, tone: "bad" }); } finally { setBusy(false); }
  };
  const add = async () => {
    const name = await prompt({ title: "새 모둠 만들기", label: "모둠 이름", placeholder: "(예시) 시험 3모둠", maxLength: 30, confirmLabel: "만들기" });
    if (name?.trim()) await run(() => api("/api/me/groups", { method: "POST", json: { name: name.trim() } }));
  };
  const remove = async (g: Me["groups"][number]) => {
    if (!(await confirm({ title: `「${g.name}」 모둠을 지울까요?`, body: `모둠원 ${g.students}명은 모둠 없음으로 돌아가고, 이 모둠의 자료 ${g.materials}개는 숨겨져요. 지운 뒤 5초 안에 되돌릴 수 있어요.`, confirmLabel: "지우기", danger: true }))) return;
    await run(async () => {
      const { members } = await api<{ members: string[] }>(`/api/me/groups/${g.id}`, { method: "DELETE" });
      toast({ message: `「${g.name}」 모둠을 지웠어요.`, duration: 5000, action: { label: "↩ 되돌리기", onClick: () => void run(() => api(`/api/me/groups/${g.id}`, { method: "PUT", json: { members } })) } });
    });
  };
  return (
    <div data-testid="sandbox-groups" className="text-sm">
      <p className="mb-1.5 flex items-center gap-1.5 px-1 text-[13px] text-ink-3"><span className="rounded-full bg-warn px-1.5 py-0.5 text-[11px] font-bold text-white">시험</span>이 반에서만 모둠을 만들고 지울 수 있어요.</p>
      <ul className="max-h-56 overflow-y-auto">
        {me.groups.map((g) => (
          <li key={g.id} data-sandbox-group={g.name} className="flex items-center gap-1.5 rounded-xl px-1 py-1">
            <span className="min-w-0 flex-1 truncate">{g.name} <span className="text-xs text-ink-3">{g.students}명{me.group?.id === g.id ? " · 내 모둠" : ""}</span></span>
            {me.group?.id === g.id ? null : <button type="button" disabled={busy} onClick={() => run(() => api("/api/me/group", { method: "POST", json: { groupId: g.id } }))} className="pressable cursor-pointer rounded-full border border-line px-2.5 py-1 text-xs">들어가기</button>}
            <button type="button" disabled={busy} onClick={() => remove(g)} aria-label={`${g.name} 모둠 지우기`} title="모둠 지우기" className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-bad hover:bg-bad-soft"><Trash2 size={14} /></button>
          </li>
        ))}
      </ul>
      <button type="button" disabled={busy} onClick={add} className="pressable mt-1 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-line px-3 py-2 text-sm font-semibold hover:bg-paper-2"><Plus size={15} /> 새 모둠</button>
    </div>
  );
}
