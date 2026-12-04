"""주간 테마 초안 그래프 노드 공통: 상태·실행 컨텍스트·피드백 나누기 (class-diagram 5.5).

요일별 노드(미션·대화)는 Send로 병렬 실행되므로 요일 키로 합쳐지는 상태 칸은 사전 합치기
reducer를 쓴다. 요일 값이 빈 목록·None이면 '그 요일 문제 없음'이다
(다시 만들어 통과하면 이전 값을 지운다).
"""

import asyncio
import operator
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Annotated, Any, TypedDict

from app.config import Settings
from app.llm.base import LlmClient
from app.llm.media import ImageClient, VideoClient
from app.mission_draft.models import Draft, Failure
from app.mission_draft.service import MissionDraftService
from app.prompt_versions.models import PromptChoice
from app.theme_draft.models import ThemeDraftRequest
from app.theme_draft.storage import ThemeStorage, new_run_id

THEME_CALL_TYPE = "THEME_DRAFT"  # 글 생성·검토 사용량 (api-spec 4.6)
# 기존 미션 초안 장치(FAILURE_FIX·CHECK_FIX)가 아는 검사. learning 검사 실패(previousFailures
# MISSION)도 여기로
EXISTING_MISSION_CHECKS = {
    "REQUIRED",
    "QUESTION_LENGTH",
    "LEAK",
    "STANDARD_CODE",
    "ELEMENT_CODE",
    "SHAPE",
}


def merge(old: dict | None, new: dict | None) -> dict:
    return {**(old or {}), **(new or {})}


