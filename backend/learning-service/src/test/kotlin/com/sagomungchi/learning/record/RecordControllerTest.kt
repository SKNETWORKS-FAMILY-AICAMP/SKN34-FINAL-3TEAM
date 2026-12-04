package com.sagomungchi.learning.record

import com.sagomungchi.learning._common.config.AppProperties
import com.sagomungchi.learning.attempt.domain.Attempt
import com.sagomungchi.learning.attempt.domain.AttemptContext
import com.sagomungchi.learning.attempt.domain.AttemptDraft
import com.sagomungchi.learning.attempt.domain.Difficulty
import com.sagomungchi.learning.attempt.domain.Reflection
import com.sagomungchi.learning.attempt.domain.DraftContent
import com.sagomungchi.learning.attempt.domain.ThemeAttempt
import com.sagomungchi.learning.attempt.service.AttemptDetail
import com.sagomungchi.learning.judgment.domain.FeedbackResult
import com.sagomungchi.learning.judgment.domain.JudgmentResult
import com.sagomungchi.learning.judgment.domain.JudgmentView
import com.sagomungchi.learning.judgment.domain.ProcessStatus
import com.sagomungchi.learning.judgment.domain.TimelineAnswer
import com.sagomungchi.learning.mission.domain.InputType
import com.sagomungchi.learning.mission.domain.MissionListItem
import com.sagomungchi.learning.mission.domain.MissionProgress
import com.sagomungchi.learning.mission.domain.MissionSnapshot
import com.sagomungchi.learning.mission.domain.ProgressStatus
import com.sagomungchi.learning.mission.domain.ThinkingType
import com.sagomungchi.learning.mission.missionView
import com.sagomungchi.learning.record.controller.RecordController
import com.sagomungchi.learning.record.domain.Metric
import com.sagomungchi.learning.record.domain.Period
import com.sagomungchi.learning.record.domain.QueryState
import com.sagomungchi.learning.record.repository.StatsRow
import com.sagomungchi.learning.record.service.Changes
import com.sagomungchi.learning.record.service.Home
import com.sagomungchi.learning.record.service.RecordAttempt
import com.sagomungchi.learning.record.service.RecordPage
import com.sagomungchi.learning.record.service.RecordService
import com.sagomungchi.learning.record.service.Summary
import com.sagomungchi.learning.record.service.ThinkingActivities
import com.sagomungchi.learning.record.service.ThinkingActivity
import com.sagomungchi.learning.theme.domain.DialogueLine
import com.sagomungchi.learning.theme.domain.HintSpot
import com.sagomungchi.learning.theme.domain.ThemeScene
import org.hamcrest.Matchers.containsString
import org.hamcrest.Matchers.not
import org.junit.jupiter.api.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.ArgumentMatchers.eq
import org.mockito.ArgumentMatchers.isNull
import org.mockito.BDDMockito.given
import org.mockito.Mockito.verifyNoInteractions
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest
import org.springframework.test.context.TestPropertySource
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockHttpServletRequestDsl
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import java.time.Instant
import java.time.LocalDate
import java.util.UUID

@WebMvcTest(RecordController::class)
@EnableConfigurationProperties(AppProperties::class)
@TestPropertySource(
    properties = [
        "app.internal.token=test-token",
        "app.internal.connect-timeout=1s",
        "app.internal.read-timeout=1s",
    ],
)
class RecordControllerTest {
    @Autowired lateinit var mockMvc: MockMvc
    @MockitoBean lateinit var service: RecordService

    private val student = UUID.randomUUID()
    private val week = Period(LocalDate.parse("2026-11-02"), LocalDate.parse("2026-11-08"))

    private fun MockHttpServletRequestDsl.caller(role: String = "PARENT", scope: UUID? = student) {
        header("X-Internal-Token", "test-token")
        header("X-User-Role", role)
        scope?.let { header("X-Student-Scope", it.toString()) }
    }

    private fun MockHttpServletRequestDsl.callerScopes(role: String, scope: String) {
        header("X-Internal-Token", "test-token")
        header("X-User-Role", role)
        header("X-Student-Scope", scope)
    }

