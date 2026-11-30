# 관리자 화면 AWS 인프라 비용: 설계 제안

- 상태: **제안(구현 여부 미정)**. 작성일 2026-11-30 (동섭). B 계정 이전(12/1 02시) 뒤 조회 가능 여부를 확인하고(7장), 8장의 열린 결정을 정한 다음 구현한다. 도입이 정해지면 `docs/design/`(api-spec 2.8·ERD 3.5·architecture 4.6)에 옮긴다.
- 대상: 동섭(인프라·결정), 리뷰어. 코드는 아직 없다.
- 표기: **[확인]** 은 2026-11-30 `develop`(9ce1f59e) 코드·문서에서 직접 본 사실, **[추정]** 은 AWS 문서·일반 동작을 근거로 한 것이라 B 계정에서 확인해야 하는 것.
- 관련: 정지 중 고정비와 SCP 차단 [infra 9.5](../report/infra.md#95-정지-중-고정비-축소-573-2026-11-12), 월 LLM 비용 [architecture 4.7](../design/architecture.md#월-llm-비용), AI 사용량 API [api-spec 2.8.2](../design/api-spec.md#282-ai-사용량-조회-43)

## 1. 목적과 범위

### 1.1 왜 필요한가

- 관리자 운영 화면(운영 홈·작업·큐·감사 이력·AI 사용량)은 실제 API에 연결돼 있지만 **AWS 인프라 비용은 어디에도 없다** [확인]. A 계정은 SCP가 `ce:GetCostAndUsage`를 막아 #573 때 서비스별 청구를 못 보고 공시 단가로 추정했다 [확인, infra 9.5].
- B 계정은 신규 가입 크레딧 200 USD로 12/8 발표까지 운영한다. 크레딧이 얼마나 남았는지, 어떤 서비스가 많이 쓰는지 운영자가 한 화면에서 봐야 축소·정지 판단을 제때 할 수 있다.
- 로그는 클러스터 밖으로 모으지 않고(infra 9.18.1), Langfuse(#379)는 배포하지 않았다. 비용을 볼 수 있는 곳은 지금 결제 콘솔뿐이다.

### 1.2 보여 줄 것

| 항목 | 내용 | 가능 여부 |
|---|---|---|
| 서비스별·일별 비용 | EKS·EC2·EC2 기타(NAT·EBS·EIP)·RDS·ELB·SageMaker·S3·ECR·Secrets Manager·CloudFront·VPC(공인 IPv4) 등 | Cost Explorer로 가능 [추정, 7장에서 확인] |
| 이번 달 누계 | 1일부터 어제까지 사용액(크레딧 차감 전) | 가능 [추정] |
| 예산 대비 비율 | 설정값 월 예산(USD) 대비 누계 % | 예산은 설정값이라 가능. 예측은 선택(3.3) |
| 크레딧 차감·잔액 | 이번 달·누적 크레딧 차감액, 잔액 | **차감액만 조건부**, 잔액은 API가 없어 추정치만(5.3) |

### 1.3 범위 밖

- GCP(Veo) 비용, OpenAI 비용(이미 AI 사용량 화면), RunPod 학습 비용
- 비용 경보(Grafana 규칙)·자동 축소. 경보는 Budgets 알림이 더 맞다(2.2)
- 계정 ID·결제 수단·청구서 PDF 노출. 화면에 계정 번호를 쓰지 않는다

### 1.4 기존 "AI 사용량" 화면과의 관계

| 구분 | AI 사용량 (`/admin/ai-usage`, 있음) | AWS 비용 (이 제안) |
|---|---|---|
| 원천 | core `llm_usage` (호출 이벤트마다 1행) [확인] | Cost Explorer 청구 데이터 |
| 단위 | 호출·토큰·지연, `costUsd`(OpenAI 단가 계산) | 서비스·사용 유형별 USD |
| 시점 | 수 초 지연 | 약 24시간 지연, 하루 1회 조회 |
| 날짜 기준 | KST 달력 일 [확인] | **UTC 날짜** (Cost Explorer 기준) |
| 별도 청구 | Veo·리포트 Gemma는 `externallyBilledCalls`로 건수만 센다 [확인, #764] | SageMaker 금액이 여기 나온다 |

- 리포트 Gemma(SageMaker `ml.g6e.xlarge` 엔드포인트 시간) 금액은 이 화면의 "Amazon SageMaker" 행이 채운다. 호출 건수는 계속 AI 사용량 화면에서 본다.
- **Veo는 GCP 청구라 AWS 비용으로 채워지지 않는다.** AI 사용량의 "별도 청구" 중 Veo 건수는 여전히 금액 없이 남는다(GCP 결제 콘솔).
- 두 화면 금액을 더해 "총 운영비"로 보여 주지 않는다. 날짜 기준(KST·UTC)과 지연이 달라 일별로 맞지 않는다. 화면에는 서로를 가리키는 안내 한 줄만 둔다.

## 2. 데이터 출처

### 2.1 Cost Explorer `GetCostAndUsage` (권장)

- 요금: 페이지가 있는 요청 **1건당 0.01 USD**. 데이터는 약 24시간 늦게 들어오고, 그달 금액은 다음 달 초까지 바뀔 수 있다.
- 엔드포인트는 `us-east-1`(`ce.us-east-1.amazonaws.com`) 하나다. 서울 리전 클러스터에서 NAT를 거쳐 나간다.
- 묶음: `GroupBy`는 최대 2개. `SERVICE` + `USAGE_TYPE`으로 받아야 "EC2 - Other" 안의 NAT·EBS·EIP를 나눌 수 있다.
- 크레딧: `RECORD_TYPE` 차원(`Usage`·`Credit`·`Tax`·`Refund` 등)으로 사용액과 크레딧 차감을 나눈다.

B 구조에서 조회 가능 여부를 정하는 것 [추정, 확인 전]:

| 조건 | 정하는 곳 | 막히면 |
|---|---|---|
| 작업 계정 453569741021은 관리 계정 482840608388(조직 o-1b8vksb8q5)의 멤버 계정 | - | - |
| SCP가 `ce:*`를 막지 않을 것 | 관리 계정 Organizations | `AccessDeniedException`(SCP 명시 거부). A에서 본 증상과 같다 |
| 멤버 계정의 Cost Explorer 접근 허용 | 관리 계정 Cost Management 기본 설정(연결 계정 접근) | 멤버 계정에서 조회 거부 |
| 멤버 계정에 크레딧·환불 표시 허용 | 관리 계정 기본 설정(연결 계정 환불·크레딧) | `Credit` 행이 안 보이고 사용액만 보임 |
| Cost Explorer 활성화 | 콘솔에서 한 번 열면 켜짐, 데이터 준비에 최대 24시간 | `DataUnavailableException` |
| 크레딧이 어느 계정에 붙었는지 | 가입한 계정(관리 계정일 수 있음)과 크레딧 공유 설정 | 멤버 계정에는 크레딧 차감이 0으로 보일 수 있음 |

멤버 계정에서 막혀도 관리 계정에서는 볼 수 있다. 다만 관리 계정 자격을 클러스터에 두는 것은 권하지 않는다(8장 D3).

### 2.2 대안

| 대안 | 장점 | 단점 | 판단 |
|---|---|---|---|
| **A. Cost Explorer API → DB 캐시 (3장)** | 서비스·일별·크레딧까지 한 번에. 하루 몇 센트 | 멤버 계정 권한에 달림. 24시간 지연 | 권장(조회 가능할 때) |
| B. Budgets API (`DescribeBudget`) | 조회 요금 없음 [추정]. 실제 누계·예측을 줌. 예산 80% 알림을 이메일로 보낼 수 있음 | 예산 1개 = 숫자 1개. 서비스별·일별 없음 | A가 안 되면 화면엔 누계·예측만. **알림 용도로는 A와 별개로 만들어 둘 만함** |
| C. CUR 2.0 / Data Exports → S3 + Athena | 가장 자세함(리소스 단위) | 내보내기는 관리 계정에서 설정하는 경우가 많고, 첫 파일까지 최대 24시간, Athena·Glue 구성 추가. 발표까지 1주라 과함 | 채택 안 함 |
| D. 콘솔 링크만 | 비용·코드 0. 권한 문제 없음(사람이 로그인) | 화면에서 숫자를 못 봄 | A·B 모두 안 되거나 구현하지 않기로 하면 이것 |
| E. CloudWatch `EstimatedCharges` | 지표라 Grafana에 붙일 수 있음 | `us-east-1`·결제 알림 켜기 필요, 통합 결제에선 관리 계정 쪽 지표 [추정]. 서비스별은 대략적 | 채택 안 함 |

## 3. 구조

### 3.1 어느 서비스가 조회하나: core (권장)

- core가 관리자 API·`PublicAuthFilter` 권한 검사·shedlock 스케줄러·`llm_usage` 집계를 이미 가진다 [확인]. 관리자 화면이 부르는 경로도 core뿐이다.
- 대안 비교
  - ai-service(boto3 있음): 관리자 API가 없고 core에 다시 프록시해야 한다.
  - 별도 CronJob이 core DB에 직접 쓰기: 서비스별 DB 소유 원칙(architecture 1.3)에 어긋난다.
- core에 새로 들어가는 것
  - AWS SDK for Java v2 `costexplorer` 모듈. core에는 지금 AWS SDK 의존성이 없다 [확인, `build.gradle.kts`].
  - core ServiceAccount(`core-service`)의 EKS Pod Identity 연결. 지금 core에는 연결이 없다 [확인, `infrastructure/eks/cluster.json`]. 이 프로젝트는 IRSA 대신 Pod Identity를 쓴다.
  - NetworkPolicy egress에 Pod Identity agent `169.254.170.23/32:80`. core egress는 443을 외부로 열어 두었지만 `169.254.0.0/16`은 막혀 있다 [확인, `environments/prod/core-service.json`]. 다른 서비스와 같은 칸을 더한다(ai-service.json 216~229행).
  - 설정 `app.aws-cost.enabled`(기본 `false`). local·kind·E2E는 꺼 두고, 꺼져 있으면 스케줄러가 돌지 않고 API는 `NOT_CONFIGURED`를 준다.

### 3.2 IAM 역할과 최소 권한

- 역할 이름(안): `sagomungchi-<env>-core-cost-read-role`, 신뢰 정책은 기존 Pod Identity 역할과 같은 `pods.eks.amazonaws.com`. 정의는 `infrastructure/aws/iam/`과 `demo-stack.json` `iamRoles`에 다른 역할처럼 더한다.
- 권한

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["ce:GetCostAndUsage"],
      "Resource": "*"
    }
  ]
}
```

- 예측을 넣으면(8장 D5) `ce:GetCostForecast`, Budgets로 바꾸면 `budgets:ViewBudget`만 더한다. Cost Explorer 액션은 리소스 수준 제한이 없어 `Resource: "*"`다.
- 쓰기 권한(`ce:Create*`·`budgets:Modify*`)과 `aws-portal:*`·`billing:*`은 주지 않는다.

### 3.3 흐름

```text
[core AwsCostScheduler]  매일 10:30 KST (01:30 UTC, 전날 UTC 데이터가 대부분 들어온 뒤)
   @Scheduled + @SchedulerLock(name = "core-aws-cost-fetch", lockAtMostFor = "PT10M", lockAtLeastFor = "PT1M")
   1) 호출 상한 확인(aws_cost_fetch에서 오늘·이번 달 요청 수) → 넘으면 SKIPPED_CAP 기록하고 끝
   2) GetCostAndUsage  이번 달 1일 ~ 오늘(UTC), DAILY, UnblendedCost,
        Filter RECORD_TYPE = Usage, GroupBy SERVICE + USAGE_TYPE   (페이지마다 1건)
   3) GetCostAndUsage  이번 달 1일 ~ 오늘, MONTHLY, GroupBy RECORD_TYPE   (크레딧·세금 분리, 1건)
   4) 매달 1~3일에는 지난달 전체를 한 번 더 받아 확정값으로 덮어씀
   5) 한 트랜잭션으로 aws_cost_daily(그 기간 행 교체)·aws_cost_month upsert, aws_cost_fetch 결과 기록
        ↓
