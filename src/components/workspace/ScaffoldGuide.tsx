"use client";

import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { SCAFFOLD_CONTENT } from "@/lib/scaffold-content";
import type { StageKey } from "@/lib/stages";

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

export function ScaffoldGuide({ stage }: { stage: StageKey }) {
  if (!SCAFFOLD_CONFIG.enabled) return null;
  return (
    <aside className="panel mb-5 p-4 text-sm" aria-label="세 미션 안내">
      <p className="font-semibold">기술 탐구 → 문제 발견 → 나의 판단과 해결 방향</p>
      <p className="mt-1 text-ink-2">{SCAFFOLD_CONTENT.stageHints[stage]}</p>
      <details key={stage} className="mt-2">
        <summary className="cursor-pointer text-accent">자세히 보기</summary>
        <div className="mt-3 space-y-3">
          <p>{SCAFFOLD_CONTENT.theme}</p>
          <p className="text-ink-2">{SCAFFOLD_CONTENT.lengthGuide}</p>
          <MissionQuestions />
          {SCAFFOLD_CONFIG.demoVideoReady ? (
            <a href={SCAFFOLD_CONFIG.demoVideoUrl} target="_blank" rel="noopener noreferrer" className="text-accent underline">시범 영상 보기</a>
          ) : <p className="text-ink-3">시범 영상 · 준비 중</p>}
        </div>
      </details>
    </aside>
  );
}