    @Test
    fun `일일 조회는 완료일 기준을 안내하고 다른 학생 범위와 여러 날짜를 거부`() {
        val day = Period(LocalDate.parse("2026-11-08"), LocalDate.parse("2026-11-08"))
        given(service.dailyAttempts(student, day, 0, 100))
            .willReturn(RecordPage(QueryState.NO_RECORD, emptyList(), 0, 100, 0))
        val path = "/internal/records/students/$student/daily-attempts?from=2026-11-08&to=2026-11-08"
        mockMvc.get(path) { caller("SYSTEM") }.andExpect {
            status { isOk() }
            jsonPath("$.state") { value("NO_RECORD") }
            jsonPath("$.inclusionRule") { value("해당 KST 날짜에 완료한 모든 시도. 주말 되돌아보기 재시도·추가 문제 포함.") }
        }
        mockMvc.get(path) { caller("SYSTEM", UUID.randomUUID()) }.andExpect { status { isForbidden() } }
        mockMvc.get(path.replace("to=2026-11-08", "to=2026-11-09")) { caller("SYSTEM") }
            .andExpect { status { isBadRequest() } }
    }

    @Test
    fun `요약은 studentId·상태·실제 기간·집계 기준과 지표, 기간은 KST 날짜`() {
        val metric = Metric.ratio("완료한 활동", 3, 5, "완료 / 대상", week)
        given(service.summary(student, week)).willReturn(Summary(QueryState.OK, listOf(metric)))

        mockMvc.get("/internal/records/students/$student/summary?from=2026-11-02&to=2026-11-08") { caller() }.andExpect {
            status { isOk() }
            jsonPath("$.studentId") { value(student.toString()) }
            jsonPath("$.state") { value("OK") }
            jsonPath("$.period.from") { value("2026-11-02") }
            jsonPath("$.period.to") { value("2026-11-08") }
            jsonPath("$.period.start") { doesNotExist() }
            jsonPath("$.inclusionRule") { value(RecordService.INCLUSION_RULE) }
            jsonPath("$.metrics[0].value") { value(0.6) }
            jsonPath("$.metrics[0].numerator") { value(3) }
            jsonPath("$.metrics[0].denominator") { value(5) }
            jsonPath("$.metrics[0].period.from") { value("2026-11-02") }
            jsonPath("$.metrics[0].sourceType") { value("RECORD") }
        }
    }

    @Test
    fun `학생 기록은 학부모·학생·시스템만, 대상 학생이 범위에 없으면 403`() {
        listOf("ADMIN", "CONTENT").forEach { role ->
            mockMvc.get("/internal/records/students/$student/summary") { caller(role) }.andExpect { status { isForbidden() } }
        }
        mockMvc.get("/internal/records/students/$student/attempts") { caller(scope = UUID.randomUUID()) }.andExpect {
            status { isForbidden() }
            jsonPath("$.code") { value("FORBIDDEN") }
        }
        mockMvc.get("/internal/records/students/$student/changes") { caller(scope = null) }.andExpect { status { isForbidden() } }
        mockMvc.get("/internal/records/evidence?answerIds=${UUID.randomUUID()}") { caller("ADMIN") }.andExpect { status { isForbidden() } }
        verifyNoInteractions(service)
    }

    @Test
    fun `운영 집계는 관리자·시스템만, 학부모는 403`() {
        given(service.stats(week)).willReturn(StatsRow(7, 2, 3))

        mockMvc.get("/internal/stats?from=2026-11-02&to=2026-11-08") { caller("ADMIN", scope = null) }.andExpect {
            status { isOk() }
            jsonPath("$.attempts") { value(7) }
            jsonPath("$.completedAttempts") { value(2) }
            jsonPath("$.students") { value(3) }
            jsonPath("$.period.from") { value("2026-11-02") }
        }
        mockMvc.get("/internal/stats") { caller("PARENT") }.andExpect { status { isForbidden() } }
    }

