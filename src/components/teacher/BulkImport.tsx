"use client";

import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { normalizeJoinName } from "@/lib/join-name";
import { requireStudentId } from "@/lib/scaffold-config";
import { api } from "@/lib/client/api";
import { downloadTemplate, mapColumns, readTable, tableFromText, type Table } from "@/lib/client/sheet";
import { Badge, Button, Notice, Textarea, clsx } from "../ui";

type Group = { id: string; name: string };
type Student = { id: string; name: string; groupId: string | null };

/* ───────────── 공통 ───────────── */

function FilePick({ onFile, label }: { onFile: (f: File) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept=".xlsx,.csv,.tsv,.txt"
        className="sr-only"
        aria-label={label}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
      <Button size="sm" variant="secondary" onClick={() => ref.current?.click()}>
        <FileSpreadsheet size={14} /> 파일 고르기
      </Button>
    </>
  );
}

function Columns({ items }: { items: { label: string; required?: boolean; found?: boolean }[] }) {
  return (
    <div className="flex flex-wrap gap-1.5" aria-label="열">
      {items.map((c) => (
        <span
          key={c.label}
          className={clsx(
            "rounded-full px-2.5 py-0.5 text-[12px] font-medium",
            c.found === false ? "bg-paper-2 text-ink-3" : c.found ? "bg-accent-soft text-accent" : "bg-paper-2 text-ink-2",
          )}
        >
          {c.label}
          {c.required ? <span className="text-bad">*</span> : null}
        </span>
      ))}
    </div>
  );
}

