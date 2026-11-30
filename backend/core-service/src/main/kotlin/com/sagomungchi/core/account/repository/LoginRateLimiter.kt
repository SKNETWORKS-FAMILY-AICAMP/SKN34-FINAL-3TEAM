package com.sagomungchi.core.account.repository

import org.slf4j.LoggerFactory
import org.springframework.dao.DataAccessException
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.data.redis.core.script.DefaultRedisScript
import org.springframework.stereotype.Repository
import java.time.Duration

/**
 * Admin and parent logins share a fixed-window budget of failed or in-flight attempts per IP.
 * `AuthService` chooses the limit and window and makes the 429/503 decision (#1106). The comparison stays inside
 * the Redis script because it must be atomic with the reservation, or concurrent requests could share one free slot.
 */
@Repository
class LoginRateLimiter(private val redis: StringRedisTemplate) {
    /** Reserves [attempt] when fewer than [limit] are held in the [window]; `null` when Redis cannot answer (outage or empty reply). */
    fun reserve(clientIp: String, attempt: String, limit: Int, window: Duration): Boolean? = try {
        redis.execute(RESERVE, listOf(key(clientIp)), limit.toString(), window.toMillis().toString(), attempt)?.let { it == 1L }
    } catch (_: DataAccessException) {
        null
    }

    fun release(clientIp: String, attempt: String) {
        try {
            redis.opsForSet().remove(key(clientIp), attempt)
        } catch (ex: DataAccessException) {
            // The session has committed. The fixed TTL also releases this reservation.
            log.warn("Could not release a successful password login reservation", ex)
        }
    }

    private fun key(clientIp: String) = "auth:password-login:ip:$clientIp"

    private companion object {
        val log = LoggerFactory.getLogger(LoginRateLimiter::class.java)
        val RESERVE = DefaultRedisScript("""
            local used = redis.call('SCARD', KEYS[1])
            if used >= tonumber(ARGV[1]) then return 0 end
            redis.call('SADD', KEYS[1], ARGV[3])
            if used == 0 then redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
            return 1
        """.trimIndent(), Long::class.java)
    }
}
