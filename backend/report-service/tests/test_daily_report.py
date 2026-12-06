import asyncio
from dataclasses import replace
from datetime import date, timedelta
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.generation.codec import ReportV1Codec
from app.generation.daily import DailyReportBuilder
from app.generation.models import ItemType, PeriodType
from app.generation.narrative_generator import NarrativeGenerator
from app.generation.presentation import from_result, without_ai
from app.generation.record_generator import RecordGenerator
from app.generation.records import (
    EvidenceRecord,
    JudgedElement,
    JudgmentRecord,
    Period,
    RecordContractError,
    ThemeReference,
)
from app.generation.repository import ReportRepository, weekly_report
from app.generation.theme_summary import ThemeSummary, ThemeSummaryBuilder
from app.messaging.contracts import InvalidEvent
from app.messaging.envelope import EventEnvelope
from app.query.schemas import DailyProblem, ReportDetail
from app.rendering.renderer import ReportRenderer
from tests.record_helpers import attempt_for, records_for
from tests.report_helpers import command_for


def daily_fixture(day="2026-10-24"):
    student = uuid4()
    attempt = attempt_for(
        student,
        texts=("첫 답.", "근거를 보완한 답."),
        times=(f"{day}T09:00:00+09:00", f"{day}T10:00:00+09:00"),
        status="COMPLETED",
    )
    element = JudgedElement(uuid4(), "ANALYZE_REASON", False, True, "까닭", "근거를 보완")
    first = replace(attempt.answers[0], followup="왜 그런가요?")
    last = replace(attempt.answers[-1], judgment=JudgmentRecord("CORRECT", False, (element,)))
    attempt = replace(
        attempt,
        mission_id=uuid4(),
        context="THEME_REVIEW",
        answers=(first, last),
        completed_at=last.submitted_at,
    )
    period = Period(date.fromisoformat(day), date.fromisoformat(day))
    records = records_for(student, [attempt], period=period)
    learning = AsyncMock()
    learning.daily_records.return_value = records
    learning.evidence.return_value = (
        EvidenceRecord(last.id, attempt.id, last.version, last.text, True),
    )
    command = replace(
        command_for(student),
        period_from=period.start,
        period_to=period.end,
        period_type=PeriodType.DAILY,
        narrative_enabled=True,
    )
    return command, records, learning


@pytest.mark.parametrize("day", ["2026-10-24", "2026-10-25", "2026-10-26"])
def test_daily_facts_weekend_and_monday_never_call_ai(day):
    command, records, learning = daily_fixture(day)
    ai = AsyncMock()
    result = asyncio.run(
        NarrativeGenerator(RecordGenerator(learning), ai, learning).generate(command, None)
    )
    assert result.narrative is result.evening_question is result.theme_summary is None
    ai.generate.assert_not_called()
    assert not ai.mock_calls
    learning.records.assert_not_called()
    assert result.items[0].payload["value"] is None
    problem = next(i for i in result.items if i.type == ItemType.PROBLEM)
    assert problem.payload["missionId"] == str(records.attempts[0].mission_id)
    assert problem.payload["context"] == "THEME_REVIEW"
    assert problem.payload["judgment"] == "CORRECT"
    assert problem.payload["followups"] == [
        {"question": "왜 그런가요?", "answer": "근거를 보완한 답."}
    ]
    assert problem.payload["quotes"][0]["verified"]
    assert problem.evidence


def test_corrected_judgment_shows_new_result_without_original_elements():
    _, records, learning = daily_fixture()
    attempt = records.attempts[0]
    last = attempt.answers[-1]
    judgment = replace(last.judgment, result="RETHINK", corrected=True)
    corrected = replace(attempt, answers=(*attempt.answers[:-1], replace(last, judgment=judgment)))
    result = asyncio.run(
        DailyReportBuilder().build(replace(records, attempts=(corrected,)), learning)
    )
    problem = next(i for i in result.items if i.type == ItemType.PROBLEM)
    assert problem.payload["judgment"] == "RETHINK" and problem.payload["elements"] == []


