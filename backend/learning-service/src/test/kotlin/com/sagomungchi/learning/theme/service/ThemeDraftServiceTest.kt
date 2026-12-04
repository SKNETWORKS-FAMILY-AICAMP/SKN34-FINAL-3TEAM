package com.sagomungchi.learning.theme.service

import com.sagomungchi.learning.TestAssets
import com.sagomungchi.learning.TestRows
import com.sagomungchi.learning._common.config.AppProperties
import com.sagomungchi.learning._common.exception.errorCodeOf
import com.sagomungchi.learning._common.exception.httpStatusOf
import com.sagomungchi.learning._common.persistence.PostgresRepositoryTest
import com.sagomungchi.learning._common.client.AiCallException
import com.sagomungchi.learning.mission.domain.DraftStatus
import com.sagomungchi.learning.mission.domain.GeneratedElement
import com.sagomungchi.learning.mission.domain.InputType
import com.sagomungchi.learning.mission.domain.ThinkingType
import com.sagomungchi.learning.mission.service.MissionService
import com.sagomungchi.learning.record.domain.Period
import com.sagomungchi.learning.theme.ThemeDraftFixtures
import com.sagomungchi.learning.theme.client.AiThemeDraftRequest
import com.sagomungchi.learning.theme.client.AiThemeRegenerate
import com.sagomungchi.learning.theme.client.ThemeDraftAiClient
import com.sagomungchi.learning.theme.domain.GeneratedThemeMission
import com.sagomungchi.learning.theme.domain.ThemeContent
import com.sagomungchi.learning.theme.domain.ThemeDay
import com.sagomungchi.learning.theme.domain.ThemeDayMission
import com.sagomungchi.learning.theme.domain.ThemeDraft
import com.sagomungchi.learning.theme.domain.ThemeDraftInput
import com.sagomungchi.learning.theme.domain.ThemeDraftRegenerate
import com.sagomungchi.learning.theme.domain.ThemeDraftRules
import com.sagomungchi.learning.theme.domain.ThemeDraftSource
import com.sagomungchi.learning.theme.domain.ThemeFailure
import com.sagomungchi.learning.theme.domain.ThemeGrade
import com.sagomungchi.learning.theme.domain.Season
import com.sagomungchi.learning.theme.domain.StandardSemesters
import com.sagomungchi.learning.theme.domain.StoryType
import com.sagomungchi.learning.theme.domain.ThemeMissionInput
import com.sagomungchi.learning.theme.domain.ThemePlace
import com.sagomungchi.learning.theme.domain.ThemeSemester
import com.sagomungchi.learning.theme.domain.ThemeTopicSeeds
import com.sagomungchi.learning.theme.domain.ThemeWeek
import com.sagomungchi.learning.theme.domain.WeeklyThemeStatus
import com.sagomungchi.learning.theme.repository.ThemeDraftRepository
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.ArgumentCaptor
import org.mockito.BDDMockito.given
import org.mockito.Mockito.any
import org.mockito.Mockito.reset
import org.mockito.Mockito.times
import org.mockito.Mockito.verify
import org.mockito.Mockito.verifyNoInteractions
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.bean.override.mockito.MockitoBean
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** 테마 초안 요청·자동 채움·주간 자동·주기 생성·채택·버리기·다시 생성 (#438, state-diagram 3.5.1). ai는 대역, DB는 실제 PostgreSQL(성취기준 시드 포함) */
class ThemeDraftServiceTest : PostgresRepositoryTest() {
    @Autowired lateinit var service: ThemeDraftService
    @Autowired lateinit var drafts: ThemeDraftRepository
    @Autowired lateinit var missions: MissionService
    @Autowired lateinit var themes: WeeklyThemeAdminService
    @Autowired lateinit var properties: AppProperties
    @Autowired lateinit var clock: Clock
    @Autowired lateinit var jdbc: JdbcTemplate
    @Autowired lateinit var semesters: StandardSemesters
    @Autowired lateinit var planner: ThemeWeekPlanner
    @Autowired lateinit var media: ThemeDraftMediaService
    @Autowired lateinit var seeds: ThemeTopicSeeds
    @MockitoBean lateinit var ai: ThemeDraftAiClient

    private val admin = UUID.randomUUID()
    private val nextWeek: LocalDate get() = ThemeWeek.startOf(LocalDate.now(Clock.system(Period.KST))).plusWeeks(1)
    private val placeholder = AiThemeDraftRequest(3, 3, LocalDate.EPOCH, null, emptyList(), emptyList())

    private fun command(
        grade: ThemeGrade = ThemeGrade.G5,
        weekStart: LocalDate = nextWeek,
        topic: String? = "도서관",
        missions: List<ThemeMissionInput> = listOf(ThemeMissionInput(ThinkingType.EVALUATE, InputType.ESSAY, listOf("6국01-02"))),
    ) = ThemeDraftCommand(admin, grade, weekStart, topic, missions)

    @Test
    fun `요청은 학년·적용 주·주제·유형·성취기준·학년군·논술을 확인하고 비운 유형은 자동으로 채워 GENERATING, ai는 부르지 않음`() {
        val draft = service.request(command(topic = "  도서관  "))

        val saved = drafts.findById(draft.id)!!
        assertEquals(listOf(DraftStatus.GENERATING, 0, ThemeDraftSource.ADMIN, admin, "도서관"),
            listOf(saved.status, saved.attempts, saved.source, saved.requestedBy, saved.input.topic))
        val missions = saved.input.missions
        assertEquals(ThemeDraftRules.DAY_TYPES.values.toList(), missions.map { it.thinkingType })
        assertEquals(ThemeMissionInput(ThinkingType.EVALUATE, InputType.ESSAY, listOf("6국01-02")), missions[1])
        val auto = missions - missions[1]
        val table = jdbc.queryForList("SELECT code FROM achievement_standard WHERE subject = '국어' AND grade_band = '초5~6'", String::class.java).toSet()
        val math = jdbc.queryForList("SELECT code FROM achievement_standard WHERE subject = '수학' AND grade_band = '초5~6'", String::class.java).toSet()
        // #971: 자동 유형은 후보(맨 앞이 #536 규칙으로 고른 코드), 관리자가 고른 유형은 후보 아님
        // 짝 표(#971 2026-11-27)가 하나뿐인 유형(초5·6 분석하기 6국02-01)은 후보 없이 그 코드
        assertTrue(auto.all { it.candidate == (it.standardCodes.size > 1) && it.standardCodes.size <= ThemeDraftRules.STANDARD_CANDIDATES }, auto.toString())
        val paired = ThemeDraftRules.DAY_STANDARDS.mapValues { it.value.getValue("초5~6") }
        assertTrue(auto.filter { it.thinkingType in paired }.all { m -> m.standardCodes.all { it in paired.getValue(m.thinkingType) } }, auto.toString())
        assertTrue(!missions[1].candidate)
        assertTrue(auto.filter { it.thinkingType != ThinkingType.SOLVE }.all { it.standardCodes.all { c -> c in table - "6국01-02" } }, auto.toString())
        assertTrue(missions[3].standardCodes.all { it in math })
        assertEquals(listOf(InputType.NARRATIVE, InputType.NARRATIVE, InputType.SOLUTION_STEPS, InputType.NARRATIVE), auto.map { it.inputType })
        val all = auto.flatMap { it.standardCodes }
        assertEquals(all.size, all.toSet().size) // 요일끼리 후보도 겹치지 않음
        val semester = ThemeSemester.of(ThemeGrade.G5, nextWeek) // #536: 주제가 있는 관리자 요청도 그 학년·학기 후보 풀
        assertTrue(auto.all { semesters.covers(it.standardCodes.first(), semester) }, "$semester $auto")

        fun rejects(changed: ThemeDraftCommand) = assertCode(400, "VALIDATION_FAILED") { service.request(changed) }
        rejects(command(weekStart = nextWeek.plusDays(1))) // 월요일 아님
        rejects(command(weekStart = nextWeek.minusWeeks(2))) // 지난주
        rejects(command(topic = "가".repeat(ThemeDraftService.MAX_TOPIC + 1)))
        rejects(command(missions = List(2) { ThemeMissionInput(ThinkingType.ANALYZE, InputType.NARRATIVE, listOf("6국01-02")) }))
        rejects(command(missions = listOf(ThemeMissionInput(ThinkingType.ANALYZE, InputType.NARRATIVE, emptyList()))))
        rejects(command(missions = listOf(ThemeMissionInput(ThinkingType.ANALYZE, InputType.NARRATIVE, listOf("6국99-99"))))) // 표에 없음
        rejects(command(grade = ThemeGrade.G4)) // 초5~6 성취기준을 초4 테마에
        rejects(command(grade = ThemeGrade.G3, missions = listOf(ThemeMissionInput(ThinkingType.EVALUATE, InputType.ESSAY, listOf("4국01-01")))))
        verifyNoInteractions(ai)
    }

    @Test
    fun `이번 주 테마도 요청할 수 있고 고르지 않으면 다섯 유형 모두 자동, 주제가 없으면 주제 씨앗`() {
        val draft = service.request(command(grade = ThemeGrade.G3, weekStart = nextWeek.minusWeeks(1), topic = null, missions = emptyList()))
        assertTrue(draft.input.topic in ThemeDraftFixtures.seedTopics(), draft.input.topic)
        assertEquals(listOf(InputType.NARRATIVE, InputType.NARRATIVE, InputType.NARRATIVE, InputType.SOLUTION_STEPS, InputType.NARRATIVE),
            draft.input.missions.map { it.inputType }) // 초3 따져 보기는 서술
        assertTrue(draft.input.missions.flatMap { it.standardCodes }.all { it.startsWith("4") })
    }

    @Test
    fun `자동 성취기준은 같은 학년 최근 4주 초안 코드를 피함 (그 전 주·다른 학년 코드는 상관없음)`() {
        val semester = ThemeSemester.of(ThemeGrade.G3, nextWeek) // #536: 후보 풀은 그 학년·학기 성취기준
        // #782: 자동으로 고르지 않는 성취기준(AUTO_EXCLUDED)은 후보 풀에서 빠짐
        fun pool(subject: String) = missions.standardsOf(subject, "초3~4").map { it.code }
            .filter { semesters.covers(it, semester) && it !in ThemeDraftRules.AUTO_EXCLUDED }
        // #971(사용자 결정 2026-11-27): 국어 유형은 짝 표 코드만, 수요일(4국03-04)은 최근에 썼어도 고름
        val create = ThemeDraftRules.CREATE_STANDARDS.getValue("초3~4")
        val korean = pool("국어")
        val math = pool("수학")
        val paired = listOf(ThinkingType.ANALYZE, ThinkingType.EVALUATE, ThinkingType.REFLECT)
            .associateWith { t -> ThemeDraftRules.DAY_STANDARDS.getValue(t).getValue("초3~4").filter { it in korean }.sorted() }
            .filterValues { it.isNotEmpty() }
        val fresh = paired.mapValues { it.value.last() } // 유형마다 최근에 안 쓴 짝 코드 하나만 남김
        seedDraft(ThemeGrade.G3, nextWeek.minusWeeks(1), paired.values.flatMap { it.dropLast(1) } + create, math.drop(1))
        seedDraft(ThemeGrade.G3, nextWeek.minusWeeks(5), fresh.values.toList(), emptyList()) // 4주 밖
        seedDraft(ThemeGrade.G4, nextWeek, fresh.values.toList(), emptyList()) // 다른 학년

        val draft = service.request(command(grade = ThemeGrade.G3, missions = emptyList()))

        val first = draft.input.missions.associate { it.thinkingType to it.standardCodes.first() }
        assertTrue(paired.isNotEmpty())
        assertEquals(fresh, paired.keys.associateWith(first::getValue))
        assertEquals(create.single(), first.getValue(ThinkingType.CREATE))
        assertEquals(math.first(), draft.input.missions[3].standardCodes.first())
    }

    @Test
    fun `짝 표는 학년·학기마다 국어 유형별로 그때까지 배운 코드가 하나 이상 (#971)`() {
        for (g in ThemeGrade.entries) for (week in listOf(LocalDate.of(2027, 4, 5), LocalDate.of(2027, 10, 4))) {
            val soFar = ThemeSemester.soFar(g, week)
            ThemeDraftRules.DAY_STANDARDS.forEach { (type, bands) ->
                val codes = bands.getValue(ThemeDraftRules.gradeBand(g))
                assertTrue(codes.any { code -> soFar.any { semesters.covers(code, it) } }, "$g $week $type")
            }
        }
    }

    @Test
    fun `배운 학기 성취기준을 최근 4주에 모두 썼어도 위 학년 성취기준은 고르지 않고 이번 학기에서 다시 씀 (#536)`() {
        val semester = ThemeSemester.of(ThemeGrade.G3, nextWeek)
        val soFar = ThemeSemester.soFar(ThemeGrade.G3, nextWeek)
        fun learned(subject: String) = missions.standardsOf(subject, "초3~4").map { it.code }.filter { code -> soFar.any { semesters.covers(code, it) } }
        val korean = learned("국어")
        val math = learned("수학")
        val upper = missions.standardsOf("국어", "초3~4").map { it.code } - korean.toSet()
        assertTrue(upper.isNotEmpty()) // 학년군 표에는 아직 배우지 않은 4학년 성취기준이 있음
        korean.chunked(korean.size / 4 + 1).zip(math.chunked(math.size / 4 + 1)).forEachIndexed { index, (k, m) ->
            seedDraft(ThemeGrade.G3, nextWeek.minusWeeks(4L - index), k, m) // 4주에 걸쳐 배운 코드 전부
        }

        val draft = service.request(command(grade = ThemeGrade.G3, missions = emptyList()))

        // 고른 코드(맨 앞)는 이번 학기에서 가장 오래전에 쓴 것. #971 덧붙인 후보는 배운 학기까지(위 학년은 없음)
        val first = draft.input.missions.map { it.standardCodes.first() }
        assertTrue(first.all { semesters.covers(it, semester) }, "$semester $first")
        val codes = draft.input.missions.flatMap { it.standardCodes }
        assertTrue(codes.all { code -> soFar.any { semesters.covers(code, it) } }, "$soFar $codes")
        assertTrue(codes.none { it in upper }, codes.toString())
    }

    @Test
    fun `주간 자동은 학년마다 하나(AUTO, 요청자 없음, 학년마다 다른 주제 씨앗), 다시 돌려도 그대로, 게시 테마가 있는 학년은 건너뜀`() {
        val rows = TestRows(jdbc)
        rows.publishedTheme(rows.themeMissions(5, 6).map { it.id }, nextWeek, grade = "G6")

        assertEquals(3, service.createWeekly(nextWeek))
        assertEquals(0, service.createWeekly(nextWeek)) // 레플리카가 같이 돌아도 부분 UK로 하나

        val auto = drafts.findPage(null, ThemeDraftSource.AUTO, 0, 10).items.filter { it.weekStart == nextWeek }
        assertEquals(setOf(ThemeGrade.G3, ThemeGrade.G4, ThemeGrade.G5), auto.map { it.grade }.toSet())
        auto.forEach {
            assertEquals(listOf(DraftStatus.GENERATING, null, 5), listOf(it.status, it.requestedBy, it.input.missions.size))
            assertTrue(it.input.topic in ThemeDraftFixtures.seedTopics(), it.input.topic)
            val band = ThemeDraftRules.gradeBand(it.grade).take(2)
            val codes = it.input.missions.flatMap { m -> m.standardCodes }
            assertTrue(codes.all { code -> code.startsWith(if (band == "초3") "4" else "6") }, it.input.toString())
            val semester = ThemeSemester.of(it.grade, nextWeek) // #536: 고른 코드(맨 앞)는 그 학년·학기 성취기준
            assertTrue(it.input.missions.all { m -> semesters.covers(m.standardCodes.first(), semester) }, "$semester $codes")
            val soFar = ThemeSemester.soFar(it.grade, nextWeek) // #971 덧붙인 후보는 배운 학기까지
            assertTrue(codes.all { code -> soFar.any { s -> semesters.covers(code, s) } }, "$soFar $codes")
        }
        assertEquals(3, auto.mapNotNull { it.input.topic }.toSet().size) // 같은 주 다른 학년과 겹치지 않음
        verifyNoInteractions(ai)
    }

    @Test
    fun `주제 씨앗은 같은 학년 최근 장소를 피하고(다른 학년·기간 밖은 상관없음) 관리자가 쓴 주제는 그대로`() {
        val week = nextWeek
        val season = Season.of(week)
        val data = seeds.places
        fun topicOf(place: ThemePlace): String {
            val event = place.eventsIn(season).first()
            val branch = data.branchesOf(place.type, event).first()
            return ThemeTopicSeeds.topic(place, event, data.rolesFor(place, branch).first(), branch)
        }
        val inSeason = data.places.filter { it.eventsIn(season).isNotEmpty() }
        val rest = inSeason.groupBy { it.type }.values.map { it.last() } // 종류마다 장소 하나씩 남김(종류는 무작위)
        // 4주 역할 금지·직전 주 종류에 걸리지 않게 5주 전부터
        (inSeason - rest.toSet()).forEachIndexed { index, place -> seedTopic(ThemeGrade.G4, week.minusWeeks(index % 20 + 5L), topicOf(place)) }
        rest.forEach {
            seedTopic(ThemeGrade.G4, week.minusWeeks(seeds.recentWeeks + 1), topicOf(it)) // 기간 밖
            seedTopic(ThemeGrade.G5, week.minusWeeks(1), topicOf(it)) // 다른 학년
        }

        val draft = service.request(command(grade = ThemeGrade.G4, weekStart = week, topic = null, missions = emptyList()))
        val written = service.request(command(grade = ThemeGrade.G4, weekStart = week, topic = "우리 반 텃밭", missions = emptyList()))

        val parsed = ThemeTopicSeeds.parse(draft.input.topic)!!
        assertTrue(rest.any { it.type == parsed.type && it.place == parsed.place }, draft.input.topic)
        assertEquals("우리 반 텃밭", written.input.topic)
    }

    @Test
    fun `주제 씨앗은 같은 학년 직전 주 줄거리 종류와 최근 4주 역할을 피함 (#634)`() {
        val week = nextWeek
        val data = seeds.places
        fun topicOf(type: StoryType, roleName: String? = null): String {
            val place = data.places.first { it.type == type && it.eventsIn(Season.of(week)).isNotEmpty() }
            val event = place.eventsIn(Season.of(week)).first()
            val branch = data.branchesOf(type, event).first()
            return ThemeTopicSeeds.topic(place, event, data.rolesFor(place, branch).first { roleName == null || it.name == roleName }, branch)
        }
        listOf(StoryType.LOST, StoryType.TREASURE).forEach { seedTopic(ThemeGrade.G4, week.minusWeeks(1), topicOf(it)) } // 직전 주 초안 두 개
        seedTopic(ThemeGrade.G4, week.minusWeeks(2), topicOf(StoryType.FOOTPRINT, "경찰관"))

        repeat(5) {
            val topic = service.request(command(grade = ThemeGrade.G4, weekStart = week, topic = null, missions = emptyList())).input.topic
            val parsed = ThemeTopicSeeds.parse(topic)!!
            assertTrue(parsed.type !in setOf(StoryType.LOST, StoryType.TREASURE), topic)
            assertNotEquals("경찰관", parsed.roleName) // 발자국 경찰관 역할은 종류를 넘어 빠짐
        }
    }

    @Test
    fun `생성 1회 통과하면 READY, ai 입력은 학년·주·주제·유형별 성취기준 문장·요소·입력 방식이고 리스는 30분`() {
        val draft = service.request(command())
        val claimedAt = Instant.parse("2026-11-11T18:00:00Z")
        var lease: Instant? = null
        given(ai.generate(anyRequest())).willAnswer {
            lease = jdbc.queryForObject("SELECT lease_until FROM theme_draft WHERE id = ?", java.sql.Timestamp::class.java, draft.id)!!.toInstant()
            ThemeDraftFixtures.response(ThemeDraftFixtures.output(drafts.findById(draft.id)!!.input))
        }

        assertTrue(service.generateNext(claimedAt))

        assertEquals(claimedAt.plus(Duration.ofMinutes(30)), lease)
        val saved = drafts.findById(draft.id)!!
        assertEquals(Triple(DraftStatus.READY, 1, ThemeDraftFixtures.VERSIONS), Triple(saved.status, saved.attempts, saved.versions))
        assertNull(saved.leaseUntil)
        assertEquals(ThemeDraftFixtures.CANDIDATES, saved.output!!.theme!!.candidates)
        val sent = captureRequest()
        assertEquals(listOf(5, 5, nextWeek, "도서관", emptyList<ThemeFailure>()), listOf(sent.gradeMin, sent.gradeMax, sent.weekStart, sent.topic, sent.previousFailures))
        assertEquals(saved.input.missions.map { it.thinkingType to it.inputType }, sent.missions.map { it.thinkingType to it.inputType })
        val statement = jdbc.queryForObject("SELECT statement FROM achievement_standard WHERE code = '6국01-02'", String::class.java)
        assertEquals("6국01-02" to statement, sent.missions[1].standards.single().let { it.code to it.statement })
        assertEquals(listOf("EVALUATE_CLAIM", "EVALUATE_EVIDENCE", "EVALUATE_PERSPECTIVE"), sent.missions[1].elementCodes.map { it.code })
        assertEquals(listOf("SOLVE_DEFINE", "SOLVE_PLAN", "SOLVE_CHECK", "FINAL_ANSWER"), sent.missions[3].elementCodes.map { it.code })
        assertFalse(service.generateNext(Instant.now())) // 더 점유할 초안 없음
    }

    @Test
    fun `리스가 유효한 생성 중 초안이 있으면 다음 초안을 잡지 않고 대기, 리스가 지난 초안은 막지 않음(#1169)`() {
        val first = service.request(command())
        val second = service.request(command(topic = "놀이터"))
        val input = drafts.findById(first.id)!!.input
        var nested: Boolean? = null
        given(ai.generate(anyRequest())).willAnswer {
            nested = service.generateNext(Instant.now()) // 첫 초안 생성 중 다음 주기(다른 레플리카와 같음)
            ThemeDraftFixtures.response(ThemeDraftFixtures.output(input))
        }

        assertTrue(service.generateNext(Instant.now()))

        assertEquals(false, nested)
        verify(ai, times(1)).generate(anyRequest())
        assertEquals(DraftStatus.GENERATING to null, drafts.findById(second.id)!!.let { it.status to it.leaseUntil })

        // 작업이 죽어 리스만 남은 초안(지난 리스)은 다음 초안 점유를 막지 않고, 먼저 요청한 그 초안부터 다시 맡음
        jdbc.update("UPDATE theme_draft SET lease_until = now() - interval '1 minute' WHERE id = ?", second.id)
        val third = service.request(command(topic = "시장"))
        reset(ai) // 다시 설정할 때 앞 응답(안에서 generateNext)이 한 번 더 돌지 않게
        given(ai.generate(anyRequest())).willReturn(ThemeDraftFixtures.response(ThemeDraftFixtures.output(input)))
        assertTrue(service.generateNext(Instant.now()))
        assertEquals(1, drafts.findById(second.id)!!.attempts)
        assertEquals(0, drafts.findById(third.id)!!.attempts)
    }

    @Test
    fun `리스가 지나 다른 작업이 다시 잡았으면 늦게 끝난 작업은 저장하지 않고 그 시도는 세지 않음`() {
        val draft = service.request(command())
        val input = drafts.findById(draft.id)!!.input
        given(ai.generate(anyRequest())).willAnswer {
            // ai를 기다리는 동안 리스가 지나 다른 레플리카가 새 리스로 다시 점유
            jdbc.update("UPDATE theme_draft SET lease_until = lease_until + interval '20 minutes' WHERE id = ?", draft.id)
            ThemeDraftFixtures.response(ThemeDraftFixtures.output(input))
        }

        assertTrue(service.generateNext(Instant.now()))

        val saved = drafts.findById(draft.id)!!
        assertEquals(Triple(DraftStatus.GENERATING, 0, null), Triple(saved.status, saved.attempts, saved.output))
    }

    @Test
    fun `ai 응답 처리 중 예상 밖 예외면 AI_BAD_RESPONSE 시도로 세어 리스를 풀고, 상한이면 FAILED`() {
        val draft = service.request(command())
        val good = ThemeDraftFixtures.output(drafts.findById(draft.id)!!.input)
        // 역직렬화가 목록 안 null을 통과시킨 응답(learning 검사에서 NullPointerException)
        @Suppress("UNCHECKED_CAST")
        val broken = good.copy(missions = good.missions.map { if (it.day == ThemeDay.MON) null else it } as List<GeneratedThemeMission>)
        given(ai.generate(anyRequest())).willReturn(ThemeDraftFixtures.response(broken))

        assertTrue(service.generateNext(Instant.now()))
        val first = drafts.findById(draft.id)!!
        assertEquals(listOf(DraftStatus.GENERATING, 1, null, "AI_BAD_RESPONSE"), listOf(first.status, first.attempts, first.leaseUntil, first.failureCode))

        repeat(2) { assertTrue(service.generateNext(Instant.now())) }
        val failed = drafts.findById(draft.id)!!
        assertEquals(Triple(DraftStatus.FAILED, 3, "AI_BAD_RESPONSE"), Triple(failed.status, failed.attempts, failed.failureCode))
        assertFalse(service.generateNext(Instant.now())) // 더 맡지 않음(유료 호출 반복 없음)
        verify(ai, times(3)).generate(anyRequest())
    }

    @Test
    fun `AI 호출 실패 사유 한 줄은 AI_CALL 실패 코드 뒤에 남고 failureCode는 그대로(#1169)`() {
        val draft = service.request(command())
        given(ai.generate(anyRequest())).willThrow(AiCallException("AI_UNAVAILABLE", retryable = true, countsAsFailure = true,
            detail = "ai 503 AI_UNAVAILABLE 모델 veo-3.1-fast-generate-001 상태 429 LLM_RATE_LIMITED"))

        assertTrue(service.generateNext(Instant.now()))

        val saved = drafts.findById(draft.id)!!
        assertEquals("AI_UNAVAILABLE", saved.failureCode)
        assertEquals(listOf(ThemeFailure(ThemeDraft.AI_CALL,
            listOf("AI_UNAVAILABLE", "ai 503 AI_UNAVAILABLE 모델 veo-3.1-fast-generate-001 상태 429 LLM_RATE_LIMITED"))),
            saved.checkResults.single().failures)
        assertEquals(emptyList(), saved.previousFailures) // AI 호출 실패는 다음 생성 입력에 넣지 않음
    }

    @Test
    fun `ai failure·learning 검사 실패는 사유를 쌓아 다음 생성에 THEME·MISSION으로 넘기고, 마지막이 AI 호출 실패면 FAILED`() {
        val draft = service.request(command())
        val input = drafts.findById(draft.id)!!.input
        val good = ThemeDraftFixtures.output(input)
        val badMission = good.copy(missions = good.missions.map {
            if (it.day == ThemeDay.MON) it.copy(draft = it.draft.copy(elements = listOf(GeneratedElement("CREATE_NEW", "새 생각", "설명", false, null)))) else it
        })
        val aiFailure = ThemeFailure("THEME", listOf("CLUE_LOGIC 목요일 단서가 정답을 뺌"))
        given(ai.generate(anyRequest()))
            .willReturn(ThemeDraftFixtures.response(good.copy(theme = null), aiFailure))
            .willReturn(ThemeDraftFixtures.response(badMission))
            .willThrow(AiCallException("AI_UNAVAILABLE", retryable = true, countsAsFailure = true))

        repeat(3) { assertTrue(service.generateNext(Instant.now())) }

        val failed = drafts.findById(draft.id)!!
        assertEquals(Triple(DraftStatus.FAILED, 3, "AI_UNAVAILABLE"), Triple(failed.status, failed.attempts, failed.failureCode))
        assertEquals(
            listOf(listOf(aiFailure), listOf(ThemeFailure(ThemeDraft.LEARNING, listOf("MON ELEMENT_CODE rubric.elements.code"))),
                listOf(ThemeFailure(ThemeDraft.AI_CALL, listOf("AI_UNAVAILABLE")))),
            failed.checkResults.map { it.failures },
        )
        val requests = ArgumentCaptor.forClass(AiThemeDraftRequest::class.java)
        verify(ai, times(3)).generate(requests.capture() ?: placeholder)
        assertEquals(listOf(aiFailure), requests.allValues[1].previousFailures)
        assertEquals(listOf(aiFailure, ThemeFailure("MISSION", listOf("MON ELEMENT_CODE rubric.elements.code"))), requests.allValues[2].previousFailures)
    }

    @Test
    fun `채택은 미션 5개(LLM_THEME, 장면 키·움직임)와 테마 DRAFT를 한 번에 만들고 ADOPTED, 다시 채택·버리기는 409`() {
        val draft = readyDraft()
        val author = UUID.randomUUID()

        val theme = service.adopt(draft.id, author)

        assertEquals(listOf(ThemeGrade.G5, nextWeek, WeeklyThemeStatus.DRAFT, "사라진 강아지", ThemeDraftFixtures.ANSWER, "FRI 단서"),
            listOf(theme.grade, theme.weekStart, theme.status, theme.title, theme.answer, theme.answerClue))
        assertEquals(ThemeDraftFixtures.key("INTRO"), theme.introImageUri)
        assertEquals(ThemeDay.entries, theme.days.map { it.day })
        assertTrue(theme.days.all { it.videoUri == null }) // 요일 문제 전 영상 없음
        assertTrue(theme.days.all { it.hintSpots == null })
        // #647 후보 특징 표·요일 특징 이름을 저장하고 관리자 상세에 그대로
        assertEquals(ThemeDraftFixtures.FEATURES, theme.features)
        assertEquals(ThemeDraftFixtures.CLUE_FEATURES.values.toList(), theme.days.map { it.clueFeature })
        val rows = jdbc.queryForList(
            """SELECT m.source, m.status, v.grade_min, v.grade_max, v.thinking_type, v.scene_uri, v.static_scene_uri, v.scene_motion::text AS motion
               FROM mission m JOIN mission_version v ON v.id = m.current_version_id WHERE m.id::text = ANY(?)""",
            theme.days.map { it.missionId.toString() }.toTypedArray(),
        )
        assertEquals(5, rows.size)
        rows.forEach {
            assertEquals(listOf("LLM_THEME", "DRAFT", 5, 5), listOf(it["source"], it["status"], it["grade_min"], it["grade_max"]))
            assertEquals(it["scene_uri"], it["static_scene_uri"])
            assertTrue((it["scene_uri"] as String).startsWith("theme-drafts/run-1/"))
            assertTrue((it["motion"] as String).contains("\"spots\""), it["motion"].toString()) // 움직임 v1 그대로
        }
        val adopted = drafts.findById(draft.id)!!
        assertEquals(DraftStatus.ADOPTED to theme.themeId, adopted.status to adopted.themeId)
        assertCode(409, "CONFLICT") { service.adopt(draft.id, author) }
        assertCode(409, "CONFLICT") { service.discard(draft.id) }
        assertCode(404, "NOT_FOUND") { service.adopt(UUID.randomUUID(), author) }
    }

    @Test
    fun `버리기 뒤 다시 생성은 같은 입력의 새 ADMIN 초안, 원래 초안은 그대로, GENERATING은 409`() {
        val ready = readyDraft() // 생성 작업은 가장 먼저 요청한 초안부터 잡으므로 먼저 만듦
        val generating = service.request(command())
        assertCode(409, "CONFLICT") { service.regenerate(generating.id, admin) }
        assertCode(409, "CONFLICT") { service.discard(generating.id) }

        assertEquals(DraftStatus.DISCARDED, service.discard(ready.id).status)
        val other = UUID.randomUUID()
        val copy = service.regenerate(ready.id, other)

        val saved = drafts.findById(copy.id)!!
        assertEquals(listOf(DraftStatus.GENERATING, 0, ThemeDraftSource.ADMIN, other, ready.input, ready.weekStart),
            listOf(saved.status, saved.attempts, saved.source, saved.requestedBy, saved.input, saved.weekStart))
        assertEquals(DraftStatus.DISCARDED, drafts.findById(ready.id)!!.status)
        assertCode(404, "NOT_FOUND") { service.regenerate(UUID.randomUUID(), other) }
    }

    @Test
    fun `부분 다시 생성은 원래 초안 regen 대상만, 생성 작업은 원래 output을 base로 넘기고 새 regen까지 저장, 부분 결과에서 또 부분 다시 생성`() {
        val ready = readyDraft(ThemeDraftFixtures.regen())
        assertEquals(listOf("VIDEO:INTRO", "IMAGE:MON", "MISSION:WED"), service.view(ready).regenerableTargets)
        assertCode(409, "CONFLICT") { service.regenerate(ready.id, admin, listOf("VIDEO:INTRO", "IMAGE:TUE")) } // 재료 없는 대상

        val partial = service.regenerate(ready.id, admin, listOf("VIDEO:INTRO"))

        val waiting = drafts.findById(partial.id)!!
        assertEquals(ThemeDraftRegenerate(ready.id, listOf("VIDEO:INTRO")), waiting.input.regenerate)
        assertEquals(ready.input, waiting.input.copy(regenerate = null))
        assertEquals(listOf(DraftStatus.GENERATING, 0, ThemeDraftSource.ADMIN), listOf(waiting.status, waiting.attempts, waiting.source))
        assertEquals(emptyList(), service.view(waiting).regenerableTargets) // 생성 중

        val base = drafts.findById(ready.id)!!.output!!
        val changed = base.copy(
            videos = base.videos + ("INTRO" to ThemeDraftFixtures.key("INTRO", "mp4", run = "run-2")),
            regen = ThemeDraftFixtures.regen(listOf("VIDEO:INTRO", "IMAGE:FRI"), run = "run-2"),
        )
        given(ai.generate(anyRequest())).willReturn(ThemeDraftFixtures.response(changed))
        assertTrue(service.generateNext(Instant.now()))

        val requests = ArgumentCaptor.forClass(AiThemeDraftRequest::class.java)
        verify(ai, times(2)).generate(requests.capture() ?: placeholder)
        assertNull(requests.allValues[0].regenerate) // 처음 전체 생성
        assertEquals(AiThemeRegenerate(listOf("VIDEO:INTRO"), base), requests.allValues[1].regenerate) // 원래 output 그대로(regen 포함)
        assertEquals(ThemeDraftFixtures.regen(), requests.allValues[1].regenerate!!.base.regen)
        assertEquals(emptyList(), requests.allValues[1].previousFailures)

        val done = drafts.findById(partial.id)!!
        assertEquals(Triple(DraftStatus.READY, 1, changed), Triple(done.status, done.attempts, done.output))
        val view = service.view(done)
        assertEquals(listOf("VIDEO:INTRO", "IMAGE:FRI"), view.regenerableTargets)
        assertEquals(ThemeDraftFixtures.key("INTRO", "mp4", run = "run-2"), done.output!!.videos["INTRO"])
        assertEquals(base, drafts.findById(ready.id)!!.output) // 원래 초안은 그대로
        assertEquals(DraftStatus.READY, drafts.findById(ready.id)!!.status)

        val again = service.regenerate(partial.id, admin, listOf("IMAGE:FRI"))
        assertEquals(ThemeDraftRegenerate(partial.id, listOf("IMAGE:FRI")), again.input.regenerate)
        assertNull(service.regenerate(partial.id, admin).input.regenerate) // 전체는 처음부터
    }

    @Test
    fun `부분 다시 생성의 원래 초안이 없거나 재료가 없으면 ai를 부르지 않고 LEARNING BASE_MISSING, 상한이면 CHECK_FAILED`() {
        val noRegen = readyDraft() // 이 기능 전처럼 regen 없는 결과
        val input = drafts.findById(noRegen.id)!!.input
        val partials = listOf(noRegen.id, UUID.randomUUID()).map { base ->
            ThemeDraft.requested(UUID.randomUUID(), ThemeGrade.G5, nextWeek, ThemeDraftSource.ADMIN, admin,
                input.copy(regenerate = ThemeDraftRegenerate(base, listOf("VIDEO:INTRO"))), Instant.now()).also(drafts::insert)
        }

        repeat(2 * properties.themeDraft.maxAttempts) { assertTrue(service.generateNext(Instant.now())) }

        verify(ai, times(1)).generate(anyRequest()) // 처음 전체 생성 1회뿐
        partials.forEach { partial ->
            val failed = drafts.findById(partial.id)!!
            assertEquals(Triple(DraftStatus.CHECK_FAILED, properties.themeDraft.maxAttempts, null), Triple(failed.status, failed.attempts, failed.output))
            failed.checkResults.forEach {
                val failure = it.failures.single()
                assertEquals(ThemeDraft.LEARNING, failure.stage)
                assertTrue(failure.reasons.single().startsWith("${ThemeDraftRules.BASE_MISSING} 원래 초안 ${partial.input.regenerate!!.baseDraftId}"), failure.toString())
            }
        }
    }

    @Test
    fun `예전 행(input regenerate·output regen 칸 없음)도 읽히고 다시 만들 대상은 없어 부분은 409, 전체는 그대로`() {
        val ready = readyDraft()
        jdbc.update("UPDATE theme_draft SET input = input - 'regenerate', output = output - 'regen' WHERE id = ?", ready.id)
        assertEquals(false, jdbc.queryForObject(
            "SELECT jsonb_exists(input, 'regenerate') OR jsonb_exists(output, 'regen') FROM theme_draft WHERE id = ?", Boolean::class.java, ready.id))

        val old = drafts.findById(ready.id)!!

        assertNull(old.input.regenerate)
        assertNull(old.output!!.regen)
        assertEquals(emptyList(), service.view(old).regenerableTargets)
        assertCode(409, "CONFLICT") { service.regenerate(ready.id, admin, listOf("VIDEO:INTRO")) }
        assertNull(drafts.findById(service.regenerate(ready.id, admin).id)!!.input.regenerate)
    }

    @Test
    fun `목록은 상태·출처로 거르고 최근 요청 순, 응답 장면은 7개이고 그림·시작·종료 영상은 presigned URL`() {
        val ready = readyDraft()
        service.createWeekly(nextWeek.plusWeeks(1))

        val readyOnly = service.list(DraftStatus.READY, ThemeDraftSource.ADMIN, 0, 20)
        assertEquals(listOf(ready.id), readyOnly.items.map { it.draftId })
        assertEquals(4, service.list(DraftStatus.GENERATING, ThemeDraftSource.AUTO, 0, 20).totalElements)
        val all = service.list(null, null, 0, 20).items
        assertEquals(all.sortedByDescending { it.createdAt }.map { it.draftId }, all.map { it.draftId })

        val view = ThemeDraftService(drafts, ai, missions, themes, properties, clock, TestAssets.urls, semesters, planner, media, seeds).view(drafts.findById(ready.id)!!)
        assertEquals(ThemeDraftRules.SCENES, view.scenes.map { it.scene })
        view.scenes.forEach {
            assertTrue(it.imageUrl!!.startsWith(TestAssets.BASE + ThemeDraftFixtures.key(it.scene) + "?"), it.imageUrl)
            if (it.scene in ThemeDraftFixtures.VIDEO_SCENES) {
                assertTrue(it.videoUrl!!.startsWith(TestAssets.BASE + ThemeDraftFixtures.key(it.scene, "mp4") + "?"), it.videoUrl)
            } else {
                assertNull(it.videoUrl, it.scene)
            }
            assertEquals(ThemeDraftFixtures.motion(it.scene), it.motion)
        }
        assertEquals(listOf(3, 1, "REVIEW"), listOf(view.maxAttempts, view.attempts, view.draft!!.warnings.single().stage))
        assertEquals(emptyList(), service.view(service.request(command(weekStart = nextWeek.plusWeeks(2)))).scenes) // 생성 전
    }

    @Test
    fun `편성·교환은 학년 안에서만 원자적으로 적용하고 채택 시 생성 주와 실제 주를 구분`() {
        val a = readyDraft()
        val b = readyDraft()
        val one = nextWeek.plusWeeks(1)
        val two = nextWeek.plusWeeks(2)
        planner.change(PlanChange(a.grade,a.id,null,one,null))
        planner.change(PlanChange(b.grade,b.id,null,two,null))
        assertCode(409,"PLAN_CONFLICT") { planner.change(PlanChange(a.grade,a.id,one,two,null)) }
        assertCode(409,"PLAN_CONFLICT") { planner.change(PlanChange(ThemeGrade.G4,a.id,one,two,b.id)) }
        assertEquals(one,planner.state(a.id).plannedWeek)
        assertEquals(two,planner.state(b.id).plannedWeek)
        planner.change(PlanChange(a.grade,a.id,one,two,b.id))
        val board = planner.board(a.grade,one)
        assertEquals(listOf(b.id,a.id),board.weeks.take(2).map { it.planned?.draftId })
        assertCode(409,"PLAN_CONFLICT") { service.adopt(a.id,admin,one,true) }
        val theme = service.adopt(a.id,admin,two,true)
        assertEquals(two,theme.weekStart)
        assertEquals(nextWeek,service.get(a.id).weekStart)
        assertNull(planner.state(a.id).plannedWeek)
        assertEquals(one,planner.state(b.id).plannedWeek)
        assertCode(409,"PLAN_CONFLICT") { service.discard(b.id,null,true) }
        service.discard(b.id,one,true)
        assertNull(planner.state(b.id).plannedWeek)
    }

    @Test
    fun `다른 주로 편성해 채택하면 학년과 적용 주는 고정되고 내용은 수정 가능`() {
        val draft = readyDraft()
        val plannedWeek = draft.weekStart.plusWeeks(2)
        planner.change(PlanChange(draft.grade, draft.id, null, plannedWeek, null))
        val adopted = service.adopt(draft.id, admin, plannedWeek, true)
        val revision = ThemeContent(
            adopted.grade, plannedWeek, "고친 테마 제목", adopted.intro,
            adopted.days.map { ThemeDayMission(it.day, it.missionId) },
        )

        assertEquals(draft.weekStart, themes.get(adopted.themeId).generationWeek)
        assertCode(409, "THEME_SCHEDULE_LOCKED") { themes.update(adopted.themeId, admin, revision.copy(weekStart = draft.weekStart)) }
        assertCode(409, "THEME_SCHEDULE_LOCKED") { themes.update(adopted.themeId, admin, revision.copy(grade = ThemeGrade.G6)) }
        val edited = themes.update(adopted.themeId, admin, revision)
        assertEquals(adopted.version + 1, edited.version)
        assertEquals(revision.title, edited.title)
        assertEquals(draft.grade to plannedWeek, edited.grade to edited.weekStart)
    }

    @Test
    fun `최초 게시 때 미채택 후보를 반환하고 생성 주가 닫힌 후보는 다른 주에 편성해 채택`() {
        val candidate = readyDraft()
        val fallback = readyDraft()
        planner.change(PlanChange(candidate.grade,candidate.id,null,nextWeek,null))
        val seeds = com.sagomungchi.learning.TestRows(jdbc).themeMissions(5,6)
        val days = ThemeDay.entries.zip(seeds).map { (day,mission) -> com.sagomungchi.learning.theme.domain.ThemeDayMission(day,mission.id) }
        val content = com.sagomungchi.learning.theme.domain.ThemeContent(candidate.grade,nextWeek,"게시할 테마","소개",days)
        val selected = themes.create(admin,content)
        themes.requestReview(selected.themeId)
        assertCode(409,"PLAN_CONFLICT") { themes.publish(selected.themeId,selected.version+1) }
        assertEquals(nextWeek,planner.state(candidate.id).plannedWeek)
        themes.publish(selected.themeId,selected.version)
        assertTrue(planner.board(candidate.grade,nextWeek).weeks.first().locked)
        assertNull(planner.state(candidate.id).plannedWeek)
        assertFalse(planner.state(fallback.id).weekLocked)
        assertTrue(planner.state(fallback.id).adoptionWeekLocked)
        assertCode(409,"WEEK_LOCKED") { service.request(command()) }
        assertCode(409,"WEEK_LOCKED") { service.adopt(fallback.id,admin,null,true) }
        assertCode(409,"WEEK_LOCKED") { planner.change(PlanChange(candidate.grade,candidate.id,null,nextWeek,null)) }
        val open = nextWeek.plusWeeks(1)
        planner.change(PlanChange(fallback.grade,fallback.id,null,open,null))
        assertEquals(open,service.adopt(fallback.id,admin,open,true).weekStart)
    }

    private fun readyDraft(regen: Map<String, Any?>? = null): ThemeDraft {
        val draft = service.request(command())
        val input = drafts.findById(draft.id)!!.input
        given(ai.generate(anyRequest())).willReturn(ThemeDraftFixtures.response(ThemeDraftFixtures.output(input).copy(regen = regen)))
        assertTrue(service.generateNext(Instant.now()))
        return drafts.findById(draft.id)!!.also { assertEquals(DraftStatus.READY, it.status) }
    }

    private fun seedDraft(grade: ThemeGrade, weekStart: LocalDate, korean: List<String>, math: List<String>) {
        val missions = korean.mapIndexed { index, code -> ThemeMissionInput(ThinkingType.entries[index % 3], InputType.NARRATIVE, listOf(code)) } +
            math.map { ThemeMissionInput(ThinkingType.SOLVE, InputType.SOLUTION_STEPS, listOf(it)) }
        drafts.insert(ThemeDraft.requested(UUID.randomUUID(), grade, weekStart, ThemeDraftSource.ADMIN, admin, ThemeDraftInput(null, missions), Instant.now()))
    }

    private fun seedTopic(grade: ThemeGrade, weekStart: LocalDate, topic: String) {
        val input = ThemeDraftFixtures.input(grade, topic)
        drafts.insert(ThemeDraft.requested(UUID.randomUUID(), grade, weekStart, ThemeDraftSource.ADMIN, admin, input, Instant.now()))
    }

    private fun anyRequest(): AiThemeDraftRequest = any(AiThemeDraftRequest::class.java) ?: placeholder

    private fun captureRequest(): AiThemeDraftRequest {
        val captor = ArgumentCaptor.forClass(AiThemeDraftRequest::class.java)
        verify(ai).generate(captor.capture() ?: placeholder)
        return captor.value
    }

    private fun assertCode(status: Int, code: String, block: () -> Unit) {
        val error = assertThrows<RuntimeException> { block() }
        assertEquals(status to code, httpStatusOf(error)?.value() to errorCodeOf(error))
    }
}
