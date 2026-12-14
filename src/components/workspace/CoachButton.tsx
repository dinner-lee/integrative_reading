"use client";

import { useState } from "react";
import { COACH_FAILURE, type CoachKind, type CoachResult } from "@/lib/coach";

export function CoachButton({ kind, getInput, disabled = false }: { kind: CoachKind; getInput: () => { text: string; context: string[] } | null; disabled?: boolean }) {
  const [result, setResult] = useState<CoachResult | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function ask() {
    const input = getInput();
    if (!input?.text.trim()) { setMessage(kind === "evidence" ? "글에서 문단 하나를 선택해 주세요." : COACH_FAILURE); return; }
    setBusy(true); setMessage(""); setResult(null);
    try {
      const response = await fetch("/api/coach", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, ...input }) });
      const data = await response.json();
      if (!response.ok || data.error || data.resting) setMessage(COACH_FAILURE);
      else setResult(data);
    } catch { setMessage(COACH_FAILURE); } finally { setBusy(false); }
  }
  return <div data-print-hide className="mt-2 text-sm" onPointerDown={(e) => e.stopPropagation()}>
    <button type="button" disabled={busy || disabled} onMouseDown={(e) => e.preventDefault()} onClick={ask} className="rounded border border-line px-2 py-1 disabled:opacity-50">{busy ? "생각하는 중…" : kind === "question" ? "💡 Tip" : "근거 점검"}</button>
    <div role="status">{message}{result && <div className="mt-2">{result.kind && <p>질문 유형: {result.kind === "open" ? "열린 질문" : result.kind === "closed" ? "닫힌 질문" : "판단 어려움"}</p>}{result.hint && <p>{result.hint}</p>}{result.followup.map((q, i) => <p key={i}>{q}</p>)}</div>}</div>
  </div>;
}
