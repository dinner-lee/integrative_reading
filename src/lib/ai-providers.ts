/**
 * AI 공급자 사슬: 외부(zen·openrouter·gemini·legacy, .env 에 키가 있는 것만) → 로컬 ollama → (없으면 null → 부르는 쪽이 규칙 기반).
 * 순서·끄기는 AI_PROVIDER_ORDER 한 줄로 바꾼다(코드 수정 없음). 예:
 *   AI_PROVIDER_ORDER=ollama            외부가 멈췄을 때 로컬만
 *   AI_PROVIDER_ORDER=gemini,ollama     gemini 먼저, 안 되면 로컬
 *   AI_PROVIDER_ORDER=off               AI 끄기(규칙 기반만)
 * 한 곳이 429·5xx·시간 초과·연결 실패면 다음으로 넘기고, 그 공급자는 AI_PROVIDER_COOLDOWN_SEC(기본 180초) 동안 건너뛴다.
 * 학생 이름·학번은 여기까지 오기 전에 각 route 에서 지운다(redactCoachText).
 */
export type AiMessage = { role: "system" | "user"; content: string };
export type AiProviderName = "upstage" | "zen" | "openrouter" | "gemini" | "legacy" | "ollama";
export const AI_PROVIDERS: AiProviderName[] = ["upstage", "zen", "openrouter", "gemini", "legacy", "ollama"];

type Provider = { name: AiProviderName; base?: string; key?: string; model?: string };

export function aiProviders(env: Record<string, string | undefined> = process.env): Provider[] {
  const all: Record<AiProviderName, Provider> = {
    // 12/16 Upstage Solar(OpenAI 호환). 키는 UPSTAGE_API_KEY 하나. 모델은 UPSTAGE_MODEL 로 바꾼다(solar-pro-4 · solar-mini-4-5 …)
    upstage: { name: "upstage", base: env.UPSTAGE_BASE || "https://api.upstage.ai/v1", key: env.UPSTAGE_API_KEY, model: env.UPSTAGE_MODEL || "solar-mini-4-5" },
    zen: { name: "zen", base: env.COACH_ZEN_BASE || "https://opencode.ai/zen/v1", key: env.COACH_ZEN_KEY, model: env.COACH_ZEN_MODEL || "big-pickle" },
    openrouter: { name: "openrouter", base: "https://openrouter.ai/api/v1", key: env.COACH_OPENROUTER_KEY, model: env.COACH_OPENROUTER_MODEL || "meta-llama/llama-3.3-70b-instruct:free" },
    gemini: { name: "gemini", base: "https://generativelanguage.googleapis.com/v1beta/openai", key: env.COACH_GEMINI_KEY, model: env.COACH_GEMINI_MODEL || "gemini-2.5-flash" },
    legacy: { name: "legacy", base: env.COACH_API_BASE, key: env.COACH_API_KEY, model: env.COACH_API_MODEL },
    ollama: { name: "ollama", base: env.SENTENCE_AI_BASE || "http://127.0.0.1:11434", key: "local", model: env.SENTENCE_AI_MODEL || "gemma3:1b" },
  };
  const raw = (env.AI_PROVIDER_ORDER ?? "").trim().toLowerCase();
  if (/^(off|none|0)$/.test(raw)) return [];
  const order = raw ? raw.split(",").map((s) => s.trim()).filter((s): s is AiProviderName => (AI_PROVIDERS as string[]).includes(s)) : AI_PROVIDERS;
  return [...new Set(order)].map((n) => all[n]);
}

const openUntil = new Map<string, number>(); // 서킷 브레이커: 공급자 → 다시 써 볼 시각

export type AiChainOptions = {
  task: string; // 활동 로그용 이름(word-sentences 등)
  only?: AiProviderName[]; // 이 일에 쓸 공급자(코치는 작은 로컬 모델을 안 씀)
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number; // 외부 공급자 한 곳당
  localTimeoutMs?: number; // ollama(작은 맥에서 느리다)
  localModel?: string; // 이 일만 다른 ollama 모델로(예: 뉴스 비슷한 말은 qwen2.5:7b). 없으면 SENTENCE_AI_MODEL
  schema?: Record<string, unknown>; // ollama 구조화 출력용 JSON 스키마
  fetcher?: typeof fetch;
  fakeOk?: unknown; // 개발용: COACH_FAKE_OK 에 이름이 있으면 그 공급자가 이 값을 돌려준 것으로
};
export type AiChainResult<T> = { value: T; provider: AiProviderName; model: string; ms: number; tried: string[] };

