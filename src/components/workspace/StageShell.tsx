"use client";

import { useUpdateMyPresence } from "./live";
import { ArrowLeft, Check, ChevronDown, Lock } from "lucide-react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { setLogStage, track } from "@/lib/client/logger";
import { TAB_STAGES, stageNum, type StageDef, type StageKey } from "@/lib/stages";
import { Logo } from "../Logo";
import { springs } from "../motion";
import { SettingsMenu } from "../SettingsMenu";
import { Badge, STAGE_ICONS, StepNum, clsx } from "../ui";
import { useRoomCtx } from "./context";
import { prefetchGroup } from "./hooks";
import { ScaffoldGuide } from "./ScaffoldGuide";
import { GO_STAGE } from "./Missing";
import { StepChecklist } from "./StepChecklist";
import { StageSpace, KeepSpace } from "./Space";
import { AnalyzeStage } from "./stages/AnalyzeStage";
import { Analyze2Tabs } from "./stages/Analyze2Tabs";
import { WordDetailWindows } from "./analysis/WordDetail";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { EXAMPLE_ME } from "@/lib/example-data";
import { CollectStage } from "./stages/CollectStage";
import { PrepMining } from "./stages/PrepMining";
import { StageTutorial } from "./tutorial/StageTutorial";
import { NewsRunDocks } from "./NewsSearch";
import { OrganizeStage } from "./stages/OrganizeStage";
import { PlanStage } from "./stages/PlanStage";
import { SurveyStage } from "./stages/SurveyStage";
import { WriteStage } from "./stages/WriteStage";
import { StageWordMap } from "./stages/Analyze2Stage";

/**
 * 상단: 왼쪽 로고 + 수업 제목, 가운데 둥근 막대 stepper, 오른쪽 '설정' 버튼 하나.
 * 학생/둘러보기/교사 화면이 함께 쓴다.
 */
