"""generate_motion: 그림이 있는 장면마다 생성 모델이 그림을 보고 움직임 값을 정한다.

- speakers는 그 요일 대화 화자(뭉치·등장인물, 찾는 대상 제외)만. 시작·종료는 대화가 없어 비움
- 시작·종료 captions는 영상이 있을 때만(컷 문구, 녹아드는 전환 경계 기준 시각). 자막 없는
  컷(#779 6컷 틀, 빈 caption)은 넣지 않음
- 상한 밖 숫자는 checks.motion이 맞추고 맞춘 항목마다 warnings(MOTION)
- 움직임 LLM이 실패하면 그 장면 움직임만 빼고 경고
- 요일 장면은 살펴보기 spots(그림 속 누를 물건 2~3개, 증거 물건 1개)도 같은 호출에서 정하고
  checks.spots가 맞춘다. 맞지 않으면 그 물건이나 그 장면 spots만 빼고 경고(테마 실패 아님)
- 부분 다시 생성(#537): redo_motions 장면만 다시 정하고 나머지는 원래 움직임 그대로
"""

import asyncio

from langgraph.runtime import Runtime
from pydantic import ValidationError

from app.llm.base import LlmUnavailable
from app.llm.media import xfade_caption_times
from app.theme_draft.checks import (
    DAYS,
    FOLLOW,
    Theme,
    dialogue_speakers,
    mission_way,
    motion,
    spots,
    theme_day,
)
from app.theme_draft.cuts import seconds
from app.theme_draft.models import GeneratedMotion, ThemeMotion
from app.theme_draft.nodes import THEME_CALL_TYPE, ThemeContext, ThemeState
from app.theme_draft.nodes.images import CUTS_KEY, image_of, warning
from app.theme_draft.storage import SCENES


def scene_text(theme: Theme, scene: str) -> str:
    if scene in DAYS:
        d = next(x for x in theme["days"] if x["day"] == scene)
        return f"{d['place']}. {d['sceneNote']}"
    return theme[CUTS_KEY[scene]][-1]["scene"]


def captions_of(
    ctx: ThemeContext,
    theme: Theme,
    scene: str,
    has_video: bool,
    lengths: list[float] | None = None,
) -> list[dict]:
    """문구 시각은 실제 컷 길이로(앞뒤 정지 화면을 잘라 내면 요청 길이와 다름)."""
    if scene in DAYS or not has_video:
        return []
    cuts = theme[CUTS_KEY[scene]]
    times = xfade_caption_times(lengths or seconds(len(cuts), ctx.settings.theme_video_cut_seconds))
    return [
        {"start": s, "end": e, "text": c["caption"]}
        for (s, e), c in zip(times, cuts, strict=False)
        if str(c.get("caption") or "").strip()
    ]


async def scene_motion(
    ctx: ThemeContext, state: ThemeState, scene: str
) -> tuple[dict | None, list[dict]]:
    theme = state["theme"]
    assert theme is not None
    lines = (state.get("dialogues") or {}).get(scene) if scene in DAYS else None
    speakers = dialogue_speakers(theme, lines)
    image = (state.get("scene_images") or {})[image_of(scene, state["theme"])]
    day_info = None
    draft = (state.get("drafts") or {}).get(scene) if scene in DAYS else None
    if draft is not None:
        d = theme_day(theme, scene)
        investigate = mission_way(d) != FOLLOW  # #971 새 흐름(자유) 요일도 증거를 문제 전에 보임
        day_info = {
            # #782 테마 짜임: 부탁 날은 증거가 문제 뒤에 나와 돕는 사람을 누르게 함
            "discovery": d["discovery"] if investigate else "",
            "evidenceKind": ctx.prompt.body.evidence_kind(d) if investigate else "",
            "helper": d.get("helper") or "",
            "missionQuestion": draft.question,
            "hints": draft.hints,
            "avoidWords": [
                *ctx.prompt.body.avoid_words(theme, scene),
                *draft.forbidden_terms,
            ],
        }
    try:
        generated = await ctx.llm.generate(
            system=ctx.prompt.body.MOTION_SYSTEM,
            user=ctx.prompt.body.motion_user(
                theme, scene, scene_text(theme, scene), speakers, day_info
            ),
            output=GeneratedMotion,
            call_type=THEME_CALL_TYPE,
            prompt_version=ctx.prompt.version,
            max_tokens=ctx.settings.theme_motion_max_tokens,
            deadline=ctx.deadline,
            timeout=ctx.settings.theme_llm_timeout,
            max_retries=ctx.settings.theme_llm_retries,
            images=[image],
        )
    except LlmUnavailable as exc:
        return None, [warning("MOTION", scene, f"MOTION_CALL {exc.code}")]
    captions = captions_of(
        ctx,
        theme,
        scene,
        scene in (state.get("video_keys") or {}),
        (state.get("video_durations") or {}).get(scene),
    )
    data = generated.data.model_dump()
    spot_list, spot_notes = spots(
        data.get("spots") or [],
        theme,
        scene if day_info else None,
        draft,
        ctx.settings.followup_example_overlap_chars,
    )
    value, notes = motion(data, speakers, captions, spot_list)
    notes = [*notes, *spot_notes]
    warnings = [warning("MOTION", scene, n) for n in notes]
    try:
        ThemeMotion.model_validate(value)
    except ValidationError as exc:  # 맞춘 뒤에도 형식 밖이면 그 장면만 뺌
        return None, [*warnings, warning("MOTION", scene, f"MOTION_SHAPE {exc.error_count()}개")]
    return value, warnings


async def generate_motion(state: ThemeState, runtime: Runtime[ThemeContext]) -> ThemeState:
    ctx = runtime.context
    partial = bool(state.get("partial"))
    redo = state.get("redo_motions") or []
    scenes = [
        s for s in SCENES if s in (state.get("image_keys") or {}) and (not partial or s in redo)
    ]
    results = await asyncio.gather(*(scene_motion(ctx, state, s) for s in scenes))
    motions = {s: value for s, (value, _) in zip(scenes, results, strict=True) if value}
    if partial:  # 다시 정한 장면의 옛 움직임은 옛 그림·영상 기준이라 버리고 새 값만(실패하면 빠짐)
        kept = {k: v for k, v in (state.get("motions") or {}).items() if k not in redo}
        motions = {**kept, **motions}
    return {"motions": motions, "media_warnings": [w for _, ws in results for w in ws]}
