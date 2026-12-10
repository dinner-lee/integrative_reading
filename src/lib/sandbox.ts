/**
 * 시험용 반: 초대 코드 「88888」인 반 하나. 이 반 학생만 모둠을 스스로 만들고 지우고 옮겨 다닐 수 있다(권한은 서버에서 검사).
 * 스키마 칸을 늘리지 않으려고 코드로 구분한다. 지운 모둠은 완전히 지우지 않고 order 를 음수로 바꿔 숨긴다(되돌리기 가능).
 * 이 반은 연구 데이터 내보내기(교사 CSV)에서 빠진다. 반 만들기: scripts/make-sandbox.ts
 */
export const SANDBOX_CODE = "88888";
export const isSandbox = (c: { inviteCode: string }) => c.inviteCode === SANDBOX_CODE;
/** 숨긴(지운) 모둠 표시: order < 0. 원래 순서 n ↔ -(n+1) */
export const trashOrder = (order: number) => (order < 0 ? order : -(order + 1));
export const restoreOrder = (order: number) => (order < 0 ? -order - 1 : order);
