"""테마 그래프(글 단계) 시험.

실제 LLM은 부르지 않고 출력 형식·요일로 응답을 정하는 가짜 LLM을 쓴다.
"""

import asyncio
import json
import logging
import re
import time
from collections.abc import Callable
from typing import Any

import pytest
from pydantic import BaseModel, ValidationError

from app.config import get_settings
from app.errors import ApiError
from app.llm.base import LlmClient, LlmError, LlmRequest, LlmUsage, ProviderResponse, T
from app.mission_draft.prompts import GeneratedDraft
from app.prompt_versions.registry import ActiveVersions
from app.theme_draft import checks
from app.theme_draft.checks import DAY_KO, DAY_TYPE, DAYS
from app.theme_draft.models import (
    GeneratedCuts,
    GeneratedDayBundle,
    GeneratedDayCheck,
    GeneratedDayReview,
    GeneratedDaysFix,
    GeneratedDialogue,
    GeneratedDialogueFit,
    GeneratedExampleFix,
    GeneratedFixes,
    GeneratedFrame,
    GeneratedFrameReview,
    GeneratedHookFixes,
    GeneratedLine,
    GeneratedMissionReview,
    GeneratedStoryReview,
    GeneratedWeek,
    ThemeDraftRequest,
    ThemeDraftResponse,
)
from app.theme_draft.nodes import DEADLINE_REASON
from app.theme_draft.service import ThemeDraftGraphRunner
from tests.theme_draft.fixtures import (
    DISCOVERY,
    HELPER,
    HOOK,
    MATERIAL,
    QUESTION,
    day_check,
    day_with,
    dialogue,
    dialogue_fit,
    frame_review,
    generated_theme,
    mission_draft,
    mission_review,
    story_review,
    story_week,
)
from tests.theme_draft.helpers import request_body

KO_DAY = {v: k for k, v in DAY_KO.items()}
TODAY = re.compile(r"오늘\((.)요일\)")
Reply = BaseModel | LlmError
# (그 형식 n번째 호출(1부터), 요일) → 응답
Handler = Callable[[int, str | None], Reply]


class ScriptedLlm(LlmClient):
    """출력 형식별 처리기로 응답한다. 호출은 (형식 이름, 요일, user)로 남긴다."""

    def __init__(self, model: str, handlers: dict[type, Handler]) -> None:
        self.usages: list[LlmUsage] = []
        super().__init__(model, 0, self.usages.append, backoff_seconds=0, timeout=15)
        self.handlers = handlers
        self.calls: list[tuple[str, str | None, str]] = []

    async def _request(self, request: LlmRequest[T]) -> ProviderResponse[T]:
        m = TODAY.search(request.user)
        day = KO_DAY[m.group(1)] if m else None
        name = request.output.__name__
        n = 1 + sum(1 for c in self.calls if c[0] == name and c[1] == day)
        self.calls.append((name, day, request.user))
        reply = self.handlers[request.output](n, day)
        if isinstance(reply, LlmError):
            raise reply
        return ProviderResponse(
            request.output.model_validate(reply.model_dump()), self.model, 10, 5
        )

    def count(self, name: str, day: str | None = None) -> int:
        return sum(1 for c in self.calls if c[0] == name and (day is None or c[1] == day))

    def users(self, name: str, day: str | None = None) -> list[str]:
        return [c[2] for c in self.calls if c[0] == name and (day is None or c[1] == day)]


def split_theme_handlers(
    whole: Handler,
    rewrite: dict[str, Any] | None = None,
    choose: dict[str, str] | None = None,
) -> dict[type, Handler]:
    """#971 역할 나누기: 줄거리 전체를 돌려주던 시험 처리기(whole)를 ① 뼈대 ② 요일 묶음 ③ 콘티
    세 호출의 처리기로 나눈다(뼈대 n번째 호출 = 예전 줄거리 n번째, 묶음·콘티는 그 판에서 자름)."""
    latest: dict[str, Any] = {}

    def frame(n: int, d: str | None) -> Reply:
        reply = whole(n, None)
        if isinstance(reply, LlmError):
            return reply
        body = reply.model_dump()
        latest["theme"] = body
        src = body["days"]
        days = [
            {
                **{
                    k: x[k]
                    for k in ("day", "thinkingType", "place", "clueType", "condition", "evidence")
                },
                "helper": x.get("helper") or "",
                "evidenceIdea": f"{x['day']} 증거",
                "sourceKnows": f"{x['day']} 사람은 대상을 그 자리에서 보지 못함",
                # #971 설계 v2: 사건 단서 날은 다음 날 장소로 이끄는 까닭(FRAME_LEADS)
                "leadsTo": (
                    f"단서를 따라 {src[i + 1]['place']}로"
                    if x["condition"].get("kind") == "STORY" and i + 1 < len(src)
                    else ""
                ),
            }
            for i, x in enumerate(src)
        ]
        top = {k: v for k, v in body.items() if k not in ("days", "introCuts", "outroCuts")}
        return GeneratedFrame.model_validate({**top, "days": days})

    def bundle(n: int, d: str | None) -> Reply:
        # rewrite: {요일: 칸 dict 또는 LlmError} — 요일 묶음 다시 쓰기(#971 작가 한 명부터 첫 판은
        # GeneratedWeek가 써서, 요일 묶음 호출은 모두 검토 뒤 다시 쓰기)
        if rewrite and d in rewrite:
            if isinstance(rewrite[d], LlmError):
                return rewrite[d]
            x = {**next(y for y in latest["theme"]["days"] if y["day"] == d), **rewrite[d]}
            keys = ("sceneNote", "discovery", "missionMaterial", "question", "dialogue", "clue")
            return GeneratedDayBundle.model_validate({k: x.get(k) for k in (*keys, "clueLink")})
        x = next(y for y in latest["theme"]["days"] if y["day"] == d)
        keys = (
            "sceneNote",
            "discovery",
            "missionMaterial",
            "question",
            "dialogue",
            "clue",
            "clueLink",
        )
        return GeneratedDayBundle.model_validate({k: x.get(k) for k in keys})

    def cuts(n: int, d: str | None) -> Reply:
        t = latest["theme"]
        return GeneratedCuts.model_validate(
            {"introCuts": t["introCuts"], "outroCuts": t["outroCuts"]}
        )

    def week(n: int, d: str | None) -> Reply:
        """#971 작가 한 명: 뼈대 + 다섯 요일 글을 한 번에(예전 뼈대·요일 묶음 처리기를 합침)."""
        made = frame(n, d)
        if isinstance(made, LlmError):
            return made
        body = made.model_dump()
        days = []
        keys = ("sceneNote", "discovery", "missionMaterial", "question", "dialogue", "clue")
        for x in body["days"]:
            src = next(y for y in latest["theme"]["days"] if y["day"] == x["day"])
            code = (choose or {}).get(x["day"], "")  # #971 성취기준 후보에서 고른 코드
            days.append({**x, **{k: src.get(k) for k in (*keys, "clueLink")}, "standardCode": code})
        return GeneratedWeek.model_validate({**body, "days": days})

    def days_fix(n: int, d: str | None) -> Reply:
        """#971 작가 한 명: 걸린 요일 고쳐 쓰기 — rewrite의 칸을 덮어 다섯 요일을 돌려줌(코드는
        걸린 요일만 받음). rewrite가 LlmError면 그것을 돌려줌."""
        out = []
        for x in latest["theme"]["days"]:
            change = (rewrite or {}).get(x["day"]) or {}
            if isinstance(change, LlmError):
                return change
            y = {**x, **change}
            keys = ("sceneNote", "discovery", "missionMaterial", "question", "dialogue", "clue")
            out.append({"day": x["day"], **{k: y.get(k) for k in (*keys, "clueLink")}})
        return GeneratedDaysFix.model_validate({"days": out})

    return {
        GeneratedFrame: frame,
        GeneratedDayBundle: bundle,
        GeneratedCuts: cuts,
        GeneratedWeek: week,
        GeneratedDaysFix: days_fix,
    }


