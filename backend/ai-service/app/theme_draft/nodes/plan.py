"""retrieve(자리) → plan_theme(줄거리 생성, rulesOut은 코드가 표에서 채움) → check_theme(코드 검사).

실패하면 사유를 넣어 다시 만든다(상한·마감). 사유가 모두 칸 하나만 고치면 되는 것(글자 수·증거
발견 줄의 단서 값·후보 이름·배정과 다른 증거 종류)이면 줄거리 전체 대신 fix_theme이 그 칸만 고쳐
쓰고 다시 검사한다
(상한 theme_max_text_fix, 넘으면 줄거리 다시 생성). 줄거리를 새로 만들면 다른 칸이 새로 틀리고
한 번에 130~170초가 걸려서(실측 2026-11-11 repo-*-4).
"""

import asyncio
import copy
from typing import Any

from langgraph.runtime import Runtime

from app.llm.base import LlmError, LlmUnavailable
from app.theme_draft.checks import (
    DAY_TYPE,
    DAYS,
    FRAME_REVIEW_IDS,
    FREE,
    NEXT_KO,
    apply_evidence_plan,
    apply_facts,
    check_review,
    check_theme,
    clear_off_captions,
    clue_template,
    create_story,
    day_step_text,
    evidence_plan_problems,
    fill_rules_out,
    finalize_texts,
    fit_evidence_plan,
    fit_media,
    fix_targets,
    frame_logic,
    free_day,
    is_story,
    narration_problems,
    normalize_sound_target,
    plan_slot,
    refill_rules_out,
    refit_ways,
    repair_hints,
    repair_logic,
    set_text_at,
    theme_day,
)
from app.theme_draft.families import story_type
from app.theme_draft.models import (
    GeneratedCuts,
    GeneratedDayBundle,
    GeneratedFixes,
    GeneratedFrameReview,
    GeneratedWeek,
    assemble_theme,
    split_week,
)
from app.theme_draft.nodes import DEADLINE_REASON, THEME_CALL_TYPE, ThemeContext, ThemeState

# #971 설계 v2(2026-11-25): 뼈대 검사(코드 frame_logic + 설계 검토)에 걸리면 뼈대만 다시 짜는 횟수.
# 요일 글을 쓰기 전이라 뼈대 한 번(호출 1~2번)만 더 듦. r971-v3에서 2번이면 terra 뼈대(약 120초)를
# 여러 번 써 최대 1172초(마감 900초 넘음) → 1번(기준안)
FRAME_REDO = 1
TYPE_DAY = {t: d for d, t in DAY_TYPE.items()}


def narrow_request(ctx: ThemeContext, chosen: dict[str, Any]) -> None:
    """#971(사용자 결정 2026-11-25): 성취기준 후보를 받은 요일(choose_standard)을 작가가 고른 코드
    하나로 좁힌다. 뒤 단계(미션·검토·대화·응답)는 좁힌 요청만 봄. 후보에 없는 코드면 첫 후보."""
    missions = []
    for m in ctx.request.missions:
        if m.choose_standard and len(m.standards) > 1:
            code = chosen.get(TYPE_DAY[m.thinking_type])
            keep = [s for s in m.standards if s.code == code] or m.standards[:1]
            m = m.model_copy(update={"standards": keep, "choose_standard": False})
        missions.append(m)
    ctx.request = ctx.request.model_copy(update={"missions": missions})


SOURCE_REPEAT = "FRAME_REVIEW SOURCE_REPEAT"


def repeat_days(reasons: list[str]) -> dict[str, list[str]]:
    """SOURCE_REPEAT 사유를 걸린 요일별로({요일: [사유]})."""
    out: dict[str, list[str]] = {}
    for r in reasons:
        if r.startswith(SOURCE_REPEAT):
            for day in r.split()[2:7]:
                if day in DAYS:
                    out.setdefault(day, []).append(r)
    return out


async def frame_review(ctx: ThemeContext, frame: dict[str, Any]) -> list[str]:
    """한 주 설계 검토(뼈대만). FAIL 사유 목록(형식이 틀리면 통과로 봄 — 요일 검토가 다시 봄)."""
    body = ctx.prompt.body
    generated = await ctx.review_llm.generate(
        system=body.FRAME_REVIEW_SYSTEM,
        user=body.frame_review_user(ctx.request, frame),
        output=GeneratedFrameReview,
        call_type=THEME_CALL_TYPE,
        prompt_version=ctx.prompt.version,
        max_tokens=ctx.settings.theme_review_max_tokens,
        deadline=ctx.deadline,
        timeout=ctx.settings.theme_llm_timeout,
        max_retries=ctx.settings.theme_llm_retries,
    )
    fails, _, shape = check_review(generated.data.model_dump(), FRAME_REVIEW_IDS)
    if shape:
        return []
    return [
        f"FRAME_REVIEW {x['id']} {' '.join(x.get('days') or [])} {x.get('reason')}".replace(
            "  ", " "
        )
        for x in fails
    ]


async def retrieve(state: ThemeState, runtime: Runtime[ThemeContext]) -> ThemeState:
    """지식 검색 자리(#470). 기능 스위치가 꺼져 있으면 요청의 성취기준으로 지금 틀대로 동작한다."""
    if runtime.context.settings.theme_knowledge_enabled:
        # #470에서 주제 → 유형별 성취기준 후보·근거 조각 검색을 붙인다. 그 전에는 켜도 동작이 같다.
        pass
    return {}


