<div align="center">

# 사고뭉치

**초등학생이 이유를 쓰고, AI의 되묻기를 받아 생각을 보완하는 학습 플랫폼**

SK Networks Family AI Camp 34기 · 최종 프로젝트 3팀

[서비스 열기](https://www.sagomungchi.co.kr/) · [발표 자료 v0.2.0 (PDF)][slides] · [추억 그림책 읽기][book]

[한 주의 사용 흐름](#experience) · [시스템 구조](#architecture) · [AI 평가](#models) · [서비스 검증](#service-qa) · [로컬 실행](#getting-started) · [팀과 자료](#team-docs)

</div>

<a id="overview"></a>

## 왜 생각의 과정을 기록하나요?

보호자가 완성된 글 한 편을 읽으면 아이의 결론은 알 수 있습니다. 하지만 어디에서 망설였고 어떤 질문을 듣고 마음을 바꿨는지는 물어보기 어렵습니다. 사고뭉치는 초등 3–6학년 학생이 **첫 답 → 되묻기 → 보완 답 → 돌아보기**를 남기도록 설계했습니다. 보호자는 그 기록을 리포트에서 읽고, 궁금한 대목을 분석 에이전트에 물을 수 있습니다. AI Camp의 공통 과제인 **대화형 데이터 기반 분석 에이전트 및 자동 리포팅**을 가정의 학습 대화에 적용한 프로젝트입니다. [프로젝트 기획서][plan]

**예를 들어, 마을 빨래터 안내문에는 어떤 말을 써야 할까요?** 학생은 처음에 다른 마을 사람도 읽을 수 있게 표준어를 쓰자고 답합니다. 뭉치가 마을말을 쓰자는 친구에게 어떻게 답할지 묻자, 학생은 **큰 안내는 표준어로 쓰고 아래에 마을말 인사를 한 줄 넣자**고 보완합니다. 아래는 그 과정이 한 장에 담긴 보호자용 그림책입니다.

[![추억 그림책 화요일 펼침면. 왼쪽에는 마을 빨래터 장면과 대사가, 오른쪽에는 오늘의 질문과 학생의 첫 답·되묻기·보완 답이 담겨 있습니다.](docs/assets/readme/memory-book-tuesday.jpg)][book]

팀이 만든 가상 회차 **〈바닷가에 남은 종이배 단서〉**의 8쪽 중 3쪽입니다. 이미지를 누르면 이야기의 시작부터 가족이 함께 답하는 저녁 질문까지 읽을 수 있습니다. [그림책 전체 보기][book]

<a id="experience"></a>

## 한 주의 테마를 만드는 사람부터 읽는 사람까지

월요일에 시작한 사건이 금요일의 큰 질문으로 이어집니다. 학생은 국어 서술·논술과 수학 풀이 과정에서 **분석하기 · 따져 보기 · 새로 만들기 · 문제 해결하기 · 돌아보기**를 연습합니다. 아래는 2026년 12월 3일 [개발 통합본][baseline] 기준입니다.

| 누가 | 어디에서 | 무엇을 해 볼 수 있나요? |
|---|---|---|
| 관리자 | 주간 테마 검수 → 게시 관리 | AI가 만든 이야기와 요일별 미션이 같은 사건을 다루는지 읽습니다. 장면·영상 후보를 비교하고, 다시 생성할 부분을 골라 채택한 버전을 편성·게시합니다. |
| 학생 | 오늘의 장면 → 답 쓰기 → 돌아보기 | 월~금에 한 문제씩 열립니다. 뭉치는 학생이 쓴 문장에서 한 걸음 더 생각할 질문을 건넵니다. 학생은 답을 보완한 뒤 정답·예시를 확인하고, 모아 둔 단서로 주간 테마의 결말을 찾습니다. |
| 학생 | 내 방 → 추억 앨범 | 참여로 모은 포인트로 방을 꾸미고, 지난 테마를 기간이나 기억나는 말로 찾아 그때 쓴 답을 다시 읽습니다. |
| 보호자 | 리포트 → 기록에 물어보기 | 일일 리포트에서 첫 답과 보완 답을 읽고, 분석 대화에서 “이번 주에 어떤 이유를 덧붙였어?”처럼 질문합니다. 답에 붙은 근거를 누르면 인용된 원문을 확인할 수 있습니다. |
| 보호자 | 추억 그림책 책장 | 자녀가 기념 액자를 받은 지난 회차의 장면과 답을 한 권의 PDF로 엽니다. 함께 읽은 뒤에는 책장에 읽은 날짜를 남깁니다. |
| 관리자 | 신고 검토 → 판정 정정 · 모델 관리 | 신고된 답과 원판정을 확인하고 정정 이력을 남깁니다. 모델·프롬프트의 평가 결과를 검토해 적용 범위를 승인하고 사용량을 살펴봅니다. |

**이용 범위.** 무료로 주간 테마 다섯 문제와 일일 리포트, 주간 리포트의 수치를 이용할 수 있습니다. 프리미엄 상품은 자녀 한 명당 월 14,900원으로 설계했고, 추가 미션·기록에 물어보기·주간 리포트 설명·추억 그림책 발급을 포함합니다. 프로젝트의 결제·구독·환불 연동은 토스페이먼츠 테스트 환경 기준입니다. [기능·상품 정책][policy]

<details>
<summary>실제 학습 화면에서 첫 답과 되묻기 보기</summary>

| 학생이 처음 쓴 풀이 | 뭉치가 되묻는 장면 |
|---|---|
| ![사다리꼴 넓이 문제에 풀이 과정을 적은 화면](docs/report/evidence/issue803-kind-20261119/01-first-answer.jpg) | ![학생의 풀이를 다시 보여주고 계산 이유를 묻는 화면](docs/report/evidence/issue803-kind-20261119/02-followup.jpg) |

2026년 11월 19일 팀의 로컬 Kubernetes(kind)에서 시험용 자녀로 촬영했습니다. 같은 시도의 첫 답·보완 답이 학습 DB를 거쳐 보호자의 일일 리포트에 연결된 과정도 기록했습니다. [화면·저장 결과](docs/report/learning.md#424-kind-확인-2026-11-19)

</details>

<a id="trust"></a>

### 누가 학생의 글을 볼 수 있나요?

자녀와 연결된 보호자는 현재 법정대리인 동의서에 동의하면 아이의 답과 돌아보기를 읽을 수 있습니다. 학생도 첫 사용 안내에서 이 내용을 확인합니다. **생각 메모는 학생만 읽습니다.** 친구에게 답을 보여 주려면 별도의 보호자 선택 동의와 학생의 커뮤니티 공개 설정이 모두 필요합니다. 같은 미션을 마친 학생끼리 정해진 네 가지 반응을 주고받습니다. [보호자 열람 정책][consent] · [커뮤니티 공개 범위][policy]

<a id="architecture"></a>

## 학습 기록이 AI 답변과 리포트가 되기까지

웹 요청은 `core-service`로 들어옵니다. 학생 답변의 판정과 보호자의 분석 대화는 HTTP로 요청하고 SSE로 진행 상태나 결과를 전합니다. 시간이 오래 걸리는 리포트·그림책은 RabbitMQ로 작업을 보내고 완성되면 알립니다. 계정·학습·리포트는 각각 별도의 DB를 소유합니다. [서비스 간 시퀀스](docs/design/sequence-diagram.md)

```mermaid
flowchart LR
  Web["학생 · 보호자 · 관리자 웹"] --> Core["core-service"]
  Core -->|미션과 답변| Learn["learning-service"]
  Learn -->|판정과 되묻기| AI["ai-service"]
  AI -->|조건부 글 점수 교차 확인| Score["scoring-service"]
  Core -->|분석 대화| AI
  AI -->|근거 조회| Learn
  Core -->|생성 요청| Q["RabbitMQ"]
  Q --> Report["report-service / worker"]
  Report -->|기간별 학습 기록| Learn
  Report -->|주간 서술 요청| AI
  Report -->|PDF 저장| Files["S3 / MinIO"]
```

<a id="tech-stack"></a>
<a id="pipelines"></a>

| 구성 | 기술 | 이 프로젝트에서 맡은 일 |
|---|---|---|
| [웹](frontend/web) | React · TypeScript · Vite · TanStack Query | 학생·보호자·관리자 화면, 답변 초안 저장, 판정·상담 진행 상태 표시 |
| [core](backend/core-service) | Kotlin · Spring Boot · MyBatis · Redis | 로그인·동의·기기 연결, 이용권 확인, 분석 대화와 근거 저장, 알림 |
| [learning](backend/learning-service) | Kotlin · Spring Boot · PostgreSQL · pgvector | 미션·기준표, 버전별 답변·되묻기·돌아보기 보존, 과거 테마 검색 |
| [ai](backend/ai-service) | Python · FastAPI · LangGraph | 답변에서 근거 구절 추출, 보호자 질문에 맞는 기록 조회, 생성된 수치·인용 대조 |
| [scoring](backend/scoring-service) | PyTorch · KLUE/RoBERTa | 승인된 학년·입력 형식에서 M2 서술·논술 점수 추론 |
| [report](backend/report-service) | Python · RabbitMQ · Jinja2 · Playwright | 일일·주간 리포트와 그림책 생성, 파일 저장, 실패 작업 재처리 |

### AI가 쓰는 부분과 사람이 결정하는 부분

- **콘텐츠를 만들 때** 생성 모델이 학년별 이야기·문제·그림·영상 초안을 만듭니다. 자동 검사가 형식, 단서와 문제의 연결, 정답 노출을 점검하고 콘텐츠 관리자가 장면을 선택해 게시합니다. [테마 생성과 검수](docs/report/ai.md)
- **학생이 답할 때** 규칙으로 채점할 수 있는 선택·순서·분류는 코드가 처리합니다. 서술·논술에서는 LLM이 기준표 요소의 근거 구절을 찾고 코드가 원문과 대조합니다. 근거가 부족하면 판정을 보류합니다. 조건을 충족한 초5·6 답변은 M2로 교차 확인합니다. 표현 필터는 KoELECTRA-small과 단어 목록을 조합합니다. [판정 근거](docs/report/ai.md) · [표현 필터](ml/tox/README.md)
- **보호자가 질문할 때** LangGraph 에이전트가 질문 유형을 정하고, 선택한 자녀·기간의 기록을 조회합니다. “질문을 받고 뭐가 달라졌어?”라고 물으면 되묻기를 받은 활동과 답을 보완한 활동을 집계합니다. 에이전트가 작성한 답의 숫자와 인용을 그 기록에 대조하고 근거를 함께 돌려줍니다. [분석 대화와 지표](docs/report/ai.md)
- **리포트를 발행할 때** 매일 자정에는 전날의 답과 되묻기를 템플릿으로 정리합니다. 월요일 자정에는 지난주 기록을 집계합니다. 예를 들어 ‘처음 답 충족률’은 첫 답에서 확인된 필수 요소 수를 기준표의 필수 요소 수로 나눕니다. 프리미엄 주간 리포트의 서술·저녁 질문·대표 답변 설명은 SageMaker의 Gemma가 작성합니다. 대표 답변 설명이 검사를 통과하지 못하면 해당 설명을 제외하고 발행합니다. [리포트 집계·발행](docs/report/report.md) · [설명 모델 학습·서빙](ml/sllm/README.md)

<a id="models"></a>

## AI 모델을 어떻게 만들고 평가했나요?

M2와 리포트용 Gemma는 같은 글에서 서로 다른 것을 배웁니다. M2는 AI Hub 서술형(71818)·에세이(545)의 **전문가 점수**로 글의 항목별 점수를 예측합니다. Gemma 4 26B-A4B는 서술형(71818)·논술형(71819)의 **전문가가 그 점수를 준 이유**를 학습합니다. 팀은 이유 문장을 외부 API로 보내지 않고 LoRA로 모델을 조정했습니다. 학습 8,000건과 검증 200건은 각각 서술·논술을 절반씩 구성했습니다. [M2 학습](ml/m2/README.md) · [자체 sLLM 개발·평가 보고서][sllm-final]

| 검증 질문 | 측정 결과 | 평가 조건과 남은 한계 |
|---|---|---|
| AI의 판정은 사람의 판정과 얼마나 일치했나? | 사람–AI 가중 카파(QWK) **0.792**. 사람끼리는 **0.809** | 초5 미션 5개 × 팀 제작 예시 답안 20개. 두 팀원이 독립 판정했습니다. `judge@2` · `gpt-6-luna` 실제 API 1회 평가에서 AI 보류 12건을 뺀 88건이 사람–AI 비교 대상입니다. 사람 간 비교는 100건입니다. [평가 자료](evaluation/datasets/judgment/README.md) · [결과 원본](evaluation/results/judgment/judgment-p11@1__judge@2__gpt-6-luna.json) |
| “지난주에 했던 것”을 물으면 해당 기간의 기록을 찾았나? | 기간 밖 회차가 섞인 질문 **13/120 → 0/120**. 관련 기록이 있는 82문항의 **Recall@3 0.626 → 0.984** | 가상 학생 6명·검색 문서 780건. 같은 질문으로 기간 처리 변경 전후를 비교했습니다. 정답표는 Claude가 검토했고, 질의 변환과 임베딩에는 실제 API를 사용했습니다. 변경 후 1회 측정의 p95는 **3.711초**로 목표 2초를 넘었습니다. [변경 전](evaluation/results/memory/memory@2__pc-1121-hybrid.json) · [변경 후](evaluation/results/memory/memory@2__pc-1123-hybrid.json) · [측정 조건](docs/report/retention-expansion.md) |
| Gemma가 원문에 근거한 설명을 정해진 형식으로 썼나? | 같은 가상 글 1편을 모델별로 15회 생성했을 때 상세 설명 규칙 통과 **기반 모델 8/15 → LoRA 14/15** | 지연 중앙값은 5.14초 → 5.69초였습니다. 별도 사람 검수에서는 팀원 1명이 설명 50건을 읽고, 문제 속 인물의 말을 학생 주장으로 돌리거나 이미 고친 부분을 다시 지적한 사례를 추적했습니다. [모델 비교](ml/sllm/README.md) · [출력 검수 기록][review] |

<a id="63-m2-평가-결과와-해석"></a>

### M2 글 점수와 새로운 주제

전문가 평균 점수와 M2 예측 점수 사이의 **Pearson 상관**입니다. 학습한 주제의 새 글에서 얻은 수치와, 주제 자체를 학습에서 뺀 평가를 함께 제시합니다.

| 평가 글 | 서술형 3.0 설정 | 논술형 3.1 설정 |
|---|---:|---:|
| 학습한 주제의 새로운 글 | 0.685 (4,000편) | 0.700 (5,883편) |
| 처음 보는 주제 | 0.538 (3개 분할 평균) | 0.452 (분할 3회 평균) |

두 유형 모두 처음 보는 주제에서 상관이 낮았습니다. 위 실험들이 측정한 것은 판정 일치도, 검색 성능, 글 점수의 상관입니다. 실제 아동의 장기적인 학습 효과는 별도 검증 과제입니다. [M2 데이터·학습·평가 방법](ml/m2/README.md)

<a id="results"></a>
<a id="service-qa"></a>

## 실제 서비스에서는 어디까지 확인했나요?

12월 1–2일 AWS B 릴리스 `bd1c6155`를 기준으로 학생·보호자·관리자 기능을 재시험했습니다. 배포 웹의 사용자 시나리오, AWS 운영 관측, 해당 커밋의 CI, 고정 데이터 평가·사람 검토, 코드·설정 검토를 합친 결과입니다. [서비스 테스트 계획 및 결과 v1.0.0, 2·8–10쪽][service-test]

| 지표 | 결과 | 분모 |
|---|---:|---|
| 실행률 | **61.8%** | 계획 383건에서 적용 제외 1건을 뺀 382건 중 236건을 통과 또는 실패로 판정 |
| 완료 건의 성공률 | **92.4%** | 완료 236건 중 218건 통과, 18건 실패 |
| 배포 웹의 대표 사용자 시나리오 | **13개 중 8개 통과** | 나머지는 3개 실패, 2개 부분 확인 |

이 회차에서 **학생의 최초 답과 보완 답이 모두 보존되는지**, **리포트의 인용이 원문과 연결되는지** 확인했습니다. 사전 조회, 리포트 대화의 기간 전환, 관리자 테마 게시 검사는 당시 배포본에서 실패했습니다. 적용 대상 중 미완료 146건은 부분 확인 73건, 차단 70건, 미실행 1건, 배포본 미구현 2건입니다. [요구사항별 결과·재시험 계획][service-test]

<a id="deployment"></a>

## AWS 배포와 부하 시험

웹 정적 파일은 S3·CloudFront에서 제공하고 API 요청은 CloudFront → ALB → EKS의 core로 전달합니다. 웹과 백엔드는 다음 두 경로로 배포합니다.

```mermaid
flowchart LR
  Web["웹 빌드"] --> S3["S3 업로드"] --> CDN["CloudFront 캐시 갱신"]
  Release["백엔드 릴리스"] --> ECR["ECR 이미지 게시"]
  ECR --> PR["이미지 digest PR 승인·병합"]
  PR --> Argo["Argo CD 동기화"] --> EKS["마이그레이션 후 앱 배포"]
```

11월 26–27일 AWS A 계정에서 마이그레이션 3건과 보호자 재동의 후 사용자 경로 6단계를 확인했습니다. 모델과 프롬프트는 평가 결과와 함께 버전을 등록하고, 운영자가 승인한 범위에 적용합니다. 운영자는 LLM 호출량과 지연을 살피고 Grafana에서 프롬프트 버전별 분석 답변 평가 수와 만족 비율을 함께 확인합니다. [배포 기록][release] · [웹 배포](.github/workflows/cd-web.yml) · [백엔드 릴리스](.github/workflows/cd-release.yml) · [모델 운영](docs/report/scoring.md)

**학습 기록 조회 인덱스 적용 전후.** 팀은 AWS에서 보호자 14계정과 자녀 42명의 조회·학습·알림·분석 요청을 섞어 k6로 측정했습니다. 같은 단계의 가상 사용자(VU) 부하를 5분간 유지했습니다. RDS는 `db.t4g.small`, LLM 응답은 2.5–4초 지연 스텁을 사용했습니다.

| 측정 항목 | 300 VU | 400 VU | 600 VU |
|---|---:|---:|---:|
| API p95 · 11월 18일 → 12월 1일 | 1,042 → **322 ms** | 1,984 → **331 ms** | 4,935 → **1,363 ms** |
| RDS CPU 최대 · 같은 기간 | 72 → 52% | 98 → 68% | 98 → 91% |
| 12월 1일 API 오류 / 요청 | 14 / 32,791 | 4 / 43,772 | 28 / 57,296 |

600 VU에서는 API p95가 1초를 넘었습니다. **실제 LLM을 기다리는 시간**은 별도로 측정했습니다. 11월 18일 AWS에서 동시 사용자 1명, 기능별 20건의 요청부터 마지막 스트리밍 이벤트까지 p95는 판정·되묻기 12.8초, 보호자 분석 대화 8.1초였습니다. [부하 시험 원본][load] · [실제 AI 응답 시간][latency]

<details>
<summary>브라우저 E2E와 접근성 점검 이력</summary>

| 환경 | 팀이 확인한 범위 |
|---|---|
| GitHub Actions · 11월 20일 | 내부 서비스를 실행하고 Google·LLM·모델·토스는 대역으로 연결한 야간 브라우저 E2E 9건 통과. [실행 기록](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/actions/runs/44643094168) |
| 로컬 Compose · 11월 29일 | 보완 후 재검사를 포함한 고유 E2E 시나리오 13개 통과. 일요일 무료 테마 1개는 이용 조건에 따라 제외. [테스트 원장][e2e] |
| Chromium 접근성 · 11월 23일 | 학부모 화면 수정 후 axe 99회 점검에서 serious·critical 위반 0건, 133회 점검에서 가로 넘침 0건. 화면 낭독기와 실기기 사용성은 후속 확인 대상입니다. [검사 환경·결과](docs/report/evidence/issue915-parent-a11y/README.md) |

</details>

### 남은 과제

다음 검증 대상은 실제 사용 기록에서 **되묻기가 적절했는지**, **보호자가 원문 근거를 보고 변화를 이해했는지**입니다. 사람과 AI 판정의 허용 기준을 정하고, 표현 필터는 운영자 검토 라벨이 쌓인 뒤 다시 평가할 계획입니다. 추억 검색은 기간 정확도를 유지하며 p95 2초 목표를 확인해야 합니다. 수학 풀이 점검 모델 M1은 기준선 실험 단계입니다. [발표 자료의 한계와 계획][slides] · [M1 연구 현황](ml/m1/README.md)

<a id="getting-started"></a>
<a id="81-빠른-실행"></a>

## 로컬에서 체험하기

### 화면 체험 · Node.js 22

새로 받는다면 아래처럼 개발 통합본을 내려받습니다. 이미 저장소를 받았다면 루트에서 다음 단계로 시작합니다.

```sh
git clone --branch develop https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM.git
cd SKN34-FINAL-3TEAM
```

PowerShell에서 개발용 모의 서버(MSW)를 켭니다. 이 모드는 브라우저 안에서 합성 데이터로 동작합니다.

```powershell
cd frontend/web
npm ci
$env:VITE_API_MOCK = 'true'
npm run dev
```

macOS·Linux에서는 같은 디렉터리에서 `npm ci` 후 `VITE_API_MOCK=true npm run dev`를 실행합니다.

| 체험할 역할 | 첫 화면에서 할 일 |
|---|---|
| [학생](http://localhost:5173/student/login) | **가상 학생으로 PIN 로그인 준비**를 누르고 화면에 표시된 PIN을 입력합니다. 홈에서 오늘의 문제를 엽니다. |
| [보호자](http://localhost:5173/login) | 기본 입력된 개발 계정으로 로그인해 자녀의 리포트와 분석 대화를 엽니다. |
| [관리자](http://localhost:5173/admin/login) | 기본 입력된 개발 계정으로 로그인해 주간 테마 검수 목록을 엽니다. |

<details>
<summary>백엔드까지 실행하기 · Docker Compose v2 + Vite</summary>

1. 저장소 루트에서 `.env`가 없으면 `Copy-Item .env.example .env`로 만듭니다. macOS·Linux에서는 `cp .env.example .env`를 사용합니다.
2. DB·RabbitMQ의 관리자 및 서비스별 비밀번호, 서비스 간 내부 토큰, JWT 서명 키를 채웁니다. Google 로그인·LLM·모델·결제는 사용할 기능에 맞게 키와 모델을 설정합니다. [환경 변수 예시](.env.example)
3. 루트에서 `docker compose up -d --build`를 실행합니다. PostgreSQL·Redis·RabbitMQ, 마이그레이션, 백엔드를 시작합니다.
4. 별도 터미널의 `frontend/web`에서 `npm ci` 후 `npm run dev`를 실행합니다. 앞서 MSW에 쓴 PowerShell을 재사용하면 Vite를 종료하고 `Remove-Item Env:VITE_API_MOCK`로 모의 모드를 해제합니다. [웹 앱](http://localhost:5173)이 `/api` 요청을 core(기본 8080)로 전달합니다.
5. 학생에게 보여 줄 미션이 필요하면 시드 파일 상단의 적용 절차를 따릅니다. 시드 20문항 중 초3·5 문항이 게시 상태이며, 주간 테마는 별도로 준비합니다. [시연 미션 SQL](backend/learning-service/db/seed/demo_missions.sql) · [학습 콘텐츠 운영](docs/report/learning.md)

로컬 PDF 파일 저장에 MinIO를 쓰려면 `.env`에 `MINIO_ROOT_USER`와 `MINIO_ROOT_PASSWORD`를 설정하고 아래 순서로 버킷을 초기화합니다.

```sh
docker compose -f compose.yaml -f compose.minio.yaml up -d minio
docker compose -f compose.yaml -f compose.minio.yaml run --rm minio-init
docker compose -f compose.yaml -f compose.minio.yaml up -d --build
```

[웹 실행·역할별 시연](frontend/web/README.md) · [서비스 간 E2E 실행](docs/report/testing-ci.md) · [로컬 Kubernetes](infrastructure/kind/README.md)

</details>

<a id="team-docs"></a>
<a id="design-docs"></a>

## 설계·제출 자료

| 살펴볼 내용 | 자료 |
|---|---|
| 발표·기획 | [최종발표 자료 v0.2.0 · 12월 2일 작성본 (PDF)][slides] · [프로젝트 기획서 v3.0.0 (PDF)][plan] |
| 시험·모델링 | [서비스 테스트 계획 및 결과 v1.0.0 (PDF)][service-test] · [자체 sLLM 개발 및 평가 v1.0.0 (PDF)][sllm-final] |
| 저장소 제출 이력 | [모델링·평가 단계 테스트 보고서 v0.4.0][test-pdf] · [기획·요구사항·화면설계서](docs/outputs) |
| 화면과 사용자 흐름 | [기능 명세][policy] · [유스케이스](docs/design/usecase.md) · [사용자 흐름도](docs/design/user-flow.md) |
| 시스템과 계약 | [아키텍처](docs/design/architecture.md) · [ERD](docs/design/erd.md) · [시퀀스](docs/design/sequence-diagram.md) · [OpenAPI](contracts/openapi) · [이벤트](contracts/events) |
| 모델·운영 근거 | [평가 데이터와 러너](evaluation) · [리포트 모델](ml/sllm/README.md) · [배포 절차](infrastructure/cd/README.md) · [전체 문서 색인](docs/README.md) |

### 팀원

기획서에 기록된 역할 분담입니다.

| 팀원 | 역할 | 담당 범위 |
|---|---|---|
| [김태윤](https://github.com/kty2001) | PM · Ops | 일정·산출물, 통합 테스트·모니터링·장애 대응 |
| [김동섭](https://github.com/20220348-kim) | APM · Infra | 미션·성취기준 검수, kind·AWS EKS·CI/CD·운영 경보 |
| [김재현](https://github.com/kim-4480) | Frontend · LLM | 학생·보호자·관리자 웹, LangGraph 분석 에이전트 |
| [최인영](https://github.com/inyoung9629) | Backend · DB | 리포트·scoring, PostgreSQL 설계·마이그레이션, 자녀 이관 |
| [최성욱](https://github.com/Overlay1010) | LLM · Backend | 미션 초안·판정·되묻기, 학습 서비스, 분석 에이전트 설계·검증 |
| [황수빈](https://github.com/subinss838) | ML/DL | M2 학습·평가, 판정 품질 평가 도구·데이터 전처리 |

[baseline]: https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/tree/501e5e47e4ff3b5c53a344bc3a8f3e808ae3d06b
[slides]: https://drive.google.com/file/d/1NfIStW55zM3JbswhH1Gooqv65aqlPAnN/view?usp=drivesdk
[plan]: https://drive.google.com/file/d/1T_TAtpbO1Xif7eXzwqBDjqPfvfGKuSkA/view?usp=drivesdk
[service-test]: https://drive.google.com/file/d/1fyr7wQAL-ClHsunF7ds0_rsg5qwgCkFA/view?usp=drivesdk
[sllm-final]: https://drive.google.com/file/d/1GTOKiqBOJr9Xj4Gw5Tl0kHzij8xyiSl1/view?usp=drivesdk
[book]: https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/501e5e47e4ff3b5c53a344bc3a8f3e808ae3d06b/frontend/web/public/demo/memory-book-sample.pdf
[policy]: https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/501e5e47e4ff3b5c53a344bc3a8f3e808ae3d06b/docs/design/functional-spec.md#14-확정-정책
[consent]: https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/501e5e47e4ff3b5c53a344bc3a8f3e808ae3d06b/docs/report/auth-account.md#20-원문-제공-법정대리인-필수-동의-1064
[review]: https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/501e5e47e4ff3b5c53a344bc3a8f3e808ae3d06b/docs/report/explanation-output-review.md
[release]: https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/501e5e47e4ff3b5c53a344bc3a8f3e808ae3d06b/docs/report/infra.md#L2636
[load]: https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/501e5e47e4ff3b5c53a344bc3a8f3e808ae3d06b/docs/report/infra.md#L2714
[latency]: https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/501e5e47e4ff3b5c53a344bc3a8f3e808ae3d06b/docs/report/ai.md#L1446
[e2e]: https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/501e5e47e4ff3b5c53a344bc3a8f3e808ae3d06b/docs/report/testing-ci.md#L471
[test-pdf]: https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/501e5e47e4ff3b5c53a344bc3a8f3e808ae3d06b/docs/outputs/%5B모델링%20및%20평가%5D테스트_계획_및_결과_보고서_사고뭉치_v0.4.0.pdf