class ThemeState(TypedDict, total=False):
    plan_feedback: list[tuple[str, list[str]]]  # 줄거리 다시 만들 때 넣는 (단계, 사유)
    plan_attempts: int
    plan_bad: list[str]
    fix_targets: dict[str, list[str]]  # fix_theme이 고칠 칸 경로 → 사유(비면 고칠 칸 없음)
    fix_attempts: int  # 지금 줄거리에서 칸 고쳐 쓰기 횟수(줄거리를 새로 만들면 0)
    theme: dict[str, Any] | None  # GeneratedTheme.model_dump()
    days_todo: list[str]  # 이번에 미션·대화를 (다시) 만들 요일
    request_seed: dict[str, list[str]]  # 요청 previousFailures의 MISSION 사유(요일별, 매번 넣음)
    image_seed: dict[
        str, list[str]
    ]  # 요청 previousFailures의 IMAGE 사유(그림 이름별, "*"는 모든 그림)
    mission_seed: dict[str, list[str]]  # 글 검토가 요일을 다시 보낼 때 넣는 사유
    drafts: Annotated[dict[str, Draft], merge]
    mission_failures: Annotated[dict[str, list[str]], merge]
    mission_warnings: Annotated[dict[str, list[str]], merge]
    # 요일 노드가 미션 뒤 고쳐 쓴 수사 연결 문장(빈 값은 그대로 둠, missions_done이 테마에 넣음)
    hook_fixes: Annotated[dict[str, str], merge]
    # 요일 노드가 미션 검토 '[지문]' 사유로 고쳐 쓴 그날 지문(#782 설계 v8, missions_done이 넣음)
    material_fixes: Annotated[dict[str, str], merge]
    # #971 새 흐름: 미션 단계가 고친 그날 문제 초안(그날 대화는 새로 씀)
    question_fixes: Annotated[dict[str, str], merge]
    # #971 한 묶음: 미션 단계가 문제 초안과 함께 고친 그날 단서·이어짐 {요일: {칸: 글}}
    bundle_fixes: Annotated[dict[str, dict[str, str]], merge]
    # #971 요일 두 번 고쳐도 안 될 때 뼈대부터 한 번 다시 했는지
    frame_redone: bool
    # #971 요일 고르기에서 끝내 통과하지 못해 '확인 필요'로 표시한 요일(응답 경고)
    day_flags: list[dict]
    # #971 설계 v2: 뼈대를 다시 짜도 남은 설계 검사·검토 사유(응답 경고 PLAN_FLAG)
    plan_flags: list[dict]
    # #971 2026-11-26: 설계 검토 SOURCE_REPEAT로 걸린 요일 {요일: [사유]} — 요일 고르기가 그
    # 요일만 고쳐 씀(한 주를 다시 쓰지 않음)
    source_repeat: dict[str, list[str]]
    # #971 2026-11-26: 요일 고르기에서 글을 고쳐 쓴 요일(끝맺음 요약을 다시 맞출지)
    rewritten_days: list[str]
    # #971 설계 v2: 요일 검토가 설계 문제(PLAN)를 짚어 뼈대부터 다시 한 횟수
    plan_redo: int
    pick_route: str
    dialogues: Annotated[dict[str, list[dict] | None], merge]
    # 요일 대화 경고(DIALOGUE): 끝내 실패해 빠진 요일의 사유
    dialogue_omitted: Annotated[dict[str, list[str]], merge]
    review_runs: int
    review_reasons: list[str]  # 마지막 검토 FAIL 사유
    # PASS·FAIL·AGAIN(형식만 틀림)·CLUE(단서만 고쳐 씀)·PLAN(줄거리부터)·DAYS(그 요일 미션·대화)
    # ·FOLLOW(그 요일 지문·다음 행동 칸 고쳐 쓰기, #971 — #782 v13 HELPER 자리)
    review_route: str
    clue_fixed: bool  # 글 검토 CLUE_LOGIC으로 단서 문장만 고쳐 쓰기를 한 번 했는지(실행마다 한 번)
    # #971: NEXT_FIT으로 지문·다음 행동 칸을 고친 요일(요일마다 한 번, 그 뒤 그 요일 NEXT_FIT FAIL은
    # 경고)
    follow_fixed_days: list[str]
    review_warnings: list[dict]
    failure: dict | None
    # 그림·영상·움직임(review_story PASS 뒤 차례로 실행)
    # 테마 옷 뭉치(뭉치가 나오는 그림의 참조, 모든 그림 검토의 비교 그림)
    outfit_image: bytes
    # MON~FRI 미션 그림, INTRO1~n·OUTRO1~n 컷 첫 그림, 끝 표정 그림(INTRO5END 등, #779 A안)·달리기
    # 자세 그림(INTRO4POSE·RUNA·RUNB 등, #779 ②안).
    # 통과한 것만
    scene_images: dict[str, bytes]
    image_keys: dict[str, str]  # 장면 → S3 키(INTRO·OUTRO는 4번째 컷 첫 그림)
    video_skip: list[str]  # 컷 그림이 끝내 실패해 영상을 만들지 않을 장면(INTRO·OUTRO)
    video_keys: dict[str, str]
    video_durations: dict[str, list[float]]  # 장면 → 실제 컷 길이(앞뒤 정지 화면을 잘라 낸 뒤)
    motions: dict[str, dict]  # 장면 → ThemeMotion 모양
    media_warnings: Annotated[list[dict], operator.add]  # {stage, item, reason}
    # 부분 다시 생성 재료 그림 S3 키(#537): OUTFIT·PERSON(인물 기준 = 처음 생성의 INTRO1)·
    # INTRO1~n·OUTRO1~n·끝 표정 그림(INTRO5END 등)·달리기 자세 그림(INTRO4POSE 등)
    assets: dict[str, str]
    # 부분 다시 생성(#537, restore가 채움). partial이 없으면 전체 생성
    partial: bool
    person_image: bytes | None  # 인물 기준 그림(부분 다시 생성은 처음 생성의 INTRO1을 그대로 씀)
    redo_images: list[str]  # 다시 그릴 그림(MON~FRI, INTRO1~n·OUTRO1~n)
    redo_videos: list[str]  # 다시 만들 영상(INTRO·OUTRO)
    # 부분 다시 생성에서 읽어 온 컷별 영상(INTRO1CLIP 등, 2026-11-30): 잘 나온 컷은 다시 찍지 않음
    cut_clips: dict[str, bytes]
    redo_motions: list[str]  # 다시 정할 장면 움직임
    redo_targets: list[str]  # 요청 대상(검토가 대상 밖을 고치려 하면 실패로 끝냄)
    base_warnings: list[dict]  # 원래 결과 경고 중 다시 만들지 않은 항목 것


