"""POST /internal/analysis/stream 요청·응답과 learning 기록 형태 (API 명세서 1.6·3.3·4.2).

result에서 messageId·scope.changed는 core가 붙임 (ai는 대화 저장소를 모름).
"""

from datetime import date
from typing import Literal

from pydantic import ConfigDict, Field, model_validator
from pydantic.alias_generators import to_camel

from app.judgment.models import ApiModel

Intent = Literal[
    "COUNT",  # 숫자 (몇 번·몇 개)
    "THINKING_TYPES",  # 유형별 활동
    "CHILD_THOUGHTS",  # 아이가 쓴 생각
    "CHANGES",  # 되묻기 전후 변화
    "REFLECTIONS",  # 돌아보기
    "MATH_CHECK",  # 수학 점검 (M1 활성 범위에서만, 현재 미제공)
    "OTHER",  # 기록 분석 밖 질문
]
ScopeIssue = Literal["NONE", "OTHER_CHILD", "DIFFERENT_PERIOD", "UNCLEAR"]
FallbackReason = Literal["VERIFICATION_FAILED", "AI_UNAVAILABLE"]
QueryState = Literal["OK", "NO_RECORD", "INSUFFICIENT_SAMPLE", "PROCESSING", "FAILED"]
EvidenceKind = Literal["ANSWER", "REFLECTION"]


# ---------------------------------------------------------------------------
# 요청 (core → ai)
# ---------------------------------------------------------------------------


class Scope(ApiModel):
    """core가 권한·범위를 확인해 넘긴 자녀·기간. 그래프는 이 값만 조회에 씀 (FN-AGT-03)."""

    student_id: str = Field(min_length=1)
    from_: date = Field(alias="from")
    to: date

    @model_validator(mode="after")
    def _ordered(self) -> "Scope":
        if self.from_ > self.to:
            raise ValueError("from은 to보다 늦을 수 없음")
        return self


class Turn(ApiModel):
    """같은 대화의 이전 질문·답변. 맥락 파악에만 쓰고 이전 범위의 기록은 섞지 않음 (FN-AGT-08)."""

    role: Literal["USER", "ASSISTANT"]
    text: str


class ReportMetric(ApiModel):
    label: str
    count: int = Field(ge=0)


class ReportElement(ApiModel):
    label: str
    satisfied: bool


class ReportProblem(ApiModel):
    title: str
    context: Literal["THEME_DAY", "THEME_REVIEW", "EXTRA"] | None = None
    judgment: Literal["CORRECT", "PARTIAL", "RETHINK", "HELD"] | None = None
    elements: list[ReportElement] = Field(default_factory=list)


class ReportSummary(ApiModel):
    """일일 리포트 고정 대화(P25, #392)에서 core가 메시지마다 읽어 넘긴 고정 판 요약.

    개수·판정만 있고 원문·인용은 없다. ai는 report를 직접 호출하지 않으며
    인용 근거는 그날 learning 기록 [원문]만 쓴다.
    """

    report_id: str
    revision: int = Field(ge=1)
    day: date = Field(alias="date")
    metrics: list[ReportMetric] = Field(default_factory=list)
    problems: list[ReportProblem] = Field(default_factory=list)


class ReportExplanation(ApiModel):
    """공개 범위와 이용권을 확인한 주간 리포트 설명."""

    mission_title: str = Field(min_length=1, max_length=200)
    text: str = Field(min_length=1, max_length=4000)


class AnalysisRequest(ApiModel):
    conversation_id: str
    question: str = Field(min_length=1, max_length=1000)
    scope: Scope
    history: list[Turn] = Field(default_factory=list, max_length=20)
    report: ReportSummary | None = None
    explanations: list[ReportExplanation] = Field(default_factory=list, max_length=3)

    @model_validator(mode="after")
    def _pinned_day(self) -> "AnalysisRequest":
        if self.report and not (self.scope.from_ == self.scope.to == self.report.day):
            raise ValueError("고정 대화의 범위는 리포트 대상일 하루")
        return self


# ---------------------------------------------------------------------------
# 응답 (SSE event: result)
# ---------------------------------------------------------------------------


class Period(ApiModel):
    from_: date = Field(alias="from")
    to: date