# #782 설계 v9: 줄거리를 다시 만들 때 모델이 요일만 내고 위 칸을 비우면 REQUIRED로 끝남(6차 way4b
# 마지막 다시 생성 'REQUIRED title·world·styleNote·outfit·intro·outro'). 앞 판 값으로 채운다 —
# 시작·종료 이야기는 찾는 대상과 등장인물이 같을 때만(이야기 속 사람·대상이 맞아야 함)
KEEP_ALWAYS = ("title", "world", "styleNote", "outfit")
KEEP_SAME_CAST = ("intro", "outro", "bigQuestion")


def keep_filled(theme: dict, previous: dict | None) -> list[str]:
    """새 줄거리에서 빈 위 칸을 앞 판 값으로 채우고 채운 칸 이름을 돌려준다."""
    if not previous:
        return []

    def cast(t: dict) -> tuple:
        names = tuple(sorted(str(c.get("name") or "") for c in t.get("characters") or []))
        return str(t.get("target") or ""), names

    # 앞 판의 보는 시작·종료 이야기는 코드가 규칙 문장·단서 정리를 붙인 글이라 모델 몫(내부 칸)으로
    source = {"intro": "introStory", "outro": "outroStory"}
    keys = KEEP_ALWAYS + (KEEP_SAME_CAST if cast(theme) == cast(previous) else ())
    filled = []
    for k in keys:
        old = str(previous.get(source.get(k, k)) or previous.get(k) or "").strip()
        if not str(theme.get(k) or "").strip() and old:
            theme[k] = old
            filled.append(k)
    return filled


