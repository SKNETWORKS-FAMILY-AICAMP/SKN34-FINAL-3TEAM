"""분석 대화 노드 단위 테스트 (그래프 없이 노드 하나씩, 가짜 LLM·가짜 learning)."""

import asyncio
import time
from datetime import UTC, date, datetime

import pytest
from langgraph.runtime import Runtime

from app.analysis_agent import templates
from app.analysis_agent.calculators import THOUGHT_LIMIT, compute
from app.analysis_agent.context import AgentContext, kst_today
from app.analysis_agent.models import AnalysisRequest, StreamError, Verification
from app.analysis_agent.nodes import respond, retrieve, understand
from app.analysis_agent.nodes.events import delta, status
from app.analysis_agent.prompts import Classification
from app.clients.learning_client import RecordsUnavailable
from app.llm.base import LlmError
from app.prompt_versions.registry import ActiveVersions
from tests.analysis_agent.records_fixture import PERIOD, SCOPE, STUDENT, FakeRecords, records
from tests.fakes import FakeLlm

REQUEST = AnalysisRequest.model_validate(
    {
        "conversationId": "c-1",
        "question": "질문을 받고 뭐가 달라졌어?",
        "scope": {"studentId": STUDENT, **PERIOD},
    }
)


def run(
    node,
    state,
    llm: FakeLlm | None = None,
    tools: FakeRecords | None = None,
    today: date = date(2026, 10, 27),
):
    """노드 하나를 실행해 (바뀐 상태 조각, 보낸 스트림 조각)을 돌려줌."""
    written: list[dict] = []
    context = AgentContext(
        llm=llm or FakeLlm(),
        tools=tools or FakeRecords(),
        deadline=time.monotonic() + 60,
        prompt=ActiveVersions().prompt("analysis"),
        today=today,
    )  # type: ignore[arg-type]
    update = asyncio.run(node(state, Runtime(context=context, stream_writer=written.append)))
    return update, written


def state(intent: str, empty: bool = False, **extra) -> dict:
    return {
        "request": REQUEST,
        "prompt_version": "analysis@6",
        "intent": intent,
        "computation": compute(intent, records(empty), SCOPE),
        **extra,
    }


def test_events_shape() -> None:
    assert status("조회 중") == {
        "event": "status",
        "data": {"state": "RUNNING", "message": "조회 중"},
    }
    assert delta("조각") == {"event": "delta", "data": {"text": "조각"}}


# --- understand.classify ---------------------------------------------------


def test_classify_without_scope_issue() -> None:
    llm = FakeLlm(Classification(intent="CHANGES", scope_issue="NONE"))
    update, written = run(understand.classify, {"request": REQUEST}, llm)
    assert update == {"intent": "CHANGES", "model": "fake-model"}
    assert written == [status("질문을 확인하는 중")]
    assert STUDENT not in llm.requests[0].user  # 학생 ID를 LLM에 보내지 않음


@pytest.mark.parametrize("issue", ["OTHER_CHILD", "DIFFERENT_PERIOD", "UNCLEAR"])
def test_classify_scope_issue_asks_clarification(issue) -> None:
    llm = FakeLlm(Classification(intent="COUNT", scope_issue=issue))
    update, _ = run(understand.classify, {"request": REQUEST}, llm)
    clarification = update["clarification"]
    assert clarification.reason == issue
    assert clarification.message == understand.CLARIFY_MESSAGES[issue]
    # 범위를 임의로 바꾸지 않고 골라 둔 범위를 그대로 돌려줌
    assert clarification.current.model_dump(by_alias=True, mode="json") == {
        "childId": STUDENT,
        **PERIOD,
    }


def test_difficulty_question_uses_reflections_without_overriding_scope() -> None:
    request = REQUEST.model_copy(update={"question": "어떤 걸 어려워했어?"})
    llm = FakeLlm(Classification(intent="OTHER", scope_issue="NONE"))
    result, _ = run(understand.classify, {"request": request}, llm)
    assert result["intent"] == "REFLECTIONS"
    llm = FakeLlm(Classification(intent="OTHER", scope_issue="OTHER_CHILD"))
    result, _ = run(understand.classify, {"request": request}, llm)
    assert result["clarification"].reason == "OTHER_CHILD"


