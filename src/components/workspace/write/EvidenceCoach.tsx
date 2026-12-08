"use client";
import type { Editor } from "@tiptap/react";
import { useState } from "react";
import { CoachButton } from "../CoachButton";
import { mergeClusters, mergeOutline, useSource } from "../Space";
import type { Material } from "../types";

export function EvidenceCoach({ editor, materials, owner }: { editor: Editor | null; materials: Material[]; owner: { id: string; name: string } | null }) {
  const org = useSource("organize", owner);
  const gen = useSource("generate", owner);
  const outline = mergeOutline(org.parts);
  const clusters = mergeClusters(gen.parts);
  const [sectionId, setSectionId] = useState("");
  const section = outline.find((s) => s.id === sectionId);
  return <div className="mx-6 mt-3 rounded-xl border border-line p-3 sm:mx-10">
    <label className="text-sm">근거를 고른 개요 칸 <select value={sectionId} onChange={(e) => setSectionId(e.target.value)} className="ml-2 rounded border border-line p-1"><option value="">선택해 주세요</option>{outline.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
    <p className="mt-1 text-xs text-ink-3">글에서 문단 하나를 선택한 뒤 점검해요.</p>
    <CoachButton kind="evidence" disabled={!section || !org.ready || !gen.ready} getInput={() => {
      if (!editor || !section) return null;
      const { $from, $to, empty } = editor.state.selection;
      if (empty || !$from.sameParent($to) || $from.parent.type.name !== "paragraph") return null;
      const text = $from.parent.textContent;
      const ownerPrefix = org.parts.length > 1 ? section.id.split(":")[0] : "";
      const cluster = clusters.find((c) => c.id === section.evidenceClusterId || (ownerPrefix && c.id === `${ownerPrefix}:${section.evidenceClusterId}`));
      return { text, context: [...(cluster?.keywords ?? []), ...section.materialIds.map((id) => materials.find((m) => m.id === id)?.title ?? "").filter(Boolean)] };
    }} />
  </div>;
}
