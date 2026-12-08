"use client";

import { ArrowUpRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { normalizeJoinName, STUDENT_ID_MESSAGE } from "@/lib/join-name";
import { requireStudentId } from "@/lib/scaffold-config";
import { api } from "@/lib/client/api";
import { Button, FloatField, Input, Notice } from "./ui";

/**
 * 학생 입장 폼.
 * inline: 첫 화면용. 알약 입력 두 개와 먹색 알약 버튼이 한 줄.
 * 기본: 카드 안 세로 배치 (초대 링크·오류 화면).
 */
export function JoinForm({ initialCode, inline }: { initialCode?: string; inline?: boolean }) {
  const router = useRouter();
  const [code, setCode] = useState(initialCode ?? "");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    // 빈 칸이면 브라우저 말풍선(금방 사라지고 일부 기기에서는 안 보임) 대신 화면에 안내 (QA 4번)
    if (!code.trim()) return setError("초대 코드를 적어 주세요.");
    if (!name.trim()) return setError(requireStudentId ? STUDENT_ID_MESSAGE : "이름을 적어 주세요.");
    if (!normalizeJoinName(name, requireStudentId)) {
      setError(requireStudentId ? STUDENT_ID_MESSAGE : "이름을 1~20자로 적어 주세요.");
      return;
    }
    setLoading(true);
    try {
      await api("/api/join", { method: "POST", json: { code, name } });
      // 입장 화면을 방문 기록에서 바꿔 두어, 뒤로 가기로 입장 폼이 다시 나오지 않게 (QA 6번)
      router.replace("/workspace");
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  const codeInput = (
    <Input
      value={code}
      onChange={(e) => setCode(e.target.value.toUpperCase())}
      placeholder={inline ? "초대 코드" : "예: K7P2QX"}
      aria-label="초대 코드"
      autoCapitalize="characters"
      autoComplete="off"
      maxLength={10}
      className="font-mono tracking-[0.18em] uppercase placeholder:font-sans placeholder:tracking-normal placeholder:normal-case"
      required
    />
  );
  const nameInput = (
    <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={requireStudentId ? "학번+이름 (예: 20610홍길동)" : inline ? "이름" : "예: 김하늘"} aria-label={requireStudentId ? "학번+이름" : "이름"} autoComplete="name" required />
  );

  if (inline) {
    return (
      <form onSubmit={submit} className="space-y-3" noValidate>
        <div className="flex flex-wrap gap-2">
          <div className="w-[160px] shrink-0 grow sm:grow-0">{codeInput}</div>
          <div className="min-w-[160px] flex-1">{nameInput}</div>
          <Button type="submit" variant="primary" loading={loading} className="shrink-0">
            들어가기 {loading ? null : <ArrowUpRight size={16} />}
          </Button>
        </div>
        {error ? <Notice tone="bad">{error}</Notice> : <p className="text-[13px] text-ink-3">초대 코드는 선생님이 알려 줘요. 처음 쓴 이름을 똑같이 쓰면 이어서 할 수 있어요.</p>}
      </form>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {initialCode ? null : (
        <FloatField
          label="초대 코드"
          hint="선생님이 알려 준 6자리 코드"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          autoCapitalize="characters"
          autoComplete="off"
          maxLength={10}
          inputClassName="login-field font-mono uppercase tracking-[0.18em]"
          required
        />
      )}
      <FloatField label={requireStudentId ? "학번+이름 (예: 20610홍길동)" : "이름"} hint="처음 들어올 때 쓴 이름을 똑같이 쓰면 이어서 할 수 있어요." inputClassName="login-field" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Button type="submit" variant="primary" className="w-full" loading={loading}>
        들어가기
      </Button>
    </form>
  );
}
