package com.sagomungchi.core.conversation

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.sagomungchi.core.IntegrationTestSupport
import com.sagomungchi.core._common.messaging.OutboxRelay
import com.sagomungchi.core.account.service.TokenService
import com.sagomungchi.core.admin.session
import com.sagomungchi.core.conversation.repository.ConversationRepository
import com.sagomungchi.core.conversation.service.AnalysisEntitlement
import com.sagomungchi.core.conversation.service.AnalysisEntitlementProvider
import com.sagomungchi.core.conversation.service.AnswerRatingMetrics
import com.sagomungchi.core.learning.LearningHttpStub
import com.sagomungchi.core.report.child
import com.sagomungchi.core.report.parent
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.Mockito.clearInvocations
import org.mockito.Mockito.times
import org.mockito.Mockito.verify
import org.mockito.Mockito.verifyNoInteractions
import org.mockito.Mockito.`when`
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.context.bean.override.mockito.MockitoBean
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Instant
import java.util.UUID
import kotlin.test.*

/** #1161: 표본 비율 1로 LLM 답변에 평가 질문을 붙이고, 평가 저장 API의 상태 코드와 카운터 호출을 확인한다. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = [
    "spring.rabbitmq.listener.simple.auto-startup=false", "spring.datasource.hikari.maximum-pool-size=5",
    "spring.datasource.hikari.minimum-idle=0", "app.analysis.rating-sample-rate=1"])
class ConversationRatingIntegrationTest : IntegrationTestSupport() {
    @LocalServerPort var port: Int = 0
    @Autowired lateinit var jdbc: JdbcTemplate
    @Autowired lateinit var json: ObjectMapper
    @Autowired lateinit var tokens: TokenService
    @Autowired lateinit var repository: ConversationRepository
    @Autowired lateinit var aiClient: com.sagomungchi.core.conversation.client.AiClient
    @MockitoBean lateinit var entitlement: AnalysisEntitlementProvider
    @MockitoBean lateinit var outbox: OutboxRelay
    @MockitoBean lateinit var metrics: AnswerRatingMetrics
    private lateinit var user: UUID
    private lateinit var student: UUID
    private lateinit var bearer: String
    private lateinit var answer: UUID
    private lateinit var attempt: UUID
    @Volatile private var source = "LLM"

    companion object {
        private val ai = AnalysisHttpStub()
        private val learning = LearningHttpStub()
        @JvmStatic @DynamicPropertySource fun urls(registry: DynamicPropertyRegistry) {
            registry.add("app.services.ai") { ai.url }; registry.add("app.services.learning") { learning.url }
        }
        @JvmStatic @AfterAll fun stop() { ai.close(); learning.close() }
    }
    @BeforeEach fun setup() {
        user = parent(jdbc); student = child(jdbc, user)
        bearer = tokens.access(session(jdbc, user, "PARENT"))
        answer = UUID.randomUUID(); attempt = UUID.randomUUID(); source = "LLM"
        `when`(entitlement.entitlement(user, student)).thenReturn(AnalysisEntitlement(UUID.randomUUID(), 30, Instant.now().plusSeconds(3600), true))
        ai.requests.clear(); learning.reset(); aiClient.circuit.reset(); clearInvocations(metrics)
        ai.respond = { exchange, request ->
            exchange.event("status", """{"state":"RUNNING","message":"합성 조회"}""")
            exchange.event("result", result(json.readTree(request.body).path("scope")))
            exchange.event("done", "{}")
        }
        learning.respond = { request ->
            if (request.target.startsWith("/internal/records/evidence")) LearningHttpStub.Reply(body = json.writeValueAsString(mapOf("items" to listOf(mapOf(
                "answerId" to answer, "attemptId" to attempt, "answerVersion" to 1, "quote" to "합성 근거",
                "missionTitle" to "합성 미션", "submittedAt" to Instant.now().toString(), "available" to true)))))
            else LearningHttpStub.Reply(body = """{"studentId":"$student","hasRecords":true}""")
        }
    }
    private fun result(scope: JsonNode): String = json.writeValueAsString(mapOf(
        "answer" to "확정 합성 답변", "scope" to scope, "metrics" to emptyList<Any>(),
        "evidence" to listOf(mapOf("attemptId" to attempt, "answerId" to answer, "answerVersion" to 1, "quote" to "합성 근거", "available" to true)),
        "verification" to mapOf("numbersMatched" to true, "quotesMatched" to true, "contentAllowed" to true), "recordCount" to 5,
        "versions" to mapOf("model" to "합성-모델", "prompt" to "analysis@7"), "source" to source,
        "fallback" to if (source == "TEMPLATE") mapOf("reason" to "AI_UNAVAILABLE", "draftVerification" to null) else null))
    private fun call(path: String, body: Any? = null, method: String = if (body == null) "GET" else "POST", token: String = bearer): HttpResponse<String> =
        HttpClient.newHttpClient().use { client ->
            client.send(HttpRequest.newBuilder(URI("http://127.0.0.1:$port/api/v1$path"))
                .header("Authorization", "Bearer $token").header("Content-Type", "application/json")
                .method(method, body?.let { HttpRequest.BodyPublishers.ofString(json.writeValueAsString(it)) } ?: HttpRequest.BodyPublishers.noBody()).build(),
                HttpResponse.BodyHandlers.ofString())
        }
    private fun create(): UUID = UUID.fromString(json.readTree(call("/conversations", mapOf("childId" to student)).body()).path("conversationId").asText())
    private fun ask(id: UUID): HttpResponse<String> = call("/conversations/$id/messages", mapOf("question" to "합성 질문"))
    private fun resultEvent(body: String): JsonNode = json.readTree(body.replace("\r\n", "\n").split("\n\n")
        .first { frame -> frame.lines().any { it.trim() == "event:result" } }
        .lines().filter { it.startsWith("data:") }.joinToString("\n") { it.substringAfter(":").trimStart() })
    private fun rate(id: UUID, message: UUID, rating: Any?, token: String = bearer) =
        call("/conversations/$id/messages/$message/rating", mapOf("rating" to rating), "PUT", token)
    private fun detail(id: UUID) = json.readTree(call("/conversations/$id").body()).path("messages")[0]

    @Test fun `sampled LLM answer asks for a rating and saves changes with prompt version counts`() {
        val id = create()
        val response = ask(id)
        assertEquals(200, response.statusCode(), response.body())
        val result = resultEvent(response.body())
        assertTrue(result.path("feedbackRequested").booleanValue(), response.body())
        assertTrue(result.has("rating") && result.path("rating").isNull)
        assertFalse(result.has("versions"), "ai versions stay internal")
        val saved = repository.messages(id).single()
        assertTrue(saved.feedbackRequested); assertNull(saved.rating)
        assertEquals("analysis@7", saved.promptVersion); assertEquals("합성-모델", saved.modelVersion)
        assertTrue(detail(id).path("feedbackRequested").booleanValue()); assertTrue(detail(id).path("rating").isNull)

        assertEquals(204, rate(id, saved.id, "GOOD").statusCode())
        assertEquals("GOOD", detail(id).path("rating").asText())
        assertEquals(204, rate(id, saved.id, "GOOD").statusCode())   // 같은 값은 바꾸지 않고 세지 않는다
        assertEquals(204, rate(id, saved.id, "BAD").statusCode())
        assertEquals("BAD", detail(id).path("rating").asText())
        assertNotNull(jdbc.queryForObject("SELECT rated_at FROM conversation_message WHERE id=?", java.time.OffsetDateTime::class.java, saved.id))
        verify(metrics, times(1)).record("GOOD", "analysis@7")
        verify(metrics, times(1)).record("BAD", "analysis@7")
    }

    @Test fun `template answers are never sampled and cannot be rated`() {
        source = "TEMPLATE"
        val id = create()
        val response = ask(id)
        assertFalse(resultEvent(response.body()).path("feedbackRequested").booleanValue(), response.body())
        val saved = repository.messages(id).single()
        assertFalse(saved.feedbackRequested)
        assertFalse(detail(id).path("feedbackRequested").booleanValue())
        val rejected = rate(id, saved.id, "GOOD")
        assertEquals(422, rejected.statusCode(), rejected.body())
        assertEquals("VALIDATION_FAILED", json.readTree(rejected.body()).path("code").asText())
        assertNull(repository.messages(id).single().rating)
        verifyNoInteractions(metrics)
    }

    @Test fun `rating rejects other parents unknown messages and invalid values`() {
        val id = create(); ask(id)
        val message = repository.messages(id).single().id
        val other = parent(jdbc); child(jdbc, other)
        val otherToken = tokens.access(session(jdbc, other, "PARENT"))
        assertEquals(403, rate(id, message, "GOOD", otherToken).statusCode())
        assertEquals(404, rate(id, UUID.randomUUID(), "GOOD").statusCode())
        assertEquals(404, rate(UUID.randomUUID(), message, "GOOD").statusCode())
        assertEquals(400, rate(id, message, "MAYBE").statusCode())
        assertEquals(400, rate(id, message, null).statusCode())
        // 다른 대화의 메시지 ID는 그 대화 안에서 찾지 않는다
        val second = create()
        assertEquals(404, rate(second, message, "GOOD").statusCode())
        assertNull(repository.messages(id).single().rating)
        verifyNoInteractions(metrics)
    }
}
