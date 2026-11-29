package com.sagomungchi.learning.theme.repository

import com.fasterxml.jackson.annotation.JsonIgnoreProperties
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import com.fasterxml.jackson.module.kotlin.readValue
import com.sagomungchi.learning.theme.domain.ThemePlaces
import com.sagomungchi.learning.theme.domain.ThemeTopicSeeds
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.core.io.ClassPathResource

/**
 * 주제 씨앗 장소 목록(#782)을 resources/knowledge/theme_places.json에서 시작 때 한 번 읽어 `ThemeTopicSeeds`로 넘김(#1105: Domain에서
 * 파일 읽기·Jackson을 뺌). 파일은 learning과 측정 도구가 같이 읽는 하나 그대로(사용자 결정 2026-11-19). 읽을 때 Domain 형식 검사
 * (`ThemePlaces.validate`)를 돌려 파일이 없거나 형식이 다르면 시작 실패
 */
@Configuration(proxyBeanMethods = false)
class ThemePlacesConfig {
    @Bean
    fun themeTopicSeeds(): ThemeTopicSeeds = ThemeTopicSeeds(load())

    /** 파일 맨 위 설명 칸 `_note`만 건너뜀. 그 밖의 모르는 칸은 예전처럼 읽기 실패 */
    @JsonIgnoreProperties("_note")
    private abstract class IgnoreNote

    companion object {
        const val RESOURCE = "knowledge/theme_places.json"

        private val mapper = jacksonObjectMapper().addMixIn(ThemePlaces::class.java, IgnoreNote::class.java)

        fun parse(json: String): ThemePlaces = mapper.readValue<ThemePlaces>(json).validate()

        fun load(): ThemePlaces = parse(ClassPathResource(RESOURCE).inputStream.use { it.readBytes().toString(Charsets.UTF_8) })
    }
}
