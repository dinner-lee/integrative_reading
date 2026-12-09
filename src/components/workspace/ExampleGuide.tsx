"use client";

import { useState } from "react";
import { EXAMPLES, EXAMPLE_STEPS } from "@/lib/scaffold-examples";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { track } from "@/lib/client/logger";
import { STAGES, type StageKey } from "@/lib/stages";
import { Logo } from "../Logo";
import { SectionTitle } from "../ui";
import { useRoomCtx } from "./context";
import { MissionLine } from "./ScaffoldGuide";
import { StageTabs } from "./StageShell";

type Example = (typeof EXAMPLES)[number];
const tips = ["상황 이야기를 읽어 보세요.", "여기에 질문을 쓰고 질문 추가를 눌러요.", "질문을 닫힌 칸과 열린 칸으로 나누어요.", "열린 질문 세 개를 고르고 이유를 써요.", "고른 질문을 궁금해할 것에 추가해요.", "자료를 읽고 질문과 연결해요.", "후보 문장을 살펴보고 근거로 담아요.", "글을 읽고 근거 점검 결과를 살펴봐요."];

export function ExampleStep({ example: e, step, tutorial = false, notice = true }: { example: Example; step: number; tutorial?: boolean; notice?: boolean }) {
  return <section className="space-y-4 text-sm"><h3 className="text-lg font-bold">{step + 1}. {EXAMPLE_STEPS[step]}</h3><p>{tips[step]}</p>{notice && <p className="rounded-xl bg-warn-soft p-3">{NOTICE}</p>}
    <div className={`rounded-xl border border-line bg-surface p-4 ${tutorial ? "example-spotlight" : ""}`}>
      {tutorial && <p className="mb-3 rounded-xl bg-accent-soft p-3 font-semibold text-accent">💬 {tips[step]}</p>}
      {step === 0 && <><h4 className="font-semibold">질문 초점 · 상황 이야기</h4><p className="mt-2 rounded-xl bg-paper-2 p-3">{e.focus}</p></>}
      {step === 1 && <><h4 className="font-semibold">질문 쏟아내기 · 12개</h4><div className="my-3 flex gap-2"><input disabled placeholder="새 질문을 여기에 써요" className="field min-w-0 flex-1 rounded-xl border border-line px-3 py-2" /><button type="button" disabled className="rounded-xl border border-line px-3">질문 추가</button></div><ol className="list-decimal space-y-1 pl-6">{e.questions.map(q => <li key={q}>{q}</li>)}</ol></>}
      {step === 2 && <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-xl border border-dashed border-line p-3"><h4 className="font-semibold">닫힌 질문</h4>{e.questions.slice(0,2).map(q => <p className="my-2 rounded-xl bg-paper-2 p-2" key={q}>{q}</p>)}</div><div className="rounded-xl border border-dashed border-line p-3"><h4 className="font-semibold">열린 질문</h4>{e.questions.slice(2).map(q => <p className="my-2 rounded-xl bg-paper-2 p-2" key={q}>{q}</p>)}</div><div className="sm:col-span-2"><strong>닫힌 질문을 열린 질문으로 바꾸기</strong>{e.rewrites.map(q => <p key={q}>{q}</p>)}</div></div>}
      {step === 3 && <><h4 className="font-semibold">열린 질문의 우선순위 1~3위</h4><div className="my-3 grid gap-3 sm:grid-cols-3">{e.picks.map((q,i) => <div className="rounded-xl border border-dashed border-line p-3" key={q}><strong>{i+1}위</strong><p>{q}</p></div>)}</div><p><strong>고른 이유:</strong> {e.reason}</p></>}
      {step === 4 && <><h4 className="font-semibold">계획하기 · 궁금해할 것</h4><div className="mt-2 rounded-xl bg-paper-2 p-3">{e.picks.map(q => <p key={q}>{q}</p>)}</div><span className="mt-3 inline-block rounded-xl bg-primary px-4 py-2 text-on-primary">고른 질문을 내 계획에 추가</span></>}
      {step === 5 && <><h4 className="font-semibold">자료 3개 · 가상 출처</h4>{e.materials.map((m,i) => <p className="my-2 rounded-xl bg-paper-2 p-2" key={m}>자료 {i+1}. {m}</p>)}<h4 className="mt-4 font-semibold">내 질문 ↔ 자료</h4><div className="overflow-x-auto"><table className="w-full text-left"><thead><tr><th>내 질문</th>{e.materials.map((_,i) => <th key={i}>자료 {i+1}</th>)}</tr></thead><tbody>{e.picks.map((q,i) => <tr key={q}><th className="border-t p-2 font-normal">{q}</th>{e.materials.map((_,j) => <td className="border-t p-2" key={j}>{i === j ? "높음" : "—"}</td>)}</tr>)}</tbody></table></div></>}
      {step === 6 && <><h4 className="font-semibold">조직하기 · 가운데</h4><p>이 문단의 근거 묶음: 가상 자료</p><div className="my-3 rounded-xl bg-paper-2 p-3"><p>근거 후보예요. 읽고 쓸지 내가 판단해요.</p><p>가상 출처 · 문장: {e.evidence}</p><span className="text-accent underline">근거로 담기 → 담음</span></div><p><strong>담은 근거:</strong> {e.evidence}</p></>}
      {step === 7 && <><h4 className="font-semibold">글쓰기 · 처음 / 가운데 / 끝</h4>{e.paragraphs.map((p,i) => <p className="my-2 rounded-xl bg-paper-2 p-3" key={p}><strong>{["처음", "가운데", "끝"][i]} </strong>{p}</p>)}<div className="rounded-xl border border-line p-3"><strong>근거 점검</strong><p>가운데 문단에 가상 자료의 근거가 연결되어 있어요. 자료가 내 생각을 충분히 뒷받침하는지 다시 살펴봐요.</p></div></>}
    </div>
  </section>;
}

/** 학생 화면 왼쪽 아래 「📖 예시 보기」: 지금 보던 단계의 예시를 새 창으로 연다. */
export function ExampleGuide() {
  const { groupId } = useRoomCtx();
  if (!SCAFFOLD_CONFIG.enabled || !SCAFFOLD_CONFIG.exampleGuide) return null;
  const open = () => {
    let stage = "plan";
    try { stage = localStorage.getItem(`stage:${groupId}`) ?? "plan"; } catch { /* 저장소가 막히면 첫 단계부터 */ }
    track("example.open", { stage });
    const win = window.open(`/workspace/example?stage=${encodeURIComponent(stage)}`, "example-view", "popup,width=1280,height=860");
    if (win) win.focus();
    else alert("새 창이 막혔어요. 브라우저 주소창 오른쪽의 팝업 차단을 풀고 다시 눌러 주세요.");
  };
  return <button type="button" onClick={open} className="fixed bottom-4 left-4 z-40 cursor-pointer rounded-full bg-primary px-3 py-2 text-xs font-bold text-on-primary shadow-lg sm:px-5 sm:py-3 sm:text-sm">📖 예시 보기</button>;
}

const NOTICE = "이 화면의 자료와 출처는 모두 가상이에요. 읽기 전용 예시이며 학생 작업에 저장되지 않아요.";
/** 단계 탭마다 보여 줄 예시 단계(EXAMPLE_STEPS 번호) */
const STAGE_STEPS: Record<StageKey, number[]> = { plan: [0, 1, 2, 3, 4], collect: [5], analyze: [5], organize: [6], write: [7], reflect: [7] };
const ALL = STAGES.map((s) => s.key);

/** 「예시 보기」 창: 학생 화면과 같은 상단 단계 탭·미션 줄·단계 제목에 예시를 채운 읽기 전용판. */
export function ExampleWorkspace({ initialStage }: { initialStage: StageKey }) {
  const [stage, setStage] = useState<StageKey>(initialStage);
  const [example, setExample] = useState(0);
  const [tutorial, setTutorial] = useState(false);
  const info = STAGES.find((s) => s.key === stage)!;
  const go = (k: StageKey) => { setStage(k); window.scrollTo({ top: 0 }); track("example.step", { example: example + 1, stage: k }); };
  return (
    <div className="min-h-dvh">
      {/* 예시 창 표시: 화면 가장자리 굵은 테두리 + 위쪽 가운데 띠 */}
      <div aria-hidden className="pointer-events-none fixed inset-0 z-50 border-[6px] border-warn" />
      <p role="status" className="fixed left-1/2 top-0 z-50 -translate-x-1/2 rounded-b-xl bg-warn px-5 py-1 text-sm font-bold text-white shadow">📖 예시 보기 · 읽기 전용</p>
      <header className="sticky top-0 z-20 material-thin shadow-[0_1px_0_var(--line)]">
        <div className="mx-auto grid max-w-[1400px] grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 px-3 pb-2.5 pt-8 sm:px-5 lg:grid-cols-[1fr_auto_1fr]">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-11 shrink-0 items-center"><Logo size={26} /></div>
            <p className="brand truncate text-[22px] leading-none">예시 보기</p>
          </div>
          <div className="flex items-center justify-end lg:order-last">
            <button type="button" aria-label="예시 창 닫기" onClick={() => window.close()} className="pressable cursor-pointer rounded-full border border-line px-3 py-2 text-sm">✕ 닫기</button>
          </div>
          <nav aria-label="활동 단계" className="col-span-2 lg:col-span-1 lg:justify-self-center">
            <StageTabs stages={STAGES} openStages={ALL} stage={stage} onGo={go} groupKey="example" />
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
        <div className="mb-4 flex flex-wrap items-center gap-2" aria-label="예시 주제">
          {EXAMPLES.map((e, i) => <button type="button" key={e.title} aria-pressed={example === i} onClick={() => { setExample(i); track("example.step", { example: i + 1, stage }); }} className={`cursor-pointer rounded-full border border-line px-3 py-2 text-sm ${example === i ? "bg-accent-soft font-bold" : ""}`}>{e.title}</button>)}
          <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={tutorial} onChange={(e) => setTutorial(e.target.checked)} /> 따라 해 보기</label>
        </div>
        <MissionLine stage={stage} picked={null} />
        <p className="mb-4 rounded-xl bg-warn-soft p-3 text-sm">{NOTICE}</p>
        {/* 입력·저장 막힘: 예시 영역은 눌러도 아무것도 바뀌지 않는다 */}
        <div inert className="mx-auto max-w-[1024px] space-y-6">
          <SectionTitle title={info.label} desc={info.desc} />
          {STAGE_STEPS[stage].map((step) => <div key={step} className="panel p-6"><ExampleStep example={EXAMPLES[example]} step={step} tutorial={tutorial} notice={false} /></div>)}
        </div>
      </main>
    </div>
  );
}
