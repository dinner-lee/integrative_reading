"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { useRoomCtx } from "../context";

export function SurveyStage({ stage }: { stage: "presurvey" | "postsurvey" }) {
  const { stageModes, viewer, canEdit } = useRoomCtx();
  const url = stageModes.surveys?.[stage === "presurvey" ? "pre" : "post"];
  const [done, setDone] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (viewer.role !== "student" || !canEdit) return;
    let alive = true;
    api<{ answers: Record<string, string> }>("/api/reflection").then((r) => { if (alive) { setDone(r.answers[`survey:${stage}`] === "done"); setLoaded(true); } }).catch(() => { if (alive) setError("완료 여부를 불러오지 못했어요. 새로고침해 주세요."); });
    return () => { alive = false; };
  }, [stage, viewer.role, canEdit]);
  async function toggle() {
    setLoaded(false); setError("");
    try {
      await api("/api/reflection", { method: "PUT", json: { answers: { [`survey:${stage}`]: done ? "" : "done" } } });
      setDone(!done);
    } catch { setError("저장하지 못했어요. 다시 시도해 주세요."); }
    finally { setLoaded(true); }
  }
  if (!url) return <div className="panel p-6">선생님이 설문을 준비하고 있어요</div>;
  return <div className="panel space-y-4 p-6">
    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-block rounded-xl bg-primary px-6 py-4 text-lg font-semibold text-on-primary">설문 열기 ↗</a>
    {viewer.role === "student" && canEdit && <label className="flex items-center gap-2"><input type="checkbox" checked={done} disabled={!loaded} onChange={toggle} />다 했어요 ✓</label>}
    {error && <p role="alert">{error}</p>}
    <iframe title="설문 미리보기" src={url} className="h-[600px] w-full rounded-xl border border-line" />
  </div>;
}