    @Test
    fun `날짜 형식 오류·from이 to보다 늦음·페이지 범위 밖·answerIds 형식 오류는 400`() {
        listOf(
            "/internal/records/students/$student/summary?from=2026-13-01",
            "/internal/records/students/$student/summary?from=2026-11-08&to=2026-11-02",
            "/internal/records/students/$student/attempts?size=0",
            "/internal/records/students/$student/attempts?size=101",
            "/internal/records/students/$student/attempts?page=-1",
            "/internal/records/evidence?answerIds=abc",
            "/internal/records/evidence?answerIds=",
            "/internal/records/students/$student/attempts?from=2026-11-02",
            "/internal/records/students/$student/attempts?status=DONE",
            "/internal/records/students/$student/changes?size=101",
            "/internal/records/students/$student/attempts/${UUID.randomUUID()}?to=2026-11-08",
        ).forEach { path ->
            mockMvc.get(path) { caller() }.andExpect {
                status { isBadRequest() }
                jsonPath("$.code") { value("VALIDATION_FAILED") }
            }
        }
    }

    @Test
    fun `기록 목록 항목은 학생 시도 상세에서 초안(메모 포함)을 뺀 모양과 1·1 봉투`() {
        val mission = missionView(grade = 3)
        val now = Instant.parse("2026-11-03T01:00:00Z")
        val attempt = Attempt.start(student, mission.id, MissionSnapshot(UUID.randomUUID(), UUID.randomUUID()), 3, now)
        val draft = AttemptDraft.empty(attempt.id, now).update(DraftContent(mapOf("text" to "쓰던 답"), "비밀 메모"), now)
        val detail = AttemptDetail(attempt, mission, draft, helped = true, answers = emptyList(), feedbacks = emptyMap(), revealed = null, reflection = null)
        val theme = ThemeAttempt(UUID.randomUUID(), week.from, UUID.randomUUID(), 3)
        val themeAttempt = Attempt.start(student, mission.id, MissionSnapshot(UUID.randomUUID(), UUID.randomUUID()), 3, now, AttemptContext.THEME_DAY, theme)
        val themeScene = ThemeScene(listOf(DialogueLine("윤우", "그때 게시된 이야기예요.")), listOf(HintSpot(1, 0.25, 0.75)), "https://example.com/fixed-day.mp4")
        val themeDetail = detail.copy(attempt = themeAttempt, themeScene = themeScene)
        given(service.attempts(any(UUID::class.java) ?: student, any(Period::class.java) ?: week, isNull(), anyInt(), anyInt(), eq(false)))
            .willReturn(RecordPage(QueryState.INSUFFICIENT_SAMPLE, listOf(RecordAttempt(detail, listOf(now), null), RecordAttempt(themeDetail, emptyList(), null)), 0, 20, 2))

        mockMvc.get("/internal/records/students/$student/attempts?from=2026-11-02&to=2026-11-08") { caller() }.andExpect {
            status { isOk() }
            jsonPath("$.items[0].context") { value("EXTRA") }
            jsonPath("$.items[0].themeScene") { value(null) }
            jsonPath("$.items[0].attemptId") { value(attempt.id.toString()) }
            jsonPath("$.items[0].helped") { value(true) }
            jsonPath("$.items[0].draft") { doesNotExist() }
            jsonPath("$.items[0].reveal") { value(null) }
            jsonPath("$.items[0].completedAt") { value(null) }
            jsonPath("$.items[0].hintUsages[0].openedAt") { value("2026-11-03T01:00:00Z") }
            jsonPath("$.items[1].context") { value("THEME_DAY") }
            jsonPath("$.items[1].themeScene.dialogue[0].speaker") { value("윤우") }
            jsonPath("$.items[1].themeScene.dialogue[0].text") { value("그때 게시된 이야기예요.") }
            jsonPath("$.items[1].themeScene.hintSpots[0].x") { value(0.25) }
            jsonPath("$.items[1].themeScene.videoUrl") { value("https://example.com/fixed-day.mp4") }
            jsonPath("$.items[1].draft") { doesNotExist() }
            content { string(not(containsString("비밀 메모"))) }
            jsonPath("$.totalElements") { value(2) }
            jsonPath("$.studentId") { value(student.toString()) }
            jsonPath("$.state") { value("INSUFFICIENT_SAMPLE") }
            jsonPath("$.inclusionRule") { value(RecordService.INCLUSION_RULE) }
        }
    }

