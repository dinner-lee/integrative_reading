"use client";

import { Check, ChevronDown, GripVertical } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { Collapse, clsx } from "../../ui";
import { DraggableItem, type useDragToDrop } from "../dnd";
import type { Material } from "../types";
import { BASKETS, PREFIX, parse, type Item } from "./Analyze2Stage";

/** 분석하기 2.0 바구니(내 기록)를 읽기만 한다. key = 「basket2:자료:문장」 */
export function useBasketItems(enabled: boolean) {
  const [items, setItems] = useState<[string, Item][]>([]);
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    let active = true;
    const load = () => api<{ answers: Record<string, string> }>("/api/reflection")
      .then((r) => { if (active) setItems(Object.entries(r.answers ?? {}).flatMap(([k, v]) => (k.startsWith(PREFIX) && parse(v) ? [[k, parse(v)!] as [string, Item]] : []))); })
      .catch((error) => { console.error("문장 재료 바구니를 불러오지 못했어요", error); });
    load();
    const changed = () => { clearTimeout(timer); timer = setTimeout(load, 300); };
    window.addEventListener("basket:changed", changed);
    return () => { active = false; clearTimeout(timer); window.removeEventListener("basket:changed", changed); };
  }, [enabled]);
  return items;
}

/** 조직하기 왼쪽: 「쓸 근거」 문장 카드, 「다른 관점」·「더 알아볼 것」은 접힌 보조 칸 */
export function BasketCards({ items, byId, placed, canEdit, dnd, onOpen }: { items: [string, Item][]; byId: Map<string, Material>; placed: (key: string) => boolean; canEdit: boolean; dnd: ReturnType<typeof useDragToDrop>; onOpen: (m: Material) => void }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <>
      {BASKETS.map((b) => {
        const list = items.filter(([, it]) => it.basket === b.key && byId.has(it.materialId));
        if (!list.length) return null;
        const main = b.key === "use";
        const cards = (
          <ul className="space-y-1.5">
            {list.map(([key, it]) => {
              const m = byId.get(it.materialId)!;
              const done = placed(key);
              return (
                <DraggableItem key={key} id={key} enabled={canEdit} handlers={dnd.handlers(key)} className={clsx("flex gap-2 rounded-xl border-l-4 px-3 py-2 text-sm", b.tone, canEdit && "cursor-grab active:cursor-grabbing", done ? "text-ink-3" : "card-sm")}>
                  {canEdit ? <GripVertical size={14} className="mt-0.5 shrink-0 text-ink-3/70" aria-hidden /> : null}
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-3" title={it.sentence}>{it.sentence}</p>
                    <button onClick={() => onOpen(m)} onPointerDown={(e) => e.stopPropagation()} className="mt-1 block max-w-full truncate text-left text-xs text-ink-3 hover:text-accent">
                      {m.title} · {it.sentenceNumber}번 문장
                    </button>
                    {it.why ? <p className="mt-1 text-xs text-ink-2">왜: {it.why}</p> : null}
                  </div>
                  {done ? <Check size={14} className="mt-0.5 shrink-0 text-ok" aria-label="개요에 넣음" /> : null}
                </DraggableItem>
              );
            })}
          </ul>
        );
        return (
          <div key={b.key}>
            {main ? (
              <p className="mb-1.5 text-[13px] font-semibold text-ink-2">{b.label} {list.length}</p>
            ) : (
              <button onClick={() => setOpen((o) => ({ ...o, [b.key]: !o[b.key] }))} className="mb-1.5 flex w-full items-center gap-1 text-left text-[13px] font-semibold text-ink-3 hover:text-ink-2" aria-expanded={!!open[b.key]}>
                <ChevronDown size={14} className={clsx("transition-transform", !open[b.key] && "-rotate-90")} /> {b.label} {list.length}
              </button>
            )}
            {main ? cards : <Collapse open={!!open[b.key]}>{cards}</Collapse>}
          </div>
        );
      })}
    </>
  );
}
