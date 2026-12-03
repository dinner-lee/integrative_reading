import { ArrowRight, ArrowUpRight, ChevronDown } from "lucide-react";
import Link from "next/link";
import type { ComponentType } from "react";
import Heatwave from "@/components/landing/Heatwave";
import { HeroJoin } from "@/components/landing/HeroJoin";
import { AnalyzeVisual, CollectVisual, SelectVisual, WriteVisual } from "@/components/landing/Visuals";
import { STAGES } from "@/lib/stages";

/**
 * 첫 화면. 짜임은 어두운 히어로(움직이는 Heatwave 배경 + 입장 폼) → 어두운 '왜' 구역(READ·WEAVE·WRITE)
 * → 모래색 소개 구역 넷(모으기·묶기·고르기·쓰기) → 검정 마무리 → 바닥글.
 * 앱 테마(밝음·어두움)와 관계없이 같은 색으로 보인다.
 */

const FEATURES: { id: string; badge: string; title: [string, string]; lede: string[]; bg: string; Visual: ComponentType }[] = [
  {
    id: "collect",
    badge: "자료 모으기",
    title: ["찾은 자료를", "출처와 함께 한곳에"],
    lede: ["모둠원이 찾은 기사, 보고서, 영상을", "한곳에 모으고 출처를 함께 적어", "믿을 만한 자료인지 살펴보세요."],
    bg: "#e7e4da",
    Visual: CollectVisual,
  },
  {
    id: "analyze",
    badge: "자료 분석하기",
    title: ["컴퓨터는 자료를", "이렇게 묶었습니다"],
    lede: ["텍스트 마이닝으로 자료를 묶어 보고", "묶음마다 많이 쓰인 낱말을 보며", "왜 그렇게 묶였는지 따져 보세요."],
    bg: "#e3dfd0",
    Visual: AnalyzeVisual,
  },
  {
    id: "select",
    badge: "함께 고르기",
    title: ["이름을 붙이고", "함께 고릅니다"],
    lede: ["묶음에 이름을 붙인 뒤, 글의 목적에 맞는지", "모둠이 이야기하며 자료마다", "선정·보류·제외와 그 까닭을 남겨요."],
    bg: "#dfd9c8",
    Visual: SelectVisual,
  },
  {
    id: "write",
    badge: "표현하기",
    title: ["고른 자료를 엮어", "한 편의 글로"],
    lede: ["개요에 자료를 배치하고", "같은 문서에서 함께 쓰며", "댓글로 서로의 글을 다듬어요."],
    bg: "#dbd4c0",
    Visual: WriteVisual,
  },
];

