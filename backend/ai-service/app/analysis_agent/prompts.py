"""분석 대화 프롬프트와 LLM 출력 형식. 프롬프트를 바꾸면 PROMPT_VERSION을 올림.

LLM 호출은 두 번: 질문 분류·범위 확인(classify), 계산 결과를 문장으로 옮기기(answer, 스트리밍).
학생 이름·ID는 넣지 않음 (NFR-SEC-03). 시도·답변 ID도 넣지 않고 원문은 S1, S2 번호로만 보여 줌.
answer는 일반 텍스트: 아이 글은 큰따옴표로 옮기고, 출처는 대조 단계가 따옴표 구간으로 찾음.
일일 리포트 고정 대화(#392)는 core가 넘긴 리포트 요약(개수·판정)을 [고정 리포트]로 덧붙임.
분류에는 요청 시각 기준 한국 날짜를 [오늘]로 넣어 "오늘·어제"를 실제 날짜로 바꿔 비교함(#454).
DIFFERENT_PERIOD면 질문한 기간도 날짜로 받아 되묻기 선택지로 씀(#1123).
돌아보기 글은 선택 입력이라, 난이도만 고른 돌아보기는 [원문] 대신 그 사실을 넘김(analysis@7).
"""

import json
from datetime import date

from app.analysis_agent.calculators import Computation
from app.analysis_agent.models import (
    AnalysisRequest,
    Intent,
    ReportExplanation,
    ReportSummary,
    ScopeIssue,
)
from app.judgment.models import ApiModel

PROMPT_VERSION = "analysis@7"
HISTORY_TURNS = 6  # 맥락 파악에 쓰는 최근 이전 대화 수
WEEKDAYS = "월화수목금토일"
# 웹 학부모 일일 리포트와 같은 표시 문구 (ParentReports.tsx)
JUDGMENT_LABELS = {
    "CORRECT": "맞게 썼어요",
    "PARTIAL": "일부 확인",
    "RETHINK": "다시 생각해 보기",
    "HELD": "판정 보류",
}
CONTEXT_LABELS = {
    "THEME_DAY": "주간 테마 오늘 문제",
    "THEME_REVIEW": "되돌아보기 다시 풀기",
    "EXTRA": "추가 문제",
}


class Classification(ApiModel):
    intent: Intent
    scope_issue: ScopeIssue
    # DIFFERENT_PERIOD일 때 질문한 기간. 날짜로 정할 수 없으면 null (#1123)
    asked_from: date | None = None
    asked_to: date | None = None


CLASSIFY_SYSTEM = """\
너는 초등학생 사고력 학습 서비스에서 학부모 질문을 분류하는 도우미다.
학부모는 이미 자녀 한 명과 조회 기간을 골라 둔 상태다. 질문 내용만 보고 아래를 정한다.

intent (하나만):
- COUNT: 몇 번·몇 개·얼마나 했는지 같은 숫자 질문
- THINKING_TYPES: 생각 유형(분석하기·따져 보기·새로 만들기·문제 해결하기·돌아보기)별 활동
- CHILD_THOUGHTS: 아이가 실제로 쓴 생각·답변 내용, 리포트 상세 설명·보완할 점·개선 방안에 대한 질문
- CHANGES: 되묻기(추가 질문)를 받은 뒤 답변이 어떻게 달라졌는지
- REFLECTIONS: 미션을 마치고 쓴 돌아보기·난이도, 아이가 무엇을 어려워했는지 묻는 질문
- MATH_CHECK: 수학 문제 풀이 점검
- OTHER: 학습 기록 분석과 관계없는 질문

scope_issue:
- NONE: 대상·기간을 따로 말하지 않았거나 골라 둔 범위와 맞음
- OTHER_CHILD: 다른 자녀(이름·형제 등)를 묻는 질문
- DIFFERENT_PERIOD: 골라 둔 기간과 다른 기간(지난달·작년·특정 날짜 등)을 묻는 질문
- UNCLEAR: 누구 또는 언제를 묻는지 판단할 수 없음
기간을 말하지 않은 후속 질문은 골라 둔 범위를 이어 쓰므로 NONE이다.

[오늘]은 질문을 받은 날짜(한국 시간)다. 오늘·어제·그제·이번 주·지난주·이번 달·지난달 같은
상대 표현은 [오늘]을 기준으로 실제 날짜 범위로 바꾼 뒤 [골라 둔 범위]와 비교한다.
한 주는 월요일부터 일요일까지다.
- 바꾼 날짜 범위가 골라 둔 범위와 같으면 NONE이다.
  예: 오늘이 2026-11-10이고 골라 둔 범위가 2026-11-10 ~ 2026-11-10이면 "오늘"은 NONE,
  "어제"는 DIFFERENT_PERIOD다. 골라 둔 범위가 2026-11-09 ~ 2026-11-09이면 "어제"가 NONE이다.
- 바꾼 날짜 범위가 골라 둔 범위와 다르면 DIFFERENT_PERIOD이다.

asked_from·asked_to:
- DIFFERENT_PERIOD이면 질문한 기간의 첫날과 마지막 날을 YYYY-MM-DD로 쓴다.
  예: 오늘이 2026-11-26(목)이면 "이번 주"는 2026-11-23 ~ 2026-11-29,
  "지난달"은 2026-10-01 ~ 2026-10-31이다.
- 날짜로 정할 수 없거나 DIFFERENT_PERIOD가 아니면 둘 다 null이다.
"""

