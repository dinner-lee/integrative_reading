"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { EXAMPLES } from "@/lib/scaffold-examples";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { track } from "@/lib/client/logger";
import { STAGES, type StageKey } from "@/lib/stages";
import { useRoomCtx } from "./context";
import { ExampleProvider } from "./ExampleProvider";
import { StageShell } from "./StageShell";
import { StepGuide } from "./StepGuide";
import { useFloatDrag } from "./useFloatDrag";

/** 학생 화면 왼쪽 아래 「📖 예시 보기」: 지금 보던 단계의 예시를 새 창으로 연다. */
export function ExampleGuide() {
  const { groupId } = useRoomCtx();
  const [fAttach, f] = useFloatDrag("example-btn");
  if (!SCAFFOLD_CONFIG.enabled || !SCAFFOLD_CONFIG.exampleGuide) return null;
  const open = () => {
    let stage = "plan";
    try { stage = localStorage.getItem(`stage:${groupId}`) ?? "plan"; } catch { /* 저장소가 막히면 첫 단계부터 */ }
    track("example.open", { stage });
    const win = window.open(`/workspace/example?stage=${encodeURIComponent(stage)}`, "example-view", "popup,width=1280,height=860");
    if (win) win.focus();
    else alert("새 창이 막혔어요. 브라우저 주소창 오른쪽의 팝업 차단을 풀고 다시 눌러 주세요.");
  };
  // 휴대폰 폭(sm 미만)에서는 떠 있는 단추(예시 보기·안내 다시 보기·체크리스트)를 아래쪽 띠 안에 모아 본문 카드를 가리지 않게 한다
  return <>
    <div aria-hidden data-float-bar className="fixed inset-x-0 bottom-0 z-[25] h-14 border-t border-line bg-surface sm:hidden" />
    <button ref={fAttach} {...f.handle} onKeyDown={f.onKeyDown} style={f.style} title="끌어서 옮겨요 · 오른쪽 클릭: 처음 자리로" type="button" onClick={open} className={`fixed bottom-4 left-4 z-40 touch-none whitespace-nowrap ${f.dragging ? "cursor-grabbing" : "cursor-pointer"} rounded-full bg-primary px-3 py-2 text-xs font-bold text-on-primary shadow-lg max-sm:bottom-3 max-sm:left-3 sm:px-5 sm:py-3 sm:text-sm`}>📖 예시 보기</button>
  </>;
}

/**
 * 예시 창 위쪽 가운데(단계 탭 줄 바로 아래) 토스트 「📖 예시예요 · 읽기 전용이에요」: 마우스가 창에 들어올 때와 고치려는 동작(입력칸 누르기·글자 치기) 때.
 * 아래 띠와 같은 색(bg-warn)·반투명(85%)이라 밑 내용이 비친다. 2.5초 뒤 사라지고, 한 번 뜨면 20초 동안은 다시 안 뜬다.
 */
function ReadOnlyToast() {
  const [show, setShow] = useState(false);
  const last = useRef(-Infinity);
  useEffect(() => {
    let hideTimer = 0;
    const pop = () => {
      if (performance.now() - last.current < 20_000) return;
      last.current = performance.now();
      setShow(true);
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => setShow(false), 2500);
    };
    // 창 밖에서 들어올 때(relatedTarget 없음) · 처음 마우스를 움직일 때
    const enter = (e: PointerEvent) => { if (!e.relatedTarget) pop(); };
    const first = () => { pop(); window.removeEventListener("pointermove", first); };
    const edit = (e: Event) => { if ((e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable=true]")) pop(); };
    window.addEventListener("pointerover", enter);
    window.addEventListener("pointermove", first);
    window.addEventListener("pointerdown", edit, true);
    window.addEventListener("keydown", edit, true);
    return () => { window.clearTimeout(hideTimer); window.removeEventListener("pointerover", enter); window.removeEventListener("pointermove", first); window.removeEventListener("pointerdown", edit, true); window.removeEventListener("keydown", edit, true); };
  }, []);
  return (
    <AnimatePresence>
      {show ? (
        <motion.p key="ro" role="status" data-testid="example-readonly-toast" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }} className="pointer-events-none fixed left-1/2 top-[72px] z-[70] -translate-x-1/2 rounded-full bg-warn/85 px-4 py-1.5 text-sm font-bold whitespace-nowrap text-white shadow-lg">
          📖 예시예요 · 읽기 전용이에요
        </motion.p>
      ) : null}
    </AnimatePresence>
  );
}

const NOTICE = "이 화면의 자료와 출처는 모두 가상이에요. 눌러 보고 써 봐도 학생 작업에는 저장되지 않아요.";
const ALL = STAGES.map((s) => s.key);

/**
 * 「예시 보기」 창: 학생이 작업하는 화면(StageShell·단계 컴포넌트)을 그대로 쓰고,
 * 데이터만 ExampleProvider의 고정 예시로 바꿔 끼운다. 쓰기는 막고 「예시에서는 저장되지 않아요」만 알린다.
 */
export function ExampleWorkspace({ initialStage }: { initialStage: StageKey }) {
  const [example, setExample] = useState(0);
  // 세트를 바꾸면 단계 화면을 새로 띄워(자료·바구니를 그 세트로 다시 읽음) 보던 단계는 이어 간다
  const [stage, setStage] = useState(initialStage);
  const pick = (i: number) => {
    try { setStage((localStorage.getItem(`stage:example-${example}`) as StageKey | null) ?? stage); } catch { /* 저장소가 막히면 처음 단계 */ }
    setExample(i);
  };
  const [tutorial, setTutorial] = useState(false);
  return (
    <>
      {/* 예시 창 표시: 화면 가장자리 굵은 테두리 + 오른쪽 아래 띠(가운데 아래는 알림 자리) */}
      <div aria-hidden className="pointer-events-none fixed inset-0 z-50 border-[6px] border-warn" />
      <p role="status" className="pointer-events-none fixed bottom-0 right-6 z-50 rounded-t-xl bg-warn px-5 py-1 text-sm font-bold text-white shadow">📖 예시 보기 · 읽기 전용</p>
      <ReadOnlyToast />
      {/* 예시 세트를 바꾸면 데이터만 바뀌고 보던 단계는 그대로 */}
      <ExampleProvider index={example}>
        {tutorial && SCAFFOLD_CONFIG.stepGuide ? <StepGuide /> : null}
        <StageShell
          key={example}
          openStages={ALL}
          initialStage={stage}
          title="예시 보기"
          settings={null}
          right={
            <button type="button" aria-label="예시 창 닫기" onClick={() => window.close()} className="pressable flex h-11 cursor-pointer items-center gap-1 rounded-full border border-line px-3 text-sm">
              <X size={15} /> 닫기
            </button>
          }
          top={
            <div className="mb-4 flex flex-wrap items-center gap-2" aria-label="예시 주제">
              {EXAMPLES.map((e, i) => (
                <button type="button" key={e.title} aria-pressed={example === i} onClick={() => { pick(i); track("example.step", { example: i + 1 }); }} className={`pressable cursor-pointer rounded-full border border-line px-3 py-1.5 text-sm ${example === i ? "bg-accent-soft font-bold" : ""}`}>
                  {e.title}
                </button>
              ))}
              <span className="text-[13px] text-ink-3">{NOTICE}</span>
              <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={tutorial} onChange={(e) => setTutorial(e.target.checked)} /> 따라 해 보기</label>
            </div>
          }
        />
      </ExampleProvider>
    </>
  );
}
