"use client";

import { ExternalLink, MessageCircle, X } from "lucide-react";
import { useEffect, useState, type PointerEvent as RPointerEvent } from "react";
import { schoolAiUrl } from "@/lib/sandbox";
import { clsx } from "../ui";
import { useMutation, useStorage } from "./live";
import { useFloatDrag } from "./useFloatDrag";

/*
 * 시험용 반(88888)만: 모둠이 함께 쓰는 SchoolAI 채팅방을 옆 패널(iframe)로 띄운다.
 * 주소는 모둠 방 Storage 의 schoolaiUrl(⚙ 설정에서 넣음). 그릴 때도 schoolAiUrl 로 다시 검사한다.
 * 패널은 StageShell 바깥(모둠 방 안)에 있어 단계를 옮겨도 iframe 이 다시 불러지지 않고, 닫아도 한 번 연 iframe 은 살려 둔다.
 * 한계: 학교 브라우저가 제3자 쿠키를 막으면 iframe 안에서 SchoolAI 로그인이 안 될 수 있다 → 「새 탭에서 열기」를 늘 둔다.
 */

const W_KEY = "schoolai:w";
const clampW = (w: number) => Math.round(Math.min(Math.max(w, 320), Math.max(320, Math.min(900, window.innerWidth - 80))));

/** ⚙ 설정 › 시험용 반 안: 주소 넣기·지우기 */
export function SchoolAiSetting() {
  const saved = useStorage((root) => root.schoolaiUrl ?? "");
  const [text, setText] = useState(saved);
  const [err, setErr] = useState<string | null>(null);
  const save = useMutation(({ storage }, url: string | null) => {
    if (url) storage.set("schoolaiUrl", url);
    else storage.delete("schoolaiUrl");
  }, []);
  const submit = () => {
    setErr(null);
    if (!text.trim()) return save(null);
    const url = schoolAiUrl(text);
    if (!url) return setErr("https://…schoolai.com/ 으로 시작하는 주소만 넣을 수 있어요.");
    setText(url);
    save(url);
  };
  return (
    <div className="mt-2 border-t border-line px-1 pt-2">
      <label className="mb-1 block text-[13px] font-semibold" htmlFor="schoolai-url">💬 SchoolAI 채팅방 주소(모둠 함께)</label>
      <div className="flex gap-1.5">
        <input
          id="schoolai-url"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder="https://student.schoolai.com/…"
          className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1.5 text-[13px]"
        />
        <button type="button" onClick={submit} title="저장하면 모둠 모두에게 💬 SchoolAI 단추가 생겨요" className="pressable cursor-pointer rounded-lg bg-primary px-3 text-[13px] font-semibold text-on-primary">
          저장
        </button>
      </div>
      {err ? <p className="mt-1 text-[12px] text-bad">{err}</p> : saved ? <p className="mt-1 truncate text-[12px] text-ink-3" title={saved}>저장됨 · 비우고 저장하면 단추가 사라져요</p> : null}
    </div>
  );
}

/** 오른쪽 아래 「💬 SchoolAI」 단추 + 오른쪽 패널 */
export function SchoolAiPanel() {
  const raw = useStorage((root) => root.schoolaiUrl ?? "");
  const url = schoolAiUrl(raw);
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false); // 한 번 열면 iframe 을 계속 둔다(닫았다 열어도 다시 안 불러옴)
  const [w, setW] = useState(420);
  const [bAttach, b] = useFloatDrag("schoolai-btn");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 브라우저에 기억한 폭 불러오기
    try { const v = Number(localStorage.getItem(W_KEY)); if (v) setW(clampW(v)); } catch { /* 저장소가 막혀도 기본 폭 */ }
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // 왼쪽 가장자리를 끌어 폭 조절
  const onResize = (e: RPointerEvent) => {
    e.preventDefault();
    const sx = e.clientX, sw = w;
    let last = sw;
    document.documentElement.style.userSelect = "none";
    const move = (ev: PointerEvent) => setW((last = clampW(sw - (ev.clientX - sx))));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.documentElement.style.userSelect = "";
      try { localStorage.setItem(W_KEY, String(last)); } catch { /* 무시 */ }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  if (!url) return null;
  return (
    <>
      <button
        ref={bAttach}
        {...b.handle}
        onKeyDown={b.onKeyDown}
        style={b.style}
        type="button"
        onClick={() => { setOpen((v) => !v); setLoaded(true); }}
        aria-expanded={open}
        aria-controls="schoolai-panel"
        title="모둠 SchoolAI 채팅방 열기 · 끌어서 옮겨요 · 오른쪽 클릭: 처음 자리로"
        className={`fixed bottom-4 right-4 z-40 flex touch-none items-center gap-1.5 whitespace-nowrap ${b.dragging ? "cursor-grabbing" : "cursor-pointer"} rounded-full bg-ink px-3 py-2 text-xs font-bold text-surface shadow-lg max-sm:bottom-3 max-sm:right-3 sm:px-5 sm:py-3 sm:text-sm`}
      >
        <MessageCircle size={16} aria-hidden /> SchoolAI
      </button>
      <aside
        id="schoolai-panel"
        aria-label="SchoolAI 채팅"
        aria-hidden={!open}
        style={{ width: w }}
        className={clsx(
          "fixed bottom-20 right-4 top-20 z-[45] flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl transition-[transform,opacity,visibility] duration-200",
          "max-sm:inset-0 max-sm:!w-full max-sm:rounded-none max-sm:border-0",
          open ? "visible translate-x-0 opacity-100" : "invisible translate-x-[calc(100%+2rem)] opacity-0",
        )}
      >
        <div onPointerDown={onResize} title="끌어서 폭 조절" aria-hidden className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-ew-resize hover:bg-primary/30 max-sm:hidden" />
        <header className="flex items-center gap-2 border-b border-line px-3.5 py-2.5">
          <MessageCircle size={16} className="text-accent" aria-hidden />
          <h2 className="text-sm font-bold">SchoolAI</h2>
          <a href={url} target="_blank" rel="noopener noreferrer" title={url} className="pressable ml-auto flex cursor-pointer items-center gap-1 rounded-full bg-paper-2 px-3 py-1.5 text-[12.5px] font-semibold text-ink-2 hover:bg-paper-3 hover:text-ink">
            새 탭에서 열기 <ExternalLink size={13} aria-hidden />
          </a>
          <button type="button" onClick={() => setOpen(false)} aria-label="닫기" title="닫기 (Esc)" className="pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-ink-3 hover:bg-paper-2 hover:text-ink">
            <X size={16} />
          </button>
        </header>
        <p className="border-b border-line bg-paper-2 px-3.5 py-1.5 text-[12px] text-ink-3">안 보이거나 로그인에서 멈추면 「새 탭에서 열기」를 누르세요(학교 브라우저가 로그인 정보를 막을 수 있어요).</p>
        {loaded ? (
          <iframe
            src={url}
            title="SchoolAI 채팅"
            allow="clipboard-write; microphone"
            sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-popups-to-escape-sandbox"
            className="min-h-0 w-full flex-1 border-0 bg-white"
          />
        ) : null}
      </aside>
    </>
  );
}
