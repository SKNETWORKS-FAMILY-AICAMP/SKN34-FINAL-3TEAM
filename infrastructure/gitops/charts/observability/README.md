# 로컬 관측 수집 기반 (#171)

## EKS 최소 관측 구성 (#185)

`environments/prod/observability.json`은 `platform-observability` 노드그룹(`scheduling`의 nodeSelector·toleration)에서 Collector·Prometheus·Grafana를 실행하기 위한 설정이다. SNS·Lambda·Langfuse는 추가하지 않는다. `scheduling` 기본값은 비어 있어 local 배치는 바뀌지 않는다. 기본 local values의 emptyDir 동작은 유지하며 prod만 Prometheus gp3 4Gi·Grafana gp3 1Gi PVC를 사용한다. PVC에 Helm keep을 적용해 uninstall 시 보존한다. 직접 PVC를 삭제하면 StorageClass Delete 정책으로 EBS가 삭제될 수 있다. 보존 PVC를 재사용할 때는 Helm 소유권을 확인한다.

prod 예약량은 CPU 250m·메모리 544Mi, limit 합계 CPU 1250m·메모리 1152Mi다. Prometheus는 3일·2GB 보존 제한을 함께 사용한다. 보존 한도는 WAL·head의 전체 디스크 사용 상한이 아니며 여유 공간을 따로 확인한다. Grafana와 Prometheus는 PVC의 RWO 사용을 위해 Recreate로 갱신한다. 이 구성은 단일 replica여서 재시작·AZ 장애 시 관측 중단이 가능하다.

호출 흐름: 앱 OTLP(활성화된 경우) → Collector:4317/4318 → Prometheus:8889 scrape, RabbitMQ:15692 → Prometheus → Grafana 경보 평가 → Discord HTTPS 웹훅. `observability-platform-network.json`을 platform에 적용해 Prometheus 라벨의 15692 접근만 추가한다. Grafana alerting 활성화 시 DNS·Prometheus 외 공인 IPv4 TCP 443을 허용한다. 기본 NetworkPolicy는 FQDN 필터가 아니므로 Discord 전용 도메인 제한은 아니다. 외부 Ingress는 만들지 않고 운영자는 명시적 kubeconfig의 port-forward로 접근한다.

`observability-credentials` Secret에는 GRAFANA_ADMIN_USER·GRAFANA_ADMIN_PASSWORD를, prod의 discord-alert-webhook Secret에는 DISCORD_WEBHOOK_URL을 안전하게 입력한다. 비밀 값은 Helm values·ConfigMap·Git에 넣지 않는다. admin Secret은 PVC에 저장된 Grafana 사용자의 비밀번호를 자동 회전하지 않는다. 기존 PVC 재사용 시 최초 로그인 정보를 확인한다.

Grafana contact point·notification policy·경보 3개를 파일로 provision한다. target down(3분), RabbitMQ ready messages >100(10분), memory watermark >80%(5분)은 초기 기준이다. no-data/error는 별도 상태로 보고하며 정상으로 숨기지 않는다. 실측 부하 기반 임계값 확정이나 서비스 SLA 검증은 아니다. 등록한 경보와 datasource는 파일에서 수정한다.

