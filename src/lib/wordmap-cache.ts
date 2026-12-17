/**
 * 12/17 사장님 「단계 오갈 때마다·새로고침할 때마다 낱말 지도 다시 만들지 말고 캐시 참조」: 지도 결과를 자료 묶음 지문
 * (모둠+요청+자료 id·제목·글 해시)으로 기억해 같은 지문이면 분석 서버를 부르지 않는다. 기억은 메모리 + 이 브라우저(localStorage,
 * 모둠마다 마지막 지도 하나)라 새로고침·다시 로그인해도 바로 그린다. 자료가 더해지거나 빠지거나 고쳐지면 지문이 바뀌어 그때만 다시 부른다.
 * 텍스트 마이닝 설정을 바꾸면(refresh) 비운다.
 * ponytail: 분석 서버가 자료 전체를 한 번에 세므로 바뀐 자료만 더하는 증분은 없음(서버 /phrase-map 을 문서별 누적으로 바꿔야 함).
 * ponytail: 같은 모둠 다른 학생이 설정을 바꾸면 이 브라우저 기억은 자료가 바뀔 때까지 앞 지도 — 설정 지문을 응답에 실으면 고칠 수 있음.
 */
const cache = new Map<string, unknown>();
let cacheRefresh: number | null = null;
const LS = (groupId: string) => `wordmapCache:v1:${groupId}`;
const ls = () => { try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; } };

export function wordMapCacheKey(groupId: string, request: string, materials: readonly { id: string; title: string; content: string }[]) {
  let h = 5381;
  for (const m of materials) for (const s of [m.id, m.title, m.content]) for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${groupId}\u0001${request}\u0001${h}`;
}
/** 설정(refresh)이 바뀌었으면 기억을 비우고, 이 지문의 지도가 있으면 돌려준다(메모리 → 이 브라우저 순) */
export function cachedWordMap<T>(groupId: string, key: string, refresh: number): T | undefined {
  if (cacheRefresh !== null && cacheRefresh !== refresh) { cache.clear(); ls()?.removeItem(LS(groupId)); }
  cacheRefresh = refresh;
  if (cache.has(key)) return cache.get(key) as T;
  try {
    const saved = JSON.parse(ls()?.getItem(LS(groupId)) || "null") as { key: string; data: T } | null;
    if (saved?.key === key) { cache.set(key, saved.data); return saved.data; }
  } catch { /* 깨진 기억은 버리고 다시 받는다 */ }
  return undefined;
}
export function rememberWordMap(groupId: string, key: string, data: unknown) {
  cache.set(key, data);
  try { ls()?.setItem(LS(groupId), JSON.stringify({ key, data })); } catch { /* 저장소가 꽉 차면 메모리만 */ }
}
