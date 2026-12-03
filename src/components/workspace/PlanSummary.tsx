"use client";

import { Target } from "lucide-react";
import { clsx } from "../ui";
import { useSource, type Board } from "./Space";

type Owner = { id: string; name: string };

/**
 * 자료를 고르고 쓸 때 늘 보이는 '글의 목적·독자' 띠.
 * 계획하기를 개별로 했으면 기준 학생의 계획을, 기준이 없으면(모둠 공간) 모둠원 각자의 계획을 모아 보여 준다.
 */
export function PlanSummary({ compact, className, owner }: { compact?: boolean; className?: string; owner?: Owner | null }) {
  const { parts } = useSource("plan", owner);
  const plans = parts.map((p) => ({ owner: p.owner, plan: p.board.plan })).filter((p) => p.plan && (p.plan.topic || p.plan.purpose || p.plan.audience));
  return (
    <div className={clsx("rounded-2xl border border-line px-4 py-3 text-sm", className)}>
      <div className="flex items-start gap-2">
        <Target size={16} className="mt-0.5 shrink-0 text-accent" />
        {plans.length === 0 ? (
          <p className="text-ink-2">계획하기 단계에서 화제·목적·독자를 먼저 정해 두면 여기에 보여요.</p>
        ) : (
          <div className={clsx("min-w-0 flex-1", parts.length > 1 && "space-y-2.5")}>
            {plans.map((p, i) => (
              <div key={p.owner?.id ?? i}>
                {parts.length > 1 && p.owner ? <p className="mb-0.5 text-[12.5px] font-semibold text-ink-2">{p.owner.name}의 계획</p> : null}
                <PlanLines plan={p.plan!} compact={compact} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function PlanLines({ plan, compact }: { plan: NonNullable<Board["plan"]>; compact?: boolean }) {
  return (
    <dl className={clsx("grid gap-x-4 gap-y-0.5", compact ? "grid-cols-1" : "sm:grid-cols-[auto_1fr]")}>
      {plan.topic ? (
        <>
          <dt className="font-semibold text-accent">화제</dt>
          <dd className="text-ink">
            {plan.topic}
            {plan.format ? <span className="text-ink-3"> · {plan.format}</span> : null}
          </dd>
        </>
      ) : null}
      {plan.purpose ? (
        <>
          <dt className="font-semibold text-accent">목적</dt>
          <dd className="text-ink">{plan.purpose}</dd>
        </>
      ) : null}
      {plan.audience ? (
        <>
          <dt className="font-semibold text-accent">독자</dt>
          <dd className="text-ink">{plan.audience}</dd>
        </>
      ) : null}
    </dl>
  );
}
