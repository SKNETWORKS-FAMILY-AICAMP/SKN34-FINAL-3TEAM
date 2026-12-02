package com.sagomungchi.core.conversation.service

import io.opentelemetry.api.GlobalOpenTelemetry
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.metrics.Meter
import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.stereotype.Component
import java.util.concurrent.ThreadLocalRandom

/** 분석 대화 답변 평가 설정(#1161). [ratingSampleRate]는 LLM 답변에 평가 질문을 붙일 확률(0~1). */
@ConfigurationProperties("app.analysis")
data class AnalysisRatingProperties(val ratingSampleRate: Double = 0.2) {
    init { require(ratingSampleRate in 0.0..1.0) { "app.analysis.rating-sample-rate must be between 0 and 1" } }
}

/**
 * 평가 질문 표본 지정(#1161). 비율·편향 확인을 서버 한 곳에서 하도록 core가 완료 저장 때 정하고 web은 결과만 따른다.
 * 규칙 응답(`TEMPLATE`)과 출처 없는 응답(범위 확인)은 묻지 않는다.
 */
@Component
class AnswerRatingSampler(private val properties: AnalysisRatingProperties, private val random: () -> Double = { ThreadLocalRandom.current().nextDouble() }) {
    fun requested(source: String?): Boolean = source in RATED_SOURCES && properties.ratingSampleRate > 0.0 &&
        (properties.ratingSampleRate >= 1.0 || random() < properties.ratingSampleRate)

    companion object { val RATED_SOURCES = setOf("LLM", "LLM_RETRY") }
}

/**
 * 학부모 답변 평가 카운터 `llm.user.ratings`(#1161, LlmCallMetrics 방식). 저장한 값이 바뀔 때마다 1회 센다(같은 값 재전송은 세지 않음).
 * 평가를 바꾸면 새 값으로 한 번 더 세므로 메시지 단위의 정확한 비율은 `conversation_message` 주간 SQL로 본다.
 * 속성에 원문, 학부모·학생 ID, 메시지 ID를 넣지 않는다(NFR-SEC-05). OTel Java agent가 없으면 no-op이다.
 */
@Component
class AnswerRatingMetrics(meter: Meter = GlobalOpenTelemetry.getMeter("com.sagomungchi.core.conversation")) {
    private val ratings = meter.counterBuilder("llm.user.ratings")
        .setDescription("Parent ratings saved for analysis conversation answers, counted when the stored value changes")
        .setUnit("{rating}").build()

    fun record(rating: String, promptVersion: String?) {
        ratings.add(1, Attributes.of(CALL_TYPE, "analysis", RATING, rating, PROMPT_VERSION, promptVersion ?: NONE))
    }

    companion object {
        private const val NONE = "none"
        private val CALL_TYPE = AttributeKey.stringKey("call_type")
        private val RATING = AttributeKey.stringKey("rating")
        private val PROMPT_VERSION = AttributeKey.stringKey("prompt_version")
    }
}