[GET /api/v1/admin/aws-cost/...]  DB만 읽는다. 화면 조회가 AWS를 부르지 않는다
        ↓
[web 서비스 운영 > AWS 비용]
```

- 같은 기간을 매번 통째로 다시 받아 바꾼다. 어제 이전 금액도 늦게 바뀌므로 증분 합산을 하지 않는다.
- 기존 스케줄러 패턴(`MemoryBookReadReminderScheduler`: `@Scheduled(zone = "Asia/Seoul")` + `@SchedulerLock` + `LockAssert.assertLocked()`)과 `shedlock` 테이블을 그대로 쓴다 [확인]. 잠금 이름은 `core-aws-cost-fetch`.
- AWS 호출은 트랜잭션 밖에서 하고, 결과를 다 받은 뒤 DB 트랜잭션을 연다. 도중 실패면 DB를 바꾸지 않는다(이전 성공값 유지).
- 수동 새로고침은 1차에 넣지 않는다(8장 D6). 넣는다면 `POST /admin/aws-cost/refresh`, 1시간 1회, 감사 기록, 같은 상한에 포함.

### 3.4 호출 수 상한과 월 비용

| 경우 | 요청 수 | 월 비용 |
|---|---|---|
| 평소 하루 (2번: 1~2페이지, 3번: 1) | 2~3건 | 31일 × 3 = 93건 → **약 0.93 USD** |
| 월초 1~3일 지난달 재조회 | +2~3건 × 3일 | +약 0.09 USD |
| 예측 넣을 때 (`GetCostForecast` 하루 1건) | +1건 | +약 0.31 USD |
| 최악 (재시도 포함) | 상한으로 묶음 | 아래 상한 이내 |

- 상한(설정값): **하루 10건, 한 달 150건(1.5 USD)**. 페이지를 넘길 때마다 1건으로 센다. 상한에 닿으면 그날은 중단하고 `SKIPPED_CAP`.
- 실패 재시도는 하지 않는다. 다음 날 정기 실행이 다시 받는다(하루 지연은 원래 있는 지연이라 손해가 작다).
- 페이지 수는 사용 유형 수에 달려 있다 [추정]. 확인 단계(7장)에서 실제 페이지 수를 보고 상한을 고친다.
- 7장 확인 명령 1~2회(0.01~0.02 USD)는 별도.

## 4. 초안

### 4.1 테이블 (core_db, 구현 시점의 다음 Flyway 번호. 11/30 기준 마지막은 V61)

```sql
-- 조회 실행 기록: 상한 계산·화면의 "마지막 조회" 표시
create table aws_cost_fetch (
    id              uuid          primary key,
    started_at      timestamptz   not null,
    finished_at     timestamptz,
    status          varchar(16)   not null,          -- SUCCESS·DENIED·NOT_READY·FAILED·SKIPPED_CAP
    request_count   int           not null,          -- 실제로 보낸 페이지 요청 수
    period_start    date          not null,
    period_end      date          not null,          -- 끝 날짜 미포함(Cost Explorer와 같음)
    error_code      varchar(64)                       -- AWS 예외 이름만. 메시지 원문은 넣지 않음
);
create index ix_aws_cost_fetch_started on aws_cost_fetch (started_at);

