// 단계 왕복 = 같은 지문 → 기억 그대로(서버 0회), 새로고침(모듈 새로 읽기) 뒤에도 0회, 자료 추가 → 1회, 설정 바꾸면 비움
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

test("wordmap cache", async () => {
  let mod = await import("./wordmap-cache");
  const ms = [{ id: "a", title: "가", content: "인공지능 윤리" }, { id: "b", title: "나", content: "생성 모델" }];
  const req = JSON.stringify({ materialIds: ["a", "b"] });
  let calls = 0;
  const load = (key, refresh) => mod.cachedWordMap("g", key, refresh) ?? (calls++, mod.rememberWordMap("g", key, { k: key }), { k: key });
  const k1 = mod.wordMapCacheKey("g", req, ms);
  load(k1, 0); load(k1, 0); load(mod.wordMapCacheKey("g", req, [...ms]), 0);
  expect(calls).toBe(1); // 처음 1회, 단계 왕복 0회
  vi.resetModules(); mod = await import("./wordmap-cache"); // 새로고침
  expect(load(k1, 0)).toEqual({ k: k1 });
  expect(calls).toBe(1); // 새로고침 뒤 0회
  const added = [...ms, { id: "c", title: "다", content: "새 자료" }];
  const k2 = mod.wordMapCacheKey("g", JSON.stringify({ materialIds: ["a", "b", "c"] }), added);
  load(k2, 0); load(k2, 0);
  expect(calls).toBe(2); // 자료 1개 추가 → 1회
  expect(mod.wordMapCacheKey("g", req, [ms[0], { ...ms[1], content: "생성 모델 고침" }])).not.toBe(k1); // 글 고침 → 다른 지문
  load(k2, 1);
  expect(calls).toBe(3); // 설정 바꿈 → 다시
});
