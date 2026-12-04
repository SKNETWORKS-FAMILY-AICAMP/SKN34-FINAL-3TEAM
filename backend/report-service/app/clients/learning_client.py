"""Strict reader for the merged #27 record API (API 4.1.1)."""

from datetime import date
from typing import Literal
from uuid import UUID

import httpx
from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    ValidationError,
    model_validator,
)
from pydantic.alias_generators import to_camel

from app.clients.base import internal_client
from app.config import get_settings
from app.generation.models import EvidenceLink
from app.generation.records import (
    AnswerRecord,
    AttemptRecord,
    ChangePair,
    EssayAnswer,
    EvidenceRecord,
    JudgedElement,
    JudgmentRecord,
    LearningRecords,
    Period,
    RecordContractError,
    ReflectionRecord,
    ThemeReference,
    ThinkingMission,
    ThinkingType,
)
from app.security import current_user_context


class InputModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


class PeriodInput(InputModel):
    from_: date = Field(alias="from")
    to: date


class ScopeInput(InputModel):
    student_id: UUID
    period: PeriodInput
    state: Literal["OK", "NO_RECORD", "INSUFFICIENT_SAMPLE", "PROCESSING", "FAILED"]


class PageInput(ScopeInput):
    page: StrictInt = Field(ge=0)
    size: StrictInt = Field(ge=1, le=100)
    total_elements: StrictInt = Field(ge=0)
    items: list[dict]


class ElementInput(InputModel):
    element_id: UUID
    code: str = Field(min_length=1)
    good_thought: StrictBool
    satisfied: StrictBool
    label: str | None = None
    quote: str | None = None


class JudgmentInput(InputModel):
    result: Literal["CORRECT", "PARTIAL", "RETHINK", "HELD"]
    trial: StrictBool
    elements: list[ElementInput]
    corrected: StrictBool = False
    model_scores: object = None

    def record(self) -> JudgmentRecord:
        ids = [e.element_id for e in self.elements]
        if len(ids) != len(set(ids)):
            raise RecordContractError("Duplicate element in one judgment")
        return JudgmentRecord(
            self.result,
            self.trial,
            tuple(
                JudgedElement(e.element_id, e.code, e.good_thought, e.satisfied, e.label, e.quote)
                for e in self.elements
            ),
            self.corrected,
            self.model_scores,
        )


class FollowupInput(InputModel):
    question: str


class FeedbackInput(InputModel):
    status: Literal["PENDING", "RUNNING", "DONE", "FAILED"]
    judgment: JudgmentInput | None = None
    followup: FollowupInput | None = None

    def judgment_record(self) -> JudgmentRecord | None:
        # The record API sends a judgment only for DONE feedback (API 4.1.1).
        if self.status != "DONE" or self.judgment is None:
            return None
        return self.judgment.record()


class NarrativeContent(InputModel):
    text: str


class SolutionContent(InputModel):
    steps: list[str]
    final_answer: str


class EssayFields(InputModel):
    claim: str
    reasons: list[str]
    rebuttal: str


class EssayContent(InputModel):
    essay: EssayFields


