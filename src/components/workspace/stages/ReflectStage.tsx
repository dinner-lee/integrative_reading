"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { Field, Notice, Section, SectionTitle, Sections, Spinner, Textarea } from "../../ui";
import { useRoomCtx, useGroupWord } from "../context";
import { reportFacts } from "../Missing";

export const REFLECTION_QUESTIONS = [
  { key: "compare", q: "분석이 만든 묶음과 우리가 최종으로 고른 자료는 어떻게 달랐나요? 왜 달랐을까요?" },
  { key: "conditions", q: "불용어나 묶음 수 같은 조건을 바꿨을 때 결과가 어떻게 달라졌나요? 그 까닭은 무엇이라고 생각하나요?" },
  { key: "limit", q: "낱말로는 비슷하다고 나왔지만 글의 목적·독자에 맞지 않았던 자료가 있었나요? 어떻게 판단했나요?" },
  { key: "peer", q: "다른 모둠의 글을 읽고 배운 점, 우리 글에서 고치고 싶은 점은 무엇인가요?" },
  { key: "role", q: "자료를 고를 때 텍스트 마이닝이 도와준 점과, 결국 사람이 판단해야 했던 점은 무엇인가요?" },
] as const;

/**
 * 고쳐쓰기·성찰. 개별이면 각자 성찰을 쓰고, 모둠이면 모둠이 성찰 한 벌을 함께 쓴다.
 * 모둠 성찰은 내가 고친 문항만 보내(다른 모둠원의 답을 덮지 않게) 서버에서 합치고, 15초마다 다른 모둠원의 답을 받아 온다.
 */
export function ReflectStage() {
  const { me, canEdit, viewer, stageModes } = useRoomCtx();
  const gw = useGroupWord();
  const group = stageModes.reflect === "group";
  const url = group ? "/api/reflection?scope=group" : "/api/reflection";
  const [answers, setAnswers] = useState<Record<string, string> | null>(null);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  // 서버에 저장된 값(내가 아직 저장하지 않은 문항을 가려내는 데 쓴다)
  const saved = useRef<Record<string, string>>({});
  const editing = useRef<string | null>(null);

  useEffect(() => {
    if (viewer.role !== "student" || !canEdit) return;
    let alive = true;
    const load = () =>
      api<{ answers: Record<string, string> }>(url).then((r) => {
        if (!alive) return;
        const prev = saved.current;
        saved.current = r.answers;
        // 내가 고치고 있거나 아직 저장하지 않은 문항은 그대로 두고, 나머지는 서버 값으로
        setAnswers((cur) => {
          if (!cur) return r.answers;
          const next = { ...r.answers };
          for (const [k, v] of Object.entries(cur)) if (k === editing.current || v !== (prev[k] ?? "")) next[k] = v;
          return next;
        });
      });
    load();
    const t = group ? setInterval(load, 15000) : null;
    return () => {
      alive = false;
      if (t) clearInterval(t);
    };
  }, [viewer.role, canEdit, url, group]);

  useEffect(() => { if (answers) reportFacts({ reflect: REFLECTION_QUESTIONS.filter((x) => answers[x.key]?.trim()).length, reflectTotal: REFLECTION_QUESTIONS.length }); }, [answers]);

  async function save() {
    editing.current = null;
    if (!answers) return;
    const changed = Object.fromEntries(Object.entries(answers).filter(([k, v]) => v !== (saved.current[k] ?? "")));
    if (!Object.keys(changed).length) return;
    setState("saving");
    try {
      // 바꾼 문항만 보낸다(서버가 기존 답에 합친다)
      const r = await api<{ answers: Record<string, string> }>(url, { method: "PUT", json: { answers: changed } });
      saved.current = r.answers ?? answers;
      setState("saved");
    } catch {
      setState("error");
    }
  }

  if (viewer.role !== "student" || !canEdit) {
    return <Notice>성찰은 학생 각자가 자기 화면에서 써요.</Notice>;
  }

  const others = (me?.groups ?? []).filter((g) => g.id !== me?.group?.id);

  return (
    <div className="mx-auto max-w-4xl">
      <SectionTitle title="고쳐쓰기와 성찰" desc={`다른 ${gw} 글을 읽고, 자료를 고른 과정을 돌아봐요.`} />
      <Sections>
      {me?.classroom.allowPeerView && others.length ? (
        <Section title={`다른 ${gw} 글 읽기`} desc="읽기 전용으로 열려요.">
          <div className="flex flex-wrap gap-2">
            {others.map((g) => (
              <Link
                key={g.id}
                href={`/workspace/peek/${g.id}?stage=write`}
                className="pressable rounded-full bg-paper-2 px-3.5 py-1.5 text-sm font-medium hover:bg-paper-3"
              >
                {g.name}
              </Link>
            ))}
          </div>
        </Section>
      ) : null}
      <Section
        title={group ? `${gw} 성찰` : "성찰"}
        desc={group && gw === "모둠" ? "모둠이 함께 답해요. 칸을 벗어나면 저장되고, 다른 모둠원이 쓴 답은 잠시 뒤 보여요." : "자료를 고른 과정을 돌아보며 답해요. 칸을 벗어나면 저장돼요."}
      >
      {!answers ? (
        <div className="flex items-center gap-2 py-8 text-sm text-ink-3">
          <Spinner /> 불러오는 중…
        </div>
      ) : (
        <div className="space-y-7">
          {REFLECTION_QUESTIONS.map((x, i) => (
            <Field key={x.key} label={`${i + 1}. ${x.q.replaceAll("모둠", gw)}`}>
              <Textarea
                rows={4}
                value={answers[x.key] ?? ""}
                onFocus={() => (editing.current = x.key)}
                onChange={(e) => {
                  setAnswers({ ...answers, [x.key]: e.target.value });
                  setState("idle");
                }}
                onBlur={save}
                maxLength={5000}
              />
            </Field>
          ))}
          <p className="text-right text-[13px] text-ink-3" aria-live="polite">
            {state === "saving" ? "저장하는 중…" : state === "saved" ? "저장했어요" : state === "error" ? "저장하지 못했어요. 다시 시도해 주세요." : ""}
          </p>
        </div>
      )}
      </Section>
      </Sections>
    </div>
  );
}
