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
