"""generate_mission(요일마다 Send로 병렬) + review_missions.

요일 하나의 흐름: 미션 초안 재사용 생성 → 코드 검사(기존 ai 검사 + 테마 몫)
→ 통과하면 검토 모델이 미션 검토(예시 답 완결·성취기준·자료·이야기 소재 STORY_LINK,
  STORY_LINK는 경고만)
→ 통과하면 그 요일 수사 연결 문장을 문제 소재에 맞게 고쳐 씀(fix_hook, #535 닫기, 결과는
  hook_fixes로 돌려주고 missions_done이 테마에 넣음)
→ 실패하면 그 요일만 사유를 넣어 다시(상한 theme_max_regen, 마감 확인).
검토가 예시 답 미완성(EXAMPLE_COMPLETE)으로만 실패하면 질문은 그대로 두고 예시 답만 고쳐 쓴 뒤
코드 검사·검토를 다시 한다(상한 theme_max_text_fix). 미션 전체를 새로 만들면 질문이 바뀌어 또
어긋나서(실측 2026-11-11 repo-*-5, 시도 단위 21번).
review_missions를 같은 요일 노드 안에서 도는 것은 다시 만들고 다시 검토하는 루프가
요일마다 독립이기 때문이다(다른 요일을 기다리지 않음).
줄거리를 다시 만들거나 글 검토가 요일을 다시 보낼 때도 이 노드를 거친다.
"""

import asyncio
import copy
from typing import Any

from langgraph.runtime import Runtime

from app.followup.leak_guard import _compact as leak_compact
from app.mission_draft.models import Draft, MissionDraftRequest
from app.theme_draft.checks import (
    ANSWER_ONE,
    CLUE_FREE_TYPES,
    DAY_TYPE,
    MISSION_REVIEW_IDS,
    check_mission,
    check_review,
    check_theme,
    clue_says,
    day_clue_avoid,
    free_day,
    hook_problems,
    repair_questions,
    set_text_at,
    theme_day,
)
from app.theme_draft.models import GeneratedExampleFix, GeneratedHookFixes, GeneratedMissionReview
from app.theme_draft.nodes import (
    DEADLINE_REASON,
    THEME_CALL_TYPE,
    ThemeContext,
    ThemeState,
    split_mission_feedback,
    uniq,
)
from app.theme_draft.nodes.plan import fix_fields


def mission_request(ctx: ThemeContext, day: str, previous: list[Any]) -> MissionDraftRequest:
    m = ctx.request.mission_for(DAY_TYPE[day])  # type: ignore[arg-type]
    return MissionDraftRequest(
        standards=m.standards,
        thinking_type=m.thinking_type,
        element_codes=m.element_codes,
        grade_min=ctx.request.grade_min,
        grade_max=ctx.request.grade_max,
        input_type=m.input_type,
        previous_failures=previous,
    )