def gen_llm(
    theme: Handler | None = None,
    draft: Handler | None = None,
    dlg: Handler | None = None,
    fix: Handler | None = None,
    example: Handler | None = None,
    hook: Handler | None = None,
    rewrite: dict[str, Any] | None = None,
    choose: dict[str, str] | None = None,
) -> ScriptedLlm:
    """fix가 없으면 칸 고쳐 쓰기 호출은 처리기가 없어 시험이 실패한다(예상 밖 호출을 드러냄).
    수사 연결 문장 고쳐 쓰기(fix_hook, #535)는 요일 미션이 통과할 때마다 불려 기본은 고칠 칸
    없음."""
    whole = theme or (lambda n, d: generated_theme())
    handlers: dict[type, Handler] = {
        **split_theme_handlers(whole, rewrite, choose),
        GeneratedDraft: draft or (lambda n, d: mission_draft(DAY_TYPE[d])),
        GeneratedDialogue: dlg or (lambda n, d: dialogue(d)),
        GeneratedHookFixes: hook or (lambda n, d: GeneratedHookFixes(fixes=[])),
    }
    if fix:
        handlers[GeneratedFixes] = fix
    if example:
        handlers[GeneratedExampleFix] = example
    return ScriptedLlm("gen-model", handlers)


def review_llm(
    story: Handler | None = None,
    mission: Handler | None = None,
    day: Handler | None = None,
    frame: Handler | None = None,
    check: Handler | None = None,
    fit: Handler | None = None,
) -> ScriptedLlm:
    """day: #971 요일 고르기의 요일 검토(기본 통과). fit: 대화 맞춤 확인(기본 통과)."""
    return ScriptedLlm(
        "review-model",
        {
            GeneratedStoryReview: story or (lambda n, d: story_review()),
            GeneratedMissionReview: mission or (lambda n, d: mission_review()),
            GeneratedDayReview: day
            or (lambda n, d: GeneratedDayReview.model_validate(story_review().model_dump())),
            # #971 설계 v2: 한 주 설계 검토·요일 검토(기본 통과)
            GeneratedFrameReview: frame or (lambda n, d: frame_review()),
            GeneratedDayCheck: check or (lambda n, d: day_check()),
            GeneratedDialogueFit: fit or (lambda n, d: dialogue_fit()),  # 대화 맞춤 확인(통과)
        },
    )


HOOK_LABEL = "오늘 할 일(마지막 줄 재료, 지문·증거를 같이 보자는 말): "
FREE_FOUND = "오늘 증거: "  # #971 새 흐름 대화 고쳐 쓰기 입력의 증거 줄
FOUND_LABEL = "오늘 찾은 증거(② 재료, 이 증거 그대로): "


# 기본 요청(request_body)의 미션 방식 배정(prompts.mission_ways_for, 같은 씨앗이면 같음)
WAYS = {
    "MON": checks.FOLLOW,
    "TUE": checks.INVESTIGATE,
    "WED": checks.FOLLOW,
    "THU": checks.FOLLOW,
    "FRI": checks.FOLLOW,
}


def given(gen: "ScriptedLlm", day: str, label: str) -> str:
    """그 요일 마지막 대화 요청에 재료로 준 줄(#782 테마 짜임: 대화 모델이 풀어 씀)."""
    user = gen.users("GeneratedDialogue", day)[-1]
    return next(x for x in user.splitlines() if x.startswith(label))[len(label) :]


def run(
    gen: ScriptedLlm, review: ScriptedLlm, body: dict | None = None, deadline_in: float = 900
) -> ThemeDraftResponse:
    request = ThemeDraftRequest.model_validate(body or request_body())
    runner = ThemeDraftGraphRunner(gen, review, get_settings(), ActiveVersions())
    response = asyncio.run(runner.run(request, time.monotonic() + deadline_in))
    # 글 단계 시험은 그림 설정이 없어 그림·영상·움직임을 건너뜀. 그 경고는 test_media_graph에서 봄
    skipped = [w for w in response.warnings if (w.stage, w.reason) != ("IMAGE", "그림 설정 없음")]
    return response.model_copy(update={"warnings": skipped})


# ANSWER_LEAK(등장인물 이름에 정답): 칸 하나 고쳐 쓰기로 못 고쳐 줄거리를 다시 만듦
BROKEN_THEME = {
    **story_week(),
    "characters": [{"name": "텃밭지기", "look": "노란 우비를 입은 아이"}],
}
LONG_HOOK = day_with(story_week(), "WED", missionHook="가" * 45)  # LENGTH WED.missionHook
# #971 새 흐름(자유 요일)에는 할 일 칸이 없어 증거 발견 줄로 봄
LONG_DISCOVERY = day_with(story_week(), "WED", discovery="가" * 45)  # LENGTH WED.discovery


def fixes(*pairs: tuple[str, str]) -> GeneratedFixes:
    return GeneratedFixes.model_validate({"fixes": [{"path": p, "text": t} for p, t in pairs]})


def hook_fixes(*pairs: tuple[str, str]) -> GeneratedHookFixes:
    return GeneratedHookFixes.model_validate({"fixes": [{"path": p, "text": t} for p, t in pairs]})


