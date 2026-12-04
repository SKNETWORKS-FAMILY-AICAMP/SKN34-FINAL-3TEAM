package com.sagomungchi.learning.theme.scheduler

import com.sagomungchi.learning._common.config.AppProperties
import com.sagomungchi.learning.theme.domain.ThemeGrade
import com.sagomungchi.learning.theme.service.ThemeDraftService
import org.junit.jupiter.api.Test
import org.mockito.Mockito.mock
import org.mockito.Mockito.verify
import org.mockito.Mockito.verifyNoInteractions
import org.springframework.beans.factory.config.YamlPropertiesFactoryBean
import org.springframework.core.io.ClassPathResource
import org.springframework.scheduling.support.CronExpression
import java.time.Clock
import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** 학년별 주간 자동 일정 (#1169): 학년마다 다른 크론, 대상은 실행일 다음 주 그 학년 하나, 자동 생성끼리 2시간 이상 떨어짐 */
class ThemeDraftSchedulerTest {
    private val zone = ZoneId.of(ThemeDraftScheduler.ZONE)
    private val properties = AppProperties(AppProperties.Internal("token", Duration.ofSeconds(1), Duration.ofSeconds(1)), emptyMap())

    private fun scheduler(service: ThemeDraftService, at: LocalDateTime, props: AppProperties = properties) =
        ThemeDraftScheduler(service, props, Clock.fixed(at.atZone(zone).toInstant(), zone))

    /** 앱이 실제로 쓰는 application.yml 값 */
    private val crons: Map<ThemeGrade, String> = YamlPropertiesFactoryBean().apply { setResources(ClassPathResource("application.yml")) }
        .getObject()!!.let { yml -> ThemeGrade.entries.associateWith { yml.getProperty("app.theme-draft.weekly-cron.${it.name.lowercase()}")!! } }

    @Test
    fun `설정값은 G3 월 02시·G4 월 04시·G5 수 02시·G6 수 04시(KST)이고 코드 기본값과 같음`() {
        assertEquals(
            mapOf(
                ThemeGrade.G3 to ThemeDraftScheduler.G3_CRON, ThemeGrade.G4 to ThemeDraftScheduler.G4_CRON,
                ThemeGrade.G5 to ThemeDraftScheduler.G5_CRON, ThemeGrade.G6 to ThemeDraftScheduler.G6_CRON,
            ),
            crons,
        )
        val sunday = ZonedDateTime.of(2026, 12, 6, 12, 0, 0, 0, zone) // 일요일 낮
        val next = crons.mapValues { CronExpression.parse(it.value).next(sunday)!! }
        assertEquals(
            mapOf(
                ThemeGrade.G3 to "2026-12-07T02:00", ThemeGrade.G4 to "2026-12-07T04:00",
                ThemeGrade.G5 to "2026-12-09T02:00", ThemeGrade.G6 to "2026-12-09T04:00",
            ),
            next.mapValues { it.value.toLocalDateTime().toString() },
        )
        val times = next.values.sorted()
        assertTrue(times.zipWithNext().all { (a, b) -> Duration.between(a, b) >= Duration.ofHours(2) }, times.toString())
    }

    @Test
    fun `학년 일정마다 실행일 다음 주 그 학년만 만듦`() {
        val monday = LocalDateTime.of(2026, 12, 7, 2, 0)
        val wednesday = LocalDateTime.of(2026, 12, 9, 4, 0)
        val next = LocalDate.of(2026, 12, 14)

        val g3 = mock(ThemeDraftService::class.java).also { scheduler(it, monday).createWeeklyG3() }
        verify(g3).createWeekly(next, listOf(ThemeGrade.G3))
        val g4 = mock(ThemeDraftService::class.java).also { scheduler(it, monday.plusHours(2)).createWeeklyG4() }
        verify(g4).createWeekly(next, listOf(ThemeGrade.G4))
        val g5 = mock(ThemeDraftService::class.java).also { scheduler(it, wednesday.minusHours(2)).createWeeklyG5() }
        verify(g5).createWeekly(next, listOf(ThemeGrade.G5))
        val g6 = mock(ThemeDraftService::class.java).also { scheduler(it, wednesday).createWeeklyG6() }
        verify(g6).createWeekly(next, listOf(ThemeGrade.G6))
    }

    @Test
    fun `꺼져 있으면 만들지 않음`() {
        val off = properties.copy(themeDraft = AppProperties.ThemeDraft(enabled = false))
        val service = mock(ThemeDraftService::class.java)
        scheduler(service, LocalDateTime.of(2026, 12, 7, 2, 0), off).createWeeklyG3()
        verifyNoInteractions(service)
    }
}
