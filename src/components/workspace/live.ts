"use client";

/*
 * Liveblocks 훅 갈림길. 학생 화면은 @liveblocks/react/suspense 그대로,
 * 「예시 보기」 창(ExampleLive 안)은 고정 예시 데이터를 읽고 쓰기는 하지 않는다(알림만).
 * 한 화면 안에서 ExampleLive 유무는 바뀌지 않으므로 갈래가 바뀌며 훅 순서가 어긋나는 일은 없다.
 */
import * as lb from "@liveblocks/react/suspense";
import { createContext, useContext } from "react";

export type ExampleLiveValue = {
  /** 방 Storage의 읽기 전용 스냅숏(useStorage 셀렉터가 받는 모양) */
  board: Record<string, unknown>;
  self: { id: string; info: { name: string; color: string; role: "student" }; presence: { stage: string | null; focus: string | null } };
  /** 쓰기를 시도했을 때 「예시에서는 저장되지 않아요」 */
  blocked: () => void;
  /** 어느 방에 들어가도 같은 예시 보드를 돌려주는 가짜 클라이언트(앞 단계 결과 이어 받기용). 한 번 만들어 고정 */
  client: unknown;
};

/** ExampleLiveValue.client 만들기 */
export const exampleClient = (board: Record<string, unknown>) => ({
  enterRoom: () => ({
    room: { getStorage: async () => ({ root: { toJSON: () => board } }), subscribe: () => noop },
    leave: noop,
  }),
});

export const ExampleLive = createContext<ExampleLiveValue | null>(null);
export const useExampleLive = () => useContext(ExampleLive);

const noop = () => {};

export const useStorage = ((selector: Parameters<typeof lb.useStorage>[0]) => {
  const ex = useContext(ExampleLive);
  return ex ? selector(ex.board as never) : lb.useStorage(selector);
}) as typeof lb.useStorage;

export const useMutation = ((cb: never, deps: unknown[]) => {
  const ex = useContext(ExampleLive);
  return ex ? ex.blocked : lb.useMutation(cb, deps);
}) as typeof lb.useMutation;

export const useUpdateMyPresence = (() => {
  const ex = useContext(ExampleLive);
  return ex ? noop : lb.useUpdateMyPresence();
}) as typeof lb.useUpdateMyPresence;

export const useOthers = ((selector?: Parameters<typeof lb.useOthers<unknown>>[0], eq?: Parameters<typeof lb.useOthers<unknown>>[1]) => {
  const ex = useContext(ExampleLive);
  if (ex) return selector ? selector([] as never) : [];
  return selector ? lb.useOthers(selector, eq) : lb.useOthers();
}) as typeof lb.useOthers;

export const useSelf = ((selector?: Parameters<typeof lb.useSelf<unknown>>[0], eq?: Parameters<typeof lb.useSelf<unknown>>[1]) => {
  const ex = useContext(ExampleLive);
  if (ex) return selector ? selector(ex.self as never) : ex.self;
  return selector ? lb.useSelf(selector, eq) : lb.useSelf();
}) as typeof lb.useSelf;

const NO_THREADS = { threads: [], isLoading: false } as const;
export const useThreads = ((options?: never) => {
  const ex = useContext(ExampleLive);
  return ex ? NO_THREADS : lb.useThreads(options);
}) as typeof lb.useThreads;

export const useBroadcastEvent = (() => {
  const ex = useContext(ExampleLive);
  return ex ? noop : lb.useBroadcastEvent();
}) as typeof lb.useBroadcastEvent;

export const useEventListener = ((cb: never) => {
  const ex = useContext(ExampleLive);
  if (!ex) lb.useEventListener(cb);
}) as typeof lb.useEventListener;

export const useClient = (() => {
  const ex = useContext(ExampleLive);
  return ex ? ex.client : lb.useClient();
}) as typeof lb.useClient;
