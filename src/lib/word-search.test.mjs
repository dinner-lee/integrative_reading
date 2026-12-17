import { searchWords } from "./word-search";

const nodes = [
  { id: "a", text: "개인 정보", count: 3 },
  { id: "b", text: "정보 보호", count: 9 },
  { id: "c", text: "학생", forms: ["학생들"], count: 5 },
  { id: "d", text: "인공지능", count: 1 },
];
const ids = (q) => searchWords(nodes, q).map((n) => n.id);

test("띄어쓰기 무시·부분 일치·앞이 같은 말 먼저", () => {
  expect(ids("개인정보")).toEqual(["a"]);
  expect(ids("정 보")).toEqual(["b", "a"]); // 앞이 같은 「정보 보호」 먼저
  expect(ids("지능")).toEqual(["d"]);
});
test("조사 뗀 말머리·여러 형태", () => {
  expect(ids("학생들의")).toEqual(["c"]);
  expect(ids("인공지능이")).toEqual(["d"]);
  expect(ids("")).toEqual([]);
  expect(ids("없는말")).toEqual([]);
});
