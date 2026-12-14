"use client";

import { useSyncExternalStore } from "react";
import type { Editor } from "@tiptap/react";
import type { MySentence } from "@/lib/pairs";

type WritePanel = "sentences" | "map";
let panel: WritePanel = "sentences";
export type WriteBridge = { editor: Editor | null; mine: readonly MySentence[] } | null;
let bridge: WriteBridge = null;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const notify = () => listeners.forEach((fn) => fn());
const setPanel = (next: WritePanel) => { if (panel !== next) { panel = next; notify(); } };
export function useWritePanel(): [WritePanel, (p: WritePanel) => void] {
  return [useSyncExternalStore(subscribe, () => panel, () => "sentences"), setPanel];
}
export function setWriteBridge(b: WriteBridge) { if (bridge !== b) { bridge = b; notify(); } }
export function useWriteBridge() { return useSyncExternalStore(subscribe, () => bridge, () => null); }
export function useSentenceBoxActive() { return useSyncExternalStore(subscribe, () => bridge !== null && panel === "sentences", () => false); }
