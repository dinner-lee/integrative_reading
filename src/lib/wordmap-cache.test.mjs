import { cachedWordMap, rememberWordMap, wordMapCacheKey } from "./wordmap-cache";

// 단계 왕복 = 같은 지문 → 기억 그대로(서버 0회), 자료 추가·수정 → 다른 지문(서버 1회), 설정 바꾸면 비움
test("wordmap cache", () => {
  const ms = [{ id: "a", title: "가", content: "인공지능 윤리" }, { id: "b", title: "나", content: "생성 모델" }];
  const req = JSON.stringify({ materialIds: ["a", "b"] });
  let calls = 0;
  const load = (key, refresh) => cachedWordMap(key, refresh) ?? (calls++, rememberWordMap(key, { k: key }), { k: key });
  const k1 = wordMapCacheKey("g", req, ms);
  load(k1, 0); load(k1, 0); load(wordMapCacheKey("g", req, [...ms]), 0);
  expect(calls).toBe(1);
  const added = [...ms, { id: "c", title: "다", content: "새 자료" }];
  load(wordMapCacheKey("g", JSON.stringify({ materialIds: ["a", "b", "c"] }), added), 0);
  expect(calls).toBe(2);
  const edited = [ms[0], { ...ms[1], content: "생성 모델 고침" }];
  expect(wordMapCacheKey("g", req, edited)).not.toBe(k1);
  load(k1, 1);
  expect(calls).toBe(3);
});

