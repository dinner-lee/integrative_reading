"use client";

import type { Editor } from "@tiptap/react";
import { PanelLeftOpen } from "lucide-react";
import { AnimatePresence, LayoutGroup, motion, type PanInfo } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { EvidenceCoach } from "../write/EvidenceCoach";
import { ScaffoldProgress } from "../write/ScaffoldProgress";
import { GROUP_DRAFT_FIELD, studentDraftField } from "@/lib/rooms";
import { track } from "@/lib/client/logger";
import { project, springs } from "../../motion";
import { Spinner, clsx } from "../../ui";
import { useRoomCtx, useGroupWord } from "../context";
import { useMaterials } from "../hooks";
import { DocTitle } from "../write/DocTitle";
import { DraftEditor } from "../write/DraftEditor";
import { KoToolbar } from "../write/KoToolbar";
import { TemplateView, TrashModal, VersionSidebar, useTemplate, useVersions, versionField } from "../write/Versions";
import { Button } from "../../ui";
import { BasketPanel, FloatingBasket, useWideScreen } from "./BasketPanel";
import { useBasketItems } from "./BasketEvidence";
import { CopyButton } from "../analysis/WordDetail";
import { WrapTool } from "../write/WrapTool";
import { setWriteBridge } from "../write/sentencePanel";
import { useStorage } from "../live";
import type { MySentence } from "@/lib/pairs";

type DocTab = { key: string; label: string; field: string; editable: boolean };
const SIDEBAR_W = 300;

