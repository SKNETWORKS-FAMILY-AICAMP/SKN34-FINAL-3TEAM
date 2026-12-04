"""주간 테마 초안 1회 생성 (api-spec 4.2, class-diagram 5.5, #437).

- 요청 1번에 그래프를 한 번 끝까지 실행한다. 그래프 안에서 실패한 부분만 실패 사유를 넣어 상한까지
  다시 만들고, 마감(theme_draft_deadline)까지 남은 시간이 부족하면 다음 재생성을 시작하지 않는다.
- 끝내 실패하면 200 + failure. 형식 밖 LLM 응답은 502, 그 밖 실패·마감 초과는 503. 그래프 전체가
  마감 + theme_draft_hang_grace(기준안 30초)를 넘기면 끊고 503(#782 설계 v11 운영 그물).
- 테마 모델 설정이 틀리면(검토 모델 = 생성 모델, 키 없음) 이 경로만 503(NotReadyRunner).
- 글 단계(줄거리·미션·대화·글 검토) 뒤 그림·영상·움직임. 그림 클라이언트나 저장소가 없으면
  images·videos·motions는 빈 값이고 warnings(IMAGE) "그림 설정 없음".
- 응답 regen은 부분 다시 생성 재료와 다시 만들 수 있는 대상(#537, app/theme_draft/regen.py). 요청에
  regenerate가 있으면 원래 결과에서 고른 대상만 다시 만들고 나머지는 원래 값 그대로 돌려준다.
"""

import asyncio
import logging
import re
import time
from functools import lru_cache
from pathlib import Path
from typing import Any, Protocol

from app.config import Settings
from app.errors import ApiError
from app.followup.models import LlmVersions
from app.llm.base import LlmClient, LlmUnavailable
from app.llm.media import ImageClient, VideoClient
from app.mission_draft.service import MissionDraftService
from app.prompt_versions.registry import ActiveVersions
from app.theme_draft.checks import (
    DAY_TYPE,
    DAYS,
    easy_reason,
    easy_reason_draft,
    helper_repeats,
    public_theme,
)
from app.theme_draft.graph import build_graph
from app.theme_draft.models import (
    ThemeDraftRequest,
    ThemeDraftResponse,
    ThemeFailureResult,
    ThemeWarning,
)
from app.theme_draft.nodes import ThemeContext, ThemeState, plan_client
from app.theme_draft.regen import bundle
from app.theme_draft.storage import ThemeStorage, new_run_id

logger = logging.getLogger(__name__)

DAY_PREFIX = re.compile(r"^(MON|TUE|WED|THU|FRI)\s+(.+)$")
# 컷에 딸린 그림(끝 표정 END·달리기 자세 POSE·RUNA·RUNB, #779)도 그림 이름. 예전 꼴은 INTRO5END를
# 못 읽어 모든 그림에 넣었음
IMAGE_PREFIX = re.compile(
    r"^(MON|TUE|WED|THU|FRI|(?:INTRO|OUTRO)[1-6](?:END|POSE|RUNA|RUNB)?)\s+(.+)$"
)
# 기본 뭉치 그림(기준안, 앱 원본 솜뭉치 그림이 저장되면 바꿈)
MUNGCHI_IMAGE = Path(__file__).parent / "assets" / "mungchi-2d.png"


@lru_cache
def base_mungchi() -> bytes:
    return MUNGCHI_IMAGE.read_bytes()


class ThemeDraftRunner(Protocol):
    async def run(self, request: ThemeDraftRequest, deadline: float) -> ThemeDraftResponse: ...


class NotReadyRunner:
    """테마 모델 설정이 틀린 동안의 자리. 재시도해도 결과가 같으므로 retryable=False."""

    def __init__(self, detail: str | None = None) -> None:
        self.detail = detail

    async def run(self, request: ThemeDraftRequest, deadline: float) -> ThemeDraftResponse:
        raise ApiError(
            503, "AI_UNAVAILABLE", "테마 초안 생성 준비 안 됨", self.detail, retryable=False
        )


def initial_state(request: ThemeDraftRequest) -> ThemeState:
    """previousFailures → 처음부터 넣을 사유. THEME·REVIEW는 줄거리, MISSION은 요일별 미션.

    MISSION 사유는 "<요일> <검사 코드> <자세히>"이고 요일이 없으면 다섯 요일 모두에 넣는다.
    IMAGE 사유는 "<그림 이름> <검사 코드> <자세히>"(그림 이름 MON~FRI·INTRO1~n·OUTRO1~n·끝 표정
    그림 INTRO5END 등·달리기 자세 그림 INTRO4RUNA 등)면 그 그림을 그릴 때마다, 이름이 없으면 모든
    그림에 넣는다(설계 "IMAGE는 그림 단계에서 씀").
    """
    plan_feedback: list[tuple[str, list[str]]] = []
    seed: dict[str, list[str]] = {}
    image_seed: dict[str, list[str]] = {}
    for failure in request.previous_failures:
        if failure.stage in ("THEME", "REVIEW"):
            plan_feedback.append((failure.stage, list(failure.reasons)))
        elif failure.stage == "MISSION":
            for reason in failure.reasons:
                m = DAY_PREFIX.match(reason.strip())
                for day in [m.group(1)] if m else DAYS:
                    seed.setdefault(day, []).append(m.group(2) if m else reason.strip())
        elif failure.stage == "IMAGE":
            for reason in failure.reasons:
                m = IMAGE_PREFIX.match(reason.strip())
                image_seed.setdefault(m.group(1) if m else "*", []).append(
                    m.group(2) if m else reason.strip()
                )
    return {
        "plan_feedback": plan_feedback,
        "plan_attempts": 0,
        "request_seed": seed,
        "image_seed": image_seed,
        "mission_seed": {},
        "review_runs": 0,
        "partial": request.regenerate is not None,  # 부분 다시 생성(#537): restore부터
    }


