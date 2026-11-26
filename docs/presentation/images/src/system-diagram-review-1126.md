# 시스템 구성도 수정 항목 (2026-11-26)

검토 기준: origin/main 배포 설정·호출 코드·이벤트 계약, A 계정 AWS 리소스(서브넷·NAT·CloudFront·SageMaker) 조회.
출처: "저" = 조정 세션 검토, "코덱스" = 코덱스 검토.

## 수정 항목

| 우선 | 위치 | 문제 | 수정안 | 출처 | 판정 (근거) |
|---|---|---|---|---|---|
| 1 | report-worker 흐름 | 워커에서 흐름이 끊겨 무엇을 읽고 완료를 어떻게 알리는지 안 보임 | report-worker → learning(학습 기록 조회), → ai(주간 서술·설명), → RabbitMQ → core(완료·실패 이벤트). 일일 리포트는 "템플릿" 표시 | 코덱스 | ✅ 맞음 (`learning_client`·`ai_client`, `report.completed/failed` 계약, `daily.py` 모델 없음) |
| 2 | 알림 | 사용자가 리포트 완료를 아는 경로가 없음 | core → Redis Pub/Sub → core SSE → 브라우저 | 코덱스 | ✅ 맞음 (`NotificationRedisSubscriber`) |
| 3 | 분석 대화 | AI가 어떤 데이터로 답하는지 안 보임 | ai → learning(허용된 학습 기록 조회) 선 추가. 기존 learning → ai는 판정·되묻기·임베딩 | 코덱스 | ✅ 맞음 (ai `learning_url`, 11/26 A trace에서 learning `/internal/records/...` 호출 확인) |
| 4 | tox-retrain CronJob | EKS에서 매주 도는 것처럼 보임 | "로컬 kind 검증 완료 · EKS 적용 예정(#730)" 표시. 새 라벨 200건 이상일 때만 학습, 결과는 후보 모델로 등록 | 둘 다 | ✅ 맞음 (A에 CronJob 없음) |
| 5 | 배치 작업 → NAT 화살표 | 재학습이 외부로 나가는 것처럼 읽힘(학생 글 외부 반출 금지와 충돌) | NAT로 가는 외부 API 선은 AI 처리 박스에서 나오게. tox-retrain은 S3·내부 API로만 연결 | 저 | ✅ 유효 |
| 6 | Argo CD 문구 | "digest PR 승인 = 배포"는 틀림(승인만으로는 main이 바뀌지 않음) | "digest PR 병합 후 자동 배포". 공간이 되면 "Actions가 ECR 게시·PR 링크 제공 → 사람이 PR 생성 → 승인·main 병합 → Argo CD 동기화" | 코덱스 | ✅ 맞음 (`infrastructure/cd/README.md` 절차) |
| 7 | RDS 연결선 | 선이 Redis → RDS로 읽힘 | RDS 상자에 core → core_db, learning → learning_db(pgvector), report-api·worker → report_db 표기. Redis는 core ↔ Redis로 연결 | 코덱스 | ✅ 타당 |
| 8 | RDS 표기 | 사양이 안 보임 | "단일 인스턴스 db.t4g.small · 단일 AZ" | 저 | ✅ 유효 (멘토링 RDS 부하 질문 대비) |
| 9 | 서브넷 | 가용 영역 구분이 안 보임 | Public Subnets (2a·2b), Private Subnets (2a·2b), NAT Gateway는 2a 1개 | 코덱스 | ✅ 맞음 (AWS 서브넷·NAT 조회) |
| 10 | 접속 경로 | 프로토콜·도메인이 없음 | 브라우저 → CloudFront HTTPS, CloudFront → ALB HTTP, CloudFront → 웹 S3 OAC, 가비아 DNS CNAME `www` → CloudFront | 둘 다 | ✅ 맞음 (CloudFront 원본: core `http-only`, web OAC) |
| 11 | S3 상자 | 파일 소유자가 불분명 | missions · reports · models로 구분. 테마 그림·영상은 ai가 S3에 쓰고 learning이 서명 URL을 발급, 브라우저가 그 URL로 읽음(React 정적 배포 경로와 구분) | 코덱스 | ✅ 맞음 (`theme_draft/nodes/images.py` 업로드, `AssetUrls.kt` presigned GET) |
| 12 | 외부 LLM 표기 | 실제 설정값이 안 보임 | "OpenAI (설정값) · Claude (선택 가능)". 이미지·영상은 "Google Veo · 이미지 생성"처럼 제공자 표기 | 둘 다 | ✅ 맞음 (prod `ai-service.json` `LLM_PROVIDER=openai`, `video_provider=veo`) |
| 13 | Redis 설명 | 요청 횟수 제한 범위가 모호 | "가입·로그인 IP 한도" 등으로 구체화(#1054) | 저 | ✅ 유효 (작은 보완) |
| 14 | Discord 표기 | 운영 경보만 적힘 | "운영 경보 · 배포 알림"(Argo CD 전용 webhook, #1003) | 저 | ✅ 유효 (작은 보완) |
| 15 | 권한 | 서비스별 AWS 권한이 안 보임 | EKS 박스에 "Pod Identity(서비스별 IAM)" 한 줄 | 저 | 선택 |

## 철회한 항목

| 위치 | 처음 지적 | 철회 이유 |
|---|---|---|
| SageMaker 엔드포인트 | VPC 밖(AWS 관리형)으로 옮기라고 함 | SageMaker 모델에 VPC 설정이 있고 private subnet 2a·2b에 연결돼 있음. **지금 위치(Private Subnet 안)가 맞음** |

## 그대로 두면 되는 것

| 항목 | 이유 |
|---|---|
| CloudFront 정적 파일 / `/api/*` 분기, ALB → core | 구현과 일치 |
| report-api(조회)·report-worker(생성) 분리 | 구현과 일치 |
| ai-service → SageMaker (주간 리포트 서술·설명) | 호출 주체가 ai-service로 맞음 |
| 네임스페이스 app · platform · observability · argocd | 실제 클러스터와 일치 |
| Langfuse 제외 | #379를 대체로 닫음(관측은 Prometheus·Tempo·Grafana) |
| S3 Gateway 엔드포인트, RunPod → S3 가중치 반입, Secrets Manager → ESO, HPA·Karpenter | 구현과 일치 |

## 발표용 한 장이라면 먼저 넣을 것
1. 리포트 완료 이벤트가 core로 돌아와 알림(Redis → SSE)으로 가는 선 (1·2번)
2. AI가 learning에서 근거를 읽는 선 (3번)
3. tox-retrain "적용 예정" 표시와 NAT 화살표 위치 (4·5번)
4. Argo CD "병합 후 자동 배포" 문구 (6번)
