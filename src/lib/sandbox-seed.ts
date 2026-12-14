import "server-only";
import { LiveList, LiveMap, LiveObject, type PlainLsonObject } from "@liveblocks/node";
import type { Prisma } from "@prisma/client";
import { nanoid } from "nanoid";
import * as Y from "yjs";
import { initialStorage } from "@/components/workspace/storage";
import { db } from "./db";
import { exampleMaterials, sentencesOf } from "./example-data";
import runsJson from "./example-runs.json";
import { liveblocks } from "./liveblocks-server";
import { logEvent } from "./log";
import { citation } from "./media";
import { GROUP_DRAFT_FIELD, groupRoomId } from "./rooms";
import { SEED_AUTHOR } from "./sandbox";
import { EXAMPLES, type ExampleSet } from "./scaffold-examples";

/*
 * 시험용 반(88888) 모둠에 「예시 보기」 모범작 한 벌(EXAMPLES)을 실제 자료로 넣는다.
 * 진행 상태는 스키마를 늘리지 않으려고 EventLog(type = sandbox.seed)의 가장 최근 줄로 적는다.
 * 권한(시험용 반인지)은 부르는 쪽(/api/me/groups/[id]/seed)이 검사한다. 여기는 주어진 모둠에만 쓴다.
 */
export const SEED_SCOPES = ["plan", "collect", "analyze", "all"] as const;
export type SeedScope = (typeof SEED_SCOPES)[number];
export type SeedMode = "replace" | "fill";
export type SeedState = { status: "running" | "done" | "failed" | "cleared"; step: number; total: number; label: string; set: number; scope: SeedScope; mode: SeedMode; error?: string; skipped?: string[]; materialIds?: string[] };
const TYPE = "sandbox.seed";
/** 시드 작성자 이름(학생 실명 대신). 시험용 반에 모둠 없는 학생 한 줄로 둔다 */
export { SEED_AUTHOR };
const STEPS = ["계획", "수집", "분석", "조직", "표현", "성찰"];
const stepsOf = (scope: SeedScope) => (scope === "all" ? 6 : SEED_SCOPES.indexOf(scope) + 1);
/** 서버가 중간에 꺼져 「넣는 중」으로 남은 줄은 이 시간이 지나면 실패로 본다 */
const STALE_MS = 90_000;
const REFLECT_KEYS = ["compare", "conditions", "limit"] as const;
const BASKET = "basket2:";

type Target = { classroomId: string; groupId: string };
type Answers = Record<string, string>;

/** 모둠별 가장 최근 예시 상태 */
export async function seedStates(classroomId: string, groupIds: string[]) {
  const rows = groupIds.length
    ? await db.eventLog.findMany({ where: { classroomId, type: TYPE, groupId: { in: groupIds } }, orderBy: { id: "desc" }, distinct: ["groupId"], select: { groupId: true, payload: true, createdAt: true } })
    : [];
  return new Map(
    rows.map((r) => {
      const s = r.payload as unknown as SeedState;
      const stale = s.status === "running" && Date.now() - r.createdAt.getTime() > STALE_MS;
      return [r.groupId!, stale ? { ...s, status: "failed" as const, error: "중간에 멈췄어요. 다시 시도해 주세요." } : s];
    }),
  );
}
export const seedState = async (t: Target) => (await seedStates(t.classroomId, [t.groupId])).get(t.groupId) ?? null;
const say = (t: Target, by: { id: string; name: string }, state: SeedState) =>
  logEvent({ classroomId: t.classroomId, groupId: t.groupId, actorType: "student", actorId: by.id, actorName: by.name, type: TYPE, payload: state as unknown as Prisma.InputJsonValue });

async function loadDraft(room: string) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, new Uint8Array(await liveblocks().getYjsDocumentAsBinaryUpdate(room)));
  return { doc, frag: doc.getXmlFragment(GROUP_DRAFT_FIELD), before: Y.encodeStateVector(doc) };
}
const sendDraft = (room: string, d: { doc: Y.Doc; before: Uint8Array }) => liveblocks().sendYjsBinaryUpdate(room, Y.encodeStateAsUpdate(d.doc, d.before));
const para = (text: string) => { const p = new Y.XmlElement("paragraph"); p.insert(0, [new Y.XmlText(text)]); return p; };