    @Test
    fun `판정 모델 점수는 SYSTEM이 includeModelScores를 보낼 때만 원문 JSON, 학부모·학생은 403 (#478)`() {
        listOf("PARENT", "STUDENT").forEach { role ->
            mockMvc.get("/internal/records/students/$student/attempts?includeModelScores=true") { caller(role) }.andExpect {
                status { isForbidden() }
                jsonPath("$.code") { value("FORBIDDEN") }
            }
        }
        verifyNoInteractions(service)

        val mission = missionView(grade = 5)
        val now = Instant.parse("2026-11-03T01:00:00Z")
        val attempt = Attempt.start(student, mission.id, MissionSnapshot(UUID.randomUUID(), UUID.randomUUID()), 5, now)
        val scored = TimelineAnswer(UUID.randomUUID(), 1, now, InputType.NARRATIVE, "답", null, null, mapOf("text" to "답"), ProcessStatus.DONE)
        val unscored = scored.copy(answerId = UUID.randomUUID(), version = 2)
        fun done(modelScores: String?) = FeedbackResult(
            ProcessStatus.DONE, JudgmentView(UUID.randomUUID(), JudgmentResult.PARTIAL, false, emptyList(), null, modelScores = modelScores), null, emptyList(), null,
        )
        val detail = AttemptDetail(
            attempt, mission, AttemptDraft.empty(attempt.id, now), helped = false, answers = listOf(scored, unscored),
            feedbacks = mapOf(scored.answerId to done("""{"m2": {"scores": {"hol": 3}}, "m1": null, "skipped": null}"""), unscored.answerId to done("null")),
            revealed = null, reflection = null,
        )
        val elementId = UUID.randomUUID()
        val requirements = mapOf(elementId to "종이를 고른 이유를 설명함")
        given(service.attempts(any(UUID::class.java) ?: student, any(Period::class.java) ?: week, isNull(), anyInt(), anyInt(), eq(true)))
            .willReturn(RecordPage(QueryState.OK, listOf(RecordAttempt(detail, emptyList(), null, explanationRequirements = requirements)), 0, 100, 1))

        mockMvc.get("/internal/records/students/$student/attempts?includeModelScores=true&size=100") { caller("SYSTEM") }.andExpect {
            status { isOk() }
            jsonPath("$.items[0].explanationRequirements['$elementId']") { value("종이를 고른 이유를 설명함") }
            jsonPath("$.items[0].answers[0].feedback.judgment.modelScores.m2.scores.hol") { value(3) }
            jsonPath("$.items[0].answers[0].feedback.judgment.modelScores.m1") { value(null) }
            // jsonPath exists·doesNotExist는 null 값을 없는 것으로 봐서 키 유무는 본문 문자열로 확인
            content { string(containsString("\"modelScores\":null")) }
        }
    }

    @Test
    fun `판정 모델 점수를 요청하지 않으면 judgment에 modelScores 키가 없음 (학생 시도 상세·학부모·ai 응답 불변)`() {
        val mission = missionView(grade = 5)
        val now = Instant.parse("2026-11-03T01:00:00Z")
        val attempt = Attempt.start(student, mission.id, MissionSnapshot(UUID.randomUUID(), UUID.randomUUID()), 5, now)
        val answer = TimelineAnswer(UUID.randomUUID(), 1, now, InputType.NARRATIVE, "답", null, null, mapOf("text" to "답"), ProcessStatus.DONE)
        val feedback = FeedbackResult(ProcessStatus.DONE, JudgmentView(UUID.randomUUID(), JudgmentResult.PARTIAL, false, emptyList(), null), null, emptyList(), null)
        val detail = AttemptDetail(attempt, mission, AttemptDraft.empty(attempt.id, now), false, listOf(answer), mapOf(answer.answerId to feedback), null, null)
        given(service.attempts(any(UUID::class.java) ?: student, any(Period::class.java) ?: week, isNull(), anyInt(), anyInt(), eq(false)))
            .willReturn(RecordPage(QueryState.OK, listOf(RecordAttempt(detail, emptyList(), null)), 0, 20, 1))

        mockMvc.get("/internal/records/students/$student/attempts") { caller("SYSTEM") }.andExpect {
            status { isOk() }
            jsonPath("$.items[0].answers[0].feedback.judgment.result") { value("PARTIAL") }
            content { string(not(containsString("modelScores"))) }
            jsonPath("$.items[0].explanationRequirements") { doesNotExist() }
        }
    }