-- UTC 날짜 × 서비스 × 사용 유형, 크레딧 차감 전 사용액
create table aws_cost_daily (
    usage_date      date          not null,          -- Cost Explorer 기준 UTC 날짜
    service         varchar(128)  not null,          -- 예: 'Amazon Relational Database Service'
    usage_type      varchar(128)  not null,          -- 예: 'APN2-NatGateway-Hours'
    category        varchar(32)   not null,          -- 화면 분류(아래 표), 서버가 정함
    amount_usd      numeric(14,6) not null,
    estimated       boolean       not null,          -- Cost Explorer Estimated 표시
    fetch_id        uuid          not null references aws_cost_fetch(id),
    primary key (usage_date, service, usage_type)
);
create index ix_aws_cost_daily_category on aws_cost_daily (usage_date, category);

-- 달(UTC 달력) 단위 요약: 사용액·크레딧·세금
create table aws_cost_month (
    month           date          primary key,       -- 그달 1일
    usage_usd       numeric(14,6) not null,          -- RECORD_TYPE = Usage
    credit_usd      numeric(14,6),                   -- RECORD_TYPE = Credit (음수 그대로), 안 보이면 null
    other_usd       numeric(14,6) not null,          -- Tax·Refund 등 나머지 합
    forecast_usd    numeric(14,6),                   -- 예측 넣을 때만
    fetch_id        uuid          not null references aws_cost_fetch(id)
);
```

- 화면 분류 `category`(서버 고정 규칙, 사용 유형 문자열로 나눔)

| category | 규칙 |
|---|---|
| `EKS` | 서비스 `Amazon Elastic Container Service for Kubernetes` |
| `EC2` | `Amazon Elastic Compute Cloud - Compute` |
| `NAT` | `EC2 - Other` 중 사용 유형에 `NatGateway` |
| `EBS` | `EC2 - Other` 중 `EBS:` |
| `PUBLIC_IP` | 사용 유형에 `PublicIPv4`(서비스 `Amazon Virtual Private Cloud` 포함) |
| `RDS` | `Amazon Relational Database Service` |
| `ALB` | `Elastic Load Balancing` |
| `SAGEMAKER` | `Amazon SageMaker` |
| `S3` | `Amazon Simple Storage Service` |
| `OTHER` | 나머지(ECR·Secrets Manager·CloudFront·KMS·CloudWatch·데이터 전송 등). 화면에서 서비스 이름으로 펼침 |

- 서비스 이름은 Cost Explorer가 돌려준 문자열을 그대로 저장한다 [추정: 이름은 7장 확인 결과로 고친다]. 규칙에 안 맞으면 `OTHER`로 떨어지므로 금액이 빠지지는 않는다.
- 학생·사용자 정보는 없다. 보관은 13개월(지난 행 삭제는 같은 스케줄러가 한 달에 한 번).

### 4.2 API (core, `/api/v1/admin`, SERVICE_OPS)

권한은 `PublicAuthFilter.permission()`의 기본값이 `SERVICE_OPS`라 새 경로를 따로 등록하지 않아도 된다 [확인]. 웹 메뉴도 `can('SERVICE_OPS')`(기존 `hasPermission`)로 보인다.

**`GET /api/v1/admin/aws-cost/summary`**: 이번 달 요약

```json
{
  "status": "OK",
  "lastSuccessAt": "2026-12-03T01:31:12Z",
  "lastAttempt": { "at": "2026-12-03T01:31:10Z", "status": "SUCCESS", "errorCode": null },
  "month": "2026-12",
  "dataThrough": "2026-12-02",
  "usageUsd": "41.27",
  "creditUsd": "-41.27",
  "netUsd": "0.00",
  "forecastUsd": null,
  "budget": { "monthlyUsd": "150.00", "usedRatio": 0.275 },
  "credit": { "totalUsd": "200.00", "appliedToDateUsd": "63.10", "remainingEstimateUsd": "136.90", "visible": true },
  "currency": "USD"
}
```

- `status`: `OK`·`STALE`(마지막 성공이 36시간 넘음)·`DENIED`·`NOT_READY`·`FAILED`·`NOT_CONFIGURED`. 오류여도 HTTP는 200이고 이전 성공값이 있으면 함께 준다(5.1).
- 금액은 문자열 소수(`costUsd`와 달리 반올림 없이 소수 둘째 자리 문자열). 값이 없으면 `null`, 0으로 바꾸지 않는다(AI 사용량 규칙과 같음).
- `budget.monthlyUsd`·`credit.totalUsd`는 설정값(`app.aws-cost.monthly-budget-usd`·`app.aws-cost.credit-total-usd`·`app.aws-cost.credit-start`). 설정이 없으면 그 객체는 `null`.
- `credit.visible = false`면 `Credit` 행을 못 받은 것이라 `appliedToDateUsd`·`remainingEstimateUsd`는 `null`.

**`GET /api/v1/admin/aws-cost?from&to&groupBy`**: 기간 집계

- `from`·`to`: ISO 날짜, **UTC 기준** 양 끝 포함, 최대 93일. 범위 오류는 400 `VALIDATION_FAILED`(AI 사용량 규칙과 같음).
- `groupBy`: `CATEGORY`(기본)·`SERVICE`·`DAY`. 다른 값은 400.
- 응답

```json
{
  "period": { "from": "2026-12-01", "to": "2026-12-02" },
  "groupBy": "CATEGORY",
  "dateBasis": "UTC",
  "items": [
    { "key": "EKS", "amountUsd": "4.80", "estimated": true, "share": 0.116 },
    { "key": "NAT", "amountUsd": "3.10", "estimated": true, "share": 0.075 }
  ],
  "totalUsd": "41.27",
  "lastSuccessAt": "2026-12-03T01:31:12Z"
}
```

- `items`는 금액 내림차순(`DAY`는 날짜 오름차순). 금액이 0인 묶음은 뺀다. 크레딧 차감 전 사용액만 다룬다.
- OpenAPI(`contracts/openapi/core-service.yaml`)에는 구현 PR에서 `AdminAwsCost` 태그로 넣는다.

### 4.3 화면 와이어 (기존 AI 사용량 화면 재사용)

- 메뉴: 서비스 운영 그룹 "AI 사용량" 다음에 "AWS 비용"(`/admin/aws-cost`), 표시 조건 `can('SERVICE_OPS')` [확인, `AdminWorkspace.tsx` 56행 목록에 한 칸 추가].
- 구성은 `AdminOperations.tsx`의 `Usage`와 같다: 기간 선택 → `ad-data-toolbar`(제목·설명·묶음 기준 select) → `TableScroll` 표 → `ad-list-footer`.

```text
┌ AWS 비용 ─────────────────────────────────────────────────────┐
│ [이번 달 사용액]   [예산 대비]        [크레딧 차감]   [마지막 조회] │
│  41.27 USD        27.5% / 150 USD    63.10 USD 누적   12/3 10:31  │
│  12/2까지(UTC)    ███░░░░░░░         남은 추정 136.90  성공        │
├───────────────────────────────────────────────────────────────┤
│ 분류별 비용                         묶음 기준 [분류 ▼] 기간 [이번 달 ▼] │
│ 청구 데이터는 약 하루 늦고, 날짜는 UTC 기준입니다. 월초 금액은 바뀔 수 있습니다. │
│ ┌────────────┬───────────┬──────┐                              │
│ │ 분류        │ 금액(USD)  │ 비율  │                              │
│ │ RDS        │ 12.40 추정 │ 30%  │                              │
│ │ EKS        │  4.80 추정 │ 12%  │                              │
│ │ NAT        │  3.10 추정 │  8%  │                              │
│ │ SageMaker  │  ...      │      │                              │
│ │ 기타 ▸      │  ...      │      │  ← 펼치면 서비스 이름별           │
│ └────────────┴───────────┴──────┘                              │
│ 실제 조회 기간 2026-12-01 ~ 2026-12-02 · 결제 콘솔에서 확정 금액 보기 ↗ │
└───────────────────────────────────────────────────────────────┘
```

- 카드 4개는 운영 홈 카드 스타일을 쓴다. 예산 대비는 80% 이상이면 경고 색(월 LLM 예산 80% 경보와 같은 기준).
- 상태별 표시: `DENIED` "이 계정은 비용 조회 권한이 없습니다. 결제 콘솔에서 확인하세요" + 콘솔 링크, `NOT_READY` "비용 데이터 준비 중(최대 24시간)", `STALE`·`FAILED` 표 위에 "마지막 성공 ○○ 기준" 배지, `NOT_CONFIGURED` 메뉴 자체를 숨기지 않고 안내만.
- AI 사용량 화면의 "별도 청구 N건" 옆에 "SageMaker 금액은 AWS 비용 화면" 링크 한 줄. Veo는 "GCP 별도 청구"로 남긴다.
- MSW 목업(`mocks/handlers/admin.ts`)과 고정 데이터(`mocks/fixtures/admin/awsCost.ts`)를 AI 사용량처럼 둔다.

## 5. 실패·단위·한계

### 5.1 실패와 권한 없음

| AWS 응답 | `aws_cost_fetch.status` | 화면 | 다음 동작 |
|---|---|---|---|
| 성공 | `SUCCESS` | 값 표시 | - |
| `AccessDeniedException` (IAM·SCP·연결 계정 접근 거부) | `DENIED` | 권한 없음 안내 + 콘솔 링크 | 매일 1건만 다시 시도(설정으로 끌 수 있음) |
| `DataUnavailableException` | `NOT_READY` | 준비 중 | 다음 날 |
| `LimitExceededException`·`RequestChangedException`·시간 초과·네트워크 | `FAILED` | 이전 값 + 실패 배지 | 재시도 없이 다음 날 |
| 상한 도달 | `SKIPPED_CAP` | 이전 값 | 다음 날(월 상한이면 다음 달) |

- `error_code`에는 예외 클래스 이름만 저장한다. AWS 메시지 원문에는 계정 ID·역할 ARN이 들어 있어 DB·API·로그에 남기지 않는다.
- 연속 3일 `DENIED`·`FAILED`면 Grafana 경보를 붙일 수 있지만 1차 범위 밖이다. core OTel 카운터 `aws.cost.fetch`(속성 `status`)만 낸다.
- 조회 실패가 관리자 화면의 다른 기능(운영 홈 등)을 막지 않는다. 요약은 운영 홈 `/admin/overview`에 넣지 않고 전용 화면에만 둔다.

### 5.2 금액 단위

- 모두 **USD**, `UnblendedCost`. B는 신규 단일 사용이라 Blended와 차이가 없다 [추정].
- 원화 환산은 1차에 하지 않는다(8장 D4). 하려면 설정값 고정 환율로 "약 ○○원(참고, 1 USD = ○○원 기준)"을 보조로만 보이고, 실시간 환율 API는 부르지 않는다. 카드 결제 원화 청구액과 같지 않다는 안내를 붙인다.
- 반올림은 화면에서만 소수 둘째 자리. DB는 `numeric(14,6)` 그대로.

### 5.3 크레딧 표시의 한계

- 크레딧 **잔액을 주는 공개 API는 없다** [추정]. 화면의 잔액은 `설정한 총액 − Cost Explorer Credit 누적 차감`으로 계산한 추정치이고 "추정"으로 표시한다.
- 맞지 않을 수 있는 경우: 크레딧이 관리 계정에 붙어 조직 안 다른 계정에도 쓰임, 크레딧 종류별 적용 제외 서비스, 만료일, 월말 확정 전 차감 지연, 멤버 계정에 크레딧이 안 보이는 설정(2.1).
- 그래서 카드 문구는 "크레딧 차감 63.10 USD(누적) · 남은 추정 136.90 USD"로 하고, 결제 콘솔 "크레딧" 페이지 링크를 같이 둔다. 확정값은 콘솔이다.
- 신규 계정 크레딧 조건(무료 플랜·유료 플랜, 기간)은 B 가입 때의 조건을 따른다. 이 문서는 200 USD 총액만 설정값으로 받는다.

## 6. 구현 규모 (참고)

| 부분 | 내용 | 규모 |
|---|---|---|
| core | SDK 의존성, `cost` 패키지(client·scheduler·service·controller), migration, 설정, 시험(가짜 클라이언트로 성공·거부·상한·페이지) | 약 1일 |
| infra | IAM 역할·정책, Pod Identity 연결(B `cluster.json`), core NetworkPolicy egress 한 칸, prod values 설정·`enabled=true` | 약 0.5일 |
| web | 메뉴·화면·목업·시험 | 약 0.5일 |
| 문서 | api-spec 2.8·ERD 3.5·architecture 4.6 반영, OpenAPI | 약 0.3일 |

kind·local에서는 AWS를 부르지 않으므로 가짜 클라이언트로만 시험한다. 실제 호출은 B prod에서 첫 실행 1번으로 본다.

## 7. 확인 절차 (B 이전 뒤, 동섭이 직접)

이 문서 작성 세션은 아래 명령을 실행하지 않았다. 호출 1건마다 0.01 USD가 든다.

1. 결제 콘솔에서 B 작업 계정으로 Cost Explorer를 한 번 연다(처음이면 켜지고 데이터 준비에 최대 24시간).
2. 사용 데이터가 하루 이상 쌓인 뒤 작업 계정 프로필로 1회 조회한다(끝 날짜는 포함 안 됨).

```powershell
aws ce get-cost-and-usage --profile sagomungchi-b --region us-east-1 --time-period Start=2026-12-01,End=2026-12-03 --granularity DAILY --metrics UnblendedCost --group-by Type=DIMENSION,Key=SERVICE
```

3. 결과를 이렇게 읽는다.

| 결과 | 뜻 | 다음 |
|---|---|---|
| `ResultsByTime`에 서비스별 금액 | 멤버 계정에서 조회 가능 | 2번 명령(크레딧)으로 넘어감 |
| `AccessDeniedException` + SCP 문구 | 조직 SCP가 막음(A와 같음) | 관리 계정에서 SCP 확인. 못 풀면 대안 B·D |
| `AccessDeniedException` + 다른 문구 | 연결 계정 접근 꺼짐 또는 IAM 권한 | 관리 계정 Cost Management 기본 설정 확인 |
| `DataUnavailableException` | 아직 준비 중 | 하루 뒤 다시 1회 |

4. (조회 가능할 때만) 크레딧이 보이는지 1회 더 본다.

```powershell
aws ce get-cost-and-usage --profile sagomungchi-b --region us-east-1 --time-period Start=2026-12-01,End=2026-12-03 --granularity MONTHLY --metrics UnblendedCost --group-by Type=DIMENSION,Key=RECORD_TYPE
```

- `Credit` 그룹이 음수로 나오면 크레딧 차감 표시 가능. 없으면 크레딧이 관리 계정에 붙었거나 표시가 꺼진 것이다(5.3).

5. 기록: 결과 종류(성공·거부 문구 요지·준비 중), 페이지 수(`NextPageToken` 유무), 나온 서비스 이름 목록을 이 문서 9장에 적는다. 계정 ID·ARN·금액 원문은 적지 않는다.

## 8. 열린 결정 (동섭)

| # | 정할 것 | 선택지 | 권장 |
|---|---|---|---|
| D1 | 구현할지 | 구현 / 콘솔 링크만(대안 D) / 하지 않음 | 7장 결과가 "조회 가능"이면 구현, 아니면 대안 D(링크 한 줄) |
| D2 | 언제 | 12/8 발표 전(12/2~12/4) / 발표 뒤 | 발표 전 구현은 12/4까지 끝날 때만. 이번 주 우선 작업(B 안정화·시연 준비)과 겹치면 발표 뒤 |
| D3 | 멤버 계정에서 막힐 때 관리 계정 자격을 쓸지 | 관리 계정 읽기 역할을 작업 계정에서 assume / 쓰지 않음 | 쓰지 않음(관리 계정 자격을 클러스터에 두지 않음) |
| D4 | 원화 환산 | 안 함 / 고정 환율 참고 표시 | 안 함(USD만, 크레딧도 USD) |
| D5 | 예측(`GetCostForecast`) | 넣음(+월 0.3 USD) / 안 넣음 | 안 넣음. 크레딧 소진 시점은 일평균 × 남은 날로 화면에서 계산해 "추정"으로 표시 |
| D6 | 수동 새로고침 | 1차에 넣음 / 안 넣음 | 안 넣음(데이터가 하루 늦어 새로고침 이득이 작음) |
| D7 | 크레딧 카드 | 차감·남은 추정 표시 / 차감만 / 안 보임 | 7장 4번에서 `Credit`이 보이면 차감·남은 추정, 아니면 카드 숨기고 콘솔 링크 |
| D8 | 월 예산 값 | 설정값으로 정함 | 크레딧 200 USD를 남은 운영 기간으로 나눈 값(예: 12월 150 USD) |
| D9 | Budgets 알림 | 별도로 만듦 / 안 만듦 | 화면과 별개로 Budgets 예산 1개 + 80%·100% 이메일 알림(콘솔에서 동섭 직접, 비용 없음 [추정]) |

## 9. 확인 기록

(7장 결과를 여기에 적는다. 2026-11-30 현재 미확인.)
