package com.sagomungchi.learning.theme.repository

import com.sagomungchi.learning.theme.ThemeDraftFixtures
import com.sagomungchi.learning.theme.domain.ParsedTopic
import com.sagomungchi.learning.theme.domain.Season
import com.sagomungchi.learning.theme.domain.StoryType
import com.sagomungchi.learning.theme.domain.ThemeTopicSeeds
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.time.LocalDate
import kotlin.random.Random
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

/** 실제 장소 목록 파일 resources/knowledge/theme_places.json 읽기와 내용 규칙(#782, #1105: 선택 규칙 시험은 domain `ThemeTopicSeedsTest`) */
class ThemePlacesConfigTest {
    private val data = ThemePlacesConfig.load()
    private val seeds = ThemePlacesConfig().themeTopicSeeds()

    private fun place(type: StoryType, name: String) = data.places.single { it.type == type && it.place == name }
    private fun role(name: String) = data.roles.single { it.name == name }
    private fun roleNames(type: StoryType, name: String, branch: String?) = data.rolesFor(place(type, name), branch).map { it.name }

    @Test
    fun `장소 목록은 파일 하나 - 장소 64·사건 155·역할 16, 형식 검사 통과, 빈은 같은 목록, 다시 쓰지 않는 기간은 사건 개수`() {
        assertEquals(listOf(64, 155, 16), listOf(data.places.size, data.places.sumOf { it.events.size }, data.roles.size))
        assertEquals(listOf("마을", "실내", "길", "학교", "공원", "밭", "숲", "산", "물가", "바다", "눈", "섬"), data.traits)
        assertEquals(data, seeds.places)
        assertEquals(155L, seeds.recentWeeks)
        assertEquals(
            listOf(
                "탐정", "마을 지킴이", "경찰관", "과학 수사대", "동물 구조대", "비밀 요원", "교통 경찰", "소방관",
                "숲 순찰대", "바다 구조대", "산악 구조대", "눈 순찰대", "시간 탐정", "소리 탐정", "맛 탐정", "보물 탐험대",
            ),
            data.roles.map { it.name },
        )
        assertEquals("비밀 요원(검은 모자·검은 조끼)", role("비밀 요원").label) // 선글라스는 뭉치 점 눈을 가림(#779)
        assertEquals(data, data.validate())
    }

    @Test
    fun `읽기 - 설명 칸 _note는 건너뛰고 모르는 칸은 실패, 형식을 어긴 목록은 읽을 때 예외`() {
        val good = """{"_note":"설명","traits":["마을"],"roles":[RS],"places":[{"type":"GIFT","place":"교실","traits":["마을"],"events":[{"target":"상자"}]}]}"""
        val roles = """{"name":"탐정","outfit":"모자","types":["GIFT"]},{"name":"요원","outfit":"조끼","types":["GIFT"]}"""
        val parsed = ThemePlacesConfig.parse(good.replace("RS", roles))
        assertEquals(listOf("탐정", "요원"), parsed.roles.map { it.name })
        assertEquals(emptySet(), parsed.places.single().seasons)
        assertThrows<Exception> { ThemePlacesConfig.parse(good.replace("RS", roles).replace("\"_note\"", "\"note\"")) }
        assertThrows<IllegalArgumentException> { ThemePlacesConfig.parse(good.replace("RS", roles.substringBefore(",{"))) } // 역할 1개
        assertThrows<IllegalArgumentException> { ThemePlacesConfig.parse(good.replace("RS", roles).replace("\"target\":\"상자\"", "\"target\":\"상자\",\"branch\":\"물건\"")) }
        assertThrows<IllegalArgumentException> { ThemePlacesConfig.parse(good.replace("RS", roles).replace("\"traits\":[\"마을\"],\"events\"", "\"traits\":[\"달\"],\"events\"")) }
    }

