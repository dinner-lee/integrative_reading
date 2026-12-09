"use client";

import { CheckSquare, Eye, Pencil, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/client/api";
import { useToast } from "../toast";
import { Button, clsx } from "../ui";
import type { Material } from "./types";

type Menu = { x: number; y: number; m: Material } | null;

/** 끌어 고르기: 카드 넓이 중 네모와 겹친 넓이가 이 비율 이상일 때만 선택 */
export const MARQUEE_MIN_OVERLAP = 0.4;

/**
 * 자료 목록 여러 개 고르기·지우기 (자료 모으기 카드 · 2.0 자료 목록이 함께 쓴다).
 * 체크 ⇧클릭 = 범위, ⌘클릭 = 하나 켜고 끄기. 오른쪽 클릭 = 열기·고치기·고르기·지우기.
 * 빈 곳에서 끌면 네모가 카드 넓이의 40% 이상 덮은 것만 선택(⌘ 누르고 끌면 기존 선택에 더하기·빼기), 가장자리에서 자동 스크롤.
 * 지우기는 서버의 되살릴 수 있는 지우기(deletedAt) + 몇 초 동안 「되돌리기」.
 */
export function useMaterialSelect({
  list,
  canDelete,
  notify,
  onOpen,
  onEdit,
  onError,
}: {
  list: Material[];
  canDelete: (m: Material) => boolean;
  notify: () => void;
  onOpen?: (m: Material) => void;
  onEdit?: (m: Material) => void;
  onError: (msg: string | null) => void;
}) {
  const toast = useToast();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<Menu>(null);
  const [last, setLast] = useState<string | null>(null);
  const ids = list.filter(canDelete).map((m) => m.id);
  const sel = new Set([...picked].filter((id) => ids.includes(id)));
  const allOn = ids.length > 0 && sel.size === ids.length;

  function toggle(id: string, shift: boolean) {
    const next = new Set(sel);
    const on = !next.has(id);
    const a = ids.indexOf(id);
    const b = shift && last ? ids.indexOf(last) : -1;
    for (const k of b >= 0 ? ids.slice(Math.min(a, b), Math.max(a, b) + 1) : [id]) {
      if (on) next.add(k);
      else next.delete(k);
    }
    setLast(id);
    setPicked(next);
  }

  async function remove(targets: Material[]) {
    if (!targets.length) return;
    onError(null);
    const res = await Promise.allSettled(targets.map((m) => api(`/api/materials/${m.id}`, { method: "DELETE" })));
    const gone = targets.filter((_, i) => res[i].status === "fulfilled");
    const failed = res.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    if (failed) onError(`${targets.length - gone.length}개는 지우지 못했어요: ${(failed.reason as Error).message}`);
    setPicked((s) => new Set([...s].filter((id) => !gone.some((m) => m.id === id))));
    notify();
    if (!gone.length) return;
    toast({
      message: gone.length === 1 ? `‘${gone[0].title}’ 자료를 지웠어요.` : `자료 ${gone.length}개를 지웠어요.`,
      action: {
        label: "되돌리기",
        onClick: async () => {
          const back = await Promise.allSettled(gone.map((m) => api(`/api/materials/${m.id}/restore`, { method: "POST" })));
          const bad = back.filter((r) => r.status === "rejected").length;
          if (bad) onError(`${bad}개는 되돌리지 못했어요.`);
          notify();
        },
      },
    });
  }

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("pointerdown", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  // ── 끌어서 고르기(바탕화면처럼). 좌표는 영역(areaRef) 안쪽 내용 기준이라 창·영역이 굴러도 맞는다.
  const areaRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  function onAreaPointerDown(e: React.PointerEvent) {
    const el = areaRef.current;
    if (!el || e.button !== 0 || !ids.length || (e.target as HTMLElement).closest("[data-mat-id], button, a, input, label")) return;
    e.preventDefault();
    const toLocal = (cx: number, cy: number) => {
      const r = el.getBoundingClientRect();
      return { x: cx - r.left + el.scrollLeft, y: cy - r.top + el.scrollTop };
    };
    const start = toLocal(e.clientX, e.clientY);
    const base = new Set(sel);
    const add = e.metaKey || e.ctrlKey;
    let pt = { x: e.clientX, y: e.clientY };
    let raf = 0;
    const update = () => {
      const cur = toLocal(pt.x, pt.y);
      const b = { x: Math.min(start.x, cur.x), y: Math.min(start.y, cur.y), w: Math.abs(cur.x - start.x), h: Math.abs(cur.y - start.y) };
      setBox(b);
      const r = el.getBoundingClientRect();
      const hit = new Set<string>();
      el.querySelectorAll<HTMLElement>("[data-mat-id]").forEach((n) => {
        const id = n.dataset.matId!;
        if (!ids.includes(id)) return;
        const q = n.getBoundingClientRect();
        const x = q.left - r.left + el.scrollLeft;
        const y = q.top - r.top + el.scrollTop;
        const ow = Math.min(x + q.width, b.x + b.w) - Math.max(x, b.x);
        const oh = Math.min(y + q.height, b.y + b.h) - Math.max(y, b.y);
        if (ow > 0 && oh > 0 && ow * oh >= MARQUEE_MIN_OVERLAP * q.width * q.height) hit.add(id);
      });
      const next = add ? new Set(base) : new Set<string>();
      hit.forEach((id) => (add && base.has(id) ? next.delete(id) : next.add(id)));
      setPicked(next);
    };
    // 화면(또는 굴러가는 목록) 가장자리 40px 안이면 계속 굴린다
    const tick = () => {
      const edge = 40;
      const dy = pt.y < edge ? -14 : pt.y > window.innerHeight - edge ? 14 : 0;
      const r = el.getBoundingClientRect();
      const inner = el.scrollHeight > el.clientHeight ? (pt.y < r.top + edge ? -10 : pt.y > r.bottom - edge ? 10 : 0) : 0;
      if (inner) el.scrollTop += inner;
      else if (dy) window.scrollBy(0, dy);
      if (inner || dy) update();
      raf = requestAnimationFrame(tick);
    };
    const move = (ev: PointerEvent) => {
      pt = { x: ev.clientX, y: ev.clientY };
      update();
    };
    const up = () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setBox(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    raf = requestAnimationFrame(tick);
  }
  const areaProps = { ref: areaRef, onPointerDown: onAreaPointerDown, "data-testid": "material-area" };
  const areaBox: ReactNode = box ? (
    <div aria-hidden data-testid="marquee" className="pointer-events-none absolute z-20 rounded-sm border border-accent bg-accent/15" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />
  ) : null;

  /** 카드·줄에 붙이는 것: 오른쪽 클릭 메뉴, ⌘/⇧ 클릭으로 고르기 */
  const itemProps = (m: Material) => ({
    "data-mat-id": m.id,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      setMenu({ x: Math.min(e.clientX, window.innerWidth - 200), y: Math.min(e.clientY, window.innerHeight - 190), m });
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (!(e.metaKey || e.ctrlKey || e.shiftKey) || !canDelete(m) || (e.target as HTMLElement).closest("input[type=checkbox]")) return;
      e.preventDefault();
      e.stopPropagation();
      toggle(m.id, e.shiftKey);
    },
  });

  const checkbox = (m: Material) =>
    canDelete(m) ? (
      <input
        type="checkbox"
        className="cursor-pointer"
        aria-label={`${m.title} 고르기`}
        checked={sel.has(m.id)}
        onChange={(e) => toggle(m.id, (e.nativeEvent as MouseEvent).shiftKey)}
      />
    ) : null;

  const toolbar: ReactNode = ids.length ? (
    <div className="flex flex-wrap items-center gap-3 text-sm text-ink-2" data-testid="material-select-bar">
      <label className="flex cursor-pointer items-center gap-2">
        <input type="checkbox" aria-label="모두 선택" checked={allOn} onChange={() => setPicked(allOn ? new Set() : new Set(ids))} />
        모두 선택
      </label>
      {sel.size ? (
        <>
          <span>
            <b className="text-ink">{sel.size}개</b> 골랐어요
          </span>
          <Button size="sm" variant="danger" onClick={() => remove(list.filter((m) => sel.has(m.id)))}>
            <Trash2 size={14} /> 선택 삭제
          </Button>
        </>
      ) : (
        <span className="text-[12px] text-ink-3">빈 곳을 끌어 네모로 · ⇧ 범위 · ⌘ 하나씩 · 오른쪽 클릭 메뉴</span>
      )}
    </div>
  ) : null;

  const item = (icon: ReactNode, label: string, run: () => void, danger?: boolean) => (
    <button
      type="button"
      role="menuitem"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => {
        setMenu(null);
        run();
      }}
      className={clsx("flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-paper-2", danger && "text-bad")}
    >
      {icon}
      {label}
    </button>
  );

  const menuEl: ReactNode = menu ? (
    <div role="menu" className="fixed z-[80] w-48 rounded-xl border border-line bg-surface p-1 shadow-lg" style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
      {onOpen ? item(<Eye size={14} />, "열기", () => onOpen(menu.m)) : null}
      {onEdit && canDelete(menu.m) ? item(<Pencil size={14} />, "고치기", () => onEdit(menu.m)) : null}
      {canDelete(menu.m) ? item(<CheckSquare size={14} />, sel.has(menu.m.id) ? "선택 해제" : "선택", () => toggle(menu.m.id, false)) : null}
      {canDelete(menu.m)
        ? sel.size > 1 && sel.has(menu.m.id)
          ? item(<Trash2 size={14} />, `선택한 ${sel.size}개 지우기`, () => remove(list.filter((m) => sel.has(m.id))), true)
          : item(<Trash2 size={14} />, "지우기", () => remove([menu.m]), true)
        : null}
    </div>
  ) : null;

  return { sel, toggle, remove, itemProps, checkbox, toolbar, menuEl, areaProps, areaBox };
}