class AnswerInput(InputModel):
    answer_id: UUID
    version: StrictInt = Field(ge=1)
    submitted_at: AwareDatetime
    text: str
    input_type: Literal[
        "NARRATIVE", "SOLUTION_STEPS", "ESSAY", "CHOICE", "ORDERING", "CLASSIFICATION"
    ]
    content: dict
    feedback: FeedbackInput
    # P28 (#800/#803): integer seconds, both or neither. Absent before learning #801 → None.
    thinking_seconds: StrictInt | None = Field(default=None, ge=0, le=86400)
    writing_seconds: StrictInt | None = Field(default=None, ge=0, le=86400)

    @model_validator(mode="after")
    def _answer_times_pair(self):
        if (self.thinking_seconds is None) != (self.writing_seconds is None):
            raise ValueError("thinkingSeconds and writingSeconds must be both present or both null")
        return self

    def essay(self) -> EssayAnswer | None:
        if self.input_type != "ESSAY":
            return None
        content = EssayContent.model_validate(self.content).essay
        return EssayAnswer(content.claim, tuple(content.reasons), content.rebuttal)

    def written_text(self, essay: EssayAnswer | None = None) -> str:
        # Same fields/order as learning TextCounts.writtenText. Keep display text separately.
        match self.input_type:
            case "NARRATIVE":
                fields = [NarrativeContent.model_validate(self.content).text]
            case "SOLUTION_STEPS":
                content = SolutionContent.model_validate(self.content)
                fields = [*content.steps, content.final_answer]
            case "ESSAY":
                essay = essay or self.essay()
                assert essay is not None
                fields = [essay.claim, *essay.reasons, essay.rebuttal]
            case _:
                fields = []
        return "\n".join(value for value in fields if value.strip())

    def record(self) -> AnswerRecord:
        essay = self.essay()
        return AnswerRecord(
            id=self.answer_id,
            version=self.version,
            submitted_at=self.submitted_at,
            text=self.text,
            process_status=self.feedback.status,
            written_text=self.written_text(essay),
            input_type=self.input_type,
            judgment=self.feedback.judgment_record(),
            followup=self.feedback.followup.question
            if self.feedback.status == "DONE" and self.feedback.followup
            else None,
            thinking_seconds=self.thinking_seconds,
            writing_seconds=self.writing_seconds,
            essay=essay,
        )


class MissionInput(InputModel):
    id: UUID | None = None
    title: str
    question: str | None = None
    thinking_type: ThinkingType


class HintInput(InputModel):
    opened_at: AwareDatetime


class ReflectionInput(InputModel):
    difficulty: Literal["EASY", "NORMAL", "HARD"]
    text: str | None
    created_at: AwareDatetime


class ThemeInput(InputModel):
    theme_id: UUID
    version_id: UUID
    title: str = Field(min_length=1)
    story_type: str | None = None


class AttemptInput(InputModel):
    attempt_id: UUID
    student_id: UUID
    mission: MissionInput
    status: Literal["IN_PROGRESS", "COMPLETED"]
    answers: list[AnswerInput]
    hint_usages: list[HintInput]
    completed_at: AwareDatetime | None = None
    reflection: ReflectionInput | None = None
    available: StrictBool = True
    context: Literal["THEME_DAY", "THEME_REVIEW", "EXTRA"] | None = None
    scheduled_day: Literal["MON", "TUE", "WED", "THU", "FRI"] | None = None
    theme: ThemeInput | None = None

    explanation_requirements: dict[UUID, str] = Field(default_factory=dict)

    def record(self) -> AttemptRecord:
        return AttemptRecord(
            id=self.attempt_id,
            student_id=self.student_id,
            mission_title=self.mission.title,
            mission_question=self.mission.question,
            explanation_requirements=self.explanation_requirements,
            mission_id=self.mission.id,
            context=self.context,
            theme=ThemeReference(
                self.theme.theme_id, self.theme.version_id, self.theme.title, self.theme.story_type
            )
            if self.theme and self.context in ("THEME_DAY", "THEME_REVIEW")
            else None,
            scheduled_day=self.scheduled_day
            if self.context in ("THEME_DAY", "THEME_REVIEW")
            else None,
            thinking_type=self.mission.thinking_type,
            status=self.status,
            answers=tuple(answer.record() for answer in self.answers),
            hint_opened_at=tuple(h.opened_at for h in self.hint_usages),
            completed_at=self.completed_at,
            reflection=ReflectionRecord(
                self.reflection.difficulty, self.reflection.text, self.reflection.created_at
            )
            if self.reflection is not None
            else None,
        )


class ThinkingMissionInput(InputModel):
    attempt_id: UUID
    title: str


class ThinkingInput(InputModel):
    type: ThinkingType
    state: Literal["OK", "NO_RECORD", "INSUFFICIENT_SAMPLE"]
    missions: list[ThinkingMissionInput]


class ThinkingResponse(ScopeInput):
    items: list[ThinkingInput]


class ChangeAnswerInput(InputModel):
    answer_id: UUID
    text: str