def test_happy_path_assembles_contract_response() -> None:
    gen, review = gen_llm(), review_llm()
    response = run(gen, review)
    assert response.failure is None and response.warnings == []
    assert response.theme is not None and response.theme.answer == "텃밭"
    # LLM 출력에 없는 rulesOut을 코드가 표로 채워 응답에 넣음
    # 화·목은 사건 단서(#782 테마 짜임): 빼는 후보도 특징도 없음
    assert [d.rules_out for d in response.theme.days] == [
        ["창고", "정자"],
        [],
        [],
        [],
        ["놀이터", "창고"],
    ]
    # 수요일은 #971 설계 v2로 HINT 대신 사건 단서(story_week)
    assert [d.clue_feature for d in response.theme.days] == ["물기", None, None, None, "땅"]
    assert [m.day for m in response.missions] == list(DAYS)
    assert [m.thinking_type for m in response.missions] == [DAY_TYPE[d] for d in DAYS]
    assert [d.day for d in response.dialogues] == list(DAYS)
    # 금요일 안내는 LLM이 만든 그대로(단서는 미션 뒤 learning이 보여 주므로 코드가 넣지 않음)
    fri = response.missions[-1].draft
    assert fri.guide is None
    # #971 새 흐름(자유 요일): 대화는 줄거리가 짜고(이 시험 줄거리는 비워 둠) 대화 단계가 고쳐 씀 —
    # 첫 줄 코드 문장 없이 모델 줄 그대로, 그날 증거는 문제 전에 보임, 단서는 넣지 않음
    for dlg_out in response.dialogues:
        assert [x.text for x in dlg_out.lines] == [x.text for x in dialogue(dlg_out.day).lines]
        assert given(gen, dlg_out.day, FREE_FOUND) == DISCOVERY[dlg_out.day]
        clues = [d.clue for d in response.theme.days]
        assert not any(c in line.text for c in clues for line in dlg_out.lines)
    # 증거 발견 줄·수사 연결 문장은 내부 칸이라 응답 theme에 없음
    assert "discovery" not in response.theme.days[0].model_dump(by_alias=True)
    assert response.versions.model == "gen-model" and response.versions.prompt == "theme-draft@3"
    assert response.images == response.videos == response.motions == {}
    # 생성 모델: 줄거리 1·미션 5·대화 5, 검토 모델: 미션 검토 5·글 검토 1
    assert (
        gen.count("GeneratedWeek"),
        gen.count("GeneratedDraft"),
        gen.count("GeneratedDialogue"),
    ) == (1, 5, 5)
    # #971 설계 v2: 마지막 글 검토 대신 설계 검토 1번·요일 검토 5번
    assert (review.count("GeneratedMissionReview"), review.count("GeneratedStoryReview")) == (5, 0)
    assert (review.count("GeneratedFrameReview"), review.count("GeneratedDayCheck")) == (1, 5)
    assert {u.call_type for u in gen.usages + review.usages} == {
        "THEME_DRAFT"
    }  # 미션 생성도 THEME_DRAFT
    assert {u.model for u in review.usages} == {"review-model"}


def test_mission_prompt_gets_question_not_clues() -> None:
    """#971 새 흐름: 미션 user 글에 줄거리가 짠 그날 문제 초안을 그대로 쓰라고 주고
    (QUESTION_DRAFT), 그날 단서는 '학생이 알아낼 사실'로 준다(r971-s6 예시 답 '비늘'·단서 '깃털'
    반대). 다른 요일 단서·문제는 주지 않고, 금요일도 큰 질문·후보 목록을 주지 않는다."""
    gen = gen_llm()
    run(gen, review_llm())
    theme = story_week()
    clues = {d["day"]: d["clue"] for d in theme["days"]}
    for day in DAYS:
        user = gen.users("GeneratedDraft", day)[0]
        # 수학 날(목)은 단서가 문제 답과 이어지지 않아 주지 않음(#971 2026-11-26, r971-thu10)
        if day == "THU":
            assert clues[day] not in user and "수학 날이라" in user
        # 수요일도 단서를 미션에서 끌어내지 않아 주지 않음(11-27, r971-week3x wk2g6)
        elif day == "WED":
            assert clues[day] not in user and "새로 만들기 날이라" in user
        else:
            assert "오늘 단서(학생이 문제를 마친 뒤 봄)" in user, day
        assert not [c for d, c in clues.items() if d != day and c in user], day
        assert QUESTION[day] in user and "QUESTION_DRAFT" in user
        assert not [d for d in DAYS if d != day and MATERIAL[d] in user], day
    fri = gen.users("GeneratedDraft", "FRI")[0]
    assert theme["bigQuestion"] not in fri
    avoid = [line for line in fri.splitlines() if "후보 이름(" in line]
    assert len(avoid) == 1 and all(c in avoid[0] for c in theme["candidates"])
    assert "요일:" not in fri


def test_dialogue_prompt_gets_discovery_not_clues() -> None:
    gen = gen_llm()
    run(gen, review_llm())
    clues = [d["clue"] for d in story_week()["days"]]
    for day in DAYS:
        user = gen.users("GeneratedDialogue", day)[0]
        assert not [c for c in clues if c in user], day
        assert DISCOVERY[day] in user, day  # #971 새 흐름: 모든 날 증거를 문제 전에 보임


def test_story_review_sees_discovery_and_question(final_review: None) -> None:
    review = review_llm()
    run(gen_llm(), review)
    user = review.users("GeneratedStoryReview")[0]
    # #971 새 흐름: 모든 날 증거 발견 줄과 줄거리 문제 초안을 봄
    assert all(DISCOVERY[d] in user and QUESTION[d] in user for d in DAYS)


def test_theme_check_failure_regenerates_with_reason() -> None:
    gen = gen_llm(theme=lambda n, d: generated_theme(BROKEN_THEME if n == 1 else None))
    response = run(gen, review_llm())
    assert response.failure is None and gen.count("GeneratedWeek") == 2
    assert "ANSWER_LEAK" in gen.users("GeneratedWeek")[1]


def test_empty_week_is_invalid_output_not_regenerated_plan() -> None:
    """요일을 다 내지 않은 한 주(#782 작은 생성의 빈 줄거리, r971-free10 way3 요일 0개)는 형식
    검사(days 5개)에서 걸려 LLM 클라이언트가 형식 밖 응답으로 한 번 더 부른다 — 예전에는 형식을
    통과해 줄거리 검사(DAYS)로 한 주를 두 번 다시 짜다 시간만 쓰고 실패했음."""
    week = {**story_week(), "days": []}
    with pytest.raises(ValidationError):
        GeneratedWeek.model_validate(week)


def test_fixable_failure_rewrites_only_those_fields() -> None:
    """칸 하나만 고치면 되는 사유뿐이면 줄거리 전체 대신 그 칸만 고쳐 쓰고 다시 검사(받지 않은
    경로는 무시)."""
    gen = gen_llm(
        theme=lambda n, d: generated_theme(LONG_DISCOVERY),
        fix=lambda n, d: fixes(("WED.discovery", DISCOVERY["WED"]), ("title", "바뀐 제목")),
    )
    response = run(gen, review_llm())
    assert response.failure is None
    assert gen.count("GeneratedWeek") == 1 and gen.count("GeneratedFixes") == 1
    user = gen.users("GeneratedFixes")[0]
    assert (
        "path: WED.discovery" in user and "지금 글(45자)" in user and "상한: 공백 포함 40자" in user
    )
    assert "후보 이름" in user  # 칸 종류별 지킬 점
    assert response.theme is not None and response.theme.title == story_week()["title"]
    assert given(gen, "WED", FREE_FOUND) == DISCOVERY["WED"]


def test_logic_error_repaired_by_code_without_regenerating_plan() -> None:
    """정답 논리가 틀리면 코드가 그 요일 조건만 고치고 그날 단서만 고쳐 써서 줄거리를 다시 만들지
    않음(#535 6차, repair_logic). 종료 이야기 정리는 코드가 표로 다시 붙임(#535 7차)."""
    broken = day_with(
        # #971 설계 v2: HINT는 뼈대 검사(FRAME_HINT)에 걸려 뼈대부터 다시라, 정답을 빼는 RULE로
        story_week(),
        "FRI",
        condition={"kind": "RULE", "feature": "땅", "allowed": ["모래"]},
    )
    gen = gen_llm(
        theme=lambda n, d: generated_theme(broken),
        fix=lambda n, d: fixes(("FRI.clue", story_week()["days"][4]["clue"])),
    )
    response = run(gen, review_llm())
    assert response.failure is None
    assert gen.count("GeneratedWeek") == 1 and gen.count("GeneratedFixes") == 1
    user = gen.users("GeneratedFixes")[0]
    assert "path: FRI.clue" in user and "LOGIC_FIX FRI" in user
    assert "path: outro" not in user
    assert response.theme is not None and response.theme.days[4].rules_out
    # 종료 이야기 = 코드 정리(요일별 빠진 후보 → 남은 정답) + LLM 마무리 장면
    assert "단서로" in response.theme.outro and "만 남았어" in response.theme.outro
    assert response.theme.outro.endswith(story_week()["outro"])


