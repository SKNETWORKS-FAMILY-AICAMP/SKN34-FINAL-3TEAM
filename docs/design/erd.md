# ERD

- 근거: [기능명세서](functional-spec.md), [API 명세서](api-spec.md), [유스케이스](usecase.md), [아키텍처 설계](architecture.md), [프로젝트 기획서](<../outputs/프로젝트_기획서_사고뭉치.pdf>) 4.5
- 범위: DB를 소유한 서비스 3개(core_db · learning_db · report_db). ai·scoring은 상태 없음 (아키텍처 1.1)
- AI Hub 원본·가공본은 `ml/` 학습용으로 서비스 DB에 넣지 않음 (NFR-DAT-03)
- `(P04)` 형태는 확정 정책 번호, 내용은 [기능명세서 1.4](functional-spec.md#14-확정-정책)

---

## 1. 공통 규칙

| 항목 | 규칙 |
|---|---|
| DBMS | PostgreSQL. 마이그레이션은 core·learning Flyway, report Alembic (아키텍처 5장) |
| 이름 | 테이블·컬럼 snake_case, 테이블명 단수형 |
| PK | UUID는 앱에서 생성해 전달하며 DB UUID 기본값은 두지 않음. `id uuid`는 API 식별자와 동일. 예외: 복합 PK·이벤트 ID·`shedlock.name` |
| 시각·날짜 | 시각 `timestamptz`, 기간 `date`(KST, 양 끝 포함) |
| 상태값 | [API 명세 1.5](api-spec.md#15-상태-코드값-fn-12-대응) 코드값 그대로 `varchar` + CHECK |
| 서비스 간 참조 | 다른 DB의 ID는 FK 없는 논리 참조 (2장). 같은 DB 안에서만 FK |
| 덮어쓰기 금지 | 제출 답변·콘텐츠 버전·확정 결과는 보존. 처리 중 상태 갱신은 허용하며 판정 정정은 `judgment_correction`, 리포트 재생성은 새 `revision`으로 기록 (NFR-DAT-01, 02) |
| 버전 연결 | 판정·되묻기·분석·리포트 행에 당시 미션·기준표·모델·프롬프트 버전 저장 (NFR-DAT-02) |
| 개인정보 | 학생은 가명 닉네임만 저장, 실명 컬럼 없음. 결제수단 민감 정보 미저장 (NFR-SEC-06) |
| JSONB | 구조가 응답 스키마와 같고 조회 조건에 쓰지 않는 값만 (Metric[], verification, versions 등) |
| NULL·기본값 | `NULL 허용` 표시 컬럼 외에는 NOT NULL. UUID·시각·상태·카운터의 SQL DEFAULT는 두지 않고 앱에서 전달. 정책 값(기능명세서 1.4)을 SQL 기본값으로 고정하지 않고 앱 설정·`product` 데이터로 전달 |
| 문자열·금액 | varchar는 기본적으로 길이 제한 없는 PostgreSQL varchar. 길이 제한 컬럼은 Mermaid에 `varchar(N)`로 적고 `scripts/verify_db_schema.py`가 길이까지 대조(ShedLock name 64·locked_by 255, `student.look_theme`·`look_companion` 16, 3.5.1 포인트·꾸미기 표, `model_loading_report.pod_id` 253, report `report_job_guard.failure_reason` 100·`outbox_event.last_error_code` 64, learning `theme_answer_pick.pick` 100 #484). 원화는 int, cost_usd는 반올림 정책 없는 numeric |
| FK 삭제·순환 참조 | 기본 ON DELETE/UPDATE NO ACTION. mission.current_*·published_*, weekly_theme.current_·published_·review_version_id(#385)와 answer.followup_id만 DEFERRABLE INITIALLY IMMEDIATE. 삭제는 P09에 따라 `student.deleted` 이벤트로 서비스별 물리 삭제. learning 하위 기록은 CASCADE 없이 서비스가 한 트랜잭션에서 순서대로 삭제(4.3, #128) |

- 테이블 없이 Redis에 두는 값: SSE 알림 중계 (아키텍처 1.6). 분석 대화 일일 사용량은 `payment_premium_usage` KST 일자 집계(#225), 무료 플랜 미션 일일 한도(P13)는 `mission_daily_usage` KST 일자 집계(#387, 3.4. 2026-11-10 개정 #485 뒤 무료 상품에서 다시 켠 무료 `EXTRA`만 집계)
- 생각 메모는 `attempt_draft.content.memo`에 저장 (P05). 음성 시범 미구현으로 음성 데이터 없음 (P03)
- 학생 별도 계정 없음: 학생 세션은 `student.id`로 발급하는 토큰만. 발급 경로는 학부모 인증(동석) 또는 학부모 등록 기기 + 자녀 PIN(단독). PIN·기기 저장 구조는 3.1 (P01)
- 학생 기기 페어링 코드(10분·1회용)와 학부모 ID 가입 IP별 횟수 제한(`auth:parent-signup:ip:<IP>`, 기본 10분 5회, #415)은 테이블 없이 Redis 저장
- 코드 CHECK는 Mermaid 주석의 `A|B` 목록 또는 `CHECK[A]` 명시 표기로 자동 검증한다. 허용값이 하나인 경우에도 `CHECK[A]`로 표시해 일반 설명과 구분한다.

---

## 2. 서비스 간 ID

| ID | 소유 (원본 테이블) | 참조하는 곳 |
|---|---|---|
| `student_id` | core `student.id` | learning `attempt`·`deleted_student`·`theme_review_view`·`theme_story_view`·`theme_frame`·`theme_answer_pick`·`community_post`·`community_reaction`·`community_visibility`·`memory_search_doc`, report `weekly_report`·`report_job_guard`·`report_deletion_guard` |
| `mission_id` | learning `mission.id` | core `mission_daily_usage.mission_id`(무료 한도 집계, 3.4) |
| `attempt_id`, `answer_id` | learning `attempt`·`answer` | core `message_evidence`·`mission_daily_usage.attempt_id`·`error_report.attempt_id`·`inquiry.attempt_id`, report `report_item_evidence` |
| `judgment_id`, `followup_id` | learning `judgment`·`followup` | core `error_report.target_id` |
| `theme_id`, `theme_week_start` | learning `weekly_theme.id`(회차는 `theme_frame`) | core `room_frame_slot.theme_id`·`theme_week_start`(3.6, 저장 전 learning 보유 확인) |
| 공유물 ID | learning `community_post.id` | core `error_report.target_id`(`target_type = COMMUNITY_POST`) |
| `job_id` | core `report_job.id` | report `weekly_report.job_id` |
| `report_id` | report `weekly_report.id` | core `report_job.report_id`, `report_view.report_id`, `error_report.target_id`, `conversation.report_id` |
| `rubric_version_id` | learning `rubric_version.id` | core `model_version.ref_id` (`kind = RUBRIC`) |
| `error_report_id` | core `error_report.id` | learning `judgment_correction` |
| 사용자 ID | core `user_account.id` | learning `mission.created_by`·`mission_review.reviewer_id`·`judgment_correction.corrected_by` |

- 삭제 전파: core가 삭제 확정 시 `student.deleted` 발행 → learning·report가 해당 학생 기록 삭제 (아키텍처 1.4, P09)
- 삭제된 기록을 참조하면 learning 근거 조회가 `available: false` 반환 (FN-ACC-13)

---

## 3. core_db

### 3.1 계정·동의·자녀 연결 (FN-ACC)

```mermaid
erDiagram
  user_account ||--o{ student_device : registers
  student_device ||--o{ student_device_child : allows
  student ||--o{ student_device_child : uses
  user_account ||--o{ admin_permission : has
  user_account ||--o{ refresh_token : issues
  user_account ||--o{ consent : agrees
  consent_document ||--o{ consent : "문서 버전"
  student |o--o{ consent : "법정대리인 동의 대상"
  user_account ||--o{ guardianship : parent
  student ||--o{ guardianship : child
  student ||--o{ guardian_transfer : transfer_target
  user_account ||--o{ guardian_transfer : sender
  user_account ||--o{ guardian_transfer : recipient
  user_account ||--o{ deletion_request : requests
  student ||--o{ deletion_request : target
  student ||--o{ student_grade_promotion : promoted
  user_account ||--o{ withdrawal_request : requests

  user_account {
    uuid id PK
    varchar role "STUDENT|PARENT|ADMIN"
    varchar login_id UK "로그인 ID(Google 학부모는 최근 로그인에서 검증한 이메일, 관리자는 이메일, ID·비밀번호 학부모는 영문 소문자·숫자 아이디)"
    varchar password_hash "NULL 허용 · 기존 데이터 보존, 로그인 미사용(비밀번호는 admin_credential·parent_credential)"
    varchar oauth_provider "NULL 허용 · GOOGLE"
    varchar oauth_subject "NULL 허용 · provider와 복합 UK"
    varchar display_name "NULL 허용"
    varchar status "ACTIVE|WITHDRAWAL_REQUESTED|WITHDRAWN"
    boolean is_demo "시연 계정"
    timestamptz onboarding_completed_at "NULL 허용, 학부모 첫 사용 안내 완료 시각 (#1035, V58)"
    timestamptz created_at
    timestamptz updated_at
    timestamptz withdrawn_at "NULL 허용"
  }
  admin_permission {
    uuid user_id PK,FK
    varchar permission PK "CONTENT|PAYMENT_VIEW|PAYMENT_REFUND|SERVICE_OPS"
    uuid granted_by FK
    timestamptz granted_at
  }
  refresh_token {
    uuid id PK
    uuid session_id FK "NULL 허용 · 기존 토큰, 신규는 필수"
    timestamptz used_at "NULL 허용"
    uuid user_id FK
    varchar token_hash UK
    timestamptz expires_at
    timestamptz revoked_at "NULL 허용"
    timestamptz created_at
  }
  student {
    uuid id PK "전 서비스 공통 학생 ID"
    varchar pin_hash "NULL 허용"
    int pin_failed_count "0 이상"
    timestamptz pin_locked_at "NULL 허용"
    timestamptz pin_updated_at "NULL 허용"
    varchar nickname "가명, DELETED 표식은 NULL 허용"
    int grade "3~9(초3~중3), 새 등록은 3~6 (P03), 매년 3월 자동 진급 (P26), 이후 제공 문제에만 적용, DELETED 표식은 NULL 허용"
    timestamptz grade_changed_at "NULL 허용, 학년 수정·진급 시각. NULL은 등록 후 그대로(created_at 사용) (#432)"
    int birth_year "출생연도 (P01), DELETED 표식은 NULL 허용"
    boolean is_demo "시연 가상 학생"
    boolean community_enabled "NOT NULL DEFAULT false, 커뮤니티 공개 설정 학생 본인만 변경 (P20, #388)"
    timestamptz community_updated_at "NULL 허용, 공개 설정 변경 시각 (#388)"
    varchar(16) look_theme "NULL 허용, CHECK[lake|forest|factory|space|sea], 학생 꾸미기 (#234)"
    varchar(16) look_companion "NULL 허용, CHECK[mungchi|tori|mongdol|kongi|monggeul|snow|yarn|star|foam|paper|petal|ice], 학생 꾸미기 (#234), 동행 캐릭터 12종 (#697, V49)"
    timestamptz look_updated_at "NULL 허용, 꾸미기 저장 시각 (#234)"
    timestamptz onboarding_completed_at "NULL 허용, 학생 첫 사용 안내 완료 시각 (#1035, V58)"
    varchar status "ACTIVE|DELETION_REQUESTED|DELETED"
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at "NULL 허용"
  }
  student_grade_promotion {
    uuid student_id PK, FK "학생"
    int school_year PK "진급한 학년도(3월이 속한 연도)"
    int from_grade "3~8"
    int to_grade "from_grade + 1"
    timestamptz promoted_at
  }
  student_device {
    uuid id PK
    uuid parent_user_id FK
    varchar token_hash UK
    varchar label
    timestamptz created_at
    timestamptz expires_at
    timestamptz last_used_at "NULL 허용"
    timestamptz revoked_at "NULL 허용"
  }
  student_device_child {
    uuid device_id PK,FK
    uuid student_id PK,FK
  }
  consent_document {
    uuid id PK
    varchar kind "TERMS|PRIVACY|GUARDIAN|COMMUNITY"
    varchar version
    varchar title
    text content
    boolean required "필수 동의 여부"
    date effective_from
    timestamptz created_at
  }
  consent {
    uuid id PK
    uuid document_id FK
    uuid subject_user_id FK "동의 주체(학부모)"
    uuid student_id FK "NULL 허용 · 자녀 동의일 때"
    boolean agreed
    varchar status "AGREED|WITHDRAWN"
    timestamptz agreed_at
    timestamptz withdrawn_at "NULL 허용"
  }
  guardianship {
    uuid id PK
    uuid parent_user_id FK
    uuid student_id FK
    varchar method "CHECK[REGISTER|TRANSFER] (#289, 임의 LINK 미지원)"
    varchar status "LINKED|UNLINKED"
    timestamptz linked_at
    timestamptz unlinked_at "NULL 허용"
    timestamptz transferred_at "NULL 허용 · 이관으로 종료된 연결, UNLINKED만"
  }
  guardian_transfer {
    uuid id PK
    uuid student_id FK
    uuid sender_id FK
    uuid recipient_id FK
    boolean include_conversations "앱에서 상담 포함 여부 전달, 기본 미포함"
    varchar status "PENDING|ACCEPTED|REJECTED|CANCELLED"
    timestamptz created_at
    timestamptz resolved_at "NULL 허용 · PENDING이면 NULL, 종료 상태면 필수"
  }
  deletion_request {
    uuid id PK
    uuid requested_by FK
    uuid student_id FK
    varchar scope "PROFILE|RECORDS"
    varchar status "REQUESTED|CONFIRMED|COMPLETED"
    timestamptz requested_at
    timestamptz confirmed_at "NULL 허용"
    timestamptz completed_at "NULL 허용"
  }
  withdrawal_request {
    uuid id PK
    uuid user_id FK
    varchar status "REQUESTED|COMPLETED"
    timestamptz requested_at
    timestamptz completed_at "NULL 허용"
    varchar status_token_hash UK "NULL 허용, 조회 전용 토큰 해시"
  }
```

- #37: 동의 권한은 문서·주체·student_id별 agreed_at·id 내림차순 최신 행 기준이다. 같은 보호자의 동의 저장·철회·자녀 등록은 user_account 행 잠금으로 직렬화한다. 기존 스키마를 사용하며 V1~V8을 수정하지 않는다.
- `consent_document` UK `(kind, version)`. V25가 1.0 문서 3종을 게시(#235), 개정은 행 수정 없이 새 version 행 추가. V39가 TERMS·PRIVACY 1.1(시행 2026-11-09, 가입 방법에 아이디·비밀번호 가입, 처리 항목에 아이디·비밀번호 해시값·이름)을 추가했고, 필수 동의 판정이 현재 버전을 보므로 기존 회원도 다음 로그인 때 다시 동의한다 (#415). V54가 PRIVACY 1.2·GUARDIAN 1.1(시행 2026-11-23, 필수, 학생 글의 표현 분류 모델 개선 학습 목적·커뮤니티 목적 추가)을 추가했고, 기존 회원은 PRIVACY, 자녀마다 GUARDIAN에 다시 동의한다 (#732). V60이 GUARDIAN 1.2(시행 2026-11-27, 필수, 자녀 답변·돌아보기 원문 제공 목적 추가)를 추가했고, 자녀마다 GUARDIAN에 다시 동의한다 (#1061). 동의는 철회해도 행 유지 → `status`·`withdrawn_at` 갱신 (FN-ACC-02)
- `guardianship` 부분 UK `(parent_user_id, student_id) WHERE status = 'LINKED'`. 권한 확인은 이 테이블의 `LINKED` 행 기준 (아키텍처 1.1)
- #289 V26: 추가 부분 UK `(student_id) WHERE status='LINKED'`로 현재 보호자 한 명을 보장한다. `guardian_transfer`는 `(student_id) WHERE status='PENDING'` 고유 인덱스, `(sender_id,created_at)`·`(recipient_id,created_at)` 조회 인덱스를 가진다. 발신자·수신자는 서로 달라야 하며 모두 실제 계정 FK다. `guardianship.transferred_at`은 이관으로 종료된 연결을 일반 해제와 구분한다. 기존 중복 LINKED 데이터는 자동 정리하지 않고 migration을 실패시킨다.
- 연결 해제는 행 삭제 대신 `UNLINKED` 전환 → 해제 이후 조회 차단, 이력 보존 (FN-DSH-06)
- `deletion_request`가 `CONFIRMED`가 되면 같은 트랜잭션에서 `outbox_event(student.deleted)` 저장
- 로그인 수단·자녀 연결 변경 결과·시점은 `audit_log`에 기록 (FN-ACC-10)
- `user_account.is_demo`·`student.is_demo` 행은 운영 현황·사용량·결제 집계에서 제외 (NFR-OPS-01)
- `user_account.oauth_provider`·`oauth_subject`는 함께 NULL(기존 계정) 또는 GOOGLE·Google sub이며 복합 UNIQUE. `password_hash`는 nullable로 보존하고 이메일로 OAuth 계정을 자동 연결하지 않음 (#36). ID·비밀번호 학부모(#415)는 provider·subject가 모두 NULL이고 `login_id`가 아이디(4~30자, 소문자로 저장, `@` 없음)다. 레거시 `password_hash`는 NULL로 두고 비밀번호는 `parent_credential`에 둔다. 탈퇴 완료 시 `login_id`가 `withdrawn:<id>`로 바뀌어 아이디가 풀린다
- 신규 student의 `pin_failed_count`는 앱이 0을 전달(SQL DEFAULT 없음). 학생 삭제 확정 때 `student_device_child` 제거·PIN 해시·잠금 삭제, 탈퇴 시 모든 기기 폐기 (#58)
- 학부모 원문 제공은 학생별 칸 없이 연결과 현재 법정대리인 동의(법정대리인 동의서 1.2, V60)로 판단
- `student.community_enabled`도 같은 이유의 DEFAULT false 예외(P20, #388). V31에서 nullable로 추가하고 V32에서 기존 행을 false로 채운 뒤 NOT NULL. 학생 본인만 켜고 끄며, 공유물 공개는 이 값과 현재 연결 보호자의 현재 문서 `COMMUNITY` 동의가 모두 있어야 한다. 동의 거부·철회 시 false, 학생 삭제 확정 시 false·`community_updated_at` NULL로 되돌림. `consent_document` `COMMUNITY`는 선택(`required = false`) 자녀 단위 동의(V31 시드 1.0), `error_report`·`correction` `target_type`에 `COMMUNITY_POST`
- `student.look_theme`·`look_companion`·`look_updated_at`은 함께 NULL(저장한 적 없음, API 기본값 `lake`·`mungchi`)이거나 함께 값(`student_look_saved_together`). 값 목록은 코드 상수와 CHECK로 고정, SQL DEFAULT 없음. 학생 삭제 확정 때 PIN 삭제와 같은 트랜잭션에서 NULL로 되돌림 (#234)
- #1035(V58): `user_account.onboarding_completed_at`(학부모)·`student.onboarding_completed_at`(학생)은 첫 사용 안내 완료 시각. NULL이 미완료이고 처음 기록한 시각을 유지하며 지우는 경로가 없다(학생 삭제·탈퇴 때도 그대로). 학생은 `user_account` 행이 없어(V7) `student`에 둔다
- P22(#389, V35): `lake`·`mungchi` 외 테마·캐릭터는 포인트 해금 후에만 저장 가능(`student_look_unlock`, 3.5.1). 잠금 적용 전 저장된 값은 V35가 해금 행으로 옮김
- P26(#432, V41): `ck_student_grade`를 3~9로 넓혔다(초3~중3, 새 등록은 앱에서 3~6). `grade_changed_at`은 학부모 수정에서 학년이 바뀔 때와 자동 진급 때 기록하며, 3월 진급은 `COALESCE(grade_changed_at, created_at)`이 그 학년도 2월 1일(KST) 전인 활성·비시연 학생(3~8)만 올린다. `student_grade_promotion`은 학년도마다 한 줄(PK `(student_id, school_year)`)이라 같은 3월에 다시 돌아도 한 번만 오른다. 프로필 삭제(`PROFILE`) 때 진급 이력도 지우고 `grade_changed_at`을 비운다

### 3.1.1 로그인 세션 (#36)

```mermaid
erDiagram
  user_account ||--o{ auth_session : owns
  user_account ||--o| guardian_password : sets
  user_account ||--o| admin_credential : "관리자 ID·비밀번호"
  user_account ||--o| parent_credential : "학부모 ID·비밀번호"
  auth_session ||--o{ refresh_token : rotates
  auth_session ||--o{ auth_session : "guardian entry"
  auth_session {
    uuid id PK
    uuid user_id FK
    varchar role "PARENT|STUDENT|ADMIN"
    uuid student_id FK "NULL 허용 · STUDENT에만 필수"
    bigint version
    timestamptz expires_at
    timestamptz revoked_at "NULL 허용"
    timestamptz created_at
    timestamptz locked_at "NULL 허용 · PARENT만, 동석 학생 화면 사용 중"
    uuid parent_session_id FK "NULL 허용 · STUDENT만, 동석 진입한 학부모 세션"
  }
  guardian_password {
    uuid user_id PK,FK
    varchar password_hash
    int failed_count
    timestamptz locked_at "NULL 허용"
    timestamptz updated_at
  }
  admin_credential {
    uuid user_id PK,FK
    varchar password_hash
    int failed_count
    timestamptz locked_until "NULL 허용"
    timestamptz created_at
    timestamptz updated_at
  }
  parent_credential {
    uuid user_id PK,FK
    varchar password_hash
    int failed_count
    timestamptz locked_until "NULL 허용"
    timestamptz created_at
    timestamptz updated_at
  }
```

- `auth_session` CHECK: `version > 0`, `ck_auth_session_student`(role이 STUDENT면 `student_id` 필수, 그 외 역할은 NULL) (V8), `ck_auth_session_lock`(`locked_at`은 PARENT만)·`ck_auth_session_parent`(`parent_session_id`는 STUDENT만) (V24)
- 동석 진입(FN-ACC-05, V24): 학부모 세션을 바꾸지 않고 `locked_at`을 기록·version을 올려 잠그고, `parent_session_id`로 연결한 학생 세션을 새로 만든다. 학부모는 보호자 비밀번호(`POST /auth/parent-unlock`)로 잠금을 풀며, 이때 그 세션의 학생 세션을 폐기한다. 새 Google 로그인·로그아웃으로 이전 세션을 폐기할 때도 학생 세션을 함께 폐기한다
- `guardian_password`(V24): 계정당 1행, PBKDF2 해시·`failed_count >= 0`·5회째 `locked_at`. 설정·변경 시 실패 횟수·잠금 초기화(`GUARDIAN_PASSWORD` 재인증), 탈퇴 요청 시 삭제
- `admin_credential`(V36, #369): ID·비밀번호 로그인이 허용된 관리자 목록. 로그인 ID는 `user_account.login_id`(ADMIN·ACTIVE 행만), PBKDF2 해시(`guardian_password`와 같은 형식)·`failed_count >= 0`. 연속 5회째 실패에 `locked_until` = 15분 뒤를 기록하고 횟수를 0으로 되돌린다. 행은 앱이 만들지 않고 `scripts/admin_account_sql.py`가 만든 SQL로만 생성·재설정(횟수·잠금 초기화)·삭제한다. 관리자 신원·권한·행위자 FK는 기존 `user_account`·`admin_permission`을 그대로 쓰며 레거시 `user_account.password_hash`는 사용하지 않는다
- `parent_credential`(V38, #415): ID·비밀번호로 가입한 학부모의 비밀번호. `admin_credential`과 같은 모양(NOT NULL 컬럼에 SQL DEFAULT 없음, `failed_count >= 0`)·같은 잠금 규칙(연속 5회째 실패에 `locked_until` = 15분 뒤, 횟수 0으로)이며 로그인과 비밀번호 재확인(`POST /me/reauth/password`)의 실패를 함께 센다. 행은 가입 API(`POST /auth/parent/signup`)가 `user_account`(PARENT·ACTIVE, `oauth_provider`·`oauth_subject` NULL, `login_id` = 아이디)와 같은 트랜잭션에서 만든다. Google 계정에는 행을 만들지 않으며 로그인 조회도 `oauth_subject IS NULL`인 PARENT·ACTIVE 행만 본다. 탈퇴 완료 시 행을 삭제한다

### 3.1.2 재인증·삭제 완료 저장 (#45)

```mermaid
erDiagram
  reauth_challenge {
    uuid id PK
    uuid user_id FK
    uuid session_id FK
    bigint session_version
    varchar purpose "PIN_CHANGE|CHILD_UNLINK|CHILD_DELETE|WITHDRAWAL|GUARDIAN_PASSWORD|CHILD_TRANSFER|TRANSFER_ACCEPT"
    uuid student_id FK "NULL 허용"
    varchar scope "NULL 허용, CHECK[PROFILE|RECORDS]"
    varchar state_hash UK
    timestamptz expires_at
    timestamptz verified_at "NULL 허용"
    timestamptz issued_at "NULL 허용"
  }
  reauth_grant {
    varchar token_hash PK
    uuid challenge_id FK,UK
    timestamptz expires_at
    timestamptz used_at "NULL 허용"
  }
  deletion_completion {
    uuid request_id PK,FK
    varchar service PK "learning|report"
    timestamptz completed_at
  }
```

`withdrawal_request.status_token_hash varchar NULL 허용`을 추가한다(신규 요청은 해시 필수). PROFILE 완료 후 student의 nickname/grade/birth_year는 NULL로 지우며, DELETED가 아닌 행의 필수 프로필은 CHECK로 보존한다. 재인증 challenge의 purpose/자녀/scope 조합도 CHECK한다. 비밀번호 재확인(#415)은 새 테이블 없이 `verified_at`·`issued_at`을 채운 challenge와 grant를 한 번에 만들고, `state_hash`(NOT NULL UK)에는 어디에도 보내지 않는 난수의 해시를 넣는다.

### 3.2 분석 대화·리포트 작업 (FN-AGT, FN-RPT)

```mermaid
erDiagram
  user_account ||--o{ conversation : parent
  student ||--o{ conversation : target
  conversation ||--o{ conversation_message : contains
  conversation_message ||--o{ message_evidence : cites
  student ||--o{ report_job : target
  user_account |o--o{ report_job : "재생성 요청자"
  report_job ||--o| report_job_retry : original
  report_job ||--o| report_job_retry : retry
  user_account ||--o{ report_job_retry : requests
  user_account ||--o{ report_view : views
  user_account |o--o{ job_execution : "재처리 요청자"

  user_account ||--o| parent_report_template : configures
  conversation |o--o{ parent_report_template : pending_confirmation
  parent_report_template {
    uuid parent_user_id PK,FK
    jsonb settings "sectionOrder, highlightMetrics, tone"
    bigint revision "0 이상 · 확정 시 증가"
    uuid proposal_id "NULL 허용"
    uuid proposal_conversation_id FK "NULL 허용 · 삭제 시 SET NULL"
    jsonb proposal_settings "NULL 허용"
    timestamptz proposal_expires_at "NULL 허용 · 10분"
    timestamptz updated_at
  }

  conversation {
    uuid id PK
    uuid parent_user_id FK
    uuid student_id FK
    date period_from "확인된 기간"
    date period_to
    timestamptz created_at
    timestamptz updated_at
    uuid report_id "NULL 허용 · 일일 리포트 고정 대화 (report 논리 참조, P25)"
    int report_revision "NULL 허용 · report_id와 함께 · 1 이상"
  }
  conversation_message {
    uuid id PK
    uuid conversation_id FK
    int seq
    text question
    text answer "NULL 허용 · 대조 통과한 확정 답변만"
    uuid scope_student_id FK "NULL 허용"
    date scope_from "NULL 허용"
    date scope_to "NULL 허용"
    boolean scope_changed
    varchar status "QUEUED|RUNNING|COMPLETED|FAILED"
    varchar source "NULL 허용 · LLM|LLM_RETRY|TEMPLATE"
    jsonb clarification "NULL 허용 · 범위 확인 질문·선택지"
    jsonb fallback "NULL 허용 · 대체 사유와 초안 검증 결과"
    jsonb notice "NULL 허용 · 기록 부족/지원 외 정상 안내"
    jsonb metrics "NULL 허용 · Metric[]"
    jsonb verification "NULL 허용 · numbersMatched, quotesMatched"
    int record_count "NULL 허용"
    varchar prompt_version "NULL 허용 · ai result versions.prompt"
    varchar model_version "NULL 허용 · ai result versions.model"
    varchar failure_code "NULL 허용"
    int retry_count
    varchar trace_id "NULL 허용"
    timestamptz created_at
    timestamptz completed_at "NULL 허용"
    boolean feedback_requested "평가 질문 표본 여부 · 기본 false"
    varchar rating "NULL 허용 · CHECK[GOOD|BAD]"
    timestamptz rated_at "NULL 허용 · rating과 함께"
  }
  message_evidence {
    uuid id PK
    uuid message_id FK
    uuid attempt_id "learning 논리 참조"
    uuid answer_id "NULL 허용 · ANSWER의 learning 논리 참조"
    int answer_version "NULL 허용 · ANSWER 필수"
    varchar kind "ANSWER|REFLECTION"
  }
  report_job {
    uuid id PK "= report.generate job_id"
    uuid student_id FK
    varchar period_type "DAILY|WEEKLY (P24, 일일은 period_from = period_to)"
    date period_from
    date period_to
    varchar trigger "SCHEDULE|REGENERATE|ADMIN_RETRY"
    uuid requested_by FK "NULL 허용"
    varchar status "QUEUED|RUNNING|COMPLETED|FAILED"
    uuid report_id "NULL 허용 · report 논리 참조"
    varchar failure_reason "NULL 허용"
    int retry_count
    varchar trace_id "NULL 허용"
    timestamptz created_at
    timestamptz started_at "NULL 허용"
    timestamptz completed_at "NULL 허용"
  }
  report_job_retry {
    uuid original_job_id PK,FK "원래 FAILED 작업, 원작업당 재처리 1개"
    uuid retry_job_id FK,UK "새 ADMIN_RETRY 작업"
    uuid requested_by FK
    uuid idempotency_key "수행자와 복합 UNIQUE"
    timestamptz accepted_at
  }
  conversation_job_retry {
    uuid id PK
    uuid message_id FK "삭제 시 CASCADE"
    int generation
    uuid requested_by FK
    uuid idempotency_key
    varchar status "QUEUED|RUNNING|COMPLETED|FAILED"
    timestamptz accepted_at
    timestamptz started_at "NULL 허용"
    timestamptz finished_at "NULL 허용"
  }
  job_execution {
    uuid id PK
    varchar job_type "CONVERSATION|REPORT|NOTIFICATION"
    uuid job_id "message·report_job·notification id"
    int attempt_no
    varchar status "RUNNING|COMPLETED|FAILED"
    varchar error_code "NULL 허용"
    text error_detail "NULL 허용 · 원문·민감 정보 미포함"
    uuid triggered_by FK "NULL 허용 · 관리자 재처리"
    timestamptz started_at
    timestamptz finished_at "NULL 허용"
  }
  report_view {
    uuid id PK
    uuid report_id "report 논리 참조"
    uuid user_id FK
    timestamptz viewed_at
  }
  shedlock {
    varchar(64) name PK
    timestamptz lock_until
    timestamptz locked_at
    varchar(255) locked_by
  }
```

- `conversation_message` UK `(conversation_id, seq)`. 실패 메시지는 `FAILED`로 남기고 재시도 시 같은 행 상태 전이 (FN-AGT-10)
- `message_evidence`는 ID만 저장하고 원문은 learning에서 조회한다. 대화 본문에 포함된 인용·집계와 파일의 삭제 범위는 별도 P09 확인 대상이며, 근거 ID만으로 파생 내용의 삭제까지 보장하지 않는다 (FN-ACC-13)
- 관리자 작업 목록(`/admin/jobs`)은 `conversation_message`·`report_job`·`notification`의 상태 컬럼을 조회 (FN-ADM-03)
- `report_job` 상태 전이: `report.started` 수신 시 `QUEUED→RUNNING`, `report.completed|failed` 수신 시 종료 상태 + `report_id` 저장 (아키텍처 1.6 조건부 전이)
- `report_job` 부분 UK `uq_report_job_scheduled_period (student_id, period_type, period_from) WHERE trigger = 'SCHEDULE'` → 정기 생성 중복 방지. 월요일 일일·주간 작업은 `period_from`이 같아 `period_type`을 키에 넣는다. 재생성·재처리는 새 행이며 원작업의 `period_type`·기간을 그대로 쓴다 (FN-RPT-01, 12, 14, P24)
  - `period_type`(#390 V29·V30): NOT NULL·`ck_report_job_period_type`·`ck_report_job_daily_period`(일일은 `period_from = period_to`), 정기 UK와 목록 인덱스는 `(student_id, period_type, period_from)`
- `job_execution`: 작업 실행 1회당 1행, UK `(job_type, job_id, attempt_no)`. 관리자 실패 원인·처리 이력 조회 근거 (FN-ADM-07)
- `report_view`: 학부모 리포트 상세 조회 시 기록, 주간 리포트 열람률 지표 근거 (기획서 3.9)
- `clarification`이 있는 메시지는 범위 확인 후 종료된 질문, 사용자 선택은 다음 메시지의 `scope_*`에 저장 (FN-AGT-03)
- `shedlock`은 name varchar(64) PK, lock_until·locked_at timestamptz, locked_by varchar(255), 모두 NOT NULL (주간·일일 리포트·정기 청구 스케줄. 리포트 잠금 이름은 `core-weekly-reports`·`core-daily-reports`로 따로 둔다).
- `conversation.report_id`·`report_revision`(V33, #392): 함께 NULL(일반 대화) 또는 함께 값(일일 리포트 고정 대화, P25). `ck_conversation_report_pair`·`ck_conversation_report_revision`(1 이상)·`ck_conversation_report_day`(고정이면 `period_from = period_to` = 대상일). 고정 대화는 범위를 바꾸지 않는다
- `conversation_message.scope_student_id`는 같은 core DB의 `student.id` FK. 미확정 범위·처리 중 출력은 NULL로 두며 임시 결과를 채우지 않는다.

### 3.2.1 분석 대화 저장 규칙 (#41)

기존 conversation/message/evidence 스키마를 사용하며 마이그레이션을 추가하지 않는다. retry_count를 실행 세대 fencing 값으로 사용하고 실패/취소는 UPDATE만 수행한다. clarification은 COMPLETED(답변 NULL), delta는 미저장이다. 한도는 `payment_premium_usage`의 `CONVERSATION`·`RESERVED/USED` 행 KST 일자 집계다(#225, 마이그레이션 없음, 기존 `ix_payment_usage_refund` 인덱스 사용). [계약](../report/core-gateway.md#5-분석-대화-계약-41167).

답변 평가(V62, #1161, 에픽 #1160): 완료 저장 때 `source`가 `LLM`·`LLM_RETRY`인 답변만 `app.analysis.rating-sample-rate`(기본 0.2) 확률로 `feedback_requested = true`로 정한다. 규칙 응답(`TEMPLATE`)·범위 확인·실패는 항상 false이고, 실패 뒤 재시도는 완료 때 다시 정한다. 같은 저장에서 ai `result.versions`의 프롬프트·모델 버전을 `prompt_version`·`model_version`에 남긴다(버전별 만족도 비교용, 없으면 NULL). `rating`(`GOOD`·`BAD`)·`rated_at`은 평가 저장 API가 채우고 다시 보내면 덮어쓴다(이력 없음). `ck_conversation_message_rating`이 값을, `ck_conversation_message_rating_requested`가 "평가는 요청한 메시지에만, 시각과 함께"를 지킨다. `feedback_requested`의 기본값 false는 묻지 않는 쪽으로 닫힌 값이라 기본값 금지 규칙의 예외다(V62 이전 메시지·평가 칸을 모르는 삽입 경로는 평가 질문 없음). 학부모·학생 ID와 원문은 평가 칸에 따로 두지 않는다.

### 3.2.2 REPORT 재처리 관계 (#47)

core report_job_retry의 original_job_id는 report_job(id) PK/FK, retry_job_id는 report_job(id) UNIQUE/FK다. requested_by는 user_account(id) FK이며 `(requested_by,idempotency_key)` UNIQUE를 둔다. original_job_id와 retry_job_id는 달라야 한다. 두 작업은 삭제하지 않고 원래 FAILED 상태와 기존 판을 보존한다. 재실패 작업을 다시 처리할 때는 이전 새 작업이 다음 관계의 original_job_id가 된다. 새 작업·관계·접수 감사·Outbox는 원자 저장한다.

### 3.2.3 관리자 대화 재처리 요청 (#47, V19)

conversation_job_retry는 UK(message_id,generation), UK(requested_by,idempotency_key), generation>0, 상태와 시각의 일치 및 시각 순서 CHECK를 둔다. 순서 CHECK가 앱·DB 시계 차이로 깨지지 않도록 accepted_at·started_at·finished_at은 모두 DB `CURRENT_TIMESTAMP`로 기록한다. `ix_conversation_job_retry_pending`은 (status,accepted_at) 조회 인덱스다. message_id는 conversation_message FK ON DELETE CASCADE, requested_by는 user_account FK다. 기존 V17·V18은 수정하지 않는다. 질문·답변 원문을 저장하지 않는다.

학생 삭제 시 진행 요청의 실패 이력·감사를 같은 삭제 트랜잭션에 기록하고 요청 행을 CASCADE로 정리한다. 삭제 후 작업 조회와 새 접수는 404다. 기존 공통 멱등 캐시에 남은 과거 202는 재전달될 수 있으나 재실행하지 않는다. 요청 행 삭제 이후 영구 재접수 응답 복원은 보장하지 않는다. 요청 감사는 접수 시, job_execution은 실제 실행 선점 시 기록한다. 사용량은 요청 ID를 `payment_premium_usage.source_id`로 써서 `UNIQUE(kind,source_id)`로 중복 차감을 막고 실행 선점 트랜잭션과 함께 커밋·롤백된다(#225).

### 3.3 알림·신고·문의·공지 (FN-SUP)

```mermaid
erDiagram
  user_account ||--o{ notification : receives
  student |o--o{ notification : "자녀별 사건"
  user_account ||--o{ notification_setting : sets
  user_account ||--o{ error_report : reports
  error_report ||--o{ correction : "정정"
  user_account ||--o{ inquiry : asks
  user_account ||--o{ notice : "등록(관리자)"

  notification {
    uuid id PK
    uuid user_id FK
    uuid child_id FK "NULL 허용"
    varchar type "REPORT_COMPLETED|REPORT_FAILED|ERROR_REPORT_RESOLVED|INQUIRY_ANSWERED|PAYMENT_CHANGED|SUBSCRIPTION_CHANGED|DAILY_REPORT_COMPLETED|DAILY_REPORT_FAILED|GRADE_PROMOTED|MEMORY_BOOK_READ_REMINDER"
    uuid source_event_id "사건 ID"
    varchar title "원문·결제 민감 정보 미포함"
    varchar link "상세 화면 경로"
    varchar status "QUEUED|RUNNING|COMPLETED|FAILED"
    int retry_count
    varchar failure_reason "NULL 허용"
    timestamptz read_at "NULL 허용"
    timestamptz created_at
  }
  notification_setting {
    uuid user_id PK,FK
    varchar type PK
    varchar channel PK "CHECK[IN_APP] (P10)"
    boolean enabled
    timestamptz updated_at
  }
  error_report {
    uuid id PK
    uuid reporter_user_id FK
    varchar requester_role "NULL 허용 · STUDENT|PARENT, legacy 미추정"
    uuid requester_student_id FK "NULL 허용 · 학생 요청 주체"
    uuid attempt_id "NULL 허용 · 검증한 learning 시도"
    uuid submission_key "NULL 허용 · 접수 중복 방지"
    uuid student_id FK "NULL 허용"
    varchar target_type "FOLLOWUP|JUDGMENT|ANALYSIS|REPORT|COMMUNITY_POST"
    uuid target_id "learning·core·report 논리 참조"
    varchar category "WRONG_JUDGMENT|ODD_QUESTION|MISMATCH|INAPPROPRIATE|OTHER (P10)"
    text comment "NULL 허용"
    varchar status "RECEIVED|IN_REVIEW|RESOLVED"
    text review_result "NULL 허용"
    text resolution_reason "NULL 허용"
    uuid reviewed_by FK "NULL 허용"
    timestamptz created_at
    timestamptz resolved_at "NULL 허용"
  }
  correction {
    uuid id PK
    uuid error_report_id FK
    uuid request_key UK "NULL 허용 · 기존 이력 보존"
    varchar corrected "NULL 허용 · CORRECT|PARTIAL|RETHINK|HELD"
    varchar previous_result "NULL 허용"
    varchar processing_status "NULL 허용 · PENDING|FAILED|COMPLETED"
    jsonb provider_result "NULL 허용 · 공급자 처리 결과"
    timestamptz completed_at "NULL 허용"
    varchar target_type
    uuid target_id
    text reason
    jsonb impact "NULL 허용 · 대화·집계·리포트 반영 여부·영향 대상 ID (#244)"
    uuid corrected_by FK
    timestamptz created_at
  }
  inquiry {
    uuid id PK
    uuid user_id FK
    varchar requester_role "NULL 허용 · STUDENT|PARENT, legacy 미추정"
    uuid student_id FK "NULL 허용 · 대상 학생"
    uuid requester_student_id FK "NULL 허용 · 학생 요청 주체"
    uuid attempt_id "NULL 허용 · 검증한 learning 시도"
    varchar category "ACCOUNT|USAGE|PAYMENT"
    varchar title
    text body
    varchar status "RECEIVED|IN_REVIEW|RESOLVED"
    text answer "NULL 허용"
    uuid answered_by FK "NULL 허용"
    timestamptz answered_at "NULL 허용"
    timestamptz created_at
  }
  notice {
    uuid id PK
    varchar kind "NOTICE|MAINTENANCE"
    varchar title
    text body
    jsonb target_roles
    timestamptz visible_from
    timestamptz visible_to "NULL 허용"
    uuid created_by FK
    timestamptz created_at
    timestamptz ended_at "NULL 허용"
  }
```

- #44: V12는 notification·notification_setting의 type CHECK에 REPORT_FAILED를 추가한다. #390: V30이 일일 리포트 완료·실패(`DAILY_REPORT_COMPLETED`·`DAILY_REPORT_FAILED`)를 추가해 주간과 독립 수신 설정을 둔다(P24). #432: V41이 학년 자동 진급 안내 `GRADE_PROMOTED`를 추가한다(P26). #1025: V59가 토요일 저녁 추억 그림책 같이 읽기 알림 `MEMORY_BOOK_READ_REMINDER`를 추가한다(notification·notification_setting 두 CHECK, V41과 같은 방식). V9는 #45, V13은 #58의 student_device_auth. 기존 마이그레이션은 수정하지 않는다. 알림 status는 Redis 발행 상태이며 읽음은 read_at으로 별도 관리한다.
- `notification` UK `(user_id, type, source_event_id)` → 같은 사건 재처리 시 중복 생성 방지 (FN-SUP-08)
- 판정 정정 원본은 learning `judgment_correction`, core `correction`은 신고 단위 정정 사유·영향 범위 기록 (FN-SUP-03)
- `correction` UK `uq_correction_request (request_key)`, 부분 UK `uq_correction_report_request (error_report_id) WHERE request_key IS NOT NULL` → 정정 요청 키 중복과 신고당 요청 키 정정 2건 이상 방지. `request_key`가 NULL인 V16 이전 이력은 신고당 여러 건이어도 보존 (V16)
- 도움말(`/help`)은 정적 콘텐츠로 테이블 없음

### 3.4 결제·구독 (FN-PAY) — 토스페이먼츠 테스트

#48: 무료 상품 버전은 PAYMENT_FREE_PRODUCT_ID로 지정한다(2026-10-28 사용자 확정). 상품·주문·구독 조건은 snapshot으로 보존한다. V15의 payment_charge_attempt는 논리 주문당 확정 실패 재청구 이력을 분리하며 `(order_id,attempt_no)`·pg_order_no·멱등키 UK를 갖는다. 기존 정기 주문 기간 UK는 유지한다. subscription.billing_anchor_day는 최초 일자를 보존한다. payment_premium_usage는 환불과 경합하는 사용 예약·완료 증빙을 소유한다. 상세 경계는 [보고서](../report/core-gateway.md#24-결제구독과-상품-권한-48184419)를 따른다.

#387(V34, P13·P14 개정): `mission_daily_usage`는 무료 자녀의 신규 시도(learning `201`)만 시도 ID PK로 기록하고 `(student_id, usage_date)` 건수를 `product.limits.dailyMissions`와 비교한다(#210 PostgreSQL 결정, core는 learning 시도를 직접 볼 수 없음). `mission_id`는 한도 도달 뒤 같은 미션의 진행 중 시도 이어하기(`200`)를 막지 않도록 마지막 기록 시도를 찾는 데 쓴다(3.6 설계에 더한 컬럼). 학생 삭제 확정 때 같은 트랜잭션에서 지운다. `EXTRA` 허용은 상품 `features.extraMissions`로 정하며(값이 없으면 무료 거부·구독 중 허용 #506), 무료 상품에서 `false`일 때 프리미엄 `EXTRA` 신규 시도를 `payment_premium_usage.kind = EXTRA_MISSION`(`source_id` = 시도 ID, `USED`)으로 남겨 환불 판정의 프리미엄 사용에 넣는다. 집계 대상은 2026-11-08 결정 때 무료 `THEME_DAY`·`EXTRA` 합산 하루 1개였고, 2026-11-10 개정(#483, core #485 V43)부터는 무료 테마 문제(`THEME_DAY`·`THEME_REVIEW`)를 세지 않으며 V43이 무료 상품 `extraMissions`를 `false`로 바꿔 무료 `EXTRA`도 403이다. 그래서 이 테이블은 무료 상품에서 `EXTRA`를 다시 켤 때(`true`)의 무료 `EXTRA` 하루 한도로만 쓰이고 평소에는 새 행이 없다(테이블·`limits.dailyMissions`는 되돌릴 수 있게 유지). V34 파일 주석의 "THEME_DAY 신규 시도만"은 실제 집계와 다르며 적용된 마이그레이션이라 고치지 않는다. 상세는 [core 보고서](../report/core-gateway.md#13-주간-테마-프록시무료-하루-1개추가-문제-프리미엄-387).

#566(V46, P27): `memory_daily_usage`는 추억 검색(`SEARCH`)·설명(`EXPLANATION`) 요청 1건당 1행을 기록하고 `(student_id, kind, usage_date)` 건수를 `product.limits`의 `dailyMemorySearches`·`dailyMemoryExplanations`(2026-11-12 확정 20·10, 무료·프리미엄 같음)와 비교한다. 학생·종류별 트랜잭션 advisory lock 안에서 기록한 뒤 건수가 한도를 넘으면 롤백하고 429를 돌려 learning을 부르지 않는다. learning 5xx·시간 초과·연결 실패·서킷 차단이면 그 행을 지워 장애가 한도를 깎지 않게 한다. V46이 기존 상품 행에 두 키를 넣고, 키가 없는 기존 구독 스냅숏은 무료 상품 값을 쓴다. 학생 삭제 확정 때 같은 트랜잭션에서 지운다. 상세는 [core 보고서](../report/core-gateway.md#27-추억-검색설명-프록시하루-한도-566-2026-11-12).

```mermaid
erDiagram
  product ||--o{ payment_order : ordered
  product ||--o{ subscription : plan
  user_account ||--o{ payment_order : buyer
  student ||--o{ payment_order : "대상 자녀"
  user_account ||--o{ subscription : owner
  student ||--o{ subscription : "대상 자녀"
  subscription |o--o{ payment_order : "청구 대상"
  payment_order ||--o| payment : "승인"
  payment ||--o{ refund_request : refunds
  student ||--o{ mission_daily_usage : "무료 추가 문제 하루 한도"
  student ||--o{ memory_daily_usage : "추억 검색·설명 하루 한도"

  payment_charge_attempt {
    uuid id PK
    uuid order_id FK
    int attempt_no
    varchar pg_order_no UK
    uuid idempotency_key UK
    varchar status "CONFIRMING|APPROVED|FAILED|CANCELED"
    varchar payment_key "NULL 허용"
    varchar failure_code "NULL 허용"
    timestamptz started_at
    timestamptz updated_at
  }
  payment_premium_usage {
    uuid id PK
    uuid student_id FK
    uuid subscription_id FK
    varchar kind "FEEDBACK|CONVERSATION|REPORT_VIEW|EXTRA_MISSION|MEMORY_BOOK"
    uuid source_id
    varchar status "RESERVED|USED|FAILED"
    timestamptz created_at
    timestamptz updated_at
  }
  mission_daily_usage {
    uuid attempt_id PK "learning 시도 논리 참조"
    uuid student_id FK
    uuid mission_id "learning 미션 논리 참조, 한도 뒤 이어하기 확인"
    date usage_date "KST"
    timestamptz created_at
  }
  memory_daily_usage {
    uuid id PK
    uuid student_id FK
    varchar(20) kind "SEARCH|EXPLANATION"
    date usage_date "KST"
    timestamptz created_at
  }
  product {
    uuid id PK
    varchar code UK "상품 행별 고유 코드, 초기 FREE, PREMIUM 등 (P13); 고정 enum 아님"
    varchar name
    int price "원, FREE = 0, PREMIUM = 14900 (P13)"
    varchar billing_cycle "MONTHLY|YEARLY"
    int child_limit
    jsonb features
    jsonb limits "dailyMissions(무료 EXTRA 재활성 때 하루 한도), dailyFeedback, dailyConversations, reportNarrative (P13), dailyMemorySearches, dailyMemoryExplanations (P27)"
    boolean active
    timestamptz created_at
  }
  payment_order {
    uuid id PK
    varchar order_no UK "논리 주문 ID, PG 주문은 charge attempt에 보존"
    uuid parent_user_id FK
    uuid student_id FK
    uuid product_id FK
    uuid subscription_id FK "NULL 허용 · 최초 결제는 구독 생성 후 연결"
    varchar kind "INITIAL|RENEWAL"
    date billing_period_start "NULL 허용 · 갱신 청구 대상 기간"
    int amount
    jsonb product_snapshot "NULL 허용 · 과거 거래는 승인된 backfill 필요"
    varchar trace_id "NULL 허용"
    timestamptz created_at
  }
  payment {
    uuid id PK
    uuid order_id FK,UK
    varchar payment_key UK "NULL 허용 · PG paymentKey"
    int amount "승인 금액"
    varchar status "APPROVED|CONFIRMING|FAILED|CANCELED|REFUND_REVIEW|REFUNDED"
    varchar method "NULL 허용 · 결제수단 종류만"
    varchar entitlement_status "NULL 허용 · APPLIED|RECOVERY_REQUIRED"
    varchar failure_code "NULL 허용"
    timestamptz approved_at "NULL 허용"
    timestamptz canceled_at "NULL 허용"
    timestamptz updated_at
  }
  subscription {
    uuid id PK
    uuid parent_user_id FK
    uuid student_id FK
    uuid product_id FK
    varchar status "ACTIVE|RENEWAL_FAILED|CANCELED"
    date period_start
    date period_end
    jsonb product_snapshot "NULL 허용 · 과거 구독은 승인된 backfill 필요"
    int billing_anchor_day "NULL 허용 · 최초 결제일 일자"
    bigint revision "빌링 발급 중 해지/변경을 감지하는 단조 증가 버전"
    date last_billing_attempt_date "NULL 허용"
    date next_billing_date "NULL 허용"
    boolean auto_renew
    varchar customer_key "NULL 허용 · PG customerKey"
    varchar billing_key_enc "NULL 허용 · 암호화 저장"
    int renewal_retry_count "NULL 허용 · 최대 3 (P13)"
    date grace_until "NULL 허용 · 갱신 실패일 + 3일 (P13)"
    timestamptz auto_renew_canceled_at "NULL 허용 · 자동 갱신 해지 요청"
    timestamptz canceled_at "NULL 허용 · 해지 효력 (period_end 경과·환불 완료 시점, P14)"
    timestamptz created_at
    timestamptz updated_at
  }
  refund_request {
    uuid id PK
    uuid payment_id FK
    uuid requested_by FK
    int amount
    text reason
    varchar status "REQUESTED|APPROVED|REJECTED|COMPLETED|FAILED"
    uuid decided_by FK "NULL 허용"
    uuid cancel_key UK "NULL 허용"
    timestamptz usage_verified_at "NULL 허용"
    text reject_reason "NULL 허용"
    varchar pg_status "NULL 허용"
    timestamptz decided_at "NULL 허용"
    timestamptz created_at
  }
  pg_webhook_event {
    uuid id PK
    varchar transmission_id UK "PG 통지 ID"
    varchar event_type
    varchar order_no "NULL 허용"
    varchar result "APPLIED|IGNORED|FAILED"
    timestamptz received_at
    timestamptz processed_at "NULL 허용"
  }
```

- `subscription` 부분 UK `(student_id) WHERE status IN ('ACTIVE','RENEWAL_FAILED')` → 같은 자녀 중복 구독 409 (FN-PAY-02)
- 유효 구독이 없는 자녀는 무료 플랜, 한도는 `PAYMENT_FREE_PRODUCT_ID`로 지정한 활성 0원 product의 limits (P13, #48 확정)
- 가격·한도 변경은 기존 `product` 행 수정 대신 새 행 추가 후 기존 행 `active = false`. 기존 구독은 `product_id`·`payment_order.amount`로 결제 당시 조건 유지 (P13)
- 승인 처리 순서: `payment_order.amount`·대상 자녀 대조 → PG 승인 → `payment` 저장 → 구독 생성·반영 → `payment_order.subscription_id` 연결. 반영 실패 시 `entitlement_status = RECOVERY_REQUIRED` (FN-PAY-03, 05)
- `payment_order` 부분 UK `(subscription_id, billing_period_start) WHERE kind = 'RENEWAL'` → 정기 청구 중복 실행 시 이중 청구 방지 (FN-PAY-06, NFR-REL-01)
- 자동 갱신 해지는 `auto_renew = false` + `auto_renew_canceled_at` 기록, 남은 기간 이후 `status = CANCELED` + `canceled_at`. `period_end` 전 해지 철회 시 `auto_renew = true`, `auto_renew_canceled_at = NULL` (FN-PAY-09, P14)
- 환불 완료(`payment.status = REFUNDED`) 시 구독 즉시 `CANCELED` + `canceled_at` (P14)
- 갱신 실패 시 `RENEWAL_FAILED` + `grace_until = 실패일 + 3일`, 매일 1회 재청구마다 `renewal_retry_count + 1`, 3회 실패 시 `CANCELED` (FN-PAY-08, P13)
- 재청구: 월별 `payment_order`는 재사용하고 확정 실패 후의 일별 재청구마다 `payment_charge_attempt`에 새 PG 주문과 멱등키를 보존. 불명확한 거래는 재청구하지 않고 조회 복구 (#48)
- `payment_charge_attempt` 부분 UK `uq_charge_live_order (order_id) WHERE status IN ('CONFIRMING','APPROVED')` → 논리 주문당 진행 중·승인 시도 1건 (V15, #48)
- `refund_request` 부분 UK `uq_refund_unresolved_payment (payment_id) WHERE status IN ('REQUESTED','APPROVED','FAILED')` → 결제당 미해결 환불 요청 1건 (V15, #48)
- `product.code`는 상품 행별 UK이며 요금제 추가·가격/한도별 새 행을 위한 확장 가능 코드. 새 상품 행은 새 고유 코드, 무료 상품 교체는 `PAYMENT_FREE_PRODUCT_ID`를 명시적으로 변경 (P13, #48)
- 웹훅은 `transmission_id`로 1회만 반영, 본문 대신 PG 조회 결과로 상태 갱신 (FN-PAY-04)
- 환불 중복·초과 방지: 승인된 `refund_request.amount` 합계 ≤ `payment.amount` 검사 (FN-ADM-16)
- 카드번호 등 결제수단 원본 미저장, 빌링키는 암호화 (NFR-SEC-06)

### 3.5 운영·공통

```mermaid
erDiagram
  user_account ||--o{ audit_log : acts
  user_account |o--o{ model_version : approves

  model_loading_report {
    uuid instance_id PK "프로세스 기동 UUID"
    varchar(253) pod_id "Pod명"
    bigint sequence "양수 · 프로세스별 보고 순번"
    timestamptz reported_at "보고 생성 시각"
    timestamptz received_at "core 수신 시각"
    jsonb models "모델별 로딩 전체 상태 배열"
  }
  model_version {
    uuid id PK
    varchar kind "RUBRIC|MODEL|PROMPT|GENERATION"
    varchar name "judge, m2-klue-narrative, m2-klue-essay, tox-kcelectra 등"
    varchar version
    uuid ref_id "NULL 허용 · RUBRIC이면 learning rubric_version"
    varchar artifact_uri "NULL 허용 · S3 가중치 경로"
    jsonb eval_result "NULL 허용 · 승인 근거 평가"
    varchar status "REGISTERED|ACTIVE|INACTIVE"
    uuid approved_by FK "NULL 허용"
    timestamptz activated_at "NULL 허용"
    timestamptz created_at
  }
  audit_log {
    uuid id PK
    uuid actor_user_id FK
    varchar action "MISSION_PUBLISH, JOB_RETRY, MODEL_ACTIVATE 등"
    varchar target_type
    uuid target_id "NULL 허용"
    varchar result "SUCCESS|FAILURE"
    jsonb detail "NULL 허용 · 주요 변경 내용, 재분석 여부"
    timestamptz created_at
  }
  llm_usage {
    uuid id PK
    uuid event_id UK "llm.usage.recorded id"
    varchar service "ai|scoring"
    varchar call_type "JUDGMENT|FOLLOWUP|ANALYSIS|REPORT_NARRATIVE|MISSION_DRAFT|THEME_DRAFT|THEME_IMAGE|REPORT_EXPLANATION|KNOWLEDGE_EMBEDDING|THEME_VIDEO|MEMORY_EMBEDDING|MEMORY_EXPLANATION|MEMORY_QUERY|WORD_HELP|M2|M1"
    varchar model
    varchar prompt_version "NULL 허용"
    int input_tokens "NULL 허용"
    int output_tokens "NULL 허용"
    int latency_ms
    numeric cost_usd "NULL 허용 · 소비 시점 단가 기준"
    boolean billed_externally "서비스 밖 별도 청구 (#764) · 기존 행 false"
    boolean success
    varchar error_code "NULL 허용"
    timestamptz occurred_at
  }
  outbox_event {
    uuid id PK "CloudEvents id"
    varchar event_type
    varchar routing_key
    varchar subject "학생 ID 등"
    jsonb payload
    timestamptz created_at
    timestamptz published_at "NULL 허용"
    int failure_count "0 이상"
    timestamptz next_attempt_at "NULL 허용"
    varchar last_error_code "NULL 허용, CHECK[BROKER_UNAVAILABLE|PUBLISH_TIMEOUT|PUBLISH_FAILED], 원문 없는 안전 오류 코드 (#243)"
    timestamptz last_failed_at "NULL 허용"
    timestamptz quarantined_at "NULL 허용"
    int manual_retry_count "0 이상"
    timestamptz last_requeued_at "NULL 허용"
  }
  processed_event {
    uuid event_id PK
    varchar event_type
    timestamptz processed_at
  }
  event_log {
    uuid event_id PK "CloudEvents id"
    varchar event_type
    varchar source
    varchar subject "NULL 허용 · 학생 ID 등"
    timestamptz event_time "봉투 time"
    timestamptz received_at "감사 큐 수신 시각"
  }
  idempotency_record {
    uuid idempotency_key PK
    uuid user_id PK,FK
    varchar endpoint
    varchar request_hash
    int response_status "NULL 허용"
    jsonb response_body "NULL 허용"
    timestamptz created_at
    timestamptz expires_at "NULL 허용 · created_at + 24시간 (P12)"
  }
```

- `model_loading_report`: 운영 관측 전용으로 승인 모델과 FK를 만들지 않는다. 과거 버전·실패·빈 snapshot도 보관한다. 120초 보고 만료, 24시간 보관, Pod 재시작 시 최신 프로세스 보고를 사용한다. PK instance_id, sequence > 0, models는 JSON 배열이며 나머지 컬럼은 모두 NOT NULL이다.
- `model_version` UK `(kind, name, version)`, 부분 UK `(kind, name) WHERE status = 'ACTIVE'`. 롤백은 이전 버전 재활성화 + `audit_log` 기록 (FN-ADM-18)
- 재학습 자동 등록 계정(#725, 구현 #728 V55 `00000000-0000-4000-8000-0000000f0725`): core 마이그레이션이 고정 UUID의 `user_account` 1행(role `ADMIN`, login_id `mlops-pipeline@system.invalid`, display_name `MLOps 파이프라인`)을 시드한다. `admin_credential`·`admin_permission`을 두지 않아 로그인·활성화를 할 수 없고, ops 내부 등록(api-spec 4.5)의 `audit_log.actor_user_id`로만 쓴다. ID는 설정값 `app.model-registry.pipeline-actor-id`
- #43 `eval_result`는 API 5.2의 불변 평가 근거·최초 승인과 현재 적용 범위·그룹 revision을 저장한다. DDL·기존 ACTIVE 부분 UK는 유지한다. 교체는 동일 그룹 transaction advisory lock 이후 상태·감사·Outbox를 원자적으로 저장한다.
- 기준표 원본은 learning `rubric_version`, core는 `kind = RUBRIC` 행의 `ref_id`로 연결해 승인·활성 상태만 관리
- `llm_usage`에 학생 ID·답변 원문 컬럼 없음 (NFR-PRF-02). 수집 데이터 보고서의 예정 필드 `llm_usage_log(call_type, model, input_tokens, output_tokens, ts)` 대응
- `cost_usd`는 core 설정의 모델별 토큰 단가(기획서 3.9)로 소비 시 계산, 단가 변경 후에도 과거 값 유지 (FN-ADM-19)
- #764(V53): `billed_externally`는 단가 대신 서비스 밖 청구서로 비용을 보는 모델(Veo GCP·리포트 Gemma SageMaker #747, `app.llm-billed-externally`) 호출을 소비 시점에 표시한다. 이 행은 `cost_usd`가 null이어도 미산정으로 세지 않는다. 기존 행은 false 그대로라 과거 미산정 기록은 바뀌지 않는다. 클러스터 안 모델(M2 등)은 단가 0으로 등록해 토큰이 없어도 `cost_usd` 0으로 저장한다. 아래 항목의 "미산정 호출로 셈"은 각 이슈 당시 기준이다
- #355: ai 미션 초안 호출(FN-ADM-20)의 `call_type` `MISSION_DRAFT`를 V28에서 CHECK에 더함. 호출 종류 목록은 CHECK·이 Mermaid 주석·`llm.usage.recorded` 스키마·core `CallType`·core OpenAPI `CallType`과 ai·scoring 발행 목록이 같음(Mermaid 주석 값은 CHECK와 자동 대조, 1장)
- #439: ai 주간 테마 생성(에픽 #436, ai #437)의 텍스트 호출 `THEME_DRAFT`·이미지 호출 `THEME_IMAGE`를 V40에서 CHECK에 더함(V28과 같은 방식, 허용 목록만 넓힘). 이미지 호출은 토큰이 없어 `cost_usd`가 null(미산정 호출로 셈)
- #480(에픽 #473): 리포트 설명(FN-RPT-09)의 ai 호출 종류 `REPORT_EXPLANATION`(설명 항목 1개당 클러스터 안 sLLM 1회, ai #477)을 V42에서 CHECK·이 Mermaid 주석·`llm.usage.recorded` 스키마·core `CallType`·OpenAPI `CallType`·ai/scoring 발행 목록에 함께 더함(V28·V40과 같은 방식, 허용 목록만 넓힘). 토큰은 기록하지만 sLLM 단가를 설정하지 않아 `cost_usd`는 null(미산정 호출로 셈, #439 이미지와 같음)
- #467(에픽 #463): 지식 임베딩 API(api-spec 4.2.4 C6)의 ai 호출 종류 `KNOWLEDGE_EMBEDDING`(임베딩 요청 1회당 1건, 본문 최대 64개를 한 번에 보냄)을 V44에서 CHECK·이 Mermaid 주석·`llm.usage.recorded` 스키마·core `CallType`·OpenAPI `CallType`·ai/scoring 발행 목록에 함께 더함(V42와 같은 방식, 허용 목록만 넓힘). 입력 토큰만 있고 출력 토큰은 0으로 기록한다. 단가(`app.llm-pricing`)는 다른 모델처럼 비어 있어 `cost_usd`는 null(미산정 호출로 셈)
- 에픽 #436(ai #437): 주간 테마 시작·종료 장면 영상 호출 `THEME_VIDEO`를 V45에서 CHECK·이 Mermaid 주석·`llm.usage.recorded` 스키마·core `CallType`·OpenAPI `CallType`·ai/scoring 발행 목록에 함께 더함(V44와 같은 방식, 허용 목록만 넓힘). 토큰이 없어 `cost_usd`가 null(미산정 호출로 셈)
- #566(에픽 #562): 추억 검색 임베딩 `MEMORY_EMBEDDING`(ai 임베딩 `purpose=MEMORY`)·추억 설명 `MEMORY_EXPLANATION`을 V46에서 CHECK·이 Mermaid 주석·`llm.usage.recorded` 스키마·core `CallType`·OpenAPI `CallType`·ai/scoring 발행 허용 목록에 함께 더함(V45와 같은 방식, 허용 목록만 넓힘). ai는 이 확장이 병합된 뒤에만 두 값을 발행한다(#565)
- #680(에픽 #562, 설계 #679 2026-11-16): 추억 검색 질의 변환(ai 4.2.7) `MEMORY_QUERY`를 V48(`V48__memory_query_call_type.sql`)에서 CHECK·이 Mermaid 주석·`llm.usage.recorded` 스키마·core `CallType`·OpenAPI `CallType`·ai/scoring 발행 허용 목록에 함께 더함(V46과 같은 방식, 허용 목록만 넓힘). ai 기본 모델 `gpt-6-luna` 단가(#651)로 `cost_usd`를 계산한다. ai는 이 확장이 병합된 뒤에만 발행한다(#681)
- #599: 낱말 물어보기(FN-LRN-21, api-spec 4.2.8)의 ai 호출 종류 `WORD_HELP`를 V56에서 CHECK·이 Mermaid 주석·`llm.usage.recorded` 스키마·core `CallType`·OpenAPI `CallType`·ai/scoring 발행 목록에 함께 더함(V46과 같은 방식, 허용 목록만 넓힘)
- `outbox_event`: 상태 변경과 같은 트랜잭션에 저장, 릴레이가 publisher confirm 후 `published_at` 기록 (아키텍처 1.6)
- #243 `outbox_event` 실패·격리: 릴레이는 subject별 선두만 발행. 발행 실패는 `failure_count`·`last_error_code`·`last_failed_at`을 기록하고 1·5·15분 뒤 재시도, 4번째 실패에 `quarantined_at` 기록(report #131과 같은 컬럼·기준). 격리 선두와 같은 subject 뒤 행은 운영 재처리까지 대기, 다른 subject는 계속 발행 ([보고서](../report/core-gateway.md#11-core-outbox-실패-격리-243))
- #208 `event_log`: 감사 큐 `core.event.audit`로 받은 모든 업무 메시지(ai·scoring 발행 포함)의 메타데이터. payload·원문은 저장하지 않음. 같은 id 재발행·재전달은 첫 행 유지. `outbox_event`·`processed_event`·`llm_usage`와 `event_id`로 조인해 발행·전달·소비를 추적 ([보고서](../report/core-gateway.md#9-rabbitmq-발행소비-기록-208))
- #208 보존: 발행 완료 `outbox_event`, `processed_event`, `event_log`는 90일 뒤 1시간 주기로 삭제(`app.messaging.event-retention-days`). 미발행 outbox 행은 삭제하지 않음. `llm_usage`·`job_execution`은 정리 대상이 아님
- `idempotency_record.user_id`는 core `user_account.id` FK. 요청 접수 후 응답 확정 전에는 response_status·response_body를 NULL로 둔다. expires_at은 created_at + 24시간이다 (P12).
- `idempotency_record`: 공개 API의 `Idempotency-Key` 대상(답변 제출·주문·승인·환불·재처리·신고) 공통. 같은 키·다른 본문은 `request_hash` 불일치로 422 (API 1.4)
- #38의 response_body는 원문 보존용 JSON 봉투 `{body: base64, headers: {이름: [값]}}`다. response_status가 NULL이면 미확정이며 봉투도 NULL이다. expires_at은 DB 시계 기준 24시간이며 만료 행은 같은 키 접수 시와 주기 청소에서 제거한다. 세션 advisory lock은 테이블을 추가하지 않으며 사용자·키 해시로 잠근다. endpoint에는 메서드와 실제 공개 경로를 저장한다.

### 3.5.1 포인트·꾸미기·생활공간 (P21·P22·P27, #389·#555)

[기능명세 1.4](functional-spec.md#14-확정-정책) P21·P22의 core `reward` 저장 구조(V35). 결제와 분리하고, 포인트는 참여로만 적립하며(판정 결과 무관) 순위·소멸·회수가 없다. API는 [API 명세 2.10·3.12](api-spec.md#210-포인트꾸미기-fn-ret-0506-p21p22).

```mermaid
erDiagram
  student ||--o{ reward_point_ledger : earns
  student ||--o| reward_point_balance : holds
  student ||--o{ student_look_unlock : unlocks
  reward_point_ledger |o--o| student_look_unlock : pays
  student ||--o{ student_look_equipment : wears
  look_item ||--o{ student_look_equipment : equipped
  user_account ||--o{ look_item : creates
  student ||--o{ room_frame_slot : hangs
  student ||--o{ student_room_decor : buys
  look_item ||--o{ student_room_decor : bought
  reward_point_ledger ||--o| student_room_decor : pays
  student ||--o{ room_decor_spot : places
  look_item ||--o{ room_decor_spot : placed

  reward_rule {
    varchar(32) event_type PK "MISSION_COMPLETED|REVIEW_VIEWED|COMMUNITY_POSTED|REACTION_GIVEN|THEME_COMPLETED|THEME_ON_TIME|THEME_FINISHED"
    int amount "1 이상, 사건 1회 적립값"
    int daily_cap "NULL 허용 · 한국 시간 하루 적립 횟수 상한(1 이상)"
    boolean active "false면 적립하지 않음"
    timestamptz updated_at
  }
  reward_point_ledger {
    uuid id PK
    uuid student_id FK
    varchar(32) event_type "MISSION_COMPLETED|REVIEW_VIEWED|COMMUNITY_POSTED|REACTION_GIVEN|THEME_COMPLETED|THEME_ON_TIME|THEME_FINISHED|UNLOCK"
    varchar(200) source_key "사건 키, (student_id, event_type, source_key) UK"
    int amount "적립 양수, UNLOCK 음수"
    timestamptz created_at
  }
  reward_point_balance {
    uuid student_id PK,FK
    int balance "0 이상, 원장과 같은 트랜잭션에서 갱신"
    timestamptz updated_at
  }
  look_item {
    uuid id PK
    varchar(40) code UK "대문자·숫자·밑줄 3~40자, 학생 itemKey"
    varchar(16) slot "HAT|OUTFIT|ACCESSORY|BACKGROUND|DESK|WALL|WARDROBE|FLOOR|DECOR"
    varchar(40) name
    int price_points "1 이상"
    varchar(200) asset_key "그림 키"
    varchar(16) status "ON_SALE|STOPPED"
    uuid created_by FK
    timestamptz created_at
    timestamptz updated_at
  }
  student_look_unlock {
    uuid student_id PK,FK
    varchar(64) item_key PK "THEME:코드, COMPANION:코드, look_item.code"
    uuid ledger_id FK,UK "NULL 허용 · 잠금 전 저장 값 이관분은 NULL"
    timestamptz unlocked_at
  }
  student_look_equipment {
    uuid student_id PK,FK
    varchar(16) slot PK "HAT|OUTFIT|ACCESSORY|BACKGROUND|DESK|WALL|WARDROBE|FLOOR"
    uuid look_item_id FK
    timestamptz updated_at
  }
  room_frame_slot {
    uuid student_id PK,FK
    smallint slot_no PK "추억의 벽 슬롯 1~6"
    uuid theme_id "learning theme_frame 논리 참조(서비스 간 FK 없음), (student_id, theme_id, theme_week_start) 유일"
    date theme_week_start "회차 주, KST 월요일"
    timestamptz saved_at "처음 건 시각, 계속 걸려 있으면 슬롯을 옮겨도 유지"
  }
  student_room_decor {
    uuid id PK
    uuid student_id FK
    uuid look_item_id FK "방 소품(DECOR) 아이템, 슬롯은 서비스 검사"
    uuid ledger_id FK,UK "그 구매의 UNLOCK 원장 행"
    timestamptz purchased_at
  }
  room_decor_spot {
    uuid student_id PK,FK
    varchar surface PK "FLOOR, WALL_BACK, WALL_LEFT"
    smallint cell_col PK "기준 칸 열, 0부터 면별 최대 16/15/10"
    smallint cell_row PK "기준 칸 행, 0부터 면별 최대 12/5/5"
    uuid look_item_id FK "가진 방 소품, 보유 개수만큼 여러 자리(서비스 검사)"
    timestamptz saved_at
    varchar color "NULL 허용 · 기본 색, 소문자·숫자·하이픈 1~20자 (#758 V52)"
  }
```

- 주간 테마 적립 사건(#483, core #485 V43 `V43__theme_free_limit_and_daily_points.sql`): 당일 풀이(`THEME_ON_TIME`, 5)·주간 완주(`THEME_FINISHED`, 10). `reward_rule`·`reward_point_ledger`의 `event_type` CHECK를 V43으로 넓히고(V35는 고치지 않음) `reward_rule` 2행을 추가했다. `THEME_COMPLETED`(30)는 개근(월~금 각 당일 학습 완료)으로 그대로 쓴다. 사건 키는 당일 풀이 `weekStart:day`(예 `2026-11-09:MON`, 요일당 1회), 주간 완주 `weekStart`. 위 Mermaid의 CHECK 목록은 V43 기준이다. 적립 근거는 learning 주간 테마 조회 응답의 `days[].completedOnDay`·`completed`(개근)·`finished`(learning #484)
- `reward_rule` 시드(V35)는 P21 초기값: 학습 완료 10·되돌아보기 10·공유 5·반응 1(하루 5회)·완주 30(`THEME_COMPLETED`, 2026-11-10 개정으로 개근: 월~금 각 당일 학습 완료). V43이 당일 풀이 5·주간 완주 10(토요일까지 5문제 학습 완료)을 더했다. 값·상한·사용 여부는 데이터로 바꾸며 이미 쌓인 원장은 바꾸지 않는다. `daily_cap`은 적립 횟수(포인트 합이 아님)
- `reward_point_ledger` UK `(student_id, event_type, source_key)`로 사건당 1회. 사건 키: 학습 완료 `missionId`(미션당 최초 1회), 되돌아보기·개근·주간 완주 `weekStart`(ISO date, 주 1회), 당일 풀이 `weekStart:day`(요일당 1회), 공유 `postId`, 반응 `postId:reaction`, 해금 `itemKey`, 방 소품 사기 `itemKey:Idempotency-Key`(#704, 구매마다 다른 키라 같은 아이템도 여러 번). CHECK로 `UNLOCK`만 음수, 그 외 양수(0 없음). 인덱스 `(student_id, created_at)`는 내역과 하루 상한 집계용
- 적립·해금은 학생 행 `FOR SHARE`(삭제 확정과 직렬화) → `reward_point_balance` 행 `FOR UPDATE` 순서로 잠가 학생별로 직렬화한다. 같은 사건 동시 적립, 다른 키로 같은 항목 동시 해금도 한 번만 반영. 잔액 CHECK `>= 0`
- `look_item`: 관리자(CONTENT) 등록 아이템. 삭제 없이 `STOPPED`로 판매 중단, 이미 해금한 학생은 계속 착용. `code`는 바꾸지 않으며 `:`가 없어 테마·캐릭터 키와 겹치지 않는다. 변경은 같은 트랜잭션에서 `audit_log`(`target_type = LOOK_ITEM`)
- `student_look_unlock`: 테마·캐릭터 해금값(테마 100·캐릭터 150)은 코드 상수라 테이블이 없다. `THEME:lake`·`COMPANION:mungchi`는 행 없이 항상 해금. V35가 잠금 전 저장된 `student.look_theme`·`look_companion`(무료 제외)을 `ledger_id` NULL 행으로 옮겼다(포인트 차감 없음). 포인트 해금 행은 그 `UNLOCK` 원장 행을 `ledger_id`로 가리킨다(UK)
- `student_look_equipment`: 학생·슬롯당 아이템 하나. 해금 여부와 아이템 슬롯 일치는 서비스 검증. 판매 중단 아이템도 해금했으면 착용 가능
- 학생 삭제 확정(P09): `student.look_*` NULL과 같은 트랜잭션에서 착용 → 해금 → 원장 → 잔액 순서로 삭제(FK 순서). #555부터 같은 트랜잭션에서 `room_frame_slot`도 삭제
- #555(V47 `V47__room_furniture_skins_and_frame_slots.sql`, P22 개정·P27): `look_item.slot`·`student_look_equipment.slot` CHECK에 생활공간 가구 슬롯 `DESK`(책상)·`WALL`(추억의 벽)·`WARDROBE`(옷장)를 더했다(V35는 고치지 않음). 가구 1개 = 착용 슬롯 1개라 PK `(student_id, slot)`로 가구당 스킨 1개. 가구별 기본 스킨은 행 없이 항상 쓸 수 있다: 착용 행이 없는 가구 슬롯이 기본 스킨이다(테마 `lake`·기본 벽지와 같은 방식). 추가 스킨은 관리자가 `look_item`으로 등록하고 기존 해금(원장 `UNLOCK`·잔액 차감·멱등)·착용 규칙을 그대로 쓴다. 방 벽지는 `BACKGROUND` 착용 아이템이라 테이블 변경 없음
- #704(V50 `V50__room_floor_and_decor.sql`, P22·P27): `look_item.slot`에 내 방 바닥 `FLOOR`·방 소품 `DECOR`, `student_look_equipment.slot`에 `FLOOR`만 더했다(V35·V47은 고치지 않음). 바닥은 가구 스킨과 같은 1회 해금·착용이고 착용 행이 없으면 벽지 세트의 바닥. 방 소품(`ACCESSORY` "소품"과 다른 칸)은 착용 슬롯이 아니라 구매 1번 = `student_room_decor` 1행(그 구매의 `UNLOCK` 원장 행을 `ledger_id` UK로 가리킴, 원장 `event_type` CHECK 변경 없음)이고 보유 개수는 행 수, 아이템당 8개까지(잔액 행 잠금 아래 서비스 검사). 인덱스 `(student_id, look_item_id)`는 보유 개수 집계용
- `room_decor_spot`(#723 V51, #758 V52): `color varchar(20)`는 nullable이며 `^[a-z0-9-]{1,20}$` CHECK. 기존 행은 NULL(기본 색), 색 목록은 웹에서 해석한다. 면·기준 칸 PK `(student_id, surface, cell_col, cell_row)`. `surface`는 FLOOR·WALL_BACK·WALL_LEFT, 각각 col/row 0~16/0~12·0~15/0~5·0~10/0~5 CHECK. 최대 8개는 서비스 검사. V51은 기존 행이 있으면 마이그레이션을 중단하고 보존한다(운영 확인 전 삭제 없음, 보고서 21절). 같은 방 소품을 보유 개수만큼 여러 자리에 놓고 보유 개수 초과는 서비스가 막는다. 저장은 `room_frame_slot`처럼 학생 행 `FOR NO KEY UPDATE` 아래 전체 삭제·삽입(방 소품 사기의 학생 행 `FOR SHARE`와 직렬화). 판매 중단 아이템도 보유분·놓은 자리 유지. 학생 삭제 확정 때 `room_decor_spot` → `student_room_decor`(원장보다 먼저) 순서로 같은 트랜잭션에서 삭제. 추가 인덱스 없음(PK 앞 칸 `student_id`)
- `room_frame_slot`(#555 V47): 추억의 벽 슬롯 1~6(CHECK). `theme_id`·`theme_week_start`는 learning `theme_frame` 회차의 논리 참조라 서비스 간 FK가 없고, 저장 전에 learning 내부 API(api-spec 4.1.4 `frames/ownership`)로 보유를 확인한다. UK `(student_id, theme_id, theme_week_start)`로 같은 액자를 두 슬롯에 걸지 못하고, `theme_week_start`는 CHECK로 월요일만. 저장은 학생 행 `FOR NO KEY UPDATE`(삭제 확정·다른 저장과 직렬화) 아래에서 학생의 슬롯 전체를 지우고 다시 넣는다. 추가 인덱스 없음(PK 앞 칸 `student_id`로 조회·삭제)

### 3.5.2 생활공간·추억 사용량 (P27, 구현 #566·#555)

2026-11-12 리텐션 확장 결정([기능명세 P27](functional-spec.md#14-확정-정책), [결정 기록](../report/retention-expansion.md))의 core 저장 구조는 모두 Mermaid·6장(실제 DB 대조 대상)에 있다: `memory_daily_usage`·`llm_usage.call_type` 확장(#566 V46)은 3.4·3.5, `room_frame_slot`·가구 슬롯 CHECK(#555 V47)와 `student_room_decor`·`room_decor_spot`(#704 V50·#723 V51)은 3.5.1.

- 학생 삭제 확정(P09): 위 3.5.1 삭제와 같은 트랜잭션에서 `room_frame_slot`·`room_decor_spot`·`student_room_decor`(#704)·`memory_daily_usage`도 삭제
- 방 벽지는 기존 `BACKGROUND` 슬롯 착용 아이템을 그대로 쓰므로 테이블 변경 없음

### 3.5.3 추억 그림책 (V57, #966 · 같이 읽음 V59, #1025)

학부모가 자녀의 추억 앨범 회차를 그림책 PDF로 발급받는 기능의 core 저장 구조([제안 문서](../proposals/memory-book.md) 8.1, [결정 기록](../proposals/memory-book-decisions.md)). PR #966으로 develop에 합쳐졌고 11/24에 도입이 정해졌다(#975).

```mermaid
erDiagram
  student ||--o{ memory_book_job : requests
  memory_book_job ||--o{ memory_book_download : downloaded
  memory_book_job {
    uuid id PK
    uuid student_id FK
    uuid requested_by "발급한 학부모 사용자 논리 참조"
    uuid theme_id "learning 테마 논리 참조"
    date week_start "회차 주 월요일(CHECK)"
    varchar status "QUEUED|READY|FAILED"
    varchar failure_code "NULL 허용 · FAILED일 때만 값(CHECK)"
    bigint size_bytes "NULL 허용 · PDF 크기"
    uuid theme_version_id "NULL 허용 · 만든 시점의 테마 판"
    uuid usage_reservation_id "NULL 허용 · payment_premium_usage 논리 참조"
    timestamptz created_at
    timestamptz completed_at "NULL 허용"
    timestamptz expires_at "보관 기한(생성 + 30일), 읽을 때 판정"
    timestamptz read_together_at "NULL 허용 · 처음 같이 읽음 표시 시각, READY만(CHECK)"
  }
  memory_book_download {
    uuid id PK
    uuid book_id FK "memory_book_job, ON DELETE CASCADE"
    uuid student_id "자녀 논리 참조"
    uuid user_id "받은 사용자 논리 참조"
    varchar role "STUDENT|PARENT"
    timestamptz created_at
  }
```

- `memory_book_job`: 회차 1개 = 작업 1행. 같은 회차를 만드는 중(`QUEUED`)인 작업은 자녀당 하나(부분 UNIQUE, 6장). 발급 1회는 `payment_premium_usage.kind = MEMORY_BOOK`(`source_id` = 그림책 ID)로 남긴다. 조회 인덱스 `ix_memory_book_job_student_created (student_id, created_at DESC)`.
- `read_together_at`(#1025 V59): 학부모가 처음 "같이 읽었어요"를 누른 시각. 다시 눌러도 바꾸지 않고(`COALESCE`) 취소는 없다. 누가 눌렀는지는 저장하지 않는다. CHECK `ck_memory_book_job_read_together (read_together_at IS NULL OR status = 'READY')`: 상태는 QUEUED → READY·FAILED로 한 번만 바뀌고 READY는 다시 바뀌지 않으므로 표시는 READY에만 있다. 토요일 같이 읽기 알림 조회(`status='READY' AND completed_at ≥ 실행 − 7일 AND read_together_at IS NULL AND expires_at > 실행`)는 주 1회이고 행 수가 자녀당 하루 최대 3권이라 새 인덱스를 두지 않는다
- `memory_book_download`: 받기 주소를 내줄 때마다 남기는 감사 기록. `role`은 발급 주체가 학부모로 정해진 뒤 `PARENT`만 쓰인다.
- 학생 삭제 확정(P09): 같은 트랜잭션에서 자녀의 `memory_book_job`을 지우고 `memory_book_download`는 CASCADE로 지워진다. PDF 파일은 report가 학생 삭제 때 `reports/{studentId}/`와 함께 `reports/memory-books/{studentId}/`도 지운다.
- PDF 파일은 DB에 두지 않고 report `reports` 버킷의 키 규칙 `reports/memory-books/{studentId}/{bookId}/pdf`로 찾는다(#975 C3). S3 수명 주기 규칙(접두어 `reports/memory-books/`, 35일)이 보관 기간이 지난 파일을 지운다([infra 9.21](../report/infra.md#921-s3-수명-주기-추억-그림책-975-2026-11-24)). `expires_at`이 지난 작업은 읽을 때 `EXPIRED`로 보여 준다.
- V57은 상품 값 `product.features.memoryBook`(무료 false·유료 true)과 `product.limits.dailyMemoryBooks = 3`도 넣는다.

### 3.6 P20~P25 변경 위치 (core_db)

[기능명세 1.4](functional-spec.md#14-확정-정책) P20~P25의 core_db 변경은 모두 Mermaid·6장에 있다: 커뮤니티 공개 설정·`COMMUNITY` 동의·신고 대상(#388 V31·V32)은 3.1·3.3, 일일 리포트 고정 대화 `conversation.report_id`·`report_revision`(#392 V33)은 3.2, 포인트·꾸미기(#389 V35, 학생 삭제 확정 때 함께 삭제)는 3.5.1, `report_job.period_type`·일일 알림 유형(#390 V29·V30)은 3.2·3.3. 이후 변경도 컬럼 기본값은 두지 않는다(검증 스크립트 규칙). 기존 행이 있는 테이블의 NOT NULL 컬럼은 준비 버전(nullable 추가)→기존 행 채움→최종 버전(NOT NULL·CHECK)으로 나눈다(8장).

---

## 4. learning_db

### 4.1 미션·기준표 (FN-ADM-08~13, FN-LRN-02~03)

```mermaid
erDiagram
  mission ||--o{ mission_version : versions
  mission ||--o{ rubric_version : versions
  rubric_version ||--o{ rubric_element : elements
  rubric_version ||--o{ hint_question : hints
  mission ||--o{ mission_review : reviews
  mission ||--o| mission_draft : adopted

  mission {
    uuid id PK
    varchar code UK
    varchar status "DRAFT|REVIEW_REQUIRED|PUBLISHED|UNPUBLISHED"
    uuid current_version_id FK "NULL 허용 · 편집 중 최신"
    uuid current_rubric_version_id FK "NULL 허용 · 편집 중 최신"
    uuid published_version_id FK "NULL 허용 · 학생에게 제공하는 공개 버전"
    uuid published_rubric_version_id FK "NULL 허용 · 공개 기준표 버전"
    boolean demo_only "시연 전용"
    varchar source "MANUAL|LLM_DRAFT|LLM_THEME · 처음 만든 방식 (#353, 테마 초안 채택 #438)"
    int sort_order "목록 순서·이전·다음"
    uuid created_by "core 사용자"
    timestamptz created_at
    timestamptz updated_at
    timestamptz published_at "NULL 허용"
  }
  mission_version {
    uuid id PK
    uuid mission_id FK
    int version
    varchar title
    varchar subject "교과"
    int grade_min
    int grade_max
    varchar thinking_type "ANALYZE|EVALUATE|CREATE|SOLVE|REFLECT"
    jsonb basic_skills "NULL 허용 · 비교·분류·순서·규칙·원인과 결과·추론"
    varchar input_type "CHOICE|ORDERING|CLASSIFICATION|NARRATIVE|SOLUTION_STEPS|ESSAY"
    text question
    text guide "NULL 허용"
    varchar scene_uri "NULL 허용 · S3 애니메이션"
    varchar static_scene_uri "NULL 허용 · 움직임 줄이기"
    jsonb scene_motion "NULL 허용 · 장면 그림 움직임 (#438)"
    jsonb choices "NULL 허용"
    jsonb categories "NULL 허용 · 분류 그룹 [{id, label}]"
    varchar answer_unit "NULL 허용 · 수학 최종 답 단위, 답 칸 뒤 고정 표시"
    jsonb input_template "NULL 허용 · 풀이 단계·논술 틀"
    jsonb achievement_standards "NULL 허용 · 성취기준 코드"
    jsonb achievement_levels "NULL 허용 · 성취기준별 성취수준 단계 (#353)"
    uuid created_by
    timestamptz created_at
  }
  rubric_version {
    uuid id PK
    uuid mission_id FK
    int version
    jsonb answer_key "NULL 허용 · 정답·동치 표현"
    text example_answer "NULL 허용"
    jsonb forbidden_terms "NULL 허용 · 되묻기 유출 검사 금지어"
    jsonb keywords "NULL 허용 · 서술 M2 핵심어 묶음 (#69)"
    varchar essay_type "NULL 허용 · 논술 M2 글 종류 (#69)"
    uuid created_by
    timestamptz created_at
  }
  rubric_element {
    uuid id PK
    uuid rubric_version_id FK
    varchar code "표준 코드(ANALYZE_RELATION 등) · 고유 e+숫자 · 정답 ANSWER_KEY·FINAL_ANSWER (FN 1.5 #262)"
    varchar label
    text description "NULL 허용"
    int points
    jsonb common_errors "NULL 허용"
    boolean good_thought "들어가면 좋은 생각"
    boolean judge_verified "AI 판정 검증 통과"
    varchar standard_code "NULL 허용 · 요소를 구체화한 성취기준 (#353)"
    int sort_order
  }
  hint_question {
    uuid id PK
    uuid rubric_version_id FK
    int seq
    text content "정답·제출용 답 금지"
  }
  mission_review {
    uuid id PK
    uuid mission_id FK
    uuid mission_version_id FK
    uuid rubric_version_id FK
    uuid reviewer_id "core 사용자"
    varchar result "APPROVED|CHANGES_REQUESTED"
    text comment "NULL 허용"
    timestamptz created_at
  }
  mission_draft {
    uuid id PK
    uuid requested_by "core 사용자"
    jsonb standard_codes "고른 성취기준 코드"
    jsonb achievement_levels "NULL 허용 · 성취기준별 단계"
    varchar thinking_type "ANALYZE|EVALUATE|CREATE|SOLVE|REFLECT"
    int grade_min
    int grade_max
    varchar input_type "CHOICE|ORDERING|CLASSIFICATION|NARRATIVE|SOLUTION_STEPS|ESSAY"
    varchar status "GENERATING|READY|CHECK_FAILED|FAILED|ADOPTED|DISCARDED"
    int attempts "생성 시도 횟수"
    jsonb check_results "NULL 허용 · 시도별 실패 사유"
    jsonb output "NULL 허용 · 마지막 초안"
    varchar failure_code "NULL 허용 · 마지막 AI 호출 실패"
    varchar model_version "NULL 허용"
    varchar prompt_version "NULL 허용"
    timestamptz lease_until "NULL 허용 · 생성 작업 점유"
    uuid mission_id FK "NULL 허용 · UK · 채택한 미션"
    timestamptz created_at
    timestamptz updated_at
  }
  achievement_standard {
    varchar code PK "대괄호 없는 성취기준 코드"
    varchar subject "교과"
    varchar grade_band "초1~2|초3~4|초5~6|중1~3"
    varchar area "영역"
    text statement "성취기준 문장 (고시 원문)"
    int level_scale "3|5"
    jsonb levels "NULL 허용 · 평가원 성취수준 문장"
    varchar curriculum_version
    varchar source "고시 번호"
    varchar note "NULL 허용 · 원문 대조 기록"
  }
```

- `mission_version`·`rubric_version` UK `(mission_id, version)`. 수정은 새 버전 추가 후 `mission.current_*` 갱신, 이전 버전 불변 (FN-ADM-10, 12)
- 공개 버전(#145, P07): 학생 목록·상세·시도 시작은 `published_*`, 관리자 편집은 `current_*`. 게시 때 `published_*` ← `current_*`라 공개 중 수정본은 재검토·재게시 전까지 학생에게 보이지 않음. learning V7이 칸을 추가하고 기존 `PUBLISHED` 미션은 `current_*`로 채움
- 공개(`PUBLISHED`) 전 필수 항목 검사(FN-ADM-11, #145): 현재 미션·기준표 버전 존재, 제목·질문·교과·성취기준, 학년 3~6(논술 5~6), **기준표 요소 1개 이상(입력 방식 무관, 구 #81)**·요소 이름·양의 배점, 풀이 단계는 `FINAL_ANSWER` 외 요소 1개 이상·`FINAL_ANSWER`는 풀이 단계만, 요소 code가 미션 유형·입력 방식에 맞음(같은 유형 표준 코드·`e`+숫자, 고르기·순서·분류는 `ANSWER_KEY` 하나, 따져 보기 논술은 주장·근거·반론 코드, FN 1.5 #262), 고르기·순서·분류는 선택지(분류는 그룹), 서술·논술이 아니면 `answer_key`(입력 방식 모양), 서술·논술은 `example_answer`, 현재 버전 최신 검토 `APPROVED`. 누락은 `422 MISSION_PUBLISH_INCOMPLETE` + `missingFields`(class-diagram 4.1). 성취기준 실재·학년군, 요소 성취기준, 성취수준 단계 검사(#353, 4.1.1)
- `mission.sort_order`: 학년군 안의 목록 순서, 이전·다음 이동과 진행 위치 계산 (FN-LRN-02)
- `rubric_element.judge_verified = false` 요소는 AI 판정 시 충족 표시 금지 → `HELD (UNVERIFIED_SCOPE)`. 평가 통과 후 관리자가 갱신 (FN-JDG-04, 05, NFR-AIQ-01). 사람 검증(P11) 도입 전에는 ai `JUDGE_REQUIRE_VERIFIED=false`(기본)로 끄고 `trial = true`로 시범 표시
- `forbidden_terms`: 정답 키와 함께 ai `followups` 유출 검사 입력 (FN-JDG-06)
- `keywords`·`essay_type`(#69, learning V9): ai 판정의 M2 교차 확인 입력(api-spec 4.2.2). `keywords`는 서술 핵심어 묶음 배열(괄호 안 대체어 포함 문자열), `essay_type`은 `설명글|글짓기|주장|찬성반대|대안제시`(CHECK, 논술 미션에서만 사용). 기준표 버전과 함께 불변. 비어 있으면 서술·논술 M2를 부르지 않음
- `judgment.model_scores`(#69): ai 응답 `modelScores`(`{m2, m1, skipped}`) 그대로. 학생 화면에 보이지 않는 AI 관찰. M2를 부르지 않았거나 비활성이면 NULL. scoring 실패로 교차 확인을 생략하면 `{m2:null, m1:null, skipped:"SCORING_UNAVAILABLE"|"SCORING_REJECTED"}`(#305, 컬럼 변경 없음). #478에서 report 집계 입력(api-spec 4.1.1)에 그대로 제공해 리포트 설명(FN-RPT-09) 입력으로 쓴다(컬럼 변경 없음)
- #262 표준 요소: 새 컬럼 없이 `rubric_element.code` 값 규칙(FN 1.5). DB CHECK는 두지 않음: 이전 기준표 버전은 불변이라 자유 code가 남고, 미션 유형은 `mission_version`에 있어 행 단위 CHECK로 맞춤을 확인할 수 없음. 저장 때 code 모양(400)·게시 때 유형·입력 방식 맞춤(422 `rubric.elements.code`)을 앱이 검사. 시드는 같은 행의 code만 바꿔 지난 판정이 `judgment_element.rubric_element_id`로 이어짐
- #79: V6는 `mission_version`에 `categories`(분류 그룹, `answer_key.assignments`의 `categoryId`가 가리킴)·`answer_unit`(수학 최종 답 단위)을 추가한다. 기존 마이그레이션은 수정하지 않는다. 수학 `answer_key.finalAnswer`는 수만 담고 단위는 비교하지 않는다(FN-JDG-02). 풀이 단계 기준표의 `code = 'FINAL_ANSWER'` 요소는 ai에 보내지 않고 정답 키로 충족을 정한다
- AI Hub 문항·답안·피드백 원문은 어떤 컬럼에도 저장하지 않음 (FN-ADM-09)

### 4.1.1 성취기준·미션 초안 (#336 설계, #353 구현)

FN 1.5 "성취기준·성취수준 연결"과 FN-ADM-20·21의 저장 구조. learning V10이 `achievement_standard`·`mission_draft`와 `mission.source`·`mission_version.achievement_levels`·`rubric_element.standard_code`를 추가한다(위 Mermaid).

- `achievement_standard`: 참조 데이터. 시드 SQL(`backend/learning-service/db/seed/achievement_standards.sql`, 2022 개정 현행 765개)로 넣고 교육과정이 바뀌면 다시 넣는다. 관리자 API로 쓰지 않는다. 원자료(`standards_2022.csv`)의 "생각 유형 후보(자동)"와 2026.1 일부개정 25행은 넣지 않는다. `levels`(평가원 성취수준 문장)는 이용 조건 확인 전까지 NULL, `note`는 원자료 "비고"(원문 대조 기록, FAD-08)
- `mission_draft`: 검사에 실패한 초안은 미션을 만들지 않으므로 `mission`과 따로 둔다. 채택 1회에 미션 1개(`mission_id` UK). `check_results`는 시도마다 `{attempt, failures:[{check, reason}]}`, `output`은 api-spec 4.2 `draft`. `lease_until`은 `judgment.lease_until`과 같은 방식의 생성 작업 점유. 학생 ID·학생 답은 없다
- `mission.source`(`MANUAL`·`LLM_DRAFT`·`LLM_THEME`): 미션이 처음 만들어진 방식이라 버전마다 바뀌지 않아 `mission`에 둔다. 초안과의 연결은 `mission_draft.mission_id` 한쪽에만 둔다. 기존 행은 V10이 `MANUAL`로 채운다. SQL DEFAULT는 두지 않고(1장) 앱·데모 시드·검증 스크립트가 값을 넘긴다
- #438: 테마 초안(4.2.1 `theme_draft`) 채택으로 만든 미션은 `source = LLM_THEME`(V15가 CHECK를 넓힘). 장면 그림은 ai가 올린 S3 키를 `scene_uri`·`static_scene_uri`에 같이 넣고, 움직임은 `mission_version.scene_motion`(움직임 줄이기면 쓰지 않음). 관리자 수정으로 새 버전을 만들 때 `scene_uri`가 같으면 이전 버전 `scene_motion`을 복사하고 바뀌면 NULL. 학생 응답의 장면 URL은 ai 키(`theme-drafts/`로 시작)만 learning이 presigned URL로 바꾸고, 그 밖의 값(사람이 넣은 주소·경로)은 지금처럼 그대로 둔다
- `mission_version.achievement_levels`: 성취기준별 단계 `{"6국01-02": "B"}`. `achievement_standards`는 코드 배열 그대로 둔다(웹 관리자 화면·learning OpenAPI가 문자열 배열로 씀)
- 성취기준 코드는 DB FK·CHECK로 묶지 않는다. `achievement_standards`는 jsonb 배열이라 FK를 걸 수 없고, 교육과정이 바뀌어 표를 다시 넣을 때 지난 버전 행이 막히면 안 된다. 게시 검사(4.1)가 앱에서 확인한다: 코드가 모두 표에 있고 미션 학년 범위가 그 성취기준 학년군 안 → `achievementStandards`, 요소 `standard_code`가 미션 성취기준 안 → `rubric.elements.standardCode`, 단계 키가 미션 성취기준 안이고 단계가 그 성취기준 `level_scale` 안 → `achievementLevels`

### 4.2 학습 시도·답변·판정 (FN-LRN, FN-JDG)

```mermaid
erDiagram
  mission ||--o{ attempt : "시도"
  mission_version ||--o{ attempt : "당시 버전"
  rubric_version ||--o{ attempt : "당시 기준"
  attempt ||--o| attempt_draft : draft
  attempt ||--o{ hint_usage : opens
  hint_question ||--o{ hint_usage : opened
  attempt ||--o{ answer : submits
  answer |o--o{ answer : "previous_answer"
  followup |o--o{ answer : "보완 답변"
  answer ||--|| judgment : judged
  judgment ||--o{ judgment_element : elements
  rubric_element ||--o{ judgment_element : "기준 요소"
  judgment ||--o| followup : generates
  attempt ||--o{ followup : timeline
  followup_bank_question |o--o{ followup : "질문 은행 (P16)"
  judgment ||--o{ judgment_correction : corrected
  attempt ||--o| reflection : reflects
  attempt ||--o{ self_assessment : "자기 체크"
  rubric_element ||--o{ self_assessment : checked
  weekly_theme |o--o{ attempt : "테마 시도 (4.2.1)"

  attempt {
    uuid id PK
    uuid student_id "core 논리 참조"
    uuid mission_id FK
    uuid mission_version_id FK
    uuid rubric_version_id FK
    int grade "시작 당시 학년"
    varchar status "IN_PROGRESS|COMPLETED"
    timestamptz started_at
    timestamptz finished_at "NULL 허용 · 마무리·정답 공개"
    timestamptz completed_at "NULL 허용 · 돌아보기 저장"
    timestamptz updated_at
    varchar context "THEME_DAY|THEME_REVIEW|EXTRA · 시작 경로 (P23, #385)"
    uuid theme_id FK "NULL 허용 · 테마 컨텍스트의 그 주 테마"
    uuid theme_version_id FK "NULL 허용 · 테마 시도 시작 당시 게시본 · mission_id와 함께 weekly_theme_day 참조"
    date theme_week_start "NULL 허용 · 테마 시도의 주(KST 월요일, 재사용 테마도 그 주)"
  }
  attempt_draft {
    uuid attempt_id PK,FK
    int version "ETag"
    jsonb content "answer, memo (P05)"
    timestamptz saved_at
  }
  hint_usage {
    uuid id PK
    uuid attempt_id FK
    uuid hint_question_id FK
    timestamptz opened_at
  }
  answer {
    uuid id PK
    uuid attempt_id FK
    int version "1 = 최초 답변"
    uuid followup_id FK "NULL 허용 · 보완 답변이 답한 되묻기"
    uuid previous_answer_id FK "NULL 허용"
    varchar input_type
    jsonb content "text, essay, choiceIds, finalAnswer, steps, assignments"
    text plain_text "NULL 허용 · 인용 대조용 원문"
    boolean dictated_by_guardian
    uuid idempotency_key
    timestamptz submitted_at
    int thinking_seconds "NULL 허용 · 생각 시간(초), 표시→첫 입력, CHECK >= 0 (P28 #801 V23)"
    int writing_seconds "NULL 허용 · 작성 시간(초), 첫 입력→제출, CHECK >= 0 (P28 #801 V23)"
  }
  judgment {
    uuid id PK
    uuid answer_id FK,UK
    varchar process_status "PENDING|RUNNING|DONE|FAILED"
    timestamptz lease_until "NULL 허용 · RUNNING 리스, 획득 시각 + 90초 (P12)"
    varchar result "NULL 허용 · CORRECT|PARTIAL|RETHINK|HELD"
    varchar held_reason "NULL 허용 · INSUFFICIENT_EVIDENCE|QUOTE_MISMATCH|TOO_SHORT|UNVERIFIED_SCOPE|MODEL_DISAGREEMENT|LOW_CONFIDENCE"
    varchar method "NULL 허용 · RULE|LLM"
    boolean trial "NULL 허용 · AI 채점(시범)"
    jsonb model_scores "NULL 허용 · M2·M1 결과(AI 관찰)"
    uuid rubric_version_id FK
    varchar model_version "NULL 허용"
    varchar prompt_version "NULL 허용"
    varchar failure_code "NULL 허용"
    int retry_count
    varchar trace_id "NULL 허용"
    timestamptz created_at
    timestamptz completed_at "NULL 허용"
  }
  judgment_element {
    uuid id PK
    uuid judgment_id FK
    uuid rubric_element_id FK
    text quote "NULL 허용 · LLM 추출 구절"
    boolean verified "코드 원문 대조"
    boolean satisfied
    varchar source_type "NULL 허용 · RECORD|RULE|ANSWER_KEY|AI_OBSERVATION"
  }
  followup {
    uuid id PK
    uuid attempt_id FK
    uuid judgment_id FK,UK
    varchar type "ONE_STEP_MORE|TELL_MORE|LOOK_AGAIN"
    text question
    varchar source "LLM|LLM_RETRY|BANK (P16)"
    uuid bank_question_id FK "NULL 허용 · source = BANK일 때"
    boolean leak_check_passed
    varchar prompt_version "NULL 허용"
    varchar model_version "NULL 허용"
    timestamptz created_at
  }
  followup_bank_question {
    uuid id PK
    varchar type "ONE_STEP_MORE|TELL_MORE|LOOK_AGAIN"
    text question "미션 무관 중립 질문"
    boolean active
    timestamptz created_at
  }
  judgment_correction {
    uuid id PK
    uuid judgment_id FK
    uuid error_report_id "core 논리 참조"
    text reason
    jsonb previous "정정 전 결과"
    jsonb corrected "정정 후 결과"
    uuid corrected_by "core 사용자"
    uuid idempotency_key UK
    timestamptz created_at
  }
  reflection {
    uuid id PK
    uuid attempt_id FK,UK
    varchar difficulty "NULL 허용 · EASY|NORMAL|HARD"
    text changed_text "NULL 허용 · 달라진 점"
    timestamptz created_at
  }
  self_assessment {
    uuid id PK
    uuid attempt_id FK
    uuid rubric_element_id FK
    boolean checked
    timestamptz created_at
  }
```

- `attempt` 부분 UK `(student_id, mission_id) WHERE status = 'IN_PROGRESS'` → 시작 요청 시 진행 중 시도 반환 (FN-LRN-16)
- `attempt`는 시작 시점의 미션·기준표 버전을 고정 → 기준 변경 후에도 과거 결과 재현 (NFR-DAT-02)
- `attempt_draft`는 시도당 1행, `UPDATE ... WHERE version = :ifMatch` 실패 시 409 (FN-LRN-17)
- `answer` UK `(attempt_id, version)`, `(attempt_id, idempotency_key)`. 수정·삭제 없이 추가만 (FN-LRN-08~10)
- `followup`은 시도당 최대 2행 (P04). 고르기 `CORRECT`면 생성하지 않음
- `followup_bank_question`은 ai 유출 검사 재실패 시 learning이 `type`이 같은 활성 질문 중 선택, 시드 데이터로 관리 (P16)
- `attempt_draft.content.memo`는 학생 본인 조회에만 사용, 판정·리포트·학부모 조회 대상 아님 (P05)
- `judgment`는 답변 제출 시 `PENDING`으로 함께 생성. 피드백 요청 시 `PENDING|FAILED|리스 만료 RUNNING → RUNNING` 조건부 전이 (API 1.4)
- 판정 보류는 `result = HELD`, 처리 실패는 `process_status = FAILED` → 서로 다른 컬럼 (NFR-REL-04)
- `judgment_element` UK `(judgment_id, rubric_element_id)`. verified·satisfied는 NOT NULL이며 CHECK (verified OR NOT satisfied)로 미검증 충족을 금지한다. 근거가 없으면 quote·source_type은 NULL 가능 (API 3.2, FN-JDG-03).
- `judgment.result`는 process_status = DONE일 때만 NOT NULL (상태 다이어그램 3.3). result = HELD이면 held_reason 필수, 그 외에는 NULL. 규칙 판정의 model_version·prompt_version은 NULL 가능.
- `answer.input_type`은 mission_version.input_type과 같은 코드 집합을 CHECK한다. notification_setting.type은 notification.type, correction.target_type은 error_report.target_type과 같은 집합이다.
- 정정은 `judgment`를 직접 바꾸지 않고 `judgment_correction` 추가, 최신 정정을 조회 시 반영 (FN-SUP-03)
  - `previous`·`corrected`는 `{"result": "PARTIAL"}` 모양. `previous`는 정정 직전에 보이던 결과(앞선 정정이 있으면 그 결과), 최신 정정은 `created_at` 가장 늦은 행 (#80)
- `self_assessment` UK `(attempt_id, rubric_element_id)`. AI 판정·원본 답변과 별도 저장 (FN-LRN-13)
- 도움 이용 비율 집계 근거 = `hint_usage.opened_at` vs 최초 `answer.submitted_at` (최초 답변 전 열람 없는 시도 / 집계 대상 시도, P08)
- `attempt.theme_version_id`(V27)는 테마 시도를 시작할 때의 게시 버전을 고정한다. 기존 시도는 게시 시각과 미션·기준표 버전으로 복원한다. 과거 버전을 특정할 수 없으면 마지막 게시본에 남은 같은 미션 장면을 사용하고, 그 장면도 없으면 비워 둔다.
- `attempt.context`(#385, V11 준비·V12 최종): `THEME_DAY`(오늘 요일 테마 문제)·`THEME_REVIEW`(토·일 되돌아보기 다시 풀기)·`EXTRA`(생각 유형별 고르기). 2026-11-10 개정(#483) 뒤 뜻: `THEME_DAY`는 공개된 테마 문제 신규 시도(월~토, 프리미엄 일요일), `THEME_REVIEW`는 토요일(프리미엄 일요일) 다시 풀기. 값·CHECK는 그대로이며, 당일 풀이는 `completed_at`과 문제 요일로 계산하고 큰 질문 정답 고르기 결과는 `theme_answer_pick`(4.2.1, #484)에 둔다. 기존 행은 V11에서 `EXTRA`로 채움. CHECK `ck_attempt_theme_context`: 테마 컨텍스트는 `theme_id`·`theme_week_start`가 함께 있고 `EXTRA`는 둘 다 NULL. 진행 중 시도 부분 UK는 컨텍스트와 무관하게 학생·미션당 하나

**`answer` 생각·작성 시간 (P28, 설계 #800, 구현 #801 V23)**: 위 Mermaid `answer`의 `thinking_seconds`(문제 화면, 보완 답변은 되묻기 질문 표시 → 답변 칸 첫 입력)·`writing_seconds`(첫 입력 → 제출), 정수 초.

- CHECK `ck_answer_thinking_seconds`·`ck_answer_writing_seconds`(`>= 0`), `ck_answer_time_pair`(`(thinking_seconds IS NULL) = (writing_seconds IS NULL)`, 두 칸은 함께 NULL이거나 함께 값). 24시간(86400초) 초과·고르기 방식·보호자 받아쓰기는 learning이 NULL로 저장해 DB에 들어오지 않는다(api-spec 3.1)
- 기존 행은 NULL 그대로(채우지 않음), 기본값 없음. 인덱스 없음(조회는 답변 행과 함께)
- 같은 시도·키 재전송 비교(`(attempt_id, idempotency_key)`)에서 두 칸은 빼고 본다. 처음 저장한 값이 남는다

### 4.2.1 주간 테마 (P23, #385 V11·V12)

#438이 V15·V16으로 학년별 테마·이야기·이미지·영상·정답 구조·테마 초안·이야기 열람을 더했다(아래 Mermaid와 끝 항목). #559가 V19로 기념 액자(`theme_frame`, P27, 4.6 설계 표에서 옮김)를 더했다.

```mermaid
erDiagram
  weekly_theme ||--o{ weekly_theme_version : versions
  weekly_theme_version ||--o{ weekly_theme_day : days
  mission ||--o{ weekly_theme_day : "요일 문제"
  mission_version |o--o{ weekly_theme_day : "게시 시 고정한 문제 버전"
  rubric_version |o--o{ weekly_theme_day : "게시 시 고정한 기준표 버전"
  weekly_theme ||--o{ theme_review_view : "되돌아보기 열람"
  weekly_theme ||--o{ theme_story_view : "시작·종료 이야기 열람"
  weekly_theme ||--o{ theme_answer_pick : "큰 질문 정답 고르기"
  mission ||--o{ theme_answer_pick : "고를 때 금요일 문제"
  weekly_theme |o--o| theme_draft : adopted
  theme_draft |o--o{ theme_draft : "부분 재생성의 최초 초안"
  theme_draft ||--o{ theme_draft_scene_selection : "검수 대상의 최초 초안"
  theme_draft ||--o{ theme_draft_scene_selection : "선택한 장면을 생성한 초안"
  theme_draft ||--o{ theme_draft_scene_note : "별표와 메모를 단 버전"
  weekly_theme ||--o{ theme_frame : "기념 액자 (P27)"
  weekly_theme_version ||--o{ theme_frame : "지급 때 버전"

  weekly_theme {
    uuid id PK
    varchar grade "G3|G4|G5|G6 · 학년별 테마 (#438)"
    date week_start "KST 월요일 (CHECK)"
    varchar status "DRAFT|REVIEW_REQUIRED|PUBLISHED|UNPUBLISHED"
    uuid current_version_id FK "편집 중 최신"
    uuid published_version_id FK "NULL 허용 · 학생에게 제공하는 게시본"
    uuid review_version_id FK "NULL 허용 · 검토 요청한 버전"
    uuid created_by "core 사용자"
    timestamptz published_at "NULL 허용"
    timestamptz created_at
    timestamptz updated_at
  }
  weekly_theme_version {
    uuid id PK
    uuid theme_id FK
    int version
    varchar title
    text intro "월요일 소개"
    text outro "NULL 허용 · 토요일 종료 이야기 (#438)"
    varchar intro_image_uri "NULL 허용 · S3 키"
    varchar outro_image_uri "NULL 허용 · S3 키"
    varchar intro_video_uri "NULL 허용 · S3 키"
    varchar outro_video_uri "NULL 허용 · S3 키"
    jsonb intro_motion "NULL 허용 · 장면 움직임"
    jsonb outro_motion "NULL 허용 · 장면 움직임"
    text big_question "NULL 허용 · 한 주 큰 질문"
    jsonb candidates "NULL 허용 · 후보 이름 배열"
    varchar answer "NULL 허용 · 후보 중 정답"
    text answer_clue "NULL 허용 · 결정적 단서 (공개 시점 뒤)"
    jsonb features "NULL 허용 · 후보 특징 표 [{name, values:[{candidate, value}]}] (#647)"
    uuid created_by
    timestamptz created_at
  }
  weekly_theme_day {
    uuid theme_version_id PK,FK
    smallint day_of_week PK "1~5 = 월~금 (CHECK)"
    uuid mission_id FK
    text clue "NULL 허용 · 그날 단서 (#438)"
    jsonb rules_out "NULL 허용 · 그날 빠지는 후보 배열"
    jsonb dialogue "NULL 허용 · 문제 전 대화 [{speaker, text}]"
    jsonb hint_spots "NULL 허용 · 그림 위 생각 열기 위치 [{seq, x, y}]"
    varchar video_uri "NULL 허용 · 문제 전 영상 S3 키(관리자 입력용, ai 테마 초안 채택분은 NULL)"
    varchar clue_feature "NULL 허용 · 그날 단서가 쓰는 특징 이름 (#647)"
    uuid mission_version_id FK "NULL 허용 · 최종 게시 시 고정한 문제 버전"
    uuid rubric_version_id FK "NULL 허용 · 최종 게시 시 고정한 기준표 버전"
  }
  theme_review_view {
    uuid student_id PK "core 논리 참조"
    date week_start PK "KST 월요일"
    uuid theme_id FK "열람 당시 테마"
    timestamptz viewed_at
  }
  theme_story_view {
    uuid student_id PK "core 논리 참조"
    date week_start PK "KST 월요일"
    varchar kind PK "INTRO|OUTRO"
    uuid theme_id FK "열람 당시 테마"
    timestamptz viewed_at
  }
  theme_frame {
    uuid id PK
    uuid student_id "core 논리 참조 · UK (student_id, theme_id, theme_week_start)"
    uuid theme_id FK "회차 테마"
    date theme_week_start "회차 주 KST 월요일 (CHECK)"
    uuid theme_version_id FK "지급 때 게시본(없으면 현재본)"
    timestamptz awarded_at "5문제 중 마지막 학습 완료 시각"
    timestamptz seen_at "NULL 허용 · 새 액자 확인 시각(소급분은 awarded_at)"
    timestamptz created_at
  }
  theme_answer_pick {
    uuid student_id PK "core 논리 참조"
    date week_start PK "KST 월요일 (CHECK)"
    uuid theme_id FK "고를 때 테마"
    uuid mission_id FK "고를 때 금요일 문제"
    varchar(100) pick "고른 후보"
    boolean correct "고를 때 정답과 같았는지"
    timestamptz picked_at
  }
  theme_draft {
    uuid id PK
    varchar grade "G3|G4|G5|G6"
    date week_start "생성 기준 주의 KST 월요일 (CHECK)"
    date planned_week "NULL 허용 · 채택 전 편성한 KST 월요일"
    varchar source "AUTO|ADMIN"
    varchar status "GENERATING|READY|CHECK_FAILED|FAILED|ADOPTED|DISCARDED"
    uuid requested_by "NULL 허용 · core 사용자, 주간 자동은 NULL"
    jsonb input "주제·유형별 성취기준·입력 방식"
    int attempts "생성 시도 횟수"
    jsonb check_results "NULL 허용 · 시도별 실패 사유"
    jsonb output "NULL 허용 · 마지막 ai 응답"
    varchar failure_code "NULL 허용 · 마지막 AI 호출 실패"
    varchar model_version "NULL 허용"
    varchar prompt_version "NULL 허용"
    timestamptz lease_until "NULL 허용 · 생성 작업 점유"
    uuid theme_id FK "NULL 허용 · UK · 채택한 테마"
    uuid family_root_id FK "NULL 허용 · 부분 재생성 계보의 최초 초안"
    jsonb frozen_scene_choices "NULL 허용 · 채택 또는 버릴 때 고정한 장면별 버전 ID"
    timestamptz created_at
    timestamptz updated_at
  }
  theme_draft_scene_selection {
    uuid root_id PK,FK "최초 초안"
    varchar scene PK "INTRO|MON|TUE|WED|THU|FRI|OUTRO"
    uuid version_id FK "선택한 장면을 생성한 초안"
    uuid[] reviewed_version_ids "선택을 확정할 때 비교할 수 있던 버전 ID들"
    timestamptz confirmed_at
  }
  theme_draft_scene_note {
    uuid version_id PK,FK "장면을 생성한 초안"
    varchar scene PK "INTRO|MON|TUE|WED|THU|FRI|OUTRO"
    boolean starred
    varchar(160) note "운영자 메모 · 빈 문자열 허용"
  }
```

- 관리자는 `current_version_id`를 검토 요청한다. 최종 게시는 `review_version_id = current_version_id`인 버전을 `published_version_id`로 고정한다. 학생 조회와 시작 검사는 게시본을 사용한다. 게시 중 수정은 편집 버전을 추가한다. 재검토 후 재게시하면 학생에게 새 버전을 제공한다. 제공 중단은 신규 제공을 종료하며 기존 시도의 미션·기준표 버전은 유지한다.
- 부분 UK `(grade, week_start) WHERE status = 'PUBLISHED'` → 학년·주당 게시 1개. `weekly_theme_version` UK `(theme_id, version)`, `weekly_theme_day` UK `(theme_version_id, mission_id)`
- V26은 최종 게시 시 각 요일의 `mission_version_id`와 `rubric_version_id`를 해당 미션의 게시 버전으로 고정한다. 두 칸은 함께 채우거나 함께 비워야 한다(CHECK). 마이그레이션 시점에 게시 중인 테마의 요일은 당시 미션의 두 게시 버전이 모두 있으면 채운다. 같은 미션이 이후 다른 주에 쓰여도 이미 고정된 문제와 기준표는 유지된다.
- 학년·주는 테마 행에 두고 버전에 두지 않음(게시 중 변경 409). 다섯 생각 유형 1개씩·게시 미션·그 학년을 포함하는 미션 학년 범위는 게시 검사(DB 제약 아님, FN-ADM-22)
- 이번 주 테마 = 그 주 게시본, 없으면 그 주 이전 최근 게시본(재사용). 학생이 그 주에 다른 학년 테마로 테마 시도를 시작했으면(학년 변경) 그 시도의 `theme_id`(마지막 `THEME_DAY` 시도)를 그 주 끝까지 쓰고, 그 시도의 `grade`는 그 테마 학년(#1178). 요일 상태는 날짜로 계산해 저장하지 않음(state-diagram 3.2.1)
- `theme_review_view`는 학생·주당 1행(`ON CONFLICT DO NOTHING`)으로 되돌아보기 열람 멱등. 학생 삭제 때 함께 물리 삭제(4.3)
- 학년별 테마(#438): `grade`(`G3`~`G6`), 학년 기준 부분 UK·인덱스. V15~V16이 옛 학년군 `grade_band`를 학년마다 같은 내용으로 복사해 옮겼다(`G3_4` → `G3`·`G4`, `G5_6` → `G5`·`G6`, 8장). 기존 시도·열람 기록의 `theme_id`는 원래 행(`G3`·`G5`)을 가리킨 채 두며, 요일 상태·완주는 미션 ID로 맞추므로 결과가 같다. 중학생은 `G6` 테마를 받는다(P26)
- 이야기·이미지·영상·정답 구조(#438, 기준안): 버전 칸이라 테마 새 버전을 만들 때 요일 칸(`clue`·`rules_out`·`dialogue`·`hint_spots`·`video_uri`)과 함께 복사한다. 모두 NULL 허용이라 사람이 쓴 테마는 비워도 된다. `*_uri`는 ai가 올린 S3 키(`theme-drafts/{실행 ID}/{장면}`)이고 학생·관리자 응답의 URL은 learning이 단기 presigned URL로 만든다. `candidates`는 후보 이름 배열, `rules_out`은 그날 단서로 빠지는 후보 이름 배열(빈 배열 허용)이며, 저장 때 정답 논리(정답은 후보 안이고 어떤 날에도 빠지지 않음, 틀린 후보는 적어도 한 날 빠짐, `rules_out`은 후보 안)를 앱이 검사한다(DB 제약 아님). `hint_spots` 각 항목은 그날 미션 기준표의 생각 열기 순번 `seq`와 그림 기준 0~100% 좌표 `x`·`y`
- `theme_story_view`는 학생·주·종류(`INTRO`·`OUTRO`)당 1행(`ON CONFLICT DO NOTHING`) 열람 멱등. 학생 삭제 때 함께 물리 삭제(4.3)
- 큰 질문 정답 고르기(#484, V18, 사용자 결정 2026-11-12): `theme_answer_pick`은 학생·주당 1행(`ON CONFLICT DO NOTHING`, 한 주 한 번). 금요일 문제를 마무리한 뒤 후보 중 하나를 고르며 `mission_id`는 고를 때의 금요일 문제, `correct`는 고를 때 정답과 같았는지. 엔딩 상태(state-diagram 3.2.2)는 저장하지 않고 이 행과 그 문제 `THEME_REVIEW` 시도 마무리 시각(고른 뒤)으로 계산한다. `pick` 길이는 후보 상한 100자. 학생 삭제 때 함께 물리 삭제(4.3)
- `theme_frame`(#559, P27, FN-RET-10): 회차(학생·테마·주)당 1개(UK). 학습 완료(돌아보기 저장) 트랜잭션에서 시도가 `THEME_DAY`·`THEME_REVIEW`면 회차 잠금(`pg_advisory_xact_lock`, 같은 회차의 다른 문제 완료가 동시에 커밋돼 서로 못 보는 경우 방지) 뒤 `INSERT … SELECT … ON CONFLICT DO NOTHING`. 완료 조건은 그 회차 완료 시도(`completed_at` 있음)가 (가) 시도마다 고정된 테마 버전(`attempt.theme_version_id`, 없으면 게시본·현재본)의 요일로 월~금 다섯 요일을 모두 채우거나(#930, 재게시로 빠지거나 바뀐 문제도 학생이 푼 버전대로 인정) (나) 테마 게시본(없으면 현재본)의 요일 문제 5개와 모두 맞는 것이고, `awarded_at` = 먼저 채운 쪽의 요일·문제별 처음 완료 시각 중 가장 늦은 값(프리미엄 일요일·자정 넘긴 이어하기 포함, 다시 풀기는 이미 있는 액자를 바꾸지 않음). `EXTRA`는 회차 칸이 없어 빠진다. `theme_version_id`는 지급 때 버전으로 고정해 이후 재게시와 무관하게 앨범 제목·그림을 유지하고, 판정 규칙이 바뀌어도 저장된 액자는 지우지 않는다. 도입 전 기록은 learning 기동 때마다 같은 조건으로 소급(`seen_at = awarded_at`, 다시 돌려도 같은 결과, `docs/report/retention-expansion.md` 9.2). 앨범·상세·확인·보유 확인은 `theme_week_start < 이번 주(KST)`만 본다. 학생 삭제 때 같은 트랜잭션에서 물리 삭제(4.3)
- 단서 근거(#647, V21, 기준안): `weekly_theme_version.features`는 ai 테마 초안의 후보 특징 표(요일 `rules_out`을 계산한 근거), `weekly_theme_day.clue_feature`는 그날 단서가 쓰는 특징 이름. 둘 다 NULL 허용(사람이 쓴 테마·#647 전 채택분은 비어 있음, 기존 행 채움 없음)이고 다른 버전·요일 칸처럼 새 버전 때 복사한다. 학생 응답에는 그날 단서를 얻은 요일의 특징만, 전체 표는 엔딩 뒤만 넣는다(api-spec 2.11). 시연 테마는 채우지 않는다(사용자 결정 2026-11-16: 시연은 배포 환경에서 새로 생성한 테마)
- `answer_clue`(결정적 단서): ai 응답 계약(api-spec 4.2)에 칸이 없어, 채택 때 learning이 요일 단서에서 마지막 틀린 후보를 빼는 날(`rules_out`이 비지 않은 마지막 요일)의 `clue`로 채우고 관리자가 고칠 수 있다(엔딩 화면의 정답 근거)
- `theme_draft`(#438, 미션 초안 `mission_draft`와 같은 구조): 검사에 실패한 초안은 테마를 만들지 않아 `weekly_theme`과 따로 둔다. 채택 1회에 테마 1개(`theme_id` UK). 부분 UK `(grade, week_start) WHERE source = 'AUTO'`로 레플리카가 주간 자동 생성을 동시에 돌려도 학년·주당 자동 초안 1개(`ON CONFLICT DO NOTHING`). `input`은 `{topic, missions:[{thinkingType, inputType, standardCodes}], regenerate?}`(관리자가 고르지 않은 유형은 learning이 채운 값, `regenerate = {baseDraftId, targets}`는 부분 다시 생성으로 만든 초안만 #537), `check_results`는 시도마다 `{attempt, failures:[{stage, reasons[]}]}`, `output`은 ai 응답(api-spec 4.2 `/internal/theme-drafts`) 그대로(#537 부분 다시 생성 재료 `regen` 포함, learning은 `regen.targets`만 읽음). `lease_until`은 `mission_draft.lease_until`과 같은 점유 방식. 학생 ID·학생 답은 없다
- V25는 부분 재생성 버전에 `family_root_id`를 기록한다. 기존 자료는 `input.regenerate.baseDraftId`를 거슬러 최초 초안에 연결하며, 전체 생성으로 시작한 최초 초안의 값은 NULL이다. 장면 선택은 `theme_draft_scene_selection`에 최초 초안·장면당 한 행으로 저장한다. 선택 확정 때 확인한 버전 목록을 함께 보관하므로 이후 새 후보를 구분할 수 있다. 버전별 별표와 최대 160자의 메모는 `theme_draft_scene_note`에 저장한다. 채택하거나 버릴 때 `frozen_scene_choices`에 당시의 명시적 선택을 고정한다.
- V26의 `planned_week`는 미채택 초안을 임시 편성한 날짜다. CHECK가 READY 초안의 월요일만 허용하고, NULL은 미편성을 뜻한다. 채택 시 편성 주를 우선 사용하고 없으면 생성 기준 주를 사용한다. 주 이동, 맞교환과 편성 해제는 생성 기준 주·이력·자동 생성 고유 키를 바꾸지 않는다.

### 4.3 삭제·공통

```mermaid
erDiagram
  deleted_student {
    uuid student_id PK
    varchar scope "PROFILE|RECORDS"
    uuid event_id "student.deleted id"
    timestamptz deleted_at
  }
  processed_event {
    uuid event_id PK
    varchar event_type
    timestamptz processed_at
  }
```

- `student.deleted` 소비: 해당 학생 `attempt` 이하 기록 삭제 + `deleted_student` 저장 → 근거 조회 시 `available: false` (물리 삭제 + 표식, P09). 처리 완료는 core 내부 API `POST /internal/deletion-requests/{id}/completions`로 알림
  - 삭제 방식(#128): FK는 NO ACTION 그대로 두고 서비스가 한 트랜잭션에서 `judgment_correction`·`judgment_element` → `self_assessment`·`reflection`·`hint_usage`·`attempt_draft` → `followup`(`answer.followup_id`는 `SET CONSTRAINTS … DEFERRED`로 커밋 때 검사) → `judgment` → `answer` → `attempt` 순서로 삭제하고 `theme_review_view`(#385)·`theme_story_view`(#438)·`theme_answer_pick`(#484)·`theme_frame`(#559, 시도를 참조하지 않아 순서 무관)도 같은 트랜잭션에서 삭제. 4.6에 따라 `memory_search_doc`은 `attempt`보다 먼저 삭제. `processed_event`에 이벤트 `id`를 같은 트랜잭션에 기록해 재전달 때 다시 지우지 않음
  - `deleted_student`는 학생당 한 행: 다시 받으면 `event_id`·`deleted_at`을 갱신하고 `scope`는 이미 `PROFILE`이면 유지(report 삭제 장벽과 같은 규칙)
- learning은 이벤트를 발행하지 않으므로 `outbox_event` 없음 (아키텍처 1.6)
- #208 `processed_event`는 90일 뒤 삭제(V8 `processed_at` 인덱스). 재처리 방지 표식 `deleted_student`는 유지되므로 90일 이후 재전달도 삭제를 반복할 뿐 기록을 되살리지 않음
- 멱등은 `answer`·`judgment_correction`의 `idempotency_key` UK로 처리, 별도 `idempotency_record` 없음

### 4.3.1 커뮤니티 공유물·반응 (P20, #386)

learning V13(V11·V12는 #385 주간 테마 몫). 공개 설정·`COMMUNITY` 동의·신고·작성자 별명은 core(#388, 3.1·3.3), 공유물·반응 저장과 열람 검사는 learning.

```mermaid
erDiagram
  mission ||--o{ community_post : "미션"
  attempt ||--o| community_post : "처음 학습 완료한 시도"
  answer ||--o{ community_post : "그 시도의 마지막 답변"
  community_post ||--o{ community_reaction : reactions
  community_post {
    uuid id PK
    uuid student_id "core 학생 ID(논리 참조), UK (student_id, mission_id)"
    uuid mission_id FK
    uuid attempt_id FK,UK "그 미션을 처음 학습 완료한 시도"
    uuid answer_id FK "그 시도의 마지막 답변"
    varchar status "VISIBLE|HIDDEN_SETTING|HIDDEN_REPORT|REMOVED"
    timestamptz created_at
    timestamptz status_changed_at
    uuid error_report_id "NULL 허용 · 상태를 마지막으로 바꾼 core 신고(논리 참조)"
  }
  community_reaction {
    uuid id UK "학생·공유물·반응으로 정하는 이름 기반 UUID(core 포인트 사건 키)"
    uuid post_id PK,FK
    uuid student_id PK "반응한 학생"
    varchar reaction PK "NEW_IDEA|CLEAR_REASON|DIFFERENT_VIEW|WANT_MORE"
    timestamptz created_at
  }
  community_visibility {
    uuid student_id PK "core가 마지막으로 알린 학생 공개 여부"
    boolean visible
    varchar reason "SETTING|CONSENT|TRANSFER"
    timestamptz updated_at
  }
```

- `community_post` UK `(student_id, mission_id)` → 학생·미션당 1개, UK `attempt_id`. 공유 대상은 그 미션을 처음 학습 완료(`attempt.status = COMPLETED`, `completed_at`·`id` 순 첫 행)한 시도의 마지막 답변(`answer.version` 최대)이고, 다시 푼 시도는 공유하지 않는다. 답변 원문은 `answer`를 조인해 읽고 따로 복사하지 않는다(답변은 추가만). 메모·판정·되묻기는 읽지 않음(P05)
- 공유 때 지금 표현 필터(#205)를 다시 돌려 걸리면 공유하지 않는다(제출 뒤 단어 목록이 바뀐 경우)
- 상태 전이(state-diagram 3.6): 공개 전환 `VISIBLE↔HIDDEN_SETTING`(다른 상태는 그대로), 신고 `HIDDEN_REPORT`(REMOVED 제외), 검토 다시 공개는 `HIDDEN_REPORT`에서만이고 `community_visibility.visible = false`면 `HIDDEN_SETTING`으로, `REMOVED`는 끝 상태. 새 공유물은 `community_visibility.visible = false`면 `HIDDEN_SETTING`, 그 밖(행 없음 포함)은 `VISIBLE`
- `community_visibility`는 core가 공개 전환(`community-visibility`)으로 알린 마지막 값. 신고 숨김을 풀 때·새 공유 때 설정 비공개를 지키려고 둔다(ERD 4.4 설계 표에 없던 추가 표, `docs/report/learning.md` 25장)
- `community_reaction` PK `(post_id, student_id, reaction)`. `id`는 `UUID.nameUUIDFromBytes("community-reaction:{postId}:{studentId}:{reaction}")`라 취소 뒤 다시 남겨도 같다(core #389 포인트 사건 키로 반복 적립을 막음)
- 학생 삭제(`student.deleted`, P09): 시도·답변보다 먼저 같은 트랜잭션에서 그 학생 공유물에 달린 반응 → 그 학생이 남긴 반응 → 공유물 → `community_visibility` 순서로 물리 삭제(FK NO ACTION)

### 4.3.2 표현 검토 대기 (#688 재학습 자동화, 설계 #725, 구현 #727)

표현 분류 모델 재학습 자료. 이미 저장되는 답변만 가리키고 원문을 따로 복사하지 않는다. 막힌 답변(저장 안 됨)·모델 점수는 저장하지 않는다(NFR-SEC-05).

learning V24(#727). 인덱스는 6장.

```mermaid
erDiagram
  answer ||--o{ expression_review : "검토 대상 답변"
  expression_review {
    uuid id PK
    uuid answer_id FK "검토 대상 답변, UK (answer_id, source)"
    varchar source "GRAY_ZONE|COMMUNITY_REPORT"
    varchar model_version "NULL 허용 · GRAY_ZONE이면 판단한 tox 모델 name:version"
    varchar label "NULL 허용 · OFFENSIVE|CLEAN|SKIP"
    uuid labeled_by "NULL 허용 · 직접 라벨한 core 관리자 ID(논리 참조), 자동 라벨은 null"
    timestamptz labeled_at "NULL 허용"
    timestamptz created_at
  }
```

- `GRAY_ZONE`: 답변 제출 때 scoring 표현 분류가 `review:true`(api-spec 4.3.4)이고 답변이 저장되면 같은 트랜잭션에서 추가. 같은 키 다시 보내기는 UK로 중복 없음
- `COMMUNITY_REPORT`: 공유물이 `HIDDEN_REPORT`가 될 때 그 공유물의 `answer_id`로 추가. 운영 처리 결과로 자동 라벨(`REMOVED` → `OFFENSIVE`, `VISIBLE` 복귀 → `CLEAN`, `labeled_by` null). 이미 행이 있으면 라벨만 갱신하되 운영자가 직접 라벨한 행은 바꾸지 않음
- 운영자 라벨(FN-ADM-24)은 `label`·`labeled_by`·`labeled_at`을 덮어쓴다(마지막 라벨 기준). `SKIP`은 학습 데이터에서 뺀다
- 학습 데이터 내보내기는 라벨 있는 행만 `labeled_at` 순으로, 학생 ID·답변 ID·시각 없이 글과 라벨만 낸다(api-spec 4.1)
- 학생 삭제(`student.deleted`, P09): 답변보다 먼저 같은 트랜잭션에서 그 학생 답변의 `expression_review`를 물리 삭제(FK NO ACTION, 4.3.1과 같은 방식)

### 4.4 P20~P25 변경 위치 (learning_db)

P20~P25의 learning_db 변경은 모두 Mermaid·6장에 있다: 주간 테마(#385 V11·V12)는 4.2·4.2.1(게시 중 수정을 미션처럼 버전으로 두는 `weekly_theme_version`, [learning 보고서](../report/learning.md)), 커뮤니티 공유물·반응(#386 V13)은 4.3.1. 이후 변경도 컬럼 기본값은 두지 않는다(검증 스크립트 규칙). 기존 행이 있는 테이블의 NOT NULL 컬럼은 준비 버전(nullable 추가)→기존 행 채움→최종 버전(NOT NULL·CHECK)으로 나눈다(8장).

### 4.5 교육과정 지식 RAG (#463, 계약 #464, 구현 #466)

**계약 C2·C3·C9, learning V14·V17(#466)**. 팀 결정(에픽 #463)으로 미션·테마 생성에 벡터 검색·임베딩을 쓰지 않아, 지식 표는 성취기준·생각 유형 **코드 조회용 관계형 표**다. V14가 만든 임베딩 칸(`knowledge_chunk.embedding vector(1536)`)·HNSW 인덱스·`knowledge_dataset.embedding_model`·`embedding_dimensions`는 V17이 지웠다. 이 결정은 생성 용도에 한정하며, 학생 기록 회상용 추억 검색은 별도 테이블에서 pgvector를 쓴다(4.6, P27). 아래 Mermaid를 `scripts/verify_db_schema.py`가 실제 DB와 대조하고, 표는 칸 설명이다. 테이블 칸은 #466 이슈 표를 따르고, 그 표에 없던 칸은 "기준안 추가"로 표시했다. 추출 레코드(C1)는 `scripts/knowledge/schema/curriculum-record.schema.json`, 관계 확인 파일(C4)은 `relation-review.schema.json`, 조회 API(C5)는 [api-spec 4.1.2](api-spec.md#412-교육과정-지식-내부-api-463-계약-464-c5-구현-469), 판 관리 API는 [api-spec 4.1.3](api-spec.md#413-교육과정-지식-판-관리-466).

```mermaid
erDiagram
  knowledge_dataset {
    varchar(32) version PK "kn-YYYYMMDD-NN (CHECK)"
    varchar status "CHECK[LOADING|ACTIVE|RETIRED], 부분 UK (status) WHERE ACTIVE"
    jsonb source "원문 고시·추출 판·확인 파일·학기 대응 자료·이전 활성 판"
    int chunk_count
    int relation_count
    timestamptz created_at
    timestamptz activated_at "NULL 허용, LOADING만"
  }
  knowledge_chunk {
    varchar(32) dataset_version PK,FK
    varchar(300) id PK
    varchar kind "CHECK[STANDARD|DOMAIN|CONTENT|SUBJECT_GUIDE|THINKING_TYPE]"
    varchar subject "NULL 허용"
    varchar area "NULL 허용"
    varchar standard_code "NULL 허용"
    varchar domain_id "NULL 허용"
    varchar thinking_type "NULL 허용, CHECK[ANALYZE|EVALUATE|CREATE|SOLVE|REFLECT]"
    smallint[] grades "3~6 (CHECK), 빈 배열 허용"
    varchar[] semesters "3-1~6-2 (CHECK), 빈 배열 허용"
    varchar notice_grade_band "NULL 허용"
    text text
    jsonb record "C1 원본"
    char(64) content_hash "SHA-256 16진수"
    jsonb source
  }
  knowledge_standard_semester {
    varchar(32) dataset_version PK,FK
    varchar standard_code PK,FK
    varchar semester PK "그 학년 학기 (CHECK)"
    smallint grade "3~6 (CHECK)"
  }
  knowledge_fits {
    varchar(32) dataset_version PK,FK
    varchar standard_code PK,FK
    varchar thinking_type PK,FK "CHECK[ANALYZE|EVALUATE|CREATE|SOLVE|REFLECT]"
    text reason
    varchar reviewed_by
    timestamptz reviewed_at
  }
  knowledge_prerequisite {
    varchar(32) dataset_version PK,FK
    varchar standard_code PK,FK
    varchar prerequisite_code PK "FK 없음, achievement_standard 코드 적재 검사"
    text reason
    varchar reviewed_by
    timestamptz reviewed_at
  }
  knowledge_covers {
    varchar(32) dataset_version PK,FK
    varchar standard_code PK,FK
    varchar content_id PK,FK
    varchar reviewed_by
    timestamptz reviewed_at
  }
```

- 비 btree 인덱스(6장 대조 대상 아님): `grades`·`semesters` GIN
- 관계 FK는 `(dataset_version, …)` → `knowledge_chunk(dataset_version, id)`, 자동 삭제 없음. 판 제거는 서비스가 관계 → 조각 → 판 순서로 지운다

- 저장소: `learning_db` 안(새 DB 없음, 에픽 결정). `vector` 확장은 지금 쓰는 칸이 없지만 V14가 처음부터 다시 적용될 때 필요해 관리자 계정 bootstrap이 계속 만든다(migrate 계정은 만들 수 없음, #466)
- 학년은 초3·초4·초5·초6(`grades`), 고시 원문 학년군(`초3~4`·`초5~6`)은 `notice_grade_band`에만 둔다
- 학생 정보·학생 답은 어느 칸에도 없다. 평가원 성취수준·교육청(서울특별시·경기도) 수업-평가 자료 문장·블룸 원서·VALUE 루브릭 문장도 넣지 않는다(교육청 자료는 코드↔학년·학기 대응만)

`knowledge_dataset` (판)

| 칸 | 타입 | NULL | 내용 |
|---|---|---|---|
| `version` | varchar(32) PK | | 판 이름(C9 이름 규칙) |
| `status` | varchar | | CHECK `LOADING`·`ACTIVE`·`RETIRED`. 부분 UNIQUE `(status) WHERE status = 'ACTIVE'`로 활성 판은 하나 |
| `source` | jsonb | | 원문 고시 번호·추출 판(`curriculum-v1` 등)·관계 확인 파일·학기 대응 자료 이름 |
| `chunk_count`, `relation_count` | int | | 결과서 5절 숫자(활성화 때 채움) |
| `created_at` | timestamptz | | |
| `activated_at` | timestamptz | 허용 | `ACTIVE`가 된 때 |

`knowledge_chunk` (지식 조각, PK `(dataset_version, id)`)

| 칸 | 타입 | NULL | 내용 |
|---|---|---|---|
| `dataset_version` | varchar(32) FK | | → `knowledge_dataset.version` |
| `id` | varchar(300) | | 조각 ID(아래 조각 표) |
| `kind` | varchar | | CHECK `STANDARD`·`DOMAIN`·`CONTENT`·`SUBJECT_GUIDE`·`THINKING_TYPE` |
| `subject` | varchar | 허용 | 교과(생각 유형은 NULL) |
| `area` | varchar | 허용 | 영역·단원 이름 |
| `standard_code` | varchar | 허용 | 성취기준 조각만 |
| `domain_id` | varchar | 허용 | 성취기준(고려 사항을 가진 영역)·영역·내용 요소 조각 |
| `thinking_type` | varchar | 허용 | 생각 유형 조각만. CHECK 다섯 유형 |
| `grades` | smallint[] | | 학년(3~6). 빈 배열 허용 |
| `semesters` | varchar[] | | 학기(`3-1` …). 빈 배열 허용 |
| `notice_grade_band` | varchar | 허용 | 고시 원문 학년군 표기(출처·검사용) |
| `text` | text | | 조각 본문(아래 본문 규칙) |
| `record` | jsonb | | 기준안 추가: C1 레코드 원본. C5 응답이 문장·해설·고려 사항·내용 체계를 따로 돌려줘야 해서 본문을 다시 쪼개지 않으려고 둠 |
| `content_hash` | char(64) | | `text`(NFC)의 SHA-256 16진수. 판을 바꿀 때 옮긴 관계의 끝 본문이 바뀌었는지 판정 |
| `source` | jsonb | | C1 `source`(문서·절·쪽) |

조각 ID·본문·학년·학기 규칙(C1 레코드 → 조각, 가짜 구현 `fake.chunk_text`와 같음)

| kind | ID | 본문(`text`) | `grades` | `semesters` |
|---|---|---|---|---|
| `STANDARD` | 성취기준 코드(`4수01-06`) | `[코드] 문장` + 해설이 있으면 줄바꿈 `해설: …` | 레코드 `grades` | 레코드 `semesters`(학기 대응 자료) |
| `DOMAIN` | `교과:원문학년군:영역`(`국어:초3~4:읽기`) | 첫 줄 `교과 학년군 영역`, 이어서 `핵심 아이디어:`·`지식⋅이해:`·`과정⋅기능:`·`가치⋅태도:`·`적용 시 고려 사항:`·`탐구 활동:` 줄(있는 것만) | 원문 학년군의 학년(`초3~4` → 3·4) | 이 영역 성취기준(내용 체계만인 영역은 확인된 covers로 이어진 성취기준)의 학기 합 |
| `CONTENT` | `영역ID:구분:본문해시8자`(구분 `K`·`P`·`V`, 해시는 항목 글 NFC의 SHA-256 앞 8자) | `교과 학년군 영역 범주이름: 묶음 - 항목`(묶음 없으면 항목만) | 확인된 covers로 이어진 성취기준 학년 합 | 같은 성취기준 학기 합. 확인 전에는 빈 배열(학기 판단에 쓰지 않음) |
| `SUBJECT_GUIDE` | `교과:guide` | `교과 교수⋅학습:` 다음 항목들, `평가:` 다음 항목들(줄마다) | 빈 배열 | 빈 배열(학년·학기 거르기 제외) |
| `THINKING_TYPE` | 유형 코드(`ANALYZE`) | `이름(코드)`, `근거:`, `요소:`, `질문에 꼭:`, `피할 것:` 줄 | 빈 배열 | 빈 배열(학년·학기 거르기 제외) |

- 영역 레코드 `scope`(C1): 국어·수학·도덕은 내용 체계 영역과 성취기준 영역이 같아 한 레코드(`BOTH`). 사회·과학은 내용 체계 영역(예: 과학 `운동과 에너지`, `CONTENT_SYSTEM`)과 성취기준 단원(예: `힘과 우리 생활`, `STANDARD_GROUP`: 고려 사항·탐구 활동)이 달라 레코드를 나눈다. 성취기준의 `domain_id`는 고려 사항을 가진 레코드이고 내용 체계 항목은 covers로 잇는다(원문 대조 결과, 에픽 "고려 사항은 영역마다"를 사회·과학에서는 단원으로 읽음)
- 도덕은 성취기준·고려 사항이 원문에서 `[초등학교]` 한 묶음(3~4·5~6학년군 함께)이고 내용 체계만 학년군 칸이 나뉜다. 기준안: 영역 레코드는 내용 체계 학년군(`도덕:초3~4:…`)으로 두고 고려 사항은 같은 글을 넣는다(#465 확인)
- 인덱스: `(dataset_version, kind, subject)`, `grades`·`semesters` GIN

관계 테이블(모두 `dataset_version` 포함, FK `(dataset_version, …)` → `knowledge_chunk(dataset_version, id)`, 자동 삭제 없음)

| 테이블 | 칸(PK 굵게) | 출처 |
|---|---|---|
| `knowledge_standard_semester` | **dataset_version, standard_code, semester**, grade(smallint, CHECK 3~6) | 학기 대응 자료(자동). C1 성취기준 `semesters` |
| `knowledge_fits` | **dataset_version, standard_code, thinking_type**, reason(text), reviewed_by(varchar), reviewed_at(timestamptz) | C4 확인 파일 FITS 수락·수정 행만 |
| `knowledge_prerequisite` | **dataset_version, standard_code, prerequisite_code**, reason, reviewed_by, reviewed_at. CHECK 두 코드 다름 | C4 PREREQUISITE 수락·수정 행만 |
| `knowledge_covers` | **dataset_version, standard_code, content_id**, reviewed_by, reviewed_at | C4 COVERS 수락·수정 행만 |

- C4 → C3: `ACCEPT`는 `target`, `MODIFY`는 `modifiedTarget`을 대상으로 넣고 `reason`·`reviewer`·`reviewedAt`(KST 날짜 00:00)을 옮긴다. `REJECT`·빈 칸(확인 전)은 넣지 않는다. 같은 관계가 여러 번 나오면 `reviewedAt`이 늦은 행. `reviewer = SAMPLE`(샘플 파일)은 거부
- `knowledge_prerequisite.prerequisite_code` FK는 기준안에서 **두지 않는다**: 초3 1학기의 앞 학기 선수는 초1~2 성취기준인데 지식 저장소 범위가 초3~6이라 조각이 없을 수 있다. 대신 `achievement_standard` 코드인지 적재 때 검사(#468·#466 확인). #468은 선수 후보를 초3~6 안에서만 내므로 3-1 성취기준은 선수가 없고 확인 파일의 선수는 모두 저장소 안 성취기준이다. FK를 둘지는 #466이 다시 판단
- 성취기준 문장은 적재 때 `achievement_standard`와 코드로 대조하고 다르면 적재를 멈춘다(#466)

판 규칙(C9, 기준안)

- 이름: `kn-YYYYMMDD-NN`(KST 적재 시작일과 그날 순번 2자리, 예 `kn-20261111-01`). 추출 판(`curriculum-v1`)·고시 번호·관계 확인 파일 이름은 `knowledge_dataset.source`에 둔다
- 적재·교체 순서: ① 새 판 `LOADING` 행 → ② C1 레코드를 조각으로(같은 판 안에서 `id` 중복이면 멈춤) → ③ (임베딩 없음, V17) → ④ 학기 관계(C1 `semesters`) → ⑤ 사람 확인 관계 옮기기(아래) → ⑥ 새 확인 파일(C4) 적재(늦은 `reviewedAt` 우선) → ⑦ 검사(성취기준 문장 대조, 관계 양 끝 존재, 수 기록) → ⑧ 한 트랜잭션에서 이전 `ACTIVE` → `RETIRED`, 새 판 → `ACTIVE`(`activated_at`). 실패하면 새 판은 `LOADING`으로 남고 활성 판은 그대로다. 같은 입력으로 다시 돌리면 같은 조각·관계 수(멱등)
- 사람 확인 관계 옮기기: 이전 활성 판의 fits·prerequisite·covers 중 양 끝 ID가 새 판에도 있으면 `reviewed_by`·`reviewed_at`·`reason` 그대로 옮긴다. 끝이 없어진 관계는 옮기지 않고 다시 확인할 목록(C4 행 모양, decision 빈 칸)으로 출력한다. 끝은 있지만 본문(`content_hash`)이 바뀐 관계는 옮기되 다시 확인 권장 목록에도 넣는다(기준안)
- 제거: `RETIRED` 판만 관리 명령으로 지운다. 한 트랜잭션에서 관계 → 조각 → 판 행 순서. `ACTIVE`·`LOADING`은 지우지 않는다
- 조회는 `ACTIVE` 판만 읽는다(C5 코드 조회, #469). 벡터 검색 경로는 쓰지 않는다(팀 결정 2026-11-11)

### 4.6 추억 검색 (#563)

learning V20. `vector` 확장은 기존 bootstrap을 사용한다. NO ACTION FK이며 학생 삭제 시 `attempt`보다 먼저 삭제한다.

```mermaid
erDiagram
  memory_search_doc {
    uuid id PK
    uuid attempt_id FK,UK
    uuid student_id
    uuid theme_id FK
    date theme_week_start
    text content_text
    vector(1536) embedding "NULL 허용"
    varchar embedding_model "NULL 허용"
    varchar status "PENDING|PROCESSING|READY|FAILED"
    int retry_count
    timestamptz lease_until "NULL 허용"
    timestamptz created_at
    timestamptz embedded_at "NULL 허용"
  }
  attempt ||--o| memory_search_doc : indexes
  weekly_theme ||--o{ memory_search_doc : belongs
```

학습 완료 트랜잭션에서 EXTRA를 제외하고 시도당 한 행을 등록한다. 테마 제목·장면 대화(시도에 고정된 테마 버전 `attempt.theme_version_id`, 없으면 게시본·현재본, #930)·질문·최종 답변을 보존하며 정답 키는 포함하지 않는다. READY는 벡터·모델·생성 시각이 모두 있어야 한다. 재시도 횟수는 0 이상, PROCESSING은 리스가 필수다. 검색은 READY·본인·보유 액자·지난 주 조건과 모델 일치를 먼저 적용한다. 소규모 학생별 정확 검색이므로 HNSW는 추가하지 않는다. 질의 변환·하이브리드 검색(#679 설계, #682 구현)은 같은 범위에서 `content_text` ILIKE 키워드 검색과 `theme_week_start` 기간 필터를 더할 뿐이라 테이블·인덱스 변경이 없다(`pg_trgm` 미사용, 학생당 문서가 적어 필터 뒤 정확 탐색). 벡터 저장·검색은 MyBatis에서 문자열을 vector로 형변환하며 드라이버 의존성을 추가하지 않는다.

## 5. report_db

```mermaid
erDiagram
  weekly_report ||--o{ report_item : items
  report_item ||--o{ report_item_evidence : cites
  weekly_report ||--o{ report_file : files

  report_job_guard {
    uuid job_id PK "core 작업 논리 참조"
    uuid student_id "core 학생 논리 참조"
    varchar period_type "DAILY|WEEKLY"
    date period_from
    date period_to
    varchar(100) failure_reason "REPORT_NOT_CREATED"
    timestamptz created_at
  }

  report_deletion_guard {
    uuid student_id PK "core 논리 참조 · 삭제 장벽"
    varchar scope "PROFILE|RECORDS"
    timestamptz cutoff_at
    uuid deletion_request_id "core 논리 참조"
    varchar status "PENDING|COMPLETED"
    timestamptz updated_at
  }

  weekly_report {
    uuid id PK
    uuid job_id UK "core report_job"
    uuid student_id "core 논리 참조"
    varchar period_type "DAILY|WEEKLY"
    date period_from
    date period_to
    int revision "재생성 회차"
    varchar status "RUNNING|COMPLETED|FAILED"
    varchar state "NULL 허용 · OK|NO_RECORD|INSUFFICIENT_SAMPLE"
    text inclusion_rule "NULL 허용 · 포함 기준 (P06, P08)"
    text evening_question "NULL 허용"
    jsonb theme_summary "NULL 허용 · 주간 테마 요약"
    jsonb narrative "NULL 허용 · text, source, modelExplanation"
    jsonb verification "NULL 허용 · numbersMatched, quotesMatched, contentAllowed"
    jsonb versions "NULL 허용 · prompt, model"
    varchar failure_reason "NULL 허용"
    timestamptz created_at
    timestamptz generated_at "NULL 허용"
  }
  report_item {
    uuid id PK "evidence itemId"
    uuid report_id FK
    varchar item_type "METRIC|THINKING_TYPE|CHANGE|REFLECTION|QUOTE|PROBLEM|EXPLANATION"
    int seq
    jsonb payload "Metric, 유형 요약, 전후 변화 등"
    varchar state "OK|NO_RECORD|INSUFFICIENT_SAMPLE"
    boolean verified "숫자·인용 대조"
  }
  report_item_evidence {
    uuid id PK
    uuid item_id FK
    uuid attempt_id "learning 논리 참조"
    uuid answer_id "learning 논리 참조"
    int answer_version
  }
  report_file {
    uuid id PK
    uuid report_id FK
    varchar format "PDF|MD|HTML"
    varchar s3_key
    bigint size_bytes
    timestamptz created_at
  }
  outbox_event {
    uuid id PK
    varchar event_type
    varchar routing_key
    varchar subject
    jsonb payload
    timestamptz created_at
    timestamptz published_at "NULL 허용"
    int failure_count
    timestamptz next_attempt_at "NULL 허용"
    varchar(64) last_error_code "NULL 허용, 원문 없는 안전 오류 코드"
    timestamptz last_failed_at "NULL 허용"
    timestamptz quarantined_at "NULL 허용"
    int manual_retry_count
    timestamptz last_requeued_at "NULL 허용"
  }
  processed_event {
    uuid event_id PK
    varchar event_type
    timestamptz processed_at
  }
```

- #208 보존: worker가 1시간 주기로 90일 지난 발행 완료 `outbox_event`·`processed_event` 삭제(`EVENT_RETENTION_DAYS`). 미발행·격리(`published_at IS NULL`) 행과 `report_deletion_guard`는 유지
- `weekly_report.job_id` UK → 같은 `report.generate` 재전달 시 1회만 생성. 상태 전이 `RUNNING → COMPLETED|FAILED`와 `outbox_event(report.*)`를 같은 트랜잭션에 저장
- #152 관리자 재처리는 새 jobId로 다음 revision을 만든다. 원래 실패 행·기존 파일은 보존한다. 원작업↔재처리 연결은 core #47 소유이며 report DB에 교차 서비스 FK·원작업 컬럼을 추가하지 않는다. 연결 저장은 3.2.2.
- 재생성은 기존 행을 덮지 않고 `revision` 증가 행 추가, UK `(student_id, period_type, period_from, revision)` (기존 판 보존·최신판 기본 조회, P06). 학부모 요청 재생성은 리포트당 1회 → core `report_job(REGENERATE)` 건수로 확인
- 기록 없는 주·표본 부족 주는 `status = COMPLETED` + `state`로 구분, 생성 실패(`FAILED`)와 분리 (FN-RPT-11). state는 COMPLETED일 때만 NOT NULL (상태 다이어그램 4.2).
- `report_item` UK `(report_id, item_type, seq)`. 상세 응답(API 3.4)은 `item_type`별로 묶어 조립
- #479: `item_type=EXPLANATION`은 Alembic CHECK에 추가한다. `payload`는 `{attemptId, answerId, answerVersion, missionTitle, thinkingType, quote, text}`, `quote`는 null 허용, 근거 답변은 `report_item_evidence`에 연결하며 검사 통과분만 저장(`verified=true`). 리포트당 최대 3행이다. 상태(`INCLUDED`·`NOT_INCLUDED`·`NO_TARGET`)는 기존 `weekly_report.verification` JSONB의 `explanationState`에 보관한다. 이전 행은 값 없이 유지한다. 삭제는 기존 리포트 삭제(P09)에 포함하며 새 테이블·컬럼은 추가하지 않는다.
- `report_file` UK `(report_id, format)`. 다운로드는 `s3_key`로 presigned URL 발급 (FN-RPT-13)
- #55의 `20261027_02`는 `report_deletion_guard`를 추가한다. 삭제 중 생성·조회를 막고 완료 후에도 PROFILE·RECORDS 모두 생성을 차단한다. 최신 #45의 자동 학습 재개 금지와 일치시키며 재개는 별도 계약이 필요하다. 학생 UUID·삭제 요청 UUID·범위·시각·처리 상태만 남기며 원문·이름·리포트 내용은 저장하지 않는다.

### 5.1 report_job_guard (#132, `20261029_03`)

| 컬럼 | 제약/의미 |
|---|---|
| job_id | uuid PK, core 작업 논리 참조 |
| student_id | uuid NOT NULL, 학생별 삭제 인덱스 |
| period_type | varchar NOT NULL, DAILY·WEEKLY |
| period_from / period_to | date NOT NULL, DAILY는 하루, WEEKLY는 월~일 7일 |
| failure_reason | varchar(100) NOT NULL, REPORT_NOT_CREATED |
| created_at | timestamptz NOT NULL |

리포트 행 생성 전 실패의 재실행 차단 기록이다. 원문·이름·파일 경로는 저장하지 않는다. DLQ 수동 재전달의 상한이 없으므로 자동 TTL 없이 유지한다. 학생 PROFILE/RECORDS 삭제 완료 트랜잭션에서 이 기록도 제거하며 영구 `report_deletion_guard(COMPLETED)`가 이후 모든 생성을 차단한다. 삭제 표식이 완료된 학생에 복구 요청이 와도 job guard를 새로 만들지 않는다. 삭제 표식 제거/학습 재개는 이번 범위 밖이다. migration downgrade는 재실행 장벽을 없애므로 운영 중 임의 실행하지 않는다.

core report_job.report_id는 복구/삭제 실패에서 null을 허용한다. job_execution은 기존 attempt_no=1 upsert로 종료를 기록하며 동일 복구/늦은 이벤트가 이력을 늘리거나 종료를 되돌리지 않는다.

### 5.2 일일·주간 기간 분리 (#391)

`20261109_06`에서 nullable `period_type`·`theme_summary`와 guard의 기간 종류를 준비하고 기존 행을 WEEKLY로 채운다. `20261109_07`에서 NOT NULL·CHECK·UK와 목록 인덱스를 확정한다. SQL DEFAULT는 없다. 일일은 날짜가 같고 narrative·evening_question·theme_summary가 NULL이어야 한다.

재생성 UK는 `(student_id, period_type, period_from, revision)`이고 advisory lock은 `(student_id, period_type, period_from)` 단위다. `report_item.PROBLEM`은 문제별 사실을 보존하며 검증된 인용만 기존 evidence FK 구조로 연결한다. 목록은 종류별 최신 revision을 반환하고, 상세의 이전 판도 같은 종류에서만 찾는다. 파일 키·삭제 FK는 유지한다.

일일 데이터가 있는 DB의 downgrade는 실패시켜 임의 삭제·주간 revision 충돌을 막는다. 운영에서는 복원 계획 없이 되돌리지 않는다. core 스케줄(#390)과 learning 테마 요약(#385)은 별도 구현이다.

---

## 6. 인덱스

| DB | 테이블 | 인덱스 | 용도 |
|---|---|---|---|
| core | `student_device` | `(parent_user_id) WHERE revoked_at IS NULL` | 등록 기기 목록 |
| core | `student_device_child` | `(student_id)` | 삭제 시 매핑 정리 |
| core | `guardianship` | `(parent_user_id) WHERE status='LINKED'` | 요청마다 자녀 연결 확인 |
| core | `guardianship` | `(student_id) WHERE status='LINKED'` | 자녀당 현재 보호자 한 명 보장 (#289, UNIQUE) |
| core | `guardian_transfer` | `(student_id) WHERE status='PENDING'`, `(sender_id, created_at)`, `(recipient_id, created_at)` | 자녀당 대기 요청 하나(UNIQUE), 보내고 받은 요청 조회 (#289) |
| core | `conversation` | `(parent_user_id, student_id, created_at)` | 대화 목록 |
| core | `report_job` | `(student_id, period_type, period_from)`, `(status, created_at)` | 기간 종류별 리포트 작업 조회(P24), 관리자 작업 현황 |
| core | `job_execution` | `(job_type, job_id)` | 작업별 처리 이력 |
| core | `conversation_job_retry` | `(status, accepted_at)` | 관리자 대화 대기·중단 작업 조회 |
| core | `report_view` | `(report_id)`, `(user_id, viewed_at)` | 열람률 집계 |
| core | `notification` | `(user_id, read_at, created_at)` | 읽지 않은 알림 |
| core | `correction` | `(error_report_id) WHERE request_key IS NOT NULL` | 신고당 요청 키 정정 1건(UNIQUE `uq_correction_report_request`, V16) |
| core | `payment` | `(status, updated_at)` | `CONFIRMING` 재조회, 결제 운영 조회 |
| core | `payment_charge_attempt` | `(status, updated_at)` | 진행 중 시도 조회 복구 (`ix_charge_recovery`, V15). 주문당 진행·승인 시도 1건 부분 UK는 3.4 |
| core | `memory_book_job` | `(student_id, theme_id, week_start) WHERE status='QUEUED'` | 같은 회차를 만드는 중인 작업은 자녀당 하나 (UNIQUE `uq_memory_book_job_queued_round`, V57) |
| core | `memory_book_download` | `(book_id)` | 그림책별 받기 기록 (`ix_memory_book_download_book`, V57) |
| core | `payment_premium_usage` | `(student_id, created_at, status)` | 환불 판정 프리미엄 사용 확인·대화 하루 한도 집계 (`ix_payment_usage_refund`, V15·#225) |
| core | `subscription` | `(next_billing_date) WHERE auto_renew` | 정기 청구 대상 |
| core | `mission_daily_usage` | `(student_id, usage_date)`, `(student_id, mission_id, created_at)` | 무료 추가 문제(`EXTRA` 재활성 때) 하루 건수, 한도 뒤 같은 미션 이어하기 확인 (#387 V34, #485 뒤 무료 `EXTRA`만) |
| core | `memory_daily_usage` | `(student_id, kind, usage_date)` | 추억 검색·설명 종류별 KST 하루 건수 (#566 V46, P27) |
| core | `auth_session` | `(user_id)` | 사용자별 세션 폐기 |
| core | `auth_session` | `(parent_session_id) WHERE parent_session_id IS NOT NULL` | 잠금 해제·재로그인 시 동석 학생 세션 폐기 (V24) |
| core | `refresh_token` | `(session_id)` | 세션별 토큰 폐기·재사용 탐지 |
| core | `llm_usage` | `(occurred_at, call_type)` | 사용량·비용 집계 |
| core | `outbox_event` | `(subject, created_at, id) WHERE published_at IS NULL`, `(published_at) WHERE published_at IS NOT NULL` | subject별 선두·발행 순서 및 재시도 대상(#243), 보존 기간 정리 |
| core | `processed_event` | `(processed_at)` | 보존 기간 정리 |
| core | `reward_point_ledger` | `(student_id, created_at)` | 포인트 내역·반응 하루 상한 집계 (#389) |
| core | `room_decor_spot` | `(student_id, surface, cell_col, cell_row)` | PK: 학생별 배치 조회·같은 기준 칸 중복 방지 (#723 V51), color NULL 또는 형식 CHECK (#758 V52), 추가 인덱스 없음 |
| core | `student_room_decor` | `(student_id, look_item_id)` | 방 소품 아이템별 보유 개수·8개 상한 확인 (#704 V50) |
| core | `model_loading_report` | `(pod_id, reported_at)`, `(reported_at)` | Pod별 최근 보고(`reported_at DESC`)·보고 만료 판정 (#370, V37) |
| core | `event_log` | `(received_at)`, `(event_type, event_time)` | 보존 기간 정리, 유형·기간별 추적 |
| learning | `mission` | `(status, sort_order)`, `mission_version (thinking_type, grade_min, grade_max)` | 학년·유형별 공개 미션 목록 |
| learning | `attempt` | `(student_id, started_at)`, `(student_id, theme_week_start)` | 기간별 기록 조회 (대시보드·에이전트·리포트), 학생의 그 주 테마 시도(요일 상태·완주·주간 요약, #385) |
| learning | `weekly_theme` | `(grade, week_start) WHERE status = 'PUBLISHED'`, `(grade, status, week_start)` | 학년·주당 게시 1개(UNIQUE), 이번 주 테마 해석·관리자 목록 (#385, 학년 기준 #438 V16) |
| learning | `theme_draft` | `(grade, week_start) WHERE source = 'AUTO'`, `(status, created_at)`, `(family_root_id, created_at)`, `(grade, planned_week) WHERE planned_week IS NOT NULL` | 학년·생성 주당 자동 초안 1개(UNIQUE), 생성 작업 점유, 장면 버전 이력, 학년·편성 주당 후보 1개(UNIQUE) |
| learning | `theme_draft_scene_selection` | `(root_id, scene)` | 최초 초안의 장면별 선택 1건(PK) |
| learning | `theme_draft_scene_note` | `(version_id, scene)` | 생성 버전의 장면별 별표와 메모 1건(PK) |
| learning | `answer` | `(attempt_id, submitted_at)` | 시도 타임라인 |
| learning | `answer` | `(followup_id) WHERE followup_id IS NOT NULL` | 최근 되묻기에 이미 답했는지 확인·되묻기 삭제 때 FK 검사 (#775 V22) |
| learning | `followup` | `(attempt_id, created_at)` | 시도의 최근 되묻기·학습 기록 목록의 되묻기 받음 여부 (#775 V22). 판정당 1개는 UK `(judgment_id)` |
| learning | `hint_usage` | `(attempt_id, opened_at)` | 학습 기록 목록의 첫 답변 전 생각 열기 여부·리포트용 열람 시각 (#775 V22) |
| learning | `judgment` | `(process_status, lease_until)` | 고착 `RUNNING` 탐지 |
| learning | `mission_draft` | `(status, created_at)` | 초안 목록(상태 필터·최근 요청 순)·생성 작업 점유 (#353) |
| learning | `community_post` | `(mission_id, status)` | 미션별 공개 공유물 목록 (#386, V13) |
| learning | `expression_review` | `(answer_id, source)`, `(label, created_at)`, `(labeled_at) WHERE label IS NOT NULL` | 답변·출처당 1행(UK), 라벨 없는 검토 목록(오래된 순), 재학습 새 라벨 수·내보내기 (#727, V24) |
| learning | `memory_search_doc` | `(status, lease_until)` | 선점·리스 복구 (#563) |
| learning | `memory_search_doc` | `(student_id, theme_week_start)` | 학생별 회차 검색 (#563) |
| learning | `theme_frame` | `(student_id, theme_week_start)` | 앨범 목록(최근 회차순)·보유 확인 (#559, V19). 회차당 1개는 UK `(student_id, theme_id, theme_week_start)` |
| learning | `community_reaction` | `(student_id, created_at)` | 학생 삭제 때 남긴 반응 정리 (#386, V13) |
| learning | `processed_event` | `(processed_at)` | 보존 기간 정리 |
| learning | `knowledge_dataset` | `(status) WHERE status = 'ACTIVE'` | 활성 판 하나(UNIQUE, #466 V14) |
| learning | `knowledge_chunk` | `(dataset_version, kind, subject)` | 판·종류·교과 거르기(성취기준·생각 유형 코드 조회 #469). GIN은 4.5 |
| report | `weekly_report` | `(student_id, period_type, status, period_from)` | 자녀별 리포트 목록 |
| report | `report_job_guard` | `(student_id)` | 학생 삭제 때 차단 기록 정리 (#132, `20261029_03`) |
| report | `outbox_event` | `(created_at) WHERE published_at IS NULL`, `(subject, created_at, id) WHERE published_at IS NULL`, `(published_at) WHERE published_at IS NOT NULL` | 학생별 선두·발행 순서 및 재시도 대상, 보존 기간 정리 |
| report | `processed_event` | `(processed_at)` | 보존 기간 정리 |

---

## 7. 확인 필요 가정
- PG 거래 대조(FN-ADM-15): 조회 시 PG API와 계산, 결과 테이블 없음

## 8. 마이그레이션 원칙

- 버전: core Flyway V1~V9·V12~V62(V10·V11 결번, V62 `conversation_message_rating` #1175), learning Flyway V1~V27, report Alembic `20261026_01`·`20261027_02`·`20261029_03`·`20261030_04`·`20261102_05`·`20261109_06`·`20261109_07`·`20261110_08`. 현재 115개 테이블·1004개 컬럼(core 65/561, learning 42/377, report 8/66, 2026-12-04 `verify_db_schema.erd_contract()`로 다시 센 ERD Mermaid 집계이며 `scripts/verify_db_schema.py`가 실제 DB와 대조). learning V14(#466)는 pgvector `vector` 확장이 있어야 함(V17이 임베딩 칸을 지웠지만 V14를 처음부터 적용할 때 필요)(관리자 bootstrap, [DB 개발 가이드 8.7](../report/db-dev-guide.md#87-learning_db-vector-확장-466)). 결정 경위는 [DB 스키마 보고서](../report/db-dev-guide.md)
- 이미 적용된 버전은 수정하지 않음(주석 포함, 체크섬 보존). V10·V11 결번
- 상태 CHECK는 각 컬럼에 명시한 값 전체에 적용. NOT_STARTED(시도 미생성)·SAVED(초안 조회 응답)·PROCESSING·조회 FAILED는 API 표현이라 DB 상태로 추가하지 않음
- NULL 허용 컬럼은 위 Mermaid에 표시. nullable UNIQUE는 PostgreSQL 기본 NULLS DISTINCT
- FK는 같은 DB 내부만 연결. 다중 참조의 소속 일치·공개 조건·환불 합계 검사는 서비스 검증. 순환 참조는 같은 마이그레이션에서 테이블을 모두 만든 뒤 FK 추가(자동 삭제 설정 아님)
- 정책 변경으로 기존 데이터 정비가 필요하면 준비 버전(nullable 추가·제약 제거)과 최종 버전(정비 검사 후 NOT NULL·CHECK)으로 나누고, 기존 값을 임의 변환하지 않음(core V6~V7, learning V4~V5·V11~V12·V15~V16). learning V15~V16(#438)의 학년군 → 학년 변환은 담당자 결정(학년별 테마)에 따른 정해진 대응(`G3_4` → `G3`·`G4`, `G5_6` → `G5`·`G6` 복사)이다. 실제 학생 답안·수집본은 마이그레이션에 넣지 않음