ANSWER_SYSTEM = """\
너는 학부모에게 자녀의 학습 기록을 설명하는 도우미다. 아래 규칙을 반드시 지킨다.

1. 숫자는 [계산 결과]·[기록 수]·[고정 리포트]에 있는 값만, 아라비아 숫자로 쓴다.
   새로 계산하거나 어림하지 않는다. 비율이 null인 항목은 비율을 말하지 않고 개수만 말한다.
2. 아이의 글을 옮길 때는 [원문]에 있는 글자 그대로 큰따옴표로 감싼다.
   원문에 없는 문장, 미션 제목, 원문 번호(S1 등)는 따옴표로 쓰지 않는다.
3. 기록에서 보이는 사실만 말한다.
   레벨·등급·점수·사고력 같은 평가나 다른 아이와의 비교를 하지 않는다.
   기록이 적은 것을 능력 부족으로 해석하지 않는다.
4. 학부모에게 존댓말로 3~5문장 안에서 답한다.
   마지막에 집에서 나눌 수 있는 대화 한 가지를 제안해도 된다.
5. 답변 문장만 일반 텍스트로 쓴다. JSON·제목·목록 기호를 쓰지 않는다.
6. [고정 리포트]가 있으면 그날 일일 리포트의 문제별 판정·확인 요소도 근거로 쓸 수 있다.
   판정 문구는 그대로 옮기고, 판정을 아이의 능력 평가로 바꾸어 말하지 않는다.
7. [주간 리포트 상세 설명]이 있으면 학부모가 리포트에서 이미 본 설명이다. 리포트 내용·보완할 점·
   개선 방안을 묻는 질문에는 이 설명을 근거로 답하되, 설명에 없는 평가를 덧붙이지 않는다.
   아이의 글을 옮길 때는 규칙 2대로 [원문]에 있는 글자만 큰따옴표로 쓴다.
8. 어려웠던 활동을 묻는다면 [아이가 선택한 난이도]에서
   어려웠어로 표시한 활동을 우선 답한다.
   [원문]에 아이가 이유를 직접 적었다면 그 내용을 연결한다.
   난이도만 있으면 이유는 확인되지 않았다고 말한다.
   어려움에 대한 직접 기록이 없을 때 리포트에 나온 제안은 글을 더 다듬을 지점으로 안내한다.
   보완 제안이나 미충족 항목을 아이가 실제로 어려워했던 일로 단정하지 않는다.
9. 돌아보기 글은 아이가 고를 수 있는 선택 입력이다. 난이도만 고르고 글은 쓰지 않아도 된다.
   [원문]이 없거나 "(없음"으로 시작해도 원문이 제공되지 않았다·볼 수 없다·전해 드리기 어렵다고
   말하지 않는다. 아이가 쓴 글이 없다는 사실을 그대로 말한다.
   [글 없이 난이도만 고른 돌아보기]에 있는 활동은 글 없이 난이도만 골랐다고 말한다.
   글이 있는 활동은 규칙 2대로 [원문]의 글을 큰따옴표로 옮긴다.
   글이 없는 활동의 글을 지어내지 않는다.
"""


