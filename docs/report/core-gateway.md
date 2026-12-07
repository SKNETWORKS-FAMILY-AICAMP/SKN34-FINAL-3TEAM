# core 서비스: 학습 프록시·SSE·대시보드·알림·분석 대화·이벤트·포인트·신고·결제

계약은 [API 명세](../design/api-spec.md) 1.4·2.2·2.3·2.7·3.2, 구조는 [아키텍처](../design/architecture.md) 1.3·1.6.

## 1. 학생 미션 공개 API·멱등성 (#38)

- 공개 미션·시도 경로를 learning 내부 경로로 전달. 업무 검증·DB 조회는 learning 소유, core는 검증된 STUDENT 컨텍스트만 사용
- 학생 학년·시연 여부는 `StudentLearningContextService`(core 소유 `grade`·`is_demo` 조회)로 정해 `grade`·`demo` 쿼리로 전달. 공개 쿼리·위조 헤더는 근거로 쓰지 않음(미션 조회·시도 시작 공통)
- 서킷: Resilience4j(production 의존성) 최근 20건·최소 20건·실패율 50%·차단 30초·half-open 1건. 전송 오류·5xx만 실패로 집계, 4xx는 정상 HTTP 결과. HTTP 자동 재시도 없음. 일반 JSON 연결 2초·응답 30초
- 멱등성: 기존 `idempotency_record`만 사용. PostgreSQL 세션 advisory lock과 같은 auto-commit 연결에서 레코드를 읽고 쓰므로 이 Repository만 JDBC 사용. HTTP 동안 연결 1개를 보유하고 트랜잭션은 없음(풀 크기와 HTTP 타임아웃이 동시 처리 상한)
  - 동시 재요청 409 + `Retry-After`, 같은 계정의 경로·학생·본문 불일치 422
  - 확정 응답은 원문·필수 헤더·상태를 보관. 미확정·5xx·전송 실패는 같은 키로 learning 재호출. core 저장 실패는 503(learning 성공을 성공으로 가장하지 않음)
  - learning이 키의 UK·본문 대조·최초 응답 재구성·답변/판정 원자적 저장을 제공해야 두 DB 사이 중복 생성이 없음(core TTL 24시간 이후에도 learning UK 유지)
