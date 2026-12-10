# 프로토타입 A 변경기록

작업 브랜치: `proto/scaffold-a`. `repo/` 안에서만 구현했다. main 수정, push, 배포, 원격 데이터 조회·변경은 하지 않았다. 기존 node_modules를 사용했으며 패키지를 설치하거나 의존성을 추가하지 않았다.

## 구현한 항목

1. 조직하기: 기존 `point` 입력에 「이 문단에서 전할 핵심」 라벨과 처음/가운데/끝 역할별 placeholder를 추가했다. 기존 입력값과 개요 초기값은 유지했다.
2. 표현하기: 참고 사이드바의 개요·자료·계획 옆에 가이드 탭을 추가했다. 미션별 질문은 기본 접힘이며 필요할 때 펼친다. 문장 자동 생성이나 빈칸 채우기는 없다.
3. 단계 상단: 모든 단계에 세 미션 안내 한 줄, 단계별 안내와 접을 수 있는 자세히 보기를 추가했다. 시범 영상은 설정에 placeholder URL만 두고 화면에는 준비 중으로 표시한다.
4. 표현하기 자료: 접힌 자료에도 원문 보기·고른 부분 인용·출처 넣기 버튼을 표시한다. 편집 권한이 없는 문서에는 삽입 버튼이 없다. 원문을 펼쳐 선택한 범위의 양 끝이 해당 자료 안에 있을 때만 인용하며, 선택하지 않으면 기존 토스트 안내를 쓴다. 기존 HTML escaping 및 삽입 로그를 유지한다.
5. 계획하기: 14개 전공별 질문 3개씩, 총 42개 추천을 원문 그대로 제공한다. 버튼을 누르면 기존 화제 입력 경로에 채우며 학생이 다시 고칠 수 있다. 전공 선택은 화면 상태로만 유지하며 화제를 자동 변경하지 않는다. 적용 버튼 위에 현재 화제가 바뀐다고 안내한다.
6. 표현하기: 현재 문서의 본문을 구독해 공백 포함 전체 글자 수와 권장 600~800자/최소 450자, 진행 막대와 분량 상태를 표시한다. 800자를 넘으면 막대는 100%에 두고 초과 상태·실제 수치는 유지한다. 문단 사이 줄바꿈은 한 글자로 포함하고 별도 문서 제목·댓글·UI는 제외한다. 본문 안에 넣은 소제목·출처는 본문이므로 포함한다. 로컬·원격 Tiptap update를 구독하며 문서 전환 시 구독을 해제/재설정한다.
   - 완성 글 예시는 학교 내 스마트폰 사용 제한을 소재로 직접 작성했다. 3문단, 14문장, 공백과 문단 사이 줄바꿈 포함 667자이다.
   - 각 문장에 역할 색을 적용하고 근거 문장에는 가상 출처와 근거 표시를 붙였다. 실제 출처가 아닌 학습용 창작임을 명시했다. 기존 모달에서 읽기만 가능하며 학생 글로 넣는 버튼은 없다.
7. 분석→조직하기: 기존 `useSource('generate')`/`mergeClusters`를 재사용하여 저장된 대표 낱말 칩을 보여 준다. 개요의 새 선택 필드 `evidenceClusterId?: string` 하나로 근거 묶음을 연결한다. 개인 분석→모둠 조직의 묶음 ID는 기존 병합 함수의 학생 ID 접두사를 그대로 사용한다. 필드가 없는 예전 개요는 미선택으로 표시한다. 묶음이 삭제되거나 재분석·활동 방식 변경으로 ID가 사라지면 「이전 묶음」 표시를 남기고 자동 삭제하거나 다른 묶음으로 연결하지 않는다. 읽기 전용에서는 선택을 바꾸지 못한다. 자료 배치나 문장은 자동으로 만들지 않는다.

## 바뀐 파일

| 파일 | 변경 내용 |
| --- | --- |
| `src/lib/scaffold-config.ts` | 전체 기능 플래그와 시범 영상 placeholder 설정 |
| `src/lib/scaffold-content.ts` | 고정 원문, 역할별 예시·단계 안내, 문장별 예시 글, 분량 계산 |
| `src/components/workspace/ScaffoldGuide.tsx` | 공통 단계 안내와 접히는 미션 질문 |
| `src/components/workspace/StageShell.tsx` | 공통 안내 배치 |
| `src/components/workspace/stages/PlanStage.tsx` | 전공·질문 열람과 기존 화제 입력 연결 |
| `src/components/workspace/stages/OrganizeStage.tsx` | 핵심 라벨·예시, 대표 낱말 칩, 근거 묶음 선택 |
| `src/components/workspace/Space.tsx` | 읽기 전용 개요 타입에 optional 필드 반영 |
| `liveblocks.config.ts` | 개요 타입에 optional `evidenceClusterId` 추가 |
| `src/components/workspace/stages/WriteStage.tsx` | 분량 안내/예시 모달 연결 |
| `src/components/workspace/write/ScaffoldProgress.tsx` | 현재 편집기 구독, 전체 분량 UI와 읽기 전용 예시 모달 |
| `src/components/workspace/write/RefSidebar.tsx` | 가이드 탭, 항상 보이는 원문·인용·출처 버튼 |
| `.env.local.example.proto` | 실제 비밀값 없는 로컬 실행 예시 |
| `.gitignore` | 위 예시 파일만 Git에 포함하도록 예외 추가 |
| `scripts/check-scaffold.tsx` | 고정 원문/예시/분량 경계/안내 SSR 자체 검사 |
| `package.json` | `test:scaffold` 스크립트 추가 (의존성 변경 없음) |
| `프로토A_변경기록.md` | 본 문서 |

