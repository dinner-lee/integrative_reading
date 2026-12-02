"use client";

/**
 * 교사 화면의 일괄 등록에 쓰는 표 읽기·서식 만들기.
 * 엑셀(.xlsx)은 교사 브라우저에서 읽고, 서버에는 확인된 표 내용만 보낸다. CSV·TSV도 받는다.
 */

export type Table = string[][];

function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
}

/** 따옴표를 지키는 간단한 CSV/TSV 읽기 */
function parseDelimited(text: string): Table {
  const delim = text.split("\n", 1)[0].includes("\t") ? "\t" : ",";
  const rows: Table = [];
  let row: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) {
      row.push(cur);
      cur = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else cur += ch;
  }
  if (cur || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => c.trim()));
}

/** 파일(.xlsx / .csv / .tsv / .txt)을 표로 읽는다. 첫 시트만, 완전히 빈 줄은 뺀다. */
export async function readTable(file: File): Promise<Table> {
  const name = file.name.toLowerCase();
  let rows: Table;
  if (name.endsWith(".xlsx")) {
    const { readSheet } = await import("read-excel-file/browser");
    rows = (await readSheet(file)).map((r) => r.map(cell));
  } else if (name.endsWith(".xls")) {
    throw new Error("예전 엑셀 형식(.xls)은 읽을 수 없어요. 엑셀에서 '.xlsx'로 다시 저장해 주세요.");
  } else {
    rows = parseDelimited((await file.text()).replace(/^\uFEFF/, ""));
  }
  return rows.filter((r) => r.some((c) => c !== ""));
}

/** 붙여 넣은 글(줄마다 한 명)을 표로. 줄마다 따로 탭이 있으면 탭, 없으면 쉼표로 칸을 나눈다(섞어 붙여 넣어도 됨). */
export function tableFromText(text: string): Table {
  return text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => (line.includes("\t") ? line.split("\t") : line.split(",")).map((c) => c.trim()))
    .filter((r) => r.some((c) => c !== ""));
}

const norm = (s: string) => s.toLowerCase().replace(/[\s_\-()*]/g, "");

/**
 * 첫 줄을 머리글로 보고 열 이름을 찾는다(여러 이름 허용).
 * 머리글이 없어 보이면(필수 열을 하나도 못 찾으면) 앞에서부터 order 순서대로 읽는다.
 */
export function mapColumns<K extends string>(table: Table, aliases: Record<K, string[]>, order: K[], required: K[]) {
  const head = (table[0] ?? []).map(norm);
  const idx = {} as Record<K, number>;
  (Object.keys(aliases) as K[]).forEach((k) => {
    idx[k] = head.findIndex((h) => aliases[k].some((a) => norm(a) === h));
  });
  const hasHeader = required.some((k) => idx[k] >= 0);
  if (!hasHeader) order.forEach((k, i) => (idx[k] = i));
  const body = hasHeader ? table.slice(1) : table;
  const records = body.map((r) => {
    const o = {} as Record<K, string>;
    (Object.keys(aliases) as K[]).forEach((k) => (o[k] = idx[k] >= 0 ? (r[idx[k]] ?? "").trim() : ""));
    return o;
  });
  const found = (Object.keys(aliases) as K[]).filter((k) => idx[k] >= 0);
  return { records, found, hasHeader };
}

/** 서식 파일(.xlsx) 내려받기 */
export async function downloadTemplate(fileName: string, header: string[], samples: string[][]) {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const data = [header.map((h) => ({ value: h, fontWeight: "bold" as const })), ...samples.map((r) => r.map((v) => ({ value: v })))];
  await writeXlsxFile(data, { columns: header.map((h) => ({ width: h === "본문" ? 60 : Math.max(12, h.length * 3) })) }).toFile(fileName);
}
