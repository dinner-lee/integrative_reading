"use client";

import { LiveObject } from "@liveblocks/client";
import { useMutation, useStorage } from "@liveblocks/react/suspense";
import { useState } from "react";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { SCAFFOLD_CONTENT } from "@/lib/scaffold-content";
import { trackDebounced } from "@/lib/client/logger";
import { colorFor } from "@/lib/rooms";
import { Field, Input, Section, SectionTitle, Textarea, clsx } from "../../ui";
import { QftPanel } from "./QftPanel";
import { userKey, useRoomCtx } from "../context";

const FORMATS = ["설명문", "안내문", "기사문", "보고서", "카드뉴스", "기타"];

/** 칸 아래 도움말 + 글자 수(현재/한도). 한도에 닿으면 넘는 글자는 들어가지 않는다고 알린다 */
function LimitHint({ value, max, children }: { value: string; max: number; children?: React.ReactNode }) {
  const n = value.length;
  const full = n >= max;
  return (
    <span className="flex flex-col gap-0.5">
      <span className="flex items-start justify-between gap-3">
        <span>{children}</span>
        <span className={clsx("shrink-0 tabular-nums", full ? "font-semibold text-warn-ink" : n >= max * 0.9 ? "text-warn-ink" : "")} aria-label={`${n}자, ${max}자까지`}>
          {n}/{max}자
        </span>
      </span>
      {full ? (
        <span role="status" className="text-[13px] font-medium text-warn-ink">
          {max}자까지만 저장돼요. 더 쓰거나 붙여 넣은 글자는 들어가지 않아요.
        </span>
      ) : null}
    </span>
  );
}

/**
 * 계획하기.
 * 모둠: 모둠 계획 한 장 + 모둠원 각자의 생각. 개별: 개인 공간에서 내 글의 계획 한 장(모둠원의 계획은 위 막대에서 골라 봄).
 */