def test_fix_cap_then_regenerates_plan() -> None:
    """칸 고쳐 쓰기가 상한까지 실패하면 그 사유를 넣어 줄거리를 다시 만듦(횟수는 따로 셈)."""
    gen = gen_llm(
        theme=lambda n, d: generated_theme(LONG_DISCOVERY if n == 1 else None),
        fix=lambda n, d: fixes(("WED.discovery", "나" * 44)),
    )
    response = run(gen, review_llm())
    assert response.failure is None
    # #971 요일 고르기: 첫 번째는 칸 고쳐 쓰기, 두 번째는 그 요일 후보 고르기(대역 후보도 45자)
    assert gen.count("GeneratedFixes") == get_settings().theme_max_text_fix - 1
    assert gen.count("GeneratedDayBundle", "WED") > 1
    assert gen.count("GeneratedWeek") == 2
    assert "LENGTH WED.discovery" in gen.users("GeneratedWeek")[1]


def test_mixed_failure_regenerates_plan_without_fix() -> None:
    """칸 하나로 못 고치는 사유가 섞이면 칸 고쳐 쓰기 없이 줄거리를 다시 만듦."""
    mixed = day_with(BROKEN_THEME, "WED", missionHook="가" * 45)
    gen = gen_llm(theme=lambda n, d: generated_theme(mixed if n == 1 else None))
    response = run(gen, review_llm())
    assert response.failure is None and gen.count("GeneratedWeek") == 2


def test_theme_check_keeps_failing_until_cap() -> None:
    gen = gen_llm(theme=lambda n, d: generated_theme(BROKEN_THEME))
    response = run(gen, review_llm())
    assert gen.count("GeneratedWeek") == get_settings().theme_max_regen + 1
    assert response.theme is None and response.missions == [] and response.dialogues == []
    assert response.failure is not None and response.failure.stage == "THEME"
    assert any(r.startswith("ANSWER_LEAK") for r in response.failure.reasons)
    assert gen.count("GeneratedDraft") == 0


def test_deadline_stops_regeneration() -> None:
    gen = gen_llm(theme=lambda n, d: generated_theme(BROKEN_THEME))
    response = run(gen, review_llm(), deadline_in=100)  # 남은 시간 < theme_min_regen_seconds(180)
    assert gen.count("GeneratedWeek") == 1
    assert response.failure is not None and response.failure.reasons[-1] == DEADLINE_REASON


def test_mission_failure_regenerates_only_that_day() -> None:
    gen = gen_llm(
        draft=lambda n, d: mission_draft(DAY_TYPE[d], hints=2 if d == "WED" and n == 1 else 3)
    )
    response = run(gen, review_llm())
    assert response.failure is None
    assert {d: gen.count("GeneratedDraft", d) for d in DAYS} == {
        "MON": 1,
        "TUE": 1,
        "WED": 2,
        "THU": 1,
        "FRI": 1,
    }
    assert "HINT_COUNT" in gen.users("GeneratedDraft", "WED")[1]


def test_existing_mission_check_reason_goes_through_mission_prompt() -> None:
    gen = gen_llm(
        draft=lambda n, d: (
            mission_draft(DAY_TYPE[d], exampleAnswer=None)
            if d == "MON" and n == 1
            else mission_draft(DAY_TYPE[d])
        )
    )
    run(gen, review_llm())
    second = gen.users("GeneratedDraft", "MON")[1]
    assert "예시 답을 채운다" in second  # 미션 초안 FAILURE_FIX 문장으로 들어감


def test_mission_review_fail_until_cap_flags_day_instead_of_failing() -> None:
    """#971 사용자 결정 2026-11-25: 다시 만들어도 미션 검토만 못 넘으면 테마를 버리지 않고 그
    요일을 '확인 필요'(DAY_FLAG, 단계 MISSION)로 남긴다."""
    review = review_llm(
        mission=lambda n, d: mission_review({"MATERIAL": "FAIL"} if d is None else {})
    )
    # 미션 검토 user에는 '오늘(…요일)'이 없어 요일 없이 들어옴 → 다섯 요일 모두 FAIL. #971 새
    # 흐름은 자료 탓이면 문제 초안을 고쳐 쓰려 함(대역은 고친 것 없음 → 그대로 다시 만듦)
    response = run(gen_llm(fix=lambda n, d: fixes()), review)
    assert response.failure is None
    flags = [w for w in response.warnings if w.reason.startswith("DAY_FLAG ")]
    assert {w.item for w in flags} == set(DAYS)
    assert all(w.stage == "MISSION" and "MISSION_REVIEW MATERIAL" in w.reason for w in flags)
    assert review.count("GeneratedStoryReview") == 0  # #971 설계 v2: 마지막 글 검토 없이 그림으로


def test_code_check_failure_still_fails_theme() -> None:
    """코드 검사(정답 새는 말 등)에 걸린 채 끝나면 지금처럼 테마 실패(확인 필요로 넘기지 않음)."""
    gen = gen_llm(
        draft=lambda n, d: (
            mission_draft(DAY_TYPE[d], exampleAnswer=None)
            if d == "MON"
            else mission_draft(DAY_TYPE[d])
        )
    )
    response = run(gen, review_llm())
    assert response.failure is not None and response.failure.stage == "MISSION"
    assert all(r.startswith("MON ") for r in response.failure.reasons)


# #971 EXAMPLE_NEXT: 고쳐 쓴 예시 답에도 다음 행동 낱말(공터·나비·산책)
FIXED_EXAMPLE = (
    # #971 테마 미션 말투: 예시 답은 해요체
    "처음에는 공터에서 혼자 했지만 지금은 나비 쫓던 친구와 나누어 해요. 산책 손님 말처럼 함께하면 "
    "빠르기 때문이에요."
)


def example_fix(n: int, d: str | None) -> GeneratedExampleFix:
    # 단위 없는 숫자(관리자 기준)
    return GeneratedExampleFix(exampleAnswer=FIXED_EXAMPLE, finalAnswer="9")


def test_example_only_failure_rewrites_example_keeping_question() -> None:
    """미션 검토가 예시 답 미완성으로만 실패하면 질문은 두고 예시 답만 고쳐 써서 다시 검토(미션 다시
    생성 없음). 풀이만 최종 답도 바꿈."""
    gen = gen_llm(example=example_fix)
    review = review_llm(
        mission=lambda n, d: mission_review(
            {"EXAMPLE_COMPLETE": "FAIL"} if gen.count("GeneratedExampleFix") == 0 else {}
        )
    )
    response = run(gen, review)
    assert response.failure is None
    assert gen.count("GeneratedDraft") == 5 and gen.count("GeneratedExampleFix") >= 1
    fixed = [m for m in response.missions if m.draft.example_answer == FIXED_EXAMPLE]
    assert fixed
    for m in fixed:
        assert m.draft.question == checks.easy_reason(mission_draft(m.thinking_type).question)
        final = m.draft.answer_key.final_answer if m.draft.answer_key else None
        assert (final == "9") == (m.thinking_type == "SOLVE")
    user = gen.users("GeneratedExampleFix")[0]
    assert "EXAMPLE_COMPLETE 사유" in user and "reviewReasons" in user


