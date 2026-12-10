export const ONLINE_MEDIA = [
  { key: "news", label: "인터넷 기사" },
  { key: "public", label: "공공기관·단체 누리집" },
  { key: "encyclopedia", label: "백과사전·사전" },
  { key: "blog", label: "블로그·카페·SNS" },
  { key: "video", label: "영상(자막·요약)" },
  { key: "report", label: "보고서·논문" },
  { key: "paper", label: "논문" },
  { key: "other", label: "기타" },
] as const;

export const OFFLINE_MEDIA = [
  { key: "book", label: "책" },
  { key: "periodical", label: "신문·잡지" },
  { key: "print", label: "안내문·인쇄물" },
  { key: "interview", label: "면담·설문" },
  { key: "report", label: "보고서·논문" },
  { key: "other", label: "기타" },
] as const;

const LABELS: Record<string, string> = Object.fromEntries(
  [...ONLINE_MEDIA, ...OFFLINE_MEDIA].map((m) => [m.key, m.label]),
);

export function mediaLabel(key: string) {
  return LABELS[key] ?? "기타";
}

/**
 * 엑셀에 적힌 매체 이름("인터넷 기사", "기사", "책", "news" …)을 매체 키로 바꾼다.
 * 맞는 것이 없으면 "other". 온라인/오프라인에 따라 그쪽 목록을 먼저 본다.
 */
export function mediaKeyFromLabel(text: string | null | undefined, isOnline: boolean): string {
  const t = (text ?? "").trim().toLowerCase().replace(/\s+/g, "");
  if (!t) return "other";
  const lists = isOnline ? [ONLINE_MEDIA, OFFLINE_MEDIA] : [OFFLINE_MEDIA, ONLINE_MEDIA];
  for (const list of lists) {
    for (const m of list) {
      const label = m.label.replace(/\s+/g, "");
      if (t === m.key || t === label) return m.key;
      if (label.split(/[·()]/).some((part) => part && (t.includes(part) || part.includes(t)))) return m.key;
    }
  }
  return "other";
}

/** 출처 목록 한 줄: 지은이/만든 곳, 「제목」, 발행일, 주소 */
export function citation(m: {
  title: string;
  source?: string | null;
  publishedAt?: string | null;
  url?: string | null;
  isOnline: boolean;
}) {
  const parts = [m.source?.trim(), `「${m.title.trim()}」`, m.publishedAt?.trim()].filter(Boolean);
  let line = parts.join(", ");
  if (m.isOnline && m.url) line += `, ${m.url}`;
  return line;
}