## 연구 데이터 영향

- 기존 DB 스키마, `log.ts`, 클라이언트 logger, 기존 이벤트 payload, CSV 열과 JSON 내보내기 코드는 변경하지 않았다. 기존 `draft.snapshot.chars`는 계속 **공백 제외**이다. 새 화면의 공백 포함 수치와 직접 비교하지 않는다.
- 추천 적용은 기존 `plan.edit {field:'topic',value}`를 그대로 사용한다. 기존 point 수정은 기존 `outline.edit`이다. 추천 전공을 실제 학생 전공 프로필로 저장하지 않는다.
- **추가 이벤트:** `outline.evidence_cluster`, stage=`organize`, payload=`{sectionId,clusterId}`. 해제 시 로그 clusterId는 null이며 Storage에는 빈 문자열을 저장한다. 개인 공간의 `space/spaceOwner`는 기존 logger가 붙인다. 기존 `outline.edit`/`outline.place`의 뜻을 바꾸지 않았다.
- 기존 `write.sidebar_tab`에 `tab:'guide'` 값이 추가된다. 외부 스크립트가 탭 값을 열거한다면 이 값을 허용해야 한다. 그 외 가이드 펼침·예시 열람·글자 수 갱신에는 새 로그를 달지 않았다.
- 새 근거 선택 이벤트와 가이드 탭 클릭도 기존 활동 집계에서 action으로 집계될 수 있다. 이전 수업과 활동 건수를 비교할 때 기능 도입 여부를 구분해야 한다. 집계 로직 자체는 유지했다.
- Storage에는 `outline[].evidenceClusterId`만 선택적으로 추가된다. 기존 필드는 바꾸지 않았고 예전 방의 마이그레이션은 필요 없다. 보드 JSON은 기존 raw Storage 내보내기 특성상 선택한 칸의 새 키를 포함할 수 있다. 최상위 내보내기 구조와 기존 키는 동일하다.
- 안내 버전은 이 로컬 커밋의 `scaffold-content.ts`로 보존한다. 새 수업별 설정·내용 버전 로그는 만들지 않았다. 연구용으로 내보낸 자료와 함께 사용한 코드 커밋을 보관해야 한다.

## 켜고 끄는 법

`src/lib/scaffold-config.ts`의 `SCAFFOLD_CONFIG.enabled`를 `false`로 바꾸면 새 안내·가이드 탭·추천·라벨/예시·칩·묶음 선택·버튼 노출 변경·분량/예시 UI 전체가 기존 화면으로 돌아간다. 이미 저장된 개요·화제·본문·새 선택 필드는 지우지 않는다. 정적 설정이므로 실행 중인 Next가 다시 컴파일되거나 재시작되어야 반영된다.

영상이 준비되면 같은 설정의 `demoVideoUrl`을 실제 주소로 바꾸고 `demoVideoReady`를 `true`로 바꾼다. 그 전에는 placeholder 주소로 이동하지 않는다. 질문과 추천·예시 원고는 `src/lib/scaffold-content.ts` 한 곳에서 관리한다.

## 로컬 실행 순서

아래 명령은 모두 `repo/`에서 실행한다. 이 환경에서는 실행 서버 연결까지 검증하지 못했다. 원격 DB나 운영 Liveblocks 키를 사용하지 않는다.

1. 예시를 확인하고 `.env.local`이 없을 때만 복사한다. 기존 파일이 있다면 덮어쓰지 말고 필요한 로컬 항목만 병합한다.

   ```sh
   test -e .env.local || cp .env.local.example.proto .env.local
   ```

2. Docker가 설치·실행된 컴퓨터에서 PostgreSQL을 켠다. 이미 만든 컨테이너가 있으면 새로 만들지 말고 `docker start ir-proto-a-postgres`로 켠다. 로컬 전용 포트와 볼륨을 사용한다.

   ```sh
   docker run --name ir-proto-a-postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=ir -p 127.0.0.1:5432:5432 -v ir-proto-a-pgdata:/var/lib/postgresql/data -d postgres:16
   docker exec ir-proto-a-postgres pg_isready -U postgres -d ir
   ```