async def review_mission(
    ctx: ThemeContext, day: str, request: MissionDraftRequest, draft: Draft, theme: dict[str, Any]
) -> tuple[list[str], list[str]]:
    """검토 모델의 미션 검토. (FAIL 사유, WARN 사유). 형식이 틀리면 FAIL로 본다.

    그날 장소·증거 발견 줄·수사 연결 문장을 함께 줘 문제 소재가 이야기와 이어지는지(STORY_LINK)도
    본다(#535). 정답은 넣지 않고, 그날 단서는 예시 답이 닿아야 할 결론으로 준다(#971 사용자 결정
    2026-11-25 — 자료가 못 받치면 MATERIAL로 가서 문제·자료를 묶음째 고쳐 씀).
    STORY_LINK는 FAIL이어도 미션을 다시 만들지 않고 경고로만 남긴다(사용자 결정 2026-11-15:
    관리자가 채택 화면 경고를 보고 사람이 확인)."""
    knowledge = (ctx.knowledge or {}).get(day)
    body = ctx.prompt.body
    generated = await ctx.review_llm.generate(
        system=body.MISSION_REVIEW_SYSTEM,
        user=body.mission_review_user(
            request,
            draft,
            ctx.grade,
            body.mission_target(theme),  # 시간 탐정은 대상이 '때'라 주지 않음(#634 ④)
            knowledge,
            body.story_brief(theme, day),
            in_hand=body.target_in_hand(theme),
            clue=day_clue(theme, day),
            avoid=day_clue_avoid(theme, day),
            may_use=clue_says(theme_day(theme, day)),
        ),
        output=GeneratedMissionReview,
        call_type=THEME_CALL_TYPE,
        prompt_version=ctx.prompt.version,
        max_tokens=ctx.settings.theme_review_max_tokens,
        deadline=ctx.deadline,
        timeout=ctx.settings.theme_llm_timeout,
        max_retries=ctx.settings.theme_llm_retries,
    )
    fails, warns, shape = check_review(generated.data.model_dump(), MISSION_REVIEW_IDS)
    reason = lambda x: f"MISSION_REVIEW {x['id']} {x['reason']}"  # noqa: E731
    # 글 실측(2026-11-13)에서 STORY_LINK FAIL로 미션을 다시 만들면 시간이 평균 +78초, 다른 항목
    # 실패도 늘어서
    # 경고만 남김(사용자 결정 2026-11-15). 응답 warnings(MISSION, 요일)에 그대로 실림
    advisory = [x for x in fails if x["id"] in WARN_ONLY_IDS]
    fails = [x for x in fails if x["id"] not in WARN_ONLY_IDS]
    return shape + [reason(x) for x in fails], [reason(x) for x in [*advisory, *warns]]


# 예시 답만 고쳐 쓰면 되는 사유: 검토 예시 답 미완성, 예시 답이 학년 상한보다 김(#782 테마 짜임)
EXAMPLE_ONLY = (
    "MISSION_REVIEW EXAMPLE_COMPLETE ",
    "EXAMPLE_LONG ",
    "EXAMPLE_REGISTER ",  # #971 테마 미션 말투(해요체)
    ANSWER_ONE
    + " ",  # 풀이 최종 답이 값 하나가 아님 — 판단은 예시 답으로, 최종 답은 값 하나로(#1134)
)
# 한 번 다시 만든 뒤에도 남으면 실패 대신 경고로 남기는 미션 검사 사유(#971 시키는 말 길이)
SOFT_MISSION = ("ASK_LONG ",)
# 미션 검토만 끝내 못 넘은 요일 표시(테마는 살리고 관리자가 그 요일 확인, #971)
MISSION_FLAG = "DAY_FLAG 미션을 다시 만들어도 검토를 통과하지 못해 확인 필요: "
# FAIL이어도 다시 만들지 않고 경고로만 남기는 미션 검토 항목(사용자 결정 2026-11-15)
WARN_ONLY_IDS = ("STORY_LINK",)


# 예시 답 고쳐 쓰기는 서술·논술·풀이만(고르기·순서·분류는 정답 키라 고쳐 쓰기로 못 고침, 점검 C16)
EXAMPLE_FIX_TYPES = ("NARRATIVE", "ESSAY", "SOLUTION_STEPS")


def only_example(bad: list[str], input_type: str = "NARRATIVE") -> bool:
    return (
        input_type in EXAMPLE_FIX_TYPES
        and bool(bad)
        and all(r.startswith(EXAMPLE_ONLY) for r in bad)
    )


def example_avoid(theme: dict[str, Any], day: str) -> list[str]:
    """예시 답 고쳐 쓰기에 주는 못 쓸 낱말 — 그날 단서가 말하는 값은 예시 답에 써도 됨(사용자 결정
    2026-11-27, check_mission과 같음)."""
    ok = clue_says(theme_day(theme, day))
    return [w for w in day_clue_avoid(theme, day) if w not in ok]