def test_pinned_conversation_guides_other_days_to_new_conversation() -> None:
    pinned = AnalysisRequest.model_validate(
        {
            "conversationId": "c-1",
            "question": "지난주는 어땠어?",
            "scope": {"studentId": STUDENT, "from": PERIOD["from"], "to": PERIOD["from"]},
            "report": {"reportId": "r-1", "revision": 1, "date": PERIOD["from"]},
        }
    )
    llm = FakeLlm(Classification(intent="COUNT", scope_issue="DIFFERENT_PERIOD"))
    update, _ = run(understand.classify, {"request": pinned}, llm)
    assert update["clarification"].message == understand.PINNED_PERIOD_MESSAGE.format(
        day=PERIOD["from"]
    )


def asked(start: str | None, end: str | None) -> Classification:
    return Classification.model_validate(
        {"intent": "COUNT", "scopeIssue": "DIFFERENT_PERIOD", "askedFrom": start, "askedTo": end}
    )


def test_different_period_offers_only_the_asked_period() -> None:
    # 질문한 기간을 고를 버튼 하나. 골라 둔 기간 그대로는 같은 되묻기가 반복돼 주지 않음 (#1123)
    update, _ = run(
        understand.classify, {"request": REQUEST}, FakeLlm(asked("2026-10-26", "2026-11-01"))
    )
    clarification = update["clarification"].model_dump(by_alias=True, mode="json")
    assert clarification == {
        "reason": "DIFFERENT_PERIOD",
        "message": understand.PERIOD_OPTION_MESSAGE.format(start="2026-10-20", end="2026-10-26"),
        "current": {"childId": STUDENT, **PERIOD},
        "options": [
            {
                "label": "2026-10-26 ~ 2026-11-01 기록 보기",
                "scope": {"childId": STUDENT, "from": "2026-10-26", "to": "2026-11-01"},
            }
        ],
    }


def test_asked_period_equal_to_scope_is_answered() -> None:
    # 선택지를 눌러 그 기간으로 다시 물었는데 LLM이 또 DIFFERENT_PERIOD라고 해도 되묻지 않음
    update, _ = run(understand.classify, {"request": REQUEST}, FakeLlm(asked(*PERIOD.values())))
    assert "clarification" not in update
    assert update["intent"] == "COUNT"


@pytest.mark.parametrize(
    ("start", "end"),
    [
        (None, None),
        ("2026-10-26", None),
        ("2026-11-01", "2026-10-26"),
        ("2026-10-28", "2026-11-03"),
    ],
)
def test_unusable_asked_period_keeps_the_notice_without_options(start, end) -> None:
    # 날짜를 못 정함·한쪽만·순서 뒤바뀜·전부 오늘(10-27) 뒤면 선택지 없이 기존 안내
    update, _ = run(understand.classify, {"request": REQUEST}, FakeLlm(asked(start, end)))
    clarification = update["clarification"]
    assert clarification.options == []
    assert clarification.message == understand.CLARIFY_MESSAGES["DIFFERENT_PERIOD"]


def test_pinned_conversation_offers_the_asked_period_for_a_new_conversation() -> None:
    day = PERIOD["from"]
    llm = FakeLlm(asked("2026-10-13", "2026-10-19"))
    update, _ = run(understand.classify, {"request": pinned_request(day, "지난주는?")}, llm)
    clarification = update["clarification"]
    assert clarification.message == understand.PINNED_OPTION_MESSAGE.format(day=day)
    assert [o.scope.model_dump(by_alias=True, mode="json") for o in clarification.options] == [
        {"childId": STUDENT, "from": "2026-10-13", "to": "2026-10-19"}
    ]


def test_other_issues_never_get_period_options() -> None:
    llm = FakeLlm(
        Classification.model_validate(
            {
                "intent": "COUNT",
                "scopeIssue": "UNCLEAR",
                "askedFrom": "2026-10-01",
                "askedTo": "2026-10-05",
            }
        )
    )
    update, _ = run(understand.classify, {"request": REQUEST}, llm)
    assert update["clarification"].options == []


