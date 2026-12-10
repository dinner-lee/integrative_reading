"use client";

import { useCallback, useEffect, useState } from "react";

/** 지운 것을 몇 초(기본 5초) 들고 있다가 버린다. 그 사이 그 자리에 「↩ 되돌리기 n초」를 보여 준다. left = 남은 초 */
export function useGone<T>(seconds = 5) {
  const [gone, setGone] = useState<(T & { left: number })[]>([]);
  const ticking = gone.length > 0;
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setGone((g) => g.map((x) => ({ ...x, left: x.left - 1 })).filter((x) => x.left > 0)), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  const push = useCallback((item: T) => setGone((g) => [...g, { ...item, left: seconds }]), [seconds]);
  const drop = useCallback((item: T) => setGone((g) => g.filter((x) => x !== item)), []);
  return { gone, push, drop };
}

/** 「↩ 되돌리기 n초」 단추 모양(질문 지우기·근거 빼기와 같은 모양) */
export const UNDO_BTN = "shrink-0 cursor-pointer whitespace-nowrap rounded-full border border-accent bg-surface px-2.5 py-0.5 text-xs font-semibold text-ink";