/** 확인 창을 띄울지: 모둠에 이미 내용이 있나 */
export async function hasContent(t: Target) {
  if (await db.material.count({ where: { groupId: t.groupId, deletedAt: null } })) return true;
  if (await db.analysisRun.count({ where: { groupId: t.groupId } })) return true;
  const room = groupRoomId(t.classroomId, t.groupId);
  const lb = liveblocks();
  try { await lb.getRoom(room); } catch { return false; }
  const b = await lb.getStorageDocument(room, "json");
  if (Object.keys(b.qft?.questions ?? {}).length || Object.values(b.plan ?? {}).some((v) => v?.trim()) || b.clusters?.length || b.outline?.some((s) => s.point?.trim())) return true;
  return (await loadDraft(room)).frag.length > 0;
}

const basketCards = (e: (typeof EXAMPLES)[number], mats: { id: string; content: string }[]) =>
  Object.fromEntries(e.baskets.map((b, i) => {
    const m = mats[b.m];
    return [`${BASKET}${m.id}:${b.s}`, JSON.stringify({ basket: b.basket, materialId: m.id, sentenceNumber: b.s, sentence: sentencesOf(m)[b.s - 1], question: e.picks[b.q], why: b.why, at: i + 1 })];
  }));

/** 학생 기록(바구니·성찰)에 합치기: 이미 쓴 답은 덮지 않는다. 넣은 키를 돌려준다 */
async function mergeAnswers(studentIds: string[], add: Answers) {
  const wrote: [string, string[]][] = [];
  for (const studentId of studentIds) {
    const cur = ((await db.reflection.findUnique({ where: { studentId } }))?.answers as Answers) ?? {};
    const keys = Object.keys(add).filter((k) => add[k] && !cur[k]?.trim());
    if (!keys.length) continue;
    const answers = { ...cur, ...Object.fromEntries(keys.map((k) => [k, add[k]])) };
    await db.reflection.upsert({ where: { studentId }, create: { studentId, answers }, update: { answers } });
    wrote.push([studentId, keys]);
  }
  return wrote;
}
async function dropAnswers(studentIds: string[], drop: (key: string, value: string) => boolean) {
  for (const r of await db.reflection.findMany({ where: { studentId: { in: studentIds } } })) {
    const cur = r.answers as Answers;
    const answers = Object.fromEntries(Object.entries(cur).filter(([k, v]) => !drop(k, v)));
    if (Object.keys(answers).length !== Object.keys(cur).length) await db.reflection.update({ where: { id: r.id }, data: { answers } });
  }
}

const planOf = (e: (typeof EXAMPLES)[number], i: number) => new LiveObject({ ...e.memberPlans[i % e.memberPlans.length] });

/** 예시가 든 모둠에 나중에 들어온 학생: 내 계획 질문·바구니·성찰 일부를 그 학생 몫으로 넣는다(빈 칸만) */
export async function joinSeeded(t: Target, studentId: string) {
  const s = await seedState(t);
  if (s?.status !== "done") return;
  const e = EXAMPLES[s.set];
  await liveblocks().mutateStorage(groupRoomId(t.classroomId, t.groupId), ({ root }) => {
    const plans = root.get("memberPlans");
    if (plans && !plans.get(`s:${studentId}`)?.get("questions")?.trim()) plans.set(`s:${studentId}`, planOf(e, plans.size));
  });
  if (!s.materialIds?.length) return;
  const mats = await db.material.findMany({ where: { id: { in: s.materialIds } }, select: { id: true, content: true } });
  const ordered = s.materialIds.map((id) => mats.find((m) => m.id === id)).filter((m) => !!m);
  if (ordered.length !== e.materials.length) return;
  const steps = stepsOf(s.scope);
  await mergeAnswers([studentId], { ...(steps >= 3 ? basketCards(e, ordered) : {}), ...(steps >= 6 ? Object.fromEntries(REFLECT_KEYS.map((k) => [k, e.reflection[k]])) : {}) });
}