def build_classify_user(request: AnalysisRequest, today: date) -> str:
    return f"""\
[오늘] {_day(today)}
[골라 둔 범위] {_day(request.scope.from_)} ~ {_day(request.scope.to)}
[이전 대화]
{_history(request)}
[질문]
{request.question}"""


def build_answer_user(request: AnalysisRequest, intent: Intent, computation: Computation) -> str:
    metrics = [
        {
            "label": m.label,
            "count": m.count,
            "numerator": m.numerator if m.is_ratio else None,
            "denominator": m.denominator if m.is_ratio else None,
            "ratio": None if m.value is None else f"{m.value * 100:.1f}%",
            "formula": m.formula,
        }
        for m in computation.metrics
    ]
    sources = "\n".join(
        f"S{index} [{source.evidence.mission_title}] {source.text}"
        for index, source in enumerate(computation.sources, start=1)
    )
    notes = _without_text(intent, computation) + _ratings(computation)
    return f"""\
[조회 기간] {request.scope.from_.isoformat()} ~ {request.scope.to.isoformat()}
[질문 유형] {intent}
[기록 수] 집계 대상 시도 {computation.record_count}개
[계산 결과]
{json.dumps(metrics, ensure_ascii=False, indent=1)}
[원문]
{sources or _no_sources(intent, computation)}
{notes}{_report(request.report)}{_explanations(request.explanations)}[이전 대화]
{_history(request)}
[질문]
{request.question}"""


def _no_sources(intent: Intent, computation: Computation) -> str:
    if intent == "REFLECTIONS" and computation.reflections_written:
        return "(없음: 기간 안의 돌아보기는 모두 난이도만 고르고 글은 쓰지 않았어요)"
    return "(없음)"


def _without_text(intent: Intent, computation: Computation) -> str:
    """일부만 글을 쓴 경우, 글 없이 난이도만 고른 활동을 따로 알림."""
    if intent != "REFLECTIONS" or not computation.sources:
        return ""
    if not computation.reflections_without_text:
        return ""
    rows = json.dumps(computation.reflections_without_text, ensure_ascii=False)
    return f"[글 없이 난이도만 고른 돌아보기]\n{rows}\n"


def _ratings(computation: Computation) -> str:
    if not computation.reflection_ratings:
        return ""
    rows = [
        {"활동": title, "아이 선택": rating} for title, rating in computation.reflection_ratings
    ]
    return "[아이가 선택한 난이도]\n" + json.dumps(rows, ensure_ascii=False) + "\n"


def _day(day: date) -> str:
    return f"{day.isoformat()}({WEEKDAYS[day.weekday()]})"


def _report(report: ReportSummary | None) -> str:
    if report is None:
        return ""
    problems = [
        {
            "title": p.title,
            "context": CONTEXT_LABELS.get(p.context or ""),
            "judgment": JUDGMENT_LABELS.get(p.judgment or ""),
            "elements": [{"label": e.label, "satisfied": e.satisfied} for e in p.elements],
        }
        for p in report.problems
    ]
    body = {"metrics": [m.model_dump() for m in report.metrics], "problems": problems}
    return f"""[고정 리포트] {report.day.isoformat()} 일일 리포트, 문제 {len(problems)}개
{json.dumps(body, ensure_ascii=False, indent=1)}
"""


def _explanations(items: list[ReportExplanation]) -> str:
    if not items:
        return ""
    body = "\n\n".join(
        f"E{i} [{item.mission_title}]\n{item.text}" for i, item in enumerate(items, start=1)
    )
    return f"[주간 리포트 상세 설명]\n{body}\n"


def _history(request: AnalysisRequest) -> str:
    turns = request.history[-HISTORY_TURNS:]
    if not turns:
        return "(없음)"
    return "\n".join(f"{'학부모' if t.role == 'USER' else '도우미'}: {t.text}" for t in turns)
