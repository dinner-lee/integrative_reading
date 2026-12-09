"use client";

import { useStorage } from "@liveblocks/react/suspense";
import { useEffect, useMemo, useState } from "react";
import { api, ClientApiError } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import { userKey, useRoomCtx } from "../context";
import { useSource } from "../Space";
import type { Material } from "../types";

type Node = { id: string; type: "q" | "s"; text: string; title?: string; cluster?: number };
type Link = { source: string; target: string; w: number; words: string[] };
type MapData = { nodes: Node[]; links: Link[]; clusters: { id: number; name: string }[]; fallback: boolean };
const colors = ["#4e79a7", "#f28e2b", "#e15759", "#76b7b2", "#59a14f", "#edc949", "#af7aa1", "#ff9da7", "#9c755f", "#bab0ac"];

function layout(data: MapData) {
  const points = data.nodes.map((node, i) => ({ id: node.id, x: 300 + 170 * Math.cos(i * 2.4), y: 220 + 150 * Math.sin(i * 2.4), vx: 0, vy: 0 }));
  const byId = new Map(points.map((p) => [p.id, p]));
  for (let step = 0; step < 200; step++) {
    for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
      const a = points[i], b = points[j], dx = a.x - b.x || 0.01, dy = a.y - b.y || 0.01, d2 = Math.max(100, dx * dx + dy * dy), force = 650 / d2;
      a.vx += dx * force; a.vy += dy * force; b.vx -= dx * force; b.vy -= dy * force;
    }
    for (const link of data.links) {
      const a = byId.get(link.source)!, b = byId.get(link.target)!, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, force = (d - 90) * 0.008;
      a.vx += dx / d * force; a.vy += dy / d * force; b.vx -= dx / d * force; b.vy -= dy / d * force;
    }
    for (const p of points) { p.vx = (p.vx + (300 - p.x) * 0.002) * 0.8; p.vy = (p.vy + (220 - p.y) * 0.002) * 0.8; p.x += p.vx; p.y += p.vy; }
  }
  return byId;
}

