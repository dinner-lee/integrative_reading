"use client";

import { ArrowRight, LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client/api";

/**
 * 첫 화면 히어로의 학생 입장 폼. 어두운 움직이는 배경 위에 놓이므로
 * 앱 테마와 상관없이 같은 색(반투명 검정 판 + 흰 글자)을 쓴다. 동작은 JoinForm과 같다.
 */
export function HeroJoin() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api("/api/join", { method: "POST", json: { code, name } });
      router.push("/workspace");
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  const field =
    "h-12 w-full rounded-full border border-white/15 bg-white/[0.07] px-5 text-[15px] text-white placeholder:text-white/45 outline-none transition-[border-color,background-color] duration-200 hover:border-white/30 focus:border-white/60 focus:bg-white/[0.11]";

  return (
    <form id="join" onSubmit={submit} className="w-full max-w-[560px] scroll-mt-24 rounded-[30px] border border-white/10 bg-black/45 p-2 backdrop-blur-xl" aria-label="수업 참여하기">
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="초대 코드"
          aria-label="초대 코드"
          autoCapitalize="characters"
          autoComplete="off"
          maxLength={10}
          required
          className={`${field} font-mono uppercase tracking-[0.18em] placeholder:font-sans placeholder:normal-case placeholder:tracking-normal sm:w-[150px] sm:shrink-0`}
        />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="이름" aria-label="이름" autoComplete="name" maxLength={20} required className={`${field} min-w-0 sm:flex-1`} />
        <button
          type="submit"
          disabled={loading}
          className="flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-full bg-white px-6 text-[15px] font-semibold text-[#0b0b0c] transition-[transform,background-color] duration-150 hover:bg-[#f2efe6] active:scale-[0.97] disabled:opacity-70"
        >
          {loading ? <LoaderCircle size={17} className="animate-spin" aria-hidden /> : null}
          들어가기
          {loading ? null : <ArrowRight size={17} aria-hidden />}
        </button>
      </div>
      {error ? (
        <p role="alert" className="px-4 pb-1.5 pt-2.5 text-center text-[13.5px] font-medium text-[#ffb4a8]">
          {error}
        </p>
      ) : (
        <p className="px-4 pb-1.5 pt-2.5 text-center text-[13px] leading-relaxed text-white/70">초대 코드는 선생님이 알려 줘요. 처음 쓴 이름을 똑같이 쓰면 이어서 할 수 있어요.</p>
      )}
    </form>
  );
}