def test_example_fix_cap_then_regenerates_mission() -> None:
    """예시 답 고쳐 쓰기가 상한까지 실패하면 미션을 다시 만들고, 끝내 실패하면 그 요일 확인 필요
    (검토 모델 사유라 테마는 살림, #971 2026-11-25)."""
    gen = gen_llm(example=example_fix)
    review = review_llm(mission=lambda n, d: mission_review({"EXAMPLE_COMPLETE": "FAIL"}))
    response = run(gen, review)
    s = get_settings()
    assert response.failure is None
    assert {w.item for w in response.warnings if w.reason.startswith("DAY_FLAG ")} == set(DAYS)
    assert gen.count("GeneratedDraft") == 5 * (s.theme_max_regen + 1)
    assert gen.count("GeneratedExampleFix") == 5 * (s.theme_max_regen + 1) * s.theme_max_text_fix


def test_example_fix_carries_earlier_reasons_for_same_question() -> None:
    """같은 질문의 두 번째 예시 답 고쳐 쓰기에는 앞서 받은 사유도 함께 넘긴다(#535 닫기 3차)."""
    gen = gen_llm(example=example_fix)
    questions = [mission_draft(DAY_TYPE[d]).question for d in DAYS]
    seen: dict[str, int] = {}

    def mission(n: int, d: str | None) -> GeneratedMissionReview:
        question = next(q for q in questions if q in review.calls[-1][2])
        seen[question] = seen.get(question, 0) + 1
        if seen[question] >= 3:
            return mission_review()
        reply = mission_review({"EXAMPLE_COMPLETE": "FAIL"})
        reply.items[0].reason = f"예시사유{seen[question]}"
        return reply

    review = review_llm(mission=mission)
    response = run(gen, review)
    assert response.failure is None
    # 요일마다 지문이 달라 질문도 달라짐(#782): 월요일 미션의 고쳐 쓰기 두 번만 봄
    first, second = [u for u in gen.users("GeneratedExampleFix") if questions[0] in u]
    assert "예시사유1" in first and "예시사유2" not in first
    assert "예시사유1" in second and "예시사유2" in second


def test_mission_review_warn_becomes_warning() -> None:
    review = review_llm(mission=lambda n, d: mission_review({"MATERIAL": "WARN"}))
    response = run(gen_llm(), review)
    assert response.failure is None
    assert [(w.stage, w.item) for w in response.warnings] == [("MISSION", d) for d in DAYS]


def test_dialogue_failure_omits_that_day_with_warning() -> None:
    gen = gen_llm(
        dlg=lambda n, d: (
            dialogue(lines=[GeneratedLine(speaker="할머니", text="여기야.")] * 4)
            if d == "MON"
            else dialogue(d)
        )
    )  # 월요일 화자가 등장인물 밖
    response = run(gen, review_llm())
    assert response.failure is None
    assert [d.day for d in response.dialogues] == ["TUE", "WED", "THU", "FRI"]
    assert gen.count("GeneratedDialogue", "MON") == get_settings().theme_max_regen + 1
    assert {(w.stage, w.item) for w in response.warnings} == {("DIALOGUE", "MON")}


def test_story_review_standard_fit_regenerates_named_day(final_review: None) -> None:
    review = review_llm(
        story=lambda n, d: (
            story_review({"STANDARD_FIT": "FAIL"}, {"STANDARD_FIT": ["THU"]})
            if n == 1
            else story_review()
        )
    )
    gen = gen_llm()
    response = run(gen, review)
    assert response.failure is None and review.count("GeneratedStoryReview") == 2
    assert {d: gen.count("GeneratedDraft", d) for d in DAYS} == {
        "MON": 1,
        "TUE": 1,
        "WED": 1,
        "THU": 2,
        "FRI": 1,
    }
    assert gen.count("GeneratedDialogue", "THU") == 2 and gen.count("GeneratedWeek") == 1
    assert "STANDARD_FIT" in gen.users("GeneratedDraft", "THU")[1]
    assert len(response.dialogues) == 5


MON_CLUE = next(d for d in story_week()["days"] if d["day"] == "MON")["clue"]


def clue_fail(times: int, extra: dict[str, str] | None = None) -> Handler:
    """처음 times번은 월요일 CLUE_LOGIC FAIL(extra 항목도 함께), 그 뒤 통과."""
    return lambda n, d: (
        story_review({"CLUE_LOGIC": "FAIL", **(extra or {})}, {"CLUE_LOGIC": ["MON"]})
        if n <= times
        else story_review()
    )


def test_story_review_clue_logic_fixes_clue_only(final_review: None) -> None:
    """#971 요일 고르기: 새 흐름 요일을 짚은 CLUE_LOGIC은 그 요일 후보를 사유와 함께 여러 개 만들어
    코드 검사 + 요일 검토를 통과한 것을 고르고 그 요일 미션·대화만 다시(줄거리는 그대로)."""
    gen = gen_llm(rewrite={"MON": {"clue": MON_CLUE + "!"}})
    review = review_llm(story=clue_fail(1))
    response = run(gen, review)
    assert response.failure is None
    assert gen.count("GeneratedWeek") == 1 and gen.count("GeneratedFixes") == 0
    # #971 작가 한 명: 첫 판은 GeneratedWeek라 요일 묶음은 다시 고르기 후보 3개만
    assert gen.count("GeneratedDayBundle", "MON") == 3 and gen.count("GeneratedDraft", "MON") == 2
    assert review.count("GeneratedStoryReview") == 2
    user = gen.users("GeneratedDayBundle", "MON")[1]
    assert "앞 판이 검사를 통과하지 못했다" in user and "CLUE_LOGIC" in user
    assert response.theme is not None
    mon = next(d for d in response.theme.days if d.day == "MON")
    assert mon.clue == f"{MON_CLUE}!"


def test_story_review_clue_logic_again_regenerates_plan(final_review: None) -> None:
    """#971: 같은 요일을 두 번 골라도 CLUE_LOGIC이면 뼈대부터 한 번 다시(r971-s6 hand3 — 줄거리
    종류 설정처럼 요일로 못 고치는 것), 그 뒤 통과."""
    gen = gen_llm()
    review = review_llm(story=clue_fail(3))
    response = run(gen, review)
    assert response.failure is None
    assert gen.count("GeneratedWeek") == 2
    assert "CLUE_LOGIC" in gen.users("GeneratedWeek")[1]


def test_story_review_clue_logic_with_answer_hint_regenerates_plan(final_review: None) -> None:
    gen = gen_llm()  # 고쳐 쓰기 처리기 없음: 부르면 시험 실패
    response = run(gen, review_llm(story=clue_fail(1, {"ANSWER_HINT": "FAIL"})))
    assert response.failure is None
    assert gen.count("GeneratedWeek") == 2 and gen.count("GeneratedDraft") == 10


