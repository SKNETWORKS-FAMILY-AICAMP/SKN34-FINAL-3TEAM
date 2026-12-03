"""One report assembly path shared by stored queries and file rendering."""

from copy import deepcopy

from app.generation.models import GenerationResult, ItemType, WeeklyReport

DIFFICULTY_LABELS = {"EASY": "쉬웠어요", "NORMAL": "보통", "HARD": "어려웠어요"}

COLLECTIONS = {
    ItemType.METRIC: "metrics",
    ItemType.THINKING_TYPE: "thinkingTypes",
    ItemType.CHANGE: "changes",
    ItemType.REFLECTION: "reflections",
    ItemType.QUOTE: "quotes",
    ItemType.PROBLEM: "problems",
}


def assemble(metadata: dict, items: list[tuple[str, str | None, dict]]) -> dict:
    detail = {**metadata, **{name: [] for name in COLLECTIONS.values()}}
    explanation_state = detail.pop("explanationState", None)
    detail["explanations"] = (
        {"state": explanation_state, "items": []}
        if explanation_state is not None and detail.get("periodType") != "DAILY"
        else None
    )
    for kind, identifier, payload in items:
        if kind == ItemType.EXPLANATION:
            if detail["explanations"] and explanation_state == "INCLUDED":
                value = deepcopy(payload)
                if identifier is not None:
                    value["itemId"] = identifier
                detail["explanations"]["items"].append(value)
            continue
        if kind not in COLLECTIONS:
            raise ValueError("Unknown report item type")
        value = deepcopy(payload)
        if kind == ItemType.REFLECTION:
            difficulty = value.get("difficulty")
            value["difficulty"] = DIFFICULTY_LABELS.get(difficulty, difficulty)
        if kind == ItemType.PROBLEM:
            # Daily items stored before #803 have no answerTimes; read them as [].
            value.setdefault("answerTimes", [])
            value.setdefault("scheduledDay", None)
            value.setdefault("theme", None)
            # Earlier snapshots have text only; never guess its answer identity.
            value.setdefault("finalAnswerId", None)
            value.setdefault("finalAnswerVersion", None)
        if kind == ItemType.QUOTE and not value.get("verified", False):
            value["text"] = None
        if identifier is not None:
            value["itemId"] = identifier
        detail[COLLECTIONS[kind]].append(value)
    return detail


def from_result(report: WeeklyReport, result: GenerationResult) -> dict:
    return assemble(
        {
            "reportId": str(report.id),
            "childId": str(report.student_id),
            "status": "COMPLETED",
            "state": result.state,
            "period": {"from": report.period_from.isoformat(), "to": report.period_to.isoformat()},
            "revision": report.revision,
            "revisions": [
                {
                    "revision": report.revision,
                    "generatedAt": result.generated_at.isoformat() if result.generated_at else None,
                }
            ],
            "inclusionRule": result.inclusion_rule,
            "narrative": result.narrative,
            "periodType": report.period_type,
            "themeSummary": result.theme_summary,
            "explanationState": result.explanation_state,
            "verification": result.verification
            or {"numbersMatched": False, "quotesMatched": False},
            "versions": result.versions or {"prompt": None, "model": None},
            "eveningQuestion": result.evening_question,
            "generatedAt": result.generated_at.isoformat() if result.generated_at else None,
        },
        [(item.type, None, item.payload) for item in result.items],
    )


def without_ai(detail: dict) -> dict:
    value = deepcopy(detail)
    value["narrative"] = None
    value["eveningQuestion"] = None
    value["explanations"] = None
    for group in value["thinkingTypes"]:
        group.pop("summary", None)
    return value
