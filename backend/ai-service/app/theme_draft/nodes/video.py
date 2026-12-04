"""generate_videos: 시작·종료 영상(각 4컷)을 만들고 컷마다 검토한 뒤 녹아드는 전환으로 잇는다.

사용자 결정 2026-11-11:
- 컷 길이 4·6·8·6초(#779 2026-11-19부터 새 테마 6컷 4초씩, 예전 4컷 초안은 4·6·8·6초,
  cuts.seconds), 첫 그림(컷 첫 그림)만 고정. 끝 그림까지 고정하면
  비슷한 두 그림 사이를 억지로 이어 움직임이 흐물거리고 배경이 같아짐(실측)
- 컷은 동시에 만들고(로컬 ffmpeg 처리만 theme_video_cut_concurrency개씩, #1169),
  검토 모델이 1초마다 뽑은 장면을 보고 판정(MORPH·ANSWER_HINT·TEXT·SAFETY·
  CONTINUITY). 실패한 컷만 사유를 넣어 다시(상한 theme_video_max_regen, 마감 확인). 끝내 실패한
  컷은 첫 그림을 천천히 확대하는 움직이는 그림 컷으로 대신하고 warnings(VIDEO)(2026-11-11 결정:
  뭉치 컷은 동작과 상관없이 영상 모델이 작은 손을 팔로 키워 거의 다 실패, 장면 영상 전체를 빼지
  않으려고). 첫 그림이 없는 장면(컷 그림 실패)만 영상을 뺀다
- 0.5초 겹쳐 녹아드는 전환(ffmpeg xfade)으로 이어 S3 .mp4
- 영상 클라이언트가 없거나(THEME_VIDEO_ENABLED=false) 마감까지 theme_video_min_seconds(기준안
  300초)가 안 남으면 건너뛰고 경고. 사용량은 영상 클라이언트가 컷 호출마다 THEME_VIDEO로 기록(#546)
- 부분 다시 생성(#537): redo_videos 장면만 다시 찍고 나머지 영상·컷 길이는 원래 값 그대로
  (kept_videos)
- #779(사용자 결정 2026-11-18): 검토에 뭉치 팔·다리·얼굴 판정 예시 그림 2장(허용·결함)을 장면 뒤에
  붙인다(REVIEW_EXAMPLES). 생성 쪽은 뭉치 거의 정지·출동 컷만 옆으로 달리기(prompts.video_prompt)
- #779(사용자 결정 2026-11-20 A안): 표정 그림 두 장 컷(CutSpec.end_mouth, 뭉치 혼자 클로즈업)은
  Veo를 부르지 않고 첫 그림과 끝 표정 그림(그림 단계가 그림·검토)을 녹아드는 전환·천천히 확대로
  잇는다(media.two_face_clip). 끝 그림이 없으면 그 컷만 움직이는 그림
- #779(사용자 결정 2026-11-20 ②안): 달리기 합성 컷(CutSpec.run_comp, 시작 4·종료 2)도 Veo를 부르지
  않고 길 배경(컷 그림)에 초록을 지운 왼발·오른발 자세 그림을 번갈아 겹친다(media.run_clip). 자세
  그림이 하나면 그 하나로, 둘 다 없으면 길 배경 움직이는 그림. 예전 4컷 출동 컷은 예전처럼 Veo
- #779(사용자 결정 2026-11-18, Veo만 쓸 수 있어서): 시도마다 Veo 한 번 호출로 후보
  theme_video_candidates개를 받아 동시에 검사하고, 처음 통과한 후보(후보 순서대로)를 쓴다. 모두
  실패하면 후보들의 실패 사유를 모아 다시 만들기·안전판으로. 중간 멈춤은 FREEZE_WARN~FREEZE_FAIL초면
  WARN(3테마 실행에서 0.5~0.6초 멈춤 3건이 컷을 떨어뜨림)
"""

import asyncio
import logging
import subprocess
from collections.abc import Callable
from functools import lru_cache
from pathlib import Path
from typing import Any, TypeVar