    @Test
    fun `나올 수 있는 모든 주제 글은 ai 형식이고 읽으면 같은 칸, 값에 칸 구분자가 없음(씨앗 글은 관리자 주제 100자 상한에서 뺌)`() {
        val topics = ThemeDraftFixtures.seedTopics()
        assertTrue(topics.size > 155, "${topics.size}")
        data.places.forEach { p ->
            p.events.forEach { event ->
                data.branchesOf(p.type, event).forEach { branch ->
                    data.rolesFor(p, branch).forEach { r ->
                        val topic = ThemeTopicSeeds.topic(p, event, r, branch)
                        assertTrue(Regex("^줄거리: .+ / 뭉치 역할: .+ / 장소: .+ / (찾는 대상|밝힐 것|손에 든 것): .+ / 성격: .+$").matches(topic), topic)
                        assertEquals(ParsedTopic(p.type, r.label, p.place, event.target, branch, p.traits), ThemeTopicSeeds.parse(topic))
                    }
                }
            }
        }
    }

    @Test
    fun `대상 글 규칙 - 동물 주인공은 '동물'로 끝나고 이름 없음, 시간은 시각 없음, 탈것·소리는 후보 이름 없음, 종류마다 넷째 칸 이름`() {
        fun events(vararg types: StoryType) = data.places.filter { it.type in types }.flatMap { p -> p.events.map { p to it } }
        events(StoryType.PRANK, StoryType.FOOTPRINT).forEach { (_, e) -> assertTrue(e.target.endsWith("동물"), e.target) }
        events(StoryType.WHEN).forEach { (p, e) ->
            assertTrue(e.target.endsWith("때"), e.target)
            assertFalse(Regex("""\d|정오|자정""").containsMatchIn(p.place + e.target), e.target)
        }
        val vehicles = listOf("자전거", "킥보드", "버스", "기차", "여객선")
        events(StoryType.VEHICLE).forEach { (p, e) ->
            assertTrue(e.target.endsWith("탈것"), e.target)
            assertTrue(vehicles.none { it in p.place + e.target }, e.target)
        }
        assertTrue(data.roles.none { r -> vehicles.any { it in r.label } })
        // ⑤ 소리 탐정(ai.md 17.8.18): 후보 이름·소리 난 곳 값(ai 소리 사실표)이 장소·대상 글에 없음
        val sound = listOf(
            "부엉이", "고양이", "생쥐", "너구리", "강아지", "바람개비", "그네", "양동이", "깡통", "현수막", "산토끼", "개구리", "갈매기", "해먹", "종", "페트병",
            "나무 위", "지붕", "천장", "쓰레기통", "개집", "화단", "놀이터", "수돗가", "골목", "담장", "풀숲", "개울", "방파제", "랜턴", "개수대",
        )
        events(StoryType.SOUND).forEach { (p, e) ->
            assertTrue(e.target.endsWith("소리"), e.target)
            assertTrue(sound.none { it in p.place + e.target }, e.target)
        }
        assertEquals(
            mapOf("찾는 대상" to setOf(StoryType.LOST, StoryType.TREASURE),
                "밝힐 것" to setOf(StoryType.PRANK, StoryType.FOOTPRINT, StoryType.WHEN, StoryType.VEHICLE, StoryType.SOUND),
                "손에 든 것" to setOf(StoryType.ORIGIN, StoryType.GIFT, StoryType.SECRET_INGREDIENT, StoryType.ROUTE)),
            StoryType.entries.groupBy { it.targetLabel }.mapValues { it.value.toSet() },
        )
    }

