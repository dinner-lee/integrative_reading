import { Check, FileText, Link2, MessageCircle, Newspaper, PlayCircle, Tag, Users } from "lucide-react";
import { clusterColor } from "@/lib/colors";

/**
 * 첫 화면 기능 소개 그림 네 장. 표시용이며 상호작용은 없다.
 * 소개 구역은 앱 테마와 관계없이 같은 색(모래색 바탕 위 흰 카드)을 쓰므로 고정 색을 쓴다.
 * 주제는 모두 '자전거 통학'으로 이어진다.
 */

const CARD = "rounded-[22px] bg-white shadow-[0_1px_2px_rgba(60,48,20,0.06),0_18px_40px_-18px_rgba(60,48,20,0.28)]";
const INK = "text-[#18160f]";
const SOFT = "text-[#6b6453]";

function Avatar({ name, color }: { name: string; color: string }) {
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10.5px] font-bold text-white" style={{ background: color }} aria-hidden>
      {name.slice(-2)}
    </span>
  );
}

/* 1. 자료 모으기: 모둠원이 등록한 자료 카드 */
const MATERIALS = [
  { kind: "기사", icon: Newspaper, title: "자전거 도로 생기고 통학길 사고 줄어", source: "지역 신문", who: "김하늘", color: "#d6336c" },
  { kind: "보고서", icon: FileText, title: "청소년 신체 활동 실태 조사", source: "교육청 보고서", who: "이바다", color: "#1c7ed6" },
  { kind: "영상", icon: PlayCircle, title: "자전거로 한 달 통학해 보니", source: "동영상", who: "박솔", color: "#2b8a3e" },
];

