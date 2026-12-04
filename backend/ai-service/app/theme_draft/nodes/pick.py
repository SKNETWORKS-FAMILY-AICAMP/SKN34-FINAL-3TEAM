"""#971 요일 고르기(사용자 결정 2026-11-24 "사람이 할일을 제일 줄여줄수있게", "검수는 혹시몰라서
할정도로"): 고쳐 쓰기는 같은 실수를 되풀이해 통과율이 오르지 않았다(r971-s6~s8 0/5, 실패 사유가
매번 다름). 요일 묶음을 여러 개 만들어 코드 검사 + 그 요일만 보는 검토로 통과한 것을 고른다.

- pick_days: 줄거리가 코드 검사를 통과한 뒤 각 자유 요일 첫 판을 요일 검토로 보고, 떨어진 요일만
  후보 CANDIDATES개를 새로 만들어 고른다(최대 ROUNDS번, 떨어진 사유를 넣어). 끝내 못 고르면
  가장 덜 걸린 후보를 두고 그 요일을 '확인 필요'(day_flags)로 표시한다 — 테마를 버리지 않음.
- choose_day: 마지막 글 검토가 짚은 요일 고쳐 쓰기(fix_follow)도 같은 방식으로 씀.

#971 설계 v2(2026-11-25): pick_days는 후보 여럿 고르기 대신 요일 검토(day_check — 한 주 전체를 읽고
그날만 네 기준, 사유마다 DAY/PLAN)로 본다. 그날 글 문제(DAY)는 그 요일만 한 번 다시 쓰고 다시 보며,
설계 문제(PLAN: 특징 표·빠지는 후보·증거 준 사람)는 요일에서 못 고치므로 뼈대부터 한 번 다시
(plan_redo). 끝내 남으면 DAY_FLAG(사용자 결정 2026-11-25, 테마는 살림). 실험 os3에서 요일만
고쳐서는 '남은 두 후보가 둘 다 6' 같은 설계 문제를 못 고쳤음.
"""

import asyncio
import copy
from typing import Any

from langgraph.runtime import Runtime

from app.llm.base import LlmError, LlmUnavailable
from app.theme_draft.checks import (
    DAY_CHECK_IDS,
    DAYS,
    REVIEW_IDS,
    check_review,
    check_theme,
    finalize_texts,
    frame_logic,
    free_day,
    theme_day,
)
from app.theme_draft.models import (
    GeneratedDayBundle,
    GeneratedDayCheck,
    GeneratedDayReview,
    GeneratedDaysFix,
)
from app.theme_draft.nodes import THEME_CALL_TYPE, ThemeContext, ThemeState
from app.theme_draft.nodes.plan import frame_review, repeat_days

CANDIDATES = 3  # 한 번에 만드는 요일 후보 수(기준안)
ROUNDS = 2  # 후보를 다시 만드는 횟수(기준안) — 70% 후보면 6개 중 하나가 통과할 확률 99%↑
BUNDLE_KEYS = tuple(GeneratedDayBundle.model_fields)
# #971 2026-11-26: 같은 핑계 되풀이(SOURCE_REPEAT) 요일만 함께 고쳐 쓰는 뼈대 칸(장소·단서 조건·
# 이끄는 곳은 늘 그대로 — 앞뒤 이어짐·정답 논리를 지킴)
SOURCE_KEYS = ("helper", "sourceKnows", "evidenceIdea", "evidence")


def mentions_day(reason: str, day: str) -> bool:
    return f" {day} " in f" {reason} " or f"{day}." in reason or f"'{day}'" in reason


async def day_review(ctx: ThemeContext, theme: dict[str, Any], day: str) -> list[str]:
    """그 요일 묶음만 보는 검토(글 검토와 같은 항목·기준). FAIL 사유 목록(빈 목록이면 통과)."""
    body = ctx.prompt.body
    generated = await ctx.review_llm.generate(
        system=body.DAY_REVIEW_SYSTEM,
        user=body.day_review_user(ctx.request, theme, day),
        output=GeneratedDayReview,
        call_type=THEME_CALL_TYPE,
        prompt_version=ctx.prompt.version,
        max_tokens=ctx.settings.theme_review_max_tokens,
        deadline=ctx.deadline,
        timeout=ctx.settings.theme_llm_timeout,
        max_retries=ctx.settings.theme_llm_retries,
    )
    fails, _, shape = check_review(generated.data.model_dump(), REVIEW_IDS)
    if shape:  # 형식이 틀린 판정은 통과로 봄(고르기를 막지 않음, 마지막 글 검토가 다시 봄)
        return []
    return [f"{x['id']} [{day!r}] {x.get('reason')}" for x in fails]


