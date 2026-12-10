import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handle, requireGroupedStudent } from "@/lib/auth";
import { DEFAULT_MINING, MiningSettings, loadMining, saveMining } from "@/lib/mining-settings";

/** 텍스트 마이닝 설정(모둠별): 읽기 / 적용 / 직전 설정으로 되돌리기 */
export const GET = handle(async () => {
  const st = await requireGroupedStudent();
  return NextResponse.json({ ...(await loadMining(st.groupId)), defaults: DEFAULT_MINING });
});

const Body = z.union([z.object({ settings: MiningSettings }), z.object({ revert: z.literal(true) })]);

export const PUT = handle(async (req: Request) => {
  const st = await requireGroupedStudent();
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) throw new ApiError(400, "설정 값을 확인해 주세요.");
  const saved = await saveMining(st.groupId, "settings" in parsed.data ? parsed.data.settings : null);
  return NextResponse.json({ ...saved, defaults: DEFAULT_MINING });
});