from langgraph.runtime import Runtime

from app.llm.base import LlmUnavailable
from app.llm.media import (
    freeze_spans,
    join_xfade,
    run_clip,
    still_clip,
    trim_clip,
    two_face_clip,
    video_frames,
)
from app.theme_draft import cuts as cut_layout
from app.theme_draft.checks import VIDEO_REVIEW_IDS, Theme, check_review
from app.theme_draft.cuts import seconds as cut_seconds
from app.theme_draft.models import GeneratedVideoReview
from app.theme_draft.nodes import DEADLINE_REASON, THEME_CALL_TYPE, ThemeContext, ThemeState, uniq
from app.theme_draft.nodes.images import CUT_SCENES, CUTS_KEY, warning
from app.theme_draft.storage import CLIP_TAIL, upload

logger = logging.getLogger(__name__)
T = TypeVar("T")

VIDEO_OFF = "영상 설정 꺼짐"
VIDEO_DEADLINE = "마감까지 남은 시간이 부족해 영상을 건너뜀"
STILL_NOTE = "움직이는 그림으로 대신함"
SAFE_NOTE = "안전한 영상으로 대신함"  # #779 다시 만들기까지 실패해 안전한 버전으로 찍어 통과
RETRY_NOTE = "다시 찍어 통과, 앞 시도 사유"  # 사용자 11-30 '사유 남게': 마지막 사유만 남았음
# 사용자 결정 2026-11-30(A안): 끝내 떨어져도 사유가 이어짐(물건·사람 실수)뿐이면 마지막 영상을 쓰고
# 관리자가 보게 경고. 뭉치 망가짐(MUNGCHI)·녹아내림·정답 노출·글자·안전·멈춤이면 예전처럼 그림
FALLBACK_NOTE = "검토는 떨어졌지만 영상을 그대로 씀(이어짐만), 시도 사유"
FALLBACK_OK = ("CONTINUITY",)
# 영상 대역(VIDEO_PROVIDER=fake)은 시험용 잡음 영상이라 검토 모델에 보내지 않는다
# (#716, 그림 대역과 같은 규칙).
# 멈춤 확인(ffmpeg)은 모델을 쓰지 않아 그대로 한다
FAKE_REVIEW_SKIPPED = "영상 대역이라 검토를 건너뜀"
FRAME_EVERY = 1.0  # 검토 장면 간격(초). 2초 간격 4장으로는 사이의 사라짐·변형을 놓쳤음(실측)
FRAME_COUNT = 8  # 8초 컷이면 0~7초
FREEZE_FAIL = 0.7  # 컷 중간에 이보다 오래 멈추면 그 컷을 다시 만듦(초, 기준안, #779 0.5에서 올림)
FREEZE_WARN = 0.5  # 이보다 길고 FREEZE_FAIL보다 짧은 중간 멈춤은 WARN(#779, 사람이 볼 것)
MIN_KEEP = 0.6  # 앞뒤 정지 화면을 잘라도 요청 길이의 이 비율은 남아야 함
# 뭉치 팔·다리·얼굴 판정 예시(#779, 사용자 결정 2026-11-18). 검토 장면 뒤에 허용 모음·결함 모음
# 순서로 붙임(VIDEO_REVIEW_SYSTEM "마지막 두 장"). 결함 모음은 2026-11-18 Veo 실측 장면, 허용 모음은
# 11-30 탈것·소리 탐정 달리기 장면(팔처럼 움직여도 테두리가 닫힌 손, 사용자 기준)으로 바꿈
REVIEW_EXAMPLES = tuple(
    Path(__file__).parents[1] / "assets" / name
    for name in ("video-review-ok.jpg", "video-review-ng.jpg")
)


@lru_cache
def review_examples() -> tuple[bytes, ...]:
    return tuple(p.read_bytes() for p in REVIEW_EXAMPLES)