def test_fixed_clue_failing_code_check_regenerates_plan() -> None:
    """#971 요일 고르기: 다시 만든 요일 후보 중 코드 검사에 걸리는 것(정답 이름을 말하는 단서
    ANSWER_LEAK)은 고르지 않고 통과한 후보를 씀 — 줄거리를 다시 만들지 않음."""
    leak = "보리 발자국은 텃밭 쪽에서 젖어 있었어."
    gen = gen_llm(rewrite={"MON": {"clue": leak}})
    response = run(gen, review_llm(story=clue_fail(1)))
    assert response.failure is None
    assert gen.count("GeneratedWeek") == 1
    assert response.theme is not None and response.theme.days[0].clue != leak


def test_fixed_clue_on_free_day_keeps_model_text_not_template(final_review: None) -> None:
    """#782 설계 v4(B1)의 코드 틀 문장은 예전 날만. 자유 요일은 다시 쓴 요일 묶음의 단서를 그대로
    두고(코드 문장은 자료와 어긋남, r971-g5) 꼴 검사(CLUE_TEXT)도 보지 않음. 다시 쓸 때 그날 다른
    요일 글과 정답의 특징 값을 함께 줌."""
    gen = gen_llm(rewrite={"MON": {"clue": "보리 발자국은 축축하게 젖어 있었어."}})
    response = run(gen, review_llm(story=clue_fail(1)))
    assert response.failure is None
    assert gen.count("GeneratedWeek") == 1
    assert response.theme is not None
    assert response.theme.days[0].clue == "보리 발자국은 축축하게 젖어 있었어."
    user = gen.users("GeneratedDayBundle", "MON")[1]
    assert "정답(텃밭)의 특징 값" in user and MATERIAL["TUE"] in user


def test_story_review_shape_error_reviews_again_only(final_review: None) -> None:
    def story(n: int, d: str | None) -> GeneratedStoryReview:
        review = story_review()
        return GeneratedStoryReview(items=review.items[:4]) if n == 1 else review

    gen, review = gen_llm(), review_llm(story=story)
    assert run(gen, review).failure is None
    assert review.count("GeneratedStoryReview") == 2 and gen.count("GeneratedDraft") == 5


def test_story_review_keeps_failing_until_cap(final_review: None) -> None:
    review = review_llm(story=lambda n, d: story_review({"GRADE_VOCAB": "FAIL"}))
    response = run(gen_llm(), review)
    assert review.count("GeneratedStoryReview") == get_settings().theme_review_max_rerun + 1
    assert response.failure is not None and response.failure.stage == "REVIEW"
    assert response.theme is not None  # 줄거리는 있었으므로 함께 돌려줌(learning CHECK_FAILED)


def test_story_review_warn_is_warning(final_review: None) -> None:
    review = review_llm(
        story=lambda n, d: story_review({"GRADE_VOCAB": "WARN"}, {"GRADE_VOCAB": ["MON"]})
    )
    response = run(gen_llm(), review)
    assert [(w.stage, w.item) for w in response.warnings] == [("REVIEW", "GRADE_VOCAB MON")]


def test_previous_failures_seed_first_prompts() -> None:
    body = request_body(
        previousFailures=[
            {"stage": "THEME", "reasons": ["LOGIC TUE 이전 사유"]},
            {
                "stage": "MISSION",
                "reasons": ["WED LEAK ANSWER_KEY", "FRI HINT_COUNT 생각 열기 개수"],
            },
            {"stage": "IMAGE", "reasons": ["INTRO 그림 사유"]},
        ]
    )
    gen = gen_llm()
    run(gen, review_llm(), body)
    assert "LOGIC TUE 이전 사유" in gen.users("GeneratedWeek")[0]
    assert (
        "INTRO 그림 사유" not in gen.users("GeneratedWeek")[0]
    )  # 그림 사유는 글 단계에서 쓰지 않음
    assert "정답을 쓰지 않는다" in gen.users("GeneratedDraft", "WED")[0]
    assert "HINT_COUNT" in gen.users("GeneratedDraft", "FRI")[0]
    assert "정답을 쓰지 않는다" not in gen.users("GeneratedDraft", "MON")[0]


@pytest.mark.parametrize(
    ("where", "code", "status"),
    [
        ("theme", "LLM_INVALID_OUTPUT", 502),
        ("theme", "LLM_RATE_LIMITED", 503),
        ("draft", "LLM_INVALID_OUTPUT", 502),
        ("draft", "LLM_TIMEOUT", 503),
        ("check", "LLM_INVALID_OUTPUT", 502),  # #971 설계 v2 요일 검토
    ],
)
def test_llm_failures_map_to_502_503(where: str, code: str, status: int) -> None:
    def fail(n: int, d: str | None) -> Any:
        return LlmError(code, retryable=False)

    gen = (
        gen_llm(theme=fail)
        if where == "theme"
        else gen_llm(draft=fail)
        if where == "draft"
        else gen_llm()
    )
    review = review_llm(check=fail) if where == "check" else review_llm()
    with pytest.raises(ApiError) as caught:
        run(gen, review)
    assert caught.value.status == status


def test_llm_failure_reason_in_log_and_upstream(caplog: pytest.LogCaptureFixture) -> None:
    """#1169: 503·502로 끝나면 외부 모델 이름·제공자 HTTP 상태·오류 코드를 로그와 응답 upstream에
    남긴다(learning이 check_results에 기록). 프롬프트·생성 글은 넣지 않는다."""
    from app.llm.base import status_error

    def busy(n: int, d: str | None) -> Any:
        return status_error(529)  # 제공자 과부하(5xx) → LLM_SERVER_ERROR

    caplog.set_level(logging.INFO, logger="app.theme_draft.service")
    with pytest.raises(ApiError) as caught:
        run(gen_llm(theme=busy), review_llm())
    error = caught.value
    assert (error.status, error.code) == (503, "AI_UNAVAILABLE")
    assert error.extra["upstream"] == {
        "model": "gen-model",
        "status": 529,
        "code": "LLM_SERVER_ERROR",
    }
    failed = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert any(
        "status=503 code=LLM_SERVER_ERROR model=gen-model provider_status=529" in m for m in failed
    ), failed
    started = [r.getMessage() for r in caplog.records if "theme draft start" in r.getMessage()]
    assert len(started) == 1

    def invalid(n: int, d: str | None) -> Any:
        return LlmError("LLM_INVALID_OUTPUT", retryable=True)

    with pytest.raises(ApiError) as caught:
        run(gen_llm(theme=invalid), review_llm())
    assert caught.value.status == 502
    assert caught.value.extra["upstream"] == {"model": "gen-model", "code": "LLM_INVALID_OUTPUT"}


