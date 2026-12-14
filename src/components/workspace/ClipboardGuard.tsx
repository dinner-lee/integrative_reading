"use client";

import { useEffect, useState } from "react";

/**
 * 학생 작업 공간 복사·붙여넣기 지킴이.
 * - 안에서 복사·잘라내기 → 진짜 글은 「사이트 클립보드」(sessionStorage)에, 시스템 클립보드엔 안내 문구만.
 * - 붙여넣기 → 안내 문구면 저장해 둔 글을 넣고, 바깥 글·그림·끌어 놓기는 막는다.
 * - 자료 등록(자료·논문 양식, 뉴스·키워드 불러오기)은 예외: 바깥 글을 그대로 붙여 넣을 수 있다.
 * 끄려면 CLIPBOARD_GUARD_ON 을 false 로.
 */
export const CLIPBOARD_GUARD_ON = true;
export const SITE_CLIP_NOTICE = "(엮어쓰기 안에서만 붙여넣을 수 있어요)";
const BLOCK_MSG = "바깥 글은 붙여넣을 수 없어요. 직접 써 주세요.";
const KEY = "siteClipboard";
/** 바깥 글을 그대로 붙여 넣어도 되는 곳(자료 등록·불러오기) */
const ALLOW = "[data-allow-external-paste], form[data-paper-form], [data-testid='news-search'], [data-testid='keyword-import']";

type Clip = { text: string; html?: string; at: number };

function save(text: string, html?: string) {
  const clip: Clip = { text, html, at: Date.now() };
  mem = clip;
  try { sessionStorage.setItem(KEY, JSON.stringify(clip)); } catch { /* 메모리 값으로 충분 */ }
}
let mem: Clip | null = null;
/** 사이트 클립보드(앱 안 「📋 복사」·⌘C 로 넣은 글) — 문장 쓰기 칸의 「붙여넣기」 말풍선이 쓴다 */
export const readSiteClip = () => load();
function load(): Clip | null {
  if (mem) return mem;
  try { const raw = sessionStorage.getItem(KEY); return raw ? (JSON.parse(raw) as Clip) : null; } catch { return null; }
}

function editableOf(t: EventTarget | null): HTMLElement | null {
  const el = t instanceof Element ? t : t instanceof Node ? t.parentElement : null;
  if (!el) return null;
  const field = el.closest("input, textarea, [contenteditable='true'], [contenteditable='']") as HTMLElement | null;
  if (!field) return null;
  if (field instanceof HTMLInputElement && !/^(text|search|url|email|tel|number|password|)$/.test(field.type)) return null;
  return field;
}
const allowed = (t: EventTarget | null) => (t instanceof Element ? t : t instanceof Node ? t.parentElement : null)?.closest(ALLOW) != null;

function selectedText(field: HTMLElement | null): { text: string; html?: string } {
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    const { selectionStart: s, selectionEnd: e } = field;
    return { text: s != null && e != null ? field.value.slice(s, e) : "" };
  }
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return { text: "" };
  const box = document.createElement("div");
  box.appendChild(sel.getRangeAt(0).cloneContents());
  return { text: sel.toString(), html: box.innerHTML };
}

let reinjecting = false;
function insertInto(field: HTMLElement, clip: Clip) {
  field.focus();
  if (field.isContentEditable) {
    // 편집기(Tiptap/ProseMirror·Liveblocks 등) 자기 붙여넣기 처리를 그대로 쓰도록 글을 바꿔 끼운 붙여넣기를 다시 보낸다.
    const dt = new DataTransfer();
    dt.setData("text/plain", clip.text);
    if (clip.html) dt.setData("text/html", clip.html);
    const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
    reinjecting = true;
    try { field.dispatchEvent(ev); } finally { reinjecting = false; }
    if (ev.defaultPrevented) return;
  }
  // input·textarea(또는 붙여넣기를 직접 처리하지 않는 편집칸): 되돌리기가 살아 있는 insertText
  document.execCommand("insertText", false, clip.text);
}

