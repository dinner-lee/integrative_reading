"use client";

import { previewSnippet } from "@/lib/material-preview";
import { focusWords } from "@/lib/tips";
import { hlSegments } from "@/lib/news-search";

import { FileText, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { springs } from "../../motion";
import { useToast } from "../../toast";
import { Button, Card, Empty, Modal, Notice, Segmented, SectionTitle, Spinner, clsx } from "../../ui";
import { useRoomCtx, userKey } from "../context";
import { useStorage } from "../live";
import { QFT_CONTENT } from "@/lib/qft-content";
import { MaterialDetail, MaterialMeta } from "../MaterialDetail";
import { MaterialForm } from "../MaterialForm";
import { PaperForm } from "../PaperForm";
import { KeywordImport } from "../KeywordImport";
import { NewsSearch, NewsThumb } from "../NewsSearch";
import { useMaterialSelect } from "../MaterialSelect";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { useScopedMaterials } from "../Space";
import { CollectSidePanel, pad3 } from "../CollectSidePanel";
import { SourceLink } from "../SourceLink";
import type { Material } from "../types";
import { api } from "@/lib/client/api";

export function CollectStage() {
  const { canEdit, viewer, groupId, space } = useRoomCtx();
  // 개별 생성이면 이 공간 주인이 모은 자료 + 선생님이 준 자료만
  const { materials, error, notify, scopedTo } = useScopedMaterials();
  const [filter, setFilter] = useState<"all" | "mine">("all");
  const [editing, setEditing] = useState<Material | "new" | "paper" | null>(null);
  const [viewing, setViewing] = useState<Material | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importFrom, setImportFrom] = useState<"news" | "keyword">(SCAFFOLD_CONFIG.newsSearch ? "news" : "keyword");
  const toast = useToast();
  const plan = useStorage((root) => root.plan);
  const focus = useStorage((root) => root.qft?.focus ?? "");
  const qft = useStorage((root) => root.qft);
  const ranked = [0, 1, 2].map((i) => { const id = qft?.selectedIds?.[i]; return (id && qft?.questions?.[id]?.text?.trim()) || ""; });
  const questions = useStorage((root) => root.memberPlans?.[userKey(viewer.role, viewer.id)]?.questions ?? "");
  const words = [...new Set([...focusWords(focus, 5), ...ranked.flatMap((q) => focusWords(q)), ...focusWords(questions), ...(qft?.selectedIds ?? []).flatMap((id) => focusWords(qft?.questions?.[id]?.text ?? ""))])];
  const scenario = QFT_CONTENT.find((item) => item.text === focus);
  const [flash, setFlash] = useState<string | null>(null);
  const [column, setColumn] = useState<HTMLDivElement | null>(null);
  const [push, setPush] = useState(0); // 떠 있는 창이 본문을 덮는 만큼 비운다(양수 오른쪽, 음수 왼쪽)
  const flashTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(flashTimer.current), []);

  const list = useMemo(
    () => (materials ?? []).filter((m) => scopedTo || filter === "all" || m.author?.id === viewer.id),
    [materials, filter, viewer.id, scopedTo],
  );
  // 자료번호: 서버가 준 등록 순서 번호(지운 자료도 세어 고정). 없으면(예시 자료) 목록 순서
  const numbered = useMemo(() => list.map((m, i) => ({ ...m, no: m.no ?? i + 1 })), [list]);
  /** 오른쪽 창에서 자료를 누르면 그 카드로 부드럽게 굴리고 잠깐 강조 */
  function jump(m: Material) {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(`material-${m.id}`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    setFlash(m.id);
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(null), 1600);
  }
  const onlineCount = (materials ?? []).filter((m) => m.isOnline).length;

  // LDA(주제 비율)를 쓸 수 있는 양인지 — 기준은 분석 서버 phrases.py 의 LDA_MIN_SENTENCES 한 곳(낱말 지도 응답의 sentences·ldaMinSentences 로 받는다).
  // 묶기·낱말 지도와 같은 요청이라 분석 서버 캐시를 같이 쓴다. 못 받으면(예시 화면·서버 꺼짐) 안내 없이 둔다.
  const [lda, setLda] = useState<{ sentences: number; min: number } | null>(null);
  const ldaIds = (materials ?? []).map((m) => m.id).join(",");
  useEffect(() => {
    if (!ldaIds) return;
    const controller = new AbortController();
    const t = window.setTimeout(() => {
      api<{ sentences?: number; ldaMinSentences?: number }>("/api/phrase-map", { method: "POST", json: { questions: [], materialIds: ldaIds.split(","), personal: space.kind === "personal" }, signal: controller.signal })
        .then((r) => setLda(typeof r.sentences === "number" && typeof r.ldaMinSentences === "number" ? { sentences: r.sentences, min: r.ldaMinSentences } : null))
        .catch(() => { /* 안내 없이 */ });
    }, 600); // 자료를 연달아 넣을 때 매번 부르지 않게
    return () => { window.clearTimeout(t); controller.abort(); };
  }, [ldaIds, space.kind]);
  const ldaCount = materials?.length ?? 0;
  // 기사 몇 개 더 = 모자란 문장 ÷ 지금 자료 한 개의 평균 문장 수(올림)
  const ldaMore = lda && ldaCount && lda.sentences < lda.min ? Math.max(1, Math.ceil((lda.min - lda.sentences) / Math.max(1, lda.sentences / ldaCount))) : 0;

  // 바로 지우고 되돌릴 기회를 준다 (확인 창은 되돌릴 수 없는 일에만). 여러 개 고르기·오른쪽 클릭 메뉴도 여기서
  const pick = useMaterialSelect({
    list,
    canDelete: (m) => canEdit && !(scopedTo && !m.author),
    notify,
    onOpen: setViewing,
    onEdit: setEditing,
    onJump: (m) => jump(m),
    canAdd: canEdit,
    onError: setDeleteError,
  });

  return (
    <div ref={setColumn} className="mx-auto max-w-5xl transition-[padding] duration-200" style={{ paddingRight: push > 0 ? push : undefined, paddingLeft: push < 0 ? -push : undefined }}>
      <CollectSidePanel plan={plan} scenario={scenario} focus={focus} questions={questions} materials={numbered} onJump={jump} menuProps={pick.menuProps} column={column} onPush={setPush} />
      <SectionTitle title="자료 모으기" desc="화제와 관련된 자료를 찾아 등록해요." />
      {canEdit ? (
        <div className="mb-6 flex flex-col items-center gap-2.5" data-testid="collect-actions">
          {/* 뉴스 기사 검색이 주 단추(가운데·길게). 누르면 위로 올라가며 검색 창으로 바뀐다(Modal morphId) */}
          <div className="h-12 w-full max-w-xl">
            {!importing ? (
              <motion.button
                type="button"
                layoutId="news-search-morph"
                data-testid="news-search-open"
                onClick={() => setImporting(true)}
                transition={{ layout: { duration: 0.3, ease: [0.22, 1, 0.36, 1] } }}
                style={{ borderRadius: 999 }}
                className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 bg-accent text-[16px] font-semibold text-white shadow-md hover:brightness-105"
              >
                <Search size={18} /> 뉴스 기사 검색
              </motion.button>
            ) : null}
          </div>
          <span className="flex flex-wrap justify-center gap-2">
            <Button size="sm" variant="ghost" className="cursor-pointer border border-line" onClick={() => setEditing("new")} title="내가 가진 자료를 직접 적어 넣어요">
              <Plus size={14} /> 자료 등록
            </Button>
            <Button size="sm" variant="ghost" className="cursor-pointer border border-line" onClick={() => setEditing("paper")} title="논문의 초록을 넣고, 원문 PDF도 넣을 수 있어요">
              📄 논문 추가
            </Button>
          </span>
        </div>
      ) : null}

      {materials ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-2">
            <span>
            {scopedTo ? (scopedTo.id === viewer.id ? "내 자료" : `${scopedTo.name}의 자료`) : "내 자료"} <b className="text-ink">{materials.length}</b>개 (온라인 {onlineCount}, 오프라인 {materials.length - onlineCount})
            </span>
            {pick.toolbar}
          </div>
          {canEdit && !scopedTo ? (
            <Segmented
              size="sm"
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: "모두" },
                { value: "mine", label: "내가 올린 자료" },
              ]}
            />
          ) : null}
        </div>
      ) : null}

      {lda && ldaCount ? (
        <Notice tone={ldaMore ? "warn" : "ok"} className="mb-4">
          <span data-testid="lda-gate" data-ok={ldaMore ? "false" : "true"}>
            {ldaMore ? (
              <>⚠️ <b>기사 개수가 부족해요.</b> LDA(주제 비율)를 하려면 자료에 문장이 <b>{lda.min}개</b> 이상 있어야 해요. 지금 자료 {ldaCount}개 · 문장 {lda.sentences}개 — 기사를 <b>{ldaMore}개쯤 더</b> 모아 주세요.</>
            ) : (
              <>✓ LDA(주제 비율)를 쓸 수 있어요 — 지금 자료 {ldaCount}개 · 문장 {lda.sentences}개 (기준 {lda.min}개)</>
            )}
          </span>
        </Notice>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {deleteError ? <Notice tone="bad" className="mb-3">{deleteError}</Notice> : null}

      {!materials && !error ? (
        <div className="flex items-center gap-2 py-10 text-sm text-ink-3">
          <Spinner /> 자료를 불러오는 중…
        </div>
      ) : null}

      {materials && list.length === 0 ? (
        <Empty title="아직 모은 자료가 없어요" icon={<FileText size={28} />}>
          {canEdit ? (
            <span className="mb-2 flex flex-col items-center gap-2">
              <span className="text-[15px] font-semibold text-ink">위 「뉴스 기사 검색」으로 자료를 찾아보세요</span>
              <button type="button" onClick={() => setEditing("new")} className="cursor-pointer text-[12.5px] text-ink-3 underline-offset-2 hover:text-ink hover:underline">가진 자료를 직접 넣으려면 「자료 등록」</button>
            </span>
          ) : null}
          {canEdit ? "자료가 4개 이상 모이면 다음 단계에서 내 자료를 묶어 볼 수 있어요." : null}
        </Empty>
      ) : null}

      {/* 빈 곳에서 끌면 네모로 여러 개 고르기 */}
      <div {...pick.areaProps} className="relative -m-2 select-none p-2 pb-16">
      {pick.areaBox}
      <ul className="grid gap-3 md:grid-cols-2">
        <AnimatePresence initial={false}>
        {numbered.map((m) => (
          <motion.li key={m.id} id={`material-${m.id}`} className="scroll-mt-24" layout initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={springs.default}>
            {/* .card 의 그림자(box-shadow)가 ring 을 덮어 안 보이므로 고름·강조는 outline 으로 */}
            <Card className={clsx("relative flex h-full flex-col p-4 outline-offset-2 transition-[outline-color] duration-300", (pick.sel.has(m.id) || flash === m.id) ? "outline-2 outline-accent" : "outline-2 outline-transparent")} {...pick.itemProps(m)}>
              <span className="pointer-events-none absolute right-3 top-1.5 font-mono text-[10px] tabular-nums text-ink-3" title="자료번호" data-testid="material-no">{pad3(m.no)}</span>
              <div className="flex items-center gap-2">
                {pick.checkbox(m)}
                <MaterialMeta m={m} />
              </div>
              <div className="mt-2 flex gap-3">
                {m.imageUrl ? <NewsThumb src={m.imageUrl} label={m.source} size={64} /> : null}
                <div className="min-w-0">
                  <button onClick={() => setViewing(m)} className="text-left text-[15px] font-bold leading-snug hover:text-accent">
                    {m.title}
                  </button>
                  <p className="mt-1 text-[13px] text-ink-3">
                    {[m.source, m.publishedAt].filter(Boolean).join(", ") || "출처 정보 없음"}
                  </p>
                </div>
              </div>
              <span onMouseDown={(e) => e.stopPropagation()}><SourceLink url={m.url} materialId={m.id} stage="collect" className="mt-1 -ml-2.5" /></span>
              <p data-testid="collect-body" role="button" tabIndex={0} title="누르면 전체 보기" onClick={() => { if (!window.getSelection()?.toString()) setViewing(m); }} onKeyDown={(e) => { if (e.key === "Enter") setViewing(m); }} className="mt-2 line-clamp-3 cursor-pointer rounded text-sm leading-relaxed text-ink-2 hover:bg-accent/5">{previewSnippet(m.content, words).text ? hlSegments(previewSnippet(m.content, words).text, words).map((part, i) => part.word ? <b key={i} className="font-extrabold text-ink">{part.text}</b> : part.text) : <span className="text-ink-3">본문이 꼬리말뿐이에요. 원본 사이트로 이동해서 확인해요.</span>}</p>
              <div className="mt-auto flex items-center justify-between pt-3 text-[13px] text-ink-3">
                <span>
                  {m.author?.name ?? "이름 없음"}, {m.content.length.toLocaleString()}자
                </span>
                {canEdit && !(scopedTo && !m.author) ? (
                  <span className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(m)} aria-label="고치기">
                      <Pencil size={14} />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => pick.remove([m])} aria-label="지우기">
                      <Trash2 size={14} />
                    </Button>
                  </span>
                ) : null}
              </div>
            </Card>
          </motion.li>
        ))}
        </AnimatePresence>
      </ul>
      </div>

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === "paper" ? "📄 논문 추가" : editing === "new" ? "자료 등록" : editing?.mediaType === "paper" ? "📄 논문 고치기" : "자료 고치기"} wide>
        {editing !== null && (editing === "paper" || (editing !== "new" && editing.mediaType === "paper")) ? (
          <PaperForm
            material={editing === "paper" ? undefined : editing}
            existing={materials ?? []}
            onCancel={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              notify();
            }}
          />
        ) : editing !== null ? (
          <MaterialForm
            material={editing === "new" ? undefined : editing}
            existing={materials ?? []}
            onCancel={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              notify();
            }}
          />
        ) : null}
      </Modal>
      <Modal open={importing} onClose={() => setImporting(false)} title="🔎 뉴스 기사 검색" wide morphId="news-search-morph">
        {importing && SCAFFOLD_CONFIG.newsSearch && SCAFFOLD_CONFIG.importSources.length ? (
          <div className="mb-4">
            <Segmented
              value={importFrom}
              onChange={setImportFrom}
              options={[
                { value: "news", label: "🔎 뉴스 검색" },
                { value: "keyword", label: "🔑 키워드로 불러오기" },
              ]}
            />
          </div>
        ) : null}
        {importing && importFrom === "news" ? (
          <NewsSearch
            storeKey={`${groupId}:collect`} topic={plan?.topic ?? ""} focus={focus} questions={questions} ranked={ranked}
            existing={materials ?? []}
            onDone={(created, skipped, results) => {
              setImporting(false);
              notify();
              const full = results.filter((r) => r.full).length;
              toast({ message: `기사 ${created}건을 추가했어요(본문 ${full}건, 요약만 ${created - full}건).${skipped ? ` 이미 있던 ${skipped}건은 건너뛰었어요.` : ""}` });
            }}
          />
        ) : importing ? (
          <KeywordImport
            topic={plan?.topic ?? ""} focus={focus} questions={questions} storeKey={`${groupId}:collect`}
            existing={materials ?? []}
            onDone={(created, skipped) => {
              setImporting(false);
              notify();
              toast({ message: `자료 ${created}개를 추가했어요.${skipped ? ` 이미 있던 ${skipped}개는 건너뛰었어요.` : ""}` });
            }}
          />
        ) : null}
      </Modal>
      {pick.menuEl}
      <MaterialDetail material={viewing} onClose={() => setViewing(null)} stage="collect" />
    </div>
  );
}