/** 빈 모둠으로: 자료는 숨기고(deletedAt), 분석 기록·방 내용·글·이 모둠 자료의 바구니를 지운다 */
export async function clearGroup(t: Target) {
  const room = groupRoomId(t.classroomId, t.groupId);
  const lb = liveblocks();
  const mats = await db.material.findMany({ where: { groupId: t.groupId }, select: { id: true } });
  await db.$transaction([
    db.material.updateMany({ where: { groupId: t.groupId, deletedAt: null }, data: { deletedAt: new Date() } }),
    db.analysisRun.deleteMany({ where: { groupId: t.groupId } }),
  ]);
  const ids = (await db.student.findMany({ where: { classroomId: t.classroomId }, select: { id: true } })).map((s) => s.id);
  const texts = new Set(EXAMPLES.flatMap((e) => REFLECT_KEYS.map((k) => e.reflection[k])));
  await dropAnswers(ids, (k, v) => (k.startsWith(BASKET) && mats.some((m) => k.startsWith(`${BASKET}${m.id}:`))) || texts.has(v));
  try { await lb.getRoom(room); } catch { return; }
  await lb.mutateStorage(room, ({ root }) => {
    root.delete("qft");
    for (const [k, v] of Object.entries(initialStorage())) root.set(k as "plan", v as never);
  });
  const d = await loadDraft(room);
  if (d.frag.length) { d.frag.delete(0, d.frag.length); await sendDraft(room, d); }
}

export type SeedJob = Target & { set: number; scope: SeedScope; mode: SeedMode; by: { id: string; name: string }; /** 시연 반(src/lib/demo.ts): set 번 예시를 손본 판. 분석 기록은 set 번 것을 그대로 쓴다 */ example?: ExampleSet };

/**
 * 단계별로 넣고 단계마다 상태를 적는다. 실패하면 이번에 넣은 것을 거꾸로 되돌린다.
 * failAt 은 되돌리기 시험용(그 단계에서 일부러 실패).
 */