def test_classify_prompt_asks_for_the_asked_period() -> None:
    llm = FakeLlm(Classification(intent="COUNT", scope_issue="NONE"))
    run(understand.classify, {"request": REQUEST}, llm)
    assert "asked_from·asked_to" in llm.requests[0].system
    assert llm.requests[0].output is Classification


def pinned_request(day: str, question: str) -> AnalysisRequest:
    return AnalysisRequest.model_validate(
        {
            "conversationId": "c-1",
            "question": question,
            "scope": {"studentId": STUDENT, "from": day, "to": day},
            "report": {"reportId": "r-1", "revision": 1, "date": day},
        }
    )


@pytest.mark.parametrize(
    ("day", "question", "pinned_line"),
    [
        (
            "2026-11-10",
            "오늘 우리 아이가 어떤 생각을 했는지 알려 줘",
            "[골라 둔 범위] 2026-11-10(화) ~ 2026-11-10(화)",
        ),
        (
            "2026-11-09",
            "어제 휴대폰 문제에서 아이가 내세운 주장이 뭐였어?",
            "[골라 둔 범위] 2026-11-09(월) ~ 2026-11-09(월)",
        ),
    ],
)
def test_classify_input_has_today_for_relative_dates(day, question, pinned_line) -> None:
    # "오늘·어제"를 실제 날짜로 바꿀 수 있게 요청 날짜(KST)와 요일을 함께 넘김 (#454)
    llm = FakeLlm(Classification(intent="CHILD_THOUGHTS", scope_issue="NONE"))
    request = pinned_request(day, question)
    update, _ = run(understand.classify, {"request": request}, llm, today=date(2026, 11, 10))
    assert "clarification" not in update
    user = llm.requests[0].user
    assert user.startswith("[오늘] 2026-11-10(화)\n")
    assert pinned_line in user
    assert question in user
    system = llm.requests[0].system
    assert "[오늘]" in system and "같으면 NONE" in system and "다르면 DIFFERENT_PERIOD" in system


def test_kst_today_uses_korean_date() -> None:
    # UTC 15시가 KST 자정. 서버 시간대와 관계없이 한국 날짜로 해석
    assert kst_today(datetime(2026, 11, 9, 14, 59, tzinfo=UTC)) == date(2026, 11, 9)
    assert kst_today(datetime(2026, 11, 9, 15, 0, tzinfo=UTC)) == date(2026, 11, 10)


def test_classify_llm_failure_counts_without_classification() -> None:
    llm = FakeLlm(LlmError("LLM_SERVER_ERROR", retryable=True))
    update, _ = run(understand.classify, {"request": REQUEST}, llm)
    assert update == {"intent": "COUNT", "fallback_reason": "AI_UNAVAILABLE"}


# --- retrieve.retrieve·compute ---------------------------------------------


@pytest.mark.parametrize(
    "intent,fields,calls",
    [
        ("COUNT", {"summary"}, {"summary"}),
        ("MATH_CHECK", {"summary"}, {"summary"}),
        ("OTHER", {"summary"}, {"summary"}),
        ("THINKING_TYPES", {"summary", "thinking_types"}, {"summary", "thinking_types"}),
        ("CHILD_THOUGHTS", {"summary", "attempts"}, {"summary", "attempts"}),
        (
            "CHANGES",
            {"summary", "changes", "activities"},
            {"summary", "changes", "thinking_activities"},
        ),
        ("REFLECTIONS", {"summary", "attempts"}, {"summary", "attempts"}),
    ],
)
def test_retrieve_calls_tools_for_intent(intent, fields, calls) -> None:
    tools = FakeRecords()
    update, written = run(retrieve.retrieve, {"request": REQUEST, "intent": intent}, tools=tools)
    assert update["records"].model_fields_set == fields
    assert {name for name, _ in tools.calls} == calls
    assert all(scope == SCOPE for _, scope in tools.calls)
    assert written == [status("기록을 조회하는 중")]