async def plan_theme(state: ThemeState, runtime: Runtime[ThemeContext]) -> ThemeState:
    ctx = runtime.context
    # #971 역할 나누기(사용자 결정 2026-11-24): ① 이야기 뼈대 → ② 요일 묶음(요일마다, 동시에) +
    # ③ 영상 콘티(동시에). 합친 결과는 지금 줄거리 모양(GeneratedTheme) 그대로
    body = ctx.prompt.body
    feedback = state.get("plan_feedback") or []

    async def call(system: str, user: str, output: type, writer: Any = None) -> Any:
        return await (writer or ctx.llm).generate(
            system=system,
            user=user,
            output=output,
            call_type=THEME_CALL_TYPE,
            prompt_version=ctx.prompt.version,
            max_tokens=ctx.settings.theme_plan_max_tokens,
            deadline=ctx.deadline,
            timeout=ctx.settings.theme_llm_timeout,
            max_retries=ctx.settings.theme_llm_retries,
        )

    async def make_week(notes: list[tuple[str, list[str]]]) -> tuple[dict, dict[str, dict]]:
        """#971 작가 한 명(사용자 결정 2026-11-25): 줄거리 전체를 아는 작가가 한 주(뼈대 + 다섯 요일
        글)를 한 호출로 씀. 요일을 따로 쓰면 요일 글이 뼈대를 바꾸거나 빠뜨렸음(r971-v3)."""
        made = (
            await call(
                body.AUTHOR_SYSTEM,
                body.author_user(ctx.request, notes),
                GeneratedWeek,
                ctx.plan_llm,
            )
        ).data.model_dump()
        narrow_request(ctx, {d.get("day"): d.get("standardCode") for d in made.get("days") or []})
        frame_part, bundle_part = split_week(made)
        if tuple(d.get("day") for d in frame_part.get("days") or []) != DAYS:
            seen = {d.get("day") for d in frame_part.get("days") or []}
            frame_part["days"] = [d for d in frame_part.get("days") or [] if d.get("day") in seen]
        return frame_part, bundle_part

    def cut_call(of: dict) -> Any:
        return call(body.CUT_SYSTEM, body.cut_user(ctx.request, of), GeneratedCuts)

    # #971 설계 v2: 코드 검사(frame_logic) 먼저, 통과하면 설계 검토(콘티와 동시에). 걸리면 사유와
    # 함께 작가가 한 주를 다시(FRAME_REDO번), 끝내 남으면 경고(PLAN_FLAG)로 두고 진행
    frame, bundles = await make_week(feedback)
    frame_left: list[str] = []
    cut_result: Any = None
    for redo in range(FRAME_REDO + 1):
        cut_result = None
        frame_left = frame_logic(frame)
        if not frame_left:
            frame_left, cut_result = await asyncio.gather(frame_review(ctx, frame), cut_call(frame))
        # #971 2026-11-26: 같은 핑계 되풀이(SOURCE_REPEAT)만 남으면 한 주를 다시 쓰지 않고 요일
        # 고르기에서 걸린 요일만 고쳐 씀(한 주 다시 쓰기는 작가 호출 145~212초, r971-week3)
        structural = [r for r in frame_left if not r.startswith(SOURCE_REPEAT)]
        if not structural or redo == FRAME_REDO or not ctx.can_regenerate():
            break
        frame, bundles = await make_week([*feedback, ("FRAME_CHECK", frame_left)])
    if cut_result is None:
        cut_result = await cut_call(frame)
    cuts = cut_result.data.model_dump()
    generated = assemble_theme(frame, bundles, cuts)
    ideas = {d["day"]: d for d in frame.get("days") or []}
    theme = fill_rules_out(generated.model_dump())
    for d in theme.get("days") or []:  # 뭉치가 모을 증거 한 줄·모르는 까닭(내부 칸, 검토 재료)
        d["evidenceIdea"] = (ideas.get(d.get("day")) or {}).get("evidenceIdea") or ""
        d["sourceKnows"] = (ideas.get(d.get("day")) or {}).get("sourceKnows") or ""
        d["leadsTo"] = (ideas.get(d.get("day")) or {}).get("leadsTo") or ""
    keep_filled(theme, state.get("theme"))
    clear_off_captions(theme)  # #779: 자막 없는 컷(6컷 틀)은 코드가 비움
    # 줄거리 종류(#634): 주제가 learning 씨앗이면 코드가 주제에서 읽은 값(모델이 다른 종류를
    # 고르지 못하게), 관리자 자유 글이면 모델 값. 검사·칸 고쳐 쓰기·그림이 이 값으로 규칙을 고름
    if seeded := ctx.prompt.body.seed_story_type(ctx.request):
        theme["storyType"] = seeded
    # 갈래(#782 기준안 — 확인 전): 주제 글에 갈래가 있으면 그 값(목록 밖이면 None), 소리 탐정은
    # 코드가 고른 후보 범주, 없으면 모델 값(덮어쓴 종류의 목록 밖이면 None)
    theme["branch"] = ctx.prompt.body.branch_for(ctx.request, theme)
    # #782 설계 v4: 소리 탐정 대상 글의 '밤마다'를 '밤에'로(관리자 자유 글·예전 씨앗)
    normalize_sound_target(theme)
    # LLM이 쓴 종료 이야기는 마무리 장면(내부 칸 outroStory). 앞 정리는 작가 칸 outroRecap(#971
    # 자유도), 길거나 정답 이름이 없으면 코드가 표로 계산한 정리(finalize_texts → compose_outro)
    theme["outroStory"] = theme.get("outro") or ""
    theme["outroRecap"] = frame.get("outroRecap") or ""  # 작가 정리(#971 자유도)
    # 시작 이야기 끝에 규칙 문장을 코드가 붙이는 종류(#634 ④ 시간 탐정 마을 규칙): 모델 몫은 내부 칸
    # introStory, 학생이 보는 intro는 finalize_texts가 합침
    if story_type(theme).intro_notes:
        theme["introStory"] = theme.get("intro") or ""
    # #971 새 흐름(사용자 결정 2026-11-24): 증거 종류 배정(#535 evidencePlan)은 넣지 않음 — 증거
    # 종류는 그날 장면에 맞게 모델이 고름(배정과 다르면 CLUE_EVIDENCE로 실패하던 것, r971-d5 hand3)
    # 요일 성취기준 코드(내부 칸, 그래프 성취기준 규칙·다음 행동 종류가 봄)
    theme["dayFrames"] = ctx.prompt.body.day_frames_for(ctx.request)
    # #971: 학년(내부 칸) — 지문 글자 수 상한이 학년별(checks.MATERIAL_MAX)
    theme["grade"] = ctx.grade
    # 사실표 종류의 후보 4개·정답(내부 칸, 코드가 정함 — SAME_KIND가 봄, #634 ⑤ 소리 탐정에서
    # #782 사실표 종류 전부로)
    if plan := ctx.prompt.body.candidate_plan_for(ctx.request):
        theme["candidatePlan"] = plan
    # #971 새 흐름: 요일 방식·다음 행동을 코드가 정하지 않고 모든 요일을 자유(FREE)로 표시 — 이어
    # 가기·수사 전용 검사가 꺼지고 줄거리가 쓴 문제 초안·대화를 검사함
    for d in theme.get("days") or []:
        d["missionWay"] = FREE
        # r971-g5 new6b: 새 흐름에 없는 칸(오늘 온 까닭·할 일)을 모델이 써 넣어 그 검사(SELF_NAME·
        # DAY_STEP_MADE)로 테마가 실패함 — 비워 둠(대화가 첫 줄부터, 문제 초안이 할 일)
        d["dayStep"] = ""
        d["missionHook"] = ""
    if tuple(d.get("day") for d in theme.get("days") or []) != DAYS:
        # 요일을 다 내지 않은 줄거리(#782 작은 생성: 조건을 맞출 수 없으면 모델이 빈 줄거리를 냄)는
        # 코드 수리가 없는 요일을 찾다 멈추므로 건너뛰고 check_theme(DAYS)이 다시 생성하게 함
        return {
            "theme": theme,
            "plan_attempts": state.get("plan_attempts", 0) + 1,
            "fix_attempts": 0,
        }
    targets = code_adjust(theme)
    if targets and ctx.can_regenerate():
        # 코드가 배정·조건을 고친 칸만 고쳐 씀(요일마다 LLM 1번, 바뀐 것이 있을 때만).
        # 결과는 check_theme이 봄
        apply_evidence_plan(theme)
        await fix_fields(ctx, theme, targets)
    finalize_texts(theme)
    return {
        "theme": theme,
        "plan_attempts": state.get("plan_attempts", 0) + 1,
        "fix_attempts": 0,
        "plan_flags": [
            {"stage": "REVIEW", "item": "PLAN_FLAG", "reason": "한 주 설계 확인 필요: " + r[:400]}
            for r in frame_left
            if not r.startswith(SOURCE_REPEAT)
        ],
        "source_repeat": repeat_days(frame_left),
    }


OUTRO_RECAP_TONE = (
    "NARRATION_MIX outroRecap 정리 말투가 바로 뒤에 붙는 마무리 장면 말투와 다름 — 장면과 같은 "
    "말투로(내용은 그대로)"
)
OUTRO_RECAP_REDO = (
    "OUTRO_RECAP 요일 글을 고쳐 써서 정리를 지금 요일 증거·단서에 맞게 다시 씀(요일에 없는 "
    "증거·인물을 쓰지 않음)"
)


