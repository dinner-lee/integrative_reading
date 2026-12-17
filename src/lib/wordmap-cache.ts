/**
 * 12/17 사장님 「단계 오갈 때마다 낱말 지도 갱신 금지」: 지도 결과를 자료 묶음 지문(모둠+요청+자료 id·제목·글 해시)으로 기억해
 * 같은 지문이면 다시 부르지 않는다. 자료가 더해지거나 빠지거나 고쳐지면 지문이 바뀌어 그때만 다시 부른다.
 * 텍스트 마이닝 설정을 바꾸면(refresh) 통째로 비운다.
 * ponytail: 메모리만(새로고침하면 한 번 다시 셈). 분석 서버가 자료 전체를 한 번에 세므로 바뀐 자료만 더하는 증분은 없음.
 */
const cache = new Map<string, unknown>();
let cacheRefresh: number | null = null;
export function wordMapCacheKey(groupId: string, request: string, materials: readonly { id: string; title: string; content: string }[]) {
  let h = 5381;
  for (const m of materials) for (const s of [m.id, m.title, m.content]) for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${groupId}\u0001${request}\u0001${h}`;
}
/** 설정(refresh)이 바뀌었으면 기억을 비우고, 이 지문의 지도가 있으면 돌려준다 */
export function cachedWordMap<T>(key: string, refresh: number): T | undefined {
  if (cacheRefresh !== refresh) { cache.clear(); cacheRefresh = refresh; }
  return cache.get(key) as T | undefined;
}
export function rememberWordMap(key: string, data: unknown) { cache.set(key, data); }

