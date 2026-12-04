"""서비스 설정. 비밀 값은 환경 변수로만 주입."""

from functools import lru_cache
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    service_name: str = "ai-service"
    internal_token: str  # 이 서비스가 내부 호출에 보내는 자기 토큰
    # 받는 쪽 허용 호출자 토큰 (security.CALLER_PATHS). 빈 값이면 그 호출자 거부
    internal_token_core: str = ""
    internal_token_learning: str = ""
    internal_token_report_worker: str = ""
    internal_token_ops: str = ""
    rabbitmq_url: str = "amqp://localhost:5672/"
    http_connect_timeout: float = 2.0
    http_read_timeout: float = 30.0  # 내부 호출 기본값 (P12 목록 밖)
    learning_url: str = "http://localhost:8081"
    scoring_url: str = "http://localhost:8001"  # #69 M2/M1 교차 확인 (api-spec 4.2.2)
    core_url: str = "http://localhost:8080"  # #68 활성 버전 조회 연결용으로 유지

    # #171: LLM 메타데이터만 Collector를 거쳐 Langfuse로 전송한다.
    langfuse_enabled: bool = False
    langfuse_public_key: str | None = None
    langfuse_secret_key: str | None = None
    langfuse_otlp_endpoint: str | None = None  # OTLP/HTTP /v1/traces 전체 URL

    # LLM: 제공자 교체는 llm_provider만 변경, 키·모델은 제공자별로 보관
    llm_provider: str = "openai"
    anthropic_api_key: str | None = None  # 비어 있으면 503 AI_UNAVAILABLE
    anthropic_model: str = "claude-sonnet-5-5"
    anthropic_effort: str = "medium"  # low|medium|high|xhigh|max, 학생 대기 시간 고려
    anthropic_fallback: bool = True  # 안전 거절 시 Anthropic 권장 모델로 자동 재처리
    # OpenAI 또는 OpenAI 호환 sLLM 서버(vLLM·Ollama 등). 모델이 비어 있으면 503 AI_UNAVAILABLE
    openai_api_key: str | None = None  # sLLM 서버(openai_base_url 지정)는 비워도 됨
    openai_model: str = "gpt-6-luna"  # 판정·되묻기 실제 호출 확인 (2026-10-27)
    openai_base_url: str | None = None  # 비우면 OpenAI 기본 주소
    openai_json_mode: Literal["json_schema", "json_object"] = "json_schema"  # sLLM은 json_object
    # LLM 최악 15 + 1 + 15 = 31초. 판정은 judge_deadline 33초 안에서 scoring 몫을 먼저 떼어
    # LLM 30초(두 번째 시도 14초로 줄어듦) + scoring 3초 = 33초 < learning→ai 35초 (P12)
    llm_timeout: float = 15.0  # LLM 1회 15초 (P12)
    llm_max_retries: int = 1  # 재시도 1회 (P12)
    llm_retry_backoff: float = 1.0  # 재시도 전 1초 대기 (P12)

    # 판정·되묻기
    judge_require_verified: bool = False  # 사람 검증(judge_verified) 도입 시 true
    # 아래는 P12 목록 밖의 ai 담당 결정값
    judge_min_answer_length: int = 10  # TOO_SHORT 기준 (공백 제외 글자 수)
    # #69 판정 모델 교차 확인 (api-spec 4.2.2). 판정 전체 마감은 learning→ai 35초(P12)보다 짧게
    judge_deadline: float = 33.0
    scoring_timeout: float = 10.0  # scoring 호출 1회 한도, 남은 마감 시간과 작은 값을 씀
    # M2·M1 입력이 있으면 LLM 추출 마감을 이만큼 앞당겨 scoring 몫으로 남김 (#87 예열 후 최대 1.7초)
    scoring_reserve: float = 3.0
    m2_cross_check_enabled: bool = False  # false면 M2(scoring)를 부르지 않음 (#305)
    # 불일치 경계(11/13 M2 담당 확정, ai.md 4.3): scores 평균
    # 서술 9항목 1~5(hol 1~4), 논술 3영역 0~3
    m2_narrative_low: float = 2.0
    m2_narrative_high: float = 4.0
    m2_essay_low: float = 1.0
    m2_essay_high: float = 2.0
    # 논술 RETHINK인데 평균이 높은 경계 이상인 쪽
    # AI Hub 기준 못 쓴 글 판정을 너무 많이 보류해 꺼 둠
    m2_essay_high_enabled: bool = False
    # 정리 뒤 공백 뺀 글자 수가 이보다 적으면 불일치로 보지 않음 (경계를 정한 AI Hub 글보다 짧음)
    m2_narrative_min_chars: int = 100
    m2_essay_min_chars: int = 140
    m1_check_enabled: bool = False  # scoring M1 미학습(#88) 동안 꺼 둠
    m1_min_confidence: float = 0.8  # 미만이면 HELD(LOW_CONFIDENCE) (P15)
    followup_leak_max_retries: int = 1  # 유출 검사 실패 시 재생성 1회 (P16)
    followup_example_overlap_chars: int = 12  # 예시 답과 이만큼(공백·문장부호 제외) 겹치면 유출
    # 되묻기 전체 마감(초). learning→ai 되묻기 35초(P12)보다 짧게, 재생성은 이 안에서만
    followup_deadline: float = 33.0
    # 리포트 서술·상세 설명은 SageMaker 실시간 엔드포인트의 LoRA 인퍼런스 컴포넌트 고정(#747).
    # 둘 중 하나라도 비면 리포트 서술·설명만 503(일반 LLM으로 대체하지 않음, #733)
    report_llm_endpoint: str | None = None  # 예: sagomungchi-demo-explanation
    report_llm_component: str | None = None  # LoRA 어댑터 IC 이름. 본문 model로는 LoRA가 안 붙음
    report_llm_region: str = "ap-northeast-2"
    report_llm_endpoint_url: str | None = None  # local·kind·E2E llm-stub 전용. 운영은 비움
    # SageMaker 실시간 호출은 60초에 끊김. boto3 읽기 타임아웃 = 호출 1회 상한(AWS 권고 60초 초과)
    report_llm_timeout: float = Field(default=70.0, gt=0, le=120)
    # 사용량·서술 버전에 남기는 모델 이름(core 별도 청구 목록과 같은 이름)
    report_gemma_model: str = "gemma-4-26b-a4b-it-qat-awq-int4"
    # 리포트 서술 전체 마감(초). 호출 1회(70초) + 여유, report→ai 서술 대기(80초)보다 짧게
    narrative_deadline: float = 75.0
    narrative_max_tokens: int = 1024  # 프롬프트 3~5문장·600자 + 저녁 질문 한 문장(#747)

    # 미션 초안 생성 (#354, api-spec 4.2). 호출 1번에 생성 1회, 반복은 learning
    # 미션 초안만 P12 예외(#353): 주기 작업이라 기다리는 사람이 없고, 기본 모델 gpt-6-luna가
    # 실제 성취기준으로 15~31.7초 걸림(14건). LLM 60초 1회, 마감 63초(learning 초안 ai 대기 70초 안)
    mission_draft_deadline: float = 63.0
    mission_draft_llm_timeout: float = 60.0
    mission_draft_llm_retries: int = 0
    mission_draft_max_tokens: int = 8192  # gpt-6-luna 실측 출력 최대 3,514토큰(4096에 가까움)
    # 학년별 질문 글자 수 상한 (QUESTION_LENGTH). P19(김동섭) 확정 전 MVP 기준안:
    # 데모 시드 최대 193자에 여유
    mission_draft_question_max_chars: dict[int, int] = {3: 200, 4: 200, 5: 200, 6: 200}

    # 주간 테마 초안 생성 (#437, api-spec 4.2). 호출 1번에 그래프를 한 번 끝까지 실행하고
    # 다시 부르기는 learning.
    # 마감 25분(learning→ai 대기 27분 안, #971 사용자 결정 2026-11-26 — 9분 → 15분 → 25분). 글 단계
    # 측정 최대 726초 + 그림 약 115초 + 영상 최대 약 250초 + 움직임·여유(#779 실측). 마감까지 남은
    # 시간이 부족하면 다음 재생성을 시작하지 않음(ai.md 17절)
    theme_draft_deadline: float = 1500.0
    # #782 설계 v11(운영 그물, 기준안): 그래프 전체를 마감 + 이만큼에서 끊는다. 8차 측정에서 테마
    # 하나가 끝나지 않고 기다려 작업을 붙잡음(원인 못 찾음). learning 대기 27분(1620초) 안이어야 해
    # 1500 + 30 = 1530초
    theme_draft_hang_grace: float = 30.0
    # 테마 생성·검토 모델은 테마 전용 설정(사용자 결정 2026-11-10). 생성과 검토는 다른 모델로 둔다.
    # 로컬·운영 OPENAI_MODEL은 #502(2026-11-11)로 gpt-6-luna(생성 모델과 같음)이고, 검토만 terra.
    # 텍스트 시험은 생성 luna·검토 terra로 검증. 같은 OpenAI 키를 쓰고, 둘이 같으면 테마 경로만 503
    theme_generation_model: str = "gpt-6-luna"
    theme_review_model: str = "gpt-6.1-terra"
    # 호출 1번 상한(기준안). 줄거리 1회 실측 130~170초(2026-11-11, 출력 약 1만 토큰)에 180초로는
    # 시간 초과가 나서(repo-fair4-4) 300초로 올림. 전체는 theme_draft_deadline이 막음
    theme_llm_timeout: float = 300.0
    theme_llm_retries: int = 0  # 재시도 대신 그래프의 실패 사유 넣은 다시 생성
    # 형식 밖 응답(LLM_INVALID_OUTPUT)만 한 번 더 부름(#535 7차, 기준안). 시간 초과 등은 그대로 0
    theme_llm_invalid_retries: int = 1
    # 제공자가 잠깐 바쁜 오류(429·5xx·연결)만 한 번 더
    # (#971 r971-free10: OpenAI 503 과부하로 2/10 실패)
    theme_llm_busy_retries: int = 1
    theme_max_regen: int = 2  # 단계마다 다시 생성 상한(기준안, 첫 생성 포함 최대 3회)
    # #971 설계 v2(2026-11-25): 일반 생성의 마지막 글 검토(테마 전체를 한 번에 봄). 기본 끔 — 설계
    # 검토·요일 검토가 대신 봄. 켜면 예전처럼 대화 뒤 글 검토(비교 측정·되돌리기용)
    theme_final_review: bool = False
    # #971 설계 v2: 한 주 설계(뼈대)·요일 글만 쓰는 모델. 비우면 생성 모델. 검토 모델과 같게 두면
    # 검토 클라이언트로 씀 — 이 두 호출만 '검토는 생성과 다른 모델' 원칙을 풂(사용자 결정
    # 2026-11-25: luna는 검토가 짚은 결함을 고쳐 쓰지 못함, 생성 모델을 통째로 바꾸면 미션·대화까지
    # 비싸짐). 기본값을 검토 모델과 같게(사용자 결정 2026-11-26): 비워 두면 운영(gitops에 값 없음)이
    # 측정과 달리 생성 모델로 한 주를 씀. 검토 모델과 이름이 같을 때만 검토 클라이언트를 씀
    theme_plan_model: str = "gpt-6.1-terra"
    # 줄거리 검사가 칸 하나만 고치면 되는 사유로만 실패하면 줄거리 전체 대신 그 칸만 고쳐 쓰는
    # 상한(기준안). 줄거리 다시 생성 횟수와 따로 셈
    theme_max_text_fix: int = 2
    theme_review_max_rerun: int = 2  # 글 검토 뒤 다시 만들고 재검토하는 상한(기준안)
    # 마감까지 이보다 적게 남으면 다시 생성을 시작하지 않음(기준안)
    theme_min_regen_seconds: float = 180.0
    # 그림을 그리는 실행에서 글 단계가 남겨 둘 그림·영상·움직임 몫(#971 기준안): 그림 최대 약
    # 115초 + 영상을 시작하는 최소 남은 시간 theme_video_min_seconds 300초 + 움직임·여유 약 65초
    # (#779 실측)
    theme_media_reserve_seconds: float = 480.0
    # 테마 미션 질문 글자 수 상한(기준안, 사용자 결정 2026-11-11, P19 확인 필요).
    # 테마 미션은 다룰 글·작품·대화·자료를 문제 글에 넣어야 해서 미션 초안 기준안 200자로는
    # 자주 넘음(실측 11번)
    # #971(사용자 결정 2026-11-24 "미션 글자 수도 학생이 읽을 수 있게 간단하게"): 지문 상한을
    # 학년별로
    # 줄이며(checks.MATERIAL_MAX 90·110자) 문제 글도 줄임(15차 중간값 202~238자, 기준안)
    theme_question_max_chars: dict[int, int] = {3: 240, 4: 240, 5: 280, 6: 280}
    theme_plan_max_tokens: int = 32000  # 줄거리·검토는 추론 출력이 길어 넉넉히(시험 최대 약 11,500)
    theme_review_max_tokens: int = 32000
    theme_dialogue_max_tokens: int = 8000
    # 지식 검색(#470) 연결 자리. 꺼져 있으면 요청의 성취기준으로 지금 틀대로 동작
    theme_knowledge_enabled: bool = False

    # 테마 그림·영상(#437, 사용자 결정 2026-11-10·11). 그림은 OpenAI(같은 키), 2D 만화풍.
    # 버킷(ASSET_S3_BUCKET, learning과 같은 버킷)이 비면 그림·영상·움직임을 건너뛰고 경고만
    image_provider: Literal["openai", "fake"] = "openai"
    image_model: str = "gpt-image-2.6-sunburst"
    image_size: str = "1536x864"  # 16:9 바로 생성(공식 크기 조건 안)
    image_quality: str = "medium"
    theme_image_timeout: float = 280.0  # 그림 1장 상한(기준안, 실측 약 30초)
    # 영상은 시작·종료만(6컷, 예전 초안 4컷), 기본 꺼짐. 인증은 Google 표준 자격 증명(#538): 운영은
    # GOOGLE_APPLICATION_CREDENTIALS(서비스 계정 키 또는 WIF 설정 파일, Secret으로 마운트),
    # 로컬은 `gcloud auth application-default login`. 자격 증명이 없으면 영상만 건너뜀
    theme_video_enabled: bool = False
    video_provider: Literal["veo", "fake"] = "veo"
    video_model: str = "veo-3.1-fast-generate-001"
    video_project: str | None = None  # Veo를 호출·청구할 GCP 프로젝트
    video_location: str = "us-central1"
    theme_video_timeout: float = 400.0  # 컷 1개 생성·대기 상한(기준안, 실측 약 115초)
    # 영상 컷 다시 만들기 상한(기준안, 첫 생성 포함 최대 2회). 뭉치 컷은 다시 만들어도 팔이 생겨
    # 거의 실패해(실측 2026-11-11) 비용만 들어서 그림·글(theme_max_regen 2)보다 적게, 끝내 실패하면
    # 움직이는 그림 컷으로 대신
    theme_video_max_regen: int = 1
    # #779(사용자 결정 2026-11-18): 다시 만들기까지 실패한 컷은 정지 그림 전에 안전한 버전(뭉치·사람
    # 움직임을 줄이고 카메라만 천천히 훑음)으로 한 번 더. 실패 컷마다 Veo 호출 1번이 늘어남
    theme_video_safe_retry: bool = True
    # #779(사용자 결정 2026-11-18): 컷마다 Veo 한 번 호출로 후보 여러 개(sampleCount)를 만들고
    # 검사를 처음 통과한 후보를 씀. 3테마 실행에서 첫 시도 통과가 1/3뿐이라 후보 2개면 정지 그림
    # 대체가 약 37% → 14%(어림). Veo 비용은 후보 수만큼 늘고 시간은 거의 그대로. Veo 상한 4.
    # 기본 1(사용자 결정 2026-11-19: 관리자 검수가 있어 후보 2개는 과함, 필요하면
    # THEME_VIDEO_CANDIDATES로 올림)
    theme_video_candidates: int = Field(default=1, ge=1, le=4)
    # 영상 단계를 시작할 최소 남은 시간(초, 기준안). 컷은 동시에 만들어 실측 컷 1개 약 115초,
    # 다시 만들기 1번까지 약 230초 + 이어 붙이기·움직임. 컷 1개 상한(theme_video_timeout 400)
    # + 60초를 기준으로 하면 글 단계에서 줄거리를 한 번만 다시 만들어도 영상이 빠졌음
    # (실측 2026-11-11). 컷 생성은 마감까지만 기다리고(남은 시간이 상한보다 짧으면 그만큼만),
    # 끝내 못 만든 컷은 움직이는 그림으로 대신함
    theme_video_min_seconds: float = 300.0
    # #1169: 컷 로컬 처리(멈춤 확인·장면 뽑기·표정·달리기·정지 그림 ffmpeg) 동시 개수 상한
    # (기준안 2).
    # 12/2 운영 실측에서 컷 8개를 한꺼번에 처리해 테마 1건만으로 ai 메모리 최고 1009Mi(한도 1Gi).
    # Veo 생성·대기와 검토 LLM 호출은 동시 그대로라 걸리는 시간은 거의 같음
    theme_video_cut_concurrency: int = Field(default=2, ge=1, le=12)
    # 시작·종료 영상 컷 길이(초). 첫 그림만 고정하고 0.5초씩 겹쳐 녹아들게 이음
    # (사용자 결정 2026-11-11, 4+6+8+6-1.5 = 22.5초)
    # #779(사용자 결정 2026-11-19): 새 테마 6컷 × 4초(기준안). 예전 4컷 초안은 컷 수에 맞춰
    # 4·6·8·6초(cuts.seconds)
    theme_video_cut_seconds: list[int] = [4, 4, 4, 4, 4, 4]
    theme_motion_max_tokens: int = 8000  # 움직임 출력(기준안, 대화와 같은 값)
    asset_s3_bucket: str | None = None
    s3_endpoint_url: str | None = None  # 로컬 MinIO만, 비면 AWS S3
    s3_region: str = "ap-northeast-2"

    # 리포트 상세 설명 (#477, FN-RPT-09). 위 리포트 SageMaker 연결을 함께 씀. 답변 1개 = 호출 1회,
    # 재시도 없음. 주 1회 배치라 P12 예외. report→ai 설명 대기(80초)는 마감보다 길게 잡음
    explanation_deadline: float = 75.0
    # LoRA 정상 출력 p50 568토큰의 약 2.2배. g6e 동시 8건 1536토큰 최악 23.4초(#746 D3)
    explanation_max_tokens: int = 1536

    # 지식 임베딩 (#467, api-spec 4.2.4 C6). openai는 OPENAI_API_KEY를 쓰고 OPENAI_BASE_URL(sLLM
    # 대화용)은 쓰지 않음. 키가 없으면 임베딩만 503. fake는 개발용 fake-bigram-v1(사용량 없음).
    # 타임아웃·재시도는 위 LLM 값(P12)을 그대로 씀. 개수·글자 상한은 계약 고정값(contracts.py)
    embedding_provider: Literal["openai", "fake"] = "openai"
    embedding_model: str = "text-embedding-3-small"
    embedding_dimensions: int = 1536

    # 추억 설명 (P27 #565, api-spec 4.2.6). 기본 LLM(llm_provider) 설정·P12 시간(15초·재시도 1회)을
    # 그대로 씀. fake는 개발용 가짜 문장(외부 호출·사용량 없음). 출력 상한은 기준안(2~3문장)
    memory_explanation_provider: Literal["llm", "fake"] = "llm"
    memory_explanation_max_tokens: int = 512

    # 추억 검색 질의 변환 (P27 #681, api-spec 4.2.7). 기본 LLM(llm_provider) 설정을 쓰되 시간은
    # 호출 7초·재시도 없음으로 덮어씀(learning→ai 8초 안, 결정 기록 16.3). fake는 개발용 공백 분리
    # 키워드(외부 호출·사용량 없음). gpt-6-luna 실측 지연 2.3~4.0초·출력 140~256토큰(추론 포함)이라
    # 처음 기준안 4초·256토큰에서 늘림(2026-11-16)
    memory_query_provider: Literal["llm", "fake"] = "llm"
    memory_query_max_tokens: int = 512
    memory_query_llm_timeout: float = 7.0
    # 낱말 물어보기 (FN-LRN-21, api-spec 4.2.8, #599). 기본 LLM·웹 검색은 요청 전체 마감을 공유.
    # ai 20초·learning→ai 25초. 사전 키·주소는 국립국어원 표준국어대사전·온용어 Open
    # API(.env에서만, 로그 금지).
    # fake는 개발용 규칙 설명(사전은 실제 호출, 사용량 없음)
    word_help_provider: Literal["llm", "fake"] = "llm"
    word_help_max_tokens: int = 400
    word_help_deadline: float = 20.0
    dict_korean_api: str = ""
    dict_korean_api_key: str = ""
    kli_korean_api: str = ""
    kli_korean_api_key: str = ""

    # 분석 대화 전체 마감(초). core 기준 전체 120초(P12)보다 짧게, LLM 호출은 이 안에서만
    analysis_deadline: float = 110.0


@lru_cache
def get_settings() -> Settings:
    return Settings()