    @Test
    fun `기록 상세는 시도에 화면이 유지할 기간과 상태 OK를 붙이고, 전후 변화는 1·1 페이지`() {
        val mission = missionView(grade = 3)
        val now = Instant.parse("2026-11-03T01:00:00Z")
        val theme = ThemeAttempt(UUID.randomUUID(), week.from, UUID.randomUUID(), 3)
        val attempt = Attempt.start(student, mission.id, MissionSnapshot(UUID.randomUUID(), UUID.randomUUID()), 3, now, AttemptContext.THEME_REVIEW, theme)
        val draft = AttemptDraft.empty(attempt.id, now).update(DraftContent(mapOf("text" to "쓰던 답"), "비밀 메모"), now)
        val scene = ThemeScene(listOf(DialogueLine("윤우", "다시 풀기도 처음 게시본의 이야기예요.")), emptyList(), "https://example.com/fixed-review.mp4")
        val detail = AttemptDetail(attempt, mission, draft, helped = false, answers = emptyList(), feedbacks = emptyMap(), revealed = null, reflection = null, themeScene = scene)
        given(service.attempt(student, attempt.id)).willReturn(RecordAttempt(detail, emptyList(), null))
        given(service.changes(student, week, 1, 2)).willReturn(Changes(QueryState.OK, emptyList(), 1, 2, 3))

        mockMvc.get("/internal/records/students/$student/attempts/${attempt.id}?from=2026-11-02&to=2026-11-08") { caller() }.andExpect {
            status { isOk() }
            jsonPath("$.attemptId") { value(attempt.id.toString()) }
            jsonPath("$.state") { value("OK") }
            jsonPath("$.period.from") { value("2026-11-02") }
            jsonPath("$.draft") { doesNotExist() }
            content { string(not(containsString("비밀 메모"))) }
            jsonPath("$.context") { value("THEME_REVIEW") }
            jsonPath("$.themeScene.dialogue[0].text") { value("다시 풀기도 처음 게시본의 이야기예요.") }
            jsonPath("$.themeScene.hintSpots.length()") { value(0) }
            jsonPath("$.themeScene.videoUrl") { value("https://example.com/fixed-review.mp4") }
            jsonPath("$.hintUsages.length()") { value(0) }
        }
        mockMvc.get("/internal/records/students/$student/changes?from=2026-11-02&to=2026-11-08&page=1&size=2") { caller("SYSTEM") }.andExpect {
            status { isOk() }
            jsonPath("$.page") { value(1) }
            jsonPath("$.size") { value(2) }
            jsonPath("$.totalElements") { value(3) }
            jsonPath("$.state") { value("OK") }
        }
    }