3. 위 DB가 준비된 뒤 Prisma를 생성하고 스키마를 반영한다. 이 저장소에는 기존 migration 이력이 없으므로 기존 프로젝트의 `db:push`를 사용한다. Prisma CLI는 `.env.local`을 자동으로 읽지 않으므로 이 명령에는 더미 로컬 연결값을 명시한다. 이번 변경에는 DB 스키마 변경이 없다.

   ```sh
   npx --no-install prisma generate
   DATABASE_URL=postgresql://postgres:postgres@localhost:5432/ir DIRECT_URL=postgresql://postgres:postgres@localhost:5432/ir npm run db:push
   ```

   별도 마이그레이션 이력이 필요한 로컬 연구 환경에서는 위 `db:push` 대신 같은 로컬 URL을 지정해 `npx --no-install prisma migrate dev --name init`을 실행한다. 이 경우 생성되는 초기 migration은 본 프로토타입 커밋에는 포함되지 않은 별도 로컬 파일이다.

4. 별도 터미널에서 Liveblocks 개발 서버를 켠다. 설치된 CLI 문서상 Bun이 필요하다. 서버·브라우저 양쪽 base URL과 `sk_localdev`는 예시 파일에 이미 있다.

   ```sh
   npm run dev:liveblocks
   ```

5. 다른 터미널에서 Next를 시작한다.

   ```sh
   npm run dev -- --hostname 127.0.0.1
   ```

   `http://127.0.0.1:3000/teacher/login`에서 로컬 교사 계정을 만들고 수업·모둠·학생 및 단계를 설정한다. 가입 코드는 예시의 `proto-a-local-demo`이다. 학생은 해당 로컬 수업의 초대 링크로 접속한다.

6. 실제 자료 분석까지 하려면 기존 README의 `analysis/` Python 환경을 별도 준비하고 `ANALYSIS_SECRET`을 예시와 일치시켜 분석 서버를 8000번에서 실행한다. Python 의존성 설치나 분석 서버 변경은 이번에 하지 않았다. 분석 서버가 없으면 신규 분석·전처리를 검증할 수 없다.

## 검증 결과와 확인하지 못한 것

- `npx --no-install tsc --noEmit`: 통과.
- `npm run lint`: 통과.
- `npm run test:scaffold`: 통과. 전공 14×3개·원문 문자열 일치(부모 폴더의 원고가 있을 때), 미션 원문 일치, 3문단·667자·14문장과 가상 근거 메타데이터, 분량 경계 449/450/599/600/800/801자, 공백·줄바꿈 포함, 막대 상한, 여섯 단계 안내 SSR·기본 접힘·영상 placeholder 비활성·플래그 OFF를 검사한다. 별도 checkout에서도 원고 파일이 없으면 해당 원문 대조만 생략하고 나머지는 검사한다.
- 기존 로그·CSV/JSON 내보내기·편집기 스냅숏 소스가 바뀌지 않은 것을 Git diff로 확인했다. 실제 연구 로그와 다운로드 결과의 서버 검증은 하지 못했다.
- Next 로컬 시작 시도: `listen EPERM 127.0.0.1:3100`으로 실패. 현재 실행 환경에서 포트 열기를 허용하지 않는다. `tsx` CLI도 IPC 소켓을 열다가 같은 제한으로 실패하여 검사 스크립트는 소켓이 필요 없는 `node --import tsx`로 실행한다.
- 현재 환경에는 Docker, psql이 없어 PostgreSQL·Prisma DB 반영을 실행하지 못했다. Liveblocks와 분석 서버도 실행하지 않았다. node_modules는 이미 있어 네트워크 설치는 하지 않았다.
- 실제 브라우저 렌더, 모바일·키보드·모달 초점, 인용 선택 조작, 개인/모둠/둘 다 문서 전환, 동시 편집의 원격 글자 수 반영, 구버전 방 연결·묶음 선택 영속화는 연결 가능한 로컬 환경에서 추가 확인이 필요하다. SSR 자체 검사는 이 검증을 대신하지 않는다.
- main 수정·push·배포는 하지 않았다.

## 입장 방식 변경

