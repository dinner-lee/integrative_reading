export const STUDENT_ID_MESSAGE = "학번 5자리와 이름을 붙여 써 주세요. 예: 20610홍길동";

export function normalizeJoinName(value: string, requireId: boolean): string | null {
  if (requireId) {
    const name = value.replace(/\s+/g, "");
    return /^[0-9]{5}[가-힣a-zA-Z]{2,10}$/.test(name) ? name : null;
  }
  const name = value.trim();
  return name.length >= 1 && name.length <= 20 ? name.replace(/\s+/g, " ") : null;
}