export default function Home() {
  return (
    <div className="bg-[#050505] text-[#f4f1e8]">
      {/* 히어로 */}
      <section className="relative isolate flex min-h-[100svh] flex-col overflow-hidden bg-[#050505]" aria-labelledby="hero-title">
        <div className="absolute inset-0 -z-10">
          <Heatwave colors={["#4a3a9c", "#8eb2ea", "#6e8c3c", "#d6f2ef", "#f2d48c"]} source="bottom" spacing={1} spread={1} heat={1} speed={1} mouseInteraction={true} clickWave={true} />
          {/* 글자가 잘 읽히도록 위쪽을 살짝 어둡게 */}
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgba(5,5,5,0.55),rgba(5,5,5,0.1)_45%,transparent_70%)]" />
        </div>

        <header className="relative z-10">
          <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-3 px-5 py-5 sm:px-8">
            <Link href="/" className="flex items-center gap-2.5 rounded-full text-white" aria-label="엮어 쓰기 첫 화면">
              {/* eslint-disable-next-line @next/next/no-img-element -- 어두운 히어로에서는 늘 흰 로고 */}
              <img src="/logo-white.svg" alt="" width={30} height={30} />
              <span className="brand text-[30px] leading-none">엮어 쓰기</span>
            </Link>
            <nav aria-label="주 메뉴">
              <Link
                href="/teacher/login"
                className="flex h-10 items-center gap-1 rounded-full border border-white/20 bg-white/[0.06] px-4 text-[14px] font-medium text-white backdrop-blur-md transition-colors hover:border-white/40 hover:bg-white/[0.12]"
              >
                교사 화면 <ArrowUpRight size={15} />
              </Link>
            </nav>
          </div>
        </header>

        <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-5 pb-28 pt-6 text-center">
          <h1 id="hero-title" className="stage-title text-[clamp(2.1rem,6.2vw,4.4rem)] leading-[1.22] tracking-[-0.02em] text-white">
            <span className={`block lp-hero-line`}>흩어진 자료를</span>
            <span className={`block lp-hero-line lp-hero-line-2`}>한 편의 글로 엮습니다</span>
          </h1>
          <div className={`mt-10 flex w-full flex-col items-center lp-hero-after`}>
            <HeroJoin />
          </div>
        </div>

        <a href="#why" className={`absolute bottom-6 left-1/2 z-10 -translate-x-1/2 text-white/70 lp-cue`} aria-label="아래로 내려 보기">
          <ChevronDown size={26} strokeWidth={1.6} />
        </a>
      </section>

      {/* 왜: READ · WEAVE · WRITE */}
      <section id="why" className="relative flex min-h-[100svh] items-center justify-center overflow-hidden bg-[#252222] px-5 py-24" aria-labelledby="why-title">
        <div className="mx-auto flex max-w-[1100px] flex-col items-center text-center">
          <h2 id="why-title" className="sr-only">
            읽고, 엮고, 씁니다
          </h2>
          <p aria-hidden className="select-none font-[900] uppercase leading-[0.86] tracking-[-0.045em] text-[clamp(4.2rem,15vw,12.5rem)]">
            <span className={`block lp-word lp-word-1`}>Read</span>
            <span className={`block lp-word lp-word-2`}>Weave</span>
            <span className={`block lp-word lp-word-3`}>Write</span>
          </p>
          <p className={`stage-title mt-12 text-[clamp(1.25rem,2.4vw,1.85rem)] leading-[1.6] tracking-[-0.02em] lp-sub`}>
            넘쳐나는 정보 속,
            <br />
            글의 목적에 맞는 자료를 가려내는 눈
            <br />
            모둠이 함께 엮어 가는 한 편의 글
          </p>
        </div>
      </section>

      {/* 소개 구역 넷 */}
      {FEATURES.map((f, i) => (
        <section key={f.id} id={f.id} className="relative flex min-h-[100svh] items-center overflow-hidden px-5 py-24 text-[#18160f] sm:px-8" style={{ background: f.bg }} aria-labelledby={`${f.id}-title`}>
          <div className={`mx-auto grid w-full max-w-[1080px] items-center gap-12 lg:grid-cols-[minmax(0,410px)_minmax(0,1fr)] lg:gap-16 ${i % 2 ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,410px)]" : ""}`}>
            <div className={`border-b border-black/10 pb-10 text-center lg:border-b-0 lg:pb-0 lg:text-left ${i % 2 ? "lg:order-2" : ""} lp-reveal`}>
              <span className="inline-flex items-center gap-2 rounded-full border border-black/15 px-3.5 py-1.5 text-[13px] font-semibold text-[#57503f]">
                <span className="tabular-nums text-black/35">0{i + 1}</span>
                {f.badge}
              </span>
              <h2 id={`${f.id}-title`} className="mt-6 text-[clamp(1.9rem,calc(6vw+2px),3.25rem)] font-[800] leading-[1.28] tracking-[-0.035em] text-black">
                {f.title[0]}
                <br />
                {f.title[1]}
              </h2>
              <p className="stage-title mt-6 text-[clamp(1rem,1.5vw,1.15rem)] font-normal leading-[1.85] text-[#57503f]">
                {f.lede.map((line, k) => (
                  <span key={k} className="block">
                    {line}
                  </span>
                ))}
              </p>
            </div>
            <div className={`pb-6 ${i % 2 ? "lg:order-1" : ""} lp-reveal`}>
              <f.Visual />
            </div>
          </div>
        </section>
      ))}

      {/* 마무리 */}
      <section className="bg-black px-5 py-28 text-center sm:py-36" aria-labelledby="about-title">
        <div className={`mx-auto max-w-[860px] lp-reveal`}>
          <h2 id="about-title" className="flex items-center justify-center gap-3 text-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-white.svg" alt="" width={40} height={40} />
            <span className="brand text-[40px] leading-none">엮어 쓰기</span>
          </h2>
          <p className="mt-10 text-[clamp(1rem,1.6vw,1.1rem)] leading-[1.9] text-white/85">
            <strong className="font-bold text-white">엮어 쓰기</strong>는 여러 자료를 읽고 묶어 한 편의 글로 풀어내는
            <br className="hidden sm:block" /> <strong className="font-bold text-white">주제 통합적 읽기와 글쓰기 수업</strong>을 돕는 도구입니다.
          </p>
          <p className="mt-4 text-[clamp(1rem,1.6vw,1.1rem)] leading-[1.9] text-white/85">
            계획하기에서 고쳐쓰기·성찰까지 여섯 단계를 모둠이 함께 거치며
            <br className="hidden sm:block" /> 자료를 고르는 까닭을 말하고 글로 엮어 냅니다.
          </p>
          <ol className="mx-auto mt-12 flex max-w-[760px] flex-wrap justify-center gap-2" aria-label="수업 여섯 단계">
            {STAGES.map((st, k) => (
              <li key={st.key} className="flex items-center gap-2 rounded-full border border-white/15 px-3.5 py-2 text-[13.5px] text-white/80">
                <span className="tabular-nums text-white/40">{k + 1}</span>
                {st.label}
              </li>
            ))}
          </ol>
          <div className="mt-12 flex flex-wrap items-center justify-center gap-3">
            <a href="#join" className="flex h-12 items-center gap-1.5 rounded-full bg-white px-6 text-[15px] font-semibold text-black transition-transform duration-150 active:scale-[0.97]">
              수업 참여하기 <ArrowRight size={17} />
            </a>
            <Link href="/teacher/login" className="flex h-12 items-center gap-1.5 rounded-full border border-white/25 px-6 text-[15px] font-medium text-white transition-colors hover:border-white/50">
              교사 화면 <ArrowUpRight size={16} />
            </Link>
          </div>
        </div>
      </section>

      <footer className="bg-[#060907] px-5 py-11 text-center text-[13px] text-[#8b8778]">© 2026 엮어 쓰기 · 주제 통합적 읽기와 글쓰기 수업 도구</footer>
    </div>
  );
}
