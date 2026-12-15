/**
 * 「🔎 뉴스 검색」 — 키 없이 키워드로 기사 목록을 찾고(Bing 뉴스 RSS), 고른 기사만 원문 페이지에서 본문을 뽑는다.
 * 순수 함수만 둔다(서버 라우트와 scripts/check-news-search.ts 가 함께 쓴다).
 * Google 뉴스 RSS 는 robots.txt 가 /rss 를 막고(Disallow: /) 자동 요청에 429 를 줘서 쓰지 않는다.
 */
import { stripFooter } from "./material-preview";
import { normDate, plain } from "./keyword-import";
import { stripParticle } from "./korean-particles";

export type NewsHit = { title: string; url: string; source: string | null; publishedAt: string | null; summary: string; image: string | null };

export const NEWS_UA = "integrative-writing-lab/0.1 (classroom research prototype)";
export const MAX_NEWS = 20;
/** 검색 한 번에 받을 수 있는 쪽 수(쪽마다 약 10건 → 최대 약 100건). 「다음 20건」도 이 안에서만 */
export const MAX_PAGES = 10;

export function moveItem<T>(list: T[], from: number, slot: number): T[] {
  const next = [...list];
  if (from < 0 || from >= list.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(slot > from ? slot - 1 : slot, 0, item);
  return next;
}

const tag = (xml: string, name: string) => plain(xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1]);

