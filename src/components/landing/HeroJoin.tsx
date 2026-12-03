"use client";

import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { JoinForm } from "@/components/JoinForm";
import { Modal } from "@/components/ui";

/**
 * 첫 화면의 '수업 참여하기' 단추. 누르면 모달(모바일은 아래 시트)에서 초대 코드와 이름을 받는다.
 * hero: 히어로의 큰 흰 알약, 그 밖: 마무리 구역의 흰 알약.
 */
export function JoinButton({ size = "lg" }: { size?: "lg" | "md" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={`flex items-center gap-2 rounded-full bg-white font-semibold text-[#0b0b0c] shadow-[0_10px_40px_-12px_rgba(0,0,0,0.6)] transition-[transform,background-color] duration-150 hover:bg-[#f2efe6] active:scale-[0.97] ${
          size === "lg" ? "h-14 px-8 text-[16.5px]" : "h-12 px-6 text-[15px]"
        }`}
      >
        수업 참여하기 <ArrowRight size={size === "lg" ? 18 : 17} aria-hidden />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="수업 참여하기" size="sm">
        <div className="px-5 pb-6 pt-1">
          <JoinForm />
        </div>
      </Modal>
    </>
  );
}
