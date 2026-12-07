# 주간·일일 리포트

계약은 [API 명세](../design/api-spec.md) 3.4·4.1.1·4.2.1·4.4·5.5, 메시지는 [report-messages](../../contracts/events/report-messages.md).

## 1. core 주간 리포트 (#42)

- 매주 월요일 00:00 Asia/Seoul(일요일 자정, 21장), 직전 월~일 `LocalDate`, 집계 경계 `[월 00:00 KST, 다음 월 00:00 KST)`. 기록 없는 자녀도 대상
- P24 일일 리포트([기획 3.5](planning.md#35-일일-리포트리포트-대화-p24p25)): core 몫(매일 00:00 전날 작업·`report_job.period_type`·정기 UK·알림·조회)은 20장(#390). report 몫(`weekly_report.period_type`, 재생성 UK·revision 잠금, 일일 템플릿·테마 요약)은 #391로 구현([ERD 5.2](../design/erd.md#52-일일주간-기간-분리-391), 마이그레이션 `20261109_06`·`20261109_07`)
- ShedLock(Spring/JDBC, 기존 `shedlock` 테이블, `usingDbTime`) + SCHEDULE 부분 UK로 재실행 중복 방지, 자녀·기간별 advisory transaction lock으로 정기·재생성 직렬화. 자녀별 실패는 격리하고 실행 끝에 전파
- 작업 저장과 `OutboxWriter.append`는 같은 트랜잭션, HTTP는 밖. core `OutboxRelay`는 #166 이후 DB 트랜잭션 밖에서 발행·confirm을 기다리고 발행 시각만 짧은 트랜잭션으로 기록
- 재생성: 부모는 자녀·주 계열 REGENERATE 1회(재생성 결과로 다시 요청해도 우회 불가), SERVICE_OPS 관리자는 ADMIN_RETRY 무제한. revision은 report가 배정
- 상품 권한: #48에서 `ReportEntitlementService → ProductEntitlementService`를 연결했다. 생성 시 실제 상품·구독의 narrativeEnabled를 사용하며 설정·판정 오류는 job·Outbox 생성 전에 전파한다. 조회 연결은 13장(#129)을 따른다.
- lifecycle 이벤트 data는 `jobId·studentId·reportId`(failed는 `failureReason`). core는 식별자 대조 후 `processed_event`·조건부 전이·`job_execution`을 원자 저장. 종료 후 늦은 started·상반된 종료 이벤트는 무시. 종료 전이가 반영될 때만 `ReportJobFinished` 발행(알림 연결점)
- 조회: Controller → `ReportQueryService` → `ReportClient`. reportId의 자녀는 core `report_job`으로 식별, 연결·동의 확인 후 scope를 그 자녀로 제한. 상세 응답의 자녀·기간·UUID 대조 후 실제 반환 판 ID로 `report_view` 저장(목록·다운로드는 열람 아님). 다운로드는 pdf·md만

## 2. 생성 기반 (#50)

- report-worker가 `report.generate`를 받아 작업 상태·결과 이벤트를 중복 없이 저장·발행. 공유 v1 스키마를 재사용(`report.generate` data는 `jobId·studentId·periodFrom·periodTo·trigger·narrativeEnabled` 6개, 요청 시각은 봉투 `time`)
- `narrativeEnabled`는 필수 boolean. 누락·잘못된 형식은 DLQ
- `app/messaging/contracts.py`는 엄격한 수신 DTO, `app/generation/codec.py`가 payload를 내부 모델로 변환. `requested_at`은 봉투 time을 보존(삭제 장벽에서 사용)
- Outbox는 학생별 미발행 선두 중 적격 후보 100개에서 선점하며, 발행은 최대 15초다. #131에서 학생별 순서를 유지하고 실패한 학생만 1·5·15분 지연 후 격리한다. 다른 학생은 계속 처리한다. 브로커 대기 동안 트랜잭션·행 잠금은 없지만 학생별 session lock용 연결 1개를 사용한다(연결 풀과 worker 동시 실행 수를 함께 관리). [격리 조회·수동 재처리·마이그레이션](#11-outbox-실패-격리와-학생별-발행-순서-131)
- #56에서 기본 진입점에 core 별명 조회 → 기록 집계 → 서술 검증 → 파일 저장 생성기를 연결했다. 테스트용 `run(generator=...)` 주입도 유지한다.

## 3. 수치 계산 (#51)

- 연결어는 `왜냐하면·때문·그래서·따라서`(사용자 승인, `generation/metrics.py:REASON_CONNECTIVES`), 비중첩 등장 횟수 합
- 표본: 0건 `NO_RECORD`, 1~4건 `INSUFFICIENT_SAMPLE`, 5건 이상 `OK`. 비율 분모 5 미만은 value null, count에 분자 보존
- KST 양 끝 포함. 시작일 이전 최초 답변·도움도 입력으로 받고 종료일 뒤 답변·완료·돌아보기는 과거 주에 포함하지 않음. PENDING·RUNNING은 FAILED로 취급하지 않음
- 수치는 `answers[].content`의 학생 작성 칸만 셈(서술 text, 풀이 steps 후 finalAnswer, 논술 claim·reasons·rebuttal을 LF로 연결, 고르기·순서·분류는 빈 문자열). 표시용 `text`의 칸·선택지 이름을 세지 않음. 글자 수는 코드포인트, 문장은 `.?!`·LF(learning `TextCounts`와 같음)
- `reflection:null`·생략은 미작성, 난이도만 있고 글이 없으면 `written:true, text:null`. 저장 난이도는 `EASY·NORMAL·HARD`
- `followup:null`은 그대로 저장·조회하고 PDF·HTML·MD에서는 질문 문구 생략
- 메모·초안·추가 필드 제외. 잘못된 식별자·버전·기간·페이지·필수 내용은 빈 기록이나 정상 리포트로 바꾸지 않음

## 4. 서술 요청·검증 (#52)

- AI 시간 초과·5xx·스키마 오류·원문 조회 실패는 FAILED, 대조 실패만 템플릿 전환(사용자 결정). 템플릿은 계산된 시도 건수와 기록 확인 안내만, 검증 실패한 저녁 질문은 저장하지 않음
- 검증기(`generation/verifier.py`): 서술·저녁 질문의 숫자가 계산 결과에 있는지, 인용이 원문 부분문자열이고 answer ID·attempt ID·version이 맞는지. 근거 없는 따옴표 인용·지원하지 않는 한글 수사·과학적 표기·수치 레벨·등급·순위·점수 낱말, "사고력" 낱말(#1103, 이전에는 "사고력…향상"만 막아 "사고력이 늘었다"가 통과), "생각이 깊어졌다·생각하는 힘이 자랐다" 같은 생각 수준 단정(`DEPTH_CLAIM`, 서술·저녁 질문만, FN-RPT-05)은 통과로 보지 않음. 검증된 인용 구절 안의 낱말은 빼고 검사하며 미션 제목은 빼지 않음(의미·인과까지 증명하지는 않음)
- `verification`은 `numbersMatched`·`quotesMatched`·`contentAllowed` 보존
- evidence는 50건 단위 조회, 410·삭제 표식은 이용 불가(원문 미반환), 누락·다른 버전·예상 밖 답변은 거부
- ai 요청 `quotes[]`에는 근거 링크의 `answerVersion`을 붙여 보냄(ai `citedQuotes` 버전 출처, #64). 저장 payload·상세 `quotes`에는 넣지 않음
- 무료·NO_RECORD는 AI 생략. 알려진 닉네임은 본문에서 가리고 이름·학생 식별 필드는 요청에 넣지 않음. 닉네임은 공유 메시지에 추가하지 않고 core 내부 별명 조회(#119)로 공급(#56, 10장)

## 5. 렌더링·파일 저장 (#53)

- HTML·PDF(Playwright Chromium)·Markdown. 이름·원문 escape, Chromium의 JavaScript·외부 요청 차단. 조회와 파일이 같은 조립 규칙(`generation/presentation.py`), 검증되지 않은 인용 원문은 노출하지 않음
- 난이도 표시는 `쉬웠어요·보통·어려웠어요`로 출력 시점에만 변환(저장 payload는 코드 유지)
- 키 `reports/{studentId}/{reportId}/r{revision}/{full|free}/{pdf|md|html}`. 같은 판의 full·free 6개 객체를 만들고 `report_file`에는 full 3행. 무료 투영은 AI 서술·생각 유형 summary·저녁 질문·대표 답변 설명(25절) 제외
- 업로드 실패 시 부분 객체 정리 시도 후 FAILED. 남은 prefix는 학생 삭제 때 정리(주기 점검은 인프라 후속)
- 다운로드 URL 수명 기본 300초(설정). 공개 MinIO 주소는 `S3_PUBLIC_ENDPOINT_URL`
- 한글 PDF: Dockerfile에 Chromium·Noto CJK 준비, non-root·read-only root·`/tmp` tmpfs에서 생성 확인. HTML·MD는 전문 스냅샷, PDF는 공백 제외 논리 텍스트 비교 + 시각 검토. CI의 report-service에만 Chromium·폰트 설치 단계

## 6. 조회 내부 API (#54)

| API | 동작 |
|---|---|
| 목록 | 학생 범위 확인 → 학생·주별 최신 revision → status 필터 → 페이지 |
| 상세 | 소속 학생 확인 → 같은 학생·주 최신판 기본, `revision`으로 이전판, revisions 포함 |
| 근거 | reportId·itemId 소속 확인 → learning 원문 재조회. 삭제 원문은 `available:false`(저장된 quote로 대체하지 않음) |
| 파일 | 판의 메타데이터·학생·형식·키를 검사하고 현재 권한의 full·free 파일만 서명 |

- 범위 밖 403, 없는 보고서·판·항목·파일 404, 형식 오류 400(problem+json), 학생 삭제 진행 중 409 `DELETION_IN_PROGRESS`, 원문·저장소 장애 503 `DATA_UNAVAILABLE`. 응답 스키마 오류 로그에 원문을 남기지 않음
- 이용 권한은 core가 `X-Report-Narrative-Enabled`로 전달(없으면 false). 생성 당시 유료였다는 이유로 유료 파일을 서명하지 않음. core의 상세·파일 요청에서 설정하며 반환 직전 권한 재확인도 수행한다(13장)

## 7. 학생 삭제 (#55)

1. 학생 단위 exclusive advisory lock(생성은 같은 학생 shared lock + job lock). 실행 중 생성이 있으면 삭제는 재시도 큐로
2. `report_deletion_guard`를 PENDING으로 커밋(새 생성·조회 차단)
3. `reports/{studentId}/` S3 객체 삭제. 실패하면 DB 행과 PENDING을 남기고 재시도(S3·DB 원자성은 없음)
4. evidence → item → file → weekly_report와 해당 학생 Outbox 삭제, guard COMPLETED·`processed_event`를 한 트랜잭션
5. core 완료 API에 `{service:"report"}`. 실패하면 재전달 시 삭제를 반복하지 않고 보고만 재전송(다른 요청이 진행 중일 때 재전달돼도 보고만 재전송)

- PROFILE·RECORDS 모두 리포트 내용·파일 삭제와 이후 생성 차단(core가 RECORDS 후에도 학생을 `DELETION_REQUESTED`로 유지). 재개는 별도 계약 필요
- guard 테이블(`20261027_02`): `student_id` PK, `scope`, `cutoff_at`, `deletion_request_id`, `status`, `updated_at`. 이름·답변·경로는 저장하지 않음. 롤백은 표식을 제거하므로 운영 중 무조건 수행 금지. S3 버전·복제본 삭제 정책은 인프라에서 확정

## 8. learning 연동 검증과 재현

- #27 실제 응답에 맞춰 수정: 내부 응답 식별자 `studentId`, 학생 작성 칸만 집계, `followup:null` 보존
- 재현: learning `bootJar`를 먼저 빌드(오래된 JAR은 거부)한 뒤 저장소 루트에서

```powershell
& .\backend\report-service\.venv\Scripts\python.exe -X utf8 -u scripts/verify_report_learning.py --output output/report27-live-rerun
```

  일회용 PostgreSQL·RabbitMQ와 loopback 포트를 쓰고 종료 시 정리. 공유 DB·운영 AWS·실제 학생 자료 미사용

## 9. 연결 상태

상품 권한(#48·#129, 13장), 표시 이름(#56), 생성기 조립(#56·#64), 학생 삭제(#128·#132, 14장)가 모두 연결됨. 운영 S3·Pod Identity·공개 endpoint는 AWS 데모에서 부모 다운로드까지 확인([infra 4.2](infra.md#42-실제-서비스-검증-11-0304)). Chromium `/tmp` 쓰기 볼륨·guard 표식 보존·SIGTERM 유예·DLQ 복구는 배포 values 기준([prod README](../../infrastructure/gitops/environments/prod/README.md)).

## 10. 기본 worker 연결 (#56·#130)

- 기본 `python -m app.worker`가 `CoreClient.lookup` → `RecordGenerator` → `NarrativeGenerator` → `RenderingGenerator`를 실행(#130은 이 #56 구현으로 충족). 테스트용 생성기·별명 공급자 주입은 유지
- core `GET /internal/students/{studentId}/profile`(#119)에 기존 내부 클라이언트로 내부 토큰·SYSTEM 역할·해당 학생 scope 전달. `NamedGenerator`가 ID 일치와 비어 있지 않은 별명을 검사하고 AI 입력 가림과 파일 표시에 같은 값 사용
- 403·404·시간 초과·잘못된 응답은 `FAILED / GENERATION_FAILED`와 `report.failed`. 가짜 별명·NO_RECORD 대체, HTTP 재시도 추가 없음
- worker가 HTTP·S3 클라이언트 수명 관리. 조회 API(#135)도 learning HTTP·S3 클라이언트를 lifespan에서 한 번 만들어 재사용하고, 권한 헤더는 요청마다 ContextVar에서 읽어 이전 학생 헤더를 공유하지 않음. S3 생성·종료는 `run_blocking`
- 서비스 URL 설정(#135): report `ai_url`·`core_url`, scoring `core_url`, ai `scoring_url`·`core_url`·`learning_url` 모두 실제 사용처가 있어 유지

### Compose 연동 검증 (`scripts/report_integration/compose.yaml`)

고유 프로젝트·일회용 DB/볼륨에서 core·learning(최신 소스 JAR), report 운영 이미지(worker·API·Outbox·렌더러), 실제 PostgreSQL·RabbitMQ·MinIO, 합성 학생·학습 기록, AI HTTP 대역(정상·숫자 불일치·503). 팀 `.env`·AWS·실제 학생 데이터 미사용, 호스트 포트 미공개.

```powershell
# core·learning: Java 21 ./gradlew bootJar --no-daemon (runner는 JAR보다 소스가 최신이면 중단)
& backend/report-service/.venv/Scripts/python.exe -X utf8 scripts/verify_report_compose.py --output <저장소 밖 경로>
# 관리자 재처리(#152) 시나리오는 --admin-retry 추가(worker 2개)
```

검사: 직접 발행 → COMPLETED·`report.completed`, HTML/PDF/MD 메타데이터와 서명 URL 다운로드, 상세 응답 `ReportDetail` 스키마, 빈 기록 NO_RECORD·AI 호출 0회, 정상 LLM·대조 실패 TEMPLATE·AI 503 FAILED, core 내부 API 401·scope 403·no-store, AI 최종 payload의 별명·학생 ID 제거, 중복 메시지 단일 행, 저장 장애 시 파일 행 0개, 이벤트의 저장소 JSON Schema 검증.

## 11. Outbox 실패 격리와 학생별 발행 순서 (#131)

승인된 정책:

- subject(학생 UUID)별 발행 순서 유지. 실패한 학생만 대기하고 다른 학생은 계속 처리
- 최초 실패 후 1·5·15분으로 재시도 3회, 총 4번 실패하면 격리
- 격리된 선두를 포함한 그 학생의 뒤 이벤트는 건너뛰지 않음. 운영자가 원인을 고친 뒤 선두를 수동 재처리하면 뒤 이벤트도 순서대로 진행
- 원래 이벤트 id·payload 보존. 발행 후 DB 기록 전 장애 등은 동일 id 재전달이며 core 멱등 처리와 종료 상태 방어 유지

구현(기존 OutboxRepository·OutboxRelay·worker relay_loop 사용):

- `published_at IS NULL`인 학생별 가장 앞 행(created_at, id)만 선점. 앞 행이 백오프/격리 상태여도 뒤 행을 선택하지 않음. 100개 조회 제한은 적격 학생별 선두에 적용
- PG publish 세션 advisory lock을 학생별로 유지. AMQP를 기다리는 동안 DB 트랜잭션을 열어 두지 않음
- enqueue는 별도 키의 짧은 PG 트랜잭션 잠금으로 생산자끼리 순서를 정함. 미커밋 선두가 뒤 커밋에 추월되지 않음
- 발행 예외/timeout만 짧은 트랜잭션으로 실패 횟수·다음 시각 저장. confirm 이후 mark_published 저장 실패는 발행 실패로 오분류하지 않고 원래 id 재발행
- CancelledError는 시도 횟수를 소모하지 않고 선점 해제. 학생 삭제로 없어진 Outbox는 되살리지 않음
- `BROKER_UNAVAILABLE|PUBLISH_TIMEOUT|PUBLISH_FAILED`만 저장. 원문 예외·학생 내용·자격 증명은 DB/운영 로그에 넣지 않음. 격리는 ERROR 로그로 알리고 CLI에서 조회

DB 적용과 롤백: Alembic `20261030_04`(직전 `20261029_03` #132 job guard). 기존 행의 두 카운터만 0으로 초기화, 영구 SQL DEFAULT 없음. 기존 worker를 멈춘 뒤 `alembic upgrade head` → 새 worker 기동(구버전 혼합 실행 미지원). 다운그레이드는 worker 중지 후 수행하며 실패/격리/수동 재처리 메타데이터가 사라지므로 먼저 운영 상태 보관.

수동 운영(HTTP 권한 우회 API 아님, 신뢰된 report 운영 환경의 DB 권한으로 실행):

```powershell
uv run python -m app.outbox.manage list --limit 100
uv run python -m app.outbox.manage requeue <event-uuid>
```

list는 payload·학생 식별자 없이 이벤트 id/type·실패 코드/횟수·격리 시각·수동 이력만 표시. 재처리는 격리된 미발행 행만 1회 조건부 갱신하며 경쟁 중/삭제됨/이미 발행됨은 NOT_REQUEUED(종료 코드 2). id·내용·순서 위치는 유지, 실패 카운터·백오프 초기화, `manual_retry_count`·`last_requeued_at` 기록. 관리자 작업 재생성(#152, 새 jobId)과 달리 이미 만들어진 결과 이벤트 전달만 다시 시도.

## 12. 관리자 실패 리포트 재처리 (#152)

- 경계: core #47은 관리자 요청 접수·권한·멱등, 원작업과 새 작업 연결, 생성 요청 발행, 결과별 상태·실행·감사 기록. report는 새 jobId 실행, 중복·동시 전달 방어, 이전 판 보존, 요청 jobId에 맞는 시작·성공·실패 이벤트
- core는 새 jobId를 발행하며 같은 관리자 요청 재전송에는 그 ID 유지. report 이벤트에 originalJobId를 추가하지 않음. report는 생산자가 적법한 재처리를 발행했다고 신뢰하며 원작업을 core DB에서 조회하지 않음
- 제품 실행 코드·DB·HTTP·이벤트 스키마 변경 없이 기존 경로 재사용

| 요구 | 재사용 코드 | 판단 |
|---|---|---|
| ADMIN_RETRY 수신 | ReportV1Codec, GenerationConsumer | 기존 v1 enum·SYSTEM scope 그대로 |
| 새 작업 실행 | GenerationService.generate | 기존 생성 파이프라인 |
| 이전 실패 단순 재전달 종료 | get_or_create + RUNNING 검사 | 기존 COMPLETED/FAILED는 생성기·이벤트 추가 없이 반환 |
| 같은 요청 동시 전달 | JobLocks의 PG 세션 advisory lock | 한 worker만 실행, 나머지는 consumer 지연 재시도 |
| revision·이전 판 보존 | ReportRepository.get_or_create | 학생/주 PG 트랜잭션 잠금 + 다음 revision, 기존 행 수정 없음 |
| 원자성 | GenerationService._start/_finish, OutboxRepository | 시작·종료 변경과 각 Outbox가 같은 트랜잭션 |
| 현재 권한 | core의 narrativeEnabled 계산 | 요청 값을 그대로 사용, 과거 유료 값을 복사하지 않음 |
| 삭제 | report_deletion_guard + core ACTIVE 프로필 조회 | 기존 장벽 유지 |

테스트: `backend/report-service/tests/test_admin_retry.py`(실제 Alembic DB·JobLocks, 합성 생성기)와 Compose `--admin-retry`(성공·재실패·무료 재처리, 두 worker 중복 명령, 원작업의 늦은 이벤트에도 종료 상태 불변, 기존 S3 파일 바이트 보존). 요청·결과 예시 7개는 [contracts/examples/report-admin-retry](../../contracts/examples/report-admin-retry/).

## 13. 현재 이용권 연결 (#129)

조회 클라이언트가 이용권 헤더를 보내지 않으면 report는 기본 false를 적용하므로, 기존 공급자를 재사용하고 상세·파일 요청에 검증된 현재 권한을 전달한다. API 명세 5.8의 요청 시 선택 범위와 반환 직전 재확인 규칙을 따른다.

- core의 `ReportClient`, `ReportQueryService`, `ReportViewService` 및 관련 테스트가 변경 대상이다. 기존 payment 판정·report 공급자·DB·메시지 형식은 유지한다.
- 무료 상세의 AI 필드(서술·저녁 질문·생각 유형 summary, 25절 이후 대표 답변 설명 포함)를 가리고, 무료 다운로드는 이미 생성된 free 파일을 사용한다. full URL은 최종 권한 상실 시 거부한다.
- 무료 응답을 요청한 뒤 권한이 생긴 경우 프리미엄 사용을 기록하지 않는다. 환불과 같은 parent 잠금, 학생·동의 검사, 응답 학생·기간·판본 검사를 보존한다.
- 데모 특례와 새로운 의존성은 추가하지 않는다. #132 작업 고착 정리는 별도 범위다.
- P13·P24(#391): 일일 리포트는 서술이 없어 무료·프리미엄 동일 제공, 이 절의 무료 가림은 주간 리포트에만 적용

## 14. 종료 이벤트 유실 복구 (#132)

사용자 승인(10/29): v1 이벤트 변경 대신 core 주기 점검과 report 실제 상태 복구, 삭제 연동을 채택한다. 기본 1분 주기/생성 후 60분 후보 선정은 운영 정책이며 성능 측정/강제 실행 종료 시간이 아니다. #129 이용권·full/free 파일 선택·최종 권한 확인은 보존한다.

- 종료 이벤트 유실은 저장된 결과 재조회, 행 생성 전 실패/DLQ는 영구 job guard, 고아 RUNNING은 기존 session 잠금 획득 후 실패 종료로 처리한다. 실행 중 BUSY/DB·통신 장애/식별 불일치는 종료로 단정하지 않는다.
- guard의 보존·학생 삭제 시 제거와 영구 삭제 표식 승계는 ERD의 #132 절을 따른다. 원문은 저장하지 않는다. reportId 없는 실패는 내부 복구 응답으로만 처리하며 가짜 리포트/알림 링크를 생성하지 않는다.
- core 학생 → 주/job 잠금을 생성·이벤트·복구에서 통일한다. 삭제의 기존 parent → student 순서와 기존 파일 삭제/완료 보고를 보존한다. 삭제 확정 트랜잭션에서 미종료 작업/실행 이력을 STUDENT_DELETED로 종료하며 새 실패 알림은 보내지 않는다.

- 복구 전용 ReportClient 요청 팩토리는 HTTP/1.1 고정: JDK 기본 h2c 업그레이드를 포함한 POST를 Uvicorn이 400으로 거부. 기존 InternalRestClientFactory의 내부 토큰·사용자 컨텍스트 interceptor와 설정된 connect/read timeout을 보존한다. 공통 HTTP 팩토리나 기존 조회 클라이언트는 변경하지 않는다. 테스트의 HTTP 서버도 Upgrade 헤더 부재를 확인한다. 장애 동안 작업은 미종료 상태를 유지하고 다음 점검으로 남았다.

## 15. 하위 호출 서킷 브레이커 (#167)

report-query와 report-recovery를 분리한다. 4xx·DATA_UNAVAILABLE 매핑, 2xx BUSY/FAILED, 학생 scope 복원을 보존한다. OPEN은 REPORT_UNAVAILABLE이며 복구는 다음 점검으로 남긴다. 관리자 재처리는 기존 Outbox 경로다.

최근/최소 20건·실패율 50%·30초 차단·half-open 1건. 신규 production 의존성·오류 코드·Retry-After 없음.

## 16. 학생 공개 설정과 원문 제외 (#206)

> 2026-11-26 에픽 #1064로 폐지. report·ai 쪽 제거는 [34절](#34-학생-원문-공개-분기-제거-1060-2026-11-26). 아래는 당시 기록이다.

- 생성 입력은 메시지의 과거 공개 값에 의존하지 않음. `NamedGenerator`가 내부 core 프로필의 현재 `parentSharingEnabled`를 조회하며 누락은 비공개. 생성 직전 원문·돌아보기 문장·인용 후보·근거 링크를 제거하고 AI 서술 호출을 생략
- 학습 횟수·분모/분자·기간·유형과 전후 글자/문장 수는 유지. 원문을 새 문장으로 대체 생성하지 않음
- 이미 공개 상태에서 만든 리포트도 core 상세에서 현재 설정을 다시 검사해 원문·인용·파생 서술을 제거. 비공개 중 파일 URL 재발급과 근거 조회는 403. 이미 전달한 파일은 회수하지 못함
- 다시 공개해도 비공개 중 생성한 리포트에 원문을 자동 복원하지 않음(필요하면 재생성)
- 일일 리포트(#391)도 같은 규칙
- 리포트 HTTP는 DB 트랜잭션 밖. HTTP 완료 뒤 `ReportViewService.recordWithSharing` 또는 파일 최종 기록 단계가 parent → student 순서로 현재 상품·공개 권한을 다시 확인. 조회·서명 도중 비공개로 바뀌면 원문·URL을 반환하지 않음

## 17. 학부모 대화 기반 리포트 표시 설정 (#209, #72)

#72 논의를 #209의 11/1 결정과 담당자 승인 범위로 구현.

- 원문 공개는 학생 본인의 전역 설정(#206). 학부모 설정으로 공개를 강제하거나 섹션을 임의 삭제하지 않음 (→ 2026-11-26 #1064로 학생 공개 설정이 없어져 원문은 항상 제공, 34절)
- 순서: 생각 유형·전후 변화·돌아보기·원문 인용·요약·저녁 질문 6개 전체 순열. 학생·기간·상태·집계 기준·수치 표는 유지
- 강조: 기존 ATTEMPTS·COMPLETED·UNASSISTED 지표의 표시만 조정(계산식 불변)
- 톤: DEFAULT·EASY·CONCISE만. 숫자·인용 대조와 실패·대체 정책 유지
- 흐름: 분석 대화 화면에서 자연어 요청 → 변경안 또는 확인 질문 → 명시적 확인 → 저장. 취소·만료·입력 수정·대화 전환·오류에는 자동 저장하지 않음. AI는 허용 목록만 해석하며 학생 기록을 입력으로 받지 않음. 프롬프트 `analysis-template@1`
- core는 외부 AI HTTP 동안 DB 잠금을 유지하지 않고 응답 후 권한 재확인. 제안은 10분 만료·대화 ID 일치·일회성 확인·revision 검사. 제안 접수는 분석 사용 한도에 기록, 조회·확정은 추가 차감 없음
- 저장: 학부모별 `parent_report_template`(V22). report `CoreClient`가 학생 공개 상태와 학부모 확정 설정을 모두 읽음. 설정 조회 오류를 기본값으로 숨기지 않음 (→ 공개 상태는 #1060부터 읽지 않음, 34절)
- 새 리포트에 `versions.template={settings,revision}`을 저장하고 full/free HTML·PDF·Markdown에 순서·강조 반영. 과거 판은 다시 쓰지 않음. 배포는 core V22와 내부 설정 API 먼저, report worker 나중
- 연결 검증: `REPORT_TEMPLATE_PROBE_PYTHON`에 report-service 가상환경 Python 경로를 지정하고 core에서 `gradlew test --tests '*ReportTemplate*' --rerun-tasks`. 보조 실행기 `scripts/verify_report_template_rendering.py`. 학습 기록·AI 응답·파일 저장소는 합성

## 18. report 기능 간 DB 직접 접근 제거 (#252)

응답·이벤트 계약·DB 스키마 변경 없음.

- query의 SQL을 generation의 `ReportRepository`로 옮기고 `ReportReadService`를 통해 호출
- deletion의 테이블·DB 접근은 `deletion/repository.py`. state에는 삭제 명령과 DB를 쓰지 않는 판정만. HTTP 409는 deletion service에서 생성
- 생성·복구는 `ensure_generation_allowed`, 조회는 `ensure_query_allowed`, worker 보존 기간 정리는 `prune_processed`. 호출 서비스가 소유한 세션을 전달하고 repository에서 commit하지 않음
- 삭제 완료는 generation의 학생 리포트 삭제 → outbox의 subject 삭제 → 삭제 장벽 완료·처리 이력 저장을 한 트랜잭션에서. 순서(잠금 → 장벽 저장 → S3 삭제 → DB 삭제 → core 완료 보고) 유지
- generation과 deletion은 서로의 서비스가 필요해 삭제 완료 조합 함수에서만 generation service를 지연 import
- 검증: 삭제 완료 실패 주입(장벽 완료 기록 단계 오류 → DB 전체 롤백, PENDING 유지, 완료 콜백 미전송, 재시도 성공)

## 19. 판정 요소 지표 연결 (#344)

기록 API의 판정 결과로 FN-RPT-05 생각 요소 지표를 계산해 기존 `Metric`에 붙인다. 공개 계약(learning `Element`, report `Metric`)은 바꾸지 않는다.

- learning: `ElementView`·`StoredElement`에 `code`·`goodThought`. 데모 시드 요소 code를 #262 대조표대로 변경
- report: `FeedbackInput`이 `judgment`(result·trial·elements)를 읽음. `status`가 `DONE`일 때만 쓰고, 필드가 빠지거나 같은 요소가 두 번 오면 기록 계약 오류로 생성 실패(빈 지표로 바꾸지 않음)
- **배포 순서**: learning 먼저. report는 판정이 있는 답의 `code`·`goodThought`를 필수로 읽음
- 지표는 기존 METRIC 3개 뒤에 붙어 화면·렌더러·서술 요청·숫자 대조가 그대로 사용

| 라벨 | 분자 / 분모 |
|---|---|
| 처음 답에서 확인된 생각 요소 (전체·유형별) | 처음 답에서 확인된 필수 생각 요소 수 / 처음 답의 필수 생각 요소 수 |
| 되묻기 후 새로 확인된 생각 요소 | 처음 답에서 빠졌다가 뒤 답 중 하나에서 확인된 필수 요소 수 / 처음 답에서 빠진 필수 요소 수 |
| 따져 보기 논술 · 주장·근거·반론을 모두 쓴 처음 답 | 세 코드가 처음 답에 모두 확인된 시도 수 / 세 코드를 가진 따져 보기 논술 시도 수 |
| 들어가면 좋은 생각 | 시도의 답 중 하나에서 확인된 수 / 그 요소 수 |
| 생각 요소 · {요소 이름} (표준 코드별) | 처음 답에 그 요소가 확인된 시도 수 / 그 요소가 있는 시도 수 |

결정(`generation/metrics.py` `element_tallies`):

1. **시범 판정 포함**: 사람 검증(P11) 전이라 판정이 모두 `trial`. 포함하고 `formula` 끝에 "(시범 판정 포함)"
2. **제외**: 처리 중·실패와 `HELD`, 정정된 판정(#244)은 분자·분모에서 제외. 처음 답이 제외되면 그 시도는 처음 답·보완·논증·표준 요소 지표에서 빠짐
3. **정답 요소 제외**: `ANSWER_KEY`·`FINAL_ANSWER`는 생각 요소가 아님. 고르기·순서·분류만 한 기간에는 요소 지표 없음
4. **보완은 뒤 답 중 하나**: 보완 답의 판정은 그 답 글만 보므로, 처음에 확인된 요소가 뒤에서 빠져도 줄이지 않음
5. **비율**: 기여 시도 5개 미만이면 `value` null·`INSUFFICIENT_SAMPLE`
6. **출처**: 항상 `sourceType = AI_OBSERVATION`(생각 요소는 LLM만 판정)
7. **고유 요소 `e*`**: 처음 답·보완 지표에는 넣고 표준 요소별 출현에는 넣지 않음
8. **판정이 없는 기간**: 기존 METRIC 3개만
9. **관찰은 답을 낸 주에 한 번**: 처음 답·논증·표준 요소 지표는 기간 안에 낸 처음 답만. 보완은 기간 안의 뒤 답만 보고 기간 전에 이미 채운 요소는 제외

범위 밖: 같은 유형·학년군 미션끼리 기간 비교, 요소 기반 추천(FBF-38)·생각 조각(FN-DSH-13). E2E의 llm-stub는 항상 모든 요소를 찾으므로 실제 LLM E2E는 별도.

테스트: `test_element_metrics.py`, `test_learning_client.py`.

## 20. core 일일 리포트 일정·작업·알림·조회 (#390)

P24의 core 몫. 일일 리포트를 기간 종류(`period_type`)로 일반화해 주간의 작업·Outbox·복구·재처리·알림·다운로드 경로를 그대로 쓴다.

- DB: V29·V30 `report_job.period_type`(기본값 없음), `ck_report_job_daily_period`(일일은 `period_from = period_to`), 정기 UK `(student_id, period_type, period_from) WHERE trigger='SCHEDULE'`. 알림 유형 `DAILY_REPORT_COMPLETED`·`DAILY_REPORT_FAILED`
- 일정: `DailyReportScheduler` 매일 00:00 KST, ShedLock `core-daily-reports`(주간과 별도라 월요일에 둘 다 실행). 기록 없는 날도 작업 생성
- advisory lock·정기 작업 조회·진행 중 검사·학부모 재생성 1회 모두 `(학생, period_type, period_from)` 단위
- 조회: `GET /children/{childId}/reports?periodType`. 목록·상세 응답에 항상 `periodType`. 항목 종류가 필터와 다르거나 기간 모양이 종류와 맞지 않으면 502 `REPORT_CONTRACT_INVALID`
- 재생성·재처리는 원작업의 `period`(종류 포함)를 그대로 사용
- 보호자 공개가 꺼지면 일일 `problems[]`도 판정·요소 라벨만 남김 (→ #1060·#1061로 공개 조건이 없어짐. 지금은 무료 일일 상세 스위치 `dailyDetailEnabled`가 false일 때만 가리며 늘 true)

결정:

1. **주간 명령은 `periodType`을 생략**: report-worker 수신 DTO가 `extra="forbid"`라 주간에 새 필드를 넣으면 구버전 worker에서 DLQ. 계약상 생략 = WEEKLY, 일일에만 `"DAILY"`
2. **일일은 상품 권한을 조회하지 않음**: 서술이 없어 `narrativeEnabled`는 항상 false. 결제 장애가 일일 생성·열람을 막지 않고, 일일 열람은 프리미엄 사용으로 기록하지 않음
3. **무료 사용자의 일일 상세(확인 필요)**: P24대로 무료도 전체 제공. P13 "무료는 수치만"과 겹치는 열린 결정이라 판단을 `ReportEntitlementService.dailyDetailEnabled` 한 곳에 모음(지금은 항상 true)
4. **복구·lifecycle 계약은 그대로**: jobId로 작업을 찾으므로 기간 종류를 넣지 않음
5. **목록 필터는 report에 맡김**: core가 항목을 걸러내면 페이지 봉투가 어긋나므로 필터를 전달하고 결과만 대조

테스트: `DailyReportScheduleTest`, `ReportHttpTest`, `ReportMessagingTest`, `ReportPeriodTest`.

## 21. 리포트 생성 시각 자정 변경 (#400)

2026-11-09 결정: 다음 날·월요일 아침 생성은 그날·그 주 기록을 바로 볼 수 없어 대상 기간이 끝나는 자정에 생성. 주간 `0 0 0 * * MON`, 일일 `0 0 0 * * *`. 주 경계·대상 기간 규칙·알림 즉시 발송·ShedLock 설정은 그대로. API·메시지·DB 변경 없음.

- **조기 실행 여유 1분**: 00:00은 기간 경계 바로 위라 스케줄러가 몇 ms 일찍 깨면 KST 날짜가 전날이 되어 일일은 이틀 전, 주간은 2주 전을 고름. 스케줄러가 `clock.instant() + EARLY_RUN_GRACE`(1분)를 넘김. 기간 함수의 의미는 그대로
- 테스트: `ReportPeriodTest`(조기 -100ms·정각·지연 경계)

## 22. 일일 리포트와 주간 테마 요약 (#391, 2026-11-09)

P24의 report 몫.

- 일일 리포트는 LLM 없이 문제별 판정·되묻기와 보완 답변·마지막 답변·생각 요소·돌아보기·검증된 인용을 조립. 무료·full 파일이 같은 내용. 비율·서술·저녁 질문·학부모 표시 설정은 적용하지 않음. 기록이 없으면 `COMPLETED`/`NO_RECORD`
- 기존 P08 조회는 제출일 기준이라 전날 제출하고 오늘 마무리한 시도가 빠짐 → learning 기록 조회에 daily-attempts 추가(기존 주간 계산 불변). 기록 응답에 `attempt.context` 추가
- 공개 인용은 learning evidence로 재조회해 학생·시도·답변 버전·부분 문자열 일치 확인. 실패를 정상 인용이나 `NO_RECORD`로 처리하지 않음
- `themeSummary`는 별도 learning API에서 읽음. 비교는 learning이 `COMPARABLE`로 준 요소만 표시
- DB: Alembic `20261109_06`(준비)·`20261109_07`(NOT NULL·CHECK·UK 확정, `report_item.PROBLEM`). 재생성 revision·최신 판 선택은 학생·기간 종류·시작일별. 일일 데이터가 있으면 downgrade 거부
- `report.generate.v1`의 `periodType` 생략은 WEEKLY. 복구 요청에도 `periodType` 전달
- **배포 순서**: DB 백업 → report worker 소비 중단·구버전 쓰기 차단 → 마이그레이션 → 새 learning·report-api·report-worker. 구버전 writer와 최종 스키마를 섞는 롤링 배포는 불가. learning producer(#385·#391)를 report worker보다 먼저
- `REPORT_THEME_SUMMARY_ENABLED=true`가 기본. false면 새 주간 생성에서 테마 조회만 생략
- 구현 경계: FN-RPT-14·15의 report 생성·저장·조회·다운로드와 FN-RPT-17 테마 소비가 이 절, 스케줄·알림·공개 프록시는 #390(20절), 자정 생성 시각은 #400(21절). #385 테마 요약과 #207 다시 풀기 비교를 연결했고 기존 주간 집계는 원본 기록에서 독립 계산한다

## 23. 판정 정정 영향 조회와 요소 지표 제외 (#244, 2026-11-09)

- 내부 API `GET /internal/reports/correction-impact?studentId&attemptId`: 그 시도로 만든 완료 판 목록. core가 정정 성공 후 호출(api-spec 4.4·5.7)
- 주간은 `THINKING_TYPE.missions[].attemptId`, 일일은 `PROBLEM.attemptId`로 찾음. 보호자 공유가 꺼진 상태에서 만든(#1060 전, 34절) 판은 근거 연결을 저장하지 않아 `report_item_evidence`로는 찾을 수 없음
- `judgment.corrected`가 true인 판정은 요소 지표와 일일 요소 표시에서 제외(제외 경로는 `HELD`와 같음)
- 이미 만들어진 판은 바꾸지 않음. 표시·기록은 [core 21절](core-gateway.md#21-신고문의공지도움말-46) 「정정 영향 판정과 표시」

## 24. 일일·주간 리포트 실서버 생성 확인 (#424, 2026-11-10)

local kind에서 core → RabbitMQ → report-worker → core 알림까지 확인. 일일·주간 작업 생성, KEDA의 worker 0→1 기동, `COMPLETED`, 완료 알림까지 정상. 실제 00:00 정각 실행은 코드 테스트로만 검증.

- **운영 주의**: 약관·처리방침을 개정하면 기존 학부모가 재동의 전까지 필수 동의 판정에서 빠져 리포트 생성·알림이 멈춤(설계대로). 시연 계정은 개정 뒤 다시 로그인해 동의
- **kind 주의**: platform-data 차트를 새 큐 정의 전에 적용했으면 core가 큐 선언 오류를 반복 → platform-data를 다시 적용

## 25. 주간 대표 답변 설명 연동 (#479, 2026-11-10)

> 2026-11-24 #993부터 M2 점수는 선택이다(있을 때만 `scores`를 보내고, 요청에 `topic`·`question`·`essay`·`criteria`를 더함). 2026-11-26 #1060으로 "원문 공개" 조건이 빠졌다(34절). 저장 학년 7~9는 6으로 맞춘다(#830). 아래는 당시 기록이다.

에픽 #473(설명 sLLM)의 report 몫. 계약은 api-spec 3.4·4.2.3.

- 주간·프리미엄·원문 공개 대상만 설명 단계 실행. 기존 수치 집계·요약 뒤의 선택 단계라 점수 조회나 설명 실패가 리포트 생성을 실패시키지 않음. 일일·무료는 `explanations=null`
- 후보: SYSTEM 범위 기록 목록에 `includeModelScores=true`. `modelScores.m2`가 있는 기간 내 답변을 최신순으로, 생각 유형 중복 없이 최대 3개
- 학년은 core 학생 프로필의 `grade`. 서술 초5~6·논술 초4~6만 호출. 학년이 없으면 임의로 정하지 않고 설명만 미포함 (report 코드는 논술 초4도 받지만 2026-11-17부터 scoring 논술 승인 범위가 초5·6이고 learning이 논술을 초5부터 주어 실제로는 초5~6, scoring 7.8)
- `POST /internal/report-explanations` 요청은 `{grade,inputType,text,scores}`. 닉네임·식별자를 글에서 가리고 식별 필드는 넣지 않음
- 받은 설명의 숫자·점수·등급·금지 표현과 인용을 다시 검사. 인용은 같은 답변·버전 원문과 요청 글 양쪽의 부분 문자열이어야 함. `quote=null`은 정상(인용 영역만 생략)
- 상태: 하나 이상 검증되면 `INCLUDED`, 대상은 있지만 미활성·실패·검사 탈락이면 `NOT_INCLUDED`, 대상 없음·원문 비공개면 `NO_TARGET`. `weekly_report.verification.explanationState`에 저장, 본문은 `report_item.EXPLANATION`(Alembic `20261110_08`, 항목 CHECK만 확장). 기존 `narrative.modelExplanation`은 계속 null
- 상세·HTML·PDF·Markdown에 같은 상태와 검증된 설명 표시. 무료 다운로드 변형에는 넣지 않음. core도 현재 이용권으로 다시 가림(공개 상태 검사는 #1060·#1061로 없어짐)
- 대기 상한: 서술 `REPORT_NARRATIVE_TIMEOUT_SECONDS=80`, 설명 호출당 `REPORT_EXPLANATION_TIMEOUT_SECONDS=80`, 설명 단계 전체 `REPORT_EXPLANATION_BUDGET_SECONDS=300`(#747, ai가 SageMaker 실시간 호출 1회·마감 75초). 최대 3건 순차, 재시도 없음. 상한 초과 시 이미 검증한 항목은 보존. 근거와 창 밖 동작은 [AI 보고서 24절](ai.md#24-리포트-gemma-sagemaker-호출-전환-747-2026-11-18)
- 배포 순서: core 사용량(#490) → ai API(#491), learning 점수 공급(#489)과 함께. 공급자가 구버전이면 설명 미포함으로 기존 리포트 유지

### 25.1 상담 대화에 설명 전달 (#983·#1012, 2026-11-24)

- core가 분석 대화 요청(`/internal/analysis/stream`)에 주간 리포트 설명 `explanations[{missionTitle, text}]`(최대 3개)를 넣는다. 고르는 리포트는 조회 기간과 **겹치는** 가장 최근 `COMPLETED` 주간 리포트다. 처음 구현(#993)은 주 전체가 조회 기간 안에 들어가야 해서, 기본 기간(오늘 포함 최근 7일)에서는 월~일 한 주가 통째로 들어가는 날이 거의 없어 설명이 대부분 빠졌다
- 조건은 리포트 상세와 같다: 원문 공개, 서술 이용권, `explanations.state = INCLUDED`. 일일 리포트 고정 대화(#392)에는 보내지 않고, report 조회가 실패하면 빈 목록으로 대화는 계속한다
- ai는 설명 글과 미션 제목 속 숫자를 숫자 대조(FN-AGT-06) 허용 목록에 더한다(`verification.explanation_numbers`). 다른 대조 기준은 그대로다
- 시험(로컬): core `ReportExplanationsForAnalysisTest` 7개(겹침 기간 선택, 겹치는 리포트 없음, 원문 비공개·무료, `NOT_INCLUDED`, report 실패, 일일 고정 대화)를 포함해 conversation·report·guardianship 패키지 249개 통과. ai `tests/analysis_agent`·`test_versions.py` 133개 통과
- 로컬 Compose 확인(2026-11-24, 가상 학생 2명, 분석 LLM 실제 호출): 이 브랜치로 core·ai 이미지를 빌드해 기본 기간(11-18~11-24) 대화를 열었다. 11-16~11-22 주간 리포트에 설명 3개가 있는 프리미엄 자녀는 "상세 설명에 나온 보완할 점·개선 방안" 질문에 설명 내용으로 답했고 숫자·인용 대조를 통과했다. 무료 자녀는 설명이 전달되지 않아 설명이 없다고 답했다. 화면이 아니라 학부모 화면이 부르는 같은 API(`POST /api/v1/conversations`, `/messages`)로 확인했다

## 26. 학부모 리포트 목록 전체 반환 (#500, 2026-11-11)

- 원인: core가 report `GET /internal/reports`에 `page`·`size`를 넘기지 않아 기본 20건만 반환. 공개 `ReportList`는 `{items}`뿐이라 약 2.5주 뒤부터 과거 리포트가 목록에서 사라짐
- 결정(사용자 승인): 공개 API에 페이지를 추가하지 않고 core가 `page=0`부터 `size=100`으로 짧은 페이지가 나올 때까지 조회해 합침. 자녀 1명당 1년 약 420건이라 응답 크기가 작음
- 각 페이지에 기존 계약 검사를 적용하고 한 페이지라도 위반하면 502 `REPORT_CONTRACT_INVALID`. 50페이지(5000건)를 넘어도 같은 502
- report는 `(period_from desc, period_type)`으로 정렬하며 이 조합이 유일해 offset 페이지 사이 중복·누락 없음
- 계층 정리: `ConversationService`가 `ReportJobRepository`를 직접 쓰던 것을 `ReportQueryService.job(reportId)`로 변경

## 27. 설명 후속: 대기·종료 시간, 검사 오탐, 후보 대체 (#508, 2026-11-11)

- **복구 후보 기준 60분 → 4시간**(`app.report.recovery.stale-after` 기본 `PT4H`): 월 00:00에 주간·일일 작업이 함께 생기고 report-worker 1대·prefetch 1로 차례로 처리되어, 60분 기준에서는 설명이 켜진 뒤 약 9건 이후 대기 작업이 `REPORT_NOT_CREATED`로 실패할 수 있었음. 기준 > 주간 설명 대상 수 × (설명 단계 + 기본 생성 시간) + 일일 처리 시간. 설명 단계 300초(#747)로 데모 30명 기준 약 165분. 학생 수나 설명 시간이 바뀌면 다시 계산. 진짜 유실 작업의 발견은 최대 4시간으로 늦어짐
- SageMaker 가동 창은 일 23:30~월 02:00(KST). 창 밖에서는 설명만이 아니라 서술 호출도 실패해 주간 리포트가 `FAILED`로 끝남([AI 보고서 24.5](ai.md#245-창-밖-요청-남은-결정))
- 설명 지표는 `explanationState` 비율로 정함([아키텍처 4.7](../design/architecture.md#47-운영-경보-구성-경계-187)). 규칙·임계값은 실측 뒤
- 종료 유예: report-worker `terminationGracePeriodSeconds` 480초(설명 단계 300초 + 기본 생성·렌더·업로드 여유). prod에 설명·테마 요약 환경 변수 명시
- 수량 검사 오탐: `KOREAN_COUNT` 앞에 한글 음절이 오면 수 관형사로 보지 않음("정확한 문장" 통과, "한 문장"·"두번" 거부). 요약 검증의 같은 오탐도 해소
- 후보 선정: 생각 유형마다 최신 답변부터 시도. ai 호출 전 제외(정정·빈 답변·학년·입력 유형·점수 형식·원문 대조 실패)는 같은 유형의 다음 답변으로. ai를 한 번 부른 유형은 결과와 관계없이 다시 부르지 않음(유형당 1회, 최대 3유형)
- web 설명 본문 `white-space: pre-line`
- 4시간은 계산값(실제 월요일 배치 시간 미측정)

## 28. 주간 테마 요약 당일 풀이·엔딩 표시 (#486, 2026-11-11)

주간 테마 개정(#483)의 report 몫(FN-RPT-17). 계약은 api-spec 4.1 내부 API 표(`weekly-theme/summary`)·5.18 #391 소비 계약.

- 결정(사용자 승인): 요약의 `days[].completed`(그 요일 KST 안에 학습 완료 = 주간 테마 조회의 `completedOnDay`)는 이름·뜻 그대로, `days[].completedInWeek`(그 주 테마 시도 안에 학습 완료, 프리미엄 일요일 포함)를 추가. 요약에는 `completedOnDay`를 두지 않음(#507). 기존 칸 뜻이 그대로라 저장된 리포트 해석 불변
- 범위: report만 먼저. learning 값 계산은 #484(칸 이름은 #484에 제안). LLM 서술은 테마 요약을 쓰지 않아 프롬프트 불변, core는 `themeSummary`를 그대로 전달, 웹 표시는 #487
- **API 변경**: `ThemeSummary`·`ThemeDay`에 선택 칸 `days[].completedInWeek: boolean|null`, `finished: boolean|null`(주간 완주), `ending: NOT_ENDED|ENDED|null`. learning이 주지 않으면 `null`로 저장·응답. 최상위 `completed`는 개근. 경로·오류 코드 불변
- 소비 검증(`ThemeSummaryBuilder`, 위반 시 작업 실패): 당일 풀이인데 `completedInWeek=false`, `finished=true`인데 다섯 요일이 아니거나 안 푼 요일 있음, `NO_RECORD`에 `finished=true`·`ending=ENDED`
- 표시(Markdown·PDF 공통, `renderer.py` `theme_day_label`·`theme_status_lines`): 요일 "그날 풀었어요/나중에 풀었어요/못 풀었어요", 새 칸이 있으면 "개근"·"주간 완주"·"엔딩" 줄. 새 칸이 없거나 키가 없는 옛 저장본은 지금처럼 "완주"·요일별 "완료/미완료"
- 기간: 일일은 완료 시각 기준(22절)이라 몰아 푼 날 그날 마무리한 테마 문제가 모두 잡힘. 주간 생성 시각(월 00:00) 불변, learning 요약은 `theme_week_start`로 모아 일요일 풀이도 포함. 한계: 일요일 시작·월 00:00 뒤 마무리한 시도는 재생성 때만 반영
- 검증: report pytest 전체 통과(새 10개: 매일·몰아 푼 학생·엔딩 못 본 학생 표시, 이전 입력·옛 저장본 동일 표시, 검증 오류 5종, 일일 몰아 푼 문제), Ruff·OpenAPI 일치 통과. learning `AttemptComparisonIntegrationTest`의 실제 요약을 `validate_theme_summary_contracts.py`로 learning·report OpenAPI와 대조해 PASS
- 새 칸은 learning #484가 채운다([learning 34절](learning.md))

## 29. 일일 리포트 답변별 생각·작성 시간 (설계 #800, 구현 #803, 2026-11-19)

- [learning.md 42절](learning.md#42-답변-생각작성-시간과-붙여넣기-막기-설계-800-2026-11-19): learning `answers[].thinkingSeconds`·`writingSeconds`로 일일 `problems[].answerTimes` 생성, "처음 답/되묻기 뒤 답/두 번째 되묻기 뒤 답: 생각 N분 · 작성 N분"(60초 미만 "1분 미만", 시간 없는 답 생략, 원문 비공개여도 표시), HTML·Markdown·PDF·웹 화면 같은 문구는 #803. 주간 리포트·지표는 범위 밖
- report 구현(#803, [learning.md 42.3](learning.md#423-report-일일-리포트-표시-803-2026-11-19)): `AnswerInput` 선택 칸(없으면 None, 하나만 있거나 0~86400 밖이면 입력 오류) → `AnswerRecord` → `DailyReportBuilder`가 `answerTimes` 저장(공유 여부 무관). 문구는 `renderer.answer_time_line`을 HTML·PDF·Markdown이 함께 씀. 이전 저장본은 `presentation.assemble`에서 `[]`. learning #801 병합 계약과 일치, kind 확인은 learning.md 42.4. core 원문 비공개 경로(`ReportDocument.withoutProblemOriginals`)는 `answerTimes`를 남기도록 고쳤고 웹 `ParentReports.tsx`도 같은 문구로 표시 (원문 비공개 경로는 #1060·#1061로 없어졌고 이 함수는 `dailyDetailEnabled` 분기에만 남음)


## 30. 안 푼 날 일일 리포트 알림 문구 구분 (#846, 2026-11-20)

2026-11-20 결정: 기록 없는 날도 "기록 없음" 일일 리포트와 알림을 만드는 구성은 유지하고, 알림 문구만 구분한다. 알림 유형(`DAILY_REPORT_COMPLETED`)·수신 설정·링크·DB는 바꾸지 않는다.

- 계약: `report.completed` v1 data에 선택 `noRecord`(boolean, 생략 = false), 복구 응답 `POST /internal/report-jobs/{jobId}/reconcile`에도 같은 선택 칸([report-messages #846](../../contracts/events/report-messages.md#846-기록-없음-표시norecord), [api-spec 5.9](../design/api-spec.md#59-리포트-작업-복구-132)). 새 메시지 종류·버전·알림 유형 없음
- report: `ReportV1Codec.encode`가 저장 상태 `NO_RECORD`인 완료 이벤트에만 `noRecord: true`를 넣는다. 복구는 COMPLETED + `NO_RECORD`일 때만 `noRecord: true`, 나머지는 칸 생략(`response_model_exclude_unset`). OpenAPI `ReconcileResponse`에 선택 `noRecord` 추가
- core: `ReportLifecycleConsumer`·`ReportClient.reconcile`이 선택 boolean `noRecord`를 받는다(완료가 아닌 이벤트·boolean이 아닌 값은 계약 위반). `ReportJobFinished(noRecord, periodFrom)` → `NotificationService.report(noRecordDay)`. 일일 완료 + 기록 없음이면 제목 "어제는 학습 기록이 없어요. 일일 리포트를 확인해 주세요."
- 문구 조정: 대상일이 알림 생성일(KST)의 전날이 아니면(늦은 재생성·관리자 재처리·4시간 뒤 복구) "어제는"이 틀리므로 "{M}월 {d}일은 학습 기록이 없어요. …"로 쓴다
- 바뀌지 않는 것: 푼 날 일일("일일 리포트가 완성되었습니다.")·주간·실패 문구, 주간 리포트가 `noRecord`여도 주간 문구
- 호환: 필드가 없는 이전 report-worker 이벤트·이전 report-api 복구 응답은 false로 읽어 기존 문구. 반대로 core와 report 소비자가 필드 목록을 정확히 검사하므로 **core를 먼저 배포**한다. 이전 core는 기록 없는 날의 완료 이벤트만 거부한다(재시도 뒤 DLQ)

kind 확인(2026-11-20 11:42~11:46 KST, 공유 `kind-sagomungchi-local`): 이 브랜치 core·report 이미지를 `:issue846` 태그로 적재해 `core-service`·`report-api`·`report-worker`에 걸고(worker 0 → 1대), core DB에 11/19 일일 `ADMIN_RETRY` 작업 2건과 `report.generate` Outbox 행을 넣어 실제 relay → report-worker → `report.completed` → core 소비 → 알림 경로를 탔다. 관리자 API 대신 DB로 작업을 만든 것은 kind 관리자 자격 정보를 쓰지 않기 위해서다. 확인 뒤 세 배포를 원래 `:local` 이미지·worker 0대로 되돌렸다(core rev 67, report-api rev 12, report-worker rev 18).

| 작업 | report 상태 | report Outbox `report.completed` data | 복구 응답(report-api 직접) | core 알림 |
|---|---|---|---|---|
| `84600000-…-0001`(그날 기록 없는 자녀) | `NO_RECORD`, 2판 | `noRecord: true` 포함 | 8칸 + `noRecord: true` | `DAILY_REPORT_COMPLETED` "어제는 학습 기록이 없어요. 일일 리포트를 확인해 주세요.", 링크 리포트 상세 |
| `84600000-…-0002`(그날 기록 있는 자녀) | `OK`, 3판 | 칸 없음(기존 3칸) | 기존 7칸 | `DAILY_REPORT_COMPLETED` "일일 리포트가 완성되었습니다." |

같은 시간 core 로그에 lifecycle 계약 오류 없음. 남긴 시험 데이터: core `report_job` 2건(id `84600000-0000-4000-8000-00000000000{1,2}`)·Outbox 2건·알림 2건, report 일일 새 판 2개

테스트: report `test_report_codec.py`(상태별 `noRecord` 유무·스키마, 실제 codec 파이프라인의 Outbox 완료 이벤트), `test_report_reconciliation.py`(상태별 HTTP 복구 응답, 실패 복구). core `DailyReportScheduleTest`(어제·지난 날짜·푼 날·필드 생략·주간 문구), `ReportMessagingTest`(실제 브로커 기록 없음 완료 → 알림, 잘못된 `noRecord` → DLQ, 계약 산출물 `report-completed-no-record.json`), `ReportRecoveryTest`(복구 기록 없음 문구, 잘못된 값 거부, 필드 생략 기존 문구). `scripts/validate_report_contracts.py`가 기록 없음 완료 산출물을 스키마로 검사하고 일반 완료에는 칸이 없음을 확인

## 31. 일일 리포트 예정 요일 (#845, 2026-11-20)

- 선택 칸 `scheduledDay`(`MON`~`FRI`/null)를 learning 일일 기록 → report PROBLEM 저장·조회 → core → web으로 전달한다. 테마 시도만 값이 있고 EXTRA는 null이다.
- learning은 페이지에 포함된 시도를 한 번에 조회하여 `attempt.theme_id`·`theme_week_start`·`mission_id`와 테마 게시본(없으면 현재본)의 요일을 연결한다. 이전 주 테마 재사용도 지원하며 미래 주 테마의 잘못된 연결은 제외한다. 현재 학생 학년이나 완료일로 예정 요일을 추정하지 않는다. DB 테이블·컬럼 변경은 없다.
- 리포트 집계 날짜는 계속 KST 완료일이다. 다른 요일에 완료한 문제는 상세·PDF·Markdown에 `화요일 문제 · 목요일에 풀었어요`처럼 표시한다. 당일 풀이·추가 문제·예정 요일 없는 이전 저장본은 기존 표시를 유지한다. 이전 저장본은 재생성 없이 null로 읽는다.
- 기준 버전: 시도에 고정된 테마 버전(`attempt.theme_version_id`, V27)의 요일을 쓰고, 값이 없는 시도만 게시본(없으면 현재본)을 쓴다. 재게시로 요일이 바뀌거나 빠져도 시작 당시 요일을 유지한다(#906).
- 원문 비공개에서도 예정 요일은 유지한다. 판정·점수·권한·주간 리포트의 기존 동작은 변경하지 않는다. (원문 비공개는 #1060으로 없어짐)
- 검증: 최신 develop `cc831e8a` 반영 뒤 core 리포트 테스트 106개·bootJar, report 관련 테스트 183개, 계약 검사 9개 통과. 재사용 테마를 포함한 learning 기록 테스트 59개·bootJar, web 단위 400개·타입/린트/빌드, 관련 PC·태블릿·모바일 브라우저 테스트 61개 통과. 테스트용 DB와 합성 입력을 사용했으며 운영 배포 검증과 구분한다.

## 32. 추억 그림책 같이 읽기 보강 (#1024, 2026-11-25)

> 쪽 표시(이름 줄·강조 모양)는 2026-11-25 #1047(33절)과 #1131(35절)에서 바뀌었다. 가장 많이 자란 날 고르는 규칙은 그대로다. 아래는 당시 기록이다.

그림책을 학부모가 아이와 **같이 읽는** 책으로 다듬었다. 새 LLM 호출·새 그림·새 쪽은 없고, 아이 답 글과 순서는 그대로 둔다. 기준은 11/24 시안("그림책 보강안"·"약점 보완안")이고, 시안과 이슈가 다르면 이슈를 따랐다(수빈 11/25). 구성 표는 [추억 그림책](../proposals/memory-book.md) 11.2.

### 바뀐 쪽 구성

- **표지**: 부제 "{별명}의 추억 그림책" → "{별명}의 생각이 자란 한 주"(한 줄 더 넣지 않고 그 자리를 바꿈, 시안도 제목 바로 아래 한 줄). 오른쪽 칸 맨 아래에 "이렇게 같이 읽어요" 안내 3줄(시안 문구 그대로, `{별명}`은 표지 이름 칸과 같은 값): ① {별명}에게 소리 내어 읽어 달라고 해 주세요. ② 답을 고치지 말고 "왜 그렇게 생각했어?"만 물어봐 주세요. ③ 마지막 쪽 질문에 가족이 함께 답해 보세요. 표지는 여전히 한 쪽이다.
- **요일 쪽**: 등장인물 대사·"오늘의 문제"는 그대로, 그 아래 아이 답을 테두리 상자 하나로 묶었다. 첫 답 "처음 생각", 다음 답부터 "다시 생각", 그 답 앞에 되묻기가 있으면 사이에 뭉치 말풍선 "뭉치가 물었어요"(되묻기 질문). 답이 셋 이상이면 순서대로 반복하고, 되묻기 없이 다시 낸 답도 "다시 생각"이다. 되묻기가 없는 날은 "처음 생각"만. 돌아보기 줄은 묶음 칸 아래. 문제가 바뀐 날(시도 없음)은 D3 안내 문장 그대로이고 묶음 칸이 없다.
- **가장 많이 자란 날**: 새 쪽 없이 그 요일 쪽 묶음 칸 위에 "★ 이번 주 가장 많이 자란 생각"을 달고 그 쪽 그림·묶음 칸 테두리를 금색으로 굵게 한다. 표지 목차의 그 요일 줄 제목 앞에 ★. 쪽 수·번호는 그대로(엔딩 본 회차 8쪽, 엔딩 전 7쪽).
- **마지막 쪽**: 제목 "오늘 저녁 질문" → "이번 주 저녁 질문"(목차 제목도, 목차 라벨 "함께"는 그대로). 질문 문장은 D9 고정 문장 그대로. 아래에 가족 답을 손으로 쓰는 칸 3줄(이름 빈칸 + 답 줄)과 "함께 이야기한 날 ____년 __월 __일".

### 강조 날 규칙과 근거

- learning 회차 조립 응답에 답변별 판정 결과 `result`를 더했다([learning 47](learning.md#47-그림책-회차-조립-답변-판정-결과-칸-1024-2026-11-25)). report는 고르는 데만 쓰고 템플릿에 넘기지 않는다(`memory_book.py` `most_grown_day`, 순수 함수).
- 판정 순위: 다시 생각(`RETHINK`) 0 < 부분(`PARTIAL`) 1 < 맞음(`CORRECT`) 2. 판정 결과는 아이가 답을 다시 생각하며 나아간 정도를 가장 직접 보여 주는 기존 값이라, 새 점수를 만들지 않고 이 순서만 쓴다.
- 보류(`HELD`)·판정 없음(null)은 순위가 없고, 그 날 처음 답과 마지막 답이 **둘 다** 순위가 있을 때만 후보다. 보류는 "판단할 근거가 모자람"이지 낮은 결과가 아니라서, 보류에서 맞음으로 바뀐 것을 "자랐다"로 세면 판정 실패를 성장으로 잘못 보여 줄 수 있다.
- 오름 = 마지막 − 처음. 오름이 0보다 큰 날 중 가장 큰 날 하나만, 같으면 앞 요일(월 → 금). 한 곳만 강조해야 같이 읽을 때 이야기할 날이 분명하고, 동점에서 앞 요일을 고르면 같은 기록에 늘 같은 결과가 나온다. 오른 날이 없으면 강조하지 않는다(억지로 고르지 않음). 답이 하나뿐인 날·문제가 바뀐 날은 비교할 답이 없어 후보가 아니다. 내려간 날(맞음 → 부분)도 제외된다.
- 판정 결과 글자·순위·점수는 책에 싣지 않는다. 아이가 같이 읽는 책에 "맞음/부분"이 보이면 점수 매기기처럼 읽히기 때문이다(시험으로 확인).

### 정한 것 (설계에 없어 이번에 정함, 수빈 11/25)

- 표지 부제는 바꿈(추가 아님), 안내 3줄은 시안 문구 그대로.
- 묶음 칸의 아이 말풍선 이름 줄은 별명 대신 "처음 생각"/"다시 생각"(별명 첫 글자는 동그라미에 그대로).
- 강조 표시: 묶음 칸 위 "★ 이번 주 가장 많이 자란 생각", 그 쪽 그림·묶음 칸 금색 굵은 테두리, 목차 제목 앞 ★. 쪽 전체 테두리 대신 이 방식으로 둔 것은 쪽 크기(그림 170mm)를 바꾸지 않기 위해서다.
- 마지막 쪽 손글씨 칸은 시안의 "엄마·아빠의 답 / {별명}의 답" 2줄 대신 이슈대로 이름 빈칸 3줄.
- 시안에 있었지만 이번에 하지 않은 것: 가장 자란 날을 맨 앞 새 쪽으로 빼기(→ 그 요일 쪽 강조로 바꿈), 답이 짧은 날 그림 키우기, 생각 시간("4분 동안"), "같이 읽음"을 누르면 PDF 날짜 채우기.

### 쪽 넘침(E3)에 미친 영향

- 묶음 칸 테두리·여백 때문에 한 쪽에 들어가는 답이 조금 줄었다. 같은 합성 문장으로 바꾸기 전·후 템플릿을 대조했다: 답 1개는 400자까지 한 쪽(전과 같음), 되묻기가 있는 날은 합 250자까지 한 쪽이고 300자에서 넘친다(전: 300자까지, 350자에서 넘침). 강조 표시 유무와는 관계없었다. 글자는 줄이지 않았다(묶음 칸 안 간격만 줄임). E3는 결정 문서대로 #974의 실제 답 길이 분포를 본 뒤 정한다.

### 이슈 밖으로 같이 고친 것

- 주간 리포트 PDF·HTML·Markdown의 옛 이름: "설명 대상 답변이 없어 **AI 관찰 설명**이 포함되지 않았습니다." → "설명 대상 답변이 없어 **대표 답변 설명**이 포함되지 않았습니다."(`renderer.py` Markdown, `templates/weekly.html`). 제목 "대표 답변 설명 · AI 관찰"과 지표 출처 꼬리표 `AI_OBSERVATION: "AI 관찰"`은 그대로다(11/24 #998: 꼬리표는 그대로, 칸 이름만 "대표 답변 설명"). 이 문장을 찾는 시험(`test_explanations.py`)은 앞부분 "설명 대상 답변이 없어"만 보므로 고치지 않았다.

### 검증

- 시험: `tests/test_memory_book_rendering.py`(강조 규칙: 오른 날 없음·동점 앞 요일·더 많이 오른 날·보류/판정 없음 제외·문제가 바뀐 날·답 1개·내려간 날·처음/마지막만 봄·버전 순서, 묶음 순서·되묻기 없는 날·되묻기 없이 다시 낸 답·문제가 바뀐 날, 강조 1곳·목차 ★·강조 없음, 판정 글자 없음, 표지 부제·안내 3줄, 마지막 쪽 제목·손글씨 칸 3줄·날짜 칸, 쪽 수 8·7·표지 한 쪽), `tests/test_memory_book_generation.py`(learning `result` 4개 값·null·칸 없음 통과, 모르는 값 계약 오류, 생성 PDF 표지 부제).
- PDF 눈으로 확인(지어낸 회차 4개, `scripts/memory_book_sample.py --book`): 되묻기 있는 날(되묻기 두 번·강조 포함) 8쪽, 되묻기 없는 날만 8쪽(강조 없음), 문제가 바뀐 날 8쪽, 엔딩 전 회차 7쪽. 목차 번호와 실제 쪽이 맞고 표지가 한 쪽, 강조는 한 곳.

## 33. 추억 그림책 PDF 디자인 개편 (#1047, 2026-11-25)

> 요일 쪽 짜임(질문 카드 위치·넓은 쪽)은 2026-11-30 #1131에서 다시 바뀌었다(35절). 아래는 당시 기록이다.

그림책 쪽 짜임과 색·글꼴을 앱 초록 계열 시안("장점 모은 안", 11/25 수빈 승인)대로 바꿨다. 데이터·API·쪽 수·목차 번호 규칙(`memory_book_view`의 toc)은 그대로이고, 아이 답 글·순서도 그대로다. 새 LLM 호출·새 그림 파일은 없고 장식(해·별·구름)은 템플릿 안 인라인 SVG다. 구성 표는 [추억 그림책](../proposals/memory-book.md) 11.2.

### 바뀐 쪽 구성

- **공통**: 표지 뒤 쪽은 모두 왼쪽 칸 + 오른쪽 초록 칸(#dcefdc). 종이 #fffdf7(`@page` 바탕), 글 #2b2219, `word-break: keep-all; overflow-wrap: break-word`. 색은 이슈 목록 값(표시·번호 #277044, 강조 글자 #1d5734, 제목 #0f3b36, 보조 글자 #46594d, 뭉치 구름 #e1eef9·#1f4d6b·번호 #2f6283, 노란 장식 #ffd25e·테두리 #e0912f). 그림은 모두 원래 비율 그대로(`object-fit: cover` 없음, 잘림 없음).
- **요일 쪽**: 왼쪽은 요일 칩·생각 유형·제목(고운돋움) → 장면 그림(흰 테두리, -1.5° 기울임) → 등장인물 대사 구름(“대사” — 화자) → "뭉치가 낸 오늘의 질문" 카드(전: "오늘의 문제" Q. 말풍선). 오른쪽 칸은 (가장 많이 자란 날이면 흰 알약 "이번 주 가장 많이 자란 생각") → 번호 붙은 단계 카드 → 돌아보기. 채팅형 말풍선·아바타는 없앴다.
- **단계 카드 연결 문구**(`memory_book.py` `_attempt`가 정해 넘김): 첫 답 "처음엔 이렇게 생각했어요", 첫 번째 되묻기 "그때 뭉치가 물었어요", 첫 번째 다시 낸 답 "그래서 다시 생각했어요", 두 번째부터 되묻기 "뭉치가 한 번 더 물었어요", 두 번째부터 다시 낸 답 "그래서 또 생각했어요". 되묻기 없이 다시 낸 답도 다시 낸 답 차례로 센다. 번호는 카드 순서대로 1부터. 별명은 넣지 않고 아이 답에는 따옴표를 붙이지 않는다(따옴표는 등장인물 대사에만).
- **넓은 쪽**: 단계 카드가 1개인 날(되묻기·다시 낸 답 없음)은 왼쪽을 쪽 폭의 약 54% → 63%로 넓히고 그림을 크게. 뷰 값 `wide`로 템플릿은 클래스만 바꾼다.
- **가장 많이 자란 날**: 고르는 규칙(32절)은 그대로. 표시는 오른쪽 칸 맨 위 흰 알약(별은 SVG)으로 바꾸고 그림·묶음 칸 금색 테두리·그림자는 없앴다. 표지 목차 ★는 그대로(색만 초록).
- **이야기의 끝**: 왼쪽 끝 그림 + 이야기 문장(`outro`, 고운돋움), 오른쪽 칸 "뭉치가 말했어요" + 큰 구름 "큰 질문의 답은 「…」였어!"(문장 그대로).
- **이번 주 저녁 질문**: 왼쪽 "함께" 칩·제목·표지 시작 그림(다시 씀)·질문 문장(D9 그대로), 오른쪽 칸 이름·답 줄 3칸(줄 높이 11mm, 줄 사이 8mm)·"함께 이야기한 날 ____년 __월 __일"·"사고뭉치 추억 그림책". 엔딩 전 회차는 "아직 이 이야기의 끝을 보지 못했어요" 한 줄이 이 쪽 위에 들어가고 7쪽 그대로.
- **표지**: 구성·글 그대로(확인 필요 2, 수빈 11/25). 그림은 170mm 고정 + `object-fit: cover` → 원래 비율(최대 높이 165mm, 왼쪽 칸 세로 가운데). 색만 바꿈: 제목 #0f3b36(고운돋움), 부제 #1d5734, 목차 라벨·★ #277044, 구분선·점선 초록 계열, 이야기의 시작 상자 #dcefdc, 안내 상자 점선 #277044.

### 정한 것 (설계에 없어 이번에 정함)

- 생각 유형은 시안에 없지만 정보를 빼지 않으려고 요일 칩 옆 작은 글자로 남겼다.
- 문제가 바뀐 날(시도 없음)도 오른쪽 칸에 안내 문장 하나뿐이라 넓은 쪽으로 했다. 답이 하나도 없는 시도(카드 0개)도 넓은 쪽.
- 이야기의 끝에서 `answer`가 없으면 오른쪽 칸(구름)을 빼고 왼쪽만 쪽 폭 전체로 쓴다(그림 틀 폭 60%, 최대 높이 110mm).
- 오른쪽 초록 칸은 쪽 여백(좌우 14mm) 안에 있어서 시안처럼 쪽 끝까지 붙지 않는다. 여백까지 늘리면(음수 여백) Chromium이 쪽 밖을 잘라 카드 오른쪽이 잘리고 쪽 전체가 줄어서 쓰지 않았다. 그래서 오른쪽 모서리도 3mm 둥글게 했다(시안은 왼쪽만 둥긂).
- 그림은 칸 폭에 맞추고(`width:100%; height:auto`) 최대 높이(보통 80mm, 넓은 쪽 95mm)를 넘으면 `object-fit: contain`으로 통째로 줄인다. 실제 테마 그림(1536×864, 16:9)은 최대 높이에 닿지 않아 틀에 꼭 맞고, 1:1·세로 그림이면 흰 틀 안 좌우에 여백이 생긴다(잘리거나 찌그러지지 않음).
- 두 칸은 각자 한 쪽 높이(182mm) 안에서 가운데 정렬한다. 한쪽 칸이 길어 다음 쪽으로 넘어가도 다른 칸은 첫 쪽에 남는다. 그림·대사·질문 카드·구름·손글씨 칸은 쪽 사이에서 나뉘지 않고, 단계 카드는 길면 쪽 끝에서 잘리지 않고 이어서 다음 쪽으로 흐른다(앞뒤 최소 2줄). 카드를 통째로 다음 쪽으로 넘기면 긴 답 하나인 날 오른쪽 칸이 빈 쪽이 생겨서다.

### 글꼴 (확인 필요 1, 수빈 11/25)

- 본문은 그대로 Noto Sans CJK KR. 둥근 글꼴은 쪽 제목·이야기 문장·뭉치 큰 구름(+ 표지 제목·"함께 이야기한 날")에만: `font-family: "Gowun Dodum", "Noto Sans CJK KR", …`.
- 출처: google/fonts `ofl/gowundodum/GowunDodum-Regular.ttf`(7,229,088바이트, SHA-256 `a6e457933227483a11758fd0947bc74422a106d46f0bf057fdaa5af94a30067d`, 받은 뒤 대조함). 라이선스 SIL OFL 1.1, Reserved Font Name 없음 → 부분 집합 이름 그대로 씀. 같은 폴더 `OFL.txt`를 저작권 줄 포함 원문 그대로 둠.
- 부분 집합: EUC-KR 0xB0A1~0xC8FE를 디코드한 한글(KS X 1001) 2,350자 + ASCII 0x20~0x7E 95자 + 기호 32자(`…·“”‘’「」『』☆★○●~→←↑↓※♡♥◇◆□■△▲▽▼–—`)를 `chars.txt`로 만들고
  `uvx --from fonttools pyftsubset GowunDodum-Regular.ttf --text-file=chars.txt --output-file=GowunDodum-Regular.subset.ttf --layout-features='*' --no-hinting`.
  결과 `backend/report-service/app/rendering/fonts/GowunDodum-Regular.subset.ttf` 1,189,544바이트, SHA-256 `450ad47721b9a039e4685ccbeaf960379e5bcba165088d5caef5ac16e85e1d2b`, 글자 2,476개(목록 글자 모두 포함). fonttools는 pyproject에 넣지 않았다.
- 넣는 방법: `@font-face`에 `data:` URI. `memory_book.py` `title_font_uri()`가 파일을 한 번 읽어 base64로 만들고(캐시) renderer가 그림책 템플릿에만 넘긴다. 이유: renderer가 `page.route("**/*", abort)`로 모든 요청을 막아 파일 URL은 읽히지 않고, 시스템 글꼴 설치(install 스크립트·Dockerfile·CI)보다 손댈 곳이 적으며 Windows·CI·이미지에서 똑같이 나온다. 그림책 HTML은 저장하지 않고 PDF만 S3에 올리므로(`app/memory_book/service.py`) HTML이 1.6MB쯤 커져도 저장 크기와 관계없다. 일일·주간 리포트 템플릿에는 넣지 않았다. Dockerfile `COPY app app`으로 이미지에 들어간다.
- 확인: `data:` 글꼴은 route abort에 막히지 않는다. 만든 PDF 글꼴 목록(pypdf `/BaseFont`)에 `…+GowunDodum-Regular`가 있음을 시험으로 남겼다. 템플릿만 렌더하는 시험(`html_of`)은 글꼴 값 없이 돈다(`font_uri is defined`).

### 한 쪽에 들어가는 답 글자 수 (E3)

같은 측정 스크립트로 #1047 전 템플릿(`c1567838`의 `app/`)과 후 템플릿을 report 이미지(`docker build backend/report-service`, 운영과 같은 Noto Sans CJK KR) 안에서 쟀다. 지어낸 표본(`sample_book`)에 같은 합성 문장("바람이 세게 불어서 등대 문이 열렸고 그 틈으로 들어온 바람 때문에 불이 꺼졌다고 생각해요. " 반복, 띄어쓰기 포함 N자)을 넣고 전체 쪽 수가 8이면 한 쪽, 9 이상이면 넘침으로 셌다. 답 1개 = 화요일(대사 없음, 답 1개), 되묻기 있는 날 = 월요일(대사 1줄, 첫 답 + 되묻기 + 다시 낸 답, 강조 날) 두 답을 N/2자씩. 50자 간격.

| 경우 | #1047 전 | #1047 후 |
|---|---|---|
| 답 1개 | 500자까지 한 쪽, 550자에서 넘침 | 400자까지 한 쪽, 450자에서 넘침 |
| 되묻기 있는 날(두 답 합) | 250자까지 한 쪽, 300자에서 넘침 | 350자까지 한 쪽, 400자에서 넘침 |

- 답 1개인 날은 넓은 쪽이라 오른쪽 칸이 좁아져 줄었고, 되묻기 있는 날은 채팅 말풍선·아바타가 빠져 늘었다. 넘칠 때 처리는 그대로(잘지 않고 다음 쪽으로).
- 이미지에 pypdf가 없어(개발 의존성) 쪽 수는 PDF 안 `/Type /Page` 개수로 셌다. 같은 방식이 pypdf 쪽 수와 같은지 PC에서 PDF 5개로 대조했다.
- 참고: Windows PC(Noto Sans CJK KR이 없어 본문이 맑은 고딕으로 대신 나옴)에서 같은 스크립트로 잰 값은 답 1개 450자 → 350자, 되묻기 합 250자 → 300자. #1024 기록(답 1개 400자, 되묻기 합 250자)도 참고값.

### 검증

- 시험: `tests/test_memory_book_rendering.py`에 새 시험(연결 문구 5경우: 답 1개·되묻기 1번·되묻기 2번 + 되묻기 없이 한 번 더·되묻기 없이 다시 낸 답·그 뒤 되묻기, 번호 1부터 이어짐, 넓은 쪽은 카드 1개인 날·문제가 바뀐 날만, 강조 알약 1곳·카드 위·금색 테두리 없음·"★"는 목차 1곳, 아이 답 따옴표 없음·대사만 따옴표, 그림 `object-fit`은 `contain`뿐(표지·요일·끝·저녁 7곳), 끝 답 없으면 구름 없이 왼쪽만, PDF 글꼴 목록에 고운돋움 부분 집합·`html_of`는 글꼴 없이). 바뀐 마크업에 맞춰 기존 단언 문자열을 바꿨다(뜻 그대로): "오늘의 문제" → "뭉치가 낸 오늘의 질문", `class="growth"` → `class="steps"`, "처음 생각"/"뭉치가 물었어요"/"다시 생각" → 새 연결 문구, 돌아보기 위치 `</div></div><p class="note">` → `</ol><p class="reflection">`, 강조 쪽 `scene-row highlight"` → `day highlight"`. report 전체 `uv run pytest` 603개 통과, `ruff check`·`ruff format --check` 통과.
- PDF 눈으로 확인(지어낸 회차, `scripts/memory_book_sample.py`): 표본 8쪽, 엔딩 전 7쪽, 되묻기 두 번 + 되묻기 없이 다시 낸 날 + 비율이 다른 그림(3:2·1:1·3:4·21:9·16:9) 8쪽, 끝 답 없음 8쪽, 긴 답(월 300+300자, 수 600자) 10쪽. 표지 한 쪽, 목차 번호 = 실제 쪽, 그림 잘림 없음, 글이 칸 밖으로 잘리지 않음.
- 데모 PDF `frontend/web/public/demo/memory-book-sample.pdf`를 report 이미지 안에서 다시 만들었다(지어낸 표본 글 + 저장소 데모 그림 `public/demo/story/intro·outro.jpg`, `missions/analyze·evaluate·create·solve·reflect.jpg`, `scripts/memory_book_sample.py --book`). 1,152,976바이트 → 1,400,229바이트, 8쪽. 글꼴 목록: 고운돋움 부분 집합(`+GowunDodum-Regular`), Noto Sans CJK KR(OpenType CFF라 Chromium이 이름 없는 Type3로 넣음, 이미지 안에서 Noto만 쓴 쪽으로 확인), 쪽 번호 "n / 전체"만 WenQuanYiZenHei(renderer 바닥글 서식에 글꼴 지정이 없어 이미지 기본 글꼴, 일일·주간 리포트와 같고 이번에 바꾸지 않음). 맑은 고딕 없음(전 데모는 Windows에서 만들어 맑은 고딕이었음).

### 한계

- 고운돋움 부분 집합에 없는 드문 한글(KS X 1001 밖)·기호는 본문 글꼴(Noto)로 나와 한 낱말 안에서 글꼴이 섞일 수 있다(제목·이야기 문장·구름에만 해당).
- 오른쪽 초록 칸은 쪽 여백 안에 있어 쪽 끝까지 붙지 않는다(위 "정한 것").
- 넓은 쪽은 오른쪽 칸이 좁아 답 1개가 한 쪽에 들어가는 글자 수가 줄었다(500자 → 400자, 위 표). 넘치면 다음 쪽으로 이어진다. 넓은 쪽 규칙은 실제 답 길이(#974)를 보고 다시 정한다.
- 1:1·세로 그림은 흰 틀 안 좌우 여백이 생긴다(실제 테마 그림은 16:9).
- 한 날 글이 한 쪽을 넘으면 뒤 목차 번호가 밀리는 한계는 그대로다(11.2).

## 34. 학생 원문 공개 분기 제거 (#1060, 2026-11-26)

에픽 #1064 결정: 학부모 원문 제공을 학생 선택(#206, 기본 비공개)에서 자녀 등록 때 법정대리인 동의서(GUARDIAN 1.2) 필수 동의 + 학생 고지로 바꾸고 학생별 공개 설정을 없앤다. 이 절은 report·ai 몫이다. core 필드·API 제거는 #1061, 화면은 #1062, 설계 문서는 #1058.

- 내부 프로필: `CoreClient.lookup`이 `parentSharingEnabled`를 읽지 않는다. core #1061 전(옛 필드가 `false`·`true`·잘못된 값)과 후(필드 없음) 모두 같은 결과다. `StudentDisplayName`·`GenerateReport`에서 `parent_sharing_enabled`를 뺐다
- 주간·일일 리포트: 원문·돌아보기 문장·인용·근거 링크·되묻기 답을 지우던 분기를 없앴다. 생성 조건은 기간 종류·이용권만 본다(AI 서술은 주간 + `narrativeEnabled`)
- AI 관찰 설명(FN-RPT-09): 주간 + 프리미엄(`narrativeEnabled`)만 조건. 원문 비공개로 `NO_TARGET`이 되는 경우가 없어졌다(대상 답변이 없을 때만 `NO_TARGET`). 위 25절의 "원문 공개 대상만"·분석 대화 전달 조건 "원문 공개"는 이 절로 대체(core 쪽 분석 대화 조건은 #1061)
- 추억 그림책: 생성 전 프로필 원문 공개 재확인과 실패 코드 `STUDENT_RECORDS_PRIVATE`를 뺐다. 프로필은 별명 조회에만 쓴다. 영구 실패 코드는 `THEME_FRAME_NOT_FOUND`·`STUDENT_DELETED`·`INVALID_ROUND`·`ASSET_UNAVAILABLE`
- 파일 문구: 값이 빈 칸의 대체 문구 "원문 비공개"를 "답변 없음"으로 바꿨다(돌아보기는 썼으면 빈 칸, 안 썼으면 "미작성")
- 이미 만든 판: 비공개 중 만든 리포트(원문 없음)는 그대로 둔다. 자동 재생성하지 않는다. `correction_impact`가 근거 링크 대신 `attemptId`로 찾는 동작은 그런 옛 판 때문에 유지
- ai 리포트 표시 설정 제안 프롬프트(`analysis_agent/template_prompts.py`): 정책 문장을 "학생 원문 제공은 자녀 등록 때 보호자 필수 동의로 정해지며 표시 설정으로 바꿀 수 없다"로 바꿨다. 공개 설정 변경 요청은 계속 보류한다. 버전 `analysis-template@1`은 올리지 않았다(이미지가 한 버전 본문만 가지므로 올리면 core 레지스트리 활성화가 함께 필요하다. 응답 구조·허용 범위는 그대로)
- 그대로 둔 것: 생각 메모는 리포트·분석에 넣지 않는다. 친구 공개(COMMUNITY)는 관련 없음. `contracts/openapi/report-service.yaml`의 `answerTimes` 설명에 남은 "원문 비공개(#206)여도" 문구와 core 계약의 `STUDENT_RECORDS_PRIVATE`는 #1061·#1058에서 정리 → #1061에서 정리됨
- 시험: `tests/test_student_sharing.py` 삭제. `test_core_profile.py`(필드 없음·`false`·잘못된 값에서도 주간 서술·설명 조건 유지), `test_memory_book_generation.py`(실제 `CoreClient`로 필드 없음·`false`·`true` 모두 READY), `test_daily_report.py`(일일 원문·인용·근거 항상 포함), `test_explanations.py`(비공개 `NO_TARGET` 경우 제거)

## 35. 그림책 요일 쪽 넘침·목차 쪽 번호 (#1131, 2026-11-30)

배포 서버에서 받은 그림책 PDF 한 권이 정해진 8쪽이 아니라 13쪽이었다. 쪽 아래 "n / 13"이 renderer 바닥글 서식과 같아 서버에서 만든 판임을 확인했다. 요일 쪽 짜임을 바꿔 보통 길이의 회차가 다시 8쪽에 들어가게 하고, 한 날이 넘쳐도 목차 번호가 맞게 했다. 데이터·API·learning·core·web은 그대로이고 아이 답 글·순서도 그대로다(줄이기·따옴표 없음). 판정 결과 글자는 여전히 싣지 않는다. 구성 표는 [추억 그림책](../proposals/memory-book.md) 11.2.

### 원인

- 왼쪽 칸에 머리줄 + 그림(넓은 쪽 최대 95mm) + 대사 3개 + "뭉치가 낸 오늘의 질문" 카드가 쌓였다. 미션 문제가 지문을 포함해 150~240자가 되면서 한 쪽을 넘었다. 질문 카드(`.today`)는 `break-inside: avoid`라 통째로 다음 쪽으로 가서, 요일 다섯 쪽 모두 뒤에 카드만 있는 쪽이 생겼다(5쪽 늘어 13쪽).
- 목차는 "요일마다 1쪽"이라고 보고 번호를 계산했다(`memory_book_view` toc). 그래서 쪽이 늘면 번호가 틀렸다. 기존 시험 `test_cover_toc_page_numbers_match_pdf_pages`는 짧은 표본만 써서 이 경우를 잡지 못했다.

### 바뀐 짜임 (시안 "A, 58% 고정", 수빈 승인)

- **왼쪽 칸**: 머리줄 → 그림 → 대사. 질문 카드는 오른쪽으로 옮겼다.
- **오른쪽 초록 칸**: (가장 많이 자란 날 알약) → 질문 카드 → 단계 카드 → 돌아보기. 문제가 바뀐 날은 질문 카드 → 안내 문장. 요일 쪽만 세로 정렬을 `justify-content: safe center`로 해서 넘치는 날에도 위가 잘리지 않는다.
- **질문 카드 모양**: 뭉치 구름과 같게(배경 #e1eef9, 테두리 없음, 칩 #2f6283, 글 16px #1f4d6b). #1131 전에는 흰 카드·초록 테두리·17px였다.
- **칸 폭**: 요일 쪽 왼쪽은 늘 58%. 넓은 쪽(`wide`, 카드 1개인 날·문제가 바뀐 날 63%)은 없앴다. 끝 쪽 `solo`는 그대로다.
- **대사**: 16px → 15px(질문보다 작게). 화자가 "뭉치"인 대사는 파란 구름(#e1eef9, 글 #1f4d6b)으로 해서 "뭉치 = 파랑" 규칙을 책 전체에서 맞췄다.
- **단계 번호**: 카드가 2개 이상일 때만 번호 동그라미를 단다. 1개면 번호 자리 없이 카드만 둔다. 뷰 값 `number`는 그대로 넘기고 템플릿이 `steps|length > 1`로 정한다.
- **생각 유형 글자**: 11.5px → 12.5px.

### 넓은 쪽을 없앤 이유

- 쪽마다 왼쪽 폭이 54%·63%로 바뀌면 책을 넘길 때 틀이 흔들린다.
- 질문 카드가 오른쪽으로 오면서 카드 1개인 날도 오른쪽 칸이 질문으로 채워져, 오른쪽이 비어 보이는 문제(넓은 쪽을 만든 이유)가 없어졌다.

### 목차 쪽 번호를 실제 PDF에서 읽기

- 템플릿: 목차 제목을 각 쪽으로 가는 링크로 바꿨다(`<a class="toc-title" href="#day-MON">`, 끝 쪽 `#ending`, 저녁 질문 `#closing`). 각 section에 같은 `id`를 달았다. 링크는 글자색·밑줄 없이 전과 같은 모양이다. 덤으로 PDF에서 목차를 누르면 그 쪽으로 간다.
- Chromium은 링크 대상의 쪽을 PDF 이름 대상(named destinations)으로 적는다. `renderer.render_memory_book`은 한 번 렌더한 PDF에서 `pypdf.PdfReader(...).named_destinations`를 읽어 실제 쪽(`get_destination_page_number` + 1)을 얻는다. 뷰의 목차 번호와 다르면 실제 번호로 HTML을 다시 렌더해 PDF를 한 번 더 만든다. 같으면 한 번만 만든다. 표지가 한 쪽이라 번호를 바꿔도 쪽이 밀리지 않는다. 다시 만든 뒤에도 다르면 번호만 로그로 남긴다(학생 정보 없음).
- 의존성: pypdf를 dev 그룹에서 런타임 `dependencies`로 옮겼다(uv.lock 갱신). report 이미지는 `uv sync --no-dev`라서 옮기지 않으면 운영에서 import가 실패한다. 설계에 없어 이번에 정한 것이라 PR에서 리뷰를 받는다.

### 한 쪽에 들어가는 답 글자 수 (E3)

33절과 같은 측정 방법·같은 합성 문장으로 #1131 전(`c469cd8f`)·후 템플릿을 report 이미지 안에서 쟀다.

| 경우 | #1131 전 | #1131 후 |
|---|---|---|
| 답 1개 | 400자까지 한 쪽, 450자에서 넘침 | 450자까지 한 쪽, 500자에서 넘침 |
| 되묻기 있는 날(두 답 합) | 350자까지 한 쪽, 400자에서 넘침 | 200자까지 한 쪽, 250자에서 넘침 |

- 전 값은 33절의 #1047 후 값과 같아 측정 방법이 같음을 확인했다. 쪽 수는 pypdf로 셌다(이번에 런타임 의존성이 되어 이미지에 있음).
- 답 1개인 날은 넓은 쪽(왼쪽 63%)을 없애 오른쪽 칸이 넓어져 늘었다. 되묻기 있는 날은 질문 카드가 오른쪽 칸으로 와서 줄었다(측정한 월요일은 가장 많이 자란 날 알약도 오른쪽 칸에 있다). 표본 월요일 질문은 32자라 질문이 길면 더 줄어든다. 넘치면 잘지 않고 다음 쪽으로 이어지고, 목차 번호는 실제 쪽을 따른다.

### 검증

- 시험: `tests/test_memory_book_rendering.py`에 새 시험(질문 카드가 오른쪽 칸 안·알약 뒤·첫 단계 카드 앞, 문제가 바뀐 날 질문 카드 → 안내 문장, 뭉치 대사만 파란 구름, 카드 1개인 날 번호 없음·2개 이상이면 1부터, PDF 이름 대상이 목차 대상 쪽을 가리킴, 받은 PDF 길이 회차(질문 240자·대사 3개·답 190자) 8쪽·렌더 1번, 넘치는 회차 목차 번호 = 실제 쪽·렌더 2번). 넓은 쪽 시험(`test_wide_page_only_for_one_card_day_or_changed_question_day`)은 `test_day_pages_keep_one_width_without_wide_class`로 바꿨다. report 전체 `uv run pytest` 629개 통과, `ruff check`·`ruff format --check` 통과.
- PDF 눈으로 확인(report 이미지 안, 지어낸 회차, 쪽별 PNG): 받은 PDF 길이(긴 질문) 8쪽, 짧은 날·문제가 바뀐 날(표본) 8쪽, 되묻기 2번으로 넘치는 날 10쪽, 엔딩 전 7쪽, 예시 회차 8쪽. 모두 목차 번호 = 실제 쪽(PDF 글과 이름 대상으로 대조), 질문 카드 오른쪽 위, 그림·글 잘림 없음, 쪽마다 칸 폭 같음.
- 글꼴 목록: 고운돋움 부분 집합, Noto Sans CJK KR(이름 없는 Type3), 쪽 번호의 WenQuanYiZenHei(33절과 같음). 맑은 고딕 없음.
- 데모 PDF `frontend/web/public/demo/memory-book-sample.pdf`를 report 이미지 안에서 만든 예시 회차(`scripts/memory_book_sample.py --book`)로 바꿨다. 1,400,229바이트 → 2,154,676바이트, 8쪽.

### 한계

- 아주 긴 날(예: 되묻기 2번 + 답 3개 합 460자 + 질문 240자)은 여전히 다음 쪽으로 넘친다. 정한 규칙(E3, 자르지 않고 흐름)대로이고, 목차 번호는 실제 쪽을 따른다.
- 넘친 날이 있으면 PDF를 두 번 만들어 생성 시간이 그만큼 늘어난다.

## 36. 실패 리포트 주차 유지·판정 한글화 (#1185, 2026-12-03)

재시험 결함 DEF-12·09(#1181) 수정.

- 학부모 리포트 목록은 완료 리포트만이 아니라 전체 상태(생성 대기·생성 중·완료·생성 실패)를 불러온다. 주소의 `reportId`(또는 고른 리포트)가 있으면 그 리포트를 그대로 보이고, 생성 실패 리포트를 골라도 다른 주차로 바뀌지 않는다. 목록 첫 쪽에 없는 리포트는 단건으로 다시 조회하고, 찾지 못하면 "리포트 목록 보기"로 돌아간다
- core 리포트 알림 링크는 실패 리포트도 `reportId`를 포함한다(그 전에는 실패면 `reportId` 없이 목록으로 보냄)
- 일일 리포트 판정 표시를 한글로 통일했다: `CORRECT` 확인, `PARTIAL` 일부 확인, `RETHINK` 다시 생각하기, `HELD` 판정 보류, 값 없음 판정 대기. report-service MD(`renderer.py`의 `JUDGMENT_LABELS`)와 PDF 템플릿(`daily.html`), 웹(`dailyReportSummary.ts`)이 같은 표를 쓴다. 그 전에는 MD에 영문 코드가 그대로 나갔다

## 37. 일일 최종 답변 식별자와 문제 원문 보기 (#1197, 2026-12-03)

- 일일 리포트 생성(`generation/daily.py`)이 문제마다 `finalAnswer`에 해당하는 답변의 `finalAnswerId`·`finalAnswerVersion`을 함께 저장한다. 같은 글을 여러 번 제출해도 그 답변의 생각 요소만 연결하려는 것이다. 두 칸은 선택·nullable이고 이전 저장본은 `null`로 읽으며 최신 답변으로 추정하지 않는다(`query/schemas.py`, [api-spec](../design/api-spec.md))
- 학부모 리포트 상세에서 "아이가 푼 문제"를 펼치면 문제 원문을 보여 준다. 원문은 시도에 고정된 미션 버전의 문제·보기·그림이고, 테마 시도는 시작 당시 게시본의 문제 대화·영상(`themeScene`)이다. 현재 게시본으로 대체하지 않는다. 답변 카드에서는 근거가 된 부분을 강조한다([사용자 흐름도 5.3](../design/user-flow.md#53-분석-대화리포트-학부모))