export function ThoughtMap({ materials }: { materials: Material[] }) {
  const ctx = useRoomCtx();
  const source = useSource("plan");
  const decisions = useStorage((root) => root.decisions);
  const questions = useMemo(() => source.parts.flatMap(({ owner, board }) => {
    const id = owner?.id ?? (ctx.space.kind === "personal" ? ctx.space.owner.id : ctx.viewer.id);
    return (board.memberPlans?.[userKey("student", id)]?.questions ?? "").split(/\r?\n/).map((q) => q.trim()).filter(Boolean);
  }), [source.parts, ctx.space, ctx.viewer.id]);
  const eligible = materials.filter((m) => decisions?.[m.id]?.status !== "excluded");
  const request = JSON.stringify({ questions, materialIds: eligible.map((m) => m.id), personal: ctx.space.kind === "personal" });
  const [state, setState] = useState<{ key: string; data?: MapData; error?: string }>({ key: "" });
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    if (!source.ready || !questions.length || eligible.length < 2 || !ctx.canEdit) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api<MapData>("/api/thought-map", { method: "POST", json: JSON.parse(request), signal: controller.signal })
        .then((data) => { setState({ key: request, data }); track("map.view", {}, { stage: "analyze" }); })
        .catch((err) => { if (!controller.signal.aborted) setState({ key: request, error: err instanceof ClientApiError && err.status < 500 ? err.message : "생각 지도를 불러오지 못했어요. 분석 서버를 확인해 주세요." }); });
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [request, source.ready, questions.length, eligible.length, ctx.canEdit]);
  const data = state.key === request ? state.data : undefined;
  const points = useMemo(() => data?.nodes.length ? layout(data) : new Map(), [data]);
  if (!source.ready) return <p>계획을 불러오는 중…</p>;
  if (!questions.length || eligible.length < 2) return <p>생각 지도를 보려면 계획에 질문을 쓰고 자료를 2개 이상 모아 주세요.</p>;
  if (!ctx.canEdit) return <p>내 활동 공간에서 생각 지도를 볼 수 있어요.</p>;
  if (state.key !== request) return <p>생각 지도를 만드는 중…</p>;
  if (state.error || !data) return <p>{state.error}</p>;
  const node = data.nodes.find((n) => n.id === selected);
  const linked = node ? data.links.filter((l) => l.source === node.id || l.target === node.id) : [];
  const connected = new Set(linked.flatMap((l) => [l.source, l.target]));
  const labels: { x: number; y: number; width: number }[] = [];
  const labelPositions = new Map<string, number>();
  for (const n of data.nodes.filter((item) => item.type === "q")) {
    const p = points.get(n.id)!;
    const label = { x: p.x + 20, y: p.y + 4, width: n.text.length * 13 };
    while (labels.some((other) => label.x < other.x + other.width && label.x + label.width > other.x && Math.abs(label.y - other.y) < 16)) label.y += 16;
    labels.push(label);
    labelPositions.set(n.id, label.y);
  }
  const bounds = data.nodes.length ? {
    minX: Math.min(...data.nodes.map((n) => points.get(n.id)!.x - (n.type === "q" ? 14 : 6))) - 40,
    minY: Math.min(...data.nodes.map((n) => points.get(n.id)!.y - (n.type === "q" ? 14 : 6))) - 40,
    maxX: Math.max(...data.nodes.map((n) => points.get(n.id)!.x + (n.type === "q" ? 14 : 6)), ...labels.map((l) => l.x + l.width)) + 40,
    maxY: Math.max(...data.nodes.map((n) => points.get(n.id)!.y + (n.type === "q" ? 14 : 6)), ...labels.map((l) => l.y + 4)) + 40,
  } : { minX: 0, minY: 0, maxX: 600, maxY: 440 };
  return <div className="flex h-full min-h-[320px] flex-col gap-2 text-sm">
    <p>질문과 가까운 문장을 이어요. 연결이 답이나 근거로 적절한지는 직접 확인해요. {data.fallback && "뜻 임베딩을 사용할 수 없어 낱말 유사도로 표시해요."}</p>
    <div className="flex min-h-0 flex-1 overflow-x-auto rounded-[12px]" style={{ background: "#1e1e24" }}>
      <div className="relative min-h-[300px] min-w-[250px] flex-1 overflow-hidden">
        <div className="absolute left-2 top-2 z-10 max-h-[45%] max-w-[min(280px,80%)] overflow-auto rounded-[12px] bg-[#292933]/90 p-2 text-xs text-white">
          {data.clusters.map((c) => <div key={c.id} className="flex items-start gap-1 break-words"><span style={{ color: colors[((c.id % colors.length) + colors.length) % colors.length] }}>●</span><span>묶음 {c.id + 1}: {c.name}</span></div>)}
        </div>
        <svg viewBox={`${bounds.minX} ${bounds.minY} ${bounds.maxX - bounds.minX} ${bounds.maxY - bounds.minY}`} className="h-full min-h-[300px] w-full" aria-label="생각 지도">
          {data.links.map((l, i) => {
            const a = points.get(l.source), b = points.get(l.target);
            if (!a || !b) return null;
            const questionLink = data.nodes.some((n) => n.type === "q" && (n.id === l.source || n.id === l.target));
            const active = !node || l.source === node.id || l.target === node.id;
            return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={questionLink ? "#f2ca62" : "#aeb2bc"} strokeWidth={questionLink ? 1 + Math.max(0, Math.min(1, l.w)) * 3 : 0.8} opacity={active ? (questionLink ? 0.85 : 0.4) : 0.07} />;
          })}
          {data.nodes.map((n) => { const p = points.get(n.id)!; return <g key={n.id} role="button" tabIndex={0} aria-label={n.type === "q" ? `질문: ${n.text}` : `자료 문장: ${n.text}`} opacity={!node || connected.has(n.id) || node.id === n.id ? 1 : 0.2} onClick={() => { setSelected(n.id); track("map.node_click", { kind: n.type === "q" ? "question" : "sentence" }, { stage: "analyze" }); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(n.id); track("map.node_click", { kind: n.type === "q" ? "question" : "sentence" }, { stage: "analyze" }); } }} className="cursor-pointer"><circle cx={p.x} cy={p.y} r={n.type === "q" ? 14 : 6} fill={n.type === "q" ? "#ffa15c" : colors[(((n.cluster ?? 0) % colors.length) + colors.length) % colors.length]} stroke={selected === n.id ? "white" : "none"} strokeWidth="2" />{n.type === "q" && <text x={p.x + 20} y={labelPositions.get(n.id)} fontSize="13" fontWeight="bold" fill="white">{n.text}</text>}</g>; })}
        </svg>
      </div>
      <aside className="w-[320px] shrink-0 overflow-auto bg-[#292933] p-3 text-white" aria-label="선택한 점의 내용">
        {!node ? "점을 눌러 보세요" : <><p className="font-semibold">{node.type === "q" ? "❓ " : "자료 문장 · "}{node.text}</p>{node.type === "s" && <p className="mt-2 text-xs text-gray-300">자료: {node.title}</p>}{linked.map((l, i) => { const other = data.nodes.find((n) => n.id === (l.source === node.id ? l.target : l.source)); if (!other) return null; return <div key={`${other.id}-${i}`} className="mt-3 rounded-[12px] border-l-4 border-orange-400 bg-[#343440] p-2"><p>{other.text}</p><p className="mt-1 text-xs text-gray-300">{other.title ? `자료: ${other.title} · ` : ""}뜻 가까움 {Math.round(l.w * 100)}%</p><div className="mt-1 flex flex-wrap gap-1">{l.words.length ? l.words.map((w, j) => <span key={`${w}-${j}`} className="rounded-full bg-[#454552] px-2 py-0.5 text-xs">겹친 낱말: {w}</span>) : <span className="rounded-full bg-violet-700/70 px-2 py-0.5 text-xs">겹친 낱말 없음 → 뜻이 비슷해서 이어짐</span>}</div></div>; })}</>}
      </aside>
    </div>
  </div>;
}
