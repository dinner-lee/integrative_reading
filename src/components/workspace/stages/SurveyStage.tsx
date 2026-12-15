"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { api } from "@/lib/client/api";
import { SCALE_LABELS, SURVEY_SECTIONS, surveyItems, type SurveyItem, type SurveyKind } from "@/lib/survey-items";
import { useRoomCtx } from "../context";
import { GO_STAGE } from "../Missing";
import { GrowthNotice } from "./GrowthNotice";

export function SurveyStage({ stage }: { stage: "presurvey" | "postsurvey" }) {
  const { stageModes, viewer, canEdit } = useRoomCtx();
  const kind: SurveyKind = stage === "presurvey" ? "pre" : "post";
  const url = stageModes.surveys?.[kind];
  // 선생님이 바깥 설문 주소를 넣었으면 그 설문, 아니면 앱 안 설문(기본)
  const editable = viewer.role === "student" && canEdit;
  return <>
    {editable && <GrowthNotice key={`${stage}:${viewer.id}`} />}
    {url ? <ExternalSurvey stage={stage} url={url} /> : <InAppSurvey kind={kind} editable={editable} />}
  </>;
}

function ExternalSurvey({ stage, url }: { stage: "presurvey" | "postsurvey"; url: string }) {
  const { viewer, canEdit } = useRoomCtx();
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
  return <div className="panel space-y-4 p-6">
    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-block rounded-xl bg-primary px-6 py-4 text-lg font-semibold text-on-primary">설문 열기 ↗</a>
    {viewer.role === "student" && canEdit && <label className="flex items-center gap-2"><input type="checkbox" checked={done} disabled={!loaded} onChange={toggle} />다 했어요 ✓</label>}
    {error && <p role="alert">{error}</p>}
    <iframe title="설문 미리보기" src={url} className="h-[600px] w-full rounded-xl border border-line" />
  </div>;
}

type Answers = Record<string, number>;

