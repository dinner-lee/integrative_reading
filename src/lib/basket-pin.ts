/**
 * 문장 바구니 「펼침 고정」(12/17 사장님): 바구니 빈 곳을 한 번 누르면 마우스가 나가도 펼친 채,
 * 그 뒤 바구니 밖의 빈 곳(단추·입력칸·카드 같은 눌리는 것이 아닌 곳)을 누르면 풀려 절반으로 내려간다.
 */
const PRESSABLE = "button,a[href],input,textarea,select,label,summary,li,[role=button],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=slider],[contenteditable=''],[contenteditable=true],[draggable=true],[tabindex]:not([tabindex='-1'])";

type El = { closest(sel: string): unknown } | null;

/** 누른 곳이 눌리는 것(단추·입력칸·카드 등) 안이 아닌 빈 곳인지 */
export function isBlankTarget(t: El): boolean {
  return !!t && typeof t.closest === "function" && !t.closest(PRESSABLE);
}

/** 한 번 누른 뒤의 고정 상태. inside = 바구니 안을 눌렀나, blank = 빈 곳을 눌렀나 */
export function nextPinned(pinned: boolean, inside: boolean, blank: boolean): boolean {
  if (!blank) return pinned;
  return inside ? true : false;
}

/** 끌기(크기 조절·옮기기·카드 끌어 넣기) 끝에 생기는 click 은 누른 것이 아니다 — 누른 곳·뗀 곳이 같고 6px 안에서만 진짜 누름 */
export function isRealClick(down: { t: unknown; x: number; y: number } | null, up: { t: unknown; x: number; y: number }): boolean {
  return !!down && down.t === up.t && Math.hypot(up.x - down.x, up.y - down.y) <= 6;
}
