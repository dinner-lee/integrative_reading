import { NextResponse } from "next/server";
import { ApiError, handle, requireGroupedStudent } from "@/lib/auth";
import { analysisExtract } from "@/lib/analysis";
import { logEvent } from "@/lib/log";
import { looksScanned, pdfPages } from "@/lib/paper";

const ALLOWED = [".pdf", ".docx", ".pptx", ".hwpx", ".txt", ".md", ".html"];

/** 파일을 텍스트로 바꾼다(markitdown). 파일 자체는 저장하지 않는다. */
export const POST = handle(async (req: Request) => {
  const st = await requireGroupedStudent();
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError(400, "파일을 골라 주세요.");
  const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  if (!ALLOWED.includes(ext)) throw new ApiError(400, `올릴 수 있는 파일: ${ALLOWED.join(", ")}`);
  if (file.size > 20 * 1024 * 1024) throw new ApiError(413, "파일이 너무 커요(최대 20MB).");
  // 논문 원문 넣기(only=pdf)는 PDF 만. 확장자만 .pdf 인 다른 파일도 거른다
  const onlyPdf = form.get("only") === "pdf";
  if (onlyPdf && ext !== ".pdf") throw new ApiError(400, "PDF 파일만 올릴 수 있어요.");
  let pages: number | null = null;
  if (ext === ".pdf") {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (Buffer.from(bytes.subarray(0, 1024)).toString("latin1").indexOf("%PDF-") < 0) throw new ApiError(400, "PDF 파일이 아니에요. 파일을 다시 확인해 주세요.");
    pages = pdfPages(bytes);
  }

  // PDF 는 분석 서버가 쪽수와 뺀 참고문헌 글자 수를 같이 돌려준다(옛 서버면 없음 → 위에서 어림한 쪽수)
  const result = (await analysisExtract(file)) as { text?: string; chars?: number; title?: string | null; warning?: string | null; pages?: number; refsChars?: number };
  pages = result.pages || pages;
  const chars = (result.text ?? "").replace(/\s/g, "").length;
  const scanned = ext === ".pdf" && looksScanned(chars, pages);
  await logEvent({
    classroomId: st.classroomId,
    groupId: st.groupId,
    actorType: "student",
    actorId: st.id,
    actorName: st.name,
    stage: "collect",
    type: "material.extract",
    payload: { fileName: file.name, bytes: file.size, chars: result.chars, empty: !result.text?.trim(), pages, scanned, onlyPdf },
  });
  return NextResponse.json({ ...result, pages, scanned });
});