- `src/lib/join-name.ts`, `src/app/api/join/route.ts`, `src/components/JoinForm.tsx`: 학번 5자리와 한글/영문 이름 2~10자를 검사하고 공백을 제거한다. 서버에서도 검사한다.
- `src/app/api/teacher/classrooms/[id]/students/route.ts`, `src/components/teacher/BulkImport.tsx`: 학생 명단의 형식을 안내하고 등록할 때 같은 규칙으로 검사·정규화한다.
- `src/lib/scaffold-config.ts`: `requireStudentId`를 `false`로 바꾸면 기존 이름 입장 및 명단 등록 방식으로 돌아간다. 정적 설정이므로 다시 빌드하거나 재시작해야 반영된다.
- `scripts/check-join.ts`: 서버가 사용하는 이름 검증 함수의 정상·오류·기존 방식 확인.
- 연구 데이터: DB 스키마, 로그 및 내보내기 형식은 변경하지 않았다. 새로 입력하는 학생 이름 문자열에 학번이 포함된다. 기존 이름을 일괄 변경하지 않는다.
- 명단 등록 여부는 기존 `teacher.students_bulk` 이벤트를 이용한다. 등록 기록이 있는 반에서는 기존 학생 이름과 일치할 때 입장할 수 있다. 기존 로그에는 등록한 학생별 명단이 없어 등록 전에 자유 입장한 학생과 사전 등록 학생을 구분할 수 없고, 로그 기록이 실패하거나 삭제된 반은 등록 여부를 판별할 수 없다. 이 경우 엄격한 명단 제한을 보장하지 못한다.
- 검증: `npx tsc --noEmit`, `npm run lint`, `node --import tsx scripts/check-join.ts` 통과. 실제 DB 연결 및 브라우저 입장 확인은 하지 않았다.

## 질문↔자료 매칭

- `analysis/main.py`, `analysis/mining.py`, `analysis/test_match.py`: 질문과 자료 문장을 Kiwi와 TF-IDF로 비교하는 `/match` 및 단위 검사 추가. 분석 서버에도 이 버전을 새로 배포해야 한다.
- `src/app/api/match/route.ts`, `src/components/workspace/analysis/QuestionMatch.tsx`, `src/components/workspace/stages/AnalyzeStage.tsx`, `src/components/workspace/MaterialDetail.tsx`: 자료 범위를 확인하고 질문별 자료의 가까운 문장을 표시하며 원문을 강조한다. `PlanStage.tsx`는 개인 계획에서도 질문을 입력할 수 있게 한다.
- 연구 데이터: DB 스키마와 기존 내보내기 형식은 변경하지 않는다. `match.view`, `match.open_sentence` 이벤트를 추가하며 기존 원문 열람 이벤트도 유지한다. 매칭 결과는 DB에 저장하지 않는다.
- 끄기: `src/lib/scaffold-config.ts`의 `questionMatch`를 `false`로 바꾸고 다시 빌드한다.
- 검증: `npx tsc --noEmit`, `npm run lint`, `npm run test:scaffold`, Python 문법 검사 통과. 분석 서버 의존성(kiwipiepy 등)이 이 작업 환경에 없어 기존·신규 Python 테스트 및 실제 브라우저 연동은 실행하지 못했다. 서버는 시작하거나 종료하지 않았다.

## 질문 만들기

- `src/lib/qft-content.ts`: `../서술문/서술문.md`의 14개 분야, 42개 상황 서술과 태그를 그대로 수록했다. 모두 가상 상황이며 실제 사건의 기록이 아니다. `scripts/check-qft.ts`로 원본 일치와 물음표 부재를 확인한다.
- `src/components/workspace/stages/QftPanel.tsx`, `PlanStage.tsx`: 초점, 질문 작성, 분류와 원본을 남기는 변환, 열린 질문 순위와 이유, 학생이 누르는 계획 칸 추가를 제공한다. 개인·모둠 방 모두 작성자별 계획 칸에 추가한다. 기존 드래그와 버튼을 함께 쓴다.
- `liveblocks.config.ts`: 기존 필드와 DB 스키마를 바꾸지 않고 방 저장소에 optional `qft`를 추가했다. 질문별 LiveMap과 LiveObject에 작성자와 원본 관계를 저장한다. 기존 방은 첫 수정 시 생성된다. 선택 순위와 초점은 방에서 공유된다.
- `qft.focus_set`, `qft.question_add`, `qft.mark`, `qft.rewrite`, `qft.pick`, `qft.reason_edit`, `qft.apply` 이벤트를 추가한다. 이벤트에는 질문 원문 대신 ID와 길이 등을 기록한다. 기존 대시보드가 새 이벤트를 활동량에 포함할 수 있으므로 연구 분석에서 구분해야 한다. 로그 누락 가능성은 기존과 같다.
- `src/lib/scaffold-config.ts`의 `qftPanel`을 `false`로 바꾸면 기존 전공별 추천 주제 패널로 돌아간다. QFT 저장 데이터는 유지된다. QFT 자체에서 새 외부 API를 호출하지 않는다. 기존 질문-자료 매칭은 기존 `/api/match` 경로를 사용한다.

## API 코치