async def local(ctx: ThemeContext, fn: Callable[..., T], *args: Any) -> T:
    """컷 로컬 처리(ffmpeg 멈춤 확인·장면 뽑기·합성·이어 붙이기)를 상한 안에서 스레드로(#1169).

    12/2 운영 실측: 컷 8개를 asyncio.gather로 한꺼번에 받아 처리하면서 테마 1건만으로 ai 메모리
    최고 1009Mi(한도 1Gi). Veo 생성·대기와 검토 LLM 호출은 상한 밖이라 동시 그대로.
    """
    async with ctx.media_slot():
        return await asyncio.to_thread(fn, *args)


def cut_freezes(clip: bytes, seconds: float) -> tuple[bytes, float, list[str], list[str]]:
    """(앞뒤 정지 화면을 잘라 낸 컷, 실제 길이, 실패 사유, WARN 사유). 중간 멈춤이 FREEZE_FAIL초
    이상이거나 잘라 낸 뒤 너무 짧으면 FREEZE 실패(그 컷을 다시 만듦), FREEZE_WARN초 이상이면
    WARN."""
    duration, spans = freeze_spans(clip)
    duration = duration or float(seconds)
    start, end = 0.0, duration
    middle, short = [], []
    for s, e in spans:
        if s <= 0.05:
            start = max(start, e)
        elif e >= duration - 0.05:
            end = min(end, s)
        elif e - s >= FREEZE_FAIL:
            middle.append((s, e))
        elif e - s >= FREEZE_WARN:
            short.append((s, e))

    def said(spans: list[tuple[float, float]]) -> str:
        return "FREEZE " + ", ".join(f"{s:.1f}~{e:.1f}초에 화면이 멈춤" for s, e in spans)

    warns = [said(short)] if short else []
    if middle:
        return clip, duration, [said(middle)], []
    if end - start < MIN_KEEP * seconds:
        return clip, duration, [f"FREEZE 움직이는 부분이 {end - start:.1f}초뿐"], []
    if start > 0 or end < duration:
        return trim_clip(clip, start, end), round(end - start, 3), [], warns
    return clip, duration, [], warns


async def check_clip(
    ctx: ThemeContext, theme: Theme, scene: str, index: int, first: bytes, clip: bytes, seconds: int
) -> tuple[bytes, float, list[str], list[str]]:
    """후보 1개: 멈춤 확인(앞뒤 정지 화면 잘라 냄) → 장면 뽑기 → 검토.
    (영상, 실제 길이, 실패 사유, WARN 사유). 영상 대역(VIDEO_PROVIDER=fake)이면 멈춤 확인까지(#716).
    """
    body = ctx.prompt.body
    cut = theme[CUTS_KEY[scene]][index - 1]
    try:
        clip, length, frozen, freeze_warns = await local(ctx, cut_freezes, clip, seconds)
        if frozen or ctx.settings.video_provider == "fake":
            return clip, length, frozen, freeze_warns  # 대역 영상은 장면 뽑기·검토를 하지 않음
        frames = await local(ctx, video_frames, clip, FRAME_EVERY, FRAME_COUNT)
        review = await ctx.review_llm.generate(
            system=body.VIDEO_REVIEW_SYSTEM,
            user=body.video_review_user(
                theme,
                cut,
                body.cut_shows_target(theme, scene, index),
                body.cut_has_mungchi(scene, index, len(theme[CUTS_KEY[scene]])),
                body.cut_reveals_answer(scene),
            ),
            output=GeneratedVideoReview,
            call_type=THEME_CALL_TYPE,
            prompt_version=ctx.prompt.version,
            max_tokens=ctx.settings.theme_review_max_tokens,
            deadline=ctx.deadline,
            timeout=ctx.settings.theme_llm_timeout,
            max_retries=ctx.settings.theme_llm_retries,
            images=[first, *frames, *review_examples()],
        )
    except LlmUnavailable as exc:
        return clip, 0.0, [f"VIDEO_CALL {exc.code}"], []
    except (RuntimeError, subprocess.SubprocessError) as exc:  # 장면 뽑기(ffmpeg) 실패
        return clip, 0.0, [f"VIDEO_FRAMES {type(exc).__name__}"], []
    fails, warns, shape = check_review(review.data.model_dump(), VIDEO_REVIEW_IDS)
    return (
        clip,
        length,
        shape + [f"{x['id']} {x['reason']}" for x in fails],
        freeze_warns + [f"{x['id']} {x['reason']}" for x in warns],
    )


