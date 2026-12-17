/** 지금 서버에 올라가 있는 빌드 이름(학생 화면이 60초마다 견줘 「새 버전이 있어요」를 띄운다). 캐시하지 않는다 */
export const dynamic = "force-dynamic";
export function GET() {
  return Response.json({ build: process.env.NEXT_PUBLIC_BUILD_ID ?? "" }, { headers: { "Cache-Control": "no-store" } });
}