/** 그림 주소를 https 로(http 는 혼합 콘텐츠로 막힌다). 주소가 아니면 null. 파일은 복사하지 않고 주소만 쓴다. */
export function httpsImage(u: string | null | undefined): string | null {
  const v = (u ?? "").trim().replace(/^\/\//, "https://").replace(/^http:\/\//i, "https://");
  return /^https:\/\/[^\s"'<>]+$/i.test(v) && v.length <= 1000 ? v : null;
}

/** 원문 페이지의 대표 그림(og:image → twitter:image). 본문 가져올 때 같은 HTML 에서 읽는다. */
export function ogImage(html: string, base: string): string | null {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tagText = m[0];
    if (!/(property|name)\s*=\s*["'](og:image(:secure_url)?|twitter:image(:src)?)["']/i.test(tagText)) continue;
    const c = tagText.match(/content\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!c) continue;
    try {
      const img = httpsImage(new URL(plain(c), base).href);
      if (img) return img;
    } catch {}
  }
  return null;
}

/** Bing 뉴스 RSS. 링크는 apiclick 주소라 url= 값에서 원문 주소를 꺼낸다. */
export function parseBingRss(xml: string): NewsHit[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, it]) => {
    const link = tag(it, "link");
    let url = link;
    try {
      url = new URL(link).searchParams.get("url") || link;
    } catch {}
    if (!/^https?:\/\//i.test(url)) return [];
    return [{ title: tag(it, "title"), url, source: tag(it, "News:Source") || null, publishedAt: normDate(tag(it, "pubDate")), summary: tag(it, "description"), image: httpsImage(tag(it, "News:Image")) }];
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

const BODY_HINT = /(article[_-]?body|articlebody|article[_-]?view|article[_-]?txt|article[_-]?content|news[_-]?body|newsct_article|news[_-]?content|view[_-]?con|art_body|story[_-]?body|entry-content|d_content|vodtext|itemprop="articleBody")/i;

/** HTML 조각을 문단 글로: 스크립트·그림 설명을 빼고 <p>·<br> 를 줄바꿈으로. */
function toText(html: string) {
  const t = html
    .replace(/<(script|style|noscript|figure|figcaption|iframe|button|aside|audio|video)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|h\d|li)>/gi, "\n")
    .split("\n")
    .map((l) => plain(l))
    .filter((l) => l.length > 1)
    .join("\n")
    .trim();
  return trimTail(t);
}

/** 꼬리 표지: 관련·추천 기사, 저작권, 댓글 칸 같은 줄. */
const TAIL_MARK = /^(\[?관련\s*기사|추천\s*기사|많이\s*본|인기\s*기사|최신\s*기사|다른\s*기사|기자의\s*다른|함께\s*보면|주요\s*뉴스|기획\s*[·ㆍ]\s*연재|독자\s*의견|이\s*기사가|100자평|댓글|갤러리|이\s*시각|핫\s*클릭|\(끝\)|-->|<?\s*저작권|copyright|[ⓒ©])|무단\s*전재|재배포\s*금지|^\d+\s*\/\s*\d+$/i;
/** 문장으로 끝나는 줄(…다. …요. 마침표·물음표). 기사 제목·바이라인·「…」로 잘린 미리보기는 아니다. */
const isSentence = (l: string) => /([.!?。]|[다요죠])["”'’)]*$/.test(l) && !/(…|\.\.\.)["”'’]*$/.test(l) && !TAIL_MARK.test(l);
const endsWithStop = (l: string) => /[.!?。]["”'’)]*$/.test(l);
/** 제목 같은 줄: 짧고 마침표로 끝나지 않는다(「…올려준다」처럼 마침표 없는 제목도 포함). */
const isTitleish = (l: string) => l.length < 60 && !endsWithStop(l);

/**
 * 본문 앞뒤·사이에 섞여 오는 관련 기사 제목·저작권·댓글 칸을 잘라낸다(언론사별 규칙 없이).
 * ① 문장으로 끝나지 않는 짧은 줄이 4줄 이상 이어지면 제목 목록·메뉴로 보고 뺀다(소제목 한두 줄은 남는다).
 * ② 마지막 「긴 문장 줄」(60자 이상) 뒤로는, 마침표로 끝나는 짧은 줄(꼬리 표지 제외)만 이어서 남기고 나머지를 버린다(제목은 「…다」처럼 마침표 없이 끝난다).
 * ponytail: 줄 모양만 보는 규칙이라 「문장 없이 짧은 항목 4줄 이상」 목록은 본문이어도 빠진다. 그런 기사가 나오면 문턱을 올린다.
 */
export function trimTail(text: string): string {
  const src = text.split("\n").map((l) => l.trim());
  const lines: string[] = [];
  for (let i = 0; i < src.length; ) {
    let j = i;
    while (j < src.length && isTitleish(src[j])) j++;
    if (j - i >= 4) i = j;
    else lines.push(src[i++]);
  }
  let last = -1;
  lines.forEach((l, i) => {
    if (l.length >= 60 && isSentence(l)) last = i;
  });
  if (last < 0) return lines.join("\n").trim();
  let end = last + 1;
  while (end < lines.length && lines[end].length < 80 && isSentence(lines[end]) && endsWithStop(lines[end])) end++;
  return lines.slice(0, end).join("\n").trim();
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

/** 기사 본문 추출: ① JSON-LD articleBody ② 본문 같은 id/class 상자 중 가장 긴 것 ③ <article> ④ 모든 <p>. ②~④는 꼬리(trimTail)를 자른 뒤 잰다. 200자 미만이면 실패(""). */
export function extractArticle(html: string): string {
  for (const [, j] of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    const m = j.match(/"articleBody"\s*:\s*"((?:\\.|[^"\\])*)"/);
    if (m) {
      try {
        const t = stripFooter(plain(JSON.parse(`"${m[1]}"`)));
        if (t.length >= 200) return t;
      } catch {}
    }
  }
  const boxes = [...html.matchAll(/<(div|section|article)\b[^>]*>/gi)].filter((m) => BODY_HINT.test(m[0])).map((m) => stripFooter(toText(element(html, m.index!))));
  const art = html.search(/<article\b/i);
  if (art >= 0) boxes.push(stripFooter(toText(element(html, art))));
  const best = boxes.sort((a, b) => b.length - a.length)[0] ?? "";
  if (best.length >= 200) return best;
  const ps = stripFooter(trimTail([...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => plain(m[1])).filter((t) => t.length >= 40).join("\n")));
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


/** 검색 칩 → 낱말: 띄어쓴 말도 낱말마다 나누고 끝의 조사를 뗀다(「제약 회사의 책임」→ 제약·회사·책임). 사용자가 "…" 로 감싼 칩만 그 말 그대로 찾는다. */
export function queryWords(terms: string[]): string[] {
  return [...new Set(terms.flatMap((t) => {
    const v = t.trim();
    if (/^".+"$/.test(v)) return [v];
    return v.replace(/"/g, "").split(/\s+/).filter(Boolean).map(stripParticle);
  }))];
}

/**
 * 검색 단어 여러 개 + 제외할 단어 → 검색 엔진에 보낼 질의. 모두 포함 = 낱말을 띄어 이음, 하나라도 = 칩마다 OR.
 * 따옴표로 묶지 않는다: 시험해 보니 Bing 은 "제약 회사의 책임" 처럼 묶으면 0건, 제약 회사 책임 은 35건이었다.
 */
export function buildNewsQuery(terms: string[], mode: "all" | "any", exclude: string[]): string {
  const quote = (w: string) => (/\s/.test(w) ? `"${w}"` : w);
  const ws = queryWords(terms);
  // 하나라도 포함 = 낱말마다 OR. Bing 뉴스 RSS 는 「OR」 글자를 안 받아 결과가 0건이 된다(12/11 실측) → 「(가 | 나 | 다)」 꼴로 보낸다
  const inc = mode === "any" && ws.length > 1 ? `(${ws.join(" | ")})` : ws.join(" ");
  const exc = [...new Set(exclude.map((w) => w.trim().replace(/"/g, "")).filter(Boolean))].map((w) => `-${quote(w)}`).join(" ");
  return [inc, exc].filter(Boolean).join(" ");
}

/** AI 가 낸 비슷한 말 거르기: 원래 말·1글자·뜻이 뒤집히는 무/불/비 붙은 말·원래 말에 낱말을 덧붙인 것·문장 빼고 3개까지 */
export function cleanSynonyms(word: string, list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set([word.replace(/\s/g, "")]);
  return list.flatMap((x) => {
    if (typeof x !== "string") return [];
    const v = x.trim().replace(/\s+/g, " ");
    const k = v.replace(/\s/g, "");
    if (k.length < 2 || k.length > 10 || seen.has(k) || !/^[가-힣a-zA-Z0-9 ]+$/.test(v) || v.split(" ").length > 2) return [];
    if (/^[무불비]/.test(k) && !/^[무불비]/.test(word)) return [];
    if (v.includes(" ") && v.includes(word)) return []; // 「원자력 발전소」처럼 원래 말에 덧붙인 것은 검색을 좁힐 뿐이라 뺀다
    seen.add(k);
    return [v];
  }).slice(0, 3);
}

/**
 * 비슷한 말로 바꾼 검색어: 낱말 하나를 비슷한 말 하나로 바꾼 질의들(Bing 뉴스 RSS 는 OR·괄호 묶음이 0~1건이라 질의를 따로 돌린다).
 * 낱말마다 돌아가며 첫째 비슷한 말, 둘째 … 순으로 cap 개까지. to = 바꿔 넣은 말(결과 거르기에 씀)
 */
export function variantQueries(words: string[], syn: Record<string, string[]>, cap = 4): { q: string; to: string }[] {
  const out: { q: string; to: string }[] = [];
  for (let i = 0; out.length < cap; i++) {
    let any = false;
    for (const w of words) {
      const s = syn[w]?.[i];
      if (!s) continue;
      any = true;
      out.push({ q: words.map((x) => (x === w ? s : x)).join(" "), to: s });
      if (out.length >= cap) break;
    }
    if (!any) break;
  }
  return out;
}

/** 바꾼 검색어로 찾은 기사 중 원래 낱말 하나 이상이나 바꿔 넣은 말이 제목·요약에 실제로 든 것만 남길지(띄어쓰기·대소문자 무시) */
export function relevantHit(hit: { title: string; summary: string }, words: string[], to: string): boolean {
  const norm = (x: string) => x.toLowerCase().replace(/["\s]/g, "");
  const text = norm(`${hit.title} ${hit.summary}`);
  return [...words, to].some((w) => norm(w) && text.includes(norm(w)));
}

export function hasAllWords(hit: { title: string; summary: string }, words: string[]): boolean {
  const norm = (x: string) => x.toLowerCase().replace(/["\s]/g, "");
  const text = norm(`${hit.title} ${hit.summary}`);
  return words.every((word) => text.includes(norm(word)));
}

/**
 * 기사 관련도: 원래 낱말(조사 뗀)이 제목에 들면 2점, 요약에 들면 1점, 넓힌 말은 그 절반. all = 원래 낱말이 모두 들었는지, orig = 원래 낱말 점수만.
 * orig 가 0 이면(넓힌 말로만 걸렸거나 아무것도 없으면) 「관련 낮음」으로 내린다. ponytail: 글자 포함만 봐서 「제약바이오」도 「제약」으로 센다.
 */
export function scoreHit(hit: { title: string; summary: string }, words: string[], syns: string[]) {
  const norm = (x: string) => x.toLowerCase().replace(/["\s]/g, "");
  const t = norm(hit.title), s = norm(hit.summary);
  const pts = (w: string) => { const k = norm(w); return k ? (t.includes(k) ? 2 : 0) + (s.includes(k) ? 1 : 0) : 0; };
  const per = words.map(pts);
  const synPer = syns.map(pts);
  const orig = per.reduce((a, b) => a + b, 0);
  return { score: orig + 0.5 * synPer.reduce((a, b) => a + b, 0), orig, all: per.length > 0 && per.every((p) => p > 0), per, synPer };
}

/** 기사 줄의 「3/4」 칩·말풍선용: scoreHit 의 낱말별 점수(2=제목, 1=요약, 3=둘 다)를 낱말 목록으로 나눈다. */
export function hitMatch(sc: { per: number[]; synPer: number[] }, words: string[], syns: string[]) {
  const pick = (ws: string[], ps: number[], f: (p: number) => boolean) => ws.filter((_, i) => f(ps[i]));
  return {
    n: sc.per.filter((p) => p > 0).length,
    total: words.length,
    title: pick(words, sc.per, (p) => p >= 2),
    summary: pick(words, sc.per, (p) => p === 1),
    syn: [...new Set(pick(syns, sc.synPer, (p) => p > 0))],
    missing: pick(words, sc.per, (p) => p === 0),
  };
}

/** 보여 줄 순서(원래 자리 번호): 관련도 순 = 모든 원래 낱말 든 것 → 점수 → 최신, 최신순 = 날짜. low = 「관련 낮음」(원래 낱말이 하나도 없음) */
export function orderHits(items: { title: string; summary: string; publishedAt: string | null }[], words: string[], syns: string[], sort: "rel" | "new") {
  const sc = items.map((it) => scoreHit(it, words, syns));
  const date = (i: number) => items[i].publishedAt ?? "";
  const byDate = (a: number, b: number) => date(b).localeCompare(date(a));
  // 앞에 쓴 낱말일수록 무겁게(점수가 같을 때): 든 낱말마다 (낱말 수 − 자리) 를 더한 값
  const lead = sc.map((x) => x.per.reduce((a, p, i) => a + (p > 0 ? words.length - i : 0), 0));
  const idx = items.map((_, i) => i).sort(sort === "new" ? byDate : (a, b) => Number(sc[b].all) - Number(sc[a].all) || sc[b].score - sc[a].score || lead[b] - lead[a] || byDate(a, b));
  return { main: idx.filter((i) => sc[i].orig > 0), low: idx.filter((i) => sc[i].orig === 0), sc };
}

/** 제외 단어가 제목·요약에 든 기사를 걸러 낸다(검색 엔진이 - 연산자를 무시해도 빠지게). 대소문자·띄어쓰기는 무시. */
export function splitExcluded<T extends { title: string; summary: string }>(items: T[], exclude: string[]): { kept: T[]; removed: (T & { hit: string })[] } {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");
  const words = exclude.map((w) => w.trim()).filter(Boolean);
  const kept: T[] = [];
  const removed: (T & { hit: string })[] = [];
  for (const it of items) {
    const text = norm(`${it.title} ${it.summary}`);
    const hit = words.find((w) => text.includes(norm(w)));
    if (hit) removed.push({ ...it, hit });
    else kept.push(it);
  }
  return { kept, removed };
}

/**
 * 요약 형광펜: 글을 문장으로 나눠 검색 낱말(·비슷한 말)이 든 문장은 hl, 그 안의 낱말 자리는 word 로 표시한 조각들.
 * 낱말은 띄어쓰기·대소문자를 무시하고 찾는다(scoreHit 과 같은 기준). 하나도 없으면 전부 칠하지 않은 한 조각.
 */
export function hlSegments(text: string, words: string[]): { text: string; hl: boolean; word: boolean }[] {
  return hlSentences(text, words).flat();
}

/** hlSegments 를 문장마다 묶은 것(문장 하나 = 조각 배열, 낱말이 든 문장은 조각마다 hl). 검색 결과의 「첫 문장 외 N건」용 */
export function hlSentences(text: string, words: string[]): { text: string; hl: boolean; word: boolean }[][] {
  const ks = [...new Set(words.map((w) => w.replace(/["\s]/g, "")).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!ks.length || !text) return [[{ text, hl: false, word: false }]];
  const re = new RegExp(`(${ks.map((k) => [...k].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*")).join("|")})`, "gi");
  return (text.match(/[^.!?。]+(?:[.!?。]+["”'’)]*)?\s*|[.!?。]+\s*/g) ?? [text]).map((sent) => {
    const parts = sent.split(re);
    if (parts.length === 1) return [{ text: sent, hl: false, word: false }];
    return parts.map((t, j) => ({ text: t, hl: true, word: j % 2 === 1 })).filter((x) => x.text);
  });
}
