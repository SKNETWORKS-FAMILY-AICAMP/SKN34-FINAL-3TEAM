"""돌아보기 글은 선택 입력: 난이도만 고른 돌아보기를 원문 미제공처럼 다루지 않음 (analysis@7)."""

from app.analysis_agent.calculators import compute
from app.analysis_agent.models import AnalysisRequest, AttemptReflection, Records
from app.analysis_agent.prompts import ANSWER_SYSTEM, build_answer_user
from app.analysis_agent.templates import fallback_answer
from app.analysis_agent.verification import verify
from tests.analysis_agent.records_fixture import PERIOD, SCOPE, STUDENT, records

REQUEST = AnalysisRequest.model_validate(
    {
        "conversationId": "c-1",
        "question": "돌아보기에 뭐라고 썼어?",
        "scope": {"studentId": STUDENT, **PERIOD},
    }
)


def with_reflections(texts: dict[str, str | None]) -> Records:
    """attemptId → 돌아보기 글(None이면 난이도만 고름). 목록에 없는 시도는 돌아보기 없음."""
    base = records()
    attempts = [
        a.model_copy(
            update={
                "reflection": AttemptReflection(
                    difficulty="NORMAL",
                    text=texts[a.attempt_id],
                    created_at="2026-10-22T19:30:00+09:00",
                )
                if a.attempt_id in texts
                else None
            }
        )
        for a in base.attempts or []
    ]
    return base.model_copy(update={"attempts": attempts})


def by_label(computation):
    return {metric.label: metric.count for metric in computation.metrics}


def test_difficulty_only_reflections_are_reported_as_not_written() -> None:
    computation = compute("REFLECTIONS", with_reflections({"t-1": None, "t-3": "  "}), SCOPE)
    metrics = by_label(computation)
    assert metrics["돌아보기를 쓴 활동"] == 2
    assert metrics["글을 쓴 돌아보기"] == 0
    assert computation.sources == []
    assert computation.insufficient is None  # 돌아보기는 남겼으므로 기록 부족 안내가 아님
    assert computation.reflections_without_text == ["개미 길 찾기", "쉬는 시간 토론"]

    prompt = build_answer_user(REQUEST, "REFLECTIONS", computation)
    assert "[원문]\n(없음: 기간 안의 돌아보기는 모두 난이도만 고르고 글은 쓰지 않았어요)" in prompt
    assert "[글 없이 난이도만 고른 돌아보기]" not in prompt


def test_partly_written_reflections_list_activities_without_text() -> None:
    texts = {"t-1": "근거 찾기가 어려웠어", "t-2": None, "t-3": None}
    computation = compute("REFLECTIONS", with_reflections(texts), SCOPE)
    metrics = by_label(computation)
    assert (metrics["돌아보기를 쓴 활동"], metrics["글을 쓴 돌아보기"]) == (3, 1)
    assert [s.text for s in computation.sources] == ["근거 찾기가 어려웠어"]
    assert computation.reflections_without_text == ["개미 길 찾기", "물 증발"]

    prompt = build_answer_user(REQUEST, "REFLECTIONS", computation)
    assert "S1 [쉬는 시간 토론] 근거 찾기가 어려웠어" in prompt
    assert '[글 없이 난이도만 고른 돌아보기]\n["개미 길 찾기", "물 증발"]' in prompt

    # 「3개 중 1개에 글을 썼다」 같은 답은 숫자 대조를 통과함
    answer = (
        '돌아보기를 남긴 활동 3개 중 1개에 글을 썼어요. "근거 찾기가 어려웠어"라고 적었고, '
        "나머지는 글 없이 난이도만 골랐어요."
    )
    assert verify(answer, computation).passed


def test_all_written_reflections_have_no_without_text_section() -> None:
    computation = compute("REFLECTIONS", records(), SCOPE)
    assert by_label(computation)["글을 쓴 돌아보기"] == 1
    assert computation.reflections_without_text == []
    prompt = build_answer_user(REQUEST, "REFLECTIONS", computation)
    assert "[글 없이 난이도만 고른 돌아보기]" not in prompt
    assert "(없음" not in prompt.split("[원문]")[1].split("[이전 대화]")[0]


def test_other_intents_keep_plain_no_source_marker() -> None:
    computation = compute("COUNT", records(), SCOPE)
    prompt = build_answer_user(REQUEST, "COUNT", computation)
    assert "[원문]\n(없음)\n" in prompt


def test_answer_rule_forbids_saying_source_was_not_provided() -> None:
    assert "원문이 제공되지 않았다" in ANSWER_SYSTEM
    assert "[글 없이 난이도만 고른 돌아보기]" in ANSWER_SYSTEM


def test_fallback_lists_written_count_without_quotes() -> None:
    computation = compute("REFLECTIONS", with_reflections({"t-1": None}), SCOPE)
    text = fallback_answer("AI_UNAVAILABLE", computation, SCOPE)
    assert "- 글을 쓴 돌아보기: 0개" in text
    assert "아이가 쓴 글:" not in text
