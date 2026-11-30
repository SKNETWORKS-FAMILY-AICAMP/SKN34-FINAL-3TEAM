"""테마 초안 시험 공통 설정."""

import pytest


@pytest.fixture
def final_review():
    """#971 설계 v2: 일반 생성의 마지막 글 검토는 기본 끔 — 그 검토 동작을 보는 시험만 켬."""
    from app.config import get_settings

    settings = get_settings()
    before = settings.theme_final_review
    settings.theme_final_review = True
    yield
    settings.theme_final_review = before


@pytest.fixture(autouse=True)
def one_mission_candidate(monkeypatch: pytest.MonkeyPatch) -> None:
    """#971 미션 고르기: 그래프 시험은 미션을 하나씩 부르는 순서(첫 판 실패 → 다음 판)를 전제로
    짜여 있어 후보 1개로 돈다. 후보 여러 개 고르기는 test_design_971_free에서 따로 봄."""
    from app.theme_draft.nodes import mission

    monkeypatch.setattr(mission, "MISSION_CANDIDATES", 1)
