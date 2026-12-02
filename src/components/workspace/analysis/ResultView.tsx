"use client";

import { Lightbulb } from "lucide-react";
import { Notice, clsx } from "../../ui";
import type { Morpheme, RunResult } from "../types";

export function Think({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-2 rounded-lg border border-warn-line bg-warn-soft/60 px-3 py-2.5 text-sm leading-relaxed text-warn-ink">
      <Lightbulb size={16} className="mt-0.5 shrink-0" />
      <div>
        <b>생각해 보기 · </b>
        {children}
      </div>
    </div>
  );
}

/** 창끼리 이어지는 선택: 한 창에서 자료를 고르면 다른 창에서도 같은 자료가 강조된다 */
export type Sel = { selected?: string | null; onSelect?: (id: string) => void };

/** 분석 결과의 경고(자료가 적음 등) */
export function Warnings({ result }: { result: RunResult }) {
  if (!result.warnings.length) return null;
  return (
    <div className="space-y-2">
      {result.warnings.map((w, i) => (
        <Notice key={i} tone="warn">
          {w}
        </Notice>
      ))}
    </div>
  );
}

const TAG_LABEL: Record<string, string> = {
  NNG: "명사",
  NNP: "고유명사",
  NNB: "의존명사",
  VV: "동사",
  VA: "형용사",
  MAG: "부사",
  SL: "외국어",
  SN: "숫자",
  XR: "어근",
  JKS: "조사",
  JKO: "조사",
  JKB: "조사",
  JX: "조사",
  JKG: "조사",
  EF: "어미",
  EC: "어미",
  ETM: "어미",
  EP: "어미",
  SF: "문장부호",
};

export function MorphemeStrip({ morphemes }: { morphemes: Morpheme[] }) {
  return (
    <div className="flex flex-wrap gap-1 text-[13px] leading-none">
      {morphemes.map((m, i) => (
        <span
          key={i}
          title={TAG_LABEL[m.tag] ?? m.tag}
          className={clsx(
            "rounded-lg px-1.5 py-1",
            m.kept ? "bg-accent-soft font-semibold text-accent" : "bg-paper-2 text-ink-3 line-through decoration-ink-3/40",
          )}
        >
          {m.form}
        </span>
      ))}
    </div>
  );
}

export function PreprocessStats({ stats: s }: { stats: RunResult["preprocessing"][number]["stats"] }) {
  const items = [
    ["원문 글자", s.chars],
    ["형태소", s.morphemes],
    ["품사로 뺌", s.removedByPos],
    ["불용어로 뺌", s.removedByStopword],
    ["짧아서 뺌", s.removedByLength],
    ["분석에 쓴 낱말", s.kept],
  ] as const;
  return (
    <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(96px,1fr))]">
      {items.map(([label, v], i) => (
        <div key={label} className={clsx("rounded-lg px-3 py-2", i === items.length - 1 ? "bg-accent-soft text-accent" : "bg-paper-2")}>
          <p className="text-[11px] text-ink-3">{label}</p>
          <p className="text-lg font-bold tabular-nums">{v.toLocaleString()}</p>
        </div>
      ))}
    </div>
  );
}

export function RemovedLists({ removed }: { removed: RunResult["preprocessing"][number]["removed"] }) {
  const groups = [
    ["품사 때문에 빠진 낱말", removed.pos],
    ["불용어라서 빠진 낱말", removed.stopword],
    ["너무 짧아서 빠진 낱말", removed.length],
  ] as const;
  return (
    <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(150px,1fr))]">
      {groups.map(([label, list]) => (
        <div key={label} className="rounded-xl bg-paper-2/70 p-3">
          <p className="mb-2 text-[13px] font-semibold">{label}</p>
          {list.length ? (
            <p className="text-[13px] leading-relaxed text-ink-2">
              {list.map((w) => `${w.word}(${w.count})`).join(", ")}
            </p>
          ) : (
            <p className="text-[13px] text-ink-3">없음</p>
          )}
        </div>
      ))}
    </div>
  );
}