def test_daily_always_keeps_answer_quote_and_evidence():
    # #1064: 원문은 보호자 필수 동의로 제공되므로 학생별 공개 설정에 따른 제거가 없다.
    command, records, learning = daily_fixture()
    result = asyncio.run(RecordGenerator(learning).generate(command, None))
    problem = result.items[1]
    assert problem.payload["finalAnswer"] == records.attempts[0].answers[-1].text
    assert problem.payload["followups"] and problem.payload["quotes"]
    assert problem.evidence
    learning.evidence.assert_called_once()


def test_daily_final_answer_identity_is_pinned_even_when_versions_have_same_text():
    _, records, learning = daily_fixture()
    attempt = records.attempts[0]
    last = attempt.answers[-1]
    first = replace(attempt.answers[0], text=last.text)
    records = replace(records, attempts=(replace(attempt, answers=(first, last)),))

    result = asyncio.run(DailyReportBuilder().build(records, learning))
    problem = DailyProblem.model_validate(result.items[1].payload)

    assert problem.final_answer == first.text == last.text
    assert problem.final_answer_id == last.id
    assert problem.final_answer_version == last.version
    assert problem.final_answer_id != first.id
    wire = problem.model_dump(mode="json", by_alias=True)
    assert wire["finalAnswerId"] == str(last.id)
    assert wire["finalAnswerVersion"] == last.version


def test_daily_final_answer_identity_is_optional_for_stored_text_only_problem():
    _, records, learning = daily_fixture()
    result = asyncio.run(DailyReportBuilder().build(records, learning))
    old = {
        key: value
        for key, value in result.items[1].payload.items()
        if key not in {"finalAnswerId", "finalAnswerVersion"}
    }

    problem = DailyProblem.model_validate(old)

    assert problem.final_answer == records.attempts[0].answers[-1].text
    assert problem.final_answer_id is None
    assert problem.final_answer_version is None


def test_invalid_quote_does_not_become_verified_or_no_record():
    _, records, learning = daily_fixture()
    learning.evidence.return_value = ()
    with pytest.raises(RecordContractError, match="verified"):
        asyncio.run(DailyReportBuilder().build(records, learning))


def test_daily_no_record_and_prior_day_submission():
    command, records, learning = daily_fixture()
    attempt = records.attempts[0]
    prior = tuple(
        replace(a, submitted_at=a.submitted_at - timedelta(days=1)) for a in attempt.answers
    )
    records = replace(records, attempts=(replace(attempt, answers=prior),))
    result = asyncio.run(DailyReportBuilder().build(records, learning))
    assert result.state == "OK"  # Completed today, even if submitted yesterday.
    empty = asyncio.run(DailyReportBuilder().build(replace(records, attempts=()), learning))
    assert empty.state == "NO_RECORD" and empty.items[0].payload["count"] == 0


def test_codec_default_weekly_daily_and_invalid_range():
    command, _, _ = daily_fixture()
    data = {
        "jobId": str(command.job_id),
        "studentId": str(command.student_id),
        "periodFrom": "2026-10-26",
        "periodTo": "2026-11-01",
        "trigger": "SCHEDULE",
        "narrativeEnabled": False,
    }

    def decode():
        return ReportV1Codec().decode(
            EventEnvelope(
                type="report.generate",
                source="core-service",
                dataschema="report.generate.v1",
                subject=str(command.student_id),
                data=data,
            )
        )

    assert decode().period_type == "WEEKLY"
    data["periodType"] = "DAILY"
    with pytest.raises(InvalidEvent):
        decode()
    data["periodTo"] = data["periodFrom"]
    assert decode().period_type == "DAILY"
    data["narrativeEnabled"] = True
    with pytest.raises(InvalidEvent):
        decode()


