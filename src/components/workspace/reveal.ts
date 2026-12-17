/**
 * 눌러서 펼친(켠) 것이 화면 밖에 있으면 부드럽게 스크롤해 보이게 한다. 이미 다 보이면 그대로.
 * 펼치는 애니메이션이 끝난 뒤(기본 0.35초) 크기를 잰다. 안쪽 스크롤 칸(작업대·창 몸통)과 페이지를 함께 움직인다.
 * 대상이 화면보다 크면 윗부분이 보이게 맞추고, 윗부분이 이미 화면 위쪽 절반 안에 있으면 움직이지 않는다.
 */
export function revealSoon(get: () => Element | null | undefined, delay = 350) {
  window.setTimeout(() => {
    const el = get();
    if (!(el instanceof HTMLElement)) return;
    const r = el.getBoundingClientRect(), vh = window.innerHeight;
    const tall = r.height > vh - 100;
    if (tall && r.top >= 64 && r.top < vh * 0.5) return;
    el.style.scrollMarginTop = "80px"; // 위에 붙어 있는 머리 줄(단계 탭) 밑으로
    el.style.scrollMarginBottom = "16px";
    el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: tall ? "start" : "nearest", inline: "nearest" });
  }, delay);
}

/**
 * 새로 생긴·바뀐 항목(12/17 사장님 「바구니에 추가되면 펼치면서 그 자리로 스크롤 + pulse」): delay 뒤(펼치는 애니메이션 끝) 그 항목이
 * 안쪽 스크롤 칸·페이지 밖이면 부드럽게 스크롤해 보이게 하고, 약 1초 pulse(테마 오렌지 테두리·배경 두 번 — globals.css .pulse-new).
 * margin = 위에 붙어 있는 머리 줄 높이(그 밑으로 보이게).
 */
export function pulseInto(target: Element | null | undefined | (() => Element | null | undefined), { delay = 0, margin = 80 }: { delay?: number; margin?: number } = {}) {
  window.setTimeout(() => {
    const el = typeof target === "function" ? target() : target; // 함수면 delay 뒤에 찾는다(방금 생긴 줄은 그다음 그림에 나타난다)
    if (!(el instanceof HTMLElement) || !el.isConnected) return;
    el.style.scrollMarginTop = `${margin}px`;
    el.style.scrollMarginBottom = "16px";
    el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest", inline: "nearest" });
    el.classList.remove("pulse-new");
    void el.offsetWidth; // 같은 항목이 다시 들어와도 처음부터 다시 깜빡이게
    el.classList.add("pulse-new");
    window.setTimeout(() => el.classList.remove("pulse-new"), 1300);
  }, delay);
}