async def fix_example(
    ctx: ThemeContext,
    request: MissionDraftRequest,
    draft: Draft,
    reasons: list[str],
    clue: str | None = None,
    avoid: list[str] | None = None,
    may_use: list[str] | None = None,
) -> Draft:
    """질문·생각 열기 질문은 두고 예시 답(풀이면 최종 답도)만 고쳐 쓴다. clue가 있으면 그 결론
    쪽으로(#971: 단서를 몰라 '알 수 없다'로 물러나던 것)."""
    generated = await ctx.plan_llm.generate(  # 예시 답도 작가 모델(사용자 결정 2026-11-27)
        system=ctx.prompt.body.EXAMPLE_FIX_SYSTEM,
        user=ctx.prompt.body.example_fix_user(
            request, draft, ctx.grade, reasons, clue, avoid, may_use
        ),
        output=GeneratedExampleFix,
        call_type=THEME_CALL_TYPE,
        prompt_version=ctx.prompt.version,
        max_tokens=ctx.settings.theme_dialogue_max_tokens,
        deadline=ctx.deadline,
        timeout=ctx.settings.theme_llm_timeout,
        max_retries=ctx.settings.theme_llm_retries,
    )
    update: dict[str, Any] = {"example_answer": generated.data.exampleAnswer.strip()}
    final = (generated.data.finalAnswer or "").strip()
    if request.input_type == "SOLUTION_STEPS" and final and draft.answer_key is not None:
        update["answer_key"] = draft.answer_key.model_copy(update={"final_answer": final})
    return draft.model_copy(update=update)


