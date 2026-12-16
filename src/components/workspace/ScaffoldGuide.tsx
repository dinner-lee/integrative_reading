"use client";

import { Target } from "lucide-react";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { SCAFFOLD_CONTENT } from "@/lib/scaffold-content";
import type { StageKey } from "@/lib/stages";
import { clsx } from "../ui";
import { useRoomCtx } from "./context";
import { mergeDecisions, useSource } from "./Space";

export function MissionQuestions() {
  return (
    <div className="space-y-3 text-sm">
      {SCAFFOLD_CONTENT.missions.map((mission) => (
        <details key={mission.title} className="rounded-xl bg-paper-2 p-3">
          <summary className="cursor-pointer font-semibold">{mission.title}</summary>
          <p className="mt-2 text-xs text-ink-3">{mission.target}</p>
          <p className="mt-2 whitespace-pre-line leading-relaxed text-ink-2">{mission.guide.split(" / ").join("\n")}</p>
        </details>
      ))}
      <p className="text-xs leading-relaxed text-ink-3">정답이 아니라 생각할 거리예요. 필요한 미션만 펼쳐 보고, 문장은 내 말로 써요.</p>
    </div>
  );
}

/** 맨 위 미션 한 줄: 이 단계 결과가 표현하기에 무엇으로 들어가는지 + 지금까지 고른 근거 수 */
export function MissionLine({ stage, picked }: { stage: StageKey; picked: number | null }) {
  if (!SCAFFOLD_CONFIG.enabled) return null;
  return (
    <aside className="panel mb-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 text-[14px]" aria-label="이 단계 미션">
      <span className="flex items-center gap-1.5 font-semibold text-accent">
        <Target size={16} aria-hidden />
        미션
      </span>
      <p className="min-w-0 flex-1 text-ink">{(SCAFFOLD_CONTENT.stageMissions as Record<string, string>)[stage]}</p>
      {picked !== null ? (
        <span
          className={clsx("shrink-0 rounded-full px-3 py-1 text-[12.5px] font-semibold tabular-nums", picked >= 2 ? "bg-accent-soft text-accent" : "bg-paper-2 text-ink-2")}
          title="자료 분석하기에서 「선정」한 자료 수 — 표현하기에 근거로 가져가요"
        >
          표현하기에 가져갈 근거 {picked}개
        </span>
      ) : null}
    </aside>
  );
}

export function ScaffoldGuide({ stage }: { stage: StageKey }) {
  const ctx = useRoomCtx();
  const owner = ctx.viewer.role === "student" && ctx.isOwnGroup ? { id: ctx.viewer.id, name: ctx.viewer.name } : undefined;
  const gen = useSource("generate", owner);
  const decisions = gen.ready ? mergeDecisions(gen.parts, null) : null;
  const picked = decisions ? Object.values(decisions).filter((d) => d?.status === "selected").length : null;
  return <MissionLine stage={stage} picked={picked} />;
}