export function StageShell({
  openStages: openStagesProp,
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
  const { groupId, isOwnGroup, canEdit, viewer, me } = useRoomCtx();
  const [printDate, setPrintDate] = useState("");
  useEffect(() => {
    const beforePrint = () => {
      const now = new Date();
      const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
      flushSync(() => setPrintDate(date));
    };
    window.addEventListener("beforeprint", beforePrint);
    return () => window.removeEventListener("beforeprint", beforePrint);
  }, []);
  // 단계마다 쓰는 데이터를 들어오자마자 받아 두어, 단계를 옮길 때 기다리지 않게 한다
  useEffect(() => {
    if (groupId) prefetchGroup(groupId, canEdit);
  }, [groupId, canEdit]);
  const openStages = openStagesProp;
  const stages = TAB_STAGES.filter((s) => !hideStages.includes(s.key));
  const firstOpen = stages.find((s) => openStages.includes(s.key))?.key ?? "plan";
  const [chosen, setStage] = useState<StageKey>(() => {
    // 이 학생이 이 모둠에서 마지막으로 본 단계(학생마다 — 교실 컴퓨터를 같이 써도 섞이지 않게). 없으면(처음) 사전설문을 아직 안 했고 열려 있으면 사전설문부터(12/17 사장님), 아니면 예전 모둠 기록·첫 단계
    const mine = typeof window !== "undefined" ? localStorageGet(`stage:${groupId}:${viewer.id}`) : null;
    const firstTime = !mine && viewer.role === "student" && me?.student.presurveyDone === false && openStages.includes("presurvey");
    const saved = initialStage ?? mine ?? (firstTime ? "presurvey" : typeof window !== "undefined" ? localStorageGet(`stage:${groupId}`) : null);
    return (stages.find((s) => s.key === saved && openStages.includes(s.key))?.key ?? firstOpen) as StageKey;
  });
  const updatePresence = useUpdateMyPresence();
  const enteredAt = useRef(0);
  const stage = (openStages.includes(chosen) ? chosen : firstOpen) as StageKey;
  // 낱말 지도가 뜨는 단계(자료 모으기·분석·조직·표현). 한 번 떴으면 단계를 떠나도 숨기기만 하고 계속 살려 둔다
  // 자료 모으기에서도 띄운다 — 자료를 넣고 뺄 때마다 그 자료들로 다시 센다(12/17 사장님)
  const mapOn = stage === "collect" || stage === "analyze" || stage === "organize" || stage === "write";
  const [mapSeen, setMapSeen] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (mapOn) setMapSeen(true);
  }, [mapOn]);
  const scrolled = useScrolled();
  const [version] = useAnalyzeVersion();
  const v2on = version === "2.0";

  useEffect(() => {
    updatePresence({ stage, focus: null });
    enteredAt.current = Date.now();
    const peer = isOwnGroup ? undefined : groupId;
    track("stage.enter", { stage, peer }, { stage, groupId: peer });
    setLogStage(stage);
    localStorageSet(`stage:${groupId}`, stage);
    localStorageSet(`stage:${groupId}:${viewer.id}`, stage);
    window.scrollTo({ top: 0 });
    return () => {
      track("stage.leave", { stage, ms: Date.now() - enteredAt.current, peer }, { stage, groupId: peer });
      setLogStage(null);
    };
  }, [stage, updatePresence, groupId, isOwnGroup, viewer.id]);

  const go = (k: StageKey) => openStages.includes(k) && setStage(k);
  // 빠진 곳 안내(Missing)·체크리스트가 다른 단계로 보낼 때
  useEffect(() => {
    const on = (e: Event) => { const k = (e as CustomEvent<StageKey>).detail; if (openStages.includes(k)) setStage(k); };
    window.addEventListener(GO_STAGE, on);
    return () => window.removeEventListener(GO_STAGE, on);
  }, [openStages]);
  const current = stages.find((s) => s.key === stage);

  return (
    <div className="min-h-dvh" data-print-stage>
      {/* 설정·단계 메뉴가 열린 동안은 떠 있는 창(z-30~45)보다 위로 올려 메뉴가 가려지지 않게 한다 */}
      <header className={clsx("sticky top-0 z-20 has-[[aria-expanded=true]]:z-50 transition-[background-color,box-shadow] duration-200", scrolled && "material-thin shadow-[0_1px_0_var(--line)]")}>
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
            {/* lg~xl(1024~1279)에선 단계 막대(아이콘 포함 874px)에 밀려 수업명이 몇 px 로 찌그러져서 숨긴다 */}
            <div className="flex h-11 min-w-0 items-center gap-2 lg:max-xl:hidden">
              <p className="brand truncate text-[22px] leading-none" title={title}>{title}</p>
              {badge ? <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">{badge}</div> : null}
            </div>
          </div>

          {/* 오른쪽: 설정 */}
          <div className="flex items-center justify-end lg:order-last">
            {stage !== "presurvey" && stage !== "postsurvey" && !right ? <button type="button" onClick={() => window.print()} aria-label="PDF로 백업" title="PDF로 백업" className="pressable flex h-11 w-auto shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-line px-3 text-sm"><span className="whitespace-nowrap lg:hidden">🖨 백업</span><span className="hidden whitespace-nowrap lg:inline">PDF로 백업</span></button> : null}
            {right ?? <SettingsMenu>{settings}</SettingsMenu>}
          </div>

          {/* 가운데: 둥근 막대 stepper */}
          <nav aria-label="활동 단계" className="col-span-2 lg:col-span-1 lg:justify-self-center">
            <StageTabs stages={stages} openStages={openStages} stage={stage} onGo={go} groupKey={groupId} />
          </nav>
        </div>
      </header>
      {/* --check-inset: 체크리스트 창(StepChecklist)이 오른쪽 기본 자리에 펼쳐진 동안 그만큼 본문을 왼쪽으로 민다 */}
      {/* --guide-inset: 단계 안내 말풍선(StepGuide)이 펼쳐진 동안 그 자리만큼 본문을 오른쪽으로 민다 */}
      {SCAFFOLD_CONFIG.enabled && SCAFFOLD_CONFIG.stepGuide && stage !== "presurvey" && stage !== "postsurvey" && stage !== "prep" && canEdit && viewer.role === "student" ? <StepChecklist stage={stage} next={stages[stages.findIndex((s) => s.key === stage) + 1]?.key} nextOpen={openStages.includes(stages[stages.findIndex((s) => s.key === stage) + 1]?.key)} /> : null}
      <main className="mx-auto max-w-[1400px] px-4 py-6 max-sm:pb-20 transition-[padding] duration-200 sm:px-6 pl-[max(1rem,var(--guide-inset,0px))] sm:pl-[max(1.5rem,var(--guide-inset,0px))] pr-[max(1rem,var(--check-inset,0px))] sm:pr-[max(1.5rem,var(--check-inset,0px))]">
        <div className="print-heading">{viewer.name} · {current?.label} · {printDate}</div>
        {top}
        <StageTutorial stage={stage} />
        {groupId ? <NewsRunDocks groupId={groupId} /> : null}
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
            {stage === "presurvey" || stage === "postsurvey" || stage === "prep" || stage === "organize" || (stage === "analyze" && v2on) ? null : <ScaffoldGuide stage={stage} /> /* 12/17 사장님: 조직하기 미션 칸은 지움 */}
            {/* 개별 단계는 개인 공간(개인 방)에서 연다 */}
            <div data-guide={stage === "plan" ? undefined : stage}><StageSpace stage={stage}>
              {stage === "plan" && <PlanStage />}
              {stage === "collect" && <CollectStage />}
              {stage === "analyze" && (v2on ? <Analyze2Tabs /> : <AnalyzeStage />)}
              {stage === "organize" && <OrganizeStage />}
              {stage === "write" && <WriteStage />}
              {(stage === "presurvey" || stage === "postsurvey") && <SurveyStage stage={stage} />}
              {/* 예전 3.5단계 「손으로 해 보는 텍스트 마이닝」: 튜토리얼 뒤 사전설문 아래에서 이어서 한다 */}
              {stage === "presurvey" && <div className="mt-6"><PrepMining /></div>}
            </StageSpace></div>
          </motion.div>
        </AnimatePresence>
        {/* 낱말 지도: 분석·조직·표현하기 사이를 오가도 다시 만들지 않게 단계 밖에 한 번만 둔다(다른 단계에선 숨기기만) */}
        <div data-print-hide>{mapSeen ? <KeepSpace stage={stage === "organize" ? "organize" : "analyze"}><StageWordMap minDocs={stage === "collect" ? 2 : 1} hidden={!mapOn} composeFirst={stage === "organize" && !!me?.classroom.sandbox} /></KeepSpace> : null}
        {/* 12/17 사장님 「표현하기에 문장모음 없애고 조직하기처럼」: 문장 모음 창 대신 아래쪽 문장 바구니(WriteStage) */}</div>
      </main>
      {/* 낱말 상세 창: 핀을 켜면 다른 단계로 가도 남아야 해서 단계 밖(여기)에 둔다 */}
      {v2on ? <WordDetailWindows viewerId={viewer.id} /> : null}
    </div>
  );
}