async def generate_mission(payload: dict[str, Any], runtime: Runtime[ThemeContext]) -> ThemeState:
    """payload: {day, theme, seed}. 그 요일의 drafts·mission_failures·mission_warnings를 돌려준다.

    금요일 안내(guide)도 LLM이 만든 그대로 둔다(단서는 학생이 그날 미션을 마친 뒤 learning이
    보여 주므로 코드가 단서 목록을 넣지 않음, 사용자 결정 2026-11-11).
    """
    ctx = runtime.context
    day, theme = payload["day"], payload["theme"]
    feedback: list[str] = list(payload.get("seed") or [])
    bad: list[str] = []
    material_fix = ""  # #782 설계 v8: 이 요일에서 고친 지문(한 번만)
    question_fix, question_fixes = "", 0  # #971 새 흐름: 이 요일에서 고친 문제 초안
    bundle: dict[str, str] = {}  # #971 한 묶음: 함께 고친 단서·이어짐
    # #971: 마지막 판이 코드 검사는 통과하고 미션 검토에서만 걸렸는지(그 판이 지금 이야기로 만든 것)
    from_review = False
    free = free_day(theme_day(theme, day))
    if free and any(r.startswith(REGEN_NEW_QUESTION) for r in feedback) and ctx.can_regenerate():
        # 부분 다시 생성(#537): 같은 증거로 다른 문제를 짠 뒤 미션을 만듦
        if (done := await fix_question(ctx, day, theme, [REGEN_NEW_QUESTION])) is not None:
            theme, question_fix, material_fix = done
            bundle = bundle_of(theme, day)
        feedback = [r for r in feedback if not r.startswith(REGEN_NEW_QUESTION)]
    for attempt in range(ctx.settings.theme_max_regen + 1):
        if attempt and not ctx.can_regenerate():
            bad = [*bad, DEADLINE_REASON]
            break
        existing, theme_feedback = split_mission_feedback(feedback)
        request = mission_request(ctx, day, existing)
        # #971 미션 고르기(r971-s10 미션 단계 실패 4/5): 후보를 동시에 만들어 검사에 덜 걸린 것을
        # 고름(고쳐 쓰기는 같은 실수를 되풀이). 자유 요일은 문제 글을 줄거리 문제 초안으로 덮어씀 —
        # 미션은 채점 칸만 채우는 역할(QUESTION_DRAFT, 사용자 결정 2026-11-24 '가')
        made = await asyncio.gather(
            *(
                ctx.missions.generate(
                    request,
                    extra_user=ctx.prompt.body.mission_extra(
                        theme, day, ctx.grade, theme_feedback, (ctx.knowledge or {}).get(day)
                    ),
                    call_type=THEME_CALL_TYPE,
                    deadline=ctx.deadline,
                    timeout=ctx.settings.theme_llm_timeout,
                    question_max_chars=ctx.settings.theme_question_max_chars,
                )
                for _ in range(MISSION_CANDIDATES if free else 1)
            ),
            return_exceptions=True,
        )
        drafts = []
        for one in made:
            if isinstance(one, BaseException):
                continue
            candidate = one.draft
            if free:
                candidate = drop_visible_forbidden(with_plan_question(candidate, theme, day))
            drafts.append(candidate)
        if not drafts:
            raise next(x for x in made if isinstance(x, BaseException))
        draft = min(
            drafts,
            key=lambda c: len(
                check_mission(
                    theme,
                    request,
                    c,
                    ctx.grade,
                    ctx.settings.theme_question_max_chars,
                    ctx.settings.followup_example_overlap_chars,
                )
            ),
        )
        fixes = 0
        # 같은 질문에서 앞서 고쳐 쓰게 한 예시 답 사유도 함께 넘김(실측 2026-11-15 닫기 2차:
        # 고쳐 쓴 뒤 검토가 같은 결함을 다시 짚어 같은 미션이 3번 실패)
        example_reasons: list[str] = []
        while True:
            bad = check_mission(
                theme,
                request,
                draft,
                ctx.grade,
                ctx.settings.theme_question_max_chars,
                ctx.settings.followup_example_overlap_chars,
            )
            warns: list[str] = []
            from_review = False
            # #971: 시키는 말 길이(ASK_LONG)만 남으면 한 번만 다시 만들고 그 뒤는 실패 대신
            # 경고(읽기 쉬움 때문에 테마 전체를 버리지 않고 시간도 아낌, r971-c5 세 테마가 실패)
            last = attempt >= 1 or not ctx.can_regenerate()
            if last and bad and all(r.startswith(SOFT_MISSION) for r in bad):
                warns, bad = bad, []
            if not bad:
                bad, review_warns = await review_mission(ctx, day, request, draft, theme)
                warns = [*warns, *review_warns]
                from_review = bool(bad)
            if not bad:
                hook, warns = await fix_hook(ctx, day, theme, request, draft, warns)
                return {
                    "drafts": {day: draft},
                    "mission_failures": {day: []},
                    "mission_warnings": {day: warns},
                    "hook_fixes": {day: hook},
                    "material_fixes": {day: material_fix},
                    "question_fixes": {day: question_fix},
                    "bundle_fixes": {day: bundle},
                }
            if (
                only_example(bad, request.input_type)
                and fixes < ctx.settings.theme_max_text_fix
                and ctx.can_regenerate()
            ):
                example_reasons = uniq([*example_reasons, *bad])
                clue = day_clue(theme, day)
                draft = await fix_example(
                    ctx,
                    request,
                    draft,
                    example_reasons,
                    clue,
                    example_avoid(theme, day),
                    clue_says(theme_day(theme, day)),
                )
                fixes += 1
                continue
            break
        # #782 설계 v8: 검토가 지문 자체를 짚으면([지문]) 미션을 다시 만들어도 못 고침(지문은
        # 그대로 써야 함) → 그 요일 지문만 칸 고쳐 쓰기, 줄거리 검사에 새로 걸리지 않을 때만 씀
        # #971 새 흐름: 문제 초안 탓(번호·길이·답 수·성취기준·자료)이거나 두 번째 시도에도 걸리면
        # 미션을 다시 만들어도 같은 문제라 그날 문제 초안(과 증거 글)을 고쳐 쓰고 다시 만듦
        if (
            free
            # 예시 답 고쳐 쓰기를 상한까지 해도 남은 사유는 문제 탓(#1134: 질문이 값 둘을 물음)
            and (
                not only_example(bad, request.input_type)
                or fixes >= ctx.settings.theme_max_text_fix
            )
            and question_fixes < ctx.settings.theme_max_text_fix
            and ctx.can_regenerate()
            # 고친 문제로 다시 만들 시도가 남았을 때만(마지막 시도에서 고치면 미션 검토만 걸린
            # 요일이 '확인 필요' 대신 실패로 끝남 — r971-thu10 new4c 금)
            and attempt < ctx.settings.theme_max_regen
            and any(r.startswith(QUESTION_CODES) for r in bad)
        ):
            # 고쳐 쓰는 동안 다시 만들 시간이 다 지나면 고친 판을 받지 않음 — 지금 판(미션 검토만
            # 걸림)을 '확인 필요'로 남김(r971-week3i wk2g3 수: 고친 뒤 마감으로 테마 실패)
            done = await fix_question(ctx, day, theme, bad)
            if done is not None and ctx.can_regenerate():
                theme, question_fix, material_fix = done
                bundle = bundle_of(theme, day)
                question_fixes += 1
                from_review = False  # 이야기가 바뀌어 지금 판은 옛 문제로 만든 것
                continue
        tagged = [r for r in bad if MATERIAL_TAG in r]
        if (
            tagged
            and not material_fix
            and ctx.can_regenerate()
            and attempt < ctx.settings.theme_max_regen  # 위와 같음(남은 시도가 있을 때만)
        ):
            fixed = await fix_material(ctx, day, theme, tagged)
            if fixed is not None and ctx.can_regenerate():  # 위와 같음
                theme, material_fix = fixed
                from_review = False
                continue
        feedback = uniq([*feedback, *bad])
    if from_review:
        # #971 사용자 결정 2026-11-25: 다시 만들어도 미션 검토(검토 모델)만 못 넘으면 테마를
        # 버리지 않고 그 요일을 '확인 필요'로 남김(요일 고르기 DAY_FLAG와 같은 방식). 코드 검사
        # 실패는 그대로 실패(r971-s18 실패 2건이 모두 한 요일 문제 하나였음)
        left = [r for r in bad if r != DEADLINE_REASON]
        return {
            "drafts": {day: draft},
            "mission_failures": {day: []},
            "mission_warnings": {day: [MISSION_FLAG + " / ".join(left)[:400]]},
            "hook_fixes": {day: ""},
            "material_fixes": {day: material_fix},
            "question_fixes": {day: question_fix},
            "bundle_fixes": {day: bundle},
        }
    return {
        "drafts": {day: draft},
        "mission_failures": {day: bad},
        "mission_warnings": {day: []},
        "hook_fixes": {day: ""},
        "material_fixes": {day: material_fix},
        "question_fixes": {day: question_fix},
        "bundle_fixes": {day: bundle},
    }


