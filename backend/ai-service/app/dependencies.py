"""라우터 의존성: 기동(lifespan) 때 app.state에 둔 LLM·임베딩 클라이언트를 요청에서 꺼낸다.

공급자 모듈(app/llm/)이 웹 프레임워크와 앱 상태 필드 이름을 모르게 여기에 모은다 (#1107).
테스트는 이 함수들을 키로 app.dependency_overrides에서 교체한다.
"""

from fastapi import Request

from app.llm.base import LlmClient
from app.llm.embeddings import EmbeddingClient


def get_llm(request: Request) -> LlmClient:
    """기동 시 만든 app.state.llm."""
    return request.app.state.llm


def get_explanation_llm(request: Request) -> LlmClient:
    """기동 시 만든 app.state.explanation_llm (#477)."""
    return request.app.state.explanation_llm


def get_theme_llms(request: Request) -> tuple[LlmClient, LlmClient]:
    """기동 시 만든 테마 생성·검토 클라이언트 (#437)."""
    return request.app.state.theme_llm, request.app.state.theme_review_llm


def get_report_llm(request: Request) -> LlmClient:
    """기동 시 만든 리포트 서술 전용 클라이언트 app.state.report_llm (#747)."""
    return request.app.state.report_llm


def get_embedder(request: Request) -> EmbeddingClient:
    """기동 시 만든 app.state.embedder (#467)."""
    return request.app.state.embedder