async def redo_outro_recap(ctx: ThemeContext, theme: dict) -> None:
    """#971 2026-11-26: 요일 글을 고쳐 쓴 뒤 작가 끝맺음 요약(outroRecap)만 다시 맞춘다(r971-week3
    wk2g6 요약에 요일에 없던 '생태 관찰 영상' — 설계 검토는 요일 글 전에만 봄). 작가 요약이
    없거나 호출이 실패하면 그대로(compose_outro가 코드 정리로 대신함)."""
    if not str(theme.get("outroRecap") or "").strip() or not ctx.can_regenerate():
        return
    try:
        # 작가와 같은 모델로(생성 모델이 쓰면 요일을 늘어놓는 꼴이 많았음, r971-week3c)
        await fix_fields(ctx, theme, {"outroRecap": [OUTRO_RECAP_REDO]}, llm=ctx.plan_llm)
        finalize_texts(theme)
        # D1(사용자 결정 2026-11-27): 이 뒤로 말투 검사가 다시 돌지 않음 — 정리가 마무리 장면과
        # 말투가 다르면 정리만 한 번 더, 그래도 다르면 코드 정리(장면 말투에 맞춤)로
        if outro_mix(theme) and ctx.can_regenerate():
            await fix_fields(ctx, theme, {"outroRecap": [OUTRO_RECAP_TONE]}, llm=ctx.plan_llm)
        # 11-29: 다시 맞춘 정리를 아무도 보지 않아 단서를 바꿔 말함(4m·4n 끝 이야기 지적 5테마
        # 모두 요일을 다시 쓴 테마, 4n wk2g5 '뒤 사진에만 있던 자국' → '사진 두 장에 남은').
        # 설계 검토의 정리 판정(STORY_FIT)만 받아 정리만 한 번 고침 — 요일 글·테마 실패와 무관
        if ctx.can_regenerate() and (fit := recap_fit_reasons(await frame_review(ctx, theme))):
            await fix_fields(ctx, theme, {"outroRecap": fit}, llm=ctx.plan_llm)
    except (LlmError, LlmUnavailable):
        pass
    if outro_mix(theme):
        theme["outroRecap"] = ""  # compose_outro가 코드 정리(outro_recap)로 채움
    finalize_texts(theme)


def recap_fit_reasons(reasons: list[str]) -> list[str]:
    """설계 검토 사유 중 끝 이야기 정리(outroRecap)를 짚은 STORY_FIT만(시작 이야기 암시 등은 여기서
    고칠 수 없어 뺌)."""
    return [
        r
        for r in reasons
        if r.startswith("FRAME_REVIEW STORY_FIT") and ("정리" in r or "outroRecap" in r)
    ]


def outro_mix(theme: dict) -> list[str]:
    """끝 이야기(정리+마무리 장면) 말투 섞임 사유만(시작 이야기 사유는 뺌)."""
    return [r for r in narration_problems(theme) if not r.startswith("NARRATION_MIX intro")]


async def fix_fields(
    ctx: ThemeContext, theme: dict, targets: dict[str, list[str]], llm: Any = None
) -> None:
    """칸 고쳐 쓰기(fix_user)를 요일마다 따로(동시에) 불러 받은 경로만 theme에 넣는다.

    #782 실측 r782-ways-rd4: 한 호출에 목요일 지문과 금요일 수사 연결 문장을 함께 고치다 금요일
    문장에 목요일 '삼각형 카드'가 섞임. 요일 밖 칸(제목·시작 이야기·콘티 등)은 한 묶음.
    """
    targets = bundle_targets(theme, targets)
    groups: dict[str, dict[str, list[str]]] = {}
    for path, reasons in targets.items():
        head = path.split(".")[0]
        groups.setdefault(head if head in DAYS else "THEME", {})[path] = reasons

    async def fix_group(part: dict[str, list[str]]) -> list[tuple[str, str]]:
        generated = await (llm or ctx.llm).generate(
            system=ctx.prompt.body.FIX_SYSTEM,
            user=ctx.prompt.body.fix_user(theme, part),
            output=GeneratedFixes,
            call_type=THEME_CALL_TYPE,
            prompt_version=ctx.prompt.version,
            max_tokens=ctx.settings.theme_dialogue_max_tokens,
            deadline=ctx.deadline,
            timeout=ctx.settings.theme_llm_timeout,
            max_retries=ctx.settings.theme_llm_retries,
        )
        return [(f.path, f.text.strip()) for f in generated.data.fixes if f.path in part]

    parts = list(groups.values())
    for done in await asyncio.gather(*(fix_group(part) for part in parts)):
        for path, text in done:
            set_text_at(theme, path, text)


# #971 한 묶음(사용자 결정 2026-11-24): 자유 요일의 자료·문제·단서·이어짐은 한 묶음
BUNDLE = ("missionMaterial", "question", "clue", "clueLink")


