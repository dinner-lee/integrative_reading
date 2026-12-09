/**
 * 「🔎 뉴스 검색」 — 키 없이 키워드로 기사 목록을 찾고(Bing 뉴스 RSS), 고른 기사만 원문 페이지에서 본문을 뽑는다.
 * 순수 함수만 둔다(서버 라우트와 scripts/check-news-search.ts 가 함께 쓴다).
 * Google 뉴스 RSS 는 robots.txt 가 /rss 를 막고(Disallow: /) 자동 요청에 429 를 줘서 쓰지 않는다.
 */
import { normDate, plain } from "./keyword-import";

export type NewsHit = { title: string; url: string; source: string | null; publishedAt: string | null; summary: string };

export const NEWS_UA = "integrative-writing-lab/0.1 (classroom research prototype)";
export const MAX_NEWS = 20;

const tag = (xml: string, name: string) => plain(xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1]);

/** Bing 뉴스 RSS. 링크는 apiclick 주소라 url= 값에서 원문 주소를 꺼낸다. */
export function parseBingRss(xml: string): NewsHit[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, it]) => {
    const link = tag(it, "link");
    let url = link;
    try {
      url = new URL(link).searchParams.get("url") || link;
    } catch {}
    if (!/^https?:\/\//i.test(url)) return [];
    return [{ title: tag(it, "title"), url, source: tag(it, "News:Source") || null, publishedAt: normDate(tag(it, "pubDate")), summary: tag(it, "description") }];
  });
}

/** robots.txt 의 User-agent: * 묶음만 본다. 가장 긴 규칙이 이긴다(같으면 Allow). */
export function robotsAllows(robots: string, path: string): boolean {
  let star = false;
  let inGroup = false;
  const rules: { allow: boolean; p: string }[] = [];
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const [k, v] = [m[1].toLowerCase(), m[2].trim()];
    if (k === "user-agent") {
      if (!inGroup) star = false;
      inGroup = true;
      if (v === "*") star = true;
    } else {
      inGroup = false;
      if (star && (k === "allow" || k === "disallow") && v) rules.push({ allow: k === "allow", p: v });
    }
  }
  const hit = (p: string) => {
    const re = new RegExp("^" + p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
    return re.test(path);
  };
  const best = rules.filter((r) => hit(r.p)).sort((a, b) => b.p.length - a.p.length || Number(b.allow) - Number(a.allow))[0];
  return !best || best.allow;
}

const BODY_HINT = /(article[_-]?body|articlebody|article[_-]?view|article[_-]?txt|article[_-]?content|news[_-]?body|newsct_article|news[_-]?content|view[_-]?con|art_body|story[_-]?body|entry-content|itemprop="articleBody")/i;

/** HTML 조각을 문단 글로: 스크립트·그림 설명을 빼고 <p>·<br> 를 줄바꿈으로. */
function toText(html: string) {
  return html
    .replace(/<(script|style|noscript|figure|figcaption|iframe|button|aside)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|h\d|li)>/gi, "\n")
    .split("\n")
    .map((l) => plain(l))
    .filter((l) => l.length > 1)
    .join("\n")
    .trim();
}

/** 여는 태그 위치에서 짝이 맞는 닫는 태그까지 자른다(같은 이름 태그 깊이를 센다). */
function element(html: string, start: number): string {
  const name = html.slice(start + 1).match(/^[a-z0-9]+/i)?.[0];
  if (!name) return "";
  const re = new RegExp(`<(/?)${name}\\b[^>]*>`, "gi");
  re.lastIndex = start;
  let depth = 0;
  for (let m; (m = re.exec(html)); ) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index + m[0].length);
  }
  return html.slice(start);
}

/** 기사 본문 추출: ① JSON-LD articleBody ② 본문 같은 id/class 상자 중 가장 긴 것 ③ <article> ④ 모든 <p>. 200자 미만이면 실패(""). */
export function extractArticle(html: string): string {
  for (const [, j] of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    const m = j.match(/"articleBody"\s*:\s*"((?:\\.|[^"\\])*)"/);
    if (m) {
      try {
        const t = plain(JSON.parse(`"${m[1]}"`));
        if (t.length >= 200) return t;
      } catch {}
    }
  }
  const boxes = [...html.matchAll(/<(div|section|article)\b[^>]*>/gi)].filter((m) => BODY_HINT.test(m[0])).map((m) => toText(element(html, m.index!)));
  const art = html.search(/<article\b/i);
  if (art >= 0) boxes.push(toText(element(html, art)));
  const best = boxes.sort((a, b) => b.length - a.length)[0] ?? "";
  if (best.length >= 200) return best;
  const ps = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => plain(m[1])).filter((t) => t.length >= 40).join("\n");
  return ps.length >= 200 ? ps : "";
}

/** 응답 바이트를 글로: 헤더나 <meta charset> 이 euc-kr 이면 그것으로 푼다. */
export function decodeHtml(buf: ArrayBuffer, contentType: string | null): string {
  const head = new TextDecoder("latin1").decode(buf.slice(0, 4096));
  const cs = (contentType?.match(/charset=([\w-]+)/i)?.[1] || head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] || "utf-8").toLowerCase();
  try {
    return new TextDecoder(cs).decode(buf);
  } catch {
    return new TextDecoder("utf-8").decode(buf);
  }
}
