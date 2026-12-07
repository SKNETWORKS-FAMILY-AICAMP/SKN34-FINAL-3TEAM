# scoring 모델 서비스·M1 학습 코드·모델 업로드

계약은 [API 명세 4.3](../design/api-spec.md#43-scoring-service-호출-ai-learning-core)과 [scoring OpenAPI](../../contracts/openapi/scoring-service.yaml). 서술 3.0·논술 3.1 모델 호환과 content_3 보정은 [ai](ai.md) 4장.

| 이슈 | 구현 |
|---|---|
| #85 | core 활성 조회, S3/MinIO 다운로드·로딩, 실제 로딩 버전 조회, 승인 범위·readiness·재시도 |
| #86 | 모델 활성 이벤트, revision 순서, 교체 실패 시 기존 모델 유지, 재다운로드 롤백·재연결 |
| #87 | M2 서술형·논술형 채점, 컷 변환·소수 원점수·모델 식별정보, 사용량 발행 |
| #88 | M1 입력 계약, 인증·입력 검증, 미학습 상태 `active:false` |
| #140 | 브로커 연결 복구·readiness·종료, 이벤트 봉투 스키마, 내부 헤더·학생 scope·trace 전파, 설정 로딩 테스트 보강 |
| #228 | 서술 3.0(9출력)·논술 3.1(14출력 중 앞 3개) 호환, 논술 4~6학년([ai 4.1](ai.md#41-서술-30논술-31-서비스-호환-228)) |
| #263 | M1 학습·평가 코드를 `ml/m1`로 이관 |
| #493 | 모델 산출물 전체 SHA-256 업로드 절차, 기존 12개 객체 보완, 실제 scoring Pod 경로 사전 검사(6.5) |
| #613 | M2 b판 경계 운영 적용: 새 버전 `3.1-1112b`·`3.0-1112b` 등록·활성화·실제 채점 확인(7.8) |
| #1223 | b판 버전 `3.1-1112b`·`3.0-1112b`에서 꺼져 있던 M2 글 정리·짧은 글 건너뛰기를 다시 켜고, content_3 보정 조건도 b판 버전을 받게 고침(보정 자체는 `M2_CONTENT3_RULE_ENABLED=true`일 때만, prod 미설정이라 꺼짐)(7.9) |
| #688 | 답변 표현 분류 API `POST /internal/toxicity/checks`, 모델 이름 `tox-`·범위 `answer-filter` (계약 #689, 구현 #691) |
| #1099 | `ml/m2` 학습 스크립트 실행 안내 문구·예시 경로 정리. API 변경 없음(문구·예시 경로만 정리) |

## 1. 모델 레지스트리·S3 로딩 (#85)

- 사용자 결정(10/28): 활성 모델이 없으면 준비 완료, 최초 로딩 실패는 준비 안 됨 상태로 재시도, 교체 실패는 기존 모델 유지
- 모델 이름·버전은 core snapshot 그대로. 임의의 활성 모델·승인 범위를 만들지 않음. `/internal/versions`는 `{items:[{name,version,revision}]}`이며 실제 로딩된 버전만 표시. scope는 정확 일치, 최신 승인 범위가 줄면 교체 실패 시에도 범위를 확장하지 않음

| 파일 | 역할 |
|---|---|
| `app/clients/core_client.py` | 기존 internal_client로 core snapshot 조회, 호출 자체의 중복 재시도 없음 |
| `app/model_versions.py` | scoring 대상 필터·revision·scope 계약 검사 |
| `app/model_registry.py` | 정확한 scope 검사, 낮은 revision 무시, 로딩 완료 후 교체, 실패 시 이전 모델 유지. 보고 revision은 실제 로딩 모델 기준 |
| `app/clients/model_artifacts.py`, `app/model_loader.py` | 설정된 모델 버킷의 S3 디렉터리만 읽고 경로 이탈 차단. `save_pretrained` 모델·토크나이저와 `train_info.json` 로딩, 누락 가중치로 임의 초기화된 모델 거부 |
| `app/model_startup.py`, `app/bootstrap.py` | 기동 조회·로딩의 백그라운드 재시도, models readiness, 종료 시 태스크 정리. health 요청이 core/S3를 직접 호출하지 않음 |
| `app/model_sync.py` | 구독 세션마다 `ModelStartup`을 새로 만들고 scoring 대상 이벤트만 전달(#632, 소비자에서 분리) |

- 설정: `S3_ENDPOINT_URL`(생략 시 AWS SDK 기본 endpoint·자격 증명 체인), `S3_BUCKET`, `S3_REGION`, `MODEL_CACHE_DIR`, `MODEL_RETRY_INTERVAL`. MinIO overlay가 endpoint·로컬 자격 증명 주입
- `MODEL_CACHE_DIR`은 일시 다운로드 경로이며 롤백 캐시가 아님. 로컬 `local_data/scoring-models`(gitignore), 컨테이너 `/tmp/scoring-models`. readOnlyRootFilesystem 배포 시 쓰기 가능한 임시 볼륨 필요
- boto3 S3 클라이언트는 `with client`를 지원하지 않아 `contextlib.closing(client)`으로 정리. 이미지의 uv 다운로드 캐시(약 987MiB)는 BuildKit cache mount로 분리
- 모델 파일 형식: `models/<name>/<version>/`에 `config.json`, `model.safetensors`, `tokenizer_config.json`, `tokenizer.json`, `train_info.json`, `score_cuts.json`. 2.0 기준 각 가중치 약 442MB, 9개 출력 RoBERTa 회귀, `max_length=512`, 서술형 `with_keyword=True`·논술형 `False`
- 실제 2.0 모델 검증(10/29, 로컬 Compose): 빈 snapshot 준비 완료 → 파일 누락 시 readiness 503·liveness 200 → MinIO 업로드 후 재시작 없이 복구 → core snapshot과 `/internal/versions` 일치. 두 모델 로딩 합계 약 23초, 로딩 후 컨테이너 메모리 단일 표본 약 553MiB(별도 probe 최대 RSS 약 1.1GiB). 이 값으로 Kubernetes 자원 제한을 확정하지 않음

재현(모델 tar와 결과 폴더는 Git checkout 밖이어야 실행됨, 결과 폴더의 Compose 설정에 일회용 자격 증명 포함):

```powershell
docker build -t local/scoring-models:<tag> backend/scoring-service
python -X utf8 scripts/verify_scoring_models.py --archive <m2_models.tar> --core-root <최신 develop checkout> --output <저장소 밖 경로>
```

## 2. 활성 버전 이벤트·롤백 (#86)

core에서 모델 버전을 활성화하거나 롤백하면 모든 scoring 레플리카가 해당 버전을 로딩. 이전 버전도 S3/MinIO에서 재다운로드하고 메모리 로딩 후 임시 파일 정리(로컬 영구 캐시 없음).

| 요구사항 | 구현 |
|---|---|
| Pod별 브로드캐스트 | `ModelVersionConsumer`가 서버 생성 이름의 exclusive·auto-delete 큐를 `events.topic`의 `model.version.*`에 바인딩 |
| 큐 연결 후 초기 조회 | consume 등록 전 `ModelSync.reset`으로 새 `ModelStartup`을 만들고, consume 등록까지 마친 다음 시작. 조회 중 수신 메시지는 메모리에 보존 |
| 순서 역전·중복 | 이름별 최신 이벤트 보존, `ModelRegistry`에서 revision 비교 |
| scoring 모델만 적용 | kind MODEL이며 `m2-`·`m1-`·`tox-`(#688) 이름인 항목만 전달 |
| 로딩 실패 | 기존 모델 유지·재시도. scope는 기존 모델과 최신 승인 범위의 교집합. 한 모델 실패가 다른 이름의 업데이트를 막지 않음 |
| 형식 오류 | 봉투·data 검증 실패 시 본문 없는 경고 후 ACK, 재시도 없음 |
| 재연결 | 이전 session 정리 → 새 큐 바인딩 → snapshot 재조회 |
| readiness | 최초 준비·재연결 조정 전 false. 빈 활성 목록은 준비 완료. 정상 기동 이후 교체 실패는 기존 모델 제공 유지 |
| 로그 | 모델명·revision·큐명·예외 유형만. 메시지 본문·artifact URI·자격 증명 미기록 |

### 소비자 계층 분리 (#632)

ai #254(`PromptSync`)와 같은 구조로, 소비자에 있던 세션별 `ModelStartup` 생성과 `scoring_versions` 필터·`offer` 전달을 `app/model_sync.py`의 `ModelSync`로 옮겼다. `messaging/consumer.py`는 구독·재연결, 봉투 검증, `ModelSync.offer`, ACK만 맡는다. 세션 순서(소비 등록 전 `reset` → 바인딩·소비 등록 → `start` → 종료 시 `stop`)와 readiness·이벤트 계약·로그는 그대로다. snapshot 조회·revision 조정 본체는 기존 `ModelStartup`에 남는다.

검증: `scripts/verify_scoring_events.py`가 격리된 core·RabbitMQ·MinIO·scoring 2개로 두 exclusive 큐·활성화·롤백 재다운로드·파일 누락 시 기존 버전 유지·브로커 중단 중 활성화 후 재연결 복구·임시 파일 정리를 확인(`2.1-check`는 같은 2.0 artifact를 가리키는 교체 검증용 메타데이터).

## 3. M2 채점 API (#87)

- 담당자 답변(10/29): 관리자 입력 → `rubric_version.keywords` → learning `question/keywords` → AI → scoring `prompt/text/grade/inputType/keywords`. 핵심어는 서술형만, 없으면 비활성. 실제 장애는 503·판정 처리 실패. `score_cuts.json`으로 컷 변환하고 소수 원점수도 보존, 서술형 content_3도 모델 점수 사용. 컷이 없거나 손상된 모델을 반올림으로 대체하지 않음
- `M2Service`는 기존 `ModelRegistry`·`LoadedModel` 재사용. 승인 scope는 `judgment/grade-5/narrative` 같은 정확 일치 값(문항 단위 승인은 요청에 문항 ID가 없어 범위 밖)
- 현재 운영 활성 학년은 서술·논술 모두 초5·6(7.8, 2026-11-17 결정). 코드는 논술 초4 요청도 받지만(초4는 essay545 데이터셋 모델일 때만) 승인 범위에 없어 `active:false`이고, learning은 논술 미션을 초5부터 준다(`MissionView.ESSAY_MIN_GRADE = 5`). 모델/승인 범위 밖·핵심어 없는 서술형은 `active:false`
- 학습 메타데이터의 `max_length=512`, 회귀 head, dataset, 핵심어 설정 검사. 첫 문장에 학년·서술형 핵심어(논술은 글 종류), 글은 두 번째 문장으로 토큰화(`only_second`). 2.0 모델의 지시문 입력은 #228에서 제외
- `bisect_right(cuts, raw)+1`은 학습 `numpy.digitize(raw, cuts)+1`과 같은 경계 처리. 서술 hol 1~4·8항목 1~5, 논술 3.1은 org·cont·exp 0~3(+1 없음, ai 4.1). rawScores는 유한 원점수 그대로. 두 유형의 content_1~3 의미가 다르므로 inputType을 함께 반환하고 합산하지 않음
- CPU 작업은 `run_in_threadpool`, 서비스 단위 1개 동시 추론, 대기 최대 1초 이후 503. 추론 중 모델 교체 시 현재 요청은 캡처한 모델, 다음 요청은 새 버전
- 사용량 발행은 제한된 백그라운드 태스크(최대 128, 1초 제한), 실패해도 채점 응답은 성공. 원문·학생 정보 없이 service=scoring, callType=M2, 토큰 null, 지연·성공 여부. 브로커 중단 중에도 이미 로딩된 모델의 채점은 200
- 비활성은 `{"active":false}`만. 서비스는 점수를 DB에 저장하지 않음(`judgment.model_scores` 저장은 learning, ai 4장)

응답 예시(형식 설명용 합성 값, 2.0 서술 모델 기준. 3.0·3.1 응답 키는 ai 4.1):

```json
{
  "active": true,
  "inputType": "NARRATIVE",
  "scores": {"hol": 3,"task_1": 3,"content_1": 3,"content_2": 3,"content_3": 3,"organization_1": 3,"organization_2": 3,"expression_1": 3,"expression_2": 3},
  "rawScores": {"hol": 3.0,"task_1": 3.3,"content_1": 3.4,"content_2": 3.0,"content_3": 3.0,"organization_1": 3.3,"organization_2": 3.4,"expression_1": 3.5,"expression_2": 3.5},
  "model": {"name": "m2-klue-narrative","version": "2.0","revision": 1}
}
```

지연 측정(이전 2.0 모델 기록, CPU x86_64·PyTorch 2.14.1+cpu·OMP/MKL 4스레드, 워밍업 3회 제외 30회, HTTP 포함, ms):

| 유형 | 글자 수 | 중앙값 | p95 | 최대 |
|---|---:|---:|---:|---:|
| NARRATIVE | 200 | 154 | 247 | 316 |
| NARRATIVE | 650 | 456 | 692 | 1139 |
| NARRATIVE | 1200 | 666 | 832 | 1683 |
| ESSAY | 200 | 153 | 227 | 308 |
| ESSAY | 650 | 407 | 505 | 726 |
| ESSAY | 1200 | 653 | 755 | 789 |

첫 서술형 준비 요청은 약 8.4초. AI LLM·learning 왕복을 더한 전체 35초 E2E는 별도이며 배포 CPU·동시성에 따라 재측정 필요. 재현은 `scripts/verify_scoring_m2.py`(인자는 1장 재현과 같음). 레플리카 두 개의 실제 M2 응답이 활성화·롤백 후 버전을 따라 바뀌는 것도 확인(#86 이관 항목).

## 4. M1 수학 검사 비활성 계약 (#88)

`POST /internal/m1/checks`, `X-Internal-Token` 필수.

```json
{
  "problem": "2 더하기 3은?",
  "answerKey": "5",
  "solution": {"steps": ["2에 3을 더합니다."], "finalAnswer": "5"}
}
```

- problem = 미션 문제, answerKey = 정답 키 finalAnswer, solution = 학생 풀이. 문자열 타입·필수 항목·공백 입력·steps 배열·알 수 없는 항목 검증. 단계 순서·빈 슬롯은 보존하되 내용 있는 단계가 하나 이상 필요
- 유효 요청 200 `{active:false}`, 인증 누락·불일치 401, 입력 오류 400 RFC 9457
- 승인된 M1 추론기가 없으므로 모든 입력이 비활성. M2로 대체하거나 정답 문자열만 비교하지 않음. core 메타데이터 등록만으로 활성화하지 않음. 실제 추론이 없으므로 M1 사용량도 발행하지 않음
- 후속 활성화: 학습 모델·사용법·승인 scope·활성 응답 필드와 단계 번호 기준 확정 후. 신뢰도 0.8 미만이면 scoring이 실수 위치를 숨기고 AI가 보류 결정. 실제 장애는 503으로 전달하고 `active:false`로 바꾸지 않음

## 5. M1 학습·평가 코드 `ml/m1` (#263)

저장소 밖 로컬 MVP 폴더에만 있던 M1 학습·평가 코드를 architecture 5장("모델 학습 코드는 `ml/`")과 NFR-AIQ-04("실험 실행 기록")에 맞춰 `ml/m1`로 이관. 목적은 코드 보존·재현이며 M1 본 학습은 범위 밖(국어(M2) 우선, [planning 2절](planning.md#2-국어m2-우선과-생각-유형-매핑-213)).

| 항목 | 결정 | 근거 |
|---|---|---|
| 범위 | 코드 이관만. M1 라벨 확인·전체 학습은 하지 않음 | #213 |
| 평가용 함수 | `build_model`과 함께 `available`·`meta`·`predict_many`(+`_load`)도 이관. 앱 전용 1건 예측 `predict()`와 `judge_route` 전환만 제외 | `evaluate.py`가 사용. 학습·평가는 `ml/`, 서비스 추론만 scoring |
| EDA 리포트 출력 | 기본 출력을 커밋하지 않는 `work/reports/`로. `results/`에는 예시 절을 뺀 정리본만 | `eda.py`가 AI Hub 풀이 원문 예시 절을 만듦(NFR-DAT-03) |
| CI | `ci-ml-m1.yml`(`ci-ml-m2.yml`과 같은 방식) | PR마다 자동 검사 |
| `ml/m2`와 공유 코드 | 없음 | — |

- 구성: `scripts/`(`common.py`·`eda.py`·`prepare.py`·`evaluate.py`·`train.py`·`mathtext.py`·`model.py`), `tests/test_m1.py`, `results/`(`eval_m1.md`, 예시 절 제외 `eda_71716.md`), `pyproject.toml`·`uv.lock`(torch 2.14.1, transformers 5.20.2, tokenizers 0.23.3, python-dotenv 1.2.4). 데이터 경로는 `data/71716`(`AIHUB_71716_DIR`), 가공본 `work/`, 가중치 `models/`
- 넣지 않은 것: AI Hub 71716 원본 zip, 가공본 `records.csv`, EDA 예시 절, 가중치 `models/m1/`(코드 확인용 실행이라 학습된 모델 아님, 승인 가중치는 S3)
- 검증: 실제 라벨링 zip 16개로 `eda.py` → `prepare.py` → `evaluate.py` 재실행 결과가 로컬 MVP 결과와 바이트 단위로 같음(177,796건, 그룹 단위 분할 train 142,710 / val 18,173 / test 16,913, test 균형정확도 다수 클래스 0.500·규칙 0.642·0.703)

알려진 한계:

- 학습된 M1 모델 없음, 허용 기준도 미정
- 풀이 과정 라벨 뜻이 불분명("필수 과정 실수 있음" 83%로 정답 비율 72%보다 높음, 계산 정확도에 0.5 값 없음) → 본 학습 전 AI Hub 문서 확인 필요
- scoring에서 M1을 구현하면 `build_model`·`model_input` 구조가 두 곳에 생김. `meta.json`의 `input_format`(`mathtext.model_input-v1`)으로 맞춤
- `results/eda_71716.md`는 수동 정리본이라 EDA 재실행 시 자동 갱신되지 않음
- 학습 데이터는 손글씨 OCR 텍스트, 앱 입력은 직접 입력이라 분포가 다름

## 6. 모델 산출물 SHA-256 업로드 절차 (#493)

사전 검사([ai 12절](ai.md#12-모델-사전-검사-368))는 S3 전체 파일 SHA-256이 없으면 실패한다. 그 값을 남기는 업로드 방식을 2026-11-10에 정했다.

### 6.1 결정

| 항목 | 결정 |
| --- | --- |
| 업로드 | 파일마다 `aws s3api put-object` 한 번. 전체 원본 SHA-256을 `--checksum-sha256`으로 명시 |
| 체크섬 표현 | manifest는 소문자 16진수 64자리, S3 요청은 **32바이트 해시의 Base64**(16진수 문자열을 Base64로 바꾸지 않음) |
| 자동 multipart 금지 | `aws s3 cp/sync`, SDK 고수준 `upload_file`을 쓰지 않음. multipart SHA-256은 COMPOSITE라 검사 계약을 만족하지 못함 |
| 인정하지 않는 근거 | ETag·사용자 metadata·CRC 계열·COMPOSITE. `ChecksumType=FULL_OBJECT`만 있고 `ChecksumSHA256`이 없어도 불충분. 가중치 다운로드로 우회하지 않음 |
| 크기 한도 | 단일 PUT 5GB. 준비 도구는 5,000,000,000바이트까지만 허용, 넘으면 중단하고 별도 결정(현재 가중치 약 443MB) |
| 권한 | 업로드는 업로드 담당 자격 증명, scoring은 읽기 전용 유지. 사전 검사 PASS가 품질 승인·활성화를 뜻하지 않음 |

근거: [S3 체크섬 유형](https://docs.aws.amazon.com/AmazonS3/latest/userguide/checking-object-integrity-upload.html), [업로드 크기 제한](https://docs.aws.amazon.com/AmazonS3/latest/userguide/upload-objects.html), [PutObject CLI](https://docs.aws.amazon.com/cli/latest/reference/s3api/put-object.html).

### 6.2 로컬 준비 (AWS 접속 없음)

모델별로 [ModelPreflightRequest](../../contracts/openapi/scoring-service.yaml) 형식 JSON(`name`·`version`·`artifactUri`·manifest의 6개 `{file, bytes, sha256}`)을 준비한다. 해시를 현재 파일에서 새로 만들어 manifest를 덮어쓰면 원본 대조가 아니므로 하지 않는다. 필수 파일은 `config.json`, `tokenizer.json`, `tokenizer_config.json`, `train_info.json`, `score_cuts.json`, `model.safetensors`. 답변 표현 분류 `tox-` 모델은 `score_cuts.json`이 없어 나머지 5개다(#691).

```powershell
$modelDir = (Resolve-Path '<모델 원본 폴더>').Path
$requestFile = (Resolve-Path '<사전 검사 요청 JSON>').Path
$modelBucket = 'sagomungchi-demo-453569741021-models'
$planFile = Join-Path $env:TEMP ('model-upload-' + [guid]::NewGuid() + '.json')

python scripts/prepare_model_upload.py --request $requestFile --model-dir $modelDir --expected-bucket $modelBucket --output $planFile
if ($LASTEXITCODE -ne 0) { throw '원본 대조 실패. 업로드하지 않음.' }
$uploadPlan = Get-Content -LiteralPath $planFile -Raw -Encoding UTF8 | ConvertFrom-Json
```

도구는 파일명 중복·누락, 대상 버킷·경로, 크기, 원본 SHA-256을 확인한 뒤 계획 JSON을 만든다. 네트워크 기능이 없고 기존 출력 파일을 덮어쓰지 않는다. 계획 파일에는 로컬 경로가 있어 커밋하지 않는다.

### 6.3 신규 키 업로드

`--if-none-match '*'`를 지원하는 AWS CLI v2 필요. **존재하지 않는 신규 키에만** 쓴다(기존 키에는 412로 중단되는 것이 정상). `--body`는 일반 파일 경로이며 `fileb://`를 붙이지 않는다.

```powershell
$uploadProfile = '<업로드 담당 AWS 프로필>'
$modelRegion = 'ap-northeast-2'
$bucketOwner = '453569741021'
$receiptDir = Join-Path $env:TEMP ('model-upload-receipts-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $receiptDir | Out-Null

foreach ($artifact in $uploadPlan.files) {
    $contentType = if ($artifact.file.EndsWith('.json')) { 'application/json' } else { 'application/octet-stream' }
    $putArgs = @(
        's3api', 'put-object', '--bucket', $uploadPlan.bucket,
        '--key', $artifact.key, '--body', $artifact.path,
        '--checksum-algorithm', 'SHA256', '--checksum-sha256', $artifact.checksumSHA256,
        '--if-none-match', '*', '--content-type', $contentType,
        '--expected-bucket-owner', $bucketOwner, '--region', $modelRegion,
        '--profile', $uploadProfile, '--output', 'json', '--no-cli-pager'
    )
    $putJson = & aws @putArgs
    if ($LASTEXITCODE -ne 0) { throw "PUT 실패: $($artifact.file). 후속 파일 중단." }
    $put = ($putJson -join "`n") | ConvertFrom-Json

    $headJson = & aws s3api head-object --bucket $uploadPlan.bucket --key $artifact.key --checksum-mode ENABLED --expected-bucket-owner $bucketOwner --region $modelRegion --profile $uploadProfile --output json --no-cli-pager
    if ($LASTEXITCODE -ne 0) { throw "HEAD 실패: $($artifact.file). 성공 처리하지 않음." }
    $head = ($headJson -join "`n") | ConvertFrom-Json
    $receipt = @{ file = $artifact.file; key = $artifact.key; put = $put; head = $head }
    $receipt | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath (Join-Path $receiptDir ($artifact.file + '.receipt.json')) -Encoding UTF8
    if ($head.ContentLength -ne $artifact.bytes -or
        $head.ChecksumType -cne 'FULL_OBJECT' -or
        $head.ChecksumSHA256 -cne $artifact.checksumSHA256 -or
        $put.ChecksumSHA256 -cne $artifact.checksumSHA256) {
        throw "전체 SHA-256 확인 실패: $($artifact.file). 등록·활성화하지 않음."
    }
}
```

6개 파일은 하나의 트랜잭션이 아니다. 중간 실패 시 올라간 객체와 영수증을 보존하고 등록하지 않는다. 재실행의 412를 없애려고 객체를 지우거나 조건을 제거하지 않는다.

### 6.4 기존 키 보완

이미 올바른 전체 SHA-256이 있으면 재업로드하지 않는다. 기존 키를 읽는 서비스에 영향을 줄 수 있어 업로드 담당자와 키·시점·복구 책임을 먼저 맞춘다.

1. 현재 HEAD(`VersionId`·`ETag`·`ContentLength`·`ChecksumType`·Content-Type·Metadata)와 태그, 버킷 Versioning·암호화·객체 잠금·ACL 정책을 확인·보관
2. 승인된 manifest와 같은 로컬 원본을 6.2 도구로 확인. 크기·해시가 다르면 중단. 가중치·score_cuts 교체를 체크섬 보완에 섞지 않음
3. 파일별 `repair-put.json`으로 PUT. 신규 키의 `IfNoneMatch` 대신 **기존 HEAD의 `ETag`를 `IfMatch`**에(동시 변경 방지용이며 SHA-256의 대안 아님). Content-Type·Metadata 등 기존 속성 보존. HEAD 응답 전체를 PUT 입력으로 복사하지 않음(`LastModified`·`VersionId` 등은 PUT 인자가 아님)
4. 6.3과 같은 HEAD 대조 후 새 VersionId 기록. 같은 원본이면 모델 버전·등록·승인 scope를 바꾸거나 다시 활성화하지 않음
5. 문제가 생기면 보관한 이전 버전과 속성으로 복구

```powershell
$repairInput = (Resolve-Path '<검토한 repair-put.json>').Path
$artifactPath = (Resolve-Path '<해당 원본 파일>').Path
$repairJson = & aws s3api put-object --cli-input-json ("file://" + $repairInput) --body $artifactPath --region $modelRegion --profile $uploadProfile --output json --no-cli-pager
if ($LASTEXITCODE -ne 0) { throw '기존 객체 보완 실패. 후속 작업 중단.' }
```

### 6.5 실행 결과 (2026-11-10, Pod 경로 확인 2026-11-17)

- 서술 `m2-klue-narrative@3.0`·논술 `m2-klue-essay@3.1`의 12개 객체를 동일 원본으로 보완. 모두 `FULL_OBJECT` SHA-256과 manifest 일치, 기존 속성·이전 버전 보존. 키별 이전/새 VersionId는 [실행 증빙 JSON](evidence/issue493-s3-sha256-20261110.json)
- 버킷 상태: Versioning Enabled, BucketOwnerEnforced, AES256, 객체 잠금 없음
- CloudShell 운영자 자격 증명으로 `PreflightService.check`를 직접 실행해 두 모델 모두 `PASS / FILES_AND_METADATA_VERIFIED`(모델별 HEAD 6회·작은 JSON GET 3회). 배포 이미지·Pod 실행 결과가 아님
- EKS·RDS 재가동, IAM·버킷 정책 변경, 모델 등록·활성화는 하지 않음
- 11/10에 남은 검증으로 둔 실제 Pod Identity 경로 사전 검사는 2026-11-17 A 계정 재가동(main `e3cb5084`) 때 확인했다(아래)

**실제 scoring Pod 경로 사전 검사 (2026-11-17 18:54 KST)**

- 경로: 관리자 화면 → core → scoring. scoring은 `app/scoring-service` Pod Identity 자격 증명으로 S3를 읽었다
- 대상: #613의 새 경로 `models/m2-klue-essay/3.1-1112b/`·`models/m2-klue-narrative/3.0-1112b/`. 6.3과 같은 `put-object --checksum-sha256` 단일 PUT으로 올린 객체이고, 등록 전 읽기 확인에서 12개 모두 `FULL_OBJECT`, `ChecksumSHA256`(hex 변환)이 manifest SHA-256과 같았다
- 결과: 두 모델 `FILES_AND_METADATA_VERIFIED`, 파일 6개(config·tokenizer·tokenizer_config·train_info·score_cuts·model.safetensors) 모두 `OK`, `CHECKSUM_UNAVAILABLE` 없음. core 감사 기록 `MODEL_PREFLIGHT` SUCCESS 2건
- 범위: 11/10 결과(CloudShell 운영자 자격 증명 직접 실행)와 11/17 결과(Pod 경로)는 실행 주체가 다르다. 활성 경로였던 `3.1/`·`3.0/`은 11/17에 Pod 경로로 다시 검사하지 않았다(11/10 보완 상태 그대로, 7.8 복귀 경로 참고)

### 6.6 로컬 검증 방법

```powershell
python -m unittest discover -s scripts/tests -p test_prepare_model_upload.py -v
```

MinIO 통합 검증은 `127.0.0.1:58193`의 일회용 MinIO와 `MODEL_UPLOAD_LOCAL=true`가 있을 때만 실행된다(없으면 건너뜀).

```powershell
docker run --detach --rm --name issue493-upload-local --publish 127.0.0.1:58193:9000 --env MINIO_ROOT_USER=model-upload-local --env MINIO_ROOT_PASSWORD=model-upload-test-only quay.io/minio/minio:RELEASE.2025-09-07T16-13-09Z server /data
$env:MODEL_UPLOAD_LOCAL = 'true'
# backend/scoring-service 가상환경에서
python -m pytest tests/test_preflight.py tests/test_model_upload_local.py -q
Remove-Item Env:MODEL_UPLOAD_LOCAL
docker stop issue493-upload-local
```

MinIO의 체크섬 오류 코드는 `XAmzContentChecksumMismatch`로 AWS의 `BadDigest`와 이름이 다르다. 잘못된 SHA-256 PUT은 400·객체 미생성, 신규 키 중복 PUT과 오래된 `IfMatch`는 412.

## 7. M2 글 정리·b판 경계 (#549, 2026-11-12)

논술 3.1·서술 3.0에 c판 규칙과 앞+끝 토큰화를 적용한다. 논술은 정리 후 100자 미만, 서술은 10자 미만이면 추론하지 않는다. 서술 10~99자는 채점하며 짧은 답 안내를 전달한다. 원문·승인 학년·활성화 정책은 유지하고 8:2 혼합은 최종 미채택이다.

실제 모델·HTTP 검증, 조정된 체크리스트, 파일 해시, 적용·복귀 절차는 7.1~7.7에 기록했다(이전 `issue-549-m2-guards.md`를 합침, #663). b판 경계는 로컬 복사본에서 재로딩·복귀를 검증했으며 운영 S3 업로드·모델 활성화는 수행하지 않았다(11/12 기준). 운영 적용은 2026-11-17 #613으로 했고 7.8에 기록했다.

> 알려진 문제(#1223, 수정 전): `app/m2/service.py`는 (이름, 버전)이 정확히 `m2-klue-narrative` `3.0`·`m2-klue-essay` `3.1`일 때만 정리 규칙(`guarded`)을 켜고, 서술 content_3 선택 보정도 버전이 정확히 `"3.0"`일 때만 켠다. 운영 활성 버전은 `3.1-1112b`·`3.0-1112b`라서 운영에서는 글 정리 검사·앞+끝 토큰화·짧은 글 건너뛰기(`TEXT_TOO_SHORT`)와 content_3 보정이 꺼진 채 b판 경계만 적용된다. → 2026-12-04 #1223에서 고침(7.9). content_3 보정은 `M2_CONTENT3_RULE_ENABLED`(기본 false, prod 미설정)가 켜져야 적용된다.

### 7.1 확정 범위

11/12 c판과 담당자 후속 답변을 적용한다. 논술 3.1·서술 3.0 단독 모델을 유지하며 8:2 혼합은 미채택으로 제외한다.
논술은 칸 이름 → 지시문 복사 → 반복 제거 순서로 정리하고 100자 미만은 채점하지 않는다.
서술은 복사 → 반복 제거 후 공백 제외 10자 미만은 채점하지 않고, 10~99자는 채점하며 짧은 답 안내를 준다.
두 유형 모두 512토큰을 넘으면 앞+끝을 읽는다. 서술 content3 선택 보정은 정리한 글을 사용한다.
학습 가중치·승인 학년·활성화 설정·제출 원문·생각 판정은 변경하지 않는다.

### 7.2 응답 계약

미활성은 기존 `active:false`. 활성 모델에서 길이 미달이면 `active:true, scored:false, reason:TEXT_TOO_SHORT`이며 scores/rawScores가 없다.
정상 점수와 길이 미달 응답 모두 preparation에 copied/repeated/chars/labelsRemoved/short/truncated/notices/ruleVersion을 둔다.
AI는 점수 없는 응답을 m2=null, m2Preparation에 저장한다. 평균·불일치와 리포트 설명 후보에서 제외한다.
learning은 미션 inputTemplate의 네 칸 이름을 essayLabels로 전달한다. 학생 피드백에는 허용 목록으로 변환한 m2Notices 문구만 노출한다.

### 7.3 기존 이슈에서 조정된 내용

- 8:2 혼합은 최종 미채택이다. 두 번째 모델·혼합 로더·혼합 실패 정책은 구현 완료로 체크하지 않는다.
- 최초 이슈의 논술 전용 범위를 c판 지침에 따라 서술 3.0까지 확장했다. 학년 승인 범위는 서술 초5~6, 논술 초4~6 그대로다. (→ 2026-11-17 #613에서 논술도 초5·6으로, 7.8)
- c판에서 논술 칸 이름 제거와 두 유형의 앞+끝 토큰화를 추가했다.
- 서술은 함수의 too_short 대신 서비스에서 chars < 10을 검사한다. 논술은 chars < 100이다.
- 최종 지침의 b판 score_cuts를 두 모델에 적용한다. 로컬에 있던 이전 서술 경계도 b판과 달라, 최초 이슈의 “서술 경계 변경 없음”은 최종 지침으로 대체한다.
- 원래 짧은 논술은 ESSAY_ORIGINALLY_SHORT, 복사·반복 제거 후 짧아진 논술은 ESSAY_TOO_SHORT로 안내를 구분한다.
- 파일을 커밋하는 것과 운영 모델 저장소에 적용하는 것은 별개다. 운영 업로드·승인·활성화는 수행하지 않았다.

근거: [담당자 최종 안내](https://skn-w7j3530.slack.com/archives/C0C8TTQ7457/p1794466074752509),
[혼합 미채택·맞춤 칸 이름 안내](https://skn-w7j3530.slack.com/archives/D0C8SKZ069Y/p1794465676734649),
[b판 정정](https://skn-w7j3530.slack.com/archives/C0C8TTQ7457/p1794447526242719).
서술 10자 하한은 사용자가 공유한 담당자의 추가 확정 답변을 따른다.

### 7.4 파일 이력·적용·복귀

| 파일 | SHA-256 |
|---|---|
| m2_guard_1112c.zip | 8edd4655e9e135c61720413e6bae2ad48805122002d416a44b615a7ed0bf9846 |
| m2_meta_1112b.zip | dfb66d0c418ac246914846f4404c6797c0072ac55daa1ae20d587e1c0cde0dd9 |
| 논술 3.1 가중치 | 2ea2c0f50acb7a6713ff14a477fc96f524af901958d767ef5c11210a33811fea |
| 서술 3.0 가중치 | 0b965a4152a5bf758112baa11187d5ca44c05e7231d0f4aa651a3845c90c1829 |

제공 함수의 규칙은 유지했다. 패키지 상대 import·서식·주석을 정리하고 sys.path 조작과 직접 실행 예시는 제외했다.
서술 길이 하한과 사용자 안내는 서비스에서 처리한다. 가중치와 학생 데이터는 Git에 넣지 않았다.
경계 파일별 해시와 운영 반영·복귀 순서는 [b판 메타데이터 안내](../../backend/scoring-service/metadata/1112b/README.md)에 기록했다.

### 7.5 검증 결과 (2026-11-12)

최신 develop `bc482c70`(#584 포함)을 반영했다. 아래는 로컬 검증이며 원격 CI·운영 배포 성공을 의미하지 않는다.

| 범위 | 결과 |
|---|---|
| scoring 전체 pytest | 246 통과, 기존 로컬 MinIO 업로드 선택 실행 2개 제외 |
| AI 전체 pytest | 770 통과 |
| learning 전체 PostgreSQL 통합·회귀 | 553 통과, 기존 #563·#564 외부 모델 선택 실행 2개 제외 |
| learning bootJar | 통과 |
| report 설명 회귀 | 38 통과 |
| frontend | build·test:types·lint 통과, 테스트 294 통과 |
| 실제 빌드 브라우저 | 1440·1024·768px에서 안내 표시·점수 비노출·가로 넘침 없음·페이지 오류 없음 |
| 계약·스크립트 검사 | 312 실행, 실패 없음, 기존 조건부 1개 제외 |
| scoring·AI Ruff check/format, 변경 report·스크립트 lint | 통과 |

#### 실제 모델

로컬에 내려받은 실제 safetensors와 tokenizer를 ModelLoader로 로딩했다. 합성 글만 사용했으며 AI Hub 학생 글이나 외부 LLM API는 사용하지 않았다.

- 논술 3.1·서술 3.0 모두 정상 로딩, 복사·반복 제거 후 원래 글과 동일한 소수 원점수 확인.
- 논술 맞춤 칸 이름 제거 전후 실제 점수 일치 확인.
- 입력 한도 이하의 토큰이 기존 tokenizer 결과와 동일함을 대조.
- 긴 글 입력 길이 512 및 마지막 글 토큰 포함 확인.
- 논술 99/100자·서술 9/10자에서 채점 생략/진행 확인.
- 실제 scoring HTTP 라우터에서 논술 초4~6·서술 초5~6 정상 응답, 짧은 글 점수 없음, 초3 비활성 확인.
- b판 재로딩 후 같은 원점수와 새 경계 변환 확인. 이전 경계 파일로 다시 로딩해 같은 원점수·이전 정수 변환 복귀 확인.
- 합성 예시 1편의 CPU 추론: 논술 약 0.57초, 서술 약 0.32초(torch 2스레드). 로딩 제외 단일 측정으로 운영 지연·품질 보증값이 아니다. AI의 기존 scoring 호출 상한은 10초이며 남은 판정 시간과 작은 값을 적용한다.
- 전체 재현 명령: scoring 가상환경의 Python으로 `scripts/verify_m2_text_guards.py --artifacts <모델별 폴더의 상위> --output <별도 검증 폴더>` 실행. 원본 artifact는 수정하지 않는다.

### 7.6 조정된 해야 할 일

c판 규칙(논술 칸 이름·복사·반복 제거, 서술 복사·반복 제거), 길이 하한·안내, 앞+끝 토큰화, 점수 생략 계약, 칸 이름 전달·안내 표시, b판 경계·해시, 점수 없는 결과 제외, 테스트·명세 갱신 모두 반영. 혼합 관련 항목은 미채택으로 제외.

### 7.7 조정된 완료 조건

경계 길이(0/9/10/99/100자)·복사/반복 처리 순서·짧은 논술 안내 구분·새 경계 재로딩·복귀·실제 두 모델 토큰화·학생 화면 비노출·회귀 모두 충족(로컬 검증). 운영 S3 반영·활성화는 7.8.

### 7.8 운영 적용 (#613, 2026-11-17)

AWS A 계정 재가동 때 b판 경계를 운영 S3·모델 레지스트리에 반영했다. 운영 기준은 main `e3cb5084`이고, scoring·ai 이미지 태그는 `main-e3cb5084c9f6`(PR #588 머지 커밋 `b091ed0e` 포함)이다. 아래는 모두 실제 실행한 결과다.

#### 적용 내용

| 모델 | 이전(복귀 기준) | 새 버전 | 새 경로 | `score_cuts.json` |
|---|---|---|---|---|
| 논술 `m2-klue-essay` | `3.1`, `models/m2-klue-essay/3.1/` | `3.1-1112b` | `models/m2-klue-essay/3.1-1112b/` | b판 122B `48f6195d…` (이전 `5c19781c…`) |
| 서술 `m2-klue-narrative` | `3.0`, `models/m2-klue-narrative/3.0/` | `3.0-1112b` | `models/m2-klue-narrative/3.0-1112b/` | b판 492B `8df5d045…` (이전 `87d54702…`) |

- 새 경로의 나머지 5개 파일(가중치·tokenizer·tokenizer_config·config·train_info)은 활성 경로와 같은 파일이다(가중치 논술 `2ea2c0f5…`, 서술 `0b965a41…`). 가중치는 바꾸지 않았다
- 활성 경로는 덮어쓰지 않았다. 적용 전 활성 artifact 12개는 같은 버킷 `backup/2026-11-17/models/{name}/{version}/`에 복사해 두었다
- 업로드는 6.3 방식(파일마다 `put-object --checksum-sha256` 단일 PUT)이다
- 버전 문자열: core `model_version`에 `UNIQUE(kind, name, version)`가 있어 같은 `3.1`·`3.0`을 새 경로로 다시 등록할 수 없다. 그래서 새 버전 문자열로 등록했다
- 등록 JSON은 11/3 원본에서 version·artifactUri·논술 평가 범위만 바꿨다. manifest는 `score_cuts.json` 항목만 b판으로 바꾸고 나머지 5개 파일 값은 원본 그대로다
- 활성 범위: 논술·서술 모두 초5·초6. 논술 초4는 넣지 않았다(2026-11-17 결정. learning이 논술 미션을 초5부터 준다, `MissionView.ESSAY_MIN_GRADE = 5`)

#### 진행 (관리자 화면, JSON 가져오기)

| 시각(KST) | 단계 | 결과 |
|---|---|---|
| 18:54 | 사전 검사 | 두 모델 `FILES_AND_METADATA_VERIFIED`, 파일 6개 모두 `OK`(6.5) |
| 18:55 | 등록 | `3.1-1112b`·`3.0-1112b` 등록(JSON_IMPORT) |
| 18:56 | 승인·활성화 | 범위 초5·초6. 두 새 버전 ACTIVE, revision 2. 이전 `3.1`·`3.0`은 INACTIVE |
| 18:58 | scoring 로딩 | core 로딩 보고에서 두 모델 `LOADED`, loadedVersion `3.1-1112b`·`3.0-1112b`, loadedRevision 2 |

- 재분석 표시: 활성화 때 '재분석을 계획합니다'가 두 카드 모두 실수로 체크됐다(감사 기록 `reanalysisPlanned: true`). 재채점은 하지 않았다
- 로딩 확인 방법: scoring `/internal/versions`는 ops 토큰(`INTERNAL_TOKEN_OPS`)이 prod에 설정돼 있지 않아 401이었다. 그래서 core 로딩 보고와 아래 채점 응답의 `model`로 확인했다

#### 실제 채점 5건

scoring `/internal/m2/scores`를 ai 호출자 인증으로 직접 불렀다. 응답의 소수 원점수를 b판·이전 경계로 각각 다시 정수로 바꿔 응답 정수와 비교했다.

| 요청 | 응답 `model` | 결과 |
|---|---|---|
| 서술 초5 1건 | `m2-klue-narrative` `3.0-1112b` rev 2 | 9개 항목 모두 b판 계산과 같음. content_1·content_2·organization_2·expression_1은 이전 경계였다면 3, 실제 4 |
| 논술 초6 1건(높은 점수) | `m2-klue-essay` `3.1-1112b` rev 2 | 3개 항목 모두 3. 두 경계 결과가 같아 이 글로는 구분되지 않음 |
| 논술 초6 3건 | 같음 | 모두 b판 계산과 같음. 2건에서 organization(원점수 1.81·1.84)과 content(1.95)가 이전 경계였다면 1, 실제 2 |

5건 모두 b판 계산과 같았고, 이전 경계와 결과가 다른 항목이 서술·논술 양쪽에서 나와 새 경계가 실제로 적용됐음을 확인했다.

#### 복귀 기준과 방법

- 복귀 기준: 등록 직전 레지스트리에서 `m2-klue-essay` `3.1`·`m2-klue-narrative` `3.0`이 ACTIVE, revision 1, 승인·활성 범위 초5·초6이었다
- 방법: 이전 `3.1`·`3.0` 행은 INACTIVE이고 원 승인(초5·초6)이 남아 있어, 관리자 화면 레지스트리 카드의 '이 버전으로 되돌리기'(원 승인 범위 안)로 되돌릴 수 있다. 되돌리면 scoring은 활성 이벤트를 받아 이전 경로 `models/{name}/3.1/`·`3.0/`을 다시 로딩한다(2절 롤백)
- artifact: 이전 경로는 그대로 남아 있고, 별도 백업은 `backup/2026-11-17/models/`다
- 실제 되돌리기는 실행하지 않았다

#### 남은 것

- scoring ops 토큰이 prod에 없어 `/internal/versions`로 직접 확인할 경로가 없다. 설정할지는 별도 결정이다
- 새 버전 문자열 `3.1-1112b`·`3.0-1112b`는 `app/m2/service.py`의 정리 규칙·content_3 보정 조건(버전 문자열 정확히 일치)에 걸리지 않아, 운영에서는 7.1의 글 정리·앞+끝 토큰화·짧은 글 건너뛰기가 꺼져 있다. 위 실제 채점 5건은 경계 적용만 확인한 것이다(#1223, 수정 전) → 2026-12-04 #1223에서 고침(7.9)
- B 계정 이전 때는 새 경로·백업을 B 계정 버킷으로 옮기고 같은 순서(사전 검사 → 등록 → 승인·활성화)로 다시 등록해야 한다. B DB는 A 스냅샷 복원이라 활성 행이 A 버킷을 가리키고, 그대로면 scoring이 Ready가 되지 않는다. 전환 방법 3가지와 복사 방법은 [AWS README B 계정 전환 런북](../../infrastructure/aws/README.md#b-계정-전환-런북-809)

### 7.9 b판 버전에서 글 정리가 꺼져 있던 문제 (#1223, 2026-12-04)

- 증상: 운영(B) M2 논술 점수 4건이 모두 1점. 답이 67~79자라 글 정리가 켜져 있었다면 `ESSAY_ORIGINALLY_SHORT`로 건너뛰었어야 했다
- 원인: `app/m2/service.py`가 버전을 `"3.0"`·`"3.1"`과 정확히 비교했다. 7.8에서 core 유일 조건 때문에 `3.0-1112b`·`3.1-1112b`로 등록하면서 글 정리(칸 이름·지시문 베낀 문장·반복 문장 제거), 짧은 글 건너뛰기, 앞뒤 나눠 넣기, content_3 보정이 모두 꺼졌다. 7.8 실제 채점 확인은 경계 값만 봐서 이 차이를 잡지 못했다
- 고친 것: `release_line()`으로 `-` 앞부분만 보고 비교한다(글 정리 조건, content_3 보정 조건 둘 다). 이름 짝(서술 `3.0`·논술 `3.1`)과 그 밖 버전(`2.0`, 서술 `3.1`, `3.00` 등) 동작은 그대로다
- 시험: `tests/test_text_guard_integration.py`에 b판 버전 6개(버전 읽기, 길이 미달 건너뛰기·사용량 없음, 운영 길이 67·79자 건너뛰기, 칸 이름 제거·앞뒤 나눠 넣기, content_3 보정), `test_content3_rule.py` 다른 모델 목록에 `3.1-1112b`·`3.00` 추가. 고치기 전 코드에서 새 시험 7개 실패, 고친 뒤 scoring 304 통과(2 건너뜀), ruff 통과
- 반영: develop 병합 뒤 다음 main 릴리스. 모델·경계·등록은 바꾸지 않는다. 이미 저장된 M2 점수는 이 변경으로 바뀌지 않고, 반영 뒤 새 판정부터 적용된다 → 2026-12-05 prod 이미지 `main-b9b4b828942e`에 포함(GitOps 기준)

## 8. 답변 표현 분류 API (#688, 계약 #689, 구현 #691)

learning 답변 제출에서 단어 목록 다음 단계로 부르는 2분류 모델 추론이다. 계약은 [API 명세 4.3.4](../design/api-spec.md), 결정 근거는 [learning 16장](learning.md)

| 항목 | 내용 |
|---|---|
| API | `POST /internal/toxicity/checks`, 호출 learning만(`CALLER_PATHS`에 `learning`, `INTERNAL_TOKEN_LEARNING`) |
| 이름·범위 | 등록부 이름 규칙에 `tox-` 추가(scoring `model_versions.py`·`preflight.py`·`prepare_model_upload.py`, core `ModelLoadingService`, 이벤트 스키마), scope `answer-filter` |
| 파일 | `score_cuts.json` 없는 5개. 사전 검사(#368)·로더가 이름 접두어별 파일 목록 사용 |
| 로더 검사 | `single_label_classification`·`num_labels=2`, `train_info.json`의 `threshold`(0 초과 1 미만)·`max_length`·`stride` 필수 |
| 판정 | 칸마다 128토큰 창·겹침 32, 창 하나라도 `threshold` 이상이면 그 칸 flagged, 한 칸이라도 flagged면 전체 flagged |
| 경계 구간 | flagged가 아니고 한 창이라도 `review_threshold` 이상이면 `review:true`(#725 계약, #726). 아래 8.2 |
| 동시 실행·마감 | tox 전용 게이트 1개(M2와 따로), 1초 대기 또는 처리 1.3초(창 8개 묶음 사이에서 확인) 넘으면 503 `SCORING_UNAVAILABLE`, `run_in_threadpool` |
| 사용량 | 이벤트 없음. 요청마다 로그 한 줄(모델 이름·결과·지연 ms), 원문·점수 없음 |
| readiness | 활성 `tox-` 모델이 없어도 `models=UP`(#85 규칙), 요청에는 `{active:false}` |

- 확인 필요: 같은 Pod에서 M2와 CPU를 나눠 쓸 때의 지연(#691), 필요하면 prod CPU 요청량 조정. 11/16 측정(분류 머리 학습 전 KcELECTRA-base, CPU 1개 스레드): 1,500자 1.12초, 메모리 로딩 약 +300MiB·추론 중 약 +300MiB(limit 2Gi)

### 8.1 구현 결과 (#691, 11/17)

| 항목 | 구현 |
|---|---|
| 코드 | `app/toxicity/`(요청·응답 `models.py`, 메타데이터 검사 `metadata.py`, 창 나누기·게이트·마감 `service.py`, `router.py`), 등록부 `active_with_prefix` |
| 메타데이터 검사 | 로더·사전 검사가 같은 `validate_toxicity` 사용. `threshold` 0 초과 1 미만, 선택 `review_threshold` 0 초과·`threshold` 미만, `max_length` 8~512 정수, `stride` 0 이상 `max_length-2` 미만, `positiveLabel` 0·1(기본 1), `quantization` `none`·`int8-dynamic-channel`. 2분류 아님·회귀면 사전 검사 `OUTPUT_MISMATCH`, 그 밖은 `INVALID_METADATA` |
| int8 | `train_info.json`의 `quantization: int8-dynamic-channel`이면 불러올 때 `torch.ao.quantization.quantize_dynamic`(Linear, `per_channel_dynamic_qconfig`, qint8). 파일은 fp32 그대로. 오전의 층 전체 한 눈금 방식보다 fp32에 가까워 바꿈(시험 재현율 손해 5.2%p → 0.82%p, `ml/tox/results/eval_tox.md` "int8 방식"). 근거·되돌리기 조건은 [learning 16장](learning.md) |
| 판정 | 칸마다 HF 토크나이저 `truncation`·`max_length`·`stride`·`return_overflowing_tokens`로 창을 만들고 8개씩 계산, 걸리면 남은 창은 계산하지 않음. 확률은 두 로짓의 softmax(= 차이의 sigmoid). 작은 실제 ELECTRA 모델로 ml/tox 평가와 같은 최댓값·임계값 판정인지 시험 |
| 활성 모델 | `answer-filter` 범위의 `tox-` 모델이 없으면 `{active:false}`, 2개 이상이면 503(어느 쪽인지 정하지 않음) |
| 호출자 | `CALLER_PATHS`에 `learning` → `/internal/toxicity/.+`만. 다른 서비스 토큰은 403(공통 규칙), 토큰 없음·틀림 401 |
| 사전 검사 파일 | scoring·core·관리자 화면·`prepare_model_upload.py`가 이름 접두어로 파일 목록을 고름(`tox-` 5개, `m1`·`m2` 6개). 관리자 화면 알려진 범위에 `answer-filter` 추가 |
| 배포 설정 | local·prod scoring에 `INTERNAL_TOKEN_LEARNING`, `ingressFromApps`에 learning-service, compose scoring 환경 변수 |
| 시험 | scoring 288 통과(2 건너뜀, `test_toxicity.py` 39개 포함), 관리자 화면 단위 370 통과·타입 검사·oxlint 통과, core `ModelPreflightFilesTest` 2 통과, scripts 모델 계약 26 통과. core DB 시험(`ModelLoadingTest` 새 tox 경우 포함)은 Postgres가 있는 CI에서 확인 |

- 로컬 확인(2026-11-19, develop 7d9d7751, compose `e2e.env`): #690 모델 `tox-koelectra-small` 1.0-1119(KoELECTRA-small 증류, int8 0.99)를 로컬 MinIO에 파일 5개 전체 SHA-256과 올림 → 사전 검사 `FILES_AND_METADATA_VERIFIED` → 등록·승인·활성화(`answer-filter`) → `/internal/toxicity/checks` 정상 `flagged:false`·모욕 `true`, 1,501자 400·다른 서비스 토큰 403·토큰 없음 401. M2 서술 3.0-1112b·논술 3.1-1112b를 같이 켜도 M2 채점 정상(점수 값 비교는 안 함)
- 남은 것: 운영 Pod에서 M2와 같이 돌 때 1,500자 지연·메모리(limit 2Gi) 확인. PC 참고값은 1,200자 요청 p95 혼자 375ms·M2 채점과 같이 569ms(HTTP 포함, 20회)로 마감 1.3초 안. 모델 숫자·한계는 [eval_tox.md](../../ml/tox/results/eval_tox.md) "11/19 모델 교체" → 2026-11-24 운영 A scoring Pod에서 다시 잼([infra 9.26.3](infra.md#9263-927-a-칸-결과) #691 행): 1,500자 1칸 혼자 p95 332ms, M2와 같이 p95 1,061ms(마감 1.3초 안), 메모리 522Mi → 최대 591Mi(limit 2Gi)

### 8.2 경계 구간 review (#726, 11/20)

재학습 자동화(#688 MLOps)의 scoring 몫으로, 막지는 않았지만 애매한 답을 learning이 표현 검토 대기(#727)에 올릴 수 있게 응답에 `review`를 더한다. 계약은 [API 명세 4.3.4](../design/api-spec.md)·5.2.1

| 항목 | 내용 |
|---|---|
| 응답 | 활성 모델이 있으면 `{active:true, flagged, review, model}`, 없으면 `{active:false}`만(기존 그대로). `flagged:false`이고 한 창이라도 `review_threshold` 이상이면 `review:true`, `flagged:true`면 항상 `false`. 칸별 결과·점수는 계속 내보내지 않음 |
| 모델 값 | `train_info.json` 선택 값 `review_threshold`(0 초과·`threshold` 미만). 없으면 경계 구간 없음으로 항상 `review:false`. 로더·사전 검사가 같은 `validate_toxicity`로 범위를 검사해 벗어나면 로더 거부·사전 검사 `INVALID_METADATA` |
| 계산 | 창 확률이 `threshold` 이상이면 바로 flagged로 멈추고, 아니면 끝까지 보며 `review_threshold` 이상인 창이 있었는지 기록(`app/toxicity/service.py` `classify`) |
| 건수 | scoring에는 지표 수집이 없다(Prometheus exporter·Collector egress 없음, [architecture](../design/architecture.md) 4.3·4.6). 그래서 처리 차례를 받은 요청마다 남는 로그 한 줄 `Toxicity check model=… result=REVIEW latency_ms=…`로 센다(형식 오류 400은 이 줄이 없고, 차례 대기 초과는 `Toxicity check skipped reason=QUEUE_TIMEOUT`). `result`는 `FLAGGED`·`REVIEW`·`PASSED`·`INACTIVE`·`DEADLINE`·`FAILED`, 원문·점수·학생 ID 없음(NFR-SEC-05). 운영자가 보는 건수는 learning 표현 검토 대기 행 수(#727). scoring 지표가 필요해지면 지표 수집과 함께 따로 정한다 |
| 시험 | `tests/test_toxicity.py`: `review` 참 · flagged면 거짓 · `review_threshold` 없으면 거짓, 메타데이터 검사 거부(`validate_toxicity`, `review_threshold`가 `threshold`와 같거나 큼·0), 사전 검사 `INVALID_METADATA`. 계약 `ToxicityActive.review` 필수 |
| 구현 시점 | 코드·계약·시험은 #691 커밋(3f2d96a5, PR #773)에 함께 들어갔다. #726은 이 절과 건수 기준만 더한다 |

- 지금 서비스 모델 `tox-koelectra-small` 1.0-1119에는 `review_threshold`가 없어 `review`는 항상 `false`다. 값은 재학습(#729)에서 기준안(검증용 정상 문장 중 경계 구간 비율 5% 이하, api-spec 4.3.4)으로 계산한다
- learning `ToxicityClient`는 이미 `review`를 읽고, 응답에 없으면 계약 밖으로 보고 검사 안 됨으로 처리한다. 검토 대기에 올리는 것은 #727
