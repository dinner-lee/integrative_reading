"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { api } from "@/lib/client/api";
import { lockBodyScroll } from "@/components/ui";

const GROWTH_NOTICE_HIDE_KEY = "ui:growth-notice-hide";

export function GrowthNotice() {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const confirmRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    api<{ answers: Record<string, string> }>("/api/reflection")
      .then((result) => { if (alive && result.answers[GROWTH_NOTICE_HIDE_KEY] !== "1") setOpen(true); })
      .catch(() => { if (alive) { setError("안내 설정을 불러오지 못했어요."); setOpen(true); } });
    return () => { alive = false; if (closeTimer.current) clearTimeout(closeTimer.current); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const unlock = lockBodyScroll();
    confirmRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => { unlock(); window.removeEventListener("keydown", onKey); previousFocus?.focus(); };
  }, [open]);

  async function hideNextTime() {
    setSaving(true);
    setError("");
    try {
      await api("/api/reflection", { method: "PUT", json: { answers: { [GROWTH_NOTICE_HIDE_KEY]: "1" } } });
      setOpen(false);
    } catch {
      setError("설정을 저장하지 못했어요. 다음 접속에 안내가 다시 나타날 수 있어요.");
      closeTimer.current = setTimeout(() => setOpen(false), 2500);
    } finally { setSaving(false); }
  }

  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
        <motion.div className="absolute inset-0 bg-black/40 dark-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onClick={() => setOpen(false)} />
        <motion.div role="dialog" aria-modal="true" aria-labelledby="growth-notice-title" className="relative max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-surface p-6 text-ink shadow-xl" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ duration: 0.2 }}>
          <button type="button" aria-label="닫기" onClick={() => setOpen(false)} className="absolute right-4 top-4 cursor-pointer rounded-lg p-2 text-ink-2">✕</button>
          <p className="pr-10 text-sm font-semibold text-primary">성장형 평가 안내</p>
          <h2 id="growth-notice-title" className="mt-2 pr-10 text-xl font-bold">이 설문은 <span className="pulse-hl" data-testid="hl-notexam">시험이 아니에요</span></h2>
          <p className="mt-4 leading-relaxed text-ink-2">이 설문은 지금 실력을 재려는 것이 아니라, 이 수업을 하기 전과 후에 얼마나 성장했는지 보려는 &apos;<span className="pulse-hl" data-testid="hl-growth">성장형 평가</span>&apos;예요. <b className="pulse-hl" data-testid="hl-honest">솔직하게</b> 답해 주세요.</p>
          <div className="mt-4 rounded-xl border border-line bg-surface-2 p-4">
            <button type="button" aria-expanded={expanded} aria-controls="growth-notice-details" onClick={() => setExpanded(!expanded)} className="flex w-full cursor-pointer items-center justify-between gap-3 text-left font-semibold">잠깐! 성장형 평가란? <span aria-hidden>{expanded ? "−" : "+"}</span></button>
            <motion.div id="growth-notice-details" initial={false} animate={{ height: expanded ? "auto" : 0, opacity: expanded ? 1 : 0 }} transition={{ duration: 0.2 }} className="overflow-hidden" inert={!expanded}>
              <p className="pt-3 text-sm leading-relaxed text-ink-2">성장형 평가(성장중심평가·성장지향평가라고도 해요)는 한 번 본 시험 점수나 친구와의 등수 비교 대신, 내가 예전보다 얼마나 발전했는지를 중심으로 살피는 평가 방식이에요.</p>
            </motion.div>
          </div>
          {error && <p role="alert" className="mt-3 text-sm text-bad">{error}</p>}
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button ref={confirmRef} type="button" onClick={() => setOpen(false)} className="cursor-pointer rounded-xl bg-primary px-5 py-3 font-semibold text-on-primary">알겠습니다</button>
            <button type="button" onClick={hideNextTime} disabled={saving} className="cursor-pointer rounded-xl border border-line px-5 py-3 font-semibold text-ink-2 disabled:opacity-60">다음부터 이 안내 보지 않기</button>
          </div>
        </motion.div>
      </div>}
    </AnimatePresence>, document.body,
  );
}