- `src/lib/scaffold-config.ts`: `coachApi` 기본값은 `false`다. 켜려면 `true`로 바꾸고 다시 빌드하며, 서버의 `COACH_API_BASE`, `COACH_API_KEY`, `COACH_API_MODEL` 세 값이 모두 있어야 호출된다. 끄려면 `false`로 되돌리고 다시 빌드하거나 서버 환경변수를 제거한다. 교사 화면 스위치는 구현하지 않았다. 추후 학급별 설정과 서버 측 권한 확인을 함께 설계해야 한다.
- `src/app/api/coach/route.ts`, `src/lib/coach.ts`: 학생 인증, OpenAI 호환 `/chat/completions`, 8초 제한, 응답 JSON 및 질문 형태·길이·유사도 검사. 학생당 분당 5회, 학급당 UTC 기준 하루 200회이며 상수로 조정한다. DB 트랜잭션 잠금과 기존 이벤트 기록으로 한도를 공유하며, DB 오류 시 호출하지 않는다. 공급사 장애나 검사 실패는 학습을 막지 않는다. Anthropic 직접 연동은 향후 별도 어댑터와 응답 검증이 필요하다.
- `QftPanel.tsx`, `CoachButton.tsx`: 학생이 질문 카드의 버튼을 누를 때 그 질문과 초점만 보낸다. `WriteStage.tsx`, `write/EvidenceCoach.tsx`: 학생이 개요 칸과 글의 한 문단을 선택해 버튼을 누르면 문단 전체와 해당 칸에 배치된 자료 제목·선택한 근거 묶음의 대표 낱말만 보낸다. 입력한 학생 식별정보나 수업명, 모둠명은 별도 필드로 보내지 않는다. 서버에서 등록된 학급·모둠·학생 이름과 학번+이름, 이메일, 전화번호 패턴을 제거한다.
- 개인정보 제거는 패턴과 등록된 이름에 의존하므로 임의의 다른 사람 이름이나 변형된 연락처를 모두 식별할 수 없다. 자동 응답 필터도 의미를 완벽히 판별하지 못한다. 실제 수업 전 학생·보호자 동의와 연구 심의를 확인하고, 공급사의 입력·출력 데이터 학습 제외 및 보관 약관을 확인해야 한다. 민감한 내용을 입력하지 않도록 안내하고 실제 제공사와 함께 시험해야 한다.
- 연구 로그는 DB 스키마와 내보내기 형식을 유지하고 `coach.request`(종류, 입력 길이), `coach.response`(유형, 필터 여부)만 추가한다. 기존 방식의 학생 ID 및 이름은 연구 DB에 남지만 공급사에는 보내지 않는다. 요청·응답 원문을 서버 로그나 연구 로그에 남기지 않아 개인정보 노출을 줄인다. 새 이벤트가 기존 활동량 집계에 포함될 수 있다.
- 비용은 호출 횟수 × (입력 토큰 수 × 입력 단가 + 출력 토큰 수 × 출력 단가)로 산출하고, 실제 공급사의 모델별 최신 단가와 평균 토큰 수를 확인한다. 실패 요청에도 공급사 요금이 발생할 수 있다.
- `.env.local.example.proto`: 로컬 공급사 주소 및 빈 키·모델 예시. `scripts/check-coach.ts`: 개인정보 패턴 제거, 응답 필터, 환경변수 부재와 가짜 제공사 응답을 검사한다. 실제 공급사·DB·브라우저 연동은 별도 확인이 필요하다.

## 글쓰기 연결

- 묶음 근거 후보: `analysis/mining.py`, `analysis/main.py`, `analysis/test_evidence.py`, `src/app/api/evidence/route.ts`에서 기존 문장 분리·형태소 처리와 TF-IDF를 이용한다. `OrganizeStage.tsx`, `analysis/EvidenceCandidates.tsx`는 선정 자료의 후보를 표시하고 명시적으로 고른 문장 참조만 개요에 저장한다. `liveblocks.config.ts`, `Space.tsx`에는 선택적 `evidence`만 추가했다. `RefSidebar.tsx`, `write/OutlineEvidence.tsx`는 저장된 참조를 원문으로 다시 풀어 학생이 누를 때 기존 인용과 같은 형식으로 넣는다.
- 글 근거 점검: `WriteStage.tsx`, `write/WriteCheck.tsx`에서 선택한 글을 기존 `/match`와 비교한다. 가까움의 기준은 0.1과 0.35이며 의미상 증거임을 보장하지 않는다. 아직 안 쓴 자료·묶음은 선택한 글에 대해 상위 3개에서 유사도 0.1 이상으로 나타난 자료를 기준으로 한 추정이다. 글 전체에서 실제 인용 여부를 추적하지 않는다.
- 연구 데이터: DB 스키마와 기존 내보내기 형식을 변경하지 않고 `evidence.view`, `evidence.take`, `check.run`을 추가한다. 개요 방 저장소에는 `{materialId, sentenceNo}`만 추가된다. 새 이벤트가 기존 활동량 집계에 포함될 수 있다.
- 끄기: `src/lib/scaffold-config.ts`의 `evidenceScaffold`, `writeCheck`를 각각 false로 바꾸고 다시 빌드한다. `facetMap`을 false로 바꾸면 근거 지도를 숨긴다. 저장된 근거 참조는 유지된다.
- 배포: 새 `/evidence`를 사용하므로 웹과 분석 서버를 함께 배포해야 한다. 분석 서버가 꺼져 있거나 이전 버전이면 후보·참조를 불러오지 못한다는 안내를 표시하며 나머지 작업은 가능하다. 기존 `/match` 형식은 변경하지 않았다.
- 한계: 자료 본문이 바뀌면 저장된 문장 번호가 다른 문장을 가리킬 수 있다. 삭제되거나 접근할 수 없는 자료는 복원하지 못한다. 후보는 대표 낱말이 없거나 일치하지 않으면 없으며, 유사도는 인용의 타당성을 판정하지 않는다. 실행 중 서버의 실제 브라우저 연동은 미검증이다. 서버는 재시작하지 않았다.