/** 공급자를 순서대로 부르고, accept 가 받아 준 첫 답을 돌려준다. 모두 실패하면 null */
export async function aiChain<T>(messages: AiMessage[], accept: (raw: unknown) => T | null, opts: AiChainOptions): Promise<AiChainResult<T> | null> {
  const env = process.env;
  const dev = env.NODE_ENV !== "production";
  const fakeFail = dev ? (env.COACH_FAKE_FAIL || "").split(",").map((s) => s.trim()) : [];
  const fakeOk = dev ? env.COACH_FAKE_OK?.trim() : undefined;
  const cooldown = Number(env.AI_PROVIDER_COOLDOWN_SEC ?? 180) * 1000;
  const tried: string[] = [];
  for (const p of aiProviders(env)) {
    if (opts.only && !opts.only.includes(p.name)) continue;
    const fake = p.name === fakeOk && opts.fakeOk !== undefined;
    if (!p.key?.trim() && !fake && !fakeFail.includes(p.name)) continue;
    if ((openUntil.get(p.name) ?? 0) > Date.now()) { tried.push(`${p.name}:쉬는 중`); continue; }
    const t = Date.now();
    try {
      if (fakeFail.includes(p.name)) throw new Error("HTTP 429 (fake)");
      let raw: unknown;
      if (fake) raw = opts.fakeOk;
      else if (!p.base || !p.model) throw new Error("missing configuration");
      else if (p.name === "ollama") raw = await callOllama(p, messages, opts);
      else raw = await callOpenAi(p, messages, opts);
      const value = accept(raw);
      if (value == null) throw new Error("invalid response");
      openUntil.delete(p.name);
      tried.push(`${p.name}:ok`);
      console.info(`[ai] ${opts.task} ← ${p.name} (${p.model}) ${Date.now() - t}ms · 시도 ${tried.join(" → ")}`);
      return { value, provider: p.name, model: fake ? "fake" : (p.name === "ollama" && opts.localModel) || p.model!, ms: Date.now() - t, tried };
    } catch (error) {
      const reason = error instanceof Error && /^(HTTP \d+|invalid response|missing configuration)/.test(error.message) ? error.message
        : error instanceof SyntaxError ? "JSON parse error"
        : error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError") ? "timeout" : "network or response error";
      // 내용 문제(invalid·JSON)는 다음 요청엔 괜찮을 수 있어 쉬게 하지 않는다. 429·5xx·시간 초과·연결 실패만 쉰다
      if (/^HTTP (429|5\d\d)|timeout|network/.test(reason)) openUntil.set(p.name, Date.now() + cooldown);
      tried.push(`${p.name}:${reason}`);
      console.warn(`[ai] ${opts.task} ✗ ${p.name}: ${reason}`);
    }
  }
  if (tried.length) console.warn(`[ai] ${opts.task}: 모든 공급자 실패 · ${tried.join(" → ")}`);
  return null;
}

/** 시험용: 브레이커 비우기 */
export function resetAiBreakers() { openUntil.clear(); }

async function callOpenAi(p: Provider, messages: AiMessage[], opts: AiChainOptions) {
  const res = await (opts.fetcher ?? fetch)(`${p.base!.replace(/\/$/, "")}/chat/completions`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.key}` },
    signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
    body: JSON.stringify({ model: p.model, temperature: opts.temperature ?? 0, ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}), ...(p.name === "upstage" ? {} : { response_format: { type: "json_object" } }), messages }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json() as { choices?: { message?: { content?: string } }[] };
  const text = data.choices?.[0]?.message?.content ?? "";
  return JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "")); // 코드 울타리로 감싸 오는 모델이 있다
}

async function callOllama(p: Provider, messages: AiMessage[], opts: AiChainOptions) {
  const res = await (opts.fetcher ?? fetch)(`${p.base!.replace(/\/$/, "")}/api/chat`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(opts.localTimeoutMs ?? 45_000),
    body: JSON.stringify({ model: opts.localModel ?? p.model, stream: false, think: false, ...(opts.schema ? { format: opts.schema } : { format: "json" }), options: { temperature: opts.temperature ?? 0, ...(opts.maxTokens ? { num_predict: opts.maxTokens } : {}) }, messages }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json() as { message?: { content?: string } };
  return JSON.parse(data.message?.content ?? "");
}

/** 외부 AI 키가 하나라도 설정돼 있나. 없으면 「키 미설정」 안내를 보여 주려고(로컬 ollama 는 서버(배포)에선 없다) */
export function hasExternalAiKey(env: Record<string, string | undefined> = process.env) {
  return aiProviders(env).some((p) => p.name !== "ollama" && !!p.key?.trim());
}
