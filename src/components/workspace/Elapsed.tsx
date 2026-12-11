"use client";

import { useEffect, useState } from "react";

/**
 * 단계를 셀 수 없는 기다림(요청 한 번)에 붙이는 시간 안내: 1초가 지나면 「n초째 · 보통 m초 걸려요」.
 * typical 은 개발 서버 기록으로 잰 값이다.
 */
export function Elapsed({ typical, note, max = "30초" }: { typical: string; note?: string; max?: string }) {
  // 12/11 사장님 「이미 평균 넘어갔는데 최대 30초라고 할까」 — 보통 걸리는 시간(typical 의 마지막 숫자)을 넘기면 「최대 …」로 바꿔 보인다
  const over = Number((typical.match(/\d+(?=\D*$)/) || ["0"])[0]);
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const t = window.setInterval(() => setSec(Math.floor((Date.now() - t0) / 1000)), 500);
    return () => window.clearInterval(t);
  }, []);
  if (sec < 1) return null;
  return (
    <span className="tabular-nums text-ink-3" data-testid="elapsed">
      · {sec}초째 · {over && sec > over ? `최대 ${max}` : `보통 ${typical}`} 걸려요{sec > 8 && note ? ` (${note})` : ""}
    </span>
  );
}
