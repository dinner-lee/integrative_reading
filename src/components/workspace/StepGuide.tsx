"use client";

import { useEffect, useRef, useState } from "react";
import { STEP_GUIDE_CONTENT } from "@/lib/step-guide-content";

const storageKey = "step-guide-closed";
const WIDTH = 360;

export function StepGuide() {
  const [closed, setClosed] = useState(false);
  const [key, setKey] = useState("focus");
  const [room, setRoom] = useState(false); // 본문 왼쪽 바깥 여백에 말풍선이 들어갈 자리가 있는가
  const [peek, setPeek] = useState(false); // 자리가 없을 때 학생이 눌러서 잠깐 펼친 상태
  const [failedImage, setFailedImage] = useState("");
  const big = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    // 저장된 접힘 상태를 외부 저장소에서 복원한다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    try { if (localStorage.getItem(storageKey) === "1") setClosed(true); } catch { /* 저장소 없이도 안내를 사용할 수 있어요. */ }
    let active: HTMLElement | null = null;
    let lastKey = "";
    const measure = () => {
      // 지금 안내 중인 구역의 왼쪽 끝보다 말풍선이 넓으면 본문을 가리므로 접어 둔다.
      const left = active?.getBoundingClientRect().left ?? 0;
      setRoom(window.innerWidth >= 900 && left >= WIDTH + 24);
    };
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting && entry.target instanceof HTMLElement);
      if (!visible.length) return;
      const center = window.innerHeight / 2;
      visible.sort((a, b) => Math.abs((a.boundingClientRect.top + a.boundingClientRect.bottom) / 2 - center) - Math.abs((b.boundingClientRect.top + b.boundingClientRect.bottom) / 2 - center));
      const target = visible[0].target as HTMLElement;
      const next = target.dataset.guide;
      if (next && STEP_GUIDE_CONTENT[next]) { active = target; if (next !== lastKey) { lastKey = next; setKey(next); setPeek(false); } measure(); }
    }, { rootMargin: "-45% 0px -45% 0px" });
    const observe = () => {
      observer.disconnect();
      document.querySelectorAll("[data-guide]").forEach((element) => observer.observe(element));
    };
    const changes = new MutationObserver(observe);
    changes.observe(document.querySelector("main") ?? document.body, { childList: true, subtree: true });
    observe();
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); changes.disconnect(); window.removeEventListener("resize", measure); };
  }, []);

  const toggle = (value: boolean) => {
    setClosed(value); setPeek(false);
    try { localStorage.setItem(storageKey, value ? "1" : "0"); } catch { /* 저장소가 막혀도 현재 화면에서는 동작해요. */ }
  };
  const content = STEP_GUIDE_CONTENT[key];
  const src = `/guide/${key}.gif`;
  const hasImage = failedImage !== key;
  // 「예시 보기」 단추(왼쪽 아래 bottom-4) 위로 띄워 겹치지 않게 한다.
  const pill = "fixed bottom-[4.5rem] left-4 z-30 rounded-full border border-line bg-surface px-3 py-2 text-xs font-semibold shadow-lg cursor-pointer";
  if (closed) return <button type="button" aria-label="단계 안내 다시 보기" onClick={() => toggle(false)} className={pill}>안내 다시 보기</button>;
  if (!room && !peek) return <button type="button" aria-label={`단계 안내 펼치기: ${content.title}`} onClick={() => setPeek(true)} className={pill}>💡 {content.title} ▸</button>;
  return <aside aria-label="단계 안내" className={`fixed z-30 rounded-xl border border-line bg-surface p-3 text-sm shadow-lg ${room ? "left-2 top-1/2 -translate-y-1/2" : "bottom-[4.5rem] left-2 right-2 min-[900px]:right-auto"}`} style={{ width: room ? WIDTH : undefined, maxWidth: room ? undefined : WIDTH + 40 }}>
    <div className="flex items-start justify-between gap-2"><strong>{content.title}</strong><span className="flex shrink-0 gap-2">{!room && <button type="button" onClick={() => setPeek(false)} className="underline cursor-pointer">접기</button>}<button type="button" aria-label="단계 안내 닫기" onClick={() => toggle(true)} className="cursor-pointer">✕</button></span></div>
    <p className="mt-1">{content.how}</p>
    {/* GIF는 준비된 파일을 원본 그대로 재생한다. */}
    {hasImage && <button type="button" aria-label="움직이는 그림 크게 보기" onClick={() => big.current?.showModal()} className="mt-2 block w-full cursor-zoom-in overflow-hidden rounded-md border border-line p-0">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={key} src={src} alt="" onError={() => setFailedImage(key)} className="block w-full" />
    </button>}
    {hasImage && <dialog ref={big} aria-label={`${content.title} 크게 보기`} onClick={() => big.current?.close()} className="m-auto w-[min(960px,95vw)] max-w-none rounded-xl p-2 backdrop:bg-black/60">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={`${content.title} 하는 모습`} className="block w-full rounded-md" />
      <p className="mt-1 text-center text-xs">누르거나 Esc 를 눌러 닫아요</p>
    </dialog>}
  </aside>;
}
