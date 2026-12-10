/**
 * 시험용 반: 초대 코드 「88888」인 반 하나. 이 반 학생만 모둠을 스스로 만들고 지우고 옮겨 다닐 수 있다(권한은 서버에서 검사).
 * 스키마 칸을 늘리지 않으려고 코드로 구분한다. 지운 모둠은 완전히 지우지 않고 order 를 음수로 바꿔 숨긴다(되돌리기 가능).
 * 이 반은 연구 데이터 내보내기(교사 CSV)에서 빠진다. 반 만들기: scripts/make-sandbox.ts
 */
export const SANDBOX_CODE = "88888";
/** 「예시 채우기」가 넣은 글의 작성자 이름. 시험용 반에서는 이 이름으로 된 질문을 누구나 고치고 지울 수 있다 */
export const SEED_AUTHOR = "예시";
export const isSandbox = (c: { inviteCode: string }) => c.inviteCode === SANDBOX_CODE;
/** 숨긴(지운) 모둠 표시: order < 0. 원래 순서 n ↔ -(n+1) */
export const trashOrder = (order: number) => (order < 0 ? order : -(order + 1));
export const restoreOrder = (order: number) => (order < 0 ? -order - 1 : order);
/** SchoolAI 채팅방 주소인지(https 이고 schoolai.com 또는 그 하위 도메인). 맞으면 정리한 주소, 아니면 null. 모둠 방에 저장된 값도 그릴 때 다시 검사한다 */
export function schoolAiUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    const h = u.hostname.toLowerCase();
    return u.protocol === "https:" && !u.username && !u.password && (h === "schoolai.com" || h.endsWith(".schoolai.com")) ? u.href : null;
  } catch {
    return null;
  }
}
