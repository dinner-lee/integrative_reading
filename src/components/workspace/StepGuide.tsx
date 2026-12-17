"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { StepNum } from "../ui";
import { STEP_GUIDE_CONTENT } from "@/lib/step-guide-content";
import { useFloatDrag } from "./useFloatDrag";

/** 단계(탭)마다 접힘을 따로 기억한다: { plan: true, ... }. 처음 가는 단계는 펼친다.
 *  v2: 옛 키(step-guide-closed-by-stage)에 남은 접힘은 버리고 한 번 다 펼친다(12/9).
 *  예시 창은 같은 주소라 저장소를 같이 쓰므로 키를 따로 둔다 → 예시에서 접어도 학생 화면은 그대로. */
const STORAGE_KEY = "step-guide-closed-v2";
const storageKey = () => (location.pathname.startsWith("/workspace/example") ? `${STORAGE_KEY}:example` : STORAGE_KEY);
const WIDTH = 360;
const EASE = "cubic-bezier(.4,0,.2,1)";

/** 「1-4 단계」: 단계 번호는 단계 색 원 배지(원문자 대신), 글자는 둘레 글자와 같은 크기 */
function StepBadge({ step, stage }: { step: string; stage: string }) {
  return <span className="flex shrink-0 items-center gap-1 whitespace-nowrap font-bold text-ink"><StepNum n={step} stage={stage} />단계</span>;
}

/** 다시 찍은 안내 그림(12/11: 3단계 낱말 지도·문장 만들기, 4단계 짝 판). 없는 단계는 `${key}.gif` */
const GUIDE_GIF: Record<string, string> = { analyze: "analyze-20261211", organize: "organize-20261211" };