2026-11-03 revision 1은 웹훅 권한 대기로 경보가 비활성이었으나, 웹훅 제공 후 revision 2에서 alerting을 활성화했다. Discord URL은 admin Secret과 분리된 discord-alert-webhook의 DISCORD_WEBHOOK_URL 키로 저장한다. 실제 웹훅의 서버·채널 ID를 확인하고 URL을 출력하지 않았다. 경보 3개는 Grafana에서 health=ok·inactive로 평가됐다. 통지·복구 검증 결과는 [#185 보고서](../../../../docs/report/infra.md#4-aws-데모-구성-185)를 따른다.

현재 AWS 앱의 Java agent는 비활성이며 이 최소 배포에서는 앱을 재시작하지 않는다. Collector scrape 성공만으로 실제 JVM·HTTP 지표 수집을 주장하지 않는다. core·learning agent의 기존 JAVA_TOOL_OPTIONS 병합과 rolling update 여유 자원은 후속으로 다룬다. ALB/RDS CloudWatch datasource·조회 IAM, 전체 앱 계측, 노드 exporter·metrics-server·Langfuse는 이번 chart에 추가하지 않는다.

적용 순서: 관측 Secret 준비 → chart lint/template 및 정책 검토 → namespace·platform 수집 정책 → Helm 배포 → PVC/Ready·Prometheus target/query·Grafana 경보·Discord 수신·기존 앱 및 노드 자원 확인. 자원 압박이나 기존 앱 장애가 발생하면 관측 Deployment를 0으로 축소해 부하를 제거하고 PVC는 보존한다. 앱 자원 예약량을 낮추지 않는다.

## DLQ 큐별 적재 경보 (#187)

`prometheus.rabbitmqDlqMetrics.enabled`(기본 false)를 켜면 기존 `rabbitmq` job은 그대로 두고 같은 15692 포트의
`/metrics/detailed?family=queue_coarse_metrics`를 `rabbitmq-dlq` job으로 수집한다. metric relabel로
`rabbitmq_detailed_queue_messages` 중 `<큐>.dlq`만 남겨 시계열은 정의된 DLQ 수만큼이다. Prometheus→RabbitMQ 15692 허용 범위 안이다.
`grafana.alerting.rules`에 `job="rabbitmq-dlq"` 규칙이 있는데 이 값이 꺼져 있으면 Helm 렌더가 실패한다.
Prometheus는 ConfigMap 변경을 다시 읽지 않으므로 이 값이 켜질 때만 Pod template annotation을 붙여 켜고 끌 때 Pod를 다시 만든다.

`grafana.alerting.interval`·`groupWait`·`groupInterval`·`repeatInterval`은 기본값이 위 운영값(1m·30s·5m·4h)과 같아 기존 렌더를 바꾸지 않는다.
규칙마다 `noDataState`(기본 `NoData`)를 지정할 수 있다. 업무별 오류율·지연처럼 요청이 없으면 값이 없는 규칙은 `OK`로 둔다.
지표 수집 자체의 부재는 별도 규칙(`app-metrics-missing`, target down)이 알린다.

prod values에는 #187 규칙 13개(DLQ, 월 비용 80%·미산정 호출, core·learning HTTP 지표 부재, 인증·학습 저장·AI·리포트·결제 5xx 비율과 p95 지연)를 추가했다.
임계값은 초기 기준이며 서비스 SLA가 아니다. 비용·업무 규칙은 core·learning의 Java agent 지표가 필요하므로 prod `core-service.json`·`learning-service.json`의
`javaAgent.enabled`·`networkPolicy.egressToCollector`를 함께 켰다. 2026-11-17 재가동 때 AWS에 적용했다(infra 8장·9.8.3). 규칙 목록·검증은 [경보 검증](../../operational-alerts/README.md)을 따른다.

## trace 저장 (Tempo, #187)

`tempo.enabled`(기본 false)를 켜면 Tempo 2.10.10 단일 바이너리(OTLP gRPC 4317, HTTP API 3200)를 배치한다.
Collector에 `otlp/tempo` exporter와 traces pipeline이 생기고, Grafana에 datasource `Tempo`(uid `tempo`)가 추가된다.
NetworkPolicy는 Collector→Tempo 4317, Grafana→Tempo 3200만 연다. Collector·Grafana는 설정을 시작 시에만 읽으므로
Tempo를 켜고 끌 때 Pod template annotation으로 재생성된다. 보존은 `tempo.retention`(기본 24h, #784 전 72h), prod는 gp3 2Gi PVC(Helm keep)다.

### trace 장애 격리 (#784)

#384 부하 시험에서 Tempo가 OOM으로 재시작을 반복하자 Collector가 지표까지 거부했다. `otlp/tempo` 대기열(배치 500개)과 기본 재시도(최대 5분)가
trace를 메모리에 쌓아 프로세스 전체 기준인 `memory_limiter`(192MiB)에 닿았고, 같은 limiter를 쓰는 metrics pipeline도 수신을 거부했다.
그래서 trace 경로를 다음처럼 묶었다(Tempo 또는 Langfuse trace를 켤 때만 렌더되고, 기본·local 렌더는 바뀌지 않는다).

- traces pipeline은 자기 limiter `memory_limiter/traces`(`collector.traceLimits.memoryLimitMiB` 144, spike 32 → 112MiB부터 거부)를 쓴다.
  metrics의 192MiB(soft 약 154MiB)보다 먼저 trace만 거부해 지표 수신이 남는다.
- trace exporter 대기열은 바이트 단위 `queueMiB`(16MiB)로 막고, 재시도는 `retryMaxElapsed`(30s) 뒤 버린다. 값을 바꾸면 annotation으로 Collector가 재생성된다.
- Tempo는 limits 1Gi·requests 256Mi와 `GOMEMLIMIT` 800MiB, ingester 블록 64MiB·5분, 수집 속도 8MiB/s(burst 12MiB)·살아 있는 trace 5,000개·trace당 2MiB로 묶는다.
  설정 내용 checksum으로 Pod가 재생성된다.
- 별도 trace Collector는 앱의 신호별 endpoint·NetworkPolicy 변경과 관측 노드 Pod 추가가 필요해 쓰지 않았다. 앱 trace 표본 추출(sampler)도 실패 요청 trace를 잃어 넣지 않았다.
  kind 검증은 [infra 9.15](../../../../docs/report/infra.md#915-tempo-장애와-지표-수집-격리-784-2026-11-18)를 따른다.
앱 쪽은 app-service chart의 `tracing.enabled`와 `networkPolicy.egressToCollector`를 켠다. Langfuse 경로(`collector.traces`)와 함께 켜면 두 곳에 모두 보낸다.
Tempo 3.x는 설정 형식 차이를 확인하지 않아 쓰지 않았다.

## 대시보드 (#984)

`grafana.dashboards.enabled`(기본 false, local·prod true)를 켜면 chart의 `dashboards/*.json`을 ConfigMap `grafana-dashboards`로 만들어
Grafana 파일 provider로 provision한다. 파일마다 대시보드 하나다.

| 파일 | uid | 지표 | 근거 |
|---|---|---|---|
| `expression-toxicity.json` | `expression-toxicity` | learning `expression_toxicity_checks_total` | #984 |
| `llm-calls.json` | `llm-calls` | core `llm_call_duration_seconds`·`llm_call_tokens_total` | #1028 |
| `ai-quality.json` | `ai-quality` | ai `ai_judgment_results_total`·`ai_analysis_fallbacks_total`·`ai_guard_blocked_total`, core `llm_user_ratings_total`(분석 대화 학부모 평가, 패널 7·8) | #1030, #1163 |

Prometheus 보존(local 1d, prod 3d)보다 긴 주간 비교는 DB 조회로 본다(판정 `docs/report/ai.md` 28.2, 분석 대화 평가 28.4).
대시보드는 UI 수정이 막혀 있고 파일에서 고친다. provider가 60초마다 다시 읽어 Pod를 다시 만들지 않는다.
설명은 [learning 보고서 16절](../../../../docs/report/learning.md) "운영 지표 구현"을 따른다.

## 기존 로컬 구성과 검증 이력

Collector는 metrics와 traces(Tempo, 위 절)를 받는다. 아래는 처음 local 구성 때의 기록이다.

이 chart는 검증 전용 kind 클러스터의 `observability` namespace에 OTel Collector, Prometheus, Grafana를 배치한다. Collector의 OTLP 수신(4317/4318)과 Prometheus exporter(8889), RabbitMQ 기존 metrics(15692) 수집, Grafana Prometheus datasource만 포함한다. Grafana는 `observability-credentials` Secret의 `GRAFANA_ADMIN_USER`·`GRAFANA_ADMIN_PASSWORD`를 참조한다. UI는 외부 Ingress 없이 필요한 동안만 port-forward로 조회한다.

Grafana 13.3.0의 저메모리 첫 기동은 60초를 넘어 startup probe를 300초로 두고, local `emptyDir` 데이터 특성에 맞춰 `Recreate` 전략을 사용한다. 실제 전용 kind에서는 세 Pod가 Ready였고 Collector→Prometheus 합성 gauge 값 7과 Grafana datasource 등록을 확인했다. [검증 범위와 실패 수정 기록](../../../../docs/report/infra.md#23-관측)을 따른다.

로컬 Prometheus와 Grafana 데이터는 각각 `emptyDir`이어서 Pod 재생성 시 사라진다. 운영 장기 보관·EKS 자원과 Langfuse 자체 호스팅은 #185 환경에 맞춰 별도로 구성한다. Langfuse 공식 chart의 최소 자원 요구는 현재 Docker 메모리 한도보다 크므로 이 로컬 chart에 숨겨서 추가하지 않는다.

이미지 고정 근거: [OTel Collector v0.164.0](https://github.com/open-telemetry/opentelemetry-collector/releases/tag/v0.164.0), [Prometheus v3.15.1](https://github.com/prometheus/prometheus/releases/tag/v3.15.1), [Grafana v13.3.0](https://github.com/grafana/grafana/releases/tag/v13.3.0).

Discord 알림의 Source/Silence 링크는 외부 Grafana Ingress를 만들지 않아 localhost:3000을 가리킨다. 수신자가 바로 공개 웹으로 접근할 수 있는 링크가 아니다. 운영자는 명시적 EKS kubeconfig로 observability의 svc/grafana를 로컬 3000:3000에 port-forward한 뒤 접근한다. Grafana를 공개하기 위해 임의 Ingress나 인증 우회를 추가하지 않는다.
