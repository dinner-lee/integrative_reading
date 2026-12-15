/** 사이트 정보·저작권·기자 이메일만 담긴 줄을 걸러 낸다. */
export function isFooterLine(s: string): boolean {
  const line = s.trim();
  const labels = ["제호", "주소 :", "등록번호", "등록일자", "발행일자", "대표전화", "발행인", "편집인", "청소년보호책임자", "청소년 보호책임자", "사업자등록", "구독문의"];
  // 오디오·영상 플레이어 대체 문구(「0:00Your browser does not support the audio element.」)·「광고」 한 줄
  if (/browser\s*does\s*not\s*support|브라우저[^.]{0,15}지원하지\s*않|^\d{1,2}:\d{2}(?::\d{2})?$|^광고$/i.test(line)) return true;
  return /copyright|[ⓒ©]|무단\s*전재|재배포\s*금지|청소년\s*보호책임자|제호\s*[:：]|등록번호\s*[:：]/i.test(line)
    || labels.filter((label) => line.includes(label)).length >= 2
    || (line.length < 80 && /^(?:[가-힣a-zA-Z]+\s+기자\s+)?\(?[\w.+-]+@[\w.-]+\.[a-z]{2,}\)?$/i.test(line));
}

/** 본문과 한 줄에 붙은 꼬리말도 문장별로 지운다. */
export function stripFooter(text: string): string {
  return text.split(/\r?\n/).map((line) => {
    const parts = line.split(/(?<=\.)\s+/);
    return parts.filter((part) => !isFooterLine(part)).join(" ").trim();
  }).join("\n").replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, "\n\n").trim();
}

/** 관련 낱말이 가장 많이 든 문장을 미리 보여 준다. */
export function previewSnippet(content: string, keywords: string[], max = 150): { text: string; hit: boolean } {
  const words = [...new Set(keywords.map((w) => w.trim()).filter((w) => w.length >= 2))];
  const sentences = stripFooter(content).split(/(?<=[.!?。])["'”’]?\s+|\n+/).map((s) => s.replace(/^(?:\s*\[[^\]]+\]\s*)+/, "").trim()).filter(Boolean);
  const long = sentences.filter((s) => s.length >= 20);
  const candidates = long.length ? long : sentences;
  let best = "", score = 0;
  for (const sentence of candidates) {
    const n = words.filter((w) => sentence.toLowerCase().includes(w.toLowerCase())).length;
    if (n > score) { best = sentence; score = n; }
  }
  const selected = best || candidates[0] || "";
  if (selected.length <= max) return { text: selected, hit: score > 0 };
  const word = words.find((w) => selected.toLowerCase().includes(w.toLowerCase()));
  const pos = word ? selected.toLowerCase().indexOf(word.toLowerCase()) : 0;
  const start = pos + (word?.length ?? 0) > max ? Math.max(0, Math.min(pos - Math.floor(max / 3), selected.length - max)) : 0;
  return { text: `${start ? "…" : ""}${selected.slice(start, start + max)}${start + max < selected.length ? "…" : ""}`, hit: score > 0 };
}