### 후속 보완 (12/8)
- 근거 점검: `WriteCheck.tsx`에서 가까움 0.1 미만 문장을 숨기고 근거가 보이지 않는다는 안내만 표시한다. 여러 문장을 선택하면 문장당 보통 이상 상위 2개를 접을 수 있다.
- 질문 코치: `coach.ts`에서 특정 낱말 필수 조건을 없애고 안전한 한 문장 질문과 유효한 되물음을 검사한다. 힌트가 없어도 되물음을 표시한다.
- 근거 지도: `facet-content.ts`의 교사용 미션 1·2 사전과 `FacetMap.tsx`, `/api/facets`, 분석 서버 `/facets`를 추가했다. Kiwi 형태소로 낱말을 비교하고 자료별 해당 문장 수와 강조 원문을 제공한다. 의미를 이해하거나 근거의 타당성을 보장하지 않는다.
- 연구 데이터: 기존 DB와 내보내기 형식은 유지하고 `facet.view` 이벤트만 추가한다. 끄기는 `scaffold-config.ts`의 `facetMap`을 false로 바꾼다.
- 배포: 웹과 분석 서버를 함께 배포해야 한다. 분석 서버가 꺼져 있거나 구버전이면 안내만 표시하며 학생의 다른 작업을 막지 않는다. 서버 재시작 및 실제 브라우저 연동은 이번에 수행하지 않았다.

## UX (12/8)

- 드래그 안내: `QftPanel.tsx`, `OrganizeStage.tsx`, `globals.css`에서 놓을 수 있는 칸에 안내와 테두리·배경 강조를 추가했다. 움직임 줄이기 설정에서는 고정 강조를 사용한다. 기존 이동과 버튼 경로는 유지하며 `scaffold-config.ts`의 `dropPulse`로 끌 수 있다.
- 예시: `scaffold-examples.ts`, `ExampleGuide.tsx`, `StudentWorkspace.tsx`에 가상 자료로 만든 3개 주제의 8단계 읽기 전용 화면과 따라 해 보기 안내를 추가했다. 예시 자체는 API나 Liveblocks에 쓰지 않는다. `exampleGuide`를 false로 바꾸면 숨긴다. `scripts/check-examples.tsx`가 24개 화면의 제목과 가상 표시를 검사한다.
- 연구 데이터: DB 스키마와 기존 내보내기 형식은 유지한다. 예시 열기와 단계 이동에 `example.open`, `example.step` 로그를 추가하므로 기존 활동량 집계에는 영향을 줄 수 있다.
- Next 16 내장 문서상 개발 표시를 끄는 옵션은 `devIndicators: false`다. 실행 중 `next.config.ts`를 바꾸면 Next가 서버를 자동 재시작하므로 서버 재시작 금지 조건에 따라 이번에는 적용하지 않았다. 개발 배지가 남아 있을 수 있다.
- 검증: TypeScript, lint 및 예시 서버 렌더 검사. 실행 중 브라우저의 실제 드래그와 모달은 별도 확인이 필요하다.

## 질문 코치 무료 공급자 폴백 (12/8)

질문 코치는 서버에서 Zen, OpenRouter, Gemini, 기존 공급자 순으로 시도하고 실패 사유와 성공 공급자만 기록한다. 공급자에 학생 글만 전달하며 등록된 식별정보와 학번·이메일·전화번호를 제거한다. 모두 실패하면 쉬고 있다는 문구를 표시한다. 개발 환경에서 가짜 실패·성공을 설정할 수 있으며 실제 공급자 연결과 브라우저는 확인하지 않았다.

## 문장 임베딩 비교 (12/8)

