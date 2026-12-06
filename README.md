<div align="center">

# <img src="frontend/web/public/brand-idea-transparent.png" width="300" alt="사고뭉치 · 생각을 잇는 배움">

**초등 3–6학년을 위한 AI 사고력 학습 서비스**

학생이 이야기 속 미션에 답하면 AI 캐릭터 뭉치가 그 이유를 되묻습니다.<br/>
학부모는 “되묻기 전후 무엇이 달라졌어?”라고 물어보고, 아이의 첫 답과 보완한 답을 직접 읽을 수 있습니다.

**[서비스 체험하기](https://www.sagomungchi.co.kr/) · [최종 발표 자료 (PDF)][slides] · [추억 그림책 예시 (PDF)](frontend/web/public/demo/memory-book-sample.pdf)**

SK Networks Family AI Camp 34기 · 최종 프로젝트 · 3팀

<table>
<tr>
<td align="center" valign="top" width="33%"><a href="https://github.com/kty2001"><img src="docs/assets/readme/team/kty2001.png" width="100" alt="김태윤"></a><br/><b>김태윤</b><br/><sub>PM · Ops</sub><br/><sub><a href="https://github.com/kty2001">@kty2001</a></sub></td>
<td align="center" valign="top" width="33%"><a href="https://github.com/20220348-kim"><img src="docs/assets/readme/team/20220348-kim.png" width="100" alt="김동섭"></a><br/><b>김동섭</b><br/><sub>APM · Infra</sub><br/><sub><a href="https://github.com/20220348-kim">@20220348-kim</a></sub></td>
<td align="center" valign="top" width="33%"><a href="https://github.com/kim-4480"><img src="docs/assets/readme/team/kim-4480.png" width="100" alt="김재현"></a><br/><b>김재현</b><br/><sub>Frontend · LLM</sub><br/><sub><a href="https://github.com/kim-4480">@kim-4480</a></sub></td>
</tr>
<tr>
<td align="center" valign="top" width="33%"><a href="https://github.com/inyoung9629"><img src="docs/assets/readme/team/inyoung9629.png" width="100" alt="최인영"></a><br/><b>최인영</b><br/><sub>Backend · DB</sub><br/><sub><a href="https://github.com/inyoung9629">@inyoung9629</a></sub></td>
<td align="center" valign="top" width="33%"><a href="https://github.com/Overlay1010"><img src="docs/assets/readme/team/Overlay1010.png" width="100" alt="최성욱"></a><br/><b>최성욱</b><br/><sub>LLM · Backend</sub><br/><sub><a href="https://github.com/Overlay1010">@Overlay1010</a></sub></td>
<td align="center" valign="top" width="33%"><a href="https://github.com/subinss838"><img src="docs/assets/readme/team/subinss838.png" width="100" alt="황수빈"></a><br/><b>황수빈</b><br/><sub>ML/DL</sub><br/><sub><a href="https://github.com/subinss838">@subinss838</a></sub></td>
</tr>
</table>

[서비스 화면](#experience) · [기술 스택](#tech-stack) · [시스템 구조](#architecture) · [AI 평가 결과](#models) · [빠른 실행](#getting-started) · [설계 문서](#design-docs)

</div>



## 목차

1. [사고뭉치 소개](#overview)
2. [사고뭉치 사용해 보기](#experience)
3. [기술 스택과 선정 이유](#tech-stack)
4. [시스템 아키텍처와 데이터 구조](#architecture)
5. [핵심 기능의 구현 과정](#pipelines)
6. [데이터와 AI 모델 검증](#models)
7. [결과의 근거 확인과 학생 데이터 보호](#trust)
8. [실행 방법과 배포 환경](#getting-started)
9. [문제 해결과 검증](#results)
10. [팀원과 프로젝트 문서](#team-docs)

---

<a id="overview"></a>
## 1. 사고뭉치 소개

### 1.1 해결하려는 문제

정답만으로는 학생이 어떤 이유로 답했는지, 질문을 받은 뒤 무엇을 보완했는지 알기 어렵습니다. 학부모도 결과를 확인하는 데서 나아가 자녀와 어떤 이야기를 나눌지 판단할 자료가 필요합니다.

사고뭉치는 학생이 직접 생각을 쓰고 다시 살펴보는 과정을 기록합니다. 이 기록을 학부모가 질문으로 탐색하고, 주간 리포트로 확인할 수 있도록 **학습 → 기록 → 분석 → 대화**를 연결합니다. 과정 공통 주제인 **대화형 데이터 기반 분석 에이전트 및 자동 리포팅 플랫폼**을 초등학생 사고력 학습에 적용한 프로젝트입니다.

| 사용자에게 필요한 것 | 사고뭉치의 접근 | 남기는 기록 |
|---|---|---|
| 답을 쓰기까지의 생각을 살펴보기 | 미션별 기준표로 답변 근거를 확인하고 되묻기 제공 | 답변 버전, 판정 요소, 근거 구절, 되묻기 |
| 질문 이후의 변화를 확인하기 | 첫 답변·보완 답변과 돌아보기를 연결 | 전후 답변, 학습 시도, 돌아보기(난이도·달라진 점) |
| 자녀 기록을 이해하고 대화 시작하기 | 학습 기록을 조회하는 분석 에이전트와 주간 리포트 | 수치의 분자·분모, 원문 근거, 저녁 대화 질문 |
| 콘텐츠와 AI 결과를 계속 관리하기 | 관리자 검토·게시, 신고·정정, 모델 승인·복귀 | 미션·기준표·모델 버전, 처리 이력, 감사 기록 |

### 1.2 대상과 학습 범위

- **학생:** 초등학교 3–6학년 중심. 국어 서술·논술을 우선하며, 문제 해결하기에는 수학 풀이를 포함합니다.
- **학부모:** 자녀 등록·학습 기록 조회·기록에 물어보기·주간 리포트·이용권을 관리합니다.
- **관리자:** 미션·기준표, 주간 테마 검수·게시, 꾸미기 아이템과 모델 버전, 신고·정정, 실패 작업과 결제를 운영합니다.
- **생각 유형:** 분석하기 · 따져 보기 · 새로 만들기 · 문제 해결하기 · 돌아보기.
- **입력 형식:** 고르기 · 순서 · 분류 · 풀이 단계 · 서술 · 논술. 서비스가 지원하는 입력과 M2가 채점하는 서술·논술 범위는 구분합니다.

학생이 직접 쓴 첫 답과 보완 답을 나란히 남깁니다. 학부모는 아이가 어떤 이유를 새로 덧붙였는지 원문으로 확인하고, 그날의 대화를 이어갈 수 있습니다.

[기능 명세](docs/design/functional-spec.md) · [기획 결정](docs/report/planning.md)

### 1.3 학생과 학부모의 한 주

- **주간 테마:** 학생이 ‘오늘 단서 찾기’를 열면 학년별 이야기가 시작됩니다. 월요일부터 금요일까지 매일 한 문제가 열리고, 열린 문제는 토요일까지 언제든 풀 수 있습니다. 금요일 문제를 마치면 모은 단서로 큰 질문의 정답을 한 번 고릅니다. 맞히면 바로, 틀리면 토요일에 금요일 문제를 다시 풀어 마무리하면 이야기의 끝을 봅니다. 토요일에는 지난 문제를 다시 풀거나 되돌아볼 수 있습니다.
- **커뮤니티:** 보호자의 선택 동의 후 학생이 공유를 켜면, 같은 미션을 마친 친구끼리 처음 마무리할 때의 최종 답을 읽고 네 가지 반응을 남길 수 있습니다.
- **포인트·꾸미기:** 오늘의 문제에 참여하거나 한 주를 완주해 모은 포인트로 꾸미기 테마와 캐릭터 아이템을 열고 착용합니다. 한 주 테마 문제 다섯 개를 모두 마무리하면 그 주가 끝난 뒤 기념 액자가 생겨 내 방 추억의 벽에 걸 수 있고, 친구 생각 글에서 그 친구의 방에 놀러 갈 수도 있습니다.
- **낱말 도우미:** 문제를 풀다 모르는 낱말을 물으면 뭉치가 국립국어원 사전 뜻을 쉬운 말로 알려 줍니다.
- **추억 앨범:** 학생은 ‘기억으로 찾기’에서 “10월 첫째 주에 별자리 한 거”처럼 자신의 지난 활동을 찾습니다. 기념 액자를 받은 회차 중에서 질문에 맞는 회차를 최대 세 개 보여주며, 카드를 열어 그때의 문제와 내가 쓴 답을 다시 읽을 수 있고, ‘뭉치에게 설명 듣기’를 누르면 찾은 회차의 내 답을 근거로 인용한 설명이 나옵니다.
- **일일·주간 리포트:** 학부모는 그날이 끝나는 자정(다음 날 00:00)에 정리된 일일 기록을 읽고, 주간 리포트에서 한 주의 테마와 답변 변화를 함께 살펴봅니다.
- **이용 범위:** 주간 테마 다섯 문제(월~토), 일일 리포트, 주간 리포트의 학습 수치는 무료입니다. 프리미엄에서는 학생이 생각 유형별 추가 미션과 일요일 테마를 이용하고, 학부모는 한 주의 기록·이번 주 저녁 질문, 대표 답변 설명, 기록에 물어보기(하루 30회), 추억 그림책 발급을 이용할 수 있습니다. 무료에서는 최근 4주 그림책의 표지만 볼 수 있습니다.

학생은 **단서 모음**에서 요일별로 얻은 단서와 아직 남은 후보를 살펴봅니다. 한 주 다섯 문제를 모두 마치면 그 회차가 기념 액자로 남아, 이야기의 끝과 큰 질문의 답, 그 주에 푼 문제를 다시 열어 볼 수 있습니다.

![한 주를 마친 회차 화면. 기념 액자, 이야기의 끝과 큰 질문의 답, 월~금 다섯 문제](docs/assets/readme/student-episode.png)

[결정 기록](docs/report/planning.md#3-서비스-기획-방향-리텐션일일-리포트-2026-11-06-p20p25) · [기능 명세 1.4 정책](docs/design/functional-spec.md#14-확정-정책)

<a id="experience"></a>
## 2. 사고뭉치 사용해 보기

### 2.1 학생의 학습이 학부모의 대화로 이어지는 과정

```mermaid
flowchart LR
  A["미션 선택<br/>생각 작성"] --> B["근거 확인<br/>되묻기"]
  B --> C["답변 보완<br/>돌아보기"]
  C --> D["학습 기록<br/>전후 변화"]
  D --> E["학부모 상담<br/>주간 리포트"]
```

| 단계 | 사용자가 하는 일 | 서비스가 제공하는 것 |
|:---:|---|---|
| 1 | 학부모가 가입·동의 후 자녀와 기기를 등록 | 학생별 접근 범위, 기기 연결·PIN, 보호자 복귀 경로 |
| 2 | 학생이 미션을 고르고 답변 작성 | 여섯 입력 형식, 초안 자동 저장, 생각 열기·메모 |
| 3 | 판정과 질문을 확인하고 생각 보완 | 기준표 요소별 근거, 한 걸음 더·더 말해 보기·다시 살펴보기 |
| 4 | 마무리와 돌아보기 기록 | 마무리 조건을 충족한 뒤 정답·예시 답 공개, 난이도·달라진 점 돌아보기, 다시 푼 문제는 저번 답 한 줄 |
| 5 | 학부모가 자녀·기간을 골라 기록에 질문 (프리미엄) | 학습 기록 조회·계산, 숫자·인용 확인을 거친 답변과 근거 |
| 6 | 주간 리포트를 확인하고 자녀와 대화 | 학습 수치, 한 주의 기록·대표 답변 설명·이번 주 저녁 질문 (프리미엄) |

**학생 화면: 이번 주 사건과 오늘의 단서**

![학생 홈. 이번 주 사건 그림, 요일별 단서 칸, 오늘 단서 찾기](docs/assets/readme/student.png)

**학부모 화면: 자녀별 학습 현황**

![학부모 학습 현황 화면](docs/assets/readme/parent.png)

<details>
<summary>관리자 화면 보기</summary>

![관리자 주간 테마 검수. 검수 메모(확인 필요·참고)와 주간 스토리보드](docs/assets/readme/admin.png)

</details>

화면 구현은 [프론트엔드 리포트](docs/report/frontend.md)에 정리했습니다.

### 2.2 기록이 답변의 근거가 되는 예시

> **학부모 질문:** “되묻기 전후 무엇이 달라졌어?”

에이전트는 선택한 자녀·기간의 기록을 조회합니다. 되묻기를 받은 활동 수와 답변을 보완한 활동 수를 확인하고, 전후 답변을 근거로 연결합니다. 글자 수나 문장 수의 변화도 관찰한 값으로 설명하며, 이를 사고력 향상 점수로 바꾸지 않습니다.

**예시 · 빨래터 안내 글에는 어떤 말을 쓸까?**

| 장면 | 학생과 보호자가 보는 내용 |
|---|---|
| 학생의 첫 답 | 학생은 안내문을 “표준어로 써야 해”라고 답합니다. |
| 뭉치의 되묻기 | “마을말로 쓰자는 온유 생각에는 뭐라고 답해 줄 수 있을까?” 친구의 입장도 생각해 보게 합니다. |
| 학생의 보완 답 | 학생은 큰 안내는 표준어로 쓰고, 그 아래에 마을말 인사를 한 줄 넣자고 제안합니다. 두 의견을 함께 담는 방법이 답에 새로 생겼습니다. |
| 보호자의 근거 확인 | 연결된 자녀의 리포트에서 **기록에 물어보기**를 열어 위 질문을 입력합니다. 답변 아래 **원문 보기**를 누르면 인용된 구절이 어느 활동에서 나온 말인지 확인할 수 있습니다. |

**① 학생: 내 공책에서 다시 본 첫 답 → 되묻기 → 보완 답**

![학생 내 공책의 풀이. 처음 남긴 답, 뭉치의 되묻기, 덧붙인 답](docs/assets/readme/student-answer.png)

| ② 보호자: 같은 기간 기록에 질문 | ③ 원문 보기로 인용된 학생 글 확인 |
|---|---|
| ![기록에 물어보기 답변](docs/assets/readme/parent-ask-answer.png) | ![원문 보기 창](docs/assets/readme/parent-ask-source.png) |

<sub>위 표의 빨래터 예시와는 다른 회차(초6 「풀밭을 나누어 살펴요」)이며, 학생 화면과 원문 보기가 같은 회차의 답을 가리킵니다.</sub>

프리미엄 보호자는 자녀가 기념 액자를 받은 지난 회차의 첫 답과 보완 답을 그림책으로도 함께 읽을 수 있습니다. [예시의 화요일 장면](docs/assets/readme/memory-book-tuesday.jpg) · [그림책 전체 예시 (PDF)](frontend/web/public/demo/memory-book-sample.pdf)

[분석 대화 구현·응답 예시](docs/report/ai.md#2-분석-대화-에이전트-langgraph) · [학습 기록·비교](docs/report/learning.md#6-학습-기록-조회-27)

<a id="tech-stack"></a>
## 3. 기술 스택과 선정 이유

| 분야 | 기술 |
|:---:|---|
| **Frontend** | ![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black) ![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white) ![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white) ![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white) |
| **Backend** | ![Spring Boot](https://img.shields.io/badge/Spring_Boot-3.5-6DB33F?logo=springboot&logoColor=white) ![Kotlin](https://img.shields.io/badge/Kotlin-2.2-7F52FF?logo=kotlin&logoColor=white) ![Java](https://img.shields.io/badge/Java-21-ED8B00) ![FastAPI](https://img.shields.io/badge/FastAPI-Python_3.12-009688?logo=fastapi&logoColor=white) |
| **AI / ML** | ![LangGraph](https://img.shields.io/badge/LangGraph-Analysis_Agent-1C3C3C?logo=langgraph&logoColor=white) ![OpenAI](https://img.shields.io/badge/OpenAI-GPT_·_Image-412991) ![SageMaker](https://img.shields.io/badge/AWS_SageMaker-Gemma_LoRA-232F3E) ![Veo](https://img.shields.io/badge/Google_Veo-Theme_Video-4285F4?logo=google&logoColor=white) ![PyTorch](https://img.shields.io/badge/PyTorch-M2_Scoring-EE4C2C?logo=pytorch&logoColor=white) ![Hugging Face](https://img.shields.io/badge/Hugging_Face-KLUE_·_KoELECTRA-FFD21E?logo=huggingface&logoColor=black) |
| **DB / 메시징** | ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white) ![pgvector](https://img.shields.io/badge/pgvector-0.8-336791) ![Redis](https://img.shields.io/badge/Redis-8-DC382D?logo=redis&logoColor=white) ![RabbitMQ](https://img.shields.io/badge/RabbitMQ-4-FF6600?logo=rabbitmq&logoColor=white) |
| **인프라 / CI·CD** | ![Kubernetes](https://img.shields.io/badge/Kubernetes-AWS_EKS-326CE5?logo=kubernetes&logoColor=white) ![Helm](https://img.shields.io/badge/Helm-Deployment-0F1689?logo=helm&logoColor=white) ![Argo CD](https://img.shields.io/badge/Argo_CD-GitOps-EF7B4D?logo=argo&logoColor=white) ![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-CI%2FCD-2088FF?logo=githubactions&logoColor=white) |

| 영역 | 사용 기술 | 역할·선정 이유 |
|---|---|---|
| **Web** | React 19, TypeScript 6, Vite 8, Tailwind CSS 4, React Router, TanStack Query, lucide-react, qrcode | 학생·학부모·관리자 화면, 역할별 이동, 서버 상태·자녀별 조회 관리, 기기 연결 QR |
| **업무 API** | Kotlin 2.2, Spring Boot 3.5, JDK 21, MyBatis, Spring Security OAuth2 JOSE | 계정·권한·학습·결제의 트랜잭션과 SQL, JWT·Google 토큰 검증. 참고 레포의 구현 패턴을 이어 씀 |
| **DB 변경** | Flyway(core·learning), Alembic(report) | 앱과 분리된 마이그레이션 Job이 배포 전에 먼저 실행 |
| **메시징·복구** | Spring AMQP, aio-pika, ShedLock, Resilience4j | 이벤트 처리, 여러 레플리카의 스케줄 중복 방지, 하위 서비스 장애 격리 |
| **AI 에이전트** | Python 3.12, uv, FastAPI, Pydantic, LangGraph, httpx | 구조화된 LLM 출력, 기록 조회 도구, 조건 분기와 스트리밍 |
| **LLM 연동** | OpenAI API(`gpt-6-luna`, 주간 테마의 글·미션·대화·검토 `gpt-6.1-terra`), AWS SageMaker Gemma(`gemma-4-26b-a4b-it-qat-awq-int4`, vLLM·LoRA 어댑터, boto3) | 판정 근거 추출·되묻기·분석·미션과 테마 초안·낱말 풀이·추억 질의와 설명은 OpenAI. 리포트 서술·저녁 질문·대표 답변 설명은 학생 글이 AWS 밖으로 나가지 않도록 같은 계정의 SageMaker에서 생성. Anthropic 연동 코드도 있으나 운영은 OpenAI |
| **그림·영상** | OpenAI `gpt-image-2.6-sunburst`, Google Veo `veo-3.1-fast-generate-001`(google-auth), imageio-ffmpeg | 주간 테마 장면 그림과 짧은 영상 |
| **임베딩·검색** | OpenAI `text-embedding-3-small`, pgvector 0.8.7 | 추억 검색(기념 액자를 받은 회차) |
| **사전** | 국립국어원 사전 Open API | 낱말 도우미의 뜻풀이 출처 |
| **글 점수 모델** | PyTorch, Hugging Face Transformers, KLUE/RoBERTa | M2 학습(RunPod GPU)·평가·추론. 모델 가중치와 메타데이터를 함께 검증 |
| **표현 분류** | KoELECTRA-small, 재학습 CronJob | 학생 답변의 모욕 표현 분류. 학생 글이 들어가는 재학습은 외부 GPU 대신 클러스터 안 CPU에서 활성 모델을 이어 학습(운영 CronJob은 일시 정지) |
| **리포트** | SQLAlchemy, Jinja2, Playwright, pypdf, psycopg | 집계·작업 상태 저장, HTML 기반 PDF·Markdown 생성, 추억 그림책 PDF |
| **DB·파일** | PostgreSQL 17(pgvector 이미지), AWS RDS, S3(AWS SDK), MinIO(로컬 `compose.minio.yaml`·kind) | 서비스별 데이터 소유권과 무결성, 판정 근거·기준표 JSONB, 파일·모델 가중치 분리 저장 |
| **이벤트·중계** | Redis 8, RabbitMQ 4 | Redis는 기기 페어링·요청 제한·알림 중계처럼 짧게 쓰는 값만 담당(DB와 함께 커밋해야 하는 사용량은 PostgreSQL). RabbitMQ는 작업 큐와 fan-out을 함께 지원하고 Kafka보다 운영 부담이 작아 선택 |
| **인증·결제** | Google OAuth/OIDC, JWT, 토스페이먼츠 테스트 SDK·API | 보호자 로그인·재인증, 학생 세션, 테스트 결제·구독·환불 |
| **컨테이너·배포** | Docker Compose, kind(Calico·ingress-nginx), Kubernetes, Helm, AWS EKS | 로컬과 운영에 같은 chart. EKS는 control plane 관리와 ALB·EBS·Karpenter·ECR 연동 때문에 자체 구축 대신 선택. AWS 백엔드는 이미지 digest PR 승인·병합 후 prod Argo CD로 배포 |
| **AWS 기반 구성** | ALB, CloudFront, ECR, SageMaker, Secrets Manager, External Secrets | 진입 경로, 이미지 저장, 리포트 모델 서빙, 환경별 비밀 값 주입 |
| **CI·GitOps** | GitHub Actions, Argo CD | 테스트·계약 검사·이미지 빌드·배포. Argo CD는 로컬 kind와 prod 정의(`infrastructure/gitops/argocd/prod/`, #855~#857) |
| **관측·확장** | Prometheus, Grafana, Grafana Tempo, OpenTelemetry, Discord 경보, HPA, Karpenter, KEDA(로컬), Langfuse(운영 꺼짐) | 서비스 지표·추적·경보와 확장. 실제 적용·시험 범위는 [배포 현황](#deployment)에서 구분 |
| **테스트** | JUnit 5, Testcontainers, WireMock, pytest, moto, Ruff, oxlint, Playwright, MSW, happy-dom, k6 | 단위·통합·계약·화면·E2E·부하 시험 |

버전은 [Web 의존성](frontend/web/package.json), [Spring 빌드 설정](backend/core-service/build.gradle.kts), [scoring 의존성](backend/scoring-service/pyproject.toml), [Compose](compose.yaml)를 기준으로 정리했습니다. 상세 선정 근거는 [아키텍처 6장](docs/design/architecture.md#6-사용-기술)과 [Redis 사용 비교](docs/report/core-gateway.md#6-redis-사용-필요성과-postgresql-대체-비교-210)에 기록합니다.

<a id="architecture"></a>
## 4. 시스템 아키텍처와 데이터 구조

**디렉터리 구조**

화면, 서비스, 계약, 배포 설정을 분리하고 설계·검증 자료를 함께 관리합니다.

```text
SKN34-FINAL-3TEAM/
├── frontend/web/              # 학생·학부모·관리자 React 웹
├── backend/
│   ├── core-service/          # 계정·권한·상담·결제·운영 API
│   ├── learning-service/      # 미션·답변·판정·학습 기록
│   ├── ai-service/            # LLM 판정·분석 에이전트·미션과 테마 초안·리포트 서술
│   ├── scoring-service/       # 모델 로딩·점수 추론
│   └── report-service/        # 리포트 API·비동기 worker·파일 생성
├── contracts/                # OpenAPI·이벤트 계약·요청 및 응답 예시
├── infrastructure/           # AWS·EKS·kind·GitOps(Helm·Argo CD)·배포·외부 API 스텁
├── ml/                       # M1·M2·표현 분류·리포트 설명 모델 학습·평가 코드
├── evaluation/               # 판정·리포트 설명·추억 검색 평가, 부하 시험
├── scripts/                  # 계약·DB 검증·운영 보조 도구
├── local-demo/               # 로컬 실행용 리포트 LLM 중계
├── docs/
│   ├── design/               # 기능·API·아키텍처·데이터·흐름 설계
│   ├── report/               # 구현·검증 결과와 결정 이력
│   ├── screen-design/        # 화면 설계
│   ├── proposals/            # 추억 그림책·운영 비용 등 제안서
│   └── outputs/              # 제출 산출물
├── .github/workflows/        # CI·릴리스·승인 배포
├── compose.yaml              # 로컬 인프라·마이그레이션·백엔드 실행
└── compose.*.yaml            # MinIO·E2E·자녀 이관·추억 검색 평가용 추가 구성
```

### 4.1 시스템 아키텍처

AWS 데모의 배포 구성과 주요 진입 경로입니다. CloudFront가 웹 정적 파일과 API 요청을 나누고, 업무 API는 ALB를 거쳐 EKS의 core-service로 전달합니다.

| 배포 대상 | 새 버전이 반영되는 과정 |
|---|---|
| 웹 | React 빌드 결과물을 S3에 게시한 뒤 CloudFront 캐시를 갱신합니다. |
| 백엔드 | 이미지를 ECR에 게시하고 해당 이미지의 digest를 지정한 PR을 승인·병합합니다. Argo CD는 EKS에서 필요한 DB 마이그레이션을 먼저 실행한 뒤 앱을 동기화합니다. |

**현재 AWS 구성도** · 2026년 12월 3일 기준

[![사고뭉치 AWS 구성도. CloudFront·S3 웹, ALB·EKS 서비스, SageMaker·RDS·S3·ECR, Argo CD](docs/assets/readme/system-architecture-aws.png)](docs/assets/readme/system-architecture-aws.png)

**기존 전체 구성도** · 그림 하단에는 초기 Helm 배포 경로가 표시돼 있습니다.

[![사고뭉치 시스템 아키텍처](docs/assets/readme/system-architecture.png)](docs/assets/readme/system-architecture.png)

서비스별 호출은 아래 4.2에서, 환경별 적용·검증 상태는 [8.4 배포 환경](#deployment)에서 설명합니다. [아키텍처 명세](docs/design/architecture.md) · [운영 배포 절차](infrastructure/cd/README.md)

### 4.2 다섯 서비스의 책임

웹의 업무 API 진입점은 core-service입니다. 내부 서비스는 API와 이벤트로 연결하고, 다른 서비스의 DB를 직접 조회하지 않습니다.

```mermaid
flowchart TB
  WEB["React Web<br/>학생 · 학부모 · 관리자"] --> CORE
  CORE["core-service"] -->|학습| LEARN["learning-service"]
  CORE -->|상담| AI["ai-service"]
  CORE -->|리포트 작업| MQ["RabbitMQ"]
  MQ --> REPORT["report-service<br/>API · worker"]
  LEARN -->|판정·되묻기 · 미션·테마 초안<br/>낱말 · 추억 질의·설명 · 임베딩| AI
  LEARN -->|답변 표현 분류| SCORE
  AI -->|교차 확인| SCORE["scoring-service"]
  REPORT -.->|서술 · 설명| AI
  CORE --> CDB[("core_db")]
  LEARN --> LDB[("learning_db")]
  REPORT --> RDB[("report_db")]
  REPORT --> S3["S3 / MinIO"]
  SCORE -->|가중치 읽기| S3
  AI -->|테마 그림·영상| S3
  AI -->|리포트 서술 · 설명| SM["AWS SageMaker<br/>Gemma"]
  AI -->|판정 · 분석 · 초안 · 낱말 · 추억<br/>임베딩 · 그림 · 영상| EXT["OpenAI · Google Veo"]
```

| 서비스 | 담당 업무 | 영속 저장소 |
|---|---|---|
| **core-service** | 계정·동의·자녀 연결, 학습 중계·대시보드, 상담·근거, 리포트 작업·조회, 결제·이용권·사용량, 커뮤니티·포인트·꾸미기·내 방, 추억 그림책, 알림·신고·문의, 관리자·감사 | core_db |
| **learning-service** | 미션·기준표·성취기준, 주간 테마, 답변 버전, 판정·되묻기, 낱말 도우미, 돌아보기·학습 기록, 커뮤니티 공유물, 추억 검색 | learning_db |
| **ai-service** | LLM 근거 추출·되묻기, LangGraph 분석, 미션·테마 초안(그림·영상 포함), 낱말 풀이, 추억 질의·설명·임베딩, 리포트 서술·설명·설정 제안 | 업무 DB 없음(결과는 해당 업무 소유 서비스가 저장). S3에 테마 그림·영상 |
| **scoring-service** | 모델 등록 정보 동기화, 가중치 로딩·검증, M2 추론, 학생 답변 표현 분류 | 업무 DB 없음. 객체 저장소와 로컬 모델 캐시 사용 |
| **report-service** | 비동기 생성·삭제, 수치·서술 검증, 파일 렌더링·조회, 추억 그림책 PDF | report_db, S3·MinIO |

그림은 주요 업무 경로와 데이터 소유 관계를 요약합니다. ai·report의 learning 기록 조회, core의 report 조회, Redis 중계와 완료·삭제·모델 버전 이벤트 등 전체 연결은 [아키텍처](docs/design/architecture.md), 호출별 계약은 [API 명세](docs/design/api-spec.md)를 따릅니다.

### 4.3 전체 ERD

[![사고뭉치 전체 ERD](docs/assets/readme/erd-overview.png)](docs/assets/readme/erd-overview.png)

서비스마다 DB를 따로 두며, 그림은 core_db·learning_db·report_db를 기능 묶음별로 나눠 키와 주요 컬럼을 보여 줍니다. [ERD 명세](docs/design/erd.md)의 Mermaid 정의로 2026년 12월 7일에 다시 그렸고, 테이블 수는 마이그레이션 파일과 같습니다(core 65 · learning 42 · report 8). 같은 묶음 안의 관계는 선으로, 다른 묶음의 관련 테이블은 ↔ 표시로 적었습니다. 서비스 사이의 ID는 외래 키 없이 논리 참조로만 연결합니다. 이미지를 클릭하면 원본 크기로 볼 수 있고, 전체 컬럼과 제약 조건은 ERD 명세, 변경 이력은 [DB 결정·개발 가이드](docs/report/db-dev-guide.md)에서 확인할 수 있습니다.

<a id="design-docs"></a>
### 4.4 설계 문서 안내

`docs/design/`에는 위에서 소개한 아키텍처·ERD와 함께 다음 문서를 관리합니다. 기능의 범위부터 화면 흐름, API 계약, 내부 처리와 운영 경보까지 연결해서 확인할 수 있습니다.

| 문서 | 확인할 내용 |
|---|---|
| [기능 명세](docs/design/functional-spec.md) | 사용자별 기능, 확정 정책, 입력·예외 조건, 비기능 요구사항 |
| [유스케이스](docs/design/usecase.md) | 학생·학부모·관리자의 목표, 선행 조건, 기본·예외 시나리오 |
| [사용자 흐름](docs/design/user-flow.md) | 역할별 화면 이동, 학습·상담·결제·이관의 진입과 복귀 경로 |
| [API 명세](docs/design/api-spec.md) | 공개·내부 API, 인증과 권한, 요청·응답, 오류 코드와 SSE 계약 |
| [클래스 다이어그램](docs/design/class-diagram.md) | 서비스별 주요 클래스, 계층별 책임과 의존 관계 |
| [시퀀스 다이어그램](docs/design/sequence-diagram.md) | 기능별 API·이벤트 호출 순서와 실패 처리 흐름 |
| [상태 다이어그램](docs/design/state-diagram.md) | 계정·학습·이관·결제·리포트의 상태와 전이 조건 |
| [운영 경보 설계](docs/design/architecture.md#47-운영-경보-구성-경계-187) | 지표 수집, 오류·지연·DLQ·LLM 비용 경보, 추적과 적용 경계 |

<a id="pipelines"></a>
## 5. 핵심 기능의 구현 과정

### 5.1 학생 답변 → 판정 → 되묻기

1. core가 학생 세션·접근 범위를 확인하고 learning에 요청을 전달합니다.
2. learning은 시도·답변 버전을 저장합니다. 중복 요청과 동시에 진행되는 제출을 제어합니다.
3. 고르기·순서·분류·수학 최종 답은 규칙으로 확인합니다. 서술·논술과 풀이 단계는 기준표 요소에 대해 LLM이 근거를 찾고 코드가 원문과 대조합니다.
4. 조건이 충족될 때만 M2로 서술·논술을 교차 확인합니다. 근거 부족·보류·처리 실패는 서로 다른 상태로 기록합니다.
5. 판정에 맞는 되묻기를 생성하고 정답·예시 답 유출을 검사합니다. 생성이 유효하지 않으면 질문 은행을 사용합니다.
6. 학생 화면에 SSE로 상태를 전달합니다. 마무리 조건을 충족한 뒤 정답·예시 답을 공개하고, 돌아보기(난이도·달라진 점)를 저장합니다.

학생은 답변 칸에 자기 생각을 직접 씁니다. 붙여넣기와 끌어다 놓기를 제한하고, 모르는 낱말은 **낱말 도우미**에서 사전 출처와 학년에 맞는 뜻풀이·예문을 확인할 수 있습니다. 제출할 때 단어 목록(욕설·혐오·연락처 등)과 표현 분류 모델(욕 없는 모욕)로 막을 표현을 찾으면, 제출을 막고 고쳐 쓰도록 안내합니다.

생각 열기·메모·초안 자동 저장, 다시 푼 문제의 저번 답 한 줄, 지연된 판정 탐지와 실패한 피드백 재요청도 지원합니다.

[판정·되묻기](docs/report/ai.md) · [학습 처리·예외](docs/report/learning.md) · [상태 전이](docs/design/state-diagram.md)

### 5.2 학부모 질문 → 기록 조회 → 근거 있는 답변

```mermaid
sequenceDiagram
  actor Parent as 학부모
  participant Core as core
  participant Agent as ai / LangGraph
  participant Learning as learning
  participant LLM as LLM
  Parent->>Core: 자녀·기간과 질문
  Core->>Core: 연결·권한·이용 한도 확인
  Core->>Agent: 확인된 범위와 대화 이력
  Agent->>Agent: 질문 분류·조회 도구 결정
  Agent->>Learning: 범위 내 기록·집계 조회
  Learning-->>Agent: 수치·답변·돌아보기 근거
  Agent->>LLM: 확인한 기록으로 답변 생성
  LLM-->>Agent: 답변 초안
  Agent->>Agent: 숫자·인용·허용 표현 검증
  Agent-->>Core: 검증된 결과 또는 규칙 안내
  Core->>Core: 메시지·근거 저장
  Core-->>Parent: SSE 결과·근거 링크
```

LangGraph는 질문 분류·조회·계산·답변·검증 분기를 연결합니다. 자녀·기간은 core가 확인한 범위만 사용하고, 범위가 분명하지 않으면 되묻고 지원하지 않는 질문에는 안내로 답합니다. 수치는 학습 서비스의 집계 계약을 따르며, 조회 실패를 “기록 없음”으로 바꾸지 않습니다. 기록이 부족하면 그 사실을 안내하고, LLM 장애·검증 실패에는 규칙 응답을 사용합니다. 규칙 응답을 포함한 최종 검증도 실패하면 오류로 종료합니다.

스트리밍 중의 문장(`delta`)은 임시 표시이며, 최종 `result`로 확정합니다. 사용자가 화면을 떠나면 진행 중인 스트림을 취소합니다. [분석 에이전트](docs/report/ai.md) · [core 저장·권한·재시도](docs/report/core-gateway.md)

### 5.3 주간 리포트 생성과 실패 복구

보호자가 프리미엄 주간 리포트에서 **한 주의 기록 읽기**를 열면, 아이가 한 주 동안 어떤 답을 쓰고 보완했는지 읽을 수 있습니다. 같은 화면의 **이번 주 저녁 질문**은 그 기록에서 가족이 함께 이야기할 주제를 꺼내 줍니다.

![주간 리포트의 한 주의 기록. 한 주 답변 요약과 이번 주 저녁 질문](docs/assets/readme/parent-weekly-report.png)

```mermaid
flowchart LR
  A["core → RabbitMQ<br/>생성 요청 · Outbox"] --> W["report-worker<br/>집계 · 검증 · 렌더링"]
  W --> F["S3 / MinIO<br/>파일 저장"]
  F --> C["RabbitMQ → core<br/>결과 반영 · 알림"]
```

- 수치에는 분자·분모·계산 기준을 함께 보존합니다. 리포트의 관찰 기록에는 생각 유형·필수 요소, 되묻기 전후 변화, 돌아보기가 포함됩니다.
  예를 들어 ‘되묻기 후 새로 확인된 생각 요소’는 **첫 답에서 빠졌던 필수 요소 중 이후 답에서 확인된 비율**입니다. 처음 빠진 요소가 두 개이고 보완한 답에서 한 개가 확인됐다면 1/2로 집계합니다.
- 리포트 내용은 자녀의 이용권에 따릅니다. 연결된 보호자는 법정대리인 동의서 1.2에 동의한 뒤 자녀의 답변과 돌아보기 원문을 열람합니다.
- 보호자 웹에서는 리포트의 **기록에 물어보기**로 해당 기록에 대해 대화합니다. 표시 설정 API는 AI의 변경안을 사용자가 확인하면 core에 저장하며, 수치 계산식과 열람 권한은 별도로 관리합니다.
- 발행 실패 격리·재시도, 중복 소비 방지, 완료 이벤트 유실 복구, 관리자 재처리로 작업을 추적합니다. 재처리는 원작업과 새 작업의 관계를 남깁니다.
- 같은 경로로 매일 자정(다음 날 00:00) 그날 기록 일일 리포트를 만들고(LLM 미호출), 주간 리포트에는 테마 요약을 더합니다. [학생과 학부모의 한 주](#13-학생과-학부모의-한-주)
- **M2**는 적용 대상인 초5·6 서술·논술 답변의 항목별 점수를 예측합니다. **Gemma**는 SageMaker에서 한 주의 기록과 저녁 질문을 작성합니다. 대표 답변 설명도 Gemma가 쓰며, 학생 글과 저장된 항목별 판정(있으면 M2 항목 점수도)을 사용해 어떤 표현을 근거로 삼았는지 보호자에게 보여 줍니다. [설명 모델 학습·서빙](ml/sllm/README.md)

[리포트 생성·설정·복구](docs/report/report.md) · [이벤트 계약](contracts/events)

### 5.4 주간 테마 생성 → 검수 → 게시

주간 테마는 학년마다 한 주짜리 사건 이야기입니다. 뭉치가 사건 현장에 출동하고, 학생은 월~금 하루 한 문제를 풀 때마다 단서를 하나씩 얻어 후보 네 개 중 정답을 좁혀 갑니다. 이야기·요일별 미션 다섯 개·그림·시작과 종료 영상까지 ai-service의 LangGraph가 한 번에 초안으로 만들고, 관리자가 검수해 게시합니다.

```mermaid
flowchart LR
  A["learning<br/>학년·주 · 성취기준 후보"] --> B["작가<br/>한 주 이야기 · 단서"]
  B --> C["코드 검사<br/>정답 논리 · 금지 표현"]
  C --> D["요일 미션 5개<br/>대화 · 검토"]
  D --> E["그림 · 영상<br/>장면 검토"]
  E --> F["관리자<br/>장면 고르기 · 채택"]
  F --> G["게시<br/>그 주 잠금"]
```

| 단계 | 하는 일 | 확인하는 것 |
|---|---|---|
| 초안 요청 | learning이 학년별로 다음 주 초안을 자동 요청합니다(초3·초4 월요일, 초5·초6 수요일 새벽, 이미 게시된 주는 건너뜀). 관리자도 직접 요청할 수 있습니다. | 유형마다 학기에 맞는 성취기준 후보를 최대 3개 보내고, 작가가 이야기에 맞는 하나를 고릅니다. |
| 한 주 이야기 | 작가 모델 하나가 사건·등장인물·요일별 장면과 단서를 한 번에 씁니다. 사실표가 있는 종류는 후보 네 개와 정답을 코드가 정해 줍니다. | 줄거리 종류 11개 중 7개(동물 두 가지·선물·재료·시간·탈것·소리)는 후보마다 뺄 특징과 차례를 코드가 사실표로 계산합니다. 정답은 어떤 단서로도 빠지지 않는지, 틀린 후보가 모두 빠지고 마지막 하나는 금요일에 빠지는지를 코드가 판정합니다. 단서 문장이 그날 조건과 맞는지는 검토 모델이 요일마다 봅니다. 정답만 가진 특징은 될 수 있으면 마지막 날로 미뤄 답이 일찍 드러나지 않게 합니다. |
| 요일 미션 | 월 분석하기·화 따져 보기·수 새로 만들기·목 문제 해결하기·금 돌아보기 순으로 그날 장면을 소재로 미션을 만듭니다. | 미션 초안 검사(5.5)를 그대로 쓰고, 미션 답이 단서가 되거나 정답을 추리하게 하는 문제는 막습니다. 검토 모델이 예시 답 완결·성취기준·자료를 보고, 요일 검토가 학년 어휘를 봅니다. |
| 그림·영상 | 요일 그림 5장과 시작·종료 콘티 첫 그림을 그리고, 시작·종료 영상은 컷마다 만들어 한 파일로 잇습니다. | 검토 모델이 뭉치 모양, 정답 노출, 그림 속 글자, 장면이 글과 맞는지를 확인해 실패한 그림만 다시 만듭니다. 운영에서는 실패한 영상 컷을 그대로 다시 만들지 않고(`THEME_VIDEO_MAX_REGEN=0`), 움직임을 줄인 안전한 버전으로 한 번 더 만든 뒤에도 실패하면 움직이는 그림으로 대신합니다. |
| 검수·게시 | 관리자가 스토리보드에서 장면별 후보를 비교해 고르고, 필요하면 이야기는 그대로 두고 장면 그림·영상이나 요일 미션만 골라 다시 만듭니다. 채택하면 요일 미션이 게시 전 검토로 넘어갑니다. | 게시하면 요일 미션·기준표 버전을 고정하고 그 학년·주를 잠가, 같은 주에는 다른 테마를 게시하거나 새로 만들고 고칠 수 없게 합니다. 게시한 뒤에도 편집본은 저장할 수 있고, 게시를 내릴 수도 있습니다. |

**주간 테마 장면을 고르는 과정.** 관리자는 스토리보드에서 한 장면의 **현재 선택본**과 다른 후보를 비교한 뒤 **이 버전 사용**을 눌러 그 장면에 쓸 그림을 정합니다.

![관리자 주간 테마 검수. 시작 영상의 최초 생성본(현재 선택)과 재생성 1차, 이 버전 사용 버튼](docs/assets/readme/admin-theme-review.png)

| 항목 | 사용하는 것 |
|---|---|
| 이야기 작가·검토 | OpenAI `gpt-6.1-terra`. `gpt-6-luna`가 검토 지적을 고쳐 쓰지 못해, 한 주 이야기·요일 글·미션·예시 답·대화도 검토와 같은 terra로 씁니다. 영상 콘티·장면 움직임·일부 칸 고쳐 쓰기만 luna입니다. |
| 그림 | OpenAI `gpt-image-2.6-sunburst`, 1536×864. 테마 옷을 입힌 뭉치 그림을 뭉치가 나오는 그림의 첫 참조로 넣어 얼굴과 비율을 맞춥니다. |
| 영상 | Google Veo `veo-3.1-fast-generate-001`, 720p·무음. 매일 영상은 문제 앞 기다림이 되어 시작·종료에만 둡니다. |
| 시간·실패 | 초안 하나의 마감은 25분입니다. 실패한 단계만 사유를 넣어 다시 만들고(단계마다 최대 2회, 운영의 영상 컷은 위 안전한 버전 1회), 끝내 실패하면 실패한 단계와 사유를 관리자 화면에 남깁니다. |

**측정.** 글 단계 마지막 측정(3주 × 4학년 12테마)에서 12개 모두 생성됐고 가장 오래 걸린 테마는 557초였습니다. 결과 원문을 읽어 정답이 틀리거나 풀 수 없는 치명 결함이 0개임을 확인했고, 담당자가 걸린 곳을 검토한 뒤 이 코드로 고정했습니다. 이어 글·그림·영상을 모두 만든 세 테마 실측에서 두 테마가 실패해, 글 쪽 원인 두 가지(요일 검토의 단서 판정, 장면 글 속 뭉치의 손)를 고쳤습니다(`78b0ba4c`). 다시 잰 다섯 테마는 글 단계 5개가 모두 통과했습니다. [테마 생성 그래프·검사](docs/report/ai.md#17-주간-테마-초안-생성-437) · [작가 구조와 측정](docs/report/ai.md#30-미션을-사건-이야기로-부탁-날--이어-가기-날-971-2026-11-24) · [초안 작업·검수·게시](docs/report/learning.md#43-주간-테마-장면-검수주차-편성게시-확정-882-2026-11-23-문서-정리-909)

### 5.5 관리자 콘텐츠·모델·지원 운영

| 운영 대상 | 구현된 흐름 | 현재 구분할 상태 |
|---|---|---|
| **미션·기준표** | 작성·버전 관리 → 미리보기 → 검토 → 게시·중단 | 편집본과 공개본을 분리하고 게시 시 누락 항목 검사 |
| **성취기준 기반 미션 초안** | 기준 선택 → LLM 생성 → 자동 검사·재생성 → 채택 → 검토·게시 | learning·ai·core·관리자 화면 구현 반영 |
| **모델·프롬프트** | 평가 근거 등록 → 사람 승인·범위 선택 → 활성화 이벤트 → 서비스 적용·복귀 | 등록과 활성화는 별도. 평가 범위를 벗어난 활성화 차단 |
| **학생 답변 표현 검토** | 검토자가 표현에 라벨 부여 → 재학습·평가 → 새 모델 후보 등록 | 운영에 적용할 버전은 관리자가 평가 결과를 보고 승인. [재학습·등록 절차](ml/tox/README.md) |
| **신고·문의·공지** | 접수 → 권한 있는 원문 조회 → 검토·응답·판정 정정 → 처리 결과 확인 | 원판정·원답변 보존, 정정의 파생 결과 반영 상태를 구분 |
| **운영 작업** | 상태·큐·감사 이력 조회 → 실패 리포트·분석 대화 재처리 | 접수·실행·완료를 구분하고 중복 처리·감사 누락 방지 |

성취기준 표는 2022 개정 현행 **765개**를 사용합니다. 기존 데모 미션은 초3–6의 다섯 생각 유형에 대응하는 **20개 시드**이며, 데이터에 있는 시드 수와 환경별 공개 미션 수는 다를 수 있습니다.

[미션 초안·성취기준](docs/report/learning.md) · [모델 레지스트리](docs/report/ai.md) · [관리자·신고·정정](docs/report/core-gateway.md#21-신고문의공지도움말-46)

### 5.6 계정·결제·이용 권한

| 영역 | 처리 흐름 |
|---|---|
| 보호자·학생 인증 | 아이디·비밀번호 또는 Google 로그인 → 보호자 동의 → 자녀 등록 → 기기 페어링·PIN → 학생 세션 → 보호자 재인증·복귀 |
| 자녀별 이용권 | 테스트 결제·구독 → 상품 권한 확인 → 기록에 물어보기·리포트 제공 범위 적용 → 사용량 기록 |
| 해지·환불 | 보호자 요청(프리미엄 사용 여부 확인) → 관리자 승인·적격성 재검사 → PG 취소·대조 → 최종 상태 반영. 승인 접수와 환불 완료 구분 |
| 알림 | 업무 변경과 영속 알림 저장 → Redis 중계 → SSE → 사용자 확인 |
| 이관·계정 종료 | 이관 대상 확인·요청 → 상대방 수락·연결 교체, 또는 삭제·탈퇴 절차. 상세 보호 규칙은 [7장](#trust) 참고 |

결제·구독·환불은 **토스페이먼츠 테스트 환경**입니다. 무료 플랜은 주간 테마 문제 5개(월~토), 일일 리포트, 주간 리포트의 학습 수치를 제공합니다. 프리미엄은 **자녀 1명당 월 14,900원**으로 설계했으며, 생각 유형별 추가 미션, 일요일 테마, 기록에 물어보기(하루 30회), 주간 리포트의 한 주의 기록·저녁 질문·대표 답변 설명, 추억 그림책 발급을 포함합니다. [결제·권한 공급](docs/report/core-gateway.md#24-결제구독과-상품-권한-48184419) · [계정·기기](docs/report/auth-account.md)

<a id="models"></a>
## 6. 데이터와 AI 모델 검증

### 6.1 데이터와 역할 분담

| 데이터·모델 | 용도 | 처리·검증 기준 |
|---|---|---|
| **AI Hub 71818** | M2 서술형 글 점수 학습·평가 | 가림 표시·중복 정리, 주제 단위 평가, 전문가 점수와 비교 |
| **AI Hub 545 에세이** | M2 논술형 글 점수 학습·평가 | 학습·평가에 걸친 중복 제거, 채점하지 않은 세부 항목(가중치 0)의 0점은 평균·학습 대상에서 제외, 학습한 주제와 처음 보는 주제 분리 보고 |
| **AI Hub 71818·71819** | 리포트 설명 모델(Gemma 4 26B-A4B) LoRA 학습 | 학생 글·항목 점수를 입력으로, 전문가가 그 점수를 준 이유 문장을 학습 대상으로 사용. 서술·논술을 절반씩 구성해 학습 8,000건·검증 200건을 준비 |
| **AI Hub 71716** | M1 수학 풀이 점검 연구 | 유사 문항 그룹 단위 분할·규칙 기준선 평가. 본 학습 전 |
| **성취기준·자체 미션·기준표** | 서비스 콘텐츠와 요소별 판정 | 초안 자동 검사와 사람 검토·게시, 버전 기록 |
| **자체 판정 평가 답안** | LLM 판정의 요소·결과 일치도 확인 | 대표 5미션 × 20답안, 평가자 2명의 독립 표시. LLM 초안을 활용한 평가용 예시이며 실제 학생 글은 아님 |

학습용 원본·가공 데이터와 가중치는 Git에 넣지 않습니다. AI Hub 자료를 외부 LLM API로 보내지 않으며, 서비스 미션은 자체 콘텐츠를 사용합니다. [M2 학습 코드](ml/m2) · [M1 연구 코드](ml/m1) · [판정 평가 데이터 안내](evaluation/datasets/judgment/README.md)

### 6.2 M2 서비스 입력·출력

| 구분 | 서술형 | 논술형 |
|---|---|---|
| 모델 | `m2-klue-narrative` **3.0** (운영 등록 `3.0-1112b`) | `m2-klue-essay` **3.1** (운영 등록 `3.1-1112b`) |
| 적용 대상 학년 | 초5·6 | 초5·6 |
| 기반 | KLUE/RoBERTa 회귀 | KLUE/RoBERTa 회귀 |
| 입력 | 학년·핵심어 + 학생 글 | 학년·글 종류 + 학생 글 |
| 출력 | 9항목 | 학습 출력 14개 중 구성·내용·표현 3영역 |
| 서비스 점수 | 소수 원점수와 정수 점수. 총점 1–4, 나머지 1–5 | 소수 원점수와 정수 점수 0–3 |
| 점수 변환 | 담당자 제공 `score_cuts.json` | 담당자 제공 `score_cuts.json` |

서비스 적용 대상은 **서술·논술 모두 초5·6**입니다. scoring 코드는 11월 2일 결정으로 논술 초4 입력도 받지만, 운영 승인·활성 범위는 초5·6이고(11월 17일 결정) 논술 미션도 초5부터 게시되어 실제로는 초5·6만 채점합니다. 지시문은 새 모델 입력에 넣지 않습니다. 실제 추론은 해당 배포 환경의 활성 모델과 학년·입력 조건·승인 범위를 확인한 뒤 수행하며, 미승인·미활성 모델은 비활성 응답으로 처리합니다.

### 6.3 M2 평가 결과와 해석

M2가 예측한 점수와 전문가 평균 점수가 얼마나 함께 움직이는지 **Pearson 상관계수**로 측정했습니다. 새로운 주제에서도 같은 경향이 나타나는지 확인하기 위해, 서비스 후보와 같은 설정으로 일부 주제를 학습에서 제외해 평가했습니다.

| 평가 조건 | 서술 3.0 설정 | 논술 3.1 설정 |
|---|---:|---:|
| **처음 보는 주제** | **0.538**: 3개 fold 평균, 범위 0.516–0.551 | **0.452**: 분할 3회 평균, 범위 0.398–0.507 |
| 학습한 주제의 새로운 글 | 0.685: VL 4,000편 | 0.700: VL 5,883편 |
| 사람끼리 상관, 참고 | 1대1 0.694 | 처음 보는 주제 1대1 0.560, 학습한 주제 1대1 0.718 |

표의 모델 수치는 전문가 평균 점수와 비교한 값이고, 사람 간 수치는 평가자 두 명의 점수를 직접 비교한 값입니다. 서비스용 논술 모델은 3.1을 사용합니다. 수치는 M2 담당자가 전달한 평가 결과이며(계산 원자료는 저장소 밖), 같은 표가 [M2 학습·평가 안내](ml/m2/README.md)에 있습니다. [평가 이력(11월 2일 중간 결과)](docs/report/planning.md#23-m2-중간-결과-112-기준)

자체 미션의 **LLM 판정 일치도**는 별도로 평가했습니다. 미션 5개의 예시 답안 100건에 대한 두 평가자 간 가중 카파(QWK)는 0.809였습니다(11월 4일 표시). 11월 13일 실행한 `judge@2`가 판정을 내린 88건에서 사람–AI QWK는 0.792였고, 나머지 12건은 AI가 판정을 보류했습니다. [평가 자료](evaluation/datasets/judgment/README.md) · [판정 결과](evaluation/results/judgment/judgment-p11@1__judge@2__gpt-6-luna.json)

### 6.4 구현과 활성화 상태

| 기능 | 현재 상태 | 적용 조건 |
|---|---|---|
| M2 3.0·3.1 로딩·추론 | 서비스 호환·등록·추론 검증 반영 | 가중치·메타데이터, 활성 버전·승인 범위 필요 |
| M2 판정 교차 확인 | 로컬 기본 꺼짐, AWS prod 설정 켜짐 | `M2_CROSS_CHECK_ENABLED=true`와 유효한 입력·활성 모델 |
| 서술 `content_3` 보정 | 구현·회귀 테스트, **기본 꺼짐** | `M2_CONTENT3_RULE_ENABLED=true`, 승인된 서술 3.0·초5–6만 |
| M1 수학 풀이 모델 | 데이터 처리·규칙 기준선 평가, **본 학습 전** | 서비스는 미학습 비활성 계약 유지 |
| 판정 품질 평가 | 자체 미션 100건의 LLM 판정과 사람 평가 비교 | 학년·입력 형식별 허용 기준과 적용 범위 승인 필요 |

`content_3` 후보 규칙은 모델 원점수와 핵심어 포함 비율을 결합합니다. 나머지 8항목·논술·다른 버전의 채점은 유지하며, 설정을 끄면 기존 점수 경계로 돌아갑니다. 계수는 M2 담당자가 처음 보는 주제 예측에 맞춘 후보 값이며, 허용 기준 확정과 품질 승인 전에는 켜지 않습니다(파일 업로드나 배포만으로 켜지지 않음).

[모델 호환·보정·교차 확인](docs/report/ai.md) · [모델 로딩·활성 버전 동기화](docs/report/scoring.md)

### 6.5 학생과 보호자가 쓰는 AI 기능은 어떻게 평가했나

| 기능 | 바꾼 점 | 같은 조건에서 비교한 결과 |
|---|---|---|
| 보호자 리포트의 대표 답변 설명 | 기본 Gemma에 전문가의 설명을 학습한 LoRA를 적용 | 같은 가상 글 한 편을 모델별로 15회 생성했을 때 상세 설명 규칙을 통과한 출력이 8회에서 14회로 늘었습니다. [생성 조건·검사 규칙](ml/sllm/README.md) |
| 학생의 추억 검색 | 벡터·키워드 검색 전에 ‘몇 월 몇째 주’의 날짜 범위를 코드로 계산하고, 질문 변환이 실패하면 기간을 빼고 찾지 않으며, 기간만 묻는 질문은 그 기간의 최근 회차를 보여 줌 | 가상 학생 6명의 기간 질문 120개에서 다른 기간의 회차가 섞인 질문이 13개에서 0개로 줄었습니다. 관련 기록이 있는 82문항에서 상위 세 결과의 재현율(Recall@3)은 0.626에서 0.984로 올랐습니다. [평가 데이터](evaluation/datasets/memory@2/README.md) · [전후 비교](docs/report/retention-expansion.md) |
| 학생 답변의 표현 필터 | 아이 말투를 학습한 모델을 작은 한국어 모델(KoELECTRA-small)로 증류하고 단어 목록과 결합 | 아이 말투로 만든 평가용 모욕 문장 100개 중 76개를 탐지했고 정상 문장 150개를 잘못 막은 사례는 0개였습니다. 첫 모델은 같은 모욕 문장 중 34개를 탐지했습니다. [표현 분류 평가](ml/tox/README.md) |

<a id="trust"></a>
## 7. 결과의 근거 확인과 학생 데이터 보호

### 7.1 어떤 기록으로 설명했는지 확인합니다

| 확인 지점 | 구현 방식 | 해석 범위 |
|---|---|---|
| 판정의 근거 구절 | LLM이 추출한 구절을 학생 답변 원문과 대조 | 원문 일치를 검사하며 내용의 교육적 타당성은 별도 평가 |
| 상담·리포트의 숫자 | 기록에서 계산한 수치·분자·분모와 대조 | 기록이 부족하면 비율 대신 건수·부족 상태 안내 |
| 인용의 출처 | 답변 ID·버전, 시도·돌아보기와 연결 | 삭제·접근 불가 근거는 이용 불가로 처리 |
| 답변 전후 변화 | 제출 답변을 버전별로 보존하고 비교 | 글의 길이 변화 등을 사고력 점수로 단정하지 않음 |
| 검증 실패 | 규칙 응답·보류·오류로 구분 | 자연어 전체의 의미 정확성을 자동으로 보장하지 않음 |

### 7.2 계정과 학생 기록의 생명주기를 관리합니다

- **동의·접근:** 법정대리인 동의, 현재 보호자 연결, 학생 범위를 확인합니다. 학생·학부모·관리자의 접근 경로와 권한을 구분합니다.
- **원문 열람:** 연결된 보호자는 법정대리인 동의서 1.2(필수)에 동의해야 자녀의 답변·돌아보기 원문을 볼 수 있고, 동의서가 바뀌면 다시 동의해야 이용할 수 있습니다. 학생에게는 첫 이용 때 이를 안내하며, 생각 메모는 학생 본인만 열람합니다.
- **커뮤니티·친구 방:** 학생 커뮤니티 공개는 기본 끔이며 보호자 선택 동의가 있어야 켤 수 있습니다. 동의를 철회하면 공유물을 바로 비공개로 돌리고, 삭제·탈퇴 시 공유물·반응·포인트 기록도 함께 파기합니다. 친구 방은 꾸민 모습만 읽기 전용으로 보여 주고 학생 ID·회차 정보는 내보내지 않습니다.
- **LLM 입력·로그:** LLM 요청의 본문과 메타데이터 어디에도 학생 이름·ID를 넣지 않고, 추억 질문의 별명은 가린 뒤 보냅니다. 낱말 질문과 추억 질문·설명은 저장하지 않으며, 운영 로그에 학생 원문·비밀 키·결제 정보를 남기지 않는 구조를 사용합니다.
- **표현 분류 재학습:** 검토 화면에는 학생 이름·ID 없이 글만 보이고, 재학습 데이터는 클러스터 밖으로 내보내지 않으며 작업이 끝나면 지웁니다.
- **학부모 간 이관:** 상대방 조회 → 요청·재인증 → 수락·재인증 → 현재 보호자 연결 교체를 처리합니다. DB에서도 학생당 현재 보호자는 한 명만 허용합니다. 상담 대화는 함께 옮길지만 고를 수 있고(기본 해제), 수락하면 이전 보호자의 학생 세션·기기 연결을 해제합니다. 이번 배포 범위 밖이라 운영에서는 이관 기능을 꺼 두었습니다.
- **이관 대기:** 보낸 요청이 대기 중이면 탈퇴를, 자녀에게 대기 중인 요청이 있으면 그 자녀의 삭제·연결 해제를 막습니다. 기존 요청 조회·취소·거절은 신규 이관 기능을 꺼도 가능하며, 취소만으로 탈퇴가 실행되지는 않습니다.
- **삭제·탈퇴:** 재인증 후 요청을 접수하고 서비스별 삭제·완료 보고를 추적합니다. 접수와 실제 삭제 완료를 구분하며, 삭제 중 새 작업의 생성·조회도 제어합니다. 학생 삭제가 확정되면 발급한 추억 그림책 기록과 PDF도 함께 지웁니다.

[동의·기기·이관·공개 설정](docs/report/auth-account.md) · [리포트 삭제](docs/report/report.md) · [데이터 관계·무결성](docs/design/erd.md)

<a id="getting-started"></a>
## 8. 실행 방법과 배포 환경

### 8.1 빠른 실행

**필수 환경:** Git, Docker Engine·Compose v2, Node.js 22·npm. 백엔드를 컨테이너 밖에서 개발할 때는 JDK 21과 Python 3.12·uv를 사용합니다. Node 버전은 [Web CI](.github/workflows/_web.yml)의 설정을 기준으로 맞춥니다.

저장소를 받은 뒤 루트에서 다음 순서로 실행합니다. 이미 `.env`가 있다면 복사 단계를 건너뜁니다.

```sh
git clone https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM.git
cd SKN34-FINAL-3TEAM
git switch develop
cp .env.example .env
```

Windows PowerShell에서는 복사 명령으로 `Copy-Item .env.example .env`를 사용할 수 있습니다. `.env`의 DB·RabbitMQ 비밀번호, 내부 토큰, JWT 서명 키를 먼저 채우고 Google 로그인을 사용할 때는 OAuth 설정을, AI 기능을 사용할 때는 선택한 LLM 제공자 설정을 입력합니다.

```sh
# 저장소 루트: 인프라·마이그레이션·백엔드
docker compose up -d --build

# 별도 터미널: 웹
cd frontend/web
npm ci
npm run dev
```

| 대상 | 기본 주소 | 용도 |
|---|---|---|
| Web | http://localhost:5173 | 학생·학부모·관리자 화면, `/api`를 core로 프록시 |
| core-service | http://localhost:8080 | 공개 업무 API |
| learning-service | http://localhost:8081 | 로컬 내부 API 확인 |
| ai-service | http://localhost:8000 | 로컬 AI API 확인 |
| scoring-service | http://localhost:8001 | 로컬 모델 API 확인 |
| report-api | http://localhost:8002 | 로컬 리포트 API 확인 |
| RabbitMQ 관리 | http://localhost:15672 | 로컬 큐·이벤트 확인 |
| MinIO, 선택 실행 | http://localhost:9000 / http://localhost:9001 | 객체 API / 관리 화면 |

기본 Compose에는 MinIO가 포함되지 않습니다. 로컬 객체 저장소가 필요하면 아래 선택 설정을 적용합니다. 서비스 기동만으로 미션 시드·모델 가중치·평가 승인이 준비되는 것은 아닙니다.

<details>
<summary>MinIO 선택 실행·포트 변경</summary>

루트 `.env`에 `MINIO_ROOT_USER`(3자 이상)와 `MINIO_ROOT_PASSWORD`(8자 이상)를 설정한 뒤 실행합니다.

```sh
docker compose -f compose.yaml -f compose.minio.yaml up -d minio
docker compose -f compose.yaml -f compose.minio.yaml run --rm minio-init
docker compose -f compose.yaml -f compose.minio.yaml up -d --build
```

버킷을 초기화하고 ai·learning·scoring·report에 MinIO 접속 설정을 반영합니다. 이후 설정 적용·종료에도 같은 `-f` 조합을 사용합니다. 데이터를 보존하려면 종료 명령에 `--volumes`를 붙이지 않습니다.

앱 포트 충돌 시 `.env`의 `CORE_HOST_PORT`·`LEARNING_HOST_PORT`·`AI_HOST_PORT`·`SCORING_HOST_PORT`·`REPORT_HOST_PORT`, MinIO는 `MINIO_HOST_PORT`·`MINIO_CONSOLE_HOST_PORT`를 변경합니다. Vite는 루트 `.env`의 `CORE_HOST_PORT`를 읽으므로 core 포트를 변경한 뒤 웹 개발 서버를 다시 시작합니다.

</details>

**화면만 살펴보기:** 실제 백엔드·외부 키 없이 현재 MSW 화면을 확인할 수 있습니다. 아래는 PowerShell 예시입니다.

```powershell
cd frontend/web
npm ci
$env:VITE_API_MOCK = 'true'
$env:VITE_SHARED_DEVICE_MOCK = 'false'
npm run dev
```

실제 연동으로 돌아갈 때는 해당 프로세스를 종료하고 위 두 환경 변수를 제거한 뒤 웹을 다시 실행합니다. 개발용 로그인은 운영 빌드에 포함되지 않습니다.

### 8.2 설정과 기본 동작

| 설정 | 용도·기본 동작 |
|---|---|
| `POSTGRES_*`, 서비스별 `*_MIGRATE_PASSWORD`·`*_APP_PASSWORD` | 초기 DB 관리자, DDL 마이그레이션 계정과 DML 앱 계정 분리 |
| `RABBITMQ_*`, `INTERNAL_TOKEN_*`, `AUTH_JWT_SECRET` | 메시징(관리자 1개 + 서비스별 계정 5개)·호출 주체별 내부 토큰·JWT 서명. 실제 값은 Git에 저장하지 않음 |
| `GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET`, `AUTH_WEB_ORIGIN` | Google 로그인·재인증 콜백과 웹 주소 |
| `LLM_PROVIDER`, 선택한 제공자의 키·모델 | LLM 호출. 기본 모델값은 `.env.example`과 실행 환경 확인 |
| `OPENAI_API_KEY` | 판정·되묻기 등 AI 호출과 주간 테마 글·그림 생성. 기본 `LLM_PROVIDER=openai`에서는 없으면 AI 호출과 테마 초안을 쓸 수 없음 |
| `ASSET_S3_BUCKET` | 테마 그림 저장·주소 발급. 비우면 그림 없이 글 초안만 만들고 경고 표시. 로컬 MinIO는 `sagomungchi-local-assets`. 영상(`THEME_VIDEO_ENABLED`·Google 자격 증명)은 로컬 Compose에 전달되지 않고 kind·운영 설정에서만 켬 |
| `REPORT_LLM_ENDPOINT`·`REPORT_LLM_COMPONENT`, `DICT_KOREAN_API`·`DICT_KOREAN_API_KEY` | 선택 기능: 리포트 서술·설명(SageMaker Gemma), 낱말 도우미 사전. 비워 두면 그 기능만 쓸 수 없음 |
| `MEMORY_EMBEDDING_ENABLED=false` | 추억 검색 문서 임베딩 주기 작업. 켤 때는 `OPENAI_API_KEY`와 함께 켬(키 없이 켜면 문서가 실패 상태로 남음) |
| `M2_CROSS_CHECK_ENABLED=false` | M2를 호출하지 않음. 켠 경우에도 scoring 장애는 교차 확인 생략 사유를 기록하고 LLM 판정을 이어감 |
| `M1_CHECK_ENABLED=false` | M1 점검 비활성. 지금은 켜도 호출하지 않음(#501). 학습·입력 연동·품질 승인은 별도 |
| `M2_CONTENT3_RULE_ENABLED=false` | content_3 보정 비활성, 기존 점수 경계 유지 |
| `APP_GUARDIAN_TRANSFER_ENABLED=false` | 신규 이관 대상 조회·요청·수락 비활성. 기존 요청 정리·보호 규칙 유지. 켤 때는 V26 마이그레이션 뒤 아래 웹 플래그와 함께 켬 |
| `VITE_GUARDIAN_TRANSFER_ENABLED=false` | 웹의 신규 이관·수락 동작 노출 제어. 기존 요청 관리 경로 유지 |

환경 변수 목록과 Google OAuth 콜백 설정은 [.env.example](.env.example)을 참고합니다. 위 표는 로컬 Compose 기본값입니다. 설정 변경 뒤 바꾼 값을 읽는 서비스를 `docker compose up -d ai-service core-service learning-service scoring-service`처럼 다시 만들고(DB 비밀번호는 볼륨을 처음 만들 때만 반영), 웹 플래그는 웹 실행·빌드에 반영합니다. MinIO를 사용했다면 같은 `-f` 조합을 유지합니다. `restart`만으로는 환경 변수가 갱신되지 않습니다. 복귀할 때는 플래그를 기본값으로 돌리고 같은 절차를 적용합니다.

### 8.3 개발 중 검증

아래 명령은 각 디렉터리에서 실행합니다. Spring 통합 테스트에는 Docker가 필요하며, 브라우저 테스트는 Playwright Chromium 설치가 필요합니다.

| 위치 | 명령 | 확인 범위 |
|---|---|---|
| `frontend/web` | `npm run lint`, `npm run test:types`, `npm test`, `npm run build` | 정적 검사·타입·Web 단위 검사·빌드 |
| `frontend/web` | `npx playwright install chromium`, `npm run test:browser` | MSW 기반 역할별 화면 회귀 |
| `backend/core-service`, `backend/learning-service` | `./gradlew test` / Windows `./gradlew.bat test` | JUnit·Testcontainers |
| `backend/ai-service`, `backend/scoring-service`, `backend/report-service` | `uv sync`, `uv run ruff check .`, `uv run ruff format --check .`, `uv run pytest` | Python 정적 검사·단위·통합 테스트 |
| 저장소 루트 | `python -O -m unittest discover -s scripts/tests -v` | 저장소 계약 검증기의 회귀 검사. 의존성은 [계약 CI](.github/workflows/ci-contracts.yml) 참고 |

실서비스 E2E는 별도 Compose 스택을 사용합니다. [E2E 실행 절차와 외부 스텁 범위](docs/report/testing-ci.md)를 따라 실행하며, 일반 MSW 화면 테스트와 구분합니다.

<a id="deployment"></a>
### 8.4 환경별 배포와 관측

| 환경 | 구성·배포 방식 | 현재 확인 범위 |
|---|---|---|
| **로컬 개발** | Docker Compose + Vite, 선택 MinIO | 서비스 통합·기능별 재현 |
| **로컬 Kubernetes** | kind·Calico·Ingress·Helm·Argo CD | GitOps 동기화·네트워크 정책·관측 구성 |
| **AWS 데모** | CloudFront·ALB·EKS, RDS·S3, ECR·Secrets Manager | 백엔드는 ECR 이미지 digest PR 승인·병합 후 prod Argo CD 동기화. 웹은 S3 게시·CloudFront 캐시 갱신 |
| **관측·확장** | 서비스·큐·DB 지표, 감사·이벤트·LLM 사용량, HPA·Karpenter | AWS 데모에서 core·learning·ai의 Pod 수와 클러스터 노드 수가 부하에 따라 변하는 과정을 기록했습니다. [자동 확장 측정 기록](docs/report/infra.md#914-aws-데모-부하-시험-2차-hpakarpenter-확장축소-384-2026-11-18) |

```text
feature 브랜치 → develop 통합·CI → main 배포 기준
  → cd-release: 릴리스 계획 검증·이미지 게시 → digest 브랜치와 비교 링크 생성
  → 담당자 PR 생성 → 다른 코드 소유자 승인·병합 → prod Argo CD 동기화 → 배포 후 경로 확인 → PR 댓글 기록
```

AWS 데모의 정규 배포는 **digest PR 승인·병합 뒤 Argo CD 동기화**를 사용합니다. 비상 배포는 승인을 거쳐 `helm-emergency`로 실행하며(12월 7일 발표까지만 유지), 이전 버전으로 되돌릴 때는 해당 digest PR을 revert하고, 그 사이 마이그레이션·API가 바뀌었으면 고친 커밋으로 새 digest PR을 냅니다. [운영 클러스터 구성](docs/design/architecture.md#42-운영-클러스터-eks) · [배포 절차](infrastructure/cd/README.md)

[로컬 kind](infrastructure/kind/README.md) · [AWS 구축·운영](docs/report/infra.md#4-aws-데모-구성-185) · [배포 승인·복귀](docs/report/infra.md#9184-cd-release-digest-pr-전환-858-2026-11-20) · [릴리스 워크플로](.github/workflows/cd-release.yml) · [웹 배포 워크플로](.github/workflows/cd-web.yml)

<a id="results"></a>
## 9. 문제 해결과 검증

### 9.1 대표 문제 해결

| 문제 | 원인·해결 | 확인한 결과 |
|---|---|---|
| 새 M2 모델을 기존 서비스 계약으로 연결 | 서술 9출력·논술 14출력 구조와 입력 메타데이터를 구분하고, 논술 앞 3영역을 서비스 점수로 변환 | 두 모델 등록·활성화·실제 로딩·추론과 점수 경계 일치 확인. [#228 기록](docs/report/ai.md#41-서술-30논술-31-서비스-호환-228) |
| scoring 장애가 판정·되묻기까지 전파 | 교차 확인을 꺼도 scoring을 호출하고 실패를 ai 503으로 전파하던 경로 수정 | 플래그 off 시 미호출, 장애 시 교차 확인 생략 사유 기록. 이미 확정한 판정의 자동 재평가는 없음. [#305 기록](docs/report/ai.md#431-scoring-실패-격리-305-2026-11-04) |
| 탈퇴·이관과 보호자 연결의 정합성 | 상대방 수락·재인증, 잠금 순서, 학생별 현재 연결 고유 제약 적용 | 이관 대기 중 삭제 차단, 동의 누락·기능 off에서도 취소·거절 가능. [#289·#307 기록](docs/report/auth-account.md#6-탈퇴-전-자녀-이관-289) |
| 리포트 생성 결과 유실·재처리 중복 | Outbox·중복 소비 방지·완료 상태 복구·원작업과 재처리 작업 연결 | 재전달·실패 격리·관리자 재처리 경로 검증. [리포트 검증](docs/report/report.md) |
| 배포 후 확인이 진행 중 답변을 다시 제출 | 재사용된 학습 시도의 상태를 확인하고 저장된 답변 경로로 처리 | 진행 중 시도에서 재제출 오류를 피하도록 배포 점검 보완. [PR #377](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/pull/377) |

### 9.2 통합·E2E 검증

| 검증 계층 | 확인하는 내용 | 결과 해석 |
|---|---|---|
| 단위·서비스 통합 | 권한·상태 전이·동시성·모델 점수 변환·파일 생성·복구 | 서비스별 테스트·보고서에서 조건과 결과 확인 |
| API·이벤트 계약 CI | 실제 core 응답 산출물과 OpenAPI, 서비스 간 계약 | 스키마뿐 아니라 변경된 응답·계약 연결 검사 |
| MSW 화면 회귀 | 학생·학부모·관리자 기능과 오류·반응형 표시 | 합성 데이터 기준, 실제 외부 API 성공을 뜻하지 않음 |
| 브라우저 E2E | 관리자 현황, 학생 학습, 학부모 기록·리포트, 테스트 결제 | 11월 20일 야간 CI에서 9개 시나리오 통과. scoring을 뺀 내부 서비스는 실제 실행, Google·LLM·M2·설명 sLLM·토스는 스텁 |

12월 1–2일에는 AWS 데모 릴리스(`bd1c6155`)를 기준으로 학생·학부모·관리자 시나리오를 점검했습니다. 시나리오별 결과와 재시험 항목은 서비스 테스트 보고서에 정리했습니다. [서비스 테스트 계획 및 결과 v1.1.0][service-test] · [Compose E2E 시험 범위](docs/report/testing-ci.md) · [CI 워크플로](.github/workflows)

<a id="93-aws-데모-부하-시험"></a>
### 9.3 AWS 부하 시험 — 1차에서 2차로 바꾼 점

1차 시험에서는 여러 가상 사용자가 같은 자녀의 미션을 풀면서, 75명을 넘겨도 판정 요청이 더 늘지 않았습니다. 2차에서는 더 많은 자녀와 미션에 요청을 분산하고, 부하가 오르고 내릴 때 EKS가 Pod와 노드 수를 실제로 조절하는지 확인했습니다. 두 시험 모두 k6로 웹 요청을 생성했고, LLM 응답에는 2.5~4초 지연을 주는 스텁을 사용했습니다.

| 비교 항목 | 1차 · 11월 5일 | 2차 · 11월 18일 |
|---|---|---|
| 시험 데이터 | 보호자 1계정·자녀 3명, 자녀·미션 조합 15개 | 보호자 14계정·자녀 42명, 자녀·미션 조합 420개 |
| 자동 확장 | core Pod 1개 고정 | HPA로 core·learning·ai를 각각 1~3개 Pod로 조절하고, Karpenter로 노드 추가·회수 |
| API 응답 시간(p95), 가상 사용자 100명 | 159 ms | 136 ms |
| API 응답 시간(p95), 가상 사용자 300명 | 374 ms | 1,042 ms (1초 기준을 넘어 단계 종료 직전 중단) |

**2차에서 확인한 결과.** 가상 사용자 100명 단계에서 learning Pod를 배치할 공간이 부족해지자 Karpenter가 노드를 추가했습니다. 배치 대기부터 새 노드 준비까지 **41초**가 걸렸고, 부하를 낮춘 뒤 두 차례 모두 **약 11분** 만에 추가 노드를 회수했습니다. 300명 단계에서는 세 서비스가 각각 3개 Pod까지 늘었습니다.

```mermaid
---
config:
  gantt:
    barHeight: 30
    barGap: 8
    fontSize: 15
    sectionFontSize: 15
    leftPadding: 90
    rightPadding: 110
---
gantt
  title 확장 · learning Pod 배치 대기부터 (11월 18일, 가상 사용자 100명)
  dateFormat HH:mm:ss
  axisFormat %M:%S
  todayMarker off
  section 노드
  새 노드 준비 41초 :00:00:00, 00:00:41
  section Pod
  배치 대기 37초 :00:00:00, 00:00:37
  기동→Ready (누적 1분 55초) :00:00:37, 00:01:56
```

```mermaid
---
config:
  gantt:
    barHeight: 30
    barGap: 8
    fontSize: 15
    sectionFontSize: 15
    leftPadding: 90
    rightPadding: 110
---
gantt
  title 회수 · 부하 종료부터 (200명 단계, 2회차)
  dateFormat HH:mm:ss
  axisFormat %M:%S
  todayMarker off
  section Pod
  HPA 3→1 축소 5분 5초 :00:00:00, 00:05:05
  section 노드
  노드 0대까지 10분 46초 :00:04:35, 00:10:46
```

<sub>가로축은 경과 시간(분:초)입니다. 1회차(1,000명 단계 중단 뒤)에는 노드 0대까지 11분 20초가 걸렸습니다. [실측 기록](docs/report/infra.md#9145-축소와-d안-삭제-순서)</sub>

시험 계정과 실제 판정에 들어간 요청 수가 달라 응답 시간은 각 시험 조건에서 읽어야 합니다. 2차 고부하 구간을 분석한 결과, DB 부하의 약 82%가 학습 기록과 최근 되묻기를 조회하는 두 쿼리에 집중됐습니다. 이 결과를 바탕으로 인덱스를 추가한 뒤 12월 1일 3차 시험에서 다시 측정했습니다. 300명 단계의 API p95는 1,042ms에서 322ms로, RDS CPU 최대는 72%에서 52%로 줄었습니다. 2차에서 포화였던 400명 단계도 p95 331ms(2차 1,984ms)·CPU 68%(2차 98%)였습니다. 600명 단계는 오류 0.05%로 동작했지만 p95가 1,363ms로 1초 기준을 넘고 CPU가 90~91%여서, CPU 80% 안쪽 여유는 대략 450~500명으로 봅니다. [1차 측정 기록](docs/report/infra.md#9-aws-데모-부하-시험-1차-361) · [2차 자동 확장과 병목 분석](docs/report/infra.md#914-aws-데모-부하-시험-2차-hpakarpenter-확장축소-384-2026-11-18) · [인덱스 적용 후 재측정](docs/report/infra.md#939-aws-데모-부하-시험-3차-learning-인덱스-뒤-재측정-1140-2026-12-01)

<a id="team-docs"></a>
## 10. 팀원과 프로젝트 문서

### 10.1 팀원

역할과 담당 범위는 11월 26일 기획서 v3.0.0을 기준으로 합니다. 대표 기여에는 각 팀원이 작성한 커밋 한 건을 연결했습니다.

| 팀원 | 주요 역할 | 담당 범위 | GitHub | 대표 기여 |
|---|---|---|---|---|
| **김&#8288;태&#8288;윤** | PM · Ops | 일정·범위·산출물, 통합 테스트·모니터링·장애 대응 | [kty2001](https://github.com/kty2001) | [학생 답변 표현 분류 지표와 Grafana 대시보드 구성](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/commit/5dcdfa5162c70ceb68f6559b9463654af6bc4b10) |
| **김&#8288;동&#8288;섭** | APM · Infra | 미션·성취기준 검수, kind·AWS EKS·CI/CD·운영 경보 | [20220348-kim](https://github.com/20220348-kim) | [S3·CloudFront 웹 배포 자동화와 전용 OIDC 역할 구성](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/commit/21478cb3be36eb4f70b4f8417fa0ec6b7c2f4b7d) |
| **김&#8288;재&#8288;현** | Frontend · LLM | 학생·학부모·관리자 웹, LangGraph 분석 에이전트 | [kim-4480](https://github.com/kim-4480) | [LangGraph 분석 대화 에이전트와 SSE 내부 API 구현](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/commit/6ca1c5202a7cd4839f58063e1f4dc60c815b6aa6) |
| **최&#8288;인&#8288;영** | Backend · DB | report·scoring, API·백엔드 검증, PostgreSQL 설계·마이그레이션, 자녀 이관 | [inyoung9629](https://github.com/inyoung9629) | [주간 리포트에 대표 답변 설명 연결](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/commit/2eb9237175ee02475b23094973732ae47150360d) |
| **최&#8288;성&#8288;욱** | LLM · Backend | 프롬프트·미션 초안·판정·되묻기, learning·ai, 분석 에이전트 설계·검증 | [Overlay1010](https://github.com/Overlay1010) | [미션 초안 생성과 자동 검사 API 구현](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/commit/482a14a6d9f14f21497179278a880b191e328a4f) |
| **황&#8288;수&#8288;빈** | ML/DL | M2 학습·평가, 판정 품질 평가 도구·자료, 데이터 전처리 | [subinss838](https://github.com/subinss838) | [M2 서술·논술 모델의 새 주제 검증 옵션 구현](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/commit/613675e15f7775fce57853a9bf898bbe00e05ec0) |

**프로젝트 회고**

- 학부모 상담에서 “무엇이 달라졌는지” 설명하려면 최종 답 한 편으로는 부족했습니다. 첫 답·되묻기·보완 답을 같은 활동에 연결해, 보호자가 설명을 읽으며 학생의 표현을 직접 대조할 수 있게 했습니다. [학습 기록이 보호자의 근거가 되는 예시](#22-기록이-답변의-근거가-되는-예시)
- 1차 부하 시험에서는 가상 사용자를 늘려도 같은 자녀의 미션에 요청이 몰렸습니다. 2차에서는 시험 데이터를 여러 자녀와 미션으로 나눠 자동 확장을 관찰했고, 부하가 집중된 두 조회 쿼리를 찾아 인덱스를 보완했습니다. [시험 조건을 바꾼 이유와 측정 결과](#93-aws-데모-부하-시험)

### 10.2 문서 바로가기

| 목적 | 문서 |
|---|---|
| 서비스 범위·개발 규칙 | [프로젝트 문서 안내](docs/README.md) · [기능 명세](docs/design/functional-spec.md) · [유스케이스](docs/design/usecase.md) |
| 사용자 경험 | [사용자 흐름](docs/design/user-flow.md) · [화면 설계 안내](docs/screen-design/README.md) |
| 시스템·데이터 구조 | [아키텍처](docs/design/architecture.md) · [ERD](docs/design/erd.md) · [클래스](docs/design/class-diagram.md) |
| API·이벤트·상태 | [API 명세](docs/design/api-spec.md) · [OpenAPI](contracts/openapi) · [이벤트](contracts/events) · [시퀀스](docs/design/sequence-diagram.md) · [상태](docs/design/state-diagram.md) |
| AI·모델 | [AI 구현·검증](docs/report/ai.md) · [scoring](docs/report/scoring.md) · [M2 학습](ml/m2/README.md) · [리포트 설명 모델](ml/sllm/README.md) · [판정 평가 자료](evaluation/datasets/judgment/README.md) · [평가 도구·자료](evaluation) |
| 실행·운영·검증 | [로컬 실행](#getting-started) · [DB 개발](docs/report/db-dev-guide.md) · [테스트·CI](docs/report/testing-ci.md) · [AWS](docs/report/infra.md#4-aws-데모-구성-185) |
| 기획·제출 이력 | [기획 결정과 변경 근거](docs/report/planning.md) · [서비스 기획 방향(2026-11-06)](docs/report/planning.md#3-서비스-기획-방향-리텐션일일-리포트-2026-11-06-p20p25) · [기능 제안·결정 문서](docs/proposals) · [저장소에 보관된 제출 산출물](docs/outputs) |
| 최종 발표·제출 자료 | [발표 자료 v0.3.0 (12월 3일)][slides] · [기획서 v3.0.0](https://drive.google.com/file/d/1T_TAtpbO1Xif7eXzwqBDjqPfvfGKuSkA/view?usp=drivesdk) · [서비스 테스트 v1.1.0][service-test] · [자체 sLLM 개발·평가 v1.0.0](https://drive.google.com/file/d/1GTOKiqBOJr9Xj4Gw5Tl0kHzij8xyiSl1/view?usp=drivesdk) |

제출 산출물에는 이전 제출 시점의 문서도 포함됩니다. 현재 구현 계약은 기능·API·ERD와 주제별 구현 보고서를 함께 확인합니다. 개발은 `feature/* → develop → main` 흐름으로 진행합니다.

[slides]: https://drive.google.com/file/d/1NfIStW55zM3JbswhH1Gooqv65aqlPAnN/view?usp=drivesdk
[service-test]: https://drive.google.com/file/d/1fyr7wQAL-ClHsunF7ds0_rsg5qwgCkFA/view?usp=drivesdk