# #971 자유 요일 미션 후보 수: luna 때 3(검사에 덜 걸린 것 고름, r971-s10), 작가 모델(terra)로
# 바꾼 뒤 1(사용자 결정 2026-11-27, 같은 입력 비교에서 terra 한 번이 luna보다 결함 43% 적음)
MISSION_CANDIDATES = 1


def with_plan_question(draft: Draft, theme: dict[str, Any], day: str) -> Draft:
    """자유 요일 미션의 문제 글을 줄거리 문제 초안 그대로로(미션은 채점 칸만, QUESTION_DRAFT)."""
    planned = str(theme_day(theme, day).get("question") or "")
    if not planned or planned == draft.question:
        return draft
    return draft.model_copy(update={"question": planned})


def drop_visible_forbidden(draft: Draft) -> Draft:
    """테마 미션 금지어 중 문제·안내·생각 열기 질문에 이미 보이는 것은 뺀다(학생이 이미 읽는 낱말은
    금지어일 수 없음 — 미션 초안 계약·검사는 그대로, 테마 미션만). 유출 검사와 같이 띄어쓰기·
    문장부호를 뺀 꼴로 견줌(r971-s10 hand3 금)."""
    seen = leak_compact(" ".join([draft.question, draft.guide or "", *draft.hints]))
    keep = [t for t in draft.forbidden_terms if t and leak_compact(t) not in seen]
    if len(keep) == len(draft.forbidden_terms):
        return draft
    return draft.model_copy(update={"forbidden_terms": keep})