def test_monday_revisions_lists_and_database_constraints(db_session):
    command = command_for(uuid4())
    daily = replace(command, period_type=PeriodType.DAILY, period_to=command.period_from)
    repo = ReportRepository()
    d1, _ = repo.get_or_create(db_session, daily)
    w1, _ = repo.get_or_create(db_session, replace(command, job_id=uuid4()))
    d2, _ = repo.get_or_create(db_session, replace(daily, job_id=uuid4()))
    assert (d1.revision, w1.revision, d2.revision) == (1, 1, 2)
    rows, total = repo.latest_page(db_session, command.student_id, None, 0, 20)
    assert total == 2 and {r["id"] for r in rows} == {w1.id, d2.id}
    assert [
        r["id"] for r in repo.latest_page(db_session, command.student_id, None, 0, 20, "DAILY")[0]
    ] == [d2.id]
    assert [
        r["id"]
        for r in repo.revisions(db_session, command.student_id, command.period_from, "WEEKLY")
    ] == [w1.id]
    with pytest.raises(IntegrityError), db_session.begin_nested():
        db_session.execute(
            weekly_report.update()
            .where(weekly_report.c.id == d1.id)
            .values(narrative={"text": "forbidden"})
        )


def test_daily_persistence_response_and_rendering(db_session):
    command, records, learning = daily_fixture()
    theme = ThemeReference(uuid4(), uuid4(), "풀 당시 테마", "SOUND")
    records = replace(
        records, attempts=(replace(records.attempts[0], scheduled_day="TUE", theme=theme),)
    )
    repo = ReportRepository()
    report, _ = repo.get_or_create(db_session, command)
    result = asyncio.run(DailyReportBuilder().build(records, learning))
    repo.finish(db_session, report.id, result=result)
    assert (
        db_session.scalar(
            select(weekly_report.c.period_type).where(weekly_report.c.id == report.id)
        )
        == "DAILY"
    )
    detail = from_result(report, result)
    ReportDetail.model_validate(detail)
    assert detail["problems"][0]["theme"] == theme.payload()
    assert without_ai(detail) == detail
    rendered = ReportRenderer().render(detail, "합성학생")
    assert b"%PDF" in rendered["PDF"][:10]
    assert "근거를 보완한 답." in rendered["HTML"].decode()
    assert "일일 리포트" in rendered["MD"].decode()
    assert "화요일 문제 · 토요일에 풀었어요" in rendered["HTML"].decode()
    assert "화요일 문제 · 토요일에 풀었어요" in rendered["MD"].decode()
    assert "테마: 풀 당시 테마" in rendered["HTML"].decode()
    assert "테마: 풀 당시 테마" in rendered["MD"].decode()


def test_theme_scope_no_participation_and_http_failure():
    student = uuid4()
    period = Period(date(2026, 10, 26), date(2026, 11, 1))
    learning = AsyncMock()
    raw = {
        "studentId": str(student),
        "weekStart": "2026-10-26",
        "state": "NO_RECORD",
        "themeId": None,
        "title": None,
        "days": [],
        "completed": False,
        "reviewRetries": [],
    }
    learning.theme_summary.return_value = raw
    builder = ThemeSummaryBuilder(learning)
    assert asyncio.run(builder.build(student, period))["state"] == "NO_RECORD"
    learning.theme_summary.return_value = {**raw, "studentId": str(uuid4())}
    with pytest.raises(RecordContractError):
        asyncio.run(builder.build(student, period))
    learning.theme_summary.side_effect = RuntimeError("upstream unavailable")
    with pytest.raises(RuntimeError):
        asyncio.run(builder.build(student, period))


