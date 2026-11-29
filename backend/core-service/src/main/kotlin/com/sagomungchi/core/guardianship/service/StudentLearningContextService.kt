package com.sagomungchi.core.guardianship.service

import com.sagomungchi.core._common.exception.BusinessException
import com.sagomungchi.core.guardianship.repository.StudentLearningContextRepository
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import java.util.UUID

/** Learning context for a linked student; existing link rules are reused. */
@Service
class StudentLearningContextService(private val repository: StudentLearningContextRepository) {
    fun requireLinked(userId: UUID, studentId: UUID) = repository.findLinked(userId, studentId)
        ?: throw BusinessException(HttpStatus.FORBIDDEN, "CHILD_NOT_LINKED", "연결되지 않은 자녀입니다.")
}
