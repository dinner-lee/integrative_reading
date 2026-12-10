"use client";

import { Check } from "lucide-react";
import { clsx } from "../../ui";

// 고른 조각의 채움 색(흰 글자 대비 4.5:1 이상, 밝은·어두운 화면 공통)
const FILL: Record<string, string> = { use: "bg-[#1a7f4b]", other: "bg-[#2563c9]", more: "bg-[#b45309]" };

/**
 * 문장을 바구니 셋 중 하나로 분류하는 단추: 「분류」 라벨 + 이어 붙은 조각 3개.
 * 고른 조각은 색 채움 + ✓. 고른 조각을 한 번 더 누르면 분류가 풀린다(풀기는 onPick을 받는 쪽이 처리).
 */
export function BasketPicker<B extends string>({ options, value, onPick, dark, small }: { options: readonly { key: B; label: string }[]; value: B | undefined; onPick: (b: B) => void; dark?: boolean; small?: boolean }) {
  return (
    <span role="group" aria-label="셋 중 하나로 분류" data-testid="basket-picker" className="inline-flex max-w-full flex-wrap items-center gap-1.5">
      <span className={clsx("shrink-0 font-semibold", small ? "text-[11px]" : "text-[12px]", dark ? "text-gray-300" : "text-ink-3")}>분류</span>
      <span className={clsx("inline-flex overflow-hidden rounded-full border divide-x", dark ? "divide-[#6b6b78] border-[#6b6b78]" : "divide-line-strong border-line-strong")}>
        {options.map((o) => {
          const on = value === o.key;
          const name = o.label.replace(/^\S+\s+/, ""); // 앞 그림 글자는 뺀다(✓와 겹쳐 보여서)
          return (
            <button
              key={o.key}
              type="button"
              aria-pressed={on}
              title={on ? "한 번 더 누르면 분류가 풀려요" : `「${name}」(으)로 분류`}
              onClick={() => onPick(o.key)}
              className={clsx(
                "flex cursor-pointer items-center gap-0.5 whitespace-nowrap transition-colors duration-200",
                small ? "px-2 py-0.5 text-[11.5px]" : "px-2.5 py-1 text-[12.5px]",
                on ? clsx(FILL[o.key] ?? "bg-accent", "font-semibold text-white") : dark ? "text-gray-200 hover:bg-[#454552]" : "text-ink-2 hover:bg-paper-2 hover:text-ink",
              )}
            >
              {on ? <Check size={small ? 11 : 12} strokeWidth={3} aria-hidden /> : null}
              {name}
            </button>
          );
        })}
      </span>
    </span>
  );
}
