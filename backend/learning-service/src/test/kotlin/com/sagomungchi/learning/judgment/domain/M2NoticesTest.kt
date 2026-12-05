package com.sagomungchi.learning.judgment.domain

import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class M2NoticesTest {
    @Test
    fun `허용 안내만 노출하고 중복과 임의 코드를 버린다`() {
        assertEquals(listOf("문제 문장 말고 내 생각을 써 볼까요?"), M2Notices.read(listOf("EMPTY_AFTER_CLEANING", "rawScores", "EMPTY_AFTER_CLEANING")))
        assertTrue(M2Notices.read(emptyList()).isEmpty())
        assertTrue(M2Notices.read(listOf("rawScores")).isEmpty())
    }

    @Test
    fun `#1223 안내는 한 줄만, 짧은 글이 베낌·반복보다 먼저`() {
        assertEquals(listOf("까닭을 한 가지 더 써 보면 내 생각이 더 잘 보여요."), M2Notices.read(listOf("REPEATED_REMOVED", "ESSAY_ORIGINALLY_SHORT")))
        assertEquals(listOf("문제에 있던 문장은 빼고 읽었어요."), M2Notices.read(listOf("REPEATED_REMOVED", "COPIED_REMOVED")))
        assertEquals(listOf("같은 문장은 한 번만 읽었어요."), M2Notices.read(listOf("REPEATED_REMOVED")))
    }

    @Test
    fun `#1223 베낌과 짧음이 같이 오면 내 말로 더 써 보자는 한 줄`() {
        assertEquals(listOf("문제 문장은 빼고 내 말로 더 써 볼까요?"), M2Notices.read(listOf("COPIED_REMOVED", "SHORT_ANSWER")))
        assertEquals(listOf("문제 문장은 빼고 내 말로 더 써 볼까요?"), M2Notices.read(listOf("COPIED_REMOVED", "ESSAY_ORIGINALLY_SHORT")))
        assertEquals(listOf("문제 문장은 빼고 내 말로 더 써 볼까요?"), M2Notices.read(listOf("ESSAY_TOO_SHORT")))
    }
}
