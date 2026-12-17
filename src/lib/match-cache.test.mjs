// 실행: node --import tsx src/lib/match-cache.test.mjs — 같은 질문 두 번째부터 서버 0회, 자료 바뀌면 1회, 5xx 는 다시 시도
import assert from "node:assert";
const store = {}; globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; }, key: () => null, get length() { return Object.keys(store).length; } };
Object.defineProperty(globalThis.localStorage, "keys", { value: () => Object.keys(store) });
let calls = 0, fail = 0;
globalThis.fetch = async () => { calls++; if (fail > 0) { fail--; return new Response("{}", { status: 503 }); } return new Response(JSON.stringify({ results: [{ top: [calls] }] }), { status: 200 }); };
const { cachedMatch } = await import("./match-cache.ts");
const ms = [{ id: "a", title: "가", content: "인공지능 윤리" }];
const q = { questions: ["왜?"], materialIds: ["a"] };
await cachedMatch(q, ms); await cachedMatch(q, ms); await Promise.all([cachedMatch(q, ms), cachedMatch(q, ms)]);
assert.equal(calls, 1, "같은 지문은 서버 1회");
await cachedMatch(q, [{ ...ms[0], content: "바뀜" }]); assert.equal(calls, 2, "자료 바뀌면 다시");
fail = 1; await cachedMatch({ ...q, questions: ["새 질문"] }, ms); assert.equal(calls, 4, "503 한 번 뒤 다시 시도해 성공");
assert.ok(Object.keys(store).length === 3, "localStorage 에 3개");
console.log("ok calls", calls);
