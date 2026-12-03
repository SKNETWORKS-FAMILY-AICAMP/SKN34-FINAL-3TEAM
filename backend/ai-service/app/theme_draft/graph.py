"""주간 테마 초안 LangGraph (class-diagram 5.5, #437).

START → retrieve(#470 자리) → plan_theme → check_theme
  check_theme: 칸 하나만 고치면 되는 사유뿐 → fix_theme → check_theme
               / 실패·상한 전 → plan_theme / 끝내 실패 → END(failure THEME)
               / 통과 → generate_mission ×5 (Send, 요일마다 생성·검사·미션 검토)
               (요일마다 미션이 통과하면 그 요일 수사 연결 문장을 문제 소재에 맞게 고쳐 씀, #535)
→ missions_done(고친 수사 연결 문장을 테마에 넣음): 실패 요일 → END(failure MISSION)
  / 통과 → generate_dialogue ×5 (Send)
→ review_story: 이어 가기 날 NEXT_FIT FAIL(#971, 요일마다 한 번) → fix_follow(그 요일 지문·다음
                  행동 칸) → generate_mission(그 요일)
                / 끝내 FAIL → END / 형식 오류 → review_story
                / 단서 논리만(처음 한 번) → fix_clues(그 요일 단서만 고쳐 씀) → review_story
                  (고친 단서가 코드 검사에 걸리면 plan_theme)
                / 이야기 틀·단서 → plan_theme / 문제·낱말 → generate_mission(그 요일)
                / PASS → generate_images
→ generate_images(그림마다 검토 포함): 설정 없음·미션 그림 끝내 실패 → END / 통과 → generate_videos
→ generate_videos(컷마다 검토 포함, 꺼져 있으면 경고만) → generate_motion → END

부분 다시 생성(#537): START → restore(원래 결과·재료 그림 되살림)
  → 미션 대상이 있으면 generate_mission(그 요일만)부터, 없으면 generate_images부터.
  노드는 그대로 쓰고
  그림·영상·움직임 노드는 redo_* 범위만 다시 만든다. 글 검토가 줄거리·단서·대상 밖 요일을 고치라고
  하면 failure REVIEW로 끝낸다(사용자 결정 2026-11-17).
"""

import copy
import functools
import logging
import time
from collections.abc import Awaitable, Callable
from functools import lru_cache
from typing import Any

from langgraph.graph import END, START, StateGraph
from langgraph.graph.state import CompiledStateGraph
from langgraph.runtime import Runtime
from langgraph.types import Send

from app.config import get_settings
from app.theme_draft.nodes import ThemeContext, ThemeState
from app.theme_draft.nodes.dialogue import generate_dialogue
from app.theme_draft.nodes.images import generate_images
from app.theme_draft.nodes.mission import apply_hooks, generate_mission
from app.theme_draft.nodes.motion import generate_motion
from app.theme_draft.nodes.pick import pick_days
from app.theme_draft.nodes.plan import (
    check_theme_node,
    fix_clues,
    fix_follow,
    fix_theme,
    plan_theme,
    redo_outro_recap,
    retrieve,
)
from app.theme_draft.nodes.review import review_story
from app.theme_draft.nodes.video import generate_videos
from app.theme_draft.regen import restore

logger = logging.getLogger(__name__)

Node = Callable[[Any, Runtime[ThemeContext]], Awaitable[ThemeState]]


def logged(name: str, fn: Node) -> Node:
    """단계 시작·끝 INFO 로그(#1169, 운영에서 단계별 시각 대조).

    실행 ID·단계·요일·걸린 시간만 남기고 프롬프트·생성 글·비밀값은 넣지 않는다.
    functools.wraps로 원래 입력 형식(Send 페이로드)을 그대로 둔다.
    """

    @functools.wraps(fn)
    async def node(state: Any, runtime: Runtime[ThemeContext]) -> ThemeState:
        run_id = runtime.context.run_id
        day = state.get("day") if isinstance(state, dict) else None
        started = time.monotonic()
        logger.info("theme stage start run=%s stage=%s day=%s", run_id, name, day)
        try:
            result = await fn(state, runtime)
        except BaseException as exc:
            logger.warning(
                "theme stage error run=%s stage=%s day=%s elapsed=%.1fs error=%s",
                run_id,
                name,
                day,
                time.monotonic() - started,
                type(exc).__name__,
            )
            raise
        logger.info(
            "theme stage end run=%s stage=%s day=%s elapsed=%.1fs",
            run_id,
            name,
            day,
            time.monotonic() - started,
        )
        return result

    return node


