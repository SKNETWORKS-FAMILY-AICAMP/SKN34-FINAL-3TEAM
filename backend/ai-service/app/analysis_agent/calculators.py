"""질문 유형별 수치·원문 고르기 (FN-AGT-05, P08). LLM은 숫자를 만들지 않고 여기 값만 문장으로 옮김.

집계 대상·기간·건수·비율은 learning이 P08로 계산해 줌 (summary·thinking-types·changes.counts).
대시보드·리포트와 숫자가 어긋나지 않도록 ai는 그 값을 그대로 쓰고, learning 값을 세는 지표만 더함.
"""

from collections import Counter
from dataclasses import dataclass, field

from app.analysis_agent.models import (
    Evidence,
    EvidenceKind,
    Intent,
    Metric,
    Period,
    QueryState,
    RecordAttempt,
    Records,
    Scope,
)

MIN_RATIO_DENOMINATOR = 5
RECORD_COUNT_LABEL = "학습한 활동"  # learning summary의 집계 대상 시도 수 지표
COMPLETED_LABEL = "완료한 활동"
REVISED_LABEL = "되묻기 후 생각을 더한 활동"
THINKING_TYPE_LABELS = {
    "ANALYZE": "분석하기",
    "EVALUATE": "따져 보기",
    "CREATE": "새로 만들기",
    "SOLVE": "문제 해결하기",
    "REFLECT": "돌아보기",
}
DIFFICULTY_LABELS = {"EASY": "쉬웠어", "NORMAL": "보통", "HARD": "어려웠어"}
THOUGHT_LIMIT = 8  # 아이가 쓴 생각 원문 후보 최대 개수 (최근 답변 순)
CHANGE_RULE = "되묻기 후 다시 쓴 시도 수"


@dataclass(frozen=True)
class Source:
    """대조·인용에 쓰는 원문 하나. evidence.quote는 원문 전체(인용 시 잘라 씀)."""

    evidence: Evidence
    text: str


@dataclass
class Computation:
    metrics: list[Metric]
    sources: list[Source]
    record_count: int
    insufficient: str | None = None  # NO_RECORD·NO_CHANGES·NO_REFLECTIONS
    extra_numbers: set[str] = field(default_factory=set)  # 답변에 써도 되는 기간 날짜 숫자
    reflection_ratings: list[tuple[str, str]] = field(default_factory=list)
    # 돌아보기는 남겼지만 글 없이 난이도만 고른 활동의 미션 제목 (글은 선택 입력)
    reflections_without_text: list[str] = field(default_factory=list)
    reflections_written: int = 0  # 기간 안에 남긴 돌아보기 수 (글 유무와 무관)