def test_weekly_theme_does_not_replace_original_metrics_and_checks_comparison():
    student = uuid4()
    from tests.record_helpers import PERIOD

    records = records_for(student, [attempt_for(student)])
    learning = AsyncMock()
    learning.records.return_value = records
    raw = {
        "studentId": str(student),
        "weekStart": str(PERIOD.start),
        "state": "OK",
        "themeId": str(uuid4()),
        "title": "합성 테마",
        "days": [{"day": "MON", "missionId": str(uuid4()), "completed": True}],
        "completed": False,
        "reviewRetries": [
            {
                "missionId": str(uuid4()),
                "comparison": {
                    "state": "COMPARABLE",
                    "elements": [
                        {"label": "까닭", "previousSatisfied": False, "currentSatisfied": True}
                    ],
                },
            }
        ],
    }
    learning.theme_summary.return_value = raw
    command = command_for(student)
    plain = asyncio.run(RecordGenerator(learning).generate(command, None))
    enriched = asyncio.run(
        RecordGenerator(learning, theme_builder=ThemeSummaryBuilder(learning)).generate(
            command, None
        )
    )
    assert plain.items == enriched.items
    assert enriched.theme_summary["title"] == "합성 테마"
    html = (
        ReportRenderer()
        ._templates.get_template("theme.html")
        .render(report={"themeSummary": enriched.theme_summary})
    )
    assert "까닭" in html and "미확인 → 확인" in html
    raw["reviewRetries"][0]["comparison"]["state"] = "CRITERIA_CHANGED"
    with pytest.raises(RecordContractError, match="changed criteria"):
        asyncio.run(ThemeSummaryBuilder(learning).build(student, PERIOD))


def theme_raw(student, days, completed=False, **extra):
    from tests.record_helpers import PERIOD

    return {
        "studentId": str(student),
        "weekStart": str(PERIOD.start),
        "state": "OK",
        "themeId": str(uuid4()),
        "title": "합성 테마",
        "days": [
            {"day": name, "missionId": str(uuid4()), "completed": on_day, **fields}
            for name, on_day, fields in days
        ],
        "completed": completed,
        "reviewRetries": [],
        **extra,
    }


def theme_markdown(summary):
    from tests.render_helpers import fixed_detail

    markdown = ReportRenderer.markdown({**fixed_detail(), "themeSummary": summary}, "학생")
    return markdown[markdown.index("## 이번 주 테마") :]


def render_theme(student, raw):
    from tests.record_helpers import PERIOD

    learning = AsyncMock()
    learning.theme_summary.return_value = raw
    summary = asyncio.run(ThemeSummaryBuilder(learning).build(student, PERIOD))
    assert ThemeSummary.model_validate(summary).model_dump(mode="json", by_alias=True) == summary
    markdown = theme_markdown(summary)
    html = (
        ReportRenderer()
        ._templates.get_template("theme.html")
        .render(report={"themeSummary": summary})
    )
    return summary, markdown, html


WEEK = ["MON", "TUE", "WED", "THU", "FRI"]


def test_theme_daily_solver_shows_on_day_attendance_finish_and_ending():
    student = uuid4()
    days = [(d, True, {"completedInWeek": True}) for d in WEEK]
    _, markdown, html = render_theme(
        student, theme_raw(student, days, completed=True, finished=True, ending="ENDED")
    )
    for text in (markdown, html):
        assert text.count("그날 풀었어요") == 5
        assert "개근: 했어요" in text and "주간 완주: 완료" in text and "엔딩: 봤어요" in text
        assert "완주: 완료" not in text.replace("주간 완주: 완료", "")


def test_theme_batch_solver_shows_later_without_attendance():
    student = uuid4()
    days = [(d, False, {"completedInWeek": True}) for d in WEEK[:3]]
    days += [(d, True, {"completedInWeek": True}) for d in WEEK[3:]]
    _, markdown, html = render_theme(
        student, theme_raw(student, days, finished=True, ending="ENDED")
    )
    for text in (markdown, html):
        assert text.count("나중에 풀었어요") == 3 and text.count("그날 풀었어요") == 2
        assert "개근: 못 했어요" in text and "주간 완주: 완료" in text


def test_theme_without_ending_shows_missed_days():
    student = uuid4()
    days = [("MON", True, {"completedInWeek": True}), ("TUE", False, {"completedInWeek": False})]
    days += [(d, False, {"completedInWeek": False}) for d in WEEK[2:]]
    _, markdown, html = render_theme(
        student, theme_raw(student, days, finished=False, ending="NOT_ENDED")
    )
    for text in (markdown, html):
        assert text.count("못 풀었어요") == 4 and "그날 풀었어요" in text
        assert "주간 완주: 미완료" in text and "엔딩: 아직 못 봤어요" in text


