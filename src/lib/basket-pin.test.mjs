import { isBlankTarget, isRealClick, nextPinned } from "./basket-pin";

const el = (hit) => ({ closest: () => (hit ? {} : null) });

test("빈 곳 판정", () => {
  expect(isBlankTarget(el(false))).toBe(true);
  expect(isBlankTarget(el(true))).toBe(false);
  expect(isBlankTarget(null)).toBe(false);
});

test("고정 상태 전환", () => {
  // 바구니 빈 곳 → 고정
  expect(nextPinned(false, true, true)).toBe(true);
  // 고정 중 바구니 안 빈 곳 → 그대로 고정
  expect(nextPinned(true, true, true)).toBe(true);
  // 고정 중 밖 단추·입력칸 → 그대로 고정
  expect(nextPinned(true, false, false)).toBe(true);
  // 고정 중 밖 빈 곳 → 풀림
  expect(nextPinned(true, false, true)).toBe(false);
  // 바구니 안 단추·카드 → 고정 안 됨
  expect(nextPinned(false, true, false)).toBe(false);
  // 고정 안 된 채 밖 빈 곳 → 그대로
  expect(nextPinned(false, false, true)).toBe(false);
});

test("끌기 끝의 click 은 무시", () => {
  const a = {}, b = {};
  expect(isRealClick({ t: a, x: 10, y: 10 }, { t: a, x: 12, y: 13 })).toBe(true);
  // 크기 조절·옮기기: 누른 곳과 뗀 곳이 다름
  expect(isRealClick({ t: a, x: 10, y: 10 }, { t: b, x: 10, y: 10 })).toBe(false);
  // 같은 요소라도 6px 넘게 움직임
  expect(isRealClick({ t: a, x: 10, y: 10 }, { t: a, x: 30, y: 10 })).toBe(false);
  expect(isRealClick(null, { t: a, x: 0, y: 0 })).toBe(false);
});