async def film(
    ctx: ThemeContext,
    theme: Theme,
    scene: str,
    index: int,
    first: bytes,
    seconds: int,
    count: int | None = None,
) -> tuple[bytes | None, list[str], list[str], float]:
    """컷 1개: 후보 생성(Veo 한 번에 theme_video_candidates개) → 후보마다 검사(check_clip, 동시) →
    처음 통과한 후보를 씀. 모두 실패하면 사유를 넣어 다시(상한·마감), 그다음 안전판.

    (영상, 끝내 실패한 사유, 통과한 검토의 WARN 사유, 실제 길이).
    """
    assert ctx.video is not None
    body = ctx.prompt.body
    cut = theme[CUTS_KEY[scene]][index - 1]
    count = count or ctx.settings.theme_video_candidates
    feedback: list[str] = []
    bad: list[str] = []
    # 시도마다 떨어진 사유(wk1g5 11-30: 세 번 떨어진 컷에 마지막 사유만 남아 앞 두 번 원인을 몰랐음)
    history: list[str] = []
    last: tuple[bytes, float] | None = None
    # #779(사용자 결정 2026-11-18): 다시 만들기까지 실패하면 정지 그림 전에 안전한 버전으로 한 번 더
    tries = [False] * (ctx.settings.theme_video_max_regen + 1)
    tries += [True] if ctx.settings.theme_video_safe_retry else []
    for attempt, safe in enumerate(tries):
        if attempt and not ctx.can_redraw():
            bad = [*bad, DEADLINE_REASON]
            history.append(DEADLINE_REASON)
            break
        try:
            clips = await ctx.video.generate_many(
                body.video_prompt(theme, scene, index, cut, feedback, safe=safe),
                first,
                count=count,
                seconds=seconds,
                prompt_version=ctx.prompt.version,
                deadline=ctx.deadline,
                # #779 설계 C표: 공중 손짓(뭉치가 나오는 사람 컷만, 설계 v2)·야생 동물 만지기
                negative=body.video_negative(theme, scene, index),
            )
        except LlmUnavailable as exc:
            bad = [f"VIDEO_CALL {exc.code}"]
            history += [f"시도{attempt + 1} {r}" for r in bad]
            if exc.code == "LLM_DEADLINE_EXCEEDED":
                break
            feedback = uniq([*feedback, *bad])
            continue
        checked = await asyncio.gather(
            *(check_clip(ctx, theme, scene, index, first, clip, seconds) for clip in clips)
        )
        for clip, length, fails, warns in checked:  # 후보 순서대로 처음 통과한 것
            if not fails:
                if safe:  # 앞 시도의 실패 사유와 함께 안전한 버전으로 대신했다고 남김
                    warns = [*warns, *(f"{SAFE_NOTE}: {r}" for r in history or ["?"])]
                elif history:
                    warns = [*warns, *(f"{RETRY_NOTE}: {r}" for r in history)]
                return clip, [], warns, length
        bad = uniq([r for _, _, fails, _ in checked for r in fails])
        history += [f"시도{attempt + 1} {r}" for r in bad]
        # 이어짐 사유로만 떨어진 후보 중 가장 늦게 찍은 것(끝내 실패할 때 쓸 영상)
        last = next(
            ((c, n) for c, n, f, _ in checked if f and all(r.startswith(FALLBACK_OK) for r in f)),
            last,
        )
        if any("LLM_DEADLINE_EXCEEDED" in r for r in bad):
            break
        feedback = uniq([*feedback, *(r for r in bad if not r.startswith("VIDEO_FRAMES"))])
    if last is not None:
        return last[0], [], [f"{FALLBACK_NOTE}: {r}" for r in history], last[1]
    return None, history or bad, [], 0.0