def test_theme_previous_input_keeps_previous_display():
    student = uuid4()
    raw = theme_raw(student, [("MON", True, {}), ("TUE", False, {})])
    summary, markdown, html = render_theme(student, raw)
    assert summary["finished"] is None and summary["ending"] is None
    assert summary["days"][0]["completedInWeek"] is None
    for text in (markdown, html):
        assert "완주: 미완료" in text and "개근" not in text and "엔딩" not in text
        assert "완료" in text and "풀었어요" not in text
    assert "MON: 완료" in markdown and "TUE: 미완료" in markdown
    # Stored reports from before #486 have no new keys at all.
    stored = {
        **summary,
        "days": [{k: v for k, v in d.items() if k != "completedInWeek"} for d in summary["days"]],
    }
    stored.pop("finished"), stored.pop("ending")
    assert theme_markdown(stored) == markdown


@pytest.mark.parametrize(
    ("days", "extra", "message"),
    [
        ([("MON", True, {"completedInWeek": False})], {}, "On-day completion"),
        (
            [(d, False, {"completedInWeek": d != "FRI"}) for d in WEEK],
            {"finished": True},
            "Weekly finish",
        ),
        (
            [(d, False, {"completedInWeek": True}) for d in WEEK[:4]],
            {"finished": True},
            "Weekly finish",
        ),
    ],
)
def test_theme_new_fields_are_validated(days, extra, message):
    from tests.record_helpers import PERIOD

    student = uuid4()
    learning = AsyncMock()
    learning.theme_summary.return_value = theme_raw(student, days, **extra)
    with pytest.raises(RecordContractError, match=message):
        asyncio.run(ThemeSummaryBuilder(learning).build(student, PERIOD))


@pytest.mark.parametrize("extra", [{"finished": True}, {"ending": "ENDED"}])
def test_theme_no_record_rejects_finish_or_ending(extra):
    from tests.record_helpers import PERIOD

    student = uuid4()
    learning = AsyncMock()
    learning.theme_summary.return_value = {
        "studentId": str(student),
        "weekStart": str(PERIOD.start),
        "state": "NO_RECORD",
        "themeId": None,
        "title": None,
        "days": [],
        "completed": False,
        "reviewRetries": [],
        **extra,
    }
    with pytest.raises(RecordContractError, match="Nonparticipation"):
        asyncio.run(ThemeSummaryBuilder(learning).build(student, PERIOD))


def test_daily_counts_batch_solved_theme_problems_on_completion_day():
    command, records, learning = daily_fixture()
    attempt = replace(records.attempts[0], context="THEME_DAY")
    other = replace(attempt, id=uuid4(), mission_id=uuid4())
    records = replace(records, attempts=(attempt, other))
    last = other.answers[-1]
    learning.evidence.return_value = (
        *learning.evidence.return_value,
        EvidenceRecord(last.id, other.id, last.version, last.text, True),
    )
    result = asyncio.run(DailyReportBuilder().build(records, learning))
    problems = [i for i in result.items if i.type == ItemType.PROBLEM]
    assert {p.payload["missionId"] for p in problems} == {
        str(attempt.mission_id),
        str(other.mission_id),
    }
    assert all(p.payload["context"] == "THEME_DAY" for p in problems)


def test_daily_job_guard_accepts_one_day_and_preserves_identity(db_session):
    from app.generation.models import JobConflict

    command, _, _ = daily_fixture()
    repo = ReportRepository()
    args = (db_session, command.job_id, command.student_id, command.period_from, command.period_to)
    repo.block(*args, PeriodType.DAILY)
    assert repo.guard(*args, PeriodType.DAILY)["period_type"] == "DAILY"
    with pytest.raises(JobConflict):
        repo.guard(*args, PeriodType.WEEKLY)


