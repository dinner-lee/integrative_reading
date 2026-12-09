"use client";

import { useStorage } from "@liveblocks/react/suspense";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, ClientApiError } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import { userKey, useRoomCtx } from "../context";
import { useSource } from "../Space";
import type { Material } from "../types";

type Node = { id: string; type: "q" | "s"; text: string; title?: string; cluster?: number };
type Link = { source: string; target: string; w: number; words: string[] };
type MapData = { nodes: Node[]; links: Link[]; clusters: { id: number; name: string }[]; fallback: boolean };
const colors = ["#4185c5", "#8e68bb", "#51a476", "#d5778c", "#b3963c", "#4a9da5"];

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
  const minX = Math.min(...points.map((p) => p.x)), maxX = Math.max(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y)), maxY = Math.max(...points.map((p) => p.y));
  const scale = Math.min(440 / (maxX - minX || 1), 300 / (maxY - minY || 1), 1);
  for (const p of points) { p.x = 300 + (p.x - (minX + maxX) / 2) * scale; p.y = 220 + (p.y - (minY + maxY) / 2) * scale; }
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
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const drag = useRef<{ x: number; y: number } | null>(null);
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
  const linked = node?.type === "q" ? data.links.filter((l) => l.source === node.id) : [];
  return <div className="flex h-full min-h-[320px] flex-col gap-2 text-sm">
    <p>질문과 가까운 문장을 이어요. 연결이 답이나 근거로 적절한지는 직접 확인해요. {data.fallback && "뜻 임베딩을 사용할 수 없어 낱말 유사도로 표시해요."}</p>
    <div className="flex min-h-0 flex-1 flex-wrap gap-2">
      <div className="relative min-h-[300px] min-w-[250px] flex-[2] overflow-hidden rounded border border-line">
        <div className="pointer-events-none absolute left-2 top-2 z-10 rounded bg-white/90 p-2 text-xs">{data.clusters.map((c) => <div key={c.id}><span style={{ color: colors[c.id % colors.length] }}>●</span> {c.name}</div>)}</div>
        <svg viewBox="0 0 600 440" className="h-full min-h-[300px] w-full touch-none" aria-label="생각 지도" onWheel={(e) => { e.preventDefault(); setView((v) => ({ ...v, scale: Math.max(0.5, Math.min(3, v.scale * (e.deltaY < 0 ? 1.1 : 0.9))) })); }} onPointerDown={(e) => { if (e.target !== e.currentTarget) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY }; }} onPointerMove={(e) => { if (!drag.current) return; const rect = e.currentTarget.getBoundingClientRect(); const dx = (e.clientX - drag.current.x) * 600 / rect.width, dy = (e.clientY - drag.current.y) * 440 / rect.height; drag.current = { x: e.clientX, y: e.clientY }; setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy })); }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
          <g transform={`translate(${view.x} ${view.y}) translate(300 220) scale(${view.scale}) translate(-300 -220)`}>
            {data.links.map((l, i) => { const a = points.get(l.source)!, b = points.get(l.target)!; return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#b7c0c9" strokeWidth="1" />; })}
            {data.nodes.map((n) => { const p = points.get(n.id)!; return <g key={n.id} role="button" tabIndex={0} aria-label={n.type === "q" ? `질문: ${n.text}` : `자료 문장: ${n.text}`} onClick={() => { setSelected(n.id); track("map.node_click", { kind: n.type === "q" ? "question" : "sentence" }, { stage: "analyze" }); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(n.id); track("map.node_click", { kind: n.type === "q" ? "question" : "sentence" }, { stage: "analyze" }); } }} className="cursor-pointer"><circle cx={p.x} cy={p.y} r={n.type === "q" ? 10 : 5} fill={n.type === "q" ? "#e68135" : colors[(n.cluster ?? 0) % colors.length]} stroke={selected === n.id ? "#222" : "white"} strokeWidth="2" />{n.type === "q" && <text x={p.x + 12} y={p.y - 8} fontSize="11" fill="#333">{n.text.length > 24 ? `${n.text.slice(0, 24)}…` : n.text}</text>}</g>; })}
          </g>
        </svg>
      </div>
      <aside className="min-w-[180px] flex-1 overflow-auto rounded border border-line p-3">{!node ? "점을 눌러 내용을 확인해요." : node.type === "s" ? <><p className="font-semibold">자료 문장</p><p className="my-2">{node.text}</p><p>자료: {node.title}</p><p>묶음: {data.clusters.find((c) => c.id === node.cluster)?.name}</p></> : <><p className="font-semibold">{node.text}</p>{linked.map((l) => { const target = data.nodes.find((n) => n.id === l.target)!; return <div key={l.target} className="mt-3 border-t border-line pt-2"><p>{target.text}</p><p className="text-ink-3">{target.title} · 뜻 가까움 {Math.round(l.w * 100)}%</p><p>{l.words.length ? l.words.map((w) => <span key={w} className="mr-1 inline-block rounded bg-slate-100 px-2">{w}</span>) : "겹친 낱말 없음 → 뜻이 비슷해서 이어짐"}</p></div>; })}</>}</aside>
    </div>
  </div>;
}