def bundle_of(theme: dict[str, Any], day: str) -> dict[str, str]:
    """문제 초안을 고친 뒤 그날 단서·이어짐(묶음으로 함께 고쳐 씀, plan.bundle_targets)."""
    return {k: theme_day_text(theme, f"{day}.{k}") for k in ("clue", "clueLink")}


MATERIAL_TAG = "[지문]"
# #971 새 흐름: 문제 초안 자체를 고쳐야 하는 미션 사유(미션을 다시 만들어도 같은 문제)
QUESTION_CODES = (
    "NUMBERED_ASK",
    "QUESTION_LENGTH",
    "MATERIAL_ANSWER",
    "LEAK ANSWER_KEY",
    "ACT_NAME",
    "GRADE_MATH",
    "MISSION_REVIEW STANDARD_FIT",
    "MISSION_REVIEW MATERIAL",
    ANSWER_ONE,  # 예시 답 고쳐 쓰기로 못 고치면(질문이 값 둘을 물음) 문제 초안부터, #1134
)
# 부분 다시 생성(#537)에서 자유 요일 미션을 다시 만들 때 문제 초안부터 새로(regen.restore가
# 씨앗으로 넣음)
REGEN_NEW_QUESTION = (
    "REGEN_NEW_QUESTION 관리자가 이 요일 미션 다시 만들기를 골랐다 — 같은 증거로 다른 문제"
)


async def fix_question(
    ctx: ThemeContext, day: str, theme: dict[str, Any], reasons: list[str]
) -> tuple[dict[str, Any], str, str] | None:
    """#971 새 흐름: 그날 문제 초안과 증거 글을 함께 칸 고쳐 쓰기로 고친다. (고친 테마, 고친 문제
    초안, 고친 증거 글 — 바뀌지 않았으면 빈 값). 문제 초안이 그대로거나 줄거리 검사에 새로 걸리면
    None. 그날 대화는 마무리(missions_done)에서 비워 대화 단계가 새로 씀."""
    codes = {s.code for m in ctx.request.missions for s in m.standards}
    before = set(check_theme(theme, ctx.grade, codes))
    fixed = copy.deepcopy(theme)
    clean = [r.replace(MATERIAL_TAG, "").strip() for r in reasons]
    # r971-f5: 고쳐 쓰기가 그날 성취기준 문장을 몰라 STANDARD_FIT을 못 고침(hand3 화)
    clean += [
        f"그날 성취기준: {s.code} {s.statement} — 이 문장의 핵심 활동을 문제에서 빼지 않음"
        for m in ctx.request.missions
        if m.thinking_type == DAY_TYPE[day]
        for s in m.standards
    ]
    # r971-week3h wk2g6 월: 미션 검토가 '통이 쓰레기통인지' 밝히라 해서 시키는 말에 후보 값이
    # 들어가 CANDIDATE_NAME — 미션 검토·예시 답 고쳐 쓰기처럼(clueAvoid) 못 쓸 낱말을 줌. 그날 증언
    # 값(수사 날 지문에 들어가도 되는 값)은 미션 검사와 같이 뺌
    if avoid := day_clue_avoid(theme, day):
        clean.append(
            f"자료·시키는 말에는 {avoid}를 쓰지 않는다(후보 이름·후보를 가르는 값, 코드 검사 "
            "CANDIDATE_NAME·ANSWER_FACT) — 그 낱말 없이, 남은 후보 가운데 그 값으로만 이어지는 "
            "재료를 쓴다"
        )
    paths = (f"{day}.question", f"{day}.missionMaterial")
    if await fix_checked(ctx, fixed, paths, clean, before, codes):
        return None
    question = theme_day_text(fixed, f"{day}.question")
    if not question or question == theme_day_text(theme, f"{day}.question"):
        return None
    material = theme_day_text(fixed, f"{day}.missionMaterial")
    return (
        fixed,
        question,
        material if material != theme_day_text(theme, f"{day}.missionMaterial") else "",
    )


