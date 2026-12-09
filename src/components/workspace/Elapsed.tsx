"use client";

import { useEffect, useState } from "react";

/**
 * 단계를 셀 수 없는 기다림(요청 한 번)에 붙이는 시간 안내: 1초가 지나면 「n초째 · 보통 m초 걸려요」.
 * typical 은 개발 서버 기록으로 잰 값이다.
 */
export function Elapsed({ typical, note }: { typical: string; note?: string }) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const t = window.setInterval(() => setSec(Math.floor((Date.now() - t0) / 1000)), 500);
    return () => window.clearInterval(t);
  }, []);
  if (sec < 1) return null;
  return (
    <span className="tabular-nums text-ink-3" data-testid="elapsed">
      · {sec}초째 · 보통 {typical} 걸려요{sec > 8 && note ? ` (${note})` : ""}
    </span>
  );
}
