"use client";

import type { Editor } from "@tiptap/react";
import { useEffect, useState } from "react";
import { scaffoldLength, SCAFFOLD_CONTENT, SCAFFOLD_EXAMPLE } from "@/lib/scaffold-content";
import { Button, Modal } from "../../ui";
import { reportFacts } from "../Missing";

export function ScaffoldProgress({ editor }: { editor: Editor | null }) {
  const [text, setText] = useState("");
  const [example, setExample] = useState(false);
  useEffect(() => {
    const update = () => setText(editor?.getText({ blockSeparator: "\n" }) ?? "");
    update();
    editor?.on("update", update);
    return () => { editor?.off("update", update); };
  }, [editor]);
  const { chars, percent, status } = scaffoldLength(text);
  useEffect(() => reportFacts({ writeChars: chars }), [chars]);
  return (
    <div className="border-b border-line px-6 py-3 sm:px-10">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p aria-live="polite">전체 {chars}자 (공백 포함) · {status}</p>
        <Button size="sm" onClick={() => setExample(true)}>완성 글 예시</Button>
      </div>
      <progress className="mt-2 h-2 w-full accent-primary" max={100} value={percent} aria-label="권장 800자 기준 글자 수" aria-valuetext={`${chars}자, 최소 450자, 권장 600~800자`} />
      <p className="mt-1 text-xs text-ink-3">{SCAFFOLD_CONTENT.lengthGuide} · 문단 사이 줄바꿈 포함, 제목·댓글 제외</p>
      <Modal open={example} onClose={() => setExample(false)} title={`완성 글 예시 · ${SCAFFOLD_EXAMPLE.title}`} wide>
        <div className="space-y-5">
          <p className="text-sm text-ink-3">{SCAFFOLD_EXAMPLE.notice}</p>
          {SCAFFOLD_EXAMPLE.paragraphs.map((p) => (
            <section key={p.role}>
              <h3 className={`mb-2 rounded-xl px-3 py-2 text-sm font-semibold ${p.color}`}>{p.role}</h3>
              <p className="text-sm leading-loose">
                {p.sentences.map((s, i) => (
                  <span key={i} className={`rounded px-0.5 ${p.color}`}>
                    {s.text}{" "}
                    {s.evidence && "source" in s ? <small className="font-semibold underline">[자료 근거를 쓴 문장 · {s.source}] </small> : null}
                  </span>
                ))}
              </p>
            </section>
          ))}
          <Button variant="ghost" onClick={() => setExample(false)}>예시 닫기</Button>
        </div>
      </Modal>
    </div>
  );
}
