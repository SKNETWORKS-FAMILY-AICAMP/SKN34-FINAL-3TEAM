"""generate_dialogue(요일마다 Send로 병렬). 실패한 요일만 사유를 넣어 다시(상한·마감).

끝내 실패하면 그 요일 대화는 빼고 warnings(DIALOGUE)에 남긴다(#437 기준안).
대화는 모델이 쓴다(#782 테마 짜임, 사용자 결정 2026-11-19). 첫 줄(오늘 온 까닭)만 코드 문장을
주인공의 말로 앞에 붙인다(#782 설계 v3, 사용자 결정 2026-11-21). 오늘 온 까닭(dayStep)·
그날 찾은 증거(discovery, 수사 날)·지문을 같이 읽자는 말(missionHook)은 재료로만 준다(단서는 미션
뒤 learning이 보여 줌).

#971: 부탁 날 약속 줄(ASK_PROMISE)과 그 코드 대신 문장(PROMISE_FALLBACK)·약속만 다시 만들기(글
검토 promiseDays·같은 주 약속 PROMISE_SAME)는 뺐다. 새 흐름(자유) 요일(사용자 결정 2026-11-24
"뼈대는 코드가, 흐름은 모델이")은 대화를 줄거리가 장면·문제와 함께 짜므로 먼저 그 대화를 검사하고,
걸리거나 비어 있을 때만(미션 단계가 문제 초안을 고쳤으면 비어 있음) 대화 고쳐 쓰기를 부른다. 첫 줄
코드 문장도 붙이지 않는다.
"""

from typing import Any

from langgraph.runtime import Runtime

from app.llm.base import LlmError, LlmUnavailable
from app.mission_draft.models import Draft
from app.theme_draft.checks import (
    DIALOGUE_FIT_IDS,
    check_dialogue,
    check_review,
    dialogue_lines,
    free_day,
    full_speakers,
    split_long_lines,
    theme_day,
    with_first_line,
)
from app.theme_draft.models import GeneratedDialogue, GeneratedDialogueFit
from app.theme_draft.nodes import DEADLINE_REASON, THEME_CALL_TYPE, ThemeContext, ThemeState, uniq


async def generate_dialogue(payload: dict[str, Any], runtime: Runtime[ThemeContext]) -> ThemeState:
    """payload: {day, theme, draft}. 그 요일의 dialogues·dialogue_omitted를 돌려준다."""
    ctx = runtime.context
    day, theme, draft = payload["day"], payload["theme"], payload["draft"]
    free = free_day(theme_day(theme, day))
    planned = [dict(x) for x in theme_day(theme, day).get("dialogue") or []] if free else []
    feedback: list[str] = []
    bad: list[str] = []
    fit_left = 1  # 대화 맞춤 확인에 걸려 대화만 다시 쓰는 횟수
    for attempt in range(ctx.settings.theme_max_regen + 1):
        if attempt and not ctx.can_regenerate():
            bad = [*bad, DEADLINE_REASON]
            break
        if planned and not attempt:
            out: dict = {"lines": planned}  # 줄거리가 짠 대화부터(모델 호출 없음)
        else:
            body = ctx.prompt.body
            # 사용자 결정 2026-11-27(#971): 대화 다시 쓰기도 작가 모델 — 같은 입력 비교에서
            # 대화 결함 luna 20 → terra 9, 작가 첫 대화 7 → luna가 다시 쓴 뒤 19
            generated = await ctx.plan_llm.generate(
                system=body.DIALOGUE_FREE_SYSTEM if free else body.DIALOGUE_SYSTEM,
                user=(
                    body.dialogue_free_user(theme, day, draft, ctx.grade, feedback)
                    if free
                    else body.dialogue_user(theme, day, draft, ctx.grade, feedback)
                ),
                output=GeneratedDialogue,
                call_type=THEME_CALL_TYPE,
                prompt_version=ctx.prompt.version,
                max_tokens=ctx.settings.theme_dialogue_max_tokens,
                deadline=ctx.deadline,
                timeout=ctx.settings.theme_llm_timeout,
                max_retries=ctx.settings.theme_llm_retries,
            )
            out = generated.data.model_dump()
        # 줄여 쓴 등장인물·그날 장소 사람 이름은 원래대로
        out = full_speakers(theme, out, day)
        # #782 설계 v3(사용자 결정 2026-11-21): 첫 줄은 코드가 쓴 오늘 온 까닭을 주인공의 말로
        # 상한을 넘으면 모델의 앞쪽 줄부터 지우고, 예전 저장본은 그 자리에서 코드 문장(v4 B2·B4)
        # #782 설계 v8: 두 말을 한 줄에 붙인 40자 넘는 줄은 문장 경계에서 나눔. 자유 요일은 첫 줄을
        # 붙이지 않음(with_first_line이 그대로 돌려줌)
        lines = split_long_lines(out.get("lines") or [], ctx.grade)
        out["lines"] = with_first_line(theme, day, lines, ctx.grade)
        bad = check_dialogue(
            theme, day, out, draft, ctx.grade, ctx.settings.followup_example_overlap_chars
        )
        if not bad:
            lines = dialogue_lines(out)
            fit = await dialogue_fit(ctx, theme, day, draft, lines)
            again = [r for r in fit if r.startswith(FIT_DIALOGUE)]
            last = attempt >= ctx.settings.theme_max_regen
            if again and fit_left and not last and ctx.can_regenerate():
                fit_left -= 1
                feedback = uniq([*feedback, *again])
                continue
            # 지문 쪽 문제·다시 써도 남은 대화 문제는 대화를 살리고 '확인 필요'(DIALOGUE)로
            return {"dialogues": {day: lines}, "dialogue_omitted": {day: fit}}
        feedback = uniq([*feedback, *bad])
    return {"dialogues": {day: None}, "dialogue_omitted": {day: bad}}


FIT_DIALOGUE = "DIALOGUE_FIT DIALOGUE"


async def dialogue_fit(
    ctx: ThemeContext, theme: dict[str, Any], day: str, draft: Draft, lines: list[dict]
) -> list[str]:
    """대화 맞춤 확인(#971 2026-11-26): 그 요일 대화·지문·단서가 서로, 지문·단서가 정답·특징 표와
    맞는지 검토 모델로 한 번 본다 → FAIL 사유('DIALOGUE_FIT DIALOGUE …'면 대화만 다시 쓸 사유,
    'DIALOGUE_FIT MATERIAL …'은 경고). 마감이 가까우면 건너뛰고, 호출이 실패하면 경고 하나."""
    if not ctx.can_regenerate():
        return []
    body = ctx.prompt.body
    try:
        generated = await ctx.review_llm.generate(
            system=body.DIALOGUE_FIT_SYSTEM,
            user=body.dialogue_fit_user(theme, day, draft, lines),
            output=GeneratedDialogueFit,
            call_type=THEME_CALL_TYPE,
            prompt_version=ctx.prompt.version,
            max_tokens=ctx.settings.theme_review_max_tokens,
            deadline=ctx.deadline,
            timeout=ctx.settings.theme_llm_timeout,
            max_retries=ctx.settings.theme_llm_retries,
        )
    except (LlmError, LlmUnavailable):
        return ["DIALOGUE_FIT 검토 호출이 실패해 대화·지문 맞춤을 확인하지 못함"]
    fails, _, _ = check_review(generated.data.model_dump(), DIALOGUE_FIT_IDS)
    return [f"DIALOGUE_FIT {x['id']} {x['reason']}" for x in fails]