def bundle_targets(theme: dict, targets: dict[str, list[str]]) -> dict[str, list[str]]:
    """자유 요일 묶음 칸을 고칠 때 함께 고칠 칸을 더한다(r971-g5: 미션 단계가 자료만 고쳐
    단서와 정반대가 됨). 자료·문제를 고치면 넷 다, 단서만 고치면 이어짐만 더함 — 문제 뒤라
    미션을 다시 만들지 않는 길(글 검토 CLUE_LOGIC)에서 문제를 바꾸지 않게."""
    out = dict(targets)
    for path, reasons in targets.items():
        head, _, key = path.partition(".")
        if head not in DAYS or key not in BUNDLE or not free_day(theme_day(theme, head)):
            continue
        extra = BUNDLE if key in ("missionMaterial", "question") else ("clueLink",)
        for k in extra:
            out.setdefault(f"{head}.{k}", list(reasons))
    return out


def code_adjust(theme: dict) -> dict[str, list[str]]:
    """줄거리를 만든 직후 코드가 고치는 두 가지(#535 6차 원인, 사용자 결정 2026-11-16 배정 유지·
    원인 고침).

    1. 흔적 배정을 흔적으로 남을 수 있는 특징의 날로 옮긴다(fit_evidence_plan). 옮긴 날은 그날
       단서·증거 발견 줄·수사 연결 문장을 새 종류로 고쳐 써야 함(CLUE_EVIDENCE와 같은 칸)
    2. 정답 논리(LOGIC)가 틀리면 특징 표는 두고 요일 조건만 가장 적게 바꾼다(repair_logic).
       바꾼 날은 단서 문장을 다시 씀(종료 이야기 정리는 코드가 표로 다시 붙임,
       finalize_texts). 못 맞추면 지금처럼 check_theme → 다시 생성
    고칠 칸 {경로: [사유]}를 돌려준다(바뀐 것이 없으면 빈 사전).
    """
    targets: dict[str, list[str]] = {}
    # 0. 사실표 종류(#634 동물·선물·재료): 특징 값을 사실표 값으로 맞춤. 그 특징을 쓰는 날 단서는
    #    새 값으로 고쳐 씀
    for feature in apply_facts(theme):
        refill_rules_out(theme)  # fill_rules_out은 사본을 돌려줘 원본이 안 바뀌었음(r971-s15)
        for d in theme.get("days") or []:
            cond = d.get("condition") or {}
            if cond.get("feature") == feature:
                targets.setdefault(f"{d['day']}.clue", []).append(
                    f"FACT_FIX {d['day']} 특징 '{feature}' 값을 코드가 사실표로 "
                    f"맞춤(허용 값 "
                    f"{cond.get('allowed')}): 단서 문장을 새 값에 맞게"
                )
    # 흔적 배정 옮기기 뒤 기록 매체를 그날 특징에 맞춤(#634 ⑤: 소리는 사진으로 알 수 없음)
    moved = fit_evidence_plan(theme)
    # #782 미션 방식·#971: 옮긴 뒤 방식과 증거가 안 맞게 된 날은 이어 가기로 바꾸고(다음 행동 종류도
    # 다시 정함), 그날 할 일·지문·다음 행동 칸을 새 방식에 맞게 고쳐 씀(단서·증거 발견 줄은 아래
    # CLUE_EVIDENCE가 고침)
    for day in refit_ways(theme):
        kind = NEXT_KO.get(str(theme_day(theme, day).get("nextKind") or ""), "")
        for key in ("missionHook", "missionMaterial", "nextTarget"):
            targets.setdefault(f"{day}.{key}", []).append(
                f"WAY_FIX {day} 증거 종류가 바뀌어 코드가 미션 방식을 이어 가기(다음 행동: "
                f"{kind})로 "
                "바꿈: 사건 이야기 지문·지문을 같이 읽자는 말·지문을 풀면 알게 되는 다음 행동으로"
            )
    for day in dict.fromkeys([*moved, *fit_media(theme)]):
        slot = plan_slot(theme, day)
        for reason in evidence_plan_problems(theme_day(theme, day), slot or {}):
            path = f"{day}.{reason.split(' ')[2]}"
            if reason not in targets.get(path, []):
                targets.setdefault(path, []).append(reason)
    # #971 (가): 새로 만들기 날이 후보를 빼는 날이면 정답 논리가 맞을 때 사건 단서로(단서만 고쳐 씀)
    for day in create_story(theme):
        targets.setdefault(f"{day}.clue", []).append(
            f"CREATE_STORY {day} 새로 만들기 날은 후보를 빼지 않는 날이라 코드가 사건 단서로 바꿈: "
            "단서 문장을 그날 자료 속 사건 사실(대상이 지나간 길·한 일·남긴 것)로, 후보 이름·특징 "
            "값 "
            "없이"
        )
    changed = repair_logic(theme)
    for day in changed:
        cond = theme_day(theme, day).get("condition") or {}
        targets.setdefault(f"{day}.clue", []).append(
            f"LOGIC_FIX {day} 정답 논리를 맞추려고 코드가 단서를 사건 단서로 바꿈: 단서 문장을 "
            "사건이 어떻게 벌어졌는지로(후보 이름·특징 값 없이)"
            if is_story(cond)
            else f"LOGIC_FIX {day} 정답 논리를 맞추려고 코드가 단서 조건을 바꿈("
            f"{cond.get('kind')}, 허용 값 {cond.get('allowed')}): 단서 문장을 새 조건에 맞게"
        )
    # 3. 정보 없는 힌트 단서(특징 값 전부)·앞 요일과 같은 힌트를 남은 후보 값으로 좁히거나 다른
    #    특징으로, 둘 다 안 되면 사건 단서로 바꾼다(#782 테마 짜임). 특징을 바꾼 기록 날은 매체도
    #    다시 맞춤
    hinted = repair_hints(theme)
    for day in hinted:
        cond = theme_day(theme, day).get("condition") or {}
        why = f"HINT_FIX {day} 힌트 단서가 새로 알려 주는 것이 없어(특징 값 전부이거나 앞 요일과 "
        targets.setdefault(f"{day}.clue", []).append(
            why + "같은 단서) 코드가 사건 단서로 바꿈: 단서 문장을 사건이 어떻게 벌어졌는지로"
            "(후보 이름·특징 값 없이, 앞 요일 단서를 되풀이하지 않음)"
            if is_story(cond)
            else why + "같은 단서) 코드가 조건을 바꿈(특징 "
            f"'{cond.get('feature')}', 허용 값 {cond.get('allowed')}): 단서 문장을 새 조건에 맞게"
            "(조건에 없는 값 낱말은 쓰지 않음)"
        )
    for day in fit_media(theme) if hinted else []:
        for reason in evidence_plan_problems(theme_day(theme, day), plan_slot(theme, day) or {}):
            path = f"{day}.{reason.split(' ')[2]}"
            if reason not in targets.get(path, []):
                targets.setdefault(path, []).append(reason)
    return targets