def test_text_substitute_and_material_rules_in_prompts() -> None:
    """글로 직접 할 수 없는 활동은 문제 글 자료로 대신하고 성취기준에 맞다고 봄(사용자 결정
    2026-11-11). 같은 원칙 글이 미션 생성·미션 검토·글 검토·예시 답 고쳐 쓰기 네 곳에 똑같이 들어가
    기준이 어긋나지 않음(실측 분석: 글 검토에만 빠져 실패). 내용을 적지 않은 자료를 살피게
    하지 않음."""
    from app.theme_draft import prompts

    extra = prompts.mission_extra(story_week(), "MON", 3, [])
    for text in (
        extra,
        prompts.MISSION_REVIEW_SYSTEM,
        prompts.REVIEW_SYSTEM,
        prompts.EXAMPLE_FIX_SYSTEM,
    ):
        assert prompts.TEXT_ONLY in text
    assert "내용을 적지 않은 자료" in extra
    assert "방법이나 계획을 묻지 않고" in extra and "요소 수(2~3가지)만큼만" in extra
    assert "비교 문제로 만들지 않는다" in extra
    assert "그 내용이 질문 글에 없으면 결함" in prompts.MISSION_REVIEW_SYSTEM
    # 풀이는 미션 초안 형식상 예시 답 없이 최종 답만 봄(검토와 형식 맞춤)
    assert "exampleAnswer가 없어도 되고" in prompts.MISSION_REVIEW_SYSTEM
    # 글 검토: 배울 것을 말하는 수사 연결 문장·기록 속 지나간 대상 모습은 허용
    # (줄거리 프롬프트와 맞춤)
    assert "설계상 허용" in prompts.REVIEW_SYSTEM and "지나간" in prompts.REVIEW_SYSTEM
    tue = prompts.mission_extra(story_week(), "TUE", 3, [])
    # 다른 관점은 질문·예시 답에 넣고 필수 여부는 관리자가 요소에서 정함(점검 C19)
    assert "다른 관점(반대 의견·예외)을 생각해 답하는 부분을" in tue and "관리자가" in tue
    assert "선택처럼 쓰였다는 이유로 결함이 아니다" in prompts.MISSION_REVIEW_SYSTEM
    assert "선택처럼 쓰였다는 이유로 결함이 아니다" in prompts.REVIEW_SYSTEM


def test_theme_missions_use_theme_question_limit() -> None:
    """테마 미션 질문 상한은 테마 설정(기준안 400자)으로 미션 프롬프트에 알리고 검사한다."""
    gen = gen_llm()
    response = run(gen, review_llm())
    assert response.failure is None
    limit = get_settings().theme_question_max_chars[3]
    assert all(f"질문 글자 수 상한: {limit}자" in u for u in gen.users("GeneratedDraft"))


def test_plan_names_and_variety_rules() -> None:
    """이름은 코드가 목록에서 고르고 같은 요청(주·학년)이면 같음, 큰 질문은 '마지막으로 둔 곳'만
    되풀이하지 않고 사람을 탓하는 질문은 금지, 인물은 장면에 맞게(실측: 큰 질문 19/19가 같은 틀,
    민지·준호 반복)."""
    from app.theme_draft import families, prompts

    request = ThemeDraftRequest.model_validate(request_body())
    names = prompts.names_for(request)
    assert len(names) == prompts.NAMES_PER_THEME and set(names) <= set(prompts.NAME_POOL)
    assert prompts.names_for(request) == names
    other = ThemeDraftRequest.model_validate(request_body(weekStart="2026-11-23"))
    assert prompts.names_for(other) != names
    user = prompts.plan_user(request, [])
    assert "등장인물 이름 목록" in user and all(n in user for n in names)
    # #634: 큰 질문 종류는 줄거리 종류 규칙(잃어버린 것 찾기)으로 옮김
    assert "'마지막으로 둔 곳'만 되풀이하지 않는다" in families.LOST.rules
    assert "사람을 탓하는 질문은 쓰지 않는다" in prompts.PLAN_SYSTEM
    assert "흔한 이름" not in prompts.PLAN_SYSTEM
    extra = prompts.mission_extra(story_week(), "MON", 3, [])
    assert "새 이름을 만들지 않는다" in extra


def test_clue_logic_rules_in_prompts() -> None:
    """글 검토 CLUE_LOGIC 실패 20건(실측 2026-11-11)을 줄이는 규칙: 허용 값 여럿은 그중 한 곳,
    특징 밝히기, 값끼리 겹치지 않기, 이야기 때 맞추기, 종료 정리는 코드가 씀, RULE은 단정. 미션은
    그날 특징만 알고 사건 현장의 그 값을 정하지 않음(값 낱말을 다 막으면 성취기준 개념을 못 씀)."""
    from app.theme_draft import prompts

    for rule in (
        "늘어놓지 않고 빠지는 값",  # #782 설계 v3: 허용 값 여럿은 부정형
        "무엇에 대한 것인지",
        "뜻이 겹치지 않아",
        "evidence.when이 가리키는 그때와 맞춘다",
        "outroRecap은 그 앞에 붙는 정리",  # 종료 정리는 작가가 씀(#971 자유도)
        "RULE 단서는 단정해서",
    ):
        assert rule in prompts.PLAN_SYSTEM
    theme = story_week()
    mon = " ".join(prompts.fix_rules(theme, "MON.clue"))
    # MON은 RULE·허용 값 하나(#782부터 월 RULE). #782 설계 v3: 늘어놓기는 어느 꼴이든 하지 않음
    assert "단정해서" in mon and "'나'로 잇는다" not in mon
    wed = " ".join(prompts.fix_rules(theme, "WED.clue"))
    # 증거 종류는 그대로 두고 문장만 맞춤(CLUE_EVIDENCE 칸 고쳐 쓰기): WED는 SIGHTING, FRI는 RECORD
    assert "증거 종류가 목격" in wed
    assert "증거 종류가 기록" in " ".join(prompts.fix_rules(theme, "FRI.clue"))
    assert "중 한 곳" not in prompts.PLAN_SYSTEM  # 단서를 길게 만든 예시(40자 초과 13→26번)는 뺌
    # 증거 발견 줄·수사 연결 문장 예시가 녹음기라 초안 35%에 녹음이 들어감 → 형식만. #782 테마
    # 짜임부터 둘 다 대화 재료라 정해진 말 꼴('<증거>에 <그 부분>도 있어')을 두지 않음
    assert "녹음기" not in prompts.PLAN_SYSTEM and "<그 부분>도 있어" not in prompts.PLAN_SYSTEM
    extra = prompts.mission_extra(theme, "FRI", 3, [])
    feature_line = extra.split("오늘 단서가 다루는 특징: '땅'")[1].split("\n")[0]
    assert "흙" not in feature_line  # 단서 값 낱말은 알리지 않음


# --- #535 증거 배정·미션 소재 ---------------------------------------------------------
def test_plan_prompt_has_no_flow_assignments() -> None:
    """#971 새 흐름: 요일 방식·다음 행동·증거 종류 배정(코드가 정하던 흐름 칸)은 줄거리 요청에
    넣지 않고, 줄거리가 하루를 통째로 짠다(장면·대화·문제 초안·단서)."""
    from app.theme_draft import prompts

    request = ThemeDraftRequest.model_validate(request_body())
    user = prompts.plan_user(request, [])
    for gone in ("증거 종류 배정", "미션 방식 배정", "다음 행동 배정"):
        assert gone not in user and gone not in prompts.PLAN_SYSTEM, gone
    assert "시키는 말 글자 수" in user and "하루 짜기" in prompts.PLAN_SYSTEM
    assert prompts.plan_user(request, []) == user


