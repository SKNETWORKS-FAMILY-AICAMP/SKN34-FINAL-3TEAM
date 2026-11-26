# 사고뭉치 시스템 구성도 검토 비교

2026년 11월 26일 기준으로 첨부한 AWS 구성도와 Claude·Codex의 검토 결과를 대조했다. CloudFront의 정적 파일·API 분기, core-service의 공개 API 역할, RabbitMQ 작업 큐, ai-service의 SageMaker 호출은 구현과 일치한다. 발표 전에 우선 손볼 부분은 재학습과 외부 통신의 경계, 리포트 완료 알림, 분석 대화의 근거 조회, SageMaker의 VPC 연결이다.

## Codex의 첫 검토에서만 짚은 부분

| 위치 | 그림에 반영할 수정 |
| --- | --- |
| 리포트 생성·알림 | `report-worker → learning`에 **학습 기록 조회**, `report-worker → ai`에 **주간 서술·설명**을 붙인다. 일일 리포트는 템플릿으로 생성한다. `report-worker → RabbitMQ → core`에 **완료·실패 이벤트**를 추가한다. core는 알림을 저장하고 Redis Pub/Sub를 통해 브라우저의 SSE 연결을 담당하는 core 인스턴스에 전달한다. [생성 흐름](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/docs/design/architecture.md#L165) · [이벤트 계약](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/contracts/events/report-messages.md#L7) |
| 분석 대화 | `learning → ai`는 판정·되묻기·임베딩 호출이다. 학부모 분석 대화에서는 `ai → learning`으로 허용된 학생의 학습 기록을 조회한다. 두 방향을 구분해서 표시한다. [서비스 간 통신](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/docs/design/architecture.md#L94) |
| RDS 연결선 | 현재 SQL 선은 Redis에서 출발하는 것처럼 보인다. RDS 칸에 `core → core_db`, `learning → learning_db (pgvector)`, `report-api·worker → report_db`를 적고 Redis에는 `core ↔ Redis`를 연결한다. [서비스별 저장소](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/docs/design/architecture.md#L17) |
| S3 접근 | React 정적 파일은 CloudFront가 OAC로 비공개 웹 버킷에서 읽는다. 테마 그림·영상은 ai가 S3에 저장하고 learning이 서명 URL을 발급하면 브라우저가 직접 읽는다. 오른쪽 S3 칸에 **missions · reports · models**와 **테마 미디어는 서명 URL로 조회**를 적는다. [S3와 테마 자산 접근](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/infrastructure/aws/README.md#L45) |
| 네트워크·LLM 표기 | 퍼블릭·프라이빗 서브넷은 각각 2a·2b에 있다. 브라우저 → CloudFront는 HTTPS, CloudFront → ALB는 HTTP다. 일반 LLM의 데모 설정은 **OpenAI 사용 · Claude 선택 가능**으로 적는다. [VPC 설정](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/infrastructure/aws/demo-stack.json#L12) · [진입 경로](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/infrastructure/aws/README.md#L26) · [AI 배포 설정](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/infrastructure/gitops/environments/prod/ai-service.json) |

## Claude가 짚었고 Codex의 첫 검토에서 놓친 부분

| 위치 | 대조 결과와 권장 표기 |
| --- | --- |
| NAT 화살표 | 주황선이 재학습 상자 바로 옆에서 나와 학생 글이 외부 AI로 전송되는 것처럼 보인다. 외부 호출은 **ai → NAT → 외부 AI API**, **core → NAT → Google OAuth·토스 서버 API**로 표시한다. 재학습의 운영 설계에는 learning·core 내부 API와 S3 Gateway 엔드포인트를 연결한다. [재학습 통신 범위 #730](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/issues/730) |
| SageMaker 위치 | 배포 스크립트가 모델과 엔드포인트 설정 양쪽에 `VpcConfig`를 지정하며, private subnet 2a·2b와 전용 보안 그룹을 사용한다. **SageMaker는 AWS 관리형 서비스 영역에 표시하고, 모델 컨테이너와 private subnet의 VPC 연결을 점선으로 표시**한다. ai → SageMaker Runtime의 `InvokeEndpoint` 선은 유지한다. 이 선은 추론 요청을, 점선은 모델 컨테이너의 네트워크 연결을 뜻한다. [생성 코드](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/infrastructure/aws/sagemaker_explanation.py#L293) · [서브넷·보안 그룹](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/infrastructure/aws/sagemaker/explanation-endpoint.json#L18) · [AWS VPC 연결 설명](https://docs.aws.amazon.com/sagemaker/latest/dg/host-vpc.html) |
| Discord 알림 | **Grafana 운영 경보 · Argo CD 배포 알림**으로 적는다. 두 시스템은 같은 채널에 서로 다른 웹훅으로 전송한다. A 계정에서 각각 시험 알림을 수신한 기록이 있다. [확인 기록 #1003](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/issues/1003) |
| RDS 사양 | **PostgreSQL · db.t4g.small · 단일 인스턴스 · Single-AZ**로 적는다. 서비스별 DB는 이 인스턴스 안에 있다. [RDS 설정](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/infrastructure/aws/demo-stack.json#L103) |
| Redis 한도 | **SSE 알림 중계 · 기기 페어링 · 가입·비밀번호 로그인 IP 한도**로 구체화한다. 로그인 IP 한도는 관리자·학부모의 비밀번호 로그인에 적용된다. [로그인 한도 #1054](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/issues/1054) |
| 미디어·AWS 권한 | 미디어 상자에는 **이미지 – OpenAI / 영상 – Google Veo**, EKS에는 **Pod Identity로 서비스별 AWS 권한 부여**를 적는다. [미디어 모델 설정](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/backend/ai-service/app/config.py#L141) · [Pod Identity 설정](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/infrastructure/eks/cluster.json#L18) |

## 두 평가가 공통으로 짚은 부분

- **재학습 배치의 상태** — `tox-retrain` 상자에 **로컬 kind 검증 완료 · 운영 EKS 적용 예정**을 표시한다. 로컬에는 CronJob과 NetworkPolicy가 구현되어 있고, 후보 모델 등록과 실패 경보도 검증했다. 재학습은 새 라벨이 200건 이상일 때 수행하며 후보 모델 활성화에는 사람의 승인이 필요하다. [이슈 #730](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/issues/730) · [kind 검증 기록](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/docs/report/infra.md#L2141) · [후보 등록 조건](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/ml/tox/README.md#L96)
- **배포 흐름** — GitHub Actions가 ECR에 이미지를 게시하고 digest 갱신 PR을 열 수 있는 링크를 제공한다. 사람이 PR을 생성하고 승인·병합하면 Argo CD가 main을 동기화한다. 그림의 **digest PR 승인 = 배포**를 **digest PR이 main에 병합된 뒤 자동 배포**로 바꾼다. [배포 절차](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/infrastructure/cd/README.md#L3)
- **도메인** — 브라우저 → CloudFront의 HTTPS 선 옆에 **가비아 DNS · www.sagomungchi.co.kr CNAME → CloudFront**를 주석으로 적는다. DNS는 브라우저가 접속할 주소를 해석한다. [도메인 설정](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/infrastructure/aws/README.md#L26)

## 발표에서 사용할 개수와 검토 범위

**“논리 서비스 5개를 앱 워크로드 6개로 배포했습니다. report-service는 조회 API와 생성 워커로 나뉩니다. 그림에는 주요 네임스페이스 4개를 표시했습니다.”** 실제 클러스터 구성에는 그림에 적힌 app·platform·observability·argocd 외에 ESO의 external-secrets와 컨트롤러가 있는 kube-system도 있다. [서비스 경계](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/docs/design/architecture.md#L15) · [배포 단위와 네임스페이스](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/blob/0d9d1157e8c56dbd610c1ec9d1f872055511e41b/infrastructure/gitops/environments/prod/README.md#L9)

근거는 로컬에 저장된 [main 커밋 0d9d1157](https://github.com/SKNETWORKS-FAMILY-AICAMP/SKN34-FINAL-3TEAM/commit/0d9d1157e8c56dbd610c1ec9d1f872055511e41b), GitHub 이슈의 실행 기록, AWS 공식 문서다. 이번 검토에서는 AWS 계정의 현재 리소스나 실제 API를 직접 조회하지 않았다.