export function PlanStage() {
  const [major, setMajor] = useState("");
  const { canEdit, viewer, members, space } = useRoomCtx();
  const personal = space.kind === "personal" ? space.owner : null;
  const plan = useStorage((root) => root.plan);
  const memberPlans = useStorage((root) => root.memberPlans);
  const myKey = userKey(viewer.role, viewer.id);

  const setPlan = useMutation(({ storage }, field: "topic" | "purpose" | "audience" | "format", value: string) => {
    storage.get("plan").set(field, value);
    trackDebounced(`plan.${field}`, "plan.edit", { field, value }, { stage: "plan" });
  }, []);

  const setMine = useMutation(
    ({ storage }, field: "purpose" | "audience" | "questions", value: string) => {
      const map = storage.get("memberPlans");
      let mine = map.get(myKey);
      if (!mine) {
        mine = new LiveObject({ purpose: "", audience: "", questions: "" });
        map.set(myKey, mine);
      }
      mine.set(field, value);
      trackDebounced(`plan.mine.${field}`, "plan.member_edit", { field, value }, { stage: "plan" });
    },
    [myKey],
  );

  const mine = memberPlans?.[myKey];
  const isMember = viewer.role === "student" && canEdit;

  return (
    <div className="mx-auto max-w-5xl">
      <SectionTitle title="계획하기" desc="무엇에 대해, 누구에게, 왜 쓰는지 정해요." />

      <div className="space-y-5">
        {SCAFFOLD_CONFIG.enabled && SCAFFOLD_CONFIG.qftPanel ? <QftPanel /> : SCAFFOLD_CONFIG.enabled ? (
          <Section panel title="전공별 추천 주제" desc={SCAFFOLD_CONTENT.theme}>
            <label className="block text-sm font-semibold">
              관심 전공
              <select value={major} onChange={(e) => setMajor(e.target.value)} className="mt-2 block w-full rounded-xl border border-line bg-surface p-3 text-ink">
                <option value="">전공을 골라 질문 3개 보기</option>
                {SCAFFOLD_CONTENT.topics.map((t) => <option key={t.major} value={t.major}>{t.major}</option>)}
              </select>
            </label>
            <p className="mt-2 text-xs text-ink-3">질문을 누르면 현재 화제가 바뀌어요. 화제 칸에서 자유롭게 고치거나 직접 입력해도 돼요.</p>
            <ul className="mt-3 space-y-2">
              {SCAFFOLD_CONTENT.topics.find((t) => t.major === major)?.questions.map((q) => (
                <li key={q}><button type="button" disabled={!canEdit} onClick={() => setPlan("topic", q)} className="pressable w-full rounded-xl bg-paper-2 p-3 text-left text-sm hover:bg-paper-3 disabled:cursor-not-allowed">{q}</button></li>
              ))}
            </ul>
          </Section>
        ) : null}
        <Section
          panel
          title={personal ? (personal.id === viewer.id ? "나의 글" : `${personal.name}의 글`) : "우리 모둠의 글"}
          desc={personal ? "화제, 형식, 목적, 독자를 각자 정해요." : "화제, 형식, 목적, 독자를 함께 정해요."}
        >
        <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
          <Field label="화제" hint={<LimitHint value={plan?.topic ?? ""} max={80}>예: 자전거 통학</LimitHint>}>
            <Input value={plan?.topic ?? ""} onChange={(e) => setPlan("topic", e.target.value)} disabled={!canEdit} maxLength={80} />
          </Field>
          <div>
            <span className="mb-1.5 block text-sm font-semibold">글의 형식</span>
            <div className="flex flex-wrap gap-1.5">
              {FORMATS.map((f) => {
                const on = plan?.format === f;
                return (
                  <button
                    key={f}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => setPlan("format", on ? "" : f)}
                    aria-pressed={on}
                    className={clsx(
                      "pressable h-9 rounded-full border px-3.5 text-sm disabled:cursor-not-allowed",
                      on ? "border-primary bg-primary font-semibold text-on-primary" : "border-line bg-surface text-ink-2 hover:bg-paper-2",
                    )}
                  >
                    {f}
                  </button>
                );
              })}
            </div>
          </div>
          <Field label="글의 목적" hint={<LimitHint value={plan?.purpose ?? ""} max={600}>읽는 사람이 무엇을 알게 되거나 할 수 있게 되나요?</LimitHint>}>
            <Textarea rows={3} value={plan?.purpose ?? ""} onChange={(e) => setPlan("purpose", e.target.value)} disabled={!canEdit} maxLength={600} />
          </Field>
          <Field label="예상 독자" hint={<LimitHint value={plan?.audience ?? ""} max={400}>누가 읽나요? 이 화제를 얼마나 알고 있나요?</LimitHint>}>
            <Textarea rows={3} value={plan?.audience ?? ""} onChange={(e) => setPlan("audience", e.target.value)} disabled={!canEdit} maxLength={400} />
          </Field>
        </div>
        </Section>

        {isMember ? (
          <Section panel title="나의 생각" desc={personal ? "내 계획에 질문을 적어요." : "모둠원이 함께 봐요."}>
            <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
              <Field label="내가 생각하는 목적" hint={<LimitHint value={mine?.purpose ?? ""} max={400} />}>
                <Textarea rows={2} value={mine?.purpose ?? ""} onChange={(e) => setMine("purpose", e.target.value)} maxLength={400} />
              </Field>
              <Field label="내가 생각하는 독자" hint={<LimitHint value={mine?.audience ?? ""} max={200} />}>
                <Input value={mine?.audience ?? ""} onChange={(e) => setMine("audience", e.target.value)} maxLength={200} />
              </Field>
              <div className="md:col-span-2">
                <Field label="독자가 궁금해할 것, 찾아야 할 자료" hint={<LimitHint value={mine?.questions ?? ""} max={1000}>한 줄에 하나씩</LimitHint>}>
                  <Textarea rows={4} value={mine?.questions ?? ""} onChange={(e) => setMine("questions", e.target.value)} maxLength={1000} />
                </Field>
              </div>
            </div>
          </Section>
        ) : null}

        {personal ? null : (
        <Section panel title="모둠원의 생각">
          <ul className="divide-y divide-line">
            {members
              .filter((m) => !(isMember && m.id === viewer.id))
              .map((m) => {
                const p = memberPlans?.[userKey("student", m.id)];
                const filled = p && (p.purpose || p.audience || p.questions);
                return (
                  <li key={m.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white" style={{ background: colorFor(m.id) }}>
                      {m.name.slice(-2)}
                    </span>
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="font-semibold">{m.name}</p>
                      {filled ? (
                        <dl className="mt-1 space-y-1 text-ink-2">
                          {p.purpose ? (
                            <div className="flex gap-2">
                              <dt className="w-8 shrink-0 text-ink-3">목적</dt>
                              <dd>{p.purpose}</dd>
                            </div>
                          ) : null}
                          {p.audience ? (
                            <div className="flex gap-2">
                              <dt className="w-8 shrink-0 text-ink-3">독자</dt>
                              <dd>{p.audience}</dd>
                            </div>
                          ) : null}
                          {p.questions ? (
                            <div className="flex gap-2">
                              <dt className="w-8 shrink-0 text-ink-3">질문</dt>
                              <dd className="whitespace-pre-line">{p.questions}</dd>
                            </div>
                          ) : null}
                        </dl>
                      ) : (
                        <p className="mt-0.5 text-ink-3">아직 적지 않았어요.</p>
                      )}
                    </div>
                  </li>
                );
              })}
            {members.filter((m) => !(isMember && m.id === viewer.id)).length === 0 ? <li className="py-2 text-sm text-ink-3">아직 다른 모둠원이 없어요.</li> : null}
          </ul>
        </Section>
        )}
      </div>
    </div>
  );
}