async def fix_material(
    ctx: ThemeContext, day: str, theme: dict[str, Any], reasons: list[str]
) -> tuple[dict[str, Any], str] | None:
    """미션 검토가 짚은 그 요일 지문(missionMaterial)만 칸 고쳐 쓰기로 고친다(#782 설계 v8).
    (고친 테마, 고친 지문). 바뀌지 않았거나 줄거리 검사에 새로 걸리면 None."""
    path = f"{day}.missionMaterial"
    codes = {s.code for m in ctx.request.missions for s in m.standards}
    before = set(check_theme(theme, ctx.grade, codes))
    fixed = copy.deepcopy(theme)
    clean = [r.replace(MATERIAL_TAG, "").strip() for r in reasons]
    if await fix_checked(ctx, fixed, (path,), clean, before, codes, repair=False):
        return None
    text = theme_day_text(fixed, path)
    if not text or text == theme_day_text(theme, path):
        return None
    return fixed, text


async def fix_checked(
    ctx: ThemeContext,
    fixed: dict[str, Any],
    paths: tuple[str, ...],
    reasons: list[str],
    before: set[str],
    codes: set[str],
    repair: bool = True,
) -> list[str]:
    """칸 고쳐 쓰기를 하고 줄거리 검사에 새로 걸린 사유를 돌려준다(없으면 빈 목록). 새로 걸리면
    버리기 전에 그 사유를 더해 한 번 더 고쳐 씀 — 검토가 짚은 것을 고친 판이 말투·길이 같은
    코드 검사로 통째로 버려져 '확인 필요'로 남던 것(r971-week3c~3e 약 30번, 사용자 결정
    2026-11-25 '그 부분만 앞뒤 이어지게 다시'). 두 번째 판도 걸리면 지금처럼 버림."""
    asks = reasons
    new: list[str] = []
    for _ in range(2):
        # 사용자 결정 2026-11-27(#971): 미션 단계 글은 작가 모델(terra)로 — luna 칸 고쳐 쓰기는
        # 한 번에 결함 0.33(작가 요일 다시 쓰기 0.15), 같은 입력 비교에서 예시 답 결함 28→16·
        # 대화 20→9
        await fix_fields(ctx, fixed, dict.fromkeys(paths, asks), llm=ctx.plan_llm)
        if repair:  # 고친 문제 초안이 자료를 말 바꿔 넣었으면 자료 원문 + 시키는 말로
            repair_questions(fixed)
        new = sorted(set(check_theme(fixed, ctx.grade, codes)) - before)
        if not new or not ctx.can_regenerate():
            break
        asks = [*reasons, *new]
    return new


STORY_LINK_WARN = "MISSION_REVIEW STORY_LINK "


