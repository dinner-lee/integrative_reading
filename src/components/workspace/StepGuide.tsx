"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { STAGE_COLORS } from "@/lib/colors";
import { STEP_GUIDE_CONTENT } from "@/lib/step-guide-content";

const storageKey = "step-guide-closed";
const WIDTH = 360;
const EASE = "cubic-bezier(.4,0,.2,1)";

/** 「①-4 단계」처럼 단계 번호만 따로 떼어 둥근 배지로 보인다. */
function StepBadge({ step, stage }: { step: string; stage: string }) {
  const color = STAGE_COLORS[stage] ?? STAGE_COLORS.plan;
  return <span className="shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold text-ink" style={{ borderColor: color, background: `${color}33` }}>{step} 단계</span>;
}

export function StepGuide() {
  const [closed, setClosed] = useState(false);
  const [key, setKey] = useState("focus");
  const [room, setRoom] = useState(false); // 본문 왼쪽 바깥 여백에 말풍선이 들어갈 자리가 있는가
  const [peek, setPeek] = useState(false); // 자리가 없을 때 학생이 눌러서 잠깐 펼친 상태
  const [failedImage, setFailedImage] = useState("");
  const big = useRef<HTMLDialogElement>(null);
  const bubble = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLButtonElement>(null);
  // 접고 펼 때 말풍선 ↔ 단추가 서로의 자리로 날아가 보이게(FLIP). ghost 가 있으면 접는 중.
  const flight = useRef<{ from: DOMRect; ghost?: HTMLElement } | null>(null);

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

  useLayoutEffect(() => {
    const f = flight.current;
    if (!f) return;
    flight.current = null;
    const target = (f.ghost ? pillRef : bubble).current;
    if (!target) { f.ghost?.remove(); return; }
    const to = target.getBoundingClientRect();
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (f.ghost) {
      const ghost = f.ghost;
      const fly = ghost.animate(still ? [{ opacity: 1 }, { opacity: 0 }] : [
        { transform: "none", opacity: 1 },
        { transform: `translate(${to.left - f.from.left}px, ${to.top - f.from.top}px) scale(${to.width / f.from.width}, ${to.height / f.from.height})`, opacity: 0.25 },
      ], { duration: still ? 200 : 400, easing: EASE, fill: "forwards" });
      if (!still) target.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 400 });
      fly.onfinish = () => {
        ghost.remove();
        if (!still) target.animate([{ transform: "scale(1)" }, { transform: "scale(1.18)" }, { transform: "scale(0.96)" }, { transform: "scale(1)" }], { duration: 300, easing: "ease-out" });
      };
    } else {
      target.animate(still ? [{ opacity: 0 }, { opacity: 1 }] : [
        { transform: `translate(${f.from.left - to.left}px, ${f.from.top - to.top}px) scale(${f.from.width / to.width}, ${f.from.height / to.height})`, opacity: 0.25 },
        { transform: "none", opacity: 1 },
      ], { duration: still ? 200 : 400, easing: EASE });
    }
  }, [closed, peek]);

  // 접기: 말풍선 사본을 제자리에 남겨 두고 상태를 바꾼 뒤, 사본을 단추 자리로 날린다.
  const collapse = (apply: () => void) => {
    const el = bubble.current;
    if (el) {
      const from = el.getBoundingClientRect();
      const ghost = el.cloneNode(true) as HTMLElement;
      Object.assign(ghost.style, { position: "fixed", left: `${from.left}px`, top: `${from.top}px`, right: "auto", bottom: "auto", width: `${from.width}px`, height: `${from.height}px`, maxWidth: "none", margin: "0", translate: "none", transformOrigin: "top left", pointerEvents: "none", overflow: "hidden" });
      ghost.removeAttribute("aria-label");
      ghost.setAttribute("aria-hidden", "true");
      document.body.append(ghost);
      flight.current = { from, ghost };
    }
    apply();
  };
  const expand = (apply: () => void) => {
    if (pillRef.current) flight.current = { from: pillRef.current.getBoundingClientRect() };
    apply();
  };

  const toggle = (value: boolean) => {
    setClosed(value); setPeek(false);
    try { localStorage.setItem(storageKey, value ? "1" : "0"); } catch { /* 저장소가 막혀도 현재 화면에서는 동작해요. */ }
  };
  const content = STEP_GUIDE_CONTENT[key];
  const src = `/guide/${key}.gif`;
  const hasImage = failedImage !== key;
  // 「예시 보기」 단추(왼쪽 아래 bottom-4) 위로 띄워 겹치지 않게 한다.
  const pill = "fixed bottom-[4.5rem] left-4 z-30 rounded-full border border-line bg-surface px-3 py-2 text-xs font-semibold shadow-lg cursor-pointer";
  if (closed || (!room && !peek)) return <button ref={pillRef} type="button"
    aria-label={closed ? "단계 안내 다시 보기" : `단계 안내 펼치기: ${content.step} 단계 ${content.title}`}
    onClick={() => expand(() => (closed ? toggle(false) : setPeek(true)))} className={`${pill} flex items-center gap-1.5`}>
    {closed ? <><StepBadge step={content.step} stage={content.stage} />안내 다시 보기</> : <>💡 <StepBadge step={content.step} stage={content.stage} />{content.title} ▸</>}
  </button>;
  return <aside ref={bubble} aria-label="단계 안내" className={`fixed z-30 rounded-xl border border-line bg-surface p-3 text-sm shadow-lg ${room ? "left-2 top-1/2 -translate-y-1/2" : "bottom-[4.5rem] left-2 right-2 min-[900px]:right-auto"}`} style={{ width: room ? WIDTH : undefined, maxWidth: room ? undefined : WIDTH + 40, transformOrigin: "top left" }}>
    <div className="flex items-start justify-between gap-2"><span className="flex items-center gap-2"><StepBadge step={content.step} stage={content.stage} /><strong>{content.title}</strong></span><span className="flex shrink-0 gap-2">{!room && <button type="button" onClick={() => collapse(() => setPeek(false))} className="underline cursor-pointer">접기</button>}<button type="button" aria-label="단계 안내 닫기" onClick={() => collapse(() => toggle(true))} className="cursor-pointer">✕</button></span></div>
    <p className="mt-1">{content.how}</p>
    {/* GIF는 준비된 파일을 원본 그대로 재생한다. */}
    {hasImage && <button type="button" aria-label="움직이는 그림 크게 보기" onClick={() => big.current?.showModal()} className="mt-2 block w-full cursor-zoom-in overflow-hidden rounded-md border border-line p-0">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={key} src={src} alt="" onError={() => setFailedImage(key)} className="block w-full" />
    </button>}
    {hasImage && <dialog ref={big} aria-label={`${content.step} 단계 ${content.title} 크게 보기`} onClick={() => big.current?.close()} className="m-auto w-[min(960px,95vw)] max-w-none rounded-xl p-2 backdrop:bg-black/60">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={`${content.title} 하는 모습`} className="block w-full rounded-md" />
      <p className="mt-1 text-center text-xs">누르거나 Esc 를 눌러 닫아요</p>
    </dialog>}
  </aside>;
}
