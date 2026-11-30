"""질문 분류·범위 확인 (FN-AGT-03).

대상·기간이 골라 둔 범위와 다르거나 불명확하면 임의로 정하지 않고 clarification으로 끝냄.
질문한 기간을 날짜로 정할 수 있으면 그 기간을 고를 선택지 하나를 붙임(#1123). 골라 둔 기간 그대로는
선택지로 주지 않음: 같은 질문을 다시 보내면 같은 되묻기가 반복되기 때문.
LLM 장애면 분류 없이 기본 수치(COUNT)만 계산해 규칙 응답 모드로 (P16).
"""

import re
from datetime import date

from langgraph.runtime import Runtime

from app.analysis_agent import prompts
from app.analysis_agent.context import AgentContext
from app.analysis_agent.models import (
    AnalysisRequest,
    Clarification,
    ClarificationOption,
    ResultScope,
)
from app.analysis_agent.nodes.events import status
from app.analysis_agent.state import AnalysisState
from app.llm.base import LlmUnavailable

CLARIFY_MESSAGES = {
    "OTHER_CHILD": (
        "지금은 골라 둔 자녀의 기록만 볼 수 있어요. 다른 자녀는 자녀를 바꾼 뒤 다시 물어봐 주세요."
    ),
    "DIFFERENT_PERIOD": "질문한 기간이 골라 둔 조회 기간과 달라요. 어느 기간을 볼지 골라 주세요.",
    "UNCLEAR": "어느 자녀의 어떤 기간 기록을 볼지 확인이 필요해요. 자녀와 기간을 골라 주세요.",
}
# 일일 리포트 고정 대화(#392)는 범위를 바꾸지 않고 다른 날 질문을 새 대화로 안내
DIFFICULTY_QUESTION = re.compile(r"어려워했|어려웠|어렵다고|어려운 점|힘들었|막혔")
PINNED_PERIOD_MESSAGE = (
    "이 대화는 {day} 일일 리포트로 고정돼 있어요. 다른 날은 새 대화에서 물어봐 주세요."
)
# 질문한 기간을 고를 선택지를 붙일 때의 안내 (#1123)
PERIOD_OPTION_MESSAGE = (
    "질문한 기간이 골라 둔 조회 기간({start} ~ {end})과 달라요. 아래 기간으로 볼까요? "
    "골라 둔 기간으로 보려면 기간을 빼고 다시 물어봐 주세요."
)
PINNED_OPTION_MESSAGE = (
    "이 대화는 {day} 일일 리포트로 고정돼 있어요. 아래 기간은 새 대화에서 볼 수 있어요."
)
PERIOD_OPTION_LABEL = "{start} ~ {end} 기록 보기"


async def classify(state: AnalysisState, runtime: Runtime[AgentContext]) -> AnalysisState:
    runtime.stream_writer(status("질문을 확인하는 중"))
    request = state["request"]
    try:
        result = await runtime.context.llm.generate(
            system=runtime.context.prompt.body.CLASSIFY_SYSTEM,
            user=runtime.context.prompt.body.build_classify_user(request, runtime.context.today),
            output=prompts.Classification,
            call_type="ANALYSIS",
            prompt_version=runtime.context.prompt.version,
            max_tokens=256,
            deadline=runtime.context.deadline,
        )
    except LlmUnavailable:
        return {"intent": "COUNT", "fallback_reason": "AI_UNAVAILABLE"}
    update: AnalysisState = {"intent": result.data.intent, "model": result.model}
    issue = result.data.scope_issue
    asked = _asked_period(result.data, runtime.context.today)
    if issue == "DIFFERENT_PERIOD" and asked == (request.scope.from_, request.scope.to):
        issue = "NONE"  # 질문한 기간이 이미 골라 둔 범위면 다시 묻지 않음 (선택지로 다시 물은 경우)
    if (
        issue == "NONE"
        and result.data.intent in ("OTHER", "CHILD_THOUGHTS", "REFLECTIONS")
        and DIFFICULTY_QUESTION.search(request.question)
    ):
        update["intent"] = "REFLECTIONS"
    if issue != "NONE":
        scope = request.scope
        current = ResultScope.model_validate(
            {"childId": scope.student_id, "from": scope.from_, "to": scope.to}
        )
        options: list[ClarificationOption] = []
        if issue == "DIFFERENT_PERIOD" and asked:
            start, end = asked
            options = [
                ClarificationOption(
                    label=PERIOD_OPTION_LABEL.format(start=start, end=end),
                    scope=ResultScope.model_validate(
                        {"childId": scope.student_id, "from": start, "to": end}
                    ),
                )
            ]
        update["clarification"] = Clarification(
            reason=issue,
            message=_clarify_message(issue, request, bool(options)),
            current=current,
            options=options,
        )
    return update


def _asked_period(data: prompts.Classification, today: date) -> tuple[date, date] | None:
    """질문한 기간. 순서가 틀렸거나 전부 오늘 뒤면 선택지로 쓰지 않음."""
    if data.scope_issue != "DIFFERENT_PERIOD" or not data.asked_from or not data.asked_to:
        return None
    if data.asked_from > data.asked_to or data.asked_from > today:
        return None
    return data.asked_from, data.asked_to


def _clarify_message(issue: str, request: AnalysisRequest, has_option: bool) -> str:
    if issue != "DIFFERENT_PERIOD":
        return CLARIFY_MESSAGES[issue]
    if request.report:
        template = PINNED_OPTION_MESSAGE if has_option else PINNED_PERIOD_MESSAGE
        return template.format(day=request.report.day.isoformat())
    if has_option:
        return PERIOD_OPTION_MESSAGE.format(start=request.scope.from_, end=request.scope.to)
    return CLARIFY_MESSAGES[issue]