def test_theme_summary_is_enabled_with_merged_producer():
    from app.config import Settings

    settings = Settings(internal_token="test-token", database_url="postgresql://unused")
    assert settings.report_theme_summary_enabled is True


def test_daily_reader_uses_completion_endpoint_and_keeps_existing_mission_fields():
    import httpx

    from app.clients.base import internal_client
    from app.clients.learning_client import LearningClient
    from app.security import UserContext, bind_user_context, reset_user_context
    from tests.record_helpers import page, wire_attempt

    command, records, _ = daily_fixture()
    attempt = records.attempts[0]
    calls = []

    def handler(request):
        calls.append(request)
        assert request.url.path.endswith("/daily-attempts")
        assert request.headers["X-Student-Scope"] == str(command.student_id)
        row = wire_attempt(attempt)
        row["mission"]["id"] = str(attempt.mission_id)
        row["context"] = "THEME_REVIEW"
        row["answers"][0]["feedback"]["followup"] = {"question": "원문 되묻기"}
        data = page(command.student_id, [row])
        data["period"] = records.period.payload()
        return httpx.Response(200, json=data)

    async def read():
        token = bind_user_context(UserContext(None, "SYSTEM", frozenset({str(command.student_id)})))
        try:
            async with internal_client(
                "http://learning.test", transport=httpx.MockTransport(handler)
            ) as client:
                return await LearningClient(client).daily_records(
                    command.student_id, records.period
                )
        finally:
            reset_user_context(token)

    actual = asyncio.run(read())
    assert len(calls) == 1
    assert actual.attempts[0].mission_id == attempt.mission_id
    assert actual.attempts[0].answers[0].followup == "원문 되묻기"


def timed_fixture(times):
    """P28 (#803): learning #801 전 목 입력. times는 버전별 (생각, 작성) 초 또는 None."""
    command, records, learning = daily_fixture()
    attempt = records.attempts[0]
    answers = tuple(
        replace(a, thinking_seconds=t[0], writing_seconds=t[1]) if t else a
        for a, t in zip(attempt.answers, times, strict=True)
    )
    return command, replace(records, attempts=(replace(attempt, answers=answers),)), learning


def daily_detail(command, records, learning, db_session):
    repo = ReportRepository()
    report, _ = repo.get_or_create(db_session, command)
    result = asyncio.run(DailyReportBuilder().build(records, learning))
    repo.finish(db_session, report.id, result=result)
    detail = from_result(report, result)
    ReportDetail.model_validate(detail)
    return detail


def test_answer_times_follow_versions_and_render_same_line_everywhere(db_session):
    command, records, learning = timed_fixture(((45, 130), (600, 59)))
    detail = daily_detail(command, records, learning, db_session)
    problem = detail["problems"][0]
    assert problem["answerTimes"] == [
        {"version": 1, "thinkingSeconds": 45, "writingSeconds": 130},
        {"version": 2, "thinkingSeconds": 600, "writingSeconds": 59},
    ]
    rendered = ReportRenderer().render(detail, "합성학생")
    first = "처음 답: 생각 1분 미만 · 작성 2분"
    second = "되묻기 뒤 답: 생각 10분 · 작성 1분 미만"
    html, markdown = rendered["HTML"].decode(), rendered["MD"].decode()
    assert first in html and second in html
    assert first in markdown and second in markdown
    assert b"%PDF" in rendered["PDF"][:10]


def test_answer_without_time_is_omitted(db_session):
    command, records, learning = timed_fixture((None, (0, 60)))
    detail = daily_detail(command, records, learning, db_session)
    problem = detail["problems"][0]
    assert problem["answerTimes"] == [{"version": 2, "thinkingSeconds": 0, "writingSeconds": 60}]
    markdown = ReportRenderer.markdown(detail, "합성학생")
    assert "처음 답:" not in markdown
    assert "되묻기 뒤 답: 생각 1분 미만 · 작성 1분" in markdown


