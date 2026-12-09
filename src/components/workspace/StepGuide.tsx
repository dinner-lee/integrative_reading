"use client";

import { useEffect, useState } from "react";
import { STEP_GUIDE_CONTENT } from "@/lib/step-guide-content";

const storageKey = "step-guide-closed";

export function StepGuide() {
  const [closed, setClosed] = useState(false);
  const [key, setKey] = useState("focus");
  const [failedImage, setFailedImage] = useState("");

  useEffect(() => {
    // 저장된 접힘 상태를 외부 저장소에서 복원한다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    try { if (localStorage.getItem(storageKey) === "1") setClosed(true); } catch { /* 저장소 없이도 안내를 사용할 수 있어요. */ }
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting && entry.target instanceof HTMLElement);
      if (!visible.length) return;
      const center = window.innerHeight / 2;
      visible.sort((a, b) => Math.abs((a.boundingClientRect.top + a.boundingClientRect.bottom) / 2 - center) - Math.abs((b.boundingClientRect.top + b.boundingClientRect.bottom) / 2 - center));
      const next = (visible[0].target as HTMLElement).dataset.guide;
      if (next && STEP_GUIDE_CONTENT[next]) setKey(next);
    }, { rootMargin: "-45% 0px -45% 0px" });
    const observe = () => {
      observer.disconnect();
      document.querySelectorAll("[data-guide]").forEach((element) => observer.observe(element));
    };
    const changes = new MutationObserver(observe);
    changes.observe(document.querySelector("main") ?? document.body, { childList: true, subtree: true });
    observe();
    return () => { observer.disconnect(); changes.disconnect(); };
  }, []);

  const toggle = (value: boolean) => {
    setClosed(value);
    try { localStorage.setItem(storageKey, value ? "1" : "0"); } catch { /* 저장소가 막혀도 현재 화면에서는 동작해요. */ }
  };
  const content = STEP_GUIDE_CONTENT[key];
  return <aside aria-label="단계 안내" className="fixed bottom-2 left-2 right-2 z-30 rounded-xl border border-line bg-surface p-3 text-sm shadow-lg min-[900px]:bottom-auto min-[900px]:right-auto min-[900px]:top-1/2 min-[900px]:w-56 min-[900px]:-translate-y-1/2">
    {closed ? <button type="button" onClick={() => toggle(false)} className="font-semibold underline">안내 다시 보기</button> : <>
      <div className="flex items-start justify-between gap-2"><strong>{content.title}</strong><button type="button" onClick={() => toggle(true)} className="shrink-0 underline">접기</button></div>
      <p className="mt-1">{content.how}</p>
      {/* GIF는 준비된 파일을 원본 그대로 재생한다. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {failedImage !== key && <img key={key} src={`/guide/${key}.gif`} alt="" onError={() => setFailedImage(key)} className="mt-2 max-h-28 w-full rounded object-contain" />}
    </>}
  </aside>;
}