async def fix_theme(state: ThemeState, runtime: Runtime[ThemeContext]) -> ThemeState:
    """검사에 걸린 칸만 고쳐 쓴다. 받은 경로가 아닌 칸은 무시하고 결과는 check_theme이 다시
    본다."""
    ctx = runtime.context
    targets = state.get("fix_targets") or {}
    theme = copy.deepcopy(state["theme"])
    assert theme is not None
    # 배정과 다른 증거 종류는 코드가 배정대로 바꾸고 그날 글 칸만 그 종류에 맞게 고쳐 씀(#535)
    apply_evidence_plan(theme)
    # #782 설계 v3(사용자 결정 2026-11-21): 이어 가기 날 단서의 출처·꼴(CLUE_SOURCE·CLUE_TEXT)이 한
    # 번
    # 고쳐 쓴 뒤에도 걸리면 코드 틀 문장으로 바꾼다(같은 칸을 모델에게 세 번 맡기지 않음)
    if state.get("fix_attempts", 0) >= 1:
        for path in [p for p, rs in targets.items() if p.endswith(".clue")]:
            if any(
                r.startswith(("CLUE_SOURCE", "CLUE_TEXT", "KEPT_TRACE")) for r in targets[path]
            ) and (text := clue_template(theme, theme_day(theme, path.split(".")[0]))):
                if free_day(theme_day(theme, path.split(".")[0])):  # #971 묶음을 깨지 않게
                    continue
                set_text_at(theme, path, text)
                targets = {k: v for k, v in targets.items() if k != path}
        # #782 설계 v7: 오늘 온 까닭이 두 번째에도 걸리면(지어냄·자기 이름·단서 미리 등 어떤 사유든)
        # 코드 문장 — 코드 문장은 그 검사들을 모두 통과함(시험)
        for path in [
            p
            for p in targets
            if p.endswith(".dayStep") and not all(r.startswith(SOFT_THEME) for r in targets[p])
        ]:
            day = path.split(".")[0]
            index = [d.get("day") for d in theme.get("days") or []].index(day)
            set_text_at(theme, path, day_step_text(theme, index))
            targets = {k: v for k, v in targets.items() if k != path}
    # #971 요일 고르기: 칸 고쳐 쓰기를 한 번 해도 자유 요일 묶음 칸이 남으면 후보를 만들어 고름
    # (r971-s9 auto4 목 '그래프로 나타내'가 칸 고쳐 쓰기로 안 고쳐져 줄거리 실패). 첫 번째는 칸만
    # 고쳐 씀(길이 같은 작은 사유는 싸게 풀림)
    from app.theme_draft.nodes.pick import BUNDLE_KEYS, choose_day

    picks = [
        d
        for d in dict.fromkeys(str(p.split(".")[0]) for p in targets)
        if d in DAYS
        and state.get("fix_attempts", 0) >= 1
        and free_day(theme_day(theme, d))
        and any(p.split(".")[1] in BUNDLE_KEYS for p in targets if p.startswith(f"{d}."))
    ]
    chosen = await asyncio.gather(
        *(
            choose_day(
                ctx,
                theme,
                d,
                sorted({r for p, rs in targets.items() if p.startswith(f"{d}.") for r in rs}),
            )
            for d in picks
        )
    )
    for d, (bundle, _) in zip(picks, chosen, strict=True):
        if bundle:
            theme_day(theme, d).update(bundle)
    targets = {p: rs for p, rs in targets.items() if p.split(".")[0] not in picks}
    await fix_fields(ctx, theme, targets)
    finalize_texts(theme)
    return {
        "theme": theme,
        "fix_attempts": state.get("fix_attempts", 0) + 1,
        "fix_targets": {},
    }