export function ClipboardGuard() {
  const [bubble, setBubble] = useState<{ x: number; y: number; key: number } | null>(null);

  useEffect(() => {
    if (!CLIPBOARD_GUARD_ON) return;
    let hideT = 0;
    const warn = (target: EventTarget | null) => {
      const el = target instanceof Element ? target : document.activeElement;
      const r = el?.getBoundingClientRect();
      setBubble({ x: r ? r.left + Math.min(r.width / 2, 160) : window.innerWidth / 2, y: r ? Math.max(8, r.top - 8) : 80, key: Date.now() });
      window.clearTimeout(hideT);
      hideT = window.setTimeout(() => setBubble(null), 2600);
    };

    // 복사·잘라내기: 편집기가 먼저 처리하게 두고(버블 단계) 마지막에 바꿔 쓴다.
    const onCopy = (e: ClipboardEvent) => {
      if (!e.clipboardData) return;
      const field = editableOf(e.target) ?? editableOf(document.activeElement);
      let text = "", html: string | undefined;
      if (e.defaultPrevented) {
        // 편집기가 직접 클립보드에 썼다 → 그 값을 가져온다
        text = e.clipboardData.getData("text/plain");
        html = e.clipboardData.getData("text/html") || undefined;
      } else {
        ({ text, html } = selectedText(field));
        if (e.type === "cut" && text && field) document.execCommand("delete");
      }
      if (!text) return;
      save(text, html);
      e.clipboardData.clearData();
      e.clipboardData.setData("text/plain", SITE_CLIP_NOTICE);
      e.preventDefault();
    };

    // 붙여넣기: 편집기보다 먼저(캡처 단계) 가로챈다.
    const onPaste = (e: ClipboardEvent) => {
      if (reinjecting) return;
      const field = editableOf(e.target);
      if (!field) return;
      const dt = e.clipboardData;
      const text = dt?.getData("text/plain") ?? "";
      if (text.trim() === SITE_CLIP_NOTICE) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const clip = load();
        if (clip?.text) insertInto(field, clip);
        return;
      }
      if (allowed(e.target)) return;
      if (!text && !dt?.files.length && !dt?.types.length) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      warn(field);
    };

    // 끌어 놓기: 사이트 안에서 시작한 끌기만 허용
    let innerDrag = false;
    const onDragStart = () => { innerDrag = true; };
    const onDragEnd = () => { innerDrag = false; };
    const onDrop = (e: DragEvent) => {
      const wasInner = innerDrag;
      innerDrag = false;
      if (wasInner || allowed(e.target) || !editableOf(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      warn(e.target);
    };

    // 사이트 안 「복사」 단추(navigator.clipboard.writeText)도 같은 규칙으로
    const cb = navigator.clipboard;
    const origWrite = cb?.writeText;
    if (cb && origWrite) cb.writeText = (t: string) => { save(t); return origWrite.call(cb, SITE_CLIP_NOTICE); };

    window.addEventListener("copy", onCopy);
    window.addEventListener("cut", onCopy);
    window.addEventListener("paste", onPaste, true);
    window.addEventListener("dragstart", onDragStart, true);
    window.addEventListener("dragend", onDragEnd, true);
    window.addEventListener("drop", onDrop, true);
    return () => {
      window.clearTimeout(hideT);
      if (cb && origWrite) cb.writeText = origWrite;
      window.removeEventListener("copy", onCopy);
      window.removeEventListener("cut", onCopy);
      window.removeEventListener("paste", onPaste, true);
      window.removeEventListener("dragstart", onDragStart, true);
      window.removeEventListener("dragend", onDragEnd, true);
      window.removeEventListener("drop", onDrop, true);
    };
  }, []);

  if (!bubble) return null;
  return (
    <div
      key={bubble.key}
      role="status"
      aria-live="polite"
      data-testid="clip-guard-bubble"
      className="pointer-events-none fixed z-[90] -translate-x-1/2 -translate-y-full rounded-lg bg-bad px-3 py-1.5 text-[13px] font-semibold text-white shadow-lg"
      style={{ left: bubble.x, top: bubble.y }}
    >
      {BLOCK_MSG}
    </div>
  );
}