- 질문과 자료 매칭에 로컬 캐시의 KR-SBERT 임베딩 및 TF-IDF와 임베딩을 같은 비율로 합친 hybrid를 추가했다. 기본은 hybrid이며 모델 로드나 인코딩에 실패하면 TF-IDF로 후퇴하고 응답에 `fallback`을 표시한다. 모델은 다운로드하지 않는다.
- URL의 `matchView=words|plain`, `matchMode=tfidf|hybrid|emb`로 시연 설정을 바꾼다. words는 겹친 낱말과 뜻 유사 표시를, plain은 문장과 가까움 막대를 보여 준다. 유사도는 근거의 타당성 판정이 아니다.
- 연구 데이터: 새 이벤트와 저장 필드를 추가하지 않았다. 기존 이벤트의 의미와 형식은 유지하지만 매칭 방식에 따라 표시 결과와 기존 열람 이벤트가 달라질 수 있다. 사용한 URL 설정을 별도로 기록해야 한다.

## 생각 지도 (12/8)

- 3단계 창 목록에서 생각 지도를 열어 내 계획의 질문과 자료 문장을 연결하고, 묶음과 겹친 낱말을 살펴볼 수 있다. 임베딩을 사용할 수 없으면 TF-IDF로 후퇴하며 화면에 표시한다. 연결의 타당성은 학생이 직접 판단한다.
- `map.view`, `map.node_click`을 기록하며 클릭 이벤트에는 노드 종류만 담는다. `scaffold-config.ts`의 `thoughtMap`으로 창을 숨길 수 있다. 웹과 분석 서버에 새 경로가 모두 필요하다.

## 순위 교환과 단계 안내 (12/9)

- 질문 순위는 빈 칸을 보존하고, 찬 칸에 놓으면 기존 순위 카드와 자리를 바꾸거나 기존 카드를 열린 질문으로 돌려보낸다. 열린 질문에서 교체할 때 2초간 안내하며 버튼과 드래그에 같은 규칙을 적용한다. 순위 배열의 빈 문자열은 빈 칸을 뜻한다.
- 학생 화면에 스크롤 위치별 단계 안내를 추가했다. `stepGuide` 설정으로 끌 수 있고 접힘 상태는 브라우저에 저장한다. GIF는 `/guide/<구역키>.gif`에서 불러오며 파일이 없으면 숨긴다. GIF 파일은 추가하지 않았다.
- 생각 지도에서 viewBox 폭에 따라 점, 글자, 선을 확대했다.
- 검증: `npm run lint`, `npx tsc --noEmit`, `node --import tsx scripts/check-qft.ts` 통과. 브라우저, 네트워크 및 워크플로는 실행하지 않아 실제 화면과 GIF 재생은 확인하지 않았다.

## 생각 지도 움직임 (12/9)

- 기존 생각 지도에 d3-force 펼침, 점 끌기와 주변 강조, 휠 확대·축소 및 빈 공간 이동을 추가했다. 연결 수에 따른 크기와 확대 비율에 따른 글자·선 흐림을 적용하고 기존 선택 패널과 이벤트를 유지했다. 움직임 줄이기 설정에서는 배치를 미리 계산한다.
- 로컬 정적 검사만 수행했으며 브라우저 상호작용과 실제 화면은 확인하지 않았다. 100개 초과 노드에서도 SVG를 사용하므로 명세의 캔버스 전환은 미구현이다.