def warnings_of(state: ThemeState) -> list[ThemeWarning]:
    # 부분 다시 생성(#537): 원래 경고 중 다시 만들지 않은 항목 것을 먼저
    out: list[ThemeWarning] = [ThemeWarning(**w) for w in state.get("base_warnings") or []]
    for day in DAYS:
        out += [
            ThemeWarning(stage="MISSION", item=day, reason=r)
            for r in (state.get("mission_warnings") or {}).get(day) or []
        ]
    for day in DAYS:
        out += [
            ThemeWarning(stage="DIALOGUE", item=day, reason=r)
            for r in (state.get("dialogue_omitted") or {}).get(day) or []
        ]
    for item in state.get("review_warnings") or []:
        days = item.get("days") or []
        out.append(
            ThemeWarning(
                stage="REVIEW", item=" ".join([item["id"], *days]), reason=item.get("reason") or ""
            )
        )
    out += [ThemeWarning(**w) for w in state.get("plan_flags") or []]  # #971 설계 확인 필요
    out += [ThemeWarning(**w) for w in state.get("day_flags") or []]  # #971 요일 확인 필요
    out += [ThemeWarning(**w) for w in state.get("media_warnings") or []]  # 그림·영상·움직임
    return out


def unique_warnings(warnings: list[ThemeWarning]) -> list[ThemeWarning]:
    seen: set[tuple[str, str, str]] = set()
    out: list[ThemeWarning] = []
    for w in warnings:
        if (k := (w.stage, w.item, w.reason)) not in seen:
            seen.add(k)
            out.append(w)
    return out


def helper_warnings(theme: dict | None, request: ThemeDraftRequest | None) -> list[ThemeWarning]:
    """같은 학년 최근 4주 테마와 같은 돕는 사람(#971 반복 막기, 다시 쓰지 않고 표시만)."""
    if not theme or request is None:
        return []
    from app.theme_draft.prompts import recent_helpers

    if hits := helper_repeats(theme, recent_helpers(request)):
        reason = f"같은 학년 최근 4주 테마와 같은 돕는 사람 확인 필요: {', '.join(hits)}"
        return [ThemeWarning(stage="REVIEW", item="HELPER_REPEAT", reason=reason)]
    return []


def assemble(
    state: ThemeState,
    model: str,
    prompt_version: str,
    request: ThemeDraftRequest | None = None,
) -> ThemeDraftResponse:
    theme = state.get("theme")
    drafts = state.get("drafts") or {}
    dialogues = state.get("dialogues") or {}
    failure = state.get("failure")
    payload: dict[str, Any] = {
        "theme": public_theme(theme) if theme else None,
        "missions": [
            {
                "day": d,
                "thinkingType": DAY_TYPE[d],
                "draft": easy_reason_draft(drafts[d]),  # 사용자 11-13 까닭 → 이유
                # #971: 작가가 후보에서 고른 뒤 좁힌 요청(plan_theme이 ctx.request를 바꿈)의 코드
                "standardCodes": [s.code for s in request.mission_for(DAY_TYPE[d]).standards]
                if request
                else [],
            }
            for d in DAYS
            if theme and d in drafts
        ],
        "dialogues": [
            # 사용자 11-13 까닭 → 이유(대화도 학생 화면, 4l wk1g5 월 '흔적이 생긴 까닭')
            {"day": d, "lines": [{**x, "text": easy_reason(x["text"])} for x in dialogues[d]]}
            for d in DAYS
            if theme and dialogues.get(d)
        ],
        "images": state.get("image_keys") or {},
        "videos": state.get("video_keys") or {},
        "motions": state.get("motions") or {},  # ThemeMotion으로 검증
        # 부분 다시 생성은 원래 경고에 같은 호칭 경고가 있을 수 있어 같은 줄은 하나만
        "warnings": unique_warnings([*warnings_of(state), *helper_warnings(theme, request)]),
        "failure": ThemeFailureResult(**failure) if failure else None,
        "versions": LlmVersions(model=model, prompt=prompt_version),
        "regen": bundle(state),
    }
    return ThemeDraftResponse.model_validate(payload)