export { Badge as HeaderBadge };

/** 상단 둥근 막대의 단계 탭. 학생 화면과 「예시 보기」 창이 같은 것을 쓴다. */
export function StageTabs({ stages, openStages, stage, onGo, groupKey }: { stages: readonly StageDef[]; openStages: readonly string[]; stage: StageKey; onGo: (k: StageKey) => void; groupKey: string }) {
  const [version, setVersion] = useAnalyzeVersion();
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const v = (k: StageKey) => (k === "analyze" ? ` ${version}` : "");
  return (<>
    <LayoutGroup id={`stages-${groupKey}`}>
      <ol className="pill-bar mx-auto flex h-11 w-fit max-w-full items-center gap-0.5 overflow-x-auto p-1">
        {stages.map((s) => {
          const open = openStages.includes(s.key);
          const active = s.key === stage;
          return (
            <li key={s.key} className="shrink-0">
              <button
                onClick={(e) => {
                  // 3번 탭: 이미 보고 있을 때 다시 누르면(또는 ▾) 1.0/2.0 고르는 작은 메뉴
                  if (s.key === "analyze" && (active || (e.target as HTMLElement).closest("[data-ver]"))) setMenu(menu ? null : e.currentTarget.getBoundingClientRect());
                  onGo(s.key);
                }}
                aria-haspopup={s.key === "analyze" ? "menu" : undefined}
                aria-expanded={s.key === "analyze" ? !!menu : undefined}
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
                  <StepNum n={stageNum(s.key)} stage={s.key} />
                </span>
                {(() => { const Icon = STAGE_ICONS[s.key]; return <Icon aria-hidden size={14} strokeWidth={1.75} className={clsx("relative shrink-0", active && "text-[#D97757]")} />; })()}
                <span className="relative hidden lg:inline">{s.label}{v(s.key)}</span>
                <span className="relative lg:hidden">{s.short}{v(s.key)}</span>
                {s.key === "analyze" && open ? <span data-ver className="relative -mr-2 flex h-6 w-5 items-center justify-center rounded-full hover:bg-paper-3" title="1.0 / 2.0 고르기"><ChevronDown size={14} className={clsx("transition-transform duration-200", menu && "rotate-180")} /></span> : null}
                {!open ? <Lock size={13} className="relative" /> : null}
              </button>
            </li>
          );
        })}
      </ol>
    </LayoutGroup>
    {menu ? createPortal(<VersionMenu at={menu} value={version} onClose={() => setMenu(null)} onPick={(next) => { setMenu(null); if (next !== version) { setVersion(next); track("analyze.version", { version: next }, { stage: "analyze" }); } }} />, document.body) : null}
  </>);
}