def compute(intent: Intent, records: Records, scope: Scope) -> Computation:
    period = Period.model_validate({"from": scope.from_, "to": scope.to})
    summary = {metric.label: metric for metric in records.summary}
    total = summary[RECORD_COUNT_LABEL]
    metrics = [total]
    sources: list[Source] = []
    reflection_ratings: list[tuple[str, str]] = []
    without_text: list[str] = []
    reflections_written = 0
    insufficient = "NO_RECORD" if total.count == 0 else None
    titles = {a.attempt_id: a.mission_title for a in records.activities or []}

    if intent == "COUNT":
        metrics = list(records.summary)
    elif intent == "THINKING_TYPES":
        for item in records.thinking_types or []:
            if item.missions:
                label = THINKING_TYPE_LABELS.get(item.type, item.type)
                formula = f"{label} 유형 시도 수"
                metrics.append(count_metric(f"{label} 활동", len(item.missions), formula, period))
    elif intent == "CHILD_THOUGHTS":
        latest = (_latest_answer(attempt) for attempt in records.attempts or [])
        sources = [source for source in latest if source is not None]
    elif intent == "CHANGES":
        changes = records.changes or []
        grew = {
            "글자 수가 늘어난 시도": sum(c.counts.chars[1] > c.counts.chars[0] for c in changes),
            "문장 수가 늘어난 시도": sum(
                c.counts.sentences[1] > c.counts.sentences[0] for c in changes
            ),
            "까닭을 잇는 말이 늘어난 시도": sum(
                c.counts.reason_connectives[1] > c.counts.reason_connectives[0] for c in changes
            ),
        }
        if REVISED_LABEL in summary:
            metrics.append(summary[REVISED_LABEL])
        metrics += [
            ratio_metric(label, count, len(changes), f"{label} 수 / {CHANGE_RULE}", period)
            for label, count in grew.items()
        ]
        sources = [
            _source(
                "ANSWER",
                change.attempt_id,
                titles.get(change.attempt_id, ""),
                answer.answer_id,
                answer.text,
            )
            for change in changes
            for answer in (change.first, change.revised)
        ]
        if total.count and not changes:
            insufficient = "NO_CHANGES"
    elif intent == "REFLECTIONS":
        written = [a for a in records.attempts or [] if a.reflection is not None]
        if COMPLETED_LABEL in summary:
            metrics.append(summary[COMPLETED_LABEL])
        metrics.append(
            count_metric("돌아보기를 쓴 활동", len(written), "기간 안에 쓴 돌아보기 수", period)
        )
        texted = [a for a in written if a.reflection and (a.reflection.text or "").strip()]
        metrics.append(
            count_metric(
                "글을 쓴 돌아보기", len(texted), "기간 안에 글을 함께 쓴 돌아보기 수", period
            )
        )
        reflections_written = len(written)
        texted_ids = {a.attempt_id for a in texted}
        without_text = [a.mission.title for a in written if a.attempt_id not in texted_ids]
        without_text = without_text[:THOUGHT_LIMIT]
        difficulty = Counter(a.reflection.difficulty for a in written if a.reflection)
        reflection_ratings = [
            (a.mission.title, DIFFICULTY_LABELS[a.reflection.difficulty])
            for a in written
            if a.reflection and a.reflection.difficulty == "HARD"
        ][:THOUGHT_LIMIT]
        for code, label in DIFFICULTY_LABELS.items():
            if difficulty[code]:
                formula = "난이도별 돌아보기 수"
                metrics.append(
                    count_metric(f"난이도 {label} 돌아보기", difficulty[code], formula, period)
                )
        # 돌아보기는 시도당 하나: attemptId로 식별, 제출 시각 자리에 작성 시각
        sources = [
            _source(
                "REFLECTION",
                a.attempt_id,
                a.mission.title,
                None,
                a.reflection.text,
                submitted_at=a.reflection.created_at,
            )
            for a in texted
            if a.reflection and a.reflection.text
        ]
        if total.count and not written:
            insufficient = "NO_REFLECTIONS"

    extra = {
        str(part) for day in (scope.from_, scope.to) for part in (day.month, day.day, day.year)
    }
    return Computation(
        metrics,
        sources,
        total.count,
        insufficient,
        extra,
        reflection_ratings,
        without_text,
        reflections_written,
    )


def count_metric(label: str, count: int, formula: str, period: Period) -> Metric:
    """learning Metric.count와 같은 규칙: value null, 분자·분모 = 건수."""
    return Metric(
        label=label,
        value=None,
        count=count,
        numerator=count,
        denominator=count,
        formula=formula,
        period=period,
        state=_state(count),
    )


def ratio_metric(
    label: str, numerator: int, denominator: int, formula: str, period: Period
) -> Metric:
    """learning Metric.ratio와 같은 규칙: 분모 5 미만이면 value null."""
    return Metric(
        label=label,
        value=numerator / denominator if denominator >= MIN_RATIO_DENOMINATOR else None,
        count=numerator,
        numerator=numerator,
        denominator=denominator,
        formula=formula,
        period=period,
        state=_state(denominator),
    )


def _state(n: int) -> QueryState:
    if n == 0:
        return "NO_RECORD"
    return "INSUFFICIENT_SAMPLE" if n < MIN_RATIO_DENOMINATOR else "OK"


def _latest_answer(attempt: RecordAttempt) -> Source | None:
    if not attempt.answers:
        return None
    answer = max(attempt.answers, key=lambda a: a.version)
    if not answer.text.strip():
        return None
    source = _source(
        "ANSWER", attempt.attempt_id, attempt.mission.title, answer.answer_id, answer.text
    )
    update = {"answer_version": answer.version, "submitted_at": answer.submitted_at}
    return Source(source.evidence.model_copy(update=update), source.text)


def _source(
    kind: EvidenceKind,
    attempt_id: str,
    mission_title: str,
    answer_id: str | None,
    text: str,
    submitted_at: str | None = None,
) -> Source:
    evidence = Evidence(
        kind=kind,
        attempt_id=attempt_id,
        mission_title=mission_title,
        answer_id=answer_id,
        answer_version=None,
        submitted_at=submitted_at,
        quote=text,
    )
    return Source(evidence, text)
