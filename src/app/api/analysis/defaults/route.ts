import { NextResponse } from "next/server";
import { handle, requireStudent } from "@/lib/auth";
import { analysisGet } from "@/lib/analysis";
import { FALLBACK_METHODS, FALLBACK_STOPWORDS } from "@/lib/analysis-fallback";

// 불용어 기본값·방법 목록은 거의 바뀌지 않으므로 서버 메모리에 잠시 둔다 (분석 서버 왕복 1초 남짓을 없앤다)
let cached: { at: number; data: { stopwords: string[]; methods: string[] } } | null = null;
const TTL = 10 * 60 * 1000;

/** 분석 서버에서 기본값을 받는다. 닿지 않으면 내장 기본값과 offline 표시를 돌려준다(캐시하지 않음). */
async function serverDefaults(): Promise<{ stopwords: string[]; methods: string[]; offline?: boolean }> {
  if (cached && Date.now() - cached.at < TTL) return cached.data;
  try {
    const d = await analysisGet("/defaults");
    cached = { at: Date.now(), data: { stopwords: d.stopwords as string[], methods: d.methods as string[] } };
    return cached.data;
  } catch (e) {
    console.error("analysis server unreachable:", (e as Error).message);
    return { stopwords: FALLBACK_STOPWORDS, methods: FALLBACK_METHODS, offline: true };
  }
}

export const GET = handle(async () => {
  const [st, d] = await Promise.all([requireStudent(), serverDefaults()]);
  return NextResponse.json({
    stopwords: d.stopwords,
    methods: d.methods.filter((m) => st.classroom.enabledMethods.includes(m)),
    offline: d.offline ?? false,
  });
});