export async function runSeed(job: SeedJob, failAt?: number) {
  const { set, scope, mode } = job;
  const e = job.example ?? EXAMPLES[set];
  const total = stepsOf(scope);
  const base = { total, set, scope, mode };
  const lb = liveblocks();
  const room = groupRoomId(job.classroomId, job.groupId);
  const replace = mode === "replace";
  const undo: (() => Promise<unknown>)[] = [];
  const skipped: string[] = [];
  const now = Date.now();
  try {
    await lb.getOrCreateRoom(room, { defaultAccesses: [] });
    const snapshot: PlainLsonObject = await lb.getStorageDocument(room);
    undo.push(async () => {
      await lb.deleteStorageDocument(room);
      if (Object.keys(snapshot.data).length) await lb.initializeStorageDocument(room, snapshot);
    });
    const author = await db.student.upsert({ where: { classroomId_name: { classroomId: job.classroomId, name: SEED_AUTHOR } }, create: { classroomId: job.classroomId, name: SEED_AUTHOR }, update: {} });
    const who = { authorId: `s:${author.id}`, authorName: SEED_AUTHOR };
    const members = [...new Set([job.by.id, ...(await db.student.findMany({ where: { groupId: job.groupId }, select: { id: true } })).map((s) => s.id)])];
    let oldRuns: string[] = [];
    let old: string[] = [];
    if (replace) {
      old = (await db.material.findMany({ where: { groupId: job.groupId, deletedAt: null }, select: { id: true } })).map((m) => m.id);
      oldRuns = (await db.analysisRun.findMany({ where: { groupId: job.groupId }, select: { id: true } })).map((r) => r.id);
      await db.material.updateMany({ where: { id: { in: old } }, data: { deletedAt: new Date() } });
      undo.push(() => db.material.updateMany({ where: { id: { in: old } }, data: { deletedAt: null } }));
    }
    let mats: { id: string; title: string; source: string | null; publishedAt: string | null; url: string | null; isOnline: boolean; content: string }[] = [];
    const mid = (m: number) => mats[m].id;

    const steps: (() => Promise<void>)[] = [
      // ① 계획: 상황·질문·분류·순위와 이유·계획·모둠원의 생각
      () => lb.mutateStorage(room, ({ root }) => {
        const had = root.get("qft");
        if (replace || !had || !had.get("questions")?.size) {
          const ids = new Map(e.questions.map((q) => [q.text, nanoid(8)]));
          const questions = new LiveMap(e.questions.map((q) => { const id = ids.get(q.text)!; return [id, new LiveObject({ id, text: q.text, mark: q.mark, ...who, ...(q.from ? { parentId: ids.get(q.from)! } : {}) })] as const; }));
          root.set("qft", new LiveObject({ focus: e.focus, focusSource: "recommended" as const, questions, selectedIds: e.picks.map((p) => ids.get(p)!), reason: e.reason }));
        } else skipped.push("질문");
        const plan = root.get("plan");
        if (!plan) root.set("plan", new LiveObject({ ...e.plan }));
        else for (const k of ["topic", "purpose", "audience", "format"] as const) if (replace || !plan.get(k)?.trim()) plan.set(k, e.plan[k]);
        let plans = root.get("memberPlans");
        if (replace || !plans) { plans = new LiveMap(); root.set("memberPlans", plans); }
        members.forEach((id, i) => { if (!plans.get(`s:${id}`)?.get("questions")?.trim()) plans.set(`s:${id}`, planOf(e, i)); });
      }),
      // ② 수집: 예시 세트의 가상 자료(밖에서 긁어 오지 않는다). 썸네일은 주소 대신 작은 그림 데이터
      async () => {
        if (!replace && (await db.material.count({ where: { groupId: job.groupId, deletedAt: null } }))) {
          // 빈 칸만: 앞서 넣은 같은 세트의 예시 자료가 그대로 있으면 그것을 이어서 쓴다(수집까지 → 분석까지)
          const had = await db.material.findMany({ where: { groupId: job.groupId, deletedAt: null, authorId: author.id }, orderBy: { createdAt: "asc" } });
          const same = e.materials.map((x) => had.find((m) => m.title === x.title));
          if (same.every((m) => !!m)) mats = same;
          skipped.push("자료");
          return;
        }
        mats = await db.$transaction(exampleMaterials(e, job.groupId).map((m, i) => db.material.create({
          data: { classroomId: job.classroomId, groupId: job.groupId, authorId: author.id, isOnline: m.isOnline, mediaType: m.mediaType, title: m.title, source: m.source, publishedAt: m.publishedAt, imageUrl: m.imageUrl, content: m.content, note: m.note, createdAt: new Date(now + i) },
        })));
        undo.push(() => db.material.deleteMany({ where: { id: { in: mats.map((m) => m.id) } } }));
      },
      // ③ 분석: 분석 1.0 기록 두 번(뒤의 것 채택)·묶음·선정/보류/제외·분석 조건 + 분석 2.0 바구니
      async () => {
        if (!mats.length) { skipped.push("분석"); return; }
        const fixed = JSON.parse(JSON.stringify(runsJson[set]).replace(/ex-m(\d+)/g, (_, n) => mid(Number(n) - 1))) as Record<"first" | "adopted", { method: string; k: number; clusters: { size: number; terms: { term: string }[] }[]; metrics: Prisma.InputJsonValue; warnings: string[] }>;
        const mining = { k: 3, minDf: 1, maxDf: 1, ngram: 1 as const };
        const preprocess = { pos: "nouns" as const, stopwords: e.stopwords, minLength: 1 };
        const make = (r: (typeof fixed)["first"], first: boolean) => db.analysisRun.create({
          data: {
            groupId: job.groupId, createdById: author.id, method: r.method, materialIds: mats.map((m) => m.id), result: r as unknown as Prisma.InputJsonValue,
            params: { preprocess: { ...preprocess, stopwords: first ? [] : e.stopwords }, mining },
            summary: { k: r.k, clusters: r.clusters.map((c) => ({ size: c.size, terms: c.terms.slice(0, 5).map((x) => x.term) })), metrics: r.metrics, warnings: r.warnings.length },
            note: first ? "[예시] 불용어 없이 처음 돌린 결과. 주제 낱말이 대표 낱말에 섞여 나왔어요." : `[예시] 불용어 ${e.stopwords.map((w) => `「${w}」`).join("")}를 넣고 다시 돌린 결과 — 이 결과를 채택했어요.`,
            createdAt: new Date(now + (first ? 0 : 1000)),
          },
        });
        const [, adopted] = await db.$transaction([make(fixed.first, true), make(fixed.adopted, false)]);
        undo.push(() => db.analysisRun.deleteMany({ where: { groupId: job.groupId, createdAt: { gte: new Date(now) }, createdById: author.id } }));
        await lb.mutateStorage(room, ({ root }) => {
          root.set("board", new LiveObject({ runId: adopted.id, method: "tfidf_kmeans", adoptedAt: now, adoptedBy: SEED_AUTHOR }));
          root.set("clusters", new LiveList(e.clusters.map((c) => new LiveObject({ id: nanoid(8), name: c.name, note: c.note, keywords: c.keywords, origin: "ai" as const, materialIds: new LiveList(c.docs.map(mid)) }))));
          root.set("decisions", new LiveMap(mats.map((m, i) => [m.id, new LiveObject({ ...e.decisions[i], updatedBy: SEED_AUTHOR, updatedAt: now })] as const)));
          root.set("analysis", new LiveObject({ cond: { method: "tfidf_kmeans" as const, excludedIds: [], preprocess, mining } }));
        });
        const wrote = await mergeAnswers(members, basketCards(e, mats));
        undo.push(() => Promise.all(wrote.map(([id, keys]) => dropAnswers([id], (k) => keys.includes(k)))));
      },
      // ④ 조직: 개요 칸에 중심 내용과 근거 문장
      () => lb.mutateStorage(room, ({ root }) => {
        const clusters = root.get("clusters");
        if (!mats.length || (!replace && root.get("outline")?.some((s) => s.get("point")?.trim()))) { skipped.push("개요"); return; }
        root.set("outline", new LiveList(e.outline.map((s) => new LiveObject({
          id: nanoid(8), title: s.title, role: s.role, point: s.point, evidenceClusterId: clusters?.get(s.cluster)?.get("id"),
          materialIds: new LiveList([...new Set(s.ev.map(([m]) => mid(m)))]), evidence: s.ev.map(([m, n]) => ({ materialId: mid(m), sentenceNo: n })),
        }))));
      }),
      // ⑤ 표현: 모둠 글(제목 + 문단, 자료 인용은 인용 + 출처 줄)
      async () => {
        const d = await loadDraft(room);
        if (!mats.length || (!replace && d.frag.length)) { skipped.push("글"); return; }
        const had = d.frag.toArray().map((n) => (n as Y.XmlElement).clone());
        d.frag.delete(0, d.frag.length);
        d.frag.insert(0, e.draft.flatMap((blocks) => {
          const out: Y.XmlElement[] = [];
          let text: string[] = [];
          const flush = () => { if (text.length) out.push(para(text.join(" "))); text = []; };
          for (const b of blocks) {
            if (typeof b === "string") { text.push(b); continue; }
            flush();
            const m = mats[b.quote[0]];
            const q = new Y.XmlElement("blockquote");
            q.insert(0, [para(sentencesOf(m)[b.quote[1] - 1])]);
            out.push(q, para(citation(m)));
          }
          flush();
          return out;
        }));
        await sendDraft(room, d);
        undo.push(async () => { const x = await loadDraft(room); x.frag.delete(0, x.frag.length); x.frag.insert(0, had); await sendDraft(room, x); });
        await lb.mutateStorage(room, ({ root }) => {
          let titles = root.get("titles");
          if (!titles) { titles = new LiveMap(); root.set("titles", titles); }
          if (replace || !titles.get(GROUP_DRAFT_FIELD)?.trim()) titles.set(GROUP_DRAFT_FIELD, e.draftTitle);
        });
      },
      // ⑥ 성찰 일부(세 문항만. 나머지는 직접 써 보게 비워 둔다)
      async () => {
        const wrote = await mergeAnswers(members, Object.fromEntries(REFLECT_KEYS.map((k) => [k, e.reflection[k]])));
        undo.push(() => Promise.all(wrote.map(([id, keys]) => dropAnswers([id], (k) => keys.includes(k)))));
      },
    ];

    for (let i = 0; i < total; i++) {
      await say(job, job.by, { ...base, status: "running", step: i + 1, label: STEPS[i] });
      if (failAt === i + 1) throw new Error(`시험: ${STEPS[i]} 단계에서 일부러 실패`);
      // 단계가 너무 빨리 지나가 진행 표시가 안 보이지 않게 조금 쉰다
      await Promise.all([steps[i](), new Promise((r) => setTimeout(r, 700))]);
    }
    if (oldRuns.length) await db.analysisRun.deleteMany({ where: { id: { in: oldRuns } } });
    // 바꾸기: 숨긴 옛 자료에 걸려 있던 바구니 카드도 치운다
    if (old.length) await dropAnswers(members, (k) => old.some((id) => k.startsWith(`${BASKET}${id}:`)));
    await say(job, job.by, { ...base, status: "done", step: total, label: "끝", skipped, materialIds: mats.map((m) => m.id) });
  } catch (err) {
    console.error("sandbox seed failed", err);
    let note = "";
    for (const u of undo.reverse()) await u().catch((x) => { note = " (되돌리기 일부 실패)"; console.error("sandbox seed undo failed", x); });
    await say(job, job.by, { ...base, status: "failed", step: 0, label: "실패", error: `${(err as Error).message}${note}`.slice(0, 200) });
  }
}
