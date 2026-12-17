import "server-only";
import { z } from "zod";
import { db } from "./db";
import { normalizeFeatures } from "./stages";

/**
 * 텍스트 마이닝 설정(모둠별). 분석 서버 /phrase-map 의 settings 와 같은 모양.
 * ponytail: DB 스키마를 바꾸지 않으려고 모둠 성찰 답(GroupReflection.answers)의 "mining2" 칸에 JSON 글로 넣는다.
 * 설정이 더 늘면 Group 에 전용 Json 열을 만들 것(그때 prisma db push 필요).
 */
export const MiningSettings = z.object({
  method: z.enum(["tfidf", "lda", "deep"]),
  ratio: z.number().gt(0).max(1),
  min: z.number().int().min(1).max(50),
  a: z.number().min(0).max(5),
  b: z.number().min(0).max(5),
  exclude: z.array(z.string().trim().min(1).max(40)).max(300),
  show: z.array(z.string().trim().min(1).max(40)).max(100).default([]), // 강제 보이기: 순위 밖이어도 지도에(분석 서버 phrases.py)
  hide: z.array(z.string().trim().min(1).max(40)).max(300).default([]), // 숨기기: 분석엔 남기고 지도에만 안 보임(숨기기가 보이기를 이긴다)
  merge: z.boolean().default(true), // 같은 뜻·같은 핵심 낱말 묶음 접기 (앞서 저장한 설정에는 없으므로 기본 켬)
  noise: z.boolean().default(true), // 기사 틀 말·뜻 넓은 서술어 빼기
  top: z.number().int().min(10).max(60).default(30), // 지도에 올릴 낱말 수
  phraseShare: z.number().min(0).max(1).default(0.5), // 지도 자리 중 구(2묶음 이상)가 먼저 차지하는 몫
  phraseBoost: z.number().min(1).max(2).default(1.3), // 구의 횟수 가산(2묶음 기준)
  topics: z.number().int().min(0).max(8).default(0), // LDA 주제 수(0 = 자동)
  seed: z.number().int().default(42), // LDA 난수 씨앗
  ldaAlpha: z.number().min(0.01).max(5).default(1), // LDA 한 글에 주제가 섞이는 정도(α)
  ldaEta: z.number().min(0.01).max(5).default(1), // LDA 주제마다 낱말이 몰리는 정도(β)
  ldaMinDf: z.number().int().min(1).max(10).default(1), // LDA 최소 출현(글 묶음 수)
  ldaLambda: z.number().min(0).max(1).default(1), // LDA 낱말 개성: 1 = 주제 쏠림만, 0 = 주제 다른 글과 비교한 개성만
  byQuestion: z.boolean().default(true), // 딥러닝: 내 질문과 뜻이 가까운 말 우선
  longPhrase: z.number().min(0).max(1).default(0.3), // 긴 구(3묶음 넘는 말) 보이기
});
export type MiningSettings = z.infer<typeof MiningSettings>;
export const DEFAULT_MINING: MiningSettings = { method: "tfidf", ratio: 1 / 30, min: 2, a: 0.6, b: 0.4, exclude: [], show: [], hide: [], merge: true, noise: true, top: 30, phraseShare: 0.5, phraseBoost: 1.3, topics: 0, seed: 42, ldaAlpha: 1, ldaEta: 1, ldaMinDf: 1, ldaLambda: 1, byQuestion: true, longPhrase: 0.3 };
export const MINING_KEY = "mining2";
/** 딥러닝(뜻 임베딩) 방식은 선생님이 반 설정 「텍스트 마이닝 딥러닝」을 켠 반만. 꺼진 반에 저장된 deep 은 TF-IDF 로 돌린다(저장값은 그대로 둔다) */
export const deepOk = (classroom: { features: unknown }) => normalizeFeatures(classroom.features).deepMining;
export const allowMethod = (s: MiningSettings, deep: boolean): MiningSettings => (s.method === "deep" && !deep ? { ...s, method: "tfidf" } : s);

type Saved = { settings: MiningSettings; prev: MiningSettings | null };

function read(answers: unknown): Saved {
  try {
    const raw = JSON.parse(((answers as Record<string, string> | null) ?? {})[MINING_KEY] ?? "null");
    const settings = MiningSettings.safeParse(raw?.settings);
    const prev = MiningSettings.safeParse(raw?.prev);
    if (settings.success) return { settings: settings.data, prev: prev.success ? prev.data : null };
  } catch {}
  return { settings: DEFAULT_MINING, prev: null };
}

export async function loadMining(groupId: string): Promise<Saved> {
  const r = await db.groupReflection.findUnique({ where: { groupId }, select: { answers: true } });
  return read(r?.answers);
}

/** next 가 없으면 직전 설정으로 되돌린다(지금 것과 맞바꿈). 다른 성찰 답은 건드리지 않고 이 칸만 합친다. */
export async function saveMining(groupId: string, next: MiningSettings | null): Promise<Saved> {
  return db.$transaction(async (tx) => {
    const cur = await tx.groupReflection.findUnique({ where: { groupId } });
    const now = read(cur?.answers);
    const saved: Saved = next ? { settings: next, prev: now.settings } : { settings: now.prev ?? now.settings, prev: now.prev ? now.settings : null };
    const answers = { ...((cur?.answers as Record<string, string>) ?? {}), [MINING_KEY]: JSON.stringify(saved) };
    await tx.groupReflection.upsert({ where: { groupId }, create: { groupId, answers }, update: { answers } });
    return saved;
  });
}