export function StepGuide() {
  const [closedBy, setClosedBy] = useState<Record<string, boolean>>({});
  const [key, setKey] = useState("focus");
  const [room, setRoom] = useState(false); // 본문 왼쪽 바깥 여백에 말풍선이 들어갈 자리가 있는가
  const [narrow, setNarrow] = useState(false); // 900px 미만: 본문을 밀 수 없어 말풍선이 본문을 덮으니 접힌 단추로 시작
  const [failedImage, setFailedImage] = useState("");
  const content = STEP_GUIDE_CONTENT[key];
  const closed = closedBy[content.stage] ?? narrow;
  const big = useRef<HTMLDialogElement>(null);
  const bubble = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLButtonElement>(null);
  // 창·알약 둘 다 끌어 옮긴다(공용 useFloatDrag). 알약은 자기 자리를 따로 기억하고, 처음에는 창이 있던 왼쪽 위 모서리.
  const [winFAttach, winF] = useFloatDrag("guide");
  const [pillFAttach, pillF] = useFloatDrag("guide-pill");
  const winRef = winFAttach, pillSet = pillFAttach;
  const setBubble = useCallback((n: HTMLElement | null) => { bubble.current = n; winRef(n); }, [winRef]);
  const setPill = useCallback((n: HTMLButtonElement | null) => { pillRef.current = n; pillSet(n); }, [pillSet]);
  const winMoved = winF.moved;
  // 접고 펼 때 말풍선 ↔ 단추가 서로의 자리로 날아가 보이게(FLIP). ghost 가 있으면 접는 중.
  const flight = useRef<{ from: DOMRect; ghost?: HTMLElement } | null>(null);

  useEffect(() => {
    // 저장된 접힘 상태를 외부 저장소에서 복원한다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    try { setClosedBy(JSON.parse(localStorage.getItem(storageKey()) ?? "{}") ?? {}); } catch { /* 저장소 없이도 안내를 사용할 수 있어요. */ }
    let active: HTMLElement | null = null;
    let lastKey = "";
    const measure = () => {
      // 지금 안내 중인 구역의 왼쪽 여백에 말풍선이 들어가면 옆에, 아니면 왼쪽 아래에 띄운다.
      const left = active?.getBoundingClientRect().left ?? 0;
      setRoom(window.innerWidth >= 900 && left >= WIDTH + 24);
      setNarrow(window.innerWidth < 900);
    };
    measure();
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting && entry.target instanceof HTMLElement && entry.target.isConnected);
      if (!visible.length) return;
      const center = window.innerHeight / 2;
      visible.sort((a, b) => Math.abs((a.boundingClientRect.top + a.boundingClientRect.bottom) / 2 - center) - Math.abs((b.boundingClientRect.top + b.boundingClientRect.bottom) / 2 - center));
      const target = visible[0].target as HTMLElement;
      const next = target.dataset.guide;
      if (next && STEP_GUIDE_CONTENT[next]) { active = target; if (next !== lastKey) { lastKey = next; setKey(next); } measure(); }
    }, { rootMargin: "-45% 0px -45% 0px" });
    const observe = () => {
      observer.disconnect();
      const survey = document.querySelector<HTMLElement>('[data-guide="presurvey"], [data-guide="postsurvey"]');
      if (survey) {
        active = survey;
        lastKey = survey.dataset.guide!;
        setKey(lastKey);
        measure();
        return;
      }
      document.querySelectorAll("[data-guide]").forEach((element) => observer.observe(element));
    };
    const changes = new MutationObserver(observe);
    changes.observe(document.querySelector("main") ?? document.body, { childList: true, subtree: true });
    observe();
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); changes.disconnect(); window.removeEventListener("resize", measure); };
  }, []);

  // 말풍선이 펼쳐져 있으면 본문(main)을 오른쪽으로 밀어 말풍선 자리(왼쪽 WIDTH+24px)를 비운다 → 본문과 겹치지 않음
  useLayoutEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const base = (window.innerWidth - Math.min(window.innerWidth, 1400)) / 2; // main(max-w 1400, 가운데)의 왼쪽 끝
      root.style.setProperty("--guide-inset", !closed && !winMoved && window.innerWidth >= 900 ? `${Math.max(0, WIDTH + 24 - base)}px` : "0px");
    };
    apply();
    // 본문이 밀리고 난 뒤(패딩 전환 0.2초) 왼쪽 여백에 창이 들어갈 자리가 있는지 다시 잰다 — 끌어 옮긴 창을 처음 자리로 되돌릴 때 필요
    const again = setTimeout(() => window.dispatchEvent(new Event("resize")), 260);
    window.addEventListener("resize", apply);
    return () => { clearTimeout(again); window.removeEventListener("resize", apply); root.style.removeProperty("--guide-inset"); };
  }, [closed, winMoved]);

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
  }, [closed]);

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
    const next = { ...closedBy, [content.stage]: value };
    setClosedBy(next);
    try { localStorage.setItem(storageKey(), JSON.stringify(next)); } catch { /* 저장소가 막혀도 현재 화면에서는 동작해요. */ }
  };
  // 좁은 화면이라 저절로 접힌 채 시작한 단계는 단추를 한 번 통통 튀게 해 안내가 있다는 걸 알린다(단계마다 한 번).
  const autoClosed = closed && closedBy[content.stage] === undefined;
  const bounced = useRef(new Set<string>());
  useEffect(() => {
    if (!autoClosed || bounced.current.has(content.stage) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    bounced.current.add(content.stage);
    pillRef.current?.animate([{ transform: "translateY(0)" }, { transform: "translateY(-10px)" }, { transform: "translateY(0)" }, { transform: "translateY(-5px)" }, { transform: "translateY(0)" }], { duration: 700, delay: 300, easing: "ease-out" });
  }, [autoClosed, content.stage]);
  const src = `/guide/${GUIDE_GIF[key] ?? key}.gif`;
  // 12/17: 화면이 크게 바뀐 단계(자료 분석 「2) 자료」 뺌·조직하기·표현하기 재구성)는 옛 그림이 틀린 화면을 보여 줘서, 새로 녹화할 때까지 숨긴다
  const STALE_GIF = new Set(["analyze", "organize", "write"]);
  const hasImage = key !== "presurvey" && key !== "postsurvey" && !STALE_GIF.has(key) && failedImage !== key;
  // 「예시 보기」 단추(왼쪽 아래 bottom-4) 위로 띄워 겹치지 않게 한다. 휴대폰 폭에서는 아래쪽 띠 안, 「예시 보기」 오른쪽에 둔다.
  const pill = `fixed bottom-[4.5rem] left-4 max-sm:bottom-3 max-sm:left-[6.5rem] z-30 touch-none whitespace-nowrap rounded-full border border-line bg-surface px-3 py-2 text-xs font-semibold shadow-lg ${pillF.dragging ? "cursor-grabbing" : "cursor-pointer"}`;
  if (closed) return <button ref={setPill} {...pillF.handle} onKeyDown={pillF.onKeyDown} title="끌어서 옮겨요 · 오른쪽 클릭: 처음 자리로" type="button" aria-label="단계 안내 다시 보기"
    onClick={() => expand(() => toggle(false))} className={`${pill} flex items-center gap-1.5`} style={{ ...(winF.pos ? { left: winF.pos.x, top: winF.pos.y, bottom: "auto" } : {}), ...pillF.style }}>
    <StepBadge step={content.step} stage={content.stage} />안내<span className="max-sm:hidden">다시 보기</span>
  </button>;
  return <aside ref={setBubble} onKeyDown={winF.onKeyDown} aria-label="단계 안내" className={`fixed z-30 rounded-xl border border-line bg-surface p-3 text-sm shadow-lg ${room ? "left-2 top-1/2 -translate-y-1/2" : "bottom-[4.5rem] left-2 right-2 min-[900px]:right-auto"}`} style={{ width: room || winMoved ? WIDTH : undefined, maxWidth: room ? undefined : winMoved ? "calc(100vw - 16px)" : WIDTH, transformOrigin: "top left", ...winF.style }}>
    <div {...winF.handle} onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest("button")) winF.reset(); }} title="끌어서 옮겨요 · 두 번 누르기: 처음 자리로" className={`flex touch-none select-none items-start justify-between gap-2 max-sm:cursor-auto ${winF.dragging ? "cursor-grabbing" : "cursor-grab"}`}><span className="flex items-center gap-2"><StepBadge step={content.step} stage={content.stage} /><strong>{content.title}</strong></span><span className="flex shrink-0 gap-2"><button type="button" onClick={() => collapse(() => toggle(true))} className="underline cursor-pointer">접기</button><button type="button" aria-label="단계 안내 닫기" onClick={() => collapse(() => toggle(true))} className="cursor-pointer">✕</button></span></div>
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
