/**
 * 「키워드로 한꺼번에 불러오기」의 출처 정보와 응답 파서.
 * 서버(검색 라우트)와 브라우저(빅카인즈 엑셀)·시험(scripts/check-keyword-import.ts)이 함께 쓴다. 키는 여기서 읽지 않는다.
 */

export type Provider = "naver" | "kci" | "riss" | "bigkinds";
export type ApiProvider = Exclude<Provider, "bigkinds">;

export type ImportItem = {
  provider: Provider;
  title: string;
  content: string;
  url: string | null;
  source: string | null;
  publishedAt: string | null;
  mediaType: "news" | "report";
};

export const PROVIDERS: Record<Provider, { label: string; env: string[]; keyHelp: string }> = {
  naver: {
    label: "네이버 뉴스",
    env: ["NAVER_API_HUB_KEY_ID", "NAVER_API_HUB_KEY"],
    keyHelp: "NAVER API HUB(네이버 클라우드) 키가 필요해요. 지금은 한시 무료지만 종량 요금제라 유료로 바뀔 수 있어요.",
  },
  kci: { label: "KCI 논문", env: ["KCI_API_KEY"], keyHelp: "KCI 오픈API 키가 필요해요(무료)." },
  riss: { label: "RISS 논문", env: ["RISS_API_KEY"], keyHelp: "RISS 검색 API 키가 필요해요(비영리 기관 신청). RISS는 초록을 주지 않아 서지 정보만 들어와요." },
  bigkinds: { label: "빅카인즈 엑셀", env: [], keyHelp: "" },
};

export const MAX_IMPORT = 300;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** HTML·XML 조각을 맨글로: CDATA·태그를 벗기고 엔티티를 푼다. */
export function plain(s: string | null | undefined): string {
  return (s ?? "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
      e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e.toLowerCase()] ?? m),
    )
    .replace(/\s+/g, " ")
    .trim();
}

/** <name attr…>값</name> 를 모두 찾는다. attr 를 주면 그 속성 조각이 있는 것만. */
function tags(xml: string, name: string, attr?: string): string[] {
  const re = new RegExp(`<${name}(\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "g");
  return [...xml.matchAll(re)].filter((m) => !attr || (m[1] ?? "").includes(attr)).map((m) => plain(m[2]));
}
const first = (xml: string, name: string, attr?: string) => tags(xml, name, attr)[0] || "";

/** 날짜 비슷한 값을 YYYY-MM-DD(또는 YYYY-MM, YYYY)로. 못 읽으면 null. */
export function normDate(v: string | null | undefined): string | null {
  const s = (v ?? "").trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})[-./]?(\d{2})[-./]?(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  if (/[a-z]{3},? \d{1,2} [a-z]{3} \d{4}/i.test(s)) {
    m = s.match(/(\d{1,2}) ([a-z]{3}) (\d{4})/i);
    const mon = "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(m![2].toLowerCase()) / 3 + 1;
    if (mon > 0) return `${m![3]}-${String(mon).padStart(2, "0")}-${m![1].padStart(2, "0")}`;
  }
  m = s.match(/^(\d{4})[-./]?(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}`;
  m = s.match(/^(\d{4})$/);
  return m ? m[1] : null;
}

/** 기간 안인가(앞자리끼리 비교 — 연도만 있는 값은 연도로만 본다). */
export function inRange(date: string | null, from?: string, to?: string) {
  if (!date) return !from && !to;
  if (from && date < from.slice(0, date.length)) return false;
  if (to && date > to.slice(0, date.length)) return false;
  return true;
}

const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
};

/** NAVER API HUB 뉴스 검색 JSON (items: title, originallink, link, description, pubDate) */
export function parseNaverNews(json: unknown): ImportItem[] {
  const items = (json as { items?: Record<string, string>[] })?.items ?? [];
  return items.map((it) => {
    const url = it.originallink || it.link || null;
    return {
      provider: "naver" as const,
      title: plain(it.title),
      content: plain(it.description) || plain(it.title),
      url,
      source: url ? host(url) : null,
      publishedAt: normDate(it.pubDate),
      mediaType: "news" as const,
    };
  });
}