def test_no_times_mean_empty_list_and_no_time_lines(db_session):
    command, records, learning = timed_fixture((None, None))
    detail = daily_detail(command, records, learning, db_session)
    assert detail["problems"][0]["answerTimes"] == []
    rendered = ReportRenderer().render(detail, "합성학생")
    for kind in ("HTML", "MD"):
        assert (
            "답: 생각" not in rendered[kind].decode() and " · 작성 " not in rendered[kind].decode()
        )


def test_stored_daily_problem_without_optional_answer_fields_preserves_original():
    from app.generation.presentation import assemble

    _, records, learning = daily_fixture()
    result = asyncio.run(DailyReportBuilder().build(records, learning))
    old = [
        (
            item.type,
            None,
            {
                k: v
                for k, v in item.payload.items()
                if k not in {"answerTimes", "finalAnswerId", "finalAnswerVersion"}
            },
        )
        for item in result.items
    ]
    metadata = {
        "reportId": str(uuid4()),
        "childId": str(records.student_id),
        "status": "COMPLETED",
        "state": "OK",
        "period": records.period.payload(),
        "revision": 1,
        "revisions": [{"revision": 1, "generatedAt": None}],
        "inclusionRule": result.inclusion_rule,
        "narrative": None,
        "periodType": "DAILY",
        "themeSummary": None,
        "verification": result.verification,
        "versions": {"prompt": None, "model": None},
        "eveningQuestion": None,
        "generatedAt": None,
    }
    detail = assemble(metadata, old)
    assert detail["problems"][0]["answerTimes"] == []
    assert detail["problems"][0]["finalAnswerId"] is None
    assert detail["problems"][0]["finalAnswerVersion"] is None
    assert detail["problems"][0]["finalAnswer"] == records.attempts[0].answers[-1].text
    ReportDetail.model_validate(detail)
    assert "처음 답:" not in ReportRenderer.markdown(detail, "합성학생")


@pytest.mark.parametrize(
    ("wire", "expected"),
    [
        ({}, (None, None)),  # learning #801 배포 전: 칸 없음
        ({"thinkingSeconds": None, "writingSeconds": None}, (None, None)),
        ({"thinkingSeconds": 75, "writingSeconds": 0}, (75, 0)),
        ({"thinkingSeconds": 86400, "writingSeconds": 86400}, (86400, 86400)),
    ],
)
def test_daily_reader_accepts_answer_times_or_their_absence(wire, expected):
    actual = asyncio.run(read_daily_with(wire))
    answer = actual.attempts[0].answers[0]
    assert (answer.thinking_seconds, answer.writing_seconds) == expected


@pytest.mark.parametrize(
    "wire",
    [
        {"thinkingSeconds": 30},
        {"thinkingSeconds": 30, "writingSeconds": None},
        {"thinkingSeconds": -1, "writingSeconds": 5},
        {"thinkingSeconds": 5, "writingSeconds": 86401},
        {"thinkingSeconds": "30", "writingSeconds": 5},
        {"thinkingSeconds": 1.5, "writingSeconds": 5},
    ],
)
def test_daily_reader_rejects_half_or_invalid_answer_times(wire):
    from pydantic import ValidationError

    # Same as other malformed learning input: the job fails, never a guessed time.
    with pytest.raises((RecordContractError, ValidationError)):
        asyncio.run(read_daily_with(wire))


async def read_daily_with(extra):
    import httpx

    from app.clients.base import internal_client
    from app.clients.learning_client import LearningClient
    from app.security import UserContext, bind_user_context, reset_user_context
    from tests.record_helpers import page, wire_attempt

    command, records, _ = daily_fixture()
    attempt = records.attempts[0]

    def handler(request):
        row = wire_attempt(attempt)
        row["mission"]["id"] = str(attempt.mission_id)
        row["answers"][0].update(extra)
        data = page(command.student_id, [row])
        data["period"] = records.period.payload()
        return httpx.Response(200, json=data)

    token = bind_user_context(UserContext(None, "SYSTEM", frozenset({str(command.student_id)})))
    try:
        async with internal_client(
            "http://learning.test", transport=httpx.MockTransport(handler)
        ) as client:
            return await LearningClient(client).daily_records(command.student_id, records.period)
    finally:
        reset_user_context(token)


