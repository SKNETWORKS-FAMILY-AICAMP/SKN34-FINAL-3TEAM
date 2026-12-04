"""Jinja2 HTML -> Chromium PDF plus Markdown, with escaped source text and no network."""

import io
import logging
from datetime import date
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, StrictUndefined, select_autoescape
from playwright.sync_api import sync_playwright
from pypdf import PdfReader

from app.generation.presentation import DIFFICULTY_LABELS
from app.generation.template_settings import METRICS, settings_for
from app.rendering.memory_book import memory_book_view, title_font_uri

logger = logging.getLogger(__name__)

THINKING_LABELS = {
    "ANALYZE": "분석하기",
    "EVALUATE": "따져 보기",
    "CREATE": "새로 만들기",
    "SOLVE": "문제 해결하기",
    "REFLECT": "돌아보기",
}
STATE_LABELS = {"OK": "기록 있음", "NO_RECORD": "기록 없음", "INSUFFICIENT_SAMPLE": "표본 부족"}
JUDGMENT_LABELS = {
    "CORRECT": "확인",
    "PARTIAL": "일부 확인",
    "RETHINK": "다시 생각하기",
    "HELD": "판정 보류",
}
SOURCE_LABELS = {
    "RECORD": "학습 기록",
    "RULE": "규칙",
    "ANSWER_KEY": "정답 키",
    "AI_OBSERVATION": "AI 관찰",
}


def theme_day_label(day: dict) -> str:
    """#486: 그날·나중에·못 풀었어요. completedInWeek가 없는 이전 입력은 완료/미완료 그대로."""
    if day.get("completedInWeek") is None:
        return "완료" if day["completed"] else "미완료"
    if day["completed"]:
        return "그날 풀었어요"
    return "나중에 풀었어요" if day["completedInWeek"] else "못 풀었어요"


def theme_status_lines(theme: dict) -> list[str]:
    """#486 새 칸이 하나라도 있으면 개근·주간 완주·엔딩, 없으면 이전 완주 줄."""
    finished, ending = theme.get("finished"), theme.get("ending")
    if (
        finished is None
        and ending is None
        and all(day.get("completedInWeek") is None for day in theme["days"])
    ):
        return ["완주: " + ("완료" if theme["completed"] else "미완료")]
    lines = ["개근: " + ("했어요" if theme["completed"] else "못 했어요")]
    if finished is not None:
        lines.append("주간 완주: " + ("완료" if finished else "미완료"))
    if ending is not None:
        lines.append("엔딩: " + ("봤어요" if ending == "ENDED" else "아직 못 봤어요"))
    return lines


def anchor_pages(pdf: bytes) -> dict[str, int]:
    """PDF 이름 대상(named destinations) → 1부터 센 쪽 번호.

    Chromium은 문서 안 링크(`href="#id"`)의 대상을 이름 대상으로 적는다(#1131).
    """
    reader = PdfReader(io.BytesIO(pdf))
    pages = {}
    for name, destination in reader.named_destinations.items():
        page = reader.get_destination_page_number(destination)
        if page >= 0:
            pages[str(name).removeprefix("/")] = page + 1
    return pages


def toc_mismatches(toc: list[dict], actual: dict[str, int]) -> list[tuple[str, int, int | None]]:
    """목차 번호가 실제 쪽과 다른 칸: (anchor, 목차 번호, 실제 쪽 또는 못 찾음 None)."""
    return [
        (item["anchor"], item["page"], actual.get(item["anchor"]))
        for item in toc
        if actual.get(item["anchor"]) != item["page"]
    ]


ANSWER_LABELS = {1: "처음 답", 2: "되묻기 뒤 답", 3: "두 번째 되묻기 뒤 답"}


def duration_label(seconds: int) -> str:
    """P28: 60초 미만은 "1분 미만", 그 밖은 분 단위 내림."""
    return "1분 미만" if seconds < 60 else f"{seconds // 60}분"