    @Test
    fun `학생 홈은 이어할 시도(초안·메모 없음)와 학생 미션 목록 항목, 학생 본인 요청만`() {
        val mission = missionView(grade = 3)
        val now = Instant.parse("2026-11-03T01:00:00Z")
        val attempt = Attempt.start(student, mission.id, MissionSnapshot(UUID.randomUUID(), UUID.randomUUID()), 3, now)
        val draft = AttemptDraft.empty(attempt.id, now).update(DraftContent(mapOf("text" to "쓰던 답"), "비밀 메모"), now)
        val detail = AttemptDetail(attempt, mission, draft, helped = false, answers = emptyList(), feedbacks = emptyMap(), revealed = null, reflection = null)
        val item = MissionListItem(mission, MissionProgress(ProgressStatus.IN_PROGRESS, attempt.id), 1, 1)
        given(service.home(student, week, 3, false)).willReturn(Home(QueryState.NO_RECORD, RecordAttempt(detail, emptyList(), null), listOf(item)))

        mockMvc.get("/internal/records/students/$student/home?from=2026-11-02&to=2026-11-08&grade=3") { caller("STUDENT") }.andExpect {
            status { isOk() }
            jsonPath("$.studentId") { value(student.toString()) }
            jsonPath("$.state") { value("NO_RECORD") }
            jsonPath("$.period.from") { value("2026-11-02") }
            jsonPath("$.resume.attemptId") { value(attempt.id.toString()) }
            jsonPath("$.resume.draft") { doesNotExist() }
            jsonPath("$.resume.hintUsages.length()") { value(0) }
            jsonPath("$.missions[0].id") { value(mission.id.toString()) }
            jsonPath("$.missions[0].status") { value("IN_PROGRESS") }
            jsonPath("$.missions[0].attemptId") { value(attempt.id.toString()) }
        }
    }

    @Test
    fun `학생 홈은 학부모·시스템·다른 학생·여러 학생 범위면 403, 학년이 없거나 3~6 밖이면 400`() {
        listOf("PARENT", "SYSTEM").forEach { role ->
            mockMvc.get("/internal/records/students/$student/home?grade=3") { caller(role) }.andExpect { status { isForbidden() } }
        }
        mockMvc.get("/internal/records/students/$student/home?grade=3") { caller("STUDENT", scope = UUID.randomUUID()) }.andExpect {
            status { isForbidden() }
            jsonPath("$.code") { value("FORBIDDEN") }
        }
        mockMvc.get("/internal/records/students/$student/home?grade=3") { callerScopes("STUDENT", "$student,${UUID.randomUUID()}") }.andExpect {
            status { isForbidden() }
        }
        listOf("", "?grade=2", "?grade=7", "?grade=3&from=2026-11-02").forEach { query ->
            mockMvc.get("/internal/records/students/$student/home$query") { caller("STUDENT") }.andExpect { status { isBadRequest() } }
        }
        verifyNoInteractions(service)
    }

    @Test
    fun `생각 활동은 유형·미션 이름과 돌아보기(난이도·달라진 점), 돌아보기가 없으면 null`() {
        val first = UUID.randomUUID()
        val second = UUID.randomUUID()
        given(service.thinkingActivities(student, week)).willReturn(
            ThinkingActivities(
                QueryState.INSUFFICIENT_SAMPLE,
                listOf(ThinkingActivity(first, ThinkingType.EVALUATE, "따져 보기", Reflection(Difficulty.HARD, "더 생각했어요")), ThinkingActivity(second, ThinkingType.CREATE, "만들기", null)),
            ),
        )

        mockMvc.get("/internal/records/students/$student/thinking-activities?from=2026-11-02&to=2026-11-08") { caller("STUDENT") }.andExpect {
            status { isOk() }
            jsonPath("$.studentId") { value(student.toString()) }
            jsonPath("$.state") { value("INSUFFICIENT_SAMPLE") }
            jsonPath("$.items[0].attemptId") { value(first.toString()) }
            jsonPath("$.items[0].thinkingType") { value("EVALUATE") }
            jsonPath("$.items[0].missionTitle") { value("따져 보기") }
            jsonPath("$.items[0].reflection.difficulty") { value("HARD") }
            jsonPath("$.items[0].reflection.text") { value("더 생각했어요") }
            jsonPath("$.items[0].reflection.createdAt") { doesNotExist() }
            jsonPath("$.items[1].reflection") { value(null) }
        }
        mockMvc.get("/internal/records/students/$student/thinking-activities") { caller("ADMIN") }.andExpect { status { isForbidden() } }
    }
}