function Preview({ head, rows, bad, total }: { head: string[]; rows: string[][]; bad: Set<number>; total: number }) {
  return (
    <div className="overflow-x-auto rounded-xl shadow-[0_0_0_1px_var(--line)]">
      <table className="w-full text-[12.5px]">
        <thead className="bg-surface-2 text-left text-ink-3">
          <tr>
            <th className="w-10 px-2 py-1.5 font-medium">#</th>
            {head.map((h) => (
              <th key={h} className="px-2 py-1.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={clsx("border-t border-line", bad.has(i) && "bg-bad-soft/40 text-bad")}>
              <td className="px-2 py-1 tabular-nums text-ink-3">{i + 1}</td>
              {r.map((c, j) => (
                <td key={j} className="max-w-[16rem] truncate px-2 py-1" title={c}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {total > rows.length ? <p className="border-t border-line px-2 py-1.5 text-[12px] text-ink-3">외 {total - rows.length}줄</p> : null}
    </div>
  );
}

/* ───────────── 자료 원문 ───────────── */

const MAT_ALIASES = {
  title: ["제목", "title", "자료 제목"],
  content: ["본문", "내용", "원문", "content", "text", "본문 내용"],
  source: ["출처", "source", "만든 곳", "지은이"],
  url: ["링크", "url", "주소", "link"],
  publishedAt: ["발행일", "날짜", "date", "published"],
  mediaType: ["매체", "종류", "media", "매체 종류"],
  group: ["모둠", "group", "조", "모둠 이름"],
};
type MatKey = keyof typeof MAT_ALIASES;
const MAT_ORDER: MatKey[] = ["title", "content", "source", "url", "publishedAt", "mediaType", "group"];
const MAT_LABEL: Record<MatKey, string> = { title: "제목", content: "본문", source: "출처", url: "링크", publishedAt: "발행일", mediaType: "매체", group: "모둠" };

export function MaterialsImport({ classroomId, groups, onDone }: { classroomId: string; groups: Group[]; onDone: () => void }) {
  const [file, setFile] = useState<string | null>(null);
  const [table, setTable] = useState<ReturnType<typeof mapColumns<MatKey>> | null>(null);
  const [target, setTarget] = useState<"all" | "column">("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function pick(f: File) {
    setError(null);
    setDone(null);
    try {
      const t: Table = await readTable(f);
      const m = mapColumns(t, MAT_ALIASES, MAT_ORDER, ["title", "content"]);
      setFile(f.name);
      setTable(m);
      setTarget(m.found.includes("group") && m.records.some((r) => r.group) ? "column" : "all");
    } catch (e) {
      setError((e as Error).message || "파일을 읽지 못했어요.");
      setTable(null);
    }
  }

  const groupNames = new Set(groups.map((g) => g.name.trim()));
  const recs = table?.records ?? [];
  const problem = (r: Record<MatKey, string>) =>
    !r.title ? "제목 없음" : !r.content ? "본문 없음" : r.url && !/^https?:\/\//i.test(r.url) ? "링크 형식" : target === "column" && !groupNames.has(r.group) ? "모둠 없음" : null;
  const bad = new Set(recs.map((r, i) => (problem(r) ? i : -1)).filter((i) => i >= 0));
  const ok = recs.filter((r) => !problem(r));
  const hasGroupCol = !!table?.found.includes("group");
  const total = target === "all" ? ok.length * groups.length : ok.length;

  async function upload() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ created: number; skipped: { row: number; reason: string }[] }>(`/api/teacher/classrooms/${classroomId}/materials`, {
        method: "POST",
        json: { target, rows: ok.map((x) => ({ ...x, group: x.group || null })) },
      });
      setDone(`자료 ${r.created}개를 올렸어요${bad.size || r.skipped.length ? ` (${bad.size + r.skipped.length}줄 건너뜀)` : ""}.`);
      setTable(null);
      setFile(null);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-[15px] font-semibold">자료 원문</h3>
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            downloadTemplate("자료_원문_서식.xlsx", ["제목", "본문", "출처", "링크", "발행일", "매체", "모둠"], [
              ["자전거 통학과 건강", "자전거 통학은 학생의 건강을 지키고 체력을 높인다. …", "건강일보", "https://example.com/a", "2026-03-02", "인터넷 기사", groups[0]?.name ?? "1모둠"],
              ["안전한 통학로 만들기", "학교 앞 교통사고를 줄이려면 …", "김철수, 푸른출판사", "", "2025", "책", groups[1]?.name ?? groups[0]?.name ?? "2모둠"],
            ])
          }
        >
          <Download size={14} /> 서식 내려받기
        </Button>
        <FilePick onFile={pick} label="자료 원문 파일" />
      </div>
      <Columns items={MAT_ORDER.map((k) => ({ label: MAT_LABEL[k], required: k === "title" || k === "content", found: table ? table.found.includes(k) : undefined }))} />

      {table ? (
        <>
          <p className="text-[13px] text-ink-2">
            <b>{file}</b> · {recs.length}줄{bad.size ? <span className="text-bad"> · 문제 있는 줄 {bad.size}</span> : null}
          </p>
          <Preview
            head={["제목", "본문", "출처", "링크", "모둠"]}
            rows={recs.slice(0, 8).map((r) => [r.title, r.content.slice(0, 60), r.source, r.url, r.group])}
            bad={new Set([...bad].filter((i) => i < 8))}
            total={recs.length}
          />
          <div role="radiogroup" aria-label="넣을 모둠" className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" name="mat-target" className="accent-[var(--accent)]" checked={target === "all"} onChange={() => setTarget("all")} />
              모든 모둠에 똑같이 <span className="text-ink-3">({groups.length}모둠)</span>
            </label>
            <label className={clsx("flex items-center gap-2", !hasGroupCol && "text-ink-3")}>
              <input type="radio" name="mat-target" className="accent-[var(--accent)]" checked={target === "column"} disabled={!hasGroupCol} onChange={() => setTarget("column")} />
              엑셀의 모둠 열을 따르기
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" onClick={upload} loading={busy} disabled={!ok.length || !groups.length}>
              <Upload size={14} /> 자료 {total}개 올리기
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setTable(null)}>
              취소
            </Button>
          </div>
        </>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {done ? <Notice tone="ok">{done}</Notice> : null}
    </div>
  );
}

/* ───────────── 학생 명단 ───────────── */

const STU_ALIASES = { name: ["이름", "name", "학생", "학생 이름", "성명", "학번+이름"], group: ["모둠", "group", "조", "모둠 이름"] };
type StuKey = keyof typeof STU_ALIASES;

export function StudentsImport({ classroomId, groups, students, onDone }: { classroomId: string; groups: Group[]; students: Student[]; onDone: () => void }) {
  const [text, setText] = useState("");
  const [file, setFile] = useState<string | null>(null);
  const [table, setTable] = useState<Table | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const source = table ?? (text.trim() ? tableFromText(text) : null);
  const mapped = source ? mapColumns<StuKey>(source, STU_ALIASES, ["name", "group"], ["name"]) : null;
  const recs = (mapped?.records ?? []).filter((r) => r.name);
  const invalid = recs.filter((r) => !normalizeJoinName(r.name, requireStudentId));
  const valid = recs.filter((r) => normalizeJoinName(r.name, requireStudentId)).map((r) => ({ ...r, name: normalizeJoinName(r.name, requireStudentId)! }));
  const existing = new Set(students.map((s) => s.name));
  const known = new Set(groups.map((g) => g.name.trim()));
  const newGroups = [...new Set(valid.map((r) => r.group).filter((g) => g && !known.has(g)))];
  const already = valid.filter((r) => existing.has(r.name)).length;

  async function pick(f: File) {
    setError(null);
    setDone(null);
    try {
      setTable(await readTable(f));
      setFile(f.name);
      setText("");
    } catch (e) {
      setError((e as Error).message || "파일을 읽지 못했어요.");
    }
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ created: number; moved: number; kept: number; newGroups: string[] }>(`/api/teacher/classrooms/${classroomId}/students`, {
        method: "POST",
        json: { rows: valid.map((x) => ({ name: x.name, group: x.group || null })) },
      });
      setDone(
        [`새로 ${r.created}명`, r.moved ? `모둠 바꿈 ${r.moved}명` : null, r.kept ? `그대로 ${r.kept}명` : null, r.newGroups.length ? `새 모둠 ${r.newGroups.join(", ")}` : null]
          .filter(Boolean)
          .join(" · "),
      );
      setTable(null);
      setFile(null);
      setText("");
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-[15px] font-semibold">학생 명단</h3>
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            downloadTemplate("학생_명단_서식.xlsx", [requireStudentId ? "학번+이름" : "이름", "모둠"], [
              [requireStudentId ? "20610김하늘" : "김하늘", groups[0]?.name ?? "1모둠"],
              [requireStudentId ? "20611이바다" : "이바다", groups[0]?.name ?? "1모둠"],
              [requireStudentId ? "20612박산" : "박산", groups[1]?.name ?? "2모둠"],
            ])
          }
        >
          <Download size={14} /> 서식 내려받기
        </Button>
        <FilePick onFile={pick} label="학생 명단 파일" />
      </div>
      <p className="text-[13px] text-ink-2">{requireStudentId ? "학생의 학번 5자리와 이름을 붙여 입력해 주세요. 예: 20610홍길동" : "학생 이름을 입력해 주세요."}</p>
      <Columns items={[{ label: requireStudentId ? "학번+이름" : "이름", required: true, found: mapped ? mapped.found.includes("name") || !mapped.hasHeader : undefined }, { label: "모둠", found: mapped ? mapped.found.includes("group") || (!mapped.hasHeader && recs.some((r) => r.group)) : undefined }]} />
      {table ? (
        <p className="text-[13px] text-ink-2">
          <b>{file}</b>{" "}
          <button className="text-accent hover:underline" onClick={() => setTable(null)}>
            지우기
          </button>
        </p>
      ) : (
        <Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={requireStudentId ? "20610김하늘\t1모둠\n20611이바다\t1모둠\n20612박산\t2모둠" : "김하늘\t1모둠\n이바다\t1모둠\n박산\t2모둠"} aria-label="학생 명단 붙여 넣기" className="font-mono text-[13px]" />
      )}
      {invalid.length ? <Notice tone="bad">{requireStudentId ? "형식이 맞지 않는 이름은 등록되지 않아요. 학번 5자리와 이름을 확인해 주세요." : "이름은 1~20자로 입력해 주세요."}</Notice> : null}
      {valid.length ? (
        <>
          <Preview head={[requireStudentId ? "학번+이름" : "이름", "모둠"]} rows={valid.slice(0, 8).map((r) => [r.name, r.group])} bad={new Set()} total={valid.length} />
          <div className="flex flex-wrap gap-1.5 text-[12.5px]">
            <Badge>{valid.length}명</Badge>
            {already ? <Badge tone="warn">이미 있는 이름 {already}</Badge> : null}
            {newGroups.length ? <Badge tone="accent">새 모둠 {newGroups.join(", ")}</Badge> : null}
            {invalid.length ? <Badge tone="bad">형식이 맞지 않는 이름 {invalid.length}</Badge> : null}
          </div>
          <Button variant="primary" size="sm" onClick={submit} loading={busy}>
            <Upload size={14} /> 학생 {valid.length}명 등록
          </Button>
        </>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {done ? <Notice tone="ok">{done}</Notice> : null}
    </div>
  );
}
