package com.sagomungchi.learning.theme.domain

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.time.LocalDate
import kotlin.random.Random
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * 주제 씨앗 형식 검사·주제 글 읽기·고르기 규칙(#1105: 파일 없이 목록을 코드로 만들어 씀). 실제 목록 파일 내용 시험은
 * `theme/repository/ThemePlacesConfigTest`
 */
class ThemeTopicSeedsTest {
    private val autumn = LocalDate.of(2026, 11, 16)
    private val data = SAMPLE.validate()
    private val seeds = ThemeTopicSeeds(data)

    private fun place(type: StoryType, name: String) = data.places.single { it.type == type && it.place == name }
    private fun roleNames(type: StoryType, name: String, branch: String?) = data.rolesFor(place(type, name), branch).map { it.name }
    private fun parsed(topic: String) = ThemeTopicSeeds.parse(topic)!!

    /** 그 장소·사건으로 만든 주제 글(역할은 어울리는 첫 역할) */
    private fun topicOf(type: StoryType, name: String, target: String? = null, roleName: String? = null): String {
        val p = place(type, name)
        val event = p.events.first { target == null || it.target == target }
        val branch = data.branchesOf(type, event).first()
        val r = data.rolesFor(p, branch).first { roleName == null || it.name == roleName }
        return ThemeTopicSeeds.topic(p, event, r, branch)
    }

    /** 그 종류만 남기도록 나머지 종류를 직전 주에 쓴 것으로 둠 */
    private fun onlyType(type: StoryType) =
        StoryType.entries.filter { it != type }.map { other -> topicOf(other, data.places.first { it.type == other }.place) }

    private fun choose(
        recent: List<String> = emptyList(),
        sameWeek: Set<String> = emptySet(),
        seed: Int = 1,
        lastWeek: List<String> = emptyList(),
        roles: List<String> = emptyList(),
        date: LocalDate = autumn,
        placeNames: List<String> = emptyList(),
    ) = seeds.choose(date, recent, sameWeek, Random(seed), lastWeekTopics = lastWeek, roleTopics = roles, placeNameTopics = placeNames)

    @Test
    fun `형식 검사 - 맞는 목록은 그대로, 역할 2개 미만·정해진 갈래 어김·모르는 성격 태그·역할 이름 겹침은 예외, 다시 쓰지 않는 기간은 사건 개수`() {
        assertEquals(SAMPLE, SAMPLE.validate())
        assertEquals(data.places.sumOf { it.events.size }.toLong(), seeds.recentWeeks)
        val gift = ThemePlace(StoryType.GIFT, "교실", listOf("마을"), events = listOf(ThemeEvent("상자")))
        val roles = listOf(ThemeRole("탐정", "모자", setOf(StoryType.GIFT)), ThemeRole("요원", "조끼", setOf(StoryType.GIFT)))
        ThemePlaces(listOf("마을"), roles, listOf(gift)).validate()
        assertThrows<IllegalArgumentException> { ThemePlaces(listOf("마을"), roles.take(1), listOf(gift)).validate() }
        assertThrows<IllegalArgumentException> {
            ThemePlaces(listOf("마을"), roles, listOf(gift.copy(events = listOf(ThemeEvent("상자", "물건"))))).validate()
        }
        assertThrows<IllegalArgumentException> { ThemePlaces(listOf("마을"), roles, listOf(gift.copy(traits = listOf("달")))).validate() }
        assertThrows<IllegalArgumentException> { ThemePlaces(listOf("마을"), roles + roles.first(), listOf(gift)).validate() }
        // 잃어버린 것 찾기는 사건마다 갈래를 정해 둬야 함, 장소 계절 밖 사건은 안 됨
        val lost = ThemePlace(StoryType.LOST, "공원", listOf("마을"), events = listOf(ThemeEvent("모자")))
        val lostRoles = roles.map { it.copy(types = setOf(StoryType.LOST)) }
        assertThrows<IllegalArgumentException> { ThemePlaces(listOf("마을"), lostRoles, listOf(lost)).validate() }
        val summerOnly = lost.copy(seasons = setOf(Season.SUMMER), events = listOf(ThemeEvent("모자", "물건", setOf(Season.WINTER))))
        assertThrows<IllegalArgumentException> { ThemePlaces(listOf("마을"), lostRoles, listOf(summerOnly)).validate() }
    }

    @Test
    fun `나올 수 있는 모든 주제 글은 ai 형식이고 읽으면 같은 칸`() {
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
    fun `계절은 적용 주 월요일의 달, 장소 계절이 비면 아무 때나, 사건 계절이 있으면 그 계절에만`() {
        assertEquals(listOf(Season.WINTER, Season.SPRING, Season.SUMMER, Season.AUTUMN, Season.WINTER),
            listOf(2, 3, 8, 9, 12).map { Season.of(LocalDate.of(2026, it, 1)) })
        assertEquals(listOf(Season.SUMMER), Season.entries.filter { place(StoryType.LOST, "바닷가 모래사장").eventsIn(it).isNotEmpty() })
        val park = place(StoryType.LOST, "동네 공원")
        assertEquals(listOf(Season.SUMMER, Season.AUTUMN),
            Season.entries.filter { s -> park.eventsIn(s).any { it.target == "아이가 기르던 장수풍뎅이" } })
        assertEquals(2, park.eventsIn(Season.WINTER).size)
        // 여름 장소는 가을 주에 고르지 않음
        repeat(20) { assertNotEquals("바닷가 모래사장", parsed(choose(seed = it, lastWeek = onlyType(StoryType.LOST))).place) }
    }

    @Test
    fun `역할 어울림 - 종류·장소 성격·동물 이야기, 장소와 상관없는 종류`() {
        assertTrue("경찰관" in roleNames(StoryType.PRANK, "마을 떡집", "정리"))
        assertFalse("경찰관" in roleNames(StoryType.TREASURE, "학교 도서관", null))
        assertTrue("바다 구조대" in roleNames(StoryType.VEHICLE, "섬마을 분교", null))
        assertFalse("바다 구조대" in roleNames(StoryType.LOST, "동네 공원", "물건"))
        // 길 찾기는 장소와 상관없이 교통 경찰도, 탈것은 마을 장소에서만
        assertTrue("교통 경찰" in roleNames(StoryType.ROUTE, "강가 캠핑장", null))
        assertTrue("교통 경찰" in roleNames(StoryType.VEHICLE, "아파트 단지", null))
        assertFalse("교통 경찰" in roleNames(StoryType.VEHICLE, "섬마을 분교", null))
        // 동물 구조대는 동물 이야기에만: 잃어버린 동물·장난·발자국·출처 동물·동물 소리
        assertTrue("동물 구조대" in roleNames(StoryType.LOST, "동네 공원", "작은 동물"))
        assertFalse("동물 구조대" in roleNames(StoryType.LOST, "동네 공원", "물건"))
        assertTrue("동물 구조대" in roleNames(StoryType.ORIGIN, "아이의 방", "동물"))
        assertFalse("동물 구조대" in roleNames(StoryType.ORIGIN, "아이의 방", "물건"))
        assertTrue("동물 구조대" in roleNames(StoryType.SOUND, "시골 학교", "동물"))
        assertFalse("동물 구조대" in roleNames(StoryType.SOUND, "시골 학교", "물건"))
        assertTrue("동물 구조대" in roleNames(StoryType.PRANK, "마을 떡집", "정리"))
        assertTrue("동물 구조대" in roleNames(StoryType.FOOTPRINT, "강가 갈대밭", null))
    }

    @Test
    fun `주제 읽기 - 옛 형식은 잃어버린 것 찾기, 자유 글·모르는 종류·라벨이 종류와 안 맞으면 null, 옛·새 형식은 같은 씨앗`() {
        val topic = topicOf(StoryType.LOST, "동네 공원", "아이의 반려 강아지", "탐정")
        val old = "뭉치 역할: 탐정(탐정 모자·돋보기 목걸이) / 장소: 동네 공원 / 찾는 대상: 아이의 반려 강아지"
        assertEquals(ParsedTopic(StoryType.LOST, "탐정(탐정 모자·돋보기 목걸이)", "동네 공원", "아이의 반려 강아지"), ThemeTopicSeeds.parse(old))
        assertEquals(parsed(topic).key, parsed(old).key)
        assertEquals("탐정", parsed(topic).roleName)
        assertEquals("작은 동물", parsed(topic).branch)
        assertEquals(listOf("공원"), parsed(topic).traits)
        assertNull(ThemeTopicSeeds.parse(null))
        assertNull(ThemeTopicSeeds.parse("우리 반 텃밭"))
        assertNull(ThemeTopicSeeds.parse("줄거리: 우주 여행 / 뭉치 역할: 탐정 / 장소: 달 / 찾는 대상: 깃발"))
        assertNull(ThemeTopicSeeds.parse("줄거리: 발자국 주인 찾기 / 뭉치 역할: 탐정 / 장소: 숲 / 찾는 대상: 동물"))
    }

    @Test
    fun `주제 읽기 - 끝 칸 갈래·성격은 따로 읽고, 씨앗 비교는 종류·장소·대상이라 역할·갈래·성격이 달라도 같은 씨앗`() {
        val base = "줄거리: 동물 장난꾸러기 찾기 / 뭉치 역할: 경찰관(경찰 모자·경찰 배지 조끼) / 장소: 마을 떡집 / 밝힐 것: 떡을 몰래 먹은 동물"
        val full = parsed("$base / 갈래: 정리 / 성격: 마을·마을 실내")
        assertEquals("떡을 몰래 먹은 동물", full.target)
        assertEquals("정리", full.branch)
        assertEquals(listOf("마을", "마을 실내"), full.traits)
        val onlyBranch = parsed("$base / 갈래: 되찾음")
        assertEquals("되찾음", onlyBranch.branch)
        assertEquals(emptyList(), onlyBranch.traits)
        val plain = parsed(base)
        assertNull(plain.branch)
        val otherRole = parsed(base.replace("경찰관(경찰 모자·경찰 배지 조끼)", "동물 구조대(구조 조끼·발바닥 배지)"))
        assertEquals(plain.key, full.key)
        assertEquals(plain.key, otherRole.key)
    }

    @Test
    fun `종류는 같은 학년 직전 주 초안 종류를 빼고 고르고, 모든 종류를 썼으면 빼지 않음`() {
        val lastWeek = listOf(topicOf(StoryType.LOST, "동네 공원"))
        val chosen = (0 until 80).map { parsed(choose(seed = it, lastWeek = lastWeek)).type }
        assertFalse(StoryType.LOST in chosen)
        assertEquals(StoryType.entries.toSet() - StoryType.LOST, chosen.toSet())

        val all = StoryType.entries.map { t -> topicOf(t, data.places.first { it.type == t }.place) }
        assertEquals(StoryType.entries.toSet(), (0 until 80).map { parsed(choose(seed = it, lastWeek = all)).type }.toSet())
    }

    @Test
    fun `장소는 같은 종류에서 최근에 쓴 곳을 빼고, 모두 썼으면 가장 오래전 곳(같은 이름도 종류가 다르면 따로 셈)`() {
        val only = onlyType(StoryType.SECRET_INGREDIENT)
        val names = data.places.filter { it.type == StoryType.SECRET_INGREDIENT }.map { it.place }
        assertEquals(listOf("마을 떡집", "동네 빵집", "어린이 요리 교실", "체험 농장"), names)
        val recent = listOf(topicOf(StoryType.SECRET_INGREDIENT, "동네 빵집"), topicOf(StoryType.SECRET_INGREDIENT, "체험 농장"))
        val sameNameOtherType = listOf(topicOf(StoryType.PRANK, "마을 떡집")) // 장난꾸러기 떡집은 다른 장소로 셈
        val chosen = (0 until 40).map { parsed(choose(recent = sameNameOtherType + recent, seed = it, lastWeek = only)).place }.toSet()
        assertEquals(setOf("마을 떡집", "어린이 요리 교실"), chosen)

        val allUsed = listOf("체험 농장", "마을 떡집", "동네 빵집", "어린이 요리 교실", "마을 떡집").map { topicOf(StoryType.SECRET_INGREDIENT, it) }
        repeat(10) { assertEquals("체험 농장", parsed(choose(recent = allUsed, seed = it, lastWeek = only)).place) }
    }

    @Test
    fun `같은 장소 이름이 최근 8주 안에 다른 종류로 쓰였으면 피하고, 남는 곳이 없으면 그대로(#971)`() {
        val only = onlyType(StoryType.SECRET_INGREDIENT)
        val prankAtRiceCake = listOf(topicOf(StoryType.PRANK, "마을 떡집"))
        val chosen = (0 until 40).map { parsed(choose(seed = it, lastWeek = only, placeNames = prankAtRiceCake)).place }.toSet()
        assertEquals(setOf("동네 빵집", "어린이 요리 교실", "체험 농장"), chosen)
        val allNames = listOf("마을 떡집", "동네 빵집", "어린이 요리 교실", "체험 농장").map { topicOf(StoryType.SECRET_INGREDIENT, it) }
        val fallback = (0 until 20).map { parsed(choose(seed = it, lastWeek = only, placeNames = allNames)).place }.toSet()
        assertEquals(4, fallback.size) // 모두 막히면 이름으로 거르지 않음(테마는 늘 만듦)
        assertEquals(8L, ThemeTopicSeeds.PLACE_NAME_WEEKS)
    }

    @Test
    fun `사건은 그 장소에서 최근 사건·같은 주 사건을 빼고(다른 역할도 같은 사건), 같은 주 사건은 끝까지 뺌`() {
        val only = onlyType(StoryType.GIFT)
        val party = place(StoryType.GIFT, "아이의 생일 파티")
        val others = data.places.filter { it.type == StoryType.GIFT && it != party }
        val otherUsed = others.flatMap { p -> p.events.map { topicOf(StoryType.GIFT, p.place, it.target) } } // 다른 장소는 모두 최근
        val first = party.events[0].target
        // 생일 파티는 가장 오래전에 쓴 장소라 다시 고르고, 그 장소에서 쓴 사건은 뺌
        val recent = listOf(topicOf(StoryType.GIFT, party.place, first, "비밀 요원")) + otherUsed
        val chosen = (0 until 30).map { parsed(choose(recent = recent, seed = it, lastWeek = only)) }
        assertTrue(chosen.all { it.place == party.place && it.target != first }, chosen.toString())

        // 같은 주 다른 학년이 생일 파티 사건을 모두 썼으면 장소부터 다른 곳(최근에 썼어도)
        val sameWeek = party.events.map { topicOf(StoryType.GIFT, party.place, it.target) }.toSet()
        repeat(10) { assertNotEquals(party.place, parsed(choose(recent = otherUsed, sameWeek = sameWeek, seed = it, lastWeek = only)).place) }
    }

    @Test
    fun `역할은 어울리는 역할 중 같은 학년 최근 4주 역할을 빼고(종류를 넘어 셈), 모두 막히면 가장 오래전 역할`() {
        val only = onlyType(StoryType.TREASURE)
        val p = place(StoryType.TREASURE, "학교 도서관")
        val fits = data.rolesFor(p, null).map { it.name }
        val recentOthers = data.places.filter { it.type == StoryType.TREASURE && it != p }
            .flatMap { o -> o.events.map { topicOf(StoryType.TREASURE, o.place, it.target) } }
        val police = topicOf(StoryType.PRANK, "마을 떡집", roleName = "경찰관")
        val detective = topicOf(StoryType.LOST, "동네 공원", roleName = "탐정")
        repeat(30) {
            val chosen = parsed(choose(recent = recentOthers, seed = it, lastWeek = only, roles = listOf(police, detective)))
            assertEquals(p.place, chosen.place)
            assertTrue(chosen.roleName in fits && chosen.roleName != "탐정", chosen.role)
        }
        // 어울리는 역할을 모두 최근에 썼으면 가장 오래전 역할
        val used = fits.map { name -> topicOf(StoryType.TREASURE, p.place, roleName = name) }
        repeat(10) { assertEquals(fits.first(), parsed(choose(recent = recentOthers, seed = it, lastWeek = only, roles = used)).roleName) }
    }

    @Test
    fun `소리 탐정 갈래는 동물·물건 무작위이고 갈래에 맞는 역할만, 갈래 없는 종류는 갈래 칸 없음`() {
        val sound = (0 until 60).map { parsed(choose(seed = it, lastWeek = onlyType(StoryType.SOUND))) }
        assertEquals(setOf("동물", "물건"), sound.map { it.branch }.toSet())
        assertTrue(sound.none { it.branch == "물건" && it.roleName == "동물 구조대" })
        val vehicle = parsed(choose(lastWeek = onlyType(StoryType.VEHICLE)))
        assertNull(vehicle.branch)
        assertTrue(vehicle.traits.isNotEmpty())
    }

    companion object {
        private val ALL = StoryType.entries.toSet()

        private fun samplePlace(type: StoryType, name: String, traits: List<String>, vararg events: ThemeEvent, seasons: Set<Season> = emptySet()) =
            ThemePlace(type, name, traits, seasons, events.toList())

        private fun event(target: String, branch: String? = null, seasons: Set<Season> = emptySet()) = ThemeEvent(target, branch, seasons)

        /** 시험용 장소 목록: 종류마다 장소 하나 이상, 사건마다 역할 2개 이상(형식 검사 통과) */
        val SAMPLE = ThemePlaces(
            traits = listOf("마을", "마을 실내", "실내", "공원", "바다"),
            roles = listOf(
                ThemeRole("탐정", "탐정 모자·돋보기 목걸이", ALL),
                ThemeRole("비밀 요원", "검은 모자·검은 조끼", ALL),
                ThemeRole("경찰관", "경찰 모자·경찰 배지 조끼", ALL, traits = setOf("마을")),
                ThemeRole(
                    "동물 구조대", "구조 조끼·발바닥 배지",
                    setOf(StoryType.LOST, StoryType.PRANK, StoryType.FOOTPRINT, StoryType.ORIGIN, StoryType.SOUND), animalOnly = true,
                ),
                ThemeRole("바다 구조대", "구조 조끼·호루라기", ALL, traits = setOf("바다")),
                ThemeRole(
                    "교통 경찰", "교통 모자·반사띠 조끼", setOf(StoryType.ROUTE, StoryType.VEHICLE),
                    traits = setOf("마을"), anyPlaceTypes = setOf(StoryType.ROUTE),
                ),
            ),
            places = listOf(
                samplePlace(
                    StoryType.LOST, "동네 공원", listOf("공원"),
                    event("아이의 반려 강아지", "작은 동물"), event("아이가 잃어버린 모자", "물건"),
                    event("아이가 기르던 장수풍뎅이", "작은 생물", setOf(Season.SUMMER, Season.AUTUMN)),
                ),
                samplePlace(StoryType.LOST, "바닷가 모래사장", listOf("바다"), event("아이의 모래 삽", "물건"), seasons = setOf(Season.SUMMER)),
                samplePlace(StoryType.TREASURE, "학교 도서관", listOf("실내"), event("책장 사이 보물 쪽지"), event("창가 보물 쪽지")),
                samplePlace(StoryType.TREASURE, "동네 공원", listOf("공원"), event("벤치 아래 보물 쪽지")),
                samplePlace(StoryType.TREASURE, "바닷가 등대", listOf("바다"), event("등대 계단 보물 쪽지")),
                samplePlace(StoryType.PRANK, "마을 떡집", listOf("마을", "마을 실내"), event("떡을 몰래 먹은 동물", "정리"), event("떡판을 숨긴 동물", "되찾음")),
                samplePlace(StoryType.FOOTPRINT, "강가 갈대밭", listOf("공원"), event("진흙에 발자국을 남긴 동물")),
                samplePlace(StoryType.ORIGIN, "아이의 방", listOf("실내"), event("생일에 받은 리본 상자", "물건"), event("창가에서 만난 새끼 새", "동물")),
                samplePlace(StoryType.GIFT, "아이의 생일 파티", listOf("실내"), event("빨간 리본 상자"), event("파란 리본 상자"), event("별무늬 상자")),
                samplePlace(StoryType.GIFT, "교실", listOf("실내"), event("교실 문 앞 상자")),
                samplePlace(StoryType.GIFT, "동네 공원", listOf("공원"), event("벤치 위 상자")),
                samplePlace(StoryType.SECRET_INGREDIENT, "마을 떡집", listOf("마을", "마을 실내"), event("꿀떡의 비밀 재료")),
                samplePlace(StoryType.SECRET_INGREDIENT, "동네 빵집", listOf("마을", "마을 실내"), event("식빵의 비밀 재료")),
                samplePlace(StoryType.SECRET_INGREDIENT, "어린이 요리 교실", listOf("실내"), event("주먹밥의 비밀 재료")),
                samplePlace(StoryType.SECRET_INGREDIENT, "체험 농장", listOf("마을"), event("잼의 비밀 재료")),
                samplePlace(StoryType.WHEN, "학교 화단", listOf("마을"), event("화단에 물을 준 때")),
                samplePlace(StoryType.ROUTE, "강가 캠핑장", listOf("공원"), event("삼촌이 가져온 지도")),
                samplePlace(StoryType.VEHICLE, "아파트 단지", listOf("마을"), event("삼촌이 타고 온 탈것")),
                samplePlace(StoryType.VEHICLE, "섬마을 분교", listOf("바다"), event("선생님이 타고 온 탈것")),
                samplePlace(StoryType.SOUND, "시골 학교", listOf("마을"), event("밤에 들린 소리")),
            ),
        )
    }
}
