# 아키텍처 설계 (참고: SKN34-4th-1Team)

## 배경
- 대주제: 대화형 데이터 기반 분석 에이전트 및 자동 리포팅 플랫폼 → **사고뭉치**(초~중학생 사고력 학습 플랫폼)에 적용. 분석 대상 데이터 = 학생 학습 기록
- 확정 사항: Spring + Python 혼합, RabbitMQ 하이브리드 EDA, PostgreSQL, kind 로컬 + AWS EKS 운영(자체 구축 K8s 미사용, 4.2 참고)
- 기획서(4.4)와 다른 점: 서비스 5개 분리(FastAPI 단일 서버 아님), EKS(EC2 아님)
- 참고 레포에서 계승: `backend/<x>-service` 모노레포, 기능 중심 패키지, Outbox·DLQ·수동 ACK, Helm + Argo CD GitOps, kind/EKS, `evaluation/`, `infrastructure/stubs`
- 참고 레포 대비 보강: 작업 큐만 쓰던 구조 → **명령 큐 + 도메인 이벤트 fan-out** 구분, 이벤트 계약(`contracts/`), 큐 길이 기반 오토스케일링(KEDA)
- 기능 요구는 [기능명세서](functional-spec.md), 공개·내부 API는 [API 명세서](api-spec.md), 서비스별 DB는 [ERD](erd.md)

---

## 1. 시스템 아키텍처

### 1.1 서비스 경계 (5개)