class ChangeInput(InputModel):
    attempt_id: UUID
    followup: str | None
    first: ChangeAnswerInput
    revised: ChangeAnswerInput

    def record(self) -> ChangePair:
        return ChangePair(
            self.attempt_id,
            self.followup,
            self.first.answer_id,
            self.first.text,
            self.revised.answer_id,
            self.revised.text,
        )


class LearningClient:
    def __init__(self, client: httpx.AsyncClient) -> None:
        # Production callers use internal_client(); tests inject MockTransport on that client.
        self._client = client

    @classmethod
    def configured(cls) -> "LearningClient":
        return cls(internal_client(get_settings().learning_url))

    async def theme_summary(self, student_id: UUID, week_start: date) -> dict:
        context = current_user_context()
        if context is None:
            raise RecordContractError("Theme summary requires a scoped context")
        context.require_student(str(student_id))
        response = await self._client.get(
            f"/internal/students/{student_id}/weekly-theme/summary",
            params={"weekStart": week_start.isoformat()},
        )
        response.raise_for_status()
        return response.json()

    async def close(self) -> None:
        await self._client.aclose()

    async def evidence(
        self, student_id: UUID, links: tuple[EvidenceLink, ...]
    ) -> tuple[EvidenceRecord, ...]:
        context = current_user_context()
        if context is None:
            raise RecordContractError("Evidence lookup requires a user context")
        context.require_student(str(student_id))
        expected = {}
        for link in links:
            if link.answer_id in expected and expected[link.answer_id] != link:
                raise RecordContractError("Conflicting evidence identity")
            expected[link.answer_id] = link
        results = []
        keys = list(expected)
        for start in range(0, len(keys), 50):
            batch = keys[start : start + 50]
            try:
                response = await self._client.get(
                    "/internal/records/evidence",
                    params={"answerIds": ",".join(str(key) for key in batch)},
                )
                response.raise_for_status()
                parsed = EvidenceResponse.model_validate(response.json())
            except (httpx.HTTPError, ValidationError, ValueError) as exc:
                # 전송 오류, 응답 형식 오류, 깨진 JSON 본문(JSONDecodeError는 ValueError)을 모두
                # 여기서 근거 조회 실패로 바꿔 service가 httpx·json을 모르게 한다
                raise RecordContractError("Evidence lookup failed") from exc
            seen = set()
            for item in parsed.items:
                if item.answer_id not in batch or item.answer_id in seen:
                    raise RecordContractError("Unexpected or duplicate evidence answer")
                seen.add(item.answer_id)
                link = expected[item.answer_id]
                if item.available and (
                    item.attempt_id != link.attempt_id
                    or item.answer_version != link.answer_version
                    or item.quote is None
                ):
                    raise RecordContractError("Evidence identity/version is inconsistent")
                results.append(
                    EvidenceRecord(
                        item.answer_id,
                        link.attempt_id,
                        link.answer_version,
                        item.quote if item.available else None,
                        item.available,
                        item.mission_title if item.available else None,
                        item.submitted_at if item.available else None,
                    )
                )
            if seen != set(batch):
                raise RecordContractError("Evidence response is incomplete")
        return tuple(results)

    @staticmethod
    def _check_scope(response: ScopeInput, student_id: UUID, period: Period) -> None:
        if response.student_id != student_id or (response.period.from_, response.period.to) != (
            period.start,
            period.end,
        ):
            raise RecordContractError("Learning response student/period differs from request")
        if response.state in ("PROCESSING", "FAILED"):
            raise RecordContractError("Learning records are not ready")

    async def _get(self, student_id: UUID, suffix: str, params: dict) -> dict:
        response = await self._client.get(
            f"/internal/records/students/{student_id}/{suffix}", params=params
        )
        response.raise_for_status()
        return response.json()

    async def _pages(self, student_id: UUID, period: Period, suffix: str, **params) -> list[dict]:
        items, page, expected_total, expected_size = [], 0, None, None
        attempt_ids = set()
        while True:
            raw = await self._get(
                student_id,
                suffix,
                {
                    **period.payload(),
                    "page": page,
                    "size": 100,
                    **params,
                },
            )
            response = PageInput.model_validate(raw)
            self._check_scope(response, student_id, period)
            if response.page != page:
                raise RecordContractError("Learning returned the wrong page")
            if expected_total is None:
                expected_total = response.total_elements
                expected_size = response.size
            if response.total_elements != expected_total:
                raise RecordContractError("Learning record count changed during pagination")
            if response.size != expected_size:
                raise RecordContractError("Learning page size changed during pagination")
            if (
                len(response.items) > response.size
                or len(items) + len(response.items) > expected_total
            ):
                raise RecordContractError("Learning page size/total is inconsistent")
            for item in response.items:
                try:
                    attempt_id = UUID(item["attemptId"])
                except (KeyError, ValueError, TypeError) as exc:
                    raise RecordContractError("Learning item has no valid attempt ID") from exc
                if attempt_id in attempt_ids:
                    raise RecordContractError("Duplicate attempt across learning pages")
                attempt_ids.add(attempt_id)
            items.extend(response.items)
            if len(items) == expected_total:
                return items
            if len(response.items) != response.size:
                raise RecordContractError("Learning records have a missing page")
            page += 1

    async def explanation_attempts(
        self, student_id: UUID, period: Period
    ) -> tuple[AttemptRecord, ...]:
        context = current_user_context()
        if context is None or context.role != "SYSTEM":
            raise RecordContractError("Model scores require a SYSTEM context")
        context.require_student(str(student_id))
        rows = await self._pages(student_id, period, "attempts", includeModelScores="true")
        attempts = []
        for row in rows:
            if row.get("available") is False:
                continue
            attempt = AttemptInput.model_validate(row).record()
            if attempt.student_id != student_id:
                raise RecordContractError("Learning returned another student's attempt")
            attempts.append(attempt)
        return tuple(attempts)

    async def daily_records(self, student_id: UUID, period: Period) -> LearningRecords:
        context = current_user_context()
        if context is None:
            raise RecordContractError("Daily records require a scoped context")
        context.require_student(str(student_id))
        rows = await self._pages(student_id, period, "daily-attempts")
        attempts = tuple(
            AttemptInput.model_validate(row).record()
            for row in rows
            if row.get("available") is not False
        )
        return LearningRecords(student_id, period, attempts, (), ())

    async def records(self, student_id: UUID, period: Period) -> LearningRecords:
        context = current_user_context()
        if context is None:
            raise RecordContractError("Learning calls require a scoped user context")
        context.require_student(str(student_id))
        # No automatic retry. A failed page is a failed generation, never an empty result.
        raw_attempts = await self._pages(student_id, period, "attempts")
        raw_thinking = await self._get(student_id, "thinking-types", period.payload())
        thinking = ThinkingResponse.model_validate(raw_thinking)
        self._check_scope(thinking, student_id, period)
        if len({group.type for group in thinking.items}) != len(thinking.items):
            raise RecordContractError("Duplicate thinking type")
        if any(group.state == "NO_RECORD" and group.missions for group in thinking.items):
            raise RecordContractError("Thinking NO_RECORD group contains records")
        raw_changes = await self._pages(student_id, period, "changes")
        attempts = []
        for raw in raw_attempts:
            if raw.get("available") is False:
                # Tombstones intentionally carry no answer, draft or memo content.
                continue
            item = AttemptInput.model_validate(raw)
            if item.student_id != student_id:
                raise RecordContractError("Learning returned another student's attempt")
            attempts.append(item.record())
        return LearningRecords(
            student_id,
            period,
            tuple(attempts),
            tuple(
                ThinkingMission(group.type, mission.attempt_id, mission.title)
                for group in thinking.items
                for mission in group.missions
            ),
            tuple(ChangeInput.model_validate(raw).record() for raw in raw_changes),
        )


class EvidenceInput(InputModel):
    answer_id: UUID
    attempt_id: UUID | None = None
    answer_version: StrictInt | None = None
    quote: str | None = None
    available: StrictBool
    mission_title: str | None = None
    submitted_at: AwareDatetime | None = None


class EvidenceResponse(InputModel):
    items: list[EvidenceInput]