def start(state: ThemeState) -> str:
    return "restore" if state.get("partial") else "retrieve"


def after_restore(state: ThemeState) -> list[Send] | str:
    if state.get("failure"):
        return END
    return mission_sends(state) if state.get("days_todo") else "generate_images"


def mission_sends(state: ThemeState) -> list[Send]:
    first = state.get("request_seed") or {}
    seed = state.get("mission_seed") or {}
    return [
        Send(
            "generate_mission",
            {"day": d, "theme": state["theme"], "seed": [*first.get(d, []), *seed.get(d, [])]},
        )
        for d in state["days_todo"]
    ]


def after_check(state: ThemeState) -> list[Send] | str:
    if state.get("failure"):
        return END
    if state.get("fix_targets"):
        return "fix_theme"
    if state.get("plan_bad"):
        return "plan_theme"
    return "pick_days"  # #971 요일 고르기 뒤 미션


def after_pick(state: ThemeState) -> list[Send] | str:
    if state.get("failure"):
        return END
    if state.get("pick_route") == "PLAN":  # #971 설계 v2: 요일 검토가 설계 문제를 짚음
        return "plan_theme"
    return mission_sends(state)


async def missions_done(state: ThemeState, runtime: Runtime[ThemeContext]) -> ThemeState:
    failures = state.get("mission_failures") or {}
    bad = [f"{d} {r}" for d in state["days_todo"] for r in failures.get(d) or []]
    if bad:
        return {"failure": {"stage": "MISSION", "reasons": bad}}
    theme = state["theme"]
    assert theme is not None
    fixed = apply_hooks(theme, state.get("hook_fixes") or {}, state["days_todo"])
    # #782 설계 v8: 미션 검토가 지문 탓으로 짚어 고친 그날 지문
    fixed = apply_hooks(
        fixed, state.get("material_fixes") or {}, state["days_todo"], "missionMaterial"
    )
    # #971 새 흐름: 미션 단계가 고친 문제 초안. 그날 대화는 바뀐 문제에 맞게 대화 단계가 새로 씀
    questions = state.get("question_fixes") or {}
    fixed = apply_hooks(fixed, questions, state["days_todo"], "question")
    # #971 한 묶음: 문제 초안과 함께 고친 단서·이어짐(자료만 바뀌고 단서가 남아 어긋나지 않게)
    bundles = state.get("bundle_fixes") or {}
    for key in ("clue", "clueLink"):
        part = {d: (bundles.get(d) or {}).get(key, "") for d in state["days_todo"]}
        fixed = apply_hooks(fixed, part, state["days_todo"], key)
    redo = [d for d in state["days_todo"] if questions.get(d)]
    if redo:
        fixed = copy.deepcopy(fixed) if fixed is theme else fixed
        for d in fixed["days"]:
            if d["day"] in redo:
                d["dialogue"] = []
    # #971 2026-11-26: 요일 고르기·미션 단계가 요일 글을 고쳐 썼으면 작가 끝맺음 요약만 다시 맞춤
    # (설계 검토는 요일 글 전에만 봄 — r971-week3 wk2g6). 부분 다시 생성은 그대로
    # 단서가 바뀐 요일이 있을 때만(문제·자료만 바뀌면 요약은 그대로, r971-week3c)
    changed = state.get("rewritten_days") or [
        d for d in state["days_todo"] if (bundles.get(d) or {}).get("clue")
    ]
    if changed and not state.get("partial"):
        fixed = copy.deepcopy(fixed) if fixed is theme else fixed
        await redo_outro_recap(runtime.context, fixed)
    return {"theme": fixed} if fixed is not theme else {}


def after_missions(state: ThemeState) -> list[Send] | str:
    if state.get("failure"):
        return END
    return [
        Send(
            "generate_dialogue",
            {"day": d, "theme": state["theme"], "draft": state["drafts"][d]},
        )
        for d in state["days_todo"]
    ]


def after_fix_clues(state: ThemeState) -> str:
    return "plan_theme" if state.get("review_route") == "PLAN" else "review_story"