def plan_client(settings: Settings, llm: LlmClient, review_llm: LlmClient) -> LlmClient:
    """theme_plan_model이 검토 모델과 같으면 검토 클라이언트, 그 밖(빈 값 포함)은 생성
    클라이언트."""
    plan = settings.theme_plan_model
    return review_llm if plan and plan == review_llm.model else llm


@dataclass
class ThemeContext:
    request: ThemeDraftRequest
    settings: Settings
    llm: LlmClient  # 테마 생성 모델
    review_llm: LlmClient  # 생성과 다른 검토 모델
    missions: MissionDraftService  # 미션 생성은 미션 초안 재사용(작가 모델로, 2026-11-27)
    prompt: PromptChoice  # themeDraft
    deadline: float
    clock: Callable[[], float] = field(default=time.monotonic)
    knowledge: dict[str, list[str]] | None = None  # #470 근거 자리(요일별), 지금은 비움
    image: ImageClient | None = None  # 없으면(버킷·키 없음) 그림·영상·움직임을 건너뜀
    video: VideoClient | None = None  # 없으면(THEME_VIDEO_ENABLED=false) 영상만 건너뜀
    storage: ThemeStorage | None = None
    run_id: str = field(default_factory=new_run_id)  # S3 theme-drafts/{run_id}/
    mungchi: bytes = b""  # 기본 뭉치 그림(assets/mungchi-2d.png)
    # 영상 컷 로컬 처리(ffmpeg) 동시 개수 상한(#1169, theme_video_cut_concurrency). 실행마다 하나
    cut_slots: asyncio.Semaphore | None = None

    def media_slot(self) -> asyncio.Semaphore:
        if self.cut_slots is None:
            self.cut_slots = asyncio.Semaphore(self.settings.theme_video_cut_concurrency)
        return self.cut_slots

    @property
    def grade(self) -> int:
        return self.request.grade

    @property
    def plan_llm(self) -> LlmClient:
        """한 주 설계·요일 글을 쓰는 클라이언트(#971 설계 v2, theme_plan_model). 2026-11-27부터 미션
        단계(미션 초안·예시 답·문제/자료 고쳐 쓰기)와 대화 다시 쓰기도 이것으로(사용자 결정)."""
        return plan_client(self.settings, self.llm, self.review_llm)

    def can_regenerate(self) -> bool:
        """글 단계에서 다음 다시 생성을 시작할 시간이 남았는지(마감까지
        theme_min_regen_seconds 이상). 그림을 그리는 실행이면 그림·영상·움직임 몫
        (theme_media_reserve_seconds)도 남겨 둔다 — 글 단계가 마감 직전까지 다시 쓰면 영상이
        '남은 시간 부족'으로 빠짐(#971, 사용자 결정 2026-11-26)."""
        reserve = self.settings.theme_media_reserve_seconds if self.image is not None else 0.0
        return self.deadline - self.clock() >= self.settings.theme_min_regen_seconds + reserve

    def can_redraw(self) -> bool:
        """그림·영상 단계에서 다시 그리기를 시작할 시간이 남았는지(몫을 따로 남기지 않음)."""
        return self.deadline - self.clock() >= self.settings.theme_min_regen_seconds


DEADLINE_REASON = "DEADLINE 마감까지 남은 시간이 부족해 다시 생성하지 않음"


def uniq(items: list[str]) -> list[str]:
    return list(dict.fromkeys(items))


def split_mission_feedback(reasons: list[str]) -> tuple[list[Failure], list[str]]:
    """'<검사 코드> <자세히>' 사유 → (미션 초안 previous_failures, 테마 부분에 덧붙일 문장)."""
    existing, theme = [], []
    for reason in reasons:
        check, _, rest = reason.partition(" ")
        if check in EXISTING_MISSION_CHECKS:
            existing.append(Failure(check=check, reason=rest.split()[0] if rest.strip() else check))
        else:
            theme.append(reason)
    return existing, uniq(theme)
