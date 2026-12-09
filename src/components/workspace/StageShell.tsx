"use client";

import { useUpdateMyPresence } from "./live";
import { ArrowLeft, Lock } from "lucide-react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { setLogStage, track } from "@/lib/client/logger";
import { STAGES, type StageKey } from "@/lib/stages";
import { Logo } from "../Logo";
import { springs } from "../motion";
import { SettingsMenu } from "../SettingsMenu";
import { Badge, StepNum, clsx } from "../ui";
import { useRoomCtx } from "./context";
import { prefetchGroup } from "./hooks";
import { ScaffoldGuide } from "./ScaffoldGuide";
import { StageSpace } from "./Space";
import { AnalyzeStage } from "./stages/AnalyzeStage";
import { Analyze2Stage } from "./stages/Analyze2Stage";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { CollectStage } from "./stages/CollectStage";
import { OrganizeStage } from "./stages/OrganizeStage";
import { PlanStage } from "./stages/PlanStage";
import { ReflectStage } from "./stages/ReflectStage";
import { WriteStage } from "./stages/WriteStage";

/**
 * 상단: 왼쪽 로고 + 수업 제목, 가운데 둥근 막대 stepper, 오른쪽 '설정' 버튼 하나.
 * 학생/둘러보기/교사 화면이 함께 쓴다.
 */
