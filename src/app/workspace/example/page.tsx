import type { Metadata } from "next";
import { ExampleWorkspace } from "@/components/workspace/ExampleGuide";
import { isStageKey } from "@/lib/stages";

export const metadata: Metadata = { title: "예시 보기", robots: { index: false, follow: false } };

/** 「📖 예시 보기」 새 창. 가상 예시만 보여 주므로 로그인 없이 열린다. */
export default async function ExamplePage({ searchParams }: { searchParams: Promise<{ stage?: string }> }) {
  const { stage } = await searchParams;
  return <ExampleWorkspace initialStage={isStageKey(stage) ? stage : "plan"} />;
}
