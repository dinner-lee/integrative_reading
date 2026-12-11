"use client";

import { ExternalLink } from "lucide-react";
import { track } from "@/lib/client/logger";
import { clsx } from "../ui";

/**
 * 「원본 사이트로 이동」 — 자료가 보이는 곳 어디서나 같은 단추. 실제 출처 주소를 새 탭으로 연다.
 * 주소가 없는 자료(직접 등록·예시 가상 자료)는 흐리게 두고 「원본 주소가 없어요」를 띄운다(눌러도 아무 일 없음).
 */
export function SourceLink({ url, materialId, stage, className, dark, label = "원본 사이트로 이동" }: { url: string | null | undefined; materialId?: string; stage?: string; className?: string; dark?: boolean; label?: string }) {
  const base = clsx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[12.5px]", className);
  if (!url || !/^https?:\/\//i.test(url)) {
    return (
      <span role="link" aria-disabled="true" title="원본 주소가 없어요" data-testid="source-link-none" className={clsx(base, "cursor-not-allowed opacity-45", dark ? "text-gray-300" : "text-ink-3")}>
        {label} <ExternalLink size={12} aria-hidden />
      </span>
    );
  }
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" title={url} data-testid="source-link" onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); if (materialId) track("material.open_link", { materialId }, stage ? { stage } : undefined); }}
      className={clsx(base, "cursor-pointer font-medium", dark ? "text-[#f0a988] hover:bg-[#454552]" : "text-accent hover:bg-accent/10")}>
      {label} <ExternalLink size={12} aria-hidden />
    </a>
  );
}
