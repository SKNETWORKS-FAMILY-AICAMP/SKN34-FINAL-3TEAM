package com.sagomungchi.core.conversation

import com.sagomungchi.core.conversation.service.AnalysisRatingProperties
import com.sagomungchi.core.conversation.service.AnswerRatingMetrics
import com.sagomungchi.core.conversation.service.AnswerRatingSampler
import io.opentelemetry.sdk.metrics.SdkMeterProvider
import io.opentelemetry.sdk.testing.exporter.InMemoryMetricReader
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** #1161 평가 질문 표본 지정과 `llm.user.ratings` 카운터. */
class AnswerRatingTest {
    private fun sampler(rate: Double, draw: Double = 0.5) = AnswerRatingSampler(AnalysisRatingProperties(rate)) { draw }

    @Test fun `rate 0 never and rate 1 always asks LLM answers while template and clarification are never asked`() {
        for (source in listOf("LLM", "LLM_RETRY")) {
            assertFalse(sampler(0.0, draw = 0.0).requested(source))
            assertTrue(sampler(1.0, draw = 0.999).requested(source))
        }
        for (source in listOf("TEMPLATE", null, "UNKNOWN")) assertFalse(sampler(1.0, draw = 0.0).requested(source))
    }

    @Test fun `partial rate compares one random draw with the configured rate`() {
        assertTrue(sampler(0.2, draw = 0.19).requested("LLM"))
        assertFalse(sampler(0.2, draw = 0.2).requested("LLM"))
        assertEquals(0.2, AnalysisRatingProperties().ratingSampleRate)
        assertFailsWith<IllegalArgumentException> { AnalysisRatingProperties(1.5) }
        assertFailsWith<IllegalArgumentException> { AnalysisRatingProperties(-0.1) }
    }

    @Test fun `each saved rating counts once with analysis call type rating and prompt version only`() {
        val reader = InMemoryMetricReader.create()
        val provider = SdkMeterProvider.builder().registerMetricReader(reader).build()
        val metrics = AnswerRatingMetrics(provider.get("test"))
        metrics.record("GOOD", "analysis@7")
        metrics.record("BAD", null)
        val points = reader.collectAllMetrics().single { it.name == "llm.user.ratings" }.longSumData.points
            .associate { point -> point.attributes.asMap().entries.associate { (k, v) -> k.key to v.toString() } to point.value }
        assertEquals(mapOf(
            mapOf("call_type" to "analysis", "rating" to "GOOD", "prompt_version" to "analysis@7") to 1L,
            mapOf("call_type" to "analysis", "rating" to "BAD", "prompt_version" to "none") to 1L,
        ), points)
        provider.close()
    }
}
