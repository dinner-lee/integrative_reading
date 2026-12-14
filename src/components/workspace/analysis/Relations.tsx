"use client";

import { isFooterLine } from "@/lib/material-preview";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import { clsx, clusterColor } from "../../ui";
import type { Material, Relation, RunResult } from "../types";

/*
 * 연결 관계(동시출현 네트워크)와 원문 역추적(KWIC).
 * 어느 창에서든 showKwic(["설계 책임", "불분명하다"])를 부르면 「원문에서 찾기」 창이 그 말이 든 실제 문장을 보여 준다.
 */

export type KwicQuery = { terms: string[]; from: string; at: number };
let current: KwicQuery | null = null;
const subs = new Set<() => void>();
export function showKwic(terms: string[], from: string) {
  current = { terms: terms.filter(Boolean), from, at: Date.now() };
  subs.forEach((f) => f());
  track("analysis.kwic_open", { terms: current.terms, from }, { stage: "analyze" });
}
export function useKwicQuery() {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => current,
    () => null,
  );
}

/** 원문 모양: 서술어는 서버가 준 모양(「다시 계산해」), 없으면 말 그대로(끝의 「다」는 떼고 찾는다) */
function formsOf(term: string, forms?: Record<string, string[]>) {
  const f = forms?.[term];
  if (f?.length) return f;
  return [term.length > 2 && term.endsWith("다") ? term.slice(0, -1) : term];
}
const splitSentences = (text: string) =>
  text
    .split(/(?<=[.!?。])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s && !isFooterLine(s));
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function Highlight({ text, forms }: { text: string; forms: string[] }) {
  const re = new RegExp(`(${forms.map(escapeRe).sort((a, b) => b.length - a.length).join("|")})`, "g");
  return (
    <>
      {text.split(re).map((part, i) => (i % 2 ? <mark key={i} className="rounded bg-[#ffd166] px-0.5 text-ink">{part}</mark> : part))}
    </>
  );
}

/* ───── 학생 기록(성찰 답 저장 장치)에 「kwic:말」 키로 한 줄 메모를 남긴다 ───── */
let memoCache: Promise<Record<string, string>> | null = null;
const loadMemos = () => (memoCache ??= api<{ answers: Record<string, string> }>("/api/reflection").then((r) => r.answers ?? {}).catch(() => ({}) as Record<string, string>));

function Memo({ label }: { label: string }) {
  const key = `kwic:${label}`;
  const [text, setText] = useState<string | null>(null);
  const [status, setStatus] = useState<"" | "saving" | "saved" | "error">("");
  useEffect(() => {
    let live = true;
    loadMemos().then((m) => live && setText(m[key] ?? ""));
    return () => {
      live = false;
    };
  }, [key]);
  async function save() {
    if (text === null) return;
    setStatus("saving");
    try {
      const r = await api<{ answers: Record<string, string> }>("/api/reflection", { method: "PUT", json: { answers: { [key]: text } } });
      memoCache = Promise.resolve(r.answers ?? {});
      setStatus("saved");
      track("analysis.kwic_memo", { label, chars: text.length }, { stage: "analyze" });
    } catch {
      setStatus("error");
    }
  }
  return (
    <div className="mt-3 rounded-xl bg-paper-2 p-3">
      <label className="block text-[13px] font-semibold" htmlFor={`memo-${key}`}>
        이 문장들을 읽고 무슨 뜻인지 한 줄로 적어 보기
      </label>
      <div className="mt-1.5 flex gap-2">
        <input
          id={`memo-${key}`}
          aria-label="한 줄로 적어 보기"
          value={text ?? ""}
          disabled={text === null}
          maxLength={300}
          placeholder={text === null ? "불러오는 중…" : "(예시 문장) 결과를 사람이 다시 확인해야 한다는 뜻"}
          onChange={(e) => {
            setText(e.target.value);
            setStatus("");
          }}
          onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && save()}
          className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[13px]"
        />
        <button type="button" onClick={save} disabled={text === null || status === "saving"} className="pressable shrink-0 cursor-pointer rounded-lg bg-primary px-3 text-[13px] font-semibold text-on-primary disabled:opacity-50">
          메모 저장
        </button>
      </div>
      <p className="mt-1 text-[12px] text-ink-3" role="status">
        {status === "saved" ? "저장했어요. 내 기록에 남아요." : status === "error" ? "저장하지 못했어요. 다시 눌러 주세요." : status === "saving" ? "저장하는 중…" : "⌘Enter로도 저장돼요."}
      </p>
    </div>
  );
}