async def face_cut(
    ctx: ThemeContext, images: dict[str, bytes], key: str, seconds: int
) -> tuple[bytes | None, list[str], list[str], float]:
    """표정 그림 두 장 컷(#779 A안, Veo 없음). film과 같은 꼴(영상, 실패 사유, WARN, 길이).
    끝 그림이 없거나 이어 붙이기가 실패하면 실패 사유로 돌려 움직이는 그림으로 대신하게 한다."""
    assert ctx.video is not None
    end = images.get(cut_layout.end_key(key))
    if end is None:
        return None, ["FACE 끝 표정 그림 없음"], [], 0.0
    try:
        clip = await local(ctx, two_face_clip, images[key], end, float(seconds), ctx.video.size)
    except (RuntimeError, subprocess.SubprocessError) as exc:
        return None, [f"FACE 이어 붙이기 실패 {type(exc).__name__}"], [], 0.0
    return clip, [], [], float(seconds)


async def run_cut(
    ctx: ThemeContext, images: dict[str, bytes], key: str, seconds: int
) -> tuple[bytes | None, list[str], list[str], float]:
    """달리기 합성 컷(#779 ②안, Veo 없음). film과 같은 꼴. 자세 그림이 하나뿐이면 WARN을 남기고
    그 하나로, 없거나 합성이 실패하면 실패 사유로 돌려 길 배경 움직이는 그림으로 대신하게 한다."""
    assert ctx.video is not None
    _, *names = cut_layout.run_keys(key)
    steps = [images[n] for n in names if n in images]
    if not steps:
        return None, ["RUN 달리기 자세 그림 없음"], [], 0.0
    warns = [] if len(steps) == len(names) else ["RUN 달리기 자세 그림 하나로 합성(발 바뀜 없음)"]
    try:
        clip = await local(ctx, run_clip, images[key], steps, float(seconds), ctx.video.size)
    except (RuntimeError, ValueError, subprocess.SubprocessError) as exc:
        return None, [f"RUN 합성 실패 {type(exc).__name__}"], [], 0.0
    return clip, [], warns, float(seconds)


async def join_and_put(
    ctx: ThemeContext, scene: str, clips: list[bytes], durations: list[float]
) -> tuple[str | None, str | None]:
    """(S3 키, 실패 사유)."""
    assert ctx.storage is not None
    try:
        joined = await local(ctx, join_xfade, clips, durations)
    except (RuntimeError, ValueError, subprocess.SubprocessError) as exc:
        logger.exception("theme video join failed scene=%s", scene)
        return None, f"JOIN {type(exc).__name__}"
    try:
        return await upload(ctx.storage, ctx.run_id, scene, "mp4", joined), None
    except Exception as exc:  # boto3·botocore 예외가 여러 종류라 넓게 받음
        logger.exception("theme video upload failed scene=%s", scene)
        return None, f"UPLOAD {type(exc).__name__}"