class Metric(ApiModel):
    """learning Metric과 같은 모양. 건수 지표는 value null, 분자·분모 = 건수 (Metric.count)."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")

    label: str
    value: float | None  # 분모 5 미만이거나 건수 지표면 null (P08)
    count: int
    numerator: int
    denominator: int
    formula: str  # 비율 지표는 "분자 / 분모" 형태
    period: Period
    source_type: Literal["RECORD"] = "RECORD"
    state: QueryState

    @property
    def is_ratio(self) -> bool:
        return "/" in self.formula


class Evidence(ApiModel):
    """원문 근거. 돌아보기는 시도당 하나라 attemptId로 식별 (answerId·answerVersion null)."""

    kind: EvidenceKind
    attempt_id: str
    mission_title: str
    answer_id: str | None
    answer_version: int | None
    submitted_at: str | None  # 돌아보기는 작성 시각
    quote: str
    available: bool = True


class Verification(ApiModel):
    numbers_matched: bool
    quotes_matched: bool
    content_allowed: bool  # 레벨·등급·사고력 단정 표현 없음 (report 검증 메타데이터와 같은 이름)


class Fallback(ApiModel):
    reason: FallbackReason
    draft_verification: Verification | None = None


class Notice(ApiModel):
    reason: Literal["NO_RECORD", "NO_CHANGES", "NO_REFLECTIONS", "UNSUPPORTED", "MATH_CHECK"]


class ResultScope(ApiModel):
    child_id: str
    from_: date = Field(alias="from")
    to: date


class LlmVersions(ApiModel):
    model: str | None
    prompt: str


class AnalysisResult(ApiModel):
    answer: str
    source: Literal["LLM", "TEMPLATE"]
    fallback: Fallback | None
    scope: ResultScope
    metrics: list[Metric]
    evidence: list[Evidence]
    verification: Verification  # 사용자에게 보낼 최종 응답의 실제 검사 결과
    notice: Notice | None = None
    record_count: int
    versions: LlmVersions


class ClarificationOption(ApiModel):
    """고를 수 있는 범위 하나. 권한이 아니라 제안이라 core가 자녀를 다시 확인함 (#1123)."""

    label: str
    scope: ResultScope


class Clarification(ApiModel):
    """범위 확인 요청. 보낸 뒤 스트림 종료, 사용자 선택을 scope에 담아 다시 질문 (API 3.3).

    options는 질문한 기간을 날짜로 정할 수 있는 DIFFERENT_PERIOD에만 하나 넣음 (#1123).
    """

    reason: Literal["OTHER_CHILD", "DIFFERENT_PERIOD", "UNCLEAR"]
    message: str
    current: ResultScope
    options: list[ClarificationOption] = Field(default_factory=list)


class StreamError(ApiModel):
    code: str
    message: str
    retryable: bool


# ---------------------------------------------------------------------------
# learning 기록 (contracts/openapi/learning-service.yaml, 필요한 필드만 읽음)
# 집계 대상·기간·수치는 learning이 P08로 계산함. ai는 다시 계산하지 않고 그대로 씀
# ---------------------------------------------------------------------------


class RecordModel(ApiModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


class RecordAnswer(RecordModel):
    answer_id: str
    version: int
    submitted_at: str
    text: str  # 입력 틀 칸 이름을 붙인 원문


class Reflection(RecordModel):
    difficulty: Literal["EASY", "NORMAL", "HARD"]
    text: str | None


class AttemptReflection(Reflection):
    created_at: str


class MissionRef(RecordModel):
    title: str


class RecordAttempt(RecordModel):
    """기록 목록 항목. answers는 1번부터 조회 종료일까지, reflection은 기간 안에 쓴 것만."""

    attempt_id: str
    mission: MissionRef
    answers: list[RecordAnswer]
    reflection: AttemptReflection | None = None


class ThinkingTypeMission(RecordModel):
    attempt_id: str
    title: str


class ThinkingTypeItem(RecordModel):
    type: str
    missions: list[ThinkingTypeMission]


class ChangeAnswer(RecordModel):
    answer_id: str
    text: str


class ChangeCounts(RecordModel):
    """[최초, 마지막]. 학생이 쓴 칸만 센 값 (P08)."""

    chars: tuple[int, int]
    sentences: tuple[int, int]
    reason_connectives: tuple[int, int]


class RecordChange(RecordModel):
    attempt_id: str
    followup: str | None
    first: ChangeAnswer
    revised: ChangeAnswer
    counts: ChangeCounts


class ThinkingActivity(RecordModel):
    attempt_id: str
    mission_title: str
    reflection: Reflection | None  # 기간 안에 쓴 돌아보기만


class Records(RecordModel):
    """도구가 가져온 원본. summary는 항상, 나머지는 질문 유형에 필요한 것만 채워짐."""

    summary: list[Metric]
    attempts: list[RecordAttempt] | None = None
    thinking_types: list[ThinkingTypeItem] | None = None
    changes: list[RecordChange] | None = None
    activities: list[ThinkingActivity] | None = None
