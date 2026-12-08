"use client";

import { useEffect, useRef, useState } from "react";
import { EXAMPLES, EXAMPLE_STEPS } from "@/lib/scaffold-examples";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { track } from "@/lib/client/logger";

type Example = (typeof EXAMPLES)[number];
const tips = ["상황 이야기를 읽어 보세요.", "여기에 질문을 쓰고 질문 추가를 눌러요.", "질문을 닫힌 칸과 열린 칸으로 나누어요.", "열린 질문 세 개를 고르고 이유를 써요.", "고른 질문을 궁금해할 것에 추가해요.", "자료를 읽고 질문과 연결해요.", "후보 문장을 살펴보고 근거로 담아요.", "글을 읽고 근거 점검 결과를 살펴봐요."];

export function ExampleStep({ example: e, step, tutorial = false }: { example: Example; step: number; tutorial?: boolean }) {
  return <section className="space-y-4 text-sm"><h3 className="text-lg font-bold">{step + 1}. {EXAMPLE_STEPS[step]}</h3><p>{tips[step]}</p><p className="rounded-xl bg-warn-soft p-3">이 화면의 자료와 출처는 모두 가상이에요. 읽기 전용 예시이며 학생 작업에 저장되지 않아요.</p>
    <div className={`rounded-xl border border-line bg-surface p-4 ${tutorial ? "example-spotlight" : ""}`}>
      {tutorial && <p className="mb-3 rounded-xl bg-accent-soft p-3 font-semibold text-accent">💬 {tips[step]}</p>}
      {step === 0 && <><h4 className="font-semibold">질문 초점 · 상황 이야기</h4><p className="mt-2 rounded-xl bg-paper-2 p-3">{e.focus}</p></>}
      {step === 1 && <><h4 className="font-semibold">질문 쏟아내기 · 12개</h4><div className="my-3 rounded-xl border border-line p-3">새 질문을 여기에 써요　 <span className="rounded-xl bg-paper-2 p-2">질문 추가</span></div><ol className="list-decimal space-y-1 pl-6">{e.questions.map(q => <li key={q}>{q}</li>)}</ol></>}
      {step === 2 && <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-xl border border-dashed border-line p-3"><h4 className="font-semibold">닫힌 질문</h4>{e.questions.slice(0,2).map(q => <p className="my-2 rounded-xl bg-paper-2 p-2" key={q}>{q}</p>)}</div><div className="rounded-xl border border-dashed border-line p-3"><h4 className="font-semibold">열린 질문</h4>{e.questions.slice(2).map(q => <p className="my-2 rounded-xl bg-paper-2 p-2" key={q}>{q}</p>)}</div><div className="sm:col-span-2"><strong>닫힌 질문을 열린 질문으로 바꾸기</strong>{e.rewrites.map(q => <p key={q}>{q}</p>)}</div></div>}
      {step === 3 && <><h4 className="font-semibold">열린 질문의 우선순위 1~3위</h4><div className="my-3 grid gap-3 sm:grid-cols-3">{e.picks.map((q,i) => <div className="rounded-xl border border-dashed border-line p-3" key={q}><strong>{i+1}위</strong><p>{q}</p></div>)}</div><p><strong>고른 이유:</strong> {e.reason}</p></>}
      {step === 4 && <><h4 className="font-semibold">계획하기 · 궁금해할 것</h4><div className="mt-2 rounded-xl bg-paper-2 p-3">{e.picks.map(q => <p key={q}>{q}</p>)}</div><span className="mt-3 inline-block rounded-xl bg-primary px-4 py-2 text-on-primary">고른 질문을 내 계획에 추가</span></>}
      {step === 5 && <><h4 className="font-semibold">자료 3개 · 가상 출처</h4>{e.materials.map((m,i) => <p className="my-2 rounded-xl bg-paper-2 p-2" key={m}>자료 {i+1}. {m}</p>)}<h4 className="mt-4 font-semibold">내 질문 ↔ 자료</h4><div className="overflow-x-auto"><table className="w-full text-left"><thead><tr><th>내 질문</th>{e.materials.map((_,i) => <th key={i}>자료 {i+1}</th>)}</tr></thead><tbody>{e.picks.map((q,i) => <tr key={q}><th className="border-t p-2 font-normal">{q}</th>{e.materials.map((_,j) => <td className="border-t p-2" key={j}>{i === j ? "높음" : "—"}</td>)}</tr>)}</tbody></table></div></>}
      {step === 6 && <><h4 className="font-semibold">조직하기 · 가운데</h4><p>이 문단의 근거 묶음: 가상 자료</p><div className="my-3 rounded-xl bg-paper-2 p-3"><p>근거 후보예요. 읽고 쓸지 내가 판단해요.</p><p>가상 출처 · 문장: {e.evidence}</p><span className="text-accent underline">근거로 담기 → 담음</span></div><p><strong>담은 근거:</strong> {e.evidence}</p></>}
      {step === 7 && <><h4 className="font-semibold">글쓰기 · 처음 / 가운데 / 끝</h4>{e.paragraphs.map((p,i) => <p className="my-2 rounded-xl bg-paper-2 p-3" key={p}><strong>{["처음", "가운데", "끝"][i]} </strong>{p}</p>)}<div className="rounded-xl border border-line p-3"><strong>근거 점검</strong><p>가운데 문단에 가상 자료의 근거가 연결되어 있어요. 자료가 내 생각을 충분히 뒷받침하는지 다시 살펴봐요.</p></div></>}
    </div>
  </section>;
}

export function ExampleGuide() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [example, setExample] = useState(0);
  const [step, setStep] = useState(0);
  const [tutorial, setTutorial] = useState(false);
  useEffect(() => { const d = dialog.current; return () => { if (d?.open) d.close(); }; }, []);
  if (!SCAFFOLD_CONFIG.enabled || !SCAFFOLD_CONFIG.exampleGuide) return null;
  const change = (nextExample: number, nextStep: number) => { setExample(nextExample); setStep(nextStep); track("example.step", { example: nextExample + 1, step: nextStep + 1 }); };
  return <><button type="button" onClick={() => { dialog.current?.showModal(); track("example.open", { example: example + 1, step: step + 1 }); }} className="fixed bottom-4 left-4 z-40 rounded-full bg-primary px-3 py-2 text-xs font-bold text-on-primary shadow-lg sm:px-5 sm:py-3 sm:text-sm">📖 예시 보기</button>
    <dialog ref={dialog} aria-labelledby="example-title" aria-modal="true" className="m-auto max-h-[90dvh] w-[min(960px,95vw)] overflow-y-auto rounded-2xl bg-surface p-4 text-ink shadow-2xl backdrop:bg-black/50 sm:p-6">
      <div className="flex items-start justify-between gap-3"><div><h2 id="example-title" className="text-xl font-bold">📖 예시 보기</h2><p className="text-sm text-ink-3">세 가지 가상 주제로 살펴보는 완성된 진행</p></div><button type="button" aria-label="예시 닫기" onClick={() => dialog.current?.close()} className="rounded-xl border border-line px-3 py-2">✕</button></div>
      <label className="my-4 flex items-center gap-2"><input type="checkbox" checked={tutorial} onChange={e => setTutorial(e.target.checked)} /> 따라 해 보기</label>
      <div className="mb-4 flex flex-wrap gap-2" aria-label="예시 선택">{EXAMPLES.map((e,i) => <button type="button" key={e.title} aria-pressed={example === i} onClick={() => change(i, 0)} className={`rounded-full border border-line px-3 py-2 text-sm ${example === i ? "bg-accent-soft font-bold" : ""}`}>{e.title}</button>)}</div>
      <nav aria-label="예시 단계" className="mb-4 flex flex-wrap gap-2">{EXAMPLE_STEPS.map((name,i) => <button type="button" key={name} aria-current={step === i ? "step" : undefined} onClick={() => change(example,i)} className={`rounded-lg border border-line px-2 py-1 text-xs ${step === i ? "bg-accent-soft font-bold" : ""}`}>{i+1}. {name}</button>)}</nav>
      <ExampleStep example={EXAMPLES[example]} step={step} tutorial={tutorial} />
      <div className="mt-5 flex justify-between"><button type="button" disabled={step === 0} onClick={() => change(example,step-1)} className="rounded-xl border border-line px-4 py-2 disabled:opacity-40">이전</button><button type="button" disabled={step === 7} onClick={() => change(example,step+1)} className="rounded-xl bg-primary px-4 py-2 text-on-primary disabled:opacity-40">다음</button></div>
    </dialog></>;
}
