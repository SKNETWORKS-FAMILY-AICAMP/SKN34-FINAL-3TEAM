package com.sagomungchi.core.account

import com.sagomungchi.core._common.exception.BusinessException
import com.sagomungchi.core._common.persistence.PostgresRepositoryTest
import com.sagomungchi.core.account.repository.LoginRateLimiter
import com.sagomungchi.core.account.service.AuthService
import org.junit.jupiter.api.Test
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito
import org.mockito.Mockito.`when`
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.http.HttpStatus
import org.springframework.test.context.TestPropertySource
import org.springframework.test.context.bean.override.mockito.MockitoBean
import java.time.Duration
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

/**
 * #1106: AuthService가 로그인 IP 한도·시간창을 정해 LoginRateLimiter에 넘기고, 예약 거절(false)은 429, 예약할 수 없음(null)은 503으로 정한다.
 * 관리자·학부모 모두 비밀번호 검사 전에 거절한다
 */
@TestPropertySource(properties = ["app.auth.login-limit-per-ip=7", "app.auth.login-limit-window=3m"])
class LoginLimitDecisionTest : PostgresRepositoryTest() {
    @MockitoBean lateinit var limiter: LoginRateLimiter
    @Autowired lateinit var auth: AuthService

    /** Registers an `eq` matcher but returns the real value, so Kotlin non-null parameters never see `null`. */
    private fun <T> same(value: T): T { Mockito.eq(value); return value }

    private fun refused(reserved: Boolean?): List<Pair<HttpStatus, String>> = listOf("admin", "parent").map { realm ->
        val ip = "10.11.6.${(1..250).random()}"
        `when`(limiter.reserve(same(ip), anyString(), same(7), same(Duration.ofMinutes(3)))).thenReturn(reserved)
        val error = assertFailsWith<BusinessException> {
            if (realm == "admin") auth.adminLogin("nobody1106", "login-pass-1106", ip, null)
            else auth.parentLogin("nobody1106", "login-pass-1106", ip, null)
        }
        Mockito.verify(limiter).reserve(same(ip), anyString(), same(7), same(Duration.ofMinutes(3)))
        Mockito.verify(limiter, Mockito.never()).release(same(ip), anyString())
        error.status to error.code
    }

    @Test fun `refused reservation under the configured limit is 429 LOGIN_RATE_LIMITED`() {
        refused(false).forEach { assertEquals(HttpStatus.TOO_MANY_REQUESTS to "LOGIN_RATE_LIMITED", it) }
    }

    @Test fun `unanswered reservation is 503 LOGIN_UNAVAILABLE, not 429`() {
        refused(null).forEach { assertEquals(HttpStatus.SERVICE_UNAVAILABLE to "LOGIN_UNAVAILABLE", it) }
    }
}