async def new_bundle(
    ctx: ThemeContext, theme: dict[str, Any], day: str, feedback: list[str]
) -> dict[str, Any]:
    body = ctx.prompt.body
    generated = await ctx.plan_llm.generate(  # #971 설계 v2: 요일 글 모델(theme_plan_model)
        system=body.DAY_SYSTEM,
        user=body.day_user(ctx.request, theme, day, [("DAY_REVIEW", feedback)]),
        output=GeneratedDayBundle,
        call_type=THEME_CALL_TYPE,
        prompt_version=ctx.prompt.version,
        max_tokens=ctx.settings.theme_plan_max_tokens,
        deadline=ctx.deadline,
        timeout=ctx.settings.theme_llm_timeout,
        max_retries=ctx.settings.theme_llm_retries,
    )
    return generated.data.model_dump()


def with_bundle(theme: dict[str, Any], day: str, bundle: dict[str, Any]) -> dict[str, Any]:
    trial = copy.deepcopy(theme)
    theme_day(trial, day).update(bundle)
    theme_day(trial, day)["dialogue"] = bundle.get("dialogue") or []
    finalize_texts(trial)
    return trial


async def choose_day(
    ctx: ThemeContext, theme: dict[str, Any], day: str, reasons: list[str]
) -> tuple[dict[str, Any] | None, list[str]]:
    """그 요일 후보를 만들어 코드 검사 + 요일 검토를 통과한 것을 고른다. (고른 묶음 칸, 남은 사유).
    끝내 통과한 후보가 없으면 가장 덜 걸린 후보와 그 사유(후보가 하나도 없으면 None)."""
    codes = {s.code for m in ctx.request.missions for s in m.standards}
    feedback = list(reasons)
    best: tuple[dict[str, Any] | None, list[str]] = (None, list(reasons))
    for _ in range(ROUNDS):
        if not ctx.can_regenerate():
            break
        made = await asyncio.gather(
            *(new_bundle(ctx, theme, day, feedback) for _ in range(CANDIDATES)),
            return_exceptions=True,
        )
        passed: list[tuple[dict[str, Any], dict[str, Any]]] = []
        round_reasons: list[str] = []
        for bundle in made:
            if isinstance(bundle, BaseException):
                if isinstance(bundle, (LlmError, LlmUnavailable)):
                    continue
                raise bundle
            trial = with_bundle(theme, day, bundle)
            code = [r for r in check_theme(trial, ctx.grade, codes) if mentions_day(r, day)]
            chosen = {k: theme_day(trial, day).get(k) for k in BUNDLE_KEYS}
            if code:
                round_reasons += code
                if best[0] is None or len(code) < len(best[1]):
                    best = (chosen, code)
                continue
            passed.append((chosen, trial))
        reviews = await asyncio.gather(*(day_review(ctx, trial, day) for _, trial in passed))
        for (chosen, _), review in zip(passed, reviews, strict=True):
            if not review:
                return chosen, []
            round_reasons += review
            if best[0] is None or len(review) < len(best[1]):
                best = (chosen, review)
        feedback = list(dict.fromkeys([*reasons, *round_reasons]))
    return best