def after_fix_follow(state: ThemeState) -> list[Send] | str:
    """#971: 지문·다음 행동 칸을 고친 요일 미션부터 다시(고친 칸이 검사에 걸리면 줄거리부터)."""
    if state.get("review_route") == "PLAN":
        return "plan_theme"
    if state.get("review_route") == "REVIEW":  # 고쳐 쓰기 호출 실패 — 고치지 않고 글 검토로
        return "review_story"
    return mission_sends(state)


def after_review(state: ThemeState) -> list[Send] | str:
    route = state.get("review_route")
    if route == "AGAIN":
        return "review_story"
    if route == "PLAN":
        return "plan_theme"
    if route == "CLUE":
        return "fix_clues"
    if route == "FOLLOW":
        return "fix_follow"
    if route == "DAYS":
        return mission_sends(state)
    if route == "PASS":
        return "generate_images"
    return END  # FAIL


def after_dialogue(state: ThemeState) -> str:
    """#971 설계 v2(2026-11-25): 일반 생성은 마지막 글 검토(테마 전체를 한 번에)를 하지 않는다 —
    요일 글을 쓰기 전에 설계 검토, 쓴 뒤에 요일마다 요일 검토(pick_days)로 이미 봄. 부분 다시
    생성(#537)은 요일 검토를 거치지 않으므로 지금처럼 글 검토로 본다."""
    if state.get("failure"):
        return END
    final = state.get("partial") or get_settings().theme_final_review
    return "review_story" if final else "generate_images"


def after_images(state: ThemeState) -> str:
    """그림 설정이 없거나(그림 없음) 미션 그림이 끝내 실패하면 영상·움직임 없이 끝."""
    if state.get("failure") or not state.get("scene_images"):
        return END
    return "generate_videos"


@lru_cache
def build_graph() -> CompiledStateGraph:
    graph = StateGraph(ThemeState, context_schema=ThemeContext)
    graph.add_node("restore", logged("restore", restore))
    graph.add_node("retrieve", logged("retrieve", retrieve))
    graph.add_node("plan_theme", logged("plan_theme", plan_theme))
    graph.add_node("check_theme", logged("check_theme", check_theme_node))
    graph.add_node("fix_theme", logged("fix_theme", fix_theme))
    graph.add_node("pick_days", logged("pick_days", pick_days))
    graph.add_node("generate_mission", logged("generate_mission", generate_mission))
    graph.add_node("missions_done", logged("missions_done", missions_done))
    graph.add_node("generate_dialogue", logged("generate_dialogue", generate_dialogue))
    graph.add_node("review_story", logged("review_story", review_story))
    graph.add_node("fix_clues", logged("fix_clues", fix_clues))
    graph.add_node("fix_follow", logged("fix_follow", fix_follow))
    graph.add_node("generate_images", logged("generate_images", generate_images))
    graph.add_node("generate_videos", logged("generate_videos", generate_videos))
    graph.add_node("generate_motion", logged("generate_motion", generate_motion))

    graph.add_conditional_edges(START, start, ["restore", "retrieve"])
    graph.add_conditional_edges(
        "restore", after_restore, ["generate_mission", "generate_images", END]
    )
    graph.add_edge("retrieve", "plan_theme")
    graph.add_edge("plan_theme", "check_theme")
    graph.add_conditional_edges(
        "check_theme", after_check, ["fix_theme", "plan_theme", "pick_days", END]
    )
    graph.add_conditional_edges("pick_days", after_pick, ["generate_mission", "plan_theme", END])
    graph.add_edge("fix_theme", "check_theme")
    graph.add_edge("generate_mission", "missions_done")
    graph.add_conditional_edges("missions_done", after_missions, ["generate_dialogue", END])
    graph.add_conditional_edges(
        "generate_dialogue", after_dialogue, ["review_story", "generate_images", END]
    )
    graph.add_conditional_edges(
        "review_story",
        after_review,
        [
            "review_story",
            "fix_clues",
            "fix_follow",
            "plan_theme",
            "generate_mission",
            "generate_images",
            END,
        ],
    )
    graph.add_conditional_edges("fix_clues", after_fix_clues, ["plan_theme", "review_story"])
    graph.add_conditional_edges(
        "fix_follow", after_fix_follow, ["plan_theme", "generate_mission", "review_story"]
    )
    graph.add_conditional_edges("generate_images", after_images, ["generate_videos", END])
    graph.add_edge("generate_videos", "generate_motion")
    graph.add_edge("generate_motion", END)
    return graph.compile(name="theme_draft")
