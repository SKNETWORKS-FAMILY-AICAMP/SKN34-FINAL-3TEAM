"""#1134 풀이 미션 최종 답은 값 하나(2026-11-30 초4 목 보고: 최종 답이 여러 값으로 생성돼 관리자
게시 검사에 막히고 관리자가 손으로 고침).

원인은 질문이 '~할 수 있는지 확인해요'처럼 판단까지 물어 작가가 판단을 최종 답 칸에 쓴 것(저장 최근
코드 189개 중 글 9·여러 값 4, 숫자·분수 176개는 정상). 한 문장(FINAL_ONE_RULE)을 작가·고쳐 쓰기
전부가 쓰고, 검토는 허용 문장만, 코드 검사 ANSWER_FORM ONE_VALUE → 예시 답 고쳐 쓰기 → 그래도 남으면
문제 초안 고쳐 쓰기.
"""

import pytest

from app.config import get_settings
from app.mission_draft.models import Draft, MissionDraftRequest
from app.mission_draft.prompts import FINAL_ONE_RULE, INPUT_GUIDE
from app.theme_draft import checks, prompts
from app.theme_draft.models import GeneratedExampleFix
from app.theme_draft.nodes import mission as mission_node
from app.theme_draft.nodes.mission import EXAMPLE_ONLY, QUESTION_CODES, only_example
from tests.theme_draft.fixtures import DAY_TYPES, mission_draft, valid_theme
from tests.theme_draft.helpers import request_body

GRADE = 3
DAY = "THU"


def form_reasons(final: str) -> list[str]:
    s = get_settings()
    body = request_body()["missions"][list(DAY_TYPES).index(DAY)]
    request = MissionDraftRequest.model_validate({**body, "gradeMin": 3, "gradeMax": 3})
    assert request.input_type == "SOLUTION_STEPS"  # 목요일이 풀이가 아니면 이 시험은 무의미
    key = {"choiceIds": None, "assignments": None, "finalAnswer": final}
    d = Draft.model_validate(mission_draft(DAY_TYPES[DAY], answerKey=key).model_dump())
    bad = checks.check_mission(
        valid_theme(),
        request,
        d,
        GRADE,
        s.theme_question_max_chars,
        s.followup_example_overlap_chars,
    )
    return [r for r in bad if r.startswith("ANSWER_FORM")]


# 저장 결과에서 실제로 나온 값(r971-week3x~4t, r634·r782)과 경계
CAUGHT = [
    "1700, 실을 수 있음",  # 값 + 판단(최근 코드 4건이 이 꼴)
    "가능",
    "건널 수 있다",
    "더 넓은 통로",
    "12, 18",  # 채점이 12만 읽음
    "3,5",  # 채점이 35로 읽음
    "7 나머지 1",
    "3과 5/6",  # 정답 키의 대분수는 '3 5/6' 꼴 하나로(학생 답은 채점이 둘 다 읽음)
    "셋",
    "1,000",  # 관리자 게시 검사가 쉼표를 막음
    "30m²",
    "3/0",
]
PASSED = ["12", "2.5", "3.5", "-3", "+4", ".5", " 7 ", "3/4", "17/12", "1 1/2", "14 5/12"]


@pytest.mark.parametrize("final", CAUGHT)
def test_not_one_value_is_caught(final: str) -> None:
    assert any(r.startswith(checks.ANSWER_ONE) for r in form_reasons(final)), final


@pytest.mark.parametrize("final", PASSED)
def test_one_value_passes(final: str) -> None:
    """분수·대분수도 값 하나(초4 '분모가 같은 분수의 덧셈'은 답이 분수, 분수↔소수는 5-1에 배움)."""
    assert form_reasons(final) == [], final


def test_fraction_still_reported_as_unreduced_only() -> None:
    """8/2는 #1132 UNREDUCED로만 한 번 나온다."""
    assert form_reasons("8/2") == ["ANSWER_FORM UNREDUCED"]


def test_every_writer_has_the_same_rule_and_review_only_allows() -> None:
    """세 곳 맞대기: 질문·최종 답을 쓰는 곳은 모두 같은 문장, 검토는 허용 문장만(요구를 넣으면 FAIL
    → 다시 쓰기가 늘어남)."""
    writers = {
        "미션 초안(풀이)": INPUT_GUIDE["SOLUTION_STEPS"],
        "줄거리 작가": prompts.PLAN_SYSTEM,
        "요일 묶음 작가": prompts.DAY_SYSTEM,
        "요일 고쳐 쓰기": prompts.DAYS_FIX_SYSTEM,
        "작가": prompts.AUTHOR_SYSTEM,
        "예시 답 고쳐 쓰기": prompts.EXAMPLE_FIX_SYSTEM,
        "목요일 문제 초안 고쳐 쓰기": "\n".join(prompts.fix_rules(valid_theme(), "THU.question")),
        "미션 작가(자유 요일)": "\n".join(prompts.free_field_rules(valid_theme(), "THU", GRADE)),
        "미션 작가(이야기 조각)": prompts.story_text(valid_theme(), "THU", GRADE),
    }
    missing = [name for name, text in writers.items() if FINAL_ONE_RULE not in text]
    assert not missing, missing
    assert prompts.FINAL_ONE_REVIEW in prompts.MISSION_REVIEW_SYSTEM
    for review in (
        prompts.MISSION_REVIEW_SYSTEM,
        prompts.DAY_CHECK_SYSTEM,
        prompts.FRAME_REVIEW_SYSTEM,
        prompts.REVIEW_SYSTEM,
    ):
        assert FINAL_ONE_RULE not in review
    # 사유 글이 작가에게 그대로 가므로 같은 문장을 담음
    assert FINAL_ONE_RULE.strip() in form_reasons("가능")[0]


def test_reason_goes_to_example_fix_first_then_question_fix() -> None:
    reason = form_reasons("가능")[0]
    assert reason.startswith(EXAMPLE_ONLY) and only_example([reason], "SOLUTION_STEPS")
    assert reason.startswith(QUESTION_CODES)
    assert not only_example([reason, "MATERIAL_MISSING 지문"], "SOLUTION_STEPS")


def test_example_fix_cannot_fix_then_question_draft_is_rewritten(monkeypatch) -> None:
    """질문이 값 둘을 물어 예시 답 고쳐 쓰기를 상한까지 해도 남으면 미션만 다시 만들지 않고(같은
    문제 초안이라 같은 결과) 그날 문제 초안을 고쳐 쓴다."""
    from tests.theme_draft.test_graph import gen_llm, review_llm, run

    asked: list[list[str]] = []

    async def fake_fix_question(ctx, day, theme, reasons):
        asked.append([day, *reasons])
        return None  # 고친 판이 없다고 하면 기존 길(미션 다시 만들기)로 감

    monkeypatch.setattr(mission_node, "fix_question", fake_fix_question)
    key = {"choiceIds": None, "assignments": None, "finalAnswer": "12, 18"}

    def draft(n: int, d: str | None):
        return (
            mission_draft(DAY_TYPES[d], answerKey=key) if d == DAY else mission_draft(DAY_TYPES[d])
        )

    gen = gen_llm(
        draft=draft,
        example=lambda n, d: GeneratedExampleFix(
            exampleAnswer="두 사람은 12장과 18장", finalAnswer="12, 18"
        ),
    )
    run(gen, review_llm())
    cap = get_settings().theme_max_text_fix
    assert gen.count("GeneratedExampleFix") >= cap
    thu = [a for a in asked if a[0] == DAY]
    assert thu and any(r.startswith(checks.ANSWER_ONE) for r in thu[0][1:])
