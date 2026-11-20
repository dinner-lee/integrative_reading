import "server-only";
import { ApiError } from "./auth";

const BASE = process.env.ANALYSIS_URL ?? "http://127.0.0.1:8000";

function headers(extra?: Record<string, string>) {
  return { "x-analysis-secret": process.env.ANALYSIS_SECRET ?? "", ...extra };
}

const UNREACHABLE = "분석 서버에 연결할 수 없어요. 선생님께 알려 주세요.";

async function unwrap(res: Response) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    // 분석 서버가 직접 낸 오류는 detail 글을 그대로, 그 밖(호스팅이 대신 낸 404·502 등)은 '연결할 수 없음'
    if (typeof body?.detail !== "string" && (res.status === 404 || res.status >= 500)) throw new ApiError(503, UNREACHABLE);
    const detail = typeof body?.detail === "string" ? body.detail : "분석 서버에서 오류가 났어요.";
    throw new ApiError(res.status >= 500 ? 502 : res.status, detail);
  }
  return body;
}

async function call(path: string, init: RequestInit, timeoutMs: number) {
  try {
    return await unwrap(await fetch(`${BASE}${path}`, { ...init, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) }));
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(503, UNREACHABLE);
  }
}

export function analysisPost(path: string, body: unknown) {
  return call(path, {
    method: "POST",
    headers: headers({ "content-type": "application/json" }),
    body: JSON.stringify(body),
  }, 120_000);
}

export function analysisGet(path: string) {
  return call(path, { headers: headers() }, 8_000);
}

export function analysisExtract(file: File) {
  const form = new FormData();
  form.append("file", file, file.name);
  return call("/extract", { method: "POST", headers: headers(), body: form }, 120_000);
}