export function StageShell({
  openStages,
  initialStage,
  title,
  badge,
  back,
  settings,
  hideStages = [],
  right,
  top,
}: {
  openStages: string[];
  initialStage?: string | null;
  /** 수업(학급) 제목 */
  title: string;
  /** 제목 옆 작은 표시 (예: 읽기 전용) */
  badge?: ReactNode;
  /** 뒤로 가기 링크 */
  back?: { href: string; label: string };
  /** 설정 패널 내용 */
  settings: ReactNode;
  hideStages?: StageKey[];
  /** 오른쪽 위를 설정 버튼 대신 이것으로 (예시 창의 닫기) */
  right?: ReactNode;
  /** 본문 맨 위에 덧붙일 줄 (예시 창의 예시 고르기) */
  top?: ReactNode;
}) {
  const { groupId, isOwnGroup, canEdit } = useRoomCtx();
  // 단계마다 쓰는 데이터를 들어오자마자 받아 두어, 단계를 옮길 때 기다리지 않게 한다
  useEffect(() => {
    if (groupId) prefetchGroup(groupId, canEdit);
  }, [groupId, canEdit]);
  const stages = STAGES.filter((s) => !hideStages.includes(s.key));
  const firstOpen = stages.find((s) => openStages.includes(s.key))?.key ?? "plan";
  const [chosen, setStage] = useState<StageKey>(() => {
    const saved = initialStage ?? (typeof window !== "undefined" ? localStorageGet(`stage:${groupId}`) : null);
    return (stages.find((s) => s.key === saved && openStages.includes(s.key))?.key ?? firstOpen) as StageKey;
  });
  const updatePresence = useUpdateMyPresence();
  const enteredAt = useRef(0);
  const stage = (openStages.includes(chosen) ? chosen : firstOpen) as StageKey;
  const scrolled = useScrolled();

  useEffect(() => {
    updatePresence({ stage, focus: null });
    enteredAt.current = Date.now();
    const peer = isOwnGroup ? undefined : groupId;
    track("stage.enter", { stage, peer }, { stage, groupId: peer });
    setLogStage(stage);
    localStorageSet(`stage:${groupId}`, stage);
    window.scrollTo({ top: 0 });
    return () => {
      track("stage.leave", { stage, ms: Date.now() - enteredAt.current, peer }, { stage, groupId: peer });
      setLogStage(null);
    };
  }, [stage, updatePresence, groupId, isOwnGroup]);

  const go = (k: StageKey) => openStages.includes(k) && setStage(k);
  const current = stages.find((s) => s.key === stage);

  return (
    <div className="min-h-dvh">
      <header className={clsx("sticky top-0 z-20 transition-[background-color,box-shadow] duration-200", scrolled && "material-thin shadow-[0_1px_0_var(--line)]")}>
        <div className="mx-auto grid max-w-[1400px] grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:px-5 lg:grid-cols-[1fr_auto_1fr]">
          {/* 왼쪽: 로고 + 수업 제목 */}
          <div className="flex min-w-0 items-center gap-2.5">
            {back ? (
              <Link href={back.href} className="pressable flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-paper-2 text-ink-2 hover:bg-paper-3" aria-label={back.label} title={back.label}>
                <ArrowLeft size={18} />
              </Link>
            ) : null}
            {/* 로고는 헤더 높이(44px)의 60%, 수업명은 글자 로고와 같은 글꼴 */}
            <div className="flex h-11 shrink-0 items-center">
              <Logo size={26} />
            </div>
            <div className="flex h-11 min-w-0 items-center gap-2">
              <p className="brand truncate text-[22px] leading-none">{title}</p>
              {badge ? <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">{badge}</div> : null}
            </div>
          </div>

          {/* 오른쪽: 설정 */}
          <div className="flex items-center justify-end lg:order-last">
            {right ?? <SettingsMenu>{settings}</SettingsMenu>}
          </div>

          {/* 가운데: 둥근 막대 stepper */}
          <nav aria-label="활동 단계" className="col-span-2 lg:col-span-1 lg:justify-self-center">
            <StageTabs stages={stages} openStages={openStages} stage={stage} onGo={go} groupKey={groupId} />
          </nav>
        </div>
      </header>
      {/* --guide-inset: 단계 안내 말풍선(StepGuide)이 펼쳐진 동안 그 자리만큼 본문을 오른쪽으로 민다 */}
      <main className="mx-auto max-w-[1400px] px-4 py-6 transition-[padding] duration-200 sm:px-6 pl-[max(1rem,var(--guide-inset,0px))] sm:pl-[max(1.5rem,var(--guide-inset,0px))]">
        {top}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={stage}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={springs.quick}
          >
            <p className="sr-only">
              {current?.label}. {current?.desc}
            </p>
            {/* 2.0은 자기 미션 줄(쓸 근거 문장 수)을 쓴다 */}
            {stage === "analyze" && SCAFFOLD_CONFIG.analyzeV2 ? null : <ScaffoldGuide stage={stage} />}
            {/* 개별 단계는 개인 공간(개인 방)에서 연다 */}
            <div data-guide={stage === "plan" ? undefined : stage}><StageSpace stage={stage}>
              {stage === "plan" && <PlanStage />}
              {stage === "collect" && <CollectStage />}
              {stage === "analyze" && (SCAFFOLD_CONFIG.analyzeV2 ? <Analyze2Stage /> : <AnalyzeStage />)}
              {stage === "organize" && <OrganizeStage />}
              {stage === "write" && <WriteStage />}
              {stage === "reflect" && <ReflectStage />}
            </StageSpace></div>
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}

export { Badge as HeaderBadge };

/** 상단 둥근 막대의 단계 탭. 학생 화면과 「예시 보기」 창이 같은 것을 쓴다. */
export function StageTabs({ stages, openStages, stage, onGo, groupKey }: { stages: readonly (typeof STAGES)[number][]; openStages: readonly string[]; stage: StageKey; onGo: (k: StageKey) => void; groupKey: string }) {
  return (
    <LayoutGroup id={`stages-${groupKey}`}>
      <ol className="pill-bar mx-auto flex h-11 w-fit max-w-full items-center gap-0.5 overflow-x-auto p-1">
        {stages.map((s, i) => {
          const open = openStages.includes(s.key);
          const active = s.key === stage;
          return (
            <li key={s.key} className="shrink-0">
              <button
                onClick={() => onGo(s.key)}
                disabled={!open}
                aria-current={active ? "step" : undefined}
                aria-label={`${s.label}${open ? "" : " (잠김)"}`}
                title={open ? s.desc : "선생님이 아직 열지 않은 단계예요"}
                className={clsx(
                  "pressable relative flex h-9 items-center gap-1.5 rounded-full pl-1.5 pr-4 text-[15px]",
                  active ? "font-semibold text-ink" : open ? "font-medium text-ink-3 hover:text-ink-2" : "cursor-not-allowed font-medium text-ink-3/50",
                )}
              >
                {active ? <motion.span layoutId="stage-pill" className="pill-thumb absolute inset-0 rounded-full" transition={springs.quick} aria-hidden /> : null}
                {/* 글자와 같은 크기의 단계 색 원 안 번호 (원문자 대신) */}
                <span aria-hidden className={clsx("relative", !active && (open ? "opacity-60" : "opacity-30 grayscale"))}>
                  <StepNum n={i + 1} stage={s.key} />
                </span>
                <span className="relative hidden lg:inline">{s.label}{v2(s.key)}</span>
                <span className="relative lg:hidden">{s.short}{v2(s.key)}</span>
                {!open ? <Lock size={13} className="relative" /> : null}
              </button>
            </li>
          );
        })}
      </ol>
    </LayoutGroup>
  );
}


/** 분석 2.0을 켠 동안 3번 탭 이름 뒤에 「2.0」 */
const v2 = (k: StageKey) => (k === "analyze" && SCAFFOLD_CONFIG.analyzeV2 ? " 2.0" : "");

/** 내용이 크롬 아래로 들어갔을 때만 재질을 켠다 */
function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const sentinel = document.createElement("div");
    sentinel.style.cssText = "position:absolute;top:0;left:0;width:1px;height:1px;pointer-events:none";
    document.body.prepend(sentinel);
    const io = new IntersectionObserver(([e]) => setScrolled(!e.isIntersecting));
    io.observe(sentinel);
    return () => {
      io.disconnect();
      sentinel.remove();
    };
  }, []);
  return scrolled;
}

function localStorageGet(k: string) {
  try {
    return window.localStorage.getItem(k);
  } catch {
    return null;
  }
}
function localStorageSet(k: string, v: string) {
  try {
    window.localStorage.setItem(k, v);
  } catch {
    /* 저장 못 해도 괜찮음 */
  }
}
