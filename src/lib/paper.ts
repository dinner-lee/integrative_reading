/** 논문 자료(mediaType = "paper") 공용 도우미. DB 칸은 늘리지 않고 기존 Material 칸에 담는다. */

/** 글 속의 DOI(10.xxxx/…)를 찾는다. 없으면 null */
export function findDoi(text: string): string | null {
  let t = text.trim();
  try {
    t = decodeURIComponent(t);
  } catch {}
  const m = t.match(/10\.\d{4,9}\/[^\s"'<>?#&]+/);
  return m ? m[0].replace(/[.,;)\]]+$/, "") : null;
}

/** Crossref 초록(JATS 태그 섞임)을 맨 글자로 */
export const plainAbstract = (s: string | null | undefined) =>
  (s ?? "")
    .replace(/<jats:title>[\s\S]*?<\/jats:title>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

export type PaperInfo = { doi: string; title: string; authors: string; journal: string; year: string; abstract: string; url: string };

// doi.org 공통 조회(CSL JSON)는 제목·학술지가 배열이 아니라 글자 하나다
type CrossrefWork = {
  title?: string[] | string;
  author?: { given?: string; family?: string; name?: string }[];
  "container-title"?: string[] | string;
  issued?: { "date-parts"?: number[][] };
  abstract?: string;
  URL?: string;
};

const one = (v: string[] | string | undefined) => (Array.isArray(v) ? v[0] : v);

/** Crossref /works/{doi} 의 message(또는 doi.org 의 CSL JSON) → 화면에 채울 값 */
export function fromCrossref(doi: string, m: CrossrefWork): PaperInfo {
  return {
    doi,
    title: plainAbstract(one(m.title)),
    // 한국어 이름은 성+이름을 붙이고, 그 밖은 "이름 성"
    authors: (m.author ?? [])
      .map((a) => a.name ?? (/[가-힣]/.test(`${a.family}${a.given}`) ? `${a.family ?? ""}${a.given ?? ""}` : [a.given, a.family].filter(Boolean).join(" ")))
      .filter(Boolean)
      .join(", "),
    journal: plainAbstract(one(m["container-title"])),
    year: String(m.issued?.["date-parts"]?.[0]?.[0] ?? "").replace(/^undefined$/, ""),
    abstract: plainAbstract(m.abstract),
    url: m.URL ?? `https://doi.org/${doi}`,
  };
}

/**
 * PDF 쪽수 어림. 페이지 객체(/Type /Page)를 센다.
 * ponytail: 객체가 압축 스트림 안에 든 PDF(1.5+ 일부)는 못 세어 null — 정확한 쪽수가 꼭 필요해지면 분석 서버(/extract)가 쪽수를 같이 돌려주게 바꾼다.
 */
export function pdfPages(bytes: Uint8Array): number | null {
  const s = Buffer.from(bytes).toString("latin1");
  const n = (s.match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
  if (n) return n;
  const c = [...s.matchAll(/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)/g)].map((m) => Number(m[1]));
  return c.length ? Math.max(...c) : null;
}

/** 스캔본처럼 글자가 거의 없는지: 쪽당 30자 미만(쪽수 모르면 전체 50자 미만) */
export const looksScanned = (chars: number, pages: number | null) => chars < (pages ? pages * 30 : 50);