async def day_check(
    ctx: ThemeContext, theme: dict[str, Any], day: str
) -> tuple[list[str], list[str]]:
    """요일 검토(#971 설계 v2): 한 주 전체를 읽고 그날만 네 기준. (그날 글 사유, 설계 사유).
    형식이 틀린 판정은 통과로 봄."""
    body = ctx.prompt.body
    generated = await ctx.review_llm.generate(
        system=body.DAY_CHECK_SYSTEM,
        user=body.day_check_user(ctx.request, theme, day),
        output=GeneratedDayCheck,
        call_type=THEME_CALL_TYPE,
        prompt_version=ctx.prompt.version,
        max_tokens=ctx.settings.theme_review_max_tokens,
        deadline=ctx.deadline,
        timeout=ctx.settings.theme_llm_timeout,
        max_retries=ctx.settings.theme_llm_retries,
    )
    fails, _, shape = check_review(generated.data.model_dump(), DAY_CHECK_IDS)
    if shape:
        return [], []
    text = lambda x: f"DAY_CHECK {x['id']} [{day!r}] {x.get('reason')}"  # noqa: E731
    return (
        [text(x) for x in fails if x.get("level") != "PLAN"],
        [text(x) for x in fails if x.get("level") == "PLAN"],
    )


async def fix_days(
    ctx: ThemeContext,
    theme: dict[str, Any],
    reasons: dict[str, list[str]],
    source_days: frozenset[str] = frozenset(),
) -> dict[str, tuple[dict[str, Any] | None, list[str]]]:
    """#971 작가 한 명: 걸린 요일들을 같은 작가가 한 주 전체를 보며 한 호출로 고쳐 쓰고, 요일마다
    코드 검사·요일 검토. {요일: (채택할 묶음, 남은 사유)}. 새 판이 코드 검사에 걸리거나 만들지
    못하면 옛 판을 두고 사유를 그대로 돌려줌(요일을 따로 동시에 다시 쓰면 서로의 새 글을
    못 보고 같은
    실수를 되풀이했음, r971-v3)."""
    keep: dict[str, tuple[dict[str, Any] | None, list[str]]] = {
        d: (None, list(r)) for d, r in reasons.items()
    }
    if not ctx.can_regenerate():
        return keep
    codes = {s.code for m in ctx.request.missions for s in m.standards}
    trial = copy.deepcopy(theme)
    written: dict[str, None] = {}
    asks = reasons
    for attempt in range(2):
        done = await write_days(ctx, theme if not attempt else trial, trial, asks, source_days)
        if done is None:
            if not attempt:
                return keep
            break
        written |= dict.fromkeys(done)
        # 뼈대 칸을 바꾼 요일은 뼈대 검사(모르는 까닭 빔·기록 날 상한·이끄는 곳)도 다시 — 고치기
        # 전부터 남은 뼈대 사유(PLAN_FLAG)는 빼고 새로 생긴 것만
        new_frame = set(frame_logic(trial)) - set(frame_logic(theme))
        left_code = [*check_theme(trial, ctx.grade, codes), *new_frame]
        bad_code = {d for d in written if [r for r in left_code if mentions_day(r, d)]}
        if not bad_code or attempt or not ctx.can_regenerate():
            break
        # 코드 검사에 걸린 요일만 그 사유를 더해 한 번 더(r971-week3d·3e CLUE_EARLY·STORY_FEATURE로
        # 버려져 같은 핑계가 남음, 사용자 결정 2026-11-25 '그 부분만 다시')
        asks = {d: [*reasons[d], *[r for r in left_code if mentions_day(r, d)]] for d in bad_code}
    checks = [d for d in written if d not in bad_code]
    results = await asyncio.gather(*(day_check(ctx, trial, d) for d in checks))
    out = dict(keep)
    for d, (day_left, plan_left) in zip(checks, results, strict=True):
        keys = (*BUNDLE_KEYS, *SOURCE_KEYS) if d in source_days else BUNDLE_KEYS
        out[d] = ({k: theme_day(trial, d).get(k) for k in keys}, [*day_left, *plan_left])
    return out


