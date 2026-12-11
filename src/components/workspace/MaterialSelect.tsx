"use client";

import { CheckSquare, Copy, ExternalLink, Eye, LocateFixed, Pencil, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client/api";
import { useToast } from "../toast";
import { Button, clsx } from "../ui";
import type { Material } from "./types";

type Menu = { x: number; y: number; m: Material } | null;

/** 끌어 고르기: 카드 넓이 중 네모와 겹친 넓이가 이 비율 이상일 때만 선택 */
export const MARQUEE_MIN_OVERLAP = 0.4;

/**
 * 자료 목록 여러 개 고르기·지우기 (자료 모으기 카드 · 2.0 자료 목록이 함께 쓴다).
 * 체크 ⇧클릭 = 범위, ⌘클릭 = 하나 켜고 끄기. 오른쪽 클릭(터치는 길게 누르기) = 본문 열기·수정·복제·출처 링크·카드로 가기·선택·삭제.
 * 메뉴가 열려 있으면 글자 단축키·↑↓·Enter·Esc. 고른 묶음 안의 자료에서 열면 복제·삭제는 묶음 전체에.
 * 이 단계 화면의 빈 곳(본문 좌우 여백 포함)에서 끌면 네모가 카드 넓이의 40% 이상 덮은 것만 선택(⌘ 누르고 끌면 기존 선택에 더하기·빼기), 가장자리에서 자동 스크롤.
 * 지우기는 서버의 되살릴 수 있는 지우기(deletedAt) + 몇 초 동안 「되돌리기」.
 */
export function useMaterialSelect({
  list,
  canDelete,
  notify,
  onOpen,
  onEdit,
  onJump,
  canAdd = false,
  onError,
}: {
  list: Material[];
  canDelete: (m: Material) => boolean;
  notify: () => void;
  onOpen?: (m: Material) => void;
  onEdit?: (m: Material) => void;
  /** 「카드로 가기」(오른쪽 창 목록에서 연 메뉴용) */
  onJump?: (m: Material) => void;
  /** 복제(새 자료로 추가)를 해도 되는지 */
  canAdd?: boolean;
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

  /** 복제: 같은 내용으로 새 자료를 만든다(제목 뒤 「(사본)」). 그림 주소는 등록 양식에 없는 값이라 빠진다 */
  async function duplicate(targets: Material[]) {
    if (!targets.length) return;
    onError(null);
    const res = await Promise.allSettled(targets.map((m) => api("/api/materials", { method: "POST", json: {
      isOnline: m.isOnline, mediaType: m.mediaType, title: `${m.title} (사본)`.slice(0, 200), url: m.url, source: m.source, publishedAt: m.publishedAt,
      content: m.content, note: m.note, inputMethod: m.inputMethod, fileName: m.fileName, extractedChars: m.extractedChars,
    } })));
    const ok = res.filter((r) => r.status === "fulfilled").length;
    const failed = res.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    if (failed) onError(`${targets.length - ok}개는 복제하지 못했어요: ${(failed.reason as Error).message}`);
    notify();
    if (ok) toast({ message: ok === 1 ? `‘${targets[0].title}’ 자료를 복제했어요.` : `자료 ${ok}개를 복제했어요.` });
  }

  // 메뉴 항목(단축키 글자 포함). 고른 묶음 안의 자료에서 열면 복제·삭제는 묶음 전체에
  type Item = { key: string; keys: string[]; icon: ReactNode; label: string; run: () => void; danger?: boolean; off?: string };
  const items: Item[] = [];
  if (menu) {
    const m = menu.m;
    const group = sel.size > 1 && sel.has(m.id) ? list.filter((x) => sel.has(x.id)) : null;
    if (onOpen) items.push({ key: "O", keys: ["o"], icon: <Eye size={14} />, label: "본문 열기", run: () => onOpen(m) });
    if (onEdit && canDelete(m)) items.push({ key: "E", keys: ["e"], icon: <Pencil size={14} />, label: "수정", run: () => onEdit(m) });
    if (canAdd) items.push({ key: "D", keys: ["d"], icon: <Copy size={14} />, label: group ? `선택한 ${group.length}개 복제` : "복제", run: () => duplicate(group ?? [m]) });
    items.push({ key: "L", keys: ["l"], icon: <ExternalLink size={14} />, label: "원본 사이트로 이동", run: () => { if (m.url) window.open(m.url, "_blank", "noopener,noreferrer"); }, off: m.url ? undefined : "원본 주소가 없어요" });
    if (onJump) items.push({ key: "G", keys: ["g"], icon: <LocateFixed size={14} />, label: "카드로 가기", run: () => onJump(m) });
    if (canDelete(m)) items.push({ key: "S", keys: ["s"], icon: <CheckSquare size={14} />, label: sel.has(m.id) ? "선택 해제" : "선택", run: () => toggle(m.id, false) });
    if (canDelete(m)) items.push({ key: "⌫", keys: ["backspace", "delete"], icon: <Trash2 size={14} />, label: group ? `선택한 ${group.length}개 삭제` : "삭제", run: () => remove(group ?? [m]), danger: true });
  }
  const [active, setActive] = useState(0);
  const itemsRef = useRef(items);
  useEffect(() => { itemsRef.current = items; });
  const activeRef = useRef(active);
  useEffect(() => { activeRef.current = active; });

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      const list = itemsRef.current;
      const k = e.key.toLowerCase();
      const go = (i: number) => { e.preventDefault(); close(); list[i]?.run(); };
      if (k === "escape") { e.preventDefault(); close(); }
      else if (k === "arrowdown" || k === "arrowup") { e.preventDefault(); setActive((a) => (a + (k === "arrowdown" ? 1 : -1) + list.length) % list.length); }
      else if (k === "enter") go(activeRef.current);
      else if (!e.metaKey && !e.ctrlKey && !e.altKey) { const i = list.findIndex((it) => it.keys.includes(k)); if (i >= 0) go(i); }
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  // ── 끌어서 고르기(바탕화면처럼). 이 단계 화면 어디든 빈 곳(본문 좌우 여백 포함)에서 시작한다.
  // 네모는 화면(viewport) 좌표로 그리고, 카드 판정도 화면 좌표로 한다(40% 기준 그대로).
  const areaRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  function onPagePointerDown(e: PointerEvent) {
    const el = areaRef.current;
    const t = e.target as HTMLElement | null;
    if (!el || !t || e.button !== 0 || !ids.length || !el.getBoundingClientRect().height) return;
    // 빈 곳만: 눌리는 것·카드·끌기 항목·안내 말풍선·창 위, 글자 바로 위는 제외
    if (t.closest("[data-mat-id], [data-item], button, a, input, textarea, select, label, [contenteditable=true], [role=menu], [role=dialog], aside, header, nav")) return;
    if ([...t.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim())) return;
    e.preventDefault();
    const inner = el.contains(t);
    const st0 = el.scrollTop;
    const start = { x: e.clientX + window.scrollX, y: e.clientY + window.scrollY };
    const base = new Set(sel);
    const add = e.metaKey || e.ctrlKey;
    let pt = { x: e.clientX, y: e.clientY };
    let raf = 0;
    const update = () => {
      // 시작점은 문서에 붙어 있다(창이 구르면 같이 움직임). 목록 안에서 시작했으면 목록 스크롤도 따라간다.
      const sx = start.x - window.scrollX;
      const sy = start.y - window.scrollY - (inner ? el.scrollTop - st0 : 0);
      const b = { x: Math.min(sx, pt.x), y: Math.min(sy, pt.y), w: Math.abs(pt.x - sx), h: Math.abs(pt.y - sy) };
      setBox(b);
      const hit = new Set<string>();
      el.querySelectorAll<HTMLElement>("[data-mat-id]").forEach((n) => {
        const id = n.dataset.matId!;
        if (!ids.includes(id)) return;
        const q = n.getBoundingClientRect();
        const ow = Math.min(q.right, b.x + b.w) - Math.max(q.left, b.x);
        const oh = Math.min(q.bottom, b.y + b.h) - Math.max(q.top, b.y);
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
      const inList = pt.x >= r.left && pt.x <= r.right && el.scrollHeight > el.clientHeight;
      const di = inList ? (pt.y < r.top + edge && pt.y > r.top - edge ? -10 : pt.y > r.bottom - edge && pt.y < r.bottom + edge ? 10 : 0) : 0;
      if (di) el.scrollTop += di;
      else if (dy) window.scrollBy(0, dy);
      if (di || dy) update();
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
  const downRef = useRef(onPagePointerDown);
  useEffect(() => {
    downRef.current = onPagePointerDown;
  });
  useEffect(() => {
    const h = (e: PointerEvent) => downRef.current(e);
    window.addEventListener("pointerdown", h);
    return () => window.removeEventListener("pointerdown", h);
  }, []);
  const areaProps = { ref: areaRef, "data-testid": "material-area" };
  const areaBox: ReactNode = box
    ? createPortal(
        <div aria-hidden data-testid="marquee" className="pointer-events-none fixed z-[70] rounded-sm border border-accent bg-accent/15" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />,
        document.body,
      )
    : null;

  const openMenu = (x: number, y: number, m: Material) => {
    setActive(0);
    setMenu({ x: Math.max(4, Math.min(x, window.innerWidth - 232)), y: Math.max(4, Math.min(y, window.innerHeight - 290)), m });
  };
  const press = useRef<{ t: number; x: number; y: number } | null>(null);
  /** 오른쪽 클릭 메뉴 + 터치 길게 누르기(0.5초). 카드 말고 다른 곳(오른쪽 창 목록 등)에도 붙인다 */
  const menuProps = (m: Material) => ({
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      openMenu(e.clientX, e.clientY, m);
    },
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType !== "touch") return;
      const { clientX: x, clientY: y } = e;
      press.current = { x, y, t: window.setTimeout(() => {
        press.current = null;
        openMenu(x, y, m);
        // 길게 누른 뒤 따라오는 클릭(열기 등)은 삼킨다
        const kill = (ev: MouseEvent) => { ev.stopPropagation(); ev.preventDefault(); };
        window.addEventListener("click", kill, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", kill, true), 400);
      }, 500) };
    },
    onPointerMove: (e: React.PointerEvent) => { if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 8) { clearTimeout(press.current.t); press.current = null; } },
    onPointerUp: () => { if (press.current) { clearTimeout(press.current.t); press.current = null; } },
  });

  /** 카드·줄에 붙이는 것: 오른쪽 클릭 메뉴, ⌘/⇧ 클릭으로 고르기 */
  const itemProps = (m: Material) => ({
    "data-mat-id": m.id,
    ...menuProps(m),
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

  const menuEl: ReactNode = menu ? (
    <div role="menu" aria-label={`${menu.m.title} 메뉴`} data-testid="material-menu" className="fixed z-[80] w-56 rounded-xl border border-line bg-surface p-1 shadow-lg" style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
      {items.map((it, i) => (
        <button
          key={it.label}
          type="button"
          role="menuitem"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseEnter={() => setActive(i)}
          title={it.off}
          aria-disabled={!!it.off}
          onClick={() => {
            setMenu(null);
            it.run();
          }}
          className={clsx("flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm", i === active ? "bg-paper-2" : "hover:bg-paper-2", it.danger && "text-bad", it.off && "cursor-not-allowed opacity-45")}
        >
          {it.icon}
          <span className="min-w-0 flex-1 truncate">{it.label}</span>
          <kbd className="rounded border border-line px-1 font-mono text-[10.5px] text-ink-3">{it.key}</kbd>
        </button>
      ))}
    </div>
  ) : null;

  return { sel, toggle, remove, duplicate, menuProps, itemProps, checkbox, toolbar, menuEl, areaProps, areaBox };
}
