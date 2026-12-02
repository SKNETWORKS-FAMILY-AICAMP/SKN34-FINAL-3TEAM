package com.sagomungchi.learning.theme.scheduler

import com.sagomungchi.learning._common.config.AppProperties
import com.sagomungchi.learning.theme.domain.ThemeGrade
import com.sagomungchi.learning.theme.domain.ThemeWeek
import com.sagomungchi.learning.theme.service.ThemeDraftService
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import java.time.Clock
import java.time.Instant
import java.time.LocalDate

/**
 * 테마 초안 주기 생성·주간 자동 (class-diagram 4.4, state-diagram 3.5.1, #438). 스케줄 수신만 하고 처리는 ThemeDraftService.
 * 작업마다 스케줄러 스레드 하나(spring.task.scheduling.pool.size 5)라 생성이 ai를 27분 기다려도 다른 작업이 밀리지 않음
 */
@Component
class ThemeDraftScheduler(
    private val service: ThemeDraftService,
    private val properties: AppProperties,
    private val clock: Clock,
) {
    /**
     * 한 주기에 초안 하나를 생성 1회. 점유가 조건부 UPDATE라 레플리카가 같은 주기에 돌아도 같은 초안을 잡지 않고,
     * 리스가 유효한 생성 중 초안이 있으면 잡지 않아 레플리카 전체에서 생성은 1건(#1169)
     */
    @Scheduled(
        fixedDelayString = "\${app.theme-draft.interval:PT10S}",
        initialDelayString = "\${app.theme-draft.interval:PT10S}",
    )
    fun generate() {
        if (properties.themeDraft.enabled) service.generateNext(Instant.now())
    }

    /**
     * 주간 자동(#1169 학년별 일정, 기준안 G3 월 02:00·G4 월 04:00·G5 수 02:00·G6 수 04:00 KST): 실행일 다음 주 그 학년 1개.
     * 학년마다 2시간 이상 떨어뜨려 자동 초안끼리 생성이 겹치지 않게(초안 1건은 3회 시도해도 보통 40~50분).
     * 레플리카가 같이 돌아도 부분 UK로 학년·주당 하나
     */
    @Scheduled(cron = "\${app.theme-draft.weekly-cron.g3:$G3_CRON}", zone = ZONE)
    fun createWeeklyG3() = createWeekly(ThemeGrade.G3)

    @Scheduled(cron = "\${app.theme-draft.weekly-cron.g4:$G4_CRON}", zone = ZONE)
    fun createWeeklyG4() = createWeekly(ThemeGrade.G4)

    @Scheduled(cron = "\${app.theme-draft.weekly-cron.g5:$G5_CRON}", zone = ZONE)
    fun createWeeklyG5() = createWeekly(ThemeGrade.G5)

    @Scheduled(cron = "\${app.theme-draft.weekly-cron.g6:$G6_CRON}", zone = ZONE)
    fun createWeeklyG6() = createWeekly(ThemeGrade.G6)

    internal fun createWeekly(grade: ThemeGrade) {
        if (properties.themeDraft.enabled) service.createWeekly(ThemeWeek.startOf(LocalDate.now(clock)).plusWeeks(1), listOf(grade))
    }

    companion object {
        const val ZONE = "Asia/Seoul"
        const val G3_CRON = "0 0 2 * * MON"
        const val G4_CRON = "0 0 4 * * MON"
        const val G5_CRON = "0 0 2 * * WED"
        const val G6_CRON = "0 0 4 * * WED"
    }
}