@pytest.mark.parametrize("intent,size", [("CHILD_THOUGHTS", THOUGHT_LIMIT), ("REFLECTIONS", None)])
def test_retrieve_attempts_page_size(intent, size) -> None:
    tools = FakeRecords()
    run(retrieve.retrieve, {"request": REQUEST, "intent": intent}, tools=tools)
    assert tools.attempts_size == size


@pytest.mark.parametrize(
    "code,retryable,message",
    [
        ("FORBIDDEN", False, "이 자녀의 기록을 조회할 권한이 없어요."),
        ("RECORDS_NOT_READY", True, "기록을 집계하는 중이에요. 잠시 뒤 다시 물어봐 주세요."),
        ("RECORDS_UNAVAILABLE", True, retrieve.DEFAULT_ERROR),
    ],
)
def test_retrieve_failure_is_error_not_empty_records(code, retryable, message) -> None:
    tools = FakeRecords(fail=RecordsUnavailable(code, retryable=retryable))
    update, _ = run(retrieve.retrieve, {"request": REQUEST, "intent": "CHANGES"}, tools=tools)
    assert update == {"error": StreamError(code=code, message=message, retryable=retryable)}


def test_retrieve_unexpected_error_is_raised() -> None:
    tools = FakeRecords(fail=RuntimeError("boom"))  # type: ignore[arg-type]
    with pytest.raises(RuntimeError):
        run(retrieve.retrieve, {"request": REQUEST, "intent": "COUNT"}, tools=tools)


def test_compute_marks_insufficient_records() -> None:
    update, written = run(
        retrieve.compute, {"request": REQUEST, "intent": "COUNT", "records": records(empty=True)}
    )
    assert update["computation"].insufficient == "NO_RECORD"
    assert update["computation"].record_count == 0
    assert written == [status("수치를 계산하는 중")]


def test_compute_allows_numbers_in_weekly_report_explanations() -> None:
    """#1012: 설명을 근거로 한 답변의 숫자(설명 글·미션 제목 속)는 대조를 통과해야 함."""
    request = REQUEST.model_copy(
        update={
            "explanations": AnalysisRequest.model_validate(
                {
                    "conversationId": "c-1",
                    "question": "보완할 점이 뭐야?",
                    "scope": {"studentId": STUDENT, **PERIOD},
                    "explanations": [
                        {
                            "missionTitle": "5학년 전기 아끼기",
                            "text": "까닭 4개를 들었고 예시는 37개였어요.",
                        }
                    ],
                }
            ).explanations
        }
    )
    update, _ = run(retrieve.compute, {"request": request, "intent": "COUNT", "records": records()})
    assert {"5", "4", "37"} <= update["computation"].extra_numbers
    plain, _ = run(retrieve.compute, {"request": REQUEST, "intent": "COUNT", "records": records()})
    assert "37" not in plain["computation"].extra_numbers  # 설명이 없으면 허용 목록 그대로


# --- respond.answer·check ----------------------------------------------------


def test_answer_streams_draft_as_deltas() -> None:
    llm = FakeLlm("3개 시도 중 1개에서 답을 다시 썼어요.")
    update, written = run(respond.answer, state("CHANGES"), llm)
    assert update == {"draft": "3개 시도 중 1개에서 답을 다시 썼어요.", "model": "fake-model"}
    assert written[0] == status("답변을 쓰는 중")
    assert "".join(e["data"]["text"] for e in written[1:]) == update["draft"]
    assert {e["event"] for e in written[1:]} == {"delta"}


def test_answer_output_limit_leaves_room_for_reasoning() -> None:
    # 추론 토큰이 상한에 포함되는 모델에서 1024는 원문 인용 답을 자름(2026-12-07)
    llm = FakeLlm("3개 시도 중 1개에서 답을 다시 썼어요.")
    run(respond.answer, state("CHANGES"), llm)
    assert llm.requests[0].max_tokens == respond.ANSWER_MAX_TOKENS == 2048


