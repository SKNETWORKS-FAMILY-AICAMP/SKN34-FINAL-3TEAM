-- #1161: 분석 대화 LLM 답변 일부에만 학부모 평가(GOOD·BAD)를 묻고 저장한다(에픽 #1160).
-- feedback_requested는 완료 저장 때 core가 표본으로 정한다(LLM·LLM_RETRY만). 기본값 false는 묻지 않는 쪽으로 닫힌 값이라
-- 이전 메시지와 평가 칸을 모르는 기존 삽입 경로(시험·시연 자료)는 평가 질문을 받지 않는다(ERD 3.2.1).
ALTER TABLE conversation_message
    ADD COLUMN feedback_requested boolean NOT NULL DEFAULT false,
    ADD COLUMN rating varchar,
    ADD COLUMN rated_at timestamptz;
ALTER TABLE conversation_message
    ADD CONSTRAINT ck_conversation_message_rating CHECK (rating IN ('GOOD', 'BAD')),
    -- 평가는 평가를 요청한 메시지에만, 평가 시각과 함께 있다.
    ADD CONSTRAINT ck_conversation_message_rating_requested CHECK (
        (rating IS NULL AND rated_at IS NULL) OR (rating IS NOT NULL AND rated_at IS NOT NULL AND feedback_requested));