    @Test
    fun `어느 계절이든 종류마다 사건 3개 이상, 계절 장소·사건은 그 계절에만`() {
        Season.entries.forEach { season ->
            StoryType.entries.forEach { type ->
                assertTrue(data.places.filter { it.type == type }.sumOf { it.eventsIn(season).size } >= 3, "$season $type")
            }
        }
        assertEquals(listOf(Season.WINTER), Season.entries.filter { place(StoryType.LOST, "눈썰매장").eventsIn(it).isNotEmpty() })
        assertEquals(listOf(Season.SUMMER), Season.entries.filter { place(StoryType.LOST, "바닷가 모래사장").eventsIn(it).isNotEmpty() })
        assertTrue(place(StoryType.SOUND, "숲속 캠핑장").eventsIn(Season.WINTER).isEmpty()) // 개구리 소리가 겨울에 없음
        val pond = place(StoryType.LOST, "숲속 생태 연못")
        assertEquals(listOf(Season.SUMMER, Season.AUTUMN),
            Season.entries.filter { s -> pond.eventsIn(s).any { it.target == "아이가 기르던 장수풍뎅이" } })
    }

    @Test
    fun `역할 어울림 - 종류·장소 성격·동물 이야기(사용자 결정 2026-11-19), 모든 사건에 역할 2개 이상`() {
        data.places.forEach { p ->
            p.events.forEach { e -> data.branchesOf(p.type, e).forEach { b -> assertTrue(data.rolesFor(p, b).size >= 2, "${p.place} ${e.target} $b") } }
        }
        // 마을 지킴이는 공원·밭에도, 바다 구조대는 바다만(강은 상관없음)
        assertTrue("마을 지킴이" in roleNames(StoryType.LOST, "동네 공원", "물건"))
        assertTrue("마을 지킴이" in roleNames(StoryType.PRANK, "사과 과수원", "정리"))
        assertTrue("바다 구조대" in roleNames(StoryType.LOST, "갯벌 체험장", "물건"))
        assertFalse("바다 구조대" in roleNames(StoryType.FOOTPRINT, "강가 갈대밭", null))
        // 길 찾기는 장소와 상관없이 교통 경찰도, 탈것은 길·마을 장소에서만
        assertTrue("교통 경찰" in roleNames(StoryType.ROUTE, "강가 캠핑장", null))
        assertTrue("교통 경찰" in roleNames(StoryType.VEHICLE, "아파트 단지", null))
        assertFalse("교통 경찰" in roleNames(StoryType.VEHICLE, "섬마을 분교", null))
        // 동물 구조대는 동물 이야기에만: 잃어버린 동물·장난·발자국·출처 동물·동물 소리
        assertTrue("동물 구조대" in roleNames(StoryType.LOST, "동네 공원", "작은 동물"))
        assertFalse("동물 구조대" in roleNames(StoryType.LOST, "동네 공원", "물건"))
        assertTrue("동물 구조대" in roleNames(StoryType.SOUND, "시골 학교", "동물"))
        assertFalse("동물 구조대" in roleNames(StoryType.SOUND, "시골 학교", "물건"))
        assertTrue("동물 구조대" in roleNames(StoryType.PRANK, "마을 떡집", "정리"))
        assertEquals(listOf("바다", "학교", "섬"), place(StoryType.VEHICLE, "섬마을 분교").traits) // 섬이면 ai가 기차를 뺌
    }

    @Test
    fun `한 학년 2년 104주를 이어 고르면 모두 목록 안 글이고 종류·역할이 연달아 같지 않으며 탐정이 쏠리지 않음`() {
        val all = ThemeDraftFixtures.seedTopics()
        val history = mutableListOf<String>()
        var week = LocalDate.of(2026, 11, 16)
        val random = Random(7)
        repeat(104) {
            val topic = seeds.choose(week, history.takeLast(155), emptySet(), random, history.takeLast(1), history.takeLast(4))
            assertTrue(topic in all, topic)
            history += topic
            week = week.plusWeeks(1)
        }
        val chosen = history.map { ThemeTopicSeeds.parse(it)!! }
        chosen.zipWithNext().forEach { (a, b) ->
            assertNotEquals(a.type, b.type)
            assertNotEquals(a.roleName, b.roleName)
            assertFalse(a.key == b.key)
        }
        assertTrue(chosen.count { it.roleName == "탐정" } <= 104 / 4, chosen.groupingBy { it.roleName }.eachCount().toString())
    }
}