async def fix_clues(state: ThemeState, runtime: Runtime[ThemeContext]) -> ThemeState:
    """글 검토 CLUE_LOGIC(처음 한 번): 지목된 요일 단서 문장만 고쳐 쓰고 코드 검사를 다시 한다.

    단서는 학생이 그날 미션을 마친 뒤 보는 글이라 미션·대화에 들어가지 않아, 단서만 바꿔도 미션·
    대화는 그대로 둔다(#971: 부탁 날 약속 줄이 없어져 대화를 다시 볼 일도 없음). 고친 단서가 코드
    검사에 걸리면 줄거리부터 다시 만든다.
    """
    ctx = runtime.context
    targets = state.get("fix_targets") or {}
    theme = copy.deepcopy(state["theme"])
    assert theme is not None
    await fix_fields(ctx, theme, targets)
    finalize_texts(theme)
    codes = {s.code for m in ctx.request.missions for s in m.standards}
    bad = check_theme(theme, ctx.grade, codes)
    # #782 설계 v4(B1): 고쳐 쓴 단서가 출처·꼴 검사(CLUE_SOURCE·CLUE_TEXT)에만 걸리면 코드 틀 문장
    # 으로 바꾸고 다시 본다(3차 측정 auto4b·new4b: 이 길에 틀 문장이 없어 줄거리를 다시 만들다 마감)
    if bad and all(r.startswith(("CLUE_SOURCE", "CLUE_TEXT", "KEPT_TRACE")) for r in bad):
        for day in dict.fromkeys(r.split(" ")[1] for r in bad):
            if free_day(theme_day(theme, day)):  # #971 묶음: 코드 틀 문장은 자료와 어긋남
                continue
            if text := clue_template(theme, theme_day(theme, day)):
                set_text_at(theme, f"{day}.clue", text)
        finalize_texts(theme)
        bad = check_theme(theme, ctx.grade, codes)
    out: ThemeState = {"fix_targets": {}, "clue_fixed": True}
    if bad and not ctx.can_regenerate():  # 감사 9: 남은 시간 없이 한 주를 다시 짜면 503
        return {**out, "failure": {"stage": "THEME", "reasons": [*bad, DEADLINE_REASON]}}
    if bad:
        reasons = state.get("review_reasons") or []
        feedback = [*(state.get("plan_feedback") or []), ("REVIEW", reasons), ("THEME", bad)]
        return {**out, "plan_feedback": feedback, "plan_attempts": 0, "review_route": "PLAN"}
    return {**out, "theme": theme, "review_route": "REVIEW"}


async def fix_old_names(ctx: ThemeContext, fixed: dict, before: dict, days: list[str]) -> None:
    """그날 장소 사람을 바꾼 요일의 다음 날 오늘 온 까닭에 옛 호칭이 남으면 그 칸을 고쳐 씀(#782
    설계 v10, #971 fix_follow에서도 씀 — HELPER_SAME은 돕는 사람을 바꾸라고 할 때만 다음 날 옛
    호칭을 봄)."""
    order = [d.get("day") for d in fixed.get("days") or []]
    targets: dict[str, list[str]] = {}
    for day in days:
        old = str(theme_day(before, day).get("helper") or "").strip()
        new = str(theme_day(fixed, day).get("helper") or "").strip()
        if not old or old == new or day not in order or order.index(day) + 1 >= len(order):
            continue
        nxt = order[order.index(day) + 1]
        if old in str(theme_day(fixed, nxt).get("dayStep") or ""):
            targets[f"{nxt}.dayStep"] = [
                f"HELPER_SAME {nxt} dayStep에 바뀌기 전 돕는 사람('{old}'): 어제 돕는 사람은 "
                f"'{new}'로 바뀜 — 옛 호칭을 쓰지 않음"
            ]
    if targets and ctx.can_regenerate():
        await fix_fields(ctx, fixed, targets)


async def rewrite_day(
    ctx: ThemeContext, theme: dict[str, Any], day: str, reasons: list[str]
) -> None:
    """자유 요일 묶음(장면·증거 한 줄·자료·문제·대화·단서·이어짐)을 사유와 함께 다시 쓴다(제자리).
    뼈대는 지금 테마 그대로(다른 요일의 실제 글도 보고 앞뒤를 맞춤)."""
    body = ctx.prompt.body
    generated = await ctx.llm.generate(
        system=body.DAY_SYSTEM,
        user=body.day_user(ctx.request, theme, day, [("REVIEW", reasons)]),
        output=GeneratedDayBundle,
        call_type=THEME_CALL_TYPE,
        prompt_version=ctx.prompt.version,
        max_tokens=ctx.settings.theme_plan_max_tokens,
        deadline=ctx.deadline,
        timeout=ctx.settings.theme_llm_timeout,
        max_retries=ctx.settings.theme_llm_retries,
    )
    theme_day(theme, day).update(generated.data.model_dump())