- 2026-12-09 Claude 화면 검수: 생각 지도 끌기 중 강조 유지·포커스 테두리 제거, 단계 안내 GIF 10개(public/guide/*.gif, Playwright 녹화) 추가.
- 2026-12-09 후속: 닫힌 질문 카드도 1~3위(단추·끌어놓기), 단계 안내 말풍선 360px·GIF 크게 보기·본문 여백 없으면 접힘(예시 보기 위)·구역 번호 ①-1~①-5, 생각 지도 처음 열 때 창 맞춤·라벨 300px 띄어쓰기 줄바꿈·겹치는 라벨은 마우스 올릴 때만.
- 2026-12-10 빈 판·체크리스트: 1-2 「질문 목록」 빈 판(5줄 + 흐린 예시 4개, 저장 안 됨), 1-3·1-4 빈 칸 자리표시(빗금 점선 「질문 카드 없음」, 누르면 옮겨 올 카드에 붉은 화살표 1.2초), 1-3 질문 모음 아래 ↓ 힌트, 막힌 동작 옆 「'○○'(으)로 이동해요」 말풍선(누르면 이동 + 붉은 테두리 2초), 오른쪽 체크리스트 창(`StepChecklist.tsx`, 접기·끌어 옮기기·위치 기억·1200px 미만 알약·본문 밀기, 예시 창 포함), 단계별 필수 조건표 `src/lib/step-requirements.ts`(`scripts/check-requirements.ts`), 카드 두꺼운 도화지 재질(`dnd-paper.css`). 1-5 「우리 모둠의 글」→「우리의 글」, 「나의 생각」 칸은 화면에서만 뺌(memberPlans 값·구조 유지, 1-5 에 「내 계획에 들어간 질문」 표시).
- 2026-12-10 질문 지우기·고치기: 1-2 「질문 목록」 각 줄에 ✏·🗑(마우스를 올리면, 터치 화면은 항상). 🗑 는 확인 창 없이 바로 지우고 그 줄에 「↩ 되돌리기 5초」. 지우기는 숨김(`QftQuestion.deleted = {by, byName, at, rank, planAt}`, Liveblocks 저장소 선택 칸 — DB 스키마 변경 없음)이라 1-3 분류·1-4 순위·1-5 내 계획·개수에서 같이 빠지고, 되돌리면 같은 자리·분류·순위·계획 줄로 돌아온다. 자기가 쓴 질문만(시험용 반 88888 의 「예시」 질문은 누구나), 저장 단계에서도 거절(`qft.question_denied`). 고치기는 두 번 누르기 또는 ✏, Enter 저장·Esc 취소, 내 계획에 든 줄도 같이 바뀐다. 1-5 「내 계획에 들어간 질문」 줄마다 🗑(빼기) + 되돌리기 5초. 교사 화면에는 「학생이 지운 질문 N개」 접힌 목록(쓴 사람·지운 사람·시각). 로그: `qft.question_delete`·`qft.question_restore`·`qft.question_edit`·`qft.plan_remove`·`qft.plan_restore`. 모둠보드 내보내기(JSON)에는 지운 질문이 `deleted` 칸과 함께 그대로 남는다. `scripts/check-qft.ts` 에 지우기 검사 추가(낡은 대역 3개 보충).
- 2026-12-10 LDA 최소 글 수: 문장이 `LDA_MIN_SENTENCES`(analysis/phrases.py, 150 = 문장 3개 묶음 50개 = 뉴스 전문 약 6건)보다 적으면 설정에서 LDA 를 고를 수 없다(회색 + 「🔒 LDA 는 문장 150개(뉴스 약 6건)부터 쓸 수 있어요 — 지금 문장 K개」, 툴팁 같은 글). 저장(PUT /api/mining-settings)도 422 로 거절, 이미 LDA 로 저장된 모둠은 TF-IDF 로 뽑고 지도 아래 한 줄·설정 알림으로 알린다. 측정(공개 뉴스 58건·1,058문장, 씨앗 8개): 어느 양에서도 주제 상위 낱말 10개 겹침이 0.6 에 못 미쳤다(0.18~0.40) → 150 은 하한일 뿐 「시험판」 딱지는 그대로. 측정 스크립트·결과: 백업_기록/20261210_LDA최소글수_후/측정.
- 2026-12-10 범례를 지도 밖으로: 낱말 지도 위 범례 상자(1134×77px, 지도의 8.8%)를 없애고 구석에 🎨·? 단추만(0.1%). 🎨 를 누르면 범례가 지도 아래에 펼쳐진다(기본 접힘). 낱말 상세에 「주제 N · 대표 낱말 …」 한 줄. 생각 지도의 묶음 범례 상자도 같은 방식.
- 2026-12-10 담은 근거 문장 하나씩 빼기: 조직하기 개요 칸의 「담은 근거 N개」 각 문장에 🗑(마우스를 올리면, 터치 화면은 항상). 확인 창 없이 바로 빠지고 그 자리에 「↩ 되돌리기 5초」(같은 자리로 돌아옴). 근거 후보의 굳은 「담음」은 「✓ 담음 · 빼기」로, 빼면 다시 「근거로 담기」. 자료는 칸에 그대로 남는다. 그 문장이 표현하기 초안(모둠 글·내 글)에 인용돼 있으면 「표현하기 초안의 인용은 그대로 남아요」(초안은 읽기만). 저장은 `SectionData.evidence` 배열에서 그 항목만 빼기(스키마·Liveblocks 타입 변경 없음, 기록은 로그 `evidence.remove`/`evidence.restore`에). 순수 함수 `src/lib/evidence-refs.ts`, 검사 `scripts/check-evidence-refs.ts`.
- 2026-12-10 LDA 덜 흔들리게: 주제 모형에 넣는 낱말을 영향력 위 150개로(`LDA_MAX_VOCAB`), 사전분포 alpha·eta 1.0, 씨앗을 바꿔 9번 돌려 서로 가장 닮은 결과를 고름(`LDA_RUNS`). 같은 잣대(씨앗만 바꿨을 때 주제 상위 낱말 10개 겹침): 문장 150/240/480/900 에서 0.27/0.23/0.18/0.19 → 0.78/0.80/0.80/0.63(다른 뉴스 조합으로 다시 재면 0.73/0.73/0.63/0.57). 최소 문장 수 150 → 90(뉴스 전문 약 4건). 가장 안 맞는 씨앗 짝은 0.3~0.45 라 「시험판」 유지. 같은 입력·같은 설정은 따로 세 번 돌려도 결과가 같다. 측정: 백업_기록/20261210_LDA최소글수_후/측정(improve_r1~r5).
