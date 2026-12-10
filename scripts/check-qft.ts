import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { QFT_CONTENT } from "../src/lib/qft-content";
import { SCENARIO_DETAILS } from "../src/lib/qft-scenario-details";

const source = readFileSync("../서술문/서술문.md", "utf8");
const matches = [...source.matchAll(/### \d+\. (.+?) — .*?\n태그: (.+?) · (.+?)\n(\[가상 상황\][^\n]+)/g)];
assert.equal(matches.length, 42);
assert.equal(QFT_CONTENT.length, 42);
assert.equal(new Set(QFT_CONTENT.map((x) => x.major)).size, 14);
for (const major of new Set(QFT_CONTENT.map((x) => x.major))) assert.equal(QFT_CONTENT.filter((x) => x.major === major).length, 3);
for (const [i, item] of QFT_CONTENT.entries()) {
  assert.deepEqual([item.major, ...item.tags, item.text], matches[i].slice(1));
  assert.ok(!/[?？]/.test([...item.tags, item.text].join(" ")));
}
console.log("QFT: 14개 분야, 42개 서술문과 태그가 원본과 일치하며 물음표가 없습니다.");

// 친절한 설명: 42개 전부, 앞면 3~4문장(장면 2~3 + 왜 고민인지 1), 배경 3~5문장, 실마리 2~3개(질문 형태 금지 — 답·질문 써주기 금지 원칙)
const sentenceCount = (t: string) => t.split(/(?<=[요다]\.) /).length;
assert.deepEqual(Object.keys(SCENARIO_DETAILS).sort(), QFT_CONTENT.map((x) => x.id).sort());
for (const [id, d] of Object.entries(SCENARIO_DETAILS)) {
  assert.ok(sentenceCount(d.card) >= 3 && sentenceCount(d.card) <= 4, `${id} 앞면 문장 수`);
  assert.ok(sentenceCount(d.background) >= 3 && sentenceCount(d.background) <= 5, `${id} 배경 문장 수`);
  assert.ok(d.hints.length >= 2 && d.hints.length <= 3, `${id} 실마리 수`);
  assert.ok(!/[?？]/.test([d.card, d.background, ...d.hints].join(" ")), `${id} 물음표`);
  assert.ok(d.hints.every((h) => !/(까|나요|가요)$/.test(h)), `${id} 실마리가 질문 형태`);
}
console.log("QFT: 친절한 설명 42개 형식 검사 통과.");

// Exercise the panel's real button and drop handlers with an in-memory storage snapshot.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as ts from "typescript";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";
import { isValidElement, type ReactElement } from "react";

class TestObject {
  constructor(private values: Record<string, any>) {}
  get(key: string) { return this.values[key]; }
  set(key: string, value: any) { this.values[key] = value; }
  delete(key: string) { delete this.values[key]; }
}
class TestMap extends Map<string, TestObject> {}
const root = new TestObject({ memberPlans: new TestMap() });
const snapshot = () => {
  const qft = root.get("qft") as TestObject | undefined;
  return { qft: qft && {
    focus: qft.get("focus"), reason: qft.get("reason"), selectedIds: qft.get("selectedIds"),
    questions: Object.fromEntries([...qft.get("questions")].map(([id, q]: [string, TestObject]) => [id, {
      id: q.get("id"), text: q.get("text"), mark: q.get("mark"), authorName: q.get("authorName"), parentId: q.get("parentId"), authorId: q.get("authorId"), deleted: q.get("deleted"),
    }])),
  }, memberPlans: {} };
};
let nextId = 0;
const mocks: Record<string, any> = {
  "@liveblocks/client": { LiveObject: TestObject, LiveMap: TestMap },
  "@liveblocks/react/suspense": { useStorage: (selector: (root: ReturnType<typeof snapshot>) => unknown) => selector(snapshot()), useMutation: (fn: (...args: any[]) => void) => (...args: any[]) => fn({ storage: root }, ...args) },
  "../live": { useStorage: (selector: (root: ReturnType<typeof snapshot>) => unknown) => selector(snapshot()), useMutation: (fn: (...args: any[]) => void) => (...args: any[]) => fn({ storage: root }, ...args) },
  "@/lib/step-guide-content": { STEP_GUIDE_CONTENT: new Proxy({}, { get: () => ({ step: "1", title: "" }) }) },
  nanoid: { nanoid: () => `q${++nextId}` },
  react: { ...createRequire(import.meta.url)("react"), useState: (initial: unknown) => [initial, () => {}], useRef: (initial: unknown) => ({ current: initial }), useEffect: () => {} },
  "@/lib/scaffold-config": { SCAFFOLD_CONFIG: {} },
  "../CoachButton": { CoachButton: () => null },
  "../Missing": { pointAt: () => {}, useMissing: () => ({ check: () => false, bubble: () => null }) },
  "@/lib/qft-content": { QFT_CONTENT: [] },
  "@/lib/sandbox": { SEED_AUTHOR: "예시" },
  "../TipButton": { TipBox: "div", TipButton: () => null },
  "@/lib/tips": { QUESTION_KINDS: new Proxy({}, { get: () => ({ name: "", def: "", example: "" }) }), classifyQuestion: () => ({ kind: "either", reason: "", swap: "" }), focusWords: () => [], passages: () => [], questionTip: () => ({}), reasonTip: () => ({}) },
  "../hooks": { useMaterials: () => ({ materials: [] }) },
  "@/lib/qft-scenario-details": { SCENARIO_DETAILS: {} },
  "@/lib/client/logger": { track: () => {}, trackDebounced: () => {} },
  "../../ui": { Input: "input", Section: "section", Textarea: "textarea" },
  "../context": { userKey: () => "student", useRoomCtx: () => ({ viewer: { role: "student", id: "1", name: "학생" }, canEdit: true }) },
  "../dnd": { DraggableItem: "li", useDragToDrop: (move: (id: string, target: string) => void) => ({ dragging: null, over: null, handlers: (id: string) => ({ onDragEnd: (target: string) => move(id, target) }) }) },
};
const componentSource = readFileSync("src/components/workspace/stages/QftPanel.tsx", "utf8");
const compiled = ts.transpileModule(componentSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
const exports: Record<string, any> = {};
const requireModule = createRequire(import.meta.url);
runInNewContext(compiled, { exports, setTimeout, clearTimeout, require: (name: string) => mocks[name] ?? requireModule(name) });
const panel = () => exports.QftPanel() as ReactElement<any>;
function nodes(node: unknown): ReactElement<any>[] {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!isValidElement(node)) return [];
  const element = node as ReactElement<any>;
  return [element, ...nodes(element.props.children)];
}
const all = () => nodes(panel());
const zone = (name: string) => all().find((element) => element.props["data-drop"] === name)!;
const cards = (name: string) => nodes(zone(name)).filter((element) => element.type === "li" && element.props.id);
const button = (element: ReactElement<any>, label: string) => nodes(element).find((item) => item.type === "button" && [item.props.children].flat().join("") === label)!;
// Seed student-authored questions, then use the rendered controls.
const qft = new TestObject({ focus: "", focusSource: "custom", questions: new TestMap(), selectedIds: [], reason: "" });
root.set("qft", qft);
for (const [id, text] of [["a", "학생이 쓴 열린 질문"], ["b", "학생이 쓴 닫힌 질문"]]) {
  qft.get("questions").set(id, new TestObject({ id, text, mark: "", authorName: "학생" }));
}
button(cards("pool")[0], "열린 칸").props.onClick();
button(cards("pool")[0], "닫힌 칸").props.onClick();
assert.equal(cards("open")[0].props.id, "a");
assert.equal(cards("closed")[0].props.id, "b");
button(cards("open")[0], "1위").props.onClick();
assert.equal(cards("open").length, 0);
assert.equal(cards("rank0")[0].props.id, "a");
button(zone("rank0"), "순위에서 빼기").props.onClick();
assert.equal(cards("open")[0].props.id, "a");
cards("open")[0].props.handlers.onDragEnd("rank0");
assert.equal(cards("open").length, 0);
assert.equal(cards("rank0")[0].props.id, "a");
assert.equal(cards("closed")[0].props.id, "b");
assert.equal(qft.get("questions").get("a").get("text"), "학생이 쓴 열린 질문");
console.log("QFT: 분류 후 버튼과 드래그로 순위 이동 및 순위 해제 검사 통과.");

for (const id of ["c", "d", "e"]) qft.get("questions").set(id, new TestObject({ id, text: id, mark: "open", authorName: "학생" }));
button(cards("open").find((c) => c.props.id === "c")!, "3위").props.onClick();
assert.deepEqual(Array.from(qft.get("selectedIds")), ["a", "", "c"]);
button(cards("open").find((c) => c.props.id === "d")!, "2위").props.onClick();
assert.deepEqual(Array.from(qft.get("selectedIds")), ["a", "d", "c"]);
cards("rank0")[0].props.handlers.onDragEnd("rank2");
assert.deepEqual(Array.from(qft.get("selectedIds")), ["c", "d", "a"]);
button(cards("open").find((c) => c.props.id === "e")!, "2위").props.onClick();
assert.deepEqual(Array.from(qft.get("selectedIds")), ["c", "e", "a"]);
assert.ok(cards("open").some((c) => c.props.id === "d"));
button(zone("rank0"), "순위에서 빼기").props.onClick();
assert.deepEqual(Array.from(qft.get("selectedIds")), ["", "e", "a"]);
cards("rank2")[0].props.handlers.onDragEnd("rank0");
assert.deepEqual(Array.from(qft.get("selectedIds")), ["a", "e", ""]);
console.log("QFT: 빈칸, 자리 바꾸기와 다른 순위 유지 검사 통과.");

// 닫힌 질문 카드도 버튼과 끌어놓기로 순위에 올린다.
button(cards("closed").find((c) => c.props.id === "b")!, "3위").props.onClick();
assert.deepEqual(Array.from(qft.get("selectedIds")), ["a", "e", "b"]);
assert.ok(!cards("closed").some((c) => c.props.id === "b"));
cards("rank2")[0].props.handlers.onDragEnd("rank0");
assert.deepEqual(Array.from(qft.get("selectedIds")), ["b", "e", "a"]);
cards("rank0")[0].props.handlers.onDragEnd("closed");
assert.deepEqual(Array.from(qft.get("selectedIds")), ["", "e", "a"]);
assert.ok(cards("closed").some((c) => c.props.id === "b"));
cards("closed").find((c) => c.props.id === "b")!.props.handlers.onDragEnd("rank1");
assert.deepEqual(Array.from(qft.get("selectedIds")), ["", "b", "a"]);
assert.ok(cards("open").some((c) => c.props.id === "e"));
console.log("QFT: 닫힌 질문 카드 순위 이동(버튼·끌어놓기) 검사 통과.");

// 질문 지우기(숨김)·되돌리기·남의 질문 거절·고치기
{
  const q = qft.get("questions");
  root.set("memberPlans", new TestMap([["student", new TestObject({ purpose: "", audience: "", questions: "첫 줄\nmine\n끝 줄" })]]));
  q.set("mine", new TestObject({ id: "mine", text: "mine", mark: "open", authorId: "student", authorName: "학생" }));
  q.set("theirs", new TestObject({ id: "theirs", text: "theirs", mark: "", authorId: "other", authorName: "다른 학생" }));
  qft.set("selectedIds", ["mine", "b", "a"]);
  const row = (id: string) => all().find((e) => e.props["data-q-row"] === id)!;
  const act = (id: string, label: string) => nodes(row(id)).find((e) => e.type === "button" && e.props["aria-label"] === label);
  assert.ok(act("mine", "질문 지우기") && act("mine", "질문 고치기"));
  assert.equal(act("theirs", "질문 지우기"), undefined, "남의 질문에는 지우기 단추가 없다");
  const before = all().filter((e) => e.props["data-q-row"]).length;
  const del = act("mine", "질문 지우기")!.props.onClick;
  del();
  assert.equal(q.get("mine").get("deleted").rank, 0);
  assert.equal(q.get("mine").get("deleted").planAt, 1);
  assert.deepEqual(Array.from(qft.get("selectedIds")), ["", "b", "a"]);
  assert.equal(root.get("memberPlans").get("student").get("questions"), "첫 줄\n끝 줄");
  assert.equal(all().filter((e) => e.props["data-q-row"]).length, before - 1);
  assert.ok(!cards("open").some((c) => c.props.id === "mine") && cards("rank0").length === 0);
  // 남의 질문: 단추를 잡아 둔 뒤 작성자가 바뀌어도 저장 단계에서 거절
  q.get("mine").delete("deleted");
  const stale = act("mine", "질문 지우기")!.props.onClick;
  q.get("mine").set("authorId", "other");
  stale();
  assert.equal(q.get("mine").get("deleted"), undefined, "남의 질문은 저장 단계에서 거절");
  console.log("QFT: 질문 지우기(순위·내 계획·개수 반영), 남의 질문 거절 검사 통과.");
}