async def fix_hook(
    ctx: ThemeContext,
    day: str,
    theme: dict[str, Any],
    request: MissionDraftRequest,
    draft: Draft,
    warns: list[str],
) -> tuple[str, list[str]]:
    """미션이 통과한 직후 그 요일 수사 연결 문장을 그날 문제 소재 낱말이 들어가게 고쳐 쓴다(#535
    닫기). (고친 문장, 미션 경고). 고치지 않으면 빈 문자열.

    미션은 다시 만들지 않는다. 수사 연결 문장은 줄거리 단계에서 미션보다 먼저 정해져 문제 소재와
    어긋날 수 있어서(실측 2026-11-13·15: 경고 없는 요일에서도 '발자국 자리'↔'포장 끈' 등).
    요일 노드 안에서 하므로 다른 요일 미션을 기다리지 않는다(닫기 2차는 모든 요일 미션 뒤 LLM 1번과
    다시 확인을 차례로 해 글 실측 평균이 284 → 460초로 늘었음, 닫기 3차).

    고친 문장이 줄거리 코드 검사(글자 수·후보 이름 등)에 걸리거나 그날 문제의 답·예시 답·단서
    결론을 미리 말하면(hook_problems) 원래 문장을 둔다. STORY_LINK 경고가 났던 요일은 고친 문장으로
    미션 검토를 다시 해 경고를 바꾸고, 다시 확인해도 남으면 경고로 남긴다(사용자 결정 2026-11-15
    경고만). 마감이 가까우면 건너뛴다.
    """
    if not ctx.can_regenerate() or free_day(theme_day(theme, day)):  # #971 새 흐름: 할 일 칸 없음
        return "", warns
    flagged = [w for w in warns if w.startswith(STORY_LINK_WARN)]
    body = ctx.prompt.body
    generated = await ctx.llm.generate(
        system=body.FIX_SYSTEM,
        user=body.hook_fix_user(theme, {day: (draft.question, flagged)}),
        output=GeneratedHookFixes,
        call_type=THEME_CALL_TYPE,
        prompt_version=ctx.prompt.version,
        max_tokens=ctx.settings.theme_dialogue_max_tokens,
        deadline=ctx.deadline,
        timeout=ctx.settings.theme_llm_timeout,
        max_retries=ctx.settings.theme_llm_retries,
    )
    path = f"{day}.missionHook"
    text = next((f.text.strip() for f in generated.data.fixes if f.path == path), "")
    if not text or text == theme_day_text(theme, path):
        return "", warns
    fixed = copy.deepcopy(theme)
    set_text_at(fixed, path, text)
    codes = {s.code for m in ctx.request.missions for s in m.standards}
    overlap = ctx.settings.followup_example_overlap_chars
    if check_theme(fixed, ctx.grade, codes) or hook_problems(fixed, day, text, draft, overlap):
        return "", warns
    if flagged:  # 경고가 났던 요일만 다시 확인
        _, again = await review_mission(ctx, day, request, draft, fixed)
        kept = [w for w in warns if not w.startswith(STORY_LINK_WARN)]
        warns = uniq([*kept, *[w for w in again if w.startswith(STORY_LINK_WARN)]])
    return text, warns


def apply_hooks(
    theme: dict[str, Any], hooks: dict[str, str], days: list[str], key: str = "missionHook"
) -> dict[str, Any]:
    """요일 노드가 고쳐 쓴 수사 연결 문장(key, #782 설계 v8부터 지문 missionMaterial도)을 테마에
    넣는다(이번에 만든 요일만, 빈 값은 그대로)."""
    todo = {d: hooks[d] for d in days if hooks.get(d)}
    if not todo:
        return theme
    fixed = copy.deepcopy(theme)
    for day, text in todo.items():
        set_text_at(fixed, f"{day}.{key}", text)
    return fixed


def day_clue(theme: dict[str, Any], day: str) -> str | None:
    """미션 검토·예시 답 고쳐 쓰기에 줄 그날 단서. 수학 날·새로 만들기 날은 단서가 문제 답과
    이어지지 않아 주지 않는다(#971 사용자 결정 2026-11-26·27 — r971-week3x wk2g6 수: 미션 검토가
    단서를 받쳐 줄 자료가 없다며 자료·단서를 고쳐 쓰게 해 정답과 어긋난 '창가'가 들어감)."""
    if DAY_TYPE.get(day) in CLUE_FREE_TYPES:
        return None
    return theme_day_text(theme, f"{day}.clue") or None


def theme_day_text(theme: dict[str, Any], path: str) -> str:
    day, _, key = path.partition(".")
    return str(next(d for d in theme["days"] if d["day"] == day).get(key) or "")
