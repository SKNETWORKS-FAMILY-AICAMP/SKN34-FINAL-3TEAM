# learning 학습 서비스

계약은 [API 명세](../design/api-spec.md) 2.2·3.1~3.8·4.1과 [learning OpenAPI](../../contracts/openapi/learning-service.yaml), 판정 상태는 [상태 다이어그램](../design/state-diagram.md) 3장.

## 1. 미션 조회 (#22)

- 학생 확인: `X-User-Role: STUDENT`이고 `X-Student-Scope`에 학생 1명일 때만(`UserContext.requireSelfStudent()`, 다른 학생 Controller도 공용). 학년 `grade`(3~6)·시연 여부 `demo`(기본 false)는 core가 붙임
- 학생용 객체는 `MissionView`(정답·예시 답·기준표 필드 없음). 노출 규칙은 `MissionView.isOpenTo(grade, demo)` 한 곳(학년 범위, 논술 초5~6, `demo_only`는 demo일 때만)
- 상세는 목록과 같은 범위. 비공개·범위 밖 409 `MISSION_NOT_AVAILABLE`, 없으면 404
- 수행 상태는 `MissionRepository`가 미션별 가장 최근 시도로 읽음(없으면 `NOT_STARTED`). `AttemptService`를 부르면 순환이라 Repository에서 직접
- 진행 중 시도는 시작 당시 미션 버전을 유지(P07). 목록·상세는 현재 공개 버전
- 2026-11-06 결정([서비스 기획 방향](planning.md#3-서비스-기획-방향-리텐션일일-리포트-2026-11-06-p20p25)): 학생 기본 경로가 주간 테마 당일 문제로 바뀌고 이 목록은 추가 문제(`EXTRA`) 고르기로 쓴다. 테마·요일 검사는 learning `theme`(24절, [API 2.11](../design/api-spec.md), [ERD 4.2.1](../design/erd.md#421-주간-테마-p23-385-v11v12))

### 데모 미션 시드

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| 문항 수 | 초3~6 학년마다 생각 유형별 1문항, 총 20(문항마다 학년 하나) | P03 |
| 공개 범위 | 초3·초5 10문항 `PUBLISHED`, 초4·초6 10문항 `DRAFT`, 모두 `demo_only = false` | 시연 초3·초5 각 5문항(P03) |
| 입력 방식 | 학년마다 고르기·순서·서술·풀이 단계·논술(논술은 초5·6, 분류는 시드에 없음) | P03, #22 시드 조건 |
| 고르기·순서 | 까닭을 쓰라고 하지 않고 오답에 되묻기로 받음. 기준표 요소는 "고르는 생각" 하나, 예시 답은 정답 해설 | 제출 형식이 `choiceIds`뿐, 정답이면 바로 마무리(P04) |
| 기준표 설명 | 요소 설명에 미션 주제를 넣음 | ai 판정 요청에 미션 질문이 없어 일반적인 설명이면 무관한 답도 충족될 수 있음 |
| 풀이 단계 | 입력 틀 ① 무엇을 구하나요? ② 어떻게 구할까요? ③ 계산 ④ 확인해 보기 / 최종 답. 요소는 방법과 무관한 생각 단계 + `FINAL_ANSWER` | 풀이 방법이 여러 가지 |
| 정답 키 | 고르기·순서 `{"choiceIds":[...]}`(순서는 정답 순), 풀이 `{"finalAnswer":"30"}`(수만, 단위는 `answer_unit`) | 학생 제출 필드와 같은 이름 |
| 질문 은행 | 되묻기 유형마다 2개, 정답·미션 내용 없음 | P16 |
| 기타 | `judge_verified = false`(사람 검증 전), `basic_skills` 비움, 고정 시드용 `created_by`. AI Hub 문항·답안 미사용 | 기초 능력 값 목록이 문서에 없음 |
| 적재 | `backend/learning-service/db/seed/`의 SQL을 직접 적용(Flyway 아님). 고정 ID + `ON CONFLICT (id) DO UPDATE`라 재실행하면 덮어씀. 파일에서 뺀 행은 직접 삭제 | 개발·시연 데이터를 운영 스키마와 분리 |

### 성취기준

2022 개정 교육과정(교육부 고시 제2022-33호 과학과 [별책 9]·국어과 [별책 5]·도덕과 [별책 6], 수학과)에서 코드와 문장을 확인. 초5·6은 기획서 5.3(1)의 생각 유형별 예시 기준을 따름.

| 학년 | 분석하기 | 따져 보기 | 새로 만들기 | 문제 해결하기 | 돌아보기 |
|---|---|---|---|---|---|
| 초3 | `[4과04-02]` | `[4국03-03]` | `[4도02-02]` | `[4수02-01]` | `[4도01-04]` |
| 초4 | `[4과09-02]` | `[4국02-04]` | `[4과05-03]` | `[4수01-04]` `[4수01-03]` | `[4국03-05]` |
| 초5 | `[6과07-02]` | `[6국01-02]` | `[6도03-02]` | `[6수03-14]` | `[6국03-05]` |
| 초6 | `[6과14-02]` | `[6국03-02]` | `[6도04-01]` | `[6수03-19]` | `[6국06-04]` |

- 기준과 맞지 않던 초안 2개는 문항을 고침: `[6국01-02]`는 친구 주장과 까닭의 타당성을 따진 뒤 내 주장을 쓰게, `[6수03-14]`는 사다리꼴 화단 넓이로
- 3~4학년군 과학에 그림자 성취기준이 없어(`[6과13-01]`) 초4 분석하기는 자석. 초4 수학은 세 자리 수 범위만

## 2. 학습 시도·초안·생각 열기 (#23)

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| 시작 응답 | 새 시도 `201`, 진행 중 시도 `200` | core 일일 한도는 `201`만 집계(P13) |
| 동시 시작 | `INSERT … ON CONFLICT … WHERE status = 'IN_PROGRESS' DO NOTHING` 후 0행이면 커밋된 시도 반환 | 부분 UK `uq_attempt_in_progress` |
| 완료한 미션 | 다시 시작하면 새 시도 | 부분 UK가 진행 중 시도만 막음 |
| 첫 초안 | 시도 생성 트랜잭션에서 빈 초안(version 0) 생성, 저장은 항상 `UPDATE … WHERE version = :ifMatch` | 충돌 시 최신 초안을 항상 돌려줄 수 있음. version 0은 `savedAt` 없음 |
| `If-Match` | `"7"`·`7`·`W/"7"` 허용, 아니면 400. 응답 `ETag`는 `"8"` | api-spec 1.4 |
| 초안 충돌 | 409 `ATTEMPT_DRAFT_CONFLICT` + `latest` + 최신 `ETag`(attempt 전용 예외로 공통 처리 불변) | FN-LRN-17 |
| 초안 저장 잠금 | 시도 행을 잠그고(`lockOwned`) 열림 확인 후 저장 | 마무리·돌아보기와 같은 순서로 직렬화([점검 기록 B14](testing-ci.md#5-develop-종합-점검-원장-16회차)) |
| 쓰기 막는 때 | `COMPLETED` 시도의 초안·생각 열기는 409 `ATTEMPT_CLOSED`. 마무리 뒤 막는 것은 답변 제출 | state-diagram 3.2, P04 |
| 생각 열기 | 열지 않은 질문을 `seq` 순으로, 다 열면 마지막 질문 반복, 열 때마다 `hint_usage` 기록. 질문 없는 미션 404 | 도움 이용 집계 근거(P08) |
| 하루 미션 한도 | learning은 확인하지 않음 | core 책임. #210 결정으로 Redis가 아닌 PostgreSQL(`mission_daily_usage`, 무료 하루 1개 #387 구현 → 2026-11-10 개정 core #485부터 무료 테마 문제는 한도 없음·무료 `EXTRA` 재활성 때만). 무료 테마 문제 주 5개는 learning 누적 공개 규칙(#484) |

## 3. 답변 제출 (#24)

- 한 트랜잭션: 시도 행 잠금·본인 확인 → 같은 키 답변 조회 → 마무리·완료 409 → 입력 방식 불일치 400 → 누락 422 → 되묻기 연결 422 → 저장 → 판정 PENDING → 초안 답 칸 비우기. 같은 키 재요청은 열림·검증보다 먼저 확인해 최초 결과(`201`, PENDING) 그대로
- 시도 행 잠금이 없으면 같은 키 두 요청·다른 키 두 요청이 UK 위반 500이 됨(동시 테스트로 확인)
- 같은 키·다른 본문 422 `IDEMPOTENCY_KEY_REUSED`(입력 방식·사용 필드·`followupId`·`dictatedByGuardian` 비교). 키가 없거나 UUID가 아니면 400
- 누락 검사: 서술 글 / 풀이 최종 답 + 단계 1개 이상 / 논술 주장·까닭 2개·반대 의견 / 고르기 1개 / 순서·분류 모든 선택지 한 번씩. 안내 문구는 웹 `validateAnswer`와 같음
- `content`에는 입력 방식에 쓰는 필드만 저장(`AnswerContent.only`), 메모는 버림(P05)
- `plain_text`(판정 인용 대조용 원문): 칸 이름을 붙인 줄(`"{칸 이름}: …"`, 풀이는 `"최종 답: …"`+단위), 고르기·순서는 선택지 이름을 `" → "`로, 분류는 `"선택지 이름: 그룹 이름"`
- 보완 답변: 첫 답변은 `followupId` 없이, 이후는 이 시도의 가장 최근이면서 답하지 않은 되묻기만(아니면 422). 되묻기는 판정 후에만 생기고 시도당 2회라 판정 전 추가 제출·네 번째 답변·고르기 정답 뒤 제출이 같은 규칙으로 막힘
- 제출 뒤 초안: 같은 트랜잭션에서 `content.answer`를 비우고 memo 유지, version +1(사용자 결정). 그대로 두면 제출한 답이 미제출 초안으로 다시 채워짐
- 타임라인은 `AttemptService.get`이 `JudgmentService.timeline`으로 읽음(`AnswerService`가 `AttemptService`를 써서 순환 방지)
- 구현 중 수정: 논술 검사 함수 `isComplete()`를 Jackson이 값으로 직렬화해 `allFilled()`로 변경

## 4. 피드백 오케스트레이션 (#25)

| 항목 | 정한 내용 |
|---|---|
| 상태 전이 | `PENDING`·`FAILED`·리스 만료 `RUNNING`만 `RUNNING`으로(리스 90초). 0행이면 `DONE`은 저장 결과, 그 밖은 처리 중 응답 |
| 저장·실패 | 모두 `WHERE process_status='RUNNING' AND lease_until = 획득 값`. 리스를 잃었으면 저장하지 않음 |
| 엔티티 | `Judgment.acquire`·`done`·`hold`·`fail`이 전이를 판단(불허 409 `JUDGMENT_STATE_CONFLICT`, 내부 방어 코드), Repository가 조건부 UPDATE |
| 실패 기록 | DB에서 다시 읽어 이 요청의 리스일 때만 `fail`. 기록이 실패해도 원래 오류로 응답(기록 오류는 suppressed) |
| 트랜잭션 | 리스 획득·결과 저장·실패 기록을 각각 짧게, ai 호출은 밖 |
| 판정 방식 | 고르기·순서·분류는 정답 키(`RULE`, `trial=false`), 서술·논술은 ai, 풀이 단계는 풀이 ai + 최종 답 규칙 |
| 요소 기록 | 규칙 판정은 요소마다 `verified=true`·`ANSWER_KEY`·고른 선택지 이름. ai는 근거가 있으면 `AI_OBSERVATION`. 기준표에 없는 요소·중복·누락·검증 안 된 충족은 `AI_BAD_RESPONSE` |
| 되묻기 조건 | 시도 내 2회 미만 + 고르기 활동 `CORRECT` 아님 + 마무리 전. 수학 `CORRECT`는 건너뛸 수 있는 되묻기(`[ANSWER_FOLLOWUP, FINISH]`) |
| 질문 은행 | ai가 재생성까지 유출이면 같은 유형 활성 질문 중 이 시도에서 안 쓴 것을 생성 순으로(`source=BANK`). 비었으면 `INTERNAL_ERROR` |
| 유출 검사 정답 | 학생에게 보이는 글자로 변환: 고르기 선택지 이름, 순서 전체, 수학 최종 답+단위, 분류 "선택지: 그룹" |
| 되묻기만 실패 | 판정도 저장하지 않고 `FAILED`, 재요청 시 판정부터 |
| 실패 코드 | `AI_TIMEOUT`·`AI_UNAVAILABLE`·`AI_BAD_RESPONSE`·`AI_CIRCUIT_OPEN`·`INTERNAL_ERROR`, 고착 탐지는 `LEASE_EXPIRED`(#241, 17절). `retryable`은 ai 503 본문 값, 시간 초과·연결 실패·차단 true, 4xx·계약 밖 false |
| `nextActions` | 읽는 시점 기준: 답하지 않은 되묻기 있음 `[ANSWER_FOLLOWUP, FINISH]`, 없음 `[FINISH]`, 마무리·완료 `[]`, 처리 중·실패 `[]` |
| 버전 | `versions{mission:"미션 code@버전", rubric:"미션 code@기준표 버전", model, prompt}`(기준표에 code 컬럼이 없어 미션 code 사용) |
| ai 호출 | 응답 35초, 재시도 없음, 서킷 20건·50%·30초(core와 같은 값). 요청 본문에 학생 이름·ID 없음(학년만) |
| 결과 조회 순서 | 판정 행을 먼저 읽고 요소·되묻기를 읽음(READ COMMITTED에서 섞임 방지) |

- 후속 결과: 판정 정정 수신 API(#80, 8절)·미션 공개 검사(#81)·고착 `RUNNING` 1분 주기 탐지(#241, 17절) 구현. 판정 요청의 미션 질문(`AiModels.question`)은 M2 입력에만 사용

## 5. 마무리·돌아보기·자기 평가 (#26)

- 마무리 조건: 시도 안에 판정 `DONE` 1회 이상(보류 포함). 되묻기에 답하지 않아도 가능. 이미 마무리했으면 같은 결과(기록 불변)
- 처리 순서: 시도 행 잠금 → 타임라인 → `FinishPolicy.canFinish` → `Attempt.finish(now)` → `finished_at` 조건부 UPDATE
- `reveal`은 시도의 기준표 버전 `example_answer`(닫힌 문제 시드는 "정답: …" 형식), `revealKind`는 고르기·순서·분류·풀이 `ANSWER`, 서술·논술 `EXAMPLE`
- 체크리스트: 기준표 요소 전체, 이 시도의 처리 완료 판정 중 원문 구절과 함께 충족된 적이 있는 요소만 체크(가장 최근 구절). 보완 답변 판정은 그 답변만 보므로 마지막 답변만 쓰면 앞에서 확인된 요소가 빠짐. 읽을 때 계산
- 돌아보기 `{difficulty(EASY·NORMAL·HARD 필수), text(선택, 빈 글 null)}`. DDL은 nullable이지만 P04가 필수라 API에서 막음. 완료 뒤 409 `ATTEMPT_CLOSED`, 마무리 전 409 `REVEAL_CONDITION_UNMET`
- 자기 평가: 마무리 뒤·완료 전. `{checks:[{elementId, checked}]}` 일부만 보내도 되고 재전송은 `checked`만 변경. 응답은 요소마다 `{elementId, label, selfChecked, aiChecked, quote}`
- 마무리 경합: 판정 `saveResult` 트랜잭션 시작에서 시도 행을 `FOR UPDATE`로 다시 읽어 닫혔으면 되묻기를 저장하지 않음(마무리 대기·거절은 P04에 없는 조건이라 채택하지 않음)
- 잠금 순서는 모두 시도 → 판정
- P20·P21([서비스 기획 방향](planning.md#3-서비스-기획-방향-리텐션일일-리포트-2026-11-06-p20p25)): 돌아보기 저장(학습 완료) 성공 뒤 core가 포인트를 적립하고(core #389 구현, 미션은 시도 상세로 확인), 커뮤니티 공개가 켜진 학생이면 learning에 공유를 요청한다(#388 구현, 학생·미션당 1개, 처음 마무리한 시도의 마지막 답변). 시작 요청 `context`가 `THEME_DAY`면 신규 시도만 요일 검사

## 6. 학습 기록 조회 (#27)

- 집계 대상(P08): 기간 안에 답변 제출이 있는 시도(판정 상태 무관). 제외는 조회 종료일까지 답변이 모두 `FAILED`인 시도, 삭제 학생, 초안만 있는 시도. 시도별 사실(완료·최초 답변 전 생각 열기·되묻기·보완 답변)은 조회 종료일까지만(지난 기간 조회가 이후 활동으로 바뀌지 않게)
- summary 지표: 학습한 활동(집계 대상 수), 완료한 활동, 도움 없이 시작한 활동, 되묻기 후 생각을 더한 활동(보완 답변 시도 / 되묻기 받은 시도)
- 상태: 0건 `NO_RECORD`, 1~4건 `INSUFFICIENT_SAMPLE`(비율 null), 5건 이상 `OK`
- 같은 집계 SQL을 `RecordRepository.findEligible` 한 곳에 둠. 목록·상세 항목은 `AttemptService.get`을 재사용하고 초안만 제거(사용자 결정, 조립을 두 벌로 만들지 않으려고). 목록이 항목마다 시도 상세를 읽어 느리면 묶음 조회로 변경 필요
- 학생 홈 `resume`: 진행 중 시도 중 시작·답변·초안 저장 시각이 가장 늦은 하나(기간 무관, 초안만 있는 시도·돌아보기 전 시도 포함, 사용자 결정). `missions`는 `MissionService.listForStudent` 재사용
- 전후 변화 수: 글자 수(공백 포함, 코드 포인트)·문장 수(`.?!`·줄바꿈)·까닭을 잇는 말(`왜냐하면·때문·그래서·따라서`, report와 확정)을 학생이 쓴 칸만으로 셈(칸 이름을 세지 않음)
- evidence: 요청 순서, 없는 답변·삭제 학생은 `available:false`(원문·제목 없음, `attemptId` null 가능), 범위 밖 학생 답변이 섞이면 403, ID 1~100개
- 식별자는 역할과 무관하게 `studentId`(core·report와 합의). 메모·초안은 어떤 응답에도 없음. 기록 조회 SELECT는 `flushCache="true" useCache="false"`
- `student.deleted` 소비(`StudentDeletedConsumer`·`StudentDeletionService`)는 9절(#128)

## 7. 판정 규칙 확정 (#79, 사용자 결정)

| 항목 | 결정 |
|---|---|
| 수학 단위 | 비교하지 않음. 정답 키에는 수만, 단위는 `mission_version.answer_unit`으로 답 칸 뒤 고정(`answerUnit`). 학생이 단위를 써도 앞쪽 수만 비교 |
| 수 읽기 | 정수·쉼표·소수·분수·대분수(`1 3/4`, `1과 3/4` — 과·와는 #1134에서 더함)·한글 분수(`4분의 3`, `1과 4분의 3`), 위첨자는 수로 보지 않음, 수로 못 읽는 정답 키는 글자 비교(`MathEquivalenceJudge.normalize`) |
| 풀이 단계 결합 | 최종 답 동치 + 풀이 `CORRECT` → `CORRECT`, 불일치 + `RETHINK` → `RETHINK`, 한쪽만 → `PARTIAL`, ai 보류 → 보류 |
| 최종 답 요소 | 풀이 기준표에 `code = 'FINAL_ANSWER'` 요소. ai 요청에서는 빼고(`Rubric.aiElements`) 결합 뒤 `ANSWER_KEY`로 기록, 맞을 때만 충족(되묻기 요청에는 포함). 최종 답이 틀렸는데 체크리스트가 다 맞아 보이던 문제 해결 |
| 분류 | `mission_version.categories`, 그룹 이름 제공·없는 그룹 422·유출 검사 정답 전달. 아이가 기준을 정하는 분류는 서술 미션 |
| 마이그레이션 | learning `V6__mission_categories_and_answer_unit.sql`(기존 V1~V5 불변) |

- 웹 표시: `answerUnit`·`categories`는 `StudentWorkPage`에 반영. 수학 체크리스트의 "최종 답" 항목은 확인 필요

## 8. 판정 정정 수신 (#80)

core #46 관리자가 신고를 검토해 판정을 고치면 core가 `POST /internal/judgments/{judgmentId}/corrections`로 알림. 원판정·요소·답변은 그대로 두고 `judgment_correction` 행을 추가하고, 조회 때 최신 정정 결과를 보여 줌(FN-SUP-03, ERD "덮어쓰기 금지"). 설계 이름(`CorrectionController`·`JudgmentService.correct`·`CorrectionRepository`·`JudgmentCorrection`) 그대로, DB 변경 없음(V2 테이블). core 소비 계약은 `feature/core-support`의 `contracts/openapi/support-learning-required.yaml`(0.2.0 `x-correction-rules`)

#244: 기록 응답 `judgment.corrected`를 추가(최신 정정이 있으면 true). 정정은 결과만 바꾸고 요소는 원판정 그대로라 report가 요소 지표에서 뺄 때 씀. 전체 내용은 [support-admin](core-gateway.md#21-신고문의공지도움말-46) 「정정 영향 판정과 표시」

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| 인증 | 내부 토큰 + `ADMIN` + `X-Student-Scope`에 판정 학생 정확히 1명 + UUID `X-User-Id`(= `corrected_by`). 토큰 401, 역할·범위 403, `X-User-Id`·`Idempotency-Key` 누락·형식 400, 빈 사유 400 | core 계약 |
| 처리 순서 | 판정 행 `FOR UPDATE` → 없으면 404 → 학생 범위 403 → 같은 키(같은 요청이면 처음 정정, 아니면 422 `IDEMPOTENCY_KEY_REUSED`) → `DONE` 전 409 `JUDGMENT_STATE_CONFLICT` → 같은 `reportId`·다른 키 409 `CORRECTION_REPORT_CONFLICT` → 저장 | 사용자 결정 → core 확인. 같은 키는 처음 상태와 관계없이 처음 응답 재현. 잠금은 #24 답변 제출과 같은 방식 |
| 같은 요청 | 판정 ID·`reportId`·`reason`·`corrected`가 같으면 같음(관리자는 비교 안 함) | core 계약 "같은 키·같은 본문" |
| 응답 | `{correctionId, previousResult, corrected, createdAt, impact}`. 같은 키 재요청은 저장된 행으로 다시 만듦 | core 계약 |
| `previousResult` | 정정 직전에 보이던 결과(앞선 정정이 있으면 그 결과). 최신 정정은 `created_at`(같으면 `id`) 가장 늦은 행. 다른 신고 정정이 동시에 와도 앞 정정 결과(#145에서 잠근 뒤 다시 읽도록 보완, 10절) | ERD "정정 전 결과" |
| 저장 모양 | `previous`·`corrected` jsonb는 `{"result": "PARTIAL"}` | ERD 비고에 추가 |
| 보이는 곳 | `findStored` 한 쿼리라 피드백 결과·시도 상세·#27 기록 모두 최신 정정 결과. 바꾸는 것은 `result`뿐: 정정이 있으면 `heldReason` null(ai 판정의 이유라서), 판정 요소·되묻기·`nextActions`·마무리 체크리스트는 원판정 | 사용자 결정 ②. `nextActions`는 결과가 아니라 되묻기·시도 상태로 계산 |
| impact | `aggregation: NOT_APPLIED`(learning 수치 집계는 판정 결과를 쓰지 않아 바꿀 것 없음, 오류 아님), `conversation`·`report: UNKNOWN`(learning이 확인할 수 없음) | core와 합의 ④ |
| 오류 코드 | `JUDGMENT_STATE_CONFLICT`는 기존 코드 재사용, `CORRECTION_REPORT_CONFLICT`는 새 코드. 둘 다 api-spec 4.1에만(1.3 공개 표에 넣지 않음) | #78 리뷰대로 learning 내부 코드는 4.1 비고. core가 409·422를 공개 코드로 바꿈 |

- 한계: 같은 신고를 다른 판정에 동시에 보내면 판정 잠금이 달라 둘 다 저장될 수 있음(`error_report_id` UK 없음, core는 신고마다 한 정정만 보냄), 같은 키를 다른 판정에 동시에 보내면 키 UK로 한쪽 500. `judgment_correction.judgment_id` 인덱스 없음(정정은 드묾)

## 9. 학생 삭제 소비·완료 보고 (#128)

core가 자녀 삭제·탈퇴를 확정하면 `student.deleted`를 보내고, learning·report 두 곳의 완료 보고가 모두 와야 삭제 요청이 `COMPLETED`가 됨(api-spec 5.6). learning에 소비자가 없어 삭제·탈퇴가 끝나지 않던 문제([점검 기록 B3](testing-ci.md#5-develop-종합-점검-원장-16회차))를 고침. 클래스 다이어그램 4.3 이름(`StudentDeletedConsumer`·`StudentDeletionService`·`CoreClient`·`DeletedStudentRepository`·`ProcessedEventRepository`·`AttemptService.deleteByStudent`) 그대로, DB 변경 없음(큐는 `definitions.json`, 표는 V3)

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| 흐름 | 소비자가 봉투 검증 → SYSTEM 컨텍스트 + 대상 학생 범위 → 한 트랜잭션에서 `processed_event`에 없으면 삭제·`deleted_student`·`processed_event` 저장 → 커밋 뒤 트랜잭션 밖에서 core `POST /internal/deletion-requests/{id}/completions {service:"learning"}` | api-spec 4.5·5.6, class-diagram 4.3 |
| 재전달·보고 실패 | 이미 처리한 이벤트는 지우지 않고 보고만 다시 보냄(core가 첫 보고를 놓쳤을 수 있음). 보고 실패는 예외 → 1·5·15분 지연 재시도 → 3회 초과 DLQ, 재시도 때도 삭제 없이 보고만 | 이슈 해야 할 일 3, report 삭제와 같은 규칙 |
| 하위 기록 삭제 | CASCADE 없이 한 트랜잭션에서 순서대로: 정정·판정 요소 → 자기 평가·돌아보기·생각 열기·초안 → 되묻기 → 판정 → 답변 → 시도. 답변 → 되묻기 → 판정 → 답변 고리는 `answer.followup_id`(DEFERRABLE)를 `SET CONSTRAINTS … DEFERRED`로 커밋 때 검사 | 사용자 결정(이슈 확인 필요). 마이그레이션·ERD 공유 계약을 바꾸지 않고, 시도 하나만 지워도 아래가 다 지워지는 위험이 없음 |
| 범위 | PROFILE·RECORDS 모두 학습 기록 전부 삭제. learning에는 프로필이 없어 차이는 표식의 `scope`뿐 | api-spec 5.6 "두 scope 모두 learning 기록 삭제" |
| 삭제 표식 | `deleted_student`는 학생당 한 행. 다시 삭제되면 `event_id`·`deleted_at` 갱신, `scope`는 이미 PROFILE이면 유지(RECORDS 뒤 탈퇴의 PROFILE은 PROFILE) | report 삭제 장벽과 같은 규칙 |
| 봉투 검증 | `specversion` 1.0, `id` UUID, type `student.deleted`·source `core-service`·dataschema `student.deleted.v1`, `subject` = `data.studentId`, data 필드는 정확히 `studentId`·`deletionRequestId`·`scope`. 위반은 재시도 없이 바로 DLQ(`InvalidEventException`), 필드 누락·시간대 없는 `time`은 변환 단계에서 거부 | 아키텍처 1.6 "형식 오류는 재시도 없이 DLQ", envelope·student.deleted.v1 스키마, report 소비자와 같은 검사 |
| 삭제 뒤 새 기록 | learning은 막지 않음. 학생 이용 차단은 core(RECORDS 완료 뒤에도 `DELETION_REQUESTED` 유지) | api-spec 5.6 "삭제 표식 이후 새 기록 허용 계약은 후속", auth-account 3장 |

- 설계와 다른 점: `StudentDeletionService.delete`에 `deletionRequestId` 인자 추가(설계는 `(eventId, studentId, scope)`). 완료 보고 경로에 필요한데 learning DB에 없어 이벤트에서 받아야 함. 소비자가 직접 보고하면 설계 화살표(서비스 → `CoreClient`)가 바뀌어 인자 추가가 가장 작은 변경(사용자 확인). `onStudentDeleted`는 수동 ACK용 `message`·`channel`을 함께 받음(core 소비자와 같음)
- 새로 둔 것: `_common/messaging/RetryingConsumer`(core와 같은 이름·동작 + 계약 위반 바로 DLQ), `InvalidEventException`, `record/domain/DeletionScope`. 삭제와 보고를 트랜잭션 안·밖으로 나누려고 Spring `TransactionTemplate` 사용(learning 첫 사용, 새 계층 아님)

- 위치 정리(#256, 11/02): 원래 설계(architecture 2.6, 10/24)는 별도 `deletion/` 패키지였으나 #128에서 `record/consumer`·`record/service`에 구현했다(이슈 #128 작업 위치 "`record/` 또는 삭제 기능 패키지", 현재 이슈 본문 기준이며 11/02 수정 기록 있음). 위치를 고른 이유는 당시 기록하지 않았다. 종합 검증(audit A15)이 설계를 `record/`로 맞췄고, #256에서 빈 `deletion/` 폴더(`.gitkeep` 2개)를 지우고 architecture 2.6 트리·class-diagram 4.3을 `record/` 기준으로 정리했다. 코드 변경은 없다
- 알려진 한계(#256): `record/`가 기록 조회와 함께 삭제 소비(쓰기)·이벤트 처리 기록(`processed_event`와 정리 작업)·결제 사용 증빙을 맡아 "조회 API" 패키지 설명과 다르다. report-service는 같은 기능을 `deletion/`에 둬 서비스 간 위치도 다르다. `processed_event`는 모든 이벤트 소비자가 쓸 수 있는 중복 처리 방지 테이블이라 다른 소비자가 생기면 `_common/messaging` 쪽이 맞을 수 있다. 조회 SQL(`RecordMapper.xml`·`RecordExistsMapper.xml`)은 `deleted_student`로 삭제된 학생을 거르므로 위치를 옮겨도 이 읽기는 남는다. 경계 정리는 별도 리팩터로 다룬다

## 10. 관리자 미션 API (#145, 구 #81 흡수)

core #126(#47)이 관리자 미션 요청 10개(경로 8개)를 learning `/internal/admin/missions`로 넘기지만 learning에 받는 API가 없어 관리자 미션 화면이 동작하지 않던 문제를 고침. 클래스 다이어그램 4.1 이름(`AdminMissionController`·`MissionService`·`Mission.requirePublishable`·`MissionRepository`·`RubricRepository`)과 상태 다이어그램 3.1 전이 그대로. 계약은 api-spec 4.1 `/internal/admin/missions…` 줄과 learning OpenAPI(`/admin/missions…` 10개). 프론트·core와 계약 합의 뒤 구현

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| 인증 | 내부 토큰 + `ADMIN`(아니면 403) + UUID `X-User-Id`(작성자·검토자, 없거나 형식 오류 400). `CONTENT` 권한 검사는 core, 학생 범위는 비어 옴 | core #126 프록시 |
| 응답 | 성공은 모두 JSON 객체. 목록 `{items, page, size, totalElements, counts:[{status, count}]}`, 나머지는 미션 전체 `AdminMission`(버전·기준표·검토 이력 포함, 작성 201). `counts`는 페이지·필터와 무관한 전체 4개 상태(없으면 0) | core 프록시는 JSON 객체만 중계, 이슈 확인 필요 ②(사용자 결정 → core 확인: 건수용 경로 따로 없음) |
| 버전 | 수정 `PATCH`·기준표 `PUT`은 새 불변 버전 추가 + `current_*`만 바꿈. 게시가 `published_*` ← `current_*`. 학생 목록·상세·시도 시작은 `published_*`, 진행 중 시도는 시작 당시 버전 | P07, ERD 4.1 |
| 공개 중 수정 | 상태는 `PUBLISHED` 그대로, 학생은 계속 공개 버전. `PUBLISHED`에서 검토 요청은 바뀐 것이 있을 때만(상태 유지), 승인 뒤 재게시로 교체 | 프론트·core 합의(학생 화면에서 미션이 갑자기 사라지지 않게) |
| 전이 | 검토 중(`REVIEW_REQUIRED`) 수정은 `DRAFT`로. 검토 요청 `DRAFT`·`UNPUBLISHED` → `REVIEW_REQUIRED`. 반려(`CHANGES_REQUESTED`)는 검토 중이면 `DRAFT`, 공개 중 수정본이면 상태 유지. 게시는 검토 대상일 때만, 중단은 `PUBLISHED`만. 그 밖은 409 `CONFLICT` | state-diagram 3.1 |
| 버전 대조 | 검토 요청·검토 본문의 `missionVersion`·`rubricVersion`이 현재 버전과 다르면 409 `MISSION_VERSION_CONFLICT`(낡은 화면에서 다른 버전을 승인하지 않게) | P07, core 허용 오류 코드 |
| 공개 검사 | 누락을 모두 모아 422 `MISSION_PUBLISH_INCOMPLETE` + 영문 `missingFields`(`title`·`question`·`subject`·`grade`·`achievementStandards`·`choices`·`categories`·`rubric`·`rubric.elements`·`rubric.elements.points`·`answerKey`·`exampleAnswer`·`review`). 기준표 요소는 **입력 방식 무관 1개 이상**(구 #81), `review`는 현재 버전 최신 검토가 `APPROVED` → 뒤에 #262(20절)가 `rubric.elements.code`, #353(22절)이 `achievementLevels`·`rubric.elements.standardCode`를 더함 | FN-ADM-11, 프론트 합의(화면이 한글 표시), core 프록시가 영문 경로 모양만 통과 |
| 정답 키 | 입력 방식 모양 객체 `{choiceIds}`·`{assignments}`·`{finalAnswer}`, 선택지·그룹과 맞는지 공개 검사 | 프론트 합의, #79 |
| 동시 수정 | 쓰기 전 미션 행만 `FOR UPDATE`로 잠그고 다시 읽음. 같은 미션 동시 수정 8건 → 버전 2~9, 실패 없음 | 조인한 채 잠그면 기다린 뒤 새 버전 행을 못 보고 404가 나던 것을 동시 테스트로 확인 |
| 업로드·감사 | 장면은 URI 입력 유지(업로드 미구현). 감사 기록은 core #47 `MissionAuditService`(응답의 `missionId`·버전 사용) | 이슈 확인 필요 ①, core 답변 |

- 설계와 다른 점: 컨트롤러 반환을 모두 `AdminMission`(설계는 `Mission`·`RubricVersion`·없음)으로. core가 JSON 객체 응답을 요구하고 화면이 바뀐 미션 전체를 다시 그려서. 상세 `detail`·`listForAdmin`·`getForAdmin` 추가(2.8 표의 상세 경로). `requestReview`·`review`에 버전 인자 추가(버전 대조). 관리자 SQL은 `AdminMissionMapper`로 나눔(학생 조회 `MissionMapper`와 섞지 않고, Repository는 설계대로 `MissionRepository` 하나)
- DB: learning `V7__mission_published_versions.sql`(기존 V1~V6 불변). `mission.published_version_id`·`published_rubric_version_id`(NULL 허용, DEFERRABLE FK) 추가 + 기존 `PUBLISHED` 행은 현재 버전으로 채움. 데모 시드도 같은 규칙으로 채움. ERD 1장·4.1·8장 반영
- 같이 고친 것(이슈 해야 할 일에 추가):
  - #80 판정 정정 잠금: `lockTarget`이 최신 정정 하위 조회를 붙인 채 잠가, 다른 신고 정정이 동시에 오면 기다린 뒤에도 앞 정정을 못 보고 `previousResult`가 원판정으로 저장됨(동시 8건 모두 `PARTIAL`로 재현). 위 동시 수정과 같은 방법으로 판정 행만 잠그고(`lockJudgment`) 다시 읽음(`findTarget`). 8절 `previousResult` 규칙이 동시 요청에서도 지켜짐
  - 연동 검증 스크립트 4개(`verify_dashboard_learning`·`verify_report_learning`·`report_integration/scenario`·`verify_feedback_learning`): DB에 직접 넣는 게시 미션에 `published_*`도 채움(V7 뒤 학생 시작 실패 방지, CI 밖 수동 검증)
  - class-diagram 4.1 구현 상태 줄: #128 뒤에도 남아 있던 "`deleteByStudent` 미구현", "별도 `RubricRepository` 없음"
- 확인 필요·한계:
  - 당시 core가 learning 404를 503 `ADMIN_MISSIONS_UNAVAILABLE`로 바꿨으나, 이후 `AdminLearningService`가 404 `NOT_FOUND`를 그대로 전달하도록 수정됨

## 11. 신고 지원 조회 (#146)

core #46 신고·문의는 접수·문의 연결·관리자 정정 전에 learning에서 대상의 학생·시도를 확인하고, 관리자는 신고된 시도 원문을 봄. core `LearningSupportClient`는 두 경로를 이미 부르지만 learning 구현이 없어 #80 정정이 있어도 실제 흐름이 이어지지 않던 문제를 고침. 계약은 api-spec 4.1 두 줄·5.7과 learning OpenAPI(core 소비 계약 `support-learning-required.yaml` 0.2.0은 그대로). 설계에 없던 자리만 추가하고 나머지는 기존 판정 조회를 다시 씀

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| 위치 | 새 패키지 없이 `judgment/`: `SupportController` + `JudgmentService.supportTarget`·`supportOriginal` + `JudgmentMapper.findSupportTarget` | 아키텍처 learning `judgment/controller` "피드백·정정 내부 API", 이슈 "class-diagram 확인 후 결정" |
| 대상 확인 | `GET /internal/support/targets/{JUDGMENT·FOLLOWUP·ATTEMPT}/{id}` → `{studentId, attemptId, judgmentId?, previousResult?}`. 판정은 판정 ID·지금 보이는 결과(최신 정정, 8절 정정 직전 결과와 같은 규칙, `DONE` 전이면 없음), 되묻기는 만든 판정 ID, 시도는 둘 다 없음. 없는 칸은 null 대신 생략. 원문 없음 | core 계약(선택 칸), core는 정정 전 `previousResult`가 결과 값이 아니면 409 |
| 대상 확인 권한 | `STUDENT`·`PARENT`·`ADMIN`(관리자는 학생 1명, #80과 같음) 아니면 403, `X-User-Id` UUID 아니면 400, 대상 없음 404 → 대상 학생이 범위 밖 403(#80 정정과 같은 순서) | core가 학생·보호자 신고와 관리자 정정 전 확인에 같은 경로를 씀 |
| 원문 | `GET /internal/support/attempts/{id}` → `{studentId, attemptId, answers:[{answerId, version, text, feedback}]}`. 기존 `timeline`·`results`를 그대로(`text`는 시도 상세 원문, `feedback`은 시도 상세와 같은 모양). 초안·메모·이름·돌아보기 없음. `ADMIN` + 학생 1명 + `X-User-Id` | core는 이 네 칸만 골라 씀, api-spec 5.7 "학생 전용 `/internal/attempts`를 관리자로 쓰지 않음" |
| `judgmentId` | 피드백 결과 `judgment`에 `judgmentId`(피드백 SSE·시도 상세·원문 모두, 만드는 곳은 `stored()` 한 곳). 판정 전(`judgment: null`)이면 판정 신고 없음 | core 합의 (a): 프론트 신고 버튼이 판정 ID로 신고(이슈 해야 할 일에 추가) |

- 설계와 다른 점: 없음. 설계에 없던 `SupportController`·서비스 메서드 2개·`judgmentId`만 class-diagram 4.2·api-spec에 먼저 추가
- 같이 고친 것:
  - `scripts/tests/test_support_openapi.py`(core #46 담당 테스트) 22행: "learning 계약에 `/support/targets`가 없어야 함"(미구현 경계)을 "조회 두 경로가 있어야 함"으로. 구현해서 깨지는 줄이라 같은 PR에서(사용자 확인, 같은 테스트의 다른 검사·core 소비 계약은 그대로, 담당에게 공유)
  - `JudgmentMapper.xml` 주석이 #145에서 바뀐 `CorrectionMapper.lockTarget`을 가리키던 것을 `findTarget`으로
  - api-spec 5.7 "learning 공급자 필요 계약 (아직 구현되지 않음)" 제목·"정정 구현이 없다" 문장을 사실대로(#80·#146 구현), 나머지 문장은 그대로
- 확인 필요·한계:
  - 범위 밖 신고: learning 403을 core가 503 `SUPPORT_DEPENDENCY_UNAVAILABLE`로 바꿈(core는 공급자 비-2xx를 모두 503, 5.7). 신고는 막힘
  - 학생 신고 버튼이 `judgmentId`를 쓰는 화면 반영은 프론트(#82에서 반영, 12절)

## 12. 학생 피드백 화면 계약 반영 (#82, web)

learning 피드백 응답(#25 PR #78 "프론트 확인", #146 `judgmentId`)을 학생 화면·웹 어댑터·목업에 맞춤. core는 learning 결과를 SSE `result`로 그대로 넘기므로 화면까지 같은 모양. API 계약 변경 없음(api-spec 3.2·4.1 그대로). 이슈 지침대로 기존 `apiGateway`·`demoGateway`·도메인 타입만 고치고 새 계층 없음

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| null 필드 | `Feedback.judgment`·`followup`·`judgment.heldReason`·`versions`는 생략 대신 `null` 허용, 요소 `sourceType`은 근거 구절 없는 ai 요소면 `null`. 화면은 이미 `?.`·참거짓 검사라 동작 그대로, 타입만 맞춤 | learning 응답은 판정 전·되묻기 없음을 `null`로 보냄(api-spec 4.1) |
| `versions` | `{mission, rubric, model, prompt}` 타입만 받음(화면 미사용), `elementId`는 기존대로 문자열(실서버는 `rubric_element.id` UUID) | 이슈 해야 할 일 3 |
| 어댑터 검증 | `feedbackDto`: 판정이 있으면 `judgmentId` 문자열·`result` 4종 필수, 요소 `sourceType`은 4종 중 하나(`null` 포함), 아니면 계약 오류(`CONTRACT_NOT_READY`) | 신고 대상 ID가 없으면 신고가 실패하므로 받을 때 막음 |
| 재시도 | SSE `error`가 `retryable:false`면 "피드백만 다시 요청" 버튼 대신 "지금은 피드백을 다시 받을 수 없어요…" 안내(오류 상자 "다시 시도"는 원래 숨김) | learning은 ai 4xx·계약 밖 응답을 `retryable:false`로 보냄(4절) |
| 신고 버튼 | 판정 신고 `targetId`를 마지막 답변 ID 대신 피드백 `judgment.judgmentId`로, 판정이 없으면 버튼 숨김 | #146 learning이 판정 ID로 대상을 찾음(답변 ID면 core 503), core 합의 (a). 이슈 해야 할 일에 추가 |
| 목업 되묻기 | 고르기뿐 아니라 순서·분류 정답도 되묻기 없이 `["FINISH"]`, 목업 판정에 `judgmentId` | learning 되묻기 조건 "고르기 활동 `CORRECT` 아님"(4절) |

- 설계와 다른 점: 없음(설계 문서 변경 없음)
- 확인 필요·한계:
  - 새로고침하면 실패한 피드백의 `retryable`을 알 수 없음(시도 상세의 `FAILED` 결과에는 없음). 그때는 다시 요청 버튼을 보여 주고, learning이 `FAILED`를 다시 실행

## 13. domain 프레임워크 의존 정리 (#169)

[점검 기록](testing-ci.md#5-develop-종합-점검-원장-16회차) A3: learning domain 6개 파일이 `HttpStatus`(5개)·Jackson `@JsonInclude`(`Support.kt`)를 참조해 아키텍처 2.1 "Domain은 프레임워크 의존 금지"와 다름. 확인 필요 항목(domain의 HttpStatus 허용 여부)은 허용하지 않는 쪽으로 정함(core #168과 같은 결정 대상). 설계 문서의 원칙은 그대로이고, API 응답(code·status·본문)은 바뀌지 않음

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| domain 오류 | domain은 `BusinessException(ErrorKind.CONFLICT, code, …)`처럼 오류 종류(`INVALID`·`CONFLICT`·`UNPROCESSABLE`)만 넘기고, 400·409·422 변환은 `_common/exception`의 `BusinessException` 보조 생성자가 함. domain 5개 파일 10곳(`AnswerContent`·`Attempt`·`Judgment`·`Mission`·`Period`, `MissionPublishIncompleteException` 포함) | 아키텍처 2.1(domain 의존 금지)·2.3(예외 → 응답 변환은 `_common/exception`), 이슈 "새 계층·공통 라이브러리 만들지 않음" |
| 별도 domain 예외를 두지 않은 이유 | 같은 code(`ATTEMPT_CLOSED`·`ANSWER_INCOMPLETE`·`REVEAL_CONDITION_UNMET`·`JUDGMENT_STATE_CONFLICT`)를 service도 던짐. 예외 타입을 나누면 처리기·테스트 약 40곳이 "어느 층에서 던졌나"에 따라 갈리고, 기존 테스트가 하던 HTTP 상태 확인을 잃음 | 이슈 완료 조건 "오류 응답 code·status 변화 없음"을 기존 테스트 그대로 검증 |
| 신고 대상 응답 | `@JsonInclude(NON_NULL)`을 domain `SupportTarget`에서 새 응답 DTO `SupportTargetResponse`(`judgment/controller/SupportResponses.kt`)로 옮김. `SupportController.target`이 변환해 반환 | 이슈 해야 할 일 3, 기존 `AttemptResponses`·`MissionResponses` 방식 |

- 설계와 다른 점: 없음. class-diagram 4.2 `SupportController.target` 반환 타입만 `SupportTargetResponse`로 고침. 공통 `BusinessException` 그림(class-diagram 1장, core와 공유)은 필드가 그대로라 손대지 않음. OpenAPI 스키마 이름 `SupportTarget`은 응답 모양이 같아 그대로
- 한계: 예외 객체는 실행 중에 HTTP 상태를 들고 있음(domain 코드는 모름). 오류 종류는 지금 domain에서 쓰는 세 가지뿐이고, 새 종류가 필요하면 `ErrorKind`와 변환을 함께 늘림
- #249(11/02): 위 한계를 해소함. domain은 HTTP 상태가 없는 `DomainException(kind, code, …)`을 던지고, 상태 변환은 `_common/exception`의 `statusOf` 한 곳, 처리기·service 테스트는 `httpStatusOf`·`errorCodeOf`로 두 예외를 같게 다룸. 위 "별도 domain 예외를 두지 않은 이유"의 걱정(처리기·테스트 분리, HTTP 상태 확인 상실)을 이렇게 피함 ([#249 절](core-gateway.md#domain-예외-168249))

## 14. 공통 예외·초안 저장 경합 테스트 (#137)

[점검 기록](testing-ci.md#5-develop-종합-점검-원장-16회차) 1회차 테스트 공백의 learning 테스트 공백을 채움. 테스트만 추가했고 코드·설계·API 계약은 바꾸지 않음

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| 405·415 | 실제 학생 경로(`AttemptController`)로 없는 메서드(`DELETE /internal/attempts/{id}`)·JSON 아닌 본문(`PUT …/draft` `text/plain`)을 보내 `application/problem+json`, `status`, `code`(`METHOD_NOT_ALLOWED`·`UNSUPPORTED_MEDIA_TYPE`), `type`, `instance`, `traceparent`의 `traceId`를 확인. 405는 `Allow` 헤더도 | api-spec 1.3 Problem Details, `GlobalExceptionHandler.createResponseEntity`가 Spring 기본 예외에도 `code`·`traceId`를 붙임 |
| 초안 저장 경합 | 마무리한 시도에서 돌아보기 트랜잭션이 시도 행을 잠그고 완료로 바꾼 채 커밋 직전에 멈춘 사이 초안을 저장: 초안 저장은 잠금을 기다렸다가(0.5초 뒤에도 끝나지 않음) 커밋 뒤 `409 ATTEMPT_CLOSED`, 초안 행(버전·내용·저장 시각)은 그대로 | audit B14(#127에서 `saveDraft`가 `lockOwned`로 시도 행 잠금). 여러 요청을 한꺼번에 보내면 겹칠지가 운이라, 겹치는 순서를 직접 만들어 잠금이 없으면 항상 실패하게 함 |

- 범위 밖: audit 1회차 테스트 공백 learning 줄의 `EventEnvelope`·`MessagingConfig`는 #128 소비자 테스트에서 다룸

## 15. 피드백 실제 연동 검증 환경 복구 (#164)

### 수정 범위와 실행 전제

- 원인: `scripts/verify_feedback_learning.py`가 임의 포트로 core를 띄우면서 learning에 `CORE_URL`을 넘기지 않아 결제 사용 확인이 기본 8080으로 향함
- 수정: 실행별 고유 PostgreSQL(`postgres:17.11-alpine`)·Redis(`redis:8.2.10-alpine`) 컨테이너, 자식 JVM에 서비스 URL·Redis 설정 명시, 종료·예외 때 이 실행의 컨테이너만 역순 제거
- 실행: JDK 21·Python 3.12·Docker로 core·learning `bootJar` 후 스크립트 실행(인자는 스크립트 `--help`). Docker CLI가 없는 Linux에서는 `--db-host`·`--redis-host`로 호출자가 만든 일회용 sidecar를 지정하고 정리도 호출자가 함

### 검증

기존 6사례(FAILED → 재시도 DONE → 저장 결과 재사용, RUNNING 중 중복 방지, SSE 연결 종료 후 저장, HELD의 DONE 저장, 영구 AI 실패 보존 등)가 실제 core·learning HTTP/SSE·PostgreSQL·Redis(AI만 합성 대역)로 통과. 정상·실패 종료 모두 이 실행이 만든 컨테이너·익명 볼륨이 남지 않음을 확인.

## 16. 학생 답변 표현 필터링 (#205)

10/29 멘토링과 11/1 결정([기획 1절](planning.md#1-1029-오프라인-멘토링-결정후속))에 따라 학생 답변(최초·보완)에 표현 검사를 넣음. 막는 답변은 저장·판정 요청 없이 `422 ANSWER_INAPPROPRIATE`. 계약은 [API 명세](../design/api-spec.md) 1.3·4.1.

### 기준과 범주

| 범주(`ExpressionCategory`) | 근거 | 처리 |
|---|---|---|
| `PROFANITY` 욕설·비속어 | 청소년 보호법 시행령 [별표 2] 2.차, 방송심의에 관한 규정 제51조 제3항 | 항상 차단 |
| `SEXUAL` 성적 표현 | [별표 2] 2.가·나·라, 같은 규정 제35조 제2항 | 항상 차단 |
| `HATE` 혐오·차별 | KISO 혐오표현 자율정책 가이드라인 제2조 | 미션 본문에 나온 말이면 허용 |
| `THREAT` 남을 향한 위협·자해 조장 | [별표 2] 2.바·사 | 항상 차단. 자기 감정 표현("죽고 싶다")은 막지 않음 |
| `PERSONAL_INFO` 연락처(휴대전화·이메일) | 유사 서비스(Roblox·Scratch)의 연락처 공유 금지(사용자 결정) | 항상 차단 |

- 응답 `title`은 "고쳐야 할 말이 있어요", `detail`은 범주별 안내. 걸린 말·원문은 응답·로그에 넣지 않음(로그는 `attemptId`·`category`만)
- [별표 2]의 나머지 항목과 약물·폭력 묘사는 글의 내용을 봐야 해서 단어로 다루지 않음(교과 답변 "담배는 몸에 해롭다"가 막히지 않게)

### 목록 출처 (`backend/learning-service/src/main/resources/answer-filter/`)

| 출처 | 결정 |
|---|---|
| [korcen](https://github.com/Tanat05/korcen) 2026판(MIT)·2023판(Apache 2.0) | 데이터·전처리 규칙만 JSON으로 옮김(`korcen.json`). 2023판은 2026판에서 빠진 `씨발`·`존나` 등 보충 |
| 국립국어원 우리말샘 Open API(CC BY-SA) | 뜻풀이가 "욕하여·비속하게 이르는 말"로 끝나는 일반어 61개 + 데이터로 확인한 7개(`urimalsaem.json`) |
| 팀 조정(`team.json`) | 뺀 패턴 18, 오탐 예외 74, 맥락 단어 `새끼`와 항상 막는 결합형 8, 철자 변형 24, 위협 14. 근거 수치 포함 |
| KISO KSS, LDNOOBW, 라이선스 없는 목록, AI Hub 윤리검증 | 쓰지 않음(학생 원문 외부 전송·라이선스·용도 제한) |

- 원칙(사용자 결정): 팀이 낱말을 지어내지 않음. 더하는 말은 출처나 측정 데이터에 실제로 나온 것만, 빼는 말은 겹치는 정상 문장 예와 횟수를 남김
- 뺀 패턴은 정상 문장과 겹치는 것(`보지`: 책을 보지, `세끼`: 하루 세끼 등). `바보`·`멍청이`는 비속어가 아닌 놀림말이라 넣지 않음
- 맥락 단어 `새끼`: 동물 새끼 뜻이 있어 미션 본문에 나오면 허용하되 결합형 8개는 항상 차단

### 검사 흐름 (`ExpressionPolicy`)

1. 대상은 학생이 쓴 칸(`AnswerContent.writtenTexts`)이고 칸마다 따로 검사. 원문과 "우회 보기"(전각 → 보통 글자, 한글 옆 영문 한 글자 → 글자 이름, 풀어 쓴 자모 → 글자) 두 글을 검사
2. 정규화(korcen 전처리): 주소 지우기 → 소문자 → 비슷한 글자 → 띄어쓰기 지우기
3. korcen 범주별 치환 → 오탐 예외 지우기 → 부분 일치. 한글·자모만 둔 보기는 `시1발`을 잡으려고 추가
4. `HATE`와 맥락 단어는 같은 말이 미션 본문에 나오면 제외. 연락처는 이메일 형식과 휴대전화(구분 기호·한글 숫자 정규화)
5. 위치: `AnswerService.submit`의 누락 검사 다음·되묻기 연결 검사 전. 외부 호출 없음

막지 않는 우회: 영문 자판 위치대로 친 글(`qudtls`, 정상 영문 오탐이 훨씬 많음), 말로 쓴 이메일·집 전화번호, 정상 낱말과 겹치는 욕(`졸라`: 엄마를 졸라서).

### 측정

| 데이터 | 결과 |
|---|---|
| Curse-detection-data 욕설 표시 2,044문장 | 59.8% 차단(라벨에 욕 없는 모욕·비꼼이 섞임. 명시적 욕 표본은 약 94~95%) |
| Curse 정상 표시 3,781문장 | 1.3% |
| NSMC 리뷰 50,000문장 | 2.06%(대부분 실제 욕, 정상 글 오탐 약 0.1%) |
| 데모 문장 491·학생 글 함정 약 80문장 | 0 |

측정 데이터는 성인 인터넷 글이라 초중등 답변과 다르다. 데모 문장과 학생 글 함정을 `ExpressionPolicyTest`로 고정했다. 생성·측정 스크립트와 원자료는 저장소 밖.

### 결정 (11/01~11/02)

- 외부 AI 없음. 제출 전 검수 LLM도 넣지 않음: 막을 글도 LLM으로 보내게 되어 "저장·판정 요청 없이 차단"과 어긋나고 연락처가 LLM으로 넘어감 → 후속 이슈
- 서버만 검사(단어 목록을 웹 번들에 넣지 않음)
- 초안(`answer`·`memo`)과 돌아보기 글은 검사하지 않음(초안은 학생 본인만 보고 제출에 성공하면 비워짐)

### 한계·확인 필요

- 욕 없는 모욕·비꼼·돌려 말한 성적 표현·특정 친구 놀림은 단어로 못 막음
- 낱자 `ㅗ`는 korcen 손가락 욕 패턴이라 낱자를 섞어 쓴 글이 걸림
- 초안 자동 저장·돌아보기 글에는 걸리는 말이 남을 수 있음
- 학생 자기 감정 표현("죽고 싶다")의 보호자 알림 여부는 별도 기능으로 검토 필요
- korcen의 MIT·Apache는 코드 라이선스라 단어 데이터의 출처까지 보증하지 않음

### 분류 모델 단계 (#688, 설계 #689)

단어 목록은 욕 없는 모욕·비꼼을 못 막아(위 한계) 클러스터 안 한국어 분류 모델을 다음 단계로 붙인다. 학생 글은 외부로 보내지 않는다. 계약은 [API 명세](../design/api-spec.md) 4.3.4, 호출 기준은 [아키텍처](../design/architecture.md) 1.3

- 흐름: 시도 잠금 전에 scoring 표현 분류를 불러 결과를 받아 둠 → 트랜잭션 안에서 단어 목록 통과 → 그 결과가 flagged면 `ExpressionCategory.INSULT`로 같은 422·표현 문구("고운 말로 바꿔서 다시 적어 주세요."). 응답에는 범주를 보이지 않음
- 장애 시 통과로 정한 이유: 단어 목록이 이미 앞에 있고, 모델 장애로 모든 제출이 막히면 학습 자체가 멈춘다. 모델은 놓친 것을 더 잡는 보조 단계다
- 잠금 전에 부르는 이유: `submit`은 시도 행을 잠근 트랜잭션이라 안에서 기다리면 최대 1.5초 동안 DB 연결과 잠금을 쥔다. 대가로 앞 단계(409·400·누락 422)에서 실패할 요청도 모델을 한 번 부른다. 같은 키 다시 보내기는 저장된 답을 돌려주므로 결과와 무관하다
- 로그: `attemptId`·`category`·건너뜀 사유(`TIMEOUT`·`UNAVAILABLE`·`CIRCUIT_OPEN`·`INACTIVE`·`REJECTED`)만. 원문·걸린 말·점수 없음(NFR-SEC-05)

| 항목 | 기준안 | 근거 |
|---|---|---|
| 응답 시간·서킷 | 연결 공통값 2초·응답 1.5초, `scoring-toxicity`, 재시도 없음 | 에픽 #688, architecture 1.3 공통 기준. 연결은 `InternalRestClientFactory`의 `app.internal.connect-timeout`을 그대로 씀(#692 "기존 클라이언트 패턴 재사용"). 잠금 전에 부르므로 연결을 기다려도 DB 잠금은 쥐지 않음 |
| 이름·범위 | `tox-` 접두어, scope `answer-filter` | 에픽 #688 |
| 칸 수 | 1~20개, 넘으면 앞 20칸만 | 논술 4칸, 풀이 단계도 보통 몇 개 |
| 글 길이 | 모든 칸 합계 1,500자, 넘으면 칸 순서대로 앞 1,500자만 검사 | learning에 답 길이 상한이 없음. 11/16 측정(창 128, CPU 1개): 1,000자 0.77초·1,500자 1.12초·2,000자 1.55초(응답 1.5초 넘음), 운영 scoring CPU limit 1개(`scoring-service.json`). AI Hub 초3~6 글 중 1,500자 넘는 비율 논술형 0.6%(8,023편, 1,000자면 16.9%)·서술형 0%·에세이 0%. 넘을 때 건너뛰면 글을 늘려 검사를 피할 수 있어 잘라서 검사 |
| 창·마감 | 128토큰 창·겹침 32, scoring은 처리 1.3초 넘으면 멈추고 503 | 학습 데이터(K-MHaS·BEEP!) 95%가 100자 미만이라 학습 길이 128과 창을 맞춤, 창 길이에 따른 속도 차이는 거의 없음. learning이 1.5초에 끊은 뒤 버려질 계산으로 다음 요청이 기다리지 않게 |
| 사용량 | 이벤트 없음, 지표(호출·flagged·건너뜀 사유·지연)만 | #691 본문(LLM 아님, 토큰 단가 없음). core `callType`은 늘리지 않음 |
| 임계값 | 꼭 통과할 글(데모 시드·웹 데모·`ExpressionPolicyTest` 통과 문장, 11/18 정책으로 "바보야"를 빼 389개) 오탐 0, 단어 목록이 통과시킨 검증 정상 글 추가 오탐 1% 이하에서 F1 최대 → 지금 모델 int8 0.99(채널별, scoring처럼 글 하나씩 잼). 11/17 첫 모델은 int8 0.95·fp32 0.97 | 에픽 기준안, 담당자 확정(#690 지침, 2026-11-17). #205의 "데모 491"은 추출 스크립트가 저장소 밖이라 같은 방식으로 다시 뽑음. 결과 [eval_tox.md](../../ml/tox/results/eval_tox.md) |

- 칸 수·글 길이·창·마감·잠금 전 호출은 이슈·에픽에 없어 담당자가 정한 기준안이다. 길이·창·마감은 11/16 측정(분류 머리 학습 전 `beomi/KcELECTRA-base`, 작업 공간 CPU 1개 스레드)이라 #691에서 실제 Pod로, M2와 CPU를 나눠 쓸 때도 다시 잰다. 메모리는 모델 로딩 약 +300MiB·추론 중 약 +300MiB로 limit 2Gi에 빠듯할 수 있어 같이 확인 → 다시 잰 값은 아래 로컬 확인 줄 끝
- 학습 데이터 후보(#690): 학습 K-MHaS·Korean HateSpeech(BEEP!)(CC BY-SA 4.0), 평가 APEACH(CC BY-SA 4.0), 기본 모델 `beomi/KcELECTRA-base`(MIT). 11/19 지금 모델은 `monologg/koelectra-small-v3-discriminator`(Apache 2.0, GitHub `monologg/KoELECTRA` LICENSE 원문, HF 카드엔 표기 없음)에 Claude가 지은 아이 말투 문장 691개를 더함(NFR-DAT-03 예외 #887, 아래). KOLD(라이선스 표기 없음)·Korean UnSmile(상업 사용 문의 필요)은 제외. BEEP!는 저장소 LICENSE 원문, 나머지는 HF 데이터 카드로 확인(11/16). KOLD 저장소에는 LICENSE 파일이 없음
- 12/7 데모에 넣는 것으로 진행. CC BY-SA는 에픽 제외 기준(비상업 전용·변경 금지·출처 불명)에 해당하지 않아 쓰며, 출처는 모델 문서에 표시하고 원자료·고친 데이터는 커밋·배포하지 않음
- 학습·평가(#690, 2026-11-17): `beomi/KcELECTRA-base` 3에폭(RunPod 4090, 4분 20초). 시험(K-MHaS)에서 단어 목록만 29.3% → int8 0.95 모델을 붙이면 71.7% 잡음(단어 목록이 놓친 막을 글의 59.9%), 정상 추가 오탐 1.33%(검증 0.93%). APEACH 25.9% → 45.1%. 꼭 통과할 글 390개 오탐 0, Claude가 지은 아이 말투 정상 문장 40개 오탐 0·욕 없는 모욕 10개 중 4개 잡음
- 지연·int8 결정(#690): CPU 1코어 p95 1,500자 fp32 1.62초(포드)·2.32초(개발 PC)로 처리 마감 1.3초를 넘고 int8은 0.55초·1.07초. 합계 1,500자는 그대로 두고 scoring이 불러올 때 Linear 채널별 int8로 바꾼다(fp32·0.97보다 시험 재현율 0.82%p 손해, 추가 오탐 기준은 같음. 같은 날 오전 층 전체 한 눈금 방식은 5.2%p였고, int8 확률이 같이 계산한 글에 따라 달라져 평가를 scoring처럼 글 하나씩으로 바꿈). #691에서 운영 Pod로 다시 재서 fp32가 마감 안이면 `train_info.json`만 fp32·0.97로 되돌린다
- 모델 교체(#690 후속, 2026-11-19): 첫 모델이 아이 말투 모욕을 잘 못 잡아(Claude가 지은 문장 100개 중 단어 목록과 합쳐 34개) 아이 문장 재학습·작은 모델·평균·증류를 비교했고, **증류 다**(KoELECTRA-small 학생이 아이 문장 ×3으로 재학습한 KcELECTRA-base에게 배움, `tox-koelectra-small` 1.0-1119)를 쓴다. int8 0.99에서 아이 모욕 76/100·아이 정상 150개 오탐 0·실제 초5·6 답(AI Hub 71818 서술형 16,385개, 원문 저장 안 함) 오탐 0·꼭 통과 389개 오탐 0, 1,200자 p95 99ms(첫 모델 767ms, 같은 작업 공간). 대신 어른 시험(K-MHaS) 단어 목록과 합쳐 66.79%(첫 모델 71.6%)·APEACH F1 0.507(0.574)로 판정 기준4·5 미달 → 실제 아이 데이터로 고도화. 모양만 바꾼 아이 모욕은 114/351만 잡아, 임계값 0.99로 쓰고 놓친 말은 신고로 처리한다(팀장 결정 2026-11-19). 같은 설정이어도 학습마다 결과가 흔들려(아이 모욕 69~77) `train.py`에 결정적 학습을 넣고 같은 포드에서 두 번 학습해 가중치가 같음을 확인했다. 후보 표·기준은 [eval_tox.md](../../ml/tox/results/eval_tox.md) "11/19 모델 교체"
- 로컬 확인(#690·#691·#692, 2026-11-19, compose `e2e.env`): MinIO 업로드(파일 5개 SHA-256) → 사전 검사 `FILES_AND_METADATA_VERIFIED` → 등록·승인·활성화 → `/internal/toxicity/checks` 정상 `flagged:false`·모욕 `true`. M2 서술 3.0-1112b·논술 3.1-1112b를 같이 켜도 M2 채점 정상. M2 채점과 같이 돌 때 1,200자 tox 요청은 PC에서 p95 569ms(혼자 375ms, HTTP 포함)로 마감 1.3초 안이며 운영 Pod 값은 배포 때 다시 잰다 → 2026-11-24 운영 A scoring Pod에서 다시 잼([infra 9.26.3](infra.md#9263-927-a-칸-결과) #691 행): 1,500자 1칸 혼자 p95 332ms, M2와 같이 p95 1,061ms(마감 1.3초 안), 메모리 522Mi → 최대 591Mi(limit 2Gi)
- 한계: 학습 데이터가 성인 뉴스 댓글이라 초등 답과 말투가 다르다. 미션 본문에 나온 말을 허용하는 규칙(`HATE`·맥락 단어)이 모델에는 없어 차별을 다루는 미션에서 오탐이 날 수 있다. 합계 1,500자 뒤의 글과 21번째 칸부터는 모델이 보지 않는다. 동시 요청이 몰리면 게이트에서 기다리다 통과될 수 있다. 장애 중에는 단어 목록만 적용된다. 11/19 모델: 아이 말투 숫자는 Claude가 지은 문장으로 잰 것이라 부풀었을 수 있고(실제 아이 모욕 데이터 없음), 욕과 같은 글자가 든 정상 문장("시바새끼도 귀여워")을 막을 수 있다. 앞 단계 단어 목록이 "새끼"가 든 정상 문장("새끼돼지가 귀엽다")을 막는 것은 원래부터이며 예외 보완은 나중 할 일이다

#### learning 연동 구현 (#692, 2026-11-18)

- `answer/client/ToxicityClient`: `InternalRestClientFactory.create("scoring", 1.5초)`·`aiCircuitBreaker("scoring-toxicity")`를 그대로 쓰고 예외를 밖으로 던지지 않는다. 결과는 `Flagged`·`Clean(review)`·`Skipped(사유)` 셋
- `AnswerService.submit`: `@Transactional`을 빼고 분류를 먼저 부른 뒤 `TransactionTemplate` 안에서 기존 처리(시도 잠금 → 검사 → 저장)를 한다. 단어 목록이 먼저이고, 통과한 글이 `Flagged`면 `INSULT`로 422
- 설정: `app.services.scoring`(`SCORING_URL`)·`app.toxicity.read-timeout: 1500ms`·`app.toxicity.enabled`(`TOXICITY_ENABLED`, 기본 true). compose·local·prod 값에 `SCORING_URL`과 learning egress `scoring-service:8001`을 넣었다. scoring ingress는 #691에서 반영
- 시험: `ToxicityClientTest`(WireMock: 걸림·통과·`active:false`·5xx·4xx·계약 밖 응답·시간 초과·연결 실패·서킷 열림·칸과 글자 자르기), `AnswerServiceTest`(최초·보완 답 걸림, 사유별 통과와 로그, 보내는 칸), `AnswerConcurrencyTest`(느린 분류를 트랜잭션 밖에서 동시에 기다림)

이슈 본문·위 기준과 다른 점:

- `app.toxicity.enabled`를 더했다. 전체 컨텍스트 시험이 없는 scoring 주소로 연결을 시도하지 않게 시험 기본값을 false로 두는 것이 이슈의 "시험 공통 기본값"이다. 운영에서는 모델을 잠시 끌 때도 쓴다. 끈 상태는 사유 `DISABLED`이고 장애가 아니라 제출마다 로그를 남기지 않는다
- 1,500자는 코드포인트로 센다. scoring(Python `len`)과 같게 하고 이모지가 반쪽으로 잘려 400이 되지 않게 하려는 것이다. 잘린 앞부분이 공백뿐이면 그 칸은 보내지 않는다
- 지표(호출·flagged·건너뜀 사유·지연)는 #692에서 따로 만들지 않았다. 호출 수·지연은 Java agent의 HTTP 클라이언트 지표로 본다. 판정 결과(flagged·review·clean·검사 안 됨)는 #984에서 OTel 카운터로 더했다(아래 "운영 지표 구현"). 건너뜀 사유는 지금도 로그로만 본다
- `review`는 읽기만 한다. 표현 검토 대기 등록은 #727(아래 재학습 자동화 절)
- 로컬 compose E2E(2026-11-19, 모델 `tox-koelectra-small` 1.0-1119): learning 답 제출 API에 core가 넘기는 헤더로 보냄(학생 로그인·core 게이트웨이는 거치지 않음). 욕 없는 모욕 답 422(로그 `category=INSULT`) 48ms, 보통 답 201 59ms, scoring을 멈춘 채 모욕 답 201(1,555ms, 응답 마감 근처까지 기다림)

### 재학습 자동화 (#688, 설계 #725)

"표현 필터가 최신 비속어를 처리할 수 있나"라는 질문에서 시작. 위 분류 모델은 공개 데이터(성인 뉴스 댓글)로 한 번 학습한 것이라 서비스에서 새로 나오는 비속어·공격적인 글을 따라가지 못한다. 서비스 글을 모아 다시 학습하고 등록까지 자동으로 하는 루프를 둔다. 계약은 [API 명세](../design/api-spec.md) 4.1.5·4.3.4·5.2(재학습 자동 등록), 저장은 [ERD](../design/erd.md) 4.3.2, 흐름은 [시퀀스](../design/sequence-diagram.md) 9.1, 실행은 [아키텍처](../design/architecture.md) 4.4

```
경계 답변·신고 공유물 → 라벨(자동 + 운영자) → 주 1회 CronJob → 새 라벨 200건 이상이면 이어 학습
→ 활성 모델과 비교·추천 태그 → S3 업로드 → REGISTERED 자동 등록 → 운영자 승인·활성화 → scoring 교체
```

| 항목 | 결정·기준안 | 근거 |
|---|---|---|
| 데이터 | 이미 저장되는 글만: 경계 구간이라 통과한 답변(`GRAY_ZONE`), 신고 숨김 공유물(`COMMUNITY_REPORT`). 막힌 원문·모델 점수는 저장하지 않음 | 사용자 결정 11/17. #205·#688의 원문·점수 미기록(NFR-SEC-05) 유지 |
| 라벨 | 신고 공유물은 운영 처리 결과로 자동(`REMOVED` → 막을 글, `VISIBLE` → 정상), 경계 답변은 운영자(FN-ADM-24) | FN-RET-04 처리가 이미 사람 판단이라 다시 라벨하지 않음 |
| 경계 구간 | `review_threshold`: 검증용 정상 문장 중 경계 구간에 드는 비율 5% 이하(기준안) | 사용자 결정 11/17. 운영자 라벨 부담 제한 |
| 재학습 조건 | CronJob 주 1회, 지난 학습 뒤 새 라벨 200건 이상(기준안) | 사용자 결정 11/17. 적은 데이터로 자주 학습하면 결과가 흔들림 |
| 학습 위치 | 클러스터 안 CPU, 현재 활성 모델에서 이어 학습 + 공개 데이터 일부 섞기 | 학생 글은 AWS 밖 반출 불가라 RunPod(M2·M1·설명 sLLM 학습 위치) 불가. 클러스터 안 GPU는 두지 않음(설명 sLLM 결정과 같은 이유: GPU 할당량 대기 위험, [기획 4절](planning.md#4-설명-sllm-데모-범위-재포함-473-1110)) |
| 자동 범위 | `REGISTERED` 등록까지 자동, 활성화는 사람 | 사용자 결정 11/17, NFR-AIQ-05(자동 품질 합격선 없음) |
| 추천 태그 | 후보·활성 모델을 같은 평가 세트(APEACH, 꼭 통과할 글 389개(#690 `eval.py`: 데모 시드·웹 데모·`ExpressionPolicyTest` 통과 문장, 11/18 "바보야" 제외), 최근 라벨 홀드아웃)로 비교. 기준안: 데모·함정 오탐 0 AND 홀드아웃 F1이 활성보다 높음 AND APEACH F1 하락 1%p 이하 → `RECOMMENDED`, 아니면 `NOT_RECOMMENDED`와 걸린 조건 | 사용자 결정 11/17("어떤 모델이 나은지 태그로 추천"). 참고 정보라 활성화 조건이 아님 |
| 자동 등록 기록자 | 로그인·활성화 권한 없는 시드 계정 `mlops-pipeline` | `audit_log.actor_user_id`가 NOT NULL FK(core V5)라 사람 아닌 등록자를 넣을 계정이 필요. 사용자 결정 11/17 |
| 학습 데이터 보관 | Job의 emptyDir에만, 끝나면 삭제. 등록 기록에는 건수·해시만 | 탈퇴·삭제 학생 원문이 학습 데이터 사본으로 남지 않게(P09) |
| 다음 실행 기준 | S3 `models/tox-retrain/last.json`의 `labelsUntil` | core 내부 snapshot은 평가 근거를 전파하지 않음(api-spec 5.2). DB를 늘리지 않음 |
| 공개 데이터 경로 | S3 모델 버킷 `datasets/tox-retrain/public-v1/`(비공개, 재학습 작업은 읽기만). 공개 데이터는 K-MHaS·BEEP! 학습·검증과 평가용 APEACH만이고 아이 말투 문장(`kid_train`, Claude 작성)은 넣지 않는다. 함께 두는 것: 검증 글의 단어 목록 결과, 아래 꼭 통과할 글 고정본, 파일별 SHA-256 `manifest.json` | 담당자 결정 2026-11-23(#729, 설계에 없던 값). `models/` 밖이라 #730에서 읽기·쓰기 권한을 나눌 수 있음. 생성형 AI 문장 제외는 NFR-DAT-03(#887) |
| 꼭 통과할 글 고정 | 389개(데모 241·웹 97·함정 51)를 `must_pass.json`으로 얼려 위 묶음에 둔다. 웹 데모 문장은 #837(`da8f322c`) 직전 커밋에서 꺼낸 것 | 담당자 결정 2026-11-23. #837은 중복 목업 정리라 지워진 2문장도 정상 문장이다. 지금 저장소에서 뽑으면 387개라 평가 세트가 달라진다 |

#### 이슈 본문과 달라진 점

- 추천 태그 위치: 이슈는 `evalResult.recommendation`이라 적었으나, 등록 계약상 평가 근거는 `evaluation`으로 받아 `evalResult.evidence`에 저장한다(api-spec 5.2). 그래서 `evaluation.recommendation`으로 받고 `evalResult.evidence.recommendation`에 둔다
- P07 개정: 운영자가 학생 원문을 볼 수 있는 범위가 "신고·문의 연결 시도"뿐이었다. 경계 답변 라벨을 위해 "표현 검토 대기 답변"을 더하고, 학생 이름·ID 없이 글만 보이며 열람·라벨마다 감사 기록을 남기게 했다(functional-spec 1.1·1.4)
- 자동 라벨의 라벨한 사람: core의 moderation 반영(`CommunityModerationService.apply`)은 `SYSTEM` 호출이고 다시 보내질 수 있어 운영자 ID가 없다. 자동 라벨은 `labeled_by` null로 두고, 운영자가 직접 라벨한 행은 덮어쓰지 않는다
- 학생 삭제: learning은 FK를 NO ACTION으로 두고 지우는 순서를 정하는 방식이라(4.3.1) cascade 대신 답변보다 먼저 지운다

#### 한계·확인 필요

- 모델이 경계 구간에도 넣지 않고 신고도 없는 신조어는 모이지 않는다. 단어 목록(`answer-filter`) 갱신은 이 루프 밖이다
- 이어 학습을 반복하면 예전에 배운 것을 잊을 수 있다. 공개 데이터를 섞고 APEACH 하락 조건으로 확인한다. 섞는 비율은 #729에서 기준안(새 라벨의 3배)을 그대로 썼다. 실제 라벨로 다시 본다
- 경계 답변은 운영자 라벨이 쌓여야 쓸 수 있어, 라벨이 없으면 재학습이 돌지 않는다(주기마다 성공 종료)
- CPU 학습 시간·메모리는 #729에서 실측했다(아래 구현 기록). CronJob을 둘 노드는 #730에서 정한다 → #730(2026-11-26)에서 Karpenter burst 노드(`workload=application-burst`)로 정함(infra 9.35)
- 모델 개선 이용 고지(#732, 사용자 결정 2026-11-22): 개인정보 처리방침 1.1 9.③이 "입력 정보를 인공지능 모델 학습에 이용하지 않음"이라 재학습과 충돌했다. core V54로 처리방침 1.2·법정대리인 동의서 1.1(둘 다 필수, 2026-11-23 시행)을 게시해 처리 목적·항목·보유 기간에 표현 분류 모델 개선을 넣고 9.③은 외부 생성형 AI에 한정했다. 기존 학부모·자녀는 다시 동의해야 이용 가능. 필수 동의라 재학습 데이터 범위(#727)는 바꾸지 않는다. 경위는 [인증·계정 보고서](auth-account.md) 8절
- 확인 필요: Job 실패 경보의 지표 출처(kube-state-metrics 유무) → #730 → #730에서 kube-state-metrics 곁 컨테이너로 정함(infra 9.35)
- 구현: scoring `review` #726, learning 검토 대기·내보내기 #727, core·web 라벨링·자동 등록·추천 태그 #728, `ml/tox` 재학습 #729, CronJob·네트워크 #730

#### learning 표현 검토 대기 구현 (#727, 2026-11-20)

- 저장: learning V24 `expression_review`(ERD 4.3.2·6장). 답변 원문은 복사하지 않고 `answer`를 가리킨다. 막힌 답변·모델 점수는 저장하지 않는다
- 코드(class-diagram 4.1 이름 그대로): `answer/service/ExpressionReviewService`(`recordGrayZone`·`recordReported`·`autoLabel`·`list`·`label`·`labelCount`·`export`·`deleteByStudent`), `answer/repository/ExpressionReviewRepository`·`ExpressionReviewMapper`(+ XML), 컨트롤러 `AdminExpressionReviewController`(ADMIN + `X-User-Id`, core #728 프록시)·`ExpressionReviewExportController`(ops 토큰 `SYSTEM`, `InternalCallerPolicy` ops에 `/internal/expression-reviews/**`)
- 경계 구간: `ToxicityClient`가 scoring 응답 모델을 `name:version`으로 받아 `ToxicityVerdict.Clean(review, modelVersion)`에 담는다. `AnswerService.submit`이 답변·판정을 저장한 뒤 같은 트랜잭션에서 `review:true`이면 `GRAY_ZONE` 행을 넣는다(sequence 3.1). 같은 키 다시 보내기는 저장된 답을 돌려줘 행이 늘지 않고, UK `(answer_id, source)`도 막는다
- 신고 공유물: 기존 `CommunityService.moderate` 안에서 `HIDDEN_REPORT`가 되면 행 추가, 처음 `REMOVED`가 되면 `OFFENSIVE`, `HIDDEN_REPORT`에서 다시 공개되면 `CLEAN`. 자동 라벨은 `labeled_by` null이고, 운영자가 직접 라벨한 행과 이미 같은 라벨인 행은 그대로 둔다
- 학생 삭제: `StudentDeletionService`가 시도·답변보다 먼저 `deleteByStudent`(FK NO ACTION)
- 로그: 출처·라벨·건수만(`표현 검토 대기 추가 source=…`, `표현 검토 자동 라벨 …`, `표현 검토 라벨 label=…`, `표현 검토 내보내기 count=…`). 검토 대기 건수는 지표로 내지 않고 로그로 본다(learning 사용자 지표는 #984 판정 카운터뿐)
- 새 라벨 수(#907, 2026-11-23): 건수와 가장 늦은 라벨 시각을 `SELECT count(*), max(labeled_at)` 한 문장으로 읽는다. 두 문장이면(READ COMMITTED) 그사이 커밋된 라벨이 시각에만 들어간다. #729 분석: 내보내기 뒤 늦게 커밋된 이른 시각 라벨은 한 문장으로도 남음(`labeled_at`이 `until` 이하라 내보내기에서도 다음 `since` 뒤에서도 빠짐)
- 계약: `contracts/openapi/learning-service.yaml` 1.5.0에 4개 경로. `ExpressionReviewApiTest`가 실제 응답을 남기고 `scripts/validate_learning_expression_review_contracts.py`가 스키마와 학생·답변 ID가 없는지 확인(ci-contracts learning-contracts)
- 시험: `ExpressionReviewApiTest`(목록 순서·필터·글 잇기·400·403, 라벨 덮어쓰기·404·400, 새 라벨 수·내보내기 since 초과·until 이하·SKIP 제외·1,500자 자름·400·403), `AnswerServiceTest`(경계 구간만 한 번, 보통·검사 안 됨·막힘은 없음, 로그에 ID 없음), `CommunityTest`(신고 숨김·자동 라벨·반복·직접 라벨 유지), `StudentDeletionTest`(표 목록에 추가), `ToxicityClientTest`(모델 `name:version`)

이슈 본문과 다른 점:

- 자동 라벨의 `labeled_by`: 이슈는 "처리한 운영자"였으나 설계(api-spec 4.1.5)·이슈 댓글대로 null. core 반영 호출이 `SYSTEM`이라 운영자 ID가 없다
- "답변 파기 시 함께 삭제": cascade가 아니라 답변보다 먼저 같은 트랜잭션에서 지운다(ERD 4.3.1과 같은 방식, 이슈 댓글)
- 설계에 없어 정한 것(사용자 확인 2026-11-20): 같은 신고 처리 반영이 다시 와도 라벨 시각을 바꾸지 않음(재학습 새 라벨로 다시 세지 않게), 내보내기 `until`은 필수(같은 범위면 같은 결과). `since`는 "이후"를 초과로 읽음
- 이미 신고로 숨겨져 있던 공유물(V24 전)은 행이 없다가, 처리되면 라벨과 함께 행이 생긴다

#### 재학습 작업 구현 (#729, 2026-11-23)

- **운영 실행은 CronJob(#730) 준비 뒤.** #887에서 기능명세 NFR-DAT-03 예외로 정했다(2026-11-23). 지금 활성 모델 1.0-1119는 Claude가 쓴 아이 말투 문장으로 배운 모델이고 이어 학습한 모델도 그것을 이어받는다. 이 구현은 활성 모델을 따라가므로 아이 말투 문장 없이 처음부터 학습한 모델로 바꿔도(그때 예외가 없어짐) 코드는 그대로다 → #730(2026-11-26)으로 운영 CronJob·권한·이미지·경보를 넣음. 예약 실행은 꺼 두고 수동 실행 1회는 라벨 0건이라 건너뜀(infra 9.35)
- 코드: `ml/tox/scripts/retrain.py`(진입점), `ml/tox/Dockerfile`(CPU torch, uid 10001, 빌드 기준은 저장소 루트), `ml/tox/tests/test_retrain.py`. 학습·평가는 기존 `train.py`·`eval.py`(`score_texts`)·`wordlist.py`(`pick`)·`quant.py`를 쓴다
- 새 모델 `train_info.json`: `data`는 이번 학습 자료만(K-MHaS·BEEP! 건수, 서비스 라벨 건수·해시), `dataSha256`은 라벨·학습·홀드아웃·공개 묶음 해시. 출발 모델의 자료 설명은 이어받지 않고, 계보에 아이 말투 문장 학습이 있으면 `initFrom.kidWrittenLineage`에 내력만 남긴다(#887)
- 순서: `last.json`의 `labelsUntil` → 새 라벨 수(200건 미만이면 종료 코드 0) → 내보내기 → 활성 모델·public-v1 받기(해시 대조) → 이어 학습 → `threshold`·`review_threshold`를 다시 계산해 `train_info.json`에 → 비교·추천 태그 → 업로드(파일마다 전체 SHA-256 PUT, HEAD `FULL_OBJECT`) → 자동 등록 → 성공했을 때만 `last.json`
- 호출: learning·core의 내부 API 4개만(`label-count`·`export`·`model-versions/active`·`model-versions`). DB·다른 서비스 코드에는 닿지 않는다. 토큰은 보내는 쪽 규칙대로 환경 변수 `INTERNAL_TOKEN`에 ops 토큰 값(architecture 2.2)
- 종료 코드: 0 성공·건너뜀·409, 10 설정, 11 `last.json` 읽기, 12 라벨 수, 13 내보내기, 14 활성 모델, 15 데이터, 16 학습, 17 평가, 18 업로드, 19 등록, 20 `last.json` 쓰기, 21 중단, 22 그 밖
- 작업이 남기는 로그는 단계·걸린 초·건수·버전·오류 종류만(평가 때 transformers·torch 경고는 stderr에 나오며 글·점수 없음). 학습 프로세스 출력(에폭별 점수)은 버리고 토큰·AWS 자격 증명도 넘기지 않는다

실제로 쓴 값(이슈 #729 "확인 필요"):

| 항목 | 쓴 값 | 근거 |
|---|---|---|
| 새 라벨 | 200건 이상 | 기준안 |
| 공개 데이터 | 새 라벨 수의 3배(200건이면 600건), K-MHaS·BEEP! 학습 86,095줄에서 범위마다 정해진 무작위 | 기준안 |
| 홀드아웃 | 라벨 시각이 늦은 20%(올림, 200건이면 40건) | 기준안 |
| 에폭 | 2(그중 검증 F1이 높은 에폭 저장) | 기준안 1~2. CPU 2개로 전체 약 10~14분(세 번 실측)이라 줄이지 않음 |
| 추천 | 꼭 통과 389개 오탐 0 AND 홀드아웃 F1이 활성보다 큼 AND APEACH F1 하락 0.01 이하 | 기준안 |
| 경계 구간 | 검증 정상 글 중 `[review_threshold, threshold)`가 5% 이하인 가장 낮은 값(0.01 간격) | 기준안 |

이슈 본문과 다른 점(설계를 따름):

- 추천 태그는 `evaluation.recommendation`으로 보내 `evalResult.evidence.recommendation`에 저장된다(api-spec 5.2.3)
- 평가 세트는 이슈의 "데모 491·함정 약 80"이 아니라 꼭 통과할 글 389개 고정본·APEACH·홀드아웃
- 다음 실행 기준은 S3 `models/tox-retrain/last.json`의 `labelsUntil`

설계에 없어 구현하며 정한 것(리뷰 때 확인 부탁. 데이터 경로·389 고정은 위 표의 담당자 결정):

- 후보·활성 비교도 서비스 조건(활성 모델의 `quantization`, 글 하나씩·창 8개씩, 각자 자기 임계값, 모델만)으로 잰다. 설계는 임계값을 그 조건으로 고른다고만 적고(api-spec 5.2, 위 임계값 표) 비교 조건은 따로 적지 않았다
- 모델 이름은 활성 모델과 같게(다른 이름을 켜면 활성 2개로 scoring 503), 버전 `yyyyMMdd-HHmm`의 시각은 KST(CronJob 시간대)
- `until`은 라벨 수 응답의 `latestLabeledAt`을 그대로 쓴다(작업 시계와 무관)
- 홀드아웃·검증·APEACH·꼭 통과할 글과 같은 글은 학습에서 뺀다. 공개 묶음에 `kid-written` 줄이 있거나 389개 고정본이 저장소 것과 다르면 멈춘다
- 학습률·배치는 `train.py` 기본값(2e-5·32), `OMP_NUM_THREADS` 기본 2
- 조건에 맞는 임계값이 없으면 기존 스크립트처럼 실패로 끝내고 등록하지 않는다. 409는 종료 코드 0이지만 `last.json`은 바꾸지 않는다
- 업로드는 이미지에 AWS CLI 대신 boto3 `put_object`(같은 PutObject, `upload_file` 안 씀). 인자는 scoring.md 6.3과 같고 재시도 없음. `--expected-bucket-owner`는 `S3_BUCKET_OWNER`를 줄 때 붙으므로 운영에서는 #730이 넣는다 → #730 차트가 `S3_BUCKET_OWNER`를 넣음

로컬 확인(2026-11-23, compose e2e·MinIO·재학습 이미지, 실제 AWS·EKS 아님):

- **로컬 확인 라벨 = K-MHaS test 200, 사람이 쓴 글.** 합성 학생 행에 시드 729 무작위로 넣고 실제 라벨 그대로 core 관리자 API로 라벨(막을 글 99·정상 101, 49.5:50.5. 시험셋 전체는 46.0:54.0)
- 199건(99·100): 1)에서 종료 코드 0, S3·등록부 변화 없음
- 200건: 1)~6) 끝까지, `tox-koelectra-small` `20261123-0015` `REGISTERED`·`NOT_RECOMMENDED`(홀드아웃 F1 0.6250, 활성 0.6667). 관리자 화면에서 "승인 대기"·"비추천"·근거 확인. 활성화하지 않음
- 자체 점검 반영 뒤 같은 200건으로 1)~6)을 두 번 더(`20261123-0052`, 최종 코드 `20261123-0108`): 가중치·지표·태그가 첫 실행과 같고 `train_info.json`에 "팀 작성" 없음. 지난 기준을 못 본 것처럼만 바꿔 돌림
- 다시 실행하면 `labelsUntil` 뒤 0건으로 종료 코드 0. 학습 중 SIGTERM이면 종료 코드 21, 임시 폴더 남지 않음
- 시험: `uv run pytest` 115개 통과(재학습 93개 포함: 추천 규칙, 200/199, 내보내기 형식, 업로드 실패 시 등록 안 함, 단계별 종료 코드), `ruff check`·`format --check` 통과
- 로그·감사·등록 기록에 라벨 글(6자 이상 196개)·학생 ID·ops 토큰 0건
- 이 후보는 K-MHaS test로 재지 않았다(일부가 학습·홀드아웃에 들어가 부풀어 보임)
- 시간·메모리: CPU 2개에서 587·854·774초, 첫 실행의 컨테이너 최고 2,469MiB([eval_tox.md](../../ml/tox/results/eval_tox.md) "재학습 실측")

남은 것·한계:

- 운영 실행·CronJob·권한·이미지 배포(#730). #887은 기능명세 NFR-DAT-03 예외로 결정(2026-11-23). 첫 실행에 `last.json`이 없을 때 S3가 404를 주려면 `s3:ListBucket`이 필요하다(없으면 403이라 종료 코드 11) → #730(2026-11-26)으로 운영 CronJob·권한·이미지·경보를 넣음. 예약 실행은 꺼 두고 수동 실행 1회는 라벨 0건이라 건너뜀(infra 9.35)
- #907 5번(`label-count`의 count·latest 두 조회): 재학습은 `until = latestLabeledAt`으로 내보내기를 받아 두 조회 사이에 커밋된 라벨도 학습에 들어간다(건수만 더 많음). 그사이 삭제되면 count > 0·latest null이라 종료 코드 12로 끝난다. `labeled_at`이 `until`보다 이른데 내보내기 뒤에 커밋된 라벨은 다음 `since`에서 빠질 수 있고, 이것은 한 문장 조회로도 남는다
- public-v1은 운영 S3에 아직 없다. `ExpressionPolicy`가 바뀌면 `wordlist_flags.json`을 다시 뽑아 새 버전 경로로 올려야 한다 → 2026-11-27 A models 버킷에 올렸지만(6개 파일, sha256 일치, #730) A 버킷은 12/1~12/2에 지웠고, B(운영)에 있는지는 확인하지 않았다. 재학습 예약을 켜기 전에 B에 올리고 sha256을 확인한다
- 등록 뒤 `last.json` 쓰기만 실패하면 다음 주기에 같은 라벨로 한 번 더 등록된다. 업로드 뒤 등록이 실패하면 객체는 남는다(scoring.md 6.3)
- 홀드아웃이 최소 40개(200건의 20%)라 한두 문장으로 추천이 갈릴 수 있다(로컬 확인의 비추천도 막을 글 22개 중 1개 차이). 기준안 조정은 운영 데이터를 보고 판단한다. APEACH·389개는 매번 같은 세트라 반복하면 그 세트에 치우칠 수 있다

#### 운영 지표 구현 (#984, 2026-11-24)

MLOps 점검(develop `564940e2`)에서 운영 모니터링이 ❌였다. 모델을 바꾼 뒤 막은 비율이 바뀌거나 scoring 장애로 검사 없이 통과(fail-open)가 늘어도 알 수 없었다. 목표는 "판정 비율을 모델 버전별로 볼 수 있음"(🔶)까지. 설계는 [아키텍처](../design/architecture.md) 4.6. API 변경 없음(내부 지표·대시보드만)

| 항목 | 값 |
|---|---|
| 지표 | OTel 카운터 `expression.toxicity.checks`(단위 `{check}`, meter `com.sagomungchi.learning.answer`) → Prometheus `expression_toxicity_checks_total{exported_job="learning-service"}` |
| `result` | `flagged`(막힘)·`review`(통과, 경계 구간)·`clean`(통과)·`unchecked`(시간 초과·5xx·연결 실패·서킷 열림·활성 모델 없음·계약 밖 응답) |
| `model` | 판단한 모델 `name:version`. `unchecked`면 없음 |
| 세지 않음 | `app.toxicity.enabled=false`(DISABLED), 보낼 칸 없음(scoring을 부르지 않음) |
| 넣지 않음 | 원문·점수·학생 ID·attemptId(NFR-SEC-05). 속성은 위 두 키뿐 |
| 대시보드 | observability chart `dashboards/expression-toxicity.json`(uid `expression-toxicity`, "표현 분류 판정"). `grafana.dashboards.enabled`(기본 꺼짐, local·prod 켬)이면 ConfigMap `grafana-dashboards`를 provider(`/etc/grafana/provisioning/dashboards`)와 JSON(`/etc/grafana/dashboards`)으로 마운트. 파일 provider가 60초마다 다시 읽어 Pod 재시작 없이 반영 |

패널(datasource `prometheus`):

- 막은 비율(모델별): `flagged / (flagged+review+clean)`를 `sum by (model)`로. 0건인 모델은 선이 끊기지 않게 0으로 채움
- 경계 구간 비율(모델별): 위와 같고 `review`
- 검사 안 됨 비율: `unchecked / 전체`(모델 없음)
- 판정 건수: `sum by (result, model) (increase(...))` 누적 막대

구현:

| 위치 | 바뀐 것 |
|---|---|
| `ToxicityClient` | 판정마다 카운터 기록. `Flagged`가 모델 `name:version`을 갖게 바꿈(전에는 모델 정보 없음). Meter는 core `LlmCostMetrics`처럼 `GlobalOpenTelemetry` 기본값(agent 없으면 no-op) |
| `AnswerService` | `Flagged` 판정 분기만 `is` 검사로(동작 같음) |
| `build.gradle.kts` | `opentelemetry-api`, 시험에 `opentelemetry-sdk-testing`(Boot BOM 버전, core와 같음) |
| observability chart | `grafana.dashboards.enabled`, `grafana-dashboards` ConfigMap, Grafana 볼륨 2개 |
| `operational-alerts/verify_chart.py` | 기준 commit 비교에서 대시보드를 끄고 렌더, local·prod 렌더에 대시보드 ConfigMap·마운트·쿼리 지표 이름 단언 |

시험·확인:

- `ToxicityClientTest`(WireMock + `InMemoryMetricReader`): 4종 `result`·`model` 값, `unchecked`에 `model` 없음, 속성 키가 `result`·`model`뿐, DISABLED·빈 칸은 기록 없음. learning `./gradlew test bootJar` 725개(건너뜀 3) 통과
- chart: Helm 4.3.1 `lint --strict`(기본·local·prod), `verify_chart.py` 대시보드 단언 PASS, 기존 Docker 경보 시험(Grafana 13.3.0 provisioning 포함) 통과. 단, `verify_chart.py`는 develop에서 이미 #910의 trace processor 이름(`transform/trace_urls`)과 app-service 이미지 schema를 따라가지 못해 그 두 블록을 뺀 임시 사본으로 돌렸다(이 이슈 밖) → 원본 스크립트는 #996에서 고침(infra 9.24)
- local(2026-11-24, compose, kind 아님): learning(이 브랜치 이미지 + OTel Java agent(app-service chart와 같은 이미지), `OTEL_METRIC_EXPORT_INTERVAL` 10초) → chart로 렌더한 Collector·Prometheus 설정 → Grafana 13.3.0(렌더한 datasource·대시보드). scoring은 로컬 S3 모델이 없어 글 표시로 판정을 고르는 대역으로 바꿈. 데모 미션 2번(NARRATIVE)에 학생마다 시도를 열어 제출
  - 1차 18건: 막힘 응답은 422 `ANSWER_INAPPROPRIATE`, 나머지는 201(장애 대역도 201, fail-open). Prometheus 값이 제출과 같음

    | model | result | 값 |
    |---|---|---|
    | `tox-kcelectra:1.0` | clean·review·flagged | 6·2·2 |
    | `tox-kcelectra:1.1` | clean·flagged | 3·3 |
    | (없음) | unchecked | 2 |

  - 2차 10건(1.0: clean 4·review 1·flagged 1, 1.1: clean 2·flagged 1, unchecked 1) 뒤 Grafana `/api/ds/query`로 패널 쿼리: 막은 비율 1.0 0.167·1.1 0.333, 경계 구간 1.0 0.167·1.1 0, 검사 안 됨 0.1. 대시보드는 `provisioned: true`, JSON 갱신이 재시작 없이 반영됨

남은 것(✅까지):

- 통계적 분포 변화(drift) 감지, 라벨 기반 운영 정확도(운영자 라벨과 모델 판정 비교)
- 점수 분포 지표: 집계 히스토그램이 NFR-SEC-05 "지표에 점수 미기록"과 충돌하는지 결정 필요
- 경보 규칙(예: 검사 안 됨 비율, 모델 교체 뒤 막은 비율 급변)은 아직 없음. #730(2026-11-26)은 재학습 Job 경보 2개(`tox-retrain-failed`·`tox-retrain-missed`)만 넣음(infra 9.35)
- 모델 활성화 시점 주석(세로선): 사용자 결정 2026-11-24로 이번에는 모델별 선 구분만. 등록부 이벤트를 Grafana가 읽으려면 datasource·권한·NetworkPolicy가 더 필요
- prod 반영은 observability chart가 `main`을 따라가므로 release 뒤 → 대시보드 파일은 11/24 main에 들어갔고(#984, `5dcdfa51`) prod 값 `grafana.dashboards.enabled=true`라 B `prod-observability`(12/1 Synced/Healthy, #809)에 포함된다. prod Grafana 화면에서 패널을 직접 본 기록은 없다

## 17. 고착 RUNNING 판정 1분 주기 탐지 (#241)

P12 "판정 리스 90초·고착 탐지 1분"의 탐지 작업. 지금까지는 같은 답변에 피드백을 다시 요청할 때만 만료 리스를 재획득해서, 처리 Pod 종료·결과 기록 실패(`FeedbackFacade` 실패 기록) 뒤 학생이 떠난 판정은 `RUNNING`으로 계속 남았다.

### 결정 (11/02)

| 항목 | 결정 | 근거 |
|---|---|---|
| 탐지 후 동작 | `FAILED`로 전이, 실패 코드 `LEASE_EXPIRED`, `retry_count + 1`, 자동 재실행 없음 | 설계 문서에 동작이 없어 이슈 지침(`Judgment.fail`의 실패 기록 규칙)과 core 분석 대화의 고착 처리(130초 넘은 `RUNNING`을 `STREAM_INTERRUPTED` 실패로, 자동 재실행 없음, api-spec #47 절)를 따름. 로그만 남기는 안은 상태 표시·집계·결제 사용 증빙이 그대로라 탐지 의미가 없어 택하지 않음 |
| 클래스 위치 | `judgment/scheduler/StuckJudgmentScheduler` → `JudgmentService.failStuck` → `JudgmentRepository.failExpired` | 아키텍처 2.1: 스케줄 수신은 Presentation `scheduler`, DB 접근 금지. core 스케줄러(`report/scheduler` 등)와 같은 구조 |

### 구현

| 위치 | 내용 |
|---|---|
| `judgment/scheduler/StuckJudgmentScheduler` | `@Scheduled` 주기 `app.judgment.stuck-detection-interval`(기본 `PT1M`, 첫 실행도 1분 뒤), `app.judgment.stuck-detection-enabled=false`면 실행하지 않음. ShedLock 없음(조건부 UPDATE라 레플리카 동시 실행 안전, `ProcessedEventCleanupScheduler`와 같은 방식) |
| `JudgmentService.failStuck(now)` | 트랜잭션 하나에서 일괄 전이, 바뀐 답변 ID 반환. 1건 이상이면 `warn` 로그에 건수와 `answerId`만(학생 원문 없음) |
| `JudgmentMapper.failExpired` | `UPDATE judgment SET process_status='FAILED', failure_code=:code, retry_count=retry_count+1 WHERE process_status='RUNNING' AND (lease_until IS NULL OR lease_until < :now) RETURNING answer_id`. 만료 조건은 `acquire` SQL·`Judgment.isLeaseExpired`와 같음(리스 없는 `RUNNING`도 만료). 탐지용 인덱스 `(process_status, lease_until)`는 기존(V2) |
| `Judgment.LEASE_EXPIRED` | 실패 코드 상수 |
| `AppProperties.Judgment`, `application.yml` | `stuck-detection-enabled: true`, `stuck-detection-interval: PT1M` |
| 설계 | state-diagram 3.3(전이·표·설명·`failure_code` 목록), class-diagram 4.2(`StuckJudgmentScheduler`, `failStuck`, `failExpired`, 설명), architecture 2.6 learning 트리(`judgment/scheduler/`) |

### 겹칠 때

| 상황 | 결과 |
|---|---|
| 재획득이 먼저 행을 잡음 | 탐지 UPDATE가 행 잠금을 기다린 뒤 조건을 다시 봐 새 리스가 잡힌 행은 건너뜀(READ COMMITTED) |
| 탐지가 먼저 행을 잡음 | 재획득 UPDATE가 기다린 뒤 `FAILED`를 보고 `FAILED → RUNNING`으로 가져감 |
| 두 Pod가 같은 주기에 탐지 | 한쪽만 바뀌고 `retry_count`는 1만 오름 |
| 탐지 뒤 이전 처리가 늦게 끝남 | 저장·실패 기록 모두 획득한 리스 조건(`process_status='RUNNING' AND lease_until=:until`)이라 0행, 결과 버림(재획득 때와 같음) |

### 영향

- 결제 사용 증빙(`GET /internal/payment-usage/students/{id}`, #48): `RUNNING` 판정을 사용으로 보므로 고착 판정이 있으면 계속 `used=true`였음. 탐지 뒤에는 ai 실패로 `FAILED`가 된 판정처럼 사용으로 보지 않음. core 결제 쪽 코드 변경은 없고 값만 달라짐 → core 담당에게 알림(PR)
- 학습 기록 집계: 조회 종료일까지 답변이 모두 `FAILED`인 시도를 빼는 기존 규칙(P08)에 고착 시도도 들어감
- 학생 화면: 화면에 있는 동안은 web이 `RUNNING`이면 피드백을 다시 요청해(`feedbackPolling.ts`) 지금도 리스 만료 뒤 재획득됨. 차이는 떠났다 돌아온 학생의 시도 상세가 "처리 중" 대신 실패로 보이고 다시 요청할 수 있다는 점

### 설계·이슈와 다른 점

- 이슈 작업 위치는 `judgment/service/`(새 스케줄 클래스)였으나 아키텍처 2.1대로 `judgment/scheduler/`에 둠(사용자 결정). 이슈가 따르라고 한 `ProcessedEventCleanup` "방식"(설정 가능한 주기·조건부 UPDATE·잠금 없음)은 그대로 따름
- 이슈 배경의 "남은 `RUNNING`은 마무리 조건(P04)·다음 행동 계산에서 처리 중으로 보임": 마무리 조건은 `DONE` 1회 이상이라 `RUNNING`·`FAILED` 모두 충족하지 않고, `nextActions`도 둘 다 `[]`라 이 부분은 탐지 전후가 같음. 달라지는 것은 위 "영향"
- 일괄 UPDATE라 엔티티 `Judgment.fail`을 거치지 않음. 이슈 작업 위치의 "조건부 일괄 전이"를 따르고, 전이 결과(`FAILED`·실패 코드·`retry_count + 1`)와 만료 조건은 엔티티·`acquire` SQL과 같게 맞춤(`acquire`도 엔티티 판단과 같은 조건을 SQL에 둠)

### 검증

`JudgmentServiceTest`: 만료·리스 없음만 전이, 미만료·`PENDING` 유지, 두 번 실행해도 한 번만, 탐지 뒤 재요청이 `FAILED → RUNNING` 후 정상 저장. SQL에서 리스 조건을 빼면 실패함을 확인.

### 한계

- 리스 90초를 넘겨 아직 살아 있는 처리가 있으면 탐지가 먼저 `FAILED`로 바꿔 그 결과가 버려짐. 탐지 전에는 다른 요청이 가져가지 않았다면 저장됐음. learning→ai 판정·되묻기가 각 35초라 정상 처리는 약 70초 안에 끝나고, 탐지는 리스 획득 90~150초 뒤라 드묾
- 만료 판단은 각 Pod의 시각 기준(재획득과 같음). Pod 사이 시각 차이만큼 탐지가 앞당겨지거나 늦어짐
- learning의 기존 `record/service/ProcessedEventCleanup`은 스케줄 클래스가 service 패키지에서 repository를 바로 부름(아키텍처 2.1과 다름). 이번 범위 밖이라 그대로 둠. #278에서 `record/scheduler/ProcessedEventCleanupScheduler` → `record/service/ProcessedEventCleanupService`로 분리
- 탐지 건수는 로그로만 남음(지표 수집 없음). DB에서는 `failure_code='LEASE_EXPIRED'`로 셀 수 있음

## 18. 같은 미션 재시도 비교 (#207)

- 사용자 확정: 같은 학생·미션의 **직전 마무리 시도**와 비교합니다. 현재 시작 시점 이전에 마무리한 시도를 `finished_at DESC, started_at DESC, id DESC`로 한 건 선택합니다. 다른 학생/미션·현재 시도·현재 시작 뒤에 마무리한 시도는 제외합니다. 돌아보기 완료만을 기준으로 잘못 좁히지 않습니다.
- 기존 진행 중 시도 재사용·돌아보기 완료 규칙은 유지합니다. 완료한 결과에서 ‘이 미션 다시 풀기’는 기존 시작 API로 새 시도를 생성합니다. 예전 답변·판정·피드백·초안은 수정하거나 삭제하지 않습니다.
- `GET /internal/attempts/{attemptId}/comparison`과 core `GET /api/v1/attempts/{attemptId}/comparison`을 추가했습니다. 학생 본인만, 마무리 이후에 조회합니다. core는 상세 캐시와 마찬가지로 no-store입니다.
- 응답 `NO_PREVIOUS | COMPARABLE | CRITERIA_CHANGED`, 이전/현재의 전체 제출 답변·마무리 시각·마지막 판정·기준표와 각 시도에 고정된 문항을 담습니다. 문항/기준표 버전이 같을 때만 항목별 추가 확인·유지·이번 미확인·양쪽 미확인을 표시합니다. 기준 변경이면 원문만 나란히 읽고 충족 개수를 직접 비교하지 않습니다. 이를 능력 점수나 향상률로 바꾸지 않습니다.

## 19. 실행 모델: 가상 스레드 비활성 (#201)

#201 실제 스케줄 검증에서 learning이 cold start 후 기록 요청·health에 응답하지 않아 리포트 생성이 실패했다. learning 설정만 수정.

- JDK 21, `ActiveProcessorCount=2`, 가상 스레드 활성 상태의 기존 JAR에서 기록 API 16개 동시 첫 요청이 모두 12초 시간 초과했고, 이후 readiness도 응답하지 않았다.
- CPU·DB 잠금 부족은 관측되지 않았다. 스레드 덤프의 carrier 2개는 Jackson `SerializerCache.addAndResolveNonTypedSerializer` 및 Kotlin reflection 저장소 잠금에서 진행하지 못했다. 후자는 `VirtualThread.parkOnCarrierThread`를 포함한다. DB에는 미완료 읽기 트랜잭션이 남았다.
- 이는 애플리케이션 SQL 교착으로 확인된 것이 아니라, JDK 21의 monitor pinning과 라이브러리 초기화 잠금이 carrier를 소진하는 형태다. [Oracle 설명](https://inside.java/2024/02/21/quality-heads-up/)도 synchronized 진입·대기 시 carrier가 반환되지 않아 starvation/deadlock이 생길 수 있음을 명시한다.

learning의 `spring.threads.virtual.enabled`를 false로 바꿔 기존 Tomcat의 제한된 플랫폼 스레드 풀을 사용한다. 캐리어 수 증가·순차 예열·가짜 정상 응답을 사용하지 않는다. core virtual threads, JDK 21 버전, 라이브러리 의존성, API/DTO/DB 및 서비스 경계는 변경하지 않는다. 이는 처리량 개선 주장이 아니라 콜드 초기화 시 서비스 전체 진행 정지를 피하는 변경이다.

검증: 수정 전 JAR(2 CPU)은 첫 기록 API 16개 동시 요청이 모두 12초 시간 초과·readiness 무응답, 수정 JAR은 새 JVM 3회 모두 16/16 성공·readiness 200. `RecordColdStartHttpTest`가 내장 Tomcat에 4종 기록 API 16개 동시 요청과 platform 스레드 처리를 고정. 이후 예열 없는 원본 월요일 cron(테스트 시계)으로 주간 리포트 COMPLETED·LLM 서술 검증 통과까지 확인.

## 20. 생각 요소 표준 코드 문서·계약 (#262)

기준표 요소 code가 미션마다 자유 값이라 미션이 달라지면 같은 요소인지 알 수 없었다. 요구사항 FBF-38·FAC-09·기획서 5.3(4)(같은 유형 미션끼리 요소 비교)를 채우려고 표준 코드를 정했다. 구현은 #344·#353(learning), #356(web).

### 결정 (11/03)

| 항목 | 결정 | 근거 |
|---|---|---|
| FAC-09 "같은 기준표" | 유형별 평가 요소로 해석 | FAC-09가 "유형/학년군"을 함께 적음 |
| 요소 3종류 | 유형 공통(표준 코드)·성취기준 고유(`e`+숫자)·정답(`ANSWER_KEY`·`FINAL_ANSWER`) | 기획서 5.3(2), 새 컬럼 없이 `FINAL_ANSWER` 선례 |
| 공통 설명 | 표준 코드마다 한 줄 정의, 미션 요소 설명은 그 구체화 | 판정 프롬프트는 그대로(LLM은 요소 이름·설명으로 판정하고 code는 받지 않음) |
| 분석하기 | 기획서 2요소 그대로 | 블룸 개정 분류에서 분류·비교는 "이해", "분석"은 부분 사이의 관계까지. 비교·분류는 기초 사고력 쪽(후속) |
| 돌아보기 | 바뀐 생각·바뀐 까닭·생각 과정/경험과 연결 **[기획서 변경]** | 시드가 모두 이 구성. 기획서 ① "자기 생각 과정"은 미션 질문이 묻지 않아 세 번째 요소에 넣음 |
| 충족률·보완률 분모 | 필수 요소만, 들어가면 좋은 생각은 따로 **[기획서 변경]** | 분모에 넣으면 정답인데 충족률이 100%가 아님 |
| 정답 예약 코드 | `ANSWER_KEY` 하나로 고르기·순서·분류 | 세 입력 방식은 규칙 판정. 이름은 판정 출처 `source_type`과 같게 |
| 따져 보기 논술 | `EVALUATE_CLAIM`·`EVALUATE_EVIDENCE`·`EVALUATE_PERSPECTIVE` 필수 | 기획서 5.3(3) 논증 요소 충족률 |
| 기록 응답 필드 | 공통 `Element`에 `code`·`goodThought` | report 지표에 빠진 것은 이 둘뿐 |
| 검사 위치 | 저장 때 code 모양 400, 게시 때 유형·입력 방식 맞춤 422 `rubric.elements.code` | 저장 때는 미션 유형을 모름(미션 내용 `PATCH`와 기준표 `PUT`이 따로) |
| DB CHECK | 두지 않음 | 이전 기준표 버전은 불변이라 자유 code가 남고, 미션 유형이 다른 테이블에 있음 |

### 표준 코드와 근거

| 유형 | 코드 | 요소 | 근거 |
|---|---|---|---|
| 분석하기 | `ANALYZE_RELATION` | 원인·특징·관계 | 기획서 5.3(1) ①, 블룸 "분석" |
| | `ANALYZE_REASON` | 까닭 잇기 | 기획서 5.3(1) ② |
| 따져 보기 | `EVALUATE_CLAIM` | 주장 | VALUE Critical Thinking "Student's position" |
| | `EVALUATE_EVIDENCE` | 근거 | 같은 루브릭 "Evidence" |
| | `EVALUATE_PERSPECTIVE` | 다른 관점·반론 | 같은 루브릭 "Others' points of view" |
| 새로 만들기 | `CREATE_NEW` | 새로운 생각 | VALUE Creative Thinking "Innovative Thinking" |
| | `CREATE_WHY` | 왜 나은지 | 같은 루브릭 "Solving Problems" |
| | `CREATE_CONNECT` | 연결·변형 | 같은 루브릭 "Connecting, Synthesizing, Transforming" |
| 문제 해결하기 | `SOLVE_DEFINE` | 문제 정하기 | VALUE Problem Solving "Define Problem" |
| | `SOLVE_PLAN` | 방법 세우기 | "Identify Strategies"·"Propose Solutions" |
| | `SOLVE_CHECK` | 결과 확인 | "Evaluate Outcomes" |
| 돌아보기 | `REFLECT_CHANGE` | 바뀐 생각 | 기획서 5.3(1) ②, VALUE Lifelong Learning "Reflection" |
| | `REFLECT_REASON` | 바뀐 까닭 | 시드 M05·M10·M15 |
| | `REFLECT_CONNECT` | 생각 과정·경험과 연결 | 기획서 5.3(1) ①, "Reflection: Reviews prior learning" |

- 블룸은 생각 방식의 분류이고 VALUE는 대학생용이라, 학년 수준은 미션마다 연결한 성취기준이 맞춤
- 뺀 VALUE 항목: Curiosity·Initiative 등(긴 기간의 행동이라 답 구절로 판정 어려움), Transfer(돌아보기의 다짐은 실제 적용이 아님)
- 시드 20문항 요소 56개: 표준 44·정답 7·고유 5. 같은 행의 code만 바꿔 지난 판정은 `rubric_element_id`로 이어짐
- `rubric_element.code` 주석에 `A|B` 모양을 쓰면 `verify_db_schema.py`가 CHECK 허용 값으로 읽어 CI가 실패함(`·`로 구분)

### 한계

- #262 전에 만든 미션의 자유 code는 미션을 넘는 지표에서 빠짐
- 표준 요소는 사람 검증(P11) 전이라 AI 판정은 시범 표시
- 후속: 기초 사고력(`mission_version.basic_skills`) 연결, 성취수준 문장 연결

## 21. 성취기준·성취수준 표와 미션 초안 흐름 문서·계약 (#336)

기획서 6.2(미션 제작 방법)·5.3(2)와 요구사항 FAD-03·FAD-08·FAC-18·FFJ-10·FBN-09가 설계에 없던 것을 반영했다. 구현은 learning #353(22절)·ai #354([ai 9장](ai.md#9-미션-초안-생성자동-검사-336-설계-354-구현))·core #355(23절)·web #356([frontend 12절](frontend.md#12-356-관리자-성취기준-고르기성취수준-단계미션-초안-화면-2026-11-09)).

### 결정 (11/04)

| 항목 | 결정 | 근거 |
|---|---|---|
| 성취기준 표 범위 | 2022 개정 현행 765개 전체(초1~중3) | FAD-08, 학년 확장. 데이터가 작음 |
| 이용 조건 | 고시 원문(성취기준 문장)은 넣고, 평가원 성취수준 문장은 이용 조건 확인 전까지 넣지 않음 **[팀 확인 필요]** | 저장소가 공개라 시드에 넣으면 공개됨 |
| 2026.1 일부개정 25개 | 넣지 않음 | 12개 코드가 현행과 코드는 같고 문장이 달라 코드를 키로 쓸 수 없음. 2028년 적용, 초1~2만 |
| 생성 방식 | 비동기: 요청은 `GENERATING`으로 저장하고 202, learning 주기 작업이 생성 1회씩 반복 | 동기 요청 안에서 재시도까지 끝낼 수 없음 |
| 성취수준 단계 | 성취기준마다 관리자가 고르고 `achievementStandards`(문자열 배열)는 그대로 둔 채 `achievementLevels`를 따로 둠 | 배열을 객체로 바꾸면 web·OpenAPI·테스트가 깨짐 |
| 시드 20문항 | `source = MANUAL`, 성취수준 단계·요소 `standardCode`는 비우고 APM 검수 때 채움 | 추측으로 채우지 않음 |
| "행동" | 칸을 두지 않고 검토 항목으로 | 현행 765개 중 79%가 동작을 여러 개 이어 값 하나로 정하기 어려움 |

### 설계에서 정한 것

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| 검사 분담 | ai: 필수 항목·질문 길이·정답·금지어·예시 답 노출. learning: 성취기준 실재·요소 code 규칙·`standardCode`·입력 방식 모양 | 각자 가진 코드 재사용 |
| 반복 위치 | ai는 호출 1번에 생성 1회, 반복은 learning | ai 안에서 3회 반복하면 learning→ai 대기를 넘음 |
| 서킷 | learning 초안용 ai 호출은 별도 서킷 `ai-mission-draft` | 초안 실패가 학생 판정을 막지 않게 |
| 실패 상태 | 상한에서 마지막 실패가 검사면 `CHECK_FAILED`, AI 호출이면 `FAILED` | FAC-18 |
| 생성 방식 기록 | `mission.source`(`MANUAL`·`LLM_DRAFT`), 초안 연결은 `mission_draft.mission_id` 한쪽 | 미션이 처음 만들어진 방식이라 버전마다 바뀌지 않음 |
| 성취기준 FK | 두지 않고 게시 검사 | jsonb 배열. 교육과정이 바뀌어 표를 다시 넣을 때 지난 버전이 막히지 않게 |
| 다시 만들기 | 새 초안 요청(실패한 초안을 되살리지 않음) | 시도 기록이 초안마다 남음 |
| 장면 | 초안의 `sceneNote`는 초안에만 두고 미션에 저장하지 않음 | |
| 표준 요소 입력 | learning이 그 유형 코드·공통 설명을 ai에 보냄 | 코드 목록을 learning 한 곳에만 |

### 기준안 (확정 필요)

| 값 | 기준안 | 정할 사람 |
|---|---|---|
| 생성 시도 상한 | 3회(첫 생성 포함) | 김동섭(P19) |
| 학년별 질문 길이 | 전 학년 200자(시드 질문 길이 67~193자) | 김동섭(P19, FAD-06) |
| 생성 주기 / 리스 | 10초 / 90초 | learning 구현 담당 |
| 채택 때 요소 배점 | 1 | APM |

성취기준 표(`standards_2022.csv`): 현행 학년군별 초1~2 100·초3~4 162·초5~6 169·중1~3 334. 성취수준 단계는 초 3단계(A~C), 중 5단계(A~E). 원자료 코드는 대괄호 포함이지만 표와 시드는 대괄호 없이 저장.

한계: 성취수준 문장을 넣기 전에는 요소·초안을 성취기준 문장으로만 구체화(이용 조건이 확인되면 `levels`만 채우면 됨). 범위 밖은 시범 풀이 기록(FAR-09), 요소 기반 추천(FBF-38), 리포트의 연결 성취기준 표시.

## 22. 성취기준 표·미션 초안 구현 (#353)

21절 설계의 learning 몫. V10 `achievement_standard`·`mission_draft`, `mission.source`, `mission_version.achievement_levels`, `rubric_element.standard_code`. 시드 `db/seed/achievement_standards.sql`(765행, 코드가 키라 다시 넣으면 덮어씀).

### 결정

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| 채택 미션 칸 | 교과는 첫 성취기준의 교과, 입력 틀은 입력 방식별 고정 틀, 장면 그림·단위는 비움 | 초안 출력에 `subject`·`inputTemplate`·`answerUnit`이 없음 |
| learning 검사 | 채택할 미션·기준표를 게시 검사에 그대로 넣고 누락을 `ELEMENT_CODE`·`STANDARD_CODE`·`SHAPE`로 바꿈 | 채택한 초안이 검토만 거치면 게시 규칙을 통과 |
| 성취기준 학년군 검사 | 미션 학년 범위가 고른 성취기준 각각의 `grade_band` 안. 초안 요청 400, 게시 422 | 초3 미션에 `6국…`을 골라도 생성·게시되던 문제 |
| 다음 생성의 이전 실패 | 지금까지 모든 시도의 실패 사유 전달 | 앞에서 고친 문제가 다시 나오지 않게 |
| 한 주기 생성 수 | 레플리카마다 주기(10초)에 초안 1개. 점유는 `FOR UPDATE SKIP LOCKED` + 조건 재확인 UPDATE | |
| 미션 초안 시간 (P12 예외) | ai LLM 60초 1회·마감 63초, learning ai 클라이언트 대기 70초(`app.mission-draft.ai-read-timeout`). 생성 리스 90초 안 | 논술 초안이 15초 제한에 막혀 모두 `FAILED`였음. 실측 15~31.7초. 주기 작업이라 기다리는 사람이 없음 |
| 스케줄러 스레드 | `spring.task.scheduling.pool.size: 3` → #438부터 5(31장) | 기본값 1이면 초안 생성 동안 고착 판정 탐지·이벤트 정리가 밀림 |
| `mission.source` SQL DEFAULT | 두지 않고 V10에서 기존 행을 채운 뒤 NOT NULL | ERD "DEFAULT 없음" 규칙 |

### 한계

- **배포 순서**: ai를 먼저 배포. learning이 먼저 나가면 초안 요청이 AI 호출 실패 3회로 `FAILED`
- **성취기준 시드를 먼저 넣어야 게시 가능**: 게시 검사가 성취기준 표를 읽으므로 V10 적용 뒤 시드를 넣기 전에는 모든 미션의 게시가 막힘
- **대괄호 성취기준 코드**: `[6국01-02]`처럼 넣은 미션은 표에 없어 게시가 막힘(다시 골라야 함)

테스트: `MissionDraftServiceTest`, `MissionDraftConcurrencyTest`(레플리카 4곳 동시 생성 1회), `DemoSeedPublishTest`.

## 23. core 성취기준·미션 초안 프록시와 사용량 MISSION_DRAFT (#355)

21절의 core 몫.

- 공개 경로 `GET /admin/achievement-standards`, `POST·GET /admin/mission-drafts`, `GET …/{draftId}`, `POST …/adopt`·`…/discard` → learning `/internal/admin/…` 같은 경로(CONTENT)
- 컨트롤러는 새 `AdminMissionDraftsController`. `AdminMissionsController`에 넣으면 `test_admin_missions_contract`의 경로 대조가 흐려짐
- 감사: 요청·버리기는 `target_type = MISSION_DRAFT`·응답 `draftId`, 채택의 결과 감사는 응답 `missionId`(`target_type = MISSION`, detail `draftId`). action `MISSION_DRAFT_{REQUEST,ADOPT,DISCARD}` + `_REQUESTED`·`_SUCCEEDED`·`_REJECTED`·`_UNKNOWN`
- 응답에 초안·미션 ID가 없거나 다르면 503 `LEARNING_INVALID_RESPONSE` + `_UNKNOWN`, 다시 부르지 않음(결과를 모르는데 다시 부르면 초안이 두 번 생길 수 있음)
- learning `VALIDATION_FAILED`·`NOT_FOUND`·`CONFLICT`·`FORBIDDEN`은 기존 허용 목록 그대로 전달하고 공급자 문장은 버림
- 쿼리 검사: core는 `page`·`size`·초안 `status`·문자 길이만, `gradeBand`·`subject`·`q` 값은 learning이 검사(학년군 이름 목록을 한 곳에만)
- 사용량 `MISSION_DRAFT`를 core `CallType`·이벤트 스키마·OpenAPI·ERD·scoring 발행 목록에 ai와 같은 순서로 추가(V28)
- 계약 지문 파일은 그대로 두고 테스트에서 승인 변경만 빼고 비교(지문 파일을 다시 만들면 다른 변경도 묻힘)
- DLQ: ai 배포 뒤 이 변경 전까지 나온 `MISSION_DRAFT` 사용량 메시지는 DLQ에 있음. 다시 넣으면 기록됨(`event_id` UK)

테스트: `AdminOperationsIntegrationTest`, `scripts/tests/test_admin_mission_drafts_contract.py`.

## 24. 주간 테마·요일 문제·되돌아보기 (#385)

P23의 learning 몫. 2026-11-10 개정(#483: 누적 공개·토요일까지 풀기·일요일 닫힘·즉시 엔딩·당일 풀이/개근/주간 완주)은 learning #484가 구현했다(34장). 아래 표에서 #484로 바뀐 행은 그렇게 적었다. core 몫은 [core 18절](core-gateway.md#18-무료-테마-주-5문제추가-문제-프리미엄-전용프리미엄-일요일당일-풀이주간-완주-포인트-485-2026-11-10).

구성: V11·V12(`weekly_theme`·`weekly_theme_version`·`weekly_theme_day`·`theme_review_view`, `attempt.context`·`theme_id`·`theme_week_start`), `theme/` 패키지, 학생 `/internal/students/{id}/weekly-theme…` 3경로, 관리자 `/internal/admin/weekly-themes…` 7경로. 요일 판정용 `Clock.system(Asia/Seoul)` 빈.

### 결정

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| 게시 중 수정 | 미션과 같은 버전 방식(`current_`·`published_`·`review_version_id`). 학생은 게시본, 관리자는 현재본, 재게시 때 교체 | 상태만 두면 수정하는 순간 학생 화면이 바뀜 |
| 학년군·주 위치 | 테마 행(버전 밖). 게시 중 변경은 409 | 게시 부분 UK `(grade_band, week_start)` → #438(V15)부터 `(grade, week_start)`(31장) |
| 검토·승인 | 별도 `/review` 경로 없음. 검토 요청한 버전이 현재본일 때의 게시가 승인. 검토 중 수정은 `DRAFT` | core가 7경로만 프록시 |
| 학년군 검사 | 미션 게시본이 학년군 전체를 덮어야 함. 초3~4는 논술 불가, 시연 전용 제외 → #438부터 테마 학년 하나를 덮으면 됨(31장) | 학년군 안 어느 학생에게나 문제가 열려야 함 |
| 오류 코드 | 전이 불가 409 `CONFLICT`, 게시 검사 422 `WEEKLY_THEME_PUBLISH_INCOMPLETE` + `errors:[{code, message}]`(6종: `DAYS_INCOMPLETE`·`MISSION_NOT_PUBLISHED`·`MISSION_DEMO_ONLY`·`GRADE_MISMATCH`(#438)·`THINKING_TYPES`·`WEEK_ALREADY_PUBLISHED`) | 웹이 `errors[].message`를 그대로 표시 |
| 이번 주 테마 | 그 주 게시본, 없으면 이전 최근 게시본(`reused`). 그 학년에 게시 테마가 없으면 404(학년별 테마 #438) → #1178(2026-12-02): 그 주에 다른 학년 테마로 테마 시도를 시작했으면 그 테마를 그 주 끝까지(55장) | P23 |
| 시작 순서 | 진행 중 시도 반환(검사 없음) → 미션 공개·범위 → 테마 검사 | 자정이 지나도 이어하기 |
| `THEME_DAY` | 공개된(`OPEN`) 문제를 토요일까지, 그 주 이미 마무리한 문제는 거부(#484). 아니면 409 `THEME_DAY_CLOSED` | 누적 공개(34장) |
| `THEME_REVIEW` | 그 주 그 문제 `THEME_DAY` 시도를 마무리했을 때만, 토요일·프리미엄 일요일(#484). 아니면 409 `THEME_REVIEW_NOT_ALLOWED` | |
| 개근(칸 `completed`) | 월~금 다섯 문제 각각 그 요일(KST) 안에 학습 완료 | 금요일 문제를 토요일 01시에 끝내면 개근 아님. 주간 완주(`finished`)는 34장 |
| 열람 기록 | `theme_review_view` 학생·주당 1행, 다시 보내도 200(`firstViewThisWeek`만 false) | 포인트 멱등 근거 |
| 주간 요약 | `GET …/weekly-theme/summary?weekStart`. 테마는 그 주 학생 테마 시도에서 정하고 없으면 `NO_RECORD` | report는 학년을 모름 |
| 날짜 기준 | 조회·열람은 core가 넘긴 `date`, 시작 검사는 learning `Clock` | 둘 다 KST 오늘 |

- ERD 설계와 달리 `weekly_theme_version` 테이블을 더하고 제목·소개·요일 문제를 버전으로 옮김. 순환 FK는 `DEFERRABLE INITIALLY IMMEDIATE`
- `weekly_theme.week_start` 월요일 CHECK. 학생 응답 `days[]`·`review.missions[]`에 `title`, 관리자 응답에 `version`·`publishedVersion`·`reviewRequested`

### 한계

- **테마 미션 공개 중단**: 게시 테마의 미션이 공개 중단되면 그 요일 신규 시작은 409 `MISSION_NOT_AVAILABLE`
- **다른 컨텍스트 진행 중 시도**: 같은 미션에 `EXTRA` 진행 중 시도가 있으면 `THEME_DAY` 요청도 그 시도를 원래 `context`로 돌려줌. 그 시도는 요일 상태·개근에 들어가지 않음
- **주 중간 게시·중단**: 그 주 테마가 바뀜. 시도에는 당시 `theme_id`를 저장
- **데모 테마 시드 없음**: 데모 미션은 학년 하나씩이라 학년군 테마를 게시할 수 없음. 확인할 때는 DB에서 학년 범위를 넓힘
- MyBatis 세션 캐시라 한 트랜잭션에서 같은 조회를 다시 하면 앞 결과를 씀(테스트 작성 시 주의)

테스트: `WeeklyThemeServiceTest`, `WeeklyThemeAdminServiceTest`, `AttemptThemeStartTest`, `scripts/tests/test_weekly_theme_contract.py`(core ↔ learning OpenAPI 3자 대조).

## 25. 커뮤니티 공유물·반응·열람 검사 (#386)

P20의 learning 몫. 공개 설정·`COMMUNITY` 동의·신고·작성자 별명은 core([auth-account 10절](auth-account.md#10-커뮤니티-공개-설정과-community-선택-동의-388-p20)).

구성: V13 `community_post`(UK `(student_id, mission_id)`)·`community_reaction`·`community_visibility`, `community/` 패키지(내부 경로 7개).

### 결정

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| "마무리"의 뜻 | 공유·열람·반응 모두 학습 완료(`attempt.status = COMPLETED`, 돌아보기 저장) 기준 | FN-RET-02 |
| 공유 대상 시도 | 그 미션을 처음 학습 완료한 시도만. 아니면 409 `COMMUNITY_NOT_SHAREABLE`. 공유물이 이미 있으면 그 공유물을 200 | 설정을 끈 채 처음 완료하고 나중에 켠 뒤 다시 풀어도 공유하지 않음 |
| 공유 답변 | 그 시도의 마지막 답변. 응답 `answer`는 `{inputType, text, content}`. 답변 행을 조인하고 복사하지 않음 | 고르기·분류는 `content`만으로는 ID라 읽을 수 없음. 삭제 때 한 곳만 지움 |
| 표현 필터 | 공유 때 지금 `ExpressionPolicy`로 다시 검사, 걸리면 공유 안 함 | 제출 뒤 단어 목록이 바뀔 수 있음 |
| 열람 목록 | `VISIBLE`만, 열람자 본인 공유물 제외, 반응 수 없음, `ORDER BY md5(id || seed), id` | 같은 seed면 같은 순서·쪽 나누기 유지(무작위·순위 없음) |
| 반응 ID | `UUID.nameUUIDFromBytes("community-reaction:{postId}:{studentId}:{reaction}")` | core 포인트 사건 키와 1:1이라 껐다 켜서 적립을 반복할 수 없음 |
| 반응 검사 순서 | 공유물 잠금 → `VISIBLE` 아니면 404 → 본인 글 409 → 미완료 403. 취소는 상태와 무관하게 허용 | 숨긴 글에 남긴 내 반응을 지울 수 있어야 함 |
| `community_visibility` 표 | core가 알린 마지막 공개 여부를 저장. 신고 검토 다시 공개 때 끔이면 `HIDDEN_SETTING` | `HIDDEN_REPORT` 동안 설정을 끄면 나중에 다시 공개할 때 `VISIBLE`이 되는 문제 방지 |
| 검토 전이 | `HIDDEN_REPORT`는 `REMOVED`가 아니면 숨김, `VISIBLE`은 `HIDDEN_REPORT`에서만, `REMOVED`는 끝 상태 | |
| 학생 삭제 | 공유물에 달린 반응 → 남긴 반응 → 공유물 → 공개 여부를 시도 삭제 전에 | P09. 공유물이 시도·답변을 FK로 참조 |

- api-spec보다 응답에 더한 필드: 공유 `{postId, created, status}`, 반응 `{…, reactionId}`, 목록 `page`·`size`. core는 읽는 필드만 사용
- 한계: core 공개 전환 호출이 실패하면 `community_visibility`가 늦을 수 있음(새 공유물이 `HIDDEN_SETTING`으로 저장될 수 있고 다음 설정 저장 때 복원, 비공개 쪽으로 어긋남)
- 테스트: `CommunityTest`, `CommunityRulesTest`, `scripts/validate_learning_community_contracts.py`(실제 응답 10종 ↔ OpenAPI)

## 26. 주간 테마·커뮤니티 실서버 확인 (#424, 2026-11-10)

local kind에서 core·learning·ai·report를 실제로 붙여 확인. 데모 미션 학년 범위는 kind DB에서만 5~6으로 넓힘(저장소 시드는 그대로).

- 확인: 테마 작성 → 검토 요청 → 게시, 학생 요일 상태(`intro`는 월요일에만 채움), 오늘 문제 시작 → 답 → 실제 AI 피드백 → 마무리 → 돌아보기, 공유(보호자 COMMUNITY 동의 + 친구 공개), 다른 학생 열람(`seed` 쿼리 필요), 반응, 신고 즉시 `HIDDEN_REPORT`, 동의 철회 뒤 "다시 공개"로 처리해도 `HIDDEN_SETTING` 유지
- 미확인: 주말 되돌아보기 열람, 월~금 개근

## 27. report 집계 입력 판정 모델 점수 (#478, 2026-11-10)

리포트 설명(에픽 #473)의 대상 선정 입력으로 report가 답변별 M2 점수를 받는다. 저장값(`judgment.model_scores`)을 그대로 넘기며 새 컬럼은 없다.

| 항목 | 결정 | 이유 |
|---|---|---|
| 노출 조건 | `GET /internal/records/students/{id}/attempts?includeModelScores=true`일 때만 `answers[].feedback.judgment.modelScores` 키를 넣음 | 같은 경로를 core 대시보드와 ai 분석 대화 도구도 읽음. 늘 넣으면 점수가 학부모 화면과 외부 LLM 요청에 섞임 |
| 호출 권한 | `X-User-Role: SYSTEM`만, 그 밖은 `403 FORBIDDEN` | learning에서도 한 번 더 막음 |
| 값 | 저장 JSON 원문(`{m2, m1, skipped}`), M2를 부르지 않았으면 `null`. 처리 중·실패 답변은 키 없음 | 점수 해석·선정은 report 몫 |

`daily-attempts`·기록 상세·evidence에는 넣지 않는다. 테스트: `RecordControllerTest`, `RecordServiceTest`.

## 28. 교육과정 지식 RAG 계약 고정 (#464, 에픽 #463, 2026-11-11)

> 2026-11-12 에픽 #463 중단으로 #470(생성 연결)은 진행하지 않음. 이 계약 중 코드 조회 두 경로만 구현했고(33장) 부르는 곳은 없다([api-spec 4.1.2](../design/api-spec.md#412-교육과정-지식-내부-api-463-계약-464-c5-구현-469)·4.2.5). 아래는 당시 기록이다.

하위 이슈 #465~#471이 서로 기다리지 않도록 형식·테이블·내부 API·샘플·가짜 구현을 먼저 정했다. 모든 값은 **기준안(팀 확인 전)**이다. ai 쪽(C6·C7·모델·가짜)은 [ai 15장](ai.md#15-교육과정-지식-rag-계약-464-2026-11-11), 실제 추출은 [knowledge](knowledge.md).

| 계약 | 위치 |
|---|---|
| C1 추출 레코드 | `scripts/knowledge/schema/curriculum-record.schema.json` |
| C2 조각·판 테이블, C3 관계 테이블, C9 판 규칙 | [ERD 4.5](../design/erd.md#45-교육과정-지식-rag-463-계약-464-구현-466) |
| C4 관계 확인 파일 | `scripts/knowledge/schema/relation-review.schema.json` |
| C5 learning 지식 내부 API | [api-spec 4.1.2](../design/api-spec.md#412-교육과정-지식-내부-api-463-계약-464-c5-구현-469), learning OpenAPI `/knowledge/*` |
| C8 평가셋 | `scripts/knowledge/schema/eval-record.schema.json` |
| 샘플 | `scripts/knowledge/samples/`(레코드 215줄, 확인 파일 29행, 평가셋 9줄) |

| 항목 | 결정·기준안 | 근거 |
|---|---|---|
| 영역 레코드 나누기 | `scope`: 국어·수학·도덕 `BOTH`, 사회·과학은 내용 체계 영역(`CONTENT_SYSTEM`)과 성취기준 단원(`STANDARD_GROUP`)을 따로 | 원문에서 사회·과학은 영역과 단원이 다르고 고려 사항은 단원마다 있음 |
| 내용 요소 학년·학기 | C1 레코드에 두지 않고 적재 때 확인된 covers로 계산 | covers는 사람 확인 결과라 추출 단계에서 알 수 없음 |
| 조각 칸 추가 | `knowledge_chunk.record`(C1 원본), `knowledge_dataset.embedding_model`·`embedding_dimensions` | 다른 모델·차원 벡터를 막으려고 |
| 선수 FK | `prerequisite_code`는 조각 FK 없이 성취기준 표 코드 검사 | 앞 학기 선수가 저장소 범위 밖일 수 있음 |
| 대체 사유 | 근거 없음은 200 `reason`(`NO_ACTIVE_DATASET` 등 5개), 오류는 400·409·500 | "근거 없이 기존 방식"을 오류 처리와 구분 |
| 인증 | 내부 토큰 + `X-User-Role: SYSTEM`, 학생 범위 없음 | 학생 정보를 받지 않음 |
| `learned` | 개념 1~20개 묶음 요청 | 테마 검사가 낱말 여러 개를 한 번에 확인 |
| 판 이름 | `kn-YYYYMMDD-NN` | 같은 날 여러 번 적재해도 겹치지 않게 |
| 구현 전 표시 | OpenAPI `x-implementation-status: planned-issue-…`. 표시된 경로는 컨트롤러 대조 시험에서 제외 | #27 선례 |

- 넣지 않는 자료: 평가원 성취수준 자료, 교육청 수업-평가 자료 문장(코드↔학기 대응만 사용), 블룸·VALUE 원문·번역
- 고시 개정 확인(2026-11-11): 제2026-1호 일부개정과 제2022-33호의 초3~6 대상 교과 성취기준 331개 문장이 같음
- 시험: `scripts/tests/test_knowledge_contracts.py`

## 29. 교육과정 지식 저장소 (#466, 에픽 #463, 2026-11-11·12)

#464 계약(C2·C3·C9)대로 `learning_db`에 지식 판·조각·관계 테이블과 판 적재·활성화·제거를 만들었다. 2026-11-11 팀 결정(에픽 #463)으로 미션·테마 생성에 벡터 검색·임베딩을 쓰지 않게 되어, 지식 표는 성취기준·생각 유형 **코드 조회용 관계형 표**로 정리했다(V17).

- 테이블: learning V14 `knowledge_dataset`·`knowledge_chunk`·`knowledge_standard_semester`·`knowledge_fits`·`knowledge_prerequisite`·`knowledge_covers`. V17이 임베딩 칸(`knowledge_chunk.embedding vector(1536)`)·HNSW 인덱스·`knowledge_dataset.embedding_model`·`embedding_dimensions`를 지움
- 판 관리 API: `/internal/admin/knowledge/datasets…`([api-spec 4.1.3](../design/api-spec.md#413-교육과정-지식-판-관리-466)), 운영 스크립트 `scripts/knowledge/manage_datasets.py`
- 조회 API: #469 코드 조회(`standards?codes`, `thinking-types/{type}`)가 `ACTIVE` 판 하나만 읽음
- `vector` 확장은 관리자 bootstrap([DB 개발 가이드 8.7](db-dev-guide.md#87-learning_db-vector-확장-466)). 지식 표에는 쓰는 칸이 없지만 V14를 처음부터 적용할 때와 추억 검색 V20 `memory_search_doc.embedding vector(1536)`에 필요

| 항목 | 결정 (동섭 2026-11-11) | 근거 |
|---|---|---|
| 관리 API 접근 | learning 내부 관리 경로 + 운영 스크립트, `SYSTEM` 역할. core 프록시·관리자 화면 없음 | 판 적재는 개발자·운영자 작업 |
| 적재 실행 | 동기 요청(스크립트가 10분까지 대기) | 실패하면 판이 `LOADING`으로 남는 C9 규칙으로 충분 |
| 임베딩 | 만들지 않음(V17, 2026-11-12 정리) | 생성은 학기 대응표·성취기준 코드 규칙으로 고름(에픽 #463 결정). 처음 구현(V14)의 `app.knowledge.embedding`·임베딩 재사용·활성화 전 임베딩 검사는 지움 |

- 활성화는 적재와 분리. 적재 때 활성 판을 `source.previousVersion`에 두고, 활성화 때 활성 판이 바뀌었으면 409
- 같은 관계 여러 행은 `reviewedAt`이 늦은 행. 이전 판에서 옮긴 관계보다 늦은 `REJECT`는 그 관계를 뺌
- `content_hash`는 판을 바꿀 때 옮긴 관계의 끝 본문이 바뀌었는지 판정하는 데만 씀(바뀌면 다시 확인할 목록)
- 실패한 `LOADING` 판은 지우지 않음(하루 99개 상한)
- 샘플 확인 파일(reviewer `SAMPLE`)은 적재가 거부. kind 샘플 적재는 확인 파일 없이
- 정렬 주의: Debian glibc는 `초1~2`가 `중1~3`보다 앞. 시험의 학년군 정렬은 `COLLATE "C"`로 고정
- learning 마이그레이션을 적용하는 검증 스크립트는 pgvector 이미지 사용(V14가 `vector` 타입)
- 시험: `KnowledgeRulesTest`(조각 해시·covers 학년·학기가 ai `fake.py`와 같음, 관계 규칙), `KnowledgeDatasetServiceTest`(적재·재적재 멱등·교체·제거·관계 옮기기), `scripts/tests/test_knowledge_manage_datasets.py`

### 실제 추출본 적재 (kind, 2026-11-12)

#465 `curriculum-v1`(교육부 고시 제2022-33호 별책 5~9, 1,341건)을 공유 kind에 적재·활성화했다. 사람 확인 관계(#468 확인 파일)는 아직 없어 학기 관계만 들어갔다.

| 항목 | 값 |
|---|---|
| 판 | `kn-20261112-01` `ACTIVE`(이전 샘플 판 `kn-20261111-01`은 `RETIRED`) |
| 원문 문서 | 5(국어·도덕·사회·수학·과학 교과 별책) |
| 조각 | 1,341 = 성취기준 331·영역 114·내용 요소 886·교과 지침 5·생각 유형 5 |
| 성취기준(교과) | 과학 102·수학 92·국어 64·사회 49·도덕 24 |
| 학기 관계 | 425 = 3-1 56·3-2 56·4-1 58·4-2 54·5-1 47·5-2 50·6-1 53·6-2 51 |
| 사람 확인 관계 | fits 0·prerequisite 0·covers 0(#468 확인 전). 내용 요소 학년·학기는 covers가 들어오면 채워짐 |
| 소요 시간 | 적재·활성화 5초(운영 스크립트 기준) |
| 표 크기 | `knowledge_chunk` 25 MB(V14 임베딩 칸 포함 시점. V17 적용 뒤 줄어듦) |

- 확인: 성취기준 문장 331개가 `achievement_standard`와 같아 적재가 멈추지 않음. 코드 조회 `4수01-06`·`6국01-02` 본문, 3-1 수학 성취기준 18개
- 이 적재는 V17 전 배포본(가짜 임베딩 `fake-bigram-v1` 설정)으로 했다. V17이 임베딩 칸을 지워도 조각·관계 행은 그대로 남는다
- 원래 계획한 실제 OpenAI 임베딩(토큰 약 187,000개·요청 21회·약 0.004달러)은 팀 결정에 따라 부르지 않았다. 국어 교과 지침 조각 하나(11,445자)가 임베딩 상한(8,000자)을 넘는 문제도 임베딩을 쓰지 않아 없어졌다

## 30. 지식 관계 후보 생성과 사람 확인 (#468, 에픽 #463, 2026-11-11)

> 2026-11-12 에픽 #463 중단으로 관계 후보 생성(#468)은 멈춤(37장). 아래 "초3·초4 전체 사람 확인"은 진행하지 않았고 적재본의 사람 확인 관계는 0건이다(33장). 아래는 당시 기록이다.

고시 자료로 자동으로 만들 수 없는 관계 세 가지(맞는 생각 유형 FITS·선수 PREREQUISITE·다루는 내용 요소 COVERS)의 후보를 만들고, 사람이 확인한 행만 관계 테이블에 넘기는 도구. 초3·초4 전체 사람 확인과 수락률 정리는 실제 레코드로 같은 도구를 써서 진행한다.

| 항목 | 결정 | 근거 |
|---|---|---|
| LLM 호출 | ai-service `create_llm` 재사용, ai-service 환경(`uv run`)에서 실행. 사용량은 표준 오류에만 남김 | 구조화 출력·재시도를 다시 만들지 않음 |
| 사람 확인 | 두 명. 1차 파일 + 교차 파일 → `compare`로 다른 행 → 합의해 차이 0 → `validate --final` → 적재 | 사용자 결정 |
| 선수 범위 | 같은 교과·학기가 앞선 **초3~6** 성취기준만. 3-1은 선수 후보 없음 | 초1~2는 지식 자료 밖 |
| 앞 학기 | 선수의 마지막 학기 < 이 성취기준의 첫 학기. 학기 정보가 없으면 후보·수락 불가 | |
| COVERS 범위 | 같은 교과·같은 고시 학년군 내용 요소 전체에서 유사도 상위 3(`--top`) | 사회·과학 성취기준 `domainId`는 단원이라 내용 체계 영역과 이어지지 않음 |
| 선수 겹침 | 확인된 COVERS(`--covers`) 또는 이번 COVERS 상위로 겹침 많은 순 상위 10개를 LLM에 주고 0~3개 | 내용 요소가 겹치는 것 우선 |
| evidence 형식 | 부분을 ` \| `로 잇고 `문장: `·`해설: `로 시작하는 부분은 원문 그대로. `validate`가 부분 문자열 검사 | |
| FITS 거르기 | 유형·요소 코드가 틀리거나 인용이 원문에 없으면 버림, 최대 2개 | 근거 없는 유형은 내지 않음 |

```
cd backend/ai-service
uv run python ../../scripts/knowledge/relation_candidates.py --records R --dataset-version kn-YYYYMMDD-NN \
    --embedding http --out ../../scripts/knowledge/relations-reviewed/kn-YYYYMMDD-NN-candidates.csv
python scripts/knowledge/review_relations.py validate FILE --records R [--final]
python scripts/knowledge/review_relations.py compare FIRST CROSS
python scripts/knowledge/review_relations.py stats FILE --records R
python scripts/knowledge/review_relations.py coverage FILE --records R
python scripts/knowledge/manage_datasets.py load --records R --reviews FIRST --dataset D
```

- `--embedding fake`(기본)는 가짜 벡터, `http`는 ai `POST /internal/embeddings`(`AI_URL`·`INTERNAL_TOKEN`, ai에 `EMBEDDING_PROVIDER=openai`와 키 필요)
- `--final`은 미확인 행·`SAMPLE` 확인자 거부. 적재가 돌려주는 `recheck` CSV도 같은 절차로 다시 확인
- LLM 입력은 성취기준 문장·해설, 생각 유형 지침, 내용 요소 글뿐(학생 정보 없음)
- 한계: 실제 LLM 프롬프트 품질은 아직 재지 않음. 첫 실제 실행의 1차 확인 수락률로 보고 프롬프트 판(`relation-candidates-v1`)을 올림. 가짜 벡터는 품질 지표가 아님
- 시험: `scripts/tests/test_knowledge_relations.py`

## 31. 테마 초안 작업·학년별 테마·이야기 열람 (#438)

에픽 #436(주간 테마 LLM 생성과 시작·종료 화면)의 learning 몫. ai 생성 그래프는 #437([ai 17장](ai.md#17-주간-테마-초안-생성-437)), core 프록시·사용량은 #439([core 15절](core-gateway.md#15-테마-초안-관리자-프록시이야기-열람-프록시사용량-theme_draft-439)), web은 #440·#441. 계약은 api-spec 1.3·4.1, learning OpenAPI 1.3.0.

구성: V15(준비·복사)·V16(확정) `weekly_theme.grade`, 버전·요일의 이야기·S3 키·움직임·정답 구조·대화·생각 열기 위치 칸, `theme_story_view`, `theme_draft`, `mission.source` `LLM_THEME`, `mission_version.scene_motion`. `theme/`의 초안 도메인·스케줄러·ai 클라이언트, `_common/storage/AssetUrls`.

### 학년별 테마

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| 학년 | `G3`·`G4`·`G5`·`G6`. 시도 학년 → 테마 학년은 `min(학년, 6)`. 게시 부분 UK `(grade, week_start)` | 담당자 결정 2026-11-10, P26 |
| 기존 학년군 테마 | `G3_4` 행은 `G3`로 바꾸고 같은 내용의 `G4` 복사본(새 ID)을 V15가 만듦. `G5_6` → `G5`·`G6`. 기존 시도·열람 기록의 `theme_id`는 원래 행 | 원래 행을 남기면 FK를 바꾸지 않아도 됨 |
| 마이그레이션 순서 | 옛 게시 UK를 먼저 지운 뒤 복사(복사본도 `grade_band`가 같아 UK에 걸림). 순환 FK는 `SET CONSTRAINTS … DEFERRED` | |
| 복사본 ID | `md5(원래 id \|\| ':G4')::uuid` | 어느 환경에서 돌려도 같은 ID라 테스트로 확인 가능 |
| 전환 호환 | 학생 경로 세 개만 `grade`가 없으면 `gradeBand`(`G3_4` → `G3`, `G5_6` → `G5`)로 읽음. 관리자 경로는 `grade`만 | 학생 테마 조회가 끊기지 않게 |
| 게시 검사 | 미션 학년 범위가 테마 학년을 포함, 초3·초4 논술 불가. 오류 코드 `GRADE_BAND_MISMATCH` → `GRADE_MISMATCH` | 웹은 `errors[].message`만 표시 |

### 이야기·정답 구조·장면

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| 이미지·영상 URL | DB에는 ai가 올린 S3 키, 응답 때 learning이 presigned URL로 변환(AWS SDK S3 presigner). core는 그대로 전달 | 리포트 PDF와 같은 방식. core에는 S3 연결이 없음 |
| URL 유효기간 (기준안) | 1시간(`app.assets.url-ttl`) | 학생이 화면·영상을 보는 동안 열려 있어야 함 |
| presign 대상 | ai 키(`theme-drafts/`로 시작)만. 그 밖의 값은 저장 값 그대로. 버킷 설정이 없으면 ai 키는 null | 관리자가 장면 칸을 자유 글로 넣어 형식을 알 수 없음 |
| 변환 위치 | `MissionService` 학생용 조회 한 곳. 관리자 미션 응답 `sceneUri`는 저장된 키 그대로(테마 편집 응답에는 미리보기 URL 칸을 따로) | 웹이 관리자 응답을 그대로 다시 저장하므로 URL로 바꾸면 만료되는 URL이 저장됨 |
| 문제 전 영상 위치 | 테마 요일 칸(`weekly_theme_day.video_uri`), 응답은 시도의 `themeScene.videoUrl`. ai는 `INTRO`·`OUTRO` 영상만 만들어 채택 테마에서는 null, 관리자가 넣을 때만 사용 | 같은 미션이 학년별 테마 여럿에 들어갈 수 있어 미션 응답에 넣으면 어느 테마 영상인지 정할 수 없음 |
| 정답 구조 공개 | 요일 단서는 그 요일이 `OPEN`·`CLOSED`일 때(→ #484: 그 문제를 학습 완료한 뒤). 종료 이야기·정답·결정적 단서·종료 장면은 엔딩 상태일 때만. 엔딩 판단은 `ThemeEnding` 한 곳(#484 전까지 토·일, #484가 정답 고르기 기준으로 바꿈 34장) | 엔딩 규칙(#483)은 #484 몫. 판단 자리만 두면 #484는 판단만 바꾸면 됨 |
| 시작 이야기 | 그 주 처음 들어왔을 때 한 번(월~토). `intro`는 매일 채움 | 월요일에 안 온 학생도 이야기를 처음부터 봄 |
| 이야기 열람 | `POST …/weekly-theme/story-views {kind}` → `{kind, firstViewThisWeek}`. INTRO는 일요일, OUTRO는 엔딩 상태가 아니면 409 `THEME_STORY_NOT_ALLOWED` | |
| `answer_clue` | 채택 때 `rulesOut`이 비지 않은 마지막 요일의 `clue`로 채움 | ai 응답에 칸이 없어 단서 구조에서 계산 |
| 정답 구조 저장 검사 | `rulesOut`이 비지 않은 날은 그때까지 남은 후보를 적어도 하나 새로 뺌 | 결정적 단서 계산의 전제 |
| 생각 열기 위치 | `x`·`y` 0~100, `seq`는 그날 미션 기준표의 생각 열기 순번, 중복 금지. 위반 400 | |
| 관리자 수정의 이어받기 | 이야기·정답 구조·요일 칸이 본문에 없거나 null이면 현재 버전 값을 이어받고, 빈 값(""·[]·{})이면 비움. 생각 열기 위치는 그 요일 미션이 같을 때만 | 지금 관리자 웹은 새 칸을 보내지 않아 전체 교체면 LLM 테마 내용이 사라짐 |
| 장면 움직임 보존 | 관리자 미션 수정 본문에 `sceneMotion`이 없으면 `sceneUri`가 같을 때만 이전 값을 이어받음 | 관리자 미션 계약을 바꾸지 않으려고 |
| 움직임 형식 | ai 형식 v1(`ThemeMotion`)을 칸 검사 없이 그대로 저장·전달 | `spots.line`은 ai가 단서 결론·정답 이름을 걸러 미리 드러나지 않음 |
| 길이·개수 상한 (기준안) | S3 키 500자, 큰 질문 200자, 후보·정답 100자·10개, 단서 200자, 대화 20줄, 생각 열기 위치 10개, 종료 이야기 2000자. 상수는 도메인 `ThemeLimits` | |

### 테마 초안

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| 상태·다시 생성 | 미션 초안과 같은 전이. 다시 생성은 같은 입력으로 새 초안(`source = ADMIN`), 원래 초안은 그대로. `GENERATING`·`ADOPTED`는 409. 대상을 고르는 부분 다시 생성은 40장(#537) | 자동 초안 부분 UK와 부딪히지 않음 |
| 자동 생성 성취기준 (기준안) | 그 학년이 속한 학년군 표에서 `SOLVE`는 수학, 나머지는 국어. 같은 학년 최근 4주 초안에 쓴 코드는 빼고 무작위 1개. 초3·초4 따져 보기는 서술. #536에서 후보를 학기 대응표의 그 학년·학기로 거름(35장, RAG 안 씀) → 그 뒤 #782·#971로 바뀜: 읽고 쓰기·사건 지문과 맞지 않는 54개 뺌(44·48장), 국어 유형은 생각 유형 짝 표 코드만(52장, 수요일은 51장), 자동 유형은 후보 최대 3개를 ai 작가가 고름(49장) | P15 국어 우선, 문제 해결하기 수학 예외 |
| 빈 유형·빈 주제 | 관리자가 고르지 않은 유형은 자동 규칙으로 채워 `input`에 저장. 주제가 비면 주제 씨앗으로 채움 | ai 요청은 유형 5개가 다 있어야 함 |
| 주간 자동 | 수요일 03:00 KST(`app.theme-draft.weekly-cron`)에 다음 주 초안 — #1169(2026-12-02)부터 학년별 일정(54장). 그 학년·주에 게시 테마가 있으면 만들지 않음. 학년마다 실패 격리 | 쓰지 않을 초안에 ai 비용을 쓰지 않게 |
| 상한·대기 (기준안) | 생성 시도 3회, ai 마감 15분, learning→ai 대기 16분(`app.theme-draft.ai-read-timeout`), 리스 18분, 생성 주기 10초 — #971(2026-11-26)부터 ai 마감 25분·대기 27분·리스 30분(ai.md 30.10) | 실측 후 조정 |
| 서킷 | `ai-theme-draft`. 느린 호출 설정 없음 | 테마 실패가 다른 호출을 막지 않게 |
| 스레드 | `spring.task.scheduling.pool.size` 5. ai 호출은 트랜잭션 밖(16분, #971부터 27분 동안 DB 연결을 잡지 않음) | 긴 ai 대기가 고착 판정 탐지를 밀지 않게 |
| learning 검사 | 요일·유형 배치(월 `ANALYZE`·화 `EVALUATE`·수 `CREATE`·목 `SOLVE`·금 `REFLECT`), 미션 5개 게시 규칙(`DraftRules.learningFailures`), 정답 논리, 글 길이. 대화·장면 키 모양은 보지 않음 | 채택한 테마를 관리자 화면에서 다시 저장할 때 400이 나지 않게 |
| 실패 기록 | `check_results[].failures[].stage`: ai `THEME`·`MISSION`·`REVIEW`·`IMAGE`, learning `LEARNING`, 호출 실패 `AI_CALL`. ai에 보내는 `previousFailures`는 learning 실패를 `THEME`·`MISSION`으로 바꾸고 AI 호출 실패와 사유가 빈 묶음은 뺌. `MISSION` 사유는 `<요일> <검사 코드> <자세히>` | ai 요청 `stage`는 네 값 enum이고 `reasons`는 1개 이상이라 어기면 422로 같은 초안이 계속 실패 |
| ai `failure`가 있을 때 | learning 검사 없이 ai 실패만 기록, 받은 결과는 `output`에 저장 | 관리자가 실패한 초안도 볼 수 있게 |
| 자동으로 못 채울 때 | 관리자 요청은 409(성취기준 표가 비어 있음), 주간 자동은 그 학년만 건너뜀 | 요청 값이 아니라 서버 데이터 문제 |
| 채택 | 미션 5개 `DRAFT`(`source = LLM_THEME`, 학년 범위 = 테마 학년, 요소 배점 1)와 테마 `DRAFT`를 한 트랜잭션. `MissionService.createFromDraft`에 출처 인자를 더해 재사용 | |
| 응답 장면 | 생성 결과가 있으면 장면 7개를 INTRO·MON~FRI·OUTRO 순으로 항상 넣음(값이 없으면 null) | 웹이 고정 순서로 그릴 수 있게 |
| 기능 간 호출 | 성취기준은 `MissionService.standards`, 게시 여부는 `WeeklyThemeAdminService.publishedExists`. 테마 ai 요청 타입은 `theme/client`에 따로(`AiThemeStandard`·`AiThemeElementCode`) | 기능 간 호출은 상대 기능의 service로만, client는 다른 기능 client를 참조하지 않음 |

### 주제 씨앗 (2026-11-11)

주제가 비면 ai가 공원·탐정으로 쏠려(#437 실측) learning이 주제 씨앗을 골라 `topic`에 넣는다. 계약 변경 없음.

- 형식: `뭉치 역할: <역할(차림)> / 장소: <장소> / 찾는 대상: <대상>`. 목록 24개(`ThemeTopicSeeds.ALL`, 기준안). 찾는 대상은 잃어버린 물건·길 잃은 동물만(사람 탓 줄거리 없음)
- 주간 자동은 항상, 관리자 요청은 `topic`을 비웠을 때. 관리자가 쓴 주제와 다시 생성은 그대로
- 같은 학년에서 쓴 씨앗은 목록 개수만큼의 주 동안 제외(초안 상태 무관). 같은 주 다른 초안의 씨앗도 제외. 남는 게 없으면 가장 오래전에 쓴 것
- 계절(기준안): 봄 3~5월·여름 6~8월·가을 9~11월·겨울 12~2월. 계절이 맞지 않는 씨앗 4개는 그때만
- **#634 줄거리 종류(2026-11-16 설계 확정·learning 구현)**: 씨앗에 종류(`StoryType`)를 붙임. 위 11-11 기록 중 형식·목록 개수·제외 기간·계절 씨앗 수는 아래로 바뀜
  - 형식 `줄거리: <종류> / 뭉치 역할: <역할(차림)> / 장소: <장소> / <라벨>: <대상>`. 라벨은 잃어버린 것 찾기·보물 쪽지 따라가기 `찾는 대상`, 동물 장난꾸러기 찾기·발자국 주인 찾기 `밝힐 것`(대상에 정답 동물 이름을 쓰지 않고 `…동물`로 끝냄. ai가 대상 글을 미션·대화·그림에 그대로 넘겨서). 가장 긴 씨앗 86자(주제 상한 100자 안, 시험으로 확인)
  - 목록 36개(기준안): 잃어버린 것 24개 그대로 + 보물 쪽지 4·동물 장난꾸러기 4·발자국 주인 4. 경찰관 2(장난꾸러기·발자국)·소방관 1 포함. 계절 씨앗 6개(사과 과수원 가을·뒷산 눈길 겨울 추가), 어느 계절이든 종류마다 씨앗 3개 이상. ②④⑤ 가족은 1차 실측 통과 뒤 씨앗을 더해 켬(씨앗이 없는 종류는 고르지 않음)
  - 고르기(`ThemeTopicSeeds.choose`): ① 종류 — 계절에 맞는 씨앗이 있는 종류 중 같은 학년 직전 주 초안(그 주 초안 모두, 상태 무관) 종류를 빼고 무작위, 모두 빠지면 빼지 않음(설계 17.8.3 "종류 금지는 풀지 않음"과 다른 점: 직전 주 초안이 여러 개면 네 종류가 모두 빠질 수 있어 그때만 풂) ② 씨앗 — 그 종류 안에서 같은 학년 최근 씨앗(목록 개수 = 36주)·같은 주 다른 초안 씨앗·같은 학년 최근 4주 역할(`ROLE_WEEKS`, 기준안, 종류를 넘어 셈)을 빼고 무작위 ③ 남는 게 없으면 최근 씨앗을 풀고(역할 지킴) → 역할도 풂, 풀 때는 가장 오래전에 쓴 것. 같은 주 씨앗은 마지막까지 빼고, 종류는 끝까지 지킴
  - 비교: `ThemeTopicSeeds.parse`로 읽어 (역할 이름(괄호 앞), 장소, 대상) 묶음으로 비교 — 옛 형식 주제는 잃어버린 것 찾기로 읽어 같은 씨앗으로 셈. 관리자가 쓴 자유 글·모르는 종류 이름·라벨이 종류와 안 맞는 글은 null(셈에서 빠짐, 예외 없음 — 예외면 그 학년 주간 자동 초안이 조용히 빠짐)
  - **② 출처·정체 켬(2026-11-16, ai.md 17.8.13)**: `StoryType`에 `ORIGIN`(출처 찾기)·`GIFT`(선물 상자 수수께끼)·`SECRET_INGREDIENT`(비밀 재료 찾기), 넷째 칸 라벨 `손에 든 것`(읽기 정규식에도), 씨앗 4개씩(역할: 수의사·택배 기사·탐정·우체부·마술사·사진가·요리사·제빵사·식품 연구원·농부, 대상 글에 선물·재료 이름과 색을 쓰지 않음) → 목록 48개, 다시 쓰지 않는 기간 48주(위 36은 1차 값)
  - **④ 때·길·방법 켬(2026-11-17, ai.md 17.8.17)**: `StoryType`에 `WHEN`(시간 탐정, 라벨 `밝힐 것`, 대상 글은 '…때'로 끝나고 시각을 쓰지 않음)·`ROUTE`(어느 길로 왔을까, `손에 든 것`)·`VEHICLE`(무엇을 타고 왔을까, `밝힐 것`, 대상 글은 '…탈것'으로 끝나고 역할·장소·대상에 후보 탈것 이름을 쓰지 않음 — ai가 엔딩 전 글의 후보 이름을 막음), 씨앗 4개씩(시간 탐정 '놀이터에 눈사람을 만든 때'는 겨울 씨앗, 여객선 후보가 나올 수 있게 탈것 씨앗 둘은 바닷가·섬마을) → 목록 60개, 다시 쓰지 않는 기간 60주, 가을 주 고를 수 있는 씨앗 54개. 시험 `ThemeTopicSeedsTest`에 ④ 대상 글 규칙을 더함(건수 9 그대로)
  - **⑤ 소리 켬(2026-11-17, ai.md 17.8.18)**: `StoryType`에 `SOUND`(소리 탐정, `밝힐 것`, 대상 글은 '…밤마다 들린 소리'로 끝나고 장소·대상에 후보 동물·물건 이름과 ai 소리 사실표의 소리 난 곳 값을 쓰지 않음), 씨앗 4개(할머니 댁 시골집·숲속 캠핑장·시골 학교·바닷가 민박집, 계절 없음) → 목록 64개, 다시 쓰지 않는 기간 64주, 가을 주 고를 수 있는 씨앗 58개. 다섯 가족 모두 켬
  - 서비스(`ThemeDraftService.seedTopic`): `findInputs`를 기간만 달리해 세 번(목록 개수만큼의 주·1주·4주) + `findWeekInputs`. DB·OpenAPI 모양 그대로(설명 문구만)
  - 시험: `ThemeTopicSeedsTest` 9건(목록·라벨·계절·읽기·종류 금지와 풀기·씨앗 제외·단계적 풀기·옛 형식), `ThemeDraftServiceTest` 주제 씨앗 2건(종류마다 하나 남긴 최근 씨앗 제외, 직전 주 종류·4주 역할 제외)
  - 상세는 [ai.md 17.8](ai.md)·이슈 #634. 웹 목업(`frontend/web/src/mocks/handlers/adminThemeDrafts.ts`)의 예시 주제는 옛 형식 그대로 둠(웹 브랜치는 다른 작업 중, 화면 동작과 무관)
  - **뭉치 역할 = 해결사 직업만(사용자 결정 2026-11-18, #779, ai.md 29)**: 해적 선장·농부·화가·마술사처럼 장소에 맞춘 의상 역할은 왜 그 역할이 사건을 푸는지가 약했음(초5 보물 쪽지 '해적 선장 / 바닷가 마을 놀이터 / 이웃 할머니가 숨긴 보물 상자'). 역할은 사건을 해결하거나 찾아 주는 해결사 직업 16가지(기준안)에서 장소에 맞게 고름: 탐정·경찰관·교통 경찰·소방관·바다 구조대·산악 구조대·눈 순찰대·숲 순찰대·동물 구조대·과학 수사대·보물 탐험대·비밀 요원·마을 지킴이·시간 탐정·소리 탐정·맛 탐정. 테마 느낌은 장소·사건이 맡음(바닷가·갯벌·섬은 바다 구조대, 숲·캠핑장은 숲 순찰대, 동물 사건은 동물 구조대 등). 64개 씨앗의 역할(차림)만 바꾸고 종류·장소·대상·계절은 그대로, 종류별 개수 그대로. 보물 쪽지 4개는 역할이 서로 다름(보물 탐험대·마을 지킴이·탐정·비밀 요원, 단계적 풀기 시험이 역할 차이를 씀). 바뀌기 전 주제로 만든 초안도 같은 (역할 이름, 장소, 대상) 비교라 옛 역할 이름은 새 씨앗과 겹치지 않음(최근 씨앗·4주 역할 제외에서 옛 주제는 다른 씨앗으로 셈). 시험: `ThemeTopicSeedsTest`의 같은 주 씨앗 예시 '수의사(' → '동물 구조대('. ai 줄거리 규칙에도 같은 기준(자유 글 주제일 때 역할을 해결사 직업으로, 씨앗 형식이면 씨앗 역할 그대로)
  - **차림의 옷은 소매 없는 조끼로(사용자 결정 2026-11-19, #779, ai.md 29)**: 제복·방화복·실험 가운처럼 몸을 감싸는 옷을 입히자 뭉치 몸 옆 울퉁불퉁한 곳이 소매로 그려져 손 두 개와 합쳐 팔이 넷처럼 보였음(옷 입힌 뭉치 그림 실측, 앞치마만 입힌 농부는 괜찮음). 씨앗 차림 3종을 바꿈: 경찰관(경찰 제복·경찰 모자) → (경찰 모자·경찰 배지 조끼), 소방관(방화복·소방 헬멧) → (소방 헬멧·반사띠 조끼), 과학 수사대(실험 가운·고글) → (고글·하얀 가운 조끼). 역할 이름은 그대로라 최근 4주 역할 비교에 영향 없음, 씨앗 비교 묶음(역할 이름·장소·대상)도 그대로. 시험 변경 없음(`ThemeTopicSeedsTest` 9건·`ThemeDraftServiceTest` 16건 통과)
  - **#782 장소 목록(2026-11-19, 기준안 — 확인 전)**: 위의 씨앗 64줄·비교 묶음(역할 이름, 장소, 대상)·기간 64주·역할 고정과 단계적 풀기는 45장으로 바뀜(장소 목록 파일, 종류 → 장소 → 사건 → 역할, 비교 묶음 (종류, 장소, 대상), 주제 글 끝 칸 갈래·성격)

### 자동 성취기준의 한계와 다음 설계

#438 때 적은 한계(학년군 표에서 골라 초3에 4학년 내용이 뽑힘, 학기 규칙 기준안, RAG 후보 풀 설계)는 #536에서 학년·학기 후보 풀로 해결·변경했다(35장). 학기 규칙은 `weekStart`가 3월 1일~8월 15일이면 1학기, 그 밖은 2학기(사용자 결정 2026-11-12). 국어처럼 두 학년 공통 코드는 ai 검토 `GRADE_VOCAB`이 학년 수준을 본다.

### 남은 확인

- presigned URL 한계: 응답마다 주소가 바뀌어 브라우저 캐시가 맞지 않음. 임시 자격 증명으로 서명하면 1시간보다 일찍 만료될 수 있음
- 주간 자동 시각에 learning이 모두 내려가 있으면 그 주 자동 초안이 생기지 않음(관리자 요청으로 대신)
- 처리된 것: 정답 고르기·엔딩·`sundayTheme`은 34장(#484), learning S3 읽기 역할은 infra 9.8(#652)

테스트: `ThemeGradeMigrationTest`, `ThemeAnswerRulesTest`, `AssetUrlsTest`, `ThemeDraftServiceTest`, `ThemeDraftConcurrencyTest`(레플리카 4곳, 느린 ai 대기 중 내부 API 즉시 응답), `ThemeDraftAiStubFlowTest`, `ThemeTopicSeedsTest`, `scripts/tests/test_theme_drafts_contract.py`.

## 32. 일일 리포트 완료일 조회 지원 (#391)

`/internal/records/students/{studentId}/daily-attempts`는 같은 KST 날짜의 COMPLETED 시도를 완료 시각으로 찾는다. 기존 제출일 기준 P08 목록은 유지한다. 기존 RecordPage/원문 제외 정책·학생 scope·삭제 표식을 재사용하며 새 DB 컬럼은 없다. 전날 제출·오늘 완료, 진행 중 제외, 다른 학생 제외를 서비스 DB 테스트로 검증한다. 테마·context 자체 구현은 #385 범위다.

### #391 후속 반영

기록 목록·상세·daily-attempts에 실제 `attempt.context`를 추가했다. 주간 요약은 `WeeklyThemeReportService`가 #207 비교 로직을 재사용해 `reviewRetries[].comparison`에 상태와 요소 변화만 담는다. 학생 범위를 검사하고, 미마무리 시도는 null이며 원문·인용은 전달하지 않는다. 위 #385 이력의 기록 context 후속은 이 변경으로 완료했고 학생 시도 상세 context는 이번 범위 밖이다.

## 33. 지식 코드 조회 내부 API (#469, 2026-11-12)

> #470을 진행하지 않아(에픽 #463 중단) 아래의 learning 미션 초안 직접 호출·ai 테마 생성 HTTP 호출·ai 대기 시간은 만들지 않았다. 지금 두 경로는 호출처가 없다(api-spec 4.1 내부 경로 표). 아래는 당시 기록이다.

### 확정 범위와 선행 변경

[#463 팀 결정](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/issues/463#issuecomment-6797018586), [#469 범위 조정](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/issues/469#issuecomment-6797026238), #466·#470 담당자의 11/12 확인에 따라 C5는 코드 조회 두 경로만 제공한다. #547이 병합된 develop `7643cedd`를 반영했다. 이전 다섯 API와 벡터 검색 실험 기록을 현재 완료 기준으로 사용하지 않는다.

| 유지·완료할 작업 | 범위에서 제외한 작업 |
|---|---|
| 성취기준 코드 조회, 생각 유형 지침 조회 | `search`, `theme-candidates`, `learned` |
| ACTIVE 판 조회, 근거 참조, 학년 일치 여부, 확인된 관계 | 질의 벡터, 임베딩 모델 대조, 유사도 기준·k, 재귀 선수 판정 |
| 질의 2초 예산과 지연 기록 | `HOLD` 처리 협의, 주제 벡터·배움 판정 예시 |

learning V17은 #466에서 이미 적용한 마이그레이션이다. 조회 매퍼·시험 데이터에서 삭제된 임베딩 컬럼 참조를 없앴으며 이 PR에 새 마이그레이션은 없다. V14→V17 실행 이력에 필요한 pgvector 확장은 유지한다. ai의 C6 임베딩 API와 #468 오프라인 관계 후보 생성은 별도 기능으로 유지하고 회귀 검사했다.

### 제공 계약과 #470 호출 방법

| 호출 | 반환·용도 |
|---|---|
| `GET /internal/knowledge/standards?codes&grade&thinkingType` | 코드별 성취기준 문장·해설, 영역 내용 체계·고려 사항, 교과 지침, `fits`·`covers`, 선택한 생각 유형 지침 |
| `GET /internal/knowledge/thinking-types/{type}` | 생각 유형의 팀 작성 지침과 출처 표기 |
| `KnowledgeService.standards(codes: List<String>, grade: Int?, thinkingType: String?)` | HTTP 컨트롤러와 동일한 `KnowledgeBundle`. learning 미션 초안은 이 메서드를 직접 호출 |
| `KnowledgeService.thinkingType(type: String)` | HTTP와 동일한 `ThinkingTypeResponse` |

ai 테마 생성은 HTTP 경로를 사용한다. ai 호출 대기 시간과 C7 생성 연동은 #470 범위다. HTTP는 기존 내부 토큰과 SYSTEM 역할을 요구하며 학생 정보는 입력받지 않는다. 직접 호출도 같은 입력 검사·조회 서비스·읽기 트랜잭션을 거친다.

- C5 응답은 [api-spec 4.1.2](../design/api-spec.md#412-교육과정-지식-내부-api-463-계약-464-c5-구현-469), 두 서비스 OpenAPI, ai `contracts.py`·`fake.py`·계약 시험을 함께 맞췄다.
- `codes`는 1~10개, `grade`는 선택값 초3~6, `thinkingType`은 선택값 5유형이다. `gradeMatch=false`여도 요청한 코드는 반환한다. 학년으로 조회 결과를 삭제하는 필터가 아니다.
- ACTIVE 판 하나의 `version`을 모든 조각·관계의 `dataset_version`에 사용한다. REPEATABLE READ 읽기 트랜잭션으로 조회 중 판과 본문이 함께 변경돼도 하나의 스냅숏만 반환한다. LOADING·RETIRED 판은 읽지 않는다.
- 각 근거 조각에는 `{kind, id, datasetVersion}`을 붙인다. 사람이 확인하지 않은 관계는 제외하며 `fits=[]`, `covers=[]`는 정상 응답이다. 관계를 추정해 채우지 않는다.
- 남는 200 응답 사유는 `NO_ACTIVE_DATASET`, `CODE_NOT_FOUND`다. 일부 코드만 없으면 정상 항목과 `missingCodes`를 함께 반환하고, 모든 요청 코드가 없을 때 `CODE_NOT_FOUND`다.
- 벡터 전용 409와 세 사유 `BELOW_THRESHOLD`·`NO_CANDIDATE`·`NO_REVIEWED_RELATION`은 계약에서 제거했다. 제거된 POST 세 경로는 404이며 이전 클라이언트는 이 경로를 더 호출하면 안 된다.

### 시간 예산과 운영 한계

`app.knowledge.query-timeout-ms`는 기본 2000ms, 허용 범위 1~2000ms다. 각 SQL에 남은 `statement_timeout`을 적용하고 DTO 구성·트랜잭션 종료 뒤에도 예산을 확인한다. 로그에는 작업 이름·성공/실패/시간 초과·소요 시간만 남기며 지식 본문과 토큰은 남기지 않는다.

실제 PostgreSQL에서 테이블 잠금을 유지했을 때 요청이 취소되어 500 `INTERNAL_ERROR`로 끝났고, 잠금 해제 후 다음 요청은 200으로 복구했다. 이번 실행의 시간 초과 로그는 2,007ms다. 2초는 질의 취소 예산이며 취소 전달·정리·HTTP 전송을 포함한 절대 응답 상한이 아니다. 공유 연결 풀 획득 대기를 여기서 강제로 중단하지는 못한다. ai 대기 시간은 #470에서 이 한계를 고려해 정한다.

### 실제 적재본 검증

일회용 PostgreSQL에 V17까지 마이그레이션·시드를 적용하고 #466 관리 API로 `curriculum-v1.jsonl` 1,341건을 적재·활성화했다. 구성은 성취기준 331·영역 114·내용 요소 886·교과 지침 5·생각 유형 지침 5다. 사람 확인 관계는 0건 그대로이며 확인된 것으로 바꾸지 않았다.

| 질의 사례 | 횟수 | 확인한 결과 | 지연 최소~최대 |
|---|---:|---|---:|
| `4국02-04`, `4수01-06`, `4과01-01`, `4사01-01`, `4도01-01` | 5 | 원문 문장·해설 일치, 영역·교과·유형 지침, `gradeMatch=true`, 빈 관계 | 15.992~28.198ms |
| 위 다섯 코드에 학년 6 요청 | 5 | 코드를 유지하면서 `gradeMatch=false` | 16.535~21.390ms |
| ANALYZE·EVALUATE·CREATE·SOLVE·REFLECT | 5 | 각 유형 출제 지침, 동일 ACTIVE 판의 근거 | 9.750~11.304ms |

값은 로컬 Spring MockMvc→실제 서비스→MyBatis→PostgreSQL 호출 15건의 경과 시간이다. 실제 네트워크 지연·AWS 부하 성능·생성 품질을 측정한 값은 아니다. 실행마다 소폭 달라지며 15건 모두 2초 미만을 검사한다. 코드 조회의 HTTP JSON과 서비스 직접 호출 DTO도 일치했다. 전체 응답·지연은 테스트가 `backend/learning-service/build/contracts/knowledge-actual-observations.json`에 재생성한다.

실행 중인 learning의 읽기 전용 관측 도구도 코드 두 경로로 바꿨다. 내부 토큰을 환경 변수 `INTERNAL_TOKEN`으로 제공한다.

```sh
python scripts/knowledge/query_examples.py --learning-url http://127.0.0.1:8081 --cases scripts/knowledge/samples/query-examples.sample.json --output knowledge-observations.json
```

도구는 활성 판 확인 1회와 코드 5개·유형 5개를 조회한다. 판 교체·하위 근거 판 불일치·HTTP 실패 때 완료로 표시하지 않고 부분 결과를 보존한다. 분류 표시는 검토 인증이 아니며 `qualityAssessment=not_evaluated`를 유지한다.

### 조정된 해야 할 일

- [x] 성취기준 코드 조회와 생각 유형 지침 조회 구현
- [x] learning 직접 호출용 공개 서비스 메서드와 HTTP의 동일 DTO 제공
- [x] ACTIVE 판·같은 판의 조각/관계·근거 참조·빈 관계 처리
- [x] 사유를 `NO_ACTIVE_DATASET`·`CODE_NOT_FOUND`로 정리
- [x] 벡터 API·전용 오류/사유/설정/DTO 제거 및 api-spec·OpenAPI·ai 계약/가짜 구현/시험 동기화
- [x] 기본 2초 질의 예산·지연 로그·잠금 취소·복구 검사
- [x] 샘플과 실제 적재본의 조회·학년 일치·유형·내부 인증·판 교체 검사

### 조정된 완료 조건

- [x] 유지하는 두 API의 정상·근거 없음·오류·인증 시험 통과
- [x] #466 V17 적재/활성화와 연결하고 삭제된 임베딩 컬럼을 참조하지 않음
- [x] 실제 추출본의 코드 5개·학년 불일치 5개·생각 유형 5개 결과와 지연 기록
- [x] HTTP와 직접 서비스 호출의 `KnowledgeBundle` 일치
- [x] API 명세·OpenAPI·ai 모델/가짜 구현의 계약 검사 통과
- [x] learning 전체 테스트·빌드, ai 회귀 검사, 저장소 스크립트 검사 통과

### 검증 결과

- learning `test bootJar`: 476개 통과, 실패·오류·건너뜀 0개, 실행 JAR 빌드 성공. 실제 PostgreSQL 기반 적재/조회·동시성 시험을 포함한다.
- 지식 정상/근거 없음/400·401·403 HTTP JSON 10개가 OpenAPI 검사에 통과했다. 실제 추출본 질의 15개의 전체 응답도 OpenAPI와 ai Pydantic 모델 양쪽에 일치했다. 기존 커뮤니티·테마 요약 응답 계약 검사도 통과했다.
- ai 전체 pytest 719개 통과. 최종 공유 함수·가짜 응답 변경 후 지식·임베딩 묶음 44개를 재실행해 모두 통과했다. Ruff check·format도 통과했다.
- 저장소 스크립트 최종 304개 중 303개 통과·기존 조건부 1개 제외. 관측 도구 회귀 시험 5개를 포함한다. 제외 항목은 원본 HWP 경로(`KNOWLEDGE_SOURCE_DIR`)가 필요한 재추출 동일성 시험이며, 커밋된 실제 JSONL 적재·조회는 위에서 검증했다.

위 결과는 로컬 검증이다. #470의 생성 연동 완료·생성 품질 승인·운영 배포·원격 PR CI 완료를 의미하지 않는다. 이슈 원문의 벡터 조회 세 경로와 관련 완료 조건은 합의로 제외된 것이며 구현 완료로 체크하지 않는다.

## 34. 주간 테마 누적 공개·정답 고르기·엔딩·당일 풀이 (#484)

P23·P20·P21 개정(#483)의 learning 몫. core #485(`sundayTheme` 전달·포인트 사건)·report #486(요약 표시)이 기준안 칸 이름으로 먼저 구현해 둔 것을 그대로 맞췄다(#484 코멘트: core #485·#506, report #486 PR #534). 33장은 #469가 먼저 썼다. #536도 장을 더하므로 병합 순서에 따라 번호를 다시 맞춘다.

구성: V18 `theme_answer_pick`, 학생 내부 경로 1개 추가(`POST /internal/students/{id}/weekly-theme/answer-picks`), `ThemeWeek.stateOf`·`WeeklyThemeService`·`ThemeEnding`·`CommunityService.requireCompleted` 수정. 시도 시작·주간 테마 조회·되돌아보기·이야기 열람이 `sundayTheme` 쿼리를 읽는다.

### 결정

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| 요일 상태 | 그 요일 KST 00:00 전 `LOCKED`, 공개 뒤 토요일까지 `OPEN`, 일요일 `CLOSED`. `sundayTheme=true`면 일요일도 `OPEN` | state-diagram 3.2.1. core는 일요일이고 상품이 허용할 때만 true를 보내므로 평일·토요일은 값과 무관 |
| 마무리한 문제 신규 시작 | 그 주에 같은 문제 `THEME_DAY` 시도를 마무리했으면 409 `THEME_DAY_CLOSED`. 진행 중 시도 이어하기는 지금처럼 검사 없음 | core #506 부탁. 재시작마다 AI 피드백 호출이 생기고 토요일 다시 풀기를 우회할 수 있음 |
| 일요일 거부 코드 | 새로 만들지 않음. 신규 시작 `THEME_DAY_CLOSED`, 다시 풀기·되돌아보기 `THEME_REVIEW_NOT_ALLOWED`, 이야기 `THEME_STORY_NOT_ALLOWED` | 설계 기준안 그대로. core는 받은 코드를 그대로 넘기고 web 목업에도 있음 |
| 정답 고르기 방식 | 별도 경로 `answer-picks {pick}` + 새 표 `theme_answer_pick`(학생·주당 1행). 시도 계약은 그대로 | 사용자 결정 2026-11-12. 시도(attempt)에 칸을 더하면 모든 미션 흐름·시도 계약이 바뀜 |
| 고를 수 있는 때·횟수 | 그 주 금요일 문제 `THEME_DAY` 시도를 마무리(`finished_at`)한 뒤, 한 주 한 번. 다시 고르지 않음 | 사용자 결정 2026-11-12. 설계 "금요일 문제 끝" |
| 엔딩 판정 | 저장하지 않고 계산: 고르지 않음 `NOT_ENDED`, 맞힘 `ENDED`, 틀림이면 **고른 뒤** 금요일 문제 `THEME_REVIEW` 시도를 마무리했을 때 `ENDED` | state-diagram 3.2.2. 고르기 전 다시 풀기는 "오답 → 다시 풀기"가 아니므로 세지 않음(새로 정한 값) |
| 고를 때 저장하는 값 | `mission_id`(고를 때 금요일 문제)·`pick`·`correct`(고를 때 정답과 같았는지)·`picked_at` | 고른 뒤 관리자가 정답·요일 문제를 고쳐도 판정이 흔들리지 않게 |
| 정답 고르기 거부 | 후보 밖·빈 값 400 `VALIDATION_FAILED`, 큰 질문 없는 테마·금요일 문제 마무리 전·이미 고름·무료 일요일 409 `THEME_PICK_NOT_ALLOWED`(새 코드) | 기존 코드는 뜻이 달라 새로 둠 |
| 요일 단서 공개 | `clue`·`rulesOut`은 그 문제를 그 주에 학습 완료(그 주 테마 시도 아무거나)한 뒤 | ai.md 17장 사용자 결정 2026-11-11 "미션을 마쳐야 단서", 기준은 학습 완료(사용자 결정 2026-11-12). #438은 `LOCKED`가 아닐 때였음 |
| 당일 풀이 `completedOnDay` | 기존 계산 그대로(그 요일 문제 `THEME_DAY` 시도를 그 요일 KST 안에 학습 완료) | core #485 칸 이름 그대로 |
| 주간 완주 `finished` | 다섯 문제 각각 그 주 테마 시도(`THEME_DAY`·`THEME_REVIEW`)로 일요일 00:00 KST 전에 학습 완료 | P21 "토요일 23:59:59까지, 일요일 제외". "학습 완료"는 report #486의 `completedInWeek`(그 주 테마 시도 안에 학습 완료)와 같은 기준이라 report 검증(완주면 다섯 요일 모두 `completedInWeek`)과 맞음 |
| 요약 `completedInWeek` | 그 주 테마 시도 안에 학습 완료(일요일 포함) | report #486 칸 이름 그대로. `days[].completed`는 이름·뜻 유지(#507) |
| `review.missions[].missed` | 공개됐지만(`LOCKED` 아님) 아직 마무리하지 않음(진행 중 포함) | api-spec 2.11, 칸 이름은 core·report 호환으로 유지 |
| `perfectAttendance` | 만들지 않음. 개근은 기존 `completed` | core #506 결정 |
| 커뮤니티 엔딩 전 잠김 | 정답 고르기 문제 = 큰 질문·정답이 있는 테마 버전의 금요일 문제. 학습 완료했어도 그 문제로 고른 주 중 `ENDED`인 주가 없으면 403 `COMMUNITY_LOCKED_UNTIL_ENDING`(고르지 않았으면 잠김) | P20. 새 코드는 사용자 결정 2026-11-12(core가 `COMMUNITY_LOCKED` 문구를 "이 미션을 마무리하면…"으로 고정해 덮어씀) |

### API 변경

| 경로 | 바뀐 것 |
|---|---|
| `POST /internal/missions/{id}/attempts` | 쿼리 `sundayTheme` 읽음. 409 `THEME_DAY_CLOSED` 뜻 넓힘(공개 전·무료 일요일·이미 마무리) |
| `GET …/weekly-theme` | `days[].completedOnDay`·`finished`·`ending` 추가, `days[].clue`·`rulesOut` 공개 조건, `state`·`review.open`·`missed` 뜻, 쿼리 `sundayTheme` |
| `POST …/weekly-theme/review-views` | 토요일·프리미엄 일요일만, 쿼리 `sundayTheme` |
| `POST …/weekly-theme/story-views` | 쿼리 `sundayTheme`(계약에 빠져 있던 파라미터 추가), OUTRO는 엔딩 기준 |
| `POST …/weekly-theme/answer-picks` | 새 경로 `{pick}` → `{correct, ending, answer}` |
| `GET …/weekly-theme/summary` | `days[].completedInWeek`·`finished`·`ending` 추가 |
| `GET /internal/community/missions/{id}/posts`, 반응 | 403 `COMMUNITY_LOCKED_UNTIL_ENDING` 추가 |

### 같이 고친 파일

- 설계: state-diagram 3.2.1·3.2.2(#506이 지우라고 한 "#484 구현 전까지 허용" 문구 포함), sequence-diagram 3.4·3.6.1·3.7, api-spec 오류 코드·상태값·2.9·2.11·4.1(공개 경로 `answer-picks` 줄·커뮤니티 잠김 문구는 core #550이 먼저 씀), functional-spec 개정 요약·FN-RET-05, class-diagram 4.4, ERD 4.2.1(`theme_answer_pick`)·길이 대조 목록·attempt.context·학생 삭제, usecase·user-flow, README·docs/README 상태 문구
- web: 학생 포인트 안내의 당일 풀이·주간 완주 "준비 중" 표시 제거(`domain/retention.ts` `POINT_RULES.preparing`, `StudentPoints.tsx`, `tests/retention.test.ts`). #525가 "#484가 칸을 내보내면 지운다"로 넘긴 일이고 #506 완료 조건(화면 안내 = 실제 적립)
- 계약·검사: learning OpenAPI, `scripts/verify_db_schema.py`(음성 검사 3건), `test_weekly_theme_contract.py`(테마 5경로 `sundayTheme` 선언), `test_record_exists_openapi.py`(learning 경로 수 +1, develop #469 반영 뒤 76), gitops local learning migration `revision` v17 → v18
- learning 쪽에서 고치지 않은 다른 담당 몫: core `contracts/openapi/core-service.yaml`(4246·6514행 "#484 전까지" 설명)·`core-gateway.md` 18절 기준안 표시, report.md "#484 병합 뒤 실제 응답 대조"(report #486 남은 일)

### 한계

- 정답을 고르지 않고 주가 끝나면 엔딩이 없다(설계 3.2.2 그대로). 화면에서 금요일 문제 뒤 고르기를 놓치지 않게 하는 것은 web(#440·#487)
- 고른 뒤 관리자가 후보·정답을 고치면 `correct`는 고를 때 값을 쓴다
- `AttemptService`의 시각은 주입한 시계가 아니라 `Instant.now()`라 완료 시각 테스트는 행을 직접 넣는다(#385 그대로). 같은 트랜잭션 MyBatis 세션 캐시도 24장 그대로라 시험에서 학생을 나눠 확인
- core는 #550(PR #551)으로 공개 경로 `POST /api/v1/students/me/weekly-theme/answer-picks`와 `COMMUNITY_LOCKED_UNTIL_ENDING` 공개 문구를 먼저 병합했다. 경로·쿼리(`grade`·`date`·`sundayTheme`)·본문·응답·코드가 learning과 같고, `test_weekly_theme_contract.py`의 learning 계약 대조가 이 PR부터 켜진다

테스트: `WeeklyThemeServiceTest`(누적 공개·일요일·마무리한 문제 409·정답 고르기·엔딩·단서 공개·당일 풀이/주간 완주·요약·커뮤니티 잠김), `WeeklyThemeControllerTest`(`sundayTheme`·`answer-picks`), `AttemptThemeStartTest`, `AttemptControllerTest`, `ThemeAnswerRulesTest`(엔딩 판정). learning 471개, scripts 303개, `check_db_migrations.py`(learning 37표·329칼럼, 음성 검사 63), 요약·커뮤니티 실제 응답 계약 검사 통과.

## 35. 주간 테마 자동 성취기준 룰 베이스 (#536, 2026-11-12)

> 2026-11-19~27 #782·#971로 후보 풀이 바뀜: 자동 후보에서 빼는 성취기준(44·48장), 후보 3개를 ai 작가가 고름(49장), 국어 유형 생각 유형 짝 표(51·52장). 학기 단계·학기 경계·교과(문제 해결하기만 수학) 규칙은 그대로다. 아래는 당시 기록이다.

팀 결정(2026-11-11, 에픽 #463 정리 코멘트)으로 생성에 RAG(벡터 검색·임베딩)를 쓰지 않고 성취기준은 코드 규칙으로 고른다. 31장 "자동 성취기준의 한계와 다음 설계"의 학년 한계(초3 테마에 4학년 성취기준이 뽑힘, #437 실측 초3 실패 3건)를 #465 학기 대응표로 없앴다. 설계(class-diagram 4.4 "자동 성취기준 후보 풀")대로 learning이 계속 고르고 **후보 풀만** 바꿨다. ai 요청 `missions[].standards` 계약·DB·ERD는 그대로다.

### 정한 것

| 항목 | 내용 | 근거 |
|---|---|---|
| 후보 단계 | 교과마다 학년군 표(`standardsOf`)를 학기 대응표로 나눈 학기 단계 `candidatePools`: ① 이번 학기(`ThemeSemester.of`, 예: `4-2`) ② 같은 학년군에서 이번 학기까지 배운 학기(`ThemeSemester.soFar`, 예: 3-1~4-2). 앞 단계에서 최근 4주 코드·이미 고른 코드를 빼고 남는 게 있으면 그 단계에서 무작위. 학년군 표는 단계가 아니라 따로 두는 마지막 대체(`StandardCandidates.table`, 아래 "학기 후보가 없을 때") | 설계의 "지식 서비스 → 학년·학기 → 학년군 표"에서 RAG 단계(#466·#469)를 빼고, ②를 더함(사용자 결정 2026-11-12). ②는 이미 배운 내용이라 학년 어휘 문제가 없고 위 학년 내용은 그대로 막힘 |
| 모든 단계가 최근 코드뿐일 때 | ① 단계에서 가장 오래전에 쓴 코드(최근 초안 조회가 `created_at` 순, 같은 코드면 마지막 사용 기준). 학년군 표로 넘어가지 않음. 처음 기록(#438)의 "최근 코드도 후보로 되돌려 무작위"에서 바꿈 | 사용자 결정 2026-11-12. 주제 씨앗(`ThemeTopicSeeds.choose`)과 같은 방식으로, 반복하더라도 간격이 가장 길게. 처음 구현은 학년군 표를 ③ 단계로 두어 ①·②가 최근 코드뿐이면 ③의 위 학년 코드를 골랐다(1년 시뮬레이션: 초3 1학기 6번·초5 1학기 15번). 단위 시험이 ③도 최근 코드인 경우만, 글 실측이 첫 선택만 봐서 못 잡았고, 2026-11-12 고침 |
| 학기 대응표 위치 | learning 리소스 `resources/knowledge/semester_map.csv`(원본 `scripts/knowledge/semester_map.csv`의 사본), 시작 때 한 번 읽음(`StandardSemestersConfig`, 형식이 다르면 시작 실패) | 이슈 지침: 지식 판 적재·활성화에 기대지 않음. learning Docker 빌드가 `backend/learning-service`만 보므로 원본을 직접 읽을 수 없어 사본을 두고, 두 파일이 같은지는 `scripts/tests/test_knowledge_extract.py`가 확인(그 CI는 `backend/**`·`scripts/**` 변경에 돎) |
| 읽는 칸 | 머리글 이름으로 `code`·`semesters`만. 학기 글자는 `숫자-1|2`(학년을 3~6으로 묶지 않음), 큰따옴표 칸(`basis`) 안 쉼표 처리 | 확장성: 판·연도·지역 칸이 늘거나 학년이 넓어져도 읽기 코드를 바꾸지 않게 |
| 초1·초2 | 학기 대응표에 미리 넣음(사용자 결정 2026-11-12, knowledge.md 6절). 테마는 `G3`~`G6`이라 learning은 쓰지 않음 | 서비스 범위가 넓어질 때 데이터만으로 대비. 중학교 학기 자료는 아직 없고 고등학교는 과목 선택 구조라 별도 조사 |
| 주제가 있는 관리자 요청 | 같은 규칙. 31장 "자동 성취기준의 한계와 다음 설계"의 확인 필요(`theme-candidates`를 부르는 쪽) 닫음 | 주제와 가까운 성취기준을 벡터로 고르는 안은 팀 결정으로 하지 않음 |
| 학기 경계 | `weekStart`가 3월 1일~8월 15일이면 1학기, 그 밖(2월 포함)은 2학기(`ThemeSemester.of`) | 이슈 확인 필요 기준안대로 확정(사용자 결정 2026-11-12). 2월은 학년 끝이라 2학기 |
| 같은 성취기준이 두 학기에 걸칠 때 | 그 학년·학기 목록에 있으면 후보(예: `4수01-14`는 3-1·4-2라 초3 1학기·초4 2학기 후보) | 이슈 확인 필요 기준안대로 확정(사용자 결정 2026-11-12). 학년군 단위 성취기준을 여러 단원에서 가르쳐 초3~6 331개 중 64개(국어 46)가 여러 학기 |
| 교과 | 그대로: 문제 해결하기만 수학(FN 1.5 예외), 나머지 네 유형은 국어(P15 국어 우선). 학기 대응표의 사회·과학·도덕·통합교과 행은 쓰지 않음. 사회·과학·도덕까지 넓히는 이슈 2단계는 추후 확장 | 사용자 확인 2026-11-12(지금은 국어 우선 유지, 문제 해결하기만 수학 예외) |
| 학기 후보가 없을 때 | 학기 단계에 고를 코드가 하나도 없을 때(대응표에 그 교과가 없거나 관리자가 학기 단계 코드를 다 지정함)만 그 교과를 학년군 표에서 같은 방식으로 고름. 이번 학기 코드가 없으면 경고 로그(`theme auto standards: no … standard for …`) | 지금 대응표는 학년·학기마다 국어 14~20개·수학 10~18개라 일어나지 않지만, 대응표가 바뀌거나 관리자 요청 코드 수(상한 없음)가 많아도 초안 생성이 멈추지 않게(#536 전과 같은 409 조건) |
| 아래 학년군 | 넣지 않음. 초5 테마에 초3~4 성취기준, 초3 테마에 초1~2 성취기준을 쓰지 않음 | 미션 게시 규칙(#336·#353, ERD 4.1·4.1.1)이 미션 학년을 성취기준 학년군 안으로 묶고, 테마 초안 learning 검사(`DraftRules.learningFailures`)·관리자 요청 검사도 같은 규칙이라 넣으면 초안이 실패함. 반복이 느는 건 학년군 첫 학기 국어뿐이라 규칙을 바꾸지 않음(사용자 결정 2026-11-12) |

후보 수: 테마 하나에 국어 4개·수학 1개를 쓰고 최근 4주 코드(국어 최대 16개)를 뺀다. 이번 학기 국어는 14~20개라 모자랄 수 있어 ② 단계를 더했다. ② 단계 국어는 3-2 25·4-1 29·4-2 30·5-2 23·6-1 31·6-2 34개로 늘고, 학년군 첫 학기(3-1 17·5-1 14개)만 그대로라 이때는 가장 오래전에 쓴 코드부터 다시 쓴다. 학년마다 매주 자동 초안 하나를 52주 만드는 시뮬레이션(learning 규칙을 옮긴 저장소 밖 계산)에서 국어 208개 중 ② 단계는 초3 5·초5 25·초6 39개, 가장 오래전 코드 다시 쓰기는 초3 60·초5 82개(3~4주 전에 쓴 것), 초4와 수학은 모두 ① 단계, 위 학년 코드는 0개다. 교과 넓히기(이슈 2단계)는 추후 확장으로 미뤘다.


### 글 실측 (2026-11-12)

서비스 자동 입력과 같은 조건(키 20개, 키마다 같은 무작위 시드·주제 씨앗, 적용 주 2026-11-16 = 2학기, 글 단계만, 저장소 밖 실측 도구)으로 두 묶음을 돌렸다. ai 코드는 둘 다 #437 최종본(develop)이고 **성취기준 고르는 규칙만** 다르다. 대조 묶음이 고른 성취기준은 #437 마지막 묶음과 20건 모두 같다.

| | 대조(옛 규칙: 학년군 표) | #536(학기 대응표) |
|---|---|---|
| 입력에 학기 밖 성취기준이 있는 실행 | 20/20(코드 100개 중 57개) | 0/20 |
| 통과 | 16/20 | **20/20** |
| 실패 내용 | 초3 2건 글 검토 학년 어휘(`4수03-11` 정다각형, `4수01-14` 소수의 크기 비교·뺄셈), 초5 1건 ai 처리 실패(900초 마감), 초5 1건 금요일 미션 성취기준 맞음·마감 부족 | 없음 |
| 글 검토 학년 어휘(`GRADE_VOCAB`) 중간 실패 | 7회 | **0회** |
| 성취기준 맞음(`STANDARD_FIT`) 중간 실패(미션 검토·글 검토) | 8·3회 | 4·2회 |
| 시간 중앙값·최대 | 284초·900초 | 291초·519초 |
| 비용 합(캐시 할인 없이) | 약 $1.37 | 약 $1.14 |

- #536 효과로 볼 수 있는 것: 학기 밖 입력 0건, 학년 어휘 중간 실패 7 → 0, 초3 실패 2건(옛 규칙에서 같은 코드로 다시 나옴). 성취기준 맞음 실패도 줄었으나 횟수가 적어 단정하지 않는다
- 시간 중앙값은 차이가 없다. 최대 시간·비용 차이는 대조의 실패 두 건(마감까지 다시 생성)에서 나온다
- 성취기준과 무관한 단계는 같은 ai 코드에서도 크게 흔들렸다(대화 검사 실패 8 → 4회, 줄거리 길이 사유 29 → 20, 증거 종류 사유 3 → 9). 20건으로는 그 정도 차이를 규칙 효과로 볼 수 없다
- 통과한 결과에도 ai 검토 경고가 남는다(그림 제외). 단서 논리(`CLUE_LOGIC`) 경고가 대조 14건·#536 16건으로 두 규칙 모두 대부분의 실행에 있어 ai 쪽(#437) 품질 문제다. #536 쪽 학년 어휘 경고 1건은 낱말 '벽반사광' 풀이 요청이라 성취기준 학년과 무관하다
- 처음 기록(2026-11-12 오전)은 #437 마지막 묶음(11-11, 지금보다 앞선 ai 코드)과 비교해 통과·시간·단계별 차이를 규칙 효과처럼 적었다. ai 코드가 달라 나눌 수 없어 이 대조 실측으로 바꿨다
- 이 실측은 지난 학기 단계·가장 오래전 코드를 넣기 전 규칙으로 골랐지만, 최근 초안이 없는 첫 선택이라 두 규칙의 후보 집합(이번 학기)이 같다. 1학기 실측은 하지 않았다(학기 경계·거르기는 단위 시험)

### 구현

| 파일 | 내용 |
|---|---|
| `theme/domain/StandardSemesters.kt` | 대응표 값(코드 → 학기 집합)·`parse`(머리글 이름, RFC 4180 큰따옴표, 형식 검사) |
| `theme/repository/StandardSemestersConfig.kt` | 리소스를 읽어 빈으로(`ExpressionPolicyConfig`와 같은 방식) |
| `theme/domain/ThemeCalendar.kt` | `ThemeSemester`(학기 규칙 `of`, 같은 학년군에서 이번 학기까지 `soFar`) |
| `theme/domain/ThemeDraftRules.kt` | `candidatePools`(교과별 `StandardCandidates`: 학기 단계 + 학년군 표). `autoStandards`는 결과 모양 그대로이고 인자만 바뀜: 최근 코드 `Set` → 오래된 순 `List`, 교과 표 → 교과별 `StandardCandidates` |
| `theme/service/ThemeDraftService.kt` | `autoInput`이 후보 단계와 오래된 순 최근 코드를 넘김(생성자에 `StandardSemesters`) |
| `resources/knowledge/semester_map.csv` | 학기 대응표 사본(431행) |

시험: `StandardSemestersTest`(리소스 코드 = 성취기준 표 초1~6 431개·학기 빈 성취기준 없음, 4학년만인 `4수01-15`·`4수03-11`과 두 학기 `4수01-14`, 머리글 이름·큰따옴표·`7-1` 같은 학년도 읽음, 형식 오류 8가지 시작 실패, 학기 경계 2/23·3/1·8/15·8/16 등, 학년군에서 이번 학기까지 배운 학기), `ThemeDraftRulesTest`(학기 단계 나누기·학년군 표 따로, 이번 학기가 최근 코드뿐이면 지난 학기, 모두 최근이면 가장 오래전에 쓴 코드, 학기 단계가 최근 코드뿐이어도 위 학년 코드로 넘어가지 않고 학기 단계에 고를 코드가 없을 때만 학년군 표), `ThemeDraftServiceTest`(주간 자동·주제가 있는 관리자 요청의 자동 코드가 그 학년·학기 것, 최근 4주 제외 시험은 학기 풀 기준으로 바꿈, 배운 학기 코드를 최근 4주에 모두 써도 위 학년 코드를 고르지 않음). 위 학년 시험 두 개는 처음 구현(학년군 표를 ③ 단계로)으로 돌리면 실패함을 확인, `scripts/tests/test_knowledge_extract.py`(초1·초2 행, 사본 = 원본).

설계와 다른 점·기존 파일 수정: class-diagram 4.4 후보 풀 문장(RAG 단계 뺌, 지난 학기 단계·가장 오래전 코드 더함)과 `ThemeDraftRules` 메서드 목록(`candidatePools`, `autoStandards` 인자. 이슈 지침은 '`autoStandards` 입출력 그대로'였고 학기 거르기 커밋까지는 그대로였으나, 지난 학기 단계·가장 오래전 코드(사용자 결정 2026-11-12)에 단계 구분과 사용 순서가 필요해 입력만 바뀜, 출력·ai 계약은 그대로), `ThemeDraftRulesTest` 기존 자동 성취기준 시험 두 개(인자 모양만 바꿈), 31장 "자동 생성 성취기준" 행과 "자동 성취기준의 한계와 다음 설계" 절(해결·변경 표시, 확인 필요 닫음), `ThemeDraftServiceTest` 최근 4주 제외 시험의 후보 목록(학년군 표 → 그 학년·학기 풀). api-spec의 `theme-candidates` 경로는 #469에서 계약과 함께 제거됐다(33장).

## 36. 주간 테마 조회에 고른 큰 질문 정답 (#590, 2026-11-12)

34장(#484)에서 정답 고르기 기록(`theme_answer_pick`)을 저장하고 엔딩 계산에 읽지만 주간 테마 조회 응답에는 내보내지 않았다. 화면(web #487·#440)이 학생이 이미 골랐는지·맞았는지 알 수 없어, 틀린 뒤 다시 들어오면 고르기 화면이 다시 나와 `409 THEME_PICK_NOT_ALLOWED`가 나고, 엔딩 뒤에는 맞힌 학생과 틀린 학생 모두 `ENDED`라 종료 화면의 정답 공개("정답은 ○○였어요", 에픽 #436·#440 코멘트)를 구분할 수 없었다.

| 항목 | 내용 | 근거 |
|---|---|---|
| 칸 | `answerPick: {pick, correct} \| null`(`AnswerPickView`). 그 주에 고르지 않았으면 null | 저장 칸(`pick`·`correct`)과 정답 고르기 경로(`answer-picks {pick}`) 이름과 맞춤 |
| 공개 시점 | 엔딩 전에도 채움 | 알 수 있는 건 고른 후보가 맞았는지뿐이고 고를 때 응답(`correct`)으로 이미 받는 값. 정답·결말·결정적 단서는 34장대로 엔딩 뒤에만 |
| `correct` | 고를 때 저장한 값 그대로. 고른 뒤 관리자가 정답을 고쳐도 바뀌지 않음 | 34장 "고를 때 저장하는 값"과 같은 이유 |
| 조회 | `current()`가 고른 기록을 한 번 읽어 엔딩 계산과 새 칸에 같이 씀(조회 수 그대로) | |
| 다른 서비스 | core는 `WeeklyThemeDocument`(`additionalProperties: true`)로 그대로 전달해 코드 변경 없음(OpenAPI 설명만 갱신). report 테마 요약 경로는 그대로 | api-spec 2.11 |

변경: `ThemeViews.kt`(`WeeklyThemeView.answerPick`·`AnswerPickView`), `WeeklyThemeService.current`, learning OpenAPI `WeeklyTheme.answerPick`, core OpenAPI `WeeklyThemeDocument` 설명, api-spec 2.11.

테스트: `WeeklyThemeServiceTest`(안 고름 null, 맞힘 `{pick, true}`·엔딩, 틀림 `{pick, false}`·엔딩 전 정답·결말 없음, 토요일 다시 풀기 뒤 엔딩에도 `correct: false` 유지), `WeeklyThemeControllerTest`(JSON `answerPick` null과 `{pick, correct}`).


## 37. domain JSON 의존과 응답 표현 분리 (#604, 2026-11-13)

업무 동작·API·DB 스키마를 유지하고 JSON 변환 위치를 정리했다. 별도 계층이나 공통 라이브러리는 추가하지 않는다.

| 대상 | 정리 |
|---|---|
| 피드백 | `_common/web/FeedbackResponses.kt`에 공용 응답 DTO. judgment·attempt·record controller가 각각 domain을 변환. `_common/web`는 기능 패키지를 import하지 않음 |
| M2 안내 | MyBatis의 해당 컬럼에만 `M2NoticeCodesTypeHandler` 적용. JSON에서 문자열만 읽고 domain `M2Notices`는 허용 코드→안내 문구 정책만 담당 |
| 지식 조각 | controller에서 JSON을 Map·List·문자열·숫자·불리언·null로 변환. domain은 Jackson 없이 조각 본문 생성·학기·관계 규칙 유지 |
| 공유물 | 원시 행 `SharedAnswerRecord`는 repository에 둠. repository가 JSON을 파싱하고 원문 대체값을 계산해 domain에는 Map 전달 |

### 선택 근거와 확인 항목

- 응답 DTO: [PR #178](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/pull/178)의 Jackson 응답 설정 분리, [PR #459](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/pull/459)의 계층 정리 선례와 architecture 2.2의 공용 응답 규칙을 재사용했다. mixin으로 숨기지 않고 응답 경계를 명시한다.
- 내부 값: 기존 `ContentMapTypeHandler`와 같은 표준 Kotlin 값 표현을 사용한다. `record`는 Map이며 `source`도 일반 입력에서는 Map이다. 원래 코드가 허용하던 source 값 종류를 새로 제한하지 않도록 `source`는 표준 값 `Any`로 보존한다.
- 담당자 확인 완료(2026-11-13): 공용 응답 DTO 분리와 Map 등 일반 값 전달 두 방식으로 진행해도 되는지 질문했고, 담당자가 “예”로 승인했다고 작업자가 전달했다. #604의 두 확인 필요 항목에 대한 승인이다.
- `contentHash`는 JSON 직렬화가 아니라 기존과 같은 NFC 본문 SHA-256이다. [PR #526](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/pull/526)의 샘플 215건 대조를 유지하고 실제 1,341건 본문 해시·record/source 값 왕복 대조를 추가했다.
- #468의 중단 결정은 그대로 유지한다. 지식 기능 활성화·관계 생성·RAG 재도입은 없다.

### 보존 계약

- 일반 응답의 `modelScores` 키 생략, report 요청의 원시 객체 또는 JSON null 구분.
- `m2Notices`가 비면 키 생략, 허용 안내만 표시. 잘못된 JSON·숫자·알 수 없는 코드를 안내로 노출하지 않음.
- 처리 중 피드백의 nullable 필드와 빈 `nextActions`, 세 controller의 같은 응답 모양.
- 공유물의 중첩 내용·null·배열 및 기존 plainText 우선순위.
- 지식 본문 생성·NFC 해시·학기·관계 규칙, DB 저장 내용. 마이그레이션 없음.

### 검증

- develop `df02597a`에서 분기하고 최신 `632c84e7`을 충돌 없이 통합한 뒤 로컬 검증했다. 원격 CI 결과와 구분한다.
- 통합 후 JDK 21·Testcontainers PostgreSQL에서 전체 `test bootJar` 성공: 566개 실행, 실패 0, 조건부 제외 2. 제외는 기존 #565 실제 AI 라우터와 #564 외부 임베딩·LLM 연동 테스트이며 이번 JSON 책임 분리 검증과 별개다.
- 저장소 ci-contracts 검사: 312개 실행, 실패 0, 조건부 제외 1(원문 HWP 폴더가 있어야 실행하는 재추출 대조).
- 실제 PostgreSQL 테스트가 생성한 커뮤니티·테마 요약·지식 조회 HTTP JSON의 OpenAPI 및 소비자 계약 검사 통과.
- learning domain Jackson import 0, `git diff --check` 통과. 기존 215건과 실제 1,341건 지식 본문 해시 및 record/source 값 보존 확인.
- 오류 문구 보존·import 정리 후 관련 회귀 테스트 12개 재실행(제외·실패 0)과 `bootJar` 통과. 이후 최신 develop 통합 후 전체 테스트에도 포함했다.

## 38. 판정 요소 출처·정정 impact 계약 정리 (#656, 2026-11-16)

응답은 바뀌지 않는다. 계약 표기만 실제 코드에 맞췄다.

| 항목 | 변경 | 근거 |
|---|---|---|
| 판정 요소 `sourceType` | learning `Element`·core `DashboardElement`의 enum에서 `RECORD`를 뺌(`RULE`·`ANSWER_KEY`·`AI_OBSERVATION`·null) | 판정 요소를 만드는 `FeedbackFacade`는 `ANSWER_KEY`·`AI_OBSERVATION`·null만 넣는다. `RECORD`는 기록 지표(`Metric`) 출처다. web `apiGateway.ts`도 판정 요소의 `RECORD`를 계약 오류로 거부한다 |
| 코드 `ElementSource` | 그대로 둠 | `judgment_element.source_type` DB CHECK(V2)와 MyBatis 매핑에 묶여 있어 enum 값을 빼면 마이그레이션이 필요하다. 쓰는 곳이 없어 계약만 좁혀도 응답은 같다 |
| 정정 `impact` | 값은 그대로, 두 계약 설명이 서로를 가리키게 함 | 보내는 값의 기준은 `learning-service.yaml` 고정값(`CorrectionController` `CorrectionImpact`). `support-learning-required.yaml`의 enum 3종은 core `LearningSupportClient`가 받아들이는 범위다. 기존 테스트가 "받는 범위 ⊇ 보내는 값"을 검사한다 |

- 검사: `scripts/tests/test_contract_alignment_656.py`가 두 계약의 판정 요소 enum과 web 검사 목록이 같은지 확인한다.

## 39. 단서 근거(후보 특징 표) 저장·학생 공개 (#647, 2026-11-15)

주간 테마 단서로 어느 후보가 빠질지의 근거(ai가 줄거리 단계에서 만드는 후보 특징 표)를 저장하고, 학생에게는 얻은 요일 것만 보여 준다. 기존 칸은 바꾸지 않고 선택 칸만 더했다(웹 표시는 이 이슈의 web 몫, 이번 변경 밖).

### 정한 것

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| 저장 | V21: `weekly_theme_version.features jsonb`(후보 특징 표 `[{name, values:[{candidate, value}]}]`), `weekly_theme_day.clue_feature varchar`(그날 단서 특징 이름). 둘 다 NULL 허용, 기존 행 채움 없음, 새 버전 때 복사 | 사람이 쓴 테마·#647 전 채택분은 비어 있음(ERD 4.2.1) |
| 채택 | ai 응답 `theme.features`·`days[].clueFeature`(선택 칸)를 그대로 옮김. 예전 초안(`theme_draft.output`에 칸 없음)은 null | ai.md 17.7 |
| 학생 응답(기준안) | `days[].clueFeature`·`clueFacts`(`[{candidate, value}]`, 그 특징의 후보별 값)는 `clue`와 같은 조건(그 문제를 그 주에 학습 완료한 뒤)에서만, `features`(전체 표)는 엔딩(`ending = ENDED`) 뒤만. 특징 표가 없거나 `clueFeature`가 표에 없으면 null | 이슈 지침 "단서를 얻은 요일의 특징만, 엔딩 뒤 전체". 단서 근거는 그날 단서 특징 값뿐이라 다른 요일 단서 결론이 새지 않음 |
| 정답 논리 검사(기준안) | `ThemeAnswerRules.featureErrors`: 특징 이름은 비지 않고 겹치지 않음, 특징마다 후보 하나에 비지 않은 값 하나, `clueFeature`는 표의 이름, `rulesOut`이 비지 않은 날은 그 특징 값이 같은 후보끼리 함께 빠지거나 함께 남음. 후보·정답 없이 표·`clueFeature`만 있으면 실패. 테마 초안 learning 검사(`LOGIC <사유>`)와 관리자 저장(`400`)이 같이 씀 | ai `fill_rules_out`은 허용 값 밖의 후보를 모두 빼므로 값이 같은 후보는 같은 쪽. 허용 값(`condition.allowed`)은 ai 내부 칸이라 받지 않아 이 이상은 보지 않음. 빈 `rulesOut`(힌트)은 이미 빠진 후보만 허용 값 밖일 수 있어 보지 않음 |
| 관리자 본문·응답(기준안) | 본문·응답에 `features`, `days[].clueFeature` 선택 칸. 상한은 특징 10개(`ThemeLimits.FEATURES`, ai는 2~5개), 이름·후보·값 100자, 값 개수는 후보 상한 10 | 기존 칸과 같은 상한 규칙 |
| 수정 때 이어받기 | 없거나 null이면 이전 버전 값을 이어받되 후보가 바뀌었거나 후보·정답을 비우면 표를 버림, 빈 배열이면 비움. `clueFeature`는 표가 남고 그날 `rulesOut`이 그대로일 때만 이어받음(빈 문자열이면 비움) | 지금 관리자 웹은 새 칸을 보내지 않아 이어받은 표가 새 후보·`rulesOut`과 어긋나 저장이 `400`으로 막히지 않게 |
| 시연 테마 | 채우지 않음(사용자 결정 2026-11-16: 시연은 배포 환경에서 새로 생성한 테마로 하고, 지금 DB는 개발 환경이라 기존 시연 테마에 특징 표를 넣는 일회성 SQL은 두지 않음). 특징 표가 없는 기존 테마는 지금처럼 단서만 보임 |
| core | 학생 주간 테마 응답을 learning JSON 그대로 넘겨 코드 변경 없음. `core-service.yaml` 설명 문구에 새 칸만 적음 | 이슈 지침 |

### 계약

- learning OpenAPI: 학생 `WeeklyTheme.features`·`days[].clueFeature`·`clueFacts`, 관리자 `AdminWeeklyThemeRequest.features`·`ThemeDayMission.clueFeature`·`AdminWeeklyTheme.features`·`AdminThemeDay.clueFeature`, 초안 `GeneratedTheme.features`·`days[].clueFeature`, 스키마 `ThemeFeature`·`ThemeFeatureValue`. 응답 칸은 항상 내보내고(null 허용) 본문 칸은 선택
- `scripts/tests/test_weekly_theme_contract.py`: ai·learning 선택 칸, Kotlin 칸 이름, core 설명 대조
- 같이 고친 파일: `infrastructure/gitops/environments/local/learning-service.yaml` migration `revision` v20 → v21(`test_core_migration_versions` 대조), `contracts/openapi/core-service.yaml` 학생 주간 테마 설명 문구, `infrastructure/aws/README.md` 시연 SQL 행

### 시험

- `ThemeAnswerRulesTest`: 표가 맞으면 통과·없으면 지금처럼, 형식·이름·값이 갈리는 날 사유, 힌트 날은 보지 않음, 수정 때 이어받기·버리기
- `WeeklyThemeServiceTest`: 표 없는 테마는 특징 칸 null, 학습 완료한 요일만 `clueFeature`·`clueFacts`(마무리만 한 요일·안 푼 요일은 null), 엔딩 전 `features` null·엔딩 뒤 전체
- `ThemeDraftRulesTest`(표 없는 응답 통과, 값이 갈리면 `LOGIC FRI …`, 표에 없는 이름 `LOGIC MON …`), `ThemeDraftServiceTest`(채택 때 저장·관리자 상세), `WeeklyThemeAdminServiceTest`(저장·이어받기·400), `AdminWeeklyThemeControllerTest`(본문 읽기·상한 400), `ThemeDraftAiClientTest`(응답 선택 칸 읽기)

### 정하실 것

- 학생 응답 칸 이름·모양: `clueFeature`·`clueFacts`는 이슈 본문 이름을 따랐고, `clueFacts`의 모양(`[{candidate, value}]`)과 엔딩 뒤 전체 표 칸 이름(`features`, ai·관리자와 같게)은 새로 정한 값(웹 #589·#487이 소비)
- 관리자 수정 때 이어받기 규칙(후보가 바뀌면 표를 버림)과 정답 논리 검사 범위(같은 값 후보가 갈리지 않음까지)

## 40. 주간 테마 초안 부분 다시 생성 learning (#537, 2026-11-17)

관리자가 영상 하나·그림 하나·요일 미션 하나만 골라 다시 만들게 한다. 다시 생성 본문에 선택 칸 `targets`를 더했고, 없으면 지금처럼 전체를 새로 만든다. 계약은 사용자 결정(2026-11-17)을 따랐다. core·web·ai는 이 절 밖이고(같은 PR, [core-gateway 15.1](core-gateway.md)·[frontend](frontend.md)·[ai 21장](ai.md#21-주간-테마-초안-부분-다시-생성-537-2026-11-17)), 계약 문서는 learning OpenAPI regenerate 본문 `ThemeDraftRegenerateRequest`·`ThemeDraft`(`input.regenerate`·`regenerableTargets`, 둘 다 필수 칸이고 값은 null·빈 배열일 수 있음)·`ThemeRegenTarget`, api-spec 2.8·4.1, state-diagram 3.5.1, ERD `theme_draft` 설명.

### 정한 것

| 항목 | 정한 내용 | 근거 |
|---|---|---|
| 결과 | 부분 다시 생성도 새 초안(202, `source = ADMIN`, attempts 0). 원래 초안은 그대로 | 사용자 결정. 같은 초안에 덮으면 `GENERATING`으로 되돌리는 새 전이가 필요하고, 검사 실패 때 멀쩡한 결과를 실패 결과로 덮어 채택할 수 없게 됨. 감사 대상도 지금처럼 새 draftId |
| 본문 | `{}`·`targets` 없음·`{"targets": null}`은 전체. `{"targets": [...]}`는 부분: 1개 이상, 문자열, 아래 14개 값만, 겹치면 처음 한 번(순서 유지). 그 밖은 `400 VALIDATION_FAILED` | `targets: null`을 전체로 본 것은 이 구현에서 정함(ai 담당 세션 확인) |
| 대상 값 14개 | `VIDEO:INTRO`·`VIDEO:OUTRO`, `IMAGE:INTRO`·`IMAGE:OUTRO`, `IMAGE:MON`~`IMAGE:FRI`, `MISSION:MON`~`MISSION:FRI` (`ThemeDraftRules.REGEN_TARGETS`) | ai와 같은 값. 같이 바뀌는 범위(움직임·컷 그림·대화·글 검토)는 ai가 정함 |
| 재료 없음 | 원래 초안 상태가 `GENERATING`·`ADOPTED`면 지금처럼 409. 대상 중 하나라도 원래 초안 `output.regen.targets`에 없으면 `409 CONFLICT`(detail에 그 대상). 이 기능 전 초안은 regen이 없어 모든 대상이 409이고 전체 다시 생성은 됨 | 요청 그 자리에서 거절(사용자 결정) |
| 원래 초안·대상 위치 | 새 초안 `input.regenerate = {baseDraftId, targets}`(`ThemeDraftRegenerate`, NULL 허용). 칼럼·ERD 변경 없음 | 사용자 결정. `findInputs`·`findWeekInputs`(자동 성취기준·주제 씨앗)는 `input`의 미션 코드·주제만 읽어 영향 없음 |
| 부분 결과에서 다시 생성 | 부분 결과 초안을 다시 부분 생성하면 `baseDraftId`는 그 부분 결과 초안. 전체 다시 생성(`{}`)이면 새 초안 `input.regenerate`를 비워 처음부터 | 부분 결과 output도 완전한 결과라 다시 재료가 됨 |
| 재료 저장 | ai 응답 선택 칸 `regen`을 열어 보지 않고 `theme_draft.output.regen`(`Map`)에 그대로 저장. learning은 `regen.targets`(문자열만)만 읽음. 예전 행·글 단계 전 실패는 null | 사용자 결정. 보관 기간은 따로 지우지 않음 |
| ai 요청 | 생성 작업(`generateNext`)이 `input.regenerate`가 있으면 원래 초안 output을 읽어 `regenerate: {targets, base}`로 넣음. 전체 생성 때는 칸 자체를 보내지 않음(`NON_NULL`, 기존 요청 JSON 그대로). `previousFailures`는 새 초안 자기 실패 그대로 | `base`는 learning이 저장한 `ThemeDraftOutput`을 다시 직렬화한 값이라, 저장할 때 learning 모델에 없던 ai 칸은 빠져 있음. ai 전용 재료는 모두 `regen` 안에 둠(ai 담당 세션 확인) |
| 원래 초안·재료가 없을 때 | ai를 부르지 않고 learning 검사 실패 1회(stage `LEARNING`, 사유 `BASE_MISSING 원래 초안 {id}의 생성 결과·재료(regen) 없음`). output·버전은 지우지 않고, 상한(3회)이면 `CHECK_FAILED` | 다시 시도해도 결과가 같지만 상태 규칙을 하나로 두려고 그대로 셈. 원래 초안은 지우는 경로가 없어 데이터가 어긋났을 때만 생김 |
| 응답 | `input.regenerate`(없으면 칸을 빼지 않고 null), `regenerableTargets`(상태가 `READY`·`CHECK_FAILED`·`FAILED`·`DISCARDED`이고 regen.targets가 있으면 그 목록, 아니면 빈 배열). `draft`(theme·missions·dialogues·warnings)에는 regen을 넣지 않음 | 관리자 화면이 장면별 버튼을 켤지 정함 |

### 기존 코드와 다르게 한 것

- `ThemeDraftAttempt.CheckFailed`의 output·versions를 NULL 허용으로 바꿈. null이면 이전 결과·버전을 그대로 둠(`BASE_MISSING`처럼 ai를 부르기 전에 끝난 검사 실패). ai 결과가 있는 검사 실패는 지금처럼 덮어씀
- 컨트롤러 regenerate는 본문을 읽기만 하고 쓰지 않던 것을 `targets`만 읽게 바꿈. 채택·버리기 본문은 그대로 쓰지 않음
- 이슈 본문과 다른 점: `target` 하나 → `targets` 목록, 재료 위치는 "ai 응답의 비공개 묶음을 learning이 저장"(`regen`) 쪽, 결과는 새 초안

### 시험

- `ThemeDraftTest`: 부분 다시 생성 새 초안·`input.regenerate`, 상태별 `regenerableTargets`, 대상 밖·regen 없음·결과 없음 409(전체는 됨), 생성 중·채택 409, 부분 결과의 부분·전체 다시 생성, regen targets 문자열만, 결과 없는 검사 실패가 이전 결과·버전 유지, 대상 14개
- `AdminThemeDraftControllerTest`: 겹친 대상 한 번만 넘김, 응답 `input.regenerate`·`regenerableTargets`, `targets: null` 전체·`"regenerate":null`, 빈 목록·문자열·숫자·null 원소·모르는 값·소문자 400(서비스 안 부름). 기존 `{}` 시험 그대로
- `ThemeDraftServiceTest`(PostgreSQL): 원래 regen 대상만 받음(밖은 409), 생성 작업이 원래 output(regen 포함)을 `base`로 넘기고 새 regen까지 저장·`regenerableTargets`, 원래 초안 그대로, 부분 결과에서 다시 부분·전체. 원래 초안 없음·regen 없음은 ai를 부르지 않고 `BASE_MISSING` 3회 뒤 `CHECK_FAILED`. 예전 행(`input`에 `regenerate`, `output`에 `regen` 칸 없음) 읽기·부분 409·전체 됨
- `ThemeDraftAiClientTest`: `regenerate`의 대상·`base`(7칸 + regen) 직렬화, 응답 `regen` 그대로 읽기, regen 없는 응답 null. 기존 요청 JSON 엄격 비교 시험(칸 없음) 그대로 통과

### 남은 것

- 실서버(core·learning·ai)에서 부분 다시 생성 → 그 장면만 바뀐 새 초안 확인(AI 비용이 들어 사용자 확인 뒤) → 2026-11-18 운영 A(main `e3cb5084`)에서 확인: 시작 영상만 다시 → 새 초안 38e69e40(S3에 INTRO.mp4만 새로 저장, 나머지 원래 키, 원래 초안 그대로). 종료 그림만 다시 → 새 초안 0a3af355(OUTRO2 SCENE_FIT 실패로 원래 그림·영상 유지). 기록은 #537 코멘트
- ai IAM `s3:GetObject`는 정책 파일만 이 PR에서 고치고 AWS 적용은 #652(담당 확인 2026-11-17)

## 41. 학습 기록·되묻기 조회 인덱스 (#775, 2026-11-18)

#384 2차 부하 시험([infra 9.14.6](infra.md#9146-발견))에서 DB 부하의 약 82%가 learning 쿼리 두 개였다. 두 쿼리가 쓰는 열에 인덱스가 없어 시도 하나마다 `followup`·`hint_usage`·`answer` 전체를 읽었다. learning V22로 인덱스 3개를 더했다.

### 정한 것

| 인덱스 | 쓰는 곳 | 정한 내용 |
|---|---|---|
| `ix_followup_attempt_created` `followup (attempt_id, created_at)` | `JudgmentMapper.findUnansweredLatestFollowupId`(시도의 최근 되묻기 1건), `RecordMapper.findEligible`의 `received_followup`, FK `fk_followup_attempt_id` | 이슈 그대로 |
| `ix_hint_usage_attempt_opened` `hint_usage (attempt_id, opened_at)` | `findEligible`의 `helped_before_first_answer`(`opened_at <` 첫 답변 시각), `RecordMapper.findHintUsages`(`ORDER BY opened_at`), `AttemptMapper` 힌트 조회·삭제 | 이슈의 `(attempt_id)`에 `opened_at`을 더함. 두 조회가 이 열로 거르고 정렬해 인덱스만 읽고 끝남(Index Only Scan). `attempt_id`만 쓰는 조회도 그대로 씀 |
| `ix_answer_followup` `answer (followup_id) WHERE followup_id IS NOT NULL` | `findUnansweredLatestFollowupId`의 `NOT EXISTS`, FK `fk_answer_followup_id` 검사(되묻기 삭제) | 부분 인덱스. 첫 답변은 `followup_id`가 NULL이라 보완 답변 행만 담는다. `followup_id = ?`는 NULL이 아님을 뜻하므로 두 곳 모두 이 인덱스를 쓴다 |

- 이미 있는 인덱스·제약과 겹치지 않음: `followup`은 `pk_followup`·`uq_followup_judgment_id`, `hint_usage`는 `pk_hint_usage`, `answer`의 `followup_id`는 인덱스 없음(V2~V21 확인). `findEligible`의 `revised`(`answer` `attempt_id` + `followup_id IS NOT NULL`)는 기존 `ix_answer_attempt_submitted`로 충분해 따로 두지 않음
- `CREATE INDEX CONCURRENTLY`는 쓰지 않음. 운영 learning_db는 시험 데이터 정리 뒤 테이블마다 약 2,800행이고, 시연 B 계정은 A 최종 스냅샷을 복원하므로 같은 규모로 시작한다(2026-11-18 결정, [AWS README B 계정 전환 런북](../../infrastructure/aws/README.md#b-계정-전환-런북-809)). V22는 A에서 이미 적용돼 B에서는 다시 실행되지 않는다. 아래 시험 DB(2만~3만 행)에서도 세 인덱스 생성이 7~27ms였다. 일반 `CREATE INDEX`는 그동안 해당 테이블 쓰기만 막는다. CONCURRENTLY는 Flyway가 트랜잭션 밖에서 실행해야 하고, 중간에 실패하면 `INVALID` 인덱스가 남아 손으로 지워야 한다. 테이블이 수십만 행을 넘으면 그때 CONCURRENTLY로 나눈다
- ERD 6장 인덱스 표에 세 줄 추가(`scripts/verify_db_schema.py` 대조), 8장 learning 버전 V22. kind local values migration revision `v22`. prod는 cd-release가 main SHA의 migration을 적용한다

### 실행 계획 전후 (kind, 2026-11-18)

kind Postgres(PostgreSQL 17, CPU 한도 500m)에 learning_db를 복사한 비교용 DB를 만들고, 완료된 시도 71개와 그 답변·판정·되묻기를 300번 복제했다(학생 ID는 75번 복제마다 바꿈). 생각 열기는 복제 시도마다 1건 넣었다. 결과 행 수는 attempt 21,372 · answer 29,199 · judgment 29,199 · followup 25,286 · hint_usage 21,300이고, 가장 시도가 많은 학생이 1,275개다(#384 운영 실행 계획의 1,198개와 비슷). 같은 DB에서 V22 SQL 적용 전후로 `EXPLAIN (ANALYZE, BUFFERS)`, 적용 뒤 `ANALYZE`.

| 쿼리 | 전 | 후 |
|---|---|---|
| `findEligible`(학생 1명, 시도 1,275개) | **3,300ms**, 버퍼 878,068. 시도마다 `hint_usage` Seq Scan(21,300행 제거, 버퍼 283,051)·`followup` Seq Scan(버퍼 575,760) | **13.3ms**, 버퍼 26,912. `hint_usage`·`followup` 모두 Index Only Scan(시도당 2 버퍼) |
| `findUnansweredLatestFollowupId`(시도 1개) | 7.2ms, 버퍼 2,362. `followup` Seq Scan(25,285행 제거) + `answer` Seq Scan 29,199행을 해시 | 0.058ms, 버퍼 9. `ix_followup_attempt_created` 역순 Index Scan + `ix_answer_followup` Index Only Scan(Nested Loop Anti Join) |
| `findHintUsages`(시도 50개) | 2.3ms, `hint_usage` Seq Scan 21,300행 | 0.6ms, Index Only Scan(나머지는 시험용 시도 고르기 비용) |

- `findUnansweredLatestFollowupId`의 `ORDER BY created_at DESC, id DESC`는 인덱스 순서 위에 Incremental Sort로 같은 시각만 다시 정렬한다. 시도당 되묻기가 2개 이하라 `id`를 인덱스에 넣지 않음
- 전에는 비용이 학생 시도 수 × 전체 테이블 크기였고, 후에는 학생 시도 수에만 비례한다. 운영 부하 단계 재측정(#384와 같은 400~1000명)은 AWS 재가동 때 한다

### 검증

- kind(`kind-sagomungchi-local`) learning_db: `learning-migrate:local` 이미지를 다시 빌드해 helm upgrade(revision 21) → Job `learning-service-migrate-v22` Complete, `Successfully applied 1 migration ... now at version v22`(100ms), 세 인덱스 `indisvalid = true`. 앱 Deployment는 바뀌지 않음(values 차이는 revision뿐)
- kind 학습 기록·되묻기 API(core 호출자 토큰, 학생 헤더): `GET /internal/records/students/{id}/attempts` 200(17건, 60~100ms), `POST /internal/answers/{id}/feedback` 200 `DONE`이고 아직 답하지 않은 최근 되묻기 ID를 그대로 돌려줌. 판정·보완 답변 제출은 실제 LLM 비용이 들어 kind에서는 하지 않고 기존 테스트로 확인
- learning `./gradlew test bootJar`(JDK 21 컨테이너, Testcontainers): 612건 중 실패 0(건너뜀 3, 기존), bootJar 생성. 기존 테스트가 쓰는 PostgreSQL 컨테이너도 V22까지 적용한 스키마로 돈다
- DB 스키마 검사(`check_db_migrations.py`, CI와 같은 pgvector 이미지): 세 DB 적용·ERD 대조(인덱스 65개)·재실행 무변경·report 왕복 통과

## 42. 답변 생각·작성 시간과 붙여넣기 막기 설계 (#800, 2026-11-19)

> 2026-11-26 에픽 #1064로 학생 원문 공개 설정(#206)과 비공개 차단(`STUDENT_RECORDS_PRIVATE`)을 없앰. 지금 규칙은 [auth-account 20절](auth-account.md#20-원문-제공-법정대리인-필수-동의-1064). 이 절의 "원문 비공개" 경우와 그 시험 결과는 당시 기록이다.

#231 코멘트(학생이 얼마나 생각했는지 시간으로 확인, 붙여넣기 막기)가 2026-11-19 12/7 데모 범위로 결정됐다(에픽 #799). 지금은 시도 시작(`attempt.started_at`)과 제출(`answer.submitted_at`)만 있어 언제 쓰기 시작했는지 모르고, 답변 칸 붙여넣기 처리도 없다. 문서 이슈 #800에서 기준안을 확정해 [기능명세 P28](../design/functional-spec.md#14-확정-정책)·FN-LRN-05·08·FN-RPT-14, [API 3.1·3.8·4.1·4.1.1·2.5](../design/api-spec.md#31-답변-제출--post-attemptsattemptidanswers), [ERD 4.2](../design/erd.md#42-학습-시도답변판정-fn-lrn-fn-jdg) 구현 전 표, UC-08·시퀀스 3.1에 반영했다.

### 정한 것

| 항목 | 확정 값 | 근거 |
|---|---|---|
| 생각 시간 | 문제 화면(보완 답변은 되묻기 질문) 표시 → 답변 칸 첫 입력 | 사용자 결정 2026-11-19 |
| 작성 시간 | 첫 입력 → 제출 | 사용자 결정 2026-11-19 |
| 저장 | 답변(버전)마다 `answer.thinking_seconds`·`writing_seconds` int NULL 허용, CHECK ≥ 0, **두 칸은 함께 NULL이거나 함께 값** | 쌍 규칙은 #800에서 더함: 반쪽 표시를 없애 리포트 규칙이 단순해짐 |
| 요청 칸 | `POST /attempts/{id}/answers` 선택 `thinkingSeconds`·`writingSeconds`(정수 초). 웹이 기기 시계 대신 `performance.now()` 경과 시간으로 잼 | 기기 시계 변경·시간대 영향 없음 |
| 재는 대상 | 서술·풀이 단계·논술. 고르기 방식·보호자 받아쓰기·새로고침 뒤 이어하기(화면을 열 때 답 칸에 복원된 글이 있음)는 null | 고르기는 첫 입력 개념이 없고, 받아쓰기는 아이가 쓴 시간이 아니며, 이어하기는 첫 입력 시각을 모름 |
| 범위 밖 값 | 정수 아님 기존 `400`. 0 미만·86400초(24시간) 초과는 둘 다 null로 저장, 제출은 막지 않음 | 측정 오류로 답이 막히면 안 됨(FN-LRN-10) |
| 탭 전환 | 화면이 가려진 동안도 시간에 넣음 | 단순화 |
| 버튼 입력 | '시작 문장'·'메모를 답에 넣기' 버튼 입력은 붙여넣기가 아니며 첫 입력으로 인정 | FN-LRN-05·07 |
| 같은 키 재전송 | 웹은 처음 잰 값을 그대로 다시 보냄. learning은 같은 요청 비교에서 두 칸을 뺌 | core `IdempotencyService`가 본문 전체 해시로 비교해 값이 바뀌면 `422 IDEMPOTENCY_KEY_REUSED`(코드 확인) |
| 표시 | 학생 화면 없음. 학부모 일일 리포트 문제별 답변마다 "처음 답"·"되묻기 뒤 답"·"두 번째 되묻기 뒤 답" + "생각 N분 · 작성 N분", 60초 미만 "1분 미만", 그 밖 분 단위 내림, 시간 없는 답은 줄 생략 | 사용자 결정 2026-11-19: 답변별로 저장되므로 보완 답변까지 표시(에픽 기준안은 처음 답만) |
| 원문 비공개(#206) | 시간은 표시 | 사용자 결정 2026-11-19: 원문이 아닌 수치(판정·요소 수치 유지와 같음) |
| 붙여넣기 막기 | 학생 답변 칸(서술·풀이 단계·논술 4칸·최종 답, 최초·보완)에서 `paste`·`drop` 기본 동작 취소, **안내 문구 없음**, 입력 내용 유지. 메모·돌아보기·관리자 미리보기 제외 | 사용자 결정 2026-11-19: 에픽 기준안 "직접 써 볼까?" 대신 막기만 |
| 무료·유료 | 동일 | P13 |

- 범위 밖(에픽 #799): 학생 화면 시간 표시, 주간 리포트 지표, 분석 대화 근거, 붙여넣기 시도 횟수 기록, 시간·붙여넣기로 부정행위 판정, `attempt.started_at` 의미 변경

### API 변경

- 공개 `POST /attempts/{id}/answers`: 선택 칸 `thinkingSeconds`·`writingSeconds` 추가(core는 본문을 그대로 넘겨 변경 없음). 칸 없는 기존 요청은 그대로 성공
- learning 내부: 시도 상세·기록 조회 `answers[]`와 report 입력(4.1.1) `answers[]`에 두 칸(없으면 null)
- report 일일 상세: `problems[].answerTimes:[{version, thinkingSeconds, writingSeconds}]`(시간 있는 답만 버전 순, 없으면 `[]`, 이전 저장본은 `[]`로 읽음)
- OpenAPI(learning·report)는 각 구현 이슈에서 고친다

### 구현 나눔

- learning #801: V23 `answer` 두 칸·CHECK 2개(≥ 0, 쌍), 저장·null 규칙, 같은 요청 비교 제외, 조회·4.1.1 노출, ERD 표 → Mermaid
- web #802: 답변 칸 붙여넣기·끌어다 놓기 막기(안내 없음), 시간 측정·전송, 같은 키 재전송 때 처음 값 유지
- report #803: `answerTimes[]` 생성과 HTML·Markdown·PDF 표시, 학부모 웹 일일 리포트 화면(`ParentReports.tsx`) 표시(웹 화면이 report 상세를 직접 그리므로 #803에 더함)

### 42.1 learning 저장·조회 구현 (#801, 2026-11-19)

42절 확정 값을 learning에 구현했다. 웹(#802)·report(#803)는 각 소절에서 다룬다.

| 항목 | 구현 | 근거 |
|---|---|---|
| 스키마 | V23 `answer.thinking_seconds`·`writing_seconds` int NULL 허용. CHECK `ck_answer_thinking_seconds`·`ck_answer_writing_seconds`(≥ 0), `ck_answer_time_pair`(함께 NULL·함께 값). 기존 행 NULL, 기본값·인덱스 없음. 로컬 `migration.revision` v23 | ERD 4.2. CHECK를 칸별로 나눠 위반 때 어느 칸인지 이름으로 보이게 함 |
| 요청 칸 | `SubmitRequest`에 선택 `thinkingSeconds`·`writingSeconds`. JSON 정수만 받고 소수·문자열·불리언·배열·객체는 기존 형식 오류 `400 VALIDATION_FAILED` | Jackson 기본값은 `1.5`를 1로, `"95"`를 95로 바꿔 받으므로 전용 역직렬화기(`WholeSecondsDeserializer`)로 막음(api-spec 3.1 "정수가 아니면 400") |
| 저장 규칙 | `AnswerTime.of`: 고르기 방식(`CHOICE`·`ORDERING`·`CLASSIFICATION`)·`dictatedByGuardian: true`는 null, 둘 중 하나라도 없거나 0 미만·86400 초과면 둘 다 null. 0초와 86400초는 저장 | 측정 오류로 제출을 막지 않음(FN-LRN-10). `Long`을 넘는 큰 정수도 400이 아니라 범위 밖으로 보고 null |
| 같은 키 재전송 | `sameRequestAs`는 시간을 비교하지 않음. 같은 답이면 시간만 달라도(또는 칸이 없어도) 처음 답변을 201로 돌려주고 처음 저장한 시간을 유지 | core를 거치지 않은 재전송 대비(api-spec 3.1). core는 본문 전체로 비교 |
| 조회 | 시도 타임라인(`findTimeline`)에서 두 칸을 읽어 학생 시도 상세·기록 조회 `answers[]`와 report 입력(4.1.1) `answers[]`에 `thinkingSeconds`·`writingSeconds`(없으면 null) | 세 응답이 같은 `AnswerItem`을 씀. core는 learning 응답을 그대로 넘기므로 학부모 시도 상세(core `DashboardAnswerItem`)에도 실림 |
| 계약 | OpenAPI learning `SubmitAnswer`·`AnswerItem`, core `DashboardAnswerItem`에 두 칸. `scripts/verify_db_schema.py` learning 음수·반쪽 CHECK 거부 3건과 0·86400·NULL 허용 | `DashboardAnswerItem`은 `additionalProperties: false`라 칸을 더하지 않으면 실제 응답이 계약과 어긋남 |

- 칸 없는 기존 요청(웹 #802 배포 전)은 그대로 201이고 두 칸 모두 null로 저장된다
- 학생 화면 표시 여부는 웹이 정한다(표시 안 함, P28). learning은 학생 본인 조회에도 값을 그대로 싣는다(api-spec 3.1 "학생 시도 상세에는 그대로 실린다")
- 검증(로컬): learning `./gradlew test`(JDK 21 컨테이너, Testcontainers) 635건 실패 0(건너뜀 3, 기존). `scripts/check_db_migrations.py`(일회용 PostgreSQL 17) PASS, learning 39 테이블/354 컬럼 ERD 일치

### 42.2 web 구현 (#802, 2026-11-19)

learning #801이 병합되기 전이라 api-spec 3.1 기준으로 `demoGateway`·MSW 목을 맞춰 개발했다. 위 확정 값을 그대로 따랐고 아래는 웹에서 정한 세부다.

| 항목 | 정한 것 | 근거 |
|---|---|---|
| 막는 곳 | `AnswerFields`의 학생 답변 textarea(서술·풀이 단계·논술 4칸)와 최종 답 input에서 `onPaste`·`onDrop` 기본 동작 취소. 학생 화면만 넘기는 `guide` prop으로 구분해 관리자 미리보기(`MissionManager.tsx`)와 메모·돌아보기 칸은 그대로 | 위 표 "붙여넣기 막기", 안내 문구 없음 |
| 답변 차례 | 최초 답은 화면을 연 때, 보완 답은 되묻기 질문이 화면에 처음 나온 때(피드백 상자)를 표시 시각으로 둔다. 차례 구분값은 되묻기 `followupId`(없으면 답 개수) | P28 "되묻기 질문 표시" |
| 첫 입력 | 답변 칸 글(`text`·`finalAnswer`·`steps`·`essay`)이 처음 바뀐 때. '시작 문장'·'메모를 답에 넣기'도 같은 `change()`를 거쳐 인정되고, 보호자 받아쓰기 표시만 바꾼 것은 넣지 않음 | 위 표 "버튼 입력" |
| 초 계산 | `performance.now()` 밀리초 차이를 반올림한 정수 초. 0 미만·86400 초과거나 하나라도 없으면 두 칸 모두 null(반쪽 값 없음) | 범위 밖 값·쌍 규칙 |
| null 보냄 | 고르기 방식(선택·순서·분류)·보호자 받아쓰기·이어하기는 두 칸을 null로 실어 보냄(칸 생략 대신 명시) | api-spec 3.1 "빼거나 null" |
| 이어하기 판정 | 한 화면(`StudentEditor`)을 연 뒤 첫 답변 차례에서 답 칸에 복원된 글이 있으면 그 차례는 null. 초안 충돌 창에서 "다른 곳에서 쓴 글 쓰기"를 고른 차례도 null | 첫 입력 시각을 모름 |
| 같은 키 재전송 | `submission.current`에 멱등 키와 처음 잰 두 값을 함께 두고, 답 내용·`followupId`가 같으면 같은 값을 다시 보냄(멱등 키를 정하는 비교에는 시간을 넣지 않음) | 위 표 "같은 키 재전송" |
| 저장 대기 뒤 제출 | 자동 저장 중 누른 "다 썼어요"는 저장이 끝난 뒤 보내며, 작성 시간은 그 보낸 시각까지(1초 안팎 차이, 단순화) | - |
| 시연 저장 | `demoGateway`는 learning 규칙(글 입력 방식만, 범위 안 쌍만)으로 `Answer.thinkingSeconds`·`writingSeconds`를 저장. MSW는 정수가 아니면 `400 VALIDATION_FAILED`, 본문 전체 비교로 같은 키 다른 본문은 `422`(core와 같음) | api-spec 3.1 |

- 확인 필요: 휴대폰·태블릿에서 길게 눌러 붙여넣기도 `paste` 이벤트로 막히는지 실기기 확인(데스크톱 Chromium에서 Ctrl+V·끌어다 놓기만 시험)
- 시험: `tests/answerTiming.test.ts`(계산·null 규칙·`payload()`·시연 저장), `tests/browser/answerTime.spec.ts`(1440·1024·390px, 따로 768px에서 답 칸 붙여넣기 막힘·메모 칸 붙여넣기 됨, 최초·보완 제출 본문 두 칸, 이어하기·받아쓰기 null, 실패 뒤 같은 키 재전송 본문 동일)

### 42.3 report 일일 리포트 표시 (#803, 2026-11-19)

learning #801 병합 전에 목 입력으로 개발했고, 병합된 learning OpenAPI `AnswerItem`(정수·null, 0~86400, 쌍)과 읽는 규칙이 같음을 확인했다. 실제 서버에서 관리자 재생성으로 표시를 확인하는 일은 남았다. → 같은 날 kind 실제 서버에서 관리자 재생성으로 표시를 확인했다(42.4, #803). 운영 AWS 확인 기록은 없다.

| 항목 | 정한 값 | 근거 |
|---|---|---|
| 보완 답변 시간 | 처음 답만이 아니라 답변마다 표시("처음 답"·"되묻기 뒤 답"·"두 번째 되묻기 뒤 답") | #803 "확인 필요" 기준안(처음 답만)보다 뒤에 확정된 #800(위 표·P28)을 따름 |
| 원문 비공개(#206) | 시간은 넣고 표시 | #800 확정 값. report는 공유 여부와 관계없이 `answerTimes`를 저장 |
| 입력 읽기 | `answers[].thinkingSeconds`·`writingSeconds` 선택 칸, 없거나 null이면 None. 정수 0~86400만, 둘 중 하나만 있으면 입력 오류로 생성 실패 | learning CHECK(≥ 0, 쌍)와 같은 규칙. 다른 learning 입력 위반과 같이 추측 값을 만들지 않음 |
| 생성 | `problems[].answerTimes`는 그날 마무리 전 답변 중 두 값이 있는 것만 버전 순 | api-spec 4.1 일일 `answerTimes` |
| 문구 | 60초 미만 "1분 미만", 그 밖 분 단위 내림. HTML·PDF(같은 HTML)·Markdown이 `renderer.answer_time_line` 하나를 씀. 4번째 답 이후는 "N번째 되묻기 뒤 답"(되묻기 최대 2회라 지금은 생기지 않음) | 세 형식 문구 일치 |
| 이전 저장본 | `answerTimes` 없는 일일 항목은 조회·파일 조립(`presentation.assemble`)에서 `[]`로 채움. DB 마이그레이션 없음(항목 본문은 JSON) | 기존 리포트 조회 호환 |

- OpenAPI: `contracts/openapi/report-service.yaml`에 `DailyAnswerTime`·`DailyProblem.answerTimes` 추가(앱 생성 결과와 일치 시험)
- core: 원문 비공개(#206)·일일 상세 전환 때 쓰는 `ReportDocument.withoutProblemOriginals`가 정해진 칸만 남겨 `answerTimes`까지 지우고 있었다. 남길 칸에 `answerTimes`를 더하고, core OpenAPI `DailyReportProblem`에 선택 칸 `answerTimes`(항목 `additionalProperties: false`)를 넣었다. report가 구버전일 때를 위해 필수로 두지 않았다. 리포트 고정 대화(`ConversationService`)는 분석 대화 근거가 범위 밖이라 그대로
- web: `DailyProblem.answerTimes?`와 `answerTimeLine`·`durationLabel`(`domain/parent.ts`, report와 같은 문구), `ParentReports.tsx` 문제 카드의 판정 줄 아래에 답변마다 한 줄. 원문 비공개여도 보이고 칸이 없으면 줄 없음. 시연 목은 시연 저장소 답변의 두 시간으로 `answerTimes`를 만들고 비공개 변환도 칸을 유지
- 검증: core `./gradlew test`(JDK 21 컨테이너), web `npm test`·`test:types`·`lint`·`build`, `tests/browser/dailyAnswerTimes.spec.ts`(1440·1024·390px, 원문 비공개 상태에서 처음 답·두 번째 되묻기 뒤 답 줄 표시, 시간 없는 답 줄 없음)

### 42.4 kind 확인 (2026-11-19)

#801·#802·#803이 병합된 `develop`(a27acf30)을 공유 kind(`kind-sagomungchi-local`)에 배포하고, 학생 화면 → learning 저장 → report 일일 리포트(관리자 재생성) → 학부모 화면·파일까지 실제 서비스 사이를 이어 확인했다(실제 13:59~14:45 KST). 화면 캡처는 [evidence/issue803-kind-20261119](evidence/issue803-kind-20261119/)에 있다.

배포

- `learning-service`·`learning-migrate`·`core-service`·`report-service` 이미지를 최신 `develop`으로 다시 빌드해 kind에 적재. learning helm rev 22(migration v23 Job 완료, `answer.thinking_seconds`·`writing_seconds`와 CHECK 3개 확인), core rev 17·report-api·report-worker rev 11 뒤 `rollout restart`. ai·scoring은 이번 변경이 없어 그대로
- 웹은 호스트 Vite(`CORE_PROXY_TARGET=http://127.0.0.1`, `CORE_PROXY_HOST=api.sagomungchi.local`)
- 일일 리포트는 다음 날 00:00 KST 스케줄러로만 생기므로, 학생 제출을 마친 뒤 **core에만** 시험 시계(libfaketime, `FAKETIME=@2026-11-19 14:56:00` UTC = 23:56 KST)를 걸어 00:00 일일 생성을 돌리고 바로 원래 이미지·환경으로 되돌렸다. learning·report는 실제 시각 그대로

| 확인 | 방법 | 결과 |
|---|---|---|
| 답 칸 붙여넣기·끌어다 놓기 막힘 | 학생 화면(1024px), 풀이 4칸·최종 답(초5 목, 최초·보완)과 서술 칸(초3 월)에 `paste`·`drop` 이벤트 | 답 칸 모두 `defaultPrevented: true`, 글 그대로 |
| 메모 칸은 막지 않음 | 같은 방식으로 생각 메모 칸 | `defaultPrevented: false` |
| 최초 답 전송 | 초5 목 테마 문제(풀이 단계), 화면 표시 → 첫 입력 약 85초, 작성 약 84초 뒤 제출 | 요청 본문 `"thinkingSeconds":85,"writingSeconds":84`, 201 |
| 보완 답(되묻기 뒤) 전송 | 되묻기 질문 표시 뒤 첫 입력 약 25초, 작성 약 79초 | 본문 `followupId` + `"thinkingSeconds":25,"writingSeconds":79`, 201 |
| 이어하기 | 두 번째 되묻기 답을 조금 쓰고 자동 저장 → 화면 다시 열기(PIN 재로그인) → 홈 "이어서 풀기" → 복원된 글에 이어 써서 제출 | 본문 `null`·`null`, DB도 둘 다 NULL |
| 보호자 받아쓰기(웹) | 초3 월 서술 문제, "보호자가 아이의 말을 그대로 적었어요" 켜고 제출 | 본문 `dictatedByGuardian:true`·`null`·`null`, DB NULL |
| 보호자 받아쓰기(서버 규칙) | 초3 화 서술 문제를 학생 API로 `dictatedByGuardian:true`·`thinkingSeconds:30`·`writingSeconds:40` 제출 | 201 응답·DB 모두 NULL |
| learning DB | `answer` 조회 | 초5 시도 v1 85/84, v2 25/79, v3 NULL/NULL. 초3 받아쓰기 2건 NULL |
| 학생 시도 상세 | `GET /attempts/{id}`(학생) | `answers[]` v1·v2 값, v3 null |
| 일일 생성 → 관리자 재생성 | 00:00 스케줄러 15건 `COMPLETED` → `SERVICE_OPS` 관리자 `POST /reports/{id}/regenerate` | 초5 2판·초3 2판 `COMPLETED`(초3은 완료 시도가 없어 빈 리포트였음 → 받아쓰기 시도를 마무리·돌아보기한 뒤 다시 재생성해 3판) |
| report 입력(4.1.1)·리포트 응답 | 재생성 판 `GET /reports/{id}`(학부모) | 초5 문제 `answerTimes: [{1, 85, 84}, {2, 25, 79}]`(이어하기 v3 없음), 초3 받아쓰기 문제 `answerTimes: []` |
| 학부모 웹 화면, 원문 비공개(#206) | 학생 공개 설정 기본값(끔)으로 일일 리포트 상세 | "처음 답: 생각 1분 · 작성 1분", "되묻기 뒤 답: 생각 1분 미만 · 작성 1분", 두 번째 되묻기 뒤 답 줄 없음 |
| 학부모 웹 화면, 원문 공개 | 학생 설정을 켠 뒤 같은 화면 | 같은 두 줄 + 원문 근거 버튼 |
| Markdown·PDF | 공개 상태에서 `GET /reports/{id}/download?format=md·pdf` | 두 파일 모두 같은 두 줄(PDF는 글자 추출로 확인). 비공개 상태 다운로드는 기존 규칙대로 `403 STUDENT_RECORDS_PRIVATE` |
| 받아쓰기 답 줄 생략 | 초3 일일 리포트 웹 화면 | 문제 카드에 시간 줄 없음 |

확인하지 못한 것

- **고르기 방식 null**: 이번 주 kind 공개 테마(초3·초5) 요일 미션이 모두 서술·풀이·논술이고, 시드 고르기 미션은 추가 문제라 무료 시험 자녀는 `403 PREMIUM_REQUIRED`. kind 프리미엄 시험 자녀는 있으나 그 보호자 자격 정보를 이 확인에서 쓸 수 없었다. learning `AnswerServiceTest`·웹 `answerTiming.test.ts`의 고르기 null 시험으로만 확인된 상태
- **실제 클립보드 Ctrl+V**: 이 확인에 쓴 브라우저 창은 키보드 단축키로 클립보드 복사·붙여넣기가 동작하지 않아(메모 칸에도 붙지 않음) 실제 `paste`·`drop` 이벤트를 화면 요소에 보내 막힘 여부를 비교했다. 실제 Ctrl+V·끌어다 놓기는 #802의 Playwright 시험(`tests/browser/answerTime.spec.ts`)에서 확인됨. 휴대폰 길게 눌러 붙여넣기는 여전히 실기기 확인 필요(42.2)
- report 내부 입력 경로(`/internal/records/students/{id}/daily-attempts`)는 report-api 토큰이 허용 범위 밖(`403`, 생성은 report-worker 몫)이라 직접 조회하지 않고 생성 결과 `answerTimes`로 확인했다

발견(이번 범위 밖, 고치지 않음)

- 학부모 일일 리포트 문제 카드의 "돌아보기" 줄이 원문 공개 상태에서 난이도 코드를 그대로 `돌아보기 · NORMAL`로 보인다(비공개 상태는 `쓰지 않음`). Markdown도 `### 돌아보기` 아래 `NORMAL`. 난이도 코드를 화면 문구(쉬웠어요·보통이에요·어려웠어요)로 바꾸는 처리가 없는 것으로 추정 → 2026-11-20 #860에서 웹 화면·Markdown 모두 한글 표기로 고침
- Markdown·PDF 파일은 생성 때의 공개 설정으로 만들어져, 비공개 때 생성한 판은 나중에 공개로 바꿔도 "원문 비공개 또는 답변 없음"으로 남는다(기존 동작, 이번 기능과 무관)

## 43. 주간 테마 장면 검수·주차 편성·게시 확정 (#882, 2026-11-23 문서 정리 #909)

PR #889(learning V25~V27)로 구현한 관리자 주간 테마 운영의 서버 규칙을 정리한다. 설계 문서는 [state-diagram 3.5·3.5.1](../design/state-diagram.md#35-weekly_themestatus-p23-385), [api-spec 2.8](../design/api-spec.md#28-관리자-fn-adm-fn-sup-관리-측--apiv1admin)·4.1, [class-diagram 4.4](../design/class-diagram.md#44-주간-테마커뮤니티-theme-385--community-386-구현)에 반영했다.

### 정한 것

- 장면 검수(V25): 다시 생성본은 원래 초안 묶음(`theme_draft.family_root_id`)에 매달고, 장면(`INTRO`·`MON`~`FRI`·`OUTRO`)마다 버전 이력에서 선택본(`theme_draft_scene_selection`)과 별표·메모(`theme_draft_scene_note`, 160자)를 저장한다. 채택은 장면별 선택본을 합친 결과로 미션 5개·테마를 만들고, 원래 결과와 조합이 다르면 learning 검사를 다시 한다. 채택·버리기 때 선택을 고정(`frozen_scene_choices`)한다. 다시 생성 요청 자체는 기존 선택을 바꾸지 않는다
- 주차 편성(V26): 생성 기준 주(`week_start`)와 별도로 편성 주(`planned_week`, 학년·주당 하나 부분 UK)를 둔다. 채택 적용 주는 편성 주, 없으면 생성 기준 주. 편성은 원본 `READY` 초안만, 학년별 권고 잠금으로 테마 작성·게시와 직렬화한다
- 게시 확정: 학년·주에 게시 테마가 있으면 그 주는 잠긴다(`409 WEEK_LOCKED`) — 같은 주 다른 테마 게시·작성·수정, 그 주 초안 요청·채택·버리기·편성·장면 선택이 막힌다. 게시는 요일 미션·기준표 버전을 고정(`weekly_theme_day.mission_version_id`·`rubric_version_id`)하고 그 주 편성을 해제한다. 예전 문서의 "같은 학년·주 `PUBLISHED`가 있으면 422"는 학년 잠금 뒤 409가 먼저 나가므로 바로잡았다(422 `WEEK_ALREADY_PUBLISHED`는 동시 게시가 부분 UK에 걸릴 때만)
- 관리자가 본 상태 대조: 테마 `expectedVersion`·`expectedPlannedDraftId`·`expectedPublishedVersion`, 초안 `expectedPlannedWeek`, 편성 `expectedWeek`·`expectedTargetDraftId`가 다르거나 묶음에 영상 생성 대기가 있으면 `409 PLAN_CONFLICT`. 채택한 테마의 학년·주 변경은 `409 THEME_SCHEDULE_LOCKED`. core는 세 코드를 허용 목록으로 그대로 전달한다
- 진행 중 시도의 테마 버전 고정(V27 `attempt.theme_version_id`)은 #930·[ERD](../design/erd.md)에서 다룬다

### 검증

- 단위·통합 테스트: `WeeklyThemeAdminServiceTest`·`ThemeDraftServiceTest`·`ThemeDraftMediaServiceTest`·`ThemeDraftConcurrencyTest`·`AdminWeeklyThemeControllerTest`(learning), `AdminOperationsIntegrationTest`(core, 오류 코드 전달·감사)
- #909 문서 정리는 코드 동작을 바꾸지 않았다(`WeeklyThemeAdminService.publish` 주석만 실제 오류 코드로 정정)

## 44. 자동 성취기준에서 읽고 쓰기와 맞지 않는 성취기준 빼기 (#782, 2026-11-19)

주간 테마 미션은 학생이 글로만 답한다(서술·논술은 읽고 생각하고 쓰는 활동). 그런데 #536 자동 성취기준은 그 학기 국어·수학 성취기준 전체에서 골라, 말하기·듣기·소리 내어 읽기·도구 조작·그리기가 중심인 성취기준도 나왔다. ai는 이런 날을 글로 대신하게 하지만(ai.md 17.1 "글로 대신하는 활동", 사용자 결정 2026-11-11) "발표 글을 써 봐"·"컴퍼스로 그리는 순서를 글로 써"·"끊어 읽을 곳 표시"처럼 어색해지고, 듣기는 옮긴 글을 읽는 읽기 문제가 된다(ai.md 27절).

### 정한 것 (담당자 결정 2026-11-19)

| 항목 | 값 | 근거 |
|---|---|---|
| 빼는 국어 | 듣기·말하기 13개(4국01-01~06, 6국01-01~07), 4국02-01(소리 내어 유창하게 읽기), 4국06-01(인터넷 접속·자료 훑어보기), 4국06-02(발표 자료 만들기), 6국06-03(카드 뉴스·영상 만들기) | 고시 원문(성취기준·해설·적용 시 고려 사항) 156개 전수 검토에서 "글로 대신하면 중심이 빠짐" 21개와 저장된 실측 미션 5,780개 검사(4국02-01 46/51 "끊어 읽기 표시", 4국06-02 19/27 "발표 자료 쓰기"). 듣기 9개는 원문 검토로는 "옮긴 글로 대신 가능"이었지만 대신하면 읽기 문제가 된다는 확인 결과(판정 이유 6개 중 5개)와 담당자 방향(읽고 쓰기 위주)으로 함께 뺌 |
| 빼는 수학 | 4수03-07(컴퍼스로 원 그리기), 4수03-12(모양 만들기·채우기), 4수03-24(각도기로 재기), 6수03-02(대칭 도형 그리기), 6수03-04·06·08(겨냥도·전개도 그리기), 6수03-10(위·앞·옆에서 본 모양 그리기) | 원문 검토 "글로 대신하면 중심이 빠짐", 4수03-07 실측 미션 38/80이 "컴퍼스로 그리기"를 시킴 |
| 남기는 것 | 그래프 5개(4수04-01~03, 6수04-02·03) | 해석·눈금 정하기는 글로 됨. 실측 미션 132개 중 3개가 "그래프로 나타내"를 시켜 ai `ACT_NAME`으로 막음 |
| 관리자가 고른 성취기준 | 그대로 씀 | 필요한 주에는 관리자가 직접 고를 수 있게 |
| 같은 주 안 | 생각 유형마다 다른 성취기준(지금 규칙 그대로) | `autoStandards`가 그 주에 고른 코드를 빼고 고름 |

빼고 남는 그 학기 풀(학기 대응표 기준): 국어 10~14개(초3 1학기 12, 초3 2학기 14, 초4 1·2학기 14, 초5 1학기 10, 초5 2학기 13, 초6 1·2학기 12), 수학 8~18개. 주를 넘어 같은 성취기준이 다시 나오는 것은 괜찮다(담당자 확인). 초3 1학기·초5 1학기는 학년군 첫 학기라 앞 학기로 넓힐 수 없어 2~3주마다 다시 나온다.

### 구현

| 위치 | 바뀐 것 |
|---|---|
| `theme/domain/ThemeDraftRules.kt` | `AUTO_EXCLUDED`(25개, 성취기준마다 까닭 주석 → 48장(#971)에서 54개). `candidatePools`가 학기 단계와 학년군 표 모두에서 뺌 |
| `ThemeDraftRulesTest` | 빼는 목록 25개·듣기·말하기 13개, 학기 단계·학년군 표에서 빠짐, 관리자가 고르면 그대로. 후보 풀 시험의 예 코드(4국01-01~03)를 빼지 않는 읽기 코드(4국02-02~04)로 바꿈 |
| `ThemeDraftServiceTest` | 최근 4주 시험의 후보 계산에 같은 목록을 뺌 |

설계: class-diagram 4.4 "자동 성취기준 후보 풀" 문장. ai 요청 `missions[].standards` 계약·DB는 그대로.

## 45. 주제 씨앗을 장소 목록으로 — 종류 → 장소 → 사건 → 역할 (#782, 2026-11-19, 기준안 — 확인 전)

> 2026-11-29 #1105 리팩터로 목록 파일 읽기는 `theme/repository/ThemePlacesConfig`로 옮겨졌고(`ThemePlaces`는 형식 검사만, `ThemeTopicSeeds`는 장소 목록을 받는 빈), 다시 쓰지 않는 기간은 `ThemeTopicSeeds.recentWeeks`(사건 개수로 계산)다. 실제 파일 개수·104주 이어 고르기 시험은 `ThemePlacesConfigTest`로 옮겼다. 고르는 규칙과 결과는 같다. 아래는 당시 기록이다.

씨앗 64줄이 (종류, 역할, 장소, 대상) 한 줄씩 고정이라 같은 씨앗이 돌아오면 같은 사건·같은 역할이 되풀이됐다(#779 콘티: 떡집 5번 모두 너구리 — 정답 쪽은 ai `candidate_plan_for`, ai.md 27절). 씨앗을 장소 목록으로 바꾸고 장소·사건·역할을 따로 고른다. 방향은 담당자 결정, 값은 모두 기준안이며 고르기 시뮬레이션·사건 글 검사·작은 생성·40쌍 실측으로 확인한 뒤 확정한다.

### 정한 것 (담당자 결정 2026-11-19)

| 항목 | 값 |
|---|---|
| 목록 파일 | `resources/knowledge/theme_places.json` 하나(learning과 측정 도구가 같이 읽음). 장소 64·사건 155·역할 16 |
| 장소 | 종류마다 장소, 장소마다 성격 태그(마을·실내·길·학교·공원·밭·숲·산·물가·바다·눈·섬)·계절(비면 아무 때나)·사건 2~3개. 같은 이름도 종류가 다르면 다른 장소(장난꾸러기 떡집 ≠ 비밀 재료 떡집) |
| 사건 | 넷째 칸 대상 글과 갈래, 사건 계절(비면 장소 계절. 장수풍뎅이는 여름·가을만) |
| 갈래 | 잃어버린 것 = 물건·작은 동물·큰 동물·작은 생물, 장난꾸러기 = 되찾음·정리, 출처 = 물건·동물(사건마다 정해 둠). 소리 탐정 = 동물·물건(고를 때 무작위 — 동물이면 동물 구조대도 역할 후보가 되게 learning이 굴림). 그 밖 종류는 갈래 없음 |
| 역할 어울림 | 종류(`types`)·장소 성격(`traits`, 없으면 어디나)·동물 이야기만(`animalOnly`). 마을 지킴이는 마을·학교·공원·밭, 바다 구조대는 바다만(강은 상관없음), 교통 경찰은 탈것이면 길·마을 장소·길 찾기면 장소와 상관없이, 비밀 요원 차림은 검은 모자·검은 조끼(선글라스가 뭉치 점 눈을 가림) |
| 고르기 | 종류(직전 주 종류 뺌, 지금 그대로) → 장소 → 사건 → 역할. 장소·사건·역할 모두 "같은 학년에서 최근에 쓴 것을 빼고 그 안에서 무작위, 남는 게 없으면 가장 오래전 것" |
| 주제 글 | `줄거리: 종류 / 뭉치 역할: 이름(차림) / 장소: 장소 / 대상 칸: 대상 / 갈래: 값 / 성격: 값·값`(갈래 없는 종류는 갈래 칸 없음). ai `parse_topic_fields`와 같은 꼴 |
| 주제 길이 | 씨앗 글은 100자 상한에서 뺌(상한은 관리자가 쓰는 주제에만. 저장 jsonb·ai는 길이 제한 없음 확인) |

### 바뀐 규칙 (11-11·#634 기록과 다른 점)

| 항목 | 전 | 후 |
|---|---|---|
| 씨앗 비교 묶음 | (역할 이름, 장소, 대상) | (종류, 장소, 대상) — 역할을 떼어 고르므로 역할이 들어가면 같은 사건을 다른 씨앗으로 봄. 옛 형식 주제도 같은 묶음으로 읽힘 |
| 다시 쓰지 않는 기간 | 목록 개수 64주 | 사건 개수 155주(`RECENT_WEEKS`). 장소는 같은 학년이 이 기간에 쓴 (종류, 장소)를 빼고, 사건은 (종류, 장소, 대상)을 뺌 |
| 역할 | 씨앗마다 고정, 최근 4주 역할 금지 → 막히면 역할을 풂 | 어울림 표에서 고르고 최근 4주 역할(`ROLE_WEEKS`, 종류를 넘어 셈)을 뺌, 모두 막히면 가장 오래전 역할. 모든 사건에 어울리는 역할이 2개 이상이라(읽을 때 검사) 직전 주와 같은 역할은 나오지 않음 |
| 같은 주 다른 초안 | 같은 씨앗 끝까지 뺌 | 같은 사건 끝까지 뺌, 장소도 같은 주에 남은 사건이 있는 곳에서 고름(모두 막히면 풂) |
| 단계적 풀기 | 최근 씨앗 → 역할 순으로 풂 | 단계마다 "남는 게 없으면 가장 오래전 것" 한 규칙 |

### 구현

| 위치 | 바뀐 것 |
|---|---|
| `resources/knowledge/theme_places.json` | 새 파일(장소 목록·역할 표, `_note`에 기준안 표시) |
| `theme/domain/ThemeTopicSeeds.kt` | `ThemeTopicSeed`·`ALL` 64줄 삭제. `ThemePlaces`(파일 읽기·형식 검사: 태그 어휘, 장소·사건 겹침, 계절, 갈래 값, 칸 구분자, 사건마다 역할 2개 이상 — 어기면 예외)·`ThemePlace`·`ThemeEvent`·`ThemeRole`(어울림 `fits`). `StoryType.branches`(ai `STORY_BRANCHES`와 같은 표)·`isAnimal`. `ThemeTopicSeeds.topic`(주제 글 만들기)·`choose`(위 순서) |
| `theme/service/ThemeDraftService.kt` | `seedTopic` 설명 문구만(조회 세 번 그대로) |
| `ThemeTopicSeedsTest` | 새로 씀 14건: 파일 개수·형식 검사·틀린 파일 예외, 나올 수 있는 모든 주제 글의 형식과 읽기 왕복, 대상 글 규칙(동물·시각·탈것·소리), 계절, 역할 어울림 결정, 읽기 2건, 종류·장소·사건·역할 고르기, 소리 갈래, 한 학년 104주 이어 고르기(종류·역할이 연달아 같지 않음, 탐정 25% 이하) |
| `ThemeDraftServiceTest` | 주제 씨앗 시험 2건을 장소 목록으로(종류마다 장소 하나 남긴 최근 장소 제외, 직전 주 종류·4주 역할 제외). 주제 글 확인을 `ThemeDraftFixtures.seedTopics()`(나올 수 있는 모든 글)로 |
| 측정 도구 `requests_auto.py`(저장소 밖) | 파일이 있으면 같은 꼴 주제 글을 만듦(키마다 장소·사건 차례로, 역할·소리 갈래는 키 고정 시드) |

설계: class-diagram 4.4 "주제 씨앗" 문장. ai 요청 계약·DB는 그대로(주제 글 끝 칸만 늘어남).

### 확인 ① 고르기 시뮬레이션 (2026-11-19, 무료)

실제 `choose`로 3학년 × 156주(3년)를 20번(9,360번 고르기, 같은 주 다른 학년·직전 주·4주 역할·최근 기간을 서비스와 같게). 예전 씨앗 64줄과 예전 `choose`(HEAD 판을 임시 시험으로 옮김)를 같은 조건으로 돌려 비교. 시험 파일은 커밋하지 않음.

| 지표 | 예전 | 새 |
|---|---|---|
| 나온 사건 수 | 64 | 155(모두) |
| 같은 학년에서 같은 사건이 다시 나오기까지(주) | 중앙값 35·하위 10% 15·최소 2 | 중앙값 79·하위 10% 50·최소 7 |
| 같은 사건이 다시 나올 때 지난번과 같은 역할 | 6,223/6,223(100%) | 979/3,151(31%) |
| 한 사건에서 나온 역할 수 | 모두 1 | 2~7(3~4가 대부분) |
| 같은 학년 직전 주와 같은 역할 | 22번 | 0번 |
| 같은 학년 직전 주와 같은 종류 | 0번 | 0번 |
| 같은 주 다른 학년과 같은 사건 | 0번 | 0번(같은 장소·다른 사건은 212번, 2.3% — 규칙상 허용) |
| 종류 비율 | 8.6~9.6% | 8.7~9.6% |
| 탐정 비율 | 13.8% | 15.7% |

역할 비율 중 줄어든 것: 숲 순찰대 8.9% → 3.4%(예전에는 숲·캠핑장 씨앗 6줄에 고정, 이제 숲·산 장소에서 다른 역할과 나눠 가짐), 산악 구조대 0.3%·눈 순찰대 0.8%(산·눈 장소가 적고 눈은 겨울만).

### 확인 ② 사건 글 ai 검사 (2026-11-19, 무료)

모든 장소 × 사건 × 갈래 × 계절(4·7·10·1월) 주제 글 584개를 ai 코드 그대로(`parse_topic_fields`·`candidate_plan_for`·`candidate_pool`·`group_pool`·`habitat_animals`·`place_sounds`·`candidate_names`·`answer_fact_hits`·`TIME_WORD`)로 검사. 사실표 종류 257개.

| 검사 | 결과 |
|---|---|
| 주제 글을 ai가 같은 종류·갈래로 읽음 | 584/584 |
| 후보 4개·정답을 코드가 고를 수 있음(`candidate_plan_for`가 None 아님) | 257/257 |
| 소리 탐정 범주 = 주제 글 갈래 | 모두 |
| 장소 성격으로 거른 후보가 4개 미만이라 거르기를 푼 곳 | 0 |
| 대상·장소 글에 후보 이름이나 정답만의 값(정답마다 따로) | 0 |
| 시간 탐정 대상·장소 글에 시각 | 0 |

검사가 실제로 걸러내는지 일부러 틀린 글로 확인함(소리 '할머니 댁 고양이 소리' → 이름 걸림, '천장 안쪽에서 들린 소리' → 생쥐 정답 값 걸림, '오후 3시에 물을 준 때' → 시각 걸림).

### 소리 탐정 씨앗의 "밤마다" (#782 설계 v4, 2026-11-22, 담당자 결정)

- 소리 탐정 대상 글 8개가 "…에서 밤마다 들린 소리"였다. ai 특징 "소리 나는 밤"(매일 밤·비 오는 밤·바람 부는 밤)과 겹쳐, 답이 "매일 밤"이면 시작 이야기가 단서를 미리 말하고 "비 오는 밤"이면 어긋났다(ai 3차 측정 치명 결함, ai.md 27절 "설계 v4").
- 8개를 "…에서 밤에 들린 소리"로 바꿨다(`theme_places.json`, `ThemeTopicSeeds` 설명 예시). learning 시험은 이 문자열을 쓰지 않는다. ai는 관리자 자유 글·예전 씨앗을 위해 대상 글의 "밤마다"를 코드가 "밤에"로 바꾼다.

## 46. 주간 테마 검수 목록·검수 단계·버리기 규칙 설계 문서 반영 (#970, 2026-11-24)

PR #965(#964)로 구현한 관리자 주간 테마 검수 목록과 버리기 규칙 변경을 설계 문서에 반영한다. 계약(`contracts/openapi` `ThemeDraftReviewPage`·`ThemeReviewStage`)과 [frontend 보고서](frontend.md)는 #965에서 반영했다. 설계 문서는 [api-spec 2.8](../design/api-spec.md#28-관리자-fn-adm-fn-sup-관리-측--apiv1admin)·4.1, [state-diagram 3.5.1](../design/state-diagram.md#351-theme_draftstatus-438), [class-diagram 4.4](../design/class-diagram.md#44-주간-테마커뮤니티-theme-385--community-386-구현).

### 정한 것

- 검수 목록 API: `GET /admin/theme-drafts/review-list`(core 프록시 → learning `/internal/admin/theme-drafts/review-list`). 조건 `grade·source·status·stage·week·weekStart·comparisonPending·hideDiscarded(기본 true)·page·size`, 응답 `ThemeDraftReviewPage{items, page, size, totalElements, weeks}`. 범위 밖 `stage`, 월요일이 아닌 `week`·`weekStart`는 `400`(core·learning 모두 검사)
- 검수 단계 `stage` 10종은 저장값이 아닌 조회용 파생값이다. `theme_draft.status`·`weekly_theme.status`·같은 학년·주 다른 게시 테마(`closed`)·미확인 `READY` 부분 다시 생성본(`pair`)으로 계산한다. `READY` 부분 다시 생성본은 `READY` 원본 행에 합치고, 전체 다시 생성본은 독립 행. 적용 주는 테마 주 → 편성 주 → 생성 기준 주 순, 버린 초안은 생성 기준 주
- 장면 이력 응답에 `comparisonPending`(편집 가능하고 그 장면에 미확인 `READY` 다시 생성본이 있음)
- 버리기 규칙 변경: 이전 문서 "채택본이 있는 `READY` 묶음도 409" → 묶음 원본은 묶음에 채택본이 있으면 상태와 무관하게 `409 CONFLICT`. `CHECK_FAILED` 원본의 부분 다시 생성본을 채택하면 원본을 버릴 수 없다

### 검증

- 코드 변경 없음. 문서 문구는 `ThemeDraftMapper.xml`(`reviewScope`·`reviewWeek`·`reviewStage`)·`ThemeDraftService.discard`·`AdminThemeDraftController.reviewList`·`ThemeDraftMediaService.history`와 대조
- 기존 시험: `ThemeDraftMediaServiceTest`("a ready partial recovery of a failed original remains available for adoption" 등), `AdminThemeDraftControllerTest`, `AdminOperationsIntegrationTest`(core), `scripts/tests/test_theme_drafts_contract.py`

## 47. 그림책 회차 조립 답변 판정 결과 칸 (#1024, 2026-11-25)

추억 그림책 같이 읽기 보강([report 32](report.md#32-추억-그림책-같이-읽기-보강-1024-2026-11-25))에서 report가 "이번 주 가장 많이 자란 날"을 고르려면 답변마다 판정 결과가 필요해, learning 회차 조립 내부 API `GET /internal/students/{studentId}/memory-book/{themeId}/{weekStart}`의 `attempt.answers[]`에 `result`를 더했다. 계약은 `contracts/openapi/learning-service.yaml` `MemoryBookRound`, 설계는 [api-spec 4장](../design/api-spec.md)·[추억 그림책 7.2](../proposals/memory-book.md#72-내부-api).

### 정한 것

- 값: `CORRECT`·`PARTIAL`·`RETHINK`·`HELD` 또는 null(판정 전·실패·판정 행 없음). 판정은 답변당 1행(`uq_judgment_answer_id`)이고 결과는 `DONE`일 때만 있다(`ck_judgment_result_when_done`).
- 판정 정정(#80)은 `judgment.result`를 고치지 않고 `judgment_correction`에 쌓인다. 그래서 `j.result`만 읽으면 정정 전 결과가 나온다. 학부모·지원 화면이 보는 "지금 결과"와 같도록 기존 조회(`JudgmentMapper.findStored`·`findSupportTarget`, `CorrectionMapper.findTarget`)와 같은 규칙으로 읽는다: 가장 늦은 정정(`created_at DESC, id DESC`)이 있으면 그 값, 없으면 `j.result`(`MemoryBookRepository.answers`의 `LEFT JOIN judgment` + `LEFT JOIN LATERAL` 정정 1건).
- 쓰임: report가 가장 많이 자란 날을 고르는 데만 쓰고 그림책에는 싣지 않는다. report는 모르는 값을 요일·생각 유형처럼 계약 오류(`INVALID_ROUND`)로 본다.
- 도메인 `MemoryBookAnswer.result`는 `JudgmentResult?`(JSON은 이름 문자열). `memory` 도메인이 이미 다른 기능의 도메인 값(`ThinkingType`·`ThemeDay`)을 쓰는 것과 같은 방식이다.
- 조회만 바꿨고 migration은 없다.

### 검증

- `MemoryBookTest` "답변마다 판정의 지금 결과(최신 정정 반영), 판정 전·판정 없음은 null": 처음 답 RETHINK, 보완 답 PARTIAL을 두 번 정정(마지막 CORRECT) → `[RETHINK, CORRECT]`, 보류 → `HELD`, 판정 전(PENDING) → null, 판정 행 없음 → null.

## 48. 자동 성취기준에서 사건 지문과 이을 수 없는 성취기준 더 빼기 (#971, 2026-11-24)

#971(ai.md 30절)부터 이어 가기 날 미션 지문은 그 주 사건 이야기다(떡집 테마에 '읽기 습관 추천 카드'가 나오던 문제). 자동 후보 131개를 사건 지문과 이을 수 있는지로 나눠 보니(① 사건을 직접 다룸 86·② 사건을 소재로 35·③ 이을 수 없음 10, ai 세션 무료 분석) ③과 ② 중 수학 도형은 사건과 이어지지 않았다. 문학 감상·문장 고치기(②)는 '잃어버린 아이가 쓴 시', '떡을 찾습니다 안내문 고치기'처럼 사건 속 글로 쓸 수 있어 남긴다.

### 정한 것 (담당자 결정 2026-11-24)

| 항목 | 값 | 근거 |
|---|---|---|
| 더 빼는 국어 8개 | 4국02-06·4국03-05·4국04-05·4국05-05·6국02-05·6국03-06·6국05-06·6국06-04 | 자기 읽기·쓰기 태도·습관, 국어를 소중히 여기는 태도, 작품을 즐기는 태도, 삶과 연관 지은 성찰, 매체 이용 돌아보기 — 사건 지문으로 바꿀 수 없음 |
| 더 빼는 수학 2개 | 4수02-02(계산식 배열 규칙), 4수03-25(내각의 합 추론) | 사건의 수가 들어갈 자리가 없음 |
| 더 빼는 수학 도형 19개 | 4수03-01·02·03·04·06·08·09·10·11, 6수03-01·03·05·07·09·15·16·17·18·19 | 모양 분류·성질, 입체도형, 원주율·원의 넓이, 겉넓이·부피는 사건 장소 물건의 모양으로만 이어짐 |
| 관리자가 고른 성취기준 | 그대로 씀 | #782와 같음 |

빼고 남는 이번 학기 풀(학기 대응표 기준): 국어 9~12개(초3 1학기 9·2학기 11, 초4 11·12, 초5 9·11, 초6 9·10), 수학 4~15개(초3 14·15, 초4 11·6, 초5 12·8, 초6 8·4). 한 주에 국어 4일·수학 1일이라 이번 학기 안에서 채운다. 모자라면 아래 학년 성취기준을 쓰는 안은 게시 규칙(#353, 미션 학년이 성취기준 학년군 안)을 바꿔야 해 팀 확인이 필요하고, 지금 숫자로는 필요 없다.

### 구현

| 위치 | 바뀐 것 |
|---|---|
| `theme/domain/ThemeDraftRules.kt` | `AUTO_EXCLUDED` 25 → 54개(#971 묶음에 까닭 주석) |
| `ThemeDraftRulesTest` | 개수 54, 새 코드가 들어 있는지 |

계약·DB는 그대로. 측정 도구(`requests_auto.py`, 저장소 밖)는 `EXCLUDE_971=1`이면 같은 목록을 뺀다.

## 49. 자동 성취기준 후보 3개 중 ai 작가가 테마에 맞는 하나 고르기 (#971, 2026-11-25)

### 정한 것 (담당자 결정 2026-11-25)

- 왜: 주제(씨앗)와 성취기준을 서로 따로 무작위로 골라, 이야기와 이을 거리가 없는 성취기준이 붙으면 작가가 억지 장치를 만듦(검증 측정 r971-author10: 수학 1t·무게 덧셈·소수 나눗셈, 국어 마음을 전하는 글·다양한 관점 — 10테마 중 7건)
- 자동으로 고른 유형은 지금 규칙(이번 학기 → 같은 학년군 배운 학기, `AUTO_EXCLUDED` 빼기, 최근 코드 피하기)으로 후보를 최대 3개(`STANDARD_CANDIDATES`, 기준안) 보내고 ai 작가가 하나를 고름. 관리자가 고른 유형은 그대로
- 아래 학년군은 쓰지 않음: 미션 학년군 규칙(#353, `Mission.standardsFit`)이 모든 미션 규칙이고 api-spec·ERD·web에 같은 규칙이 있어 넓히면 계약 변경. 후보가 모자라면 있는 만큼
- 덧붙이는 후보는 기존 학기 단계 규칙(#536) 그대로: ① 이번 학기 → ② 같은 학년군에서 이미 배운 학기 순으로 채움(담당자 결정 2026-11-25 "가"). 그래서 이번 학기 성취기준이 적은 학기(예: 초5 2학기 국어)는 지난 학기 코드가 후보에 섞일 수 있음. 맨 앞(#536 규칙으로 고른 코드)은 지금처럼 이번 학기 우선이고, 위 학년(아직 안 배운 것)은 섞이지 않음

### 구현

- `ThemeMissionInput.candidate`(기본 false), `ThemeDraftRules.withCandidates`(`autoStandards`가 고른 코드를 맨 앞에, 같은 학기 단계 순서로 최근 코드·다른 유형 코드를 빼고 무작위로 채움, 모자라면 최근 코드도), `ThemeDraftService.autoInput`이 `autoStandards` 뒤에 부름
- ai 요청 `AiThemeMission.chooseStandard`(기본 false면 JSON에서 뺌), 응답 `GeneratedThemeMission.standardCodes`
- `ThemeDraftRules.chosenInput`: 응답의 고른 코드가 후보 안이면 그 코드로 입력을 바꿈. 후보 밖·없음·여럿이면(2026-11-25 감사 뒤) 첫 후보로 바꾸지 않고 후보 그대로 두어 `learningFailures`가 `<요일> STANDARD_CODE`로 걸러 다시 생성(ai보다 learning이 먼저 배포되는 동안 다른 성취기준으로 쓴 미션에 틀린 코드가 붙던 것). `attempt`가 검사(`learningFailures`)를 바꾼 입력으로 하고 `Passed.input`으로 넘겨 `recordAttempt`가 입력을 바꿈(`ThemeDraft.input`이 바뀔 수 있는 값으로). `saveAttempt`가 `input` 칸도 저장. 실패한 시도는 입력을 바꾸지 않아 다음 시도도 후보 그대로
- web 관리자 초안 상세: `candidate`면 "성취기준 후보 …"
- 시험: `ThemeDraftRulesTest`에 후보 붙이기·고른 코드로 바꾸기 2건, `ThemeDraftServiceTest` 4건을 후보에 맞춤(맨 앞 코드는 이번 학기·최근 코드 피하기, 후보 전체는 배운 학기 안·위 학년 없음·요일끼리 안 겹침)
- 검증: learning 전체 725개 통과(Docker DB 시험 포함, 2026-11-25)
- 같은 단계 안에서 다른 영역 먼저(사용자 결정 2026-11-26): `withCandidates`가 이번 학기 → 배운 학기 순서·최근 코드 피하기는 그대로 두고, 그 단계 안에서 이미 고른 코드와 영역(코드의 교과 뒤 두 자리, `4수03-22`의 `03`)이 다른 코드를 먼저 붙임. r971-cand10 auto3 후보가 무게·무게·들이(모두 03)라 작가가 테마에 맞게 고를 게 없었음. 학기별 이번 학기 수학은 모든 학기에 영역이 둘 이상(초3 1학기 01·03 … 초6 2학기 01·02). 시험 `후보는 같은 단계 안에서 다른 영역 코드를 먼저 고르고, 단계 순서는 그대로 (#971)`
- 응답 처리 중 예상 밖 예외도 시도로 셈(저장소 감사 2026-11-25): `attempt`가 ai 호출 뒤 처리(`output`·`chosenInput`·`learningFailures`)의 `RuntimeException`을 `AiFailed("AI_BAD_RESPONSE")`로 돌려 3번 상한이 적용됨. 전에는 GENERATING으로 남아 리스(18분)마다 유료 ai 호출을 끝없이 반복할 수 있었음. 시험 `ai 응답 처리 중 예상 밖 예외면 AI_BAD_RESPONSE 시도로 세어 리스를 풀고, 상한이면 FAILED`. `MissionDraftService` 134~143행의 같은 문제는 다른 담당 파일이라 고치지 않음(팀에 알릴 것)
- 검증: learning 전체 727개 통과(2026-11-26)

## 50. 테마 반복 막기 — 지난 테마를 ai에 넘기기·장소 이름 8주 피하기 (#971, 2026-11-26)

사용자가 11-23·11-25·11-26에 짚은 테마끼리 반복을 이 PR에 넣음(사용자 결정 2026-11-26). ai는 지난 테마를 몰라 사실표 종류의 정답·후보와 돕는 사람 호칭이 되풀이됐고(ai.md 30.10 계산: 한 해 같은 정답 17~20%), learning은 '종류 + 장소' 짝으로만 최근 장소를 빼 같은 장소 이름이 다른 종류로 바로 다음 주에도 나왔음(4주 안 10%).

### 정한 것 (사용자 결정 2026-11-26)
- 지난 테마 칸: ai 요청에 같은 학년 지난 26주 테마를 주마다 하나(채택한 초안 먼저, 없으면 최근 초안, 버린·실패 초안 뺌). 같은 종류는 대개 4주 넘어 돌아와 4주로는 정답 반복을 못 막음. 부분 다시 생성에는 보내지 않음(원래 테마 그대로)
- 호칭: ai 내부 칸이라 저장 결과에 없어 그 주 대화에서 말한 사람 중 등장인물·뭉치를 뺀 이름(증거를 주지 않은 목격자도 섞일 수 있으나 ai는 경고만 붙여 테마를 버리지 않음)
- 장소 이름: 같은 이름이 최근 8주 안에 다른 종류로 쓰였으면 피하고 남는 곳이 없으면 그대로(가장 오래전 곳) — 계산(한 학년 38주 × 3,000번): 4주 안 같은 장소 10% → 2%, 장소가 다 빠지는 경우 0.7%, 종류 고르기는 그대로
- 한계: 관리자가 게시하면서 정답을 손으로 바꾼 것은 반영되지 않음(게시 테마 판 기록을 따라가야 해 이번에는 초안 기준)

### 구현
- `ThemeDraftMapper.findRecentOutputs`(Postgres `DISTINCT ON (week_start)`, `status IN ('READY','ADOPTED')`·결과 있음, 채택 먼저·최근 먼저) → `ThemeDraftRepository.findRecentOutputs`
- `ThemeDraftService.aiRequest`가 `recentThemes`(`RECENT_THEME_WEEKS = 26`, 호칭 `MAX_HELPERS = 20`)를 채움, `AiThemeDraftRequest.recentThemes`(`AiRecentTheme{weekStart, topic, answer, helpers}`, 비면 칸을 보내지 않음 — 예전 요청 모양 그대로)
- `ThemeTopicSeeds.choose(placeNameTopics)`·`PLACE_NAME_WEEKS = 8`, `seedTopic`이 최근 8주 주제를 넘김
- 계약: ai OpenAPI `ThemeDraftRequest.recentThemes`·`RecentTheme`, api-spec 4.2
- 시험: `ThemeTopicSeedsTest`에 장소 이름 피하기·다 막히면 그대로 1건, `ThemeDraftAiClientTest`에 지난 테마 직렬화 1건(비면 칸 없음은 기존 시험이 정확한 JSON으로 확인)

## 51. 새로 만들기(수요일) 자동 성취기준은 표현 글 쓰기만 (#971, 2026-11-27)

ai 30장 끝(2026-11-27)의 수요일 표현 글 설계에 맞춰 learning이 고르는 수요일 성취기준을 좁힌다.

### 정한 것 (사용자 결정 2026-11-27)

- 초3·4는 이야기 속 사람에게 꼭 찾아 주겠다는 다짐을 전하는 글 → `4국03-04`(목적과 주제를 고려하여 독자에게 마음을 전하는 글을 쓴다)
- 초5·6은 그날 자료를 보고 느낀 점을 새 꼴로 표현 → `6국03-03`(체험한 일에 대한 감상을 나타내는 글을 쓴다)·`6국03-04`(독자와 매체를 고려하여 내용을 생성하고 표현하며 글을 쓴다)
- 수요일은 최근 코드 피하기를 하지 않음(자료가 매주 달라 같은 코드여도 됨)

### 구현

- `ThemeDraftRules.CREATE_STANDARDS`(학년군 → 코드). `autoStandards`: 수요일은 학기 단계 순서 그대로 이 코드만, 최근 코드도 고름. 이 코드가 학기 단계·학년군 표에 없으면 예전 방식 그대로. 다른 자동 유형은 이 코드를 고르지 않음(월·화가 먼저 가져가 수요일 코드가 없어지지 않게, 관리자가 고른 것은 그대로)
- `withCandidates`: 수요일이 표현 글 코드를 골랐으면 후보도 같은 학년군 표현 글 코드만(초3·4는 하나라 후보 없음, 초5·6은 학기에 따라 둘), 다른 유형은 표현 글 코드를 붙이지 않음
- 학기 대응표(`semester_map.csv`): `4국03-04`는 3-1~4-2 모두, `6국03-03`은 5-1·6-1·6-2, `6국03-04`는 5-2·6-2 — 어느 학기에나 하나 이상 걸림(초5 1학기는 `6국03-03`만)
- 설계와 다른 점: 49·50장의 '최근 코드 피하기'·'다른 영역 먼저'는 수요일에 쓰지 않음
- 시험: `ThemeDraftRulesTest` `새로 만들기는 학년군 표현 글 성취기준만 …`, `ThemeDraftServiceTest` `자동 성취기준은 같은 학년 최근 4주 초안 코드를 피함 …`(수요일은 최근에 쓴 `4국03-04`도 고르는지로 바꿈)

## 52. 국어 유형 자동 성취기준을 생각 유형 짝 표로 (#971, 2026-11-27)

### 정한 것 (사용자 결정 2026-11-27 "짝으로 내는 걸로"·"맞는 짝을 엄격하게"·"괜찮을 거 같은데")

| 유형(요일) | 초3·4 | 초5·6 |
|---|---|---|
| 분석하기(월) | 4국02-02, 4국03-02 | 6국02-01 |
| 따져 보기(화) | 4국02-05, 4국03-03, 4국02-04 | 6국02-03, 6국06-02, 6국03-02 |
| 새로 만들기(수) | 4국03-04 | 6국03-03, 6국03-04 (51장) |
| 돌아보기(금) | 4국02-03, 4국03-01 | 6국02-02, 6국05-04 |

- 근거: ai 저장 측정 29번(328테마)의 짝별 처음 요일 검토 GRADE 실패율이 낮은 것(0~27%). 방언·띄어쓰기·낱말 관계·다양한 관점·통일성 고쳐 쓰기·작품 감상·검색 도구처럼 44~95% 실패하고 r971-week3x에서 끼운 장치를 만든 성취기준은 자동에서 뺌(관리자가 고르면 그대로)
- 학기 대응표로 학년·학기마다 유형별 하나 이상 걸리고 유형끼리 겹치지 않음(시험으로 확인)

### 구현

- `ThemeDraftRules.DAY_STANDARDS`(유형 → 학년군 → 코드), `CREATE_STANDARDS`는 그 수요일 줄
- `autoStandards`: 국어 유형은 짝 코드만(학기 단계 순서·최근 4주 코드 피하기 그대로, 수요일만 최근 코드도). 짝 코드가 없으면 예전 방식에서 다른 유형 짝 코드는 뒤로 — 그것뿐이면 그것도 씀(고를 코드가 없어 초안을 못 만드는 일 막음, 시험에서 찾음)
- `withCandidates`: 첫 코드가 짝 표에서 왔으면 후보도 같은 짝 코드만(초5·6 분석하기는 하나뿐이라 후보 없음), 아니면 짝 코드를 붙이지 않음
- 설계와 다른 점: 49장 '같은 단계 안에서 다른 영역 먼저'는 짝 코드 안에서만 적용. 자동으로 쓰는 국어 성취기준이 4국 17개 중 8개, 6국 22개 중 8개로 줄어듦(초5·6 월요일은 늘 6국02-01, 3-1·5-1학기 화·금은 매주 같은 코드)
- 시험: `ThemeDraftRulesTest` `국어 유형은 짝 표 코드만 고르고 …`, `ThemeDraftServiceTest` `짝 표는 학년·학기마다 …`·`자동 성취기준은 같은 학년 최근 4주 초안 코드를 피함 …`(짝 코드 안에서), 기존 시험의 지어낸 코드를 짝 표 코드와 안 겹치게 바꿈(보려던 동작은 그대로)

## 53. 수학 채점이 "1과 1/2" 대분수를 읽기 (#1134, 2026-12-01)

생성·웹 쪽은 [ai 31장](ai.md#31-풀이-미션-최종-답을-값-하나로-1134-2026-11-30)·[frontend 63장](frontend.md#63-풀이-최종-답에-분수대분수-받기-1134-2026-11-30).

- 문제: `MathEquivalenceJudge`의 대분수 정규식이 자연수와 분수 사이 띄어쓰기만 받아, 학생이 `1과 5/12`처럼 쓰면 맨 앞 수 1로 읽어 정답 `17/12`를 틀림 처리했다. 한글 분수(`1과 4분의 3`)는 이미 과·와를 받았다.
- 왜 지금: #1134로 웹이 분수 정답을 받게 되어, 최근 생성 풀이 미션 분수 답 28개 중 9개가 1보다 크다(`17/12` 등). 대분수는 초3에 배우므로(`4수01-10`) 학생이 대분수로 쓸 수 있다.
- 바꾼 것: `MIXED_FRACTION`을 `^(NUM)(?:\s*[과와]\s*|\s+)(\d+)\s*/\s*(\d+)`로. `1과 3/4`·`1와 3/4`·`1과3/4`·`-1과 1/2`도 같은 값. FN-JDG-02 "같은 값이면 정답"을 넓힌 것이며 API·저장은 그대로.
- 정답 키는 그대로 `1 1/2` 꼴 하나(웹 관리자 게시 검사·ai 생성 검사가 `1과 1/2` 정답 키를 막음). learning이 먼저 배포되지 않은 사이에도 잘못 채점될 정답 키가 생기지 않게.
- 결정: 사용자 결정 2026-12-01("채점도 같이 고쳐").
- 시험: `RuleJudgeTest` "분수·소수·대분수·한글 분수를 같은 값으로 읽음"에 과·와 대분수 4개와 `1과 5/12` = `17/12` 정답 확인 추가. `FeedbackFacadeTest`에 제출 → 판정 흐름 시험 추가(정답 키 `17/12`에 `1과 5/12`·`1 5/12`·`17/12` 모두 CORRECT, 최종 답 요소 충족). 수정을 되돌리면 두 시험이 실패함(`1과 5/12` → PARTIAL, `1과 3/4` → 1)을 확인했다.

## 54. 테마 초안 생성 레플리카 전체 1건·학년별 주간 자동 일정·AI 호출 실패 사유 (#1169, 2026-12-02)

ai 쪽(영상 컷 처리 상한·실패 사유 로그)은 [ai 32장](ai.md#32-테마-초안-영상-컷-처리-상한실패-사유-로그-1169-2026-12-02). 운영 자원 설정은 #1168.

- 문제: 12/1 B 운영에서 주간 테마 영상 초안 25건 중 11~12건 실패. 초안 1건은 learning→ai 한 요청(약 12분)으로 만드는데, learning이 HPA로 2~3개가 되면 레플리카마다 `claimNext`로 한 건씩 잡아 ai 한 파드에 영상 처리가 겹쳤다(12/1 23:52 OOMKilled, 한도 1Gi). 주간 자동은 수요일 03:00에 G3~G6 4건을 한꺼번에 넣어 겹침을 스스로 만들었다. 실패 8건 이상이 503으로 끝났지만 `check_results`에는 `AI_UNAVAILABLE`만 남아 외부 모델 실패인지, 파드가 죽어 앞단이 돌려준 503인지 가릴 수 없었다.
- 바꾼 것 — 생성 1건: `claimNext`가 리스가 유효한 다른 `GENERATING` 초안이 있으면 점유하지 않는다. 새 요청은 지금처럼 리스 없는 `GENERATING`으로 요청 순서대로 대기한다(새 상태 `REQUESTED`를 만들지 않음 — 저장값·관리자 화면·검수 단계가 그대로이고, "리스 없는 `GENERATING`"이 이미 대기 뜻이라서). 리스가 지난 초안(작업이 죽은 것)은 막지 않는다. 같은 문장 안의 `NOT EXISTS`만으로는 두 레플리카가 서로의 점유를 못 본 채 동시에 잡을 틈이 있어(READ COMMITTED 스냅샷), 점유를 `pg_advisory_xact_lock(1169, 0)` + 조건부 UPDATE 한 트랜잭션으로 묶었다(잠금을 얻은 뒤의 문장은 앞 점유의 커밋을 봄). 트랜잭션은 문장 두 개뿐이고 ai 호출은 그대로 트랜잭션 밖.
- 바꾼 것 — 학년별 일정: `app.theme-draft.weekly-cron.g3`~`g6`(G3 월 02:00·G4 월 04:00·G5 수 02:00·G6 수 04:00 KST). 초안 1건은 3회 시도해도 보통 40~50분이라 2시간 간격이면 자동 생성끼리 겹치지 않는다. 대상 주는 지금처럼 실행일 다음 주(월요일 실행이면 7일 뒤, 수요일 실행이면 5일 뒤 월요일). 2026-11-10 "수요일 03:00 한 번" 기준안을 바꾼 것.
- 바꾼 것 — 실패 사유: `AiCallException.detail`. ai 5xx는 `ai <상태> <code> 모델 <외부 모델> 상태 <제공자 상태> <제공자 코드>`(ai 테마 초안 502·503 본문의 새 선택 칸 `upstream`), 본문이 Problem이 아니면 `ai <상태>`(파드 종료로 앞단이 돌려준 응답과 구분), 전송 오류는 `ai 전송 오류 <예외 이름>`. 테마 초안은 `check_results`의 `AI_CALL` 사유에 실패 코드 다음 줄로 남긴다. `failure_code`는 그대로(`AI_*`), `previousFailures`에는 지금처럼 넣지 않는다.
- 근거: 이슈 #1169(12/1 실패·12/2 단독 1건 실측 최고 1009Mi). 12/8 발표 전이라 12분 동기 요청을 비동기로 바꾸는 개편은 범위 밖.
- 시험: `ThemeDraftServiceTest`(첫 초안 생성 중 다음 주기는 점유하지 않고 두 번째 초안은 리스 없이 대기, 지난 리스는 막지 않음, AI 호출 실패 사유 한 줄 저장), `ThemeDraftConcurrencyTest`(실제 커밋 DB에서 레플리카 4곳이 동시에 돌아도 생성 중 초안이 있으면 1곳만 ai 호출, 끝난 뒤 다음 주기에 두 번째 초안), `ThemeDraftSchedulerTest`(application.yml 값·다음 실행 시각·2시간 간격, 학년 일정마다 다음 주 그 학년만), `AiClientTest`(5xx·전송 오류 사유 한 줄).

## 55. 학년이 바뀐 주의 주간 테마 유지와 다시 풀기 중 친구 생각 미션 고르기 (#1178, 2026-12-02)

재시험(`AWS-B-20261201-01`) 결함 DEF-02·DEF-07. 웹 쪽은 [frontend 69장](frontend.md#69-다시-풀기-중에도-친구-생각-미션-고르기에-남기기-1178-2026-12-02).

### DEF-02 학년을 바꾸면 진행 중이던 테마 문제를 이어 풀 수 없음

- 원인: 이번 주 테마를 언제나 지금 학년으로 골랐다(`findLatestPublished(grade, week)`). 5→6으로 바꾸면 요일 목록이 6학년 테마로 바뀌어 학생 홈의 "이어서 풀기"(요일 목록의 `attemptStatus`)에서 5학년 시도가 사라졌다. 시도 시작은 진행 중 시도를 학년과 무관하게 돌려주므로(`AttemptService.start`) 막힌 곳은 테마 고르기였다
- 바꾼 것: `WeeklyThemeService.weekTheme` — 학생이 그 주에 **다른 학년** 테마로 테마 시도를 시작했으면 그 테마를 그 주 끝까지 쓴다(시작한 테마 = 마지막 `THEME_DAY` 시도, 없으면 마지막 테마 시도, 주간 요약 `summary`와 같은 기준). 그 테마가 게시 중이 아니면 학년 테마로 돌아간다. 이번 주 화면·이야기 열람·정답 고르기·되돌아보기 열람·시도 시작 검사 다섯 곳이 이 함수를 쓴다
- 바꾼 것: `ThemeAttempt.grade`(그 테마 학년). `AttemptService`는 테마 시도의 미션 범위 검사(`accessibleVersion`·`missionService.get`)와 시도 학년을 이 값으로 한다(`attemptGrade`). 지금 학년의 테마면 지금 학년 그대로(중학생 7~9가 G6 테마를 받는 기존 동작 유지). 학년이 바뀐 주에 그 주 테마의 새 문제(수~금)를 시작하면 6학년 범위 검사에 막히지 않고, 판정(`FeedbackFacade`)·낱말 물어보기가 그 문제 학년(5)으로 본다
- 같은 학년은 그대로: 테마 재사용 중 관리자가 그 주 테마를 늦게 게시하면 지금처럼 새 테마로 바뀐다(규칙을 다른 학년일 때만 거는 까닭, 이슈 밖 동작을 바꾸지 않으려고)
- 설계: FN-ACC-09 "학년 변경은 이후 제공 문제에만"에 주간 테마 예외(그 주 유지, 새 학년은 다음 주부터)를 더했다. api-spec(학생 테마 내부 경로·자녀 수정)·erd·sequence(3.6 조회·시도 시작)·class-diagram 한 줄씩
- 이슈 본문과 다른 점: 이슈 기대는 "진행 중 시도만 5학년, 새로 시작하는 시도는 6학년". 그러면 화요일에 바뀐 학생은 남은 날이 6학년 테마라 5학년 이야기·단서가 끊기고 그 주 개근을 못 받는다. 사용자 결정(2026-12-02, 담당자)으로 그 주는 시작한 테마 유지(안 2)
- 응답 모양·core·공개 계약은 그대로(어느 테마를 고르는지만 learning 안에서 바뀜). core는 이 응답의 요일 값으로 포인트를 보충하므로 그 주 포인트도 시작한 테마 기준으로 이어진다

### DEF-07 다시 풀기 중이면 친구 생각 미션 고르기에서 사라짐

- 원인: 웹 친구 생각 화면이 미션 목록의 `status === 'COMPLETED'`로 골랐는데 `status`는 가장 최근 시도(`findLatestAttempts`)라 다시 풀기를 시작하면 `IN_PROGRESS`가 된다. 서버 열람 조건은 "학습 완료가 하나라도 있음"(`AttemptService.hasCompleted`)이라 서로 어긋났다
- 바꾼 것: 미션 목록 항목에 `hasCompleted`(한 번이라도 학습 완료, `bool_or(status = 'COMPLETED') OVER (PARTITION BY mission_id)`). `status` 뜻은 그대로(홈·미션 고르기 이어하기가 씀). 학생 미션 목록·학생 홈 `missions[]` 둘 다(`MissionListItemResponse`)
- 계약: `contracts/openapi/learning-service.yaml` `MissionListItem`·`core-service.yaml` `DashboardMissionListItem`에 필수 칸, api-spec `/missions`·`/students/me/home` 줄. core는 홈 응답을 그대로 넘겨(`LearningRecordClient`는 `memo`·`draft`만 지움) 코드 변경 없음. `scripts/tests/test_admin_operations_contract.py`의 스키마 지문은 #764처럼 더한 칸을 떼고 원래 지문을 지킴
- 그대로 둔 것: 친구 생각 선택지는 지금 학년 미션 목록에서 고른다. 학년이 바뀌면 예전 학년 미션은 선택지에 없다(설계 "같은 미션 마무리 후 열람"에 학년 규칙 없음, 사용자 결정 2026-12-02 범위 그대로)

### 결정·설계와 다른 점

| 내용 | 근거 | 누가·언제 |
|---|---|---|
| 학년이 바뀐 주는 시작한 테마를 그 주 끝까지(새 학년은 다음 주부터). 이슈 기대("새 시도만 새 학년")와 다름 | 화요일에 바뀌면 이야기·단서가 끊기고 개근을 못 받음 | 사용자 결정 2026-12-02 |
| 그 테마 문제 시도의 학년은 테마 학년 | 6학년 기준으로 5학년 문제를 판정·낱말 물어보기 하지 않게 | 사용자 결정 2026-12-02 |
| 규칙은 **다른 학년** 테마를 시작했을 때만 | 같은 학년 재사용 중 늦은 게시(지금 동작)를 바꾸지 않으려고 | 구현 판단(이슈 범위 밖 동작 보존) |
| 친구 생각은 `hasCompleted` 칸 하나, 학년이 바뀐 뒤 예전 학년 미션은 그대로 선택지 밖 | 서버 열람 조건과 맞춤, 설계에 학년 규칙 없음 | 사용자 결정 2026-12-02 |
| FN-ACC-09 "이후 제공 문제에만"에 주간 테마 예외 | 위 첫 줄 | 설계 문서 먼저 갱신(이 PR) |

### 시험

- `WeeklyThemeServiceTest`: "학년이 바뀐 주에는 시작한 테마를 그 주 끝까지 쓰고 새 학년 테마는 다음 주부터"(이번 주 화면·새 문제 시작 검사·새 학년 테마 문제 409·시도 없는 학생은 새 학년·다음 주·게시 내린 테마는 학년 테마로), "같은 학년은 재사용 중 늦게 게시된 그 주 테마로 바뀜". 기존 두 시험의 "G5로 부르면 404" 확인은 G3 테마 시도가 있는 학생이라 새 규칙에서는 G3 테마가 나오므로 시도 없는 학생으로 옮김, 정답 고르기 "큰 질문 없는 G4 테마"는 G4 테마로 금요일 문제를 마친 학생으로
- `AttemptThemeStartTest`: 학년이 바뀐 주에 시작한 테마의 새 문제 안내·시작(시도 학년 3), 새 학년 테마 문제 409, 다음 주는 새 학년 테마(시도 학년 5)
- `MissionRepositoryTest`: 다시 풀기 중 미션 `hasCompleted = true`, 처음 푸는 중 `false`. `SharedResponsesJsonTest` 미션 목록 JSON에 `hasCompleted`
- learning 전체 750개 통과(건너뜀 3), `scripts/tests` 425개 통과, core 전체 800개 통과(건너뜀 3)