async def generate_videos(state: ThemeState, runtime: Runtime[ThemeContext]) -> ThemeState:
    ctx = runtime.context
    partial = bool(state.get("partial"))
    redo = state.get("redo_videos") or []
    if partial and not redo:
        return {}  # 부분 다시 생성에서 영상은 그대로(#537)
    if ctx.video is None:
        return {**kept_videos(state, []), "media_warnings": [warning("VIDEO", "ALL", VIDEO_OFF)]}
    if ctx.deadline - ctx.clock() < ctx.settings.theme_video_min_seconds:
        return {
            **kept_videos(state, []),
            "media_warnings": [warning("VIDEO", "ALL", VIDEO_DEADLINE)],
        }
    theme = state["theme"]
    assert theme is not None
    # #779: 컷 길이는 그 장면 컷 수에 맞춤(새 테마 6컷 4초씩, 예전 4컷 초안 4·6·8·6초)
    lengths_of = {
        s: [
            int(x)
            for x in cut_seconds(len(theme[CUTS_KEY[s]]), ctx.settings.theme_video_cut_seconds)
        ]
        for s in CUT_SCENES
    }
    images = state.get("scene_images") or {}
    warnings: list[dict] = []
    scenes = []
    for scene in CUT_SCENES:
        if scene in (state.get("video_skip") or []) or (partial and scene not in redo):
            continue  # 컷 그림 실패 경고는 generate_images가 남김
        scenes.append(scene)
    jobs = [(scene, i) for scene in scenes for i in range(1, len(lengths_of[scene]) + 1)]
    reuse = reused_clips(state, scenes, lengths_of)

    async def kept(key: str) -> tuple[bytes | None, list[str], list[str], float]:
        clip, length = reuse[key]
        return clip, [], [], length

    def make(scene: str, i: int):  # noqa: ANN202 (컷 하나 만드는 코루틴)
        n, key, length = len(lengths_of[scene]), f"{scene}{i}", lengths_of[scene][i - 1]
        spec = cut_layout.spec(scene, i, n)
        if n != 4 and spec.two_faces:  # 표정 그림 두 장(#779 A안)
            return face_cut(ctx, images, key, length)
        if n != 4 and spec.run_comp:  # 달리기 합성(#779 ②안)
            return run_cut(ctx, images, key, length)
        if key in reuse:  # 다시 만들기: 잘 나온 컷은 저장해 둔 영상 그대로(2026-11-30)
            return kept(key)
        # 그림이었던 컷만 골라 다시 찍을 때는 후보를 늘림(2026-11-30). 전부 다시 찍을 때는 그대로
        count = REGEN_CANDIDATES if any(k.startswith(scene) for k in reuse) else None
        return film(ctx, theme, scene, i, images[key], length, count)

    results = await asyncio.gather(*(make(scene, i) for scene, i in jobs))
    filmed = dict(zip(jobs, results, strict=True))
    if jobs and ctx.settings.video_provider == "fake":
        warnings.append(warning("VIDEO", "ALL", FAKE_REVIEW_SKIPPED))
    keys: dict[str, str] = {}
    lengths: dict[str, list[float]] = {}
    clip_keys = await put_clips(ctx, state, filmed, reuse, warnings)
    for scene in scenes:
        durations = lengths_of[scene]
        cuts = [filmed[(scene, i)] for i in range(1, len(durations) + 1)]
        clips: list[bytes] = []
        actual: list[float] = []
        broken = None
        for i, (clip, bad, warns, length) in enumerate(cuts, 1):
            warnings += [warning("VIDEO", f"{scene}{i}", w) for w in warns]
            if clip is None:  # 끝내 실패한 컷은 움직이는 그림 컷으로 대신
                warnings += [
                    warning("VIDEO", scene, f"{scene}{i} 영상 {r}, {STILL_NOTE}")
                    for r in bad or ["?"]
                ]
                try:
                    clip = await local(
                        ctx, still_clip, images[f"{scene}{i}"], durations[i - 1], ctx.video.size
                    )
                except (RuntimeError, subprocess.SubprocessError) as exc:
                    broken = f"{scene}{i} {STILL_NOTE} 실패 {type(exc).__name__}"
                    break
                length = float(durations[i - 1])
            clips.append(clip)
            actual.append(length)
        if broken:
            warnings.append(warning("VIDEO", scene, broken))
            continue
        key, error = await join_and_put(ctx, scene, clips, actual)
        if key:
            keys[scene] = key
            lengths[scene] = actual
            logger.info("theme video %s %.1fs model=%s", scene, sum(actual), ctx.video.model)
        else:
            warnings.append(warning("VIDEO", scene, error or "JOIN"))
    assets = {**(state.get("assets") or {}), **clip_keys}
    if not partial:
        return {
            "video_keys": keys,
            "video_durations": lengths,
            "media_warnings": warnings,
            "assets": assets,
        }
    merged = kept_videos(state, list(keys))
    merged["assets"] = assets
    merged["video_keys"] |= keys
    merged["video_durations"] |= lengths
    return {**merged, "media_warnings": warnings}