def answer_time_line(time: dict) -> str:
    """P28 (#803): "처음 답: 생각 N분 · 작성 N분". 보완 답변은 되묻기 순서로 이름을 붙인다."""
    version = time["version"]
    label = ANSWER_LABELS.get(version, f"{version - 1}번째 되묻기 뒤 답")
    return (
        f"{label}: 생각 {duration_label(time['thinkingSeconds'])}"
        f" · 작성 {duration_label(time['writingSeconds'])}"
    )


def scheduled_day_line(problem: dict, completed_date: str) -> str | None:
    """일일 리포트 날짜는 KST 완료일. 같은 요일·추가 문제·이전 저장본은 기존 표시."""
    if problem.get("context") not in ("THEME_DAY", "THEME_REVIEW"):
        return None
    days = ("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN")
    labels = ("월요일", "화요일", "수요일", "목요일", "금요일", "토요일", "일요일")
    scheduled = problem.get("scheduledDay")
    if scheduled not in days[:5]:
        return None
    actual = date.fromisoformat(completed_date).weekday()
    if days[actual] == scheduled:
        return None
    return f"{labels[days.index(scheduled)]} 문제 · {labels[actual]}에 풀었어요"


class ReportRenderer:
    def __init__(self) -> None:
        self._templates = Environment(
            loader=FileSystemLoader(Path(__file__).parent / "templates"),
            autoescape=select_autoescape(["html"]),
            undefined=StrictUndefined,
        )
        self._templates.globals.update(
            template_settings=settings_for,
            metric_labels=METRICS,
            thinking_labels=THINKING_LABELS,
            state_labels=STATE_LABELS,
            judgment_labels=JUDGMENT_LABELS,
            source_labels=SOURCE_LABELS,
            difficulty_labels=DIFFICULTY_LABELS,
            theme_day_label=theme_day_label,
            theme_status_lines=theme_status_lines,
            answer_time_line=answer_time_line,
            scheduled_day_line=scheduled_day_line,
        )

    def render(self, report: dict, display_name: str) -> dict[str, bytes]:
        if not display_name.strip():
            raise ValueError("A trusted display name is required for report files")
        html = self._templates.get_template(
            "daily.html" if report.get("periodType") == "DAILY" else "weekly.html"
        ).render(report=report, name=display_name)
        pdf = self._pdf(html)
        return {
            "HTML": html.encode("utf-8"),
            "PDF": pdf,
            "MD": self.markdown(report, display_name).encode("utf-8"),
        }

    def render_memory_book(self, book: dict, display_name: str) -> dict[str, bytes]:
        """추억 그림책 HTML·PDF (docs/proposals/memory-book.md). 그림은 data URI만 남는다.

        목차 쪽 번호(#1131): 한 번 렌더한 PDF에서 각 쪽의 실제 번호를 읽고, 뷰의 첫 계산과
        다르면 실제 번호로 한 번 더 렌더한다. 표지가 한 쪽이라 번호를 바꿔도 쪽이 밀리지 않는다.
        """
        if not display_name.strip():
            raise ValueError("A trusted display name is required for memory book files")
        view = memory_book_view(book)
        html, pdf = self._memory_book_pdf(view, display_name)
        actual = anchor_pages(pdf)
        if any(page is not None for _, _, page in toc_mismatches(view["toc"], actual)):
            for item in view["toc"]:
                item["page"] = actual.get(item["anchor"], item["page"])
            html, pdf = self._memory_book_pdf(view, display_name)
            actual = anchor_pages(pdf)
        if mismatches := toc_mismatches(view["toc"], actual):
            # 번호와 쪽 이름만 남긴다(학생 정보 없음). 못 찾은 쪽은 실제 쪽 None
            logger.warning("Memory book TOC pages differ from PDF pages: %s", mismatches)
        return {"HTML": html.encode("utf-8"), "PDF": pdf}

    def _memory_book_pdf(self, view: dict, display_name: str) -> tuple[str, bytes]:
        html = self._templates.get_template("memory_book.html").render(
            book=view, name=display_name, font_uri=title_font_uri()
        )
        return html, self._pdf(html)

    @staticmethod
    def _pdf(html: str) -> bytes:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(args=["--disable-dev-shm-usage"])
            try:
                page = browser.new_page(java_script_enabled=False)
                page.route("**/*", lambda route: route.abort())
                page.set_content(html, wait_until="load")
                pdf = page.pdf(
                    format="A4",
                    print_background=True,
                    display_header_footer=True,
                    header_template="<span></span>",
                    footer_template='<div style="font-size:9px;width:100%;text-align:center">'
                    '<span class="pageNumber"></span> / '
                    '<span class="totalPages"></span></div>',
                    margin={"top": "16mm", "bottom": "19mm", "left": "16mm", "right": "16mm"},
                )
            finally:
                browser.close()
        return pdf

    @staticmethod
    def markdown(report: dict, display_name: str) -> str:
        def safe(text):
            # Do not turn student text into executable HTML or arbitrary Markdown links.
            value = str(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            for char in "\\`*_{}[]()#!|":
                value = value.replace(char, "\\" + char)
            return value

        if report.get("periodType") == "DAILY":
            lines = [
                f"# {safe(display_name)}의 일일 리포트",
                report["period"]["from"],
                f"{report['revision']}판 · {STATE_LABELS[report['state']]}",
                "",
            ]
            for metric in report["metrics"]:
                lines.append(f"{safe(metric['label'])}: {metric['count']}건")
            for problem in report.get("problems", []):
                lines.extend(
                    [
                        "",
                        "## " + safe(problem["title"]),
                        "판정: " + JUDGMENT_LABELS.get(problem["judgment"], "판정 대기"),
                    ]
                )
                if theme := problem.get("theme"):
                    lines.append("테마: " + safe(theme["title"]))
                if label := scheduled_day_line(problem, report["period"]["from"]):
                    lines.append(label)
                lines.extend(safe(answer_time_line(t)) for t in problem.get("answerTimes", []))
                for followup in problem["followups"]:
                    lines.extend(
                        [safe(followup["question"]), safe(followup["answer"] or "보완 답변 없음")]
                    )
                lines.extend(
                    [
                        "### 마지막 답변",
                        safe(problem["finalAnswer"] or "답변 없음"),
                    ]
                )
                for element in problem["elements"]:
                    lines.append(
                        safe(element["label"]) + (": 확인" if element["satisfied"] else ": 미확인")
                    )
                reflection = problem["reflection"]
                difficulty = DIFFICULTY_LABELS.get(reflection["difficulty"], "")
                lines.extend(
                    [
                        "### 돌아보기",
                        safe(difficulty) if reflection["written"] else "미작성",
                        safe(reflection["text"] or ""),
                    ]
                )
                for quote in problem["quotes"]:
                    if quote["verified"]:
                        lines.append(safe(quote["text"]))
            return "\n".join(lines) + "\n"
        lines = [
            f"# {safe(display_name)}의 주간 리포트",
            "",
            f"기간: {report['period']['from']} ~ {report['period']['to']}",
            f"판: {report['revision']} · 상태: {STATE_LABELS[report['state']]}",
            "",
            safe(report.get("inclusionRule") or ""),
            "",
            "## 수치와 계산 근거",
            "",
        ]
        settings = settings_for(report)
        highlighted = {METRICS[key] for key in settings.highlight_metrics}
        for metric in report["metrics"]:
            value = (
                f"{metric['value'] * 100:.0f}%"
                if metric["value"] is not None
                else f"{metric['count']}건"
            )
            lines.extend(
                [
                    f"- {'**[강조]** ' if metric['label'] in highlighted else ''}"
                    f"{safe(metric['label'])}: {value}",
                    f"  - 분자 {metric['numerator']} / 분모 {metric['denominator']}",
                    f"  - 계산식: {safe(metric['formula'])}",
                    f"  - 출처: {safe(SOURCE_LABELS[metric['sourceType']])}",
                ]
            )
        lines.extend(["", "## 생각 유형", ""])
        for group in report["thinkingTypes"]:
            lines.append(
                f"- {safe(THINKING_LABELS[group['type']])}: {safe(STATE_LABELS[group['state']])}"
            )
            lines.extend(f"  - {safe(m['title'])}" for m in group["missions"])
            if group.get("summary"):
                lines.append(safe(group["summary"]))
        for title, key in (
            ("전후 변화", "changes"),
            ("돌아보기", "reflections"),
            ("원문 인용", "quotes"),
        ):
            lines.extend(["", f"## {title}", ""])
            for value in report[key]:
                if key == "changes":
                    lines.extend(
                        [
                            safe(value["followup"] or ""),
                            safe(value["first"]["text"] or "답변 없음"),
                            safe(value["revised"]["text"] or "답변 없음"),
                            " · ".join(
                                f"{label} {value['counts'][key][0]} → {value['counts'][key][1]}"
                                for key, label in (
                                    ("chars", "글자"),
                                    ("sentences", "문장"),
                                    ("reasonConnectives", "까닭을 잇는 말"),
                                )
                            ),
                        ]
                    )
                elif key == "reflections":
                    if value["written"]:
                        lines.append(
                            safe(
                                DIFFICULTY_LABELS.get(
                                    value.get("difficulty"), value.get("difficulty") or ""
                                )
                            )
                        )
                    lines.append(safe(value.get("text") or "") if value["written"] else "미작성")
                else:
                    lines.append(safe(value.get("text") or "이용 불가"))
        if report.get("narrative"):
            lines.extend(["", "## 이번 주 요약", "", safe(report["narrative"]["text"])])
            lines.append(
                "출처: "
                + ("AI 서술" if report["narrative"]["source"] == "LLM" else "계산 기반 요약")
            )
        if report.get("eveningQuestion"):
            lines.extend(["", "## 이번 주 저녁 질문", "", safe(report["eveningQuestion"])])
        # Reorder generated section headings only; student text is Markdown-escaped above.
        labels = {
            "thinkingTypes": "생각 유형",
            "changes": "전후 변화",
            "reflections": "돌아보기",
            "quotes": "원문 인용",
            "narrative": "이번 주 요약",
            "eveningQuestion": "이번 주 저녁 질문",
        }
        sections = {}
        prefix = []
        current = prefix
        for line in lines:
            if line in {"## " + label for label in labels.values()}:
                current = []
                sections[line] = current
            current.append(line)
        ordered = prefix + [
            line for key in settings.section_order for line in sections.get("## " + labels[key], [])
        ]
        theme = report.get("themeSummary")
        if theme:
            ordered.extend(["", "## 이번 주 테마", safe(theme["title"] or "참여 기록 없음")])
            if theme["state"] != "NO_RECORD":
                ordered.extend(theme_status_lines(theme))
                ordered.extend(
                    safe(day["day"]) + ": " + theme_day_label(day) for day in theme["days"]
                )
                ordered.extend(
                    "다시 풀기: " + safe(retry.get("title") or retry["missionId"])
                    for retry in theme["reviewRetries"]
                )
            for retry in theme["reviewRetries"]:
                comparison = retry.get("comparison")
                if not comparison:
                    continue
                if comparison["state"] == "COMPARABLE":
                    for element in comparison["elements"]:
                        before = "확인" if element["previousSatisfied"] else "미확인"
                        after = "확인" if element["currentSatisfied"] else "미확인"
                        ordered.append(safe(element["label"]) + f": {before} → {after}")
                else:
                    ordered.append(
                        "기준이 달라 비교하지 않음"
                        if comparison["state"] == "CRITERIA_CHANGED"
                        else "이전 기록 없음"
                    )
        explanations = report.get("explanations")
        if explanations:
            ordered.extend(["", "## 대표 답변 설명 · AI 관찰", ""])
            if explanations["state"] == "INCLUDED":
                for item in explanations["items"]:
                    ordered.extend(
                        [
                            "### " + safe(item["missionTitle"]),
                            safe(THINKING_LABELS[item["thinkingType"]]),
                        ]
                    )
                    if item["quote"] is not None:
                        ordered.append(safe(item["quote"]))
                    ordered.append(safe(item["text"]))
            elif explanations["state"] == "NOT_INCLUDED":
                ordered.append(
                    "설명 미포함 · 설명을 제공하지 못했습니다. "
                    "학습 수치와 기록은 계속 확인할 수 있습니다."
                )
            else:
                ordered.append("설명 대상 답변이 없어 대표 답변 설명이 포함되지 않았습니다.")
        return "\n".join(ordered) + "\n"