/** KCI 논문 기본정보(apiCode=articleSearch) XML */
export function parseKci(xml: string): { items: ImportItem[]; total: number; error: string | null } {
  const records = [...xml.matchAll(/<record>([\s\S]*?)<\/record>/g)].map((m) => m[1]);
  const items = records.map((r) => {
    const title = first(r, "article-title", 'lang="original"') || first(r, "article-title");
    const authors = tags(r, "author").join(", ");
    const journal = first(r, "journal-name");
    const year = first(r, "pub-year");
    const mon = first(r, "pub-mon");
    const abs = first(r, "abstract", 'lang="original"') || first(r, "abstract");
    return {
      provider: "kci" as const,
      title,
      content: abs || `${title} (초록 없음)`,
      url: first(r, "url") || null,
      source: [journal, authors].filter(Boolean).join(" · ") || null,
      publishedAt: normDate(year && mon ? `${year}${mon.padStart(2, "0")}` : year),
      mediaType: "report" as const,
    };
  });
  const total = Number(first(xml, "total")) || items.length;
  return { items, total, error: records.length ? null : first(xml, "resultMsg") || null };
}

/** RISS 검색 API XML (metadata: riss.title, riss.author, riss.publisher, riss.pubdate, riss.stitle, url). 초록은 없다. */
export function parseRiss(xml: string): { items: ImportItem[]; total: number; error: string | null } {
  const err = first(xml, "Error");
  const items = [...xml.matchAll(/<metadata>([\s\S]*?)<\/metadata>/g)].map(([, r]) => {
    const title = first(r, "riss.title");
    const author = first(r, "riss.author");
    const journal = first(r, "riss.stitle") || first(r, "riss.publisher");
    const year = first(r, "riss.pubdate");
    const no = first(r, "riss.no");
    const vol = first(r, "riss.vol") + (no ? `(${no})` : "");
    return {
      provider: "riss" as const,
      title,
      content: `${title}. ${[author, journal, vol, year].filter(Boolean).join(", ")}. (RISS는 초록을 주지 않아요 — 링크에서 원문을 확인해요.)`,
      url: first(r, "url") || null,
      source: [journal, author].filter(Boolean).join(" · ") || null,
      publishedAt: normDate(year),
      mediaType: "report" as const,
    };
  });
  return { items, total: Number(first(xml, "totalcount")) || 0, error: err && err !== "0" ? first(xml, "ErrorMessage") || `오류 ${err}` : null };
}

/** 빅카인즈 「검색결과 다운로드」 엑셀의 열 이름(여러 이름 허용) */
export const BIGKINDS_COLUMNS = {
  title: ["제목", "title", "기사제목"],
  content: ["본문", "content", "기사본문", "내용"],
  date: ["일자", "date", "날짜", "발행일"],
  press: ["언론사", "press", "매체", "provider"],
  writer: ["기고자", "기자", "byline"],
  url: ["URL", "링크", "url", "주소"],
} as const;
export type BigkindsKey = keyof typeof BIGKINDS_COLUMNS;

const norm = (s: string) => s.toLowerCase().replace(/[\s_\-()*/]/g, "");

/** 머리글에서 열 위치를 자동으로 찾는다(못 찾으면 -1). */
export function guessBigkindsColumns(header: string[]): Record<BigkindsKey, number> {
  const h = header.map(norm);
  return Object.fromEntries(
    (Object.keys(BIGKINDS_COLUMNS) as BigkindsKey[]).map((k) => [k, h.findIndex((c) => BIGKINDS_COLUMNS[k].some((a) => norm(a) === c))]),
  ) as Record<BigkindsKey, number>;
}

/** 표(첫 줄 머리글)와 열 위치로 자료를 만든다. 제목이 빈 줄은 뺀다. 본문이 비면 제목으로 채운다. */
export function bigkindsItems(table: string[][], idx: Record<BigkindsKey, number>): ImportItem[] {
  const at = (r: string[], k: BigkindsKey) => (idx[k] >= 0 ? (r[idx[k]] ?? "").trim() : "");
  return table
    .slice(1)
    .map((r) => {
      const url = at(r, "url");
      return {
        provider: "bigkinds" as const,
        title: at(r, "title"),
        content: at(r, "content") || at(r, "title"),
        url: /^https?:\/\//i.test(url) ? url : null,
        source: [at(r, "press"), at(r, "writer")].filter(Boolean).join(" · ") || null,
        publishedAt: normDate(at(r, "date")),
        mediaType: "news" as const,
      };
    })
    .filter((it) => it.title);
}

const key = (s: string) => s.toLowerCase().replace(/\s+/g, "");

/** 같은 링크나 같은 제목이면 중복. existing 과 겹치거나 목록 안에서 두 번째로 나오면 dup=true. */
export function markDuplicates<T extends { title: string; url: string | null }>(items: T[], existing: { title: string; url: string | null }[] = []) {
  const urls = new Set(existing.map((e) => e.url).filter(Boolean));
  const titles = new Set(existing.map((e) => key(e.title)));
  return items.map((it) => {
    const dup = (!!it.url && urls.has(it.url)) || titles.has(key(it.title));
    if (it.url) urls.add(it.url);
    titles.add(key(it.title));
    return { ...it, dup };
  });
}