- 시도 상세(#195): core 공개 `GET /attempts/{attemptId}`는 `Cache-Control: no-store`, 웹도 상세·제출·마무리·돌아보기 후 재조회에 `cache: 'no-store'`. 초안 버전은 피드백·마무리·돌아보기 상태의 버전이 아니라서 상세 표현의 HTTP 캐시 검증자(ETag)로 쓰면 304로 상태 변경을 놓침. 초안 ETag/If-Match·409 계약은 그대로
- 일일 한도(P13): PostgreSQL `mission_daily_usage`로 집계(#387, 13절). 2026-11-10 개정(#485, 18절) 뒤에는 무료 테마 문제를 세지 않고 무료 상품에서 다시 켠 무료 `EXTRA`만 셈

## 2. 피드백 SSE (#39)

- 피드백 조합은 #38의 `LearningProxyService`·`LearningClient`를 그대로 쓰고 read timeout만 80초. `SseEmitters`는 virtual task·15초 heartbeat·90초 연결·정리만 담당, 전송 실패·종료 콜백은 heartbeat만 취소(learning 작업 유지). 사용자 컨텍스트는 명시적으로 전달·정리
- learning DONE(HELD 포함) → `result`, RUNNING → `status`, learning 오류 → `error`, 이후 `done`. core는 판정 전이·리스·실패 재실행 캐시를 구현하지 않음
- 서킷 분리: 일반 JSON은 `learning-json`, 피드백은 `learning-feedback`. 전송 실패·시간 초과·계약된 Problem Details가 아닌 5xx만 실패로 셈. `application/problem+json`에 비어 있지 않은 `code`가 있으면 업무 실패(`error` 이벤트)로 전달하고 서킷 실패로 다시 세지 않음(learning의 AI 서킷과 이중 차단 방지)
- 전송·종료 상호 배제는 `ReentrantLock`(synchronized 안의 블로킹 전송이 virtual thread carrier를 고정하지 않도록, JFR `jdk.VirtualThreadPinned`로 확인)
- 스트림 시작 전 인증 DB 실패는 `PublicAuthFilter`의 503 `AUTH_UNAVAILABLE`
- 종료 예산: preStop + Spring/Tomcat 종료 + executor 85초·timer 5초 + 여유보다 긴 `terminationGracePeriodSeconds` 필요. 앱 chart의 local core는 `terminationGracePeriodSeconds: 180`(`environments/local/core-service.yaml`). 실제 롤링 종료 검증은 미실시

## 3. 학생·학부모 대시보드 (#40)

- 공개 조회 7개(학생 home·attempts·thinking-activities, 학부모 summary·thinking-types·attempts·상세)는 `LearningRecordService` → `LearningRecordClient` → `LearningClient`(`learning-json` 서킷·내부 인증 재사용). 현재 연결·ACTIVE·동의 검사 후 하위 scope를 자녀 하나로 줄이고 finally 복원
- 기간: 둘 다 생략하면 KST 오늘 포함 최근 7일, 한쪽만은 400(웹 목업의 고정 날짜는 운영 기본값 아님). 상세도 같은 기간을 받지만 원문은 시도 전체 이력
- 학생 home: learning `records/.../home`의 resume는 초안 없이 식별만, core가 학생 전용 `/internal/attempts/{id}`로 본인 초안을 조합(두 번째 조회 실패도 홈 실패). 이어할 시도 선택은 learning 소유
- 학부모 상세: Attempt 최상위 필드 유지 + `state`·`period`, draft·중첩 memo는 성공·오류 JSON 모두에서 제거. Metric 소수는 BigDecimal로 읽어 정밀도 유지
- 내부 records 식별자는 `studentId`로 통일하고 core가 학부모 공개 응답의 `childId`로 바꿈
- 공급자 성공 응답이 JSON·식별자·필수 봉투 계약을 어기면 502 `LEARNING_CONTRACT_INVALID`. 공급자 오류는 `NO_RECORD`로 바꾸지 않고 core는 건수·비율·state를 계산하지 않음
- CI 연결 풀: 여러 캐시된 Spring 테스트 컨텍스트가 같은 PostgreSQL을 공유해 `too many clients`가 발생 → 테스트 전용 `maximum-pool-size=5`, `minimum-idle=0`

## 4. 앱 내 알림 (#44)

- Redis 연결은 Boot 표준 `spring.data.redis`(`REDIS_HOST`·`REDIS_PORT`·`REDIS_PASSWORD`), 채널 `core:notifications:v1`(학생 기기 페어링 키와 무관)
- 학생 세션은 보호자 계정 ID를 공유하므로 알림·설정 API 전체 금지
- 리포트 종료 전이(`ReportJobFinished`)와 같은 트랜잭션에서 저장. `processed_event`·상태 전이·notification UK가 재전달 중복을 막음. 실패는 독립 유형 `REPORT_FAILED`
- 커밋 후 Pub/Sub 발행, 실패는 `FAILED`(`REDIS_PUBLISH_FAILED`)로만 기록하고 리포트 상태를 되돌리지 않음. 발행 성공은 브라우저 전달 보장이 아님. 재시도 큐 없음
- 유실 복구는 SSE `ready` 후 목록 재조회와 주기적 동기화(Last-Event-ID replay 없음)
- 마이그레이션: 알림 유형 CHECK 확장은 V12
- 남은 연결: 학생 PIN 잠금·새 기기 알림 정책, 웹이 알림 링크(`/parent/report?childId&reportId`)로 자녀·상세를 자동 선택하는 처리

## 5. 분석 대화 계약 (#41·#167)

계약 원본은 [API 명세](../design/api-spec.md) 5.10, 저장 규칙은 [ERD](../design/erd.md) 3.2.1.

- core가 conversation/message/evidence UUID 생성, AI messageId는 신뢰하지 않음
- 기본 기간은 Asia/Seoul 오늘 포함 7일. scope를 본문에 명시하면 해당 범위에 대한 사용자 확인으로 취급. 자녀 변경은 새 대화, 기간 변경은 `scope.changed=true`. 이력은 정확히 같은 자녀·기간의 완료 메시지 최근 10쌍(20 turn `{role,text}`)만 전달, 질문 1,000자
- P25(#392): 일일 리포트에서 만든 대화는 리포트 ID·판을 저장해 그날로 고정하고, 메시지마다 core가 report에서 그 판을 읽어 ai 요청에 넣는다(범위 변경 없음, 다른 날은 새 대화)
- SSE `status → delta* → result | clarification | error → done`. delta는 저장하지 않음. result는 scope 일치·verification 플래그 true·source 및 근거 식별자 형식을 검사(숫자/인용 대조·TEMPLATE 생성은 AI 책임). `verification.contentAllowed`가 명시되어 false/잘못된 형식이면 확정하지 않음(값이 없는 기존 두 플래그 계약은 보존). done 이후 DB 확정 후 공개. EOF·잘못된 순서·중복 terminal은 실패
- clarification은 AI `{reason,message,current,options?}`를 공개 `{question,options,reason,current}`로 변환. options는 ai가 `DIFFERENT_PERIOD`에서 질문한 기간을 날짜로 정한 경우의 그 기간 하나뿐이고(#1123), 자녀가 current와 다르거나 다른 reason에 options가 오면 `AI_INVALID_RESPONSE`. 다른 자녀 선택지는 만들지 않음
- AI의 answerVersion이 null이면 현재 learning 응답의 실제 버전 사용(ID/기간 검사 유지). 시작일 이전 최초 답변은 evidence의 학생/시도/답변/버전·종료일 검증 뒤 해당 시도가 기간별 attempts 목록에 실제 포함되는지 확인
- 시간: 첫 AI 이벤트 20초, 전체 120초(heartbeat 15초는 첫 응답에 포함하지 않음). 연결 종료·권한 소실·삭제·시간 초과 시 HTTP body를 닫고 작업 thread를 interrupt. 실패는 같은 message 행 FAILED, retry_count로 시도 fencing. 저장 확정 이후 연결 종료는 완료 메시지를 FAILED로 되돌리지 않음
- 보호자 계정 → 학생 → 대화 잠금으로 시작/확정/취소 직렬화, 동시에 하나의 RUNNING만. 삭제된 행은 UPDATE만 하므로 재생성하지 않음. 원문 전송은 emitter lock → DB 잠금 순서로 삭제와 직렬화, 외부 AI/learning HTTP는 트랜잭션 밖
- 사용 한도: 대화 생성은 권한/0 한도 확인만, 새 질문·재시도마다 AI 호출 직전 차감. 실패·취소·clarification도 차감, AI 호출 전 거부는 차감하지 않음. 저장은 `payment_premium_usage` KST 일자 집계(6장 #225)
- 권한 공급: `conversation.service.AnalysisEntitlementProvider` 포트(`entitlement(parentId, childId)` → productId·dailyConversations·validUntil)는 payment 구현(24.5). 미연결·음수·누락·만료는 503 `PAYMENT_ENTITLEMENT_UNAVAILABLE`, `conversationEnabled=false`(환불 진행 포함)는 한도와 무관하게 차단
- 내부 AI 호출 `POST /internal/analysis/stream {conversationId,messageId,question,scope:{studentId,from,to},history}`. 내부 토큰·검증된 PARENT context를 InternalRestClientFactory로 전달하고 studentScope는 대상 하나로 축소. 내부 result scope는 studentId, 공개 응답은 childId
- 근거는 ID만 저장. `LearningRecordService`로 `/internal/records/evidence?answerIds=...`를 조회하며 현재 권한/삭제/ID 재검사. 삭제된 근거는 `available:false`만 표시하고 다른 원문으로 대체하지 않음
- 대화 목록은 본인·현재 연결 자녀의 최신 100개(답변 본문 없음), 상세는 소유 conversationId로. 구독 만료 후에도 소유/연결/동의가 유효하면 저장된 이력 조회 가능, 신규 분석은 상품 권한 재검사
- TEMPLATE fallback.reason은 COMPLETED 행 failure_code에 보존하고 공개 실패 코드는 FAILED에서만 노출
- 하위 호출 서킷(#167): AI 전체 스트림 집계. OPEN은 기존 AI_UNAVAILABLE/FAILED, 사용자 취소·core 소비자 실패는 집계 제외, 차감은 보존. 최근/최소 20건·실패율 50%·30초 차단·half-open 1건
- 재현: `scripts/verify_analysis_evidence.py`(실제 core·learning JAR로 근거 조회·타 보호자 404·위조 messageId 404·학생 범위 위조 403·삭제 후 `available:false` 확인)

- 정정 안내(#244): 대화 상세의 답변별 `correctionNotice`. 기록과 판단은 21절 「정정 영향 판정과 표시」

## 6. Redis 사용 필요성과 PostgreSQL 대체 비교 (#210)

10/29 [멘토링](planning.md#1-1029-오프라인-멘토링-결정후속)의 재검토 권고에 따라 core의 Redis 사용처와 PostgreSQL 대체안을 비교했다. 부하·비용 수치는 실측이 없어 추정이다.

### 사용처와 장애 시 동작

| 사용처 | Redis가 보장하는 성질 | Redis 장애 시 |
|---|---|---|
| 학생 기기 페어링 코드 | 해시 키 `SET NX`·10분 TTL, Lua `GET`+`DEL` 1회 소비 | 503 `STUDENT_AUTH_UNAVAILABLE`. 등록된 기기의 프로필·PIN 로그인은 DB만 써서 영향 없음 |
| 기기 등록·페어링 발급 rate limit | Lua `INCR` 후 첫 증가에만 `EXPIRE 600`(10분 고정 창, 기본 20회) | 위와 같은 503 |
| 학부모 아이디·비밀번호 가입 IP 한도(#415) | 키 `auth:parent-signup:ip:{IP}`, Lua `INCR` 후 첫 증가에만 `PEXPIRE`(고정 창, 기본 10분 5회: `AUTH_SIGNUP_LIMIT_PER_IP`·`AUTH_SIGNUP_LIMIT_WINDOW`). 넘으면 429 `SIGNUP_RATE_LIMITED` | 503 `SIGNUP_UNAVAILABLE`(가입만 막힘) |
| 관리자·학부모 비밀번호 로그인 IP 한도(#1054) | 키 `auth:password-login:ip:{IP}` 집합, Lua로 `SCARD` 비교와 `SADD` 예약을 한 번에, 첫 예약에만 `PEXPIRE`(기본 15분 4건: `AUTH_LOGIN_LIMIT_PER_IP`·`AUTH_LOGIN_LIMIT_WINDOW`). 성공하면 예약을 돌려줘 실패·처리 중 요청만 셈. 넘으면 429 `LOGIN_RATE_LIMITED` | 503 `LOGIN_UNAVAILABLE`(비밀번호 로그인만 막힘. Google 로그인·학생 PIN 로그인은 영향 없음) |
| 알림 다중 레플리카 SSE 중계 | 채널 `core:notifications:v1` fan-out(at-most-once), 커밋 후 발행 | 알림 `FAILED`·`REDIS_PUBLISH_FAILED`. 알림 행·리포트 상태는 유지, 목록 재조회로 복구 |
| 분석 대화 일일 사용량·관리자 재처리 표식 | (#225로 PostgreSQL 이전) | 영향 없음 |

- 운영 코드의 Redis 접근은 위 다섯 용도(페어링 코드·기기 등록 한도·가입 IP 한도·비밀번호 로그인 IP 한도·알림 중계)뿐이고 **조회 캐시로는 쓰지 않는다**. learning·ai·scoring·report는 Redis를 쓰지 않는다
- readiness 그룹은 `readinessState,db,rabbit`이라 Redis 장애 시 Pod는 Ready를 유지하고 기능별로만 503
- Redis는 EKS `platform` namespace의 StatefulSet(replicas 1) + EBS PVC. 금액보다 운영 항목(이미지 갱신·AOF·Secret·NetworkPolicy·관측)이 비용

### 선택지와 결정

| 선택지 | 내용 | 판단 |
|---|---|---|
| A. 전부 유지 | 미션 한도도 Redis로 구현 | 분석 사용량과 DB 트랜잭션 불일치·재처리 표식 제약이 남음 |
| **B. 부분 대체** | 분석 사용량·재처리 표식(+미션 한도 신규)은 PostgreSQL, 페어링·rate limit·알림 중계는 Redis | **채택(2026-11-02, 담당자)** |
| C. 전부 대체 | 위 대체 + 알림을 `LISTEN/NOTIFY`로 | 알림 리스너 직접 구현·다중 레플리카 재검증 필요, 비인증 경로의 DB 쓰기 |

결정 기준: "DB 저장과 함께 커밋·롤백되어야 하는 값은 PostgreSQL, 짧은 수명 값과 레플리카 간 fan-out은 Redis".

- 분석 사용량은 이미 보호자·학생 행 잠금 트랜잭션 안에서 차감되므로 PostgreSQL로 옮기면 롤백 불일치와 분산 원자성 제약이 함께 사라짐
- 페어링·rate limit은 TTL·짧은 수명 데이터라 Redis가 자연스럽고, 남용 트래픽을 RDS 쓰기로 옮기지 않음
- 알림을 `LISTEN/NOTIFY`로 바꾸면 풀 밖 전용 연결·재연결·재`LISTEN`을 직접 구현해야 하고 유실 특성은 같아 이득이 없음. 연결을 다중화하는 프록시(PgBouncer transaction pooling·RDS Proxy)를 도입하면 제약이 됨
- 운영 항목 축소가 우선이 되면 C를 다시 검토(알림 리스너 구현·다중 레플리카 검증을 먼저 별도 이슈로)
- 미션 일일 한도는 PostgreSQL `mission_daily_usage`로 구현(#387, 13절). #485 뒤에는 무료 `EXTRA`를 다시 켤 때만 사용(18절)

### 분석 대화 사용량 DB 이관 구현 (#225)

새 테이블 없이 **기존 결제 사용 이력 `payment_premium_usage` 집계**로 구현했다. 유료 구독의 분석 시도는 이미 같은 트랜잭션에서 `CONVERSATION` 행을 남기므로 그 행 수가 일 사용량이다. 무료 상품은 분석 대화 0회(P13)라 기존 0 한도 차단으로 처리된다.

- 한도 판정: `ProductEntitlementService.reserve`가 보호자 잠금 안에서 오늘(KST 0시) `CONVERSATION`·`RESERVED/USED` 행 수가 `limits.dailyConversations` 이상이면 `429 USAGE_LIMIT_REACHED`
- `AnalysisUsageService.consume(parent, child, source)` 하나가 0 한도·유효기간 확인 후 provider에 기록. 메시지 저장 전 1회 호출(리포트 설정 제안 #209도 같음)
- 관리자 재시도는 영속 요청 ID(`conversation_job_retry.id`)를 source ID로 `consume`. 이미 기록된 source는 `UNIQUE(kind, source_id)`의 기존 행을 재사용해 추가 차감이 없음
- 차감 정책은 그대로: 새 질문·재시도마다 1회, 실패·취소·clarification도 차감, AI 호출 전 거부는 차감하지 않음
- 차감 행은 메시지 저장·실행 선점과 같은 트랜잭션이라 함께 롤백. 집계는 자녀 기준이며 같은 날 구독이 바뀌어도 합산
- `ANALYSIS_USAGE_UNAVAILABLE`은 더는 발생하지 않음. 과거 작업 실행 기록 표시를 위해 `admin/domain/Operations.kt`의 안전 코드 목록에는 남김
- 관리자 재실행 130초 만료는 실행 만료(대화 RUNNING 고착 판정과 같은 값)로 유지
- 프리미엄 피드백 50회 한도(P13)는 미구현
- 테스트: `AnalysisUsageContractTest`, `ConversationPaymentIntegrationTest`(30개 동시 접수 중 한도만큼만 차감), `AdminConversationRetryTest`

## 7. 관리자 대화 재처리 시각 출처 통일 (#286)

`ck_conversation_job_retry_order`(V19, `started_at >= accepted_at`) 위반이 간헐적으로 났다. `accepted_at`은 앱 `Instant.now()`, `started_at`·`finished_at`은 DB `CURRENT_TIMESTAMP`라 앱 시계가 앞서면 순서가 역전됐다. DB 시계로 통일했다(V19 CHECK·기존 마이그레이션 불변).

- 접수 `insert`의 `accepted_at`을 매퍼에서 DB `CURRENT_TIMESTAMP`로 기록. 202 응답은 접수 직후 다시 읽은 행이라 이미 DB 값
- 선점 전 만료 판정도 앱 시각 비교에서 매퍼 `claimable`(`claim` UPDATE와 같은 조건·같은 트랜잭션 시각)로 변경. 130초 경계 근처에서 앱 판정 "유효"·DB `claim` "만료"로 갈리면 사용량 차감을 지난 뒤 트랜잭션 전체가 롤백되던 문제 제거
- 회귀 테스트: `AdminConversationRetryTest`(앱 시각이 DB보다 5초 앞선 행, DB 기준 131초 지난 요청은 선점되지 않음)

## 8. 리포트용 학생 별명 내부 조회 (#119)

`GET /internal/students/{studentId}/profile` → `200 {studentId, nickname}`, `Cache-Control: no-store`. 2026-11-10 #479(20절)로 응답에 `grade`가 더해져 지금은 `{studentId, nickname, grade}`다. 호출자는 report-worker([report](report.md) 10장).

| 조건 | HTTP / code |
|---|---|
| 내부 토큰 누락·불일치, Bearer만 전달 | 401 UNAUTHENTICATED |
| SYSTEM 외·역할 누락·학생 scope 누락/불일치 | 403 FORBIDDEN |
| 잘못된 UUID (유효 내부 토큰 사용) | 400 VALIDATION_FAILED |
| 미존재·ACTIVE 외 상태 | 404 NOT_FOUND |
| 예상하지 못한 조회 실패 | 500 INTERNAL_ERROR |

- 비활성이라는 이유로 임의 INACTIVE enum을 만들지 않으며 삭제 진행·완료 모두 404(RECORDS 완료 뒤에도 DELETION_REQUESTED 유지하는 #45 정책)
- `InternalAuthFilter` → `InternalStudentProfileController` → `InternalStudentProfileService` → `ChildManagementRepository.profile`. 서비스가 SYSTEM 확인 후 `UserContext.requireStudent`로 scope 검사. 기존 LinkedStudent 전체를 노출하지 않고 전용 DTO로 studentId·nickname만. 별명·토큰·학생 UUID를 로그에 남기지 않음
- report는 403·404를 생성 실패로 처리하고 UUID·빈 문자열·임의 별명으로 대체하지 않음. AI 요청 전 별명 가림은 report `NarrativeGenerator.scrub`

## 9. RabbitMQ 발행·소비 기록 (#208)

10/29 멘토링 의견에 따라 "이 메시지가 발행됐는지, 브로커를 거쳤는지, 누가 처리했는지"를 PostgreSQL에서 조회하도록 보완(11/1 결정). 기존 `outbox_event` + 작업 상태 + #131·#132 복구가 이미 재발행 역할을 하므로 작업 테이블에 컬럼을 추가하지 않고, 빠진 "통합 조회"와 "보존 정책"만 추가.

| 메시지 | 생산 → 소비 | 발행 기록 | 브로커 전달 | 소비 기록 |
|---|---|---|---|---|
| report.generate | core → report | core outbox_event | event_log | core report_job 상태, report weekly_report.job_id |
| report.started/completed/failed | report → core | report outbox_event (실패·격리 포함) | event_log | core processed_event |
| student.deleted | core → learning·report | core outbox_event | event_log | learning·report processed_event, core 완료 보고 행 |
| model.version.activated | core → ai·scoring 모든 Pod | core outbox_event | event_log | 기록 없음 (아래 4) |
| llm.usage.recorded | ai·scoring → core | 없음 | event_log | core llm_usage(event_id) |

1. **core 감사 큐 + `event_log`**: 큐 `core.event.audit`(재시도 1·5·15분, DLQ 포함)을 업무 routing key마다 바인딩. `EventAuditConsumer`가 봉투의 id·type·source·subject·time과 수신 시각만 저장(payload·원문 미저장), 같은 id는 `ON CONFLICT DO NOTHING`
2. **`#` 와일드카드 미사용**: report 발행자는 `mandatory=True`로 unroutable 메시지를 실패로 보고 #131 재시도·격리를 적용하는데, `#`에 바인딩하면 잘못된 routing key도 성공으로 처리됨. 업무 바인딩 키마다 감사 바인딩이 있는지 `RabbitDefinitionsTest`가 검사
3. **ai·scoring DB 신설 안 함**: 브로커에 도달한 발행은 event_log에 남고, 브로커 미연결·발행 실패 건은 서비스 로그(`이벤트 발행 실패`)로만 확인
4. **model.version.activated 소비는 예외**: 모든 Pod가 임시 큐로 받아 메모리 버전을 교체하며 DB가 없음. 기동·재연결 때 core snapshot 재조회로 누락을 복구하고 적용 전 readiness false
5. **보존 90일**: 발행 완료 `outbox_event`, `processed_event`, `event_log`를 90일 뒤 1시간 주기로 삭제(미발행·격리 outbox 행, `llm_usage`·`job_execution`은 유지). core `EventRetentionCleanup`, learning `ProcessedEventCleanupScheduler` → `ProcessedEventCleanupService`(`deleted_student` 유지), report worker cleanup 루프 `deletion/service.py` `prune_event_records`(`report_deletion_guard` 유지). 설정 `app.messaging.event-retention-days`·`EVENT_RETENTION_DAYS`(기본 90). 조건부 DELETE라 ShedLock 없음
6. **학생 식별자**: event_log.subject에 학생 UUID가 들어갈 수 있으나 payload·원문은 없음. 학생 삭제 시 즉시 지우지 않고 90일 보존 후 삭제

- 마이그레이션: core `V20__event_log_and_retention.sql`, learning `V8__processed_event_retention_index.sql`, report Alembic `20261102_05`(정리용 인덱스). RabbitMQ `definitions.json`에 큐 5개·바인딩 8개 추가(기존 환경은 definitions 재적용 필요), 관리자 큐 현황은 30개 큐
- 남은 누락: ai·scoring 발행 실패 건은 PostgreSQL에 남지 않음(서비스 로그로 확인, 11절). core outbox 실패 횟수·오류 코드·격리는 #243에서 보완(11절)

```sql
-- 특정 이벤트의 발행(core)·브로커 전달·core 소비
SELECT l.event_id, l.event_type, l.source, l.event_time, l.received_at,
       o.published_at, p.processed_at, u.occurred_at AS usage_occurred_at
FROM event_log l
LEFT JOIN outbox_event o ON o.id = l.event_id
LEFT JOIN processed_event p ON p.event_id = l.event_id
LEFT JOIN llm_usage u ON u.event_id = l.event_id
WHERE l.event_id = :event_id;

-- core가 발행했으나 감사 큐에 도달하지 않은 이벤트
SELECT o.id, o.event_type, o.published_at
FROM outbox_event o LEFT JOIN event_log l ON l.event_id = o.id
WHERE o.published_at IS NOT NULL AND l.event_id IS NULL;

-- 유형별 최근 24시간 전달 건수
SELECT event_type, count(*) FROM event_log
WHERE received_at > now() - interval '1 day' GROUP BY event_type;
```

## 10. 레이어·예외 경계 (#168·#249·#250·#251·#314)

아키텍처 2.1·2.2 위반을 [점검 원장](testing-ci.md#5-develop-종합-점검-원장-16회차)의 A3·A4·A8~A10에서 찾아 정리. 응답(code·status·본문)과 API·이벤트 계약은 변경 없음.

### domain 예외 (#168·#249)

- domain은 Spring 타입을 쓰지 않음. 각 서비스 `_common/exception/DomainException(kind, code, title, detail)`과 `ErrorKind`(core `INVALID·NOT_FOUND·CONFLICT`, learning `INVALID·CONFLICT·UNPROCESSABLE`)
- 상태 변환은 `_common/exception/ErrorStatus.kt`의 `statusOf(kind)` 한 곳, `GlobalExceptionHandler.handleDomain`이 같은 Problem Details 형식으로 응답. `errorInfoOf(Throwable)`(+`httpStatusOf`·`errorCodeOf`)가 `BusinessException`·`DomainException`을 같게 다룸. `BusinessException`은 application·presentation 전용
- domain 예외가 도달하는 catch 지점(core `AnalysisStreamService`, `ConversationRetryWorker`, `OperationRetryService` 대화 분기, `PublicAuthFilter`, learning `AdminMissionController` 게시 누락)은 `errorInfoOf`·`statusOf`로 처리. `BusinessException` 하위 클래스 전용 처리기는 `ex.status` 유지
- service 테스트는 던진 층과 관계없이 `httpStatusOf`·`errorCodeOf`로 HTTP 상태·code를 계속 확인(#169의 "별도 domain 예외를 두면 처리기·테스트가 갈림" 걱정을 공통 함수로 해소)

### 기타 경계 (#168)

| 위반 | 정리 |
|---|---|
| `payment/domain/Payments.kt`가 Jackson `JsonNode`·`@JsonIgnore` 사용 | `_common/json/JsonObject`(프레임워크 없는 `Map<String, Any?>` 값 타입, Jackson은 `JsonObjectJsonComponent`, MyBatis는 `JsonObjectTypeHandler`를 이 타입에만 등록). `Any`·`Map` 전체 등록 금지 규칙([db-dev-guide](db-dev-guide.md) 5장) 때문 |
| PG 키(cancelKey) 노출 위험 | `payment/controller/PaymentResponses.kt`의 `RefundRequestResponse`(cancelKey 없음)·`PaymentViewResponse`를 모든 결제 응답과 멱등 저장본이 직렬화. `Payment`·`RefundRequest`에 키 없는 `toString` |
| `usage/service` → `usage.consumer.LlmUsageRecorded` | `usage/domain`으로 이동 |
| `payment/client/PremiumUsageClient` → `PaymentTransactions.unavailable` | client 안 `unavailable`(503 `REFUND_USAGE_UNAVAILABLE`) |
| `NotificationRedisSubscriber`가 Infrastructure에서 service 호출 | `notification/consumer`로, 구독 연결은 `notification/config` |

service에서 Jackson `convertValue`를 쓰는 것은 기존 `treeToValue`·`valueToTree` 자리 그대로(새로 늘리지 않음).

### 알림 발행·결과 기록 분리 (#250)

- `NotificationRedisPublisher.publish(value): Boolean`은 Redis 발행만(`true` = Redis가 받음, 구독자 0명도 성공)
- 새 `notification/service/NotificationDispatchService.dispatch(value)`가 `@TransactionalEventListener(AFTER_COMMIT)`로 커밋 후 이벤트를 받아 발행 → `delivery.record(id, failed)`. 기록 실패는 로그만 남기고 던지지 않음. 관리자 재처리 `NotificationRetryService.deliver`도 `dispatch` 호출
- 프로세스 안 이벤트를 service가 받는 것은 아키텍처 2.1이 금지하지 않음(설계에 service 리스너와 consumer 리스너 사례가 모두 있어 이슈가 정한 위치를 따름)

### 기능 간 controller·config 참조 제거 (#251)

| 항목 | 내용 |
|---|---|
| 요청 속성 상수 | `_common/security/RequestAttributes.IDENTITY`(값 `sagomungchi.identity` 그대로), `AuthController.IDENTITY` 제거 |
| `PublicAuthFilter` | `_common/security` → `account/controller`, 등록은 `account/config/AuthConfig` |
| PIN 실패 한도 | guardianship `PinRules.FAILURE_LIMIT = 5`(정책 고정값). `app.student-device.pin-failure-limit` 설정 삭제 |
| learning 공유 응답 DTO | `MissionResponse`·`MissionListItemResponse`·`AnswerItem`을 `_common/web/SharedResponses.kt`로. 기능 타입 없이 열거값은 이름 문자열, `Choice`·`Category`는 같은 모양의 `OptionResponse`, 피드백은 타입 인자 `AnswerItem<F>`. domain → DTO 변환은 쓰는 기능 controller의 companion 확장 `from`(매핑 중복 허용), `SharedResponsesJsonTest`가 세 변환의 JSON 동일성을 고정 |

### 멱등 키 정리 진입점 (#314)

- 감사 A21: `_common/web/IdempotencyService.kt`의 `IdempotencyCleanup`(`@Scheduled`)이 scheduler 패키지 밖에 있었음. #278 예외는 `_common/messaging`(`EventAuditConsumer`·`EventRetentionCleanup`·`OutboxRelay`)만 해당
- 결정: `_common` 예외 목록을 늘리지 않고 Presentation `scheduler`로 이동. 기능 소유자가 없는 공통 테이블(`idempotency_record`)이라 `_common/scheduler/IdempotencyCleanupScheduler`에 두고, 삭제는 기존 `IdempotencyService.deleteExpired` → `IdempotencyRepository.deleteExpired` 그대로
- 동작 변경 없음: 설정 키 `app.web.idempotency-cleanup-interval`(기본 1시간)·첫 실행 지연 1시간 유지. 만료 행 조건부 DELETE라 ShedLock 없이 레플리카 중복 실행 안전. `IdempotencyCleanupSchedulerTest`가 만료 행만 지우고 유효·진행 중 키는 남기는지 확인

## 11. core Outbox 실패 격리 (#243)

#208 9절 "남은 누락"(core outbox 실패 횟수·오류 코드 미저장, 영구 실패 1건이 뒤 발행 전체 차단) 해소. report #131([report.md 11절](report.md#11-outbox-실패-격리와-학생별-발행-순서-131))의 컬럼·격리 기준 재사용, #166 구조(발행·confirm은 DB 트랜잭션 밖, 기록만 짧은 트랜잭션) 유지. API·이벤트 계약 변경 없음.

- **순서**: `outbox_event.subject`(학생 UUID, `model.version.activated`는 모델 버전 id)별 미발행 선두만 조회. 선두가 백오프·격리 중이면 같은 subject 뒤 행은 선택하지 않고 다른 subject는 계속 발행. 같은 subject 연속 이벤트는 릴레이 주기(1초)당 1건
- **발행 단위**: 이벤트마다 `send` + `waitForConfirmsOrDie`(5초) 후 짧은 트랜잭션으로 `published_at` 기록. 기존 100건 일괄 confirm은 1건 실패 시 배치 전체가 매 주기 재시도되어 실패 이벤트를 구분할 수 없었음
- **재시도·격리**: 1·2·3번째 실패는 1·5·15분 뒤 재시도, 4번째 실패에 `quarantined_at` 기록(#131 동일). 증가·다음 시각·격리 판단은 조건부 UPDATE 1문장, 이미 발행·삭제된 행은 되살리지 않음
- **오류 코드**: `BROKER_UNAVAILABLE`(연결 실패) · `PUBLISH_TIMEOUT`(confirm timeout) · `PUBLISH_FAILED`(nack·그 외)만 저장, DB CHECK. 원문 예외·payload·subject는 DB·로그에 남기지 않음. 재시도 예정은 WARN, 격리는 ERROR `Outbox quarantined: id type code`
- **주기 중단**: `BROKER_UNAVAILABLE`·`PUBLISH_TIMEOUT`이면 그 1건만 기록하고 주기 종료. 남은 이벤트도 같은 결과일 가능성이 높고, 건당 5초 대기가 쌓이면 ShedLock `lockAtMostFor` 1분을 넘김. 장애 중에는 주기마다 첫 선두만 실패 횟수를 소모
- **confirm 후 기록 실패**: 발행 실패로 분류하지 않음. 다음 주기에 같은 id 재발행, 소비자 멱등 처리로 흡수(아키텍처 1.6)
- **마이그레이션**: core `V27__outbox_failure_quarantine.sql`. report와 같은 7개 컬럼, 카운터는 기존 행만 0(영구 DEFAULT 없음, insert에서 0 명시). 인덱스 `(created_at) WHERE published_at IS NULL` → `(subject, created_at, id) WHERE published_at IS NULL`. gitops 로컬 core 마이그레이션 리비전 v26 → v27(`test_core_migration_versions.py`)
- **재처리**: 관리자 API·#47 화면 노출 없음, 신뢰된 운영 환경에서 core DB 권한으로 아래 SQL 실행. 격리된 미발행 행만 조건부 갱신(0행이면 이미 발행·삭제·재처리됨). id·payload·순서 위치 유지, 실패 카운터·백오프 초기화, `manual_retry_count`·`last_requeued_at` 기록. 관리자 작업 재처리(#47·#152, 새 jobId)와 달리 이미 만든 이벤트 전달만 다시 시도
- **ai·scoring**: #208 결정 3 유지. DB를 두지 않고 발행 실패는 서비스 로그(`이벤트 발행 실패`)로 확인. 브로커 장애 시 core로 실패를 전달할 경로도 같은 브로커라 DB 기록 불가
- 검증: `MessagingIntegrationTest` 일시 실패 후 재시도 발행, 4번째 실패 격리·다른 subject 발행·재처리 SQL 후 순서대로 발행, 연결 실패 시 주기 중단

```sql
-- 격리 목록 (payload·subject 제외)
SELECT id, event_type, failure_count, last_error_code, quarantined_at, manual_retry_count, last_requeued_at
FROM outbox_event
WHERE quarantined_at IS NOT NULL AND published_at IS NULL
ORDER BY created_at, id;

-- 재처리: 원인 수정 후 실행, 다음 릴레이 주기에 원래 id로 발행
UPDATE outbox_event
SET failure_count = 0, next_attempt_at = NULL, quarantined_at = NULL,
    manual_retry_count = manual_retry_count + 1, last_requeued_at = now()
WHERE id = :event_id AND quarantined_at IS NOT NULL AND published_at IS NULL;
```

## 12. 일일 리포트 고정 대화 (#392)

P25(FN-RPT-16)의 core 몫. 학부모가 일일 리포트에서 만든 분석 대화를 자녀·그날·리포트 판으로 고정한다. 계약은 [API 명세](../design/api-spec.md) 2.4·4.2, 흐름은 [시퀀스 5.1](../design/sequence-diagram.md#51-일일-리포트-대화-p25).

- DB: V33 `conversation.report_id`·`report_revision`(NULL 허용). CHECK 3개(함께 NULL 또는 함께 값, 판 1 이상, 고정이면 `period_from = period_to`)
- 생성 `POST /conversations {childId, reportId}`: ① 자녀 연결·공유·이용권(무료 429) ② core `report_job`으로 일일·같은 자녀 확인(아니면 422, report 호출 없음) ③ 트랜잭션 밖에서 최신 판·`COMPLETED` 확인 ④ 재확인 후 `from = to = 대상일`과 판 저장. `reportId`와 `from`·`to`를 같이 보내면 400
- 메시지마다 ai 호출 직전(트랜잭션 밖) 고정 판을 `?revision=N`으로 다시 읽어 ai 요청 `report`에 요약을 넣음. 재생성으로 새 판이 생겨도 대화는 처음 판 사용
- 고정 대화에 다른 기간 `scope`를 보내면 400(차감 전). 질문 속 다른 날은 ai `DIFFERENT_PERIOD` 범위 확인이 새 대화로 안내
- 한도는 분석 대화 하루 30회 공유
- 판 조회 실패는 메시지 `FAILED`·SSE `error`(`REPORT_UNAVAILABLE`·`REPORT_NOT_FOUND`·`REPORT_CONTRACT_INVALID`·`REPORT_SCOPE_REJECTED`)

결정:

1. **요약은 개수·판정만**: `{reportId, revision, date, metrics[], problems[{title, context, judgment, elements[]}]}`. 되묻기·최종 답·돌아보기·인용 원문은 넣지 않음. 인용 근거는 그날 learning 기록만 써서 기존 근거 ID 저장·숫자/인용 대조 유지
2. **판 조회는 `detail`이 아닌 `pinned`**: `detail`은 `report_view` 열람 기록을 남기므로, 대화 메시지마다 열람으로 세지 않도록 같은 소유·계약 검사만 하는 `ReportQueryService.pinned`를 둠
3. **일일 여부는 core `report_job` 기준**: 다른 보호자 리포트도 같은 422로 존재 여부를 구분하지 않음
4. **무료 판정(429)이 422보다 먼저**
5. **판 조회 실패도 차감 유지**(5장 "받아들인 질문은 환불 없음")

테스트: `ReportConversationIntegrationTest`.

## 13. 주간 테마 프록시·무료 하루 1개·추가 문제 프리미엄 (#387)

P23·P13·P14의 core 몫. 무료 한도·추가 문제·일요일 규칙은 2026-11-10 개정으로 바뀌어 **18절이 우선**한다. 여기에는 지금도 유효한 구조만 남긴다.

- **학생 주간 테마**: `GET /students/me/weekly-theme`·`POST …/review-views`를 learning `/internal/students/{studentId}/weekly-theme…?grade&date&sundayTheme`로 전달. 학년은 core 학년 그대로 `G{학년}`(15절), `sundayTheme`은 18절, 날짜는 `paymentClock` 기준 KST 오늘. 클라이언트 query는 버림. `Cache-Control: no-store`
- **시도 `context`**: `POST /missions/{id}/attempts`의 본문 없음·`{}`·`context: null`은 `EXTRA`. 허용 밖 값은 learning 호출 전 400. `themeId`는 넘기지 않음(그 주 테마는 learning이 학년·날짜로 정함). 요일·되돌아보기 검사는 learning
- **판정 한 곳**: 무료·프리미엄 판단은 `ProductEntitlementService`의 `missionStart`·`missionStarted`에만 둠. `limits.dailyMissions`·`features.extraMissions`가 없거나 형식이 틀리면 503 `PAYMENT_PRODUCT_UNAVAILABLE`(임의 값 대체 없음)
- **기록**: learning이 신규 `201`을 돌려준 뒤에만 기록. 무료 한도 대상은 `mission_daily_usage(attempt_id PK, student_id, mission_id, usage_date)`, 프리미엄 `EXTRA`는 부모 잠금 안에서 `payment_premium_usage(kind = EXTRA_MISSION)`(환불 판정의 프리미엄 사용, P14). 이어하기 `200`은 기록하지 않음
- **한도 뒤 이어하기**: 한도 확인은 learning 호출 전이라 이어하기와 신규를 구분할 수 없음. 한도에 닿았으면 같은 학생·미션의 마지막 기록 시도를 learning에서 읽어 `IN_PROGRESS`일 때만 넘김
- **실패 처리**: 기록 저장 실패는 학습 응답(201)을 바꾸지 않고 ERROR 로그만(같은 요청 재전송은 200 이어하기라 학생이 막히지 않음)
- **동시 요청**: 한도 확인과 기록 사이에 잠금 없음(learning HTTP 동안 DB 잠금을 잡지 않는 원칙). 서로 다른 미션을 동시에 시작하면 1건 넘길 수 있는 허용 오차
- **관리자 주간 테마**: `/admin/weekly-themes…`를 learning으로 관리자 미션과 같은 방식(CONTENT, ADMIN + `X-User-Id` + 빈 학생 범위)으로 전달. 요청 감사 → learning 1회 → 결과 감사(`WEEKLY_THEME_*`). 게시 검사 실패 `422 WEEKLY_THEME_PUBLISH_INCOMPLETE`는 코드만 전달
- **학생 삭제**: 삭제 확정 트랜잭션에서 `mission_daily_usage` 삭제(P09). `payment_premium_usage`는 거래 기록이라 유지
- **위치**: 집계·한도 확인·삭제는 `usage` 패키지. `learning` 패키지는 DB·JDBC·`@Transactional`을 쓰지 않음(`test_learning_openapi.py`)
- **배포 후 확인**: `scripts/verify_cd_deployment.py`는 열린(`OPEN`) 요일 문제 중 그 주에 마무리하지 않은 문제(진행 중 우선)를 `THEME_DAY`로, 없으면 되돌아보기가 열린 날(토요일)에 마무리한 문제를 `THEME_REVIEW`로 시작([CD README](../../infrastructure/cd/README.md) D)
- 마이그레이션 V34. 운영 무료 상품 값은 `infrastructure/aws/set-free-product-daily-missions.sql`
- 테스트: `WeeklyThemeProxyIntegrationTest`, `PaymentIntegrationTest`, `scripts/tests/test_weekly_theme_contract.py`

## 14. 참여 포인트·꾸미기 해금 (#389)

P21·P22의 core `reward` 도메인. 계약은 [API 명세](../design/api-spec.md) 2.8·2.10·3.12, 저장은 [ERD 3.5.1](../design/erd.md#351-포인트꾸미기생활공간-p21p22p27-389555)(V35). 결제와 패키지·테이블을 나눔(포인트는 돈이 아니고 환급 경로가 없음).

### 결정과 근거

- **적립 진입점 하나(`RewardService.earn`)**: 규칙 조회 → 학생 활성 확인 → 잔액 잠금 → 같은 사건 확인 → 하루 상한 → 원장 1행 + 잔액 갱신. 적립하지 않은 이유(`DUPLICATE`·`DAILY_CAP_REACHED`·`RULE_INACTIVE`·`STUDENT_UNAVAILABLE`)는 예외 없이 결과로 돌려 학습 응답을 막지 않음. `REQUIRES_NEW`
- **멱등은 사건 키 UK**: `(student_id, event_type, source_key)`. 저장 실패 뒤 같은 사건 재요청·주간 테마 조회 때 같은 `earn`을 다시 부르는 것으로 보충(재시도 큐·Outbox 없음)
- **하루 상한은 횟수, KST 자정 경계**: 운영이 점수를 바꿔도 "하루 반응 다섯 번"의 뜻 유지
- **잠금 순서 학생 행(공유) → 잔액 행(배타)**: 학생 삭제 확정은 학생 행을 `FOR UPDATE`로 잡으므로, 삭제와 겹치면 삭제가 끝난 뒤 `ACTIVE`가 아님을 보고 멈춤. 같은 학생의 적립·해금은 잔액 행으로 직렬화
- **해금 이중 방어**: `Idempotency-Key`(같은 요청 재전송) + 해금 PK `(student_id, item_key)`·원장 UK(다른 키로 보낸 같은 해금). 재요청은 "이미 해금 200"
- **테마·캐릭터는 코드 상수, 아이템만 테이블**: 값 목록이 V23 CHECK·웹 상수와 묶여 있음. 관리자 아이템 `code`는 `^[A-Z0-9_]{3,40}$`라 `THEME:`·`COMPANION:` 키와 겹치지 않음
- **판매 중단**: 영구 해금이라 해금한 학생 목록에는 `onSale:false`로 남고 계속 착용
- **잠금 전 선택 이관**: V35가 기존 유료 테마·캐릭터 선택을 `ledger_id` NULL 해금 행으로 옮김(차감·원장 기록 없음)
- **`equipped` 생략은 유지**: 웹은 테마·캐릭터만 바꿀 때 `equipped`를 보내지 않음. 비우려면 슬롯을 null로
- **학부모 조회**: 포인트는 학습 원문이 아니라 #206 공개 설정과 무관하게 연결 학부모가 조회(#206 공개 설정은 2026-11-26 #1061·11-29 #1078로 없어짐, 38·39절)
- **학생 삭제**: `StudentLookService.clear`가 착용 → 해금 → 원장 → 잔액을 같은 트랜잭션에서 삭제

### 적립 연결

`ParticipationRewardService` 한 곳에 모아 각 프록시 경로는 사건 확인 뒤 한 줄로 부른다.

| 사건 | 부르는 곳 | 조건 | 사건 키 |
|---|---|---|---|
| 학습 완료 `MISSION_COMPLETED` | `LearningProxyService.reflection` | 돌아보기 저장 2xx 또는 `409 ATTEMPT_CLOSED` 뒤 learning 시도 상세가 `COMPLETED` | 시도 상세 `mission.id` |
| 공유 `COMMUNITY_POSTED` | 같은 곳 | 공유 응답 201·200 | `postId` |
| 반응 `REACTION_GIVEN` | `CommunityService.react` | 반응 남기기 2xx(취소는 적립 없음) | `postId:reaction` |
| 되돌아보기 `REVIEW_VIEWED` | `LearningProxyService.reviewViewed` | 열람 기록 200 | 그 주 월요일(KST) |
| 개근 `THEME_COMPLETED` | 같은 곳·주간 테마 조회 | 응답 `completed:true` | 그 주 월요일 |
| 당일 풀이 `THEME_ON_TIME`·주간 완주 `THEME_FINISHED` | `LearningProxyService.weeklyTheme` 조회 보충 | 18절 | `weekStart:day`, `weekStart` |

- **응답을 바꾸지 않음**: 응답 해석·`earn` 실패는 로그만 남기고 던지지 않음. 적립 결과는 `GET /students/me/points`로 확인
- **학습 완료 미션은 시도 상세로 확인**: 돌아보기 응답에 미션 ID가 없어 저장 뒤 `GET /internal/attempts/{id}`를 한 번 더 호출. 다시 풀기는 같은 미션 키라 적립 없음(P21 미션당 최초 1회)
- **보충**: 같은 돌아보기 재요청(`409 ATTEMPT_CLOSED`)에도 학습 완료·공유 적립을 다시 시도. 주간 테마 조회는 이번 주 요일 문제 중 완료한 미션만 보충하고 추가 문제(EXTRA)는 응답에 없어 보충하지 않음. 되돌아보기 열람 보충은 열람 재요청으로만
- 커뮤니티 작성자 표시에 착용 네 슬롯(`look.equipped`) 추가
- 테스트: `RewardIntegrationTest`, `RewardEarnIntegrationTest`, `LookUnlockMigrationTest`, `scripts/validate_reward_contracts.py`

## 15. 테마 초안 관리자 프록시·이야기 열람 프록시·사용량 THEME_DRAFT (#439)

에픽 #436(주간 테마 LLM 생성과 시작·종료 화면)의 core 몫. 계약은 api-spec 2.8·2.11·4.1.

- **관리자 경로**: `/admin/theme-drafts`(요청·목록·상세·adopt·discard·regenerate, CONTENT)를 미션 초안(#355)과 같은 방식으로 learning에 전달. 본문 값 검사와 상태 전이는 learning 소유. `status`·`source`·페이지 밖 값은 learning 호출 전 400
- **감사**: 요청 감사 → learning 1회 → 결과 감사(`THEME_DRAFT_*`). 채택은 만든 테마 `themeId`(`WEEKLY_THEME`, `detail.draftId`)가 대상이라 이후 `WEEKLY_THEME_*` 감사와 이어짐. 응답에 대상 ID가 없으면 `UNKNOWN` + `503 LEARNING_INVALID_RESPONSE`, 다시 부르지 않음
- **이야기 열람** `POST /students/me/weekly-theme/story-views`: 학년·KST 날짜는 core가 정하고 본문은 `{kind: INTRO|OUTRO}`만 다시 만들어 전달. 요일·주 1회 멱등 판정은 learning. 포인트 적립 없음
- **학년별 테마(에픽 #436, #438 뒤 머지)**: core가 학생 학년 그대로 `grade=G{학년}`(`G3`~`G6`, 중학생은 #432대로 `G6`)을 넘긴다. 이번 주 테마·되돌아보기 열람·이야기 열람 세 경로가 같은 `themeQuery`(#485 `sundayTheme` 포함)를 쓴다. 관리자 주간 테마 목록 필터도 `grade`(`G3`·`G4`·`G5`·`G6`), 테마 초안 요청 본문 `grade`는 learning이 검사(core는 JSON object만 확인). learning은 전환 기간에 `gradeBand`도 받아 `G3_4`→`G3`, `G5_6`→`G5`로 읽는다(core 머지 뒤 제거 요청)
- **이미지 URL**: learning이 준 값을 core가 바꾸지 않고 전달
- **사용량**: `THEME_DRAFT`·`THEME_IMAGE`를 이벤트 스키마·core `CallType`·OpenAPI·ERD·ai/scoring 발행 목록에 같은 순서로 추가(V40). 이미지 호출은 토큰이 없어 `cost_usd` null, `unpricedCalls`로 집계
- 테스트: `AdminOperationsIntegrationTest`, `WeeklyThemeProxyIntegrationTest`, `scripts/tests/test_theme_drafts_contract.py`(learning OpenAPI에 경로가 올라오면 3자 대조가 켜짐)

### 15.1 부분 다시 생성 감사 detail·OpenAPI regenerate 설명 (#537, 2026-11-17)

core 담당(#439) 요청 범위("감사 detail 추가랑 OpenAPI 설명 수정까지 #537 PR에 같이"). 다시 생성 본문 선택 칸 `targets`(14개 값)의 값 검사·409 판정은 learning 소유이고, core는 지금처럼 본문을 그대로 넘기고 learning 오류를 그대로 전달한다.

- **감사 detail**: action 이름(`THEME_DRAFT_REGENERATE_REQUESTED`·`_SUCCEEDED|REJECTED|UNKNOWN`)과 대상 규칙(요청 = 원래 draftId, 결과 = 응답 새 draftId, 실패·UNKNOWN은 원래 draftId)은 그대로. 본문 `targets`가 문자열 목록이면 요청·결과 detail 둘 다에 `targets`(받은 목록 그대로)와 원래 초안 `draftId`를 더한다. 결과 기록은 채택이 쓰던 `MissionAuditService.finished`의 `draftId` 칸을 재사용하고, `targets`는 선택 인자 `extra`(기본 빈 맵)로 더했다. `requested`에도 같은 선택 인자 `extra`를 더했다
- **detail을 그대로 두는 경우**: 본문 `{}`·`targets` 없음·`null`·목록 아님·문자열 아닌 값이 섞인 목록이면 detail은 예전 전체 다시 생성과 완전히 같다(요청 `operationId`만, 결과 `operationId·outcome·httpStatus·currentVersion·currentRubricVersion`). 이상한 값은 core가 기록하지 않고 그대로 넘기며, learning이 400을 주면 `REJECTED`로 남는다. 다른 감사(미션·채택·버리기 등) 모양은 바뀌지 않는다
- **새로 정한 값**: 빈 목록 `[]`은 "문자열 목록"이라 `targets: []`로 기록한다(learning이 400, `REJECTED`). 겹친 값도 learning이 처음 한 번만 쓰지만 core 기록은 받은 그대로(겹친 채로) 남긴다
- **마이그레이션 없음**: `audit_log.detail`은 jsonb, action CHECK 없음
- **OpenAPI** `contracts/openapi/core-service.yaml` `/admin/theme-drafts/{draftId}/regenerate`: 설명이 "실패·검사 실패 초안을 다시 생성 대기로 돌리고(GENERATING)"로 실제와 달라 "같은 입력으로 새 초안(202, 새 draftId), 원래 초안 그대로"로 고치고 부분 다시 생성·409 조건·감사 detail을 더했다. 본문은 새 스키마 `AdminThemeDraftRegenerateRequest`(선택 칸 `targets: [array, 'null']`, `minItems: 1`, items enum 14개, `additionalProperties: true`라 기존 `{}` 그대로 유효), `409` 응답을 명시했다. 응답 스키마 `AdminThemeDraftDocument`는 칸을 정의하지 않는 불투명 object라 `regenerableTargets`·`input.regenerate`는 더하지 않았다(필드 정의는 api-spec 4.1·learning OpenAPI 소유)
- 테스트: `AdminOperationsIntegrationTest` `theme draft partial regenerate forwards targets as is and audits targets with the original draft`(본문 그대로 전달, 성공·409·UNKNOWN detail의 targets·draftId, `{}`·null·문자열·숫자 목록이면 detail 예전 그대로)

## 16. 리포트 고정 대화·참여 포인트·커뮤니티 신고 실서버 확인 (#424, 2026-11-10)

local kind에서 테스트 계정으로 core 공개 API를 실제 호출해 확인. 프리미엄은 결제 완료와 같은 모양의 구독 행을 kind DB에 넣음.

- 리포트 고정 대화: 학부모 원문 공개 전에는 403 `STUDENT_RECORDS_PRIVATE`, 켠 뒤 201·그날 범위 고정. "오늘 …" 질문이 같은 날짜인데도 `DIFFERENT_PERIOD` 되묻기 → #454
- 사용량: 질문마다 `CONVERSATION` 1건(되묻기 포함)
- 포인트: 미션 완료 +10, 공유 +5, 반응 +1, 해금 차감·착용 저장. 착용 아이템을 캐릭터에 그리는 것은 웹 #455
- 커뮤니티 신고: 접수 → `IN_REVIEW` → `RESOLVED`. `RECEIVED`에서 바로 `RESOLVED`는 409 `SUPPORT_STATE_CONFLICT`
- 미확인: 되돌아보기 열람·개근 적립(주말·5일 연속 학습 필요)

## 17. 리포트 설명 사용량 REPORT_EXPLANATION·설명 모델 등록 (#480, 2026-11-10)

에픽 #473(설명 sLLM)의 core 몫.

- `GET /admin/ai-usage?callType`과 `llm.usage.recorded` 이벤트에 `REPORT_EXPLANATION` 추가(V42). 설명 항목 1개당 sLLM 1회라 답변 하나에 최대 2건
- 리포트 Gemma(SageMaker, #747)는 서비스 밖 별도 청구라 `billed_externally`로 표시해 미산정·예산 합산에서 뺀다(#764, 33장)
- **모델 레지스트리 코드 변경 없음**: 이름·scope가 자유 형식이라 `MODEL` `report-explanation`, scope `explanation/grade-{학년}/{narrative|essay}`를 그대로 등록·승인·복귀 가능
- 호출 종류를 더할 때는 이벤트 스키마·core `CallType`·core OpenAPI·ERD Mermaid 주석·ai/scoring 발행 목록·`ck_llm_usage_call_type` 마이그레이션·web `callTypeLabel`·MSW 필터를 함께 고침(`test_admin_mission_drafts_contract.py`가 목록 7곳 대조)

## 18. 무료 테마 주 5문제·추가 문제 프리미엄 전용·프리미엄 일요일·당일 풀이·주간 완주 포인트 (#485, 2026-11-10)

주간 테마 규칙 개정(#483)의 core 몫. 문제 공개·엔딩·일요일 닫힘 판정과 당일 풀이·개근·주간 완주 값은 learning #484가 정하고, core는 상품으로 무료·프리미엄을 판단해 learning에 넘기고 learning 응답으로 포인트를 적립한다. 13·14절과 다른 부분은 이 절이 우선한다.

### API 변경

| 경로 | 변경 |
|---|---|
| `POST /missions/{missionId}/attempts` | 무료 `THEME_DAY`를 하루 한도에서 뺌. 무료 `EXTRA`는 `403 PREMIUM_REQUIRED`. learning 쿼리에 `sundayTheme=true\|false` 추가 |
| `GET /students/me/weekly-theme` | learning 쿼리에 `sundayTheme`. 200 뒤 당일 풀이·개근·주간 완주 적립 보충(응답 본문 그대로) |
| `POST …/review-views`·`story-views` | learning 쿼리에 `sundayTheme` |
| `GET /students/me/points`·`GET /children/{childId}/points` | `items[].eventType`에 `THEME_ON_TIME`·`THEME_FINISHED` |

### learning과 맞춘 계약

| 방향 | 이름 | 뜻 |
|---|---|---|
| core → learning | 쿼리 `sundayTheme` | 시도 시작·주간 테마 조회·열람 기록에 항상 붙임. KST 일요일이고 상품이 허용할 때만 `true` |
| learning → core | `days[].completedOnDay` | 그 요일 문제를 그 요일 KST 안에 학습 완료(당일 풀이) |
| learning → core | `completed` | 월~금 모두 당일 풀이(개근). 새 칸 `perfectAttendance`가 아니라 기존 칸(#506) |
| learning → core | `finished` | 토요일 23:59(KST)까지 다섯 문제 학습 완료(주간 완주) |

learning이 위 칸을 주지 않으면 core는 그 적립만 건너뜀(boolean `true`일 때만 적립). 모르는 쿼리는 무시되므로 배포 순서와 무관.

### 결정과 근거

- **무료 한도**: `THEME_DAY`·`THEME_REVIEW`는 상품 조회·한도 확인 없이 통과. 무료 "테마 문제 주 5개"는 learning 누적 공개가 곧 상한이라 core가 세지 않음. `mission_daily_usage`·`limits.dailyMissions`는 무료 상품에서 `EXTRA`를 다시 켤 때의 하루 한도로만 남김
- **추가 문제 프리미엄 전용**: 코드 분기는 그대로 두고 V43이 무료 상품 `features.extraMissions`를 `false`로. 프리미엄 `EXTRA` 신규 시도는 `EXTRA_MISSION` 프리미엄 사용으로 기록
- **값이 없을 때**(`extraMissions`·`sundayTheme` 공통, #506): 무료는 거부, 구독 중은 허용. 구독은 결제 시점 상품 스냅숏을 써서 기존 스냅숏에 값이 없기 때문. boolean이 아니면 503 `PAYMENT_PRODUCT_UNAVAILABLE`. 무료 상품을 새로 만들 때는 값을 명시(`set-free-product-daily-missions.sql`이 함께 넣음)
- **일요일만 상품 조회**: 평일 조회·시작에 결제 조회 실패 경로를 만들지 않으려고 일요일이 아니면 `false`를 넘김. 일요일 조회·열람 기록은 상품 확인이 실패해도 `false`(닫힘)로 넘기고, 시도 시작은 503
- **일요일 거부는 learning**: `sundayTheme=false`로 learning이 판정, core는 오류 전달
- **포인트 사건**: `THEME_ON_TIME`(+5, 키 `weekStart:day`)·`THEME_FINISHED`(+10, 키 `weekStart`) 추가. 개근 +30은 기존 `THEME_COMPLETED`. 매일 푼 학생 50+25+30+10 = 115점, 몰아 푼 학생 50+10 = 60점. 값은 `reward_rule` 행
- **적립 시점**: 일요일이 닫혀 되돌아보기 열람이 줄므로 주간 테마 조회 200마다 `completedOnDay`·`completed`·`finished`를 읽어 사건 키로 보충. 주간 완주는 이 조회 보충으로만 적립(열람 응답에서는 읽지 않음)
- **`weekStart`**: 주간 테마 응답 값 사용. 월요일이 아니면 새 사건 적립만 건너뜀
- **마무리한 당일 문제 재시작**: 무료 `THEME_DAY`를 한도에서 빼면서 열린 경로. learning #484에서 409로 막기로 함(구현 전까지 허용)
- **E2E 무료 상품**: `frontend/web/tests/e2e/seed/core.sql`은 무료 `{"extraMissions":true,"sundayTheme":false}`(학습 여정 E2E가 무료 학생으로 `EXTRA`를 풀기 때문)
- web: `POINT_EVENT_LABELS`에 두 사건 추가(모르는 사건 종류는 내역에서 걸러짐). 당일 풀이·주간 완주는 learning #484가 값을 내보낼 때까지 "준비 중" 표시

마이그레이션 `V43__theme_free_limit_and_daily_points.sql`. 테스트: `PaymentIntegrationTest`, `WeeklyThemeProxyIntegrationTest`, `RewardEarnIntegrationTest`. 남은 확인: 병합 후 kind에서 learning과 함께 한 주 흐름.

## 19. 지식 임베딩 사용량 KNOWLEDGE_EMBEDDING (#467, 2026-11-11)

에픽 #463(지식 RAG)의 core 몫. ai 임베딩 API([ai 16장](ai.md#16-지식-임베딩-api-467-2026-11-11))가 요청마다 발행하는 사용량을 받는다.

- `GET /admin/ai-usage?callType`과 `llm.usage.recorded` 이벤트에 `KNOWLEDGE_EMBEDDING` 추가(V44). 지식 적재·관계 후보·검색 질의 임베딩을 한 종류로 셈(요청 1회 = 본문 최대 64개 = 1건)
- 임베딩은 입력 토큰만 있어 ai가 `outputTokens = 0`으로 보냄. 단가(`app.llm-pricing.text-embedding-3-small.input`)를 넣기 전에는 `cost_usd` null
- 같은 CHECK를 넓히는 #439 후속 `THEME_VIDEO`는 이 V44 다음 번호인 V45로 옮겼다(25절)

## 20. 리포트 설명에 필요한 프로필·열람 경계 (#479, 2026-11-10)

- SYSTEM 전용 `GET /internal/students/{studentId}/profile`에 `grade` 추가(report가 설명 대상 학년을 임의로 정하지 않도록). 기존 검사와 `no-store` 유지
- 공개 리포트 상세의 `explanations`는 report 계약대로 전달하되 무료 이용권·원문 비공개이면 null로 가림(2026-11-26 #1061 뒤 원문 비공개 조건은 없어져 무료 이용권일 때만 null, 38절). 인용 `quote`는 null 허용

## 21. 신고·문의·공지·도움말 (#46)

계약은 [API 명세](../design/api-spec.md) 2.7·2.8·5.7·5.12·5.14, 원문 보기·정정 흐름은 [사용자 흐름](../design/user-flow.md) 6장.

- 기존 신고 `student_id`는 대상 학생이며 요청 역할을 구분하지 못하고 문의는 `user_id`만 있어 V16(구 V14)에 요청 역할·학생 주체를 분리. 기존 이력에 역할을 추정하지 않음
- 학생 결과는 본인 목록/상세에서 확인하며 보호자 계정 알림에 보내지 않음. 보호자 결과만 #44 알림(NotificationStored/커밋 후 Redis) 재사용
- 호출 경계: SupportController → SupportService → SupportRepository/SupportMapper → core_db. 대상 검증은 StudentAccessService(연결·동의), ConversationSupportService(본인 완료 메시지), ReportSupportService(완료 리포트), LearningSupportClient → 기존 LearningClient → InternalRestClientFactory(내부 토큰·검증된 컨텍스트·타임아웃·서킷)
- 원문: 저장된 attemptId/studentId → learning HTTP → 학생/시도 일치 검사·draft/memo 제외 → audit_log 별도 트랜잭션 성공 → 응답. 다른 attemptId query는 원문 대상을 바꾸지 않음
- 정정: 신고 행 잠금으로 단일 의도 저장 → 잠금/트랜잭션 종료 → 고정 correction UUID를 learning `Idempotency-Key`로 호출 → 신고 행 재잠금 → 공급자 결과·이전 결과·영향·완료·감사·알림 저장. HTTP 오류는 FAILED, core finalize 실패는 이전 의도 유지. 관리자 정정 요청은 신고 UUID를 공개 Idempotency-Key로 사용해 새로고침·재진입 후에도 같은 요청으로 재개
- 알림: support → `NotificationService.support` → 기존 insert(수신 설정·유일성) → 커밋 후 Redis. 비활성 계정·철회 동의·해제 자녀는 생성하지 않음. sourceEventId는 신고/문의 ID, 원문 없는 완료 안내만
- 공지: 등록/수정/종료 전후를 audit_log에 보존하며 DELETE는 `ended_at`만 기록. help/notices는 인증 필요(PublicAuthFilter 공개 예외에서 제거)
- ANALYSIS/REPORT 대상 정정은 공급자 계약이 없어 422 `CORRECTION_TARGET_UNSUPPORTED`
- 대상 `COMMUNITY_POST`(P20·P10, #388): 접수 즉시 숨김, 처리 결과로 다시 공개 또는 계속 숨김, 원문 열람 감사. 결정은 23절
- FN-ADM-22·23(#387·#389·#395): 관리자 주간 테마(learning 프록시, 미션과 같은 작성→검토→게시)·꾸미기 아이템(core 소유) 관리, CONTENT 권한·`audit_log`

### 정정 impact 의미

- `impact.aggregation`은 학습 수치 집계 반영 여부. 개별 기록 상세의 판정 표시는 조회 시 최신 정정 적용 규칙
- APPLIED=반영 확인, NOT_APPLIED=반영하지 않았음을 확인(집계가 판정 결과를 쓰지 않아 변경 대상이 없는 경우 포함, 오류 아님), UNKNOWN=확인하지 못함. conversation/report UNKNOWN 허용
- 모든 impact가 UNKNOWN이어도 공급자 정정이 성공이면 core는 RESOLVED 저장 가능. 파생 결과까지 반영됐다고 표시하지 않음
- 공급자(learning #80) 계약: 내부 토큰·ADMIN·단일 대상 학생 scope·X-User-Id 검사. DONE 이전 409, 같은 reportId의 다른 키 409, 같은 키의 다른 본문 422, 같은 키·본문은 최초 응답 재현. 원판정·원본 답변 불변
- 관리자 화면은 raw impact JSON 대신 분석 대화·학습 수치 집계·리포트별 확인 상태를 구분 표시

### 정정 영향 판정과 표시 (#244)

| 항목 | 내용 |
|---|---|
| 값 | `conversation`·`report`에 `AFFECTED`/`NOT_AFFECTED` 추가(이슈), 조회 실패는 `UNKNOWN`. `aggregation`과 learning→core 응답 값은 그대로 |
| 계산 | core가 정정 성공 후 트랜잭션 밖에서 조회(`SupportService.correct`). 조회 실패는 정정 성공을 막지 않고 다시 조회하지 않음 |
| 기록 | `correction.impact`에 값과 `reportIds`·`messageIds`·`conversationIds`. 마이그레이션 없음(ERD: `correction`이 영향 범위 기록) |
| 영향 있을 때 동작 | 정정 표시(사용자 결정). 재생성 안내·자동 재생성 안 함. 학부모 재생성은 리포트당 1회라 정정 때문에 쓰게 하지 않음 |
| 요소 지표 | 정정된 판정은 새 리포트의 요소 지표(FN-RPT-05)·일일 요소 표시에서 제외. 정정은 결과만 바꾸고 요소는 원판정 그대로이기 때문. learning 기록 응답의 `judgment.corrected`로 판단, 제외 경로는 `HELD`와 같음 |
| 표시 | 리포트 상세·대화 답변의 `correctionNotice`. 내용은 그대로, 재생성한 새 판은 리포트 ID가 달라 표시 안 됨 |
| 리포트 찾기 | 시도 ID로 찾음. 보호자 공유가 꺼지면 근거 연결을 저장하지 않고(`record_generator`), 일일은 인용이 없으면 근거 연결이 없음. 주간 `THINKING_TYPE.missions`·일일 `PROBLEM`의 `attemptId`는 공유가 꺼져도 남음 |
| 대화 찾기 | 정정한 판정의 답변 ID(기존 `GET /support/attempts/{attemptId}`)로 `message_evidence.answer_id`(`ANSWER`) 조회 + 영향받은 일일 판의 고정 대화 전체(인용 기록 없이 질문마다 고정 판을 다시 읽음, #392) |
| 노출 | `impact`는 관리자 응답에만. 신고자 응답은 `null`(학생 신고자에게 학부모의 리포트·대화 정보가 가지 않게) |

> 2026-11-26 report #1060([report 34절](report.md#34-학생-원문-공개-분기-제거-1060-2026-11-26)) 뒤 새 판은 공유 여부와 관계없이 근거 연결을 저장한다. 시도 ID로 찾는 동작은 공유가 꺼졌던 때 만든 옛 판 때문에 유지한다.

- 이슈와 다른 점: 일반 대화는 이슈대로 판정의 답변 단위로 찾지만, 리포트는 시도 단위로 찾고(공유가 꺼진 판은 근거 연결이 없음) 고정 대화는 대화 전체를 대상으로 함(위 이유). 이슈 확인 필요의 값 계산 주체는 작업 위치대로 core, report에는 조회 API 하나 추가. 요소 지표 제외는 이슈 할 일에 없지만 설계(FN-RPT-05)가 #244 몫으로 정해 포함, 작업 위치에 없던 learning `judgment.corrected`도 그래서 추가
- 이슈 범위 밖: 자동 재생성, 학부모 재생성 안내
- 프론트 담당 확인(2026-11-09): `correctionNotice`·`corrected`는 선택 필드로 읽음, 신고자 `impact: null` 문제없음, 관리자 문구는 영향과 반영을 구분. 리포트 문구 끝에 "최신 결과는 학습 기록에서 볼 수 있습니다"를 붙이자는 선택 제안은 학부모 학습 기록 화면이 판정을 표시하지 않아 넣지 않음. core의 impact 코드 검사(`LearningSupportClient`)는 learning 응답만 보므로 새 값을 넣지 않음
- 그대로 둔 것: 학생 피드백 화면의 요소 표시, 주간 테마 재시도 비교(#207)의 요소 값
- 한계: 리포트는 같은 시도의 다른 답변을 정정해도 표시될 수 있음, 조회 실패 건은 표시되지 않음, 정정 순간 생성 중인 리포트는 빠질 수 있음, 다운로드 파일에는 문구 없음, 일반 분석 대화는 인용한 답변만 찾음

### learning 공급자 오류의 공개 표시 (#46·#163)

| 경로 | learning 응답 | core 공개 응답 |
|---|---|---|
| 정정 POST | 409 / 422 | 409 `SUPPORT_CORRECTION_CONFLICT` / 422 `SUPPORT_CORRECTION_REJECTED` |
| 지원 target·original GET | 정상 Problem Details 403 / 404 | 같은 상태·공통 코드(`FORBIDDEN`·`NOT_FOUND`)와 고정 문구 |
| 관리자 미션 | 정상 404 `NOT_FOUND` | 고정 문구 404. 불명확한 404·405·501은 503 `ADMIN_MISSIONS_UNAVAILABLE`, 409·422 allowlist와 정제한 `missingFields` 유지 |
| 그 밖의 비-2xx / 잘못된 2xx / 전송 실패 | — | 503 `SUPPORT_DEPENDENCY_UNAVAILABLE` / 502 `SUPPORT_INVALID_RESPONSE` / 기존 `LEARNING_*` |

- "정상 Problem Details"는 `application/problem+json` JSON 객체·HTTP와 일치하는 정수 status·허용 문자열 code. 오류 원문·내부 URI·공급자 trace·임의 code는 공개하지 않음. 신규 공개 코드 없음
- 최초 정정 POST도 대상 GET으로 사전 확인하므로 403/404가 공개될 수 있고, 이때 정정 의도·공급자 호출·완료 알림을 만들지 않음. 공급자 실패 시 정정 FAILED·신고 IN_REVIEW·완료 알림 없음
- `FORBIDDEN`은 learning의 학생 범위·역할·scope 형식 거부를 구별하지 못하고 `NOT_FOUND`는 경로 부재와 리소스 부재를 완전히 구별하지 못함(존재 여부 정보 차이 포함해 승인)

### 관리자 공지 전체 목록 (#242)

- `GET /api/v1/admin/notices?status&role&page&size`. 권한은 쓰기 API와 같은 `SupportAccessService.admin`(ADMIN + SERVICE_OPS). 권한 검사가 입력 검사보다 먼저라 권한 없는 요청은 값이 잘못돼도 403(#277)
- 응답은 `GET /notices` 항목과 공통 목록 봉투 `{items,page,size,totalElements}`(OpenAPI `SupportNoticePage`), 상태 필드 추가 없음
- 상태는 조회 시각으로 계산: `SCHEDULED` 종료 기록 없음·공개 시작 전, `ACTIVE` 사용자 GET 공개 조건(`ended_at IS NULL`·`visible_from <= now < visible_to`), `ENDED` 종료 기록 있음 또는 기간 지남(구분은 `endedAt`). 웹 `domain/admin/service.ts`의 `noticeStatus`도 같은 규칙
- 역할 필터는 `target_roles` 포함, 정렬 `visible_from DESC, id DESC`. 원문·개인정보가 없어 조회 감사 없음, 마이그레이션 없음

## 22. 관리자 운영 (#47)

- 설계: controller → admin service → 기능별 operations service → 각 소유 테이블 repository. execution/audit은 admin repository가 조회. learning 통계/미션은 learning 기능 service → 기존 LearningClient. 다른 서비스 DB를 조회하지 않음. 큐는 읽기 전용 RabbitMQ 관리 HTTP(별도 환경 변수)
- PublicAuthFilter는 overview/audit GET 두 경로만 ADMIN 역할로 개방. 관리자 응답은 프론트 목업의 `updatedAt`·`errorDetail` 등을 만들어 채우지 않음
- 알림 재처리(NOTIFICATION)는 기존 publisher/DeliveryService 호출, Redis 발행은 트랜잭션 밖. 200 결과 계약. Redis 발행 확인까지이며 브라우저 수신 보장 아님. 프로세스 중단으로 RUNNING 이력이 남으면 자동 재실행하지 않음. 공통 IdempotencyService의 24시간 응답 저장 재사용(5xx 미저장)

### REPORT 재처리 (#47·#152)

- 같은 jobId로 Outbox만 다시 넣어도 report job 멱등성과 core 종료 상태 때문에 실행되지 않으므로 새 jobId·ADMIN_RETRY로 접수. report 쪽 처리는 [report](report.md) 12장
- 원작업당 직접 자식 1개, 재실패 시 그 자식에서 다음 재처리. 관계는 V17
- 응답 202 `{originalJobId,jobId,type:REPORT,status:QUEUED,acceptedAt}`, Location은 새 작업 조회 URL. 화면은 '접수'로 표시하고 새 jobId GET으로 진행/완료/실패 확인. 원작업 상세의 `retryJobId`, 새 작업의 `retryOfJobId`를 이동 링크로. 이미 연결된 원작업은 `REPORT_ALREADY_RETRIED`
- 종료 감사: `ReportJobOutcomeRecorded` 내부 이벤트를 정상 종료·#132 복구·삭제의 조건부 전이가 실제 반영된 때에만 발행(reportId 없는 실패 포함). 감사는 BEFORE_COMMIT으로 소비하며, 삭제 결과 감사가 실패하면 학생 차단·삭제 요청·작업 종료·실행 이력도 함께 롤백. 중복·지연 결과는 감사를 추가하지 않음
- 접수 후 학생 삭제로 report 소비자가 생성을 막은 queued 작업의 정리 정책은 후속 검토

### CONVERSATION 재처리 (#47·#67·#162)

- 관리자 백그라운드 실행, 공통 분석 경로·권한/한도·감사/복구, 새 요청 테이블 V19. 기존 jobId의 Location
- 사용량 차감과 DB가 단일 원자 트랜잭션이 아니므로 요청 ID 표식으로 중복 차감 방지, 접수/실제 실행 이력 구분. 최초 202도 DB 저장값으로 반환(재접수 응답과 timestamp 정밀도 일치)
- 202 후 core 강제 종료 시 새 프로세스에서 1회 실행, 실행 중 종료는 대기 시각 경과 후 FAILED 이력/감사 1회로 복구
- `OperationRetryService`가 인증된 관리자 identity를 두 접수 서비스에 전달. 202 OpenAPI는 REPORT/CONVERSATION oneOf

### 관리자 미션 프록시 감사 (#47)

- learning 관리자 미션 10종 프록시. 실제 404 전달, 필터와 무관한 전체 상태 counts(`missionCounts`·`missionInclusionRule`)
- HTTP 전 REQUESTED를 짧은 독립 트랜잭션으로 남기고 응답 후 SUCCEEDED/REJECTED/UNKNOWN 기록. 프로세스 중단·결과 감사 저장 실패에는 REQUESTED만 남을 수 있어 변경 성공 여부는 learning에서 대조. 요청·오류 원문 미저장, 자동 재요청 없음
- 감사 저장 실패 시 503 `MISSION_AUDIT_UNAVAILABLE`(learning 변경은 이미 반영됐을 수 있음)

### 검증 범위

core 통합 테스트(실제 JWT/MVC/PostgreSQL·Redis·RabbitMQ)로 권한·기간·목록·민감 문자열 제거, 같은 키 응답 재현·다른 키 동시 실행 방지, 실행/감사 원자 저장, 트랜잭션 밖 발행, REPORT·CONVERSATION 재처리 경합·복구를 확인. 관리자 운영 응답 5종은 [testing-ci](testing-ci.md) 1장 계약 CI에서 공개 스키마와 대조. 실제 report-worker를 포함한 관리자 POST → 생성 파이프라인 E2E와 실제 외부 LLM 호출은 미검증.

## 23. 커뮤니티 공유물 신고 연결 (#388, P20·P10)

- 접수: 기존 `POST /error-reports`에 `targetType: COMMUNITY_POST`, `targetId: postId`(유형 5종 그대로). 학생 세션만 받고 학부모는 400. learning `GET /internal/community/posts/{postId}`로 대상을 확인해 본인 글 409 `COMMUNITY_OWN_POST`, 없거나 볼 수 없는 글(설정·검토 숨김, 작성자 비공개) 404 `COMMUNITY_POST_NOT_FOUND`
- 신고 행: `student_id`·`requester_student_id`는 신고한 학생, `attempt_id`는 NULL. 작성자 학생 ID를 core 신고 행에 남기지 않아 기존 본인 목록·상세 권한 검사(`student_id ∈ scope`)를 그대로 쓰고, 작성자 삭제로 신고 이력이 깨지지 않음
- 숨김: 신고 행 저장 뒤 트랜잭션 밖에서 learning `moderation {status: HIDDEN_REPORT, errorReportId}`. 실패해도 접수는 201로 두고 기록만 남김. 같은 멱등 키 재전송·검토 처리 때 다시 보냄. 그 사이에도 core 목록·반응은 신고 행(접수·처리 중, 또는 처리 결과가 `VISIBLE`이 아님)으로 그 공유물을 바로 숨김
- 처리: 기존 `PATCH /admin/error-reports/{id}`(SERVICE_OPS). `RESOLVED`로 바꿀 때 `reviewResult`는 `VISIBLE`(다시 공개)·`REMOVED`(계속 숨김)만, 생략하면 `REMOVED`. 같은 공유물에 신고가 여럿이면 계속 숨김이 하나라도 있으면 `REMOVED`, 처리 중이 있으면 `HIDDEN_REPORT`, 모두 다시 공개일 때만 `VISIBLE`을 보냄. 정정(`corrections`)은 판정만이라 422 그대로
- 원문 열람: 관리자 상세에 `linkedPost {postId, available, missionId, status, answer, authorStudentId}`. 열람마다 `SUPPORT_ORIGINAL_VIEW`(`ERROR_REPORT`, detail `postId`·`available`) 감사. 파기된 공유물은 `available: false`만
- 학생 결과 알림은 기존처럼 보호자 계정에 보내지 않음(학생 본인 목록에서 확인)
- 검증: core `CommunityIntegrationTest`(실제 JWT·MVC·PostgreSQL, learning만 내부 계약 가짜 서버)로 접수 즉시 숨김·같은 키 재전송·learning 반영 지연 중 core 숨김·다시 공개·계속 숨김·복수 신고·원문 열람 감사를 확인. 당시 learning #386 연동은 목업으로 확인했다.
- 웹 #806: 신고 상세에서 원문과 현재 공개 상태를 보고 다시 공개·계속 숨김(기본)을 선택한다. 완료 후 저장된 사유와 결과로만 다시 적용할 수 있다. 기존 core·learning API 계약을 사용한다.
- #806 실서버 검증: 로컬 Compose E2E의 실제 core·learning을 대상으로 `frontend/web/tests/e2e/community.spec.ts`가 통과했다. 학생 신고 직후 learning 상태 `HIDDEN_REPORT`와 학생 목록에서 제거를 확인했고, 관리자 재공개 후 learning 상태 `VISIBLE`과 학생 목록에서 재노출을 확인했다. 이 PC의 kind 클러스터에서는 실행하지 않았다.

## 24. 결제·구독과 상품 권한 (#48·#184·#419)

토스페이먼츠 테스트 환경만 연동(실결제 키는 네트워크 호출 전 거부). 계약은 [API 명세](../design/api-spec.md) 2.6·3.5, 상태는 [상태 다이어그램](../design/state-diagram.md) 6장, 저장은 [ERD](../design/erd.md) 3.4.

### 24.1 공개 기능과 호출 경계 (#48)

- 상품 목록, 주문 생성, 서버 승인, 본인 결제·구독·환불 이력, 빌링 등록/변경, 갱신 해지/철회, 정기 청구, 환불 요청·관리자 승인/반려, 관리자 거래/대조/환불 조회, 서명 웹훅
- Controller → payment service → Repository/Mapper → core_db. 다른 기능은 payment service만 사용하며 payment repository를 직접 참조하지 않음
- 주문의 구매자·현재 연결/동의·상품·확정 금액을 서버에서 검증. 승인 전에 주문 금액을 대조하고 PG 응답의 주문·paymentKey·금액·MID·KRW·상태 확인. 클라이언트 복귀 화면·웹훅 본문으로 성공을 결정하지 않음
- PAYMENT_VIEW와 PAYMENT_REFUND 구분. 환불 목록 GET은 PAYMENT_VIEW, 승인/반려 POST는 PAYMENT_REFUND

### 24.2 트랜잭션과 실패 복구

| 단계 | 처리 |
|---|---|
| 주문/승인 준비 | 공통 `AccountAccessService.lockParent`로 parent 계정 행 잠금 → 소유권·자녀·상품·금액 확인 → 상품 snapshot 및 charge intent/CONFIRMING 저장 → commit |
| 외부 승인 | DB 트랜잭션·parent 잠금을 해제한 뒤 저장된 PG 요청 식별자로 호출 |
| 승인 기록 | parent 재잠금 → 현재 거래/PG 응답 검증 → APPROVED/RECOVERY_REQUIRED 저장·commit |
| 권한 반영 | 별도 parent 잠금 트랜잭션에서 구독 생성/갱신·order 연결·APPLIED 저장 |
| 환불 | REQUESTED 동결 commit → learning 증빙 HTTP 조회 → parent 재잠금·조건 재확인 → 관리자 APPROVED/cancel key commit → 외부 PG 취소 → parent 재잠금·결과 반영 |

- 공통 IdempotencyService의 HTTP 캐시와 PG 거래 멱등성을 분리. HTTP 키가 달라도 동일 거래는 기존 intent 사용. 결제·환불 4xx는 같은 HTTP 키로 동일 결과, 5xx는 캐시하지 않음. 캐시된 202는 POST 재호출로 바뀌지 않으므로 GET 결제 상태로 현재 결과 확인
- 승인 응답 유실은 CONFIRMING으로 남고 PG 조회로 복구. 승인 기록 이후 권한 DB 저장 실패는 APPROVED/RECOVERY_REQUIRED를 유지하며 추가 청구 없이 재반영. 취소 응답 유실은 환불 APPROVED 유지 후 조회로 확정. PG에 기록이 없는 미확정 준비 거래는 성공/실패로 추측하지 않고 운영 대조. 지연 DONE은 REFUNDED/CANCELED를 되돌리지 않음
- PG·learning HTTP는 트랜잭션 밖. 준비 거래·권한 복구·미처리 환불은 #45 탈퇴를 차단하며 `pendingPayments`는 미처리 환불 수와 별도로 반환

### 24.3 상품·청구·해지

- 무료 상품은 `PAYMENT_FREE_PRODUCT_ID`로 명시(10/28 사용자 확정). 미지정·없음·비활성·0원 아님은 503. FREE 코드나 최신 0원 행을 추측하지 않음. 가격·features·limits는 product에서 읽고 주문/구독 snapshot으로 당시 조건 보존. 상품 데이터는 운영 입력(임의 시드 없음)
- 최초 결제일의 일자를 anchor로 보존하고 매월 같은 날(없으면 말일) KST 09시 청구. periodEnd는 다음 청구일 09시가 배타 경계(1/31 → 2월 말일 → 3/31). 최초 결제 뒤 빌링 등록 전은 autoRenew=false/nextBillingDate=null. 빌링 등록은 ACTIVE 및 유예 중 RENEWAL_FAILED에서 허용(유예·재청구 횟수 초기화 안 함)
- 월별 논리 주문 `(subscription_id,billing_period_start)` UK 유지. 확정 실패 후 일별 재청구만 새 charge attempt/PG 주문으로 기록(attempt마다 고유 PG 멱등키). 초기 실패 후 3일 유예·매일 1회 최대 3회 재청구, 불명확 attempt는 조회만. ShedLock과 DB UK/parent 잠금/last attempt date 병용
- 해지는 다음 청구를 중단하고 이미 결제한 기간 유지. PG 갱신 중 해지도 허용하며 늦은 성공 반영이 autoRenew=false를 덮어쓰지 않음. 유효 기간 전 ACTIVE 구독만 철회 가능. 빌링 발급은 외부 호출 전후 subscription.revision 대조
- 만료와 주요 결제·환불·구독 전이는 `NotificationService.payment`로 알림(기존 수신 설정·중복 방지·commit 후 Redis 전달 재사용)
- #45 복구 경계: 필수 동의 철회 후에도 본인 거래 GET·환불 POST·해지 DELETE 허용, 자녀 연결 해제 후에도 본인 구독 청구 중단 가능. 신규 구매/승인·빌링 등록·해지 철회는 현재 동의·연결 검사 유지
- 과거 snapshot/anchor가 없는 구독은 승인된 backfill 전 자동 청구하지 않음

### 24.4 사용 증빙·환불 조건

- 7일은 환불 요청 시각 기준, 전액만. 승인 시 요청 당시 기간·금액·사용을 다시 확인. REQUESTED는 새 프리미엄 사용의 동결 상태. 증빙 조회 실패는 503이며 미사용으로 간주하지 않음. snapshot/charge attempt가 없는 과거 거래도 사용 근거 불명확으로 차단
- `payment_premium_usage`가 FEEDBACK/CONVERSATION/REPORT_VIEW의 RESERVED/USED 증빙 소유. 미완료 예약을 미사용으로 간주하지 않음
- P14 개정(#387·#392, [기획 3절](planning.md#3-서비스-기획-방향-리텐션일일-리포트-2026-11-06-p20p25)): 프리미엄 추가 문제 시도 `EXTRA_MISSION` 종류를 추가하고, 일일 리포트 대화는 기존 CONVERSATION으로 기록. 배포 시점부터 기존 구독자 환불 판정에도 적용
- learning의 SYSTEM+정확한 학생 scope 증빙 API가 결제 이후 DONE 및 진행 중 피드백을 실제 learning DB에서 확인(MyBatis 캐시 없이 매번 조회, 원문 미반환)
- FeedbackFacade: 답변·시도 소유권 확인 → core 사용 예약 → 판정 리스/처리·DB commit → core 완료. 응답 유실은 예약을 남겨 보수적으로 판단
- core 예약·완료 409는 Problem Details `code`로 구분(#276). `REFUND_IN_PROGRESS`·`PAYMENT_USAGE_RETRY_REQUIRES_NEW_SOURCE`·`PAYMENT_USAGE_STATE_CHANGED`는 같은 코드 409와 코드별 학생 안내, 그 밖의 409는 `PAYMENT_USAGE_UNAVAILABLE` 503
- 환불 완료는 즉시 구독 종료·무료 전환. 반려는 사용 동결 해제

### 24.5 분석·리포트 권한 공급 (#41·#42)

- `ProductEntitlementService.forParent(parent,student)`: 현재 연결/동의 검사 후 product/features/limits, 구독 상태, autoRenew, periodEnd, graceUntil, refundPending, conversationEnabled, narrativeEnabled 제공. 유효 구독은 당시 snapshot 사용, 유예 동안 권한 유지. 미확정 갱신의 기간 만료를 임의 무료 전환으로 숨기지 않음
- `PaymentAnalysisEntitlementProvider`: #41 포트의 productId/dailyConversations/validUntil/conversationEnabled 공급. validUntil은 실제 KST 09시 경계. recordAttempt는 입장 트랜잭션에서 같은 parent 잠금으로 기록(재시도·실패 포함). 일별 사용 집계 저장은 `payment_premium_usage`([6절](#분석-대화-사용량-db-이관-구현-225))
- #387(P13 개정, 2026-11-08 확정): FREE `limits.dailyMissions` 3 → 1(당시 무료 `THEME_DAY`·`EXTRA` 신규 시작 합산, core `mission_daily_usage`). 2026-11-10 개정(#483, core #485 V43): 무료 테마 문제는 한도 없음, 추가 문제(`EXTRA`)는 무료 상품 `features.extraMissions = false`로 프리미엄 전용(값이 없으면 무료 거부·구독 중 허용 #506), 프리미엄 신규 `EXTRA`는 프리미엄 사용(`EXTRA_MISSION`)으로 기록. `limits.dailyMissions`는 무료 상품에서 `EXTRA`를 다시 켤 때의 무료 `EXTRA` 하루 한도로만 쓰며 값이 없으면 무료 `EXTRA`만 503 `PAYMENT_PRODUCT_UNAVAILABLE`. 운영 DB 무료 상품은 `infrastructure/aws/set-free-product-daily-missions.sql`로 한도·`extraMissions`·`sundayTheme`을 함께 넣는다. 유료 상품 `features.sundayTheme = true`(V43)는 프리미엄 일요일 테마 이용([core 보고서 13절](core-gateway.md#13-주간-테마-프록시무료-하루-1개추가-문제-프리미엄-387)). 일일 리포트 대화는 `dailyConversations`(30회)를 공유
- ReportEntitlementService: 과거 리포트에도 현재 권한 적용(10/28 사용자 확정). 무료 상세의 narrative/eveningQuestion은 null, 수치 유지. 기존 유료 파일은 현재 권한이 없으면 403 `REPORT_PREMIUM_REQUIRED`, 수치 전용 파일은 무료에서도 허용. URL 반환 직전 parent 잠금에서 권한과 사용 기록을 함께 확정
- 학부모 이용권 표시: `GET /api/v1/children/{childId}/entitlement`가 `forParent` 결과를 `Cache-Control: no-store`로 반환. 기본 무료 상품 미설정은 503 `PAYMENT_FREE_PRODUCT_UNAVAILABLE`, 구독이 없다는 이유로 임의 상품을 고르지 않음. 학부모 사이드바·대시보드 리포트 안내는 이 API의 상품명·한도·`narrativeEnabled`를 쓰고 `/children`의 목업 `plan`은 근거로 쓰지 않음. 자녀별 캐시 키, 오류는 이전 안내 대신 재시도 가능한 오류로 표시

### 24.6 PG 검증·운영 입력

- `POST /api/v1/webhooks/tosspayments`만 Bearer 예외. 원문:transmission-time의 HMAC SHA-256과 복수 v1 서명 검증, 두 테스트 상점 보안 키 지원. PG 조회 1회 후 실제 상태 반영, transmission ID와 상태 전이/알림 UK가 중복 차단
- 빌링 승인 시 웹훅이 전송되지 않으므로 조회 복구를 별도 실행
- 관리자 대조는 from/to 필수. 로컬 주문과 두 상점의 PG 거래 페이지를 비교해 MISSING_LOCAL/MISSING_PG/DUPLICATE/MISMATCH/UNKNOWN/MATCH/NO_PG_ATTEMPT 구분. 거래 목록 실패는 503, 자동 청구·취소 없음. 거래 조회 timeout 최소 60초
- 빌링 암호화: `PAYMENT_BILLING_ENCRYPTION_KEY`는 별도 무작위 32바이트 AES 키(base64), AES-GCM 저장. 카드 원문은 수신/저장하지 않음
- 하위 호출 서킷 브레이커(#167): toss-lookup과 toss-transactions 분리(일반/빌링 자격은 같은 구간 상태 공유). OPEN은 기존 Unknown/null로 연결해 상태 유지. 승인·청구·취소·빌링키 발급은 제외(PG에 보내지 않은 준비 거래는 조회만으로 확정 불가). 최근/최소 20건·실패율 50%·30초 차단·half-open 1건
- 공식 계약: [코어 API](https://docs.tosspayments.com/reference), [에러 코드](https://docs.tosspayments.com/reference/error-codes), [웹훅](https://docs.tosspayments.com/reference/using-api/webhook-events), [보안 점검](https://docs.tosspayments.com/reference/using-api/security-checklist), [빌링 연동](https://docs.tosspayments.com/guides/v2/billing/integration-api)

| 변수 | 사용 위치 |
|---|---|
| TOSSPAYMENTS_CLIENT_KEY | Vite가 공개 값만 `VITE_TOSSPAYMENTS_CLIENT_KEY`로 전달, `test_gck_` SDK 결제위젯 |
| TOSSPAYMENTS_SECRET_KEY | core 일반결제용 `TOSS_TEST_SECRET_KEY`가 비어 있을 때 서버 fallback |
| TOSS_TEST_SECRET_KEY | core 일반결제 서버 키(있으면 우선) |
| TOSS_TEST_BILLING_CLIENT_KEY | Vite가 공개 값만 `VITE_TOSS_TEST_BILLING_CLIENT_KEY`로 전달, 별도 빌링 상점 `test_ck_` |
| TOSS_TEST_BILLING_SECRET_KEY | core 빌링 전용 서버 키, 일반 결제위젯 키로 대체하지 않음 |
| TOSS_TEST_MID / TOSS_TEST_BILLING_MID | 해당 상점 ID, core가 PG 응답과 대조 |
| TOSS_TEST_WEBHOOK_SECURITY_KEY / TOSS_TEST_BILLING_WEBHOOK_SECURITY_KEY | 웹훅 서명 검증 |
| PAYMENT_BILLING_ENCRYPTION_KEY | 빌링키 암호화 |
| TOSSPAYMENTS_ENV_DIR | 별도 worktree에서 `.env`가 있는 원래 저장소 디렉터리를 Vite 실행 환경으로 지정할 때만 |

키를 바꾸면 Vite·core 재시작 또는 재빌드 필요. 문서 테스트 키 사용 시 주의 사항은 [infra 3.2](infra.md#32-kind-환경값외부-egress-236) 13장.

### 24.7 학부모 결제·구독 화면 (#184)

→ [frontend 47절](frontend.md#47-학부모-결제구독-화면-184)로 이동

### 24.8 검증 범위와 한계

- core·learning 통합 테스트(실제 PostgreSQL·Redis·RabbitMQ, PG·learning HTTP는 계약 대역)로 금액/주문/소유권 위조, PG 응답 불일치, 동시 승인/취소, 응답 유실·권한 DB 실패 복구, 같은 기간 중복 청구, 말일·유예·3회 재청구, billing/해지 경합, 탈퇴/동의 철회 복구, 환불 조건·관리자 권한 검증
- 실제 bootJar 두 프로세스로 core→learning 증빙 조회, 환불 동결 차단, 반려 후 피드백 DONE/USED, 사용 후 409 환불 거부 확인(결제 상태는 합성 fixture)
- 실제 토스 테스트 결제 승인·구독 `ACTIVE`는 kind 환경에서 확인(#236, [infra 3.2](infra.md#32-kind-환경값외부-egress-236) 13장). 빌링 발급·정기 청구·취소·웹훅 송신은 실제 PG로 미검증

### 24.9 상태 전이 서술 정합화 (#419)

2026-11-09 develop 정합성 검증에서 나온 상태·권한 서술 차이는 모두 **문서를 코드에 맞추는 쪽**으로 정했다(사용자 확정, 동작 변경 없음). 반영 위치는 [상태 다이어그램](../design/state-diagram.md) 2.5·4.1·6.1~6.3, [API 명세](../design/api-spec.md) 시도 비교·리포트 재생성 행이다.

| 항목 | 결정 | 근거 코드 |
|---|---|---|
| A1 환불 `FAILED` | 종료 상태가 아니라 대기 환불. `FAILED → REJECTED`(관리자 반려)·`FAILED → COMPLETED`(웹훅 뒤 PG 취소 재확인) 추가, 재요청은 새 행 없이 기존 행 반환. 관리자 승인은 `REQUESTED`만 받아 같은 결제를 다시 취소하지 않음. `FAILED`가 탈퇴를 막는 기존 계약은 유지 | `RefundService.reject`(`REQUESTED`·`FAILED` 허용), `applyVerified`(`REQUESTED`·`APPROVED`·`FAILED` 허용), `PaymentMapper.xml` `pendingRefund`·`refundPending`, `PaymentWebhookService` |
| A2 결제 취소 | PG `CANCELED` 확인 시 승인 시각이 있으면 `REFUNDED`, 없으면 `CANCELED`. 승인 결제는 `REFUND_REVIEW` 없이 `APPROVED → REFUNDED`, 확인 중 결제는 `CONFIRMING → REFUNDED·CANCELED`. 대상 구독은 함께 `CANCELED` | `PaymentService.accept` `CANCELED` 분기 |
| A3 시도 비교 | `GET /attempts/{attemptId}/comparison`은 학생 본인 전용. 학부모 조회 기능은 만들지 않음 | core `PublicAuthFilter`(`/attempts/` 비학생 403), learning `AttemptController.comparison`의 `requireSelfStudent()`, OpenAPI `getAttemptComparison` |
| A4 리포트 재생성 | 관리자는 `SERVICE_OPS` 권한만 무제한 재생성 | `PublicAuthFilter` `adminReportRegeneration` → `requirePermission(SERVICE_OPS)`, OpenAPI `regenerateReport` |
| A5 시스템 반려 | `REQUESTED → REJECTED`를 시스템 전이로 추가(결제 후 프리미엄 사용 확인, `decided_by` 없음, 409 `REFUND_NOT_ALLOWED`) | `RefundService.request` 증빙 조회 뒤 분기 |
| 함께 정리 | 정기 리포트 작업 부분 UK `(student_id, period_type, period_from)`, 세션 진입에 `POST /auth/admin/login` 추가 | `V30__daily_report_period_type.sql`, `AuthService.adminLogin` → `startSession` |

- 검증 중 함께 찾은 차이: 대기 중인 `REQUESTED` 환불도 웹훅으로 PG 취소가 확인되면 바로 `COMPLETED`가 된다(`applyVerified`). 상태 다이어그램 6.3에 같이 적었다
- 코드·계약 변경이 없으므로 core 테스트·OpenAPI는 그대로다

### 24.10 환불 때 구독 취소 전이·사용 증빙 서킷 (#653·#654, 2026-11-16)

2026-11-15 전체 재검토에서 나온 두 가지를 고쳤다. API·OpenAPI·마이그레이션 변경은 없다.

| 항목 | 결정 | 근거 |
|---|---|---|
| `RENEWAL_FAILED → CANCELED`(환불 완료) | 허용 전이로 상태도 6.2에 추가 | 갱신 실패 유예 중에도 직전 결제의 7일 환불이 가능하고, 환불 뒤에는 유예 권한을 남길 이유가 없다(P14 "환불 완료는 즉시 구독 종료") |
| 이미 `CANCELED`인 구독의 환불 완료·PG 측 취소 | 상태·`canceled_at`·`revision`을 바꾸지 않음(처음 값 유지) | `CANCELED`는 끝 상태. 만료로 먼저 끝난 구독의 종료 시각이 환불 시각으로 덮이면 이용 기간 기록이 달라진다 |
| 그 밖의 상태 | 구독 상태는 `ACTIVE`·`RENEWAL_FAILED`·`CANCELED` 셋뿐(`ck_subscription_status`)이라 다른 출발 상태는 없음 | V4 마이그레이션 |
| 사용 증빙 조회 전송 | `PremiumUsageClient`가 직접 만들던 서킷 없는 RestClient 대신 공용 `LearningClient`의 `learning-json` 서킷을 공유, 응답 시간은 기존 5초 유지 | architecture 1.3·2.2 "core→learning은 `_common/client` 공용 전송". 일반 30초로 늘리면 환불 요청 응답이 길어져 동작이 바뀐다 |
| 서킷이 열렸을 때 | 시간 초과·전송 실패와 같은 503 `REFUND_USAGE_UNAVAILABLE`. 환불 요청은 `REQUESTED` 동결로 남고(증빙 미확인), 관리자 승인은 진행하지 않음 | 2026-11-16 사용자 결정. 사용 여부를 모르면 미사용으로 간주하지 않는다는 24.4 규칙과 같다 |
| `GradePromotionScheduler` | `guardianship/service`에서 `guardianship/scheduler/GradePromotionScheduler.kt`로 이동. cron·ShedLock 이름·호출 service 그대로 | architecture 2.1 "scheduler는 Presentation 패키지" |

- 구현: 환불·PG 취소 두 경로(`RefundService.applyVerified`, `PaymentService.accept` `CANCELED` 분기)는 `PaymentTransactions.cancelRefundedSubscription` → mapper `cancelSubscription`의 조건부 UPDATE(`WHERE id=? AND status IN ('ACTIVE','RENEWAL_FAILED')`)를 쓴다. 이전에는 읽은 행을 무조건 `CANCELED`·`canceled_at=now()`로 저장했다. 상태를 먼저 확인하는 나머지 경로(만료·유예 종료·3회 실패·해지 시 기간 종료)는 그대로 복사 저장하되 `Subscription.CANCELABLE` 밖의 상태가 들어오면 `IllegalStateException`으로 막는다(현재 호출부는 모두 허용 상태에서만 부름)
- 사용 증빙의 `since` 쿼리는 이제 URL 인코딩해 보낸다(`+09:00`의 `+`가 공백으로 읽히지 않게). learning은 시각을 Instant로 비교하므로 응답 모양은 같다
- 검증: `PaymentIntegrationTest`에 이미 취소된 구독 환불 완료·PG 측 취소(상태·`canceled_at`·`revision` 불변), 갱신 실패 구독 환불(`CANCELED`·완료 시각·무료 전환), 복사 취소의 허용 상태 검사 4건. `PremiumUsageClientTest`에 서킷 OPEN → 503·learning 미호출, 증빙 실패가 `learning-json`에 집계되어 20건 뒤 OPEN, 6초 지연 응답이 5초에 시간 초과(일반 30초 아님) 3건

## 25. 주간 테마 영상 사용량 THEME_VIDEO·응답 칸 추가 (에픽 #436, 2026-11-12)

learning #438이 이번 주 테마 응답에 큰 질문·후보·요일 단서와 시작·종료 장면 영상·움직임, 엔딩 뒤 정답을 더하고, ai #437이 시작·종료 장면 영상을 만든다. 학년 전달(15절)과 같은 PR이다.

- `GET /admin/ai-usage?callType`과 `llm.usage.recorded` 이벤트에 `THEME_VIDEO` 추가(V45). 이벤트 스키마·core `CallType`·OpenAPI·ERD·ai/scoring 발행 목록에 `KNOWLEDGE_EMBEDDING` 다음, `M2` 앞. 처음 V42였으나 #480(V42)·#485(V43)·#467(V44)이 먼저 머지되어 "먼저 머지되는 쪽이 다음 번호" 규칙으로 V45. gitops 로컬 core 리비전 v45
- 영상 호출은 토큰이 없어 이미지처럼 `cost_usd` null, `unpricedCalls`로 집계
- 요일 장면 영상은 없다(시작·종료만, learning `ThemeScene.videoUrl`은 ai 채택 테마에서 null). 사용량은 테마 하나에 최대 2건
- 이번 주 테마 응답은 core가 바꾸지 않고 전달하고 OpenAPI·api-spec 설명만 맞춤. core가 읽는 값은 포인트 적립용 `weekStart`·`completed`·`finished`·`days[].missionId`·`attemptStatus`·`day`·`completedOnDay`뿐(#389·#485). 정답·종료 이야기는 learning이 엔딩 전에 비움
- ai 발행은 #546에서 켬([ai 17.5](ai.md#175-영상-사용량-theme_video-546-2026-11-12))
- 테스트: `ModelVersionHttpTest`(V45 CHECK 저장·조회·미산정), `WeeklyThemeProxyIntegrationTest`(`grade=G5&date=…&sundayTheme=…`), `scripts/tests/test_admin_mission_drafts_contract.py`·`test_admin_operations_contract.py`·`test_core_migration_versions.py`·`test_weekly_theme_contract.py`

## 26. 큰 질문 정답 고르기 프록시·엔딩 전 커뮤니티 잠김 문구 (#550, 2026-11-12)

주간 테마 규칙 개정(#483)에서 큰 질문 정답을 맞히면 바로 엔딩, 틀리면 토요일 다시 풀기 뒤 엔딩이 된다. learning #484가 정답 고르기와 엔딩 전 커뮤니티 잠김을 만들고, 학생 화면은 core를 거치므로 core에 경로와 공개 문구를 더했다. 계약은 api-spec 2.9·2.11·4.1.

### API 변경

| 경로 | 변경 |
|---|---|
| `POST /students/me/weekly-theme/answer-picks` (신규) | 학생 본인 세션, body `{pick}` → learning `POST /internal/students/{studentId}/weekly-theme/answer-picks?grade&date&sundayTheme`. 응답 `{correct, ending(NOT_ENDED\|ENDED), answer(엔딩일 때만)}`·오류 그대로, `Cache-Control: no-store` |
| 커뮤니티 목록·반응 | learning 새 코드 `403 COMMUNITY_LOCKED_UNTIL_ENDING`을 공개 오류로 전달("이번 주 테마 엔딩을 보면 친구들 생각을 볼 수 있어요.") |

새 오류 코드: `409 THEME_PICK_NOT_ALLOWED`(learning 판정, 금요일 문제 마무리 전·이미 고름 등)·`403 COMMUNITY_LOCKED_UNTIL_ENDING`.

### 결정과 근거

- **질의는 `themeQuery` 재사용**: 이야기·되돌아보기 열람과 같은 `grade=G{학년}`·KST `date`·`sundayTheme`. 고를 수 있는 날(토요일·프리미엄 일요일 판단 포함)을 learning이 같은 기준으로 판정하게 하려는 것. 일요일 상품 확인 실패는 다른 열람 기록처럼 `false`(닫힘)로 넘긴다
- **본문은 core가 모양만 확인**: `{pick}` 하나, 비어 있지 않은 문자열이 아니거나 다른 필드가 있으면 learning을 부르지 않고 `400 VALIDATION_FAILED`. `{pick}`만 다시 만들어 넘겨 클라이언트가 `correct`·날짜 같은 값을 끼워 넣지 못하게 한다(`story-views`와 같은 방식). 후보 안의 값인지·길이는 후보 목록을 가진 learning이 판정
- **응답·오류는 그대로 전달**: 정답 판정·엔딩 상태·정답 공개 시점은 learning 소유라 core가 응답을 읽거나 바꾸지 않는다. `409 THEME_PICK_NOT_ALLOWED`는 기존 `THEME_STORY_NOT_ALLOWED`처럼 learning Problem을 그대로 보여 준다
- **포인트 적립 없음**: #483 포인트 규칙에 정답 고르기 사건이 없다
- **잠김 코드를 따로 둠**: 기존 `COMMUNITY_LOCKED`는 "이 미션을 마무리하면…" 문구라 금요일 문제를 마무리했지만 정답을 틀린 학생에게 맞지 않는다. 문구는 이슈 기준안
- **머지 순서**: learning 경로가 생기기 전(#484 머지 전)에는 이 경로만 learning 404를 그대로 전달한다. 커뮤니티 새 코드는 learning이 보내기 전까지 쓰이지 않는다. 그래서 #484보다 먼저 머지해도 된다

테스트: `WeeklyThemeProxyIntegrationTest`(질의 `grade=G5&date=2026-11-09&sundayTheme=false`·본문 `{pick}`만 전달·200 두 모양·409 전달·적립 없음·400 7종), `CommunityIntegrationTest`(두 잠김 코드 문구). learning 계약 대조는 #484가 `learning-service.yaml`에 경로를 올린 뒤 추가할 수 있다. 남은 확인: #484 머지 뒤 kind에서 맞힘 → 즉시 엔딩, 틀림 → 토요일 다시 풀기 뒤 엔딩, 엔딩 전 커뮤니티 문구(#485 kind 확인과 함께).

## 27. 추억 검색·설명 프록시·하루 한도 (#566, 2026-11-12)

리텐션 확장 P27(에픽 #562)의 core 몫. 학생 추억 검색·설명을 learning(#563·#564)으로 넘기면서 하루 한도를 확인하고, 새 LLM 사용량 유형을 받는다. 결정 기록은 [리텐션 확장 9.1](retention-expansion.md#91-core-추억-검색설명-프록시하루-한도-566-2026-11-12), 계약은 api-spec 1.3·2.12, 저장은 ERD 3.4·3.5.

### API 변경

| 경로 | 변경 |
|---|---|
| `POST /students/me/memories/search` (신규) | 학생 본인 세션, body `{query}`(1~200자) → learning `POST /internal/students/{studentId}/memories/search`. 응답·오류 그대로, `Cache-Control: no-store` |
| `POST /students/me/memories/explanations` (신규) | body `{query, attemptIds}`(시도 1~3개, 중복 없음) → learning `POST /internal/students/{studentId}/memories/explanations` |
| `GET /admin/ai-usage?callType` | `MEMORY_EMBEDDING`·`MEMORY_EXPLANATION` 필터·집계(core `CallType` enum이라 별도 변경 없음). 질의 변환 `MEMORY_QUERY`는 30장(#680) |

### 처리 순서

1. 세션의 학생 1명 확인, 본문 모양 확인 후 다시 만듦(다른 필드·형식 오류는 400, 사용량 미기록·learning 미호출)
2. 한도 값: 이용 중 상품 `limits`(없으면 무료 상품 값)
3. `MemoryUsageService.reserve`: 학생·종류별 advisory lock → 1행 기록 → KST 오늘 건수 > 한도면 롤백·429
4. `LearningMemoryClient`로 learning 호출(서킷 `learning-memory`, 검색 30초·설명 45초)
5. learning 5xx·시간 초과·연결 실패·서킷 차단이면 `release`로 그 행을 지움. 응답·오류는 그대로 전달
   - 설명의 ai 장애(질의 임베딩 실패, 생성 ai 503·시간 초과·연결 실패·서킷 열림)는 learning이 503 `AI_UNAVAILABLE`로 돌려주므로 이 규칙으로 되돌린다. core 코드 변경 없이 learning 판정을 바꿈(#592, [리텐션 확장 13.1](retention-expansion.md#131-ai-장애-때-설명-한도-미차감-592-2026-11-12))

### 저장·마이그레이션 (V46)

- `llm_usage.call_type` CHECK에 `MEMORY_EMBEDDING`·`MEMORY_EXPLANATION`(V45와 같은 방식, 허용 목록만 넓힘). 이벤트 스키마·core `CallType`·OpenAPI·ERD 주석·ai/scoring 발행 허용 목록을 함께 바꿈. ai가 실제로 보내는 것은 #565
- `memory_daily_usage(id, student_id FK, kind SEARCH|EXPLANATION, usage_date KST, created_at)`, 인덱스 `(student_id, kind, usage_date)`
- 기존 상품 행 `limits`에 두 키가 없으면 20·10을 넣음(이미 있으면 그대로). gitops 로컬 core 리비전 v46
- 학생 삭제 확정 트랜잭션(`ChildManagementService`)에서 `memory_daily_usage`도 지움

### 서킷

- `LearningClient.forMemory`가 서킷 `learning-memory` 하나를 검색·설명 두 전송에 나눠 줌. 기준은 `learning-json`과 같음(최근/최소 20건·실패율 50%·30초 차단·half-open 1건, 4xx 정상·5xx 실패)
- 설계는 검색을 `learning-json`에 두었으나, learning의 임베딩 장애 503이 일반 회로를 열어 주간 테마·시도까지 막을 수 있어 검색도 이 회로로 옮김(architecture 1.3 갱신)

### 테스트

- `MemoryProxyIntegrationTest`: 본문 재구성·경로·헤더·no-store·KST 날짜 기록, 한도 경계(2회 통과 → 3번째 429·learning 미호출, 종류별·날짜별 따로, 한도 0), 동시 6건 중 2건만 통과, learning 422 전달·셈, 503 전달·되돌림(검색·설명, #592), 설명 `FAILED` 셈, 서킷 분리(`learning-memory` OPEN에도 `learning-json` CLOSED·주간 테마 정상, 차단 시 503 `LEARNING_CIRCUIT_OPEN`·사용량 없음), 형식 오류 400 14종, 구독 스냅숏 키 없음 → 무료 값, 무료에도 없음 → 503
- `LearningClientTest`: 검색·설명이 한 서킷을 공유하고 응답 시간은 따로(검색 시간 초과·설명 성공), 기본 30·45초
- `AccountManagementTest`: 삭제 확정 때 대상 학생 사용량만 삭제
- 계약: `scripts/tests/test_admin_mission_drafts_contract.py`(호출 종류 목록 일치)·`test_admin_operations_contract.py`·`test_core_migration_versions.py`

### 후속 연결

- learning 내부 경로 #563·#564([리텐션 확장 12·13장](retention-expansion.md)), ai 새 `callType` 발행 #565([ai 18절](ai.md)), web 관리자 호출 종류 이름표 #655([frontend 39절](frontend.md))

## 28. 추억 앨범 공개 프록시 (#560, 2026-11-12)

리텐션 확장 P27(에픽 #558)의 core 몫. 학생 추억 앨범을 learning(#559)으로 넘기고 목록 `displayed`를 추억의 벽 슬롯(#555)으로 채운다. 결정 기록은 [리텐션 확장 11장](retention-expansion.md#11-core-추억-앨범-공개-프록시-560-2026-11-12), 계약은 api-spec 2.12·4.1.4.

### API 변경

| 경로 | 변경 |
|---|---|
| `GET /students/me/album?page&size` (신규) | 학생 본인 세션 → learning `GET /internal/students/{studentId}/album`. 200이면 항목마다 `displayed` 추가, 그 밖 응답·오류 그대로, `Cache-Control: no-store` |
| `GET /students/me/album/{themeId}/{weekStart}` (신규) | → learning `GET /internal/students/{studentId}/album/{themeId}/{weekStart}`. 응답·오류(404 `THEME_FRAME_NOT_FOUND`) 그대로 |
| `POST /students/me/album/{themeId}/{weekStart}/seen` (신규) | → learning `POST …/seen`. 204·오류 그대로 |

### 처리

1. 세션의 학생 1명 확인(학생 이외 403, learning 미호출). 경로·쿼리 형식 오류는 Spring 400 `VALIDATION_FAILED`
2. `LearningMemoryClient`의 앨범 메서드가 일반 `LearningClient`(서킷 `learning-json`, 30초)로 호출
3. 목록 200: `items`가 배열이 아니거나 항목의 `themeId`·`weekStart`를 읽을 수 없으면 502 `LEARNING_CONTRACT_INVALID`. 빈 목록은 그대로, 아니면 `RoomFrameSlotService.displayedFrames`로 `displayed`를 더해 다시 직렬화

### 테스트

- `AlbumProxyIntegrationTest`: 걸린 회차만 `displayed:true`·나머지 칸 유지·`page`·`size`만 전달·학생 범위 헤더·쿼리 생략, learning 400·500 전달, 깨진 200 본문 4종 502, `learning-json` 서킷 사용, 상세 바이트 그대로·seen 204·404 `THEME_FRAME_NOT_FOUND` 전달, 학부모 403·형식 오류 400(learning 미호출)

### 후속 연결

- learning #559(PR #571), web #561([frontend 23절](frontend.md))

## 29. LLM 단가 등록·월 예산 경보 합산 (#651, 2026-11-16)

P13·FN-ADM-19 월 예산(300 USD) 80% 경보(`llm-budget-80`)가 합산하는 `llm_usage.cost_usd`는 소비 시점 단가로 계산한다(`LlmUsageService.cost`). `app.llm-pricing`이 비어 있어 모든 행이 null이었고 `llm_usage_month_to_date_priced_cost`가 0에 머물러 경보가 울릴 수 없었다.

### 등록한 단가

출처 OpenAI API pricing(`https://developers.openai.com/api/docs/pricing`), 2026-11-16 확인, Standard 등급·입력 272K 이하. 100만 토큰당 USD.

| 모델 | 입력 | 출력 | 쓰는 곳 |
|---|---|---|---|
| `gpt-6-luna` | 0.10 | 0.50 | 기본 모델(판정·되묻기·분석·리포트 서술·미션 초안·테마 생성) |
| `gpt-6.1-terra` | 1.00 | 5.00 | 테마 초안 검토 모델(#437). 뒤에 luna로 통일할 수 있어 둘 다 등록 |
| `text-embedding-3-small` | 0.02 | 0 | 지식·추억 임베딩(출력 없음) |
| `gpt-image-2.6-sunburst` | 8.00 | 30.00 | 테마 그림(이미지 토큰 단가) |

### 결정과 근거

- **위치: `application.yml` 기본값**(사용자 결정 2026-11-16). 공개 단가라 비밀값이 아니고 compose·local·prod가 같은 값을 써서 환경별 파일(prod `core-service.json` 등)은 고치지 않았다
- 모델명에 `.`·`-`가 있어 키를 `"[gpt-6.1-terra]"`처럼 대괄호로 감쌌다. Spring은 환경 변수 이름의 `_`를 `.`으로 읽으므로 이 키를 환경 변수 이름으로는 표현할 수 없다. 환경별로 덮어써야 하면 `SPRING_APPLICATION_JSON`(예: `{"app":{"llm-pricing":{"gpt-6.1-terra":{"input":1.0,"output":5.0}}}}`)을 쓴다. 맵은 모델 키 단위로 합쳐져 적은 모델만 바뀐다
- 단가는 저장 시점에 계산해 남기므로 단가를 바꿔도 이미 저장된 행은 다시 계산되지 않는다. 등록 전 행(null)도 그대로 미산정으로 남는다

### 한계

- **그림 근사치**: `llm_usage`에 글 입력·이미지 입력·이미지 출력 토큰이 나뉘지 않아 입력 토큰 전체에 이미지 입력 단가(8.00)를 매긴다. 글 입력 토큰 단가가 더 낮으면 실제보다 조금 크게 잡힌다
- **캐시 입력 단가 미반영**: 사용량 이벤트에 캐시 토큰 칸이 없어 캐시 할인 없이 일반 입력 단가로 계산한다(실제보다 크거나 같음)
- **영상(Veo `veo-3.1-fast-generate-001`) 미등록**: 초 단위 과금이고 ai가 토큰을 null로 보내므로 `cost_usd` null, `unpricedCalls`로 센다. 예산 합산에 영상 비용이 빠진다. 클러스터 안 sLLM(리포트 설명·채점 M1/M2)도 토큰 단가가 없어 같은 처리
- 위 미산정 호출이 생기면 `llm-unpriced-calls`(> 0) 경보가 함께 울린다. 설계상 미산정인 호출 종류를 경보에서 뺄지는 따로 정한다 → [33장](#33-llm-미산정-경보-정리-764-2026-11-18)에서 정함(M2 단가 0, Veo·리포트 Gemma 별도 청구, 경보는 새 누락만)
- 예산 금액(300 USD) 변경과 실제 원가 산식(#630)은 범위 밖

### 검증

- `LlmUsageQueryTest`: 실제 `application.yml` 기본 단가가 `.`·`-` 모델명 키 그대로 읽히는지(luna·terra·임베딩·그림 비용 값), Veo는 null·`unpricedCalls` 1, 월 누계는 단가 있는 호출만 합산
- local kind(2026-11-16): 이 변경으로 빌드한 core로 교체한 뒤 ai 판정 1건 호출 → `llm_usage` 새 행 `JUDGMENT`·`gpt-6-luna`·입력 449·출력 66·`cost_usd` 0.0000779(계산값과 같음), Prometheus `llm_usage_month_to_date_priced_cost` 0.0000779(> 0). 교체 전 행 639건은 null 그대로
- AWS 운영 확인은 데모 환경 재가동 때 한다

## 30. 추억 검색 질의 변환 사용량 유형 (#680, 2026-11-16)

추억 검색 질의 변환(설계 #679, ai #681)의 LLM 호출을 `llm_usage`에 기록할 유형 `MEMORY_QUERY`를 더했다. 공개 API·하루 한도·프록시는 바뀌지 않는다(변환은 검색 1회에 포함, [리텐션 확장 16장](retention-expansion.md#16-추억-검색-질의-변환하이브리드-679-2026-11-16)).

| 위치 | 변경 |
|---|---|
| V48 `V48__memory_query_call_type.sql` | `ck_llm_usage_call_type`에 `MEMORY_QUERY`(V46과 같은 방식, 허용 목록만 넓힘) |
| `usage/domain/UsageSummary.kt` `CallType` | `MEMORY_QUERY` |
| `contracts/events/llm.usage.recorded.v1.schema.json`, `contracts/openapi/core-service.yaml` `CallType` | 같은 값·순서 |
| ai·scoring `app/messaging/publisher.py` | 발행 허용 목록(계약 시험이 목록 일치를 요구). 실제 발행은 #681 |
| 웹 `domain/admin/operations.ts` `callTypeLabels` | 관리자 사용량 "호출 종류" 필터에 "추억 검색 질의 변환"(#655 하드코딩 목록) |
| GitOps local `core-service.yaml` | 마이그레이션 리비전 v48 |

- 소비자(`LlmUsageConsumer` → `LlmUsageService.record`)와 `GET /admin/ai-usage?callType`은 `CallType` enum과 DB CHECK를 따르므로 코드 변경 없음
- 비용은 ai 기본 모델 `gpt-6-luna` 단가(29장)로 계산된다
- **병합 순서**: 이 변경이 ai #681보다 먼저 배포되어야 한다. 먼저 발행되면 CHECK가 행을 거부해 이벤트가 DLQ에 남는다(`MISSION_DRAFT`·`THEME_VIDEO` 선례)
- 검증: `LlmUsageQueryTest`에 `MEMORY_QUERY` 저장·조회·`gpt-6-luna` 비용(입력 300·출력 60 → 0.00006 USD) 시험을 더했다. 기존 "모든 유형 조회" 시험이 새 enum 값도 저장·필터한다

## 31. 대시보드 시도 응답의 context 계약 반영 (#700, 2026-11-16)

웹 학생 "내 공책"을 "테마 문제(`THEME_DAY`·`THEME_REVIEW`) / 더 풀어 본 문제(`EXTRA`)" 탭으로 나누기 위해(웹 #648) 시도 종류 `context`를 core 공개 계약에 적었다.

- **근거**: learning은 `attempt.context`를 저장하고(#385, V12) 기록 응답 `RecordAttempt`·`RecordAttemptDetail`(home `resume` 포함)에 선택 칸으로 내보낸다. core `LearningRecordClient`는 본문을 그대로 넘기고 memo·draft만 지우므로 응답에는 이미 `context`가 있었지만, core 계약의 해당 스키마는 `additionalProperties: false`인데 칸이 없어 계약과 실제 응답이 어긋나 있었다.
- **결정**: 계약 문서에 칸만 추가하고 core 운영 코드는 바꾸지 않는다. 선택 칸(required 아님)이며 정의는 learning과 같은 `{type: string, enum: [THEME_DAY, THEME_REVIEW, EXTRA]}`.

| 스키마 | 쓰는 경로 |
|---|---|
| `DashboardPublicAttempt` | `GET /students/me/attempts`, `GET /children/{childId}/attempts` 목록 항목 |
| `DashboardAttemptDetail` | `GET /children/{childId}/attempts/{attemptId}` 학부모 상세 |
| `DashboardAttempt` | `GET /students/me/home`의 `resume`(learning `RecordHome.resume`도 `RecordAttempt`) |

- `context`가 없는 기록의 표시 기준(웹 기준안: "테마 문제" 탭)은 웹 #648에서 정한다
- 검증: `DashboardIntegrationTest`가 learning이 준 `context`를 학생·학부모 목록, 학부모 상세, 학생 home `resume`에서 그대로 받는지 확인한다. `scripts/tests`는 core 세 스키마의 정의가 learning `RecordAttempt`와 같고 required가 아님을 확인하고, 기준 지문 비교에서는 이 칸만 빼고 비교한다

## 32. 동행 캐릭터 12종 저장 (#697, 2026-11-16)

학생 화면 새 디자인(#589, 웹 #648·PR #696)의 "뭉치 친구들" 12종을 core가 모두 저장·해금하게 넓혔다. 14절 꾸미기 해금 흐름(`LookUnlockService`, 원장 `UNLOCK`, `Idempotency-Key`)을 그대로 쓰고 새 해금 경로는 없다. 웹 잠금 풀기는 짝 이슈 #698이 이 변경 병합 뒤에 한다.

### 확정한 기준안 (사용자 확인 2026-11-16)

| 화면 친구 | core 값 | 이름(`LookCatalog.COMPANIONS`) | 해금값 |
|---|---|---|---|
| 솜뭉치 | `mungchi` | 솜뭉치 | 0(무료 기본) |
| 솔방울뭉치 | `tori` | 솔방울뭉치 | 150 |
| 모래뭉치 | `mongdol` | 모래뭉치 | 150 |
| 이끼뭉치 | `kongi` | 이끼뭉치 | 150 |
| 구름뭉치 | `monggeul` | 구름뭉치 | 150 |
| 눈뭉치 | `snow` | 눈뭉치 | 150 |
| 털실뭉치 | `yarn` | 털실뭉치 | 150 |
| 별뭉치 | `star` | 별뭉치 | 150 |
| 거품뭉치 | `foam` | 거품뭉치 | 150 |
| 종이뭉치 | `paper` | 종이뭉치 | 150 |
| 꽃잎뭉치 | `petal` | 꽃잎뭉치 | 150 |
| 얼음뭉치 | `ice` | 얼음뭉치 | 150 |

- **기존 5종 값은 그대로**: 바꾸면 `student.look_companion`·`student_look_unlock.item_key`(`COMPANION:tori` 등)·원장 사건 키까지 옮겨야 하고 원장은 고치지 않는 규칙(ERD 3.5.1)과 부딪힌다. 새 7종만 웹 친구 id를 값으로 쓴다(모두 `varchar(16)` 안)
- **순서**: 기존 5종 뒤에 새 7종(학생 아이템 목록 순서). 무료는 `mungchi` 하나, `StudentLook.DEFAULT`도 그대로
- **이름**: 서버 아이템 이름도 화면 친구 이름으로(기존 5종 뭉치 → 솜뭉치 등). 웹은 이미 친구 이름으로 그린다

### 바꾼 곳

| 위치 | 변경 |
|---|---|
| `V49__student_look_companions_12.sql` | `student.look_companion` CHECK를 12개 값으로. V23의 이름 없는 CHECK(PostgreSQL 자동 이름 `student_look_companion_check`, kind `core_db`에서 확인)를 지우고 이름 붙은 `ck_student_look_companion`으로 다시 만듦. 허용 목록만 넓혀 기존 행은 항상 통과(V46·V48 방식) |
| `StudentLook.COMPANIONS`, `LookCatalog.COMPANIONS` | 12종 |
| OpenAPI `StudentLookCompanion` | 12종(설정 요청·응답과 `CommunityAuthor.look`이 같이 씀) |
| 기능명세 P22, api-spec 3.12, ERD 3.1 주석 | 캐릭터 11종 해금, 값 목록 12개. api-spec 2.10 `itemKey` 설명은 `COMPANION:tori` 예시라 그대로 |
| `scripts/tests/test_student_look_contract.py` | 캐릭터 CHECK는 V49에서 읽음. 웹 `type CompanionId`는 #698 전까지 5종이라 "웹 값이 모두 OpenAPI 목록 안"으로 잠시 느슨하게(#698에서 "같음"으로 되돌림) |
| GitOps local `core-service.yaml` | 마이그레이션 리비전 v49 |

### 호환

- 기존 5종을 고른 학생 설정·해금 행·원장 행은 값이 그대로라 그대로 쓰인다
- 지금 웹은 학생 아이템 목록에 모르는 `COMPANION:*` 항목이 와도 친구 목록을 웹 12종 기준으로 그려 화면이 깨지지 않는다. 웹은 #698 전까지 새 7종을 보내지 않고, 다른 경로로 새 값이 저장되면 `readLook`이 기본(솜뭉치)으로 보여 준다(코드로 확인, 실서버 확인 전)
- 커뮤니티 작성자 `look.companion`에도 새 값이 나올 수 있으나 웹 #698 전에는 새 값을 저장할 화면이 없다

### 검증

- `RewardIntegrationTest`: 학생 아이템 목록에 캐릭터 12개·순서·이름·가격, 새 값 `snow` 해금(150 차감)·저장, 해금 전 저장 409 `LOOK_LOCKED`, 잔액 부족 409, 목록 밖 404, 기존 해금 행(`COMPANION:tori`) 그대로 저장
- `StudentLookIntegrationTest`: 목록 밖 값(`dragon`·웹 id `cotton`) 422, DB가 12종은 받고 목록 밖 값은 거부
- `scripts/check_db_migrations.py`(일회용 PostgreSQL), `scripts/tests` 전체

## 33. LLM 미산정 경보 정리 (#764, 2026-11-18)

운영 `llm-unpriced-calls`(`max(llm_usage_month_to_date_unpriced_calls) > 0`)가 11/17 A 계정 재가동 직후부터 계속 켜져 Discord 알림이 4시간마다 반복됐다. 월 누적값을 보므로 한 건만 생겨도 월말까지 꺼지지 않는다.

### 운영 기록 (11/18, A 계정 읽기 전용 집계)

- 11월 `llm_usage` 7,398건 중 `cost_usd` null 6,803건. 그중 6,748건은 #651 단가 등록 전 11/03~05의 `gpt-6.1-terra`(JUDGMENT·FOLLOWUP·ANALYSIS) 기록이다. 과거 값 유지 원칙상 다시 계산하지 않는다
- 재가동 뒤 새 미산정은 Veo 40건(THEME_VIDEO)·M2 5건(`m2-klue-essay@3.1-1112b`·`m2-klue-narrative@3.0-1112b`, 토큰 null)뿐이었다. 실제 단가 누락은 없었다

### 정한 것

| 경우 | 저장 | 미산정(`unpricedCalls`·월 누적 지표) | 관리자 화면(FN-ADM-19) |
|---|---|---|---|
| 단가 등록 모델, 토큰 있음 | 단가로 계산 | 아님 | 비용 합계 |
| 단가 0 모델(클러스터 안 M2 등) | 토큰이 없어도 `cost_usd` 0 | 아님 | 비용 0 |
| 별도 청구 모델(Veo GCP 초 단위, 리포트 Gemma SageMaker 인스턴스 시간 단위 #747) | `cost_usd` null, `billed_externally` true | 아님 | "별도 청구 N건"(`externallyBilledCalls`) |
| 미등록 모델, 또는 단가가 있는데 토큰 null | `cost_usd` null | 미산정 | 비용 null, "비용 미산정 N건" |

- **단가 0**: `app.llm-pricing`에 `{input: 0, output: 0}`으로 `m2-klue-essay`·`m2-klue-narrative`를 넣었다. 입력·출력이 모두 0이면 토큰이 없어도 0으로 저장한다. 출력만 0인 임베딩은 그대로 토큰이 있어야 계산한다
- **레지스트리 이름**: 정확한 모델명이 표에 없으면 `이름@버전`의 `이름`으로 찾는다. scoring은 `name@version`으로 보내므로(`m2-klue-essay@3.1-1112b`) 새 모델 버전을 올릴 때마다 단가를 다시 넣지 않아도 된다. 정확한 이름이 있으면 그쪽이 우선이다
- **별도 청구**: 새 설정 `app.llm-billed-externally`(모델 이름 목록, 같은 이름 규칙)와 V53 `llm_usage.billed_externally`(기존 행은 false로 채우고 기본값은 두지 않음, core가 매번 넣음). `cost_usd`처럼 소비 시점에 정해 저장하므로 목록을 바꿔도 과거 행은 바뀌지 않는다. 단가가 있으면 단가가 우선이다. 테이블에 표시를 남긴 이유: 조회 때 설정 목록으로 나누면 목록 변경이 과거 집계를 바꾸기 때문이다
- **Gemma 전환**: 리포트 Gemma가 EKS 안 sLLM으로 옮기면(#742·#747) `gemma-4-26b-a4b-it-qat-awq-int4`를 별도 청구 목록에서 빼고 단가 0으로 넣는다
- **API**: `UsageSummary.externallyBilledCalls`(필수, 0 이상)를 더했다. `costUsd`는 미산정이 없으면 별도 청구를 뺀 저장 비용 합계(그 종류가 모두 별도 청구면 0)이고, 미산정이 있으면 지금처럼 null이다(#764 당시). 웹은 별도 청구가 있을 때만 "· 별도 청구 N건"을 붙인다
- **#1187 뒤 규칙**: `costUsd`는 비용이 산정된 호출만 더하고, 산정된 호출이 0건이고 미산정이 있을 때만 null이다(미산정 수는 그대로 `unpricedCalls`). 응답 전에 끊긴 실패 몇 건 때문에 묶음 전체 비용이 미측정으로 보이던 것을 고쳤다. 토큰이 빠진 호출은 `unmeasuredTokenCalls`로 센다(M1·M2·`THEME_VIDEO`는 토큰 개념이 없어 제외). 근거는 `LlmUsageRepository.xml` `summarize`, [api-spec](../design/api-spec.md)
- **경보**: `max(delta(llm_usage_month_to_date_unpriced_calls[1h])) > 0`, for 1m. 최근 1시간에 새 미산정이 생기면 울리고 1시간 동안 더 생기지 않으면 해제된다. 월초에 누적이 0으로 돌아가면 delta가 음수라 울리지 않는다. gauge는 core가 DB에서 다시 읽은 값이라 core 재시작으로 값이 튀지 않는다
- **model 라벨은 붙이지 않음**: 모델별 시계열로 나누면 처음 미산정이 생긴 모델의 시계열은 첫 값부터 1이라 그 시계열 안의 delta가 0이 되어 오히려 놓친다. 경보가 울리면 `llm_usage`에서 최근 1시간 `cost_usd IS NULL AND NOT billed_externally` 행의 model을 본다
- 11월 운영 누적 6,803건은 그대로 남는다. 새 규칙은 누적값과 무관해 배포 직후 해제된다

### 검증

- `LlmUsageQueryTest`: 단가 0 M2(토큰 null, 레지스트리 버전 두 개) → 비용 0·미산정 0, Gemma(정확한 이름·`@버전`) → 별도 청구 2·미산정 0, 같은 종류의 미등록 sLLM → 미산정 1·비용 null, Veo → 별도 청구 1·비용 0·월 누적 미산정 0, `이름@버전`이 등록 이름 단가로 계산, 기존 토큰 null(단가 있음) → 미산정 그대로
- `ModelVersionHttpTest`: 응답에 `externallyBilledCalls` 0
- `scripts/tests`: `test_admin_operations_contract`에 추가 칸·설명을 걷어낸 기존 지문 유지 확인
- 운영 경보 검증기(`verify_chart.py` → `verify.py`): 가속 사본은 `[1h]`를 `[1m]`로 줄여 새 미산정 발생 → 누적이 그대로여도 해제 → 월초 0 초기화에 발생하지 않음
- `scripts/check_db_migrations.py`(일회용 PostgreSQL): V53 적용·ERD 대조 통과. 저장소 규칙상 기본값을 두지 않아(V18과 같음) 기존 행을 false로 채운 뒤 DEFAULT를 지운다
- local kind(2026-11-18): 이 브랜치 core·V53 적용 뒤 scoring M2 실제 채점 1회 → `llm_usage` `M2`·`m2-klue-narrative@3.0`·토큰 null·`cost_usd` 0·`billed_externally` false, 미산정 지표 그대로. 같은 식의 확인용 Grafana 규칙(for 1m)을 잠시 넣고 미등록 모델 `issue764-unregistered-model` 사용량 1건을 브로커로 보냄 → `cost_usd` null 저장, delta 약 1.05, 약 1분 26초 뒤 Pending, 약 2분 22초 뒤 Alerting. 해제는 아래 한계 참고

### 한계

- core Pod가 다시 뜨면 지표 시계열의 `exported_instance`가 바뀌어 새 시계열이 생긴다. 새 시계열의 첫 값은 delta에 들어가지 않으므로, core가 재시작되는 사이에 생긴 미산정은 경보에 잡히지 않을 수 있다(그 뒤 새로 생기는 것은 잡힘)
- 해제는 마지막 새 미산정 뒤 1시간이 지나야 한다. 운영 A 계정에는 배포하지 않았다(11/18 밤 종료). 운영 Grafana 무음 처리 여부는 따로 정한다
- 별도 청구 비용(Veo·리포트 Gemma)은 여전히 월 예산 합산에 들어가지 않는다. 그 금액은 GCP·AWS 청구서로 본다

## 34. 재학습 자동 등록·표현 검토 중계 (#728, 2026-11-22)

에픽 #688 재학습 자동화의 core 몫. 설계는 #725(api-spec 2.8·4.1.5·5.2.3, ERD 3.5, 시퀀스 9.1) 그대로다. 학습 쪽 검토 대기는 #727([learning 보고서](learning.md)), 재학습 작업은 #729·#730.

### 바꾼 곳

- **재학습 계정**: V55가 고정 UUID `00000000-0000-4000-8000-0000000f0725`의 `user_account` 1행(ADMIN, `mlops-pipeline@system.invalid`, 비밀번호·권한 없음)을 넣는다. 설정 `app.model-registry.pipeline-actor-id`(기본값 같은 UUID). UUID 값은 설계에 없어 정했다(`f0725` = 설계 이슈 #725)
- **추천 태그**: `EvaluationEvidence.recommendation`(선택, 모든 출처). 형식 검사와 글자 수는 api-spec 5.2.3 "구현(#728) 세부". 활성화·복귀 검사에는 쓰지 않는다(NFR-AIQ-05)
- **자동 등록** `POST /internal/model-versions`(ops 토큰만, `InternalCallerPolicy`·`app.internal.callers.ops`·gitops `INTERNAL_TOKEN_OPS` 선택): 규칙 검사 → 트랜잭션 밖에서 사전 검사(actor 재학습 계정) → `FAIL`이면 422와 확장 필드 `preflight` → `PASS`면 관리자 등록과 같은 저장·감사(`MODEL_REGISTER` detail에 `datasetSha256`). 활성화하지 않는다. 관리자 공개 등록은 `PIPELINE` 출처를 400으로 막는다
- **관리자 표현 검토** `GET /admin/expression-reviews`·`PUT …/{id}/label`(SERVICE_OPS): `LearningExpressionReviewClient`가 learning으로 넘기고 허용한 칸만 가진 타입으로 바꾼다(#907). 감사는 `EXPRESSION_REVIEW_VIEW`(보여 준 항목 ID)·`EXPRESSION_REVIEW_LABEL`(라벨, learning에 넘기기 전). 실패 처리는 api-spec 2.8 "구현(#728)"
- 계약 `core-service.yaml`: 위 경로 3개와 `PipelineRegisterModelVersion`·`ModelRecommendation`·`ExpressionReview*`·`Problem.preflight`

### 정한 것

- 라벨 감사는 설계대로 한 줄(`EXPRESSION_REVIEW_LABEL`)이다. 관리자 미션처럼 요청·결과 두 줄로 남기는 안도 있었지만 설계와 다르고 꼭 필요하지 않아 쓰지 않았다. 그래서 learning이 실패해도 감사에는 라벨 요청 한 줄만 남고, 운영자에게는 확인 번호(감사 ID)를 보여 준다. 200인데 모양이 틀리면 502 `LEARNING_INVALID_RESPONSE`, 결과를 모르면(시간 초과·5xx·ID·라벨 불일치) 503 `LEARNING_UNAVAILABLE`(#907)
- `RegistrationMetadata.datasetSha256`은 값이 없으면 JSON에 넣지 않는다. 기존 관리자 등록 본문 모양을 바꾸지 않기 위해서다(처음 구현 때 `null`이 실려 관리자 등록이 400이 된 것을 시험에서 잡음)

### 검증

- 개발 PC(Docker) core `gradlew cleanTest test` 746개 중 통과 743(실패 0, 건너뜀 3은 로컬 서비스가 있어야 도는 `ModelLoadingLocal`·`ModelPreflightLocal`·`ModelVersionBrowser`), 2026-11-22
- `PipelineRegistrationHttpTest` 7개: PASS 등록(재학습 계정 감사·활성화 안 함), FAIL 422+`preflight`, scoring 오류 502, 409, 규칙 위반은 사전 검사 전 거부, ops 토큰 정책, 관리자 `PIPELINE` 400
- `AdminExpressionReviewHttpTest` 7개: 목록 중계(ADMIN·빈 학생 범위, 학생 ID 등 다른 칸 버림, 보여 준 ID 감사), 기본값·빈 쪽, 잘못된 조회 400·learning 형식 오류 502·learning 400 외 오류 503(둘 다 감사 없음), 라벨 감사 후 전달, 잘못된 라벨 400(감사·호출 없음), learning 404·라벨 응답 모양 오류 502·결과 모름 503(보낼 때마다 감사 1줄), SERVICE_OPS만. 상태·시험 수는 #907 뒤 기준이 아래 "후속"
- `ModelVersionHttpTest`: 추천 태그 저장·응답·잘못된 6가지 422
- `scripts/tests` 410개 중 통과 392(Windows unittest, 실패 0·건너뜀 18), 최종은 CI. 대상(`test_model_registry_contract` 문서 경로 7개·내부 경로 보안, `test_admin_operations_contract` 지문 예외 #728)
- 로컬 확인(2026-11-22, compose e2e·합성 자료): 관리자 화면 라벨 2건 → learning 반영·감사, ops 자동 등록(사전 검사 PASS·REGISTERED)·추천 태그 표시. 경계 구간 행 자동 생성은 범위 밖

### 한계

- 사전 검사 연결 실패(503)는 새 시험에 없다. 기존 사전 검사 중계(#368)의 동작을 그대로 쓴다
- 실제 재학습 작업의 호출은 #729·#730에서 확인한다

### 후속: 계층·오류 상태 (#907, 2026-11-23)

- 계층(architecture 2.2): 감사는 `admin/service/ExpressionReviewAuditService`(`viewed`·`labeled`, `REQUIRES_NEW`)를 거친다. `MissionAuditService`의 `requested`·`finished`는 action 뒤에 접미사를 붙여 쓰지 않았다. action 이름·detail·한 줄은 그대로다
- 응답 해석과 관리자 컨텍스트(빈 학생 범위)는 `learning/client/LearningExpressionReviewClient`로 옮겼다. service는 관리자 확인·감사·ID와 라벨 대조만 한다. 본문 `{label}`은 controller DTO가 검사한다(JSON이 아닌 Content-Type은 415)

| 경우 | 전 | 후 |
|---|---|---|
| 목록 200인데 모양 오류 | 503 `LEARNING_INVALID_RESPONSE` | 502 `LEARNING_INVALID_RESPONSE`(감사 없음) |
| 목록 learning 400 외 오류 | 503 `LEARNING_INVALID_RESPONSE` | 503 `LEARNING_UNAVAILABLE`(감사 없음) |
| 라벨 200인데 모양 오류 | 503 `LEARNING_UNAVAILABLE` + 확인 번호 | 502 `LEARNING_INVALID_RESPONSE` + 확인 번호 |
| 라벨 결과 모름(시간 초과·5xx·ID·라벨 불일치) | 503 `LEARNING_UNAVAILABLE` + 확인 번호 | 그대로 |

- 200이 아닌 2xx도 모양 오류로 본다. `createdAt`·`labeledAt`은 계약대로 date-time인지도 검사한다
- 감사 service 시험은 시험 트랜잭션으로 묶지 않는다(`IntegrationTestSupport`). 커밋 안 된 관리자 행을 `REQUIRES_NEW` 감사가 FK로 기다리며 멈춘다
- 검증(2026-11-23, 개발 PC): core `cleanTest test` 756개 중 통과 753·실패 0·건너뜀 3(`AdminExpressionReviewHttpTest` 9·`LearningExpressionReviewClientTest` 6·`ExpressionReviewAuditServiceTest` 2 포함), learning 660개 중 통과 657·실패 0·건너뜀 3, 웹 단위 419·types·lint, 브라우저 2파일 39, 계약 검사 스크립트 13개 통과, `scripts/tests` 410개 중 통과 392(실패 0·건너뜀 18). 전체 브라우저는 CI
- 남은 것: #608 예외인 `AdminLearningService`(통계·관리자 미션)는 같은 `LEARNING_INVALID_RESPONSE`를 503으로 낸다(#907 범위 밖)

## 35. 추억 그림책 무료 책장 4주 (#999, 2026-11-24)

에픽 #1001 core 몫. 설계는 #997(api-spec 2.5.1 "무료 책장", 결정 기록 B6) 그대로, 웹 표시는 #1000.

### 바꾼 곳

- **API 응답** `GET /children/{childId}/memory-books/rounds`의 `MemoryBookRoundPage`에 `lockedCount`(무료라 숨긴 회차 수, 유료 0)·`canCreate`(발급 가능 여부) 추가. 기존 칸은 그대로이고 무료일 때 `items`·`totalElements`·쪽 나누기가 노출 회차 기준으로 바뀐다
- 무료는 `weekStart ≥ 이번 주 월요일(KST) − 28일`인 회차만(진행 중인 주는 learning이 이미 빼므로 최대 4주). 유료는 전과 같다
- 판정: `ProductEntitlementService.beginMemoryBook`의 `features.memoryBook` 판정(값이 없으면 구독 중만, boolean이 아니면 503)을 `memoryBookEnabled`로 꺼내 발급과 회차 목록이 같이 쓴다. 판정 규칙은 바꾸지 않았다
- 계약 `core-service.yaml`: `MemoryBookRoundPage` 두 칸(required 포함)과 `listMemoryBookRounds` 설명

### 정한 것

- 무료는 learning 앨범 첫 쪽을 최대 크기(100)로 한 번 읽어 core에서 거르고 쪽을 나눈다. 앨범이 최근 주부터 정렬되어 4주 안 회차는 앞부분에 모두 있고, `lockedCount`는 learning 전체 수 − 노출 수다. learning API는 바꾸지 않았다
- `canCreate`는 이용권 판정만 담는다. 하루 한도·원문 공개는 발급 때 기존 오류로 알린다(원문 공개 조건은 2026-11-26 #1061로 없어짐, 38절)
- 숨긴 회차의 기록·이미 만든 그림책은 지우지 않는다. 발급 목록·받기는 바뀌지 않아 보관 기간 안 그대로 쓸 수 있고, 결제하면 다음 조회부터 전체가 보인다

### 검증

- `MemoryBookIntegrationTest` 9개 통과. 새 시험: 이번 주 월요일 − 7~35일 회차 5개에서 무료는 4개(−28일 포함·−35일 제외)·`totalElements` 4·`lockedCount` 1·`canCreate` false, `page=1&size=2`는 3·4번째, 아주 큰 `page`는 빈 쪽, 구독하면 5개·`lockedCount` 0·`canCreate` true. 무료 발급 403 `PREMIUM_REQUIRED` 시험 유지
- 개발 PC(Docker) core `gradlew cleanTest test` 772개 중 통과 768·실패 1·건너뜀 3(2026-11-24). 실패는 이번 변경과 관계없는 `AiClientTest`의 시간 제한 시험 1개로, 단독 재실행에서 15개 모두 통과
- `scripts/tests` 429개 중 통과 411(Windows unittest, 실패 0·건너뜀 18). `test_memory_book_contract` 7개(data class 칸 = 계약 properties = required)

### 한계

- 웹 책장 잠금 안내·비교표 연결은 #1000

## 36. 추억 그림책 같이 읽음 표시·토요일 저녁 알림 (#1025, 2026-11-25)

> 2026-11-26 #1061(38절)로 원문 공개 확인(403 `STUDENT_RECORDS_PRIVATE`)과 토요일 알림의 원문 비공개 자녀 제외가 빠졌다. 아래 권한 순서·조건 표·구조·시험의 해당 부분은 당시 기록이다.

core 몫. 웹 표시(책장 "같이 읽었어요" 단추·알림 설정 이름)는 #1026, learning·report PDF는 #1024.

### API

- 새 경로 `PUT /api/v1/children/{childId}/memory-books/{bookId}/read-together`. 본문 없음 → 200 그림책 응답(`MemoryBook`). 모든 응답 `Cache-Control: no-store`
- `MemoryBook`에 `readTogetherAt`(date-time, 없으면 null, required) 추가. 발급(POST)·발급 목록(`GET …/memory-books`)·책장(`GET …/memory-books/rounds`의 `book`)·같이 읽음 응답 모두 같은 칸을 싣는다. 기존 칸은 그대로라 기존 호출은 바뀌지 않는다(웹은 모르는 칸을 무시함)
- 권한·확인 순서는 받기와 같다: 학부모 세션(403 `FORBIDDEN`) → 연결·법정대리인 동의(403 `CHILD_NOT_LINKED`) → 현재 원문 공개(403 `STUDENT_RECORDS_PRIVATE`) → 없거나 다른 자녀 책 404 `MEMORY_BOOK_NOT_FOUND` → 만드는 중 409 `MEMORY_BOOK_NOT_READY`, 실패 409 `MEMORY_BOOK_FAILED`
- 앱 안 알림 새 유형 `MEMORY_BOOK_READ_REMINDER`. 수신 설정(`GET·PUT /notification-settings`)에 기본 켜짐으로 나오고, 설정 PUT 개수 상한이 9 → 10개
- 계약 `contracts/openapi/core-service.yaml`: 새 경로(`markMemoryBookReadTogether`, 200·401·403·404·409), `MemoryBook.readTogetherAt`, `NotificationType` enum·설명, `NotificationSettings.items.maxItems` 10

### 정한 것 (수빈 11/25 확인, 이슈의 "구현 전 확인")

| 항목 | 정한 값 | 근거 |
|---|---|---|
| 시각 | 매주 토요일 19:30 KST, `@Scheduled(cron = "0 30 19 * * SAT", zone = "Asia/Seoul")`, ShedLock `core-memory-book-read-reminder`(최대 30분·최소 1분) | 11/24 시안. 기존 `GradePromotionScheduler`와 같은 방식 |
| 대상 | 그 자녀의 `StudentAccessService.notificationParents`(연결 + 필수 동의 + 법정대리인 동의) 모두 | 학년 진급 알림과 같은 수신자 규칙 |
| 조건 | `status = 'READY'` AND `completed_at ≥ 실행 − 7일` AND `read_together_at IS NULL` AND `expires_at > 실행`인 책이 그 자녀에게 1권 이상 | "이번 주 나온 책을 아직 같이 읽지 않음". 받을 수 없는 만료 책은 알리지 않음 |
| 원문 비공개 자녀 | 보내지 않음 | 받기가 403이라 알림을 눌러도 읽을 수 없음 |
| 중복 방지 | 원천 ID `UUID.nameUUIDFromBytes("memory-book-read-reminder:{studentId}:{그 주 월요일 KST}")` + 기존 `ON CONFLICT(user_id,type,source_event_id) DO NOTHING` | 같은 토요일에 다시 돌아도(재시작·잠금 만료) 1건. 학년 진급(학생·학년도)과 같은 방식 |
| 수신 거부 | 기존 `NotificationMapper.insert`가 수신을 끈 유형을 거름 | 다른 유형과 같음 |
| 문구 | "이번 주 {별명}의 그림책이 나왔어요. 오늘 저녁 같이 읽어 보세요." | 시안의 "하린이"는 이름 뒤 '이'라 별명에 자동으로 붙일 수 없어 "{별명}의" |
| 링크 | `/parent/report?childId={childId}` | 책장이 리포트 화면 아래에 있음 |
| 같이 읽음 멱등 | `UPDATE … SET read_together_at = COALESCE(read_together_at, ?) … AND status = 'READY' RETURNING *`. 취소 API 없음 | 처음 시각을 지킴. 한 문장이라 동시에 눌러도 처음 값 하나 |
| 만료 책 | READY인데 보관 기간이 지나 `EXPIRED`로 보이는 책도 표시 허용 | 파일이 없어도 읽은 기록은 맞음 |
| 유료 판정 | 하지 않음 | 발급 목록·받기도 하지 않음. 무료로 바뀐 학부모도 이미 받은 책은 표시 가능 |
| 저장 | 시각 하나만(누가 눌렀는지 없음) | 이슈에 없음. 자녀 하나에 연결된 학부모는 한 명(V26 `uq_guardianship_one_current_parent`) |

### 구조 (architecture 2.1·2.2)

- `MemoryBookController.readTogether` → `MemoryBookService.readTogether`(권한·상태 확인, 받기와 같은 `readyBook`) → `MemoryBookJobService.readTogether`(`@Transactional`) → `MemoryBookRepository.readTogether`
- `memorybook/scheduler/MemoryBookReadReminderScheduler` → `MemoryBookReadReminderService.remind`(트랜잭션 없음, 대상 자녀 목록) → 자녀마다 `MemoryBookJobService.remindReadTogether`(`@Transactional`, 자녀별): `StudentAccessService.lockStatus`(학생 행 잠금, ACTIVE만) → `StudentLearningContextService.sharingEnabled` → 조건 다시 확인 → `notificationParents` → 별명은 `StudentAccessService.linkedStudents` → `NotificationService.memoryBookReadReminder`(`Propagation.MANDATORY`)
- 한 자녀가 실패해도 다른 자녀를 계속 처리하고, 실패가 있으면 끝에 예외로 알린다(`ReportScheduleService`와 같음). 로그에는 확인한 자녀 수·만든 알림 수·실패 수와 오류 코드만 남기고 학생 ID·별명·글은 남기지 않는다

### 같이 읽은 비율 조회 SQL (관리자 화면 없음)

읽기 전용. core 앱 계정으로 core_db에 접속해 psql로 실행한다. 기간은 책이 완성된(READY가 된) KST 날짜 `[from, to)`. 결과는 건수와 비율 한 줄이고 학생 ID·이름은 나오지 않는다. 시연 학생(`student.is_demo`)은 `scripts/retention_metrics/core.sql`처럼 기본 제외, `-v include_demo=1`이면 포함. 학생 삭제 확정 때 작업 행이 함께 지워지므로 삭제된 자녀의 책은 세지 않는다.

```sql
-- psql -X -d core_db -v from=2026-11-23 -v to=2026-12-07 [-v include_demo=1] -f read_together.sql
\set ON_ERROR_STOP on
\if :{?include_demo}
\else
  \set include_demo 0
\endif
BEGIN TRANSACTION READ ONLY;
SELECT count(*) AS ready_books,
       count(*) FILTER (WHERE j.read_together_at IS NOT NULL) AS read_together_books,
       round(100.0 * count(*) FILTER (WHERE j.read_together_at IS NOT NULL) / NULLIF(count(*), 0), 1) AS read_together_pct
FROM memory_book_job j
JOIN student s ON s.id = j.student_id
WHERE j.status = 'READY'
  AND (j.completed_at AT TIME ZONE 'Asia/Seoul')::date >= :'from'::date
  AND (j.completed_at AT TIME ZONE 'Asia/Seoul')::date < :'to'::date
  AND (:'include_demo'::int = 1 OR NOT s.is_demo);
ROLLBACK;
```

- 분모는 기간 안에 완성된 READY 책(보관 기간이 지난 책 포함), 분자는 그중 `read_together_at`이 있는 책. 같은 회차를 다시 발급한 책도 한 권으로 센다
- 책이 없으면 `read_together_pct`는 NULL
- 확인(2026-11-25): 임시 PostgreSQL 16 컨테이너에 합성 행(시연 아닌 자녀 READY 3권 중 KST 기간 안 2권·그중 1권 같이 읽음, FAILED 1권, 시연 자녀 READY 1권 같이 읽음)을 넣고 실행해 기본 `2 | 1 | 50.0`, `include_demo=1` `3 | 2 | 66.7`, 빈 기간 `0 | 0 | NULL`을 확인했다(KST 기간 경계 밖·FAILED 제외). 실제 core_db에서는 실행하지 않았다

### 검증

- `MemoryBookIntegrationTest` 13개(새 4개): 같이 읽음 저장 → 발급 목록·책장 `book.readTogetherAt` 반영, 두 번 눌러도 처음 시각, 보관 기간이 지난 책·구독 끝난 학부모도 표시 가능 / 연결 안 된 학부모 403 `CHILD_NOT_LINKED`, 학생 세션 403, 다른 자녀 책·없는 책 404, QUEUED·FAILED 409, 비공개 자녀 403 `STUDENT_RECORDS_PRIVATE`(값 안 바뀜) / 토요일 알림: 같은 토요일 두 번 실행해도 자녀마다 1건(한 학부모의 두 자녀는 각 1건), 제목·링크·원천 ID, 같이 읽은 책만·7일 지난 책만·보관 기간이 지난 책만·비공개 자녀는 없음, 다음 주에는 새로 1건 / 수신 설정에 새 유형 기본 true, 끄면 알림 없음
- `NotificationIntegrationTest`: 설정 유형 수 9 → 10
- 계약 시험: `test_memory_book_contract`(경로 4 → 5), `test_admin_operations_contract`(NotificationType·maxItems 지문), `test_core_migration_versions`(local `revision: v59`)

### 한계

- 웹 화면 표시는 #1026. 그 전까지 웹 알림 설정 화면에 새 유형이 이름 없이 보일 수 있다
- "학부모 2명이면 각 1건"은 자녀당 연결 학부모가 한 명이라(V26) 시험 데이터로 만들 수 없다. 코드는 `notificationParents`가 돌려준 학부모마다 1건을 만든다

## 37. 관리자 AI 사용량 LLMOps 지표 (#1051, 2026-11-26)

관리자 AI 사용량 화면(`/admin/usage`, FN-ADM-19)에 실패율·지연 p50·p95와 묶음 기준을 더했다. Grafana `LLM 호출`(#1028)과 같은 `llm_usage` 원천이지만 Prometheus 보존(3일)을 넘는 주간 추세·프롬프트 교체 전후 비교를 DB 기간 집계로 본다. 실시간 지연·오류율·경보는 그대로 Grafana가 맡는다(화면 안내 한 줄).

### API

- `GET /admin/ai-usage?from&to&callType&groupBy`: `groupBy`는 `CALL_TYPE`(기본)·`MODEL`·`PROMPT_VERSION`·`ERROR_CODE`·`DAY`(KST 달력 일)만 받는다. 그 밖의 값(소문자 포함)은 enum 변환 실패로 400 `VALIDATION_FAILED`
- 응답 `{period, groupBy, items:[{key, callType, ..., p50LatencyMs, p95LatencyMs, ...}]}`. `callType`은 `CALL_TYPE` 묶음에서만 값이 있고, 기록되지 않은 프롬프트 버전·오류 코드(성공 호출 포함)는 `key: null` 한 묶음(목록 끝). 기존 평균 지연·토큰·비용·미산정·별도 청구 필드는 그대로
- 실패율은 응답에 두지 않고 화면에서 `failures / calls`로 계산한다
- 묶음 식은 매퍼 `<choose>`의 고정 식에서 고르며 요청 문자열을 SQL에 넣지 않는다. `callType` 필터·366일 제한은 묶음과 함께 그대로

### 정한 것 (동섭 11/26 확인, 이슈의 "확인 필요")

1. `groupBy`는 별도 엔드포인트가 아니라 기존 엔드포인트 파라미터. 기본값이면 기존 호출과 같은 묶음이고 권한·기간 검사·KST 처리를 한 곳에서 쓴다
2. p50·p95는 정확값(`percentile_cont`)을 유지하고 새 인덱스·설정을 더하지 않는다. 근거는 아래 실측

### 366일 `percentile_cont` 실측

임시 컨테이너 `postgres:17.11-alpine`(시험과 같은 이미지, 기본 설정 work_mem 4MB·병렬 작업자 2), 365일 × 하루 20,000건 = 730만 건(1.8GB), 인덱스는 `ix_llm_usage_occurred_call (occurred_at, call_type)`만. `EXPLAIN ANALYZE` 실행 시간 3회.

| 쿼리 | 실행 시간(ms) | 계획 |
|---|---|---|
| 366일, 기존(평균만) | 471~511 | Parallel Seq Scan |
| 366일, CALL_TYPE + p50·p95 | 4,339~5,575 | Seq Scan(병렬 꺼짐), 정렬 디스크 182MB |
| 366일, MODEL + p50·p95 | 4,357~4,897 | 같음 |
| 366일, DAY + p50·p95 | 4,346~4,381 | 같음 |
| 366일, callType=JUDGMENT + p50·p95 | 680~851 | Seq Scan |
| 90일, CALL_TYPE + p50·p95 | 815~819 | |
| 30일, CALL_TYPE + p50·p95 | 341~351 | |
| 7일, CALL_TYPE·DAY + p50·p95 | 102~115 | Index Scan |

- 1년 전체는 인덱스가 있어도 전체를 훑는다. 느려지는 원인은 순서 집계가 병렬 실행을 끄고 정렬이 디스크로 넘치는 것이라 인덱스로 풀리지 않는다. work_mem 16·64·256MB에서도 3.2~3.9초
- 하루 2만 건은 현재 서비스 규모보다 크게 잡은 가정이다. 관리자 화면 한 번 조회의 최악값으로 받아들이고, 규모가 커지면 일별 사전 집계 표를 검토한다

### 화면 (web `AdminOperations.tsx` `Usage`)

- 묶음 기준 선택(호출 종류·모델·프롬프트 버전·오류 코드·일별)과 기존 호출 종류 필터, 열: 묶음 값 · 호출/실패 · 실패율 · 평균 · p50 · p95 지연 · 토큰 · 비용. 일별은 KST 날짜(요일)별 표. 차트 라이브러리는 더하지 않음
- 안내 "실시간 지연·경보는 Grafana, 이 화면은 DB 기록 기간 집계입니다."
- MSW 목업은 날짜 씨앗의 합성 `llm_usage` 행을 core와 같은 규칙(키 오름차순·null 끝, 연속 백분위, 토큰·비용 null 전파)으로 묶는다. 빈 시나리오는 빈 목록
- 원문·학생 ID·업무 ID는 응답·화면·목업 어디에도 없다(NFR-SEC-05)

### 검증

- core `LlmUsageQueryTest` 18개(새 3개): p50·p95 값(5건 300·880, 1건 50·50), 묶음 기준 5종별 키·호출·실패와 KST 일 경계, `callType` 필터 조합·다른 묶음의 `callType` null, HTTP 기본 `CALL_TYPE`·`DAY` 응답, 허용 외 `groupBy`(`day`·`call_type`·`WEEK`·`occurred_at`·`MODEL;DROP TABLE llm_usage`) 400. `ModelVersionHttpTest` 15개 통과
- web 단위 시험(`tests/adminOperations.test.ts` 새 3개: 쿼리의 `groupBy`, 열·묶음 값 표시·실패율, 목업 집계·400), 타입 검사, lint, 빌드
- 계약 시험 `test_admin_operations_contract`: 새 `groupBy`·`key`·p50·p95만 걷어 내고 나머지 지문 유지
- MSW 개발 서버에서 1440·390px, 호출 종류·일별 화면 확인(페이지 가로 넘침 없음, 표는 영역 안에서 가로 스크롤)
- Playwright `admin-contrast`·`admin-workspace-design` 35개 통과. 8열이 되어 1024px에서도 표가 영역 안에서 가로로 밀리므로 넘침 기대를 `390px만` → `1440px 미만`으로 바꿨다

### 로컬 kind 대조 (2026-11-26)

이 브랜치 core 이미지를 kind에 임시로 올리고, ai-service가 LLM stub(지연 0.2~1.7초)을 부르게 임시로 바꾼 뒤 되묻기(FOLLOWUP) 26건과 추억 검색 질의 변환(MEMORY_QUERY) 8건을 호출했다. MEMORY_QUERY는 stub이 응답 형식을 지원하지 않아 모두 `LLM_BAD_REQUEST`로 실패했다. 관리자 화면 기간은 2026-11-26 하루다. 처음 1건은 ai-service가 실제 OpenAI를 부르는 설정이라 실제 호출이었고 26건에 들어 있다.

| 값 | 관리자 화면(DB 정확값) | Prometheus·Grafana `LLM 호출` |
|---|---|---|
| FOLLOWUP 호출·실패 | 26 / 0 | 누적 26 / 0 |
| MEMORY_QUERY 호출·실패 | 8 / 8 (`LLM_BAD_REQUEST`) | 누적 8 / 8 (`LLM_BAD_REQUEST`) |
| FOLLOWUP 평균 | 1,019ms | 1,019ms (`sum / count`) |
| FOLLOWUP p50 | 841ms | 875ms (버킷 근사) |
| FOLLOWUP p95 | 1,613ms | 1,970ms (버킷 1~2초 안 보간) |
| MEMORY_QUERY 평균·p50·p95 | 744 / 535 / 1,514ms | 744 / 500 / 1,867ms |

- 건수·실패·오류 코드·평균은 같다. p50·p95는 Grafana가 히스토그램 버킷(0.25·0.5·1·2·3초…)으로 어림하므로 한 버킷 폭 안에서 다르다. 정확값이 필요한 기간 비교는 이 화면, 실시간 추세·경보는 Grafana로 나눈 근거다
- 묶음 기준별 화면(호출 종류·오류 코드·프롬프트 버전·일별)은 같은 34건을 각 기준으로 나눠 합이 맞았다(일별 34 / 8, 실패율 23.5%)
- Grafana 패널은 `rate`·`increase`라 새 속성 조합이 처음 나타난 값은 그래프에 덜 잡힌다(#1028 한계와 같음). 누적 값은 Prometheus에서 직접 확인했다

### 한계

- Grafana p95는 히스토그램 버킷 근사라 이 화면의 정확값과 다를 수 있다(위 표)
- 브라우저 회귀 `parent-admin-browser.mjs`의 AI 사용량 기대(빈 안내 → 판정 행·p95 열)를 고쳤다. 이 스크립트와 `admin-model-browser.mjs`·`admin-completion-browser.mjs`는 AI 사용량에 닿기 전 다른 화면 단계(자녀 등록 안내·모델 평가 근거·문의 답변)에서 멈춰 AI 사용량 부분은 이 스크립트들로 확인하지 못했다

## 38. 학생 원문 공개 비공개 차단 제거와 법정대리인 동의서 1.2 (#1061, 2026-11-26)

에픽 #1064의 core 몫. 학부모 원문 제공 조건을 학생 전역 공개 설정(#206)에서 연결 + 현재 법정대리인 동의(GUARDIAN 1.2)로 바꿨다. 문구·결정은 [auth-account 20절](auth-account.md#20-원문-제공-법정대리인-필수-동의-1064)(#1058), report·ai는 [report 34절](report.md#34-학생-원문-공개-분기-제거-1060-2026-11-26)(#1060), migration은 [infra 9.33](infra.md#933-법정대리인-동의서-12-시드-1061-v60-2026-11-26).

### API

| 구분 | 바뀐 것 |
|---|---|
| 삭제 | 오류 코드 403 `STUDENT_RECORDS_PRIVATE`. 학부모 답변 목록·상세·근거, 분석 대화(생성·질문·재시도·근거·후보 확인), 리포트 근거·고정 대화·받기, 추억 그림책 회차 목록·발급·목록·받기·같이 읽음에서 뺐다. 동의가 없거나 낡으면 기존대로 403 `CHILD_NOT_LINKED`. 오류를 없애는 쪽이라 옛 웹도 그대로 동작 |
| 호환 유지(폐지 예정) | `GET·PUT /students/me/sharing-preferences`, `GET /children/{childId}/sharing-preferences`는 경로·권한·본문 검사(누락·null 400)를 그대로 두고 항상 `parentSharingEnabled: true`. PUT은 값을 저장하지 않는다. 리포트 상세·내부 학생 프로필의 `parentSharingEnabled`도 항상 true. 계약에 `deprecated: true`·`const: true` 표시 |
| 리포트 상세 | 공개 설정으로 원문·인용·돌아보기·되묻기를 지우지 않는다(서술은 이용권, 일일 문제 원문은 기존 P13 스위치 그대로) |
| 분석 대화 리포트 설명 | 주간 리포트 설명을 분석 에이전트에 넘기는 조건이 프리미엄(`narrativeEnabled`)만 남음 |
| 토요일 같이 읽기 알림 | 원문 비공개 자녀 제외 조건을 뺐다(수신자는 기존 연결 + 필수 동의 + 법정대리인 동의) |
| 계약 | `contracts/openapi/core-service.yaml` 위 오류 설명·폐지 예정 표시, `report-service.yaml` `answerTimes` 설명의 "원문 비공개(#206)" 문구(report `app/query/schemas.py`와 같이) |

호환으로 남긴 이유: `docs/README.md` DB migration·API 변경 규칙(#1076). 지금 웹(#1062 전)은 공개 설정 API를 부르고, 리포트 화면은 `parentSharingEnabled === true`일 때만 파일 받기·원문 근거를 켠다. 경로·필드·칼럼 삭제는 #1062 배포 뒤 #1078에서 한다.

### 구현

- `StudentLearningContextService`: `sharingEnabled`·`requireShared`와 매퍼 `sharingEnabled`·`updateSharing`을 지웠다. `ownSharing`·`parentSharing`은 권한·연결 확인 뒤 상수 true만 돌려준다(DB 읽기·쓰기 없음)
- 리포트 상세·받기(`ReportViewService.record`)는 공개 확인이 학생 행 잠금(`FOR UPDATE`, 부모 → 학생 순서)을 겸하고 있었다. 같은 순서를 지키려고 `StudentAccessService.lockStatus`로 학생 행을 잠그고 ACTIVE가 아니면 기존과 같은 404 `NOT_FOUND`
- 분석 대화는 이미 `lockStudent`로 잠그므로 공개 확인만 뺐다. `ReportDocument.withoutOriginals`는 쓰는 곳이 없어 지웠다
- 동의서 1.2는 V60 시드뿐이다. 현재 판 조회·재동의 화면·이관 수락(`/guardian-transfers/{id}/accept`의 낡은 문서 거부)은 기존 코드 그대로 1.2를 요구한다

### 시험

- 삭제: `StudentSharingTest`·`StudentSharingBoundaryTest`·`StudentSharingDatabaseTest`(저장·잠금 규칙이 없어짐). `StudentSharingHttpTest`는 호환 동작(항상 true, PUT 무시·검사 유지, 권한 그대로)으로 바꿈
- `ConsentChildrenTest`: 시드 시험에 GUARDIAN 1.2(2026-11-27, 1.1 본문 + 한 구절) 반영. 새 시험: 실제 V54 1.1로 등록한 자녀가 V60 1.2가 현재 판이 되면 `CONSENT_REQUIRED`·학생 세션·학부모 자녀 화면 403이고, 1.2 재동의 뒤 복구(시험 안에서 시행일을 옮겨 날짜와 관계없이 돎)
- `GuardianTransferIntegrationTest`: 새 GUARDIAN 판이 나오면 낡은 판으로 수락은 `CONSENT_DOCUMENT_CHANGED`, 보내는 학부모도 재동의 전에는 `CHILD_NOT_LINKED`, 현재 판으로 수락하면 그 판에 동의가 저장됨
- `ReportEntitlementIntegrationTest`: 공개 설정 없이 리포트 상세가 원문을 그대로 주고 `parentSharingEnabled`는 true. 상세·파일 서명 중 법정대리인 동의가 사라지면 403 `CHILD_NOT_LINKED`이고 조회·사용 기록이 남지 않음
- `MemoryBookIntegrationTest`: 비공개 403 시험을 법정대리인 동의 없음 403 `CHILD_NOT_LINKED`로 바꿈(learning 호출 없음, 같이 읽음·토요일 알림 포함)
- 고정값 정리: `ReportFixtures`·`ReportHttpTest`·`ReportExplanationsForAnalysisTest`·`ReportClientTest`·`ReportTemplateHttpIntegrationTest`(선택 실행 Python 검증의 비공개 모드 삭제, `scripts/verify_report_template_rendering.py`)·`DashboardIntegrationTest`·`LearningProxyIntegrationTest`
- scripts: `test_memory_book_contract`, `test_admin_operations_contract`(#317 403 정규화), `test_dashboard_openapi`의 비공개 코드 시험은 "계약에 남지 않음" 확인으로 바꿈

### 남은 것

- 호환 경로·필드와 `student.parent_sharing_enabled` 삭제는 #1078(#1061 릴리스와 #1062 배포 뒤). [39절](#39-학생-원문-공개-호환-경로필드-삭제-1078-2026-11-29)
- 웹 학생 공개 설정 화면·비공개 안내 제거와 첫 둘러보기 고지는 #1062, 데이터 스크립트 호출 제거는 #1063(PR #1066, 이 PR 뒤 병합)

## 39. 학생 원문 공개 호환 경로·필드 삭제 (#1078, 2026-11-29)

38절에서 호환용으로 남긴 경로·필드·칼럼을 지웠다. 착수 조건: #1061·#1062·#1060이 들어간 2차 릴리스(#1089, digest PR #1090)가 prod에 반영됨([infra 9.36](infra.md#936-2차-릴리스-a-배포와-보호-규칙-첫-digest-pr-1084-2026-11-2627)). 웹은 #1062부터 이 경로를 부르지 않고 필드를 읽지 않으며, report는 #1060부터 내부 프로필 필드를 읽지 않는다. migration은 [infra 9.37](infra.md#937-studentparent_sharing_enabled-삭제-1078-v61-2026-11-29).

### API

| 구분 | 바뀐 것 |
|---|---|
| 경로 삭제 | `GET·PUT /students/me/sharing-preferences`(학생), `GET /children/{childId}/sharing-preferences`(학부모). 지금은 404 |
| 응답 필드 삭제 | 리포트 상세 `parentSharingEnabled`, 내부 학생 프로필(`GET /internal/students/{studentId}/profile`)의 `parentSharingEnabled`. 내부 프로필은 `{studentId, nickname, grade}` |
| 계약 | `contracts/openapi/core-service.yaml`에서 위 경로 3개, `StudentSharingPreference`, `ReportDetail`·`InternalStudentProfile`의 `parentSharingEnabled` 삭제 |

### 구현

- 삭제: `StudentSharingController`, `StudentLearningContextService`의 `SharingPreference`·`ownSharing`·`parentSharing`. 남은 `requireLinked`는 기존 호출처 그대로
- `ReportQueryService.detail`이 응답에 상수 true를 넣던 줄과 `InternalStudentProfile.parentSharingEnabled` 기본값 삭제
- `V61__drop_student_parent_sharing.sql`로 `student.parent_sharing_enabled` 삭제

### 시험

- 삭제: `StudentSharingHttpTest`
- `InternalStudentProfileDatabaseTest`·`InternalStudentProfileHttpTest`: 응답 필드 `{studentId, nickname, grade}`
- `ReportHttpTest`: 기대 응답에서 필드 삭제. `ReportEntitlementIntegrationTest`: 리포트 상세에 `parentSharingEnabled`가 없음을 확인
- scripts: `test_student_profile_contract`(필드 집합), `test_account_management_contract`(내부 프로필 설명에 필드 없음), `test_admin_operations_contract`(ReportDetail 정규화 삭제), `verify_db_schema.py`(비공개 기본값 칼럼 목록에서 삭제)
- web e2e: 칼럼이 있을 때만 값을 켜던 임시 함수 `allowParentOriginals`와 호출 삭제(`tests/e2e/support/memoryBook.ts` 등). sharing-preferences를 부르지 않는지 보는 web 회귀 방지 시험과, 옛 필드를 무시하는지 보는 report 시험은 그대로 둠

### 되돌리기

- 직전 prod core(`main-44887ccdc754`)는 이 칼럼을 읽거나 쓰지 않고, 웹은 두 릴리스 모두 경로를 부르지 않아 앱 이미지 revert는 가능하다. 되돌리면 호환 경로가 다시 생길 뿐이다
- 칼럼은 복구되지 않으므로 DB는 fix-forward(infra 9.37)

## 40. 결제·탈퇴 이용권 만료 판정 시계 통일 (#1082 CI 후속, 2026-11-28)

- `PaymentIntegrationTest`는 `paymentClock`을 2026-10-28로 고정하지만 탈퇴 가능 여부 SQL은 DB의 `CURRENT_TIMESTAMP`를 사용했다. 합성 이용권의 만료 시각인 2026-11-28 09:00 KST 이후에는 결제 권한은 유효하고 탈퇴만 허용되는 서로 다른 판정으로 `ci-core-service`와 `core-contracts`가 함께 실패했다.
- `WithdrawalEligibilityService`도 `paymentClock`을 주입받고 현재 시각을 repository·MyBatis에 전달한다. 만료일 09:00 KST 경계, 자동 갱신 중·갱신 실패·미처리 환불·진행 중 결제의 탈퇴 차단 조건은 유지한다. API·DB 스키마 변경은 없다.
- 실제 PostgreSQL 통합 검사에 만료 1초 전·정확한 만료 시각·1초 후와 만료 뒤 자동 갱신/갱신 실패 차단을 추가했다. 원래 실패한 상품 스냅숏·권한 검사도 그대로 유지한다.
- 로컬 `PaymentIntegrationTest` 41개와 `AccountHttpTest` 9개, 총 50개 통과(격리된 PostgreSQL 컨테이너). 외부 PG는 합성 대역을 사용했다.
- 2026-11-29 중단했던 전체 검증 재개: core 787개 통과·기존 별도 실행 조건 3개 제외, 실패·오류 0개. JAR 빌드와 실제 생성 산출물의 core 계약 검사 9종 통과([testing-ci 11.1절](testing-ci.md#111-중단-후-로컬-전체-검증-2026-11-29)).

## 41. 분석 대화 답변 평가 표본 지정·저장 API (#1161, 에픽 #1160, 2026-12-02)

- 목적: 자동 품질 지표·오류 신고 밖에 "학부모가 답변에 만족했는지"를 직접 받는 신호를 둔다. 대상은 학부모 분석 대화의 LLM 답변뿐이다(에픽 #1160 적용 대상 결정).
- 표본 지정: core가 완료 저장(`ConversationService.complete`) 때 `source`가 `LLM`·`LLM_RETRY`이면 `app.analysis.rating-sample-rate`(기본 0.2, `ANALYSIS_RATING_SAMPLE_RATE`) 확률로 `feedback_requested`를 정하고, 같은 값을 SSE `result`의 `feedbackRequested`(그리고 `rating: null`)로 보낸다. `TEMPLATE`·범위 확인·실패는 항상 false. 비율 조정·편향 확인을 서버 한 곳에서 하려고 web이 아니라 core가 정한다. 관리자 재처리도 같은 완료 경로라 같은 규칙이다.
- 버전 저장: ai `result.versions.prompt`·`model`을 공개 응답에서 빼던 그대로 두고 `conversation_message.prompt_version`·`model_version`(V2부터 있던 빈 칸)에 저장한다. 버전별 만족도 비교(#1163)의 기준이다.
- 저장 API: `PUT /api/v1/conversations/{conversationId}/messages/{messageId}/rating` `{rating: GOOD|BAD}` → 204. 다른 학부모의 대화는 403(기존 상세·근거 조회의 404 은닉과 달리 에픽 계약대로 403), 없는 대화·그 대화 밖 메시지 404, 평가를 요청하지 않은 메시지 422 `VALIDATION_FAILED`, 값 오류 400. 같은 값 재전송은 변화 없이 204, 다른 값은 덮어쓴다(이력 없음). 대화 상세 메시지에 `feedbackRequested`·`rating`이 있어 이력을 다시 열면 web이 상태를 복원한다(web #1164).
- DB(V62): `feedback_requested boolean NOT NULL DEFAULT false`, `rating`(CHECK `GOOD`·`BAD`), `rated_at`, "평가는 요청한 메시지에만, 시각과 함께" CHECK. 기본값 false는 묻지 않는 쪽으로 닫힌 값이라 ERD 검사기의 기본값 예외 목록에 넣었다(평가 칸을 모르는 기존 삽입 경로 유지).
- 지표: 저장한 값이 바뀔 때 OTel 카운터 `llm.user.ratings`(`call_type=analysis`·`rating`·`prompt_version`)를 커밋 뒤 1 늘린다. 원문·학부모/학생 ID·메시지 ID는 넣지 않는다(NFR-SEC-05). 평가를 바꾸면 한 번 더 세므로 정확한 메시지 단위 비율은 주간 SQL(#1163)로 본다.
- 하지 않음: BAD 사유 입력(기존 오류 신고 사용), 평가 기반 자동 전환, Langfuse score, 경보.

## 42. 학부모 분석 대화 하나 삭제 API (#1275, 2026-12-07)

- 목적: 학부모가 「기록에 물어보기」 이전 대화를 하나씩 지운다. 그전에는 대화가 탈퇴·자녀 삭제 때만 한꺼번에 지워졌다(api-spec 「대화 이력은 이용 중 보관, 탈퇴·자녀 삭제 시 파기」).
- API: `DELETE /api/v1/conversations/{conversationId}` → 204. `ConversationService.delete`가 기존 `locked`(학부모→학생→대화 잠금 순서, #45)로 본인 대화·자녀 연결·동의를 확인하므로 남의 대화와 없는 대화는 상세 조회와 같이 404 `NOT_FOUND`, 연결·동의가 없으면 403.
- 답을 만드는 중이면 409 `ANALYSIS_IN_PROGRESS`(기존 `conflict()`): RUNNING 메시지가 있고 대화 `updated_at`이 130초 안이거나, 다시 시도 요청(`conversation_job_retry`)이 QUEUED·RUNNING일 때. 130초는 질문 받을 때 멈춘 작업자를 끝난 것으로 보는 기준과 같고, 두 곳이 어긋나지 않게 `stale()` 함수 하나로 묶었다(기존 `prepareFor`의 같은 식을 이 함수로 바꿈).
- 지우는 것: `message_evidence` → `conversation_message` → `conversation` 순서(탈퇴 때 쓰는 `ConversationTransferMapper`와 같은 순서, 조건만 대화 하나). `conversation_job_retry`는 메시지 FK `ON DELETE CASCADE`(V19), 리포트 양식 제안 연결 `proposal_conversation_id`는 `ON DELETE SET NULL`(V22)로 따라간다.
- 남기는 것: 결제 사용 기록 `payment_premium_usage`(kind `CONVERSATION`)는 지우지 않는다. 하루 질문 한도(프리미엄 30회)는 이 기록으로 세므로, 대화를 지워도 이미 쓴 횟수는 돌아오지 않는다. 운영 정정 `correction`(target_type `ANALYSIS`)도 자녀 삭제 때처럼 그대로 둔다.
- 다시 로그인 확인(재인증)은 받지 않는다. 학부모 자신의 질문 기록이고 자녀 학습 기록 삭제(P09 `CHILD_DELETE`)와 다르다.
- 계약: `contracts/openapi/core-service.yaml`에 `delete_conversations_conversationId`, api-spec 2.4 표·보관 문구, 기능 명세 FN-AGT-11, 클래스 다이어그램 `ConversationController`·`ConversationService`에 `delete`를 더함.
- 시험: `ConversationIntegrationTest`에 1건(남의 대화 404, RUNNING 409, 재시도 대기 409, 지운 뒤 상세 404·메시지·근거·재시도 0건·목록 0건, 결제 차감 1회 그대로, 200초 멈춘 RUNNING은 204). 이 클래스 26건, core 전체 803건(건너뜀 3) 통과. 기존 파일: `scripts/tests/test_conversation_openapi.py`가 컨트롤러의 `@DeleteMapping`도 읽게 하고 대화 경로 수를 8→9로(`scripts/tests` 425건 통과).

| 설계와 다르게 한 것 | 설계 | 구현 | 근거 |
|---|---|---|---|
| 대화 보관 | 이용 중 보관, 탈퇴·자녀 삭제 시 파기 | 학부모가 지우면 그 대화만 바로 파기 | #1275, 설계 문서도 함께 고침 |

| 결정 | 근거 | 누가·언제 |
|---|---|---|
| 대화 하나 삭제를 넣는다 | 지난 대화를 지울 방법이 없음 | 사용자 결정, 팀 확인 완료(2026-12-07) |
| 재인증 없이 확인 칸만 | 자녀 기록 삭제와 다른 학부모 본인 기록 | 이슈 #1275에 적고 진행(2026-12-07) |
| 결제 사용 기록은 남김 | 지우면 하루 한도가 되돌아감 | 이슈 #1275(2026-12-07) |