@pytest.mark.parametrize(
    "context,scheduled,expected",
    [
        ("THEME_DAY", "TUE", "화요일 문제 · 목요일에 풀었어요"),
        ("THEME_REVIEW", "TUE", "화요일 문제 · 목요일에 풀었어요"),
        ("THEME_DAY", "THU", None),
        ("EXTRA", "TUE", None),
        ("THEME_DAY", None, None),
    ],
)
def test_scheduled_day_detail_and_files(context, scheduled, expected):
    from app.rendering.renderer import scheduled_day_line

    command, records, learning = daily_fixture("2026-11-19")
    records = replace(
        records, attempts=(replace(records.attempts[0], context=context, scheduled_day=scheduled),)
    )
    result = asyncio.run(DailyReportBuilder().build(records, learning))
    problem = next(i.payload for i in result.items if i.type == ItemType.PROBLEM)
    assert problem["scheduledDay"] == (None if context == "EXTRA" else scheduled)
    assert scheduled_day_line(problem, "2026-11-19") == expected
    from app.generation.presentation import assemble

    detail = assemble(
        {
            "periodType": "DAILY",
            "period": {"from": "2026-11-19", "to": "2026-11-19"},
            "revision": 1,
            "state": "OK",
            "inclusionRule": "완료일 기준",
        },
        [(i.type, None, i.payload) for i in result.items],
    )
    renderer = ReportRenderer()
    html = renderer._templates.get_template("daily.html").render(report=detail, name="합성학생")
    markdown = renderer.markdown(detail, "합성학생")
    for rendered in (html, markdown):
        if expected:
            assert expected in rendered
        else:
            assert "에 풀었어요" not in rendered


def test_old_daily_problem_has_null_schedule():
    from app.generation.presentation import assemble

    detail = assemble({}, [(ItemType.PROBLEM, None, {"title": "이전 저장본"})])
    assert detail["problems"][0]["scheduledDay"] is None
    assert detail["problems"][0]["theme"] is None


@pytest.mark.parametrize("context", ["THEME_DAY", "THEME_REVIEW", "EXTRA"])
def test_daily_theme_matches_activity_context_and_never_labels_extra(context):
    _, records, learning = daily_fixture()
    theme = ThemeReference(uuid4(), uuid4(), "테마 이름 <&>")
    records = replace(
        records, attempts=(replace(records.attempts[0], context=context, theme=theme),)
    )
    result = asyncio.run(DailyReportBuilder().build(records, learning))
    problem = next(i.payload for i in result.items if i.type == ItemType.PROBLEM)
    assert problem["theme"] == (None if context == "EXTRA" else theme.payload())
    assert problem["finalAnswer"] == records.attempts[0].answers[-1].text


@pytest.mark.parametrize(
    ("difficulty", "written", "label"),
    [
        ("EASY", True, "쉬웠어요"),
        ("NORMAL", True, "보통"),
        ("HARD", True, "어려웠어요"),
        ("UNKNOWN_LEVEL", True, ""),
        (None, False, "미작성"),
    ],
)
def test_daily_markdown_localizes_reflection(difficulty, written, label):
    reflection = {
        "difficulty": difficulty,
        "written": written,
        "text": "생각을 덧붙였어요." if written else None,
    }
    report = {
        "periodType": "DAILY",
        "period": {"from": "2026-11-19", "to": "2026-11-19"},
        "revision": 1,
        "state": "OK",
        "metrics": [],
        "problems": [
            {
                "title": "미션",
                "judgment": None,
                "followups": [],
                "finalAnswer": None,
                "elements": [],
                "reflection": reflection,
                "quotes": [],
            },
        ],
    }

    markdown = ReportRenderer.markdown(report, "합성학생")

    assert f"### 돌아보기\n{label}\n{reflection['text'] or ''}" in markdown
    assert difficulty is None or difficulty not in markdown
    assert reflection["difficulty"] == difficulty