function InAppSurvey({ kind, editable }: { kind: SurveyKind; editable: boolean }) {
  const items = surveyItems(kind);
  const [answers, setAnswers] = useState<Answers>({});
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(!editable);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [showMissing, setShowMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef<Answers>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 진행 막대가 위 고정 머리글 밑으로 숨지 않게, 머리글 높이만큼 내려 붙인다(모바일은 머리글이 두 줄)
  const [stickTop, setStickTop] = useState(8);
  useEffect(() => {
    const h = [...document.querySelectorAll("header")].find((e) => getComputedStyle(e).position === "sticky");
    if (!h) return;
    const ro = new ResizeObserver(() => setStickTop(h.getBoundingClientRect().height + 8));
    ro.observe(h);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!editable) return;
    let alive = true;
    api<{ answers: Answers; submittedAt: string | null }>(`/api/survey?kind=${kind}`)
      .then((r) => { if (alive) { setAnswers(r.answers); setSubmittedAt(r.submittedAt); setLoaded(true); } })
      .catch(() => { if (alive) setError("설문 답을 불러오지 못했어요. 새로고침해 주세요."); });
    return () => { alive = false; };
  }, [kind, editable]);

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const batch = pending.current;
    if (!Object.keys(batch).length) return true;
    pending.current = {};
    setStatus("저장 중…");
    try {
      await api("/api/survey", { method: "PUT", json: { kind, answers: batch } });
      setStatus("자동 저장됨");
      setError("");
      return true;
    } catch {
      // 실패한 답은 다음 저장 때 다시 보낸다(새 답이 우선)
      pending.current = { ...batch, ...pending.current };
      setStatus("");
      setError("저장하지 못했어요. 인터넷 연결을 확인해 주세요. 답은 화면에 남아 있어요.");
      return false;
    }
  }, [kind]);

  // 새로고침·창 닫기 직전 남은 답을 보낸다
  useEffect(() => {
    const onHide = () => {
      const batch = pending.current;
      if (!Object.keys(batch).length) return;
      pending.current = {};
      fetch("/api/survey", { method: "PUT", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, answers: batch }) }).catch(() => {});
    };
    window.addEventListener("pagehide", onHide);
    return () => { window.removeEventListener("pagehide", onHide); onHide(); };
  }, [kind]);

  function choose(id: string, v: number) {
    if (!editable) return;
    setAnswers((a) => ({ ...a, [id]: v }));
    pending.current[id] = v;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 500);
  }

  const answered = items.filter((i) => answers[i.id] != null).length;
  const missing = items.filter((i) => answers[i.id] == null);

  async function submit() {
    if (missing.length) {
      setShowMissing(true);
      setError(`아직 답하지 않은 문항이 ${missing.length}개 있어요. 빨갛게 표시된 문항에 답해 주세요.`);
      document.getElementById(`q-${missing[0].id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setBusy(true); setError("");
    try {
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      pending.current = {};
      const r = await api<{ submittedAt: string }>("/api/survey", { method: "PUT", json: { kind, answers, submit: true } });
      setSubmittedAt(r.submittedAt);
      setShowMissing(false);
      setStatus("");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "제출하지 못했어요. 다시 시도해 주세요.");
    } finally { setBusy(false); }
  }

  if (!loaded) return <div className="panel p-6">{error ? <p role="alert">{error}</p> : "설문을 불러오는 중…"}</div>;

  const pct = Math.round((answered / items.length) * 100);
  return (
    <div className="mx-auto max-w-3xl space-y-4" data-testid="survey">
      <div className="panel sticky z-10 space-y-2 p-4 shadow-sm" style={{ top: stickTop, background: "var(--color-surface)" }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">
            {kind === "pre" ? "사전 설문" : "사후 설문"} <span className="tabular-nums text-ink-2" data-testid="survey-progress">{answered}/{items.length}</span>
          </p>
          <span className="text-sm text-ink-3" role="status">{status}</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
          <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${pct}%` }} />
        </div>
        {submittedAt && (
          <p className="rounded-lg bg-ok-soft px-3 py-2 text-sm font-semibold text-ok" data-testid="survey-done">
            ✓ 제출 완료 ({new Date(submittedAt).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}) — 답을 고치면 자동 저장되고, 아래에서 다시 제출할 수 있어요.
          </p>
        )}
        {!editable && <p className="text-sm text-ink-3">학생 화면에서만 답할 수 있어요.</p>}
      </div>

      {SURVEY_SECTIONS.map((sec) => {
        const list = items.filter((i) => i.section === sec.key);
        if (!list.length) return null;
        return (
          <section key={sec.key} className="panel p-4 sm:p-6" aria-labelledby={`sec-${sec.key}`}>
            <h2 id={`sec-${sec.key}`} className="mb-3 text-lg font-semibold">
              {sec.key}. {sec.title} <span className="text-sm font-normal text-ink-3">{list.filter((i) => answers[i.id] != null).length}/{list.length}</span>
            </h2>
            <ol className="space-y-3">
              {list.map((it) => (
                <Question key={it.id} item={it} value={answers[it.id]} miss={showMissing && answers[it.id] == null} editable={editable} onChoose={choose} />
              ))}
            </ol>
          </section>
        );
      })}

      <div className="panel space-y-2 p-4">
        {error && <p role="alert" className="text-sm font-semibold text-bad">{error}</p>}
        {editable && submittedAt && kind === "pre" && (
          <button type="button" data-testid="survey-next" onClick={() => { window.dispatchEvent(new CustomEvent(GO_STAGE, { detail: "plan" })); window.scrollTo({ top: 0 }); }} className="w-full cursor-pointer rounded-xl bg-ok px-6 py-3 text-lg font-semibold text-white">
            다음 단계로 → 계획하기
          </button>
        )}
        {editable && (
          <button type="button" onClick={submit} disabled={busy} data-testid="survey-submit" className="w-full cursor-pointer rounded-xl bg-primary px-6 py-3 text-lg font-semibold text-on-primary disabled:opacity-60">
            {busy ? "제출 중…" : submittedAt ? "다시 제출하기" : "제출하기"} ({answered}/{items.length})
          </button>
        )}
      </div>
    </div>
  );
}

function Question({ item, value, miss, editable, onChoose }: { item: SurveyItem; value?: number; miss: boolean; editable: boolean; onChoose: (id: string, v: number) => void }) {
  const labels = SCALE_LABELS[item.scale];
  const ten = item.scale === "S10";
  return (
    <li id={`q-${item.id}`} data-missing={miss || undefined} className={clsx("rounded-xl p-3 transition-colors", miss ? "bg-bad-soft ring-2 ring-bad" : "bg-surface-2")}>
      <p className="mb-2 text-[15px]"><span className="mr-1 font-semibold text-ink-3">{item.id}</span>{item.text}</p>
      <div role="radiogroup" aria-label={`${item.id} ${item.text}`} className={clsx("grid gap-1", ten ? "grid-cols-10" : "grid-cols-5")}>
        {labels.map((label, i) => {
          const v = i + 1;
          const on = value === v;
          return (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={ten ? String(v) : `${v} ${label}`}
              disabled={!editable}
              onClick={() => onChoose(item.id, v)}
              className={clsx(
                "flex min-h-11 cursor-pointer flex-col items-center justify-center rounded-lg border px-0.5 py-1 text-center leading-tight transition-colors disabled:cursor-default",
                on ? "border-primary bg-primary text-on-primary" : "border-line bg-surface hover:bg-paper-2",
              )}
            >
              <span className="text-sm font-semibold tabular-nums">{v}</span>
              {!ten && <span className="text-[11px] break-keep">{label}</span>}
            </button>
          );
        })}
      </div>
      {ten && (
        <div className="mt-1 flex justify-between text-[11px] text-ink-3">
          <span>수행할 수 없다</span>
          <span>수행할 수 있다</span>
        </div>
      )}
    </li>
  );
}