REGEN_CANDIDATES = 2  # 다시 만들기로 다시 찍는 컷의 Veo 후보 수(사용자 결정 2026-11-30)


def reused_clips(
    state: ThemeState, scenes: list[str], lengths_of: dict[str, list[int]]
) -> dict[str, tuple[bytes, float]]:
    """다시 만들기(영상만)에서 다시 찍지 않을 컷: 컷 키 → (저장해 둔 컷 영상, 그 컷 실제 길이).

    사용자 결정 2026-11-30: 그림으로 바뀐 컷만 다시 찍고 잘 나온 컷은 그대로. 그림으로 바뀐 컷이
    없으면(관리자가 다른 까닭으로 누름) 예전처럼 전부 다시 찍는다. 컷 그림을 다시 그린 장면은 옛
    영상이 새 그림과 안 맞아 전부 다시 찍는다."""
    if not state.get("partial"):
        return {}
    clips = state.get("cut_clips") or {}
    redrawn = set(state.get("redo_images") or [])
    durations = state.get("video_durations") or {}
    out: dict[str, tuple[bytes, float]] = {}
    for scene in scenes:
        n = len(lengths_of[scene])
        filmed = [
            f"{scene}{i}"
            for i in range(1, n + 1)
            if n != 4
            and not cut_layout.spec(scene, i, n).two_faces
            and not cut_layout.spec(scene, i, n).run_comp
        ]
        have = [k for k in filmed if f"{k}{CLIP_TAIL}" in clips]
        old = durations.get(scene) or []
        if f"{scene}1" in redrawn or len(have) == len(filmed) or len(old) != n:
            continue
        for k in have:
            i = int(k[len(scene) :])
            out[k] = (clips[f"{k}{CLIP_TAIL}"], float(old[i - 1]))
    return out


async def put_clips(
    ctx: ThemeContext,
    state: ThemeState,
    filmed: dict,
    reuse: dict[str, tuple[bytes, float]],
    warnings: list[dict],
) -> dict[str, str]:
    """영상 모델로 찍어 쓴 컷 영상을 재료로 올림(다시 만들기 때 그 컷은 다시 찍지 않으려고).
    다시 쓴 컷은 원래 키가 이미 재료에 있다. 올리기 실패는 경고만(그 컷은 다음에 다시 찍힘)."""
    assert ctx.storage is not None
    keys: dict[str, str] = {}
    for (scene, i), (clip, _bad, _warns, _length) in filmed.items():
        key = f"{scene}{i}"
        n = len(state["theme"][CUTS_KEY[scene]])
        spec = cut_layout.spec(scene, i, n)
        if clip is None or key in reuse or n == 4 or spec.two_faces or spec.run_comp:
            continue
        try:
            keys[f"{key}{CLIP_TAIL}"] = await upload(
                ctx.storage, ctx.run_id, f"{key}{CLIP_TAIL}", "mp4", clip
            )
        except Exception as exc:  # boto3·botocore 예외가 여러 종류라 넓게 받음
            logger.exception("theme cut clip upload failed cut=%s", key)
            warnings.append(warning("VIDEO", key, f"CLIP_UPLOAD {type(exc).__name__}"))
    return keys


def kept_videos(state: ThemeState, made: list[str]) -> ThemeState:
    """부분 다시 생성(#537): 원래 영상 중 남길 것. 컷 그림을 다시 그렸는데 새 영상을 못 만든 장면은
    옛 그림으로 찍은 영상이라 뺀다(처음 생성에서 영상을 못 만들면 빼는 것과 같음). 영상만 다시
    만들다 실패한 장면은 원래 영상을 그대로 둔다."""
    if not state.get("partial"):
        return {}
    redrawn = {
        s for s in state.get("redo_videos") or [] if f"{s}1" in (state.get("redo_images") or [])
    }
    stale = redrawn - set(made)
    return {
        "video_keys": {k: v for k, v in (state.get("video_keys") or {}).items() if k not in stale},
        "video_durations": {
            k: v for k, v in (state.get("video_durations") or {}).items() if k not in stale
        },
    }