/** 원문에서 찾기: 고른 말이 (짝이면 둘 다) 들어간 실제 문장 최대 20개 */
export function KwicWindow({ materials, run }: { materials: Material[]; run: RunResult | null }) {
  const q = useKwicQuery();
  const inRun = useMemo(() => (run ? new Set(run.docs.map((d) => d.id)) : null), [run]);
  const hits = useMemo(() => {
    if (!q?.terms.length) return null;
    const groups = q.terms.map((t) => formsOf(t, run?.forms));
    const all: { title: string; text: string }[] = [];
    for (const m of materials) {
      if (inRun && !inRun.has(m.id)) continue;
      for (const s of splitSentences(m.content)) if (groups.every((g) => g.some((f) => s.includes(f)))) all.push({ title: m.title, text: s });
    }
    return { total: all.length, list: all.slice(0, 20), forms: groups.flat() };
  }, [q, materials, run, inRun]);
  if (!q || !hits) return <p className="text-sm text-ink-3">핵심 구·연결 짝·생각 지도의 점·낱말 점수 막대를 누르면, 그 말이 들어간 실제 문장이 여기에 나와요.</p>;
  const label = q.terms.join(" — ");
  return (
    <div className="text-sm">
      <h3 className="text-[15px] font-semibold">「{label}」</h3>
      <p className="mt-0.5 text-[12px] text-ink-3">
        {hits.total ? `문장 ${hits.total}개${hits.total > 20 ? " 가운데 앞 20개" : ""} · ${q.terms.length > 1 ? "두 말이 한 문장에 함께 나온 곳" : "이 말이 나온 곳"}` : "이 말이 그대로 나온 문장을 찾지 못했어요. 낱말이 조금 다른 모양으로 쓰였을 수 있어요."}
      </p>
      <ol className="mt-2 flex flex-col gap-2">
        {hits.list.map((h, i) => (
          <li key={i} className="rounded-xl border-l-4 border-accent bg-surface p-2.5 shadow-[0_0_0_1px_var(--line)]">
            <p className="leading-relaxed">
              <Highlight text={h.text} forms={hits.forms} />
            </p>
            <p className="mt-1 text-[12px] text-ink-3">출처: {h.title}</p>
          </li>
        ))}
      </ol>
      <Memo key={label} label={label} />
    </div>
  );
}

/* ───── 연결 관계: 핵심 구(왼쪽) ↔ 서술어·다른 구(오른쪽) 네트워크 + 상위 짝 목록 ───── */

const DARK = "#1e1e24";
const ROW = 46;