def test_mission_prompt_and_review_tie_problem_to_story() -> None:
    """미션 이야기 조각은 문제의 주 자료를 그날 찾은 증거(수사 연결 문장이 가리킨 부분)로 삼게
    하고(#782 A안), 미션 검토는 그날 장소·증거 발견 줄·수사 연결 문장을 받아 STORY_LINK로 본다."""
    from app.theme_draft import prompts

    extra = prompts.mission_extra(story_week(), "THU", 3, [])  # missionWay 없음 = 수사
    assert "오늘 미션 방식: 수사. 문제의 주 자료는 오늘 돕는 사람이 가진 증거" in extra
    # 연습 글·안내 글·그림책 장면이 장면 소품으로 통과하던 허용 문구는 뺌(#782)
    assert "등장인물이 만든 자료(쓴 글·카드·연습 문제)도 이야기" not in extra
    assert "등장인물이 만든 자료" not in prompts.MISSION_REVIEW_SYSTEM
    assert "STORY_LINK" in extra and "사건 현장의 오늘 단서 특징 값은 정하지" in extra
    # 1차 글 실측(2026-11-13): 돌아보기의 자기 경험을 선택으로 돌리거나 STORY_LINK가 자기 경험을
    # 결함으로 봐서 금요일 미션이 실패함 → 자기 경험은 그대로 묻고 소재 판정에서 뺌
    assert "선택으로 두지 말고 그대로 묻는다" in extra
    assert "판정에서 뺀다" in prompts.MISSION_REVIEW_SYSTEM
    # 수사 연결 문장이 가리키는 증거의 부분은 단서 특징 값과 무관해야 문제가 그 값을 정하지 않음.
    # '풀려면 …이 필요해' 억지 연결 형식은 뺌(#782 C안)
    # #782 미션 방식: 수사 연결 문장·지문은 그날 단서 결론(allowed 값)을 말하지 않음
    assert "형식은 '<찾은 증거>를 풀려면" not in prompts.PLAN_SYSTEM
    assert (
        "STORY_LINK:" in prompts.MISSION_REVIEW_SYSTEM
        and "네 항목" in prompts.MISSION_REVIEW_SYSTEM
    )
    review = review_llm()
    run(gen_llm(), review)
    users = review.users("GeneratedMissionReview")
    assert len(users) == 5
    thu = next(u for u in users if '"place": "마을 thu 길"' in u)
    story = json.loads(thu)["story"]
    assert story == {
        "place": "마을 thu 길",
        "target": "강아지 보리",
        "discovery": DISCOVERY["THU"],
        "missionHook": "",  # #971 한 묶음: 자유 요일은 할 일 칸을 비움(문제 초안이 할 일)
        "missionMaterial": MATERIAL["THU"],  # #782 줄거리가 정한 미션 지문
        # #971 새 흐름: 모든 요일 자유(증거 살피기), 다음 행동 칸 없음
        "missionWay": "증거 살피기(FREE)",
        "helper": HELPER["THU"],
    }
    assert "텃밭" not in thu  # 정답·단서는 주지 않음


# 목요일은 부탁 날이라 할 일에 흔적 낱말(발자국)을 쓰지 않음(#782 EVIDENCE_EARLY)
NEW_HOOK = "산책 길 수를 세려면 계산이 필요해. 같이 해 볼래?!"


def story_link_review(still: bool = False, day: str = "THU") -> tuple[ScriptedLlm, list[str]]:
    """그 요일(기본 목요일) 첫 미션 검토만 STORY_LINK FAIL. still이면 수사 연결 문장을 고친 뒤 다시
    봐도 FAIL."""
    seen: list[str] = []

    def mission(n: int, d: str | None) -> GeneratedMissionReview:
        user = review.calls[-1][2]
        if HOOK[day] in user or NEW_HOOK in user:
            seen.append(user)
            if len(seen) == 1 or still:
                return mission_review({"STORY_LINK": "FAIL"})
        return mission_review()

    review = review_llm(mission=mission)
    return review, seen


def test_story_link_with_other_fail_still_regenerates_for_the_other() -> None:
    """다른 항목 FAIL이 함께 있으면 그 항목 때문에만 다시 만들고, 다시 만든 미션에 넣는 사유에
    STORY_LINK는 없음."""

    flagged: list[str] = []

    def mission(n: int, d: str | None) -> GeneratedMissionReview:
        user = review.calls[-1][2]
        if '"place": "마을 thu 길"' in user and not flagged:
            flagged.append(user)
            return mission_review({"STORY_LINK": "FAIL", "MATERIAL": "FAIL"})
        return mission_review()

    review = review_llm(mission=mission)
    gen = gen_llm(fix=lambda n, d: fixes())  # #971 새 흐름: 자료 탓이면 문제 초안 고쳐 쓰기 시도
    response = run(gen, review)
    assert response.failure is None
    assert gen.count("GeneratedDraft", "THU") == 2
    second = gen.users("GeneratedDraft", "THU")[1]
    assert "MISSION_REVIEW MATERIAL MATERIAL 사유" in second
    assert "STORY_LINK 사유" not in second


MON_HOOK = "길에서 본 것을 풀려면 환경을 알아야 해. 도와줄래?"


def test_field_fixes_are_called_per_day_so_days_do_not_mix() -> None:
    """칸 고쳐 쓰기는 요일마다 따로 부름(#782 실측 r782-ways-rd4: 한 호출에 목요일 지문과 금요일
    수사 연결 문장을 함께 고치다 금요일 문장에 목요일 '삼각형 카드'가 섞임)."""
    broken = story_week()
    broken["days"][1]["discovery"] = "가" * 50
    broken["days"][3]["discovery"] = "나" * 50
    gen = gen_llm(
        theme=lambda n, d: generated_theme(broken),
        fix=lambda n, d: fixes(
            ("TUE.discovery", DISCOVERY["TUE"]), ("THU.discovery", DISCOVERY["THU"])
        ),
    )
    response = run(gen, review_llm())
    assert response.failure is None
    users = gen.users("GeneratedFixes")
    assert len(users) == 2  # 화·목 따로
    assert sum("path: TUE.discovery" in u for u in users) == 1
    assert all(("TUE." in u) != ("THU." in u) for u in users)  # 한 호출에 한 요일만


def test_dialogue_fit_rewrites_dialogue_once_and_flags_material() -> None:
    """#971 2026-11-26 대화 맞춤 확인: 요일 검토 뒤 쓰인 대화·고쳐 쓴 지문을 보는 검토가 없어 대화
    '멀리서 잠깐 봤다' ↔ 지문 '직접 봤어요', 지문 '종이가 소리를 냈다' ↔ 정답 생쥐가 그대로 나감
    (r971-week3r·3s). 대화 문제는 그 사유로 대화만 한 번 다시 쓰고, 지문 문제는 대화를 살리고
    '확인 필요'(DIALOGUE)로 남긴다."""
    base = gen_llm()
    run(base, review_llm())

    def fit(n: int, d: str | None):
        if d == "MON" and n == 1:
            return dialogue_fit({"DIALOGUE": "FAIL"})
        if d == "TUE":
            return dialogue_fit({"MATERIAL": "FAIL"})
        return dialogue_fit()

    gen, review = gen_llm(), review_llm(fit=fit)
    response = run(gen, review)
    assert response.failure is None and len(response.dialogues) == 5
    assert review.count("GeneratedDialogueFit", "MON") == 2
    assert review.count("GeneratedDialogueFit", "TUE") == 1
    assert gen.count("GeneratedDialogue", "MON") == base.count("GeneratedDialogue", "MON") + 1
    assert "DIALOGUE 사유" in gen.users("GeneratedDialogue", "MON")[-1]
    flagged = [(w.item, w.reason) for w in response.warnings if w.stage == "DIALOGUE"]
    assert flagged == [("TUE", "DIALOGUE_FIT MATERIAL MATERIAL 사유")]