async def write_days(
    ctx: ThemeContext,
    shown: dict[str, Any],
    trial: dict[str, Any],
    reasons: dict[str, list[str]],
    source_days: frozenset[str],
) -> list[str] | None:
    """작가가 걸린 요일을 한 호출로 고쳐 쓰고 trial에 넣는다. 고쳐 쓴 요일(호출 실패면 None)."""
    body = ctx.prompt.body
    try:
        made = await ctx.plan_llm.generate(
            system=body.DAYS_FIX_SYSTEM,
            user=body.days_fix_user(ctx.request, shown, reasons),
            output=GeneratedDaysFix,
            call_type=THEME_CALL_TYPE,
            prompt_version=ctx.prompt.version,
            max_tokens=ctx.settings.theme_plan_max_tokens,
            deadline=ctx.deadline,
            timeout=ctx.settings.theme_llm_timeout,
            max_retries=ctx.settings.theme_llm_retries,
        )
    except (LlmError, LlmUnavailable):
        return None
    done: list[str] = []
    for item in made.data.days:
        if item.day in reasons:
            bundle = item.model_dump(exclude={"day", *SOURCE_KEYS})
            if item.day in source_days:  # 같은 핑계로 걸린 요일만 뼈대 세 칸도 받음
                full = item.model_dump()
                bundle |= {k: full[k] for k in SOURCE_KEYS if full.get(k) is not None}
            theme_day(trial, item.day).update(bundle)
            done.append(item.day)
    finalize_texts(trial)
    return done


async def pick_days(state: ThemeState, runtime: Runtime[ThemeContext]) -> ThemeState:
    """각 자유 요일을 요일 검토로 보고, 설계 문제면 뼈대부터 한 번, 그날 글 문제면 그 요일만 한
    번."""
    ctx = runtime.context
    theme = state.get("theme")
    if state.get("partial") or not theme:
        return {"pick_route": ""}
    days = [d for d in DAYS if free_day(theme_day(theme, d))]
    if not days:
        return {"pick_route": ""}
    first = await asyncio.gather(*(day_check(ctx, theme, d) for d in days))
    plan_reasons = [r for _, plan in first for r in plan]
    if plan_reasons and not state.get("plan_redo") and ctx.can_regenerate():
        return {
            "plan_feedback": [*(state.get("plan_feedback") or []), ("DAY_CHECK", plan_reasons)],
            "plan_redo": 1,
            "plan_attempts": 0,
            "pick_route": "PLAN",
        }
    bad = {d: [*mine, *plan] for d, (mine, plan) in zip(days, first, strict=True) if mine or plan}
    # #971 2026-11-26: 설계 검토가 짚은 같은 핑계 되풀이 요일도 이 고쳐 쓰기에서 함께(그 요일만)
    repeat = {d: rs for d, rs in (state.get("source_repeat") or {}).items() if d in days}
    for d, rs in repeat.items():
        bad[d] = [*bad.get(d, []), *rs]
    if not bad:
        return {"day_flags": [], "pick_route": "", "rewritten_days": []}
    fixed = copy.deepcopy(theme)
    done = await fix_days(ctx, theme, bad, frozenset(repeat))
    flags = []
    rewritten = []
    for day, (bundle, left) in done.items():
        if bundle:
            if bundle.get("clue") != theme_day(fixed, day).get("clue"):
                rewritten.append(day)  # 끝맺음 요약은 단서가 바뀐 요일만 보고 다시 맞춤
            theme_day(fixed, day).update(bundle)
        if left:
            flags.append(
                {
                    "stage": "REVIEW",
                    "item": f"DAY_FLAG {day}",
                    "reason": "요일 검토를 다시 써도 통과하지 못해 확인 필요: "
                    + " / ".join(left)[:400],
                }
            )
    finalize_texts(fixed)
    # 같은 핑계를 고친 뒤 설계 검토로 되풀이만 한 번 더 봄(남으면 그 요일 '확인 필요')
    if [d for d in repeat if d in rewritten] and ctx.can_regenerate():
        flagged = {f["item"] for f in flags}
        again = repeat_days(await frame_review(ctx, fixed))
        for day, rs in again.items():
            if f"DAY_FLAG {day}" not in flagged:
                flags.append(
                    {
                        "stage": "REVIEW",
                        "item": f"DAY_FLAG {day}",
                        "reason": "같은 핑계를 고쳐 써도 남아 확인 필요: " + " / ".join(rs)[:400],
                    }
                )
    return {"theme": fixed, "day_flags": flags, "pick_route": "", "rewritten_days": rewritten}
