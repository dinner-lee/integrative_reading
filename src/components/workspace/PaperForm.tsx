"use client";

import { ExternalLink, FileUp, Search, Wand2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import type { ImportItem } from "@/lib/keyword-import";
import type { PaperInfo } from "@/lib/paper";
import { Button, Field, Input, Notice, Spinner, Textarea, clsx } from "../ui";
import type { Material } from "./types";

const MAX_BYTES = 20 * 1024 * 1024;
const norm = (t: string) => t.replace(/\s+/g, "");

type Pdf = { fileName: string; pages: number | null; chars: number };

/**
 * 자료 모으기 › 📄 논문 추가.
 * 초록만 넣어 저장하거나, 「원문(PDF) 넣기」로 내가 직접 내려받은 PDF 의 글자를 본문으로 넣는다.
 * PDF 파일은 보관하지 않는다(글자만). DBpia 등에서 자동으로 내려받지 않는다 — 원문은 사용자가 자기 계정으로 직접 받는다.
 */
export function PaperForm({ material, existing = [], onSaved, onCancel }: { material?: Material; existing?: Material[]; onSaved: (m: Material) => void; onCancel: () => void }) {
  const [authors0, journal0] = (material?.source ?? "").split(" · ");
  const [url, setUrl] = useState(material?.url ?? "");
  const [title, setTitle] = useState(material?.title ?? "");
  const [authors, setAuthors] = useState(authors0 ?? "");
  const [journal, setJournal] = useState(journal0 ?? "");
  const [year, setYear] = useState(material?.publishedAt ?? "");
  const [content, setContent] = useState(material?.content ?? "");
  const [note] = useState(material?.note ?? null);
  // 원문을 넣은 상태(고치기로 열었을 때는 저장된 값에서)
  const [pdf, setPdf] = useState<Pdf | null>(
    material?.inputMethod === "file" && material.fileName
      ? { fileName: material.fileName.replace(/ \(\d+쪽\)$/, ""), pages: Number(material.fileName.match(/ \((\d+)쪽\)$/)?.[1]) || null, chars: material.extractedChars ?? material.content.length }
      : null,
  );
  // 원문을 넣기 전의 초록(「원문 빼기」로 되돌릴 때)
  const abstractBefore = useRef<string | null>(null);

  const [pdfOpen, setPdfOpen] = useState(false);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState<"lookup" | "pdf" | "save" | "kci" | null>(null);
  const [lookupMsg, setLookupMsg] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const [pdfMsg, setPdfMsg] = useState<{ tone: "ok" | "warn" | "bad"; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dupOk, setDupOk] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // KCI 키(.env.local 의 KCI_API_KEY)가 있을 때만 「KCI 에서 찾기」가 보인다
  const [kciOn, setKciOn] = useState(false);
  const [kciQ, setKciQ] = useState("");
  const [kciItems, setKciItems] = useState<ImportItem[] | null>(null);
  useEffect(() => {
    api<{ available?: { kci?: boolean } }>("/api/materials/search")
      .then((r) => setKciOn(!!r.available?.kci))
      .catch(() => {});
  }, []);

  async function lookup() {
    setBusy("lookup");
    setLookupMsg(null);
    try {
      const { paper: p } = await api<{ paper: PaperInfo }>(`/api/materials/paper?q=${encodeURIComponent(url)}`);
      // 이미 적은 칸은 덮어쓰지 않는다
      setTitle((v) => v || p.title);
      setAuthors((v) => v || p.authors);
      setJournal((v) => v || p.journal);
      setYear((v) => v || p.year);
      if (!pdf) setContent((v) => v || p.abstract);
      setLookupMsg({ tone: "ok", text: `DOI ${p.doi} 로 제목·저자·학술지·연도를 채웠어요.${p.abstract ? " 초록도 가져왔어요." : " 초록은 등록돼 있지 않아요 — 논문 화면에서 복사해 붙여 넣어 주세요."}${/[가-힣]/.test(p.title) ? "" : " 영어로 등록된 정보라서 제목·저자가 영어예요 — 우리말로 고쳐 적어도 돼요."}` });
    } catch (e) {
      setLookupMsg({ tone: "warn", text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function searchKci() {
    setBusy("kci");
    setError(null);
    try {
      const r = await api<{ items: ImportItem[] }>(`/api/materials/search?provider=kci&n=10&q=${encodeURIComponent(kciQ.trim())}`);
      setKciItems(r.items);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  function pickKci(it: ImportItem) {
    const [j, a] = (it.source ?? "").split(" · ");
    setTitle(it.title);
    setJournal(j ?? "");
    setAuthors(a ?? "");
    setYear((it.publishedAt ?? "").slice(0, 4));
    setUrl(it.url ?? "");
    if (!pdf) setContent(/\(초록 없음\)$/.test(it.content) ? "" : it.content);
    setKciItems(null);
  }

  async function onPdf(file: File) {
    setPdfMsg(null);
    if (!/\.pdf$/i.test(file.name)) return setPdfMsg({ tone: "bad", text: "PDF 파일만 올릴 수 있어요." });
    if (file.size > MAX_BYTES) return setPdfMsg({ tone: "bad", text: `파일이 너무 커요(${(file.size / 1024 / 1024).toFixed(1)}MB). 20MB까지 올릴 수 있어요.` });
    setBusy("pdf");
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("only", "pdf");
      const r = await api<{ text: string; chars: number; pages: number | null; scanned: boolean; title?: string | null; refsChars?: number }>("/api/extract", { method: "POST", body: form });
      const pagesText = r.pages ? `${r.pages}쪽` : "쪽수 모름";
      if (r.scanned) {
        setPdfMsg({ tone: "warn", text: `글자를 못 읽었어요 — 초록만 사용해요. (${file.name}, ${pagesText}, 읽힌 글자 ${norm(r.text).length}자. 스캔한 그림 PDF로 보여요.)` });
        return;
      }
      const text = r.text.trim();
      // 초록이 원문에 없으면 맨 앞에 남긴다(사용자가 적은 글을 버리지 않는다)
      const abs = content.trim();
      const keepAbs = !pdf && abs && !norm(text).includes(norm(abs).slice(0, 40));
      if (!pdf) abstractBefore.current = content;
      const body = (keepAbs ? `${abs}\n\n${text}` : text).slice(0, 200_000);
      setContent(body);
      setPdf({ fileName: file.name, pages: r.pages, chars: body.length });
      setTitle((v) => v || r.title || file.name.replace(/\.pdf$/i, ""));
      setPdfMsg({ tone: "ok", text: `원문 ${pagesText} · ${body.length.toLocaleString()}자를 본문으로 넣었어요. PDF 파일은 보관하지 않아요(글자만).${r.refsChars ? ` 참고문헌 ${r.refsChars.toLocaleString()}자는 분석에 쓰이지 않아 뺐어요.` : ""}${text.length > 200_000 ? " 20만 자까지만 넣었어요." : ""}` });
    } catch (e) {
      setPdfMsg({ tone: "bad", text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }
  function removePdf() {
    setContent(abstractBefore.current ?? "");
    abstractBefore.current = null;
    setPdf(null);
    setPdfMsg({ tone: "warn", text: "원문을 뺐어요. 초록만 사용해요." });
  }

  const u = url.trim();
  const isLink = /^https?:\/\//i.test(u);
  const dup = existing.find((m) => m.id !== material?.id && ((isLink && (m.url ?? "").replace(/\/+$/, "").toLowerCase() === u.replace(/\/+$/, "").toLowerCase()) || (title.trim() && norm(m.title) === norm(title))));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!content.trim()) return setError("초록을 붙여 넣거나 원문(PDF)을 넣어 주세요.");
    if (u && !isLink) return setError("링크 칸에는 http:// 또는 https:// 로 시작하는 주소를 적어 주세요. DOI 번호만 있으면 https://doi.org/ 뒤에 붙여 주세요.");
    if (dup && !dupOk) return setDupOk(true);
    setBusy("save");
    try {
      const payload = {
        isOnline: !!u,
        mediaType: "paper",
        title,
        url: u || null,
        source: [authors.trim(), journal.trim()].filter(Boolean).join(" · ").slice(0, 200) || null,
        publishedAt: year.trim() || null,
        content,
        note,
        inputMethod: pdf ? "file" : "manual",
        fileName: pdf ? `${pdf.fileName}${pdf.pages ? ` (${pdf.pages}쪽)` : ""}` : null,
        extractedChars: pdf ? pdf.chars : null,
      };
      const r = material
        ? await api<{ material: Material }>(`/api/materials/${material.id}`, { method: "PATCH", json: payload })
        : await api<{ material: Material }>("/api/materials", { method: "POST", json: payload });
      onSaved(r.material);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  return (
    <form onSubmit={save} className="space-y-5" data-paper-form>
      {kciOn ? (
        <div className="rounded-xl border border-line p-3">
          <span className="mb-2 block text-sm font-semibold">KCI 에서 찾기 <span className="font-normal text-ink-3">(제목에 든 낱말로 · 출처: KCI 한국연구재단)</span></span>
          <div className="flex gap-2">
            <Input value={kciQ} onChange={(e) => setKciQ(e.target.value)} maxLength={100} placeholder="(예시) 청소년 수면" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (kciQ.trim()) searchKci(); } }} />
            <Button type="button" className="shrink-0 cursor-pointer" onClick={searchKci} loading={busy === "kci"} disabled={!kciQ.trim()}>
              <Search size={15} /> 찾기
            </Button>
          </div>
          {kciItems ? (
            kciItems.length ? (
              <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto">
                {kciItems.map((it, i) => (
                  <li key={i}>
                    <button type="button" onClick={() => pickKci(it)} className="w-full cursor-pointer rounded-lg px-2 py-1.5 text-left text-sm hover:bg-paper-2">
                      <b>{it.title}</b> <span className="text-ink-3">{[it.source, it.publishedAt].filter(Boolean).join(", ")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-ink-3">찾은 논문이 없어요.</p>
            )
          ) : null}
        </div>
      ) : null}

      <Field label="논문 링크 또는 DOI" hint="DBpia·KCI·RISS 등 논문 화면의 주소. DOI(10.으로 시작)가 들어 있으면 「정보 채우기」로 제목·저자·학술지·연도를 채워요.">
        <div className="flex gap-2">
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… 또는 https://doi.org/10.…" maxLength={2000} />
          <Button type="button" className="shrink-0 cursor-pointer" onClick={lookup} loading={busy === "lookup"} disabled={!u} title="DOI 로 공개 서지 정보(Crossref)에서 채워요">
            {busy === "lookup" ? null : <Wand2 size={15} />} 정보 채우기
          </Button>
        </div>
      </Field>
      {lookupMsg ? <Notice tone={lookupMsg.tone}>{lookupMsg.text}</Notice> : null}

      <Field label="제목" required>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required />
      </Field>
      <div className="grid gap-4 sm:grid-cols-[2fr_2fr_1fr]">
        <Field label="저자">
          <Input value={authors} onChange={(e) => setAuthors(e.target.value)} maxLength={150} placeholder="(예시) 김하늘, 이바다" />
        </Field>
        <Field label="학술지">
          <Input value={journal} onChange={(e) => setJournal(e.target.value)} maxLength={150} placeholder="(예시) 국어교육연구" />
        </Field>
        <Field label="연도">
          <Input value={year} onChange={(e) => setYear(e.target.value)} maxLength={50} placeholder="2024" />
        </Field>
      </div>

      <div>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold">
            {pdf ? "본문 (원문에서 가져온 글자)" : "초록"}
            <span className="ml-0.5 text-bad">*</span>
            <span className={clsx("ml-2 rounded-full px-2 py-0.5 text-xs font-semibold", pdf ? "bg-ok-soft text-ok" : "bg-paper-2 text-ink-2")} data-paper-state>
              {pdf ? `원문 있음 · ${pdf.pages ? `${pdf.pages}쪽 · ` : ""}${content.length.toLocaleString()}자` : "초록만 있음"}
            </span>
          </span>
          <Button type="button" size="sm" className="cursor-pointer" onClick={() => setPdfOpen((v) => !v)} aria-expanded={pdfOpen}>
            📥 원문(PDF) 넣기
          </Button>
        </div>

        {pdfOpen ? (
          <div className="mb-2 space-y-3 rounded-xl border border-line bg-paper-2/50 p-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <b>① 원문 내려받기</b>
              {isLink ? (
                <a href={u} target="_blank" rel="noreferrer noopener" className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-line-strong bg-surface px-3 py-1.5 font-semibold text-accent hover:bg-paper-2">
                  원문 보러 가기 <ExternalLink size={14} />
                </a>
              ) : (
                <span className="text-ink-3">위 「논문 링크」 칸에 주소를 넣으면 단추가 생겨요.</span>
              )}
              <span className="text-ink-3">새 탭에서 내 계정·학교 인증으로 직접 PDF를 내려받아요.</span>
            </div>
            <div>
              <b>② 내려받은 PDF 올리기</b>
              <div
                onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) onPdf(f); }}
                className={clsx("mt-2 flex flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors", drag ? "border-accent bg-accent-soft" : "border-line-strong bg-surface")}
                data-paper-drop
              >
                {busy === "pdf" ? (
                  <span className="flex items-center gap-2 text-ink-2"><Spinner /> PDF에서 글자를 읽는 중… (쪽수가 많으면 더 걸려요)</span>
                ) : (
                  <>
                    <span className="text-ink-2">PDF 파일을 여기로 끌어다 놓거나</span>
                    <Button type="button" size="sm" className="cursor-pointer" onClick={() => fileRef.current?.click()}>
                      <FileUp size={15} /> PDF 고르기
                    </Button>
                    <span className="text-xs text-ink-3">PDF만 · 20MB까지 · 글자만 뽑아 넣고 파일은 보관하지 않아요</span>
                  </>
                )}
                <input ref={fileRef} type="file" accept=".pdf,application/pdf" className="hidden" data-paper-file onChange={(e) => { const f = e.target.files?.[0]; if (f) onPdf(f); e.target.value = ""; }} />
              </div>
            </div>
          </div>
        ) : null}
        {pdfMsg ? <Notice tone={pdfMsg.tone} className="mb-2"><span data-paper-pdfmsg>{pdfMsg.text}</span></Notice> : null}
        {pdf ? (
          <p className="mb-2 flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
            <span>📎 {pdf.fileName}</span>
            <button type="button" onClick={removePdf} className="inline-flex cursor-pointer items-center gap-0.5 rounded-full border border-line px-2 py-0.5 text-ink-3 hover:text-bad" title="원문 글자를 빼고 초록만 써요">
              <X size={12} /> 원문 빼기
            </button>
          </p>
        ) : null}
        <Textarea
          rows={pdf ? 12 : 7}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="논문 화면의 초록(요약)을 복사해 붙여 넣어요. 원문 PDF를 넣으면 이 칸이 본문으로 바뀌어요."
          className="font-[inherit]"
        />
        <p className="mt-1 text-right text-xs text-ink-3">{content.length.toLocaleString()}자</p>
      </div>

      {error ? <Notice tone="bad">{error}</Notice> : null}
      {dup && dupOk ? <Notice tone="warn">이미 등록된 자료와 같아 보여요: ‘{dup.title}’. 그래도 등록하려면 아래 단추를 한 번 더 누르세요.</Notice> : null}
      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <Button type="button" variant="ghost" className="cursor-pointer" onClick={onCancel}>
          취소
        </Button>
        <Button type="submit" variant="primary" className="cursor-pointer" loading={busy === "save"} disabled={busy === "pdf"}>
          {dup && dupOk ? "그래도 등록" : material ? "고친 내용 저장" : "논문 등록"}
        </Button>
      </div>
    </form>
  );
}
