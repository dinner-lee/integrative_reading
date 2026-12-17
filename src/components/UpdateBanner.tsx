"use client";

import { useEffect, useState } from "react";

/**
 * 새 배포가 나오면 열어 둔 화면 위쪽에 빨간 알림(12/17 사장님 「업데이트 사항 있으면 위에 빨간 토스트 새로고침 눌러 달라고」).
 * 60초마다(그리고 창으로 돌아올 때) /api/version 을 보고 이 화면을 만든 빌드와 다르면 띄운다. 쓰던 글은 칠 때마다 저장되므로 새로고침해도 남는다.
 */
const MINE = process.env.NEXT_PUBLIC_BUILD_ID ?? "";
export function UpdateBanner() {
  const [stale, setStale] = useState(false);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!MINE || MINE.startsWith("local-")) return;
    let alive = true;
    const check = () => fetch("/api/version", { cache: "no-store" }).then((r) => r.json()).then((j: { build?: string }) => { if (alive && j.build && j.build !== MINE) setStale(true); }).catch(() => { /* 연결이 끊겨도 다음에 다시 */ });
    const t = window.setInterval(check, 60_000);
    const vis = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", vis);
    return () => { alive = false; window.clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, []);
  if (!stale || hidden) return null;
  return (
    <div role="alert" data-testid="update-banner" className="fixed inset-x-0 top-3 z-[3000] mx-auto flex w-[min(640px,calc(100%-24px))] items-center gap-3 rounded-2xl bg-[#d32f2f] px-4 py-3 text-white shadow-2xl">
      <span className="text-[20px]" aria-hidden>🔄</span>
      <p className="min-w-0 flex-1 text-[14.5px] font-semibold leading-snug">새 버전이 있어요 — 새로고침을 눌러 주세요<span className="block text-[12.5px] font-normal opacity-90">쓰던 글은 자동으로 저장돼 있어요.</span></p>
      <button type="button" onClick={() => window.location.reload()} className="shrink-0 cursor-pointer rounded-full bg-white px-4 py-1.5 text-[14px] font-bold text-[#d32f2f] hover:bg-[#ffecec]">새로고침</button>
      <button type="button" onClick={() => setHidden(true)} aria-label="닫기" title="닫기" className="shrink-0 cursor-pointer rounded-full px-1.5 text-[18px] leading-none opacity-80 hover:opacity-100">✕</button>
    </div>
  );
}
