/**
 * 12/17 사장님 「내 질문과 뜻이 가까운 문장 이것도 캐시 쓰라고」: /api/match 결과를 (요청 + 자료 id·제목·글 해시) 지문으로 기억한다.
 * 같은 지문이면 분석 서버를 다시 부르지 않는다(새로고침·단계 이동에도 localStorage 로 남음). 질문·자료가 바뀐 것만 다시.
 * 같은 지문 요청이 동시에 오면 한 번만 보낸다. 분석 서버 터널(ngrok)이 잠깐 끊기면(12/17 수업 중 최대 86초) 몇 번 다시 시도한다.
 * ponytail: localStorage 최대 MAX 개, 넘치면 오래된 것부터 버림. 낱말 지도 캐시(wordmap-cache.ts)와 같은 지문 방식.
 */
import { api, ClientApiError } from "./client/api";

const PREFIX = "match-cache:v1:";
const MAX = 150;
const RETRY_MS = [2_000, 4_000, 8_000, 15_000, 30_000, 40_000]; // 합 약 100초 — 터널 재연결(최대 86초 관측)보다 길게
const mem = new Map<string, unknown>();
const inflight = new Map<string, Promise<unknown>>();

export function matchCacheKey(json: unknown, materials: readonly { id: string; title: string; content: string }[]) {
  let h = 5381;
  for (const m of materials) for (const s of [m.id, m.title, m.content]) for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${JSON.stringify(json)}\u0001${h}`;
}

function load(key: string): unknown {
  if (mem.has(key)) return mem.get(key);
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw) { const v = JSON.parse(raw).v; mem.set(key, v); return v; }
  } catch { /* 저장소 없음·깨짐 → 새로 부름 */ }
  return undefined;
}

function save(key: string, v: unknown) {
  mem.set(key, v);
  try {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(PREFIX));
    if (keys.length >= MAX) keys.map((k) => [k, JSON.parse(localStorage.getItem(k) ?? "{}").t ?? 0] as const).sort((a, b) => a[1] - b[1]).slice(0, keys.length - MAX + 1).forEach(([k]) => localStorage.removeItem(k));
    localStorage.setItem(PREFIX + key, JSON.stringify({ t: Date.now(), v }));
  } catch { /* 꽉 참 → 메모리에만 */ }
}

const transient = (e: unknown) => !(e instanceof ClientApiError) || e.status >= 500;
const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((ok, no) => {
  const t = setTimeout(ok, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); no(new DOMException("aborted", "AbortError")); }, { once: true });
});

/** 캐시를 먼저 보고, 없으면 /api/match 를 (끊김엔 다시 시도하며) 부른다. 이미 있으면 서버 호출 0회 */
export async function cachedMatch<T>(json: unknown, materials: readonly { id: string; title: string; content: string }[], signal?: AbortSignal): Promise<T> {
  const key = matchCacheKey(json, materials);
  const hit = load(key);
  if (hit !== undefined) return hit as T;
  let p = inflight.get(key) as Promise<T> | undefined;
  if (!p) {
    p = (async () => {
      for (let i = 0; ; i++) {
        try { const v = await api<T>("/api/match", { method: "POST", json }); save(key, v); return v; }
        catch (e) { if (i >= RETRY_MS.length || !transient(e)) throw e; await wait(RETRY_MS[i]); }
      }
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  // 부른 쪽이 그만둬도(단계 이동) 요청은 끝까지 가서 캐시에 남는다 — 돌아오면 바로 보임
  return signal ? Promise.race([p, wait(1e9, signal).then(() => p!)]) : p;
}
