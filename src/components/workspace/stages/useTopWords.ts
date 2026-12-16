"use client";

/* eslint-disable react-hooks/set-state-in-effect */

import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";

export function useTopWords(materialIds: string[], personal: boolean, enabled: boolean, n: number) {
  const ids = JSON.stringify(materialIds);
  const [result, setResult] = useState<{ words: string[]; loading: boolean }>({ words: [], loading: false });
  useEffect(() => {
    const list: string[] = JSON.parse(ids);
    if (!enabled || !list.length) { setResult({ words: [], loading: false }); return; }
    const controller = new AbortController();
    setResult({ words: [], loading: true });
    api<{ nodes: { text: string; count: number; kind: string }[] }>("/api/phrase-map", { method: "POST", json: { questions: [], materialIds: list, personal }, signal: controller.signal })
      .then((r) => setResult({ words: r.nodes.filter((x) => x.kind === "phrase").sort((a, b) => b.count - a.count).slice(0, n).map((x) => x.text), loading: false }))
      .catch(() => { if (!controller.signal.aborted) setResult({ words: [], loading: false }); });
    return () => controller.abort();
  }, [ids, personal, enabled, n]);
  return result;
}
