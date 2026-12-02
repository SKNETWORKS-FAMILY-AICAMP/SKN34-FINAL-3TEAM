package com.sagomungchi.learning.mission.domain

import java.util.UUID

/** 학생별 미션 수행 상태 (api-spec 1.5). 시도가 없으면 NOT_STARTED */
data class MissionProgress(
    val status: ProgressStatus,
    val attemptId: UUID?,
    /** 한 번이라도 학습 완료함. status는 가장 최근 시도라 다시 풀기 중이면 IN_PROGRESS여도 true(커뮤니티 열람 조건, #1178) */
    val hasCompleted: Boolean = status == ProgressStatus.COMPLETED,
) {
    companion object {
        val NOT_STARTED = MissionProgress(ProgressStatus.NOT_STARTED, null)
    }
}

enum class ProgressStatus { NOT_STARTED, IN_PROGRESS, COMPLETED }