async def fix_follow(state: ThemeState, runtime: Runtime[ThemeContext]) -> ThemeState:
    """글 검토 NEXT_FIT(#971, #782 v13 fix_helpers 자리): 지목된 이어 가기 날의 지문·
    다음 행동·할 일·장면 칸만 고쳐 쓰고 코드 검사를 다시 한 뒤 그 요일 미션·대화부터 다시 만든다
    (줄거리 나머지는 그대로, days_todo·mission_seed는 검토가 정함). 고친 칸이 칸 하나로 고칠 수
    있는 검사에 걸리면 한 번 더 고쳐 쓰고, 그래도 걸리면 줄거리부터 다시 만든다.

    미션만 다시 만들면 지문·다음 행동(줄거리 칸)이 그대로라 못 고침(미션은 지문을 그대로 씀)."""
    ctx = runtime.context
    targets = state.get("fix_targets") or {}
    theme = copy.deepcopy(state["theme"])
    assert theme is not None
    try:
        # r971-s6: 칸 땜질로는 같은 사유가 되풀이됨 — 자유 요일은 요일 묶음을 사유와 함께 다시 씀
        free_days = [
            d
            for d in dict.fromkeys(str(p.split(".")[0]) for p in targets)
            if d in DAYS and free_day(theme_day(theme, d))
        ]
        # #971 요일 고르기: 사유를 넣어 후보를 만들어 코드 검사 + 요일 검토로 고름(r971-s6~s8)
        from app.theme_draft.nodes.pick import choose_day

        chosen = await asyncio.gather(
            *(
                choose_day(
                    ctx,
                    theme,
                    d,
                    sorted({r for p, rs in targets.items() if p.startswith(f"{d}.") for r in rs}),
                )
                for d in free_days
            )
        )
        for d, (bundle, _) in zip(free_days, chosen, strict=True):
            if bundle:
                theme_day(theme, d).update(bundle)
        rest = {p: rs for p, rs in targets.items() if p.split(".")[0] not in free_days}
        if rest:
            await fix_fields(ctx, theme, rest)
        days = list(dict.fromkeys(str(p.split(".")[0]) for p in targets))
        await fix_old_names(ctx, theme, state["theme"] or {}, days)
    except (LlmError, LlmUnavailable):
        # #782 설계 v13: 고쳐 쓰기 응답이 형식 오류여도 테마 전체를 오류로 끝내지 않고 고치기만
        # 건너뛰어 글 검토로(16차 hand6b — 그 뒤 그 요일 NEXT_FIT은 follow_fixed_days라 경고)
        return {"fix_targets": {}, "review_route": "REVIEW"}
    finalize_texts(theme)
    codes = {s.code for m in ctx.request.missions for s in m.standards}
    bad = check_theme(theme, ctx.grade, codes)
    if bad and (again := fix_targets(bad)) and ctx.can_regenerate():
        await fix_fields(ctx, theme, again)
        finalize_texts(theme)
        bad = check_theme(theme, ctx.grade, codes)
    out: ThemeState = {"fix_targets": {}}
    if bad and not ctx.can_regenerate():  # 감사 9: 남은 시간 없이 한 주를 다시 짜면 503
        return {**out, "failure": {"stage": "THEME", "reasons": [*bad, DEADLINE_REASON]}}
    if bad:
        reasons = state.get("review_reasons") or []
        feedback = [*(state.get("plan_feedback") or []), ("REVIEW", reasons), ("THEME", bad)]
        return {**out, "plan_feedback": feedback, "plan_attempts": 0, "review_route": "PLAN"}
    # 돕는 사람 호칭이 바뀌면 다음 날 오늘 온 까닭의 옛 호칭도 고쳐짐(HELPER_SAME). 대화 첫 줄은
    # 대화를 만들 때 오늘 온 까닭으로 붙여 두므로 칸이 바뀐 요일은 모두 미션·대화부터 다시
    old = state["theme"] or {}
    changed = {d for d in DAYS if theme_day(theme, d) != theme_day(old, d)} | set(
        state.get("days_todo") or []
    )
    todo = [d for d in DAYS if d in changed]
    for day in todo:  # #971 새 흐름: 칸이 바뀐 자유 요일 대화는 대화 단계가 새로 씀
        if free_day(theme_day(theme, day)):
            theme_day(theme, day)["dialogue"] = []
    seed = {d: (state.get("mission_seed") or {}).get(d, []) for d in todo}
    return {**out, "theme": theme, "days_todo": todo, "mission_seed": seed, "review_route": "DAYS"}


# 고쳐 쓰기 상한 뒤에도 남으면 넘어가는 줄거리 검사 사유(#971 단서 말투·오늘 온 까닭 같은 꼴 —
# 코드 문장으로 바꾸지 않음, 사용자 2026-11-22 '코드 문장은 너무 똑같이 반복')
SOFT_THEME = ("CLUE_PLAIN ", "DAY_STEP_SAME ")


async def check_theme_node(state: ThemeState, runtime: Runtime[ThemeContext]) -> ThemeState:
    ctx = runtime.context
    codes = {s.code for m in ctx.request.missions for s in m.standards}
    bad = check_theme(state["theme"], ctx.grade, codes)
    if not bad:
        # 줄거리가 새로 정해지면 미션·대화는 다섯 요일 모두 새로
        return {"plan_bad": [], "days_todo": list(DAYS), "mission_seed": {}}
    targets = fix_targets(bad)
    if (
        targets
        and state.get("fix_attempts", 0) < ctx.settings.theme_max_text_fix
        and ctx.can_regenerate()
    ):
        return {"plan_bad": bad, "fix_targets": targets}
    # #971: 단서 말투(CLUE_PLAIN)만 고쳐 쓰기 상한 뒤에도 남으면 줄거리를 다시 만들지 않고 넘어감
    # (정답 논리·흐름 결함이 아니라 다듬기 거리 — 줄거리부터면 미션·대화까지 약 5분 더 듦)
    if all(r.startswith(SOFT_THEME) for r in bad):
        return {"plan_bad": [], "days_todo": list(DAYS), "mission_seed": {}}
    out: ThemeState = {
        "plan_bad": bad,
        "plan_feedback": [*(state.get("plan_feedback") or []), ("THEME", bad)],
    }
    attempts = state.get("plan_attempts", 0)
    if attempts > ctx.settings.theme_max_regen:
        out["failure"] = {"stage": "THEME", "reasons": bad}
        out["theme"] = None
    elif not ctx.can_regenerate():
        out["failure"] = {"stage": "THEME", "reasons": [*bad, DEADLINE_REASON]}
        out["theme"] = None
    return out
