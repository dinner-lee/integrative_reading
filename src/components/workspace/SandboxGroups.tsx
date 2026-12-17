"use client";

import { Eraser, Plus, Sprout, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { EXAMPLES } from "@/lib/scaffold-examples";
import { useDialog } from "../dialogs";
import { useToast } from "../toast";
import type { Me } from "./types";

type G = Me["groups"][number];
type Scope = NonNullable<NonNullable<G["seed"]>["scope"]>;
const SCOPES: { key: Scope; label: string }[] = [{ key: "plan", label: "계획까지" }, { key: "collect", label: "수집까지" }, { key: "analyze", label: "분석까지" }, { key: "all", label: "전부" }];
const chip = (on: boolean) => `pressable cursor-pointer rounded-full border px-2.5 py-1 text-xs ${on ? "border-primary bg-primary text-on-primary" : "border-line hover:bg-paper-2"}`;
const icon = "pressable flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full";

/**
 * 시험용 반(초대 코드 88888)에서만 보이는 모둠 관리: ＋ 새 모둠 · 들어가기(옮기기) · 지우기(확인 + 5초 되돌리기)
 * · 🌱 예시 채우기(예시 세트 3종 × 범위, 넣는 동안 ⏳ 진행 표시와 들어가기 막힘) · 예시 지우기(빈 모둠으로).
 * 지우기는 숨기기라 자료는 남는다. 권한은 서버(/api/me/groups…)가 검사한다 — 다른 반은 403.
 */
export function SandboxGroups({ me, reload }: { me: Me; reload: () => void | Promise<void> }) {
  const { confirm, prompt } = useDialog();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  /** 예시 고르는 칸이 열린 모둠 + 고른 값. ask = 내용이 있는 모둠이라 어떻게 넣을지 묻는 중 */
  const [pick, setPick] = useState<{ id: string; set: number; scope: Scope; ask?: boolean } | null>(null);
  const sandbox = !!me.classroom.sandbox;
  const running = sandbox && me.groups.some((g) => g.seed?.status === "running");

  // 넣는 동안은 1초마다 상태를 다시 읽는다
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void reload(), 1000);
    return () => clearInterval(t);
  }, [running, reload]);

  // 넣는 중 → 끝남/실패로 바뀌면 작은 알림
  const before = useRef(new Map<string, string>());
  useEffect(() => {
    for (const g of me.groups) {
      const was = before.current.get(g.id);
      const now = g.seed?.status ?? "";
      if (was === "running" && now === "done") toast({ message: `✅ 「${g.name}」 모둠에 예시를 다 넣었어요. 이제 들어갈 수 있어요.${g.seed?.skipped?.length ? ` (이미 있어서 건너뜀: ${g.seed.skipped.join(", ")})` : ""}`, tone: "ok" });
      if (was === "running" && now === "failed") toast({ message: `「${g.name}」 예시 넣기에 실패했어요: ${g.seed?.error ?? ""}`, tone: "bad" });
      before.current.set(g.id, now);
    }
  }, [me.groups, toast]);

  if (!sandbox) return null;
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    try { await f(); await reload(); } catch (e) { toast({ message: (e as Error).message, tone: "bad" }); } finally { setBusy(false); }
  };
  const create = async () => {
    const name = await prompt({ title: "새 모둠 만들기", label: "모둠 이름", placeholder: "(예시) 시험 3모둠", maxLength: 30, confirmLabel: "만들기" });
    return name?.trim() ? name.trim() : null;
  };
  const add = async () => { const name = await create(); if (name) await run(() => api("/api/me/groups", { method: "POST", json: { name } })); };
  const addSeeded = async () => {
    const name = await create();
    if (name) await run(async () => { const { group } = await api<{ group: { id: string } }>("/api/me/groups", { method: "POST", json: { name } }); setPick({ id: group.id, set: 0, scope: "all" }); });
  };
  const remove = async (g: G) => {
    if (!(await confirm({ title: `「${g.name}」 모둠을 지울까요?`, body: `모둠원 ${g.students}명은 모둠 없음으로 돌아가고, 이 모둠의 자료 ${g.materials}개는 숨겨져요. 지운 뒤 5초 안에 되돌릴 수 있어요.`, confirmLabel: "지우기", danger: true }))) return;
    await run(async () => {
      const { members } = await api<{ members: string[] }>(`/api/me/groups/${g.id}`, { method: "DELETE" });
      toast({ message: `「${g.name}」 모둠을 지웠어요.`, duration: 5000, action: { label: "↩ 되돌리기", onClick: () => void run(() => api(`/api/me/groups/${g.id}`, { method: "PUT", json: { members } })) } });
    });
  };
  /** 예시 채우기 시작. 내용이 있는 모둠이면 서버가 needMode 를 돌려주고, 그때 어떻게 넣을지 묻는다 */
  const seed = (id: string, set: number, scope: Scope, mode?: "replace" | "fill") =>
    run(async () => {
      const r = await api<{ needMode?: boolean }>(`/api/me/groups/${id}/seed`, { method: "POST", json: { set, scope, mode } });
      setPick(r.needMode ? { id, set, scope, ask: true } : null);
    });
  const clear = async (g: G) => {
    if (!(await confirm({ title: `「${g.name}」 모둠을 빈 모둠으로 만들까요?`, body: `자료 ${g.materials}개는 숨겨지고, 질문·계획·분석 기록·문장 재료 바구니·개요·글이 지워져요.`, confirmLabel: "예시 지우기", danger: true }))) return;
    await run(async () => { await api(`/api/me/groups/${g.id}/seed`, { method: "DELETE" }); toast({ message: `「${g.name}」 모둠을 비웠어요.` }); });
  };

  return (
    <div data-testid="sandbox-groups" className="text-sm">
      <p className="mb-1.5 flex items-center gap-1.5 px-1 text-[13px] text-ink-3"><span className="shrink-0 whitespace-nowrap rounded-full bg-warn px-1.5 py-0.5 text-[11px] font-bold text-white">시험</span>이 반에서만 모둠을 만들고 지우고, 예시를 채울 수 있어요.</p>
      <ul className="max-h-[50vh] overflow-y-auto">
        {me.groups.map((g) => {
          const s = g.seed;
          const on = s?.status === "running";
          const mine = me.group?.id === g.id;
          const open = pick?.id === g.id ? pick : null;
          return (
            <li key={g.id} data-sandbox-group={g.name} data-seed={s?.status ?? ""} className="rounded-xl px-1 py-1">
              <div className="flex items-center gap-1">
                <span className="min-w-0 flex-1 truncate" title={g.name}>{g.name} <span className="text-xs text-ink-3">{g.students}명{mine ? " · 내 모둠" : ""}</span></span>
                {mine ? null : (
                  <button type="button" disabled={busy} aria-disabled={on} title={on ? "아직 넣는 중이에요" : undefined} onClick={() => (on ? toast({ message: "아직 넣는 중이에요. 다 되면 들어갈 수 있어요." }) : run(() => api("/api/me/group", { method: "POST", json: { groupId: g.id } })))} className={`pressable shrink-0 cursor-pointer rounded-full border border-line px-2.5 py-1 text-xs transition-opacity duration-200 ${on ? "opacity-40" : ""}`}>들어가기</button>
                )}
                <button type="button" disabled={busy || on} aria-expanded={!!open} onClick={() => setPick(open ? null : { id: g.id, set: s?.set ?? 0, scope: s?.scope ?? "all" })} aria-label={`${g.name} 모둠에 예시 채우기`} title="🌱 예시 채우기" className={`${icon} text-ok hover:bg-ok-soft disabled:opacity-40`}><Sprout size={15} /></button>
                <button type="button" disabled={busy || on} onClick={() => clear(g)} aria-label={`${g.name} 모둠 예시 지우기`} title="예시 지우기(빈 모둠으로)" className={`${icon} text-ink-3 hover:bg-paper-2 disabled:opacity-40`}><Eraser size={14} /></button>
                <button type="button" disabled={busy || on} onClick={() => remove(g)} aria-label={`${g.name} 모둠 지우기`} title="모둠 지우기" className={`${icon} text-bad hover:bg-bad-soft disabled:opacity-40`}><Trash2 size={14} /></button>
              </div>
              {s?.status === "done" ? <p data-testid="seed-done" className="truncate text-[11px] font-semibold text-ok" title={EXAMPLES[s.set ?? 0]?.title}>✅ 예시 채움 · {SCOPES.find((x) => x.key === s.scope)?.label} · {EXAMPLES[s.set ?? 0]?.title}</p> : null}
              <AnimatePresence initial={false}>
                {on && s ? (
                  <motion.div key="run" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
                    <p data-testid="seed-running" role="status" className="mt-1 text-xs text-ink-2"><span className="inline-block animate-pulse">⏳</span> 예시 넣는 중… ({s.step}/{s.total} 단계 · {s.label})</p>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-paper-2" role="progressbar" aria-valuemin={0} aria-valuemax={s.total} aria-valuenow={s.step}><div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${Math.max(6, (s.step / Math.max(1, s.total)) * 100)}%` }} /></div>
                  </motion.div>
                ) : null}
                {s?.status === "failed" && !open ? (
                  <motion.p key="fail" data-testid="seed-failed" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden text-xs text-bad">
                    ⚠ 예시를 넣지 못했어요(넣던 것은 되돌렸어요): {s.error}{" "}
                    <button type="button" disabled={busy} onClick={() => seed(g.id, s.set ?? 0, s.scope ?? "all", s.mode)} className="cursor-pointer font-semibold underline">다시 시도</button>
                  </motion.p>
                ) : null}
                {open && !on ? (
                  <motion.div key="pick" data-testid="seed-picker" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
                    <div className="relative mt-1.5 rounded-xl border border-line bg-paper-2 p-3.5 pr-9">
                      <button type="button" onClick={() => setPick(null)} aria-label="닫기" title="닫기" className="absolute right-1.5 top-1.5 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-ink-3 hover:bg-paper">✕</button>
                      {open.ask ? (
                        <>
                          <p className="text-[13px] font-semibold">이 모둠에는 이미 내용이 있어요.</p>
                          <p className="mt-0.5 text-xs text-ink-3">바꾸면 지금 자료는 숨겨지고 질문·분석·개요·글이 예시로 바뀌어요.</p>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            <button type="button" disabled={busy} onClick={() => seed(g.id, open.set, open.scope, "replace")} className="pressable cursor-pointer rounded-full bg-bad px-3 py-1.5 text-xs font-semibold text-white">지금 내용을 예시로 바꾸기</button>
                            <button type="button" disabled={busy} onClick={() => seed(g.id, open.set, open.scope, "fill")} className="pressable cursor-pointer rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary">비어 있는 칸만 채우기</button>
                            <button type="button" onClick={() => setPick(null)} className="pressable cursor-pointer rounded-full border border-line px-3 py-1.5 text-xs">취소</button>
                          </div>
                        </>
                      ) : (
                        <>
                          <p className="text-xs font-semibold text-ink-2">예시 세트</p>
                          <div className="mt-1 flex flex-col gap-1">
                            {EXAMPLES.map((e, i) => <button key={e.title} type="button" aria-pressed={open.set === i} onClick={() => setPick({ ...open, set: i })} className={`${chip(open.set === i)} text-left`}>{i + 1}. {e.title}</button>)}
                          </div>
                          <p className="mt-2 text-xs font-semibold text-ink-2">어디까지 채울까요?</p>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {SCOPES.map((x) => <button key={x.key} type="button" aria-pressed={open.scope === x.key} onClick={() => setPick({ ...open, scope: x.key })} className={chip(open.scope === x.key)}>{x.label}</button>)}
                          </div>
                          <button type="button" data-testid="seed-go" disabled={busy} onClick={() => seed(g.id, open.set, open.scope)} className="pressable mt-2.5 w-full cursor-pointer rounded-xl bg-primary px-3 py-2 text-[13px] font-semibold text-on-primary">🌱 예시 채우기</button>
                        </>
                      )}
                    </div>
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </li>
          );
        })}
      </ul>
      <div className="mt-1 flex gap-1.5">
        <button type="button" disabled={busy} onClick={add} className="pressable flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-line px-2 py-2 text-sm font-semibold hover:bg-paper-2"><Plus size={15} /> 새 모둠</button>
        <button type="button" disabled={busy} onClick={addSeeded} className="pressable flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-line px-2 py-2 text-sm font-semibold hover:bg-paper-2"><Sprout size={15} className="text-ok" /> 새 모둠 + 예시</button>
      </div>
    </div>
  );
}
