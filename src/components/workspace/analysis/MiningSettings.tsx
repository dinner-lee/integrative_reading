"use client";

import { RotateCcw, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { api, ClientApiError } from "@/lib/client/api";
import { track } from "@/lib/client/logger";
import { useToast } from "../../toast";
import { Button, Collapse, Notice, Spinner, clsx } from "../../ui";
import { useRoomCtx } from "../context";
import { useScopedMaterials } from "../Space";

/*
 * 텍스트 마이닝 설정(모둠별): 낱말 지도에 어떤 말이 보일지 정한다.
 * 방식 · 기준 횟수(글 수 × 비율, 올림) · 영향력 계수(a×횟수 + b×낱말 개성) · 뺀 낱말.
 * 값을 바꾸면 저장하기 전에 「지금 → 바꾼 뒤」 낱말 목록을 나란히 보여 주고, 적용을 눌러야 모둠에 저장된다.
 */
type Settings = { method: "tfidf"; ratio: number; min: number; a: number; b: number; exclude: string[]; merge: boolean; noise: boolean };
type Saved = { settings: Settings; prev: Settings | null; defaults: Settings };
type Word = { text: string; kind: string; count: number; total: number; distinctiveness: number; influence: number; variants?: { text: string; count: number }[] };
type Side = { nodes: Word[]; threshold: number; docs: number; dropped: { text: string; count: number }[]; noise?: { text: string; count: number }[]; method: string; backgroundDocs: number };
type Preview = { before: Side; after: Side };

const METHODS = [
  { key: "tfidf", label: "TF-IDF 계열", desc: "자주 나오면서(TF) 다른 글에는 드문(IDF) 말을 앞세워요.", ready: true },
  { key: "lda", label: "LDA", desc: "글 속 숨은 주제별로 낱말을 묶어요.", ready: false },
  { key: "deep", label: "딥러닝", desc: "뜻이 가까운 말을 모델이 골라요.", ready: false },
] as const;
const same = (a: Settings, b: Settings) => JSON.stringify(a) === JSON.stringify(b);
const squash = (s: string) => s.replace(/\s+/g, "");
const errorText = (e: unknown, fallback: string) => (e instanceof ClientApiError && e.status < 500 ? e.message : fallback);

/** 「지금」 목록에서 빠지는 낱말이 왜 빠지는지: 손으로 뺌 / 기준 횟수 미달(한 낱말만) / 영향력 순위가 30위 밖 */
function whyGone(n: Word, after: Side, excluded: string[]) {
  if (excluded.some((x) => squash(x) === squash(n.text))) return "뺀 낱말";
  if (n.kind !== "predicate" && !n.text.includes(" ") && n.count < after.threshold) return "기준 미달";
  return "30위 밖";
}

function WordList({ side, other, mark, onExclude, excluded = [] }: { side: Side; other: Side; mark: "new" | "gone"; onExclude?: (w: string) => void; excluded?: string[] }) {
  const others = new Set(other.nodes.map((n) => n.text));
  return (
    <ol className="mt-2 max-h-[420px] space-y-1 overflow-auto pr-1 text-[13px]">
      {side.nodes.map((n, i) => {
        const changed = !others.has(n.text);
        return (
          <li key={n.text} className={clsx("rounded-lg px-2.5 py-1.5", changed ? (mark === "new" ? "bg-ok/12" : "bg-bad-soft") : "bg-paper-2")}>
            <div className="flex items-center gap-1.5">
              <span className="w-5 shrink-0 text-right text-ink-3">{i + 1}</span>
              <span className={clsx("min-w-0 flex-1 break-keep font-medium", changed && mark === "gone" && "line-through")}>{n.text}</span>
              {changed ? <span className={clsx("shrink-0 rounded-full px-1.5 text-[11px] font-semibold", mark === "new" ? "bg-ok/20 text-ok" : "bg-bad/15 text-bad")}>{mark === "new" ? "＋새로" : `－${whyGone(n, other, excluded)}`}</span> : null}
              {onExclude ? (
                <button type="button" onClick={() => onExclude(n.text)} title={`「${n.text}」을 낱말 지도에서 빼기`} className="shrink-0 cursor-pointer rounded-full border border-line px-2 py-0.5 text-[11.5px] text-ink-2 hover:bg-paper-3">빼기</button>
              ) : null}
            </div>
            <p className="pl-[26px] text-[11.5px] tabular-nums text-ink-3">{n.count}회 · 개성 {n.distinctiveness.toFixed(2)} · 영향력 {n.influence.toFixed(2)}</p>
            {n.variants?.length ? <p className="break-keep pl-[26px] text-[11.5px] text-ink-2" title={n.variants.map((v) => `${v.text}(${v.count})`).join(" · ")}>함께 묶인 말 {n.variants.length}개: {n.variants.slice(0, 4).map((v) => v.text).join(" · ")}{n.variants.length > 4 ? " …" : ""}</p> : null}
          </li>
        );
      })}
      {!side.nodes.length ? <li className="px-2 py-3 text-ink-3">보일 낱말이 없어요.</li> : null}
    </ol>
  );
}

export function MiningSettings({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const ctx = useRoomCtx();
  const editable = ctx.canEdit && ctx.viewer.role === "student";
  const { materials } = useScopedMaterials();
  const toast = useToast();
  const [saved, setSaved] = useState<Saved | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"apply" | "revert" | null>(null);
  const [view, setView] = useState<{ key: string; data?: Preview; error?: string }>({ key: "" });
  const [word, setWord] = useState("");
  const [how, setHow] = useState(false);

  useEffect(() => {
    api<Saved>("/api/mining-settings")
      .then((r) => { setSaved(r); setDraft(r.settings); })
      .catch((e) => setError(errorText(e, "설정을 불러오지 못했어요.")));
  }, []);

  const ids = useMemo(() => (materials ?? []).map((m) => m.id), [materials]);
  const request = draft && saved && materials ? JSON.stringify({ settings: draft, materialIds: ids, personal: ctx.space.kind === "personal", applied: saved.settings }) : "";
  // 값을 바꾸면 0.3초 뒤 미리보기를 다시 받는다(계산은 서버 캐시라 금방 온다)
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const { settings, materialIds, personal } = JSON.parse(request);
      api<Preview>("/api/mining-settings/preview", { method: "POST", json: { settings, materialIds, personal }, signal: controller.signal })
        .then((data) => setView({ key: request, data }))
        .catch((e) => { if (!controller.signal.aborted) setView({ key: request, error: errorText(e, "미리보기를 만들지 못했어요. 분석 서버를 확인해 주세요.") }); });
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [request]);

  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!saved || !draft) return <p className="flex items-center gap-2 py-10 text-sm text-ink-3"><Spinner /> 설정을 불러오는 중…</p>;

  const set = (patch: Partial<Settings>) => setDraft({ ...draft, ...patch });
  const dirty = !same(draft, saved.settings);
  const loading = view.key !== request;
  const preview = view.data; // 새 미리보기가 올 때까지 앞의 것을 흐리게 둔다
  const per = Math.round(1 / draft.ratio);
  const need = Math.max(draft.min, Math.ceil(ids.length * draft.ratio - 1e-9));
  const exclude = (w: string) => {
    const t = w.trim();
    if (t && !draft.exclude.some((x) => squash(x) === squash(t))) set({ exclude: [...draft.exclude, t] });
  };
  const save = async (body: { settings: Settings } | { revert: true }, kind: "apply" | "revert") => {
    setBusy(kind);
    try {
      const r = await api<Saved>("/api/mining-settings", { method: "PUT", json: body });
      setSaved(r);
      setDraft(r.settings);
      onSaved?.();
      track("analyze2.mining_settings", { action: kind, ratio: r.settings.ratio, min: r.settings.min, a: r.settings.a, b: r.settings.b, excluded: r.settings.exclude.length }, { stage: "analyze" });
      toast({ message: kind === "apply" ? "적용했어요. 낱말 지도가 새 설정으로 바뀌어요." : "직전 설정으로 되돌렸어요.", tone: "ok" });
    } catch (e) {
      toast({ message: errorText(e, "저장하지 못했어요. 잠시 뒤 다시 해 보세요."), tone: "bad" });
    } finally {
      setBusy(null);
    }
  };
  const num = "h-9 w-20 rounded-lg border border-line bg-surface px-2 text-right text-sm tabular-nums disabled:opacity-50";
  const h3 = "text-[15px] font-bold";

  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} aria-labelledby="ms-title" data-testid="mining-settings" className="@container relative rounded-2xl border border-line p-5">
      <button type="button" onClick={onClose} aria-label="닫기" title="닫고 자료 찾기로" className="pressable absolute right-3 top-3 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-ink-2 hover:bg-paper-2 hover:text-ink"><X size={17} /></button>
      <h2 id="ms-title" className="pr-10 text-[17px] font-bold">텍스트 마이닝 설정</h2>
      <p className="mt-1 text-[13px] text-ink-3">낱말 지도에 어떤 말이 보일지 우리 모둠이 정해요. 바꾼 값은 「적용」을 눌러야 저장돼요.</p>
      {!editable ? <Notice className="mt-3">내 활동 공간에서만 바꿀 수 있어요. 지금은 보기만 돼요.</Notice> : null}

      <div className="mt-5 grid gap-6 @[820px]:grid-cols-[minmax(0,330px)_minmax(0,1fr)]">
        <fieldset disabled={!editable} className="min-w-0 space-y-6">
          {/* 방식 */}
          <div>
            <h3 className={h3}>낱말 뽑는 방식</h3>
            <div role="radiogroup" aria-label="낱말 뽑는 방식" className="mt-2 space-y-1.5">
              {METHODS.map((m) => (
                <button key={m.key} type="button" role="radio" aria-checked={m.ready && draft.method === m.key} disabled={!m.ready} title={m.ready ? undefined : "아직 낱말 지도에 연결되지 않았어요"}
                  className={clsx("flex w-full items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left", m.ready ? "cursor-pointer border-accent bg-accent/10" : "cursor-not-allowed border-line opacity-50")}>
                  <span className={clsx("mt-1 h-3.5 w-3.5 shrink-0 rounded-full border-2", m.ready ? "border-accent bg-accent" : "border-ink-3")} aria-hidden />
                  <span className="min-w-0">
                    <span className="text-[14px] font-semibold">{m.label}</span>
                    {m.ready ? null : <span className="ml-1.5 rounded-full bg-paper-3 px-1.5 py-0.5 text-[11px] font-semibold text-ink-2">준비 중</span>}
                    <span className="block text-[12.5px] text-ink-2">{m.desc}</span>
                  </span>
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setHow((v) => !v)} aria-expanded={how} className="mt-2 cursor-pointer text-[12.5px] text-ink-2 underline-offset-2 hover:text-ink hover:underline">지금 실제로 어떻게 뽑나요? {how ? "▴" : "▾"}</button>
            <Collapse open={how}>
              <p className="mt-1.5 rounded-xl bg-paper-2 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink-2" data-testid="ms-method">
                <b>지금:</b> {preview?.after.method ?? "띄어쓰기 묶음 빈도 + 배경 문서 빈도"}
                <br />글을 형태소로 쪼개기 전에 띄어쓰기 단위로 1~3묶음을 세요(「생성 모델」=「생성모델」, 끝의 조사는 뗌). 낱말 개성은 이 자료 밖 글 {preview?.after.backgroundDocs ?? 0}편과 흔한 뉴스 말 목록으로 계산해요. LDA·딥러닝으로 낱말을 뽑는 길은 아직 없어요(「뜻이 가까운 문장」 찾기에만 딥러닝 모델을 써요).
              </p>
            </Collapse>
          </div>

          {/* 기준 횟수 */}
          <div>
            <h3 className={h3}>낱말 지도에 보이는 기준 횟수</h3>
            <p className="mt-0.5 text-[12.5px] text-ink-3">한 낱말(1구)에만 적용해요. 기준 = 글 수 × 비율(소수점 올림), 최솟값보다 작으면 최솟값.</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <label className="flex items-center gap-1.5">글 <input type="number" min={1} max={1000} value={per} onChange={(e) => set({ ratio: 1 / Math.min(1000, Math.max(1, Math.round(Number(e.target.value) || 1))) })} className={num} aria-label="글 몇 개마다 1회" /> 개마다 1회</label>
              <label className="flex items-center gap-1.5">최솟값 <input type="number" min={1} max={50} value={draft.min} onChange={(e) => set({ min: Math.min(50, Math.max(1, Math.round(Number(e.target.value) || 1))) })} className={num} aria-label="기준 횟수 최솟값" /> 회</label>
            </div>
            <p className="mt-2 rounded-xl bg-paper-2 px-3.5 py-2 text-[13px]" data-testid="ms-threshold">지금 자료 <b>{ids.length}개</b> → <b>{need}회</b> 이상 나온 낱말만 보여요.</p>
          </div>

          {/* 영향력 */}
          <div>
            <h3 className={h3}>영향력 공식</h3>
            <p className="mt-0.5 text-[12.5px] text-ink-3">영향력 = a × 횟수(0~1로 맞춘 값) + b × 낱말 개성. 영향력이 큰 말부터 30개가 지도에 올라가요.</p>
            {(["a", "b"] as const).map((k) => (
              <label key={k} className="mt-2 flex items-center gap-2.5 text-sm">
                <span className="w-24 shrink-0">{k} · {k === "a" ? "횟수" : "낱말 개성"}</span>
                <input type="range" min={0} max={1} step={0.05} value={draft[k]} onChange={(e) => set({ [k]: Number(e.target.value) })} className="min-w-0 flex-1 cursor-pointer accent-[var(--accent)]" aria-label={k === "a" ? "횟수 계수 a" : "낱말 개성 계수 b"} />
                <span className="w-9 shrink-0 text-right tabular-nums">{draft[k].toFixed(2)}</span>
              </label>
            ))}
          </div>

          {/* 정리 */}
          <div>
            <h3 className={h3}>비슷한 말·잡음 정리</h3>
            {([["merge", "겹치는 말 접기", "「인공지능 AI」는 「AI」로 합치고, 같은 낱말을 품은 묶음은 2개만 지도에 올려요. 나머지는 그 점의 「함께 묶인 말」로 들어가요."], ["noise", "잡음 빼기", "기사 틀 말(본문·기자·제공…)과 뜻이 넓은 서술어(맞다·지나다…)를 빼요."]] as const).map(([k, label, desc]) => (
              <label key={k} className="mt-2 flex cursor-pointer items-start gap-2.5 text-sm">
                <input type="checkbox" checked={draft[k]} onChange={(e) => set({ [k]: e.target.checked })} className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[var(--accent)]" aria-label={label} />
                <span><span className="font-semibold">{label}</span><span className="block text-[12.5px] text-ink-2">{desc}</span></span>
              </label>
            ))}
          </div>

          {/* 뺀 낱말 */}
          <div>
            <h3 className={h3}>뺀 낱말 <span className="font-normal text-ink-3">{draft.exclude.length}개</span></h3>
            <p className="mt-0.5 text-[12.5px] text-ink-3">자동으로 못 거른 흔한 말을 손으로 빼요. ✕를 누르면 되살아나요.</p>
            <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); exclude(word); setWord(""); }}>
              <input value={word} onChange={(e) => setWord(e.target.value)} maxLength={40} placeholder="예: 공식" aria-label="뺄 낱말" className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 text-sm disabled:opacity-50" />
              <Button size="sm" type="submit" className="cursor-pointer" disabled={!word.trim()}>빼기</Button>
            </form>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {draft.exclude.map((w) => (
                <span key={w} className="inline-flex items-center gap-1 rounded-full bg-paper-2 py-1 pl-3 pr-1.5 text-[13px]">
                  {w}
                  <button type="button" onClick={() => set({ exclude: draft.exclude.filter((x) => x !== w) })} aria-label={`${w} 되살리기`} title="되살리기" className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-ink-3 hover:bg-paper-3 hover:text-ink"><X size={12} /></button>
                </span>
              ))}
            </div>
          </div>
        </fieldset>

        {/* 미리보기 */}
        <div className="min-w-0" aria-live="polite">
          <h3 className={clsx(h3, "flex items-center gap-2")}>자료 분석하기 2.0 결과가 이렇게 바뀌어요 {loading ? <span className="flex items-center gap-1.5 text-[12.5px] font-normal text-ink-3"><Spinner /> 다시 세는 중…</span> : null}</h3>
          {view.key === request && view.error ? <Notice tone="bad" className="mt-2">{view.error}</Notice> : null}
          {!ids.length ? <Notice className="mt-2">자료가 아직 없어요. 「자료 찾기」에서 자료를 넣으면 미리 볼 수 있어요.</Notice> : null}
          {preview && ids.length ? (
            <div className={clsx("mt-1 grid grid-cols-2 gap-3 transition-opacity duration-200", loading && "opacity-50")} data-testid="ms-preview">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-ink-2">지금 (기준 {preview.before.threshold}회)</p>
                <WordList side={preview.before} other={preview.after} mark="gone" excluded={draft.exclude} />
              </div>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-accent">바꾼 뒤 (기준 {preview.after.threshold}회){dirty ? "" : " · 바꾼 값 없음"}</p>
                <WordList side={preview.after} other={preview.before} mark="new" onExclude={editable ? exclude : undefined} />
                <p className="mt-2 text-[12.5px] text-ink-3">「30위 밖」은 횟수는 넘지만 영향력 순위가 30위 아래로 밀린 말이에요(계수 a·b를 바꾸면 순위가 달라져요).</p>
                {preview.after.noise?.length ? <p className="mt-1 text-[12.5px] text-ink-3">잡음으로 뺀 말: {preview.after.noise.slice(0, 10).map((d) => `${d.text}(${d.count})`).join(" · ")}</p> : null}
                {preview.after.dropped.length ? <p className="mt-2 text-[12.5px] text-ink-3">기준에 못 미쳐 빠진 낱말: {preview.after.dropped.slice(0, 8).map((d) => `${d.text}(${d.count})`).join(" · ")}</p> : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <Button variant="primary" className="cursor-pointer" disabled={!editable || !dirty} loading={busy === "apply"} onClick={() => save({ settings: draft }, "apply")}>적용</Button>
        <Button className="cursor-pointer" disabled={!dirty || !!busy} onClick={() => setDraft(saved.settings)}>취소</Button>
        <Button variant="ghost" className="cursor-pointer" disabled={!editable || !saved.prev || !!busy} loading={busy === "revert"} onClick={() => save({ revert: true }, "revert")} title={saved.prev ? "적용하기 직전 설정으로 돌아가요" : "아직 되돌릴 설정이 없어요"}><RotateCcw size={14} /> 되돌리기</Button>
        <Button variant="ghost" className="ml-auto cursor-pointer" disabled={!editable || same(draft, saved.defaults)} onClick={() => setDraft(saved.defaults)}>기본값 넣기</Button>
      </div>
    </motion.section>
  );
}