export function CollectVisual() {
  return (
    <div className="relative mx-auto w-full max-w-[460px]" aria-hidden>
      <ul className="space-y-3">
        {MATERIALS.map((m) => (
          <li key={m.title} className={`${CARD} flex items-center gap-3.5 px-4 py-3.5`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#f1ede2] text-[#57503f]">
              <m.icon size={19} strokeWidth={1.8} />
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block truncate text-[15px] font-semibold ${INK}`}>{m.title}</span>
              <span className={`mt-0.5 flex items-center gap-1.5 text-[12.5px] ${SOFT}`}>
                <span className="rounded-full bg-[#f1ede2] px-2 py-px font-medium">{m.kind}</span>
                <Link2 size={12} /> {m.source}
              </span>
            </span>
            <Avatar name={m.who} color={m.color} />
          </li>
        ))}
      </ul>
      {/* 막 등록되는 자료 */}
      <div className={`${CARD} relative mt-3 translate-x-4 rotate-[-1.5deg] px-4 py-3.5 ring-2 ring-[#4a3a9c]/70 sm:translate-x-8`}>
        <div className="flex items-center gap-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#ece9fb] text-[#4a3a9c]">
            <Tag size={19} strokeWidth={1.8} />
          </span>
          <span className="min-w-0 flex-1">
            <span className={`block truncate text-[15px] font-semibold ${INK}`}>신상 자전거 할인 행사</span>
            <span className={`mt-0.5 flex items-center gap-1.5 text-[12.5px] ${SOFT}`}>
              <span className="rounded-full bg-[#f1ede2] px-2 py-px font-medium">광고</span>
              <Link2 size={12} /> 쇼핑몰
            </span>
          </span>
          <span className="rounded-full bg-[#4a3a9c] px-2.5 py-1 text-[11.5px] font-semibold text-white">방금 추가</span>
        </div>
      </div>
    </div>
  );
}

/* 2. 자료 분석하기: 자료 지도와 묶음 낱말 */
const POINTS = [
  { x: 0.2, y: 0.3, c: 0 },
  { x: 0.3, y: 0.46, c: 0 },
  { x: 0.16, y: 0.55, c: 0 },
  { x: 0.68, y: 0.28, c: 1 },
  { x: 0.8, y: 0.44, c: 1 },
  { x: 0.6, y: 0.52, c: 1, ad: true },
  { x: 0.46, y: 0.8, c: 2 },
  { x: 0.6, y: 0.86, c: 2 },
];
const GROUPS = [
  { name: "통학로 안전", words: ["도로", "사고", "안전"] },
  { name: "건강과 운동", words: ["운동", "체력", "습관"] },
  { name: "환경", words: ["탄소", "배출", "교통"] },
];

export function AnalyzeVisual() {
  return (
    <div className="relative mx-auto w-full max-w-[480px]" aria-hidden>
      <figure className={`${CARD} relative m-0 aspect-[4/3.2] overflow-hidden`}>
        <svg viewBox="0 0 400 320" className="absolute inset-0 h-full w-full">
          <line x1="200" x2="200" y1="20" y2="300" stroke="#e4dfd2" strokeDasharray="3 5" />
          <line y1="160" y2="160" x1="20" x2="380" stroke="#e4dfd2" strokeDasharray="3 5" />
          {POINTS.map((p, i) => (
            <g key={i}>
              <circle cx={p.x * 400} cy={p.y * 320} r={p.ad ? 22 : 17} fill={clusterColor(p.c)} fillOpacity={0.12} />
              <circle cx={p.x * 400} cy={p.y * 320} r={p.ad ? 9 : 7.5} fill={clusterColor(p.c)} stroke="#fff" strokeWidth={2.5} />
            </g>
          ))}
          <text x={0.6 * 400 + 14} y={0.52 * 320 + 4} fontSize="11.5" fill="#57503f" fontWeight="600">
            광고?
          </text>
        </svg>
        <span className={`absolute left-4 top-4 rounded-full bg-[#f1ede2] px-3 py-1.5 text-[12.5px] font-semibold ${INK}`}>TF-IDF → k-평균 · 묶음 3개</span>
      </figure>
      <ul className="mt-3 grid grid-cols-3 gap-2">
        {GROUPS.map((g, i) => (
          <li key={g.name} className={`${CARD} px-3 py-3`}>
            <span className={`flex items-center gap-1.5 text-[12.5px] font-semibold ${INK}`}>
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: clusterColor(i) }} />
              <span className="truncate">{g.name}</span>
            </span>
            <span className="mt-2 flex flex-wrap gap-1">
              {g.words.map((w) => (
                <span key={w} className={`rounded-full bg-[#f1ede2] px-2 py-0.5 text-[11.5px] ${SOFT}`}>
                  {w}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* 3. 함께 고르기: 자료마다 판단과 모둠 대화 */
function Decision({ active }: { active: "선정" | "보류" | "제외" }) {
  const tone = { 선정: "bg-[#2b8a3e] text-white", 보류: "bg-[#e8a317] text-[#2a1d00]", 제외: "bg-[#c92a2a] text-white" } as const;
  return (
    <span className="flex gap-1">
      {(["선정", "보류", "제외"] as const).map((d) => (
        <span key={d} className={`rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${d === active ? tone[d] : "bg-[#f1ede2] text-[#8b8472]"}`}>
          {d}
        </span>
      ))}
    </span>
  );
}

export function SelectVisual() {
  return (
    <div className="relative mx-auto w-full max-w-[470px] space-y-3" aria-hidden>
      <div className={`${CARD} p-4`}>
        <div className="flex items-start justify-between gap-3">
          <span>
            <span className={`block text-[15px] font-semibold ${INK}`}>신상 자전거 할인 행사</span>
            <span className={`mt-1 flex items-center gap-1.5 text-[12.5px] ${SOFT}`}>
              <span className="h-2 w-2 rounded-full" style={{ background: clusterColor(1) }} /> 건강과 운동
            </span>
          </span>
          <Decision active="제외" />
        </div>
        <div className="mt-3.5 space-y-2.5 border-t border-[#efeadd] pt-3.5">
          <p className="flex gap-2.5">
            <Avatar name="김하늘" color="#d6336c" />
            <span className={`text-[14px] leading-snug ${INK}`}>
              <b className="font-semibold">김하늘</b> 낱말은 비슷한데 광고예요. 글의 목적엔 안 맞을 것 같아요.
            </span>
          </p>
          <p className="flex gap-2.5">
            <Avatar name="이바다" color="#1c7ed6" />
            <span className={`text-[14px] leading-snug ${INK}`}>
              <b className="font-semibold">이바다</b> 맞아요. 대신 가격 정보는 근거로 쓰기 어려우니 제외해요.
            </span>
          </p>
        </div>
      </div>
      <div className={`${CARD} flex items-center justify-between gap-3 p-4 sm:ml-10`}>
        <span>
          <span className={`block text-[15px] font-semibold ${INK}`}>자전거 도로 생기고 통학길 사고 줄어</span>
          <span className={`mt-1 flex items-center gap-1.5 text-[12.5px] ${SOFT}`}>
            <MessageCircle size={12.5} /> 댓글 3
          </span>
        </span>
        <Decision active="선정" />
      </div>
      <div className={`${CARD} flex items-center justify-between gap-3 p-4 sm:mr-10`}>
        <span>
          <span className={`block text-[15px] font-semibold ${INK}`}>자전거로 한 달 통학해 보니</span>
          <span className={`mt-1 flex items-center gap-1.5 text-[12.5px] ${SOFT}`}>
            <MessageCircle size={12.5} /> 댓글 1
          </span>
        </span>
        <Decision active="보류" />
      </div>
    </div>
  );
}

/* 4. 표현하기: 개요와 함께 쓰는 문서 */
export function WriteVisual() {
  return (
    <div className="relative mx-auto w-full max-w-[500px]" aria-hidden>
      <div className={`${CARD} grid grid-cols-[110px_1fr] overflow-hidden`}>
        <ol className="space-y-1 border-r border-[#efeadd] bg-[#faf8f2] p-3 text-[12.5px]">
          <li className={`mb-2 font-semibold ${SOFT}`}>개요</li>
          {["처음", "가운데 1", "가운데 2", "끝"].map((s, i) => (
            <li key={s} className={`rounded-lg px-2 py-1.5 ${i === 1 ? `bg-white font-semibold ${INK} shadow-sm` : SOFT}`}>
              {s}
            </li>
          ))}
        </ol>
        <div className="p-4 sm:p-5">
          <p className={`stage-title text-[17px] ${INK}`}>자전거 통학, 안전한 길부터</p>
          <p className={`mt-3 text-[13.5px] leading-[1.75] ${INK}`}>
            자전거 도로가 생긴 뒤 통학길 사고가 줄었다는 보도가 있다
            <span className="mx-1 rounded-md bg-[#e7f0fb] px-1.5 py-0.5 text-[11.5px] font-semibold text-[#1c5fa8]">자료 1</span>
            . 안전한 길이 먼저 마련되어야
            <span className="relative">
              <span className="inline-block h-[1.1em] w-[2px] translate-y-[2px] bg-[#1c7ed6]" />
              <span className="absolute left-0 top-full mt-0.5 whitespace-nowrap rounded-md rounded-tl-none bg-[#1c7ed6] px-1.5 py-0.5 text-[10.5px] font-semibold text-white">이바다</span>
            </span>
          </p>
          <div className="mt-7 space-y-1.5">
            <span className="block h-2.5 w-full rounded-full bg-[#f1ede2]" />
            <span className="block h-2.5 w-4/5 rounded-full bg-[#f1ede2]" />
            <span className="block h-2.5 w-11/12 rounded-full bg-[#f1ede2]" />
          </div>
          <div className="h-16" />
        </div>
      </div>
      <div className={`${CARD} absolute -bottom-8 right-2 w-[min(260px,72%)] p-3.5 sm:-right-8`}>
        <p className="flex gap-2.5">
          <Avatar name="김하늘" color="#d6336c" />
          <span className={`text-[13px] leading-snug ${INK}`}>
            <b className="font-semibold">김하늘</b> 여기에 보고서 통계도 넣으면 근거가 더 탄탄해질 것 같아요.
          </span>
        </p>
      </div>
      <span className="absolute -right-1 -top-3 flex items-center gap-1.5 rounded-full bg-[#18160f] px-3 py-1.5 text-[12px] font-medium text-white sm:-right-4">
        <Users size={13} /> 함께 쓰는 중 <Check size={13} className="text-[#8ce99a]" />
      </span>
    </div>
  );
}