@pytest.mark.parametrize(
    "step,sent",
    [
        (LlmError("LLM_TIMEOUT", retryable=True), []),
        (["3개 시도", LlmError("LLM_CONNECTION", retryable=True)], ["3개 시도"]),
    ],
)
def test_answer_llm_failure_falls_back(step, sent) -> None:
    update, written = run(respond.answer, state("CHANGES"), FakeLlm(step))
    assert update == {"fallback_reason": "AI_UNAVAILABLE"}
    assert [e["data"]["text"] for e in written if e["event"] == "delta"] == sent


def test_check_confirms_verified_draft() -> None:
    draft = "  3개 시도 중 1개에서 “왜냐하면 쉬는 시간이 길면”이라는 까닭을 더했어요.\n"
    update, written = run(respond.check, state("CHANGES", draft=draft, model="fake-model"))
    result = update["result"]
    assert result.source == "LLM"
    assert result.answer == draft.strip()
    assert result.fallback is None
    assert [e.answer_id for e in result.evidence] == ["a-2"]
    assert result.versions.model == "fake-model"
    assert result.versions.prompt == "analysis@6"
    assert written == [status("숫자와 인용을 기록과 맞춰 보는 중")]


def test_check_failure_keeps_verification_without_result() -> None:
    update, _ = run(respond.check, state("CHANGES", draft="7개 시도에서 답을 바꿨어요."))
    assert set(update) == {"verification", "fallback_reason"}
    assert update["fallback_reason"] == "VERIFICATION_FAILED"
    assert update["verification"].numbers_matched is False


# --- respond.fallback·insufficient·unsupported ------------------------------


@pytest.mark.parametrize(
    "reason,draft_verification",
    [
        (
            "VERIFICATION_FAILED",
            Verification(numbers_matched=False, quotes_matched=True, content_allowed=True),
        ),
        ("AI_UNAVAILABLE", None),
    ],
)
def test_fallback_is_verified_template(reason, draft_verification) -> None:
    extra = {"fallback_reason": reason}
    if draft_verification:
        extra["verification"] = draft_verification
    update, _ = run(respond.fallback, state("CHANGES", **extra))
    result = update["result"]
    assert result.source == "TEMPLATE"
    assert result.fallback.reason == reason
    assert result.fallback.draft_verification == draft_verification
    assert result.notice is None
    assert all(result.verification.model_dump().values())
    assert result.versions.model is None  # LLM 답변을 쓰지 않음
    assert result.answer == templates.fallback_answer(
        reason, compute("CHANGES", records(), SCOPE), SCOPE
    )


def test_insufficient_is_notice_not_fallback() -> None:
    update, _ = run(respond.insufficient, state("COUNT", empty=True))
    result = update["result"]
    assert result.source == "TEMPLATE"
    assert result.notice.reason == "NO_RECORD"
    assert result.fallback is None
    assert result.record_count == 0
    assert "분석할 기록이 없어요" in result.answer


@pytest.mark.parametrize("intent,notice", [("MATH_CHECK", "MATH_CHECK"), ("OTHER", "UNSUPPORTED")])
def test_unsupported_notice(intent, notice) -> None:
    update, _ = run(respond.unsupported, state(intent))
    result = update["result"]
    assert result.notice.reason == notice
    assert result.fallback is None
    assert result.record_count == 3


@pytest.mark.parametrize(
    "node,template,current",
    [
        (respond.fallback, "fallback_answer", state("CHANGES", fallback_reason="AI_UNAVAILABLE")),
        (respond.insufficient, "insufficient_answer", state("COUNT", empty=True)),
        (respond.unsupported, "unsupported_answer", state("MATH_CHECK")),
    ],
)
def test_unverified_template_is_error(monkeypatch, node, template, current) -> None:
    monkeypatch.setattr(templates, template, lambda *args: "99999개 활동이에요.")
    update, _ = run(node, current)
    assert update == {
        "error": StreamError(
            code="FINAL_RESPONSE_VERIFICATION_FAILED",
            message="최종 안내를 기록과 대조하지 못했어요.",
            retryable=True,
        )
    }
