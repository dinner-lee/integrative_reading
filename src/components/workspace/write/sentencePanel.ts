"use client";

import { useSyncExternalStore } from "react";

type WritePanel = "sentences" | "map";
let panel: WritePanel = "sentences";
let active = false;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const notify = () => listeners.forEach((fn) => fn());
const setPanel = (next: WritePanel) => { if (panel !== next) { panel = next; notify(); } };
export function useWritePanel(): [WritePanel, (p: WritePanel) => void] {
  return [useSyncExternalStore(subscribe, () => panel, () => "sentences"), setPanel];
}
export function setSentenceBoxActive(on: boolean) { if (active !== on) { active = on; notify(); } }
export function useSentenceBoxActive() { return useSyncExternalStore(subscribe, () => active, () => false); }