/*
 * 자료 분석하기 1.0/2.0: 학생이 고른 판을 이 브라우저에 학생별로 기억한다. 고른 적 없으면 scaffold-config의 analyzeV2가 기본값.
 * 고를 때마다 「마지막으로 고른 판」(LAST_VERSION)도 남긴다. 예시 보기(가상 viewer)는 자기 키 대신 이것을 따라간다 —
 * 예전에 예시 쪽에 남은 1.0 때문에 설정 탭 없는 1.0 화면이 뜨던 것(12/11)을 막는다. 아무도 고른 적 없으면 기본값(2.0).
 */
type Version = "1.0" | "2.0";
const LAST_VERSION = "analyzeVersion:last";
const versionSubs = new Set<() => void>();
export function useAnalyzeVersion(): [Version, (v: Version) => void] {
  const { viewer } = useRoomCtx();
  const key = viewer.id === EXAMPLE_ME.id ? LAST_VERSION : `analyzeVersion:${viewer.id}`;
  const saved = useSyncExternalStore((f) => (versionSubs.add(f), () => versionSubs.delete(f)), () => localStorageGet(key), () => null);
  const version: Version = saved === "1.0" || saved === "2.0" ? saved : SCAFFOLD_CONFIG.analyzeV2 ? "2.0" : "1.0";
  return [version, (v) => { localStorageSet(key, v); localStorageSet(LAST_VERSION, v); versionSubs.forEach((f) => f()); }];
}

function VersionMenu({ at, value, onPick, onClose }: { at: DOMRect; value: Version; onPick: (v: Version) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.("[aria-haspopup=menu]") && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", key);
    ref.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus();
    return () => { window.removeEventListener("pointerdown", down); window.removeEventListener("keydown", key); };
  }, [onClose]);
  const items: { v: Version; label: string; desc: string }[] = [
    { v: "2.0", label: "2.0 (새 방식)", desc: "내 질문 → 문장 카드 → 문장 바구니" },
    { v: "1.0", label: "1.0 (예전 방식)", desc: "자료 묶기 → 이름 붙이기 → 선별" },
  ];
  return (
    <motion.div ref={ref} role="menu" aria-label="자료 분석하기 판 고르기" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.16 }} className="fixed z-50 w-60 rounded-2xl border border-line bg-surface p-1.5 shadow-lg" style={{ top: at.bottom + 6, left: Math.max(8, at.left + at.width / 2 - 120) }}>
      {items.map((it) => (
        <button key={it.v} type="button" role="menuitemradio" aria-checked={it.v === value} onClick={() => onPick(it.v)} className={clsx("pressable flex w-full cursor-pointer items-start gap-2 rounded-xl px-2.5 py-2 text-left hover:bg-paper-2", it.v === value && "bg-accent/10")}>
          <span className="mt-0.5 w-4 shrink-0 text-accent">{it.v === value ? <Check size={15} /> : null}</span>
          <span>
            <span className="block text-[14px] font-semibold">{it.label}</span>
            <span className="block text-[12px] text-ink-3">{it.desc}</span>
          </span>
        </button>
      ))}
    </motion.div>
  );
}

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