export function WriteStage() {
  const { groupId, canEdit, viewer, members, writingMode, stageModes, me } = useRoomCtx();
  const gw = useGroupWord();
  const { materials } = useMaterials(groupId);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [sidebar, setSidebar] = useState(false); // 12/17 사장님: 왼쪽 사이드바는 처음엔 접힘
  const onEditor = useCallback((e: Editor | null) => setEditor(e), []);
  // 화면 폭이 아니라 글 카드의 실제 폭으로 정한다: 양옆 안내 칸이 열려 카드가 좁으면 참고 칸을 시트로 빼서 글 쓰는 칸을 넓게
  const cardRef = useRef<HTMLDivElement>(null);
  const loaded = !!materials;
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    let was: boolean | null = null;
    const ro = new ResizeObserver(() => {
      const narrow = el.clientWidth < SIDEBAR_W + 460;
      if (narrow === was) return;
      was = narrow;
      setMobile(narrow);
      if (narrow) setSidebar(false);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [loaded]);

  const isStudentInGroup = viewer.role === "student" && canEdit;
  const tabs: DocTab[] = [];
  if (writingMode !== "individual") {
    tabs.push({ key: "group", label: `${gw} 글`, field: GROUP_DRAFT_FIELD, editable: canEdit });
  }
  if (writingMode !== "group") {
    if (isStudentInGroup) tabs.push({ key: "mine", label: "내 글", field: studentDraftField(viewer.id), editable: true });
    members
      .filter((m) => !(isStudentInGroup && m.id === viewer.id))
      .forEach((m) => tabs.push({ key: m.id, label: `${m.name}의 글`, field: studentDraftField(m.id), editable: false }));
  }
  const [active, setActive] = useState(tabs[0]?.key);
  const tab = tabs.find((t) => t.key === active) ?? tabs[0];
  const mine = useStorage((root) => (root.mySentences ?? []) as readonly MySentence[]);
  // 표현하기에도 같은 문장 바구니(아래쪽 떠 있는 창, 자리 공유). 여기서는 보기·복사만 — 12/17 사장님
  const wideBasket = useWideScreen();
  const basketItems = useBasketItems(wideBasket && viewer.role === "student");
  const canBox = !!materials && !!tab?.editable && !!me?.classroom.sandbox && viewer.role === "student";
  useEffect(() => {
    setWriteBridge(canBox ? { editor, mine } : null);
    return () => setWriteBridge(null);
  }, [canBox, editor, mine]);
  // 12/17 사장님 표현하기 재구성: 글마다 종이 여러 장(왼쪽 사이드바) · 위쪽 「조직하기(템플릿)」/「빈 종이」 탭
  const base = tab?.field ?? GROUP_DRAFT_FIELD;
  const versions = useVersions(base);
  const [verOf, setVerOf] = useState<Record<string, string>>({});
  const verId = versions.live.some((x) => x.id === verOf[base]) ? verOf[base] : "0";
  const field = versionField(base, verId);
  const [modeOf, setModeOf] = useState<Record<string, "tpl" | "blank">>({});
  const mode = modeOf[field] ?? ((() => { try { return localStorage.getItem(`writeMode:${field}`) as "tpl" | "blank" | null; } catch { return null; } })() || "tpl");
  const setMode = (m: "tpl" | "blank") => { setModeOf((o) => ({ ...o, [field]: m })); try { localStorage.setItem(`writeMode:${field}`, m); } catch {} track("write.mode", { mode: m }, { stage: "write" }); };
  const tpl = useTemplate(field);
  const [gear, setGear] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [importAsk, setImportAsk] = useState(false);
  const openVersion = (id: string) => setVerOf((o) => ({ ...o, [base]: id }));
  const newVersion = () => { const id = versions.add(versions.titleOf(verId)); openVersion(id); setSidebar(true); };
  const importTemplate = (how: "append" | "replace") => {
    const text = tpl.plain();
    if (!editor || !text) return setImportAsk(false);
    const html = text.split("\n\n").map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`).join("");
    if (how === "replace") editor.commands.setContent(html, { emitUpdate: true }); else editor.chain().focus("end").insertContent(html).run();
    track("write.template_import", { how }, { stage: "write" });
    setImportAsk(false);
  };

  if (!materials) {
    return (
      <div className="flex items-center gap-2 py-10 text-sm text-ink-3">
        <Spinner /> 불러오는 중…
      </div>
    );
  }

  // 개인 글 탭이면 그 학생 기준으로 개요·선정·계획을 이어 받는다
  const tabOwner = !tab || tab.key === "group" ? null : tab.key === "mine" ? { id: viewer.id, name: viewer.name } : (members.find((m) => m.id === tab.key) ?? null);
  // 개별 생성이면 개인 글 옆에는 그 학생이 모은 자료(+선생님이 준 자료)만
  const sideMaterials = tabOwner && stageModes.generate === "individual" ? materials.filter((m) => !m.author || m.author.id === tabOwner.id) : materials;
  void sideMaterials;
  // 왼쪽 사이드바 = 내 종이 목록(예전 「개요와 자료」 칸은 12/17 사장님 지시로 뺌)
  const panel = <VersionSidebar v={versions} active={verId} onOpen={openVersion} editable={!!tab?.editable} onNew={newVersion} />;

  // 모바일 시트: 왼쪽에서 들어오고 왼쪽으로 나간다(같은 길). 놓는 속도의 방향으로 닫힐지 정한다.
  function onSheetDragEnd(_: unknown, info: PanInfo) {
    const projected = info.offset.x + project(info.velocity.x);
    if (projected < -SIDEBAR_W * 0.4 || info.velocity.x < -600) setSidebar(false);
  }

  return (
    <>
    {wideBasket && basketItems.length ? <FloatingBasket><BasketPanel wide items={basketItems} className="rounded-t-none" renderItem={(key, it) => (
      <div data-own={it.own || undefined} className={clsx("relative rounded-xl p-2.5 text-[13px] shadow-sm", it.own ? "border-2 border-dashed border-[#D97757] bg-[#fff7f2] pt-6" : "bg-surface")}>
        {it.own ? <span className="absolute right-2 top-1.5 rounded-full bg-[#D97757] px-2 py-0.5 text-[10.5px] font-bold text-white">{it.own === "own" ? "직접 만든 문장" : "AI 예시 → 내 말로"}</span> : null}
        <p className="select-text leading-snug">{it.sentence}</p>
        <div className="mt-1 flex items-center gap-2 text-[11.5px] text-ink-3"><span className="min-w-0 flex-1 truncate">{it.own ? "" : materials.find((m) => m.id === it.materialId)?.title ?? ""}</span><CopyButton text={it.sentence} /></div>
      </div>
    )} /></FloatingBasket> : null}
    <div ref={cardRef} className="card overflow-clip">
      <div className="flex min-h-[calc(100dvh-140px)]">
        {!mobile ? (
          <motion.aside
            initial={false}
            animate={{ width: sidebar ? SIDEBAR_W : 0 }}
            transition={springs.default}
            className="shrink-0 overflow-clip bg-panel"
            aria-hidden={!sidebar}
          >
            <div className="sticky top-[84px] h-[calc(100dvh-100px)]" style={{ width: SIDEBAR_W }}>
              {panel}
            </div>
          </motion.aside>
        ) : null}
        <AnimatePresence>
          {mobile && sidebar ? (
            <>
              <motion.div
                key="scrim"
                className="fixed inset-0 z-30 bg-black/30"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                onClick={() => setSidebar(false)}
              />
              <motion.aside
                key="sheet"
                className="material-panel fixed inset-y-0 left-0 z-40 w-[300px] touch-none"
                initial={{ x: -SIDEBAR_W }}
                animate={{ x: 0 }}
                exit={{ x: -SIDEBAR_W }}
                transition={springs.sheet}
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={{ left: 0.9, right: 0.05 }}
                dragMomentum={false}
                onDragEnd={onSheetDragEnd}
                aria-label="개요와 자료"
              >
                {panel}
              </motion.aside>
            </>
          ) : null}
        </AnimatePresence>

        <section className="min-w-0 flex-1">
          {/* 제목: 도구 줄 위, 문서마다 따로 */}
          {tab ? (
            <div className="px-6 pb-1 pt-7 sm:px-10">
              <DocTitle key={field} field={field} editable={tab.editable} />
            </div>
          ) : null}
          {/* 카드 머리: 왼쪽 글 도구(회색 원), 오른쪽 문서 전환·사이드바 */}
          <div className="sticky top-[76px] z-10 flex flex-wrap items-center gap-2 bg-surface/95 px-4 pb-2 pt-4 backdrop-blur sm:px-8">
            {!sidebar ? (
              <button
                type="button"
                onClick={() => setSidebar(true)}
                className="pressable flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-paper-2 text-ink-2 hover:bg-paper-3 hover:text-ink"
                aria-label="사이드바 열기"
                aria-expanded={false}
              >
                <PanelLeftOpen size={18} className="shrink-0" />
              </button>
            ) : null}
            <div role="tablist" aria-label="쓰는 방식" data-testid="write-mode" className="flex shrink-0 gap-0.5 rounded-full bg-paper-2 p-0.5 text-[13.5px]">
              {([["tpl", "조직하기 (템플릿 적용)"], ["blank", "빈 종이 (템플릿 없음)"]] as const).map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={mode === k} data-write-mode={k} onClick={() => setMode(k)} className={clsx("cursor-pointer rounded-full px-3 py-1 transition-colors duration-200", mode === k ? "bg-surface font-semibold text-ink shadow-sm" : "text-ink-2 hover:text-ink")}>{label}</button>
              ))}
            </div>
            {mode === "blank" ? (tab?.editable ? <KoToolbar editor={editor} /> : <span className="text-[13px] text-ink-3">읽기 전용. 글자를 골라 댓글을 남길 수 있어요.</span>) : null}
            {mode === "blank" && tab && me?.classroom.sandbox ? <WrapTool key={field} editor={editor} field={field} canInsert={tab.editable && viewer.role === "student"} /> : null}
            <div className="ml-auto flex items-center gap-2">
              <div className="relative">
                <button type="button" data-testid="write-gear" onClick={() => setGear((g) => !g)} aria-expanded={gear} aria-label="설정" title="설정 · 휴지통" className="pressable flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-paper-2 text-ink-2 hover:bg-paper-3 hover:text-ink">⚙</button>
                {gear ? <div role="menu" className="absolute right-0 top-10 z-30 min-w-[160px] rounded-xl border border-line bg-surface p-1 shadow-xl" onMouseLeave={() => setGear(false)}>
                  <button type="button" role="menuitem" data-testid="write-trash-open" onClick={() => { setGear(false); setTrashOpen(true); }} className="flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-1.5 text-left text-[13px] hover:bg-paper-2">🗑️ 휴지통 <span className="ml-auto text-ink-3">{versions.trash.length}</span></button>
                </div> : null}
              </div>
              {tabs.length > 1 ? (
                <LayoutGroup id={`docs-${groupId}`}>
                  <div className="flex flex-wrap gap-0.5 rounded-full bg-paper-2 p-0.5" role="tablist">
                    {tabs.map((t) => {
                      const on = t.key === tab?.key;
                      return (
                        <button
                          key={t.key}
                          role="tab"
                          aria-selected={on}
                          onClick={() => {
                            setActive(t.key);
                            track("write.switch_doc", { field: t.field }, { stage: "write" });
                          }}
                          className={clsx("pressable relative rounded-full px-3 py-1 text-sm", on ? "font-semibold text-ink" : "text-ink-2 hover:text-ink")}
                        >
                          {on ? <motion.span layoutId="doc-pill" className="pill-thumb absolute inset-0 rounded-full" transition={springs.quick} aria-hidden /> : null}
                          <span className="relative">{t.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </LayoutGroup>
              ) : null}
            </div>
          </div>
          {SCAFFOLD_CONFIG.enabled && SCAFFOLD_CONFIG.coachApi && tab?.editable && viewer.role === "student" ? <EvidenceCoach editor={editor} materials={sideMaterials} owner={tabOwner} /> : null}
          {SCAFFOLD_CONFIG.enabled && tab && mode === "blank" ? <ScaffoldProgress key={field} editor={editor} /> : null}
          <div className="px-6 pb-16 pt-6 sm:px-10">
            {tab && mode === "tpl" ? <TemplateView key={field} field={field} editable={tab.editable} /> : null}
            {tab && mode === "blank" && tab.editable ? (
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <Button variant="ghost" data-testid="tpl-import" disabled={!tpl.lines.length} title={tpl.lines.length ? "템플릿 탭의 글을 그냥 글로 붙여 넣어요" : "조직하기에서 넣은 문장이 아직 없어요"} onClick={() => setImportAsk(true)}>📥 조직하기 (템플릿)에서 여기로 가져오기</Button>
                {importAsk ? <span className="flex items-center gap-1.5 rounded-full bg-paper-2 px-2 py-1 text-[13px]">어떻게 넣을까요? <Button variant="primary" className="!px-2.5 !py-1 text-[12.5px]" onClick={() => importTemplate("append")}>뒤에 붙이기</Button><Button variant="ghost" className="!px-2.5 !py-1 text-[12.5px]" onClick={() => { if (window.confirm("지금 쓴 글을 지우고 템플릿 글로 바꿀까요? (⌘Z 로 되돌릴 수 있어요)")) importTemplate("replace"); }}>덮어쓰기</Button><button type="button" onClick={() => setImportAsk(false)} className="cursor-pointer px-1 text-ink-3">✕</button></span> : null}
                <span className="ml-auto text-[12px] text-ink-3">✓ 칠 때마다 자동 저장돼요</span>
              </div>
            ) : null}
            {tab && mode === "blank" ? (
              <DraftEditor
                key={field}
                field={field}
                editable={tab.editable}
                onEditor={onEditor}
                placeholder={
                  tab.key === "group"
                    ? (gw === "모둠" ? "모둠이 함께 쓰는 글이에요." : "내 프로젝트 글이에요.") + " 왼쪽 개요를 넣고 시작해 보세요."
                    : "개요와 자료를 참고해서 글을 써요."
                }
              />
            ) : !tab ? (
              <p className="text-sm text-ink-3">쓸 글이 없어요.</p>
            ) : null}
          </div>
        </section>
      </div>
      {tab?.editable ? <div className="sticky bottom-3 z-20 flex px-3 pb-3">
        <button type="button" data-testid="version-new" onClick={newVersion} className="pressable cursor-pointer rounded-full border border-[#D97757] bg-surface px-4 py-2 text-[13.5px] font-semibold text-[#C8643F] shadow-md hover:bg-[#fff4ee]">＋ 다른 버전으로 또 쓰기</button>
      </div> : null}
    </div>
    <TrashModal open={trashOpen} onClose={() => setTrashOpen(false)} v={versions} />
    </>
  );
}
