package com.sagomungchi.learning.judgment.domain


/**
 * 학생에게는 허용된 안내만 노출한다. 원문·점수·임의 모델 문구는 전달하지 않는다.
 * #1223: 한 번에 한 줄만(짧은 글 → 문제 문장 베낌 → 반복 순), 아이 말투(해요체·마침표).
 * 베낌과 짧음이 같이 오면 「문제 문장은 빼고 내 말로 더 써 볼까요?」 하나로 합친다.
 */
object M2Notices {
    private const val COPIED_AND_SHORT = "문제 문장은 빼고 내 말로 더 써 볼까요?"

    /** 우선순위 순서(앞이 먼저). 짧은 글 안내가 아이가 다음에 할 일을 가장 직접 알려 준다 */
    private val messages = linkedMapOf(
        "EMPTY_AFTER_CLEANING" to "문제 문장 말고 내 생각을 써 볼까요?",
        "ESSAY_TOO_SHORT" to COPIED_AND_SHORT,
        "ESSAY_ORIGINALLY_SHORT" to "까닭을 한 가지 더 써 보면 내 생각이 더 잘 보여요.",
        "SHORT_ANSWER" to "생각을 한 문장만 더 써 보면 좋아요.",
        "COPIED_REMOVED" to "문제에 있던 문장은 빼고 읽었어요.",
        "REPEATED_REMOVED" to "같은 문장은 한 번만 읽었어요.",
    )
    private val shortCodes = setOf("ESSAY_ORIGINALLY_SHORT", "SHORT_ANSWER")

    fun read(codes: List<String>): List<String> {
        val known = codes.filter(messages::containsKey).toSet()
        if ("COPIED_REMOVED" in known && known.any(shortCodes::contains)) return listOf(COPIED_AND_SHORT)
        return messages.keys.firstOrNull(known::contains)?.let { listOfNotNull(messages[it]) } ?: emptyList()
    }
}