function Network({ rels, color, onPick }: { rels: Relation[]; color: string; onPick: (terms: string[]) => void }) {
  const left = [...new Set(rels.map((r) => r.a))];
  const right = [...new Set(rels.filter((r) => !left.includes(r.b)).map((r) => r.b))];
  const W = 680;
  const H = Math.max(left.length, right.length, 2) * ROW + 30;
  const pos = new Map<string, { x: number; y: number }>();
  const place = (list: string[], x: number) => {
    const top = (H - (list.length - 1) * ROW) / 2;
    list.forEach((t, i) => pos.set(t, { x, y: top + i * ROW }));
  };
  place(left, 220);
  place(right, 460);
  const max = Math.max(...rels.map((r) => r.count), 1);
  const [hover, setHover] = useState<number | null>(null);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-[12px]" style={{ background: DARK }} role="img" aria-label="연결 관계 그림: 점은 말, 선은 같은 문장에 함께 나온 짝, 굵을수록 자주">
      {rels.map((r, i) => {
        const a = pos.get(r.a)!;
        const b = pos.get(r.b)!;
        // 왼쪽 구끼리 짝은 가운데 쪽으로 휜 곡선(이름 글자를 가리지 않게)
        const d = a.x === b.x ? `M${a.x},${a.y} C${a.x + 90},${a.y} ${b.x + 90},${b.y} ${b.x},${b.y}` : `M${a.x},${a.y} L${b.x},${b.y}`;
        const on = hover === i;
        return (
          <path
            key={i}
            d={d}
            fill="none"
            stroke={on ? "#D97757" : "rgba(200,200,210,.55)"}
            strokeWidth={1.5 + (r.count / max) * 7}
            className="cursor-pointer"
            onPointerEnter={() => setHover(i)}
            onPointerLeave={() => setHover(null)}
            onClick={() => onPick([r.a, r.b])}
          >
            <title>{`${r.a} — ${r.b}: 같은 문장 ${r.count}번 (PMI ${r.pmi})`}</title>
          </path>
        );
      })}
      {[...pos].map(([t, p]) => {
        const isLeft = p.x === 220;
        return (
          <g key={t} role="button" tabIndex={0} aria-label={`${t} 원문 보기`} className="cursor-pointer outline-none" onClick={() => onPick([t])} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onPick([t])}>
            <circle cx={p.x} cy={p.y} r={10} fill={isLeft ? color : "#D97757"} stroke="#fff" strokeOpacity={0.4} />
            <text x={isLeft ? p.x - 16 : p.x + 16} y={p.y} textAnchor={isLeft ? "end" : "start"} dominantBaseline="middle" fontSize={15} fill="#e6e6ea">
              {t.length > 16 ? t.slice(0, 15) + "…" : t}
              <title>{t}</title>
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function RelationsWindow({ result }: { result: RunResult }) {
  const withRel = result.clusters.filter((c) => c.relations?.length);
  const [pick, setPick] = useState(withRel[0]?.id ?? 0);
  if (!withRel.length)
    return <p className="text-sm text-ink-3">이 결과에는 연결 관계가 없어요. 같은 조건으로 다시 분석하면 볼 수 있어요.</p>;
  const c = withRel.find((x) => x.id === pick) ?? withRel[0];
  const name = (id: number) => `${result.method === "lda" ? "주제" : "묶음"} ${id + 1}`;
  const go = (terms: string[]) => showKwic(terms, "relations");
  return (
    <div className="text-sm">
      <p className="mb-2 text-ink-2">핵심 구가 같은 문장에서 어떤 서술어·다른 구와 함께 쓰였는지 보여요. 선이 굵을수록 자주 함께 나왔어요. 점이나 선을 누르면 원문이 나와요.</p>
      <div role="tablist" aria-label="묶음 고르기" className="mb-2 flex flex-wrap gap-1.5">
        {withRel.map((x) => (
          <button
            key={x.id}
            role="tab"
            aria-selected={x.id === c.id}
            onClick={() => setPick(x.id)}
            className={clsx("cursor-pointer rounded-full px-3 py-1 text-[12px] font-medium", x.id === c.id ? "text-white" : "bg-paper-2 text-ink-2 hover:bg-paper-3")}
            style={x.id === c.id ? { background: clusterColor(x.id) } : undefined}
          >
            {name(x.id)} · 자료 {x.size}개
          </button>
        ))}
      </div>
      <Network rels={c.relations!} color={clusterColor(c.id)} onPick={go} />
      <p className="mt-1 flex gap-3 text-[12px] text-ink-3">
        <span>
          <span style={{ color: clusterColor(c.id) }}>●</span> 핵심 구
        </span>
        <span>
          <span className="text-[#D97757]">●</span> 서술어·함께 나온 구
        </span>
      </p>
      <h3 className="mt-3 text-[13px] font-semibold">{name(c.id)}의 상위 짝</h3>
      <ol className="mt-1 flex flex-col gap-1">
        {c.relations!.map((r, i) => (
          <li key={i}>
            <button type="button" onClick={() => go([r.a, r.b])} className="pressable flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-paper-2">
              <span className="w-5 text-right text-[12px] text-ink-3">{i + 1}</span>
              <span className="font-semibold">{r.a}</span>
              <span className="text-ink-3">—</span>
              <span className={r.kind === "predicate" ? "font-semibold text-[#C8643F]" : "font-semibold"}>{r.b}</span>
              <span className="ml-auto shrink-0 text-[12px] text-ink-3">
                함께 {r.count}번 · PMI {r.pmi.toFixed(2)}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-[12px] text-ink-3">PMI가 클수록 우연보다 더 자주 함께 쓰인 짝이에요. 짝을 눌러 실제 문장을 읽고 뜻을 확인해요.</p>
    </div>
  );
}
