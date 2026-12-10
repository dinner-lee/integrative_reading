"use client";

import { motion, type PanInfo } from "motion/react";
import { useCallback, useState, type ReactNode } from "react";
import { springs } from "../motion";
import { clsx } from "../ui";
import "./dnd-paper.css";

/**
 * 포인터 드래그로 항목을 다른 통에 놓기.
 * - 손가락(포인터)에 1:1로 붙어 움직인다(브라우저 고스트 이미지 없음).
 * - 끄는 동안 지금 포인터 아래의 놓을 자리를 실시간으로 알려 준다.
 * - 놓으면 스프링으로 제자리(또는 새 자리)에 안착한다.
 */
export function useDragToDrop(onDrop: (itemId: string, targetId: string) => void) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const find = useCallback((info: PanInfo, itemId: string) => {
    const x = info.point.x - window.scrollX;
    const y = info.point.y - window.scrollY;
    for (const el of document.elementsFromPoint(x, y)) {
      const h = el as HTMLElement;
      // 끌고 있는 항목 자신(포인터 바로 아래)은 건너뛴다
      if (h.closest?.("[data-item]")?.getAttribute("data-item") === itemId) continue;
      const t = h.closest?.("[data-drop]");
      if (t) return t.getAttribute("data-drop");
    }
    return null;
  }, []);

  const handlers = useCallback(
    (itemId: string) => ({
      onDragStart: () => setDragging(itemId),
      onDrag: (_: unknown, info: PanInfo) => setOver(find(info, itemId)),
      onDragEnd: (_: unknown, info: PanInfo) => {
        const t = find(info, itemId);
        setDragging(null);
        setOver(null);
        if (t) onDrop(itemId, t);
      },
    }),
    [find, onDrop],
  );

  return { dragging, over, handlers };
}

export function DraggableItem({
  id,
  enabled,
  handlers,
  children,
  className,
  layoutId,
}: {
  id: string;
  enabled: boolean;
  handlers: ReturnType<ReturnType<typeof useDragToDrop>["handlers"]>;
  children: ReactNode;
  className?: string;
  layoutId?: string;
}) {
  return (
    <motion.li
      layout
      layoutId={layoutId}
      drag={enabled}
      dragSnapToOrigin
      dragMomentum={false}
      dragElastic={1}
      whileHover={enabled ? { y: -3, rotate: -0.4 } : undefined}
      whileDrag={{ scale: 1.04, rotate: 1.2, zIndex: 40 }}
      transition={{ ...springs.drop, layout: { type: "spring", bounce: 0.1, duration: 0.3 } }}
      data-item={id}
      className={clsx("relative", "paper-card", enabled && "paper-lift touch-none", className)}
      {...(enabled ? handlers : {})}
    >
      {children}
    </motion.li>
  );
}

/**
 * 놓을 자리 표시(모양은 dnd-paper.css). 색만이 아니라 테두리 모양·굵기도 다르다.
 * - 끄는 동안 놓을 수 있는 자리 전부: 점선 2px + 옅은 파랑 + 「여기에 놓기」
 * - 지금 놓으면 들어갈 한 곳(over): 실선 3px + 바깥 빛 + 살짝 커짐
 * - 놓을 수 없는 자리(valid=false): 흐리게
 */
export function dropClass(over: boolean, dragging = over, valid = true) {
  return !dragging ? "" : !valid ? "drop-muted" : over ? "drop-pulse drop-over" : "drop-pulse";
}
