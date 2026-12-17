"use client";

import type { Editor } from "@tiptap/react";
import { PanelLeftOpen } from "lucide-react";
import { AnimatePresence, LayoutGroup, motion, type PanInfo } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { SCAFFOLD_CONFIG } from "@/lib/scaffold-config";
import { WriteCheck } from "../write/WriteCheck";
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
import { RefSidebar } from "../write/RefSidebar";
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
  const panel = <RefSidebar key={tabOwner?.id ?? "group"} editor={editor} materials={sideMaterials} canInsert={!!tab?.editable} owner={tabOwner} onCollapse={() => setSidebar(false)} />;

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
              <DocTitle key={tab.field} field={tab.field} editable={tab.editable} />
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
            {tab?.editable ? <KoToolbar editor={editor} /> : <span className="text-[13px] text-ink-3">읽기 전용. 글자를 골라 댓글을 남길 수 있어요.</span>}
            {tab && me?.classroom.sandbox ? <WrapTool key={tab.field} editor={editor} field={tab.field} canInsert={tab.editable && viewer.role === "student"} /> : null}
            <div className="ml-auto flex items-center gap-2">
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
          {SCAFFOLD_CONFIG.enabled && SCAFFOLD_CONFIG.writeCheck && tab?.editable && viewer.role === "student" ? <WriteCheck editor={editor} materials={sideMaterials} owner={tabOwner} /> : null}
          {SCAFFOLD_CONFIG.enabled && SCAFFOLD_CONFIG.coachApi && tab?.editable && viewer.role === "student" ? <EvidenceCoach editor={editor} materials={sideMaterials} owner={tabOwner} /> : null}
          {SCAFFOLD_CONFIG.enabled && tab ? <ScaffoldProgress key={tab.field} editor={editor} /> : null}
          <div className="px-6 pb-16 pt-6 sm:px-10">
            {tab ? (
              <DraftEditor
                key={tab.field}
                field={tab.field}
                editable={tab.editable}
                onEditor={onEditor}
                placeholder={
                  tab.key === "group"
                    ? (gw === "모둠" ? "모둠이 함께 쓰는 글이에요." : "내 프로젝트 글이에요.") + " 왼쪽 개요를 넣고 시작해 보세요."
                    : "개요와 자료를 참고해서 글을 써요."
                }
              />
            ) : (
              <p className="text-sm text-ink-3">쓸 글이 없어요.</p>
            )}
          </div>
        </section>
      </div>
    </div>
    </>
  );
}