| 서비스 | 언어 | 책임 | 소유 저장소 |
|---|---|---|---|
| core-service | Spring Boot (Kotlin) | **유일한 공개 API**. 계정·인증·동의, 학부모-자녀 연결(권한 기준), 분석 대화 세션·이력, 주간·일일 리포트 작업·일정, 알림(SSE·인앱), 신고·문의·공지, 결제·구독(토스페이먼츠 테스트), 관리자 운영·모델 버전 레지스트리, LLM 사용량 집계 | core_db, Redis |
| learning-service | Spring Boot (Kotlin) | 미션·기준표·예시 답·생각 열기 질문(버전 관리), 학습 시도·답변 버전·초안·도움 이용·돌아보기·자기 평가, 규칙 판정(고르기·수학 동치), 판정·되묻기 저장, 학습 기록 조회 API(대시보드·에이전트 도구·리포트 소재), 교육과정 지식 저장소(판 적재·활성화, 성취기준·생각 유형 코드 조회용, #466; 벡터 검색·임베딩 없음), 기념 액자·추억 앨범·추억 검색(학생 기록 pgvector 검색·임베딩은 ai 호출, P27, 1.1.2), 낱말 물어보기(#599, ai 호출·저장 없음) | learning_db (미션 장면 이미지는 웹 정적 파일과 함께 CloudFront→S3로 서빙, learning은 S3에 쓰지 않고 테마 그림·영상의 presigned URL만 발급(#438, `_common/storage/AssetUrls`)) |
| ai-service | FastAPI | 서술 근거 구절 추출(LLM) + 원문 대조 판정(코드), 되묻기 생성·정답/금지어 유출 검사, LangGraph 분석 에이전트, 리포트 서술·저녁 질문 생성, 리포트 설명 생성 요청·검사(SageMaker 설명 엔드포인트 호출, #477·#742), 미션 초안·주간 테마 초안 생성(#354·#437), 낱말 물어보기(#599, 국립국어원 사전 조회 + LLM 쉬운 말), 프롬프트 버전 | 없음 (상태 없음). 테마 초안 이미지·영상은 S3 `theme-drafts/`에 쓰고 키만 반환(#437) |
| scoring-service | FastAPI | M2 항목 점수(klue/roberta, 국어 우선), M1 수학 풀이 점검(후순위, 활성 범위만) 추론, CPU 추론, 관리자 모델 파일 사전 검사(#368), Pod별 모델 로딩 상태 보고(#370), 답변 표현 분류(활성 `tox-` 모델, learning 호출 `POST /internal/toxicity/checks`, #688·#691) | 없음 (S3 가중치 읽기) |
| report-service | FastAPI | 주간·일일 리포트 기간·포함 기록 확정, 수치·전후 변화 코드 계산, 숫자·인용 대조, 렌더링(HTML/PDF/Markdown)·저장 | report_db, S3 |

- 언어 분담 근거: 트랜잭션·권한·버전 관리·Outbox·스케줄·결제 = Spring 생태계(Spring AMQP, Flyway, ShedLock) 성숙 / LLM·모델 추론·렌더링 = Python 생태계
- scoring 분리 근거: PyTorch 이미지·메모리 요구가 ai-service와 달라 배포·확장 단위 분리, 모델 미활성 시 ai-service 영향 없음
- 리포트 Gemma 설명 엔드포인트(FN-RPT-09, #742·#746): 업무 서비스가 아니라 ai만 호출하는 같은 계정·VPC의 SageMaker 실시간 엔드포인트(GPU `ml.g6e.xlarge`, vLLM SageMaker DLC 기반 이미지). 상태·DB 없음, S3의 승인된 AWQ 기반 모델에 LoRA 어댑터를 붙여 추론한다. 평소 0대이고 주간 리포트 배치 전 예약 확장으로 1대를 켜며(일 23:30 ~ 월 02:00), ai는 LoRA 인퍼런스 컴포넌트를 `InvokeEndpoint`로 부른다(4.4). 학생 글은 AWS 밖으로 나가지 않음
- P08 수치 규칙 중복 허용(#836): 표의 "수치·전후 변화 코드 계산"은 report 책임이지만, 같은 규칙(글자·문장·까닭을 잇는 말 수, 표본 5 미만)을 learning(대시보드·전후 변화, `record/domain/TextCounts`·`Metric`)·report(리포트, `generation/metrics.py`)·ai(분석 에이전트 표본 규칙, `analysis_agent/calculators.py`)가 각자 계산한다(서비스 간 계산 호출을 늘리지 않기 위함). 일치는 공통 픽스처 `contracts/examples/p08-metrics/cases.json`을 세 서비스 테스트가 함께 읽어 보장하고, 규칙을 바꿀 때는 P08 → 픽스처 → 세 구현을 함께 고친다
- 다른 서비스 DB 직접 접근 금지, API 또는 이벤트로만 연동 (참고 레포 원칙 동일)
- DB 권한으로 강제(#230): 인스턴스 1개(로컬 PostgreSQL·운영 RDS)에 DB별 migrate(DDL)·app(DML) 계정을 두고 각 DB의 PUBLIC CONNECT 회수 → 다른 서비스 DB 접속 불가. 로컬·운영 모두 `charts/platform-data/files/postgres/rds-bootstrap.sql`로 생성, 관리자 계정은 초기화 전용 ([결정](../report/db-dev-guide.md#8-서비스별-db-계정-230))
- 권한 기준: 학부모-자녀 연결은 core만 소유. core가 요청마다 권한 확인 후 내부 호출에 사용자 컨텍스트·허용 학생 범위 전달 (2.3)


#### 1.1.1 커뮤니티·포인트·주간 테마·일일 리포트 추가 책임 (P20~P25)

커뮤니티·포인트·꾸미기·주간 테마·일일 리포트([기능명세 1.4](functional-spec.md#14-확정-정책) P20~P25). 서비스 수·경계와 1.3 통신 원칙은 그대로 둔다. API는 [API 명세](api-spec.md) 2.9~2.11, 저장은 [ERD](erd.md) 3.6·4.4·5.2.

| 서비스 | 추가 책임 | 기능 패키지 |
|---|---|---|
| core-service | 커뮤니티 공개 설정·보호자 선택 동의·공유물 신고 연결, 작성자 별명·꾸미기 표시 변환, 포인트 규칙·원장·잔액, 테마·캐릭터·아이템 해금·착용, 꾸미기 아이템 관리, 무료 추가 문제 하루 한도 집계(무료 상품에서 `EXTRA`를 다시 켠 경우, #485), 일일 리포트 일정(매일 자정, 다음 날 00:00)·작업, 리포트 고정 대화 생성 | `community`(설정·learning 프록시·신고 연결), `reward`(포인트·해금·아이템). 무료 미션 한도는 기존 `usage`(`MissionUsageService`), 일일 일정은 기존 `report`, 리포트 고정 대화는 기존 `conversation`, 동의 문서 종류는 기존 `consent` |
| learning-service | 주간 테마·요일별 미션 배치·게시 검사, 학년별 테마(#438)·테마 초안 저장·생성 주기 작업·채택, 시작·종료 이야기 열람 기록, 테마 그림·영상 presigned URL 발급(#438), 시도 `context`(당일·되돌아보기·추가 문제) 검사, 되돌아보기 열람 기록·완주 판정 소재, 커뮤니티 공유물·반응·열람 검사(같은 미션 마무리 여부)·숨김 상태 | `theme`, `community` |
| report-service | 일일 리포트(템플릿, LLM 미호출) 기간 확정·계산·대조·렌더링, 주간 리포트 테마 요약 | 기존 리포트 생성 흐름에 기간 종류 분기 |
| ai-service | 리포트 고정 대화의 범위(그날)와 core가 넣어 주는 리포트 요약 입력 처리(report 직접 호출 없음). 일일 리포트 서술은 없음 | 기존 분석 에이전트 |
| scoring-service | 변경 없음 | - |

#### 1.1.2 리텐션 확장 추가 책임 (P27)

생활공간·기념 액자·추억 앨범·추억 검색·설명([기능명세 P27](functional-spec.md#14-확정-정책), [결정 기록](../report/retention-expansion.md)). 새 서비스·Pod·네트워크 정책은 없고 서비스 경계와 1.3 통신 원칙은 그대로다. API는 [API 명세](api-spec.md) 2.12·4.1.4·4.2.6, 저장은 [ERD](erd.md) 3.5.2·4.6. 구현은 core #555·#560·#566, learning #559·#563·#564, ai #565, 웹 #587·#567.

| 서비스 | 추가 책임 | 기능 패키지 |
|---|---|---|
| core-service | 추억의 벽 액자 슬롯 저장(learning 보유 확인), 앨범·검색·설명 프록시, 추억 검색·설명 하루 한도, 가구 스킨(기존 해금·착용에 슬롯 추가) | `room`(액자 슬롯, #555), 프록시·한도는 기존 `learning`·`usage`, 가구 스킨은 기존 `reward` |
| learning-service | 학습 완료 트랜잭션에서 기념 액자 저장·검색 문서 `PENDING` 등록, 앨범 조회, 검색 문서 임베딩 주기 작업, 추억 검색(pgvector), 설명 근거 조립·검증 | `memory`(#559·#563·#564) |
| ai-service | 추억 검색 문서·질문 임베딩(기존 API, 사용량 유형 구분), 추억 설명 생성 | 기존 `embedding`, 설명은 `memory_explanation`(#565) |
| report·scoring | 변경 없음 | - |

#### 1.1.3 추억 그림책 추가 책임 (FN-RPT-18, 구현 #966)

학부모가 자녀의 앨범 회차를 PDF 그림책으로 발급받는다([제안 문서](../proposals/memory-book.md), [결정 기록](../proposals/memory-book-decisions.md)). 새 서비스·Pod는 없고 report-worker가 새 명령 큐 하나를 더 소비한다. API는 [API 명세](api-spec.md) 2.5.1·4.1.4·4.4, 저장은 [ERD](erd.md) 3.5.3.

| 서비스 | 추가 책임 | 기능 패키지 |
|---|---|---|
| core-service | 학부모 발급·목록·받기 API, 연결·법정대리인 동의 확인, 유료 판정(`features.memoryBook`)·하루 한도·`MEMORY_BOOK` 사용 예약, 작업 행·`memorybook.generate` Outbox, 완료 이벤트 반영, 받기 감사 기록, 자녀 삭제 때 작업 행 삭제, 같이 읽음 표시·토요일 저녁 같이 읽기 알림(#1025) | `memorybook`(controller·consumer·scheduler → service → repository·client·messaging), 알림은 `notification/service/NotificationService`, 유료 판정은 기존 `payment/service/ProductEntitlementService` |
| learning-service | 회차 조립 내부 API(요일 문제·장면 그림·답변·되묻기·돌아보기·엔딩, P23은 여기서 적용). 그림은 단기 presigned URL | 기존 `memory`(MemoryBook controller·service·repository) |
| report-service | `memorybook.generate` 소비, 프로필(별명) 조회, 그림 받기(허용 출처·크기 상한·리디렉트 거부, 내부 토큰 없는 별도 클라이언트) → `data:` URI → Chromium PDF 1판 → S3 저장 → `memorybook.completed` Outbox, core 전용 받기 주소 | `app/memory_book/`, `app/clients/asset_fetcher.py`·`memory_book_client.py`, `app/rendering/memory_book.py` |
| ai·scoring | 변경 없음(LLM 호출 없음) | - |

### 1.2 전체 구성도

```
[React Web] ──HTTPS──▶ CloudFront ──▶ ALB(Ingress) ──▶ core-service ──SSE──▶ Web
                                                     │
                       ┌──────────── HTTP(동기) ──────┼──────────────────┐
                       ▼                              ▼                  ▼
               learning-service ──HTTP──▶ ai-service ──HTTP──▶ scoring-service
                       ▲                     │  ▲
                       └──── 기록 조회 ───────┘  │
      ┌─────────────────────────── RabbitMQ ──┼──────────────────────────────┐
      │ cmd.direct  : report.generate, memorybook.generate (작업 큐, 소비자 1)│
      │ events.topic: report.*, memorybook.completed, llm.*, model.*, student.* (fan-out, 소비자 N) │
      └────────────────────────────────────────┼──────────────────────────────┘
               ▲ consume                       │ HTTP(서술 생성)
        report-service ────────────────────────┘
          └─ HTTP(기록 조회) ─▶ learning-service

저장소: RDS PostgreSQL(서비스별 DB) · S3(미션 장면·테마 초안 이미지·영상·리포트 파일·모델 가중치) · Redis
외부: OpenAI 글·그림·임베딩 API · Google Cloud Veo 영상 · 국립국어원 사전 API(ai) · 토스페이먼츠 테스트 · Google OAuth(core)
AWS 관리형: SageMaker 리포트 Gemma 엔드포인트(ai만 호출, 같은 계정·VPC, #742)
```

- core→scoring 동기 HTTP는 관리자 모델 파일 사전 검사 중계 `POST /internal/models/preflight`(#368, 20초·재시도 없음)뿐이다. 판정 교차 확인(M2·M1)은 ai→scoring이다
- `model.*`는 `model.version.activated`(core→ai·scoring)와 `model.loading.reported`(scoring→core, #370) 두 메시지다(1.4)
- 그림에 없는 동기 HTTP: learning→core(피드백 안 결제 사용 예약·완료 `/internal/payment-usage/*`, 삭제 완료 보고 `/internal/deletion-requests/{id}/completions`, 추억 설명용 학생 프로필 `/internal/students/{id}/profile`), learning→scoring(답변 표현 분류, #688), core→report-api(리포트·파일·근거 조회, 정정 영향 조회, 작업 복구 `reconcile`, 추억 그림책 받기 주소), core→learning(추억 그림책 보유 확인·앨범, 자녀 범위 SYSTEM), report-worker→learning(추억 그림책 회차 조립), report-worker→S3 missions(learning이 서명한 그림 GET, IAM 권한 없이 서명 URL로만). 서비스 간 허용 관계 전체는 4.3 NetworkPolicy 표

### 1.3 통신 원칙
| 구간 | 방식 | 근거 |
|---|---|---|
| 답변 제출 (Web→core→learning) | 동기 HTTP, `Idempotency-Key` | 저장 성공을 즉시 확정, 중복 제출 1회 반영 |
| 답변 표현 분류 (learning→scoring, #688) | 동기 HTTP, 장애 시 통과 | 답변 제출 안에서 학생이 기다림. 단어 목록 다음 단계라 모델이 없어도 제출은 막지 않음 |
| 표현 분류 재학습 (CronJob `tox-retrain`→learning·core, #725) | 동기 HTTP, ops 토큰, 재시도 없음 | 주 1회 일괄 작업. 실패하면 다음 주기에 다시 하므로 재시도·서킷을 두지 않음(4.4) |
| 피드백: 판정·되묻기 (Web→core→learning→ai→scoring) | 동기 HTTP + core에서 SSE 전달 | 학생 실시간 대기. 답변 저장과 분리된 별도 요청이라 AI 실패 시 저장 결과 보존, 같은 요청 재호출로 재시도 |
| learning→core (결제 사용 예약·완료, 삭제 완료 보고, 학생 프로필) | 동기 HTTP, `app.internal.core-read-timeout` 4초, 재시도 없음 | 결제 사용은 core→learning 피드백 요청 안에서 learning이 core를 다시 부르는 동기 왕복이라 짧게 끊어 바깥 80초 예산을 지킴(아래 타임아웃 예산) |
| 분석 대화 (Web→core→ai, 도구→learning) | 동기 HTTP + SSE 스트리밍 | 학부모 실시간 대기 |
| 대시보드·리포트 조회 (Web→core→learning/report) | 동기 HTTP | 단순 조회 |
| 추억 검색 (Web→core→learning→ai 임베딩, P27, 구현 #563·#566) | 동기 HTTP | 학생 실시간 대기, 임베딩 1회 |
| 추억 설명 (Web→core→learning→ai LLM, P27, 구현 #564·#565·#566) | 동기 HTTP | 버튼을 누른 학생 실시간 대기, 1회 생성 |
| 주간·일일 리포트 생성 | **명령** → `cmd.direct` 작업 큐 | 일괄 처리, 재시도, 워커 단독 확장 |
| 상태 변화 전파 | **이벤트** → `events.topic` | 생산자가 소비자를 모름, 소비자 추가 시 생산자 무변경 |

- 동기 호출 장애 대응: 타임아웃 + 재시도 제한 + 서킷 브레이커(Spring Resilience4j / Python httpx 타임아웃·재시도). 값(P12): LLM 1회 15초·재시도 1회(1초 대기), learning→ai 판정·되묻기 각 35초(예외: 미션 초안은 주기 작업이라 ai LLM 60초 1회·마감 63초, learning→ai 70초, #353. 주간 테마 초안은 호출 1번에 그래프를 끝까지 돌리는 주기 작업이라 ai LLM 호출당 300초·재시도 없음·전체 마감 1500초, learning→ai 읽기 27분·생성 리스 30분(#971 2026-11-26), #437·#438. 값은 ai `theme_llm_timeout`·`theme_draft_deadline`, learning `app.theme-draft.ai-read-timeout`·`lease`), core→learning 피드백 80초, 분석 대화 core→ai 첫 응답 20초·전체 120초, 서킷 브레이커 최근 20건 중 실패 50% 이상 시 30초 차단, 리포트 작업 재시도 3회(1·5·15분) 후 DLQ(예외: 주간 리포트는 주 1회 배치라 report→ai 서술 대기 80초·설명 호출당 80초·설명 단계 300초, 리포트 작업 복구 후보 4시간, #479·#508·#747). 실패 시 "처리 실패"로 기록·SSE 전달, 판정 보류·기록 없음과 구분
  - 리포트 Gemma SageMaker 호출(#742·#746): 실시간 `InvokeEndpoint`는 컨테이너가 60초 안에 응답해야 한다(AWS 제한). 이를 지키려고 `max_tokens`를 상세 설명 1536·서술 1024로 둔다. 최악 경우(동시 8건, 1536토큰 끝까지 생성)도 LoRA 23.4초로 제한 안이다([infra 9.13.9](../report/infra.md#9139-sagemaker-검증과-엔드포인트-구성-746-2026-11-18)). 이 60초 기준의 시간(#747): ai는 boto3 읽기 타임아웃 70초·서술·설명 마감 각 75초, report→ai는 서술 80초·설명 호출당 80초·설명 단계 300초. 엔드포인트가 0대이면 호출이 즉시 `ValidationError`로 실패하고 다른 모델로 대체하지 않고 설명 없이 발행한다(#733)
  - 서킷 브레이커 적용 구간은 core→learning(`learning-json`·`learning-feedback`·`learning-memory`), learning→ai(판정·되묻기 `ai`, 미션 초안 `ai-mission-draft`, 주간 테마 초안 `ai-theme-draft`, 추억 검색 임베딩 `ai-memory-embedding`, 추억 설명 `ai-memory-explanation`, 추억 검색 질의 변환 `ai-memory-query`(#679 설계, #682 구현). 기준은 아래와 같고, 기능마다 서킷을 나눠 한 기능의 ai 장애가 다른 호출을 막지 않게 한다, #305·#353·#438·#563·#564), learning→scoring(답변 표현 분류 `scoring-toxicity`, #688), core→ai(`ai-analysis`), core→report(`report-query`·`report-recovery`), core→토스 조회(`toss-lookup`·`toss-transactions`)다(#167). 결제 환불의 learning 사용 증빙 조회(`payment/client/PremiumUsageClient`)는 `learning-json`을 함께 쓰고 응답 시간만 5초다(`LearningClient.withReadTimeout`, #654). 서킷 차단도 시간 초과·전송 실패와 같이 503 `REFUND_USAGE_UNAVAILABLE`(사용 여부 확인 불가, 환불 요청·승인 진행 안 함)이다. 각 core 인스턴스 안에서 구간별 상태를 공유하며 구간 사이는 독립이다. 최근/최소 20건·실패율 50%·30초 차단·half-open 1건을 사용한다. HTTP 4xx는 실패로 세지 않고 전송 오류·시간 초과·5xx는 실패로 센다. report 2xx 복구 결과 FAILED/BUSY는 정상 통신 결과다. 토스 쓰기(승인·청구·취소·빌링키 발급)는 예외로 기존 타임아웃만 유지한다. 준비 상태 저장 후 전송을 차단하면 PG 거래가 없어 조회만으로 복구할 수 없으므로, 전송 전 차단 상태/복구 설계를 별도로 확정하기 전에는 적용하지 않는다. 서비스 간 재시도는 추가하지 않는다. 예외는 learning→ai 추억 검색 질의 변환 `ai-memory-query`의 1회 재시도다(재시도 가능한 실패만, 대기 없음, 시도마다 서킷에 기록, #878).
- #305 learning→ai 판정·되묻기는 서킷 `ai` 하나를 함께 쓰므로, 그 뒤 ai→scoring 실패가 이 서킷으로 번지지 않게 ai에서 끊는다. ai→scoring(M2·M1)은 교차 확인 플래그(`M2_CROSS_CHECK_ENABLED`·`M1_CHECK_ENABLED`, 기본 꺼짐)가 켜진 경우에만 부르고, scoring 장애·시간 초과·5xx·4xx(입력 한도 초과 등)·계약 밖 응답은 503으로 바꾸지 않는다. ai는 교차 확인을 생략한 LLM 판정을 200으로 돌려주고 `modelScores.skipped`(`SCORING_UNAVAILABLE`·`SCORING_REJECTED`)에 사유를 남긴다(api-spec 4.2.2). 따라서 scoring 장애는 learning `ai` 서킷의 실패로 집계되지 않고 scoring과 무관한 판정·되묻기를 막지 않는다. 대신 교차 확인 없이 확정된 판정은 다시 판정하지 않는다. ai→scoring에는 서킷·재시도를 따로 두지 않는다(요청마다 남은 판정 시간 안의 timeout만).
- #688 learning→scoring 답변 표현 분류(`POST /internal/toxicity/checks`, api-spec 4.3.4)는 연결 공통값(`app.internal.connect-timeout` 2초, `InternalRestClientFactory` 그대로)·응답 1.5초, 서킷 `scoring-toxicity`(공통 기준: 최근/최소 20건·실패율 50%·30초 차단·half-open 1건, 4xx 정상·전송 오류·시간 초과·5xx 실패), 재시도 없음. 시간 초과·전송 오류·5xx·4xx·계약 밖 응답·서킷 열림·`{active:false}`는 모두 모델 검사만 건너뛰고 제출을 진행한다(fail-open, 로그는 `attemptId`·건너뜀 사유만). learning은 시도 행 잠금·트랜잭션 전에 결과를 받아 둔다(DB 연결과 잠금을 쥔 채 기다리지 않음). 답변 제출 core→learning 30초 안이다
- #280 core→ai 리포트 설정 제안(`AiClient.reportTemplate`, 25초)은 분석 스트림과 분리한 작은 서킷 `ai-report-template`(최근/최소 10건·실패율 50%·30초 차단·half-open 1건)을 쓴다. 설정 제안 실패가 분석 대화 스트림을 차단하지 않게 하기 위해서다. HTTP 4xx는 성공으로, 전송 오류·시간 초과·5xx(ai `AI_UNAVAILABLE`·`AI_PROMPT_VERSION_UNAVAILABLE` 포함)·빈 본문은 실패로 센다. OPEN은 기존 502 `AI_UNAVAILABLE`로 실패하며 이미 차감한 분석 사용량은 그대로 둔다. 재시도는 추가하지 않는다.
- #167 분석 서킷은 헤더/첫 이벤트가 아닌 스트림 종료 결과를 집계한다. 중간 EOF·잘못된 스트림·시간 초과·error 이벤트는 실패, 정상 done/clarification 및 기존 TEMPLATE 결과는 성공이다. 사용자 취소·core 권한/저장/전송 처리 오류는 AI 실패 집계에서 제외하고 half-open 허가를 반환한다. OPEN은 기존 AI_UNAVAILABLE로 실패하며, 이미 접수한 분석 시도의 한도/사용 이력 차감은 보존한다. HTTP/1.1과 기존 body 종료·timer 취소를 유지한다.
- 타임아웃 예산: 바깥 호출 타임아웃 > 안쪽 호출 합계 (예: core→learning 피드백 80초 > learning→core 결제 사용 예약 4초 + learning→ai judgments 35초 + followups 35초 + learning→core 사용 완료 4초 = 78초. learning→core는 `app.internal.core-read-timeout` 4초로 ai 35초와 따로 둔다, #501). 전체 상한은 CloudFront·ALB 타임아웃(4.3) 이내. 이를 넘는 SSE(피드백 80초, 분석 대화 120초)는 15초 heartbeat가 유휴 타이머를 갱신하는 것을 전제로 함
  - 상세 설명은 첫 출력이 형식 오류이거나 정리 후 부족할 때 반복 억제를 켜 한 번 재생성한다(#850). 두 SageMaker 호출은 합계 75초 마감을 공유한다. report→ai는 후보당 한 번만 요청하며 80초 상한과 설명 단계 300초 예산을 유지한다.
- 재시도 계층: ai의 LLM 호출에서만 재시도, core·learning·report의 서비스 간 호출은 재시도 없음 (계층별 재시도 시 호출 수 곱셈 증폭). 예외는 learning→ai 추억 검색 질의 변환 1회 재시도다(#878). ai 쪽 그 LLM 호출은 재시도 0회라 곱셈 증폭 없이 최대 2번이다
- P27 추억 설명은 learning→ai LLM 호출(15초·재시도 1회)을 기다리므로 learning→ai 35초가 필요해 일반 프록시 30초를 넘는다. core→learning 설명 경로는 별도 서킷 `learning-memory`(응답 45초 > learning→ai 35초, core #566)를 쓴다. 추억 검색도 같은 `learning-memory` 서킷을 쓰되 응답은 30초다(임베딩 1회). 검색의 임베딩 장애(learning 503 `AI_UNAVAILABLE`)가 일반 `learning-json`의 5xx 실패로 쌓여 주간 테마·시도 같은 일반 경로까지 막지 않게 하려는 것이다. 서킷 기준(최근/최소 20건·실패율 50%·30초 차단·half-open 1건, 4xx 정상·5xx 실패)은 `learning-json`과 같고, 값은 `app.learning.memory-search-timeout`·`memory-explanation-timeout`. 타임아웃 예산: 설명 45초 > learning→ai 설명 35초 + learning 내부 처리, 검색 30초 > learning→ai 임베딩 1회(검색 질문 임베딩 10초, #878. 주기 작업·설명 임베딩은 20초). learning 쪽은 임베딩·설명이 각각 서킷 `ai-memory-embedding`·`ai-memory-explanation`을 쓴다. 질의 변환(#679 설계, ai #681·learning #682 구현)과 1회 재시도(#878)를 더하면 검색 30초 > learning→ai 변환 8초 × 최대 2회(서킷 `ai-memory-query`, ai LLM 호출 7초·재시도 없음, #681) + 검색 질문 임베딩 10초 = 26초다. 기간 낱말이 없는 질문의 변환 실패는 원문 질문으로 진행하므로 core `learning-memory` 서킷 실패로 세지 않는다. 기간 낱말이 있는 질문이 재시도 뒤에도 실패하면 learning 503 `AI_UNAVAILABLE`이라 core `learning-memory` 서킷이 실패로 센다(임베딩 장애와 같음)
- #38 일반 core→learning JSON 프록시는 연결 2초·응답 30초를 사용한다(피드백의 80초 예산은 #39). Resilience4j count window 20·최소 20건·실패율 50%·차단 30초·half-open 1건으로 복구를 확인한다. 전송 오류·5xx를 실패로 집계하고 4xx는 정상 HTTP 결과로 센다.
- SSE heartbeat: 모든 SSE는 15초마다 주석 줄(`: ping`) 전송. 피드백은 learning 동기 응답 대기 중 전송할 데이터가 없어 필수
- SSE 연결 종료
  - 피드백: 클라이언트가 끊겨도 learning 처리는 끝까지 진행·저장, 재요청 시 저장 결과 반환
  - 분석 대화: 클라이언트가 끊기면 core가 ai 스트림 취소, 메시지 `FAILED`(재시도 가능) 저장
  - 알림: 재연결 시 `/notifications`로 누락분 재조회
- core 피드백: `FeedbackController` → `FeedbackService` → `FeedbackClient` → `LearningClient`(read timeout 80초, 일반 JSON 경로의 30초·멱등성은 유지). 응답 해석은 `FeedbackClient`(계약 위반 502 `LEARNING_INVALID_RESPONSE`), SSE 이벤트 결정은 `FeedbackService`, controller는 SSE 열기·전송만(#834, 상세는 [class-diagram 3.2](class-diagram.md#32-학습-프록시분석-대화-learning--conversation)). `_common/web/SseEmitters`는 연결 시간(피드백 90초 `open`, 알림 5분 `subscribe`, 분석 대화 125초 `open`·120초 취소 hook, #41)·15초 heartbeat·종료만 소유하고 판정 상태는 저장하지 않음. 요청 컨텍스트를 작업 virtual thread에 설정·정리. 연결 종료는 heartbeat만 취소하며 learning 작업은 취소하지 않음
- 피드백의 별도 서킷 이름은 `learning-feedback`이다. 전송 오류·시간 초과·계약된 Problem Details가 아닌 5xx를 실패로 센다. Content-Type `application/problem+json`의 JSON 객체에 비어 있지 않은 문자열 code가 있으면 정상 HTTP 전달로 집계하되 업무 결과는 error로 유지한다. 따라서 learning이 보낸 AI_UNAVAILABLE·INTERNAL_ERROR를 core 서킷이 다시 차단하지 않고 같은 답변 재요청은 learning으로 전달할 수 있다. AI 서킷은 learning이 소유하며 일반 `learning-json`의 기존 5xx 집계는 바꾸지 않는다.
- JDK 21 SSE 전송·종료의 상호 배제는 `ReentrantLock`을 사용한다. 블로킹 소켓 전송을 synchronized monitor 안에서 실행해 virtual thread의 carrier가 고정되지 않게 한다.

### 1.3.1 분석 대화 수명 (#41)

분석 전용 SseEmitters.open의 연결 시간·취소 hook을 사용한다. 피드백과 알림 수명은 유지한다. AI HTTP body는 취소 시 닫는다. 계정→학생→대화 잠금과 시도 fencing으로 삭제/중복 재시도를 직렬화한다. 상세 계약은 [#41 보고서](../report/core-gateway.md#5-분석-대화-계약-41167).

### 1.4 메시지 목록

| 메시지 | 종류 | 생산 | 소비 | 소비 측 처리 |
|---|---|---|---|---|
| `report.generate` | 명령 | core (정기 스케줄·재생성·관리자 재처리) | report | 기간 확정 → learning 기록 조회 → 계산 → ai 서술(주간만) → 대조 → 렌더링·저장 |
| `report.started` | 이벤트 | report | core | 작업 상태 처리 중 |
| `report.completed` / `report.failed` | 이벤트 | report | core | 작업 상태 갱신, 학부모 알림 |
| `llm.usage.recorded` | 이벤트 | ai, scoring | core | 호출 종류별 토큰·지연·실패·버전 집계 (학생 ID·원문 미포함) |
| `model.version.activated` | 이벤트 | core | ai, scoring (Pod별 수신) | 모든 레플리카가 승인 scope의 활성 모델·프롬프트 버전 교체 (기동 시 core 내부 API로 현재 버전 조회) |
| `model.loading.reported` | 이벤트 | scoring (Pod마다 기동·상태 변화 즉시, 이후 30초 주기로 전체 상태 재보고) | core | Pod·인스턴스별 최신 로딩 상태를 `model_loading_report`에 저장(같은 인스턴스는 더 큰 `sequence`만 반영, 1일 넘은 이벤트 무시), 관리자 `GET /admin/model-loading` 조회 (#370) |
| `memorybook.generate` | 명령 | core (학부모 발급, Outbox) | report-worker (큐 `report.memorybook.generate`, 재시도 1·5·15분·DLQ) | 학생 삭제 잠금 → 프로필(별명) 조회 → 이미 저장한 파일이면 완료만 다시 알림 → learning 회차 조립 → 그림 받기 → PDF 렌더링·S3 저장 → `memorybook.completed` (#966) |
| `memorybook.completed` | 이벤트 | report (Outbox) | core (큐 `core.memorybook.events`) | 작업 `READY`·`FAILED`(영구 실패 코드), 사용 예약 마감(READY면 사용, FAILED면 미사용). `processed_event`로 한 번만 반영 (#966) |
| `student.deleted` | 이벤트 | core | learning, report | 삭제 확정 학생의 학습 기록·리포트 물리 삭제, 처리 후 core 내부 API로 완료 보고. 페이로드에 `deletionRequestId`·`scope` 포함 (P09) |

- 위 메시지는 모두 core 감사 큐 `core.event.audit`에도 바인딩되어 `event_log`에 기록된다(#208). 바인딩은 routing key별로 두며 `#` 와일드카드는 쓰지 않는다(report 발행자의 unroutable 감지 유지). 메시지를 추가하면 감사 바인딩도 함께 추가하고 `RabbitDefinitionsTest`가 누락을 검사한다.
- P24(#390·#391): `report.generate` 페이로드에 `periodType`(`DAILY`·`WEEKLY`, 생략 시 `WEEKLY`) 추가, 새 메시지·큐 없음. 일일은 ai를 호출하지 않음. 감사 바인딩(#208) 변경 없음

### 1.5 핵심 흐름
1. **미션 학습**
   - 학생이 미션 시작 → learning이 학습 시도 생성 (진행 중 시도가 있으면 반환)
   - 초안 저장 시 `If-Match` 버전 확인, 충돌하면 409
   - 답변 제출 → learning이 답변 버전 저장 → 201
2. **피드백**
   - Web ─SSE→ core → learning
   - learning 처리 순서
     - 고르기·수학 최종 답: 규칙 판정
     - 서술·논술: ai `judgments` 호출 (LLM 근거 추출 → 코드 원문 대조 → M2 활성 시 scoring 교차 확인)
     - 이후 ai `followups`로 되묻기 생성·유출 검사
   - 판정·되묻기를 기준표·모델·프롬프트 버전과 함께 저장
   - 실패 시 판정 상태 `FAILED` 저장, 같은 피드백 요청 재호출로 재시도
3. **마무리**: learning이 마무리 조건(판정 `DONE` 1회 이상, P04)을 확인한 뒤에만 정답·예시 답·근거 확인된 체크리스트 반환 → 돌아보기 저장 시 완료 처리
4. **분석 대화**
   - Web ─SSE→ core: 자녀 연결 확인 후 허용 학생·기간·대화 이력 전달 → ai(스트리밍)
   - LangGraph 흐름: `classify → clarify_scope → plan → tool(learning 조회, 실행마다 허용 범위 검사) → compute(코드 계산) → answer → verify(숫자·인용 대조)`. 구현 노드는 `classify`(범위 확인 포함) → `retrieve`(도구 선택·조회) → `compute` → `answer` → `check`(대조), 실패 분기 `fallback`·`insufficient`·`unsupported` ([ai 보고서 2장](../report/ai.md#2-분석-대화-에이전트-langgraph))
   - core가 질문·답변·참조 기록 저장
5. **자동 리포트**
   - core 스케줄러(ShedLock)가 자녀별 report_job + Outbox → `report.generate`
   - report가 learning 기록 조회 → 코드 계산 → ai 서술·저녁 질문 → 숫자·인용 대조 → 렌더링·S3 저장
   - 주간 리포트의 프리미엄 자녀는 서술 뒤 M2 점수가 있는 대표 답변 최대 3개를 ai에 설명 요청(ai → SageMaker 설명 엔드포인트, 검사 통과분만 `EXPLANATION` 항목). 실패·시간 초과·모델 미활성·엔드포인트 0대(창 밖)는 설명 없이 진행 (FN-RPT-09, P16, #479). M2 점수는 ai `M2_CROSS_CHECK_ENABLED=true`(기본 false)와 기준표 M2 입력(`keywords`·`essayType`)이 있을 때만 생기므로, 둘 중 하나라도 없으면 설명 대상이 없음(FN-RPT-09 설명 조건, #661)
   - `report.completed` → core 알림

리텐션·일일 리포트 흐름(P20~P25):

6. **주간 테마**: core가 학생 학년으로 테마 학년(`G3`~`G6`, 중학생 `G6`, #438)을 정해 learning에 이번 주 테마 조회 → learning이 KST 요일로 문제 상태·단서·정답 공개 계산. 테마 초안은 learning 주기 작업이 ai `POST /internal/theme-drafts`를 1회씩 불러 저장하고 관리자가 채택(#438). 시도 시작 시 learning이 `context` 검사, core가 상품으로 추가 문제 허용(무료 `EXTRA` 403)·일요일 허용 값 `sundayTheme`을 정한다. 무료 테마 문제는 한도 없음(#485)
7. **학습 완료 후**: 돌아보기 저장 성공 → core가 포인트 적립(미션당 최초 1회) → 커뮤니티 공개가 켜져 있고 그 미션 공유물이 없으면 learning에 공유 요청(학생·미션당 1개) → 공유 성공 시 포인트 적립(#388·#389)
8. **일일 리포트**: core 스케줄러(ShedLock)가 매일 자정(다음 날 00:00 KST) 보호자가 연결된 자녀별 `report_job(period_type = DAILY)` + Outbox → `report.generate` → report가 learning 기록 조회 → 코드 계산·템플릿 구성 → 인용 대조 → 렌더링·S3 저장(ai 호출 없음) → `report.completed` → core 일일 알림
9. **리포트 대화**: 학부모가 일일 리포트에서 대화 생성 → core가 리포트 소유·자녀 연결 확인 후 대화에 리포트 ID·판을 저장하고 범위를 그날로 고정 → 메시지마다 core가 report에서 그 판을 읽어 ai 요청에 넣음 → 이후는 4번 분석 대화 흐름 그대로
10. **추억 그림책**(#966): 학부모가 리포트 화면의 회차 목록에서 발급 → core가 연결·법정대리인 동의·보유·한도·유료를 확인하고 작업 행 + Outbox → `memorybook.generate` → report-worker가 learning 회차 조립·그림 받기 → PDF를 `reports` 버킷에 저장 → `memorybook.completed` → core 작업 READY → 학부모 받기(요청마다 연결·동의 재확인, report 서명 URL 300초). LLM 호출 없음([시퀀스 3.11](sequence-diagram.md))

### 1.6 메시징 신뢰성 규칙
- **Outbox**: DB 상태 변경 + 발행이 함께 필요한 서비스(core, report)만 적용 (learning은 발행 없음, 멱등 소비만). 같은 트랜잭션에 outbox 행 저장 → 릴레이 스케줄러가 publisher confirm 받은 후 발행 시각 기록 (참고 레포 `*OutboxScheduler` 패턴). core 릴레이는 ShedLock 단일 실행, 발행·confirm 대기는 DB 트랜잭션 밖, 발행 시각만 짧은 트랜잭션으로 기록
- P27(#563 구현) 추억 검색 문서 임베딩은 이벤트를 쓰지 않는다. learning이 학습 완료 트랜잭션에 `PENDING` 행만 남기고 주기 작업이 조건부 UPDATE로 선점·리스·만료 복구해 처리한다(ShedLock 없음, `StuckJudgmentScheduler`와 같은 방식, [상태 3.7](state-diagram.md)). learning 발행 없음 원칙은 그대로
- **core 발행 복구(#243)**: report #131과 같은 기준으로 subject별 선두만 1건씩 발행·confirm한다. 실패는 안전 오류 코드·횟수를 기록하고 1·5·15분 재시도 후 격리하며 다른 subject는 계속 처리한다. 브로커 연결 실패·confirm timeout은 그 주기를 중단한다. 격리 선두와 그 뒤 이벤트는 운영 SQL로 재처리할 때까지 대기한다. [정책·운영 SQL](../report/core-gateway.md#11-core-outbox-실패-격리-243)
- **report 발행 복구(#131)**: 학생별 선두만 발행한다. 실패한 학생은 1·5·15분 재시도 후 격리하고 다른 학생은 계속 처리한다. 격리된 선두와 그 뒤 이벤트는 운영 CLI로 원래 이벤트 id를 재처리할 때까지 대기한다. 소비 재시도 큐/DLQ와 별개로 Outbox DB에 실패·격리 상태를 저장한다. [정책·운영 명령](../report/report.md#11-outbox-실패-격리와-학생별-발행-순서-131)
- #389 구현: 포인트 적립은 core가 learning 응답을 동기 프록시하는 경로(돌아보기 저장 성공 = 학습 완료, 공유·반응 성공, 되돌아보기 열람)에서 core 자체 트랜잭션(`RewardService.earn`, `REQUIRES_NEW`)으로 원장에 기록한다(실패해도 프록시 응답은 그대로). learning은 계속 발행 없음(1.6 Outbox 원칙 유지). 프록시 응답 후 core 저장이 실패하면 사건 키(`student_id, event_type, source_key`)로 다음 같은 사건·조회 때 다시 적립할 수 있게 둔다(사건 키 멱등, 같은 사건 재요청·주간 테마 조회 때 보충)
- 공유물 생성(#388)도 돌아보기 저장 성공 직후 core → learning 내부 호출(학생·미션당 1개 멱등, 다시 풀기는 공유 안 함). 공개 설정 변경·동의 철회·이관 수락은 core → learning `community-visibility` 호출
- 학생 삭제는 기존 `student.deleted` 소비 범위에 테마 열람 기록(learning #385 구현)·공유물·반응(learning #386 구현) 추가, core는 포인트·해금·착용 정보를 함께 삭제(`mission_daily_usage`는 #387에서 삭제 확정 트랜잭션에 포함). P27 구현(#559·#563 learning, #555·#566 core)으로 learning은 `theme_frame`·`memory_search_doc`, core는 `room_frame_slot`·`memory_daily_usage`를 같은 경로에 더함
- **상태 없는 서비스(ai, scoring)**: 이벤트 발행은 처리 결과 반환 후 best-effort (사용량 집계용, scoring의 모델 로딩 상태 보고 #370 포함), 유실분은 보정하지 않는다(브로커 도달 전 실패는 event_log에 없고 서비스 로그로만 확인, 아래 이벤트 기록·보존). Langfuse는 #379로 하지 않기로 함(2026-11-26)
- **멱등 소비**: 소비자별 `processed_event(event_id UK)` 테이블 또는 DB 상태 전이 조건(`QUEUED→RUNNING`)
- **이벤트 기록·보존(#208)**: core가 감사 큐로 모든 업무 메시지의 id·type·source·subject·봉투 시각·수신 시각을 `event_log`에 저장한다(payload 제외). 발행은 각 서비스 `outbox_event`, 소비는 `processed_event`·`llm_usage`·작업 상태와 `event_id`로 조인한다. ai·scoring은 DB 없이 유지하며, 브로커에 도달하지 못한 발행 실패는 `event_log`에 없고 서비스 로그로만 확인한다. `model.version.activated`의 Pod별 적용은 기록하지 않는다(readiness·snapshot 재조회로 보장). 발행 완료 outbox·processed_event·event_log는 90일 후 삭제하고 미발행·격리 행은 남긴다. [결정 근거](../report/core-gateway.md#9-rabbitmq-발행소비-기록-208)
- **재시도**: 소비 실패 시 지연 재시도 3회(1·5·15분, P12) 후 DLQ 이동. `report.generate` 확정값을 모든 큐에 동일 적용
- **명시적 관리자 재처리(#152/#47)**: 위 메시지 전송 재시도와 구분한다. core가 새 jobId·ADMIN_RETRY로 기존 명령을 발행하고 원작업 연결을 보관한다. report는 기존 생성·revision·Outbox를 재사용한다. 같은 jobId의 종료 상태 재전달은 ACK 후 종료하며, 새 관리자 HTTP API·큐·스키마를 report에 추가하지 않는다. core 관리자 접수(`POST /admin/jobs/{jobId}/retry`)는 #47에서 구현했다.
  - 큐마다 `<큐>.retry.1`(1분)·`.retry.2`(5분)·`.retry.3`(15분)을 `definitions.json`에 선언 (`x-message-ttl` = 지연, 만료 시 기본 exchange로 원래 큐 복귀)
  - 처리 실패: 소비자가 `x-retry-count` 헤더 +1 후 자기 서비스 재시도 exchange(`core.retry`·`learning.retry`·`report.retry`, direct, 라우팅 키 = `<큐>.retry.<회차>`)로 재발행하고 ACK. 3회 초과 시 `reject(requeue=false)` → `dlx` → `<큐>.dlq`
  - 재시도 exchange는 서비스 브로커 계정이 기본 exchange 쓰기 권한 없이 자기 재시도 큐에만 보내게 하려고 둔다(기본 exchange 쓰기 = 큐 이름만 알면 남의 큐에 넣을 수 있음). 재시도 큐 만료 후 원래 큐 복귀는 브로커 내부 dead-letter라 계정 권한과 무관
  - 횟수는 자체 헤더로 셈 (클라이언트 재발행 시 `x-death`가 승계되지 않음). 지연은 `definitions.json`, 최대 횟수는 서비스 설정(3)으로 단계 큐 개수와 일치
  - 메시지 변환 실패(형식 오류)는 재시도해도 복구되지 않으므로 재시도 없이 바로 reject → DLQ
  - core는 전역 수동 ACK(`acknowledge-mode: manual`, learning도 동일 설정, #128): 모든 `@RabbitListener`는 `RetryingConsumer.handle`로 처리. ACK 누락 시 메시지가 unacked로 남아 소비 정지
  - 큐 미존재 시 기동 실패 대신 경고 후 재확인(`missing-queues-fatal: false`), 큐 생성 시 소비 자동 시작
- **DLQ**: 큐마다 dead-letter exchange, 관리자 화면에서 현황 조회 (참고 레포 `QueueOperations*` 계승)
- **브로드캐스트 이벤트**: 모든 레플리카가 받아야 하는 이벤트(`model.version.activated`)는 Pod별 exclusive·auto-delete 큐를 서비스가 기동 시 선언·바인딩 (exchange는 `definitions.json`). 공유 큐는 경쟁 소비라 1개 Pod만 수신
  - 기동 순서: 큐 바인딩 → core 활성 버전 조회 (반대 순서면 그 사이 이벤트 유실)
  - #43 계약: 내부 조회와 이벤트는 같은 kind·name별 revision·적용 scopes를 제공한다. 소비자는 초기 조회 중 이벤트를 보존·조정하고 더 높은 revision만 적용하며 승인 scope 밖에는 적용하지 않는다. core는 Pod 공유 소비 큐를 추가하지 않는다. scoring 소비·readiness는 #86에서 구현하며 ai는 #68 범위다.
  - scoring #86: 큐 바인딩·소비 시작 후 snapshot을 조회한다. 조회·로딩 중 이벤트는 이름별 최신 revision을 보존하고 readiness 전에 조정한다. 재연결 때 새 exclusive 큐를 바인딩하고 snapshot을 다시 조회하여 연결 중단 중 변경도 복구한다.
  - scoring 교체·롤백은 #85와 동일하게 S3/MinIO에서 재다운로드 → 메모리 로딩 → 임시 파일 정리 방식이다. 성공 후 참조를 교체하며 로딩 실패 시 기존 모델과 새 승인 범위의 교집합만 사용한다. 정상 기동 후 교체 실패는 기존 모델을 유지하고 재시도한다. 최초 조회·로딩 실패 또는 재연결 조정 중에는 readiness false다.
  - ai #68: `PROMPT`의 `name`은 `judgment`·`followup`·`analysis`·`reportNarrative`·`reportTemplate`(#280 리포트 설정 제안)·`missionDraft`(#354 미션 초안)·`reportExplanation`(#477 리포트 설명)·`themeDraft`(#437 주간 테마 초안)·`memoryExplanation`(#565 추억 설명)·`memoryQuery`(#679 설계·#681 구현 추억 검색 질의 변환) 10개, 각 승인 scope는 `ai/judgment`·`ai/followup`·`ai/analysis`·`ai/report-narrative`·`ai/report-template`·`ai/mission-draft`·`ai/report-explanation`·`ai/theme-draft`·`ai/memory-explanation`·`ai/memory-query`다. 해당 scope가 없는 항목은 적용하지 않는다. 각 버전의 실제 system/user 프롬프트 본문은 ai 이미지의 코드에 함께 보관한다. core에 활성 항목이 없으면 현재 내장 버전을 사용한다. 활성 버전 본문이 이미지에 없으면 다른 본문에 그 버전명을 붙이지 않고 해당 기능의 새 요청을 503으로 거부하며 readiness는 false다. 요청마다 선택한 본문과 버전을 고정해 응답·사용량에 같은 버전을 기록한다.
  - ai도 큐 바인딩·소비 시작 후 snapshot을 조회하고 그사이 이벤트를 revision으로 조정한다. 재연결마다 새 큐를 먼저 바인딩하고 snapshot으로 유실 구간을 복구한다. readiness는 이 백그라운드 상태만 읽으며 probe가 core를 호출하지 않는다.
  - core 조회 실패 시 프로세스 종료 없이 readiness false 유지·재시도 (core 장애가 ai·scoring 기동 실패로 번지지 않게)
- **이벤트 봉투**: CloudEvents 형식 `id, specversion, type, source, time, subject, dataschema, traceparent, data` → `contracts/events/*.schema.json`
- **스키마 버전**: 파일 `<message>.v<N>.schema.json`, `dataschema`에 버전 표기. 하위 호환 변경(선택 필드 추가)만 같은 버전, 그 외는 새 버전 병행 발행 후 소비자 전환
- **SSE 다중 레플리카**: 알림은 리포트 종료 전이 트랜잭션에서 저장 → AFTER_COMMIT에 `NotificationDispatchService`가 Redis 채널 `core:notifications:v1` 발행 후 `COMPLETED`·`FAILED` 기록(관리자 재처리도 같은 경로, 발행기 `NotificationRedisPublisher`는 Redis 발행만, #250) → 구독 레플리카가 SSE 전달(5분·15초 heartbeat). 유실은 `ready` 후 목록 재조회로 보완 (api-spec 2.7)

### 1.6.1 리포트 종료 유실 복구 (#132)

core report의 `ReportRecoveryScheduler`(ShedLock) → `ReportRecoveryService` → `ReportClient`가 상태를 대조한다. report generation의 router → `ReconciliationService` → 기존 `ReportRepository`/`JobLocks`를 재사용한다. HTTP 동안 core 트랜잭션은 없고 report는 session 잠금 아래 짧은 DB 트랜잭션만 사용한다. 새 production 의존성은 없다.

core의 생성은 guardianship `StudentAccessService`를 통해 ACTIVE 학생 행을 먼저 잠근 뒤 주 단위 잠금·작업 저장을 수행한다. lifecycle/복구 반영도 학생 → job 순서다. 삭제는 기존 parent → student 순서를 유지하며 `ReportLifecycleService.failForDeletion`을 호출해 같은 트랜잭션에서 미종료 작업과 실행 이력을 FAILED로 만든다. 상대 기능 repository 직접 접근 없이 service 경계로 연결한다. 삭제 종료와 reportId 없는 실패는 알림을 발행하지 않는다.

### 1.6.2 관리자 대화 재처리 실행 경계 (#47)

CONVERSATION은 DB의 conversation_job_retry를 core 작업자가 선점하고 기존 AnalysisStreamService의 공통 실행을 호출한다. 학부모 SSE와 같은 검증·근거 확인·저장을 사용하며 관리자에게 원문 이벤트를 전달하지 않는다. RabbitMQ 큐나 외부 실행 서비스를 추가하지 않는다. 요청·종료 감사는 BEFORE_COMMIT이며 외부 AI 호출은 DB 트랜잭션 밖이다. 사용량은 영속 요청 ID를 결제 사용 이력 source ID로 써서 실행 선점 트랜잭션 안에서 한 번만 차감한다(#225). 중단 실행은 세대를 확인해 실패로 종료하고 자동 AI 재실행하지 않는다.

---

## 2. 백엔드 아키텍처

### 2.1 구조 원칙: 기능 단위 패키지 + 기능 내부 레이어드 아키텍처
- 최상위는 기능(`attempt/`, `conversation/` …) 기준, 각 기능 내부를 레이어로 분리 (참고 레포 core-service 동일 방식)
- 기능 우선 근거: 한 기능의 코드가 한 폴더에 모임, 기능을 별도 서비스로 분리하기 쉬움
- 헥사고날·클린 아키텍처 미적용: 서비스 규모 대비 포트·어댑터 비용 과다. 교체 가능성이 큰 LLM 제공자(`llm/`), PG(`payment/client`)만 래퍼로 분리

| 레이어 | Spring 위치 | Python 위치 | 책임 | 금지 |
|---|---|---|---|---|
| Presentation | `controller`, `consumer`, `scheduler` | `router.py`, `consumer.py` | HTTP·메시지·스케줄 수신, DTO 검증·변환, 인증 정보 추출, ACK | 업무 로직, DB 접근 |
| Application | `service`, `facade` | `service.py`, `graph.py`·`nodes/`(ai) | 업무 흐름, 트랜잭션 경계, Outbox 기록 | HTTP 요청·AMQP 채널 객체 직접 사용 |
| Domain | `domain` | `models.py`, `state.py` | 엔티티·값 객체, 상태 전이 규칙(`QUEUED→RUNNING`, 판정 상태 등) | 프레임워크·외부 라이브러리 의존 |
| Infrastructure | `repository`, `client`, `messaging` | `repository.py`, `clients/`, `messaging/`, `llm/` | DB, 외부 API, 브로커, LLM, PG, S3 연동 | 업무 판단 |

- 공통 메시징 인프라 예외(#278): `_common/messaging`의 이벤트 감사 기록·보존 정리(core `EventAuditConsumer`·`EventRetentionCleanup`)는 `_common`이 소유한 메시징 테이블(`event_log`·`outbox_event`·`processed_event`)만 다루고 업무 판단이 없어 service 없이 같은 패키지의 `_common` repository를 직접 호출한다. 같은 패키지의 `OutboxRelay`·`ProcessedEventRepository` 멱등 소비와 같은 공통 인프라로 보며, `_common`에 service 계층을 새로 두지 않는다. 이 예외는 `_common/messaging` 안에만 적용한다. `_common`의 다른 주기 작업은 `_common/scheduler`에 두고 service를 호출한다(`IdempotencyCleanupScheduler` → `IdempotencyService.deleteExpired`, #314). 기능 패키지의 controller·consumer·scheduler는 항상 자기 기능 service만 호출한다(learning `record/scheduler/ProcessedEventCleanupScheduler` → `ProcessedEventCleanupService`, report `worker.py` → `deletion/service.py` `prune_event_records`). 같은 경로라도 다른 기능의 흐름이면 요청 조건으로 나눠 그 기능 controller가 받는다(learning `GET /internal/missions/{id}`: `context` 없음·`EXTRA`는 `MissionController.get` → `MissionService`, 테마 `context`는 `AttemptController.themeGuide` → `AttemptService`, #908)
- Domain 오류(Spring): domain은 HTTP 상태가 없는 `_common/exception`의 `DomainException(ErrorKind, code, title, detail)`만 던진다. `ErrorKind` → HTTP 상태 변환은 `_common/exception` 한 곳에서 하고(2.3), HTTP 상태를 직접 받는 `BusinessException`은 application·presentation에서 쓰고, Infrastructure에서는 아래 client 오류 범위만 허용한다. repository는 한도 비교·HTTP 상태를 정하지 않고 값만 돌려준다(예: `SignupRateLimiter`는 가입 횟수, 조회 실패는 `null` → `AuthService`가 429·503 결정, #816). 예외로, 원자적 예약이 필요한 한도는 저장소 연산 안에서 비교한다. 이때도 한도·시간창은 service가 정해 넘기고 repository는 설정을 읽지 않으며, 429·503은 service가 정한다(예: `LoginRateLimiter.reserve(clientIp, attempt, limit, window)`는 Redis Lua 한 연산에서 비교·예약해 예약 여부, 실패는 `null`을 돌려주고 `AuthService`가 `LOGIN_RATE_LIMITED`·`LOGIN_UNAVAILABLE` 결정, #1106). 예외의 상태·code를 읽는 곳은 두 예외를 함께 처리하는 공통 함수(`httpStatusOf`·`errorCodeOf`)를 쓴다 (#249)
- client 오류 범위(Spring, #948): Infrastructure `client`가 직접 던질 수 있는 `BusinessException`은 하위 서비스 응답의 계약 오류(502, 모양이 틀림 → 2.2)와 연결 실패(503 연결·응답 실패, 시간 초과는 504. 예: `LearningClient` `LEARNING_TIMEOUT`, `QueueManagementClient`, `AiClient.checkActive`)뿐이다. 하위 서비스가 업무상 거절한 응답(409 등)을 어떤 공개 오류 코드·HTTP 상태·안내 문구로 바꿀지, 확인하지 못한 결과를 어떤 공개 오류로 알릴지는 업무 판단이라 application(service·facade)이 정한다. client는 그 결과를 타입 결과나 client 예외(예: learning `AiCallException`)로 돌려준다. 선례: learning `PaymentUsageClient`는 core 결제 사용 응답을 `PaymentUsageReservation`·`PaymentUsageCompletion`(성공, 거절 `code`, 확인 불가)으로 돌려주고, `FeedbackFacade`가 #276 정책(3개 코드만 같은 코드 409와 코드별 문구, 목록 밖·형식 오류 409와 확인 불가는 503 `PAYMENT_USAGE_UNAVAILABLE`)으로 공개 오류를 만든다
  - 정리 전 남은 곳(#948 확인): 아래 core client는 이 범위 밖 상태를 직접 던진다. 공개 계약에 묶인 응답(리포트·지원·커뮤니티·로그인·관리자 표현 검토)이라 12/7 시연 전에는 옮기지 않고 현행대로 두며, 시연 뒤 후속 이슈에서 application으로 옮긴다. 새 client는 위 규칙을 따른다
    - 하위 서비스 업무 거절 전달: `ReportClient`(403 `REPORT_SCOPE_REJECTED`, 404 `REPORT_NOT_FOUND`, 409 `DELETION_IN_PROGRESS`·`REPORT_JOB_IDENTITY_MISMATCH`), `LearningSupportClient`(409 `SUPPORT_CORRECTION_CONFLICT`, 422 `SUPPORT_CORRECTION_REJECTED`, 지원 대상 403·404), `CommunityClient`(허용 목록의 403·404·409 `code`를 같은 상태와 학생 안내 문구로), `LearningExpressionReviewClient`(400 `VALIDATION_FAILED`, 404)
    - 인증·호출 컨텍스트 검사: `GoogleOAuthClient`(401 `OAUTH_FAILED`), `LearningSupportClient`(401 `UNAUTHENTICATED`), `LearningExpressionReviewClient`(403 `FORBIDDEN`)

### 2.2 의존 규칙
- `Presentation → Application → Infrastructure` 단방향, 계층 건너뛰기 금지 (controller → repository 직접 호출 금지)
- Domain은 모든 레이어가 참조 가능, Domain은 다른 레이어를 참조하지 않음
- 기능 간 호출은 상대 기능의 service로만 (다른 기능의 repository 직접 참조 금지)
- 기능 간 호출 예: 자녀 기록 존재 조회는 `GuardianshipService` → `LearningRecordService` → `LearningRecordClient` → `LearningClient`(학생 전용 `LearningProxyService` 권한과 분리, 서킷·타임아웃 공유, 최대 3명 병렬). 학생 학년·시연 여부는 `StudentLearningContextService`로 조회. 전체 구현 경로는 class-diagram 3장
- 여러 기능에 걸친 흐름은 주도 기능의 service가 상대 기능 service를 호출해 조합한다(core 현행: `LearningProxyService`·`GuardianTransferService`·`SupportService` 등). `facade`는 조합 대상이 많아 service 책임이 흐려질 때만 둔다(선례: learning `judgment/facade/FeedbackFacade`, 참고 레포 `applicationpreparation/facade` 패턴). core는 facade 없이 service 조합이 기준이며 실제 구조에 맞춰 문구를 고쳤다(#422)
- 공통 코드: Spring `_common/`, Python `app/` 루트의 `config.py`·`errors.py`·`security.py`·`messaging/`·`clients/base.py`
  - `_common`은 기능 패키지를 참조하지 않는다. 기능에 의존하는 공통 처리는 그 기능에 둔다(예: `PublicAuthFilter` → account, #251)
  - 여러 기능 client가 같은 하위 서비스 연결을 쓰면 전송은 `_common/client`에 둔다(core `LearningClient`: learning 내부 API, 서킷·타임아웃 공유). 기능별 요청·응답 해석은 각 기능 `client`(learning `LearningRecordClient`·`FeedbackClient`, community `CommunityClient`, support `LearningSupportClient`)가 맡고, 다른 기능의 client를 참조하지 않는다(#422)
  - 하위 서비스 응답 해석은 기능 `client`가 원본 JSON·SSE를 core 타입(DTO·도메인 객체)으로 바꾸고, 모양이 틀리면 client에서 계약 오류(502)로 막는다(client가 던질 수 있는 오류는 이 502와 연결 실패(503, 시간 초과 504)뿐, 업무 거절의 공개 오류는 application이 정함 → 2.1 client 오류 범위, #948). service는 타입 값으로 업무 판단만 하고 하위 서비스 JSON 칸 이름을 알지 않는다. #608 예외 목록 밖에 남아 있던 4곳을 원칙대로 옮겼다(#792): `CommunityService` 공유물 목록 → `CommunityClient.missionPosts`·`studentPosts`(`MissionPost`·`StudentPost`, 502 `COMMUNITY_INVALID_RESPONSE`), `SupportService` 지원 대상·정정 응답 → `LearningSupportClient.target`·`judgedAnswer`·`correct`(`SupportTarget`·`CorrectionResult`, 502 `SUPPORT_INVALID_RESPONSE`), `ReportQueryService` 목록·상세·다운로드 계약 검사 → `ReportClient.reports`·`report`·`file`(502 `REPORT_CONTRACT_INVALID`), `AnalysisStreamService` ai SSE 이벤트 모양 → `AiClient.stream`의 `AnalysisEvent`(502 `AI_INVALID_RESPONSE`). 리포트 서술 거르기는 상품 권한에 따른 업무 규칙이라 언제 거를지는 `ReportQueryService`가 정하고, 어느 칸을 거를지는 client 응답 타입 `ReportDocument`가 안다. 분석 이벤트 순서 검사도 실행 상태와 묶인 흐름이라 service에 둔다. 같은 원칙으로 남은 2곳도 옮겼다(#814): `ReportQueryService.pinned`·`ConversationService.report`의 고정 대화용 지표·문제·판정 요소 읽기 → `ReportClient.pinned`(`PinnedReport`, 모양이 틀린 항목을 거르지 않고 502 `REPORT_CONTRACT_INVALID`), `CommunityService` 내 공유물·자녀 공유물의 미션 ID·제목·작성 시각·반응 수와 미션 공유물 작성 시각 → `CommunityClient.studentPosts`·`missionPosts`가 형식을 검사한 값(502 `COMMUNITY_INVALID_RESPONSE`). 공유 답변은 공개 계약 `CommunityAnswer`(입력 방식별 `content` oneOf)를 정한 뒤 `CommunityClient`가 같은 502로 모양을 검사하고 확인한 원문을 넘긴다(#825). #814 이후 전수 확인(#824)에서 남은 곳도 모두 옮겼다: `ReportSupportService.affected` 정정 영향 조회 → `ReportClient.correctionImpact`(`AffectedReport`, 502 `REPORT_CONTRACT_INVALID`, 호출부 `SupportService`는 기존대로 실패를 `UNKNOWN`으로 기록), `ConversationService.validateResult`·`validateClarification`의 ai 결과·되묻기 모양 → `AiClient.stream`의 `AnalysisResult`·`AnalysisClarification`(502 `AI_INVALID_RESPONSE`, 공개 SSE·저장 칸 이름은 `AnalysisResult`가 앎), `ConversationService.verifyEvidence`·`evidence`의 learning 근거 응답 → `LearningRecordClient.evidence`의 `EvidenceRecord`(502 `LEARNING_INVALID_RESPONSE`), `ReportTemplateService.propose`의 ai 설정 변경안 → `AiClient.reportTemplate`의 `TemplateProposal`(502 `AI_INVALID_RESPONSE`). controller에 남아 있던 피드백 응답 해석도 옮겼다(#834): `FeedbackController`의 learning 피드백 응답 형식 검사·`DONE`/`RUNNING` 판별·오류 Problem 기본값 → `FeedbackClient.feedback`의 `FeedbackOutcome`(502 `LEARNING_INVALID_RESPONSE`), SSE 이벤트 결정 → `FeedbackService`. 공개 SSE 이벤트 순서·오류 코드·`retryable`은 그대로다. 결과 범위와 요청 범위 대조, 선택지 자녀 권한, 근거와 learning 기록 대조, 허용 설정 값 검사는 업무 판단이라 service에 둔다. 이로써 아래 #608 예외 밖에서 service가 하위 서비스 JSON 칸을 읽는 곳은 없다(돌아보기 `reflection` 응답에서 근거 원문·시각을 읽는 것은 #608 `ConversationService.reflection` 예외에 속함)
  - 프록시 service 응답 해석 예외(#608): 아래 core service는 learning 응답 본문을 service에서 `ObjectMapper.readTree`로 직접 읽는다. 발표 전 위험을 줄이려 코드를 옮기지 않고 예외로 둔다
    - 허용 이유: 공용 `LearningClient.exchange`가 돌려준 `HttpExchangeResult`를 controller까지 거의 그대로 넘기는 프록시라, 해석을 client로 옮기면 원문 응답 전달과 몇 칸 추출을 함께 돌려주는 client를 새로 만들어야 한다. service가 읽는 칸은 뒤따르는 업무 처리(사용량·포인트 적립·감사·액자 표시)를 정하는 데 필요한 것뿐이고, 읽기에 실패하면 응답을 바꾸지 않고 그 처리만 건너뛰거나(로그) 계약 오류로 막는다
    - 응답을 그대로 넘기며 후속 처리용 칸만 읽음: `LearningProxyService`(`startAttempt` 201의 `attemptId` → 사용량 기록, `reflection`의 409 `code`(`ATTEMPT_CLOSED`), `completedMission`·`inProgress`의 시도 `status`·`mission.id`), `ParticipationRewardService`(`reviewViewed`·`weeklyThemeViewed`가 받은 응답의 완료 칸으로 포인트 적립, 실패해도 응답 불변), `MemoryProxyService.album`(200 항목에 `displayed`만 더함, 모양이 다르면 502 `LEARNING_CONTRACT_INVALID`)
    - 관리자 응답 허용 목록·감사: `AdminLearningService`(`stats`·`missionCounts`는 허용한 칸만 골라 반환, `sanitize`는 오류 응답을 허용 `code`만 남긴 problem으로 다시 만듦, `audited`는 성공 응답에서 감사 대상 ID·버전을 읽음). 같은 성격으로 더한 칸(#908 점검): `weeklyPlanner`는 요청 본문 `draftId`로 감사 대상을 정하고 성공 응답 `draftId`와 대조, `sceneVersions`는 성공 응답 `scene`·`versions` 모양을 대조(감사 대상은 경로 `draftId`), `sanitize`는 `WEEKLY_THEME_PUBLISH_INCOMPLETE`의 `errors[].code`를 허용 코드만 남겨 core 고정 문구로 다시 만듦(learning 원문 메시지 미전달). 요청 본문은 변경 요청이 JSON 객체인지(`verifiedActor`)와 테마 초안 다시 생성의 `targets`(감사 detail, #537)만 읽음. 해석 범위가 이 묶음에서 가장 크지만 요청 감사 → learning 호출 → 결과 감사 순서와 묶여 있어 결과를 모르면 `UNKNOWN`으로 남기는 흐름을 한 service에 둔다
    - 응답 값을 업무 상태와 대조: `ConversationService`(`requirePeriodAttempts`·`reflection`). 응답은 `LearningRecordService` → `LearningRecordClient`로 받고, service는 그 값이 이번 분석 요청의 자녀·기간·페이지·근거 시도와 맞는지 확인한다. 업무 판단이라 Application 책임에 맞는다
    - 요청 본문 다시 만들기(하위 서비스 응답 아님): `LearningProxyService.storyViewed`·`answerPicked`, `MemoryProxyService.search`·`explanation`(`objectWith`)은 프록시가 원문 바이트로 받은 학생 요청 본문에서 허용 칸만 꺼내 새 본문을 만든다
    - 적용 범위: 위 service의 위 메서드에서 `LearningClient`·`LearningRecordService`·`LearningMemoryClient` 응답이나 요청 본문을 읽는 경우만. 결제 웹훅 본문(`PaymentWebhookService`)과 `SupportService`의 DB JSON 칸 읽기(정정 영향·공지 대상 역할)는 이 예외와 관계없다. `SupportService`는 learning 지원 응답도 읽고 있었으나(#792 점검) 이 목록에 넣지 않고 `LearningSupportClient`로 옮겼다(위 #792 항목)
    - 새 프록시나 새 하위 서비스 호출을 만들 때는 원칙대로 응답 해석을 기능 `client`에 둔다(선례: `LearningMemoryClient`, `LearningRecordClient`). 위 service에 새 해석 칸을 더해야 하면 먼저 client로 옮길 수 있는지 본다
  - 여러 기능 controller가 쓰는 기능 타입 없는 요청 검사는 `_common/web`(예: 관리자 목록 페이지 범위 `operationPage`, #422)
  - 응답 DTO(Spring): 여러 기능 응답이 같은 OpenAPI component를 공유하면 `_common/web`(예: learning `MissionResponse`·`MissionListItemResponse`·`AnswerItem`), 스키마가 다르면 기능별 controller DTO. `_common/web` DTO는 기능 타입 없이 열거값은 이름 문자열, 값 객체는 같은 모양의 DTO, 기능 타입이 필요한 칸은 타입 인자로 두고, domain → DTO 변환은 쓰는 기능의 controller에 둔다(데이터 표현이라 매핑 중복 허용, 업무 로직은 service 재사용) (#251)
- DB 트랜잭션은 Application 레이어에서만 시작, 트랜잭션 안에서 외부 HTTP·AMQP 호출 금지
  - 예외(#1188): 잠금과 조건부 UPDATE 한 번으로 끝나는 원자적 선점은 Repository 메서드 하나가 짧은 트랜잭션을 가져도 된다(예: learning `ThemeDraftRepository.claimNext`의 advisory 잠금 + 조건부 UPDATE, [class-diagram](class-diagram.md) 테마 초안). 그 안에서 다른 Repository·외부 호출을 하지 않고, Application은 이 메서드가 돌아온 뒤(커밋 뒤) AI 등 외부 호출을 한다. 여러 저장을 묶는 업무 트랜잭션은 그대로 Application에서 시작한다
- 멱등성: `_common/web/IdempotencyService`가 `idempotency_record`와 PostgreSQL 세션 잠금을 관리. HTTP 동안 auto-commit 연결 1개만 보유하고 트랜잭션·행 잠금은 보유하지 않음 (api-spec 1.4)
- 서비스 간 내부 호출: 호출자별 내부 토큰 헤더 필터(참고 레포 `CatalogInternalAuthFilter` 패턴) + NetworkPolicy
  - 호출 주체(core·learning·ai·scoring·report-api·report-worker·운영 스크립트 ops)마다 서로 다른 토큰. 보내는 쪽은 `INTERNAL_TOKEN`(자기 토큰), 받는 쪽은 허용한 호출자 토큰만 `INTERNAL_TOKEN_<호출자>`로 받음(빈 값이면 그 호출자 거부)
  - 받는 쪽 필터가 토큰으로 호출자를 찾고 코드에 둔 호출자별 경로 허용 목록(Spring `_common/security/InternalCallerPolicy`, Python `security.CALLER_PATHS`)을 검사. 일치하는 호출자 없음 401, 허용 경로 밖 403. 목록은 [API 명세서 4장](api-spec.md#4-내부-api-internal) 표와 같게 유지
  - 한 서비스 토큰이 새도 그 서비스가 원래 부르던 경로만 열림(예: report-worker 토큰으로 core 결제 내부 API 403). 받는 쪽 Pod가 새면 그 Pod가 받는 호출자 토큰도 노출되는 것은 남는 위험([결정 근거](../report/infra.md#99-서비스별-내부-토큰브로커-계정-분리-2026-11-16))

### 2.3 공통 규칙

- #119 내부 별명 조회는 `guardianship/controller/InternalStudentProfileController` → `guardianship/service/InternalStudentProfileService` → 기존 `ChildManagementRepository.profile` 순서다. `InternalAuthFilter`가 토큰·요청 컨텍스트를 관리하고 서비스가 SYSTEM·학생 scope를 검사한다. 응답 전용 DTO는 UUID·별명만 제공하며 ACTIVE만 조회한다. #56 기본 report-worker의 `CoreClient.lookup`·`NamedGenerator`가 조회 결과를 렌더링에 전달하고 최종 AI 요청에서 별명을 가린다([#119](../report/core-gateway.md#8-리포트용-학생-별명-내부-조회-119), [#56 검증](../report/report.md#10-기본-worker-연결-56130)).
- 오류 응답: 전 서비스 공통 형식(RFC 9457 Problem Details), 예외 → 응답 변환은 Presentation(Spring `_common/exception`, FastAPI exception handler)
- 사용자 컨텍스트 전파: JWT 검증은 core만, 내부 호출은 호출자별 내부 토큰(2.2) + `X-User-Id`·`X-User-Role`·`X-Student-Scope`(허용 학생 ID 목록) 헤더, 이벤트는 봉투 `subject`·`data`에 포함
  - #135 report 조회용 HTTP·S3 연결은 앱 lifespan에서 생성·정리한다. HTTP 연결을 재사용하되 사용자 헤더를 클라이언트 기본값으로 저장하지 않고 요청 훅의 ContextVar에서 읽는다.
  - 중간 서비스(ai)는 받은 컨텍스트 헤더를 하위 호출(learning)에 그대로 전달
  - 사용자 요청 없는 호출(report-worker 등 이벤트 소비): `X-User-Role: SYSTEM`, `X-Student-Scope` = 이벤트 `subject` 학생
- 스레드 모델
  - Spring core: JDK 21 virtual threads 사용 (LLM 대기·SSE 연결). learning: JDK 21에서는 Tomcat의 제한된 플랫폼 스레드 풀을 사용한다. Kotlin reflection/Jackson의 초기 직렬화 잠금 대기로 모든 virtual carrier가 고정되는 콜드 스타트 무응답이 재현됐기 때문이다. core 설정·공개 API·DB 계약은 유지하며, carrier 수 증가나 순차 예열을 해결책으로 삼지 않는다. 근거·재현·재검증은 [learning 콜드 스타트](../report/learning.md#19-실행-모델-가상-스레드-비활성-201).
  - FastAPI: 외부 호출은 async httpx. scoring CPU 추론은 동기 함수(스레드풀)로 실행해 이벤트 루프 차단 방지
- 범위 검사: learning은 조회 대상 학생이 `X-Student-Scope`에 없으면 403. ai 에이전트 도구도 실행 전 같은 검사 (FN-AGT-02)
- 대화 상태: ai-service는 상태 없음, core가 요청마다 대화 이력·허용 범위 전달
- 버전 연결: 판정·되묻기·분석·리포트 결과에 미션·기준표·모델·프롬프트 버전 저장 (NFR-DAT-02)
- 개인정보: LLM 요청에 학생 이름·식별정보 미포함, 운영 로그에 학생 원문·비밀 키·결제 정보 미기록 (NFR-SEC-03, 05). 추억 검색 임베딩·추억 설명(P27)은 판정처럼 외부 LLM API로 학생 답변을 보내며 같은 기준(ID 미전송·닉네임 마스킹)을 따른다. "학생 글이 AWS 밖으로 나가지 않음"은 리포트 설명 생성(#473, 2026-11-18부터 같은 계정·VPC의 SageMaker 엔드포인트 #742)에 한정된 결정
- 테스트: Domain 단위 테스트, Application은 Infrastructure 대역, Repository는 Testcontainers(PostgreSQL), core 메시징 통합은 Testcontainers(PostgreSQL·RabbitMQ·Redis), 메시지는 `contracts/events` 스키마 계약 테스트
  - 테스트 베이스(`PostgresRepositoryTest`·`IntegrationTestSupport`)는 [DB 개발 가이드](../report/db-dev-guide.md) 5장

### 2.4 서비스별 적용 강도
| 서비스 | 적용 레이어 | 비고 |
|---|---|---|
| core, learning | 4개 전부 | 업무 규칙·DB 소유 → 표준 적용 |
| report | 4개 전부 | 작업 상태 전이·Outbox 보유 |
| ai | Presentation · Application · Infrastructure | DB 없음. LangGraph 그래프·노드, 판정 대조 로직이 Application, LLM·서비스 클라이언트가 Infrastructure |
| scoring | Presentation · Application · Infrastructure | 상태 없음. 모델 로딩·추론이 Infrastructure |

- report 복구 조립·잠금 SQL(#792, 코드 이동 없음): `app/generation/router.py`의 `reconcile`은 요청마다 `ReconciliationService(app.state.session_factory, JobLocks(app.state.engine))`를 직접 만든다. FastAPI에서 lifespan이 만든 공유 연결을 router가 service에 넘기는 조립 지점이고, router는 `ReconciliationService.reconcile`만 불러 업무 판단이 없다. `app/generation/locking.py`의 advisory lock SQL(`pg_try_advisory_lock`·`pg_advisory_unlock`, 공유 잠금 포함, `worker.py`도 같은 `JobLocks`를 씀)은 `repository.py` 밖이지만 작업·학생 단위 세션 잠금을 생성·HTTP 동안 트랜잭션 없이 전용 연결로 쥐는 Infrastructure 부품이다(잠금 해제에 실패한 연결은 풀에 돌려주지 않음). 트랜잭션 단위로 행을 다루는 `ReportRepository`와 연결 수명이 달라 한 파일로 합치지 않는다. 같은 조립이 여러 router로 늘거나 잠금 대상이 작업·학생 밖으로 늘면 FastAPI 의존성 함수로 조립을 옮기고 잠금을 repository 계층 이름으로 정리한다
- scoring 모델 사전 검사 파일 구성(#608): `app/preflight.py`는 router(`preflight`)·service(`PreflightService`)·요청/응답 모델(`PreflightRequest`·`PreflightResult` 등)을 한 파일에 두는 현 구성을 유지한다. core 중계 전용 내부 엔드포인트 1개이고, 계층은 이미 함수·클래스로 나뉘어 router는 `PreflightService.check`만 부르며 S3 접근은 `S3ModelArtifacts`(clients)가 맡는다. 모델은 이 엔드포인트에서만 쓰여 나눠도 얻는 것이 적고 `bootstrap.py`·테스트의 import 경로만 바뀐다(`versions.py`도 같은 한 파일 구성). 엔드포인트가 늘거나 다른 모듈이 모델을 쓰게 되면 `m2/`처럼 `router.py`·`service.py`·`models.py`로 나눈다

### 2.5 요청 처리 예시 (learning 답변 제출)
```
AnswerController (Presentation)      요청 검증 → DTO 변환, Idempotency-Key 확인
  → AnswerService (Application)      시도 상태·학생 범위 확인, @Transactional: answer 버전 저장
    → Answer (Domain)                버전 번호 증가 규칙, 이전 버전 덮어쓰기 금지
    → AnswerRepository (Infra)       MyBatis → PostgreSQL
FeedbackFacade (Application)         판정 상태 PENDING→RUNNING → 규칙 판정 또는 AiClient 호출(트랜잭션 밖)
                                     → @Transactional: judgment·followup 저장, process_status DONE/FAILED (보류 result = HELD도 DONE, NFR-REL-04)
```

### 2.6 서비스 폴더 예시
- Spring 루트 패키지: `com.sagomungchi.<service>`, 디렉토리는 패키지와 1:1 (루트 패키지 생략 안 함)

Spring (core)
```
backend/core-service/src/main/kotlin/com/sagomungchi/core/
├─ _common/
│  ├─ client/                    # LearningClient·LearningHttpProperties: learning 내부 API 공용 전송·서킷 (#422)
│  ├─ config/
│  ├─ exception/
│  ├─ security/
│  ├─ messaging/                 # 이벤트 봉투, OutboxRelay, 멱등 소비, 이벤트 감사 기록·보존 정리(EventAuditConsumer·EventRetentionCleanup, #208, repository 직접 호출은 2.1 공통 인프라 예외 #278)
│  ├─ json/                      # JsonObject: domain이 드는 jsonb 객체 값 (#168, 공지·정정·대화 이력 #947)
│  ├─ persistence/               # MyBatis 설정·PostgreSQL 타입 핸들러
│  ├─ scheduler/                 # IdempotencyCleanupScheduler: 만료 멱등 키 정리 주기 실행 (#314)
│  └─ web/                       # IdempotencyService, SseEmitters, 관리자 목록 페이지 범위 검사 PageQuery (core만)
│     └─ repository/             # IdempotencyRepository
├─ account/                      # Google 로그인·세션·탈퇴
│  ├─ controller/                # PublicAuthFilter(공개 API 인증, #251) 포함
│  ├─ service/                   # GuardianPasswordService: 학생 화면 → 학부모 복귀용 보호자 비밀번호 (V24)
│  │  └─ dto/
│  ├─ domain/
│  ├─ repository/
│  ├─ config/                    # AuthProperties·StudentDeviceProperties
│  └─ client/
│     └─ GoogleOAuthClient.kt
├─ consent/
│  ├─ controller/
│  ├─ service/
│  ├─ domain/
│  └─ repository/
├─ guardianship/                 # 자녀 등록·연결·권한 확인, 삭제 요청 → student.deleted, 학부모 간 자녀 이관(#289)
│  ├─ controller/                # GuardianTransferController: 받는 학부모 확인·이관 요청·수락·거절·취소
│  ├─ service/                   # GuardianTransferService(이관 실행), GuardianTransferAccessService(대기 중 탈퇴·삭제 차단)
│  │  └─ dto/
│  ├─ domain/
│  ├─ repository/
│  └─ scheduler/                 # GradePromotionScheduler: 3월 매일 00:05 KST 학년 진급 → GradePromotionService (#432·#654)
├─ learning/                     # learning 프록시 (미션·시도·대시보드, 추억 앨범·검색·설명 P27 #560·#566)
│  ├─ controller/                # LearningController, FeedbackController(SSE), MemoryController
│  ├─ service/                   # LearningProxyService, FeedbackService, LearningRecordService, MemoryProxyService
│  ├─ domain/                    # ExpressionReview: 표현 검토 대기 출처·운영자 라벨 (api-spec 4.1.5)
│  ├─ config/                    # FeedbackConfiguration (피드백 전용 클라이언트·서킷)
│  └─ client/
│     ├─ LearningRecordClient.kt # 전송은 _common/client/LearningClient
│     ├─ FeedbackClient.kt       # 피드백 응답 → FeedbackOutcome, 전송은 learning-feedback 서킷 (#834)
│     └─ LearningMemoryClient.kt # 앨범은 learning-json, 검색·설명은 learning-memory 서킷 (#560·#566)
├─ conversation/                 # 분석 대화, 예시 질문
│  ├─ controller/                # SSE
│  ├─ scheduler/                 # ConversationRetryWorker: 관리자 재처리 대기 요청 DB 선점·실행 (#47)
│  ├─ service/                   # ConversationTransferService: 이관 시 진행 중 분석 확인·대화 이전, 탈퇴 시 남은 대화 삭제 (#289)
│  ├─ domain/
│  ├─ repository/
│  └─ client/
│     └─ AiClient.kt
├─ report/
│  ├─ controller/
│  ├─ consumer/                  # report.started·completed·failed
│  ├─ scheduler/                 # 주간·일일 생성·종료 유실 복구 (ShedLock)
│  ├─ service/
│  ├─ domain/
│  ├─ repository/
│  ├─ messaging/                 # report.generate 발행
│  └─ client/
│     └─ ReportClient.kt
├─ notification/
│  ├─ controller/                # SSE
│  ├─ consumer/                  # Redis 구독(다른 레플리카 알림 수신, #168)
│  ├─ config/                    # Redis 구독 연결·채널 이름
│  ├─ service/                   # NotificationDispatchService: 커밋 후 발행·결과 기록 (#250)
│  ├─ domain/
│  ├─ repository/
│  └─ messaging/                 # Redis 발행만 (#250)
├─ support/                      # 신고·문의·공지·도움말·정정
│  ├─ controller/
│  ├─ service/
│  ├─ domain/
│  ├─ repository/
│  └─ client/
│     └─ LearningSupportClient.kt  # 대상 확인·원문·판정 정정
├─ payment/
│  ├─ controller/
│  ├─ service/
│  ├─ domain/
│  ├─ repository/
│  ├─ client/
│  │  ├─ TossClient.kt
│  │  └─ PremiumUsageClient.kt   # learning 프리미엄 사용 증빙 조회 (공용 LearningClient, learning-json 서킷·응답 5초, #654)
│  └─ scheduler/                 # 정기 청구
├─ usage/                        # LLM 사용량 집계, 무료 추가 문제 하루 한도(#387·#485 `MissionUsageService`, `mission_daily_usage`), 추억 검색·설명 하루 한도(#566 `MemoryUsageService`, `memory_daily_usage`)
│  ├─ controller/                # AiUsageController: 관리자 AI 사용량 조회 (#422)
│  ├─ consumer/
│  ├─ service/
│  ├─ domain/                    # LlmUsageRecorded·UsageSummary
│  └─ repository/
├─ community/                    # (P20, #388) 커뮤니티 공개 설정·learning 프록시·작성자 표시 변환·신고 연결
│  ├─ controller/
│  ├─ service/
│  ├─ domain/
│  ├─ repository/
│  └─ client/
├─ reward/                       # (P21·P22, #389) 포인트 규칙·원장·잔액, 해금·착용, 꾸미기 아이템
│  ├─ controller/
│  ├─ service/
│  ├─ domain/
│  └─ repository/
├─ room/                         # (P27, #555) 추억의 벽 액자 슬롯 저장·전시 여부
│  ├─ controller/                # RoomController
│  ├─ service/                   # RoomFrameSlotService
│  ├─ domain/
│  ├─ repository/                # RoomFrameSlotMapper
│  └─ client/
│     └─ LearningFrameClient.kt  # learning 액자 보유 확인·제목 조회 (learning-json 서킷)
├─ memorybook/                   # (FN-RPT-18, #966) 추억 그림책 발급·작업 상태·받기, 같이 읽음 알림
│  ├─ controller/                # MemoryBookController
│  ├─ service/                   # MemoryBookService·MemoryBookJobService·MemoryBookReadReminderService
│  ├─ domain/                    # MemoryBook
│  ├─ repository/                # MemoryBookRepository
│  ├─ messaging/                 # MemoryBookGenerateWriter: memorybook.generate Outbox 저장
│  ├─ consumer/                  # MemoryBookEventsConsumer: memorybook.completed(READY·FAILED)
│  ├─ scheduler/                 # MemoryBookReadReminderScheduler
│  └─ client/
│     ├─ MemoryBookLearningClient.kt  # 회차·액자 보유 확인
│     └─ MemoryBookReportClient.kt    # 파일 서명 URL
└─ admin/                        # 운영 현황·재처리·모델 버전 레지스트리·감사 이력·큐/DLQ
   ├─ controller/
   ├─ consumer/                  # 재처리 감사 리스너(BEFORE_COMMIT 내부 이벤트, AMQP 아님), ModelLoadingConsumer(model.loading.reported AMQP 소비, 큐 core.model.loading.reported, #370)
   ├─ service/
   ├─ domain/
   ├─ repository/
   ├─ scheduler/                 # ModelLoadingCleanupScheduler: 오래된 모델 로딩 보고 정리 주기 실행(삭제는 ModelLoadingService)
   └─ client/
      └─ QueueManagementClient.kt  # RabbitMQ 관리 API 큐 현황
```

Spring (learning)
```
backend/learning-service/src/main/kotlin/com/sagomungchi/learning/
├─ _common/
│  ├─ client/                    # ai 전송·오류 분류·서킷 설정(AiTransport): 판정·되묻기와 미션 초안이 공유 (#501)
│  ├─ config/
│  ├─ exception/
│  ├─ security/
│  ├─ messaging/                 # 소비 재시도·이벤트 봉투 (발행 없음). 멱등 소비 기록은 record/repository/ProcessedEventRepository
│  ├─ persistence/               # MyBatis 설정·PostgreSQL 타입 핸들러
│  ├─ storage/                   # AssetUrls: S3 키 → 단기 presigned URL (AWS SDK S3 presigner, 미션 장면·테마 그림·영상, #438)
│  └─ web/                       # 공유 응답 DTO: MissionResponse·MissionListItemResponse·AnswerItem (#251)
├─ mission/                      # 미션·기준표·예시 답·생각 열기 질문 버전, 관리자 작성·검토·공개, 성취기준·미션 초안(#353)
│  ├─ controller/
│  ├─ service/
│  ├─ domain/
│  ├─ repository/
│  ├─ client/
│  │  └─ MissionDraftAiClient.kt # ai 미션 초안 요청 POST /internal/mission-drafts
│  └─ scheduler/
│     └─ MissionDraftScheduler.kt # 미션 초안 주기 생성 (처리는 MissionDraftService)
├─ attempt/                      # 학습 시도·초안·도움 이용·마무리·돌아보기·자기 평가
│  ├─ controller/
│  ├─ service/
│  ├─ domain/
│  └─ repository/
├─ answer/                       # 답변 버전
│  ├─ controller/
│  ├─ client/                    # ToxicityClient: scoring 답변 표현 분류 (#688)
│  ├─ service/
│  ├─ domain/
│  └─ repository/
├─ judgment/
│  ├─ controller/                # 피드백·정정 내부 API
│  ├─ scheduler/                 # StuckJudgmentScheduler: 고착 RUNNING 판정 1분 주기 탐지 (#241)
│  ├─ service/
│  ├─ domain/
│  ├─ repository/
│  ├─ rule/                      # 고르기·수학 동치
│  ├─ client/
│  │  ├─ AiClient.kt
│  │  ├─ AiModels.kt
│  │  └─ PaymentUsageClient.kt   # core 프리미엄 사용 예약·확정 (#48)
│  └─ facade/
│     └─ FeedbackFacade.kt
├─ theme/                        # (P23, #385) 주간 테마·요일별 미션·게시 검사, 되돌아보기 열람·완주·주간 요약
│  ├─ controller/                # + AdminThemeDraftController (#438)
│  ├─ service/                   # + ThemeDraftService (#438)
│  ├─ scheduler/                 # ThemeDraftScheduler: 생성 주기·주간 자동 크론 (#438)
│  ├─ client/                    # ThemeDraftAiClient: ai 서킷 ai-theme-draft (#438)
│  ├─ domain/
│  └─ repository/
├─ community/                    # (P20, #386) 공유물·반응·열람 검사·숨김 상태
│  ├─ controller/
│  ├─ service/
│  ├─ domain/
│  └─ repository/
├─ knowledge/                    # 교육과정 지식 판 적재·활성화, 성취기준·생각 유형 코드 조회 (#466·#469, 벡터 검색 없음)
│  ├─ controller/                # KnowledgeController(내부 조회), AdminKnowledgeController(판 관리)
│  ├─ service/
│  ├─ domain/
│  ├─ dto/
│  └─ repository/
├─ memory/                       # (P27, 구현 #559·#563·#564) 기념 액자·앨범·추억 검색·설명 근거 (class-diagram 4.5)
│  ├─ controller/
│  ├─ service/
│  ├─ scheduler/                 # MemoryEmbeddingScheduler: 검색 문서 임베딩 선점·재시도·리스 복구, ThemeFrameBackfillRunner: 기동 시 액자 소급
│  ├─ client/                    # MemoryEmbeddingClient(ai /internal/embeddings), MemoryExplanationAiClient, MemoryQueryAiClient(ai /internal/memory-queries, #682 구현), StudentProfileClient(core 닉네임)
│  ├─ domain/
│  └─ repository/
├─ wordhelp/                     # (#599) 낱말 물어보기: 본인 시도 확인·미션 글·유출 검사 값을 붙여 ai 호출(저장 없음)
│  ├─ controller/
│  ├─ service/
│  ├─ domain/                    # WordHelpResult
│  └─ client/                    # WordHelpAiClient(ai /internal/word-helps, 25초)
└─ record/                       # 대시보드·에이전트 도구·리포트용 조회 API, student.deleted 소비(#128)
   ├─ controller/                # 기록 조회·존재 확인·결제 사용 증빙
   ├─ consumer/                  # StudentDeletedConsumer
   ├─ scheduler/                 # ProcessedEventCleanupScheduler: processed_event 보존 정리 주기 실행 (#208, #278)
   ├─ service/                   # RecordService, StudentDeletionService, ProcessedEventCleanupService 등
   ├─ domain/
   ├─ repository/
   └─ client/
      └─ CoreClient.kt           # 삭제 완료 보고
```

Python (ai)
```
backend/ai-service/
├─ app/
│  ├─ main.py
│  ├─ bootstrap.py
│  ├─ config.py
│  ├─ errors.py                 # Problem Details 예외 핸들러
│  ├─ security.py               # 내부 토큰·사용자 컨텍스트·학생 범위 검사
│  ├─ dependencies.py           # 라우터 의존성: app.state의 LLM·임베딩 클라이언트 꺼내기(get_llm 등, llm/은 FastAPI를 모름 #1107)
│  ├─ judgment/
│  │  ├─ router.py
│  │  ├─ service.py
│  │  ├─ models.py               # 요청·응답 스키마
│  │  ├─ extractor.py            # LLM 근거 추출
│  │  ├─ verifier.py             # 코드 원문 대조
│  │  ├─ cross_check.py          # M2·M1 교차 확인 요청 본문·불일치 판단 (#69)
│  │  └─ prompts.py
│  ├─ followup/
│  │  ├─ router.py
│  │  ├─ service.py
│  │  ├─ models.py               # 요청·응답 스키마
│  │  ├─ leak_guard.py
│  │  └─ prompts.py
│  ├─ analysis_agent/
│  │  ├─ router.py               # SSE 형식 변환만
│  │  ├─ service.py              # AnalysisService: 범위·기한·프롬프트 선택, 그래프 실행·최종 상태 → 이벤트, 템플릿 제안 역할 확인 (#253)
│  │  ├─ models.py
│  │  ├─ graph.py
│  │  ├─ nodes/                  # understand·retrieve·respond·events
│  │  ├─ state.py                # 그래프 상태 (models·calculators만 참조)
│  │  ├─ context.py              # AgentContext: LLM·기록 도구·기한·프롬프트
│  │  ├─ tools.py
│  │  ├─ calculators.py
│  │  ├─ verification.py         # 답변 숫자·인용 ↔ 조회·계산 결과 대조
│  │  ├─ templates.py            # 규칙 응답
│  │  ├─ template_settings.py    # 리포트 표시 설정 제안 (#209)
│  │  ├─ template_prompts.py     # 설정 제안 프롬프트 본문·버전 (#280 reportTemplate)
│  │  └─ prompts.py
│  ├─ report_narrative/
│  │  ├─ router.py
│  │  ├─ service.py
│  │  ├─ models.py               # 요청·응답 스키마
│  │  └─ prompts.py
│  ├─ mission_draft/             # 미션 초안 1회 생성·검사 (#354)
│  │  ├─ router.py               # POST /internal/mission-drafts
│  │  ├─ service.py
│  │  ├─ models.py
│  │  ├─ checks.py               # REQUIRED·QUESTION_LENGTH·LEAK 검사
│  │  └─ prompts.py              # missionDraft 프롬프트 본문·버전
│  ├─ theme_draft/               # 주간 테마 초안 1회 생성 LangGraph (#437)
│  │  ├─ router.py               # POST /internal/theme-drafts
│  │  ├─ service.py              # ThemeDraftService: 마감·그래프 실행·응답 조립
│  │  ├─ graph.py                # plan_theme → … → generate_motion
│  │  ├─ nodes/                  # plan·pick(#971 요일 고르기)·mission·dialogue·review·images·video·motion 노드
│  │  ├─ models.py               # 요청·응답·테마 틀 스키마
│  │  ├─ checks.py               # 정답 논리·단서 규칙·대화·움직임 검사
│  │  ├─ storage.py              # S3 theme-drafts/ 업로드 (boto3)
│  │  ├─ cuts.py                 # 시작·종료 영상 컷 틀(#779)
│  │  ├─ frames.py               # 컷 구도 틀(#779)
│  │  ├─ families.py             # 줄거리 종류·가족 등록표(#634)
│  │  ├─ regen.py                # 부분 다시 생성(#537)
│  │  ├─ rules.py                # 공통 규칙 목록(#779)
│  │  ├─ assets/                 # mungchi-2d.png 기본 뭉치 그림(테마 옷 뭉치의 원본, 기준안)
│  │  └─ prompts.py              # themeDraft 프롬프트 본문·버전(생성·검토)
│  ├─ report_explanation/        # 리포트 설명: M2 항목 점수 → 학부모용 설명 (#477)
│  │  ├─ router.py               # POST /internal/report-explanations
│  │  ├─ service.py              # 설명 모델 활성 확인·항목별 sLLM 호출
│  │  ├─ staged.py               # 분석·보완을 따로 생성
│  │  ├─ models.py
│  │  ├─ checks.py               # 항목 고르기·규칙 후처리·검사·인용 구절
│  │  └─ prompts.py              # reportExplanation 프롬프트 본문·버전
│  ├─ embedding/                 # 임베딩 API: 지식 본문·질의(KNOWLEDGE)와 추억 검색 문서·질문(MEMORY) (#467·#565)
│  │  ├─ router.py               # POST /internal/embeddings
│  │  └─ service.py
│  ├─ knowledge/                 # 교육과정 지식 계약 C5·C6·C7 모델과 가짜 구현 (#464)
│  │  ├─ contracts.py
│  │  └─ fake.py
│  ├─ memory_explanation/        # 추억 설명: 검색 결과 근거 → 학생용 2~3문장 (P27, #565)
│  │  ├─ router.py               # POST /internal/memory-explanations
│  │  ├─ service.py              # 기본 LLM 1회(또는 가짜)·검사·본문 조립
│  │  ├─ models.py
│  │  ├─ checks.py               # 문장 수·근거 번호·인용 검사, 번호 붙이기
│  │  ├─ fake.py                 # MEMORY_EXPLANATION_PROVIDER=fake 개발용 문장
│  │  └─ prompts.py              # memoryExplanation 프롬프트 본문·버전
│  ├─ memory_query/              # 추억 검색 질의 변환: 질문 → 키워드·기간·검색용 문장 (P27, #679 설계, #681 구현)
│  │  ├─ router.py               # POST /internal/memory-queries
│  │  ├─ service.py              # 기본 LLM 1회(또는 가짜)
│  │  ├─ models.py
│  │  ├─ checks.py               # 키워드·기간·검색용 문장 칸 규칙 검사
│  │  ├─ weeks.py                # "N월 N째 주" 기간 계산(#877, LLM 값을 덮어씀)
│  │  ├─ fake.py                 # MEMORY_QUERY_PROVIDER=fake 공백 분리 키워드
│  │  └─ prompts.py              # memoryQuery 프롬프트 본문·버전
│  ├─ word_help/                 # 낱말 물어보기: 국립국어원 사전 뜻 → 학생용 쉬운 말 (FN-LRN-21, #599)
│  │  ├─ router.py               # POST /internal/word-helps
│  │  ├─ service.py              # 표제어·유출 검사·뜻 고르기·대체 응답(사전 원문)
│  │  ├─ dictionary.py           # 표준국어대사전·온용어 조회, 표제어 단위 캐시
│  │  ├─ web_search.py           # 사전에 없을 때 대체 출처 찾기
│  │  ├─ models.py
│  │  ├─ fake.py                 # WORD_HELP_PROVIDER=fake 개발용 설명
│  │  └─ prompts.py              # wordHelp 프롬프트 본문·버전
│  ├─ prompt_versions/           # 활성 프롬프트 버전 (#68, #254 분리)
│  │  ├─ router.py               # GET /internal/versions
│  │  ├─ service.py              # PromptSync: core snapshot·대기 이벤트 조정
│  │  ├─ registry.py             # ActiveVersions: 이미지 본문·이름별 revision 상태
│  │  └─ models.py               # 활성 버전 계약·PromptChoice
│  ├─ clients/
│  │  ├─ base.py                 # 내부 토큰·컨텍스트 헤더 전달 httpx 클라이언트
│  │  ├─ learning_client.py
│  │  ├─ scoring_client.py       # ScoringClient: M2 점수·M1 점검 호출 (#69)
│  │  └─ core_client.py          # 기동·재연결 시 core 활성 버전 조회 (#68)
│  ├─ llm/                       # LLM 클라이언트 래퍼 (제공자 교체 지점)
│  │  ├─ base.py                 # 공통 인터페이스·재시도·타임아웃·사용량 기록
│  │  ├─ providers.py            # Claude·OpenAI·OpenAI 호환 sLLM, LLM_PROVIDER로 선택
│  │  ├─ media.py                # 그림·영상 생성 클라이언트(IMAGE_PROVIDER·VIDEO_PROVIDER, 가짜 구현), 컷 이어 붙이기 (#437, imageio-ffmpeg)
│  │  ├─ report.py               # 주간 리포트 Gemma SageMaker InvokeEndpoint(어댑터 IC, #747)
│  │  └─ embeddings.py           # 임베딩 제공자 (#467)
│  ├─ messaging/
│  │  ├─ envelope.py
│  │  ├─ connection.py
│  │  ├─ publisher.py            # llm.usage.recorded
│  │  ├─ usage_recorder.py       # LlmClient 사용량 → 백그라운드 발행
│  │  └─ consumer.py             # model.version.activated, Pod별 exclusive 큐 (#68), 검증·ACK 후 PromptSync.offer
│  ├─ health/
│  │  └─ router.py
│  ├─ tracing.py                # OTLP trace·지표 SDK (#1029)
│  ├─ http_telemetry.py         # 서버 span·HTTP 지표 (#1029)
│  └─ quality_metrics.py        # AI 품질 카운터 (#1030)
├─ tests/                        # app과 동일 기능 폴더 구조
├─ pyproject.toml
├─ uv.lock
└─ Dockerfile
```

Python (scoring)
```
backend/scoring-service/
├─ app/
│  ├─ main.py
│  ├─ bootstrap.py
│  ├─ config.py
│  ├─ errors.py
│  ├─ security.py
│  ├─ m2/
│  │  ├─ router.py
│  │  ├─ service.py
│  │  ├─ models.py
│  │  ├─ metadata.py             # 학습 산출물 입력·출력·경계 검증 (로딩·추론 공통)
│  │  ├─ content3_rule.py        # 서술 핵심어 포함 비율 결합 보정 규칙
│  │  ├─ m2_text_guard.py        # 글 정리 순서(칸 이름·지시문 복사·반복 제거, 길이 계산)
│  │  ├─ prompt_guard.py         # 지시문 복사 문장 제거
│  │  ├─ repeat_guard.py         # 반복 문장 제거
│  │  └─ m2_long_input.py        # 입력 한도 초과 글의 앞+끝 토큰화
│  ├─ m1/
│  │  ├─ router.py
│  │  ├─ service.py
│  │  └─ models.py
│  ├─ toxicity/                  # 답변 표현 분류 POST /internal/toxicity/checks (api-spec 4.3.4, #691)
│  │  ├─ router.py
│  │  ├─ service.py              # 활성 tox- 모델로 칸별 글 창 단위 2분류
│  │  ├─ models.py
│  │  └─ metadata.py             # tox- 학습 산출물 검사 (로더·사전 검사 공통)
│  ├─ model_registry.py          # 모델별 revision·승인 범위·로딩 완료 후 교체
│  ├─ model_versions.py          # core snapshot·이벤트의 scoring 대상 계약
│  ├─ model_startup.py           # 기동 시 snapshot 조회·최초 로딩 재시도
│  ├─ model_sync.py              # 구독 세션별 ModelStartup 생성·이벤트 필터·revision 조정 (#632)
│  ├─ model_loader.py            # CPU 모델 로딩
│  ├─ model_loading_reporter.py  # Pod별 로딩 상태 model.loading.reported 발행 (즉시·30초 주기, #370)
│  ├─ preflight.py               # POST /internal/models/preflight 모델 파일 사전 검사 (core 중계, #368)
│  ├─ versions.py                # 로딩 완료한 모델 버전 조회
│  ├─ clients/
│  │  ├─ base.py
│  │  ├─ core_client.py          # 기동 시 활성 버전 조회
│  │  └─ model_artifacts.py      # S3 가중치 임시 경로 다운로드, 사전 검사용 파일 정보 읽기
│  ├─ messaging/
│  │  ├─ envelope.py
│  │  ├─ connection.py
│  │  ├─ publisher.py            # llm.usage.recorded·model.loading.reported
│  │  └─ consumer.py             # model.version.activated, Pod별 exclusive 큐
│  └─ health/
│     └─ router.py
├─ metadata/                     # M2 b판 경계 score_cuts.json 원본(1112b)
├─ tests/
├─ pyproject.toml
├─ uv.lock
└─ Dockerfile
```

Python (report)
```
backend/report-service/
├─ app/
│  ├─ main.py                    # report-api 진입점 (조회 API)
│  ├─ worker.py                  # report-worker 진입점 (report.generate·memorybook.generate·student.deleted 소비, 발행·처리 기록 보존 정리 주기 호출 #208)
│  ├─ bootstrap.py
│  ├─ config.py
│  ├─ errors.py
│  ├─ security.py
│  ├─ database.py                # 공통 DB 연결 (트랜잭션 범위는 서비스 소유)
│  ├─ concurrency.py             # 취소 전 블로킹 작업 완료 후 잠금 해제
│  ├─ tracing.py                 # OTLP trace 내보내기·traceparent 전파 (#187)
│  ├─ generation/
│  │  ├─ consumer.py
│  │  ├─ service.py
│  │  ├─ pipeline.py             # 기록 조회·계산·서술·렌더링 단계 조립 (#56)
│  │  ├─ record_generator.py     # 기록 조회·계산 단계
│  │  ├─ explanation_generator.py # 주간 설명 단계(실패해도 리포트 유지, #479)
│  │  ├─ narrative_generator.py  # ai 서술·대조, 대조 실패 시 템플릿
│  │  ├─ records.py              # P06·P08 정규화 기록
│  │  ├─ metrics.py
│  │  ├─ daily.py                # 일일 리포트 사실 구성 (P24, LLM 미호출)
│  │  ├─ theme_summary.py        # 주간 리포트 테마 요약 (learning #385 사실 검증)
│  │  ├─ verifier.py
│  │  ├─ presentation.py         # 조회·파일 렌더링 공통 조립
│  │  ├─ template_settings.py    # 리포트 표시 설정 검증·적용 (#209)
│  │  ├─ reconciliation.py       # core 상태 복구 대조 (#132)
│  │  ├─ router.py               # 복구 대조 내부 API (#132)
│  │  ├─ locking.py              # 작업별 session 잠금
│  │  ├─ codec.py                # v1 이벤트 변환
│  │  ├─ ports.py
│  │  ├─ unconfigured.py         # 생성기 미설정 시 FAILED
│  │  ├─ models.py
│  │  └─ repository.py
│  ├─ rendering/
│  │  ├─ templates/
│  │  ├─ fonts/                   # GowunDodum 서브셋·OFL
│  │  ├─ renderer.py
│  │  ├─ memory_book.py          # 추억 그림책 화면 값 (#966)
│  │  └─ generator.py            # 파일 렌더링·저장
│  ├─ query/
│  │  ├─ router.py
│  │  ├─ service.py              # 학생 범위 검사·조회
│  │  └─ schemas.py
│  ├─ memory_book/               # (FN-RPT-18, #966) memorybook.generate 소비 → 회차 조립·PDF 저장·memorybook.completed, DB 행 없음
│  │  ├─ consumer.py
│  │  ├─ service.py
│  │  ├─ router.py               # 파일 내려받기 주소 (core 전용)
│  │  └─ models.py
│  ├─ deletion/
│  │  ├─ consumer.py
│  │  ├─ service.py              # 삭제 조합·생성/조회 허용 검사·발행·처리 기록 보존 정리(prune_event_records, #278)
│  │  ├─ repository.py           # 삭제 장벽·processed_event DB 작업 (#252)
│  │  └─ state.py                # DeleteStudent·순수 삭제/생성 허용 규칙
│  ├─ outbox/                    # report.started·completed·failed
│  │  ├─ service.py              # 동일 트랜잭션의 이벤트 저장·subject별 삭제·발행 완료 보존 정리 진입점 (#252, #278, #503)
│  │  ├─ repository.py
│  │  ├─ relay.py                # 학생별 선두 발행·재시도·격리 (#131)
│  │  └─ manage.py               # 격리 이벤트 운영 CLI (#131)
│  ├─ clients/
│  │  ├─ base.py
│  │  ├─ learning_client.py
│  │  ├─ ai_client.py
│  │  ├─ core_client.py          # 학생 별명(#119)·리포트 표시 설정(#209) 조회, 삭제 완료 보고
│  │  ├─ asset_fetcher.py        # 그림책 그림 → data: URI (#966)
│  │  ├─ memory_book_client.py   # learning 회차 조립 응답 (#966)
│  │  └─ storage.py              # S3·로컬 MinIO
│  ├─ messaging/
│  │  ├─ envelope.py
│  │  ├─ contracts.py            # 수신 이벤트 엄격 검증
│  │  ├─ connection.py
│  │  ├─ publisher.py
│  │  └─ consumer.py
│  └─ health/
│     └─ router.py
├─ migrations/                   # Alembic
├─ alembic.ini
├─ scripts/                      # PDF 런타임 설치·그림책 샘플
├─ tests/
├─ pyproject.toml
├─ uv.lock
└─ Dockerfile
```
- report는 같은 이미지로 `report-api`(`main.py`)·`report-worker`(`worker.py`) 2개 Deployment 배포 (4.4)

---

## 3. 프론트엔드 아키텍처
- 구조: `presentation`(페이지·컴포넌트) / `domain`(타입·화면 규칙) / `data`(API 클라이언트·SSE·쿼리 훅), 레이어 안은 기능 폴더
- 역할별 화면: `student`(홈·미션·되묻기·돌아보기), `parent`(대시보드·분석 대화·리포트·구독), `admin`(운영·미션·신고·결제·모델)
- 의존: `presentation → data`, `domain`은 공통 참조, 컴포넌트에서 API 직접 호출 금지
- 상태: 서버 상태 TanStack Query, UI 상태는 React state, 전역 상태 라이브러리 미도입
- API: core-service만 호출, [API 명세서](api-spec.md) 기준
- 스트리밍: 피드백·분석 대화·알림 SSE를 fetch 스트림으로 수신(인증 헤더 필요), 수신 결과로 쿼리 캐시 갱신
- 인증: 학부모·관리자 access token은 메모리, refresh token은 httpOnly 쿠키. 학생 access는 탭 sessionStorage 보관(새로고침·복제 허용), 기본 미사용 30분 갱신 방식이며 명시적 로그아웃을 동일 세션 탭에 전파한다 (#995, API 명세 5.1).
- 결제: 토스페이먼츠 결제위젯 SDK (테스트 키)
  - 주문 상태는 주문별 TanStack Query 한 곳에서 조회한다(#815). 결제 화면과 위젯이 같은 결과를 사용하고, 진입 또는 복귀 후 조회가 성공해 상태가 `PENDING`일 때만 결제수단을 연다. 결제 화면을 벗어나거나 결제 가능 상태가 아니면 위젯을 정리한다.
- 접근성: 움직임 줄이기 설정 시 정적 장면, 상태를 색상 외 글로 표시 (NFR-UX-02)

---

## 4. 인프라 아키텍처

### 4.1 환경 구분
| 구분 | 로컬 개발 | 로컬 K8s 검증 | 운영 (AWS) |
|---|---|---|---|
| 실행 | Docker Compose | kind 단일 노드 | EKS (eksctl) |
| 상태 저장소 | 컨테이너 | `platform-data` Helm chart (StatefulSet) | RDS PostgreSQL, S3 / RabbitMQ·Redis는 StatefulSet + EBS gp3 |
| PostgreSQL 이미지 | `pgvector/pgvector:0.8.7-pg17-trixie` | 같은 이미지 | RDS PostgreSQL 17.11 (`vector`는 `rds-bootstrap.sql`이 learning_db에 만듦, 2026-11-17 확인) |
| 이미지 | 로컬 빌드 | 로컬 빌드(`sagomungchi/*:local`, `kind load`) | ECR |
| 배포 | `docker compose up` | Argo CD (local env) | Argo CD (prod env, main 자동 동기화). 이미지는 cd-release의 digest PR 승인·병합으로 바꿈(#858, B 첫 배포 11/28부터, A 11/25 선행 확인). 비상용 수동 Helm은 12/7까지 유지 |
| Ingress | - | ingress-nginx | AWS LB Controller (ALB) |
| CNI (NetworkPolicy) | - | Calico (기본 CNI 정책 지원 버전별 상이) | VPC CNI `enableNetworkPolicy: "true"` |
| 외부 연동 | stub (LLM·토스·Google OAuth, E2E 오버레이) | stub 또는 테스트 키 | OpenAI(글·그림·임베딩)·Google Cloud Veo·국립국어원 사전 API(ai), 토스페이먼츠 테스트 키·Google OAuth(core) |

- stub(`infrastructure/stubs`)은 실서버 E2E 오버레이 `compose.e2e.yaml`에서만 연결한다(google·llm·toss-stub, 합성 값 `infrastructure/stubs/e2e.env`). scoring-stub은 S3 모델 아티팩트 없이 M2 점수(`/internal/m2/scores`)를 돌려주는 대역이고, E2E의 리포트 설명 sLLM도 llm-stub이 맡는다(#625). 기본 Docker Compose의 ai-service는 그대로 `.env`의 `LLM_PROVIDER`·API 키로 실제 LLM을 호출하고, 키가 없으면 판정·되묻기가 `AI_UNAVAILABLE`로 실패한다(6장 LLM 제공자). kind에는 이 E2E용 `<target>-stub` Service가 없다. 예외로 local `llm-stub` release가 llm-stub 이미지(`sagomungchi/llm-stub:local`)를 리포트 Gemma SageMaker 엔드포인트 대역으로 쓴다(ai `REPORT_LLM_ENDPOINT_URL`, #747·#835, 4.4). [이슈 #246 보고서](../report/testing-ci.md#2-실서버-브라우저-e2e와-외부-스텁-246)

- PostgreSQL은 pgvector 포함 이미지(PG 17.11 Debian)를 쓴다. 생성에 벡터 검색을 쓰지 않기로 해(에픽 #463) learning V17이 임베딩 칸을 지웠지만, V14가 `vector` 타입을 만들었다가 지우므로 빈 DB에 처음부터 마이그레이션하려면 확장이 계속 필요하다. P27(2026-11-12, #563 구현) 추억 검색은 learning_db `memory_search_doc`에서 `vector(1536)`을 실제로 쓴다([ERD 4.6](erd.md)). `vector`는 trusted 확장이 아니어서 서비스 migrate 계정의 Flyway가 만들 수 없고, 관리자 계정 bootstrap(`rds-bootstrap.sql`)이 learning_db에 만든다. 기존 볼륨 1회 적용은 [DB 개발 가이드 8.7](../report/db-dev-guide.md#87-learning_db-vector-확장-466). alpine(musl)에서 초기화한 기존 데이터 디렉터리는 glibc와 text 정렬이 달라 이미지 교체 뒤 DB마다 `REINDEX DATABASE`를 한 번 실행하거나 볼륨을 새로 만든다

- 로컬 kind 클러스터(`sagomungchi-local`)·Calico·ingress-nginx·MinIO의 버전·CIDR·버킷·자원 예산·초기화는 [로컬 플랫폼](../report/infra.md) 1~6장, 설치 절차는 [kind](../../infrastructure/kind/README.md)·[platform-data](../../infrastructure/gitops/charts/platform-data/README.md). API·HTTP·HTTPS는 loopback에서만 노출

### 4.2 운영 클러스터: EKS
- 선정 근거 (자체 구축 K8s(kubeadm·k3s) 대비)
  - 설계 구성 요소(ALB LB Controller, EKS Pod Identity, EBS CSI, Karpenter, ECR, Secrets Manager) AWS 기본 연동
  - control plane HA·etcd 백업·업그레이드를 AWS가 관리 → 12/7 일정 내 운영 부담 제거
  - 자체 구축도 control plane EC2 필요 → 비용 차이 작음 (EKS 수수료 $0.10/시간)
- 목표 구성: eksctl, 관리형 노드그룹 2개(4.3), EKS add-on(VPC CNI·CoreDNS·kube-proxy·EBS CSI·Pod Identity Agent), LB Controller·Karpenter의 Argo CD prod 관리.
- AWS 데모: EKS 1.35, 노드그룹 2개(4.3, 전부 On-Demand), Pod Identity, EBS CSI·LB Controller·ESO, RDS·S3·CloudFront·ALB를 구성했다. 앱 6개는 처음에 수동 Helm으로 배포했고, 2026-11-24 A 재가동부터 prod Argo CD(root app, 플랫폼 Application·앱 ApplicationSet, main 자동 동기화)로 배포한다(#859, 위 배포 행·아래 운영 배포). 2026-12-01부터 운영 계정은 B(453569741021)이고 시연 주소는 `https://www.sagomungchi.co.kr`이다(#1144). 2026-11-05 metrics-server add-on, core·learning·ai HPA(1~3, CPU 70%), Karpenter 1.15.1(NodePool `application-burst`)을 구성했다(#211·#372, 4.4). 이후 같은 노드에 최소 Collector·Prometheus·Grafana와 관측 PVC를 배포하고 RabbitMQ 수집을 확인했다. Grafana→Discord 경보를 연결했으며 전체 운영 관측 완료를 뜻하지 않는다. [현재 설정과 설계 차이](../report/infra.md#4-aws-데모-구성-185), [EKS 인벤토리](../../infrastructure/eks/README.md)를 따른다. 생성 정의는 `infrastructure/eks/cluster.json`(eksctl)과 `infrastructure/aws/demo_stack.py`(AWS CLI)이며 기존 자원은 대조만 한다.
- 비용 절감
  - 데모 외 기간: 워크로드 정상 종료 후 노드그룹 0대 + RDS 정지(`demo_stack.py pause`/`resume`). 클러스터 삭제 후 재생성은 채택하지 않음
  - Spot은 무상태 앱 노드에만, 서비스별 replica 2개 이상·PDB를 갖춘 뒤 Karpenter 앱 NodePool에서 On-Demand와 혼합 적용(2026-11-05 #211은 On-Demand만, 앱이 replica 1·PDB 없음). `platform-observability`는 On-Demand 고정(2026-11-04 결정: 상태 저장 서비스가 replica 1개이고 EBS가 AZ에 묶여 Spot 회수 시 다른 AZ로 옮길 수 없음)
  - NAT GW 단일 AZ 1개(2a). 2026-11-04 #212 점검에서 연결·포트·드롭·대역폭 병목이 없어 데모 기간은 유지한다. AZ별 NAT(월 약 +$47)는 가용성 개선안으로 결정 대기([점검 근거](../report/infra.md#5-s3-gateway-엔드포인트와-nat-점검-212))

### 4.3 운영 네트워크·배치
- VPC: Public Subnet(ALB, NAT GW) / Private Subnet(EKS 노드, RDS)
- 진입: CloudFront → S3(웹 정적 파일·미션 장면) / CloudFront → ALB(AWS Load Balancer Controller Ingress) → core-service
- CloudFront: 웹과 API를 한 배포·한 도메인에서 경로로 분기 (refresh 쿠키 `SameSite=Strict` 전제)
  - `/api/*` 동작: 캐시 비활성, `Authorization`·`Idempotency-Key`·`If-Match`·`X-Reauth-Token`·`Origin`·`X-Requested-With`(쿠키 API 검사, API 5.1) 헤더와 쿠키 전달, 압축 비활성(SSE 버퍼링 방지)
  - 타임아웃: CloudFront origin 응답 60초, ALB idle 120초 (SSE heartbeat 15초, 1.3)
  - 클라이언트 IP(기기 등록 IP별 한도, API 3.11): CloudFront가 X-Forwarded-For 끝에 viewer IP를 붙이고, ALB는 `routing.http.xff_header_processing.mode=preserve`(Ingress annotation `alb.ingress.kubernetes.io/load-balancer-attributes`)로 CloudFront 엣지 IP를 덧붙이지 않음. ALB 보안그룹 inbound는 `com.amazonaws.global.cloudfront.origin-facing` prefix list만 허용해 XFF 위조 경로 차단. core는 `server.forward-headers-strategy: native`로 사설 대역 직전 연결만 신뢰(Tomcat 기본 internal-proxies). 운영 적용은 #185
- 외부 호출(OpenAI 글·그림·임베딩, Google Cloud Veo, 국립국어원 사전 API, 토스페이먼츠, Google OAuth): Pod → NAT GW → Internet GW. ai의 SageMaker runtime 호출(`InvokeEndpoint`, #746)도 공인 엔드포인트로 NAT를 거친다. Secrets Manager·STS·ECR API·공개 레지스트리 이미지도 NAT 경유(Interface endpoint 없음)
- S3: private 라우팅 테이블 2개에 S3 Gateway 엔드포인트(prefix list 경로)를 연결해 Pod의 S3 읽기·쓰기와 ECR layer 다운로드는 NAT를 거치지 않는다. 엔드포인트 정책은 기본 전체 허용, 버킷 접근은 Pod Identity 역할 정책으로 제한(#212)
- Namespace: `app`(core·learning·ai·scoring·report), `platform`(RabbitMQ·Redis), `observability`, `argocd`
- 노드그룹: `application`, `platform-observability` 분리 (참고 레포 2그룹 구성 계승)
  - `application`: t3.medium 2대(최대 3), 앱·ESO·LB Controller·CoreDNS·Karpenter 컨트롤러·metrics-server 등. 관리형 노드그룹은 자동 확장하지 않는다
  - Karpenter NodePool `application-burst`: 평소 0대. 기존 노드에 자리가 없는 Pending Pod가 생길 때만 t3.medium·t3.large On-Demand(2a·2b)를 만들고 비면 정리한다(4.4). taint가 없어 platform Pod는 배치되지 않는다
  - NodePool `explanation-cpu`(#476, 설명 sLLM 전용)는 SageMaker 전환(#742)으로 쓰지 않아 #835에서 값 파일을 지웠다. 적용한 적 없음
  - `platform-observability`: t3.medium 2대(2a·2b 1대씩, EBS PVC가 AZ별로 있음), label·taint `workload=platform:NoSchedule`. `platform-data`·`observability` chart의 `scheduling` 값으로 RabbitMQ·Redis·Prometheus·Grafana·Collector만 배치
- Pod AWS 권한: EKS Pod Identity(서비스별 IAM 역할, trust는 클러스터·namespace·ServiceAccount 조건). IRSA(OIDC provider·SA annotation)는 쓰지 않음
- NetworkPolicy: 기본 거부 + 아래 허용만 (호출 관계는 [API 명세서](api-spec.md) 4장). 공통 앱 chart·local Ingress·app/platform/observability NetworkPolicy 정의는 #171, 검증 범위는 [로컬 플랫폼](../report/infra.md#24-검증에서-얻은-교훈) 10장

아래 표는 prod 배포 값(`infrastructure/gitops/environments/prod/*.json`, app-service chart `networkPolicy`)과 같다(#658). local 값도 Prometheus·Collector 허용 범위는 같다.

| 대상 | ingress 허용 | egress 허용 |
|---|---|---|
| core | ALB(public 서브넷 ipBlock, `core-alb-network.json`), learning, ai, scoring, report-worker, 재학습 작업(`tox-retrain`, #725), 배포 점검 Pod(`deployment-check: core-learning-health`) | learning, ai, scoring(모델 사전 검사 #368), report-api, RabbitMQ(5672·15672), Redis, RDS, 공인 IPv4 443(NAT: 토스·Google OAuth), Collector |
| learning | core, ai, report-api, report-worker, 재학습 작업(`tox-retrain`, #725), 배포 점검 Pod(`core-learning-health`) | core, ai, scoring(답변 표현 분류 #688), RabbitMQ(5672), RDS, Pod Identity agent(테마 자산 URL 서명, #652), Collector |
| ai | core, learning, report-worker | core, learning, scoring, RabbitMQ(5672), 공인 IPv4 443(NAT: LLM API·이미지 생성 API·Google Cloud 영상 API, S3 테마 초안 이미지·영상 쓰기 #437, SageMaker runtime `InvokeEndpoint` #742), Pod Identity agent(#652·#746) |
| scoring | ai, core(모델 사전 검사 #368), learning(답변 표현 분류 #688), 배포 점검 Pod(`deployment-check: scoring-check`) | core, RabbitMQ(5672), S3(443, 리전 S3 IP 대역)·Pod Identity agent |
| report-api | core | learning(근거 조회), RDS, S3·Pod Identity agent |
| report-worker | 없음 | core, learning, ai, RabbitMQ(5672), RDS, S3·Pod Identity agent, Collector |
| 표현 분류 재학습 작업 `tox-retrain`(#725) | 없음 | core, learning, S3(443, 리전 S3 IP 대역)·Pod Identity agent / local: MinIO |
| RabbitMQ | `app` namespace 전체(5672), core·`rabbitmq-init`(관리 API 15672), Prometheus(15692) | - |
| Redis | core(6379, `redis-allow-core`) | - |

  - #688 learning→scoring(8001) 허용은 prod·local 값에 반영했다(scoring ingress #691, learning egress #692)
  - #725 재학습 작업 `tox-retrain` 행과 core·learning ingress 추가도 설계 값이다. 값 반영은 #730이며 그 전까지 같은 예외다 → 2026-11-26 #730으로 prod·local 값 반영([infra 9.35](../report/infra.md#935-운영a-표현-분류-재학습-cronjob-730-2026-11-26))
  - SageMaker 전환(#742)으로 ai egress의 설명 sLLM 서버 허용과 `sllm-server` 행을 뺐고, prod·local 값에서도 지웠다(#835). local(kind) ai만 SageMaker 대역 `llm-stub`(8080) egress가 있다(4.4). SageMaker 엔드포인트는 클러스터 밖이라 NetworkPolicy 대상이 아니고, 전용 보안 그룹(ingress 없음, egress 443만)으로 막는다. 모델은 S3 Gateway 엔드포인트로 받는다. ai→SageMaker는 기존 공인 443 허용으로 나간다. SageMaker runtime 인터페이스 VPC 엔드포인트를 쓰면 사설 IP라 ai 정책의 공인 대역(사설 대역 제외)에 막히므로 정책도 함께 고쳐야 한다([infra 9.13.9](../report/infra.md#9139-sagemaker-검증과-엔드포인트-구성-746-2026-11-18))
  - 전 Pod 공통 egress는 kube-dns(53)뿐이다. OTel Collector(4317·4318) egress는 `egressToCollector`를 켠 core·learning·ai·report-worker만 있다. 이 넷만 OTLP를 보낸다(core·learning Java agent 지표·trace, ai·report-worker SDK trace·지표, 4.6·#1029). scoring·report-api는 prod에서 OTLP를 보내지 않아(자체 span 없음) Collector egress가 없다. Langfuse egress(`egressToLangfuse`)는 어느 앱에도 켜지 않았다(ai `LANGFUSE_ENABLED=false`, #379 안 함)
  - Prometheus는 앱 지표를 Collector에서 받으므로 앱 Pod ingress에는 Prometheus를 허용하지 않는다. SageMaker 지표는 CloudWatch에서 본다(4.7). platform에서는 RabbitMQ 15692만 허용한다(`observability-platform-network.json`)
  - 공인 IPv4 443은 사설·CGNAT·link-local·loopback 대역을 뺀 `0.0.0.0/0` ipBlock이다. EKS VPC CNI NetworkPolicy(`enableNetworkPolicy`)는 FQDN으로 좁힐 수 없어 core·ai는 목적지 도메인이 아닌 포트로만 제한된다
  - AWS 권한을 쓰는 Pod(scoring·report, 테마 자산 ai·learning #652, SageMaker 호출 ai #746)는 Pod Identity agent(`169.254.170.23:80`) egress를 둔다. 자기 정책으로 egress가 격리돼 있어 이것이 없으면 자격 증명을 못 받는다
  - 기본 거부는 namespace 단위 정책이다. app은 core release가 만드는 `app-default-deny` 하나(release 둘에 켜면 Helm 소유권 충돌, #657). 앱·migration Job은 chart 정책으로 이미 격리돼 영향이 없고, 자기 정책이 없는 일회성 Pod만 막힌다. 일회성 DB Pod·배포 확인 Pod는 전용 정책을 둔다(prod `app-oneoff-db-network.json`·`app-check-pods-network.json`, [infra 보고서 9.8](../report/infra.md#98-prod-테마-자산-버킷과-네임스페이스-기본-거부-준비-652657-2026-11-16))
  - report-api·report-worker는 라벨이 달라 허용 대상에 각각 명시
  - core 내부 API 호출(위 core ingress 허용의 근거, 경로는 [API 명세서](api-spec.md) 4장)

    | 호출 서비스 | 클라이언트 | core 경로 |
    |---|---|---|
    | learning | `record/client/CoreClient.kt` | 삭제 완료 보고 `POST /internal/deletion-requests/{id}/completions` (P09) |
    | learning | `judgment/client/PaymentUsageClient.kt` | 피드백 프리미엄 사용 예약·확정 `POST /internal/payment-usage/reservations`·`/completions` (#48) |
    | learning | `memory/client/StudentProfileClient.kt` | 추억 검색·설명에서 학생 별명을 가리기 위한 별명 조회 `GET /internal/students/{id}/profile` (SYSTEM·대상 학생 scope, P27 #563·#564) |
    | report-worker | `app/clients/core_client.py` | 학생 별명 `GET /internal/students/{id}/profile`(#119)·리포트 표시 설정 `GET /internal/students/{id}/report-template`(#209) 조회, 삭제 완료 보고 |
    | ai·scoring | `app/clients/core_client.py` | 기동·재연결 시 활성 버전 snapshot `GET /internal/model-versions/active` (ai #68, scoring #85) |
    | 재학습 작업(ops) | `ml/tox` 재학습 진입점(#729) | 활성 `tox-` 버전 조회 `GET /internal/model-versions/active`, 자동 등록 `POST /internal/model-versions` (#725, api-spec 5.2) |

  - P27(#563·#564 구현) learning→ai 추가 호출: `memory/client/MemoryEmbeddingClient`(`POST /internal/embeddings`, 기존 경로)·`MemoryExplanationAiClient`(`POST /internal/memory-explanations`)·`MemoryQueryAiClient`(`POST /internal/memory-queries`, #679 설계·#682 구현). learning→ai egress는 이미 허용돼 네트워크 정책 변경 없음
  - #688 learning→scoring 호출: `answer/client/ToxicityClient`(`POST /internal/toxicity/checks`, api-spec 4.3.4). 새 호출이라 위 표의 learning egress·scoring ingress에 추가한다(구현 #692·#691)
  - migration-job: RDS egress / local: LLM API·토스 stub Service는 compose E2E 전용이며 kind에는 없음(4.1, 예외인 SageMaker 대역 `llm-stub`은 4.4)

### 4.4 확장
- #171로 HPA·KEDA·PDB 템플릿과 local report-worker KEDA 0–1 설정. local 상시 값의 HPA·PDB는 자원 한도로 비활성화한다. 아래는 제품 설계 기준이고, 2026-11-05 AWS 데모 적용 값은 이 절 끝의 "AWS 데모 적용"을 따른다
- HPA(CPU): core, learning, ai, scoring, report-api — 최소 2(scoring은 메모리 고려해 최소 1, report-api 최소 1), PDB `minAvailable: 1`
- **KEDA(RabbitMQ 큐 길이)**: report-worker — 0~N 확장, EDA와 K8s 연계 지점
  - report 조회 API는 core가 동기 호출하므로 0으로 줄지 않는 `report-api`로 분리 (같은 이미지, 진입점만 다름). core `ReportClient` 대상 Service = report-api
  - `maxReplicaCount` × consumer prefetch = learning·ai·LLM API 동시 호출 상한 → LLM rate limit 이내로 설정 (값은 실측 후 결정)
- ai HPA: LLM 대기 위주라 CPU가 낮게 유지됨 → 실측 후 동시 요청 수 기준 지표 검토
- 노드 확장(Karpenter, #211): Pending Pod 발생 시 Karpenter가 EC2 노드를 직접 추가하고, 비거나 덜 쓰이는 노드를 정리(consolidation). Karpenter는 트래픽을 보지 않으므로 앞단 HPA/KEDA가 Pod를 늘려야 노드가 는다(#372)
- AWS 데모 적용(2026-11-05, #211·#372)
  - metrics-server(EKS add-on, replica 1). HPA는 core·learning·ai만 `minReplicas 1`·`maxReplicas 3`·CPU 70%. scoring(모델 로딩·메모리 1Gi)·report-api는 replica 1 고정, report-worker KEDA는 KEDA 미설치로 후속. 앱 PDB 없음
  - 축소 시 끊김 방지(D안): replica 1에서는 노드 정리가 Pod를 먼저 지운 뒤 새로 만들어 공백이 생긴다. core·learning·ai에 `eks.amazonaws.com/nodegroup=application` preferred nodeAffinity를 두어 기본 Pod를 관리형 노드에 놓고, HPA 축소 때 ReplicaSet이 최근 Pod부터 지우는 기본 순서로 Karpenter 노드가 먼저 비게 한다. 부하 중 재배포·관리형 노드 장애로 순서가 바뀌면 축소 때 한 번 끊길 수 있다(A안: 최소 2 + PDB는 상시 노드 1대 비용으로 보류)
  - NodePool `application-burst`: t3.medium·t3.large On-Demand, 2a·2b, 상한 CPU 4·메모리 16Gi(최대 약 2대), `WhenEmptyOrUnderutilized`·`consolidateAfter 5m`·한 번에 1노드, `expireAfter 720h`. EC2NodeClass `application`은 기존 노드 역할·AMI(`al2023@v20261031`)·private subnet·cluster SG를 ID로 지정
  - 부하 시 노드 확장·축소 실측은 이번에 하지 않았다([근거와 한계](../report/infra.md#6-karpenter와-앱-hpa-211372))
- 일일 리포트 부하(P24, #390)
  - 월요일 00:00에 주간·일일 리포트 작업이 함께 생긴다(자녀당 2건). 일일은 LLM을 부르지 않아 비용 경보(P13 80%)에는 영향이 없고, report-worker(KEDA) 적체·DLQ 경보는 기존 기준으로 함께 본다([운영 경보](#47-운영-경보-구성-경계-187))
  - 자녀 수만큼 매일 작업이 생겨 report_db·S3 파일이 주간 대비 약 7배로 늘어난다. 보관 기간은 기존(P09 이용 중 보관)과 같음
- 리포트 Gemma SageMaker 엔드포인트(FN-RPT-09·NFR-PRF-03, #742·#746)
  - 같은 계정·VPC의 SageMaker 실시간 엔드포인트 하나에 인퍼런스 컴포넌트(IC) 두 개를 둔다. 기반 IC `…-ic`(GPU 1, 메모리 예약 4096MB, 사본 0~1)가 S3 `base-awq/`(AWQ INT4 기반 모델)를 `ModelDataSource`로 받아 `/opt/ml/model`에 올리고, 어댑터 IC `…-explain`이 `BaseInferenceComponentName`으로 기반 IC 위에 S3 `adapter/`(LoRA r16)를 붙인다. **ai는 어댑터 IC를 부른다**(#746 D2, 2026-11-18 LoRA 사용 결정). 요청 본문의 `model` 값으로는 LoRA가 붙지 않아 `InvokeEndpoint`의 `InferenceComponentName`으로 고른다
  - 컨테이너는 AWS vLLM SageMaker DLC(vLLM 0.33.0) 위에 시작 때 모델 해시 검사를 더한 저장소 이미지(`infrastructure/aws/sagemaker/model-check/Dockerfile`, #777)다. 2026-11-24 A에 적용했고(시작 때 해시 검사 통과), 11-23~24 판단으로 B에도 같은 검사 이미지를 적용했다(12/2 B에서 이미지 digest 일치·경로 잠금 확인, #927)([infra 9.17.6](../report/infra.md#9176-머지-뒤-영향과-1125-a-확인-절차-2026-11-20-정리), B 절차 9.17.7). 당시 판단 근거는 [infra 9.17.8](../report/infra.md#9178-127-데모-전-적용-판단-근거-결정은-팀). LMI(DJL)는 쓰지 않는다. 인스턴스는 `ml.g6e.xlarge`(L40S 48GB, 호스트 32GiB)다. `ml.g6.xlarge`는 호스트 메모리가 부족해 IC 배치가 실패했다. 엔드포인트 설정은 `ManagedInstanceScaling` 0~1, 라우팅 `LEAST_OUTSTANDING_REQUESTS`, private 서브넷 2개와 전용 보안 그룹(4.3)이다
  - 평소 0대. Application Auto Scaling 예약 작업(`Asia/Seoul`)이 기반 IC 사본을 일 23:30에 최소·최대 1로, 월 02:00에 0으로 바꾼다. 사본이 0이 되면 관리형 인스턴스 축소로 인스턴스도 0대가 된다. 0대에서 호출 가능까지 약 20.5분(인스턴스 준비·이미지 10.6GB·모델 17GB 받기·vLLM 기동)이 걸려 월 00:00 배치보다 30분 먼저 켠다. 어댑터 IC는 기반이 다시 뜨면 SageMaker가 다시 붙인다
  - 0대(창 밖)일 때 들어온 요청은 즉시 `ValidationError`로 실패한다. 이때 다른 모델로 대체하지 않고 설명 없이 발행한다(#733). 경보·단계 확장으로 깨우는 정책은 두지 않았다
  - 응답 제한·생성 길이: 실시간 호출 60초 제한 안에서 `max_tokens`는 상세 1536·서술 1024다. 정상 상세 1건 약 5.7초(LoRA p50), 최악(동시 8건, 1536토큰)은 23.4초였다(1.3)
  - 권한(IAM): SageMaker 실행 역할(S3 `models/explanation/*` 읽기, DLC 이미지 받기, 로그·지표, VPC ENI)과 ai Pod Identity 역할의 `sagemaker:InvokeEndpoint`다. IC를 지정한 호출은 `inference-component/<이름>` ARN으로 권한을 검사하므로 엔드포인트 ARN과 IC ARN을 모두 허용한다. ai 클라이언트는 boto3 리전을 설정으로 명시한다(#747)
  - 모델 무결성: 배포 전 `sagemaker_explanation.py verify`(그리고 `apply` 직전)가 S3 `manifest.json`(`base-awq/` + `adapter/`)과 객체 목록·크기·FULL_OBJECT SHA-256을 대조하고, 다르면 모델을 만들지 않는다(#746 D1). 승인 경로 잠금(`lock`, 버킷 정책 Deny)과 컨테이너 시작·LoRA 적재 때 해시 검사는 #777로 구현했다([infra 9.17](../report/infra.md#917-리포트-gemma-sagemaker-경로-잠금과-적재-때-해시-검사-777-2026-11-18))
  - 구성 정의는 `infrastructure/aws/sagemaker/explanation-endpoint.json`과 `sagemaker_explanation.py`(aws CLI)다. Argo CD·Helm 대상이 아니다. 이미지는 `model-check/Dockerfile`로 계정마다 수동 빌드·게시하고 `explanation-endpoint.json`의 `imageRepository`·`imageDigest`로 고정하며, `cd-release` 대상이 아니다. 절차는 [AWS README](../../infrastructure/aws/README.md#리포트-gemma-sagemaker-엔드포인트-746-2026-11-18), 근거는 [infra 9.13.9](../report/infra.md#9139-sagemaker-검증과-엔드포인트-구성-746-2026-11-18)
  - 남은 것: 30명 배치 실측 뒤 창 끝 시각(지금 월 02:00) 조정, GPU 재고 부족 때 동작(이번 시험에서는 재고 부족이 나지 않음), 창 시작 뒤 IC가 InService가 아닐 때 경보(4.7)
  - 이전 설계(#742 전 클러스터 안 CPU `sllm-server`, #476·#509, AWS 데모 미배포)의 남은 release·NodePool·egress 값은 #835에서 지웠다. chart의 `keda.cron`·`modelDownload`·`nodeSelector`·`tolerations`, platform-data `placeholderObjects` 기능은 남겼고 쓰는 release는 없다
  - local(kind) 대역: `llm-stub` release(1대, KEDA·모델 받기 없음)가 SageMaker `InvokeEndpoint` 경로(`/endpoints/<이름>/invocations`)를 고정 응답으로 받는다. ai는 `REPORT_LLM_ENDPOINT_URL`을 이 Service로 돌리고 egress는 `llm-stub:8080`만 연다. 운영 값에는 없다
- 표현 분류 재학습 작업(#688 재학습 자동화, 설계 #725, 이미지 #729, 배포 #730)
  - app namespace CronJob `tox-retrain`, 주 1회(일요일 03:00 `Asia/Seoul`, prod는 `suspend: true`로 예약을 끄고 수동 실행, #730), `concurrencyPolicy: Forbid`, `backoffLimit` 0(실패하면 다음 주기), `activeDeadlineSeconds` 2400(40분). 수동 실행은 `kubectl create job --from=cronjob/tox-retrain`
  - 순서: learning 새 라벨 수(`label-count`) → 기준안 200건 미만이면 성공 종료 → 내보내기 + S3 비공개 경로의 공개 학습 데이터 일부 → core 활성 snapshot의 `tox-` 모델을 S3에서 받아 이어 학습(CPU) → 같은 평가 세트로 후보·활성 비교·추천 태그 → `scripts/prepare_model_upload.py` 방식으로 S3 `models/` 업로드 → core 내부 등록(api-spec 5.2 재학습 자동 등록) → S3 `models/tox-retrain/last.json`에 이번 라벨 범위 기록(다음 실행의 기준, 시퀀스 9.1). 활성화는 사람(FN-ADM-18)
  - 학습 데이터·체크포인트는 emptyDir에만 두고 Pod와 함께 지운다. 학생 글은 클러스터 밖으로 보내지 않는다. ops 내부 토큰은 ESO로 주입
  - 자원: 요청 CPU 1·메모리 2560Mi, 상한 CPU 2·3Gi(#729 실측). prod는 `nodeSelector` `workload=application-burst`로 Karpenter burst 노드에 두고, Job이 끝나 비면 5분 뒤 정리된다(#730)
- 종료 처리: core는 preStop 지연 + terminationGracePeriod로 SSE 정리 시간 확보 (롤링 배포·축소 시 단절은 클라이언트 재연결로 처리)
  - 피드백 executor 종료 대기는 최대 85초, heartbeat timer 종료 대기는 최대 5초다. 배포 시 `terminationGracePeriodSeconds`는 preStop 지연 + Spring/Tomcat 종료 단계의 예산 + 이 최대 90초 + 안전 여유보다 길게 설정하고 실제 롤링 종료로 검증한다. local chart 시작값은 preStop 15초·grace 180초([로컬 플랫폼](../report/infra.md) 8장). SIGKILL·프로세스 강제 종료 후에도 진행 중 호출이 보존된다는 의미는 아니다.
- probe: readiness는 자기 연결과 백그라운드 초기화 상태만 확인, 요청마다 하위 서비스 호출 금지. ai는 RabbitMQ 구독·core 활성 버전 snapshot 조정·사용 가능한 프롬프트 본문을 완료해야 Ready이며 core 조회 실패·재연결 조정·미보유 활성 본문은 NotReady다(#68).
- 공통 보안: 리소스 limit, non-root, readOnlyRootFilesystem

### 4.5 CI/CD
- GitHub Actions CI: 경로 필터로 변경 서비스만 테스트·빌드. 운영 이미지 ECR 게시(OIDC로 AWS 인증)는 아래 `cd-release.yml`이 한다
- `infrastructure/gitops/environments/<env>/` 이미지 값 갱신 커밋 → Argo CD 자동 동기화. prod 이미지 값은 `environments/prod/images/<release>.json`(#857)에만 두고, 그 파일만 바꾸는 digest PR이 main에 병합되면 동기화된다
- #171로 local 앱·KEDA·NetworkPolicy·관측 Application 등록 정의. 이미지 게시·승인 흐름은 #186·#858 범위다
- 운영 배포(에픽 #859·#858): `cd-release.yml`(main에서 수동 실행)이 계획 검증 → main SHA 앱·migration 이미지(계획 `jobs`에 있으면 재학습 `tox-retrain` 작업 이미지도) ECR 게시(GitHub OIDC, ECR 저장소는 `demo-stack.json` `ecrRepositories` 9개: 앱 5·migration 2·`tox-retrain`·`sagemaker-explanation`, 마지막은 수동 게시 4.4) → main 대상 digest PR 생성(`images/**`만 수정, `GITHUB_TOKEN`, 만든 뒤 PR 브랜치에 `ci-gitops` `workflow_dispatch`) 순으로 진행한다. **PR 승인·병합이 배포 승인**이다(main 보호 규칙 필수 리뷰 1명, CODEOWNERS 김동섭·김태윤). 병합되면 Argo CD가 main을 자동 동기화하고 migration은 PreSync Job으로 앱보다 먼저 돈다. 배포 후 경로 확인(로그인·학습 제출·리포트 조회)은 작업자 PC에서 실행해 PR 댓글로 남긴다. 이력은 digest PR과 Argo CD sync 이력, 되돌리기는 digest PR revert(같은 승인 규칙, Argo CD UI rollback 미사용, DB는 되돌리지 않음). 브랜치 규칙 예외는 [docs/README](../README.md#병합-흐름)
- 비상용(12/7 시연까지): 같은 workflow의 `delivery: helm-emergency`가 예전 #186 흐름(GitHub Environment `prod` 승인 → 작업자 PC self-hosted runner에서 migration Job·Helm 적용 `redeploy-app.ps1 -ImageDigest` → 경로 확인 → 이력 artifact)을 그대로 실행한다. 쓸 때는 해당 Application 자동 동기화를 끄고, 적용 뒤 images 값을 PR로 맞춘 다음 다시 켠다. 자동 롤백은 없다. [설정·절차](../../infrastructure/cd/README.md), [결정 근거](../report/infra.md#7-cd-배포-승인이력롤백-186)·[9.18.4](../report/infra.md#9184-cd-release-digest-pr-전환-858-2026-11-20)
- 웹 배포(#1129·#1151): `cd-web.yml`이 main SHA로 `frontend/web`을 빌드 → prod 승인 → S3 업로드(assets 먼저, `index.html` 마지막) → CloudFront 무효화. digest PR 병합(`images/**` 변경)이면 그 digest의 main SHA로 빌드해 화면과 API 버전을 맞춘다. 되돌리기는 이전 `index.html` S3 버전 ID 재업로드. [infra 9.41](../report/infra.md#941-웹-배포-자동화-cd-web-11291151-2026-11-30)
- Secret: 운영 AWS Secrets Manager + External Secrets Operator / 로컬 `.env` → K8s Secret (LLM·토스 키는 저장소에 미포함, NFR-SEC-04). DB는 서비스별 app·migrate 계정 Secret만 앱·migration-job에 주입하고 관리자 계정은 넣지 않음(#230)
  - RabbitMQ도 서비스별 계정(`core`·`learning`·`ai`·`scoring`·`report`, 이름 고정)만 앱에 주입하고 관리자 계정(`RABBITMQ_USER`)은 init·운영자 전용. 계정·권한은 `rabbitmq-init`(`import-definitions.sh`)이 관리 API로 생성
  - 권한: 앱은 큐·exchange를 선언하지 않으므로 configure 없음(ai·scoring만 Pod별 임시 큐: aio_pika robust 채널이 붙이는 `amq_<uuid hex>` 또는 서버 생성 `amq.gen-*`). write는 자기 발행 exchange·재시도 exchange, read는 자기 소비 큐, `events.topic` 토픽 권한으로 자기 발행 라우팅 키만 허용. core 계정은 큐 현황 조회용 `monitoring` 태그, KEDA는 report 계정 URL 사용
  - 내부 토큰은 호출 주체별 키(`INTERNAL_TOKEN_<호출자>`)로 보관하고 각 Deployment는 자기 토큰과 허용 호출자 토큰만 `secretKeyRef`로 받음

### 4.6 관측
> #171 당시 기록. 지금은 trace 저장 Tempo(#187), report-worker·ai OTel SDK(#1029)가 있고 Langfuse는 #379로 하지 않음(2026-11-26).

- #171 local 관측 chart: Collector·Prometheus·Grafana, 공통 앱 chart Java agent로 core·learning JVM/HTTP metrics. AI는 기본 비활성 Langfuse v4 LLM 계측. scoring·report exporter와 Langfuse backend·trace 저장은 아직 없음. `traceparent` 헤더와 AI 사용량 이벤트 봉투는 연결
- LLM 호출·토큰·비용: core가 `llm.usage.recorded`를 `llm_usage`에 저장하고 OTel 지표로 낸다(4.7 월 LLM 비용·LLM 호출 지표). Langfuse 자체 호스팅(#379)은 2026-11-26 하지 않기로 닫았고, ai의 Langfuse v4 계측 코드는 `LANGFUSE_ENABLED=false`로 꺼 둔 채 남아 있다
- OpenTelemetry → Prometheus + Grafana: 서비스 지표, 큐 길이·DLQ 적재량(큐별 `<큐>.dlq`, #187), 판정·피드백·리포트 처리 지연
- 표현 분류 판정(#984): learning `ToxicityClient`가 scoring을 부른 판정마다 OTel 카운터 `expression.toxicity.checks`(Prometheus `expression_toxicity_checks_total`)를 올린다. 속성은 `result`(`flagged` 막힘·`review` 통과·경계 구간·`clean` 통과·`unchecked` 검사 안 됨)와 `model`(`name:version`, `unchecked`면 없음)뿐이고 원문·점수·학생 ID는 넣지 않는다(NFR-SEC-05). 꺼짐(`app.toxicity.enabled=false`)·보낼 칸 없음은 세지 않는다. scoring은 OTLP를 보내지 않으므로(4.3) learning에서 센다. observability chart `grafana.dashboards.enabled`(local·prod 켬)가 대시보드 "표현 분류 판정"(모델별 막은 비율·경계 구간 비율, 검사 안 됨 비율, 결과·모델별 건수)을 파일로 provision한다. 모델 교체 시점은 모델별 선이 바뀌는 것으로 보고 활성화 주석은 두지 않는다
- AI 품질 신호(#1030): ai-service `app/quality_metrics.py`가 OTel 카운터 셋을 `tracing.meter()`로 올린다. `ai.judgment.results`(Prometheus `ai_judgment_results_total`)는 판정 응답마다 1회, 속성 `result`(`CORRECT`·`PARTIAL`·`RETHINK`·`HELD`)·`held_reason`(보류 이유, 없으면 `none`)·`prompt_version`(응답 `versions.prompt`, LLM 전 보류는 `none`). `ai.analysis.fallbacks`(`ai_analysis_fallbacks_total`)는 분석 대화 대체 응답(규칙 템플릿)이 실제로 만들어질 때 1회, 속성 `reason`(`AI_UNAVAILABLE`·`VERIFICATION_FAILED`). `ai.guard.blocked`(`ai_guard_blocked_total`)는 학생에게 갈 AI 출력을 가드가 막을 때 1회, 속성 `guard`(`followup_leak` 되묻기 누출로 버린 질문마다·`judgment_quote` 인용 대조 실패 `QUOTE_MISMATCH` 보류). 속성은 정해진 코드값과 프롬프트 버전 문자열뿐이고 프롬프트·응답 원문, 학생 ID, 업무 ID는 넣지 않는다(NFR-SEC-05). 판정 503(`AI_UNAVAILABLE`)·되묻기 503은 판정·차단 결과가 아니라 세지 않고, 분석 기록 부족·미지원 안내(`insufficient`·`unsupported`)는 대체 응답이 아니라 세지 않으며, 대체 응답 템플릿이 대조에 실패해 오류로 나가면 세지 않는다. 관리자 초안 검사(`mission_draft`·`theme_draft`의 `find_text_leaks`)는 학생 응답이 아니라, 낱말 물어보기 누출 검사는 학생 질문 검사와 AI 출력 검사가 한 함수에 섞여 있어 이번에는 세지 않는다. 리포트 서술·설명 `checks.py` 제거 건수는 report-service 소관이라 범위 밖이다. 같은 chart 경로가 대시보드 "AI 품질 신호"(`ai-quality`: 프롬프트 버전별 판정 보류율, 결과 분포, 보류 이유별 건수, 분석 대체 응답률, 가드 차단율·건수, 모두 24시간 이동 창)를 provision한다. 분모는 판정은 `ai.judgment.results`, 분석·되묻기는 ai HTTP 지표(`exported_job="ai-service"`, 경로별 200 응답). Prometheus 보존(prod 3d)을 넘는 주간 비교는 learning_db `judgment` 조회로 본다(docs/report/ai.md 28). 경보는 두지 않는다
- 분석 대화 사용자 평가(#1161, 에픽 #1160): core `AnswerRatingMetrics`가 학부모가 분석 대화 답변 평가를 저장해 값이 바뀔 때마다 OTel 카운터 `llm.user.ratings`(Prometheus `llm_user_ratings_total`, core Java agent `GlobalOpenTelemetry` 경로, `LlmCallMetrics`와 같은 방식)를 1 늘린다. 속성은 `call_type`(`analysis`)·`rating`(`GOOD`·`BAD`)·`prompt_version`(그 답변의 ai `versions.prompt`, 없으면 `none`)뿐이고 원문·학부모/학생 ID·메시지 ID는 넣지 않는다(NFR-SEC-05). 평가를 바꾸면 새 값으로 한 번 더 세므로 메시지 단위 만족 비율·응답률의 기준은 `conversation_message`(`feedback_requested`·`rating`·`prompt_version`·`model_version`) 주간 SQL이다. Prometheus 보존이 3일이라 주간 추세도 DB로 본다. 평가 질문 표본 비율은 `app.analysis.rating-sample-rate`(기본 0.2, [API 명세 2.4](api-spec.md#24-분석-대화-fn-agt))
- 경보(#185·#187): Grafana Alerting → 팀 디스코드 웹훅(`aws-alerts`). 수집 장애·작업 적체·DLQ 적재·RabbitMQ 메모리, core 공개 API 영역별(인증·학생 학습·AI 처리·리포트·결제) 5xx 비율과 p95 지연(AI 처리는 SSE 스트림이 섞여 5xx 비율만), 월 LLM 비용 300 USD의 80%와 최근 1시간에 새로 생긴 미산정 호출(#764). 담당은 인프라 1명(동섭)이 전체를 받는다 (P10, P13). 임계값은 초기 기준이며 [경보 검증](../../infrastructure/gitops/operational-alerts/README.md)을 따른다
- trace 저장(#187): Collector → Tempo(observability chart 선택 구성) → Grafana. core·learning은 Java agent trace, report-worker는 OTel SDK 소비 span, ai는 OTel SDK HTTP 서버·LLM 시도·프롬프트 버전 소비 span(#1029). scoring·report-api의 자체 span은 아직 없음
- Collector는 trace 내보내기 전에 토스 청구·취소 URL의 키 경로와 Google 로그인·재인증 콜백의 쿼리를 제거한다(#900). 경로 형태와 상태 코드 등 진단용 span은 유지한다.
- 백업: RDS 자동 백업(일 1회) + PITR, 보관 7일, RPO 5분·RTO 4시간 (P12)
- `traceparent`를 HTTP 헤더와 이벤트 봉투 양쪽에 전파 → 동기·비동기 구간 단일 trace. core outbox는 저장 시점 span을 봉투에 담고 relay가 그 context 아래에서 발행해 AMQP 헤더로 잇는다. report-worker는 봉투 값을 부모로 소비 span을 열고 결과 이벤트에 AMQP 헤더를 붙인다 (#187, kind 검증)

---

### 4.7 운영 경보 구성 경계 (#187)

기준: architecture 1.6·4.6, functional-spec NFR-OPS-04/05·FN-ADM-19·P10/P13. 기존 Grafana Alerting → Discord 경로만 쓰고 새 운영 서비스·의존성·공개 API는 추가하지 않는다. 사용자 공지 FN-SUP-07·앱 알림과 별개다. 구현 결정과 검증 기록은 [infra 보고서 8장](../report/infra.md#8-운영-경보와-trace-185187).

#### 기준 구조

- 경보 provisioning은 #185 observability chart 하나다. `grafana.alerting.enabled`일 때 `grafana-alerting` ConfigMap이 contact point `discord-aws-alerts`, 조직 notification policy, values `rules`를 provision하고 Discord webhook은 기존 Secret의 `DISCORD_WEBHOOK_URL`로 넣는다. datasource UID는 `prometheus` 고정. 같은 org에 두 provisioning 체계를 두지 않는다
- 평가·알림 간격은 values로 조정하며 기본값은 #185 운영값과 같다

#### DLQ 적재

- 별도 opt-in scrape job `rabbitmq-dlq`가 RabbitMQ 15692 `/metrics/detailed`에서 `queue_coarse_metrics`만 요청하고 `rabbitmq_detailed_queue_messages` 중 `<큐>.dlq`(1.6 명명)만 남긴다. 기본 `rabbitmq` job은 그대로다. 시계열은 정의된 DLQ 수(현재 9개, #370 `core.model.loading.reported.dlq`·#966 `report.memorybook.generate.dlq`·`core.memorybook.events.dlq` 포함)만큼이다
- 규칙은 `max by (vhost, queue)`로 큐마다 경보 인스턴스를 만든다. 값은 ready+unacked 합계이며 메시지 나이·재처리 지연은 뜻하지 않는다. scrape 실패·지표 부재는 0이 아니라 NoData다. 업무 ID·메시지 내용은 label에 넣지 않는다
- prod 초기 규칙 `rabbitmq-dlq-depth`(> 0, 5m). 일일 리포트(P24)는 같은 `report.generate` 큐라 DLQ 수가 늘지 않으며, 월요일 00:00 주간·일일 동시 적체를 실측해 임계값에 반영한다([4.4](#44-확장))

#### 월 LLM 비용

- core `LlmCostMetrics`가 OTel gauge `llm.usage.month_to_date.priced_cost`·`...unpriced_calls`를 낸다(Java agent가 켜진 경우만, 아니면 no-op). export 주기마다 `llm_usage`에서 KST 달력 월 1일 00:00부터 현재까지를 조회하고, 조회 실패 주기에는 값을 내지 않아 NoData가 된다
- 단가가 있는 호출만 합산하고 미산정(단가 미등록·토큰 미기록) 호출 수는 따로 낸다. 외부 비용이 없는 클러스터 안 모델(M2 등)은 단가 0, 서비스 밖에서 따로 청구되는 모델(Veo GCP 초 단위, 리포트 Gemma SageMaker 인스턴스 시간)은 `llm_usage.billed_externally`로 표시해 미산정·예산 합산에서 모두 뺀다(#764). 리포트 Gemma 비용은 엔드포인트 인스턴스 시간(`ml.g6e.xlarge` 시간당 약 $3.2, 창 기준 월 약 $35)으로 AWS 청구서에 나타난다
- 미산정 경보는 `delta(...[1h])`로 최근 1시간에 새로 생긴 미산정만 본다(월초 0 초기화는 음수라 울리지 않음). 예산 300 USD의 80%(240 USD)는 Grafana 규칙 임계값이다. 이벤트 발행 유실(best-effort)은 반영되지 않아 실제 비용보다 작을 수 있다
- 일일 리포트는 LLM을 쓰지 않고, 일일 리포트 대화는 분석 대화 호출 종류로 예산에 포함된다

#### LLM 호출 지표 (#1028)

- core `LlmCallMetrics`가 `llm.usage.recorded`를 `llm_usage`에 처음 저장한 때(`insertIfAbsent()`가 1)만 OTel 지표를 기록한다. 재전달 중복은 세지 않는다. Java agent가 없으면 no-op이다
  - 히스토그램 `llm.call.duration`(초, Prometheus `llm_call_duration_seconds_*`): `call_type`·`model`·`prompt_version`(없으면 `none`)·`outcome`(`success`/`error`)·`error_code`(없으면 `none`). 버킷은 0.25~300초로 경보선 12·20초를 가른다
  - 카운터 `llm.call.tokens`(Prometheus `llm_call_tokens_total`): `call_type`·`model`·`direction`(`input`/`output`). 토큰을 기록하지 않은 호출(영상·클러스터 안 모델 등)은 세지 않는다
  - 속성에 프롬프트·응답 원문, 학생 ID, 업무 ID를 넣지 않는다(NFR-SEC-05). `prompt_version`은 프롬프트 교체 전후 비교용이며 시계열은 호출 유형당 1~2개 늘어난다
- 대시보드 "LLM 호출"(`dashboards/llm-calls.json`): 호출 유형별 p50·p95, 오류율, 오류 코드별 건수, 호출 건수, 모델·방향별 토큰
- prod 경보(초기 기준, 실측 뒤 조정). 호출이 없으면 `noDataState: OK`
  - `llm-call-errors`: 호출 유형별 오류율 > 5%(15분, 10건 이상)
  - `llm-call-latency-dialog`: JUDGMENT·FOLLOWUP p95 > 20초, `llm-call-latency-word-help`: WORD_HELP p95 > 12초(15분, 10건 이상). 기능 deadline(`ai-service/app/config.py` 판정·꼬리질문 33초, 단어 도움 20초)의 60%. 나머지 유형은 실측 뒤
  - `llm-call-rate-limited`: `error_code="LLM_RATE_LIMITED"` 10분 안 1건 이상
  - 오류율·429 규칙은 `increase()` 대신 `X - (X offset 창 or X * 0)`으로 센다. 새로 생긴 속성 조합(예: 처음 나온 오류 코드)의 첫 값을 `increase()`는 0으로 보기 때문이다
- 호출 유형별 SLO 기준안(실측 뒤 확정): JUDGMENT 성공률 99%·p95 15초, FOLLOWUP 성공률 99%·p95 15초, WORD_HELP 성공률 99%·p95 8초. 리포트·테마·영상 등 비동기 유형은 실측 뒤 정한다
- 한계
  - 이벤트 소비 시점에 기록해 호출보다 수 초 늦다
  - ai-service의 best-effort 발행에서 빠진 호출은 지표에도 없다
  - 지연은 provider 호출 한 번의 시간이며 재시도·scoring·후처리를 포함한 기능 전체 지연이 아니다(기능 지연은 [업무별 오류율·지연](#업무별-오류율지연))
  - 지연 경보의 p95는 `rate()` 기반이라 새 속성 조합의 첫 호출은 빠진다

#### 업무별 오류율·지연

- core·learning Java agent의 `http_server_request_duration_seconds`(`http_route`·`http_response_status_code`). core 공개 API 경로로 인증·학생 학습·AI 처리·리포트·결제를 나눠 5xx 비율과 p95 지연을 본다(AI 처리는 SSE가 섞여 5xx 비율만). 요청이 없으면 `noDataState: OK`, 수집이 사라지면 `app-metrics-missing`. 4xx는 제외
- 학생 학습 묶음(`http-learning-*`) 경로는 `/api/v1/(attempts/.+|missions/.+/(attempts|community-posts)|students/me/.+|community-posts/.+)`(#504). 미션 목록·상세와 보호자 자녀 경로(`/children/*`)는 넣지 않는다
- prod는 core·learning Java agent와 Collector egress를 켜야 값이 생긴다. app-service chart는 env의 `JAVA_TOOL_OPTIONS`를 agent 옵션 뒤에 합친다

#### 실패 요청 trace

저장소는 Tempo(observability chart 선택 구성)다.

- core: `OutboxWriter`가 저장 시점 활성 span(없으면 요청 헤더 값)을 봉투 `traceparent`에 넣고, `OutboxRelay`가 그 값을 부모 context로 발행해 Java agent가 PRODUCER span·AMQP `traceparent` 헤더를 만든다. core·learning 소비자와 HTTP는 Java agent가 잇는다
- report-worker: 봉투 `traceparent`를 부모로 CONSUMER span을 열고 하위 HTTP 호출과 결과 이벤트 봉투·AMQP 헤더에 넘긴다. 실패는 `messaging.outcome`(retry/dlq)·`error.type`만 남긴다
- ai-service(#1029): `app/tracing.py`가 `OTEL_TRACES_EXPORTER=otlp`이면 trace, `OTEL_METRICS_EXPORTER=otlp`이면 지표 SDK를 설치하고 아니면 no-op이다. provider는 전역에 등록하지 않는다. Langfuse v4가 전역 TracerProvider를 쓰므로 섞으면 Langfuse generation이 Tempo로, 앱 span이 Langfuse로 나가기 때문이다(Langfuse 켜짐·꺼짐 동작은 그대로)
  - HTTP: 순수 ASGI 미들웨어가 들어온 `traceparent`를 부모로 SERVER span을 열고 `http.server.request.duration`(초, Java agent와 같은 이름, 버킷은 판정 마감 33초·리포트 설명 80초가 보이게 120초까지)을 기록한다. 속성은 `http.request.method`·`http.route`(경로 템플릿)·`http.response.status_code`, 5xx면 `error.type`. `/health`는 probe라 뺀다
  - LLM: `LlmClient` 제공자 요청 1회(재시도는 시도마다)가 CLIENT span `llm <callType>`이다. 속성은 호출 종류·프롬프트 버전·시도 번호·요청/응답 모델·토큰 수·성공 여부·오류 코드만이다. `llm.usage.recorded` 봉투 `traceparent`는 그 시도 span이라 core 사용량 소비가 같은 trace에 붙는다
  - 이벤트: `model.version.activated` 소비는 봉투 `traceparent`를 부모로 CONSUMER span. 형식 오류도 span은 남기고 `error.type=INVALID_EVENT`만 붙인다
  - 하위 HTTP(scoring·core·learning) `traceparent`는 현재 span 값이다. 예외 메시지는 원문이 섞일 수 있어 span event로 남기지 않는다(`record_exception=False`). 지표 provider는 `tracing.meter()`·`tracing.instrument()`로 다른 계측(#1030 품질 카운터)도 같이 쓴다
- 업무 ID·학생 ID·메시지 내용은 span attribute에 넣지 않는다(메시지 ID·큐 이름만, HTTP span은 경로 템플릿만). exporter가 꺼져 있으면 받은 값만 그대로 넘긴다
- Java agent가 자동으로 남기는 URL 속성 중 토스 청구·취소 경로의 `billingKey`·`paymentKey`(client `url.full`)와 Google 로그인·재인증 콜백의 `code`·`state`(server `url.query`)는 Collector traces pipeline의 `transform/trace_urls`가 저장 전에 가린다(NFR-SEC-05·06, #900)
- trace 저장소 장애는 지표·경보로 번지지 않게 한다(#784): Collector traces pipeline은 metrics보다 낮은 메모리 제한, exporter 대기열은 바이트 상한·재시도 30초로 묶어 넘치면 버린다

#### 남은 경계

- target 감시 `min(up{job=~...})`는 scrape job 자체가 사라지면 NoData로 보고된다
- 조직 notification policy를 chart가 소유한다. 서비스별 담당이 정해지면 하위 route로 나눈다
- scoring·report-api는 자체 span·HTTP 지표가 없다. ai는 #1029로 span·HTTP 지표를 내지만 ai 전용 경보 규칙은 없다(core 공개 API 경보가 AI 처리 묶음을 본다). local values는 Tempo를 켜지 않는다(ai는 지표만, trace는 검증 시 opt-in)
- 임계값은 초기 기준이다. 실측 기반 조정과 서비스별 담당 라우팅은 후속이다
- AWS 인프라 비용은 관리자 화면·Grafana 어디에도 없다(A는 SCP가 Cost Explorer를 막음, infra 9.5). 결제 콘솔로만 본다. 관리자 화면에 서비스별·일별 비용을 붙이는 안은 [제안 문서](../proposals/aws-cost-admin.md)이고 구현 여부는 B 계정 조회 확인 뒤 정한다
- 리포트 설명(SageMaker, #742·#1031): CloudWatch 데이터 소스는 붙이지 않고 report-worker 지표로 본다. report-worker가 주간 리포트 설명 단계의 결과를 OTel 카운터 `report.explanation.state`(Prometheus `report_explanation_state_total`, 속성은 `state` = `INCLUDED`·`NOT_INCLUDED`·`NO_TARGET` 하나)로 낸다. `explanation_generator.py`가 상태를 정하는 곳에서 1을 더하고, 일일 리포트·설명 꺼짐은 세지 않는다. 학생·리포트 ID와 원문은 넣지 않는다(NFR-SEC-05). 내보내기는 `app/tracing.py`가 `tracing.enabled`(`OTEL_TRACES_EXPORTER=otlp`)일 때 trace와 함께 켜고, 재시작 뒤 첫 결정이 `increase()`에 잡히도록 세 상태를 0부터 낸다. prod 규칙(기준안): `report-explanation-not-included`는 최근 30분 `NO_TARGET`을 뺀 결정 5건 이상 중 `NOT_INCLUDED`가 50% 초과, `report-explanation-none-included`는 최근 30분 `NOT_INCLUDED` 3건 이상인데 `INCLUDED` 0건이다. 둘 다 지속 5분이고, 창(일 23:30 ~ 월 02:00 KST, UTC로 일 14:30~17:00) 안에서만 값을 내고 창 밖은 `noDataState: OK`다. 남은 것: 엔드포인트 InService 여부·`NoCapacityInvocationFailures` 자체는 보지 않으므로 배치가 아예 돌지 않거나 report-worker 지표가 끊기면 울리지 않는다. 임계값은 30명 배치 실측 뒤 조정한다
- 표현 분류 재학습(#725·#730): prod 관측의 kube-state-metrics 곁 컨테이너(`retrainJobMetrics`)로 Job 상태를 모으고 `tox-retrain-failed`·`tox-retrain-missed`를 Discord로 보낸다. 예약을 꺼 둔 동안(`suspend`) 예약 지연 경보는 울리지 않는다

## 5. 디렉토리 구조

`(예정)` 표시는 아직 저장소에 없는 항목이다.

```
SKN34-FINAL-3TEAM/
├─ frontend/
│  └─ web/                       # React 웹
│     ├─ src/                    # 3장 참고
│     ├─ scripts/                # 시연용 Vite 플러그인·QR 기기 시연·결제 테스트 서버
│     ├─ tests/
│     │  ├─ browser/             # 목업 API 브라우저 시나리오 (playwright.config.ts)
│     │  ├─ auth-browser/        # 운영 빌드 + 합성 HttpOnly 쿠키 로그인 유지·복구 (playwright.auth.config.ts)
│     │  ├─ model-browser/       # 관리자 모델 등록부 운영 빌드 시나리오 (playwright.model.config.ts)
│     │  ├─ reward-browser/      # #389 운영 빌드 MSW 없이 꾸미기·포인트 응답 검증 (playwright.reward.config.ts)
│     │  ├─ e2e/                 # 실서버 Playwright 대표 시나리오 (NFR-QA-01, playwright.e2e.config.ts·seed/, #246)
│     │  ├─ mock-page-runtime/   # 로컬 목업 워커 종료·새로고침 뒤 로그인 유지, 실제 서버로 API 안 보냄 (playwright.mock-page-runtime.config.ts)
│     │  ├─ parent-tour/         # 학부모 화면 안내(스포트라이트) 목업 시나리오 (playwright.parent-tour.config.ts)
│     │  ├─ parent-tour-prod/    # 같은 안내를 운영 빌드에서, API 응답만 대역 (playwright.parent-tour-prod.config.ts)
│     │  ├─ support/             # 여러 설정이 같이 쓰는 안내 본 상태 도우미
│     │  ├─ transfer-local/      # #289 이관 격리 로컬 실서버 시나리오 (playwright.transfer-local.config.ts)
│     │  └─ transfer-mock/       # #289 이관 MSW 시나리오 (playwright.transfer-mock.config.ts)
│     ├─ playwright.config.ts    # 목업 API(VITE_API_MOCK) 브라우저 시나리오 tests/browser 기본 설정
│     ├─ playwright.<auth|model|reward|e2e|transfer-*|parent-tour|parent-tour-prod|mock-page-runtime|report-status>.config.ts  # 위 tests/ 폴더별 설정
│     ├─ package.json
│     ├─ vite.config.ts
│     └─ tsconfig.json
├─ backend/                      # 서비스별 내부 구조는 2.6 참고
│  ├─ core-service/              # Spring Boot — 공개 API·계정·대화·리포트 작업·알림·결제·관리자
│  │  ├─ src/
│  │  │  ├─ main/
│  │  │  │  ├─ kotlin/           # 기능 패키지
│  │  │  │  └─ resources/        # application.yml(환경별 application-<env>.yml은 예정), Flyway, MyBatis
│  │  │  └─ test/
│  │  │     └─ kotlin/
│  │  └─ Dockerfile
│  ├─ learning-service/          # Spring Boot — 미션·학습 시도·답변·규칙 판정·기록 조회 (core-service와 동일 구성)
│  ├─ ai-service/                # FastAPI — 판정 근거·되묻기·분석 에이전트·리포트 서술·설명(SageMaker 호출)·미션/주간 테마 초안(그림·영상)·추억 임베딩·설명·낱말 물어보기
│  ├─ scoring-service/           # FastAPI — M2·M1 추론·답변 표현 분류(`tox-`)
│  └─ report-service/            # FastAPI — 리포트 생성·렌더링·조회 (report-api·report-worker)
├─ contracts/
│  ├─ events/
│  │  ├─ envelope.schema.json    # CloudEvents 공통 봉투
│  │  ├─ report-messages.md      # 리포트 메시지 계약 설명
│  │  ├─ <message>.v1.schema.json  # 메시지 1개·버전 1개 = 파일 1개, 1.4 메시지 이름 그대로
│  │  └─ asyncapi.yaml           # (예정) exchange·routing key·생산/소비 매핑
│  ├─ examples/
│  │  ├─ model-registration-import.json  # 모델 등록 가져오기 예시(#367, scripts/tests 계약 검사)
│  │  ├─ p08-metrics/            # P08 수치 규칙 공통 픽스처 cases.json(learning·report·ai 테스트 공용, #836)
│  │  └─ report-admin-retry/     # 관리자 리포트 재처리 계약 예시
│  └─ openapi/
│     ├─ <service>.yaml          # api-spec.md 기준 생성. core-service(공개 API), 나머지(내부 API)
│     └─ support-learning-required.yaml  # support↔learning 협의용 계약 (현재 learning 구현 명세와 구분)
├─ ml/                           # 모델 학습 (클러스터 밖 실행, 이미지 빌드·배포 대상 아님. 예외: tox 재학습 이미지)
│  ├─ m2/
│  ├─ m1/                        # 수학 풀이 점검 학습·평가 코드(#263, 기준선까지·본 학습 전)
│  ├─ tox/                       # 답변 표현 분류 학습·평가(#690), 재학습 진입점·CPU 이미지(#729), CronJob은 `charts/tox-retrain`(#730)
│  └─ sllm/                      # 설명 sLLM(리포트 Gemma LoRA) 학습·평가, 서빙 비교·SageMaker 측정 스크립트 (#475·#743·#746)
├─ evaluation/                   # 판정 일치도(QWK, #199)·추억 검색·설명·리포트 설명 평가, (예정) 되묻기 유출·에이전트 숫자/인용 대조 평가
│  ├─ datasets/                  # 평가셋별 cases.jsonl·fixtures (자체 작성 예시 답안, AI Hub 원문 미포함)
│  ├─ runners/                   # 서비스 호출·채점 스크립트 (judgment_eval.py·memory_search_eval.py·memory_explanation_eval.py·explanation_eval.py 등, 테스트는 ai-service tests)
│  ├─ results/                   # 실행 결과 요약 (judgment·memory·explanation)
│  ├─ load/                      # AWS 데모 k6 부하 시험·LLM 응답 시간 측정 스크립트 (#361·#630)
│  └─ tests/                     # 평가 스크립트 테스트
├─ infrastructure/
│  ├─ cd/                        # #186 운영 배포 계획·정책 예시와 절차 (cd-release.yml)
│  ├─ gitops/
│  │  ├─ charts/
│  │  │  ├─ app-service/         # 공통 서비스 chart (#171)
│  │  │  │  ├─ templates/
│  │  │  │  │  ├─ _helpers.tpl
│  │  │  │  │  ├─ deployment.yaml
│  │  │  │  │  ├─ service.yaml
│  │  │  │  │  ├─ serviceaccount.yaml          # Pod Identity 연결 대상 SA (S3 접근 서비스)
│  │  │  │  │  ├─ hpa.yaml
│  │  │  │  │  ├─ scaledobject.yaml
│  │  │  │  │  ├─ triggerauthentication.yaml   # KEDA RabbitMQ 인증
│  │  │  │  │  ├─ pdb.yaml
│  │  │  │  │  ├─ networkpolicy.yaml
│  │  │  │  │  ├─ namespace-default-deny.yaml
│  │  │  │  │  ├─ migration-networkpolicy.yaml
│  │  │  │  │  ├─ ingress.yaml
│  │  │  │  │  └─ migration-job.yaml           # Argo CD PreSync hook (이름에 values `migration.revision` 포함)
│  │  │  │  ├─ values.yaml
│  │  │  │  └─ values.schema.json
│  │  │  ├─ platform-data/       # RabbitMQ·Redis (+ 로컬 전용 PostgreSQL·MinIO)
│  │  │  │  ├─ templates/
│  │  │  │  ├─ files/
│  │  │  │  │  ├─ rabbitmq/
│  │  │  │  │  │  └─ definitions.json      # exchange·queue·DLX 단일 기준
│  │  │  │  │  ├─ minio/                  # 로컬 버킷·자리 객체 생성 (#509)
│  │  │  │  │  └─ postgres/
│  │  │  │  │     ├─ init.sql              # 로컬 init 진입점 (rds-bootstrap.sql 포함)
│  │  │  │  │     └─ rds-bootstrap*.sql    # DB·서비스별 migrate/app 계정 생성, 로컬 init·운영 RDS 공용 (#230)
│  │  │  │  └─ values.yaml
│  │  │  ├─ tox-retrain/         # 답변 표현 분류 재학습 CronJob (#730)
│  │  │  │  ├─ templates/
│  │  │  │  │  ├─ cronjob.yaml
│  │  │  │  │  ├─ networkpolicy.yaml
│  │  │  │  │  └─ serviceaccount.yaml
│  │  │  │  ├─ Chart.yaml
│  │  │  │  └─ values.yaml
│  │  │  └─ observability/       # OTel Collector·Prometheus·Grafana·경보·Tempo(선택) (#171·#185·#187), Langfuse는 안 함(#379)
│  │  │     ├─ templates/
│  │  │     └─ values.yaml
│  │  ├─ environments/           # 앱별 values·이미지 태그
│  │  │  ├─ local/
│  │  │  │  ├─ core-service.yaml     # local 앱별 values (#171). 마이그레이션 추가 시 `migration.revision` 갱신(scripts/tests 검사)
│  │  │  │  ├─ learning-service.yaml
│  │  │  │  ├─ ai-service.yaml
│  │  │  │  ├─ scoring-service.yaml
│  │  │  │  ├─ report-api.yaml
│  │  │  │  ├─ report-worker.yaml
│  │  │  │  ├─ llm-stub.yaml         # 리포트 Gemma SageMaker 엔드포인트 대역(llm-stub, 1대, #747·#835)
│  │  │  │  ├─ platform-data.yaml
│  │  │  │  ├─ tox-retrain.yaml      # 로컬 재학습 CronJob values (#730)
│  │  │  │  └─ observability.yaml     # local metrics 기반, Langfuse 제외
│  │  │  └─ prod/                # AWS 데모 Helm values·ExternalSecret 참조·NetworkPolicy·`external-secret-resources.json`(ExternalSecret 15개, Argo CD `prod-external-secret-resources`)
│  │  │     ├─ images/           # 앱별 이미지 digest만(#857, main에서 cd-release digest PR이 갱신)
│  │  │     └─ argocd.json       # Argo CD chart values(손으로 1회 설치, #855)
│  │  ├─ migrations/             # core·learning Flyway PreSync 이미지 Dockerfile
│  │  ├─ operational-alerts/     # #187 경보 규칙 검증 스크립트·절차
│  │  ├─ policies/
│  │  │  └─ local/platform.yaml  # platform namespace NetworkPolicy
│  │  └─ argocd/
│  │     ├─ local/
│  │     │  ├─ root-app.yaml     # kind Argo CD 진입점
│  │     │  └─ apps/
│  │     │     ├─ applicationset.yaml  # environments/local/* Application 생성
│  │     │     ├─ keda.yaml
│  │     │     ├─ metrics-server.yaml
│  │     │     ├─ observability.yaml
│  │     │     ├─ platform-network.yaml
│  │     │     └─ tox-retrain.yaml
│  │     └─ prod/                # EKS Argo CD 진입점(#855): project.yaml(AppProject sagomungchi-prod)·root-app.yaml(main), platform/(#856)·apps/(#857)
│  ├─ kind/
│  │  ├─ README.md               # 클러스터 기준·설치 절차
│  │  ├─ local.yaml              # kind 클러스터 설정
│  │  ├─ calico-installation.yaml  # Calico CNI·IP pool
│  │  ├─ ingress-nginx-values.yaml # ingress-nginx chart values
│  │  ├─ create-platform-secret.ps1  # .env → platform namespace Secret
│  │  ├─ create-app-secrets.ps1  # .env → app·observability namespace Secret
│  │  └─ hpa-check-values.yaml   # #171 HPA 검증 전용 values
│  ├─ eks/                       # eksctl ClusterConfig(cluster.json)·관측 인벤토리·gp3
│  ├─ aws/                       # AWS CLI IaC(demo_stack.py·demo-stack.json·iam/, 리포트 Gemma SageMaker sagemaker_explanation.py·sagemaker/ #746), RDS bootstrap 실행(SQL은 platform-data chart 공용), CloudFront·ALB redacted 설정
│  └─ stubs/                     # compose.e2e.yaml 대역(google·llm·toss·scoring), e2e.env(합성 값). llm-stub는 kind에서 SageMaker 엔드포인트 대역 release `llm-stub`으로도 사용(#835)
│     └─ <target>-stub/          # google·llm·toss-stub: Google OAuth·LLM·토스페이먼츠 대역 (로컬·CI E2E)
│        └─ Dockerfile
├─ .github/
│  └─ workflows/
│     ├─ _spring.yml             # 재사용 워크플로: 테스트→빌드 (이미지 게시는 cd-release)
│     ├─ _python.yml
│     ├─ _web.yml
│     ├─ ci-<service>.yml        # 서비스별 경로 필터 → 재사용 워크플로 호출 (감시 경로는 아래 목록)
│     ├─ ci-db-schema.yml        # 마이그레이션 적용·ERD 대조 (scripts/check_db_migrations.py)
│     ├─ ci-secrets.yml          # 저장소 비밀 정보 스캔(NFR-SEC-04, #810), 경로 필터 없이 모든 PR·push
│     ├─ ci-contracts.yml        # 저장소 계약 회귀·core 실제 테스트 산출물 대조 (#143·#237); asyncapi 검사는 미구현
│     ├─ ci-gitops.yml           # chart lint·렌더·스키마 검증(local YAML·prod JSON), migration 이미지 빌드 (#238·#509)
│     ├─ ci-ml-m1.yml · ci-ml-m2.yml · ci-ml-tox.yml  # ml/m1·ml/m2·ml/tox ruff·pytest
│     ├─ cd-candidate.yml        # #186 CD 도구 검사(계획 검증·실행기 테스트, 배포 없음)
│     ├─ cd-release.yml          # #186 운영 배포(main 수동 실행, 4.5)
│     ├─ cd-web.yml              # 웹 운영 배포(S3·CloudFront, #1129·#1151, 4.5)
│     └─ e2e.yml                 # 실서버 E2E: 수동·E2E 구성 변경 PR·야간 schedule(UTC 18:00, 기본 브랜치 develop에서 실행) (#246)
├─ docs/
│  ├─ README.md                  # 개발 규칙
│  ├─ design/                    # 아키텍처·기능명세·API 명세 등 설계 문서
│  ├─ report/                    # 영역별 구현·결정·검증 보고서
│  ├─ proposals/                 # 기능 제안·결정 (추억 그림책·첫 사용 안내, 코드가 절 번호 참조)
│  ├─ screen-design/             # 화면 설계서 원본·빌드 스크립트
│  ├─ assets/                    # 루트 README 이미지
│  └─ outputs/                   # 기획·설계 산출물(PDF·XLSX·HTML)
├─ compose.yaml                  # 로컬 통합 실행 진입점
├─ compose.minio.yaml            # 로컬 MinIO 선택 실행 (기본 파일과 함께 지정)
├─ compose.e2e.yaml              # 실서버 E2E: stub·시드 연결 (compose.yaml·compose.minio.yaml과 함께 지정)
├─ compose.transfer-local.yaml   # #289 이관 격리 로컬 실행: 포트 재지정 (compose.e2e.yaml 위에 지정, scripts/start_transfer_local.ps1)
├─ compose.memory-eval.yaml      # #568 추억 검색 평가 오버레이 (compose.e2e.yaml 위에 지정)
├─ local-demo/                   # 로컬 시연: 리포트 서술·설명 LLM 중계 (compose.local-llm.yaml·llm_proxy.py)
├─ scripts/                      # 저장소 계약·스키마 검사(check_db_migrations.py 등)·연동 검증·CD 도구, tests/는 ci-contracts 회귀 테스트
├─ .env.example
└─ README.md
```

- CI 경로 필터(각 `ci-<service>.yml`은 자기 workflow 파일과 재사용 워크플로도 감시)
  - `ci-ai-service`: `backend/ai-service/**`·`contracts/**` 전체·`evaluation/**`
  - `ci-core-service`: `backend/core-service/**`·`contracts/**` 전체·`definitions.json`
  - `ci-report-service`: `backend/report-service/**`·`contracts/events/**`·`contracts/openapi/report-service.yaml`·`contracts/examples/report-admin-retry/**`·`contracts/examples/p08-metrics/**`·`definitions.json`
  - `ci-scoring-service`: `backend/scoring-service/**`·`contracts/openapi/scoring-service.yaml`·이벤트 스키마 4개(`envelope`·`model.version.activated`·`model.loading.reported`·`llm.usage.recorded`)
  - `ci-learning-service`: `backend/learning-service/**`·`contracts/examples/p08-metrics/**`
  - `ci-ml-tox`: `ml/tox/**`·`scripts/prepare_model_upload.py`
  - `ci-web`·`ci-ml-m1`·`ci-ml-m2`: 자기 경로만
  - `ci-contracts`·`ci-db-schema`·`ci-gitops`·`e2e`·`cd-candidate`는 각 workflow의 `paths` 기준
- DB 마이그레이션: 서비스별 Flyway(core·learning)·Alembic(report), 앱 기동이 아닌 `migration-job`(Argo CD PreSync hook)으로 1회 실행. 로컬 compose는 일회성 컨테이너로 동일 실행. 마이그레이션은 DB별 migrate 계정, 앱은 app 계정 사용(#230)
- 서비스 추가: `app-service` chart 재사용 + `environments/<env>/<service>.yaml` (ApplicationSet이 자동 생성, 서비스별 chart 미작성)
- 한 서비스의 다중 Deployment(report-api·report-worker): 같은 이미지, values의 실행 명령·확장 방식만 다름
- API 변경: `api-spec.md` 먼저 수정 → `contracts/openapi` → 구현
- 메시지 변경: `contracts/events` 먼저 수정 → 생산·소비 서비스 반영
- 큐 선언: `definitions.json`만 선언, 서비스 코드는 선언 없이 존재 확인만. 예외: 브로드캐스트 이벤트의 Pod별 exclusive 큐 (1.6)
- `definitions.json`은 Helm `.Files` 접근 범위인 `platform-data` chart 안에 두고, compose도 같은 파일 마운트
- 공통 코드: 공통 라이브러리 없이 서비스별 보유(이벤트 봉투·Outbox·AMQP 연결), `contracts/events` 스키마로 계약 테스트. 중복이 문제 될 때 `libs/` 검토
- Docker 빌드 컨텍스트는 서비스 폴더, `contracts/` 계약 테스트는 CI에서만 실행
- report PDF 실행 환경 설치(#539): report 전용 설치 스크립트를 CI와 이미지 빌드에서 재사용한다. OS 의존성·한글 글꼴·Chromium 다운로드를 분리해 실패한 단계만 최대 3회 실행하며, APT 파일 재시도 3회·HTTP/HTTPS 대기 30초를 적용한다. 계속 실패하면 CI/빌드를 실패로 종료하고 다른 Python 서비스 단계는 유지한다.
- 모델 학습 코드(M2·M1·sLLM)는 `ml/`에서 관리, scoring·SageMaker 설명 엔드포인트는 승인된 가중치(S3)만 로딩(SageMaker는 배포 전 `manifest.json` 해시 대조, #746)
- 참고 레포 대비 추가: `contracts/`, `ml/`, `infrastructure/aws/` / 제외: `mobile/`, `ops-service`(LLMOps는 OTel 지표·`llm_usage`(4.7)와 `evaluation/`으로 대신, Langfuse는 #379로 안 함)

---

## 6. 사용 기술

| 영역 | 기술 | 선정 근거 |
|---|---|---|
| 프론트엔드 | React, Vite, TypeScript, Tailwind CSS, TanStack Query, 토스페이먼츠 결제위젯 SDK | 참고 레포 동일 계열, 기획서 4.4 |
| 업무 API | Spring Boot 3, Kotlin, JDK 21, Spring Security JOSE(JWT HS256·Google JWKS), MyBatis, Flyway, Spring AMQP, ShedLock, Resilience4j | 참고 레포 구현 패턴 재사용, 다중 레플리카 스케줄 중복 방지 |
| AI API | Python 3.12, FastAPI, Pydantic, uv, LangGraph, OpenAI API(글 기본 `gpt-6-luna`, 주간 테마 줄거리·검토 `gpt-6.1-terra`, 그림 `gpt-image-2.6-sunburst`, 임베딩 `text-embedding-3-small`)·Claude API(`LLM_PROVIDER`로 교체), Google Cloud Veo(`veo-3.1-fast-generate-001`, 테마 영상), boto3(SageMaker 리포트 Gemma), imageio-ffmpeg, aio-pika, httpx | 에이전트 그래프·도구 호출, 비동기 AMQP |
| 모델 추론 | PyTorch, Hugging Face Transformers (M2 klue/roberta-base, M1, 답변 표현 분류 tox-koelectra-small) | 기획서 5장 모델 |
| 리포트 설명 sLLM | SageMaker 실시간 엔드포인트(`ml.g6e.xlarge`), vLLM SageMaker DLC(vLLM 0.33.0) + 시작 해시 검사, Gemma 4 26B-A4B(AWQ INT4) + LoRA 어댑터 IC | 학생 글이 AWS 밖으로 나가지 않음(#742·#746·#777) |
| 리포트 | SQLAlchemy, Alembic, Jinja2, Playwright(Chromium PDF) | HTML 템플릿 → PDF·Markdown |
| 저장소 | PostgreSQL(RDS, learning_db pgvector: 추억 검색 `vector(1536)`), S3(로컬 MinIO), Redis(core 알림 중계·학생 기기 페어링·기기 등록 rate limit·학부모 ID 가입 IP별 횟수 제한·로그인 시도 제한 #1054) | 서비스별 DB 분리, 판정 근거·기준표 JSONB, 파일 분리. Redis는 SSE 중계와 짧은 TTL 값만 담당하고 조회 캐시로 쓰지 않음, 분석 대화 사용량은 PostgreSQL 결제 사용 이력 집계로 이전(#210 결정, #225 구현) |
| 메시징 | RabbitMQ (quorum queue, topic/direct exchange, DLX) | 작업 큐 + fan-out 동시 지원, Kafka 대비 운영 부담 작음 |
| 결제 | 토스페이먼츠 테스트 환경 (결제위젯·자동결제·웹훅) | 실결제 미연동 |
| 컨테이너·오케스트레이션 | Docker, Compose, kind, Kubernetes, Helm | 로컬 → 운영 동일 chart |
| 확장 | HPA, KEDA, Karpenter, PDB | CPU 기반 API 확장 + 큐 기반 워커 확장 + Pending Pod 기반 노드 확장 |
| AWS | EKS(eksctl), EC2, VPC, ALB(LB Controller), CloudFront, S3, RDS, ECR, EBS gp3, Secrets Manager, EKS Pod Identity, SageMaker(리포트 Gemma, Application Auto Scaling 예약 확장) | 관리형 control plane(자체 구축 대비 운영 부담 제거)·AWS 연동 기본 지원, 참고 레포 EKS 구성 계승 + 관리형 DB |
| GitOps·CI | GitHub Actions(OIDC), ECR, Argo CD(digest PR), External Secrets, cd-web(S3·CloudFront) | 변경 서비스만 빌드, Git 기준 배포 |
| 테스트 | JUnit5, Testcontainers, pytest, Playwright(MSW 화면 회귀·실서버 E2E) | 기획서 4.4 |
| 관측·LLMOps | OpenTelemetry, Prometheus, Grafana(경보 → Discord), Tempo | 서비스·큐·LLM 호출 지표(`llm_usage`)·trace. Langfuse는 #379로 안 함 |

---

## 7. 확인 필요 가정
- 학습(M2·M1·설명 sLLM)은 클러스터 밖 RunPod GPU Pod에서 AI Hub 데이터만으로 수행했고 결과(가중치)만 S3로 반입 (#473). M2 학습은 RunPod에서 했고 학습 가중치는 Pod와 함께 지웠다(서비스용은 S3 `models/m2-klue-*/`, [ml/m2 README](../../ml/m2/README.md), #1099). 설명 sLLM 추론은 서울 리전 AWS 안에서만 하며, 이 모델과 설명 생성에 쓰는 학생 글을 외부 LLM API로 보내지 않음. 설명 sLLM 학습 환경의 잔여 데이터 확인은 #1100
- 리포트 Gemma 생성(주간 서술·저녁 질문·대표 답변 상세 설명 3종, FN-RPT-09)은 같은 계정·VPC의 SageMaker GPU 실시간 엔드포인트(`ml.g6e.xlarge`, vLLM SageMaker DLC, AWQ 기반 + LoRA 어댑터 IC)에서 수행해 학생 글이 AWS 밖으로 나가지 않음 (#742·#746, 서빙 방식 비교는 [infra 9.13](../report/infra.md#913-리포트-gemma-cpugpu-서빙-비교와-s3-반입-743745-2026-11-18)). 평소 0대이고 배치 전 예약 확장으로 1대를 켠다(4.4). 장애 때 다른 모델로 대체하지 않고(#733), 추억 검색·설명(P27)은 그대로 외부 LLM API 사용
- 예외: 답변 표현 분류(`tox-`) 재학습은 학생 답변이 학습 데이터에 들어가 RunPod을 쓰지 않고 클러스터 안 CPU CronJob에서 현재 활성 모델을 이어 학습한다. 클러스터 안 GPU는 두지 않는다(설명 sLLM과 같은 이유: GPU 할당량 대기 위험). 첫 모델(#690)은 공개 데이터만이라 기존처럼 클러스터 밖에서 학습할 수 있다 (#725)

### 7.1 구현 결정 요약

클래스 수준 결정(인증·주간 리포트·삭제·결제·신고 연결 경계)은 [클래스 다이어그램](class-diagram.md) 3장과 보고서([auth-account](../report/auth-account.md)·[report](../report/report.md)·[payment](../report/core-gateway.md#24-결제구독과-상품-권한-48184419)·[support-admin](../report/core-gateway.md#21-신고문의공지도움말-46))를 따른다. Redis 사용 범위는 6장 저장소 행과 [core-gateway #210](../report/core-gateway.md#6-redis-사용-필요성과-postgresql-대체-비교-210). 무료 플랜 미션 일일 한도(P13, 무료 상품에서 추가 문제를 다시 켤 때만, #485)는 #210 결정에 따라 core `usage`의 `mission_daily_usage`(PostgreSQL)로 구현(#387, [core-gateway 13절](../report/core-gateway.md#13-주간-테마-프록시무료-하루-1개추가-문제-프리미엄-387))