class ThemeDraftGraphRunner:
    """테마 그래프 실행과 응답 조립. 미션은 미션 초안 장치를 테마 생성 모델로 재사용한다.

    그림·영상 클라이언트와 저장소는 선택(없으면 그 단계를 건너뛰고 경고).
    """

    def __init__(
        self,
        llm: LlmClient,
        review_llm: LlmClient,
        settings: Settings,
        versions: ActiveVersions | None = None,
        *,
        image: ImageClient | None = None,
        video: VideoClient | None = None,
        storage: ThemeStorage | None = None,
        mungchi: bytes | None = None,
    ) -> None:
        self._llm = llm
        self._review_llm = review_llm
        self._settings = settings
        self._versions = versions or ActiveVersions()
        self._image, self._video, self._storage = image, video, storage
        self._mungchi = mungchi

    async def run(self, request: ThemeDraftRequest, deadline: float) -> ThemeDraftResponse:
        prompt = self._versions.prompt("themeDraft")
        context = ThemeContext(
            request=request,
            settings=self._settings,
            llm=self._llm,
            review_llm=self._review_llm,
            # 사용자 결정 2026-11-27(#971): 미션 초안도 작가 모델(terra) — 같은 입력 비교에서
            # 예시 답 결함 luna 28 → terra 16
            missions=MissionDraftService(
                plan_client(self._settings, self._llm, self._review_llm),
                self._settings,
                self._versions,
            ),
            prompt=prompt,
            deadline=deadline,
            clock=time.monotonic,
            image=self._image,
            video=self._video,
            storage=self._storage,
            run_id=new_run_id(),
            mungchi=self._mungchi or (base_mungchi() if self._image else b""),
        )
        # #782 설계 v11(운영 그물): 그래프 전체를 마감 + 여유(기준안 30초)에서 끊는다. 8차 측정에서
        # 테마 하나가 끝나지 않고 기다려 작업을 붙잡음(원인 못 찾음). 기존 계약 503(다시 시도 가능)
        limit = max(1.0, deadline - time.monotonic()) + self._settings.theme_draft_hang_grace
        started = time.monotonic()
        logger.info(
            "theme draft start run=%s grade=%s week=%s partial=%s",
            context.run_id,
            request.grade,
            request.week_start,
            request.regenerate is not None,
        )
        try:
            state = await asyncio.wait_for(
                build_graph().ainvoke(initial_state(request), context=context), timeout=limit
            )
        except TimeoutError as exc:
            raise unavailable(context.run_id, started, GRAPH_TIMEOUT, None, None, True) from exc
        except LlmUnavailable as exc:
            raise unavailable(
                context.run_id, started, exc.code, exc.model, exc.status, exc.retryable
            ) from exc
        failure = state.get("failure") or {}
        logger.info(
            "theme draft end run=%s elapsed=%.0fs failure=%s",
            context.run_id,
            time.monotonic() - started,
            failure.get("stage"),
        )
        return assemble(state, self._llm.model, prompt.version, context.request)


GRAPH_TIMEOUT = "THEME_GRAPH_TIMEOUT"  # 그래프 전체가 마감 + 여유를 넘김(#782 운영 그물)


def unavailable(
    run_id: str,
    started: float,
    code: str,
    model: str | None,
    status: int | None,
    retryable: bool,
) -> ApiError:
    """테마 실행 실패 → 502·503과 사유(#1169). 형식 밖 LLM 응답은 502, 그 밖은 503.

    운영에서 503이 외부 모델 실패인지 알 수 없었음(로그 없음) → 외부 모델 이름·제공자 HTTP 상태·
    오류 코드를 WARNING 로그와 응답 upstream 칸에 남기고 learning이 check_results에 기록한다.
    비밀값·프롬프트·생성 글은 넣지 않는다. 502는 늘 재시도 가능, 503은 받은 retryable(마감 초과는
    True).
    """
    invalid = code == "LLM_INVALID_OUTPUT"
    status_code = 502 if invalid else 503
    logger.warning(
        "theme draft failed run=%s elapsed=%.0fs status=%s code=%s model=%s provider_status=%s",
        run_id,
        time.monotonic() - started,
        status_code,
        code,
        model,
        status,
    )
    upstream = {k: v for k, v in {"model": model, "status": status, "code": code}.items() if v}
    if invalid:
        return ApiError(
            502, "AI_BAD_RESPONSE", "테마 초안 형식 오류", retryable=True, upstream=upstream
        )
    return ApiError(503, "AI_UNAVAILABLE", "AI 처리 실패", retryable=retryable, upstream=upstream)


class ThemeDraftService:
    def __init__(self, runner: ThemeDraftRunner, settings: Settings) -> None:
        self._runner = runner
        self._settings = settings

    async def generate(self, request: ThemeDraftRequest) -> ThemeDraftResponse:
        deadline = time.monotonic() + self._settings.theme_draft_deadline
        return await self._runner.run(request, deadline)
