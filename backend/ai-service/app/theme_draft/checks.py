"""주간 테마 초안 코드 검사 (class-diagram 5.5 ThemeChecks, #437).

정답 논리는 줄거리가 함께 만든 후보 특징 표(features)와 요일별 단서 조건(condition)으로
계산해 판정한다. LLM 추리 이야기 생성 연구처럼 논리 구조는 기계가 확인하고, 문장이 조건을
그대로 말하는지·자연스러운지는 검토 모델이 본다(ai.md 17절). 텍스트 시험(2026-11-10)에서
실제로 터진 결함마다 검사를 둔다.

미션은 검사 분담(learning.md 21절)대로 ai 검사(REQUIRED·QUESTION_LENGTH·LEAK)에 테마 몫
(학년별 생각 열기 개수·테마 정답 유출·언어)만 더하고, 요소 code·standardCode·입력 방식
모양은 learning이 본다.

사유 문자열은 "<검사 코드> <자세히>"(요일이 있으면 "<검사 코드> <요일> …")이고
다음 시도의 피드백이 된다.
"""

import difflib
import itertools
import json
import random
import re
from collections.abc import Iterable
from typing import Any

from app.followup.leak_guard import find_text_leaks
from app.mission_draft import checks as mission_checks
from app.mission_draft.models import Draft, MissionDraftRequest
from app.mission_draft.prompts import FINAL_ONE_RULE
from app.theme_draft import cuts as cut_layout
from app.theme_draft.families import (
    HEARD_FEATURES,
    StoryType,
    is_animal,
    kept_target,
    story_type,
    theme_branch,
    type_cuts,
)

DAYS = ("MON", "TUE", "WED", "THU", "FRI")
DAY_KO = dict(zip(DAYS, ("월", "화", "수", "목", "금"), strict=True))
# 요일 배치 기준안(에픽 #436 확인 필요). learning이 다시 검사
DAY_TYPE = {"MON": "ANALYZE", "TUE": "EVALUATE", "WED": "CREATE", "THU": "SOLVE", "FRI": "REFLECT"}
# 문제 답에서 단서를 끌어내지 않는 생각 유형: 수학 날(11-26)·새로 만들기 날(11-27)
# — 미션 단계에 단서를 주지 않음
CLUE_FREE_TYPES = ("SOLVE", "CREATE")

# 학년별 기준안(#437 본문)
CANDIDATES = {3: 4, 4: 4, 5: 4, 6: 4}  # 모든 학년 4개(사용자 결정 2026-11-10)
HINTS = {3: 3, 4: 2, 5: 1, 6: 1}
# 서술·논술 미션 예시 답 문장 수 상한(#782 테마 짜임, 새로 정한 값 기준안 — 확인 전. 사용자 판단
# 2026-11-19 "예시 답이 너무 어려워 초5가 풀 만한 게 아님" → 쉬운 말·짧은 예시 답, 채점 요소 개수는
# 그대로). 풀이(SOLUTION_STEPS)는 단계 형식이라 세지 않음
# #782 설계 v7(사용자 결정 2026-11-22 "예시 답은 5문장으로"): 초3·4도 5문장(3·4·5차 측정 모두
# 초3·4 '5문장(상한 4)'이 50번 안팎 걸리고 5차 미션 단계 실패 9개 중 4개)
EXAMPLE_SENTENCES = {3: 5, 4: 5, 5: 5, 6: 5}
EXAMPLE_LONG_TYPES = ("NARRATIVE", "ESSAY")
# 미션 전 대화 줄 수(#782 테마 짜임, 사용자 결정 2026-11-19 모든 학년 4~5줄. 전에는 초3·초4 3~4줄·
# 초5·초6 2~3줄에 끝 두 줄을 코드가 넣어 모델 줄이 대부분 1줄이었음). 사용자 결정 2026-11-29 2~6줄
# (자유도): 하한 4줄에 맞추려 3줄 대화를 다시 쓰며 무대 설명 줄('여기가 민박집 앞 바닷길이네')을
# 끼움
# (3z·4a·4c 작가 첫 대화 180개 중 4줄 145·3줄 28, 3줄 → LINE_COUNT 다시 쓰기 16번)
DIALOGUE_LINES = {3: (2, 6), 4: (2, 6), 5: (2, 6), 6: (2, 6)}
LINE_MAX = 40
# 흔적 날 단서는 누구의 흔적인지(찾는 대상 낱말)를 꼭 넣어 그만큼 상한을 늘림(기준안, #535 6차 원인:
# 32자 안에서 대상 낱말이 빠져 글 검토 CLUE_LOGIC "흔적이 대상의 것인지 드러나지 않음"이 늘었음)
TRACE_CLUE_MAX = 46
# 종료 이야기 = 코드가 쓰는 다섯 단서 정리(outro_recap) + LLM이 쓰는 마무리 장면(outroStory). 정리를
# LLM이 쓰면 표와 다르게 요약해 글 검토 CLUE_LOGIC으로 줄거리부터 다시 만들었음(#535 7차 25건 중
# 5건: 허용 값 둘인 단서를 한 값 단서라고 부름, 없는 단서로 후보를 뺐다고 씀). 마무리 장면
# 상한(기준안) — 정리는 길어야 140자 안팎
OUTRO_STORY_MAX = 160
OUTRO_RECAP_MAX = 130  # 작가 정리(#971), 정리+마무리가 outro 300자 안
WEEKDAY_WORDS = re.compile(r"[월화수목금]요일")
# 단서 앞 그때 시각 붙이기(CLUE_TIME·add_clue_time)는 #782 테마 짜임에서 뺐다(사용자 결정
# 2026-11-19, 단서를 발견 장면 대사처럼). 붙였던 까닭은 #535 7차 글 검토 CLUE_LOGIC "흔적·기록이
# 그때의 것인지 드러나지 않음"(검사로 고쳐 쓰게 하면 7차 단서 172개 중 133개가 걸림)이라 작은
# 생성으로 다시 확인할 것
# 마지막 틀린 후보는 금요일에 빠져 그날 정답을 찾음(#782 테마 짜임, 사용자 결정 2026-11-19 "금요일에
# 찾게". 전에는 목요일 이후라 목요일에 끝나는 일이 많았음). 목요일까지 후보가 2개 이상 남음
LAST_ELIMINATION_MIN = DAYS.index("FRI")
# 글자 수 상한(기준안, 학년 공통). 단서는 한 줄 글로 보여 주고(learning이 그날 미션 완료 뒤)
# 증거 발견 줄·수사 연결 문장·오늘 온 까닭은 대화 재료라 대화 한 줄(LINE_MAX)과 같음
TEXT_MAX = {
    "title": 20,
    "incident": 60,  # #634 ③ 내부 칸(기준안)
    "answerLook": 60,
    "introPlace": 60,  # #779 컷 장소(기준안, 칸 고쳐 쓰기 상한)
    "outroPlace": 60,
    "bigQuestion": 40,
    "intro": 200,
    "outro": 300,
    "place": 20,
    "sceneNote": 150,
    "clue": LINE_MAX,
    "discovery": LINE_MAX,
    "missionHook": LINE_MAX,
    # 오늘 온 까닭(내부 칸, #782 테마 짜임 기준안): 대화 모델 재료. 대화 한 줄과 같은 상한
    "dayStep": LINE_MAX,
    # 그날 돕는 사람 호칭(#782 테마 짜임 기준안, 예: '떡집 사장님')
    "helper": 12,
    # #782 설계 v10: 국어 부탁 날 아이 답의 쓰임(내부 칸, 기준안). 그날만 보므로 DAY_TEXTS 밖
    "helperUse": LINE_MAX,
    # 그날 미션 지문이 될 증거 내용(내부 칸, #782 기준안). 미션이 question 안에 그대로 넣음
    "missionMaterial": 150,
    # #971 다음 행동으로 갈 곳·만날 사람·쓴 글을 읽을 사람(내부 칸, 기준안)
    "nextTarget": 12,
    # #971 한 묶음: 그날 문제의 답이 어떻게 단서가 되는지(검토용 내부 칸, 기준안)
    "clueLink": 120,
}
# #971(사용자 결정 2026-11-24 "미션 글자 수도 학생이 읽을 수 있게 간단하게"): 지문 상한을 학년별로
# 줄임(15차 지문 중간값 81~92자, 최대 150자). 줄거리가 학년을 적어 둔 테마(theme.grade)만 —
# 예전 저장본은 150자 그대로(기준안)
# 사용자 결정 2026-11-29: 초5·6은 모든 날 150자(11-26 요약 날 값) — 자료가 답 한 줄뿐이라 따라 쓰기
# (4c·4g 초5·6 자료 평균 80~92자). 11-26 요약 날 늘림 때 '자료가 짧다' 지적 3 → 0, '너무 어려움' 0.
# 초3·4는 11-24 '학생이 읽을 수 있게 간단하게' 그대로
MATERIAL_MAX = {3: 90, 4: 90, 5: 150, 6: 150}
# 사용자 결정 2026-11-26: 문단·글 전체를 간추리거나 요약·고쳐 쓰는 성취기준 날만 지문을 조금 길게
# (r971-week3l·3m '자료가 두세 문장이라 간추리거나 고쳐 쓸 글이 없어 너무 쉬움'). 고시 원문에
# 요약·간추리·고쳐 쓴·글 전체·글의 구조·문단이 든 국어 성취기준. 초5·6은 11-24 전 상한(150자)
TEXT_LEVEL_STANDARDS = frozenset({"4국01-01", "4국02-02", "4국03-01", "6국02-01", "6국03-05"})
MATERIAL_MAX_TEXT = {3: 120, 4: 120, 5: 150, 6: 150}


def material_max_for(grade: int, codes: Iterable[str]) -> int:
    """그날 지문 글자 상한: 글 단위 활동 성취기준(TEXT_LEVEL_STANDARDS)이면 MATERIAL_MAX_TEXT."""
    table = MATERIAL_MAX_TEXT if set(codes) & TEXT_LEVEL_STANDARDS else MATERIAL_MAX
    return table[grade]


# #971 한 묶음: 단서 문장 글자 중 이만큼이 문제·자료와 겹치면 결론을 대 놓고 쓴 것(기준안)
CLUE_COPY_MIN = 0.8
DAY_TEXTS = (
    "place",
    "sceneNote",
    "clue",
    "discovery",
    "missionHook",
    "missionMaterial",
    "dayStep",
    "helper",
)
# #971 새 흐름(자유) 요일의 글 칸: 오늘 온 까닭·할 일 대신 문제 초안(대화는 대화 단계가 검사)
FREE_TEXTS = ("place", "sceneNote", "clue", "discovery", "missionMaterial", "helper", "question")
# 문제 초안 글자 상한(설정 theme_question_max_chars와 같은 값, 기준안)
QUESTION_MAX = {3: 240, 4: 240, 5: 280, 6: 280}
# 새 테마 시작·종료 영상 콘티 컷 수(#779 2026-11-19 6컷 × 4초). 예전 4컷(4·6·8·6초) 초안은 부분
# 다시 생성에서만 쓰이고 이 검사는 새 줄거리만 봄
CUTS = cut_layout.NEW_CUTS
CAPTION_MAX = 30  # 움직임 captions(웹이 띄움) 글자 상한(기준안). 컷 자막 상한은 cuts.CAPTION_MAX
MUNGCHI_MOODS = ("none", "smile", "surprised", "determined")
# 콘티 scene·action을 칸 하나만 고쳐 쓸 때 알려 주는 글자 상한(기준안, 길이 검사는 하지 않음)
CUT_TEXT_MAX = 80
# 뭉치는 팔이 없어(아래쪽 작은 손만) 손·팔다리를 쓰는 동작을 영상으로 만들면 팔·다리가 새로 생긴다.
# 실측 2026-11-11(auto4·auto5b·auto4d 뭉치 컷 12개 중 9개가 짚기·손 들기·건네기·가리키기·모으기,
# 그런 컷과 뛰는 컷에서 영상 검토 CONTINUITY·MORPH 실패). 낱말은 다른 뜻과 겹치지 않는 꼴만 둔다
# (손전등·놓인·모은 단서 같은 말은 걸리지 않게). '모으·모아·모은다'는 '다섯 흔적을 모아'·
# '단서를 모아 보자'처럼 손 동작이 아닌 말에 걸려 뺌(#535 7차: 종료 1컷 CUT_ACTION 5번, 초4
# auto4가 이 사유로 다시 생성하다 마감 실패). 손으로 모으는 말은 '손을·두 손'으로 잡힘
# #779(실측 2026-11-18): 제자리 통통 튀기도 영상에서 갈색 발이 흰 다리로 바뀌어 뭉치 동작에서 뺌
# (뭉치는 표정·고개 갸웃·몸 살짝 흔들기만). 달리는 컷(cuts.CutSpec who RUN)만 달리기를 허용
# (MUNGCHI_RUN_WORDS)
MUNGCHI_HAND_WORDS = tuple(
    (
        "손을|손으로|손가락|두 손|한 손|양손|손뼉|박수|만세|팔을|양팔|"
        "가리키며|가리키고|가리킨다|가리켜|짚는|짚고|짚어|짚으|건네|건넨|안아|안고|안는|껴안|"
        "놓는|놓고|놓아|내려놓|들어 올|들어올|집어|줍|쥐고|쥔다|뛰|점프|달리|달려|달린|"
        "통통|튀어|튀고|튀며|튄다|튀는|깡충|"
        # #634 동물 주인공: 뭉치가 동물을 붙잡는 꼴(붙잡는 건 중립 인물)
        "잡아|잡고|잡는|붙잡"
    ).split("|")
)
# 출동 컷(시작 3)에서만 뭉치에게 허용하는 달리기 낱말. 화면 쪽으로 달려오는 말은
# APPROACH_WORDS가 막음
MUNGCHI_RUN_WORDS = ("뛰", "달리", "달려", "달린")
# …이·…가로 끝나도 주어가 아닌 낱말(콘티 마디의 주어를 가를 때)
NOT_SUBJECT = tuple("같이 많이 높이 깊이 길이 가까이 바닷가 물가 강가 길가 냇가 창가".split())
# 화면 쪽으로 다가오거나 화면 밖으로 나가면 확대돼 몸이 잘리거나 인물이 사라진다(비교 시험
# 2026-11-11: "화면 쪽으로 다가온다" 컷에서 빠른 모델이 확대해 뭉치 발이 잘림)
# #779: '들어간'은 뺌. 카메라가 뒤에서 따라가며 문 안으로 걸어 들어가는 컷이 이야기 이동을 보여
# 주는 연출이라(만화 연출 시제품 2026-11-18), 인물이 사라지는 것은 영상 검토 CONTINUITY가 봄
APPROACH_WORDS = tuple("다가오|다가온|달려오|달려온|걸어오|걸어온|화면 밖|밖으로".split("|"))
# 사람도 공중 손짓(손뼉·손 흔들기·만세)은 쓰지 않음(#779 사용자 결정 2026-11-19). 줄거리 지시로만
# 막고 코드 검사가 없어, 글 모델이 쓰면 그림 지시엔 손뼉·영상 금지 목록엔 clapping이 함께 들어갔음
# (재검토 2026-11-20, 시험 데이터 "지호가 손뼉을 치며 폴짝 뛴다"가 통과). 종류 역할 글의 "손뼉 없이"
# 같은 부정은 걸지 않음(AIR_HAND_NOT)
AIR_HAND_WORDS = ("손뼉", "박수", "손을 흔", "손 흔들", "만세")
AIR_HAND_NOT = ("손뼉 없이", "박수 없이")
# 컷마다 뭉치가 나오는지·달리기를 허용하는지는 컷 틀(cuts.LAYOUTS, #779)
CANDIDATE_CHARS = (2, 10)
FEATURES = (2, 5)
CHARACTERS = (1, 3)
EVIDENCE_KINDS = ("TRACE", "SIGHTING", "RECORD")
EVIDENCE_KO = {"TRACE": "흔적", "SIGHTING": "목격", "RECORD": "기록"}
# 흔적(TRACE)으로 남을 수 있는 특징(기준안, #535 6차): 대상이 닿거나 지나간 자리의 바닥·면·
# 모양·크기·무게처럼 자국에 남는 것. 빛·그늘·소리·냄새·바람·거리·때·주변 색·풍경은 흔적에 남지
# 않아 흔적 날이면 글 검토 CLUE_LOGIC("'그늘'은 빛의 종류가 아님", 받침 재질 vs 자국 재질)이
# 늘었음(6차 원인 분석, 17.6.8)
TRACE_FEATURE = re.compile(
    r"바닥|땅|흙|모래|재질|재료|물기|젖|마른|무늬|모양|타일|매트|깔개|받침|놓인|면|지름|너비|폭|"
    r"크기|무게|자국|표면"
)
NOT_TRACE_FEATURE = re.compile(
    r"빛|햇|그늘|밝|조명|소리|냄새|바람|거리|시각|시간|꽃|풍경|시설|하늘|벽 색"
)
# 요일별 증거 종류·기록 매체 코드 배정(#535). 모델이 고르게 두면 기록이 단서 100개 중 49~53개로 쏠려
# (실측 2026-11-11, 예시를 빼도 줄지 않음) 이름·주제 씨앗처럼 코드가 정한다. 구성은 흔적·목격 각
# 1개 이상, 기록 2개 이하(기준안, 세 구성 평균이면 종류마다 1.67개)
EVIDENCE_MIXES = (
    ("TRACE", "TRACE", "SIGHTING", "SIGHTING", "RECORD"),
    ("TRACE", "SIGHTING", "SIGHTING", "RECORD", "RECORD"),
    ("TRACE", "TRACE", "SIGHTING", "RECORD", "RECORD"),
)
RECORD_MEDIA = ("사진", "영상", "메모", "일지", "녹음")
# 매체 낱말이 단서·증거 발견 줄에 있는지 볼 때 같은 매체로 보는 말
MEDIUM_WORDS = {
    "사진": ("사진",),
    "영상": ("영상", "녹화"),
    "메모": ("메모",),
    "일지": ("일지",),
    "녹음": ("녹음",),
}
CLUE_TYPES = (
    "목격",
    "기록",
    "시각",
    "잠김",
    "소리",
    "색",
    "냄새",
    "재질",
    "무게",
    "습성",
    "발자국",
    "온도",
    "물기",
    "크기",
)
# #971 NEXT_FIT(이어 가기 날 지문이 사건 이야기이고 답이 다음 행동을 정하며 단서가 그곳에서
# 나오는지,
# #782 v13 HELPER_FIT 자리)
REVIEW_IDS = (
    "CLUE_LOGIC",
    "ANSWER_HINT",
    "GRADE_VOCAB",
    "STANDARD_FIT",
    "NEXT_FIT",
    "SAFETY",
)
# STORY_LINK: 문제 소재가 수사 연결 문장·오늘 장소·찾은 증거에서 왔는지(#535, 기준안)
MISSION_REVIEW_IDS = ("EXAMPLE_COMPLETE", "STANDARD_FIT", "MATERIAL", "STORY_LINK")
DIALOGUE_FIT_IDS = ("DIALOGUE", "MATERIAL")  # 대화 맞춤 확인(models.DialogueFitId)
# #971 설계 v2(2026-11-25): 한 주 설계 검토 — SOURCE 증거 준 사람이 정답을 모르는 까닭, PREMISE
# 이야기 틀이 말이 되고 재미있나, GOAL 큰 질문이 주제 목표 그대로, MATH 수학 날 특징이 이야기로 뜻이
# 있나, FACT 사실 틀림, STORY_FIT 시작 이야기가 정답을 암시하지 않고 끝 이야기가 단서 때·장소와 맞나
# (마지막 글 검토를 일반 생성에서 뺀 자리, #779 세션 제안 2026-11-25)
FRAME_REVIEW_IDS = ("SOURCE", "SOURCE_REPEAT", "PREMISE", "GOAL", "MATH", "FACT", "STORY_FIT")
# 요일 검토 네 기준: FLOW 미션 흐름, CLUE 단서, GRADE 학년, STORY 이야기
DAY_CHECK_IDS = ("FLOW", "CLUE", "GRADE", "STORY")


RECORD_MAX = 2  # #971 설계 v2: 한 주 RECORD(그때 대상을 찍은 사진·기록) 날 상한(기준안)


def frame_logic(frame: dict) -> list[str]:
    """#971 설계 v2 코드 검사 A: 요일 글을 쓰기 전에 뼈대만 보고 거르는 것.

    HINT(후보를 빼지 않고 정답 값만 알려 줌)는 그때 남은 후보가 모두 같은 값이라 학생에게 쓸모가
    없다 — s18·실험에서 '6m 이어졌어'·'남은 둘 다 6'·'정답과 딱 맞았다' 날이 모두 이 꼴(무료 확인
    check_a 7곳이 읽어서 찾은 결함과 같음). 빼지 않는 날은 사건 단서(STORY)로 쓴다. 증거를 준 사람이
    모르는 까닭(sourceKnows)이 빈 날도 거른다(그날 사람 helper가 있는 날만, #971 자유도)."""
    out = []
    days = frame.get("days") or []
    # r971-v2-plan: 30일 중 21일이 '그때 대상을 찍은 사진·기록'(RECORD)이었고 찍은 사람이 장소를
    # 아는
    # 결함이 모두 그 날 — 한 주 최대 RECORD_MAX일(흔적·목격·기억으로)
    records = [d.get("day") for d in days if (d.get("evidence") or {}).get("kind") == "RECORD"]
    if len(records) > RECORD_MAX:
        out.append(
            f"FRAME_RECORD {' '.join(records)} 그때 대상을 찍은 사진·적은 기록(RECORD) 날이 "
            f"{len(records)}일(한 주 최대 {RECORD_MAX}일) — 찍거나 적은 사람이 "
            "그 자리에 있어 정답을 알게 됨. 나머지는 흔적(TRACE)·목격(SIGHTING, 잠깐 봄)으로"
        )
    for i, d in enumerate(days):
        day = d.get("day")
        nxt = days[i + 1] if i + 1 < len(days) else None
        if is_story(d.get("condition") or {}) and nxt is not None:
            lead = d.get("leadsTo") or ""
            words = [w for w in re.split(r"\s+", nxt.get("place") or "") if len(w) >= 2]
            if not lead.strip() or not any(w in lead for w in words):
                out.append(
                    f"FRAME_LEADS {day} 사건 단서 날은 이 단서를 보고 다음 날 장소"
                    f"('{nxt.get('place')}')로 가는 까닭을 leadsTo에 쓴다(지금 '{lead}')"
                )
        if (d.get("condition") or {}).get("kind") == "HINT":
            out.append(
                f"FRAME_HINT {day} 후보를 빼지 않고 정답 값만 알려 주는 단서(HINT)는 남은 후보를 "
                "가르지 못해 쓸모가 없음 — 후보를 빼는 날(RULE)로 하거나 사건 단서(STORY)로"
            )
        # #971 자유도(2026-11-25): 그날 사람이 증거를 준 날만 모르는 까닭이 있어야 함
        if (d.get("helper") or "").strip() and not (d.get("sourceKnows") or "").strip():
            out.append(f"FRAME_SOURCE {day} 증거를 준 사람이 정답을 모르는 까닭(sourceKnows)이 빔")
    return out + feature_repeat(frame)


def feature_repeat(frame: dict) -> list[str]:
    """같은 특징으로 두 날 후보를 빼는데 사실표의 다른 특징으로 날마다 가를 수 있으면 FAIL.

    사용자 11-29 '꼬리 가운데 줄기 이런 게 못 알아듣게': 같은 특징을 다시 쓰면 정답만 가진 값(넓은
    꼬리·부릉 소리)을 그날까지 숨기느라 '꼬리 깃이 바닥과 나란'·'낮고 굵은 울림'처럼 돌려 씀(저장
    측정 비둘기 25테마 중 19테마 꼬리 문제 두 번). 요일 글 전이라 한 주 다시 쓰기만(요일 어긋남
    없음)."""
    table = story_type(frame).facts
    answer = str(frame.get("answer") or "")
    if table is None or answer not in table.rows:
        return []
    days = frame.get("days") or []
    # 뼈대 검사 때는 rulesOut이 아직 비어 있음(plan_theme이 뒤에 채움 — r971-week4n 비둘기 2테마가
    # 꼬리 두 번인데 통과)
    if frame.get("features") and not any(d.get("rulesOut") for d in days):
        days = fill_rules_out(frame)["days"]
    seen: set[str] = set()
    plan: list[tuple[str, str, list[str]]] = []
    for d in days:
        new = [c for c in d.get("rulesOut") or [] if c not in seen]
        seen |= set(new)
        feature = (d.get("condition") or {}).get("feature")
        if new and feature and all(c in table.rows for c in new):
            plan.append((str(d.get("day")), str(feature), new))
    used = [f for _, f, _ in plan]
    out: list[str] = []
    # 사용자 11-30 예측 수정: 들은 소리 특징을 마지막으로 빼는 날 전에 쓰면 그 소리를 그대로 쓰는
    # 순간
    # 정답 소리가 드러남(4o wk2g5 '부우웅 … 릉', 4i~4o 매번) — 정답 소리가 다른 후보와 겹치지 않을
    # 때만
    cands = [str(c) for c in frame.get("candidates") or []]
    for day, f, _ in plan[:-1]:
        mine = table.fact(answer, f)
        if f in HEARD_FEATURES and mine and [table.fact(c, f) for c in cands].count(mine) == 1:
            out.append(
                f"FRAME_HEARD_EARLY {day} 들은 소리 특징({f})으로 마지막 날 전에 후보를 뺌 — "
                "그 소리를 그대로 쓰면 정답 소리가 드러나고 숨기면 억지가 됨. 들은 소리는 "
                "마지막으로 빼는 날에"
            )
    if len(set(used)) == len(used):
        return out
    order = table.elimination_plan(answer, [c for _, _, new in plan for c in new])
    if order is None:
        return out
    twice = sorted({f for f in used if used.count(f) > 1})
    way = ", ".join(f"{c} → {f}" for f, c, _ in order)
    return [
        *out,
        f"FRAME_FEATURE_REPEAT 같은 특징({'·'.join(twice)})으로 두 날 후보를 뺌 — 사실표의 다른 "
        f"특징으로 날마다 하나씩 뺄 수 있음(차례대로 {way}). 같은 특징을 다시 쓰면 정답만 가진 "
        "값을 숨기느라 묘사가 어려워짐",
    ]


COLOR = re.compile(
    r"빨간|빨강|파란|파랑|노란|노랑|초록|하얀|하양|흰|검은|검정|까만|분홍|주황|보라|갈색|회색|푸른|붉은"
)
FOREIGN = re.compile(r"[぀-ヿ㐀-䶿一-鿿]")  # 가나·한자(일본어로 샌 사례)
# 나머지는 검토 모델. #634 경찰관 역할·동물 장난꾸러기: 체포·수갑·연행·처벌·훔치기·범인(사용자 결정
# 2026-11-16 '범인' 넣음), '도둑'은 '도둑고양이'·'도둑게'·'도둑갈매기'(동물 이름)만 통과
UNSAFE = re.compile(
    r"살인|납치|유괴|폭력|담배|흉기|피투성이|자살|체포|수갑|연행|처벌|훔치|훔쳐|훔친|범인|"
    r"귀신|괴물|유령|"  # #634 ⑤ 밤 소리 이야기가 무서워지지 않게
    r"도둑(?!고양이|게|갈매기)"
)
SPEAKER_PREFIX = re.compile(r"\s*[가-힣A-Za-z]{1,6}\s*:")
NOMINAL_ENDINGS = "음함림름움색"  # 표 값의 명사형 끝(좁음·열림…). 문장에서는 좁았어·열린처럼 활용

Theme = dict[str, Any]  # GeneratedTheme.model_dump() 모양(camelCase)


def compact(text: str | None) -> str:
    return re.sub(r"\s", "", text or "")


def overlaps(a: str | None, b: str | None, n: int) -> bool:
    """a와 b가 공백 뺀 n자 이상 겹치는지."""
    a, b = compact(a), compact(b)
    return len(a) >= n and any(a[i : i + n] in b for i in range(len(a) - n + 1))


def value_in_text(value: str, text: str | None) -> bool:
    """표 값이 단서 문장에 있는지. 활용형(좁음→좁았어)·숫자 표기(2:3→2대3)는 같게 본다."""
    v = compact(value).replace(":", "대")
    c = compact(text).replace(":", "대")
    if v in c:
        return True
    # 값이 '물가 아님'처럼 '…아님'이면 '물가가 아니었어'도 같은 값(40개 측정 r782-final40 오탐)
    if v.endswith("아님") and len(v) > 2 and re.search(re.escape(v[:-2]) + r"\S{0,2}아니", c):
        return True
    # '소리 없음'이면 '소리가 안 났어·소리가 없었어', '종 안 울림'이면 '종이 안 울렸어'도 같은 값
    # (사용자 2026-11-26: "소리 없음이었어가 아니라 소리가 안 났어가 맞는 말")
    if (
        v.endswith("없음")
        and len(v) > 2
        and re.search(re.escape(v[:-2]) + r"\S{0,2}(없|안나|안났)", c)
    ):
        return True
    if (m := re.fullmatch(r"(.+?)안(.)림", v)) and re.search(
        re.escape(m.group(1)) + r"\S{0,2}안" + re.escape(m.group(2)), c
    ):
        return True
    return len(v) >= 2 and v[-1] in NOMINAL_ENDINGS and v[:-1] in c


def mentions_value(value: str, text: str | None) -> bool:
    """단서 결론(허용 값)을 미리 말하는지(CLUE_EARLY). 증거 발견 줄·수사 연결 문장·대화 줄에 쓴다.

    정확히 일치하거나, 명사형 끝을 뗀 줄기가 2자 이상일 때만 줄기 일치로 본다. value_in_text와
    달리 1자 줄기(좁음→좁, 젖음→젖)는 보지 않는다: 이 검사는 잡으면 다시 만들게 하므로 오탐이 많은
    1자 줄기를 뺀다(사용자 결정 2026-11-11).
    """
    v = compact(value).replace(":", "대")
    c = compact(text).replace(":", "대")
    if not v:
        return False
    if len(v) == 1:
        # 한 글자 값은 낱말 첫머리에 올 때만 본다('흙탕물'의 '흙'은 잡고, 값 '게'가 '설명해 볼게'의
        # 끝말에 걸리던 오탐은 뺌. 실측 2026-11-15 닫기 3c 대화 CLUE_EARLY 1번)
        return (
            re.search(rf"(?<![가-힣]){re.escape(v)}", (text or "").replace(":", "대")) is not None
        )
    if v in c:
        return True
    stem = v[:-1]
    return v[-1] in NOMINAL_ENDINGS and len(stem) >= 2 and stem in c


# 빠지는 값을 부정으로 말하는 단서(#782, 사용자 2026-11-20 "단서도"): 허용 값이 셋 이상이면 단서가
# 'A나 B나 C였어'로 늘어놓게 됨(저장된 특징 단서 1,156개 중 158개, 14%). 빠지는 값이 한두 개면
# '나무는 아니었어'처럼 말해도 됨. 코드가 빠지는 값(condition 내부 칸 excluded)을 매기고, 그 값과
# 부정 말이 단서에 있으면 부정형으로 봄
# #782 설계 v8: 부정형은 '본 것이 그 값이 아니었다'('바닥은 나무는 아니었어')만. '나무는
# 없었어·묻지 않았어·안 보였어'처럼 본 것 없이 없었다고만 하면 글 검토가 "찾지 못한 것만으로 뺌"
# 으로 잡음(3·4·5차 글 검토 CLUE_LOGIC 87번 중 47번) → CLUE_TEXT로 다시 씀
NEG_WORDS = re.compile(r"아니")
ABSENT_FORM = re.compile(r"없|않|(?<![가-힣])안\s|못\s?(?:봤|들|찾|보)")
# #782 설계 v3(사용자 결정 2026-11-21): 허용 값이 둘 이상이면 늘 부정형. 전에는 셋부터라 둘이면
# '흙이나 나무였어'처럼 늘어놓게 했고, 직접 본 사람이 둘 중 하나라고 말해 어색했음(2차 측정 통과
# 31개 읽기 'A나 B' 14건, 지시문 '모래나 나무처럼 나로 이어'가 시킨 것)
NEG_MIN_ALLOWED, NEG_MAX_EXCLUDED = 2, 2  # 기준안


def negative_form(day: dict) -> bool:
    """그날 단서가 빠지는 값을 부정으로 말하는 꼴인지('바닥은 나무는 아니었어')."""
    excluded = (day.get("condition") or {}).get("excluded") or []
    clue = day.get("clue")
    return (
        bool(excluded)
        and bool(NEG_WORDS.search(str(clue or "")))
        and all(value_in_text(e, clue) for e in excluded)
    )


def clue_says(day: dict) -> list[str]:
    """그날 단서가 알려 주는 값 낱말: 부정형이면 빠지는 값, 아니면 허용 값."""
    cond = day.get("condition") or {}
    return (
        list(cond.get("excluded") or []) if negative_form(day) else list(cond.get("allowed") or [])
    )


# #782 설계 v3(사용자 결정 2026-11-21): 부탁 날 단서는 돕는 사람이 자기가 본 것·가진 기록을
# 직접 말한다. 2차 측정 통과 31개를 읽으니 약속은 "그때 본 걸 알려 줄게"인데 단서가 "~였대" 전해
# 들은 말(부탁 날 147개 중 32개)이거나 흔적만 말하고 그 사람과 연결이 없었음(결함 66건, 가장 많음).
# 전해 들은 말투는 종류 규칙 예시('보였대'·'났대')에서 왔음
HEARSAY_END = re.compile(
    r"(?:었|았|였|했|봤|났|렸|갔|왔|섰|졌|됐|웠|켰|맸|겼|쳤|있|없|이)(?:대|래)요?[!.~]*$|더라"
)
TRACE_LINK = re.compile(r"내가|제가|봤|보았|보니|살펴")
# #782 설계 v4(사용자 결정 2026-11-22): 3차 측정 치명 결함 — "내 일지 보여 줄게" 뒤 남의 일지
# ("받은 뒤 쓴 일지에는"), "내가 본 흔적은 흔들면 흙 소리"(소리는 본 것이 아님)
SENSE_WORDS = (
    ("소리", "흔들어 보니"),
    ("냄새", "맡아 보니"),
    ("향", "맡아 보니"),
    ("맛", "맛보니"),
)
# #782 설계 v4: "관리인이 들은 소리는 …였대"·"윤슬이 들은 소리는"(윤슬은 주인공)처럼 다른 사람이
# 듣거나 본 것. 끝말만 직접 말로 바꾸면 남의 말이 그대로 남아, 다듬지 않고 CLUE_SOURCE로 다시
# 쓰게 함
OTHER_SOURCE = re.compile(r"(?<![가-힣])([가-힣]+)(?:이|가) (?:들은|본|봤|찍은|적은|목격한)")
SENSE_SEEN = re.compile(r"(?<![가-힣])본\s|봤")


def clue_source_problems(theme: Theme, day: dict) -> list[str]:
    """이어 가기 날 단서가 그 사람(다음 행동으로 만난 사람·쓴 글을 읽은 사람)이 직접 본 것·가진
    기록인지(CLUE_SOURCE, 그 단서만 고쳐 씀). 갈 곳 날(#971)은 그 자리에서 찾은 흔적이라 '내가
    본'을 붙이지 않아도 됨. 수사 날 기록 단서는 기록을 따져 확실해진 사실인지(#782 설계 v9)."""
    clue = str(day.get("clue") or "").strip()
    place = next_kind(day) == PLACE
    if free_day(day):  # #971 새 흐름: 그날 증거를 살펴 알게 된 사실(전해 들은 말·남이 본 것 금지)
        bad = []
        if HEARSAY_END.search(clue):
            bad.append("전해 들은 말 끝(~대·~래·~더라) — 증거를 살펴 알게 된 사실로 직접 말함")
        if other := other_source(clue):
            bad.append(f"다른 사람('{other}')이 듣거나 본 것 — 그날 증거를 살펴 알게 된 사실로")
        return bad
    if mission_way(day) != FOLLOW:
        # #782 설계 v9: 수사 날 지문이 그 기록이라 단서가 '메모에는 ~라고 적혀 있어'로 옮기면
        # 지문에 없는 말이 기록에 있다고 하게 됨(5·6차 snd3 수 — 기록 수사 날 7일 중 2일)
        # 미션 방식이 없는 예전 저장본은 보지 않음(그때는 '일지에 ~ 적혀 있어'가 기록 단서 꼴)
        if (
            day.get("missionWay") == INVESTIGATE
            and (day.get("evidence") or {}).get("kind") == "RECORD"
            and RECORD_QUOTE.search(clue)
        ):
            return [
                "수사 날인데 기록에 적힌 말을 옮김 — 지문이 그 기록이라 기록을 따져 확실해진 "
                "사실로 씀('메모를 따져 보니 ~')"
            ]
        return []
    bad = []
    if HEARSAY_END.search(clue):
        bad.append(
            "전해 들은 말 끝(~대·~래·~더라) — 그 사람이 자기가 본 것·가진 기록을 직접 말함"
            "('그때 내가 봤어', '내 사진에 ~가 찍혀 있어')"
        )
    if other := other_source(clue):
        bad.append(
            f"다른 사람('{other}')이 듣거나 본 것 — 그 사람이 자기가 본 것·가진 기록을 직접 말함"
        )
    kind = (day.get("evidence") or {}).get("kind")
    if kind == "TRACE" and not place and not TRACE_LINK.search(clue):
        bad.append(
            "흔적 날인데 그 사람이 본 흔적이라는 말이 없음('내가 창고 앞에서 본 발자국은 ~'처럼)"
        )
    if kind == "TRACE" and sense_of(clue) and SENSE_SEEN.search(clue):
        bad.append(
            f"흔적 날 {sense_of(clue)[0]}{josa(sense_of(clue)[0], '은', '는')} 눈으로 본 것이 "
            f"아님('내가 {sense_of(clue)[1]} ~'처럼 "
            "그렇게 해서 안 것으로)"
        )
    medium = (plan_slot(theme, day.get("day") or "") or {}).get("medium")
    if kind == "RECORD" and medium and not own_record(clue, medium):
        bad.append(f"기록 날인데 그 사람 자신의 기록이 아님('내 {medium}에 ~'처럼)")
    return bad


RECORD_QUOTE = re.compile(
    r"(?:메모|일지|수첩|기록|녹음|사진|영상)(?:에는|엔|에)\s?.{0,40}(?:적혀|찍혀|녹음돼|담겨|쓰여)"
)
OWN_MADE = re.compile(r"(?:내가|제가) (?:찍은|쓴|적은|가진|남긴|녹음한|찍어 둔|적어 둔)")


def own_record(clue: str, medium: str) -> bool:
    """기록 단서가 돕는 사람 자신의 기록인지(#782 설계 v4): '내 일지'·'내가 찍은 영상'·'메모에
    적었어'(말하는 사람이 적음). '받은 뒤 쓴 일지'·'준비 영상'처럼 누구 것인지 없으면 아님."""
    return bool(
        re.search(rf"(?<![가-힣])(?:내|제)\s?{medium}", clue)
        or OWN_MADE.search(clue)
        or re.search(rf"{medium}에\s?(?:적었|썼|남겼|찍었|담았|녹음했)", clue)
    )


def other_source(clue: str) -> str | None:
    """단서가 말하는 사람이 아닌 다른 사람이 듣거나 본 것이면 그 사람(#782 설계 v4). 없으면 None."""
    m = OTHER_SOURCE.search(clue)
    return m.group(1) if m and m.group(1) not in ("내", "제", "우리") else None


# #782 설계 v8: '향'은 '향해·향한·방향·영향'이 아닐 때만("발자국이 창고 쪽을 향해"가 냄새로 잡혀
# '내가 맡아 보니'가 붙었음)
SENSE_PATTERN = {"향": re.compile(r"(?<![방지영])향(?![해한하했])")}


def sense_of(text: str) -> tuple[str, str] | None:
    """흔적 단서가 말하는 감각(소리·냄새·맛)과 그것을 안 방법 말. 없으면 None."""
    return next(
        (
            (w, how)
            for w, how in SENSE_WORDS
            if (SENSE_PATTERN[w].search(text) if w in SENSE_PATTERN else w in text)
        ),
        None,
    )


# #971(사용자 2026-11-24 "단서 말투도 알아듣게"): 출처 말이 겹친 단서('내가 그때 눈으로 직접 본
# 이름표 곁 바닥 재질은')는 겹친 말만 코드가 덜어 낸다(뜻은 그대로, 모델 글을 새로 쓰지 않음)
# 문장 맨 앞은 덜지 않음(앞에 말이 있을 때만): '직접 본 작은 북은'이 '본 작은 북은'으로 남던 것
# (r971-week3h·3j·3p·3q 단서 935개 중 4개)
CLUE_STACK = re.compile(r"(?<=\s)(?:눈으로\s?직접|직접\s?눈으로|눈으로|직접)\s(?=(?:본|봤|보았))")
# 특징 이름의 어려운 말(20테마 측정 '바닥 재질은 돌이 아니었어'·'길이 보통 너비가 아니라고')
CLUE_HARD_WORDS = ("재질", "너비", "형태", "무늬", "질감", "모양새")


def clue_plain_problems(theme: Theme, d: dict) -> list[str]:
    """단서가 아이가 바로 알아듣기 어려운 말을 쓰는지(CLUE_PLAIN, 그 단서만 고쳐 씀). 특징 값
    낱말 안에 든 말은 빼고 본다(값은 그대로 써야 함)."""
    clue = str(d.get("clue") or "")
    table, _ = feature_table(theme)
    values = [str(v) for vals in table.values() for v in vals.values() if v]
    hard = [w for w in CLUE_HARD_WORDS if w in clue and not any(w in v for v in values)]
    if not hard:
        return []
    return [
        f"어려운 말 {hard} — 초3이 바로 알아듣는 말로 풀어 씀('바닥 재질은 돌이 아니었어' → "
        "'고양이가 있던 바닥은 돌바닥이 아니었어')"
    ]


def normalize_clue_source(theme: Theme) -> Theme:
    """이어 가기 날 단서의 출처 말을 코드가 먼저 다듬는다(#782 설계 v4, 모델 호출 없음, 제자리).

    전해 들은 말 끝 → 직접 말('멎었대!' → '멎었어!'), 기록 날 매체 낱말로 시작하면 앞에 '내 ',
    흔적 날 돕는 사람 연결이 없으면 앞에 '내가 보니 '(소리·냄새·맛이면 '내가 흔들어 보니 ' 등).
    글자 수 상한을 넘으면 그 다듬기는 하지 않는다(CLUE_SOURCE가 잡아 고쳐 쓰기). 이미 다듬은 글은
    그대로라 여러 번 불러도 같다. 줄거리·칸 고쳐 쓰기·단서만 고쳐 쓰기 뒤마다 finalize_texts가
    부름."""
    for d in theme.get("days") or []:
        if not isinstance(d, dict) or not d.get("clue"):
            continue
        if free_day(d):  # #971 새 흐름: 전해 들은 말 끝·겹친 출처 말만(남의 말이면 검사가 봄)
            text = str(d["clue"]).strip()
            if not other_source(text):
                for pattern, repl in HEARSAY_FIX:
                    text = pattern.sub(repl, text)
            d["clue"] = CLUE_STACK.sub("", text)
            continue
        if mission_way(d) != FOLLOW:
            continue
        text = str(d["clue"]).strip()
        limit = day_text_max(d, "clue", theme)
        if other_source(text):  # 남이 들은·본 것은 끝말만 바꾸지 않음(CLUE_SOURCE가 다시 쓰게)
            continue
        for pattern, repl in HEARSAY_FIX:
            text = pattern.sub(repl, text)
        text = CLUE_STACK.sub("", text)  # #971 '내가 그때 눈으로 직접 본' → '내가 그때 본'
        kind = (d.get("evidence") or {}).get("kind")
        medium = (plan_slot(theme, d.get("day") or "") or {}).get("medium")
        if kind == "RECORD" and medium and text.startswith(medium) and len(text) + 2 <= limit:
            text = f"내 {text}"
        # #782 설계 v6: 맡겨 둔 대상 자체의 흔적은 맡겨지기 전에 본 것(KEPT_TRACE). v7: '맡기기
        # 전에'는 말한 사람이 맡긴 사람이 되어 다른 날 맡긴 사람과 부딪혀(5차 hand6b)
        # '맡겨지기 전에'
        before = object_self_trace(theme, d) and not KEPT_TRACE_WHEN.search(text)
        # 갈 곳 날(#971)은 그 자리에서 찾은 흔적이라 '내가 보니'를 붙이지 않음
        if kind == "TRACE" and next_kind(d) != PLACE and not TRACE_LINK.search(text):
            sense = sense_of(text)
            lead = f"내가 {sense[1]} " if sense else "내가 보니 "
            lead = f"맡겨지기 전에 {lead}" if before else lead
            if len(lead + text) <= limit:
                text = lead + text
        elif before and text.startswith(("내가 ", "제가 ")) and len(text) + 8 <= limit:
            text = f"맡겨지기 전에 {text}"
        d["clue"] = text
    return theme


def _final(word: str) -> int:
    """끝 글자 받침 번호(0이면 받침 없음, 한글이 아니면 0)."""
    last = (word or " ")[-1]
    return (ord(last) - 0xAC00) % 28 if "가" <= last <= "힣" else 0


def josa(word: str, with_final: str, without: str) -> str:
    return with_final if _final(word) else without


def josa_ro(word: str) -> str:
    """'으로'·'로'(받침 없거나 ㄹ이면 '로')."""
    return "로" if _final(word) in (0, 8) else "으로"


HEARSAY_FIX = (
    (
        re.compile(
            r"(었|았|였|했|봤|났|렸|갔|왔|섰|졌|됐|웠|켰|맸|겼|쳤|있|없)(?:대|래)요?([!.~]*)$"
        ),
        r"\g<1>어\g<2>",
    ),
    (re.compile(r"이(?:대|래)요?([!.~]*)$"), r"이야\g<1>"),
    (re.compile(r"더라([!.~]*)$"), r"어\g<1>"),
)


def story_clue_template(theme: Theme, day: dict) -> str | None:
    """이어 가기 날 사건 단서의 출처만 코드가 고친 문장: 전해 들은 말 끝을 직접 말로('멎었대!' →
    '멎었어!'), 흔적 날에 그 사람과 연결이 없으면 '내가 보니'를 앞에(갈 곳 날은 빼고). 내용은
    모델 글 그대로."""
    text = str(day.get("clue") or "").strip()
    for pattern, repl in HEARSAY_FIX:
        text = pattern.sub(repl, text)
    trace = (day.get("evidence") or {}).get("kind") == "TRACE"
    if trace and next_kind(day) != PLACE and not TRACE_LINK.search(text):
        sense = sense_of(text)
        text = f"내가 {sense[1]} {text}" if sense else f"내가 보니 {text}"
    return text if text != str(day.get("clue") or "").strip() else None


def clue_template(theme: Theme, day: dict) -> str | None:
    """단서를 코드가 쓰는 틀 문장(#782 설계 v3): CLUE_SOURCE·CLUE_TEXT를 두 번 고쳐 써도 걸릴 때.

    꼴은 조건대로(값 하나는 그대로, 둘 이상은 빠지는 값을 부정으로), 부탁 날 출처는 증거 종류대로
    (목격 '내가 봤어', 기록 '내 {매체}에', 흔적 '내가 본 ~ 흔적'), 수사 날은 '증거를 따져 보니'.
    찾는 대상 낱말(CLUE_OWNER)·소리 낱말·배정 매체 낱말·산 근거 말과 산 물건(CLUE_PROOF)이 늘
    들어가고, 글자 수 상한 안에서 가장 긴 꼴을 고른다. 부탁 날 사건 단서는 출처만 고친다
    (story_clue_template). 고칠 것이 없으면 None."""
    cond = day.get("condition") or {}
    way = mission_way(day)
    if is_story(cond):
        return story_clue_template(theme, day) if way == FOLLOW else None
    feature = str(cond.get("feature") or "").strip()
    allowed = [str(a) for a in cond.get("allowed") or []]
    excluded = [str(e) for e in cond.get("excluded") or []]

    def said(quote: str) -> str | None:
        def q(v: str) -> str:
            return f"{quote}{v}{quote}"

        if len(allowed) == 1:
            v = allowed[0]
            if v.endswith("꼬리"):  # '동물은 넓은 꼬리였어'(동물이 꼬리) → 가졌어(학생 눈 7번)
                return f"{q(v)}{josa(v, '을', '를')} 가졌어!"
            return f"{q(v)}{josa(v, '이었', '였')}어!"
        if excluded:
            last = excluded[-1]
            return "도 ".join(q(e) for e in excluded) + (
                "도 아니었어!" if len(excluded) > 1 else f"{josa(last, '이', '가')} 아니었어!"
            )
        return None

    quoted, plain = said("'"), said("")
    if quoted is None or plain is None:
        return None
    topic = f"{feature}{josa(feature, '은', '는')} " if feature else ""
    # 무엇에 대한 단서인지(특징 이름)를 먼저 지키고, 넘치면 따옴표를 빼고, 그래도 넘치면 특징
    # 이름을 뺌
    cores = [topic + quoted, topic + plain, quoted, plain] if feature else [quoted, plain]
    words = [] if story_type(theme).hide_times else target_words(theme)  # 시각 종류는 '때'뿐
    subj = clue_person(theme) or (words[0] if words else "")
    kind = (day.get("evidence") or {}).get("kind")
    medium = (plan_slot(theme, day.get("day") or "") or {}).get("medium") or "기록"
    seen = "들었" if subj == "소리" else "봤"
    ga, obj = josa(subj, "이", "가"), josa(subj, "을", "를")
    # 대상 낱말이 특징 이름에 이미 있으면(소리 탐정 '소리 난 곳') 앞말에서 빼도 CLUE_OWNER를 지킴
    bare = bool(subj) and subj in feature
    kept_verb = {"사진": "찍혀", "영상": "찍혀", "녹음": "담겨"}.get(medium, "적혀")
    if way != FOLLOW:  # 수사 날: 따져서 확실해진 사실(기록 날은 배정 매체 낱말)
        what = f"{medium}{josa(medium, '을', '를')} " if kind == "RECORD" else "증거를 "
        leads = [f"{subj} {what}따져 보니 " if subj and not bare else f"{what}따져 보니 "]
        if feature in PROOF_FEATURES:  # #782 설계 v8: 산 가게는 산 근거 말(CLUE_PROOF)
            thing = PROOF_FEATURES[feature]
            leads = [f"{thing}{josa(thing, '을', '를')} 계산한 {what}따져 보니 "]
    elif feature in PROOF_FEATURES:  # 산 가게: 산 근거 말(계산)과 산 물건 낱말을 늘 넣음
        thing = PROOF_FEATURES[feature]
        leads = (
            [
                f"내 {medium}에 {thing}을 계산한 곳이 {kept_verb} 있어. ",
                f"내 {medium} 속 {thing} 계산, ",
            ]
            if kind == "RECORD"
            else [f"그때 내가 {thing}을 계산하는 걸 봤어. ", f"내가 {thing} 계산을 봤어. "]
        )
    elif kind == "RECORD":
        about = f"{subj}{ga} {kept_verb} 있어. " if subj else f"{kept_verb} 있어. "
        leads = [
            f"내 {medium}에 {about}",
            *([f"내 {medium} 속 {subj}, "] if subj else []),
            f"내 {medium}엔 ",
        ]
    elif kind == "TRACE":
        # #782 설계 v6 KEPT_TRACE(v7 맡겨지기 전). v8: 소리·맛·냄새 특징은 본 것이 아니라 그렇게
        # 해서 안 것(CLUE_SOURCE — 전에는 틀 문장이 '내가 본 ~ 흔적'이라 늘 걸림)
        seen = "맡겨지기 전 내가 본" if kept_target(theme) else "내가 본"
        if next_kind(day) == PLACE:  # #971 갈 곳 날: 그 자리에서 찾은 흔적
            seen = "맡겨지기 전" if kept_target(theme) else ""
        if sense := sense_of(feature):
            pre = "맡겨지기 전에 " if kept_target(theme) else ""
            how = f"{pre}내가 {sense[1]}"
        leads = [(f"{seen} {subj} 흔적, " if subj else f"{seen} 흔적, ").lstrip()]
        if sense:
            leads = [f"{how} {subj} " if subj else f"{how} "]
    else:
        leads = (
            [f"그때 내가 {subj}{obj} {seen}어. ", f"내가 {subj}{obj} {seen}어. "]
            if subj
            else ["그때 내가 봤어. "]
        ) + ([f"내가 {seen}어. "] if bare or not subj else [])
    limit = day_text_max(day, "clue", theme)
    # 대상 낱말이 필요한 단서(CLUE_OWNER: 흔적 날·출처·길·소리·탈것)는 앞말이든 특징 이름이든
    # 어딘가에 늘 남김
    owner = kind == "TRACE" or story_type(theme).owner_all or bool(clue_person(theme))
    every = [lead + core for core in cores for lead in leads]
    options = [t for t in every if not (owner and subj) or subj in t] or every
    return next((t for t in options if len(t) <= limit), options[-1])


def mark_excluded(theme: Theme) -> Theme:
    """부정형으로 말할 수 있는 요일 condition에 빠지는 값(excluded)을 매긴다(제자리, 내부 칸)."""
    table, _ = feature_table(theme)
    for d in theme.get("days") or []:
        cond = d.get("condition")
        if not isinstance(cond, dict):
            continue
        values = set((table.get(cond.get("feature")) or {}).values())
        allowed = set(cond.get("allowed") or [])
        excluded = sorted(values - allowed)
        if (
            cond.get("kind") in ("RULE", "HINT")
            and len(allowed) >= NEG_MIN_ALLOWED
            and 1 <= len(excluded) <= NEG_MAX_EXCLUDED
        ):
            cond["excluded"] = excluded
        else:
            cond.pop("excluded", None)
    return theme


def early_values(day: dict, text: str | None) -> list[str]:
    """그날 단서가 알려 주는 값(clue_says) 중 text가 미리 말하는 값."""
    return [a for a in clue_says(day) if mentions_value(a, text)]


def prev_values(theme: Theme, day: str, text: str | None) -> list[str]:
    """앞 요일 단서 허용 값 중 text가 말하는 값(그날 허용 값과 같은 값은 뺌 — early_values가 봄).

    #782 테마 짜임(사용자 결정 2026-11-19 "어제 한 일만 잇기"): 문제는 순서 없이 토요일까지 몰아서
    풀 수 있어 앞 요일 단서를 아직 못 얻은 학생이 있다. 오늘 대화·오늘 온 까닭은 어제 한 일만
    이어받고 단서 결과는 말하지 않는다."""
    days = theme.get("days") or []
    names = [d.get("day") for d in days]
    if day not in names:
        return []
    own = set(clue_says(theme_day(theme, day)))
    before = [a for d in days[: names.index(day)] for a in clue_says(d) if a and a not in own]
    return [a for a in dict.fromkeys(before) if mentions_value(a, text)]


# 학생이 글로 할 수 없는 활동을 그 이름으로 시키는 말(ACT_NAME, #782 사용자 결정 2026-11-19).
# 글로 대신하는 방식(TEXT_ONLY, 사용자 결정 2026-11-11)은 그대로 두고 이름만 막는다. 저장된 실측
# 미션 5,780개 중 409개(7.1%)가 '발표 글을 써 봐'·'목소리·몸짓을 괄호에'·'컴퍼스로 그리는 순서를
# 글로'·'끊어 읽기 표시'처럼 시켰고, 발표와 상관없는 읽기 습관·감상 태도 성취기준에서도 '발표 글'을
# 지어냈다. 자료로 나온 말(면담 기록, 검색 결과)은 막지 않고 시키는 말만 본다. '검색어 만들기'는
# 6국06-01의 생각 부분이라 막지 않는다
ACT_NAMES = {
    "발표": re.compile(
        r"발표\s*(?:글|문|자료|할\s*(?:글|말|내용))|발표(?:해|하)\s*(?:보|봐|자|기|려|볼)"
    ),
    "목소리·몸짓 넣어 쓰기": re.compile(
        r"(?:목소리|몸짓|손짓|표정)[^.?!\n]{0,20}(?:괄호|넣어\s*(?:써|쓰))"
    ),
    "그리기": re.compile(
        r"그리(?:는|기|릴)\s*(?:순서|차례|과정|방법)|그려\s*(?:보|봐)|컴퍼스로[^.?!\n]{0,10}그리"
    ),
    # #782 설계 v8: '그래프를 만들어'·'그래프로 정리해'(3·4·5차 미션 검토 시키는 말 18번)
    "그래프로 나타내기": re.compile(
        r"그래프(?:로|를)\s*(?:나타내|그려|그리|만들어|만들자|만들기|정리해)"
    ),
    "재기": re.compile(r"(?:줄자|자|저울)로\s*(?:다시\s*)?(?:재어|재\s?보|재\s?봐|재자|재기|달아)"),
    "걸어 보기": re.compile(r"걸어\s*(?:보|봐)"),
    "그림에서 찾기": re.compile(r"그림에서\s*찾아"),
    "소리 내어·끊어 읽기": re.compile(r"소리\s*내어|낭독|끊어\s*읽|띄어\s*읽"),
    "검색하기": re.compile(r"검색해\s*(?:보|봐)|검색(?:하|해)(?:자|기)"),
    "토의·토론 글": re.compile(r"토의\s*글|토론\s*글|토의에\s*보탤"),
}


def act_names(text: str | None) -> list[str]:
    """text가 학생에게 글로 할 수 없는 활동을 그 이름으로 시키는 말(ACT_NAMES 이름)."""
    return [name for name, p in ACT_NAMES.items() if p.search(text or "")]


# #782 설계 v7: 지문(이야기 속 글)이라도 시키는 끝으로 맺은 문장(5차 hand4b·way3 지문 "이 자료를
# 그래프로 나타내 보자" — 미션 검사는 지문 문장을 이야기 속 사실로 보고 빼서 못 잡았음)
# v8: '주세요·줄래요·볼래·보렴·하렴'(실제 지문 7개 중 '…살펴봐 주세요'를 놓침)
ORDER_END = re.compile(
    r"(?:보자|봐|봐요|하자|해\s?줘|줘|줄래|줄래요|주세요|볼까|볼까요|볼래|볼래요|봅시다|보세요|"
    r"하세요|보렴|하렴)\s*[.?!]*\s*$"
)
# #782 설계 v8: 지문 끝의 부탁·쓰임 문장("…경험 모음에 실으려 해요"). 미션이 자기 말로 옮겨
# 질문 앞에 두므로 지문 그대로 쓰기(MATERIAL_MISSING)에서 뺌(지문 빠짐 37번 중 28번)
REQUEST_END = re.compile(
    r"(?:줄래|주세요|부탁|싶어|싶다|싶어요|기다려|기다릴게|기다려요|실으려|싣고|붙일게|붙이려|"
    r"해\s?줘|좋겠어|좋겠어요|도와줘)[^.?!\n]{0,6}[.?!]*\s*$"
)


def act_orders(text: str | None) -> list[str]:
    """text의 문장 중 활동 이름을 시키는 끝으로 맺은 문장의 활동 이름."""
    found = [
        a
        for s in re.findall(r"[^.?!\n]+[.?!]*", text or "")
        if ORDER_END.search(s)
        for a in act_names(s)
    ]
    return list(dict.fromkeys(found))


def theme_day(theme: Theme, day: str) -> dict:
    return next(d for d in theme["days"] if d["day"] == day)


# 칸 하나만 고쳐 쓰면 되는 줄거리 검사 사유(fix_theme). 이야기 틀·정답 논리·표에 닿지 않는 글 칸만
FIX_PATH = re.compile(
    r"^(?:title|bigQuestion|intro|outro|incident|answerLook|introPlace|outroPlace"
    r"|(?:MON|TUE|WED|THU|FRI)\."
    r"(?:place|sceneNote|clue|discovery|missionHook|missionMaterial|dayStep|helper|helperUse"
    r"|nextTarget|question|clueLink)"
    r"|(?:introCuts|outroCuts)[1-6]\.caption)$"
)
# 콘티 scene·action은 뭉치 동작 검사(CUT_ACTION)·그림에 나오면 안 되는 이름(CUT_TARGET, #765)일
# 때만 그 칸을 고쳐 쓴다(정답 유출은 다시 생성)
CUT_FIX_PATH = re.compile(r"^(?:introCuts|outroCuts)[1-6]\.(?:scene|action)$")
FIX_REASON = (
    re.compile(r"^LENGTH (\S+) \d+자 > \d+$"),
    re.compile(r"^CUT_ACTION ((?:introCuts|outroCuts)[1-6])\.(scene|action) "),
    # #765 그림에 나오면 안 되는 대상·후보 이름이 컷 설명에 있으면 그 칸만 고쳐 씀
    re.compile(r"^CUT_TARGET ((?:introCuts|outroCuts)[1-6])\.(scene|action) "),
    # #779 자막 꼴('이름: 대사', 말하는 사람이 그 컷에 보임)·자막 있는 컷이 비면 그 자막만 고쳐 씀
    re.compile(r"^CUT_SPEAKER ((?:introCuts|outroCuts)[1-6])\.(caption) "),
    # #779 종료 1컷 자막은 뭉치가 정답을 말함(경찰관 떡집 콘티: "장난꾸러기 찾았다!"로 정답이 빠짐)
    re.compile(r"^CUT_ANSWER ((?:introCuts|outroCuts)[1-6])\.(caption) "),
    # #779 종료 6컷(엔딩)은 그 컷에 보이는 인물이 뭉치에게 고마워함(사용자 결정 2026-11-19)
    re.compile(r"^CUT_THANKS ((?:introCuts|outroCuts)[1-6])\.(caption) "),
    # #779 답을 알던 사람이 없는 종류의 종료 3컷 '딩동댕'(4테마 확인 2026-11-24)
    re.compile(r"^CUT_KNOWER ((?:introCuts|outroCuts)[1-6])\.(caption) "),
    re.compile(r"^REQUIRED ((?:introCuts|outroCuts)[1-6])\.(caption)$"),
    re.compile(
        r"^CLUE_EARLY (MON|TUE|WED|THU|FRI) "
        r"(discovery|sceneNote|missionMaterial|missionHook|dayStep)에 "
    ),
    # #782 테마 짜임: 오늘 온 까닭이 앞 요일 단서 결과를 말하면 그 칸만 고쳐 씀
    re.compile(r"^PREV_CLUE (MON|TUE|WED|THU|FRI) (dayStep)에 "),
    re.compile(r"^REQUIRED (MON|TUE|WED|THU|FRI)\.(dayStep)$"),
    # #782 설계 v10: 국어 부탁 날 아이 답의 쓰임이 비면 그 칸만 써 넣음
    re.compile(r"^REQUIRED (MON|TUE|WED|THU|FRI)\.(helperUse)$"),
    # #971 다음 행동 칸: 비거나·사람이 맞지 않거나·지문에 없거나·미리 말하면 그 칸만 고쳐 씀
    re.compile(r"^REQUIRED (MON|TUE|WED|THU|FRI)\.(nextTarget)$"),
    # #971 새 흐름: 문제 초안이 비거나·단서 결론·번호 물음이면 그 칸만 고쳐 씀
    re.compile(r"^REQUIRED (MON|TUE|WED|THU|FRI)\.(question)$"),
    re.compile(r"^CLUE_EARLY (MON|TUE|WED|THU|FRI) (question)에 "),
    # #971 한 묶음: 단서 문장을 문제·자료에 그대로 쓰면 그 칸만, 이어짐 칸이 비면 써 넣음
    re.compile(r"^CLUE_COPY (MON|TUE|WED|THU|FRI) (question|missionMaterial)에 "),
    re.compile(r"^REQUIRED (MON|TUE|WED|THU|FRI)\.(clueLink)$"),
    re.compile(r"^NUMBERED_ASK (MON|TUE|WED|THU|FRI) (question)에 "),
    re.compile(r"^QUESTION_MATERIAL (MON|TUE|WED|THU|FRI) (question)에 "),
    re.compile(r"^QUESTION_REGISTER (MON|TUE|WED|THU|FRI) (question)에 "),
    # #971 줄거리 단계 확인(r971-p5): 단서 말투·그래프 눈금·개수 소수·끝 이야기에만 나오는 인물
    re.compile(r"^CLUE_TONE (MON|TUE|WED|THU|FRI) (clue) "),
    re.compile(r"^THU_CLUE_NUMBER (MON|TUE|WED|THU|FRI) (clue) "),  # #971 수학 날 단서 수
    re.compile(r"^GRAPH_ASK (MON|TUE|WED|THU|FRI) (question)에 "),
    re.compile(r"^COUNT_DECIMAL (MON|TUE|WED|THU|FRI) (question|missionMaterial)에 "),
    re.compile(r"^NAME_LATE (outro) "),
    re.compile(r"^OPEN_DAY (outro) "),
    re.compile(r"^NARRATION_MIX (intro|outroRecap|outro) "),  # 이야기 글 말투 섞임
    re.compile(r"^NEXT_SOURCE (MON|TUE|WED|THU|FRI) (nextTarget) "),
    re.compile(r"^MATERIAL_NEXT (MON|TUE|WED|THU|FRI) (missionMaterial)에 "),
    # #782: 수사 연결 문장이 학생이 할 수 없는 활동 이름(발표 글 등)으로 청하면 그 칸만 고쳐 씀
    re.compile(r"^ACT_NAME (MON|TUE|WED|THU|FRI) (missionHook|missionMaterial|question)에 "),
    # #782 미션 방식 흐름(사용자 결정 2026-11-20): 단서·장면 메모·수사 연결 문장 그 칸만
    re.compile(r"^EVIDENCE_EARLY (MON|TUE|WED|THU|FRI) (sceneNote|missionHook)에 "),
    re.compile(r"^HOOK_SELF (MON|TUE|WED|THU|FRI) (missionHook)에 "),
    re.compile(
        r"^HELPER_SAME (MON|TUE|WED|THU|FRI) "
        r"(helper|sceneNote|missionHook|missionMaterial|dayStep) "
    ),
    re.compile(r"^DAY1_TIME (MON) (dayStep)에 "),
    # #782 설계 v7: 오늘 온 까닭
    re.compile(r"^DAY_STEP_MADE (TUE|WED|THU|FRI) (dayStep)에 "),
    re.compile(r"^SELF_NAME (MON|TUE|WED|THU|FRI) (dayStep)에 "),
    re.compile(r"^DAY_STEP_SAME (MON|TUE|WED|THU|FRI) (dayStep)에 "),
    # #782 설계 v6
    re.compile(r"^KEPT_TRACE (MON|TUE|WED|THU|FRI) (clue) "),
    # #782 설계 v12: 9차 치명 결함 종류(그 칸만 고쳐 씀)
    re.compile(r"^KEPT_CARRY (MON|TUE|WED|THU|FRI) (clue) "),
    re.compile(r"^GIFT_CARRY (MON|TUE|WED|THU|FRI) (clue) "),
    re.compile(r"^STORY_FEATURE (MON|TUE|WED|THU|FRI) (clue) "),
    re.compile(r"^RECORD_HEARSAY (MON|TUE|WED|THU|FRI) (clue) "),
    # #782 설계 v13: 수사 날 증언에 그날 단서 내용이 없으면 그 지문만 고쳐 씀
    re.compile(r"^TESTIMONY_MISSING (MON|TUE|WED|THU|FRI) (missionMaterial) "),
    re.compile(r"^SOUND_TELLER (MON|TUE|WED|THU|FRI) (dayStep)에 "),
    re.compile(r"^EVENT_NAME (MON|TUE|WED|THU|FRI) (clue|dayStep|missionMaterial)에 "),
    re.compile(r"^SOUND_SEEN (MON|TUE|WED|THU|FRI) (clue) "),
    re.compile(r"^SEEN_TRACE (intro|incident)에 "),
    # #782 설계 v7
    re.compile(r"^INTRO_CLOCK (intro)에 "),
    # #782 설계 v10: 아직 안 열린 행사는 지문도 그 칸만, 아이가 이미 아는 것(시작 이야기·오늘 온
    # 까닭)도 그 칸만
    re.compile(r"^EVENT_LATER (MON|TUE|WED|THU|FRI) (clue|missionMaterial)에 "),
    re.compile(r"^INTRO_(?:HEARD|FOUND) (intro)에 "),
    re.compile(r"^INTRO_(?:HEARD|FOUND) (MON|TUE|WED|THU|FRI) (dayStep)에 "),
    re.compile(r"^STORY_SELF (MON|TUE|WED|THU|FRI) (clue)에 "),
    # #782 설계 v9
    re.compile(r"^MATERIAL_RECORD (MON|TUE|WED|THU|FRI) (missionMaterial)에 "),
    re.compile(r"^GRADE_MATH (MON|TUE|WED|THU|FRI) (missionMaterial|missionHook)에 "),
    re.compile(r"^ANSWER_LEAK (\S+?)에 "),
    re.compile(r"^CANDIDATE_NAME (\S+?)에 "),  # #634 엔딩 전 글의 후보 이름(사실표 종류)
    re.compile(r"^ANSWER_FACT (\S+?)에 "),  # #634 ② 엔딩 전 글의 정답만의 표 값
    re.compile(r"^CLUE_WORDING (MON|TUE|WED|THU|FRI) (clue) "),
    re.compile(r"^CLUE_OWNER (MON|TUE|WED|THU|FRI) (clue) "),
    # #782 설계 v3: 부탁 날 단서가 전해 들은 말이거나 흔적 날에 돕는 사람과 연결이 없으면 그 단서만
    re.compile(r"^CLUE_SOURCE (MON|TUE|WED|THU|FRI) (clue) "),
    # #971(사용자 2026-11-24 "단서 말투도 알아듣게"): 어려운 말이면 그 단서만 고쳐 씀
    re.compile(r"^CLUE_PLAIN (MON|TUE|WED|THU|FRI) (clue) "),
    # 단서 문장의 허용 값 낱말이 빠지거나 허용 밖 값이 들어가면 그 단서만 고쳐 씀(#535 7차: 흔적
    # 단서에 대상 낱말을 넣으며 값 낱말이 빠져 CLUE_TEXT 0.5 → 2.0, 줄거리 전체를 다시 만들며
    # 되풀이됨)
    re.compile(r"^CLUE_TEXT (MON|TUE|WED|THU|FRI) (clue) "),
    # #782 테마 짜임: 사건 단서에 후보 이름·특징 값이 섞이면 그 단서만 고쳐 씀
    re.compile(r"^STORY_VALUE (MON|TUE|WED|THU|FRI) (clue) "),
    re.compile(r"^OUTRO_RECAP (outro) "),
    re.compile(r"^OUTRO_ANSWER (outro) "),  # #634 ④ 시간 탐정 마무리 장면의 다른 시각
    re.compile(r"^HIDE_SPOT (MON|TUE|WED|THU|FRI) (sceneNote|discovery|clue|missionHook) "),
    re.compile(r"^CLUE_PROOF (MON|TUE|WED|THU|FRI) (clue) "),
    re.compile(r"^TIME_WORD (\S+?)에 "),  # #634 ④ 시간 탐정 엔딩 전 글의 시각
    # #782 설계 v4: 소리 탐정 시작 이야기·큰 질문의 '밤마다', 맡겨 둔 대상의 다른 맡긴 곳
    re.compile(r"^SOUND_NIGHT (intro|bigQuestion)에 "),
    re.compile(
        r"^KEPT_PLACE (MON|TUE|WED|THU|FRI) (clue|sceneNote|discovery|missionMaterial|missionHook) "
    ),
    # #634 ③: 사건(incident)·정답 동물 모습(answerLook)이 비면 그 칸만 써 넣음(판정 실측 3건이
    # 이 사유로 줄거리를 다시 만듦)
    re.compile(r"^REQUIRED (incident|answerLook|introPlace|outroPlace)$"),  # 장소는 #779
    # 증거 종류(evidence.kind)는 그대로 두고 단서 문장만 그 종류에 맞게 고쳐 씀(실측 2026-11-11:
    # 단서 글자 수 초과와 섞이면 줄거리 전체를 다시 만들어 상한까지 실패, 글 20건 1건·전체 실측
    # 1건). 배정(evidencePlan)과 종류가 다르면 fix_theme이 종류를 배정대로 바꾸고 그날 단서·증거
    # 발견 줄·수사 연결 문장을 고쳐 씀(#535). 매체만 다르면 단서·증거 발견 줄만
    re.compile(r"^CLUE_EVIDENCE (MON|TUE|WED|THU|FRI) (clue|discovery|missionHook) "),
)


# 단서 말투(CLUE_WORDING). 실측 2026-11-11 글 검토 CLUE_LOGIC 20건 중 4건은 허용 값 여럿을
# '모두' 있었던 것처럼 썼고(조건은 그중 하나), RULE 단서에 '~수도 있다'처럼 흐리게 써서 후보를
# 뺄 수 없었다. '반듯한'·'번듯한'의 '듯'은 흐린 말이 아님
ALL_VALUES_WORDS = re.compile(r"모두|전부|둘 다|셋 다|넷 다")
HEDGE_WORDS = re.compile(r"수도 있|지도 모르|것 같|(?<![반번])듯|아마")


def clue_wording_problems(day: dict) -> list[str]:
    clue = day.get("clue") or ""
    cond = day.get("condition") or {}
    out = []
    if len(cond.get("allowed") or []) >= 2 and (m := ALL_VALUES_WORDS.search(clue)):
        out.append(f"허용 값 여럿을 모두 있었던 것처럼 씀('{m.group()}', 그중 한 곳·하나로 씀)")
    if cond.get("kind") == "RULE" and (m := HEDGE_WORDS.search(clue)):
        out.append(f"후보를 빼는 단서를 흐리게 씀('{m.group()}', 단정해서 씀)")
    # 쪽지 꼴('오후 3시 목격: 짧은 꼬리.')은 학생이 읽는 한 줄 글로 딱딱함(#634 작은 실측 2차).
    # 비율 '2:3'·시각 '3:30'은 빼고 칸 고쳐 쓰기로 문장으로
    if re.search(r"(?<!\d)\s*[:：](?!\d)", clue):
        out.append("단서를 '목격:'처럼 쪽지 꼴로 씀(누가 무엇을 봤는지 한 문장으로)")
    return out


# 단서 문장이 기록(사진·영상·녹음 등)을 말하면 증거 종류는 RECORD, RECORD면 기록 낱말이 있어야 함
# (실측 2026-11-11: 사진을 근거로 한 단서에 evidence가 SIGHTING이라 글 검토 CLUE_LOGIC으로 실패)
RECORD_WORDS = ("사진", "영상", "녹음", "기록", "일지", "메모", "녹화", "동영상", "cctv", "CCTV")


def clue_evidence_mismatch(day: dict) -> bool:
    clue = day.get("clue") or ""
    kind = (day.get("evidence") or {}).get("kind")
    has_record = any(w in clue for w in RECORD_WORDS)
    return (has_record and kind != "RECORD") or (kind == "RECORD" and not has_record)


# 손에 든 것 종류의 목격 날 단서가 대상에 남은 것을 말하는 꼴(마지막 확인 3차: 길 종류에서 '상자에
# 묻은 먼지 색'을 목격 날에 써서 글 검토 CLUE_LOGIC 3건 "흔적인데 목격으로 표시")
SIGHTING_TRACE_WORDS = re.compile(r"흔적|자국|묻은|묻어|묻었|얼룩|남아 있|남은")


def sighting_names_trace(theme: Theme, day: dict) -> bool:
    """손에 든 것 종류에서 목격 날 단서가 흔적을 말하는지(CLUE_EVIDENCE, 칸 고쳐 쓰기)."""
    if not story_type(theme).target_in_hand:
        return False
    if (day.get("evidence") or {}).get("kind") != "SIGHTING":
        return False
    return bool(SIGHTING_TRACE_WORDS.search(str(day.get("clue") or "")))


def evidence_plan(seed: str) -> dict[str, dict[str, str | None]]:
    """요일별 증거 종류·기록 매체 배정 {요일: {kind, medium}}.

    같은 씨앗이면 같은 배정(다시 생성해도 바뀌지 않게, 이름 고르기와 같은 방식). 구성 하나를 골라
    요일에 섞고 기록 날마다 서로 다른 매체를 고른다."""
    rng = random.Random(f"{seed}-evidence")
    kinds = list(rng.choice(EVIDENCE_MIXES))
    rng.shuffle(kinds)
    media = iter(rng.sample(RECORD_MEDIA, kinds.count("RECORD")))
    return {
        day: {"kind": kind, "medium": next(media) if kind == "RECORD" else None}
        for day, kind in zip(DAYS, kinds, strict=True)
    }


def plan_for_type(
    plan: dict[str, dict[str, str | None]], kind: StoryType | None
) -> dict[str, dict[str, str | None]]:
    """흔적으로 알 수 있는 특징이 없는 종류(시간 탐정)는 배정의 흔적을 목격으로 바꿔 모델에 준다.

    줄거리 뒤 fit_evidence_plan도 같은 쪽으로 바꾸지만, 모델이 흔적 배정을 받으면 흔적 단서를 지어
    CLUE_EVIDENCE 칸 고쳐 쓰기가 늘어서 미리 맞춤(#634 ④, 흔적 0개 — 사용자 확인 2026-11-17).
    """
    if kind is None:
        return plan
    out = {d: dict(slot) for d, slot in plan.items()}
    if kind.no_trace:
        for slot in out.values():
            if slot.get("kind") == "TRACE":
                slot.update(kind="SIGHTING", medium=None)
    # 표의 어느 특징도 쓰지 않는 매체(소리 탐정의 사진)는 미리 다른 매체로(#634 ⑤ 틈 5)
    table = kind.facts
    if table is not None and table.media and set(table.media) == set(table.features):
        usable = [m for m in RECORD_MEDIA if any(m in ms for ms in table.media.values())]
        used = {slot.get("medium") for slot in out.values()}
        for slot in out.values():
            if slot.get("kind") == "RECORD" and slot.get("medium") not in usable:
                new = next((m for m in usable if m not in used), usable[0])
                slot["medium"] = new
                used.add(new)
    return out if out != plan else plan


def traceable(feature: str | None, kind: StoryType | None = None) -> bool:
    """그날 특징이 흔적(TRACE)으로 남을 수 있는지(TRACE_FEATURE 기준안).

    종류별 흔적 특징(families: 동물은 몸 흔적만, 손에 든 것은 대상에 묻거나 밴 것·대상 자체를 더함).
    """
    f = feature or ""
    if kind is not None and kind.trace is not None:
        if kind.trace.search(f):
            return True
        if kind.trace_only:
            return False
    return bool(TRACE_FEATURE.search(f)) and not NOT_TRACE_FEATURE.search(f)


# 사건 단서(#782 테마 짜임, 사용자 결정 2026-11-19): 후보를 빼지 않는 날은 후보 특징 표 대신 사건이
# 어떻게 벌어졌는지 새 사실을 준다(예: '부스러기가 창틀 쪽으로 이어져 있었어'). 전에는 후보를 빼지
# 않는 날이 앞 요일 단서를 되풀이했다(저장된 실측 develop 37테마 중 11개). 조건은 feature ''·allowed
# []이고 rulesOut은 비며 응답 clueFeature는 null(learning·웹이 이미 처리)
STORY = "STORY"


def is_story(cond: dict) -> bool:
    return cond.get("kind") == STORY


def story_value_hits(theme: Theme, table: dict[str, dict[str, str]], clue: str | None) -> list[str]:
    """사건 단서가 말하면 안 되는 낱말: 후보 이름과 후보 특징 표의 값(말하면 몰래 후보를 가름).
    사실표 종류는 후보가 아닌 줄의 값도(r971-rep21 t17 해먹: 사건 단서 '바스락 소리가 가까워졌다가
    멀어지는'이 정답 '삐걱 소리'와 어긋남 — 저장 사건 단서 780개 중 이것만 걸림)."""
    facts = story_type(theme).facts
    rows = facts.rows.values() if facts is not None else []
    values = sorted(
        {v for vals in table.values() for v in vals.values() if v}
        | {v for r in rows for v in r if v}
    )
    names = [c for c in theme.get("candidates") or [] if c and compact(c) in compact(clue)]
    return list(dict.fromkeys([*names, *[v for v in values if mentions_value(v, clue)]]))


# 미션 방식(#782 테마 짜임, 기준안 — 확인 전): 그날 미션이 이야기에 들어오는 길. ASK 부탁(돕는
# 사람의 일을 도와주면 보답으로 본 것을 알려 줌), INVESTIGATE 수사(돕는 사람이 가진 증거를 읽고
# 따짐). 코드가 줄거리 전에 정하고 줄거리 내부 칸 missionWay에 넣는다(응답에 없음). 함께 발견(일을
# 같이 하다 그 자리에서 흔적 발견)은 뺐다(사용자 결정 2026-11-20 "A+C"): 40개 측정 r782-final40에서
# 함께 발견이 있는 테마는 18개 중 9개 실패(없는 테마 22개 중 4개) — 단서 조건과 '그 일을 하던
# 자리'를 함께 맞추느라 우연이 지나치거나('물뿌리개 곁에서 강아지 발자국') 논리가
# 어긋남('상자를 저울에 올리니 묵직한 상자')
# #971(사용자 결정 2026-11-24 "나·A"): 부탁(ASK)을 이어 가기(FOLLOW)로 바꿈. 부탁 날 미션은 돕는
# 사람의 일이라 사건과 상관없었다(떡집 테마에 '읽기 습관 추천 카드'). 이어 가기 날은 미션 지문이 그
# 주 사건 이야기이고, 문제의 답이 다음 행동(갈 곳·만날 사람·쓴 글을 읽을 사람, nextKind)을 정하며
# 단서는 그 다음 행동으로 간 곳(nextTarget)에서 나온다. 예전 저장본의 'ASK'는 FOLLOW로 읽는다
# (mission_way). 부분 다시 생성은 다음 행동 칸이 없는 예전 이어 가기 날 미션을 막는다(regen)
FOLLOW, INVESTIGATE = "FOLLOW", "INVESTIGATE"
OLD_ASK = "ASK"
# #971 새 흐름(사용자 결정 2026-11-24): 요일 방식을 코드가 정하지 않음. 새 줄거리는 모든 요일이
# 자유 — 탐정 뭉치가 그날 증거를 살피고 성취기준 활동이 곧 살피는 방법, 장면·대화·문제 초안·
# 단서를 줄거리가 한 번에 짬. 이어 가기·수사는 예전 저장본 읽기용
FREE = "FREE"
MISSION_WAYS = (FOLLOW, INVESTIGATE)  # 예전 배정(mission_way_plan)이 고르는 방식
# 다음 행동 종류(#971, 코드가 정함 — next_kind_for). 갈 곳은 흔적 날(그 자리에서 흔적을 찾음),
# 쓴 글을 읽을 사람은 쓰기 성취기준 날(쓴 글이 붙거나 전해져 그 글을 본 사람이 찾아와 본 것을
# 알려 줌), 그 밖은 만날 사람(그때 본 사람·기록을 가진 사람)
PLACE, PERSON, READER = "PLACE", "PERSON", "READER"
NEXT_KINDS = (PLACE, PERSON, READER)
NEXT_KO = {PLACE: "갈 곳", PERSON: "만날 사람", READER: "쓴 글을 읽을 사람"}
# 다음 행동 칸(nextTarget) 낱말 중 어디에나 흔한 말 — 미리 말했는지·지문·예시 답에 있는지 볼 때
# 뺀다(그것만 있으면 칸 전체로 봄)
NEXT_GENERIC = frozenset(
    "주인 사람 이웃 아저씨 아주머니 할머니 할아버지 담당자 직원 선생님 어른 아이 친구 쪽 근처 "
    "둘레 주변".split()
)
# 수사 날은 증거를 따지는 활동이 곧 성취기준 행동인 '판단하기' 읽기·매체 성취기준 날만(서술·논술).
# 작은 생성 r782-ways-rd3~rd5 수사 날 8개: 사실·의견(4국02-04)·출처(4국02-05)·매체 신뢰성(6국06-02)
# 5개는 모두 목격 메모·취재 기록을 따져 자연스러웠고, 요약·주장(6국02-01)·추론(6국02-02) 3개는
# 지문이 일반론("한 가지 말만 믿지 않는 편이 좋습니다")이거나 돕는 사람 속을 추론하게 함(사용자 결정
# 2026-11-20). 중심 생각 간추리기(4국02-02)·예측하며 읽기(4국02-03)도 요약할 긴 글·이어지는 글이
# 필요해 뺌(부탁 날 돕는 사람의 안내문·쪽지로)
INVESTIGATE_STANDARDS = frozenset({"4국02-04", "4국02-05", "6국06-02"})
INVESTIGATE_INPUTS = ("NARRATIVE", "ESSAY")


def free_day(day: dict) -> bool:
    """새 흐름(자유) 요일인지(#971)."""
    return day.get("missionWay") == FREE


def mission_way(day: dict) -> str:
    """그날 미션 방식. 칸이 없으면(예전 저장본) 수사 — 예전 수사 연결 문장·지문은 증거의 한
    부분이었음. 예전 'ASK'(부탁)는 이어 가기(#971)."""
    way = day.get("missionWay")
    if way == OLD_ASK:
        return FOLLOW
    return way if way in (*MISSION_WAYS, FREE) else INVESTIGATE


def next_kind_for(codes: list[str], evidence: str | None) -> str:
    """이어 가기 날 다음 행동 종류(#971, 코드가 정함): 쓰기 성취기준(국어 03 영역) 날은 쓴 글을
    읽을 사람, 흔적 날은 갈 곳, 그 밖은 만날 사람."""
    if any((m := KOREAN_AREA.match(c)) and m.group(1) == "03" for c in codes):
        return READER
    return PLACE if evidence == "TRACE" else PERSON


def next_kind(day: dict) -> str | None:
    """그날 다음 행동 종류(이어 가기 날만, plan_theme이 코드로 넣음). 칸이 없는 예전 저장본·수사
    날은 None — 다음 행동 검사·지시는 칸이 있는 날만 한다."""
    kind = day.get("nextKind")
    return kind if mission_way(day) == FOLLOW and kind in NEXT_KINDS else None


# 다음 행동 낱말 끝의 조사(낱말을 지문·답에서 찾을 때 뺌 — '게시판을 본 이웃'의 '게시판을' →
# '게시판'). 두 글자 이상 남을 때만
NEXT_JOSA = re.compile(r"(?:에서|으로|을|를|이|가|은|는|의|에|로|와|과|도)$")


def next_words(target: str | None, place: str | None = None) -> list[str]:
    """다음 행동 칸의 알아볼 낱말(두 글자 이상, 끝 조사·흔한 말·그날 장소 이름에 있는 말 뺌 — 장소는
    이미 아는 곳이라 '떡집 뒷문'이면 '뒷문'만). 남는 말이 없으면 칸 전체(띄어쓰기 없앤 것)."""
    seen = compact(place)
    words = []
    for w in re.findall(r"[가-힣A-Za-z0-9]{2,}", target or ""):
        bare = NEXT_JOSA.sub("", w)
        w = bare if len(bare) >= 2 else w
        if w not in NEXT_GENERIC and w not in seen:
            words.append(w)
    whole = compact(target)
    return list(dict.fromkeys(words)) or ([whole] if whole else [])


def mentions_next(day: dict, text: str | None) -> list[str]:
    """text가 그날 다음 행동 칸의 낱말을 말하면 그 낱말들(그날 장소 이름에 있는 말은 빼고 봄)."""
    seen = str(day.get("place") or "")
    return [w for w in next_words(day.get("nextTarget"), seen) if w in compact(text)]


# 다음 행동 칸 끝 조사(r971-d5 auto4 '숲 해설사님께' — 이름표가 '숲 해설사님께: …')
NEXT_JOSA_END = re.compile(r"(?:께|에게|한테|께서)$")


def same_as_place(day: dict) -> bool:
    """다음 행동 칸이 그날 장소 이름 안의 말뿐인지(새로 갈 곳·만날 사람이 아님)."""
    target, place = compact(day.get("nextTarget")), compact(day.get("place"))
    words = [
        NEXT_JOSA.sub("", w)
        for w in re.findall(r"[가-힣A-Za-z0-9]{2,}", day.get("nextTarget") or "")
    ]
    rest = [w for w in words if len(w) >= 2 and w not in NEXT_GENERIC and w not in place]
    return bool(target) and not rest and (target in place or all(w in place for w in words if w))


def labeled_clue(day: dict) -> str:
    """학생이 보는 단서(#971): 이어 가기 날은 단서 앞에 다음 행동으로 간 곳·만난 사람을 붙인다
    ('빵집 주인: 그때 손에 든 건 배표가 아니었어!'). 단서 문장은 모델이 쓰고 코드는 이름표만
    붙인다(웹 단서 목록의 '월 · '처럼). 응답 Theme·글 검토·판정이 같은 글을 본다."""
    clue = str(day.get("clue") or "")
    target = str(day.get("nextTarget") or "").strip()
    if not next_kind(day) or not target or not clue:
        return clue
    return f"{target}: {clue}"


# 미션 방식과 증거 종류의 짝(#782, 2026-11-20 작은 생성 r782-ways-rd3를 읽고 찾음): 수사 날에 증거가
# 흔적이면 읽고 따질 말·글이 없다('주인의 생각을 추론해 볼래?'). 흔적은 이어 가기(갈 곳에서 찾음),
# 목격·기록은 이어 가기(만날 사람)이거나 그 말·기록을 따진다
WAY_FITS = {
    "TRACE": (FOLLOW,),
    "SIGHTING": (FOLLOW, INVESTIGATE),
    "RECORD": (FOLLOW, INVESTIGATE),
}


def way_fits(way: str, kind: str | None) -> bool:
    return way in WAY_FITS.get(str(kind), MISSION_WAYS)


def testimony_day(day: dict) -> bool:
    """수사 날 지문이 증언 하나인 꼴인지(#782 설계 v13): 그때 직접 보거나 적은 사람의 증언에 그날
    단서 내용이 들어 있고, 단서는 따져서 확실해진 그 내용. missionWay 칸에 INVESTIGATE가 적힌
    날만(칸이 없는 예전 저장본은 예전 규칙 — 지문에 단서 결론을 쓰지 않음). 새 줄거리는
    plan_theme이 모든 요일에 칸을 넣음."""
    return day.get("missionWay") == INVESTIGATE


def helper_repeats(theme: Theme, recent: list[str]) -> list[str]:
    """이번 주 돕는 사람 중 같은 학년 최근 호칭과 끝 두 낱말이 같은 것(앞의 장소 말·띄어쓰기는 무시,
    '마을 소식지 편집자'와 '동네 소식지 편집자'는 같음). 11-23 9차 호칭 135개에서 21개를 잡고 잘못
    잡은 것 0. 다시 쓰지 않고 '확인 필요' 경고만(사용자 결정 2026-11-26 — 작가 자유도·시간)."""

    def key(h: str) -> str:
        return "".join(h.split()[-2:])

    seen = {key(r) for r in recent if r.strip()}
    out: list[str] = []
    for d in theme.get("days") or []:
        h = str(d.get("helper") or "").strip()
        if h and key(h) in seen and h not in out:
            out.append(h)
    return out


def day_clue_avoid(theme: Theme, day: str) -> list[str]:
    """사실표 종류에서 그날 미션 글(자료·문제·예시 답)에 못 쓸 낱말 — 미션 검사
    CANDIDATE_NAME·ANSWER_FACT가 막는 후보 이름 전부·정답 값 전부. 검토가 결론·재료를 그 낱말로
    밝히라 해서 실패하던 것(r971-week3c·3d 예시 답, week3h·3k 문제·자료). 단서에 나온 낱말만 주면
    '개굴개굴 소리' 단서에 '개구리'가 빠져 검토·고쳐 쓰기가 계속 그 이름을 씀(r971-rep21 t15 못 냄).
    수학 날은 단서가 문제와 이어지지 않아 빈 목록, 수사 날 증언 값(그날 지문에 들어가도 되는 값)은
    미션 검사와 같이 뺌."""
    if DAY_TYPE.get(day) == "SOLVE" or not story_type(theme).hide_candidates:
        return []
    said = testimony_ok(theme, f"{day}.missionMaterial")
    return sorted({*candidate_words(theme), *(v for v in secret_values(theme) if v not in said)})


def testimony_ok(theme: Theme, path: str) -> list[str]:
    """그날 자료(missionMaterial, 문제 초안 포함)에 있어도 되는 그날 단서 값. 수사 날·#971 자유
    요일(수학 날 빼고) 모두 단서가 알려 주는 값 전부 — 정답 값 낱말을 막아 '깃털'을 '가운데 줄
    양옆에 가는 갈래'로 돌려 쓴 지식 퀴즈가 됨(r971-week4a wk1g5, 사용자 2026-11-29 "깃털이랑
    조각이 너무 어려운데"). 한 후보만 가진 값('노란색' → '해바라기 꽃잎과 같은 빛깔')도 정답을
    정하는 그날 단서에만 나오므로 그날 자료에서는 허용(다른 날·칸은 그대로 막음). 그 밖의 칸·날은
    빈 목록."""
    head, _, key = path.partition(".")
    if key != "missionMaterial" or head not in DAYS:
        return []
    d = theme_day(theme, head)
    if testimony_day(d) or (free_day(d) and DAY_TYPE.get(head) != "SOLVE"):
        return clue_says(d)
    return []


def mission_way_plan(
    days: list[tuple[str, list[str], str]],
    plan: dict[str, dict[str, str | None]],
    rng: random.Random,
) -> tuple[dict[str, str], dict[str, dict[str, str | None]]]:
    """요일마다 미션 방식과 증거 배정을 함께 정한다(days: [(요일, 성취기준 코드, 입력 방식)], plan:
    요일별 증거 종류·매체 배정) → (방식, 요일 순서를 맞춘 증거 배정).

    방식은 그날 증거 종류에 맞는 것만(WAY_FITS), 수사는 판단하기 성취기준 + 서술·논술 날만.
    연달아 같은 방식이 가장 적은 배정을 고르고(수사 날이 드물어 부탁이 이어질 수 있음 — 돕는
    사람은 요일마다 다름), 그러려고 증거 배정의 요일 순서를 바꾼다(한 주 증거 구성은 그대로,
    순서는 원래 씨앗으로 섞은 것). 같은 씨앗이면 같은 배정.
    """
    names = [d for d, _, _ in days]
    can = [
        bool(codes) and all(c in INVESTIGATE_STANDARDS for c in codes) and how in INVESTIGATE_INPUTS
        for _, codes, how in days
    ]
    slots = [plan[d] for d in names]
    best: tuple[int, int] | None = None
    found: list[tuple[tuple[int, ...], tuple[str, ...]]] = []
    for order in sorted(set(itertools.permutations(range(len(slots))))):
        kinds = [slots[i].get("kind") for i in order]
        options = [
            [w for w in WAY_FITS.get(str(k), MISSION_WAYS) if w != INVESTIGATE or ok]
            for k, ok in zip(kinds, can, strict=True)
        ]
        moved = sum(i != j for i, j in enumerate(order))
        for ways in itertools.product(*options):
            score = (sum(a == b for a, b in itertools.pairwise(ways)), moved)
            if best is None or score < best:
                best, found = score, []
            if score == best:
                found.append((order, ways))
    order, ways = rng.choice(found)
    return (
        dict(zip(names, ways, strict=True)),
        {d: dict(slots[i]) for d, i in zip(names, order, strict=True)},
    )


def refit_ways(theme: Theme) -> list[str]:
    """줄거리 뒤 코드가 증거 배정을 옮겨(fit_evidence_plan) 그날 방식과 증거가 안 맞게 되면(수사
    날이 흔적이 되면) 그날을 이어 가기로 바꾸고(이어 가기는 모든 증거와 맞음) 다음 행동 종류도
    정한다(#971). 이어 가기 날 증거가 바뀌어 다음 행동 종류(갈 곳 ↔ 만날 사람)가 달라져도 다시
    정한다. 바꾼 요일을 돌려준다 — 그날 단서·증거 발견 줄은 증거가 바뀌어 어차피 고쳐 쓰고, 할
    일·지문·다음 행동 칸은 새 방식에 맞게 고쳐 쓴다(WAY_FIX)."""
    changed = []
    for d in theme.get("days") or []:
        kind = (d.get("evidence") or {}).get("kind")
        slot = plan_slot(theme, d.get("day") or "") or {}
        evidence = slot.get("kind") or kind
        codes = list(frame_of(theme, d.get("day") or "").get("codes") or [])
        if d.get("missionWay") in MISSION_WAYS and not way_fits(d["missionWay"], evidence):
            d["missionWay"] = FOLLOW
            d["nextKind"] = next_kind_for(codes, evidence)
            changed.append(d["day"])
        elif d.get("nextKind") in NEXT_KINDS and next_kind_for(codes, evidence) != d["nextKind"]:
            d["nextKind"] = next_kind_for(codes, evidence)
            changed.append(d["day"])
    return changed


# 미션 방식 흐름 검사(#782, 사용자 결정 2026-11-20 "이 설계대로"). 작은 생성(r782-ways-rd3)에서
# 부탁 날 약속이 엉뚱하고(3/4), 장면 메모의 흔적이 문제 전 대화로 새고, 수사 날 돕는 사람이 자기
# 생각을 추측하라고 함 → 칸만 고쳐 씀(부탁 약속은 그 요일 대화만 다시)
EVIDENCE_EARLY_WORDS = re.compile(r"흔적|자국")
HOOK_SELF_WORDS = re.compile(r"(?<![가-힣])내\s?(?:생각|마음|기분|속마음)|나의\s?(?:생각|마음)")
GUESS_WORDS = re.compile(r"추론|추측|짐작|맞혀|알아맞|헤아려")
# #782 설계 v8: 들은·맛본·맡은 날 약속('들은 걸 알려 줄게', '내 녹음을 들려줄게')
# #782 설계 v11: 모델이 자유롭게 쓴 약속 꼴('얘기해 줄게'·'알려 줄 거야'·'말해 줄 수 있어')을
# 못 알아보면 약속을 대신 넣다가 줄이 늘어남(8차 b '약속이 없음' 다수)
ASK_PROMISE_VERB = re.compile(
    r"(?:알려|보여|말해|들려|얘기해|이야기해)\s?"
    r"(?:줄게|줄께|드릴게|드릴께|줄\s?거야|줄\s?수\s?있|줄래|드릴\s?수|줄\s?테니)"
    # #782 설계 v12: 10차 '들은 소리 이야기도 해 줄게'·'들린 소리를 전해 줄게'
    r"|이야기\s?(?:도|를)?\s?해\s?(?:줄게|줄께|드릴게|줄\s?거야)|전해\s?(?:줄게|줄께|드릴게)"
)
# #782 설계 v12: 단서 문장이 본 것이라고 말함('본 ○○'·'내가 봤어'·'눈으로', SOUND_SEEN).
# '흔들어 보니'·'따져 보니'는 본 것이 아님
CLUE_SEEN = re.compile(r"(?<![가-힣])본\s|(?:내가|제가|직접)\s?(?:봤|보았|보니)|눈으로")


def hook_asks_self(day: dict) -> bool:
    """수사 연결 문장이 돕는 사람 자신의 생각·마음을 추측하게 하는지('내 생각', 호칭 '주인의
    생각')."""
    hook = str(day.get("missionHook") or "")
    names = [w for w in str(day.get("helper") or "").split() if len(w) >= 2]
    own = (
        re.compile(r"(?:" + "|".join(map(re.escape, names)) + r")의\s?(?:생각|마음|기분|속마음)")
        if names
        else None
    )
    # '내 생각이 바뀐 까닭을 정리해 줄래?'(돌아보기 날 그 사람이 쓴 글 정리)는 됨 — 그 사람 속을
    # 추측·짐작하게 할 때만(실측 r782-ways-rd4 오탐)
    if not GUESS_WORDS.search(hook):
        return False
    return bool(HOOK_SELF_WORDS.search(hook) or (own and own.search(hook)))


# #782 설계 v9: 부탁 날 지문이 돕는 사람 자신의 기록('내 메모에는 이렇게 적혀 있어')이면 미션
# 전에 그날 증거가 보이고 단서와 어긋남(6차 치명 way6 화). 5·6차 부탁 날 261일 중 이 꼴은 그
# 1건. '기록'은 '기록장'처럼 일 자료 이름에도 쓰여 '내 ~'·'~에는 이렇게'만 봄
OWN_RECORD_MATERIAL = re.compile(
    r"(?<![가-힣])(?:내|제)\s?(?:메모|일지|수첩|녹음|사진|영상|기록)(?![가-힣]*장)"
    r"|(?:메모|일지|수첩|기록)(?:에는|엔)\s?(?:이렇게|다음)"
)


def way_problems(day: dict) -> list[str]:
    """요일 글 칸의 미션 방식 흐름 문제(줄거리 검사, 모두 그 칸만 고쳐 씀)."""
    bad: list[str] = []
    way, name = mission_way(day), day.get("day")
    if way == FOLLOW and OWN_RECORD_MATERIAL.search(str(day.get("missionMaterial") or "")):
        bad.append(
            f"MATERIAL_RECORD {name} missionMaterial에 그 사람 자신의 기록(이어 가기 날 지문은 "
            "사건 이야기 글 — 안내문·소식·일기·시·셀 수. 단서가 되는 기록은 미션을 마친 뒤 다음 "
            "행동으로 간 곳에서 나옴)"
        )
    # 부탁 날 증거는 문제를 마친 뒤 단서로 나옴. 장면 메모는 대화·그림 재료라 흔적을 쓰면 문제 전에
    # 새어 나감(어제 찾은 흔적을 말하는 오늘 온 까닭·대화 첫 줄은 정상이라 장면 메모만 봄)
    if way == FOLLOW and EVIDENCE_EARLY_WORDS.search(str(day.get("sceneNote") or "")):
        bad.append(
            f"EVIDENCE_EARLY {name} sceneNote에 흔적·자국(이어 가기 날 장면은 그날 장소 사람과 "
            "지문 글이 있는 모습만, 증거는 문제 뒤 단서로)"
        )
    # 할 일 문장(대화 재료)도 흔적·자국은 같음(실측 r782-ways-rd6 초4 '흔적이 자리도 살필래?').
    # '도와주면 내가 본 흔적도 알려 줄게' 같은 약속은 됨. 기록 낱말(영상·사진·메모)은 보지 않음 —
    # 매체 성취기준 날 할 일에 원래 들어가는 낱말이라(40개 측정 r782-final40: '말·글·영상을 비교해
    # 볼래?'·'사진을 안전하게 나누는 방법' 등 44번 잘못 잡음)
    hook = str(day.get("missionHook") or "")
    if way == FOLLOW and EVIDENCE_EARLY_WORDS.search(hook):
        bad.append(
            f"EVIDENCE_EARLY {name} missionHook에 흔적·자국(이어 가기 날 할 일은 지문 글을 같이 "
            "읽자는 말만, 증거는 문제 뒤 단서로)"
        )
    if hook_asks_self(day):
        bad.append(
            f"HOOK_SELF {name} missionHook에 돕는 사람 자신의 생각·마음을 추측하게 하는 말"
            "(따질 것은 증거 속 사람의 말·기록, 또는 그 사람이 맡은 일)"
        )
    return bad


# 월요일 '어제'(#782, 저장된 테마 230개 중 9개, r782-ways-rd3 초5는 이 모순으로 글 검토 실패):
# 첫날은 시작 이야기의 사건 직후라 어제 한 일이 없다. 시작 이야기가 밤·전날
# 일이면('어젯밤'·'밤마다') 됨
DAY1_YESTERDAY = re.compile(r"어제|어젯밤|전날|지난밤")
DAY1_NIGHT = re.compile(r"어제|어젯밤|전날|지난밤|밤마다|밤새|며칠")
# 문제 글이 사건 때를 그날 기준 지난 때로 씀(#782 설계 v13: 15차 치명 snd6b 수요일 '어젯밤 민박집
# 방에서 알 수 없는 소리가 들렸지만' — 사건은 월요일 전 일. 저장 결과 7~15차 통과 258개 테마에서
# 이 1건만, 잘못 잡은 것 0). 그냥 '어제'는 어제 다녀간 일로도 써서 뺌
INCIDENT_AGO = re.compile(r"어젯\s?밤|어젯\s?저녁|어제\s?(?:밤|저녁|새벽)|지난\s?밤|그저께|엊그제")


def day1_time(theme: Theme, text: str) -> bool:
    """월요일 글에 시작 이야기에 없는 '어제'가 있는지."""
    intro = str(theme.get("introStory") or theme.get("intro") or "")
    return bool(DAY1_YESTERDAY.search(text)) and not DAY1_NIGHT.search(intro)


HELPER_REGEN_DAYS = 3  # 돕는 사람 문제가 이 요일 수 이상이면 줄거리를 다시(기준안)


# 국어 성취기준 영역(코드 셋째·넷째 자리, #971 다음 행동 종류 — 03 쓰기는 쓴 글을 읽을 사람)
KOREAN_AREA = re.compile(r"^\d국(\d\d)-")
# 그래프로 나타내고 해석하는 수학 성취기준(그리기만 하는 성취기준은 learning AUTO_EXCLUDED로
# 이미 뺌).
# 글로만 답하니 미션 검토 STANDARD_FIT "핵심 행동이 없음"(목요일 수학 실패 6건 중 3건)
GRAPH_STANDARDS = frozenset({"4수04-01", "4수04-02", "4수04-03", "6수04-02", "6수04-03"})


def day_frames(
    days: list[tuple[str, list[str], str]], ways: dict[str, str], rng: random.Random
) -> dict[str, dict[str, Any]]:
    """요일마다 성취기준 코드(내부 칸 dayFrames). days는 (요일, 성취기준 코드, 생각 유형).

    #971: 부탁 날의 일 종류·대신용 호칭·아이 답의 쓰임(work·roles·use·useWords)은 더 만들지 않는다
    (이어 가기 날 미션은 돕는 사람의 일이 아니라 그 주 사건 이야기). 예전 저장본의 그 칸은 그대로
    읽는다(frame_of·day_use). ways·rng는 부르는 쪽 모양을 지키려고 받기만 함."""
    del ways, rng
    return {day: {"codes": list(codes)} for day, codes, _ in days}


def frame_of(theme: Theme, day: str) -> dict[str, Any]:
    return (theme.get("dayFrames") or {}).get(day) or {}


def helper_use_day(theme: Theme, day: dict) -> bool:
    """helperUse를 쓰는 날. #971 아침 재설계부터 없음: 쓴 글을 읽을 사람 날도 학생이 지문 속 그
    사람에게 보내는 글을 써서(그 사람이 읽고 단서를 줌) 게시판 같은 가는 곳이 필요 없다(전에는
    '게시판을 본 이웃'이 갑자기 나와 아이 글과 단서가 따로 놂, 20테마 측정). 예전 저장본도 쓰지
    않음."""
    del theme, day
    return False


# #782 설계 v10: 쓰임 낱말은 helperUse의 마지막 '에·에다·으로·로' 앞 말에서 뽑는다('책 추천
# 카드에 붙일게' → 추천·카드). 낱말 끝에 붙은 조사만(뒤가 띄어쓰기·끝)
USE_PARTICLE = re.compile(r"(?:에다|에|으로|로)(?=\s|$)")
USE_NOT_NOUN = re.compile(
    r"(?:해|하고|하는|하며|해서|하여|게|고|며|서|로|을|를|이|가|은|는|의|와|과)$"
)


def use_words(text: str) -> list[str]:
    """helperUse에서 쓰임 낱말(마지막 조사 앞 말의 두 글자 이상 한글 낱말, 조사가 없으면 전체)."""
    found = list(USE_PARTICLE.finditer(text or ""))
    head = (text or "")[: found[-1].start()] if found else text or ""
    # 합칠 때: 동사·조사가 붙은 말('정리해'·'두 줄로'·'써서')은 쓰임 낱말이 아님 — 흔한 말로 통과됨
    words = [w for w in re.findall(r"[가-힣]{2,}", head) if not USE_NOT_NOUN.search(w)]
    return list(dict.fromkeys(words))


def day_use(theme: Theme, day: str) -> tuple[str, list[str]]:
    """쓴 글을 읽을 사람 날 아이 글이 가는 곳 (글, 쓰임 낱말, #971). 모델이 쓴 helperUse에서 뽑는다.
    그 밖의 날은 ('', []). 예전 저장본(부탁 날 dayFrames 쓰임)은 다음 행동 칸이 없어 쓰지 않음."""
    d = theme_day(theme, day)
    if not helper_use_day(theme, d):
        return "", []
    use = str(d.get("helperUse") or "").strip()
    return (use, words) if (words := use_words(use)) else ("", [])


def next_problems(theme: Theme, d: dict) -> list[str]:
    """이어 가기 날 다음 행동 칸 검사(#971, 다음 행동 종류가 있는 날만 — 예전 저장본은 안 봄).

    - REQUIRED·LENGTH nextTarget(12자)
    - NEXT_SOURCE: 만날 사람·읽을 사람이 등장인물(퀴즈를 낸 사람 포함 — 처음부터 답을 알거나 이야기
      속 사람이라 묻지 않을 까닭이 없음)·그날 장소 사람(helper, 처음부터 말하면 됨)·다른 요일의
      다음 행동과 같음·그날 장소 이름뿐·찾는 대상과 같음, 칸에 후보 이름이 들어감(잃어버린 것·길
      찾기는 후보가 장소라 갈 곳이 후보면 답이 드러남), 칸에 특징 표 값 낱말이 들어감(갈 곳
      '모래밭'이 바닥 특징 '모래'를 미리 알려 주거나 단서와 어긋남)
    - MATERIAL_NEXT: 지문에 다음 행동 낱말이 없음(다음 행동은 지문 속 사건의 한 부분 — 그때 그
      자리에 있던 사람·대상이 지나간 자리·쓴 글을 받을 사람). #971 아침 재설계에서 고르기 검사
      (nextOthers·MATERIAL_CHOICE·NEXT_TOLD)와 미리 말함(NEXT_EARLY)은 뺐다 — 답으로 다음 행동을
      고르게 하니 매일 '사람 셋 늘어놓고 하나 고르기' 문제가 됨(20테마 측정 7/20)
    """
    kind = next_kind(d)
    if not kind:
        return []
    day = d["day"]
    target = str(d.get("nextTarget") or "").strip()
    if not target:
        return [f"REQUIRED {day}.nextTarget"]
    bad: list[str] = []
    if len(target) > TEXT_MAX["nextTarget"]:
        bad.append(f"LENGTH {day}.nextTarget {len(target)}자 > {TEXT_MAX['nextTarget']}")
    name = compact(target)
    people = {compact(c.get("name")) for c in theme.get("characters") or []} - {""}
    why = ""
    if kind != PLACE and (name in people or any(p and p in name for p in people)):
        why = "등장인물(이야기 속 사람은 처음부터 물어보면 됨, 그날 처음 만나는 사람으로)"
    elif kind != PLACE and name == compact(d.get("helper")):
        why = "그날 장소 사람과 같음(처음부터 말하면 됨, 다른 사람으로)"
    elif name in {
        compact(x.get("nextTarget"))
        for x in theme.get("days") or []
        if x.get("day") != day and next_kind(x)
    }:
        why = "다른 요일과 같은 다음 행동(같은 사람·곳이 두 번 단서를 주면 처음부터 말하면 됨)"
    elif NEXT_JOSA_END.search(target):
        why = "끝에 조사가 붙음(학생 화면 이름표 — '숲 해설사님께' 대신 '숲 해설사님')"
    elif same_as_place(d):
        why = "그날 장소 이름과 같음(이미 와 있는 곳 — 장소 안·곁의 다른 자리·처음 만나는 사람으로)"
    elif (t := compact(theme.get("target"))) and (t in name or name in t):
        why = "찾는 대상과 같음"
    elif named := [c for c in theme.get("candidates") or [] if c and compact(c) in name]:
        why = f"후보 이름 {named}이 들어감(답이 드러남)"
    else:
        table, _ = feature_table(theme)
        values = sorted({v for vals in table.values() for v in vals.values() if v})
        if hits := [v for v in values if mentions_value(v, target)]:
            why = f"특징 값 낱말 {hits}이 들어감(단서보다 먼저 값을 알려 주거나 단서와 어긋남)"
    if why:
        bad.append(f"NEXT_SOURCE {day} nextTarget {why}")
    material = str(d.get("missionMaterial") or "")
    if not mentions_next(d, material):
        bad.append(
            f"MATERIAL_NEXT {day} missionMaterial에 다음 행동({NEXT_KO[kind]} '{target}')이 없음 — "
            "그때 그 자리에 있던 사람·대상이 지나간 자리·쓴 글을 받을 사람으로 사건 이야기 속에 "
            "낱말 그대로 넣음"
        )
    return bad


def helper_problems(theme: Theme) -> list[str]:
    """돕는 사람이 등장인물·찾는 대상·후보면 그날 돕는 사람을 바꿔 씀(HELPER_SAME, #971 자유도부터
    앞 요일과 같은 사람·사람 없는 날은 됨).

    실측 r782-ways-rd4: 등장인물(떡집 사장님·캠핑장 관리인)이 매일 돕는 사람이 되어 같은 사람이 사흘
    '도와주면 본 걸 알려 줄게'를 함('왜 처음부터 안 알려 줘?'). 바꾸는 날은 helper와, 옛 호칭이
    나오는 그날 장면 메모·수사 연결 문장·미션 지문·오늘 온 까닭을 함께 고쳐 씀(그 요일만 한 호출).
    사흘 이상이면 HELPER_WEEK로 줄거리를 다시 만든다.
    """
    taken = {compact(c.get("name")) for c in theme.get("characters") or []}
    taken |= {compact(theme.get("target")), *(compact(c) for c in theme.get("candidates") or [])}
    taken.discard("")
    bad: list[str] = []
    flagged: list[str] = []
    for d in theme.get("days") or []:
        name = compact(d.get("helper"))
        if not name:
            continue
        # #782 설계 v10: 국어 부탁 날 배정 호칭 검사는 뺌(모델이 그날 일을 하는 사람을 정함).
        # #782 설계 v11: 억지는 미션 검토 STORY_LINK·글 검토·측정 판정이 봄(review_helpers 뺌)
        # #971 자유도(2026-11-25): 같은 사람이 여러 날 나와도 됨(앞 요일과 같음 검사 뺌)
        why = "등장인물·찾는 대상·후보가 돕는 사람" if name in taken else ""
        if not why:
            continue
        flagged.append(d["day"])
        old = str(d.get("helper") or "")
        words = [w for w in old.split() if len(w) >= 2] or [old]
        fields = ["helper"] + [
            k
            # 다음 날 오늘 온 까닭의 옛 호칭은 아래에서 따로(#782 설계 v7)
            for k in ("sceneNote", "missionHook", "missionMaterial")
            if any(w in str(d.get(k) or "") for w in words)
        ]
        # #782 설계 v7: 다음 날 오늘 온 까닭에 옛 호칭이 있으면 그 칸도(어제 일은 이름 없이 써도 됨)
        days_all = theme.get("days") or []
        after = days_all[days_all.index(d) + 1] if days_all.index(d) + 1 < len(days_all) else None
        if after and any(w in str(after.get("dayStep") or "") for w in words):
            bad.append(
                f"HELPER_SAME {after['day']} dayStep 어제 돕는 사람 호칭이 바뀜('{old}'): "
                "옛 호칭을 빼고 씀"
            )
        bad += [
            f"HELPER_SAME {d['day']} {k} {why}('{old}'): "
            + (
                "그날 성취기준의 일을 하는 다른 사람으로"
                if helper_use_day(theme, d)
                else "그 장소에 있는 다른 사람으로"
            )
            + " 바꾸고 이 칸의 옛 호칭도 새 호칭으로"
            for k in fields
        ]
    # 사흘 이상이면 칸 고쳐 쓰기로 이야기 절반을 바꾸게 되어(실측 r782-ways-rd4 초3·초4는 칸 18개)
    # 줄거리를 다시 만든다(FIX_REASON에 없는 코드)
    if len(flagged) >= HELPER_REGEN_DAYS:
        return [
            f"HELPER_WEEK 돕는 사람이 {len(flagged)}일({'·'.join(flagged)}) 등장인물이거나 "
            "찾는 대상·후보임(그날 장소에 어울리는 다른 사람으로)"
        ]
    return bad


def kind_fits(kind: StoryType, feature: str | None, evidence: str | None) -> bool:
    """그날 특징을 그 증거 종류로 알 수 있는지. 사실표 특징은 표의 kinds, 그 밖은 흔적만 본다
    (TRACE면 traceable, 목격·기록은 어떤 특징이든 됨 — #535부터의 규칙 그대로)."""
    if not feature:  # 사건 단서(특징 없음)는 어떤 증거 종류로도 씀
        return True
    table = kind.facts
    allowed = table.kinds_of(feature or "") if table is not None else None
    if allowed is not None:
        return evidence in allowed
    return evidence != "TRACE" or traceable(feature, kind)


def fit_evidence_plan(theme: Theme) -> list[str]:
    """흔적 배정을 흔적으로 남을 수 있는 특징의 날로 옮긴다(#535 6차, 요일별 강제 배정은 유지).

    배정은 줄거리보다 먼저 정해지고 특징은 모델이 고르므로, 줄거리를 만든 뒤 흔적 날 특징이 흔적에
    남지 않는 것(빛·소리 등)이면 흔적이 맞는 다른 날(목격 날 먼저, 다음 기록 날)과 배정을 통째로
    바꾼다(기록 매체도 함께 옮김). 맞는 날이 없으면 그 날을 목격으로 바꾼다(요일마다 증거가 섞이는
    목표는 유지, 흔적 0개가 될 수 있음). 바뀐 요일 목록을 돌려주고 evidencePlan을 고친다.
    """
    plan = theme.get("evidencePlan") or {}
    if not plan:
        return []
    feat = {
        d.get("day"): (d.get("condition") or {}).get("feature") for d in theme.get("days") or []
    }
    kind = story_type(theme)
    changed: list[str] = []
    for day in DAYS:
        slot = plan.get(day) or {}
        if kind_fits(kind, feat.get(day), slot.get("kind")):
            continue
        mine = slot.get("kind")
        # 바꿔도 두 날 모두 맞는 날(목격 날 먼저, 다음 기록·흔적 날). 사실표 특징이면 목격·기록 날도
        # 바뀔 수 있음(#634 ②: 소리를 목격 날에 둔 경우)
        order = [
            o
            for k in ("SIGHTING", "RECORD", "TRACE")
            for o in DAYS
            if o != day and (plan.get(o) or {}).get("kind") == k and k != mine
        ]
        swap = next(
            (
                o
                for o in order
                if kind_fits(kind, feat.get(day), (plan.get(o) or {}).get("kind"))
                and kind_fits(kind, feat.get(o), mine)
            ),
            None,
        )
        if swap:
            plan[day], plan[swap] = plan[swap], plan[day]
            # 단서 종류('발자국'은 흔적 날, '목격'·'기록'은 그 날)도 배정을 따라 함께 바꿈
            a, b = theme_day(theme, day), theme_day(theme, swap)
            a["clueType"], b["clueType"] = b.get("clueType"), a.get("clueType")
            changed += [day, swap]
        else:
            # 맞는 짝이 없으면 그 특징으로 알 수 있는 종류로 바꿈(흔적이 아니면 목격 먼저, 기록이면
            # 아직 안 쓴 매체). 요일마다 증거가 섞이는 목표는 유지(구성이 조금 바뀔 수 있음)
            new = next(
                (k for k in ("SIGHTING", "RECORD", "TRACE") if kind_fits(kind, feat.get(day), k)),
                "SIGHTING",
            )
            used_media = {(plan.get(o) or {}).get("medium") for o in DAYS}
            medium = next((m for m in RECORD_MEDIA if m not in used_media), RECORD_MEDIA[0])
            plan[day] = {"kind": new, "medium": medium if new == "RECORD" else None}
            d = theme_day(theme, day)
            used = {x.get("clueType") for x in theme.get("days") or []}
            want = {"SIGHTING": "목격", "RECORD": "기록", "TRACE": "발자국"}[new]
            if d.get("clueType") in ("발자국", "목격", "기록") and want not in used:
                d["clueType"] = want
            changed.append(day)
    theme["evidencePlan"] = plan
    return list(dict.fromkeys(changed))


def fit_media(theme: Theme) -> list[str]:
    """기록 날 매체를 그날 특징에 맞춘다(사실표 media, #634 ⑤ 설계 17.8.18 틈 5).

    배정은 줄거리보다 먼저 정해져 소리 특징 날에 사진이 올 수 있음. 맞지 않으면 다른 날이 쓰지
    않는 맞는 매체로 바꾸고(없으면 맞는 매체 첫째) 바뀐 요일을 돌려준다(그날 단서·증거 발견 줄은
    CLUE_EVIDENCE 칸 고쳐 쓰기).
    """
    plan = theme.get("evidencePlan") or {}
    table = story_type(theme).facts
    if not plan or table is None or not table.media:
        return []
    changed = []
    for d in theme.get("days") or []:
        slot = plan.get(d.get("day")) or {}
        allowed = table.media_of(str((d.get("condition") or {}).get("feature") or ""))
        if slot.get("kind") != "RECORD" or allowed is None or slot.get("medium") in allowed:
            continue
        used = {(plan.get(o) or {}).get("medium") for o in DAYS if o != d.get("day")}
        ordered = [m for m in RECORD_MEDIA if m in allowed]
        slot["medium"] = next((m for m in ordered if m not in used), ordered[0])
        changed.append(d["day"])
    theme["evidencePlan"] = plan
    return changed


def target_words(theme: Theme) -> list[str]:
    """흔적 단서가 누구의 흔적인지 밝힐 때 쓸 찾는 대상 낱말(마지막 낱말과, 이름이면 그 앞 명사).

    동물 주인공 가족은 '동물'로 고정(#634: target이 '눈길에 발자국을 남긴 동물'처럼 설명 글이라
    앞 낱말 '남긴'이 대상 낱말로 뽑혔음, 설계 17.8.5).
    탈것 찾기는 '탈것'·'바퀴'(#634 ④, families.owner_words).
    """
    if owner := story_type(theme).owner_words:
        return list(owner)
    toks = [t for t in re.split(r"\s+", str(theme.get("target") or "").strip()) if t]
    if not toks:
        return []
    words = [toks[-1]]
    if (
        len(toks) >= 2
        and len(toks[-2]) >= 2
        and not re.search(r"(의|께|은|는|한|된|운|던|든|난|큰|작은)$", toks[-2])
        and not _adnominal(toks[-2])
    ):
        words.append(toks[-2])
    return words


PERSON_OF_TARGET = re.compile(r"^\s*(.+?)(?:이|가) 타고 온")


def clue_person(theme: Theme) -> str | None:
    """모든 단서에 넣을 낱말(CLUE_OWNER, 공백 뺀 꼴): 탈것 찾기의 온 사람('삼촌이 타고 온 탈것' →
    '삼촌'), 소리 탐정의 '소리'(families.clue_word). 그 밖·형식 밖은 None."""
    return story_type(theme).clue_word or arrival_person(theme)


def arrival_person(theme: Theme) -> str | None:
    """탈것 찾기의 온 사람(공백 뺀 꼴, '삼촌이 타고 온 탈것' → '삼촌'), 그 밖·형식 밖은 None."""
    if story_type(theme).code != "VEHICLE":
        return None
    m = PERSON_OF_TARGET.match(str(theme.get("target") or ""))
    return compact(m.group(1)) if m else None


def _adnominal(word: str) -> bool:
    """꾸미는 말(끝 글자 받침이 ㄴ·ㄹ: '숨긴'·'남긴'·'잃어버릴')인지. 대상 낱말에서 뺀다(#634 작은
    실측: '할아버지가 숨긴 타임캡슐'의 '숨긴'이 대상 낱말이 됨). 받침 ㄴ으로 끝나는 명사('도서관')도
    빠지지만 마지막 낱말이 남아 흔적 단서 검사는 그대로 됨."""
    last = word[-1]
    if not "가" <= last <= "힣":
        return False
    return (ord(last) - 0xAC00) % 28 in (4, 8)  # 받침 ㄴ(4)·ㄹ(8)


def apply_facts(theme: Theme) -> list[str]:
    """사실표 종류(동물·선물·재료)의 특징 표 값을 사실표 값으로 맞춘다(#634, 사실표는 families).

    모델이 지은 동물 특징이 틀려 글 검토 CLUE_LOGIC으로 줄거리를 되풀이했음(1차 작은 실측). 표 밖
    후보·특징은 그대로 두고 check_theme이 FACT_TABLE로 다시 만들게 한다. 값을 바꾼 특징 이름을
    돌려준다(그 특징을 쓰는 날 단서는 칸 고쳐 쓰기).
    """
    table = story_type(theme).facts
    if table is None:
        return []
    changed = []
    for f in theme.get("features") or []:
        name = str(f.get("name") or "")
        old = {str(v.get("candidate")): v.get("value") for v in f.get("values") or []}
        for v in f.get("values") or []:
            fact = table.fact(str(v.get("candidate") or ""), name)
            if fact is not None and v.get("value") != fact:
                v["value"] = fact
                changed.append(name)
        if name not in changed:
            continue
        new = {str(v.get("candidate")): v.get("value") for v in f.get("values") or []}
        # 그 특징을 쓰는 날 허용 값은 '허용하던 후보'의 새 값으로 옮김(빼려던 후보를 그대로 두는
        # 뜻). 겹쳐서 논리가 깨지면 뒤의 repair_logic·check_logic이 봄
        for d in theme.get("days") or []:
            cond = d.get("condition") or {}
            if cond.get("feature") != name:
                continue
            kept = [c for c, val in old.items() if val in (cond.get("allowed") or [])]
            cond["allowed"] = list(dict.fromkeys(str(new[c]) for c in kept if c in new))
    return list(dict.fromkeys(changed))


def fact_table_problems(theme: Theme) -> list[str]:
    """후보·특징이 사실표 안인지, 값이 표 값인지(FACT_TABLE, 줄거리 다시 생성)."""
    table = story_type(theme).facts
    if table is None:
        return []
    bad = []
    outside = [c for c in theme.get("candidates") or [] if c.strip() not in table.rows]
    if outside:
        bad.append(
            f"FACT_TABLE 후보 {outside}는 {table.name} 사실표 밖(표 이름 그대로: "
            f"{list(table.rows)})"
        )
    names = [f.get("name") for f in theme.get("features") or []]
    if odd := [n for n in names if n not in table.features]:
        bad.append(
            f"FACT_TABLE 특징 {odd}는 {table.name} 사실표 밖"
            f"(표 특징 이름 그대로: {list(table.features)})"
        )
    wrong = [
        f"{f.get('name')}·{v.get('candidate')}"
        for f in theme.get("features") or []
        for v in f.get("values") or []
        if (fact := table.fact(str(v.get("candidate") or ""), str(f.get("name") or "")))
        and v.get("value") != fact
    ]
    if wrong:
        bad.append(f"FACT_TABLE 특징 값이 사실표와 다름 {wrong}")
    # 한 범주(#634 ⑤ 이슈 결정: 소리 탐정 후보는 동물만 또는 물건만)
    kinds = {table.group(c) for c in theme.get("candidates") or [] if table.group(str(c))}
    if table.groups and len(kinds) > 1:
        bad.append(
            f"SAME_KIND 후보 {theme.get('candidates')}가 여러 범주({sorted(kinds)})에 걸침(한 "
            "범주에서만 4개)"
        )
    # 코드가 정한 후보 4개·정답(plan_theme 내부 칸 candidatePlan, 같은 씨앗). 사실표가 있는 모든
    # 종류(#782, 처음에는 소리 탐정만 — #634 ⑤)
    plan = theme.get("candidatePlan") or {}
    if (
        plan
        and len(kinds) <= 1
        and (
            sorted(str(c).strip() for c in theme.get("candidates") or [])
            != sorted(plan.get("candidates") or [])
            or str(theme.get("answer") or "").strip() != plan.get("answer")
        )
    ):
        bad.append(
            f"SAME_KIND 후보·정답이 정해진 것과 다름(candidates {plan.get('candidates')}, "
            f"answer {plan.get('answer')} 그대로)"
        )
    # 소리 탐정(strict_facts): 후보끼리 값이 모두 같은 특징은 단서가 될 수 없고 시작 이야기의
    # '밤마다'가 그 단서를 앞질러 말함(⑤ 판정 실측 글 검토 ANSWER_HINT: 동물 후보의 '매일 밤')
    if story_type(theme).strict_facts:
        cands = [str(c).strip() for c in theme.get("candidates") or []]
        used = [n for n in names if n in table.features]
        if flat := [f for f in flat_features(table, cands) if f in used]:
            bad.append(
                f"FACT_TABLE 특징 {flat}는 후보 {cands}의 값이 모두 같아 단서가 될 수 없음"
                "(features에서 뺌)"
            )
    # 정답을 다른 후보와 있는 값 특징만으로 가를 수 있어야 함(#634 ④: 없는 값은 단서로 못 쓰고,
    # 모든 값이 같은 후보(오전 10시·오후 3시)는 정답을 가릴 수 없음)
    answer = str(theme.get("answer") or "").strip()
    used = [n for n in names if n in table.features]
    if answer in table.rows and used:
        stuck = [
            c.strip()
            for c in theme.get("candidates") or []
            if c.strip() != answer
            and c.strip() in table.rows
            and not table.separable(answer, c.strip(), used)
        ]
        if stuck:
            note = f", 없는 값 {sorted(table.absent)}은 단서로 못 씀" if table.absent else ""
            bad.append(
                f"FACT_TABLE 정답 {answer}을 후보 {stuck}와 features {used}의 있는 값만으로 가를 "
                "수 "
                f"없음{note}(후보를 바꾸거나 가를 특징을 features에 넣음)"
            )
    return bad


def outro_other_candidates(theme: Theme) -> list[str]:
    """시간 탐정 마무리 장면(outroStory)에 나온 정답 아닌 후보 시각(OUTRO_ANSWER, 칸 고쳐 쓰기).

    코드 정리는 정답만 남았다고 하는데 모델의 마무리 장면이 다른 시각을 확인해 모순(④ 판정 실측:
    정답 오전 10시인데 '사서가 낮 12시라고 확인'). 정답 이름을 지운 뒤 다른 후보 이름·머리
    낱말('7시')을 찾는다(정답 '저녁 7시'와 후보 '아침 7시'처럼 머리 낱말이 같으면 정답을 다 써야
    통과).
    """
    if not story_type(theme).outro_check or "outroStory" not in theme:
        return []
    answer = compact(theme.get("answer"))
    text = compact(theme.get("outroStory")).replace(answer, "") if answer else ""
    found = []
    for c in theme.get("candidates") or []:
        if compact(c) == answer:
            continue
        words = [compact(c), *[compact(t) for t in str(c).split()[-1:]]]
        if any(w and w in text for w in words):
            found.append(str(c).strip())
    return found


def flat_features(table: Any, cands: list[str]) -> list[str]:
    """그 후보들의 값이 모두 같은 사실표 특징(표 밖 후보가 있으면 빈 목록)."""
    if not cands or any(c not in table.rows for c in cands):
        return []
    return [f for f in table.features if len({table.fact(c, f) for c in cands}) == 1]


def clue_absent_problems(theme: Theme) -> list[str]:
    """단서 조건에 '없는 값'(CLUE_ABSENT, 줄거리 다시 생성). 그날 특징을 바꿔야 해서 문장만 고쳐
    쓰는 것으로는 못 고침(#634 ④ 설계 17.8.17)."""
    table = story_type(theme).facts
    if table is None or not table.absent:
        return []
    bad = []
    for d in theme.get("days") or []:
        cond = d.get("condition") or {}
        if hits := [a for a in cond.get("allowed") or [] if a in table.absent]:
            bad.append(
                f"CLUE_ABSENT {d['day']} 단서 조건에 없는 값 {hits}(무엇이 없다는 말은 근거가 "
                "약함 — 정답의 값이 있는 값인 특징으로 단서를 씀)"
            )
    return bad


def place_problems(theme: Theme) -> list[str]:
    """장소가 맞아야 둘 수 있는 후보(VEHICLE_PLACE: 여객선은 물가에서만, 줄거리 다시 생성)."""
    t = story_type(theme)
    if not t.place_needs:
        return []
    text = " ".join(
        [
            str(theme.get("world") or ""),
            intro_story(theme),
            *(str(d.get("place") or "") for d in theme.get("days") or []),
        ]
    )
    cands = [str(c).strip() for c in theme.get("candidates") or []]
    where = {
        "여객선": "물가 장소에서만(world·intro에 바다·강가·항구 같은 물가 말이 없음",
        "경운기": "시골·농장에서만(world·intro에 시골·농장·밭길 같은 말이 없음",
    }
    return [
        f"VEHICLE_PLACE 후보 {name}은 {where.get(name, '맞는 장소에서만(')} — 후보를 바꾸거나 "
        "맞는 장소로)"
        for name, need in t.place_needs
        if name in cands and not need.search(text)
    ]


# 시간 탐정(#634 ④): 그때가 곧 정답이라 엔딩 전 글의 어떤 시각도 답을 흘림(후보 시각이 아니어도
# '오전 9시 수업'처럼 시각을 쓰면 후보와 견주게 됨). 숫자 시각, 우리말 시각('세 시'), 정오·자정.
# '2시간'·'두 시장'처럼 시각이 아닌 말은 뒤 글자로 뺌
TIME_WORD = re.compile(
    r"\d{1,2}\s?시(?![가-힣])|\d{1,2}\s?시(?=[에쯤부까였반의엔가이도])"
    r"|(?<![가-힣])(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|열한|열두)\s?시"
    r"(?=\s|$|[에쯤부까였반의엔가이도,.!?])"
    r"|정오|자정"
)
# #782 설계 v10: 시간 탐정 단서의 '시각'·'몇 시'(숫자가 없어도 시각이 적힌 기록이라는 말).
# '몇 시간'은 뺌
CLOCK_MENTION = re.compile(r"시각|몇\s?시(?!간)")


# #782 설계 v4: 시간 탐정 시작 이야기는 그 일을 알아챈 그날이라 때를 가리키는 말이 정답 시각과
# 어긋나거나 미리 알려 줌(3차 way5b "점심을 먹고 온 아이가 먹이 준 일이 끝난 걸 앎"인데 정답 오후
# 3시). 다른 요일 장면의 '아침에'는 다른 날이라 그대로 둠
DAYPART = re.compile(r"아침|점심|저녁|오전|오후|새벽|해 질|해가 지|(?<![가-힣])낮|(?<![가-힣])밤")
# #782 설계 v4: 소리 탐정의 '밤마다'는 특징 '소리 나는 밤' 값(매일 밤·비 오는 밤·바람 부는 밤)을
# 미리 말하거나 어긋남(3차 snd4: 시작 "손님들도 밤마다 들었다" 뒤 단서 "매일 밤 났다")
# 표 값 낱말('매일 밤' 등)은 기존 검사(ANSWER_FACT·strict_facts)가 잡으므로 같은 뜻의 말만. 후보가
# 모두 같은 값이면(동물은 모두 '매일 밤') 말해도 아무것도 알려 주지 않아 보지 않음
SOUND_NIGHT = re.compile(r"밤마다|날마다|매일매일")
# #782 설계 v4: 관리실에 맡겨 둔 대상인데 다른 곳에 맡겼다고 씀(3차 hand6b "준비실에 맡겼다")
KEPT_AT = re.compile(r"([가-힣]+)에\s?맡(?:겼|겨|긴|김)")
KEPT_FIELDS = ("clue", "sceneNote", "discovery", "missionMaterial", "missionHook")


def normalize_sound_target(theme: Theme) -> Theme:
    """소리 탐정 대상 글은 주제 글('밝힐 것')을 그대로 쓰는 칸이라 '밤마다'(특징 '소리 나는 밤' 값을
    미리 말함)를 코드가 '밤에'로 바꾼다(#782 설계 v4, 제자리). 씨앗은 learning에서 '밤에'로 고쳤고
    관리자 자유 글·예전 씨앗을 위해 둔다."""
    if story_type(theme).code == "SOUND":
        theme["target"] = SOUND_NIGHT.sub("밤에", str(theme.get("target") or ""))
    return theme


# #782 설계 v6: 맡겨 둔 대상은 맡기기 전에 그것을 줍거나 나르거나 맡긴 사람만 살필 수 있음(4차 측정
# hand5b: 분실물 선반의 장갑을 거리의 목수가 "내가 보니"로 살핌)
KEPT_TRACE_WHEN = re.compile(
    r"맡겨지기 전|맡기기 전|맡길 때|주울 때|주웠|배달|날랐|나를 때|나르|건넬|건넸|가져올|가져왔"
    r"|받을 때|받았을 때"
)
# 대상 물건 자체를 말하는 특징(맡긴 뒤에는 맡긴 곳 사람만 봄). 길바닥·대문·창문처럼 온 곳·
# 지나온 길의 특징은 아님(길 종류는 흔적 표에 바닥·재질도 있어 종류별 흔적 표로는 못 가름)
OBJECT_SELF_FEATURE = re.compile(
    r"묻은|밴|가루|무게|소리|냄새|향|틈|밑면|포장|매듭|붙은|끈|안쪽|완충재|흙빛|느낌"
)
# 단서 문장이 대상에 묻은·붙은·밴 것을 말하는 꼴(특징 이름이 '바닥 재질'이어도 "털장갑 털 사이
# 알갱이"·"털장갑 밑면의 흙"이면 대상 자체를 살핀 것 — 4차 hand5b)
OBJECT_ON = re.compile(r"묻은|묻어|묻었|붙은|붙어|밴 |배어|틈|털 사이|밑면|안쪽|겉면|표면")
# v7: 돕는 사람이 자기가 맡겼다고 하면 다른 날 맡긴 사람과 부딪힘(5차 hand6b: 월요일 "선생님이
# 맡기는 걸 봤어" ↔ 수요일 "내가 맡기기 전에")
# v8: '내가 맡아 두며·두고'(손에 든 것 종류 예시가 이 꼴이었음)
KEPT_SELF = re.compile(r"(?:내가|제가) (?:맡아 ?(?:둔|뒀|두었|놓은|놨|두며|두고)|맡기|맡겼)")
# #782 설계 v12: 출처 찾기 물건은 시작 이야기의 다른 사람(관리실 직원·선생님)이 주워 맡겼는데 돕는
# 사람이 자기가 줍거나 날랐다고 함(9차 hand5b '맡기기 전에 내가 털장갑을 나르며 맡아 보니'·hand6
# '내가 옮기며 보니' — 저장 결과 7·8·9차에서 5건 모두 실제 충돌, 잘못 잡은 것 0)
KEPT_CARRY = re.compile(
    r"(?:내가|제가)[^!?.]{0,20}(?:나르|날라|날랐|주워|주웠|주운|들고\s?(?:가|오|와)|옮기|옮겼)"
)
# #782 설계 v6: 아이가 직접 발견한 발자국은 흐릿해야 그 모양을 단서로 받는 게 말이 됨(4차
# new4b·new5)
SEEN_BLUR = re.compile(r"지워|뭉개|흐릿|흐려|알아보기 어렵|알아볼 수 없|반쯤|희미")
# #782 설계 v7: 잃어버린 것·보물 쪽지 시작 이야기에는 몇 시를 쓰지 않음(INTRO_CLOCK). v6
# EVENT_TIME은 시작 이야기의 첫 시각을 '알아챈 때'로 봤는데 "10시 25분 알아챔·10시 20분 무렵
# 놓침"이 같이 있거나 증거가 "9시가 되기 전"이면 맞는 글을 잡았음(5차 오탐 3, auto5 7번 걸려
# 마감). 시각은 증거 칸에만 두면 알아챈 때와 엇갈릴 수 없음(4차 new5b)
CLOCK = re.compile(r"(?<!\d)(\d{1,2})\s?시(?!간)(?:\s?(\d{1,2})\s?분)?")
# v8: '오후 세 시'처럼 한글 수도
KO_CLOCK = re.compile(
    r"(?<![가-힣])(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|열한|열두)\s?시(?![간작])"
)


def object_self_trace(theme: Theme, day: dict) -> bool:
    """맡겨 둔 대상 자체의 흔적 단서인지(#782 설계 v6): 맡겨 두는 종류 + 이어 가기 날 + 흔적 +
    대상 물건 특징."""
    feature = str((day.get("condition") or {}).get("feature") or "")
    clue = str(day.get("clue") or "")
    return (
        kept_target(theme)
        and mission_way(day) == FOLLOW
        and (day.get("evidence") or {}).get("kind") == "TRACE"
        and (
            bool(OBJECT_SELF_FEATURE.search(feature))
            or (names_target(theme, clue) and bool(OBJECT_ON.search(clue)))
        )
    )


def kept_trace_problems(theme: Theme) -> list[str]:
    """맡겨 둔 대상을 지금 살핀 것처럼 쓴 흔적 단서(KEPT_TRACE)·다른 사람이 맡아 둔 말
    (KEPT_PLACE)."""
    if not kept_target(theme):
        return []
    bad = []
    for d in theme.get("days") or []:
        clue = str(d.get("clue") or "")
        if object_self_trace(theme, d) and not KEPT_TRACE_WHEN.search(clue):
            bad.append(
                f"KEPT_TRACE {d['day']} clue 관리실에 맡겨 둔 대상을 지금 살핀 것처럼 씀(맡겨지기 "
                "전에 본 것으로, '맡겨지기 전에 내가 보니 ~')"
            )
        if (
            story_type(theme).code == "ORIGIN"
            and theme_branch(theme) != "동물"
            and KEPT_CARRY.search(clue)
        ):
            bad.append(
                f"KEPT_CARRY {d['day']} clue 물건은 시작 이야기의 사람이 주워 맡겼는데 돕는 사람이 "
                "자기가 줍거나 날랐다고 씀(맡겨지기 전에 그 물건이 놓여 있을 때나 주운 사람이 들고 "
                "지날 때 곁에서 본 것으로, '맡겨지기 전에 그 ○○가 놓여 있을 때 보니 ~')"
            )
        # #971: 이어 가기 날 단서를 말하는 사람은 다음 행동으로 만난 사람(nextTarget)
        teller = str((d.get("nextTarget") if next_kind(d) else d.get("helper")) or "")
        if KEPT_SELF.search(clue) and "관리실" not in teller:
            bad.append(
                f"KEPT_PLACE {d['day']} clue 대상은 관리실에 맡겨 두었는데 단서를 말하는 사람이 "
                "자기가 맡아 두었거나 맡겼다고 씀(맡긴 곳은 관리실, 그 사람은 맡겨지기 전에 본 "
                "사람)"
            )
    return bad


def seen_trace_problems(theme: Theme) -> list[str]:
    """동물 종류 시작 이야기·사건에서 아이가 본 발자국이 또렷하면(SEEN_TRACE, 칸 고쳐 쓰기)."""
    if story_type(theme).code not in ("PRANK", "FOOTPRINT"):
        return []
    fields = (("intro", intro_story(theme)), ("incident", str(theme.get("incident") or "")))
    return [
        f"SEEN_TRACE {key}에 아이가 본 발자국이 또렷함(반쯤 지워지거나 뭉개져 모양을 알아볼 수 "
        f"없게 "
        "— 또렷한 모양은 먼저 본 사람이 알려 주는 단서)"
        for key, text in fields
        if "발자국" in text and not SEEN_BLUR.search(text)
    ]


def intro_clock_problems(theme: Theme) -> list[str]:
    """잃어버린 것·보물 쪽지 시작 이야기(모델 몫)에 몇 시가 있으면(INTRO_CLOCK, 시작 이야기 고쳐
    쓰기, #782 설계 v7)."""
    if story_type(theme).code not in ("LOST", "TREASURE"):
        return []
    found = CLOCK.search(intro_story(theme)) or KO_CLOCK.search(intro_story(theme))
    return (
        [
            f"INTRO_CLOCK intro에 몇 시('{found.group(0)}')를 씀(이 종류의 시작 이야기에는 "
            "시각을 쓰지 않음 — 시각은 증거 칸에만, 오후·저녁 같은 말은 됨)"
        ]
        if found
        else []
    )


def intro_story_problems(theme: Theme) -> list[str]:
    """시작 이야기·큰 질문이 그날 단서 특징을 미리 말하거나 어긋나는 꼴(칸 고쳐 쓰기, #782 v4)."""
    t = story_type(theme)
    bad = []
    # 모델 몫(introStory)이 따로 있을 때만 봄(합친 intro에는 코드가 붙인 마을 규칙 '오후 7시')
    if t.hide_times and "introStory" in theme and (m := DAYPART.search(intro_story(theme))):
        bad.append(
            f"TIME_WORD intro에 때를 가리키는 말 '{m.group()}'(시작 이야기는 그 일을 알아챈 때를 "
            "말하지 않음 — 정답 시각과 어긋나거나 미리 알려 줌)"
        )
    nights = feature_table(theme)[0].get("소리 나는 밤") or {}
    if t.code == "SOUND" and len(set(nights.values())) > 1:
        for key in ("intro", "bigQuestion"):
            text = intro_story(theme) if key == "intro" else str(theme.get(key) or "")
            if m := SOUND_NIGHT.search(text):
                bad.append(
                    f"SOUND_NIGHT {key}에 '{m.group()}'(어느 밤에 나는지가 단서 특징이라 "
                    f"'밤에'로만)"
                )
    if kept_target(theme):
        for d in theme.get("days") or []:
            for key in KEPT_FIELDS:
                text = str(d.get(key) or "")
                m = KEPT_AT.search(text)
                # 찾는 대상 낱말이 함께 있을 때만(지문의 '가방을 사물함에 맡겼다' 같은 딴
                # 이야기 제외)
                if m and "관리실" not in m.group(1) and names_target(theme, text):
                    bad.append(
                        f"KEPT_PLACE {d['day']} {key} 대상은 관리실에 맡겨 두었는데 "
                        f"'{m.group(0)}'(다른 곳에 맡겼다고 쓰지 않음)"
                    )
    return bad


def time_word_problems(theme: Theme) -> list[str]:
    """시각을 감추는 종류(시간 탐정)의 엔딩 전 글·단서에 시각(TIME_WORD, 칸 고쳐 쓰기)."""
    if not story_type(theme).hide_times:
        return []
    fields = [*candidate_name_fields(theme)]
    fields += [(f"{d['day']}.clue", str(d.get("clue") or "")) for d in theme.get("days") or []]
    bad = []
    for path, text in fields:
        if m := TIME_WORD.search(text):
            bad.append(
                f"TIME_WORD {path}에 시각 '{m.group()}'(그때가 정답이라 엔딩 전 글에 시각을 "
                "쓰지 않음 — '그 일을 할 때'·'아침에'처럼)"
            )
        # #782 설계 v10: 단서에 시각이 적혔다는 말('일지에 그 시각이 적혀 있어')도 그때를 바로 알려
        # 주는 기록이라 시간 탐정 단서에 쓰지 않음(숫자 시각이 없어도)
        elif path.endswith(".clue") and (m := CLOCK_MENTION.search(text)):
            bad.append(
                f"TIME_WORD {path}에 시각이 적혔다는 말 '{m.group()}'(그때가 정답이라 시각이 적힌 "
                "기록이면 단서 없이 풀림 — 그때 보이거나 들린 것으로)"
            )
    return bad


def answer_facts(theme: Theme) -> list[str]:
    """정답만 가진 사실표 값(다른 후보 누구도 같은 특징에서 그 값을 갖지 않음). 엔딩 전 글에 나오면
    단서 없이 정답이 보인다(#634 ② 설계: '분홍빛 떡'이면 딸기, ANSWER_FACT)."""
    table = story_type(theme).facts
    answer = str(theme.get("answer") or "").strip()
    cands = [str(c).strip() for c in theme.get("candidates") or []]
    if table is None or answer not in table.rows:
        return []
    out = []
    for feature in table.features:
        mine = table.fact(answer, feature)
        others = {table.fact(c, feature) for c in cands if c != answer}
        if mine and mine not in others:
            out.append(mine)
    return out


def secret_values(theme: Theme) -> list[str]:
    """엔딩 전 글·미션·대화에 쓰지 않는 표 값. 보통은 정답만의 값(answer_facts), 소리 탐정처럼
    strict_facts인 종류는 그 테마 후보끼리 값이 갈리는 표 값 전부(후보 모두 같은 값은 정보가 없어
    허용, #634 ⑤ 설계 17.8.18 틈 4)."""
    t = story_type(theme)
    table = t.facts
    if table is None or not t.strict_facts:
        return answer_facts(theme)
    cands = [str(c).strip() for c in theme.get("candidates") or [] if str(c).strip() in table.rows]
    out: list[str] = []
    for feature in table.features:
        vals = [table.fact(c, feature) for c in cands]
        if len(set(vals)) > 1:
            out += [v for v in dict.fromkeys(vals) if v]
    return out


def answer_fact_hits(theme: Theme, text: str | None) -> list[str]:
    return [v for v in secret_values(theme) if compact(v) in compact(text)]


# 보물 쪽지(#634 ①): 숨긴 곳은 끝까지 모르는 답인데 엔딩 전 글이 '숨긴 자리에서 흔적을 찾았다'처럼
# 이미 아는 듯이 써서 글 검토 CLUE_LOGIC(1차 판정 2회 8번 중 7번이 보물 쪽지)
HIDE_SPOT = re.compile(r"숨(?:긴|겨 ?둔|겨 ?놓은) ?(?:자리|곳|장소|위치)")


# 산 가게 단서는 그 가게에서 '샀다'는 근거가 있어야 함(#634 ② 작은 실측 1~3차: "가게에 간·나온
# 모습만으로는 거기서 샀다는 근거가 없음"이 되풀이, 프롬프트로 좁혀도 남아 코드 검사로)
BUY_WORDS = re.compile(r"샀|사는|사 가|사 오|사러|사서|계산|영수증|스티커|구입|주문")
# 산 가게 특징과 단서에 꼭 있어야 할 산 물건 낱말. 마지막 확인에서 '상자를 산 가게'로 읽혀 글 검토
# CLUE_LOGIC("상자를 산 가게는 선물을 산 가게를 가르는 근거가 아님") → 특징 이름·단서에 산 물건을
# 밝힘
PROOF_FEATURES = {"선물을 산 가게": "선물", "재료를 산 가게": "재료"}


def clue_proof_problems(theme: Theme) -> list[str]:
    """산 가게 단서에 산 근거 말·산 물건 낱말이 없으면(CLUE_PROOF, 칸 고쳐 쓰기)."""
    if story_type(theme).facts is None:
        return []
    bad = []
    for d in theme.get("days") or []:
        feature = (d.get("condition") or {}).get("feature")
        if feature not in PROOF_FEATURES:
            continue
        clue = str(d.get("clue") or "")
        if not BUY_WORDS.search(clue):
            bad.append(
                f"CLUE_PROOF {d['day']} clue 산 가게 단서에 그 가게에서 산 근거(샀다·계산·영수증·"
                "스티커)가 없음(가게에 간·나온 모습만으로는 근거가 안 됨)"
            )
        elif (thing := PROOF_FEATURES[feature]) not in clue:
            bad.append(
                f"CLUE_PROOF {d['day']} clue 산 가게 단서에 '{thing}' 낱말이 없음(상자·다른 물건이 "
                f"아니라 {thing}을 산 가게임을 밝힘)"
            )
    return bad


def hide_spot_problems(theme: Theme) -> list[str]:
    """보물 쪽지 엔딩 전 글에 '숨긴 자리·숨긴 곳'(HIDE_SPOT, 칸 고쳐 쓰기)."""
    bad = []
    for d in theme.get("days") or []:
        for k in ("sceneNote", "discovery", "clue", "missionHook", "missionMaterial"):
            if m := HIDE_SPOT.search(str(d.get(k) or "")):
                bad.append(
                    f"HIDE_SPOT {d['day']} {k} 숨긴 곳은 아직 모르는데 '{m.group()}'이라고 씀"
                    "(보물을 들고 지나간 길·잠시 내려놓은 자리로)"
                )
    return bad


def names_target(theme: Theme, text: str | None) -> bool:
    """글에 찾는 대상 낱말이 있는지(한 글자 낱말은 낱말 첫머리만, mentions_value와 같은 규칙).

    한 글자 낱말을 대상 이름의 다른 낱말과 붙여 쓴 꼴도 인정한다('떡 모양 틀'의 '떡틀'·
    '모양틀', #535 7차 auto3d 오탐). 대상 이름에 있는 낱말과 붙은 것만 보므로 '볼게'의 '게'
    같은 말은 그대로 뺀다.
    """
    toks = [t for t in re.split(r"\s+", str(theme.get("target") or "").strip()) if t]
    for w in target_words(theme):
        if len(w) == 1:
            if re.search(rf"(?<![가-힣]){re.escape(w)}", text or ""):
                return True
            if any(compact(t + w) in compact(text) for t in toks if t != w):
                return True
        elif compact(w) in compact(text):
            return True
    return False


def candidate_words(theme: Theme) -> list[str]:
    """후보 이름과 머리 낱말('옆집 고양이' → '옆집 고양이'·'고양이'). 동물 주인공 가족 검사용."""
    words: list[str] = []
    for c in theme.get("candidates") or []:
        toks = [t for t in re.split(r"\s+", str(c).strip()) if t]
        words += [str(c).strip(), *toks[-1:]]
    return list(dict.fromkeys(w for w in words if w))


def candidate_names(theme: Theme, text: str | None) -> list[str]:
    """글에 나온 후보 이름·머리 낱말(#634 ③: 엔딩 전 글에 후보 동물을 내지 않음).

    두 글자 이상은 공백을 뺀 글에서 찾고, 한 글자 낱말('쥐'·'새')은 앞뒤가 다른 글자와 붙지 않은
    꼴(조사는 허용)만 본다('개울'·'소리'의 '개'·'소'는 빼려고).
    """
    found = []
    for w in candidate_words(theme):
        if len(compact(w)) == 1:
            pattern = (
                rf"(?<![가-힣]){re.escape(w)}(?:이|가|은|는|을|를|도|의|와|과|랑|야)?(?![가-힣])"
            )
            hit = re.search(pattern, text or "") is not None
        else:
            hit = compact(w) in compact(text)
        if hit:
            found.append(w)
    return found


# 낱말 뒤에 붙어도 같은 낱말로 보는 조사(#765 cut_names_target). 길게 붙는 것부터 시도함
JOSA = (
    r"(?:에서|에게|한테|처럼|까지|부터|이랑|으로|이나"
    r"|이|가|은|는|을|를|도|의|와|과|랑|만|에|로|나)?"
)


def cut_target_word(theme: Theme, text: str | None) -> str | None:
    """콘티 컷 설명에 나온 찾는 대상 이름·낱말(#765 CUT_TARGET), 없으면 None.

    대상 전체 이름(공백 무시), 대상 마지막 낱말이 한 낱말로 쓰인 것(뒤에 조사만 허용), 그 앞
    낱말(target_words, 꾸미는 말 빼고 — '강아지 보리'의 '강아지')은 뒤에 조사가 붙은 것만 본다.
    흔적 단서용 names_target처럼 공백을 뺀 글 안을 찾으면 '체험 배지'의 '체험'이 '체험관'에, '관찰
    통'의 '통'이 '통통'에 걸렸고, 앞 낱말을 조사 없이도 보면 '나무 이름표'의 '나무'가 수목원 장면
    '나무 사이의 빈 길'에, '전시 그림'의 '전시'가 '전시 담당 선생님'에 걸렸다(#535 실측 줄거리).
    """
    target = str(theme.get("target") or "").strip()
    if not target or not text:
        return None
    if compact(target) in compact(text):
        return target
    head, *front = target_words(theme)
    josa = JOSA.removesuffix("?")  # 앞 낱말은 조사가 꼭 붙어야
    for w, after in ((head, JOSA), *((w, josa) for w in front)):
        if re.search(rf"(?<![가-힣]){re.escape(w)}{after}(?![가-힣])", text):
            return w
    return None


def cut_names_target(theme: Theme, text: str | None) -> bool:
    return cut_target_word(theme, text) is not None


def cut_target_problems(theme: Theme) -> list[str]:
    """그림에 나오면 안 되는 대상·후보 이름이 콘티 scene·action에 있는지(#765, 칸 고쳐 쓰기).

    컷 설명은 그 컷 첫 그림·영상 지시와 그림 검토 SCENE_FIT에 그대로 들어가, 대상이 나오면 안 되는
    컷에 '강아지가 … 서 있다'고 쓰면 그리면 ANSWER_HINT, 안 그리면 SCENE_FIT으로 어느 쪽도 통과하지
    못한다(운영 2026-11-18 OUTRO2). 대상: 잃어버린 것·보물 쪽지는 target_cuts 밖 컷의 대상 이름,
    사실표 종류는 answer_cuts 밖 종료 컷의 후보 이름(families.StoryType.hidden_*_cuts).
    """
    t = story_type(theme)
    bad = []
    for scene, key in (("INTRO", "introCuts"), ("OUTRO", "outroCuts")):
        hidden = type_cuts(t, len(theme.get(key) or []) or CUTS)  # #779 컷 수에 맞춘 컷 번호
        for i, cut in enumerate(theme.get(key) or [], 1):
            for k in ("scene", "action"):
                text = str(cut.get(k) or "")
                if (scene, i) in hidden.hidden_target and (word := cut_target_word(theme, text)):
                    bad.append(
                        f"CUT_TARGET {key}{i}.{k} 대상이 나오지 않는 컷에 찾는 대상 낱말 "
                        f"'{word}'(없다는 말도 쓰지 않음)"
                    )
                if (scene, i) in hidden.hidden_candidate and (
                    names := candidate_names(theme, text)
                ):
                    bad.append(f"CUT_TARGET {key}{i}.{k} 후보가 나오지 않는 컷에 후보 이름 {names}")
                # #779: 동물을 뺀 종료 컷(target_off_cuts)에 '동물'로 쓰면 이름 검사를 지나가 그
                # 컷 그림에 동물이 나왔음(5차 콘티 종료 6컷 "동물이 길을 향한다")
                elif (scene, i) in t.target_off_cuts and (
                    word := next((w for w in t.owner_words if w in text), None)
                ):
                    bad.append(
                        f"CUT_TARGET {key}{i}.{k} 동물이 나오지 않는 컷에 '{word}'(이미 떠남)"
                    )
                # 탈것 찾기 시작 1컷(평소 모습)에 온 사람을 쓰면 2컷 "와 계시네!"(깜짝 방문)와
                # 어긋남(1단계 실측 2026-11-23, 1컷에 짐을 정리하는 삼촌)
                if (
                    (scene, i) == ("INTRO", 1)
                    and (who := arrival_person(theme))
                    and who in compact(text)
                ):
                    bad.append(
                        f"CUT_TARGET {key}{i}.{k} 시작 1컷(평소 모습)에 찾아올 사람 '{who}'"
                        "(2컷에서 처음 보임, 없다는 말도 쓰지 않음)"
                    )
    return bad


def candidate_name_fields(theme: Theme) -> list[tuple[str, str]]:
    """동물 주인공 가족에서 엔딩 전에 보이는 글 칸 [(경로, 글)](종료 이야기·종료 콘티·단서 빼고).

    단서는 학생이 그날 미션을 마친 뒤 보고 후보 목록과 함께 나오므로 뺀다(설계 17.8.5).
    """
    fields = [
        (k, intro_story(theme) if k == "intro" else str(theme.get(k) or ""))
        for k in (
            "title",
            "world",
            "intro",
            "bigQuestion",
            "styleNote",
            "outfit",
            "incident",
            "introPlace",
        )
    ]
    fields += [
        (f"{d['day']}.{k}", str(d.get(k) or ""))
        for d in theme.get("days") or []
        for k in (
            "place",
            "sceneNote",
            "discovery",
            "missionHook",
            "missionMaterial",
            "dayStep",
            "helper",
        )
    ]
    fields += [
        (f"characters.{c.get('name')}", f"{c.get('name') or ''} {c.get('look') or ''}")
        for c in theme.get("characters") or []
    ]
    fields += [
        (f"introCuts{i + 1}.{k}", str(c.get(k) or ""))
        for i, c in enumerate(theme.get("introCuts") or [])
        for k in ("scene", "action", "caption")
    ]
    return fields


def day_text_max(day: dict, key: str, theme: Theme | None = None) -> int:
    """요일 글 칸 상한. 흔적 날 단서는 대상 낱말을 넣으므로 TRACE_CLUE_MAX(기준안). #782 설계
    v8: 모든 단서에 온 사람·'소리' 낱말이 필요한 종류(탈것·소리 탐정, clue_person)도 같은 상한
    (빠지는 값 둘 + 사람 낱말 + '내 녹음에'를 넣으면 40자를 넘음)."""
    if key == "clue" and (
        (day.get("evidence") or {}).get("kind") == "TRACE"
        or (theme is not None and clue_person(theme))
    ):
        return TRACE_CLUE_MAX
    if key == "missionMaterial" and theme is not None and theme.get("grade") in MATERIAL_MAX:
        codes = frame_of(theme, str(day.get("day") or "")).get("codes") or []
        return material_max_for(int(theme["grade"]), codes)
    if key == "question":  # #971 새 흐름 문제 초안(학년별, 학년을 모르면 가장 긴 값)
        grade = (theme or {}).get("grade")
        return QUESTION_MAX.get(int(grade), max(QUESTION_MAX.values())) if grade else 280
    return TEXT_MAX[key]


NARRATION_QUOTE = re.compile(r"[‘“\"][^’”\"]*[’”\"]")


def narration_styles(text: str | None) -> set[str]:
    """이야기 글 문장 끝 말투(따옴표 속 말은 빼고): '다'로 끝나면 '-다', 그 밖 한글로 끝나면 '-어'.
    저장 142테마의 따옴표 밖 '다'로 끝나는 문장 227개가 모두 '-다' 말투였음(낱말 끝 '바다.' 같은
    오탐 0)."""
    plain = NARRATION_QUOTE.sub("", text or "")
    return {
        "-다" if e.endswith("다") else "-어" for e in re.findall(r"([가-힣]+)[.!?](?=\s|$)", plain)
    }


def narration_problems(theme: Theme) -> list[str]:
    """한 이야기 글 안에서 '-어'·'-다' 말투가 섞인 곳(NARRATION_RULE, 칸 고쳐 쓰기). 끝 이야기는
    정리(outroRecap)와 마무리 장면을 코드가 이어 붙이므로 둘을 함께 보고, 정리와 다른 쪽을 고침."""
    bad = []
    if len(narration_styles(intro_story(theme))) > 1:
        bad.append("NARRATION_MIX intro 시작 이야기 안에서 '-어'와 '-다' 말투가 섞임(하나로)")
    if "outroStory" in theme:
        recap = narration_styles(theme.get("outroRecap"))
        story = narration_styles(theme.get("outroStory"))
        if len(recap) > 1:
            bad.append("NARRATION_MIX outroRecap 끝맺음 정리 안에서 '-어'와 '-다' 말투가 섞임")
        elif len(story) > 1 or (recap and story and recap != story):
            want = next(iter(recap), "")
            bad.append(
                f"NARRATION_MIX outro 마무리 장면 말투가 섞이거나 앞 정리({want})와 다름 — 정리와 "
                "같은 말투로, 첫 문장은 정리에서 이어지게"
            )
    return bad


def intro_story(theme: Theme) -> str:
    """시작 이야기의 모델 몫(코드가 끝에 붙이는 규칙 문장 빼고). 엔딩 전 글 검사는 이것을 본다(마을
    규칙의 '낮 12시'·'오전 9시'가 후보 시각·정답 이름 검사에 걸리지 않게)."""
    return str(theme.get("introStory", theme.get("intro")) or "")


def compose_intro(theme: Theme) -> Theme:
    """시작 이야기 = 모델 몫 + 종류 규칙 문장(#634 ④ 시간 탐정 마을 규칙, families.intro_notes).

    규칙 문장의 말투는 모델 몫 끝에 맞춘다('…요.'면 '켜져요.', '…다.'면 '켜진다.', 그 밖은 '켜져.',
    종료 이야기 정리와 같은 방식). introStory가 없으면(사람이 쓴 테마·규칙 없는 종류) 그대로 둔다.
    """
    notes = story_type(theme).intro_notes
    if not notes or "introStory" not in theme:
        return theme
    story = str(theme.get("introStory") or "").strip()
    for note in notes:  # 모델이 규칙을 옮겨 써도 한 번만 붙게
        story = story.replace(note, "").strip()
    theme["introStory"] = story
    if re.search(r"요[.!?]?$", story):
        note = notes[0]
    elif re.search(r"다[.!?]?$", story):
        note = notes[1]
    else:
        note = notes[2]
    theme["intro"] = f"{story} {note}".strip()
    return theme


# #782 설계 v7(사용자 결정 2026-11-22): 오늘 온 까닭은 모델이 "오늘 여기 온 까닭"으로 쓴다. 코드
# 문장(v3)은 한 주가 같은 꼴이라 사용자가 거절했고("너무 똑같이 반복"), 어제 돕는 사람 이름을
# 꼭 넣게 한 v5는 그 사람이 하지 않은 부탁·소개·지시를 지어냈다(5차 화~금 92줄 중 들은 것만
# 말한 줄 10). 코드 문장은 빈 칸(예전 저장본)·두 번 고쳐도 걸릴 때·대화 첫 줄로 못 쓸 때만.
# 앞 요일 단서 결과는 말하지 않음(PREV_CLUE와 같은 뜻)
DAY_STEP_LATER = (
    "어제 들은 걸 떠올리며 {p}{ro} 와 봤어.",
    "{p}에서도 본 사람이 있을지 몰라 와 봤어.",
    "{p}{ro} 가면 더 알 수 있을 것 같았어.",
)


def day_step_text(theme: Theme, index: int) -> str:
    """그날 코드 오늘 온 까닭(월: 조사 시작, 화~금: 요일마다 다른 꼴). 40자 안이고 그날·앞 요일
    단서 값을 말하지 않는 꼴 중 첫 것. 장소 이름에 단서 값이 있으면 장소를 뺀 꼴."""
    days = theme.get("days") or []
    d = days[index]
    place = str(d.get("place") or "").strip()
    limit = TEXT_MAX["dayStep"]
    if index == 0:
        # #782 설계 v4: 모델이 쓴 대상 글은 넣지 않음(3차 way3b)
        options = [f"{place}에서 조사를 시작했어.", "오늘부터 조사를 시작했어."]
    else:
        form = DAY_STEP_LATER[(index - 1) % len(DAY_STEP_LATER)]
        options = [
            form.format(p=place, ro=josa_ro(place)),
            form.format(p="여기", ro="로"),
            "어제 들은 걸 떠올리며 여기로 와 봤어.",
        ]
    for text in options:
        if (
            len(text) <= limit
            and not early_values(d, text)
            and not prev_values(theme, d["day"], text)
        ):
            return text
    return options[-1]


def first_speaker(theme: Theme) -> str:
    """대화 첫 줄(오늘 온 까닭) 화자: 첫 등장인물(사건을 겪은 아이)."""
    chars = theme.get("characters") or []
    return str(chars[0].get("name") or "") if chars else "뭉치"


def day_step_of(theme: Theme, day: str) -> str:
    """그날 오늘 온 까닭. 예전 저장본(부분 다시 생성)처럼 칸이 비면 그 자리에서 코드 문장
    (#782 설계 v4 B4: 전에는 대화 첫 줄이 '(없음 …)'이 될 수 있었음)."""
    d = theme_day(theme, day)
    if step := str(d.get("dayStep") or "").strip():
        return step
    return day_step_text(theme, (theme.get("days") or []).index(d)) if d.get("place") else ""


def first_line_problems(theme: Theme, day: str, text: str) -> list[str]:
    """대화 첫 줄(첫 등장인물이 말하는 오늘 온 까닭)로 쓸 수 없는 까닭(#782 설계 v7). 대화 검사의
    줄 검사와 같은 것 — 첫 줄은 코드가 붙여 대화를 다시 만들어도 안 고쳐짐(5차: 월요일 까닭의 자기
    이름으로 통과 23개 중 9개 월요일 대화 빠짐)."""
    d = theme_day(theme, day)
    bad = []
    if self_named(theme, text):
        bad.append("SELF_NAME")
    if len(text) > LINE_MAX:
        bad.append("LINE_LENGTH")
    if SPEAKER_PREFIX.match(text):
        bad.append("SPEAKER_IN_TEXT")
    if FOREIGN.search(text):
        bad.append("LANGUAGE")
    if early_values(d, text):
        bad.append("CLUE_EARLY")
    if prev_values(theme, day, text):
        bad.append("PREV_CLUE")
    if day == "MON" and day1_time(theme, text):
        bad.append("DAY1_TIME")
    # #782 설계 v10: 아이가 이미 아는 것(소리를 직접 들음·대상을 주움)도 첫 줄로 쓰지 않음
    bad += list(dict.fromkeys(code for code, _ in child_known(theme, text, True)))
    return bad


def split_long_lines(lines: list[dict], grade: int) -> list[dict]:
    """40자 넘는 대화 줄을 문장 경계에서 같은 화자 두 줄로 나눈다(#782 설계 v8). 나눈 줄이 모두
    40자 안이고 첫 줄(코드가 붙임)을 더해도 학년 줄 수 상한 안일 때만. 3·4·5차 40자 넘은 대화
    줄 198줄 중 거의 다가 부탁과 약속('도와주면 그때 본 걸 알려 줄게')을 한 줄에 붙인 것."""
    out = list(lines)
    hi = DIALOGUE_LINES[grade][1]
    for i in range(len(out) - 1, -1, -1):
        text = str(out[i].get("text") or "")
        if len(text) <= LINE_MAX:
            continue
        parts = [p.strip() for p in re.split(r"(?<=[.?!])\s+", text) if p.strip()]
        if len(parts) < 2 or any(len(p) > LINE_MAX for p in parts):
            parts = comma_split(text)  # #782 설계 v9: 한 문장이면 쉼표에서(6차 new6b 수 대화 빠짐)
        if len(parts) < 2:
            continue
        if len(out) - 1 + len(parts) + 1 > hi:
            continue
        out[i : i + 1] = [{**out[i], "text": p} for p in parts]
    return out


def comma_split(text: str) -> list[str]:
    """한 문장 긴 줄을 가운데에 가까운 쉼표에서 둘로(두 쪽 모두 40자 안일 때만). 없으면 []."""
    cuts = [m.end() for m in re.finditer(r",\s", text)]
    ok = [c for c in cuts if max(len(text[:c].strip()), len(text[c:].strip())) <= LINE_MAX]
    if not ok:
        return []
    cut = min(ok, key=lambda c: abs(c - len(text) / 2))
    return [text[:cut].strip(), text[cut:].strip()]


def first_line_text(theme: Theme, day: str) -> str:
    """대화 첫 줄로 붙일 오늘 온 까닭. 첫 줄로 쓸 수 없으면(first_line_problems) 코드 문장. 대화
    노드(with_first_line)와 대화 지시문이 같은 줄을 쓴다(#782 설계 v7)."""
    step = day_step_of(theme, day)
    if step and first_line_problems(theme, day, step):
        return day_step_text(theme, (theme.get("days") or []).index(theme_day(theme, day)))
    return step


def with_first_line(theme: Theme, day: str, lines: list[dict], grade: int) -> list[dict]:
    """대화 앞에 오늘 온 까닭을 첫 등장인물의 말로 붙인다(#782 설계 v3). 붙여서 학년 줄 수 상한을
    넘으면 모델의 앞쪽 줄(오늘 온 까닭을 되풀이하는 줄)부터 지워 맞춘다(#782 설계 v4 B2: 3차 측정
    way4 'LINE_COUNT 6줄'로 그날 대화가 빠짐). 마지막 줄(뭉치)은 지우지 않는다. 까닭이 첫 줄로 쓸
    수 없으면(first_line_problems) 코드 문장으로 붙인다(#782 설계 v7)."""
    if free_day(theme_day(theme, day)):  # #971 새 흐름: 대화는 줄거리가 첫 줄부터 씀
        return list(lines)
    step = first_line_text(theme, day)
    if not step:
        return list(lines)
    rest = list(lines)
    hi = DIALOGUE_LINES[grade][1]
    while len(rest) + 1 > hi and len(rest) > 1:
        rest.pop(0)
    return [{"speaker": first_speaker(theme), "text": step}, *rest]


def fill_day_steps(theme: Theme) -> Theme:
    """비어 있는 요일 dayStep만 코드 문장으로 채운다(제자리). #782 설계 v5부터 오늘 온 까닭은 모델이
    쓰고(코드가 쓰면 한 주가 같은 꼴), 코드 문장은 빈 칸·두 번 고쳐도 걸릴 때만(fix_theme)."""
    days = theme.get("days") or []
    for i, d in enumerate(days):
        # #971 한 묶음: 자유 요일은 오늘 온 까닭 칸이 없음(대화가 첫 줄부터)
        if free_day(d):
            continue
        if isinstance(d, dict) and d.get("place") and not str(d.get("dayStep") or "").strip():
            d["dayStep"] = day_step_text(theme, i)
    return theme


# #782 설계 v7: 오늘 온 까닭에 어제 돕는 사람이 하지 않은 일(부탁·소개·지시·건넴)이나 오늘 할
# 일을 씀(5차 화~금 92줄 중 52줄을 잡음 — "행사 준비 담당자가 부탁한 둥근 표시판 일을 도우러",
# "체험 도구 담당자가 소개한 체험관으로"). 장소·돕는 사람 호칭은 지우고 봄('영상 기록가'·'기록방')
DAY_STEP_MADE = re.compile(
    r"부탁|달라|도와|도우러|도우려|돕[자고는]|라\s?해|라며|라던|라고\s?(?:해|했)|자고|보래|보라|"
    # v8: '가져갔을지'(대상 이야기)·'많다고'·기록 매체(어제 돕는 사람이 실제로 보여 준 기록은
    # 참말)·'어제 일을 떠올리며'는 뺌
    r"건넨|건네|건넸|가져다\s?준|가져왔|소개|권한|권해|안내한|안내를|안내해|보여\s?준|보여\s?줘|"
    r"보여서|이어\s?준|일로|일을\s?(?:도|돕)|필요하다|모은다|시킨|불러|자료를|"
    r"알려\s?준\s?(?:\S+\s?){1,4}?(?:을|를)\s?만나"
)


def self_named(theme: Theme, text: str) -> bool:
    """첫 등장인물(대화 첫 줄 화자)이 자기 이름을 말하는지(앞 글자가 한글이면 다른 낱말)."""
    name = first_speaker(theme)
    return len(name) >= 2 and bool(re.search(rf"(?<![가-힣]){re.escape(name)}", text or ""))


def day_step_problems(theme: Theme) -> list[str]:
    """오늘 온 까닭 검사(칸 고쳐 쓰기, 두 번째에도 걸리면 코드 문장, #782 설계 v7).

    - DAY_STEP_MADE 화~금: 어제 돕는 사람이 하지 않은 일·오늘 할 일, 어제·오늘이 아닌 다른 날
      돕는 사람(그 사람과 오늘 사이에 일이 없음)
    - SELF_NAME 모든 요일: 대화 첫 줄로 첫 등장인물이 말하는데 자기 이름
    - DAY_STEP_SAME(#971): 같은 꼴로 시작하거나 끝나는 날이 셋 이상(r971-b5 auto4 다섯 날 '나는 ~
      살펴보려 해', new6b 다섯 날 '나는 ~ 살펴보러 왔어') — 셋째 날부터 고쳐 씀(상한 뒤에는 넘어감,
      코드 문장으로 바꾸지 않음)"""
    days = theme.get("days") or []
    if tuple(d.get("day") for d in days) != DAYS:  # 요일이 어긋나면 DAYS가 먼저 잡음(어제가 없음)
        return []
    names = [str(x.get(k) or "") for x in days for k in ("place", "helper")]
    bad = []
    for i, d in enumerate(days):
        step = str(d.get("dayStep") or "").strip()  # 빈 칸은 REQUIRED가 잡음
        if not step:
            continue
        rest = step
        for name in sorted({n for n in names if n}, key=len, reverse=True):
            rest = rest.replace(name, "□")  # 빈칸이 아닌 자리표시('알려 준 □를 만나')
        made = sorted({m.group(0) for m in DAY_STEP_MADE.finditer(rest)})
        # 어제·오늘 호칭을 먼저 지우고 봄('작은 도서관 사서' 안의 '도서관 사서')
        near = [str(x.get("helper") or "").strip() for x in days[max(i - 1, 0) : i + 1]]
        others = step
        for name in sorted({n for n in near if n}, key=len, reverse=True):
            others = others.replace(name, "□")
        made += [
            f"다른 날 돕는 사람 '{h}'"
            for h in dict.fromkeys(str(x.get("helper") or "").strip() for x in days)
            if h and h not in near and compact(h) in compact(others)
        ]
        if i and made:
            bad.append(
                f"DAY_STEP_MADE {d['day']} dayStep에 어제 돕는 사람이 하지 않은 일이나 오늘 할 "
                f"일({'·'.join(made)}) — 오늘 여기 온 까닭만(어제 일은 들은 것만, 부탁은 대화에서 "
                "그날 사람이 함)"
            )
        if self_named(theme, step):
            bad.append(
                f"SELF_NAME {d['day']} dayStep에 '{first_speaker(theme)}' 이름(대화 첫 줄로 그 "
                "인물이 직접 하는 말이라 자기 이름을 쓰지 않음, '나'의 말로)"
            )
    # 코드 문장(빈 칸·두 번째 고쳐 쓰기)은 같은 꼴 검사에서 뺌(코드 문장은 검사를 모두 통과해야 함)
    model_days = [
        d
        for i, d in enumerate(days)
        if str(d.get("dayStep") or "").strip() != day_step_text(theme, i)
    ]
    return bad + day_step_same(model_days)


# 오늘 온 까닭을 매일 같은 말로 여는 낱말(장소·사람 이름으로 여는 것은 같은 꼴로 보지 않음)
STEP_OPENERS = frozenset({"나는", "난", "나도", "우리는", "우리", "오늘은", "오늘", "저는"})


def step_keys(step: str) -> tuple[str, str]:
    """오늘 온 까닭의 시작 말(STEP_OPENERS 낱말일 때만)과 끝 말(문장부호를 뺀 마지막 네 글자)."""
    text = re.sub(r"[.!?~…\s]+$", "", step.strip())
    words = text.split()
    opener = words[0] if words and words[0] in STEP_OPENERS else ""
    return (opener, re.sub(r"\s", "", text)[-4:])


def day_step_same(days: list[dict]) -> list[str]:
    """같은 주 오늘 온 까닭이 같은 꼴로 시작·끝나는 날이 셋 이상이면 셋째 날부터(DAY_STEP_SAME)."""
    keys = {d["day"]: step_keys(str(d.get("dayStep") or "")) for d in days if d.get("dayStep")}
    bad: list[str] = []
    for slot, what in ((0, "시작"), (1, "끝")):
        seen: dict[str, list[str]] = {}
        for day, key in keys.items():
            if key[slot]:
                seen.setdefault(key[slot], []).append(day)
        for word, group in seen.items():
            for day in group[2:]:
                reason = (
                    f"DAY_STEP_SAME {day} dayStep에 같은 주 {len(group)}일이 같은 {what} "
                    f"말('{word}') "
                    "— 요일마다 다른 말투(놀람·물음·다짐)로"
                )
                if not any(r.startswith(f"DAY_STEP_SAME {day} ") for r in bad):
                    bad.append(reason)
    return bad


# #782 설계 v7: 비밀 재료 음식은 토요일 잔치에 낼 것이라 잔치·대회는 아직 열리지 않음(5차 hand5
# "내가 대회에서 눈으로 직접 본 할머니 떡").
# #782 설계 v10(2.3): 종류와 상관없이 시작 이야기가 앞으로 열릴 행사를 말하면(토요일 대회, 별 보기
# 모임 직전) 끝 이야기 전 단서·지문·미션 글이 그 행사를 이미 열린 것처럼 쓰지 않음. v7 낱말 목록
# (비밀 재료만, '대회에서·때·날')은 7차 hand5 '대회장 안으로 간 시각'·auto4b '별빛 캠핑을 마친 네
# 마음'을 못 잡아 이 검사로 바꿈(비밀 재료는 시작 이야기에 없어도 토요일 잔치·대회를 늘 앞일로 봄)
EVENT_NOUN = r"(?:대회|잔치|축제|모임|행사|발표회|장터|시식회|캠핑|공연)"
EVENT_FUTURE_MARK = re.compile(
    r"(?:토요일|일요일|주말|다음\s?주|내일|모레)(?:에|의|에는|에\s?열릴|에\s?열리는|에\s?있을)?\s"
    rf"((?:[가-힣]+\s){{0,2}}[가-힣]*?{EVENT_NOUN})"
)
EVENT_BEFORE_MARK = re.compile(
    rf"((?:[가-힣]+\s){{0,2}}[가-힣]*?{EVENT_NOUN})\s?(?:을|를)?\s?(?:직전|앞둔|앞두고)"
)
SECRET_EVENTS = ("잔치", "대회", "축제", "시식회")
# 행사 낱말 바로 뒤가 앞일 뜻이면 됨('대회에 낼'·'잔치 준비'·'모임을 앞둔'·'대회 때 쓸')
EVENT_FUTURE_AFTER = re.compile(
    r"\s?(?:에서|에|을|를|이|가|의|때)?\s?"
    r"(?:낼|내려|내기|내놓|나갈|나가려|나가기|나간대|나간다|가져갈|가져가려|가져가기|쓸|쓰려|먹을|"
    r"나눌|선보일|준비|앞둔|앞두고|열릴|열리는|열리기|전에|전날|직전|까지|연습|맞이|할\s?때\s?쓸)"
)
# 이미 열린 뜻('대회에서 본'·'잔치 때'·'대회 날'·'대회장 안으로'·'잔치가 끝난'·'대회에 냈'). '대회
# 날짜'·'대회장 앞 골목'(곳 이름)은 뺌
EVENT_PAST_AFTER = re.compile(
    r"(?:장\s?(?:안|에서|으로|에\s?(?:들어|간|갔))"
    r"|\s?(?:에서|때|날(?!짜)|이\s?끝|가\s?끝|이\s?열린|가\s?열린|이\s?열렸|가\s?열렸|을\s?마|를\s?마"
    r"|에\s?(?:나갔|냈|낸|가져갔|가져간|다녀|갔|가서|와서|왔)))"
)
# 행사 이름이 달라도(시작 '별 보기 모임' ↔ 미션 '별빛 캠핑') 끝났다고 쓰면 이미 열린 것(앞으로의
# 행사가 있는 테마만)
EVENT_DONE = re.compile(
    rf"[가-힣]*{EVENT_NOUN}(?:을|를|이|가)?\s?"
    r"(?:마친|마치고|마쳤|끝난|끝나고|끝났|끝낸|다녀온|다녀와)"
)
EVENT_FIELDS = ("clue", "missionMaterial")


def future_events(theme: Theme) -> list[str]:
    """시작 이야기(모델 몫)가 앞으로 열린다고 한 행사 이름(#782 설계 v10). '토요일·주말·다음 주·
    내일 + 행사', '행사 + 직전·앞둔'. 예: '토요일 마을 떡 대회' → '마을 떡 대회', '별 보기 모임
    직전' → '별 보기 모임'."""
    intro = intro_story(theme)
    found = [m.group(1) for p in (EVENT_FUTURE_MARK, EVENT_BEFORE_MARK) for m in p.finditer(intro)]
    # '다음 주 학교 발표회를 앞둔'이 두 꼴에 다 걸려 '주 학교 발표회'가 함께 나오면 짧은 쪽만
    return [e for e in dict.fromkeys(found) if not any(o != e and o in e for o in found)]


def event_keys(theme: Theme) -> list[str]:
    """뒤 글에서 찾을 행사 낱말(행사 이름 끝의 대회·모임 등). 비밀 재료는 토요일 잔치·대회를 늘
    더함(종류 규칙이 정한 앞일)."""
    keys = [k for e in future_events(theme) for k in re.findall(EVENT_NOUN, e.split()[-1])]
    if story_type(theme).code == "SECRET_INGREDIENT":
        keys += SECRET_EVENTS
    return list(dict.fromkeys(keys))


def event_later_hits(theme: Theme, text: str | None) -> list[str]:
    """글이 아직 열리지 않은 행사를 이미 열린 것처럼 쓴 곳(행사 낱말과 뒤 몇 글자). 없으면 []."""
    text = str(text or "")
    keys = event_keys(theme)
    if not keys or not text:
        return []
    hits = []
    for key in keys:
        for m in re.finditer(key, text):
            after = text[m.end() : m.end() + 12]
            # '캠핑장'은 곳 이름(행사가 열렸다는 뜻이 아님)
            if key == "캠핑" and after.startswith("장"):
                continue
            if not EVENT_FUTURE_AFTER.match(after) and EVENT_PAST_AFTER.match(after):
                hits.append(text[m.start() : m.end() + 6].strip())
    # 같은 행사 낱말은 위에서 봤으므로 다른 행사 낱말의 '마친·끝난'만 더함
    hits += [
        m.group(0) for m in EVENT_DONE.finditer(text) if not any(k in m.group(0) for k in keys)
    ]
    return list(dict.fromkeys(hits))


def event_later_problems(theme: Theme) -> list[str]:
    """단서·지문이 아직 안 열린 행사를 이미 열린 것처럼 쓰면(EVENT_LATER, 그 칸만 고쳐 씀)."""
    events = future_events(theme) or list(event_keys(theme))
    bad = []
    for d in theme.get("days") or []:
        for key in EVENT_FIELDS:
            if hits := event_later_hits(theme, d.get(key)):
                bad.append(
                    f"EVENT_LATER {d['day']} {key}에 아직 열리지 않은 행사({'·'.join(events)})를 "
                    f"이미 열린 것처럼 씀({hits}) — 시작 이야기에서 앞으로 열릴 일이라 끝 이야기 "
                    "전에는 '~에 낼·나갈·가져갈·준비·앞둔'처럼 앞일로만(만들 때·준비할 때·나를 때 "
                    "본 것으로)"
                )
    return bad


def story_self_problems(theme: Theme) -> list[str]:
    """사건 단서에 첫 등장인물(사건을 겪은 아이) 자신의 일이 나오면(STORY_SELF, 그 단서만).
    아이가 이미 아는 일이라 단서가 아님(#782 설계 v7, 5차 snd4 "윤슬이 잠시 귀 기울이는 모습")."""
    name = first_speaker(theme)
    return [
        f"STORY_SELF {d['day']} clue에 아이 자신('{name}')의 일(아이가 이미 아는 일 — 찾는 대상이 "
        "지나간 길·한 일·남긴 것으로)"
        for d in theme.get("days") or []
        if is_story(d.get("condition") or {}) and self_named(theme, str(d.get("clue") or ""))
    ]


# #782 설계 v10(2.1): 아이(첫 등장인물)가 이미 아는 것을 단서로 쓰지 않음. 소리 탐정은 아이가 소리를
# 직접 듣거나 소리에 깨지 않고(INTRO_HEARD), 출처 찾기 물건은 아이가 줍거나 받아 들지 않음
# (INTRO_FOUND) — 직접 듣거나 쥐면 소리 특징·묻은 것 단서를 이미 앎(4~7차 치명). 시작 이야기·오늘 온
# 까닭(칸 고쳐 쓰기)과 대화의 첫 등장인물 줄(그 요일 대화 다시)을 같이 봄(설계 v10 5절)
HEAR_ACT = re.compile(r"들었|듣고|깼|깨어|잠에서")
HEAR_PASSIVE = re.compile(r"들려(?!\s?주|\s?준|\s?줬|\s?줄)|들리")
FOUND_ACT = re.compile(r"주웠|주워|주운|발견해|찾아서 들|받아 들")
# 전해 들은 꼴('할머니께 전해 들었'·'이야기를 들었'·'말을 듣고'), 못 들음, 잠자리에 들었(잠)
KNOWN_BEFORE_OK = re.compile(
    r"(?:전해|이야기를?|얘기를?|말을?|소식을?|에게서?|한테서?|께|못|안|잠자리에|잠이|자리에|손에)\s?$"
)
# 남의 말을 옮긴 꼴('들었다고'·'들렸대'·'주웠다는'), 다른 사람을 가리키는 꼴('주운 사람')
KNOWN_AFTER_OK = re.compile(
    r"^(?:다고|다는|대|단|더라|\s?(?:사람|분|아저씨|아주머니|선생님|직원|이웃))"
)
FIRST_PERSON = frozenset({"내가", "나는", "나도", "난", "제가", "저는", "저도"})
SUBJECT_TOKEN = re.compile(r"[가-힣]+(?:가|는|은|도|께서)")
# 주어가 아닌 '~에는·~에서도·~고는'(때·곳 말에 붙은 는·도)
KNOWN_NOT_SUBJECT = re.compile(r"(?:에|서|로|까지|부터|고|면)(?:는|도)$")
SENTENCE_SPLIT = re.compile(r"(?<=[.?!])\s+|\n")


def _known_subject(theme: Theme, before: str, first_person: bool) -> str | None:
    """그 말 앞(같은 문장)에서 가장 가까운 주어가 아이면 'child', 다른 사람·것이면 'other',
    없으면 None. 아이는 첫 등장인물 이름(+이)+가·는·은·도, 아이가 하는 말이면 '내가·나는'도."""
    name = first_speaker(theme)
    for tok in reversed(before.split()):
        tok = tok.strip(",.!?'\"…")
        if len(name) >= 2 and re.fullmatch(rf"{re.escape(name)}(?:이)?(?:가|는|은|도|이)", tok):
            return "child"
        if first_person and tok in FIRST_PERSON:
            return "child"
        if len(tok) >= 2 and SUBJECT_TOKEN.fullmatch(tok) and not KNOWN_NOT_SUBJECT.search(tok):
            return "other"
        # r971-week3i wk1g6: 받침 뒤 주어 '이'(직원이)를 몰라 더 앞의 아이 이름을 주어로 잡음
        # ('도하는 직원이 주운 상자' → INTRO_FOUND 오탐, 고친 시작 이야기가 같은 말을 되풀이)
        if len(tok) >= 3 and tok.endswith("이") and tok not in NOT_SUBJECT:
            return "other"
    return None


def child_known(theme: Theme, text: str | None, first_person: bool) -> list[tuple[str, str]]:
    """아이가 소리를 직접 듣거나(INTRO_HEARD, 소리 탐정) 대상을 줍거나 받아 든(INTRO_FOUND, 출처
    찾기 물건) 말 [(사유 코드, 걸린 말)]. first_person: 아이가 하는 말(오늘 온 까닭·대화 줄)이라
    주어가 없으면 아이로 봄. 시작 이야기(서술)는 아이 이름이 주어일 때만(듣기는 '소리가 들려'처럼
    소리가 주어라 그 문장에 아이 이름이 있으면). 전해 들은 꼴·남의 말을 옮긴 꼴은 됨."""
    t = story_type(theme)
    kinds: list[tuple[str, re.Pattern[str], re.Pattern[str] | None]] = []
    if t.code == "SOUND":
        kinds.append(("INTRO_HEARD", HEAR_ACT, HEAR_PASSIVE))
    if t.code == "ORIGIN" and theme_branch(theme) != "동물":
        kinds.append(("INTRO_FOUND", FOUND_ACT, None))
    name = first_speaker(theme)
    named = (
        re.compile(rf"(?<![가-힣]){re.escape(name)}(?:이)?(?:가|는|은|도|이|에게|한테)?(?![가-힣])")
        if len(name) >= 2
        else None
    )
    out = []
    for sentence in SENTENCE_SPLIT.split(str(text or "")):
        for code, act, passive in kinds:
            for pattern, is_passive in ((act, False), (passive, True)):
                for m in pattern.finditer(sentence) if pattern else ():
                    before, after = sentence[: m.start()], sentence[m.end() :]
                    if KNOWN_BEFORE_OK.search(before) or KNOWN_AFTER_OK.match(after):
                        continue
                    if is_passive:
                        child = first_person or bool(named and named.search(before))
                    else:
                        who = _known_subject(theme, before, first_person)
                        child = who == "child" or (who is None and first_person)
                    if child:
                        out.append((code, m.group(0)))
    return list(dict.fromkeys(out))


def child_known_why(theme: Theme, code: str) -> str:
    name = first_speaker(theme)
    if code == "INTRO_HEARD":
        return (
            f"아이('{name}')가 소리를 직접 들음 — 아이는 소리를 듣지 않았고 이웃·가족에게 전해 "
            "들은 것으로(직접 들으면 소리 특징을 이미 알아 단서가 필요 없음)"
        )
    return (
        f"아이('{name}')가 대상을 직접 줍거나 받아 듦 — 다른 사람(관리실 직원·선생님)이 주워 "
        "맡겼고 아이는 이야기로만 앎(손에 쥐거나 살펴본 적 없음)"
    )


def child_known_problems(theme: Theme) -> list[str]:
    """시작 이야기·오늘 온 까닭에서 아이가 이미 아는 것(INTRO_HEARD·INTRO_FOUND, 그 칸 고쳐 씀)."""
    bad = [
        f"{code} intro에 '{word}' {child_known_why(theme, code)}"
        for code, word in child_known(theme, intro_story(theme), False)
    ]
    for d in theme.get("days") or []:
        bad += [
            f"{code} {d['day']} dayStep에 '{word}' {child_known_why(theme, code)}"
            for code, word in child_known(theme, d.get("dayStep"), True)
        ]
    return bad


# #782 설계 v10(2.4): 시간 탐정은 그 일을 한 사람이 등장인물이 아니고 끝 이야기에서 처음 나옴. 끝
# 이야기가 첫 등장인물이 아닌 등장인물을 찾아가·만나·물어 확인하면 그 사람이 처음부터 곁에 있던 셈
# (줄거리 다시 — 인물 구성이 틀려 칸 하나로 못 고침)
WHEN_MEET = re.compile(r"만나|만났|찾아가|찾아갔|에게\s?물|한테\s?물|께\s?물|확인")


def when_doer_problems(theme: Theme) -> list[str]:
    if story_type(theme).code != "WHEN":
        return []
    story = str(theme.get("outroStory", theme.get("outro")) or "")
    others = [str(c.get("name") or "").strip() for c in (theme.get("characters") or [])[1:]]
    bad = []
    for sentence in SENTENCE_SPLIT.split(story):
        if not WHEN_MEET.search(sentence):
            continue
        for name in others:
            # 함께 간 사람('지호와 민아는 ~를 찾아가')이 아니라 찾아가거나 물은 상대일 때만
            if len(name) >= 2 and re.search(
                rf"(?<![가-힣]){re.escape(name)}(?:이)?(?:를|을|에게|한테|께|네)", sentence
            ):
                bad.append(
                    f"WHEN_DOER outro에서 등장인물 '{name}'을(를) 찾아가 확인함(그 일을 한 사람은 "
                    "등장인물이 아니라 끝 이야기에서 처음 나오는 사람 — 등장인물이 한 일이면 "
                    "처음부터 물어보면 끝남)"
                )
    return list(dict.fromkeys(bad))


# #782 설계 v10(2.1): 사건 단서가 시작 이야기에서 아이가 이미 본 모습을 되풀이함(6차 new4). 낱말
# 겹침이라 오탐이 있을 수 있어 check_theme에는 아직 넣지 않음 — 저장 결과로 통과 테마 오탐을 먼저
# 재고 적을 때만 넣음(설계 v10 2.1 '넣는 조건')
INTRO_SEEN_MIN = 2
SEEN_JOSA = re.compile(
    r"(?:에서|에게|한테|처럼|까지|부터|으로|이랑|이나|이가|이는|이도|은|는|이|가|을|를|도|의|와|과"
    r"|로|에|만|랑)$"
)
SEEN_STOP = frozenset(
    {"그때", "내가", "제가", "우리", "정말", "조금", "아까", "모습", "사진", "영상", "녹음", "메모"}
    | {"일지", "기록", "소리", "있었", "있어", "봤어", "보였", "같아", "처럼", "그리고", "그래서"}
)


def _seen_words(theme: Theme, text: str | None) -> dict[str, str]:
    """낱말 앞 두 글자 → 낱말(조사 뗌, 두 글자 이상, 대상 낱말·아이 이름·흔한 말 뺌)."""
    skip = {*target_words(theme), first_speaker(theme)}
    out: dict[str, str] = {}
    for tok in re.findall(r"[가-힣]{2,}", str(text or "")):
        word = SEEN_JOSA.sub("", tok) if len(SEEN_JOSA.sub("", tok)) >= 2 else tok
        if word in skip or word[:2] in SEEN_STOP or any(word.startswith(s) for s in skip if s):
            continue
        out.setdefault(word[:2], word)
    return out


def intro_seen_clue(theme: Theme, day: str) -> list[str]:
    """사건 단서(STORY) 날 단서가 시작 이야기와 겹치는 내용 낱말(INTRO_SEEN_MIN개 이상일 때만,
    아니면 []). 낱말은 앞 두 글자로 견줌('흩어진'·'흩어져')."""
    d = theme_day(theme, day)
    if not is_story(d.get("condition") or {}):
        return []
    clue = _seen_words(theme, d.get("clue"))
    intro = _seen_words(theme, intro_story(theme))
    shared = [clue[k] for k in clue if k in intro]
    return shared if len(shared) >= INTRO_SEEN_MIN else []


def finalize_texts(theme: Theme) -> Theme:
    """코드가 맞추는 글: 시작 이야기 끝 규칙 문장, 종료 이야기 앞 다섯 단서 정리.

    줄거리·칸 고쳐 쓰기 뒤마다 부른다. 단서 앞에 그때 시각·'그때'를 붙이던 것(add_clue_time, #535
    7차·#782)은 뺐다(#782 테마 짜임, 사용자 결정 2026-11-19: 단서를 발견 장면 대사처럼 쓰고 앞
    시각을
    빼기로 함, 실측 시각·'그때'로 시작하는 단서 58/180).
    """
    return compose_outro(
        compose_intro(fill_day_steps(normalize_clue_source(repair_questions(theme))))
    )


def repair_questions(theme: Theme) -> Theme:
    """자유 요일 문제 초안이 자료(missionMaterial)를 말 바꿔 넣었으면 자료 원문 + 시키는 말로 다시
    맞춘다(제자리, #971 한 묶음). r971-f5·g5: 줄거리 몇 개가 다섯 요일 모두 자료를 말 바꿔 넣어
    QUESTION_MATERIAL 84번 — 칸 고쳐 쓰기 두 번에도 3일씩 남아 줄거리를 다시 만들며 마감에 걸림.
    시키는 말(ASK_END로 끝나는 문장)이 없으면 그대로 둔다(QUESTION_MATERIAL이 잡음)."""
    for d in theme.get("days") or []:
        if not isinstance(d, dict) or not free_day(d):
            continue
        material = str(d.get("missionMaterial") or "").strip()
        question = str(d.get("question") or "").strip()
        if not material or not question or _covered(material, question) >= MATERIAL_COVER:
            continue
        parts = [p.strip() for p in re.split(r"(?<=[.!?])\s+|\n+", question) if p.strip()]
        asks = [p for p in parts if ASK_END.search(p)]
        if asks:
            d["question"] = f"{material} {' '.join(asks)}"
    return theme


def plan_slot(theme: Theme, day: str) -> dict[str, str | None] | None:
    """줄거리에 붙은 그날 배정(plan_theme이 evidencePlan으로 넣음). 없으면 None(배정 검사 안 함)."""
    return (theme.get("evidencePlan") or {}).get(day)


def evidence_plan_problems(day: dict, slot: dict[str, str | None]) -> list[str]:
    """배정과 다른 증거(CLUE_EVIDENCE). 종류가 다르면 그날 단서·증거 발견 줄·수사 연결 문장을 모두
    새 종류로 고쳐 써야 하고(셋 다 그 증거를 말함), 기록 매체 낱말이 없으면 단서·증거 발견 줄만."""
    name = day["day"]
    kind, want = (day.get("evidence") or {}).get("kind"), slot.get("kind")
    if kind != want:
        why = (
            f"증거 종류가 배정과 다름(배정 {EVIDENCE_KO.get(str(want), want)} {want}, 지금 {kind})"
        )
        return [f"CLUE_EVIDENCE {name} {k} {why}" for k in ("clue", "discovery", "missionHook")]
    medium = slot.get("medium")
    if not medium:
        return []
    words = MEDIUM_WORDS.get(medium, (medium,))
    return [
        f"CLUE_EVIDENCE {name} {k} 기록 매체가 배정과 다름(배정 매체 '{medium}' 낱말을 씀)"
        for k in ("clue", "discovery")
        if not any(w in (day.get(k) or "") for w in words)
    ]


def apply_evidence_plan(theme: Theme) -> Theme:
    """evidence.kind를 배정대로 바꾼다(fix_theme이 칸 고쳐 쓰기 전에, 증거 생긴 때는 그대로)."""
    for d in theme.get("days") or []:
        if (slot := plan_slot(theme, d.get("day") or "")) and slot.get("kind"):
            d["evidence"] = {**(d.get("evidence") or {}), "kind": slot["kind"]}
    return theme


def fix_targets(bad: list[str]) -> dict[str, list[str]]:
    """사유가 모두 칸 하나만 고치면 되는 것이면 {칸 경로: [사유]}, 하나라도 아니면 빈 사전."""
    targets: dict[str, list[str]] = {}
    for reason in bad:
        path = None
        for pattern in FIX_REASON:
            if m := pattern.match(reason):
                path = ".".join(m.groups())
                break
        cut_fix = reason.startswith(("CUT_ACTION ", "CUT_TARGET ")) and CUT_FIX_PATH.match(
            path or ""
        )
        if path is None or not (FIX_PATH.match(path) or cut_fix):
            return {}
        targets.setdefault(path, []).append(reason)
    return targets


def _cut_or_day(theme: Theme, path: str) -> tuple[dict, str]:
    head, _, key = path.partition(".")
    if not key:
        # 종료 이야기를 고쳐 쓸 때는 LLM 몫(마무리 장면)만 고친다. 정리는 코드가 붙임. 시작 이야기도
        # 규칙 문장을 코드가 붙이는 종류면 모델 몫만(#634 ④)
        if head == "outro" and "outroStory" in theme:
            return theme, "outroStory"
        if head == "intro" and "introStory" in theme:
            return theme, "introStory"
        return theme, head
    if m := re.fullmatch(r"(introCuts|outroCuts)(\d)", head):
        return theme[m.group(1)][int(m.group(2)) - 1], key
    return theme_day(theme, head), key


def text_at(theme: Theme, path: str) -> str:
    where, key = _cut_or_day(theme, path)
    return str(where.get(key) or "")


def set_text_at(theme: Theme, path: str, text: str) -> None:
    where, key = _cut_or_day(theme, path)
    where[key] = text
    if key == "outroStory":
        compose_outro(theme)
    if key == "introStory":
        compose_intro(theme)


def text_max(path: str, theme: Theme | None = None) -> int:
    key = path.rpartition(".")[2]
    if key == "caption":
        if theme is not None and (m := re.match(r"(introCuts|outroCuts)", path)):
            return cut_layout.CAPTION_MAX.get(len(theme.get(m.group(1)) or []), CAPTION_MAX)
        return CAPTION_MAX
    if key in ("scene", "action"):
        return CUT_TEXT_MAX
    if path == "outro" and theme is not None and "outroStory" in theme:
        return OUTRO_STORY_MAX
    if path == "outroRecap":  # #971 작가 끝맺음 요약만 다시 맞출 때
        return OUTRO_RECAP_MAX
    head = path.partition(".")[0]
    if theme is not None and key in ("clue", "missionMaterial", "question") and head in DAYS:
        return day_text_max(theme_day(theme, head), key, theme)
    if key == "question":  # #971 새 흐름 문제 초안(줄거리를 모르면 가장 긴 학년 값)
        return max(QUESTION_MAX.values())
    return TEXT_MAX[key]


def mungchi_clauses(text: str, names: list[str] | tuple[str, ...] = ()) -> list[str]:
    """콘티 문장에서 뭉치가 주어인 마디. 뭉치가 나오는 컷에만 쓴다.

    '…고 '·'…며 '·'…가운데 '·'…동안 '·쉼표로 마디를 나눈다. '뭉치와 민지가'·'모두'처럼 함께 하는
    주어도 뭉치 마디이고 '뭉치를'·'뭉치 곁에서'는 아니다. 다른 사람이 주어(…이·…가, 마디 첫 낱말
    …는·…들은, 인물 이름·'…님' 뒤 은·는)인 마디는 빼고, 주어가 없는 마디는 앞 마디의 주어를
    잇는다(첫 마디는 뭉치).

    #779(대표 5종 콘티 2026-11-19): 받침 있는 이름 뒤 '은'('예린은 염소를 안고')을 다른 사람 주어로
    못 봐 엔딩 컷(찾은 염소를 안은 채 뭉치에게 고마워함)이 뭉치 손 동작으로 걸렸음. 받침 뒤 '은'을
    모두 주어로 보면 '작은 상자'의 '작은'도 걸려 진짜 뭉치 동작을 놓치므로 인물 이름과 '…님'만.
    """
    out: list[str] = []
    mungchi = True
    people = "|".join(re.escape(n) for n in names if n and n != "뭉치")
    other = re.compile(
        rf"(?:^|\s)(?:{people})(?:은|는)\s|^\S+님(?:은|는)\s" if people else r"^\S+님(?:은|는)\s"
    )
    for part in re.split(r"(?<=[고며]) |(?<=가운데) |(?<=동안) |[,.] ", text):
        if re.search(r"뭉치(?:가|는|도|와|과|랑|하고)(?:\s|$)", part) or re.match(
            r"(?:모두|다 ?같이|다 ?함께|함께)", part
        ):
            mungchi = True
        elif (
            re.match(r"\S+(?:는|들은|도)\s", part)
            or other.search(part)
            or any(
                not w.endswith(NOT_SUBJECT)
                for w in re.findall(r"(?:^|(?<=\s))(\S+(?:이|가))(?=\s)", part)
            )
        ):
            mungchi = False
        if mungchi:
            out.append(part)
    return out


def cut_action_problems(
    text: str,
    has_mungchi: bool = True,
    may_run: bool = False,
    names: list[str] | tuple[str, ...] = (),
) -> list[str]:
    """뭉치가 손·팔다리를 쓰거나 뛰는 동작(뭉치가 나오는 컷만), 화면 쪽으로 다가오거나 나가는 동작.

    may_run(출동 컷)이면 뭉치의 달리기 낱말(MUNGCHI_RUN_WORDS)은 걸지 않는다(#779).
    """
    clauses = mungchi_clauses(text, names) if has_mungchi else []
    words = [w for w in MUNGCHI_HAND_WORDS if not (may_run and w in MUNGCHI_RUN_WORDS)]
    hands = [w for w in words if any(w in c for c in clauses)]
    near = [w for w in APPROACH_WORDS if w in text]
    plain = text
    for neg in AIR_HAND_NOT:
        plain = plain.replace(neg, "")
    air = [w for w in AIR_HAND_WORDS if w in plain]
    out = []
    if hands:
        out.append(f"뭉치가 손·팔다리를 쓰는 동작({', '.join(hands)}), 손짓은 사람만")
    if air and has_mungchi:  # 뭉치가 나오는 컷만(2026-11-23 설계 v2: 사람만 나오는 컷은 손뼉 됨)
        out.append(
            f"공중 손짓({', '.join(air)})은 뭉치가 나오는 컷에서는 사람도 쓰지 않음"
            "(폴짝 뛰거나 웃는 것으로)"
        )
    if near:
        out.append(f"화면 쪽으로 다가오거나 화면 밖으로 나가는 동작({', '.join(near)})")
    return out


def feature_table(theme: Theme) -> tuple[dict[str, dict[str, str]], list[str]]:
    """{특징 이름: {후보: 값}}과 표 형식 문제."""
    cands = theme.get("candidates") or []
    feats = theme.get("features") or []
    table: dict[str, dict[str, str]] = {}
    bad: list[str] = []
    if not FEATURES[0] <= len(feats) <= FEATURES[1]:
        bad.append(f"FEATURES 특징 {FEATURES[0]}~{FEATURES[1]}개(지금 {len(feats)}개)")
    for f in feats:
        name = (f.get("name") or "").strip()
        if not name:
            bad.append("FEATURES 이름 없는 특징")
            continue
        if name in table:
            bad.append(f"FEATURES 특징 이름 중복 {name}")
            continue
        vals = f.get("values") or []
        named = [v.get("candidate") for v in vals]
        if sorted(named) != sorted(cands) or any(not (v.get("value") or "").strip() for v in vals):
            bad.append(f"FEATURES {name}: 후보마다 값 하나씩 필요(지금 {named})")
            continue
        table[name] = {v["candidate"]: v["value"].strip() for v in vals}
    return table, bad


def fill_rules_out(theme: Theme) -> Theme:
    """요일별 rulesOut을 특징 표와 조건으로 채운다(LLM은 쓰지 않음, 실측 repo-beach5-1).

    RULE은 허용 값 밖 후보 전부(이미 빠진 후보 포함, 후보 순서), HINT는 빈 배열. 표·조건이
    틀린 날은 빈 배열로 두고 사유는 check_logic이 낸다.
    """
    table, _ = feature_table(theme)
    cands = theme.get("candidates") or []
    days = []
    for d in theme.get("days") or []:
        cond = d.get("condition") or {}
        vals = table.get(cond.get("feature")) or {}
        allowed = set(cond.get("allowed") or [])
        rule = cond.get("kind") == "RULE" and bool(vals)
        days.append({**d, "rulesOut": [c for c in cands if rule and vals[c] not in allowed]})
    return {**theme, "days": days}


def check_logic(theme: Theme, cands: list[str], answer: str, days: list[dict]) -> list[str]:
    """특징 표로 정답 논리를 계산해 확인한다(검토 모델에 맡기지 않음)."""
    table, bad = feature_table(theme)
    if bad or answer not in cands:
        return bad
    remaining, first_out = list(cands), {}
    seen_clues: set[tuple[str, frozenset[str]]] = set()
    for i, d in enumerate(days):
        day, cond = d["day"], d.get("condition") or {}
        if is_story(cond):  # 사건 단서: 아무 후보도 빼지 않고 후보 이름·특징 값을 말하지 않음
            hits = story_value_hits(theme, table, d.get("clue"))
            # #782 설계 v8: 탈것 사건 단서의 '바퀴'(바퀴로 오는 탈것만 자국을 남겨 기차·여객선이
            # 빠짐 — #971 뒤 버스·자동차·오토바이·경운기도 바퀴 자국)
            if story_type(theme).code == "VEHICLE" and "바퀴" in str(d.get("clue") or ""):
                hits = [*hits, "바퀴"]
            if hits:
                bad.append(
                    f"STORY_VALUE {day} clue 사건 단서에 후보 이름·특징 값 {hits}(후보를 가르지 "
                    "않는 사건 이야기로)"
                )
            continue
        vals = table.get(cond.get("feature"))
        allowed = set(cond.get("allowed") or [])
        if vals is None:
            bad.append(f"CONDITION {day} 표에 없는 특징 {cond.get('feature')}")
            continue
        if not allowed or not allowed <= set(vals.values()):
            bad.append(
                f"CONDITION {day} allowed {sorted(allowed)}는 표의 값 {sorted(set(vals.values()))} "
                "안에서"
            )
            continue
        # #782 설계 v3: 단서 꼴은 값 하나(그대로 말함)나 빠지는 값 1~2개(부정으로 말함)만. 그 밖은
        # 'A나 B나 C'로 늘어놓을 수밖에 없어 조건을 바꾼다(repair_logic이 이 꼴을 고르지 않음).
        # 저장 테마 58개 216날에는 0번
        out_vals = set(vals.values()) - allowed
        # 빠지는 값이 없는 꼴(특징 값 전부)은 CLUE_EMPTY·RULE 빼는 후보 없음 검사와
        # repair_hints가 맡음
        if len(allowed) >= 2 and len(out_vals) > NEG_MAX_EXCLUDED:
            bad.append(
                f"CONDITION {day} 단서 조건은 값 하나이거나 빠지는 값 1~{NEG_MAX_EXCLUDED}개(지금 "
                f"허용 {sorted(allowed)}·빠짐 {sorted(out_vals)} — 직접 본 사람이 'A나 B'로 말하지 "
                "않게)"
            )
        # #971 한 묶음(사용자 결정 2026-11-24): 자유 요일 단서는 자료와 같은 쪽의 사실을 아이 말로
        # 씀 — 값 낱말·부정형 강제(CLUE_TEXT)는 자료와 반대로 쓰게 만들어 뺌(r971-g5 hand3 화 '돌을
        # 깔았어' → '돌길이 아니었어'). 단서와 조건이 맞는지는 글 검토 CLUE_LOGIC이 봄
        if not free_day(d):
            clue = compact(d.get("clue"))
            missing = [a for a in sorted(allowed) if not value_in_text(a, d.get("clue"))]
            outside = [
                v
                for v in sorted(set(vals.values()) - allowed)
                if compact(v) in clue and not any(compact(v) in compact(a) for a in allowed)
            ]
            if negative_form(d):  # 빠지는 값을 부정으로 말함('나무는 아니었어') — 허용 값은 안 씀
                # #782 설계 v8: 부정문 안에 허용 값이 섞이면 무엇이 빠지는지 흐려짐(코드 틈)
                mixed = [
                    a
                    for a in sorted(allowed)
                    if value_in_text(a, d.get("clue"))
                    and not any(compact(a) in compact(e) for e in cond["excluded"])
                ]
                if mixed:
                    bad.append(
                        f"CLUE_TEXT {day} clue 빠지는 값을 부정으로 말하면서 허용 값 {mixed} "
                        "낱말도 씀(빠지는 값만 '…는 아니었어')"
                    )
                missing, outside = [], []
            elif cond.get("excluded"):  # #782 설계 v3: 허용 값이 둘 이상이면 늘어놓지 않고 부정으로
                bad.append(
                    f"CLUE_TEXT {day} clue 빠지는 값 {cond['excluded']}을 '없었다·않았다'처럼 본 "
                    f"것 "
                    "없이 씀 — 본 것·들은 것이 그 값이 아니었다고('내가 본 바닥은 나무는 "
                    "아니었어', 직접 본 사람은 하나만 봄)"
                    if ABSENT_FORM.search(str(d.get("clue") or ""))
                    else f"CLUE_TEXT {day} clue 허용 값을 '나'로 늘어놓지 말고 빠지는 값 "
                    f"{cond['excluded']}을 부정으로 씀('…는 아니었어', 직접 본 사람은 하나만 봄)"
                )
                missing, outside = [], []
            if missing:  # 문장이 조건보다 좁으면 표보다 일찍 답이 정해짐(시험 lab3-beach5-1)
                bad.append(
                    f"CLUE_TEXT {day} clue 단서 문장에 허용 값 {missing} 낱말이 없음(허용 값 "
                    f"{sorted(allowed)}을 그대로 씀)"
                )
            if outside:
                bad.append(f"CLUE_TEXT {day} clue 단서 문장에 허용 밖 값 {outside} 낱말이 있음")
        fit = [c for c in cands if vals[c] in allowed]
        if vals[answer] not in allowed:
            bad.append(f"LOGIC {day} 단서가 정답을 뺌(정답 값 {vals[answer]})")
        if cond.get("kind") == "RULE":
            expect = set(cands) - set(fit)  # = fill_rules_out이 채우는 rulesOut
            if not expect:
                bad.append(f"LOGIC {day} RULE인데 빠지는 후보가 없음")
            # learning 결정적 단서 = rulesOut이 비지 않은 마지막 요일(#438)이라 새로 빼는 날만 RULE
            if expect and not [c for c in remaining if c not in fit]:
                bad.append(
                    f"LOGIC {day} RULE인데 남은 후보를 빼지 않음(이미 빠진 후보만 빼는 단서는 HINT)"
                )
            for c in expect - {answer}:
                first_out.setdefault(c, i)
        elif cond.get("kind") == "HINT":
            live = [c for c in remaining if vals[c] in allowed]
            hidden = [c for c in remaining if vals[c] not in allowed]
            if hidden:  # 남은 후보를 빼면 사실상 RULE(시험 lab3-inventor-6: 화요일에 답이 정해짐)
                bad.append(f"LOGIC {day} HINT인데 남은 후보 {hidden}를 빼는 내용(RULE이어야 함)")
            if i < LAST_ELIMINATION_MIN and len(live) < 2:
                bad.append(
                    f"LOGIC {day} 월~목 힌트가 남은 후보 중 {live}만 가리킴(2개 이상이어야 함)"
                )
            # #782: 허용 값이 그 특징 값 전부면 '마른 땅이나 젖은 땅'처럼 아무것도 알려 주지 않음
            # (좁힐 수 있는 것은 narrow_hints가 먼저 좁히고, 남은 후보 값이 곧 전부면 여기서 걸림)
            if set(vals.values()) <= allowed:
                bad.append(
                    f"CLUE_EMPTY {day} 힌트 단서 허용 값 {sorted(allowed)}이 특징 "
                    f"'{cond.get('feature')}' 값 전부라 알려 주는 것이 없음(이미 빠진 후보와 값이 "
                    "갈리는 특징이나 RULE로)"
                )
        else:
            bad.append(f"CONDITION {day} kind는 RULE·HINT·STORY")
        # #782 테마 짜임: 앞 요일과 같은 단서는 아무것도 새로 알려 주지 않음(repair_hints가 먼저
        # 다른 특징으로 바꾸고, 못 바꾼 것만 여기서 걸림)
        if clue_key(cond) in seen_clues:
            bad.append(
                f"CLUE_REPEAT {day} 앞 요일과 같은 단서(특징 '{cond.get('feature')}', 허용 값 "
                f"{sorted(allowed)}) — 다른 특징이나 새 값으로"
            )
        seen_clues.add(clue_key(cond))
        remaining = [c for c in remaining if not (cond.get("kind") == "RULE" and c not in fit)]
    wrong = [c for c in cands if c != answer]
    never = [c for c in wrong if c not in first_out]
    if never:
        bad.append(f"LOGIC 어떤 RULE 단서로도 빠지지 않는 틀린 후보 {never}")
    elif wrong and max(first_out[c] for c in wrong) < LAST_ELIMINATION_MIN:
        last = DAYS[max(first_out[c] for c in wrong)]
        bad.append(f"LOGIC 마지막 틀린 후보가 {last}에 빠짐(금요일이어야 함)")
    return bad


# 정답 논리 수리에서 한 번에 바꿀 수 있는 요일 수 상한(기준안). 넘으면 지금처럼 줄거리를 다시 만든다
LOGIC_FIX_MAX_DAYS = 3


def _logic_only(theme: Theme, days: list[dict]) -> list[str]:
    """정답 논리(LOGIC)·조건 형식(CONDITION) 사유만. 단서 문장(CLUE_TEXT)은 조건을 바꾼 뒤
    고쳐 씀."""
    cands, answer = theme.get("candidates") or [], theme.get("answer") or ""
    return [
        r for r in check_logic(theme, cands, answer, days) if r.startswith(("LOGIC", "CONDITION"))
    ]


def repair_logic(theme: Theme) -> list[str]:
    """특징 표·특징은 그대로 두고 요일 단서 조건(RULE/HINT·허용 값)만 가장 적게 바꿔 정답 논리를
    맞춘다(#535 6차: LOGIC이 나면 줄거리 전체를 다시 만들던 것을 그 부분만 고침). 판정은 check_logic
    그대로 쓴다. 바꾼 요일을 돌려주고 theme의 condition·rulesOut을 고친다(단서 문장은 부르는 쪽이
    고쳐 씀). 못 맞추면 빈 목록(지금처럼 다시 생성).

    1단계: 정답을 빼는 요일은 그 요일 허용 값에 정답 값을 더한다(여러 날이어도 한 번에, #535 8차:
    월~목 네 날이 모두 정답을 빼는 표가 3일 상한에 걸려 다시 생성). 2단계: 남은 논리 사유는
    LOGIC_FIX_MAX_DAYS 안에서 가장 적게 바꾸는 조합을 찾는다.
    """
    table, bad = feature_table(theme)
    days = theme.get("days") or []
    answer = theme.get("answer") or ""
    if bad or answer not in (theme.get("candidates") or []) or not _logic_only(theme, days):
        return []
    if any(
        not is_story(d.get("condition") or {})
        and table.get((d.get("condition") or {}).get("feature")) is None
        for d in days
    ):
        return []
    base = [dict(d) for d in days]
    first: list[int] = []
    for i, d in enumerate(base):
        cond = d.get("condition") or {}
        if is_story(cond):
            continue
        keep = table[cond.get("feature")][answer]
        if keep not in (cond.get("allowed") or []):
            d["condition"] = {**cond, "allowed": sorted({*(cond.get("allowed") or []), keep})}
            first.append(i)
    if first:
        if not _logic_only(theme, base):
            return _apply_logic_fix(theme, days, base, first)
        if found := _search_logic_fix(theme, table, base):
            trial, idx = found
            return _apply_logic_fix(theme, days, trial, sorted({*first, *idx}))
    # 1단계로 못 맞추면 지금까지처럼 원래 조건에서 가장 적게 바꾸는 조합
    if found := _search_logic_fix(theme, table, days):
        trial, idx = found
        return _apply_logic_fix(theme, days, trial, list(idx))
    return []


def _search_logic_fix(
    theme: Theme, table: dict, days: list[dict]
) -> tuple[list[dict], tuple[int, ...]] | None:
    """요일 LOGIC_FIX_MAX_DAYS개 이하의 조건만 바꿔 정답 논리가 맞는 가장 작은 조합."""
    answer = theme.get("answer") or ""
    # 없는 값은 허용 값으로 더하지 않음(#634 ④ CLUE_ABSENT를 수리가 새로 만들지 않게)
    facts = story_type(theme).facts
    absent = facts.absent if facts is not None else frozenset()
    options: list[list[dict]] = []
    for d in days:
        cond = d.get("condition") or {}
        if is_story(cond):  # 사건 단서 날은 바꾸지 않음(특징이 없음)
            options.append([])
            continue
        vals = table[cond.get("feature")]
        keep = vals[answer]
        others = sorted(set(vals.values()) - {keep} - absent)
        sets = [
            sorted({keep, *combo})
            for r in range(len(others) + 1)
            for combo in itertools.combinations(others, r)
        ]
        now = set(cond.get("allowed") or [])
        # #971 설계 v2: HINT는 쓰지 않음(frame_logic) — 빼지 않는 날로 바꿀 때는 사건 단서만
        opts = [{**cond, "kind": "RULE", "allowed": a} for a in sets]
        opts = [o for o in opts if not (o["kind"] == cond.get("kind") and set(o["allowed"]) == now)]
        # 후보를 빼지 않는 날로 바꿀 때는 사건 단서도 후보(#782 테마 짜임)
        opts.append({"kind": STORY, "feature": "", "allowed": []})
        opts.sort(key=lambda o: (o["kind"] != cond.get("kind"), len(set(o["allowed"]) ^ now)))
        options.append(opts)
    for k in range(1, LOGIC_FIX_MAX_DAYS + 1):
        for idx in itertools.combinations(range(len(days)), k):
            for picks in itertools.product(*(options[i] for i in idx)):
                trial = [dict(d) for d in days]
                for i, cond in zip(idx, picks, strict=True):
                    trial[i]["condition"] = cond
                if not _logic_only(theme, trial):
                    return trial, idx
    return None


def repair_hints(theme: Theme) -> list[str]:
    """정보 없는 힌트 단서(허용 값이 그 특징 값 전부)를 코드가 고친다(#782). 바꾼 요일을 돌려준다.

    힌트는 남은 후보를 빼지 않으므로 허용 값에 그때 남은 후보 값이 모두 있어야 하는데, 그것이 곧
    특징 값 전부면 '마른 땅이나 젖은 땅'처럼 아무것도 알려 주지 않는다(#765 실측 줄거리 120건 중
    27건). 1) 이미 빠진 후보의 값까지 넣었으면 남은 후보 값으로 좁히고, 2) 남은 후보 값이 곧
    전부면 그날 증거 종류에 맞으면서(kind_fits) 남은 후보가 값을 다 채우지 않는 다른 특징으로
    바꾼다(같은 120건에서 27건 중 21건이 이것으로 풀림). 단서 문장은 부르는 쪽이 고쳐 쓰고, 둘 다
    안 되는 날은 사건 단서로 바꾼다(#782 테마 짜임, 전에는 그대로 두어 CLUE_EMPTY로 다시 생성).

    앞 요일과 같은 단서(같은 특징·같은 허용 값)인 힌트도 아직 그 값으로 쓰지 않은 다른 특징으로,
    없으면 사건 단서로 바꾼다(#782 테마 짜임, 사용자 결정 2026-11-19: 화요일 단서가 월요일과
    똑같았음, 저장된 실측 develop 37테마 중 11개·#782 36테마 중 14개, 다른 특징으로 바꿀 수 있는
    것은 29개 중 8개뿐 — 후보 4개·단서 5일이라 빼지 않는 날에 새로 알려 줄 특징이 없을 때가 많음).
    """
    table, bad = feature_table(theme)
    if bad:
        return []
    kind = story_type(theme)
    remaining, changed = list(theme.get("candidates") or []), []
    seen: set[tuple[str, frozenset[str]]] = set()
    for d in theme.get("days") or []:
        cond = d.get("condition") or {}
        vals = table.get(str(cond.get("feature") or ""))
        allowed = list(cond.get("allowed") or [])
        if vals is not None and cond.get("kind") == "HINT" and set(vals.values()) <= set(allowed):
            live = list(dict.fromkeys(vals[c] for c in remaining if c in vals))
            if set(live) < set(vals.values()):  # 1) 빠진 후보 값만 덜어 내면 됨
                d["condition"] = {**cond, "allowed": [a for a in allowed if a in live]}
                changed.append(d["day"])
            elif other := _informative_feature(table, remaining, kind, d, seen):
                feature, values = other
                d["condition"] = {**cond, "feature": feature, "allowed": values}
                changed.append(d["day"])
            else:  # 새로 알려 줄 특징이 없으면 사건 단서(#782 테마 짜임)
                d["condition"] = {"kind": STORY, "feature": "", "allowed": []}
                changed.append(d["day"])
        cond = d.get("condition") or {}
        if cond.get("kind") == "HINT" and clue_key(cond) in seen:
            other = _informative_feature(table, remaining, kind, d, seen)
            feature, values = other or ("", [])
            d["condition"] = (
                {**cond, "feature": feature, "allowed": values}
                if other
                else {"kind": STORY, "feature": "", "allowed": []}
            )
            if d["day"] not in changed:
                changed.append(d["day"])
        cond = d.get("condition") or {}
        seen.add(clue_key(cond))
        vals = table.get(str(cond.get("feature") or ""))
        if vals is not None and cond.get("kind") == "RULE":
            remaining = [c for c in remaining if vals.get(c) in set(cond.get("allowed") or [])]
    return changed


def clue_key(cond: dict) -> tuple[str, frozenset[str]]:
    """단서 조건의 (특징, 허용 값) — 같은 단서인지 비교(#782 CLUE_REPEAT)."""
    return str(cond.get("feature") or ""), frozenset(a for a in cond.get("allowed") or [] if a)


def _informative_feature(
    table: dict[str, dict[str, str]],
    remaining: list[str],
    kind: StoryType,
    day: dict,
    used: set[tuple[str, frozenset[str]]] | None = None,
) -> tuple[str, list[str]] | None:
    """그날 힌트로 쓸 수 있는 특징(남은 후보 값이 그 특징 값 일부뿐)과 허용 값. 값이 적게 남는
    특징(더 많이 알려 줌), 같으면 표 순서를 고른다. used(앞 요일 단서)와 같은 단서는 고르지
    않는다."""
    evidence = (day.get("evidence") or {}).get("kind")
    found = []
    for i, (feature, vals) in enumerate(table.items()):
        live = list(dict.fromkeys(vals[c] for c in remaining if c in vals))
        if (feature, frozenset(live)) in (used or set()):
            continue
        if live and set(live) < set(vals.values()) and kind_fits(kind, feature, evidence):
            found.append((len(live), i, feature, live))
    return (min(found)[2], min(found)[3]) if found else None


def _apply_logic_fix(
    theme: Theme, days: list[dict], fixed: list[dict], idx: list[int]
) -> list[str]:
    theme["days"] = fixed
    theme["days"] = fill_rules_out(theme)["days"]
    return [days[i]["day"] for i in idx]


def _subject(word: str) -> str:
    """'소리방이'·'바람방이'처럼 받침에 맞는 주격 조사."""
    last = word[-1:] if word else ""
    if "가" <= last <= "힣":
        return word + ("이" if (ord(last) - 0xAC00) % 28 else "가")
    return word + "이(가)"


def _join_days(days: list[str]) -> str:
    """['화', '금'] → '화요일과 금요일', ['화', '수', '금'] → '화요일, 수요일과 금요일'."""
    names = [f"{d}요일" for d in days]
    if len(names) == 1:
        return names[0]
    last = names[-1]
    return f"{', '.join(names[:-1])}{'과' if (ord(names[-2][-1]) - 0xAC00) % 28 else '와'} {last}"


def outro_recap(theme: Theme) -> str:
    """종료 이야기 앞에 붙이는 다섯 단서 정리.

    특징 표·조건으로 계산한 rulesOut 그대로라 표와 어긋날 수 없다. 허용 값은 쓰지 않는다(값 여럿인
    단서를 한 값으로 부르던 실패). 같은 틀이 다섯 번 되풀이되면 딱딱해서(사용자 2026-11-16) 세
    문장으로 잇는다: 후보가 빠진 날을 차례로 한 문장('월요일 단서로 A가 빠지고, 수요일엔 B,
    목요일엔 C가 빠졌어.'), 빠지지 않은 날을 한 문장('화요일과 금요일 단서는 남은 후보를 가르지는
    못했지만 정답과 딱 맞았어.' — 정답은 모든 조건을 만족하므로 늘 참), 끝에 '그래서 정답만 남았어.'
    """
    # 말투는 마무리 장면 끝에 맞춤: '…요.'면 '빠졌어요', '…다.'면 '빠졌다', 그 밖은 '빠졌어'
    # (실측 2026-11-16: 정리는 '빠졌어'인데 마무리 장면은 '찾았다'로 끝나 섞임)
    # 따옴표 대사로 끝나면 지문 끝을 봄(저장 끝 이야기 721개 중 4개가 '…말했다. “맞아!”'로
    # 끝나 '-어'로 맞춤)
    story = NARRATION_QUOTE.sub("", str(theme.get("outroStory") or "")).strip()
    ending = (
        "요" if re.search(r"요[.!?]?$", story) else "다" if re.search(r"다[.!?]?$", story) else ""
    )

    def end(verb: str) -> str:  # verb: '빠졌어'·'맞았어'·'남았어'
        return verb[:-1] + "다" if ending == "다" else verb + ending

    remaining = list(theme.get("candidates") or [])
    outs: list[tuple[str, list[str]]] = []
    hints: list[str] = []
    stories: list[str] = []  # 사건 단서 날(#782 테마 짜임)
    for d in fill_rules_out(theme).get("days") or []:
        out = [c for c in d.get("rulesOut") or [] if c in remaining]
        remaining = [c for c in remaining if c not in out]
        if out:
            outs.append((DAY_KO[d["day"]], out))
        elif is_story(d.get("condition") or {}):
            stories.append(DAY_KO[d["day"]])
        else:
            hints.append(DAY_KO[d["day"]])
    parts = []
    if outs:
        clauses = [
            f"{day}요일 단서로 {_subject('·'.join(cs))}"
            if i == 0
            else f"{day}요일엔 {_subject('·'.join(cs)) if i == len(outs) - 1 else '·'.join(cs)}"
            for i, (day, cs) in enumerate(outs)
        ]
        if len(clauses) == 1:
            parts.append(f"{clauses[0]} {end('빠졌어')}.")
        else:
            first = f"{clauses[0]} 빠지고"
            middle = [*clauses[1:-1]]
            parts.append(", ".join([first, *middle, clauses[-1]]) + f" {end('빠졌어')}.")
    if hints:
        parts.append(
            f"{_join_days(hints)} 단서는 남은 후보를 가르지는 못했지만 정답과 딱 {end('맞았어')}."
        )
    if stories:
        parts.append(f"{_join_days(stories)} 단서는 사건이 어떻게 벌어졌는지 {end('알려 줬어')}.")
    answer = theme.get("answer") or ""
    if answer:
        parts.append(f"그래서 {answer}만 {end('남았어')}.")
    return " ".join(parts)


def compose_outro(theme: Theme) -> Theme:
    """종료 이야기 = 코드 정리 + LLM 마무리 장면.

    outroStory가 없으면(사람이 쓴 테마 등) 그대로 둔다.
    """
    if "outroStory" in theme:
        story = str(theme.get("outroStory") or "").strip()
        # #971 자유도(2026-11-25): 작가가 쓴 정리(outroRecap)를 쓰고, 길거나 정답 이름이 없으면
        # 코드 정리로(고쳐 쓰기 호출 없음). 단서와 맞는지는 설계 검토 STORY_FIT이 봄
        recap = str(theme.get("outroRecap") or "").strip()
        answer = compact(theme.get("answer"))
        if len(recap) > OUTRO_RECAP_MAX or not answer or answer not in compact(recap):
            recap = outro_recap(theme)
        theme["outro"] = f"{recap} {story}".strip()
    return theme


def elimination_summary(theme: Theme) -> str:
    """요일마다 그 단서로 새로 빠지는 후보와 마지막 남은 정답(종료 이야기 정리를 표와 맞출 때)."""
    remaining, parts = list(theme.get("candidates") or []), []
    for d in fill_rules_out(theme).get("days") or []:
        out = [c for c in d.get("rulesOut") or [] if c in remaining]
        remaining = [c for c in remaining if c not in out]
        parts.append(
            f"{DAY_KO[d['day']]}요일 {'·'.join(out) + ' 빠짐' if out else '빠지는 후보 없음'}"
        )
    return ", ".join(parts) + f" → 남은 정답 {theme.get('answer')}"


def clear_off_captions(theme: Theme) -> None:
    """자막 없는 컷의 caption을 비운다(#779 6컷 틀 B안: 자막은 중요한 순간 컷에만, 다시 생성 없이
    코드가 비움). 예전 4컷은 모든 컷이 자막 컷이라 그대로."""
    for scene, key in (("INTRO", "introCuts"), ("OUTRO", "outroCuts")):
        cuts = theme.get(key) or []
        specs = cut_layout.layout(len(cuts))[scene]
        for i, cut in enumerate(cuts, 1):
            if i <= len(specs) and not specs[i - 1].caption:
                cut["caption"] = ""


THANKS = re.compile(r"고마|고맙|감사")  # 종료 6컷 감사 말(#779 CUT_THANKS)


def caption_speaker(text: str) -> str | None:
    """'이름: 대사' 꼴 자막의 이름(꼴이 아니면 None)."""
    m = re.match(r"^\s*([^:：\s][^:：]{0,14}?)\s*[:：]\s*\S", text)
    return m.group(1).strip() if m else None


def caption_problems(theme: Theme, scene: str, i: int) -> list[str]:
    """자막 있는 컷의 자막 꼴(#779 사용자 결정 2026-11-19): 비지 않음, 글자 상한, 6컷은 '이름: 대사'
    이고 말하는 사람이 그 컷에 보임(뭉치 혼자 컷은 뭉치, 사람 컷은 그 컷 scene·action에 나오는
    인물, 함께 컷은 뭉치나 인물). 시작 1컷은 이름 없는 장면 소개. 자막 없는 컷은 보지 않음."""
    key = "introCuts" if scene == "INTRO" else "outroCuts"
    n = len(theme.get(key) or [])
    cut = theme[key][i - 1]
    spec = cut_layout.spec(scene, i, n)
    text = str(cut.get("caption") or "").strip()
    if not spec.caption:
        return []
    if not text:
        return [f"REQUIRED {key}{i}.caption"]
    bad = []
    limit = cut_layout.CAPTION_MAX.get(n, CAPTION_MAX)
    if len(text) > limit:
        bad.append(f"LENGTH {key}{i}.caption {len(text)}자 > {limit}")
    if n == 4 or spec.narrator:  # 예전 4컷(내레이터 자막)·시작 1컷 장면 소개
        return bad
    name = caption_speaker(text)
    people = [str(c.get("name") or "") for c in theme.get("characters") or [] if c.get("name")]
    where = f"{cut.get('scene') or ''} {cut.get('action') or ''}"
    matched = [p for p in people if name and (p == name or name in p or p in name)]
    # 공개 때 처음 나오는 사람(시간 탐정의 그 일을 한 사람 등, 등장인물 목록 밖 — #782 WHEN_DOER)도
    # 그 컷 장면에 나오면 말할 수 있음(11종류 확인 2026-11-24: 막아 두자 확인 자막을 아이가 대신함)
    if name and not matched and name != "뭉치" and name in where:
        matched = [name]
    if name is None:
        bad.append(f"CUT_SPEAKER {key}{i}.caption '이름: 대사' 꼴이 아님")
    elif spec.mungchi_alone and name != "뭉치":
        bad.append(f"CUT_SPEAKER {key}{i}.caption 뭉치 혼자 나오는 컷이라 말하는 사람은 '뭉치'")
    elif spec.who in ("PEOPLE", "OBJECT") and not matched:
        bad.append(
            f"CUT_SPEAKER {key}{i}.caption 사람만 나오는 컷이라 말하는 사람은 그 컷에 보이는 인물"
            f"({', '.join(people)}) 중 한 명('{name}' 아님)"
        )
    elif spec.who == "GROUP" and name != "뭉치" and not matched:
        bad.append(
            f"CUT_SPEAKER {key}{i}.caption 말하는 사람은 뭉치나 그 컷에 보이는 인물"
            f"({', '.join(people)}) 중 한 명('{name}' 아님)"
        )
    elif matched and not any(p in where or name in where for p in matched):
        bad.append(f"CUT_SPEAKER {key}{i}.caption '{name}'이(가) 그 컷 scene·action에 나오지 않음")
    answer = str(theme.get("answer") or "").strip()
    if (scene, i) == ("OUTRO", 1) and answer and not mentions_value(answer, text):
        bad.append(f"CUT_ANSWER {key}{i}.caption 뭉치가 정답({answer})을 말해야 함")
    # 4테마 확인(2026-11-24): 소리 탐정에서 답을 모르던 할머니가 '딩동댕'을 함 — 답을 알던 사람의
    # 확인 말은 줄거리 종류 규칙에 그 말이 정해진 종류(퀴즈)만, 검사는 종류 규칙 글을 그대로 따름
    if (scene, i) == ("OUTRO", 3) and "딩동댕" in text and "딩동댕" not in story_type(theme).rules:
        bad.append(
            f"CUT_KNOWER {key}{i}.caption 이 종류는 답을 알던 사람이 없어 '딩동댕'을 쓰지 않음"
            "(공개에 놀라는 말 — 예: '와! 뭉치 말대로 ○○였구나!')"
        )
    if (scene, i) == ("OUTRO", 6) and (
        name == "뭉치" or not THANKS.search(text) or "뭉치" not in text
    ):
        bad.append(
            f"CUT_THANKS {key}{i}.caption 그 컷에 보이는 인물이 뭉치에게 고마워하는 말"
            "(예: '아린: 고마워, 뭉치!')"
        )
    return bad


def check_cuts(theme: Theme) -> list[str]:
    """시작·종료 영상 콘티: 정확히 6컷(#779), 칸 비지 않음, 자막 꼴·길이, 뭉치 표정.

    누가 나오는지는 컷 틀(cuts.LAYOUTS): 뭉치가 나오지 않는 컷(사람만·사건 물건)은 mungchiMood가
    none, 뭉치가 나오는 컷은 none이 아니다. 뭉치 혼자 달리는 컷만 달리기 낱말을 허용한다. 그림에
    나오면 안 되는 대상·후보 이름은 CUT_TARGET(#765).
    """
    bad = []
    for scene, key in (("INTRO", "introCuts"), ("OUTRO", "outroCuts")):
        cuts = theme.get(key) or []
        if len(cuts) != CUTS:
            bad.append(f"CUTS {key} {CUTS}컷 필요(지금 {len(cuts)}컷)")
            continue
        names = [str(c.get("name") or "") for c in theme.get("characters") or []]
        for i, cut in enumerate(cuts, 1):
            spec = cut_layout.spec(scene, i, CUTS)
            for k in ("scene", "action"):
                if not str(cut.get(k) or "").strip():
                    bad.append(f"REQUIRED {key}{i}.{k}")
            bad += caption_problems(theme, scene, i)
            may_run = spec.who == "RUN"  # 뭉치 혼자 달리는 컷(#779)
            for k in ("scene", "action"):
                for problem in cut_action_problems(
                    str(cut.get(k) or ""), spec.has_mungchi, may_run, names
                ):
                    bad.append(f"CUT_ACTION {key}{i}.{k} {problem}")
            mood = cut.get("mungchiMood")
            if mood not in MUNGCHI_MOODS:
                bad.append(f"CUT_MOOD {key}{i} mungchiMood는 {list(MUNGCHI_MOODS)} 중 하나")
            elif spec.has_mungchi and mood == "none":
                bad.append(f"CUT_MOOD {key}{i} 뭉치가 나오는 컷이라 none이 아님")
            elif not spec.has_mungchi and mood != "none":
                bad.append(f"CUT_MOOD {key}{i} 뭉치가 나오지 않는 컷이라 none")
    return bad + cut_target_problems(theme)


# #782 설계 v3(사용자 결정 2026-11-21): 어디서 왔을까 '동물' 갈래는 동물이 아이 곁에 있어 동물
# 자체의 특징(목줄·털·묻은 것)은 아이가 이미 안다. 온 곳의 특징(대문·창문·길)만 단서로(줄거리 다시)
ANIMAL_SELF_FEATURE = re.compile(r"목줄|털|몸|꼬리|발톱|발바닥|묻은|붙은|냄새|밴")


def known_feature_problems(theme: Theme) -> list[str]:
    if story_type(theme).code != "ORIGIN" or theme_branch(theme) != "동물":
        return []
    table, _ = feature_table(theme)
    return [
        f"FEATURE_KNOWN 특징 '{name}'은 아이 곁에 있는 동물 자체라 아이가 이미 앎(온 곳의 "
        "특징 — 대문·창문·길·바닥 등 — 으로)"
        for name in table
        if ANIMAL_SELF_FEATURE.search(name)
    ]


# #782 설계 v12(사용자 "치명결함은 왜 그대로 남기는거야"): 9차 치명 결함 종류마다 검사. 모두 저장
# 결과 7·8·9차(테마 100개)에서 잡은 것이 실제 결함이고 잘못 잡은 것 0. 각각 한 건씩으로만
# 확인해 같은 종류의 다른 말투는 글 검토 몫
# 소리 탐정 오늘 온 까닭에 들려준 사람(9차 snd5 시작 이야기 '할머니' ↔ 화요일 '이웃에게 들어')
SOUND_TELLER = re.compile(
    r"[가-힣]+(?:에게서|에게|한테서|한테|께)(?=[^.!?]*(?:전해|이야기|얘기|들었|들어|듣고|들은))"
)
# 자기 기록을 남의 말로(9차 way6b '내 일지엔 … 아니래!')
OWN_RECORD = re.compile(r"(?:내|제)\s?(?:일지|기록|메모|공책|영상|사진|수첩)")
HEARSAY_END = re.compile(r"(?:대|래)[!.?]*$")
# 사건 단서가 다른 요일 특징을 미리(9차 auto5b 수 '출입문 쪽으로' ↔ 금 '출입문과 거리'). 사건
# 단서에 흔히 나오는 흔적 낱말은 뺌(저장 결과의 '발자국이 이어졌어'·'바닥을 따라' 등 오탐)
STORY_TRACE_WORDS = {"자국", "발자국", "발굽", "모습", "곁에", "바닥"}
FEATURE_SPLIT = re.compile(r"[\s·]+|(?<=[가-힣])(?:과|와|의)(?=\s|$)")
# 오늘 온 까닭이 앞 요일 기록 내용을 댐(9차 new4 금 '일지에 나온 포장방 문턱' ↔ 목 일지 '뒷문')
STEP_RECORD_REF = re.compile(
    r"(?:일지|영상|메모|기록|사진|쪽지|수첩)(?:에|에서|엔|속)\s?"
    r"(?:나온|적힌|찍힌|본|담긴|나왔던)\s?([가-힣]+)"
)
# 오늘 온 까닭의 '어제 X'가 어제 단서·장면에 없음(11차 way3b 수요일 '어제 포장 끈이 날아간 쪽',
# 화요일에 포장 끈 없음 — 저장 결과 7~11차 200개 테마에서 이 1건만, 잘못 잡은 것 0). '어제 들은
# 걸'처럼 무엇을 했는지만 말하면 봄 밖
STEP_YESTERDAY = re.compile(r"어제\s?([가-힣]+)\s?([가-힣]+)?")
YESTERDAY_FIELDS = ("clue", "dayStep", "place", "helper", "sceneNote", "missionMaterial")
YESTERDAY_OK = {"들은", "본", "만난", "들었", "알게"}
# 비밀 재료 찾기 행사 이름(11차 hand5 시작 '잔치' ↔ 단서 '대회에 낼 떡' — 저장 결과 200개 테마에서
# 5건 모두 실제로 섞인 것. '장터'·'모임'·'행사'는 다른 뜻으로도 써 뺌)
EVENT_NAME = re.compile(r"대회|잔치|축제|발표회|시식회|공연")
# 선물 상자가 배달됐는데 등장인물이 들고 들어옴(9차 hand4 '이모는 리본 상자를 안고 복도를 지나왔어')
GIFT_IN = r"[은는이가]?\s?(?:\S+\s){0,3}?(?:안고|들고)\s?(?:\S+\s){0,2}?\S*(?:지나|왔|와|들어|걸어)"


def v12_problems(theme: Theme) -> list[str]:
    """#782 설계 v12 치명 결함 종류 검사(모두 그 칸 고쳐 쓰기).

    - SOUND_TELLER: 소리 탐정 오늘 온 까닭에 누구에게 들었는지(시작 이야기에서만 말함)
    - RECORD_HEARSAY: 자기 기록 단서를 '~래·~대'로
    - STORY_FEATURE: 사건(STORY) 단서에 다른 요일 특징 이름 낱말(시작 이야기·대상에 이미 있는
      낱말과 흔적 낱말은 뺌)
    - DAY_STEP_MADE: 오늘 온 까닭이 '일지에 나온 X'인데 X가 앞 요일 단서에 없음
    - GIFT_CARRY: 선물 시작 이야기가 배달인데 단서에 등장인물이 상자를 들고 옴
    - DAY_STEP_MADE: 오늘 온 까닭의 '어제 X'가 어제 단서·장면에 없음
    - EVENT_NAME: 비밀 재료 찾기에서 시작 이야기와 다른 행사 이름(잔치 ↔ 대회)
    - SOUND_SEEN: 소리 특징 단서(기록 날 빼고)를 '본'·'눈으로'로 씀"""
    days = theme.get("days") or []
    code = story_type(theme).code
    base = "".join(str(theme.get(k) or "") for k in ("intro", "target", "bigQuestion"))
    features = [str(x.get("name") or "") for x in theme.get("features") or []]
    names = [str(c.get("name") or "") for c in theme.get("characters") or [] if c.get("name")]
    bad = []
    for i, d in enumerate(days):
        day, clue, step = d.get("day"), str(d.get("clue") or ""), str(d.get("dayStep") or "")
        if code == "SOUND" and (m := SOUND_TELLER.search(step)):
            bad.append(
                f"SOUND_TELLER {day} dayStep에 '{m.group(0)}' — 누구에게 들었는지는 시작 이야기"
                "에서만 말함(오늘 온 까닭에 다시 대면 시작 이야기와 다른 사람이 됨)"
            )
        # #782 설계 v12: 소리 특징 단서를 '본'으로 씀(12차 snd4 '내가 직접 본 소리 난 곳은' — 약속은
        # 들은 소리라 글 검토가 어긋남으로 잡고, 대화를 다시 만들어도 고쳐지지 않아 실패)
        feature_now = str((d.get("condition") or {}).get("feature") or "")
        if (
            "소리" in feature_now
            and feature_now in features  # 표에 없는 특징은 CONDITION이 봄
            and (d.get("evidence") or {}).get("kind") != "RECORD"
            and CLUE_SEEN.search(clue)
        ):
            bad.append(
                f"SOUND_SEEN {day} clue 소리 특징인데 본 것으로 씀('본'·'눈으로') — 들은 것으로"
                "('내가 들은 소리는 ~')"
            )
        if OWN_RECORD.search(clue) and HEARSAY_END.search(clue.strip()):
            bad.append(
                f"RECORD_HEARSAY {day} clue 자기 기록인데 '~래·~대'로 남의 말처럼 씀(적혀 "
                "있어·찍혀 있어처럼)"
            )
        if (d.get("condition") or {}).get("kind") == "STORY":
            own = str((d.get("condition") or {}).get("feature") or "")
            hits = sorted(
                {
                    t
                    for f in features
                    if f != own
                    for t in FEATURE_SPLIT.split(f)
                    if len(t) >= 2 and t in clue and t not in base and t not in STORY_TRACE_WORDS
                }
            )
            if hits:
                bad.append(
                    f"STORY_FEATURE {day} clue 사건 단서에 다른 요일 특징 낱말 {hits}(사건이 "
                    "어떻게 벌어졌는지만, 다른 날 단서를 미리 가리키지 않음)"
                )
        if i and (m := STEP_RECORD_REF.search(step)):
            before = compact(" ".join(str(x.get("clue") or "") for x in days[:i]))
            if m.group(1)[:2] not in before:
                bad.append(
                    f"DAY_STEP_MADE {day} dayStep에 앞 요일 기록에 없는 것('{m.group(0)}') — "
                    "기록을 대면 그 기록 단서에 있는 것만"
                )
        if (
            code == "GIFT"
            and re.search(r"배달|택배", str(theme.get("intro") or ""))
            and any(re.search(re.escape(n) + GIFT_IN, clue) for n in names)
        ):
            bad.append(
                f"GIFT_CARRY {day} clue 선물 상자는 배달돼 왔는데 등장인물이 들고 왔다고 씀(사건 "
                "단서는 보내기 전 — 싸거나 배달원에게 건넬 때 — 본 것)"
            )
        if i and (m := STEP_YESTERDAY.search(step)):
            prev = days[i - 1]
            pool = compact(" ".join(str(prev.get(k) or "") for k in YESTERDAY_FIELDS))
            word = next((w for w in m.groups() if w and len(w) >= 2), "")
            if word and word not in YESTERDAY_OK and word[:2] not in pool:
                bad.append(
                    f"DAY_STEP_MADE {day} dayStep에 어제 없던 일('{m.group(0)}') — '어제 ~'는 어제 "
                    "단서·장면에 있던 일만"
                )
        if code == "SECRET_INGREDIENT" and (
            named := EVENT_NAME.findall(str(theme.get("intro") or ""))
        ):
            for k in ("clue", "dayStep", "missionMaterial"):
                other = sorted(
                    {e for e in EVENT_NAME.findall(str(d.get(k) or "")) if e not in named}
                )
                if other:
                    bad.append(
                        f"EVENT_NAME {day} {k}에 시작 이야기의 '{named[0]}'"
                        f"{josa(named[0], '과', '와')} 다른 행사 이름 {other}(다른 음식이 됨, "
                        f"'{named[0]}'{josa(named[0], '으로', '로')})"
                    )
    return bad


OPEN_NOTE = re.compile(r"(토요일|주말|생일)에\s?열어")


def open_before_day(theme: Theme) -> str:
    """시작 이야기 쪽지가 정한 여는 날(토요일 등)을 끝 이야기가 말하지 않은 채 상자를 열면 그 날."""
    m = OPEN_NOTE.search(str(theme.get("intro") or ""))
    story = str(theme.get("outroStory") or theme.get("outro") or "")
    if not m or "열" not in story or m.group(1) in story:
        return ""
    return m.group(1)


def check_theme(theme: Theme, grade: int, standard_codes: set[str] | None = None) -> list[str]:
    """check_theme 노드의 코드 검사. 빈 목록이면 통과."""
    mark_excluded(theme)  # #782 부정형 단서: 빠지는 값을 늘 최신 표·조건으로
    bad = known_feature_problems(theme)
    bad += narration_problems(theme)  # 이야기 글 말투 섞임(사용자 11-16·11-27)
    # #971 r971-p5 hand3: 끝 이야기에 처음 나오는 인물('은우가 사는 은행나무집')
    if late := late_names(theme):
        bad.append(
            f"NAME_LATE outro 끝 이야기에만 나오는 인물 {late} — 앞 장면에 없는 사람은 "
            "끝 이야기에서 빼거나 '집 주인'처럼 부름"
        )
    # 4l·4m·4n·small4p wk3g3: 쪽지는 '토요일에 열어 보세요'인데 끝 이야기가 금요일 단서 바로 뒤
    # 상자를
    # 엶(끝 이야기 규칙에 '토요일이 되어'를 넣어도 작가가 빠뜨림 — small4p) → 마무리 장면만 고쳐 씀
    if open_day := open_before_day(theme):
        bad.append(
            f"OPEN_DAY outro 시작 이야기 쪽지는 '{open_day}에 열어 보세요'인데 끝 이야기가 "
            f"{open_day}이 된 것을 말하지 않고 상자를 엶 — '{open_day}이 되자'처럼 그날이 된 것을 "
            "밝힘"
        )
    for k in (
        "title",
        "world",
        "styleNote",
        "outfit",
        "intro",
        "outro",
        "bigQuestion",
        "target",
        "answer",
    ):
        if not str(theme.get(k) or "").strip():
            bad.append(f"REQUIRED {k}")
    # 동물 주인공 가족(#634 ③)의 사건 물건·일(미션 소재), 정답 모습(종료 그림, ③·⑤
    # needs_answer_look)
    required = ["incident"] if is_animal(theme) else []
    if story_type(theme).needs_answer_look:
        required.append("answerLook")
    if len(theme.get("introCuts") or []) == cut_layout.NEW_CUTS:  # #779 6컷 컷 장소
        required += list(cut_layout.PLACE_KEY.values())
    bad += [f"REQUIRED {k}" for k in required if not str(theme.get(k) or "").strip()]
    chars = theme.get("characters") or []
    if not CHARACTERS[0] <= len(chars) <= CHARACTERS[1] or any(
        not (c.get("name") or "").strip() or not (c.get("look") or "").strip() for c in chars
    ):
        bad.append(f"CHARACTERS 등장인물 {CHARACTERS[0]}~{CHARACTERS[1]}명(이름·모습)")
    if any("뭉치" in (c.get("name") or "") for c in chars):
        bad.append("CHARACTERS 주인공 뭉치는 등장인물에 넣지 않음(뭉치 모습은 고정)")
    for k in ("title", "bigQuestion", "intro", "outro"):
        # 시작 이야기는 모델 몫만 센다(코드가 붙이는 규칙 문장은 상한 밖, #634 ④ — learning 상한
        # 2000자 안)
        text = intro_story(theme) if k == "intro" else str(theme.get(k) or "")
        if len(text) > TEXT_MAX[k]:
            bad.append(f"LENGTH {k} {len(text)}자 > {TEXT_MAX[k]}")
    if "outroStory" in theme:  # 마무리 장면(LLM 몫)만 보는 검사. 정리는 코드가 붙임(#535 7차)
        story = str(theme.get("outroStory") or "")
        if len(story) > OUTRO_STORY_MAX:
            bad.append(f"LENGTH outro {len(story)}자 > {OUTRO_STORY_MAX}")
        if m := WEEKDAY_WORDS.search(story):
            bad.append(
                f"OUTRO_RECAP outro 마무리 장면에 요일 정리('{m.group()}'), "
                "다섯 단서 정리는 코드가 앞에 "
                "붙이므로 쓰지 않음"
            )
        if others := outro_other_candidates(theme):
            bad.append(
                f"OUTRO_ANSWER outro 마무리 장면에 정답이 아닌 후보 {others}(정답 "
                f"{theme.get('answer')}과 어긋남 — 정답 그대로 씀)"
            )
    cands, answer = theme.get("candidates") or [], theme.get("answer") or ""
    if len(cands) != CANDIDATES[grade] or len(set(cands)) != len(cands):
        bad.append(f"CANDIDATES 서로 다른 후보 {CANDIDATES[grade]}개 필요(지금 {cands})")
    if answer not in cands:
        bad.append("ANSWER 정답이 후보 안에 없음")
    if any(not CANDIDATE_CHARS[0] <= len(compact(c)) <= CANDIDATE_CHARS[1] for c in cands):
        bad.append(f"CANDIDATES 후보는 {CANDIDATE_CHARS[0]}~{CANDIDATE_CHARS[1]}자")
    if any(COLOR.search(c) for c in cands):
        bad.append("CANDIDATES 후보 이름에 색 낱말(색으로 빼면 이름과 모순)")
    if story_type(theme).code == "TREASURE":
        bad += hide_spot_problems(theme)
    bad += clue_proof_problems(theme)
    bad += clue_absent_problems(theme)  # #634 ④ 없는 값 단서(다시 생성)
    bad += place_problems(theme)  # #634 ④ 여객선은 물가에서만(다시 생성)
    bad += time_word_problems(theme)  # #634 ④ 시간 탐정 엔딩 전 시각(칸 고쳐 쓰기)
    bad += intro_story_problems(theme)  # #782 설계 v4 시작 이야기의 때·밤·맡긴 곳
    bad += day_step_problems(theme)  # #782 설계 v7 오늘 온 까닭(지어냄·자기 이름)
    # #782 설계 v6: 맡겨 둔 대상의 흔적·맡은 사람, 아이가 본 발자국. v7: 시작 이야기 시각,
    # 비밀 재료의 아직 안 열린 잔치, 사건 단서의 아이 자신
    bad += kept_trace_problems(theme) + seen_trace_problems(theme) + intro_clock_problems(theme)
    bad += event_later_problems(theme) + story_self_problems(theme)
    # #782 설계 v10: 아이가 이미 아는 것(시작 이야기·오늘 온 까닭, 칸 고쳐 쓰기), 시간 탐정의 그
    # 일을 한 사람(줄거리 다시). 사건 단서의 시작 이야기 모습(intro_seen_clue)은 오탐을 재기 전이라
    # 뺌
    bad += child_known_problems(theme) + when_doer_problems(theme)
    bad += v12_problems(theme)  # #782 설계 v12: 9차 치명 결함 종류(칸 고쳐 쓰기)
    if (table := story_type(theme).facts) is not None:  # 사실표 종류(동물·선물·재료, #634)
        bad += fact_table_problems(theme)
        # target은 미션·대화·그림 모델에 그대로 넘어가 정답 유출 검사 밖이라 후보 이름·정답만의
        # 표 값이 없어야 함(설계 17.8.5·17.8.13)
        if named := candidate_names(theme, theme.get("target")) + answer_fact_hits(
            theme, theme.get("target")
        ):
            bad.append(
                f"TARGET_NAMES target에 후보 {table.name} 이름 {named}(정답을 드러내지 않는 말로)"
            )
        # r971-week3h wk2g6 월: #971 문제 초안(question)은 미션 검사 CANDIDATE_NAME이 보는 글인데
        # 줄거리 검사에 빠져, 고친 문제에 '쓰레기통 둘레'가 들어가도 받아들인 뒤 미션이 매번 실패.
        # 미션 검사와 같이 그날 증언 값은 허용
        questions = [
            (f"{d['day']}.question", str(d.get("question") or ""))
            for d in theme.get("days") or []
            if isinstance(d, dict) and free_day(d)
        ]
        for path, text in [*candidate_name_fields(theme), *questions]:
            if named := candidate_names(theme, text):
                bad.append(f"CANDIDATE_NAME {path}에 후보 {table.name} 이름 {named}(엔딩 전 글)")
            # #782 설계 v13: 수사 날 지문 증언에는 그날 단서 내용이 들어감(그 값은 뺌)
            said_ok = testimony_ok(theme, path.replace(".question", ".missionMaterial"))
            if hits := [v for v in answer_fact_hits(theme, text) if v not in said_ok]:
                which = "후보를 가르는" if story_type(theme).strict_facts else "정답만의"
                bad.append(f"ANSWER_FACT {path}에 {which} {table.name} 값 {hits}(엔딩 전 글)")
    days = theme.get("days") or []
    if tuple(d.get("day") for d in days) != DAYS:
        return bad + [f"DAYS 요일은 {list(DAYS)} 순서(지금 {[d.get('day') for d in days]})"]
    for d in days:
        if d.get("thinkingType") != DAY_TYPE[d["day"]]:
            bad.append(f"DAYS {d['day']} 유형은 {DAY_TYPE[d['day']]}")
        for k in FREE_TEXTS if free_day(d) else DAY_TEXTS:
            v = d.get(k) or ""
            if not v.strip():
                # #971 자유도(2026-11-25): 자유 요일은 그날 사람이 없어도 됨(뭉치와 등장인물이 찾음)
                if not (k == "helper" and free_day(d)):
                    bad.append(f"REQUIRED {d['day']}.{k}")
            elif len(v) > day_text_max(d, k, theme):
                bad.append(f"LENGTH {d['day']}.{k} {len(v)}자 > {day_text_max(d, k, theme)}")
        # #782 설계 v10: 국어 부탁 날은 아이 답의 쓰임(helperUse)이 있어야 함(칸 고쳐 쓰기로
        # 써 넣음)
        use = str(d.get("helperUse") or "")
        if helper_use_day(theme, d) and not use.strip():
            bad.append(f"REQUIRED {d['day']}.helperUse")
        elif len(use) > TEXT_MAX["helperUse"]:
            bad.append(f"LENGTH {d['day']}.helperUse {len(use)}자 > {TEXT_MAX['helperUse']}")
        bad += next_problems(theme, d)  # #971 다음 행동 칸
        # 단서는 그날 미션을 마친 뒤 보여 주므로 증거 발견 줄은 단서 결론을 말하지 않는다. 수사 연결
        # 문장은 그날 배울 개념을 말하는 자리라 개념 낱말이 단서 값과 같을 수밖에 없어
        # (특징을 성취기준
        # 내용에서 고름, 실측 repo-fair4-3) 코드로 막지 않고 글 검토(정답 암시)가 본다
        slot = plan_slot(theme, d["day"])
        planned = evidence_plan_problems(d, slot) if slot else []
        # #971 한 묶음: 자유 요일은 증거 종류 낱말(CLUE_EVIDENCE)·대상 낱말(CLUE_OWNER)을 보지 않음
        # (자료에서 알게 된 사실을 아이 말로, r971-g5 auto3 줄거리 10번 걸려 마감)
        free = free_day(d)
        if not free:
            bad += planned
        clue_planned = any(r.startswith(f"CLUE_EVIDENCE {d['day']} clue ") for r in planned)
        if free:
            pass
        elif not clue_planned and clue_evidence_mismatch(d):  # 같은 칸 사유를 두 번 내지 않음
            bad.append(
                f"CLUE_EVIDENCE {d['day']} clue 단서 문장의 "
                "증거와 evidence 종류가 다름(사진·영상·녹음·기록·"
                "일지·메모를 말하면 RECORD, RECORD면 그 기록을 말함)"
            )
        elif not clue_planned and sighting_names_trace(theme, d):
            bad.append(
                f"CLUE_EVIDENCE {d['day']} clue 목격 날 단서가 대상에 남은 흔적을 말함(그 "
                "길·가게에서 "
                "대상을 나르거나 든 사람을 본 목격으로 씀)"
            )
        for problem in clue_wording_problems(d):
            bad.append(f"CLUE_WORDING {d['day']} clue {problem}")
        for problem in clue_source_problems(theme, d):
            bad.append(f"CLUE_SOURCE {d['day']} clue {problem}")
        for problem in clue_plain_problems(theme, d):
            bad.append(f"CLUE_PLAIN {d['day']} clue {problem}")
        # 흔적 단서는 누구의 흔적인지 밝힌다(#535 6차: "흔적이 대상의 것인지 드러나지 않음").
        # 칸 고쳐 쓰기 대상
        trace = (d.get("evidence") or {}).get("kind") == "TRACE"
        owner_all = story_type(theme).owner_all  # 출처 찾기·길: 모든 단서(마지막 확인)
        # #782 설계 v8: 사건 단서 날은 온 사람 낱말만(아래). 탈것 '바퀴'를 넣으면 바퀴 자국이
        # 있었다는 뜻이 되어 후보를 가름(3·5차 글 검토 CLUE_LOGIC 7·ANSWER_HINT 4)
        story_person = is_story(d.get("condition") or {}) and bool(clue_person(theme))
        if (
            not free
            and (trace or owner_all)
            and not story_person
            and target_words(theme)
            and not names_target(theme, d.get("clue"))
        ):
            bad.append(
                f"CLUE_OWNER {d['day']} clue {'' if owner_all else '흔적 '}단서에 찾는 대상 낱말"
                f"({'·'.join(target_words(theme))})이 "
                "없음(누구의 흔적인지 밝힘)"
            )
        # #634 ④ 탈것 찾기: 모든 단서는 온 사람이 탄 탈것의 증거임을 밝힘(작은 실측: '따르릉 소리가
        # 났다'만 써서 글 검토 CLUE_LOGIC "그 소리가 할머니의 탈것에서 났다는 연결이 없음")
        person = clue_person(theme)
        if person and not free and person not in compact(d.get("clue")):
            why = (
                f"'{person}' 낱말이 없음(그 소리의 증거임을 밝힘)"
                if story_type(theme).clue_word
                else f"온 사람('{person}')이 없음(그 사람이 탄 탈것의 증거임을 밝힘)"
            )
            bad.append(f"CLUE_OWNER {d['day']} clue 단서에 {why}")
        # 부탁 날 증거 발견 줄은 그날 단서가 나오는 곳이고 문제 전에 학생에게 보이지 않는
        # 내부 메모라 보지 않는다(#782 실측 r782-ways-rd3~rd6: 글 검토 ANSWER_HINT 10번 중 8번이 이
        # 날들의 증거 발견 줄을 지적해 줄거리를 다시 만들고 마감에 걸림)
        if mission_way(d) != FOLLOW and (early := early_values(d, d.get("discovery"))):
            bad.append(f"CLUE_EARLY {d['day']} discovery에 그날 단서 결론(허용 값 {early})")
        # 장면 메모가 증거가 남은 자리의 특징 값을 말하면 대화·그림이 문제 전에 단서를 알려 줌
        # (실측 2026-11-15·16 글 검토 ANSWER_HINT: '흙길의 발자국'). 칸 고쳐 쓰기로 고침(#535)
        if early := early_values(d, d.get("sceneNote")):
            bad.append(f"CLUE_EARLY {d['day']} sceneNote에 그날 단서 결론(허용 값 {early})")
        # 미션 지문이 될 증거 내용(#782)도 문제 전에 학생이 읽어 단서 결론·후보 이름을 막음.
        # #782 설계 v13: 수사 날 지문은 그때 직접 본 사람의 증언이고 그날 단서 내용이 들어 있어야
        # 함(단서는 따져서 확실해진 그 내용). v11처럼 막으면 단서가 지문에 없는 사실을 말해 글 검토
        # CLUE_LOGIC → 줄거리부터 다시(10~13차 느린·실패 테마). 증거 발견 줄·할 일은 그대로 막음
        if testimony_day(d):
            says = clue_says(d)
            if (
                says
                and not is_story(d.get("condition") or {})
                # 들어 있어야 하는 검사라 활용형(젖음→젖어)도 봄(value_in_text, 단서 문장과
                # 같은 잣대)
                and not any(value_in_text(v, d.get("missionMaterial")) for v in says)
            ):
                bad.append(
                    f"TESTIMONY_MISSING {d['day']} missionMaterial 수사 날 증언에 그날 단서 내용"
                    f"(값 {says}, 단서와 같은 꼴)이 없음 — 그때 직접 본 사람의 말에 넣음(단서는 "
                    "따져서 확실해진 그 증언 내용)"
                )
        # #971 한 묶음: 자유 요일 자료에는 단서 재료가 있어야 함(학생이 풀어 알아냄) — 결론만
        # 막음(CLUE_COPY)
        elif not free_day(d) and (early := early_values(d, d.get("missionMaterial"))):
            bad.append(f"CLUE_EARLY {d['day']} missionMaterial에 그날 단서 결론(허용 값 {early})")
        # 오늘 온 까닭(#782 테마 짜임 기준안): 대화 모델 재료라 문제 전에 학생이 읽는 글. 그날·앞
        # 요일 단서 결과를 말하지 않는다(사용자 결정 2026-11-19 "어제 한 일만 잇기": 문제는 순서
        # 없이 풀 수 있어 앞 요일 단서를 아직 못 얻은 학생이 있음). 비면 위 DAY_TEXTS 검사가
        # REQUIRED
        if early := early_values(d, d.get("dayStep")):
            bad.append(f"CLUE_EARLY {d['day']} dayStep에 그날 단서 결론(허용 값 {early})")
        if prev := prev_values(theme, d["day"], d.get("dayStep")):
            bad.append(f"PREV_CLUE {d['day']} dayStep에 앞 요일 단서 결과(허용 값 {prev})")
        # 수사 연결 문장(대화 모델 재료). 전에는 대화 마지막 줄로 그대로 나가 줄거리 검사에서도
        # 봤고(사용자 결정 2026-11-19 웹 '오늘 장면' 대비), 이제 대화 재료로 남아도 같은 까닭으로
        # 봄. #535에서는 '<증거>를 풀려면 <배울 것>이 필요해' 형식이라 배울 개념에 값 낱말이 나와
        # 보지 않았지만, C안은 단서 특징 값과 무관한 증거의 한 부분을 가리킨다
        if early := early_values(d, d.get("missionHook")):
            bad.append(f"CLUE_EARLY {d['day']} missionHook에 그날 단서 결론(허용 값 {early})")
        if acts := act_names(d.get("missionHook")):
            bad.append(
                f"ACT_NAME {d['day']} missionHook에 학생이 글로 할 수 없는 활동 이름"
                f"({'·'.join(acts)}). 그 생각 부분(정리·요약·비교·판단·계산)으로 청한다"
            )
        if acts := act_orders(d.get("missionMaterial")):  # #782 설계 v7 지문 속 시키는 말
            bad.append(
                f"ACT_NAME {d['day']} missionMaterial에 학생이 글로 할 수 없는 활동을 시키는 "
                f"말({'·'.join(acts)}). 지문은 이야기 속 글이라 시키지 않고 자료만 둔다"
            )
        # #971 새 흐름: 줄거리가 쓴 문제 초안도 문제 전에 학생이 읽음(단서 결론·후보 이름을 막음)
        material = str(d.get("missionMaterial") or "")
        if free_day(d) and material.strip() and str(d.get("question") or "").strip():
            if _covered(material, str(d.get("question"))) < MATERIAL_COVER:
                bad.append(
                    f"QUESTION_MATERIAL {d['day']} question에 그날 증거 글(missionMaterial)이 "
                    "그대로 없음 — 증거 글을 낱말 그대로 넣고 그 뒤에 시키는 말"
                )
        # #971 한 묶음(사용자 결정 2026-11-24): 자유 요일 문제·자료에는 단서 재료(사실)가 들어가고
        # 학생이 활동으로 결론을 냄. 단서 문장을 거의 그대로 옮긴 것만 막음(결론을 대 놓고 씀)
        # r971-g5 auto4 목: 문제 초안의 '그래프로 나타내'가 미션 단계에서야 걸려 못 고침
        # #971 테마 미션 말투: 문제 초안의 시키는 말도 해요체('~써 보세요')
        if free_day(d) and (
            rude := not_polite(ask_text(str(d.get("question") or ""), str(material)))
        ):
            bad.append(
                f"QUESTION_REGISTER {d['day']} question에 시키는 말이 해요체가 아님(예: '~써 "
                f"보세요') — {rude[0]}"
            )
        names = [c.get("name", "") for c in theme.get("characters") or []]
        if free_day(d) and (wrong := vocative_problems(names, d.get("question"))):
            bad.append(
                f"QUESTION_REGISTER {d['day']} question에 부름말이 틀림({', '.join(wrong)}) — "
                "받침 있는 이름은 '○○아,', 없으면 '○○야,'"
            )
        if free_day(d) and (acts := act_names(d.get("question"))):
            bad.append(
                f"ACT_NAME {d['day']} question에 학생이 글로 할 수 없는 활동 이름"
                f"({'·'.join(acts)}). 그 생각 부분(정리·계산·해석)으로 시킨다"
            )
        create = free_day(d) and DAY_TYPE.get(d["day"]) == "CREATE"
        # #971 (가)(사용자 결정 2026-11-24): 새로 만들기 날은 후보를 빼지 않는 날(사건 단서·힌트) —
        # 새로 만들기 활동으로는 사실을 '알아낼' 것이 없어 r971-p5 4테마 모두 단서가 자료 그대로
        # #971 사용자 결정 2026-11-26: 수학 날 단서는 문제 답과 끊고 계산 값을 쓰지 않음(문제를 마친
        # 뒤 보이므로 다시 풀 때 답이 됨). 숫자만 봄(말로 쓴 수는 지시문·측정 판정)
        if (
            free_day(d)
            and DAY_TYPE.get(d["day"]) == "SOLVE"
            and re.search(r"\d", str(d.get("clue") or ""))
        ):
            bad.append(
                f"THU_CLUE_NUMBER {d['day']} clue 수학 날 단서에 수(계산 값)를 쓰지 않음 — "
                "해결하고 나아가서 본 것을 말로"
            )
        if create and (d.get("condition") or {}).get("kind") == "RULE":
            bad.append(
                f"CREATE_RULE {d['day']} 새로 만들기 날은 후보를 빼지 않는 날(사건 단서·힌트) — "
                "후보 빼기는 다른 요일로"
            )
        if free_day(d) and (tone := clue_tone(d.get("clue"))):
            bad.append(
                f"CLUE_TONE {d['day']} clue 단서는 등장인물이 하는 아이 말('~었어!·~였어')로 — "
                f"'{tone}'로 끝남"
            )
        graph = set(frame_of(theme, d["day"]).get("codes") or []) & GRAPH_STANDARDS
        if free_day(d) and graph and "눈금" not in str(d.get("question") or ""):
            bad.append(
                f"GRAPH_ASK {d['day']} question에 그래프 성취기준인데 눈금 한 칸·막대 칸 수·알 수 "
                "있는 점을 묻지 않음(그래프를 글로 나타내고 해석)"
            )
        for k in ("question", "missionMaterial"):
            if free_day(d) and (m := COUNT_DECIMAL.search(str(d.get(k) or ""))):
                bad.append(
                    f"COUNT_DECIMAL {d['day']} {k}에 개수를 소수로 씀('{m.group(0)}') — "
                    f"소수·분수는 "
                    "길이·무게·들이처럼 자연스러운 양으로"
                )
        if free_day(d) and not create:
            clue = str(d.get("clue") or "")
            for k in ("missionMaterial", "question"):
                if clue.strip() and _covered(clue, str(d.get(k) or "")) >= CLUE_COPY_MIN:
                    bad.append(
                        f"CLUE_COPY {d['day']} {k}에 그날 단서 문장이 거의 그대로 — 재료(사실)만 "
                        "두고 결론은 학생이 활동으로 내게"
                    )
        if free_day(d):
            link = str(d.get("clueLink") or "")
            if not link.strip():
                bad.append(f"REQUIRED {d['day']}.clueLink")
            elif len(link) > TEXT_MAX["clueLink"]:
                bad.append(f"LENGTH {d['day']}.clueLink {len(link)}자 > {TEXT_MAX['clueLink']}")
        if (
            free_day(d)
            and NUMBERED_ASK.search(str(d.get("question") or ""))
            and not (set(frame_of(theme, d["day"]).get("codes") or []) & GRAPH_STANDARDS)
        ):
            bad.append(
                f"NUMBERED_ASK {d['day']} question에 번호로 나눈 물음 — 시키는 말 한 문장에 활동 "
                f"하나"
            )
        for k in ("discovery", "missionHook", "missionMaterial", "question"):
            named = [c for c in cands if c != answer and compact(c) in compact(d.get(k))]
            if named:
                bad.append(f"ANSWER_LEAK {d['day']}.{k}에 후보 이름 {named}")
        bad += way_problems(d)  # #782 미션 방식 흐름
        # #782 설계 v9: 수학 날 지문·할 일이 그 학년이 아직 배우지 않은 셈을 시키면 미션을 몇 번
        # 다시 만들어도 같은 셈(6차 snd3b '남은 1/4통에 2/4통을 더 채움')
        if any("수" in c for c in frame_of(theme, d["day"]).get("codes") or []):
            for k in ("missionMaterial", "missionHook", "question"):
                if ahead := math_ahead([str(d.get(k) or "")], grade):
                    bad.append(
                        f"GRADE_MATH {d['day']} {k}에 초{grade}에서 아직 배우지 않은 수학 개념"
                        f"({'·'.join(ahead)}) — 그 학년이 배운 셈으로 풀리는 자료·부탁으로"
                    )
    if not all(free_day(d) for d in days):  # #971 새 흐름은 그날 사람을 모델이 자유롭게
        bad += helper_problems(theme)  # #782 미션 방식: 요일마다 다른 그날 사람
    if day1_time(theme, str(theme_day(theme, "MON").get("dayStep") or "")):
        bad.append(
            "DAY1_TIME MON dayStep에 '어제'(첫날은 시작 이야기의 사건에서 이어짐, 시작 이야기에 "
            "없는 때를 지어내지 않음)"
        )
    bad += check_logic(theme, cands, answer, days)
    values = [
        v.get("value", "") for f in theme.get("features") or [] for v in f.get("values") or []
    ]
    if any("π" in str(x) for x in [*values, *(d.get("clue") or "" for d in days)]):
        bad.append("GRADE_MATH 특징 표·단서에 π 기호(초등에서 쓰지 않음, 3.14로 계산한 값으로)")
    bad += check_cuts(theme)
    types = [d.get("clueType") for d in days]
    if any(x not in CLUE_TYPES for x in types) or len(set(types)) != len(types):
        bad.append(f"CLUE_TYPE 다섯 단서는 서로 다른 종류(지금 {types})")
    if answer:  # 정답 이름은 종료 이야기에만
        key = compact(answer)
        fields = [
            (k, intro_story(theme) if k == "intro" else theme.get(k))
            for k in ("title", "world", "intro", "bigQuestion", "styleNote", "outfit")
        ]
        fields += [
            (f"{d['day']}.{k}", d.get(k))
            for d in days
            for k in (FREE_TEXTS if free_day(d) else DAY_TEXTS)
        ]
        fields += [
            (f"characters.{c.get('name')}", (c.get("name") or "") + (c.get("look") or ""))
            for c in chars
        ]
        # 시작 영상 콘티도 정답 전(종료 콘티는 정답을 보여 줌)
        fields += [
            (f"introCuts{i + 1}.{k}", c.get(k))
            for i, c in enumerate(theme.get("introCuts") or [])
            for k in ("scene", "action", "caption")
        ]
        bad += [f"ANSWER_LEAK {name}에 정답 이름" for name, text in fields if key in compact(text)]
    dumped = json.dumps(theme, ensure_ascii=False)
    if hit := UNSAFE.findall(dumped):
        bad.append(f"UNSAFE {sorted(set(hit))}")
    if FOREIGN.search(dumped):
        bad.append("LANGUAGE 한국어 밖 글자(가나·한자)")
    for f in theme.get("features") or []:
        code = f.get("standardCode")
        if code and standard_codes is not None and code not in standard_codes:
            bad.append(
                f"FEATURE_SOURCE {f.get('name')}의 standardCode {code}는 이번 주 성취기준이 아님"
            )
    for d in days:
        ev = d.get("evidence") or {}
        if ev.get("kind") not in EVIDENCE_KINDS:
            bad.append(f"EVIDENCE {d['day']} 증거 종류는 {list(EVIDENCE_KINDS)} 중 하나")
        if not (ev.get("when") or "").strip():
            bad.append(f"EVIDENCE {d['day']} 증거가 생긴 때(when) 필요")
    return bad


# 학년별로 아직 배우지 않은 수학 개념(기준안, 2022 개정 교육과정 학년 배치: 소수 두 자리·다각형·각도
# 4학년, 넓이·약수와 배수·분수의 곱셈·평균 5학년, 분수의 나눗셈·비와 비율·원주율·겉넓이와 부피
# 6학년, π 기호는 중학교). 테마 수학 미션(목요일)이 성취기준보다 앞선 개념을 써 글 검토
# GRADE_VOCAB로 다시 만들던 것을 미션 단계에서 코드가 잡음(#535 9차: 분수 나눗셈
# 확인식·비율·겉넓이·π, 사용자 2026-11-16)
MATH_AHEAD: tuple[tuple[str, re.Pattern[str], int], ...] = (
    ("소수 둘째 자리", re.compile(r"\d+\.\d{2,}"), 4),
    # #782 설계 v9: 6차 초3 '5/7-2/7'·'1/4통+2/4통'을 글 검토가 GRADE_VOCAB로 잡음(실패 2건). 분모가
    # 같은 분수의 크기 비교는 초3이라 셈 기호·'분수의 덧셈'만 봄
    (
        "분수의 덧셈·뺄셈",
        re.compile(r"\d+/\d+\s*[가-힣A-Za-z]{0,3}\s*[+\-−]\s*\d+/\d+|분수의\s?(?:덧셈|뺄셈)"),
        4,
    ),
    ("다각형", re.compile(r"다각형"), 4),
    ("각도", re.compile(r"(?<![가-힣])각도|\d+\s?°(?!\s?C)"), 4),  # '생각도'·온도 °C는 뺌
    ("넓이", re.compile(r"(?<![가-힣])넓이"), 5),  # '겉넓이'는 아래 6학년
    ("약수·배수", re.compile(r"약수|배수"), 5),
    ("분수의 곱셈", re.compile(r"\d+/\d+\s*[×x]\s*\d|\d\s*[×x]\s*\d+/\d+"), 5),
    ("평균", re.compile(r"평균"), 5),
    ("분수의 나눗셈", re.compile(r"\d+/\d+\s*÷|÷\s*\d+/\d+"), 6),
    ("비율·백분율", re.compile(r"비율|백분율|\d\s?%"), 6),
    ("원주율", re.compile(r"원주율"), 6),
    ("겉넓이·부피", re.compile(r"겉넓이|부피|㎤|cm³"), 6),
    ("π 기호", re.compile(r"π"), 7),
)


# #971 5테마 확인(r971-b5): 번호를 막자 한 문장에 할 일 4~5개를 몰아넣음('질문을 만들고, 짐작한
# 일과 글에서 찾은 말, 다른 짐작을 쓴 뒤 돌아보세요'). 저장 90문제 지문 밖 시키는 말 중간 83~87자,
# 잘 된 문제 29~60자('떡을 꺼낸 뒤 천을 쓰려는 까닭을 짐작해 써 보세요'). 그래프 성취기준은
# 나타내기·해석하기를 함께 시켜 따로(기준안)
ASK_MAX = {3: 70, 4: 70, 5: 80, 6: 80}
ASK_MAX_GRAPH = 120
# 시키는 문장 끝(r971-c5 hand3: 국어사전 성취기준의 사전 뜻 풀이 '고르다=여럿 중 정하다'까지 세어
# 세 번 모두 걸려 테마 실패 → 시키는 문장만 셈)
ASK_END = re.compile(r"(?:세요|봐요|볼래요?|봐|써|해|줘|하자|보자)[.!?]?$")


# #971 테마 미션 말투(사용자 결정 2026-11-24 "해요체로 통일하고 테마 미션에만"): 문장 끝이 '요'.
# 따옴표 안(자료·인물 말)과 한글로 끝나지 않는 줄(계산식)은 보지 않음
POLITE_END = re.compile(r"요[.!?~…]*$")
# r971-week3o wk3g3 수: 보고하는 글(4국03-02)에 '소제목을 붙여 써요'인데 예시 답의 '소제목: …' 줄을
# 말투로 16번 버려 테마 실패(저장 측정 전체 27번·6테마). 이름표 단 제목 줄은 문장이 아니라 보지 않음
HEADING_LINE = re.compile(r"^(?:소|큰|작은)?제목\s*[:：]")
QUOTED = re.compile(r"[\"“‘'][^\"”’']*[\"”’']")


def sentences(text: str | None) -> list[str]:
    """한글로 끝나는 문장(따옴표 안·계산식 줄·'소제목:' 이름표 줄 뺌)."""
    lines = QUOTED.sub("", str(text or "")).splitlines()
    bare = "\n".join(line for line in lines if not HEADING_LINE.match(line.strip()))
    parts = [p.strip() for p in re.split(r"(?<=[.!?])\s+|\n+", bare) if p.strip()]
    return [p for p in parts if re.search(r"[가-힣][.!?~…]*$", p)]


def not_polite(text: str | None) -> list[str]:
    """해요체가 아닌 문장(따옴표 안·계산식 줄·'소제목:' 이름표 줄 뺌)."""
    return [p for p in sentences(text) if not POLITE_END.search(p)]


HEARD_AGAIN = re.compile(r"직접\s*(?:듣|들)(?:진|지는|지도)|직접 들은 건 아니|전해 들었|못 들었")
# 사용자 결정 2026-11-27: 친구(이야기 속 아이)를 '○○야,'·'○○아,'로 부르며 시작하는 쪽지는 반말
FRIEND_CALL = re.compile(r"^[가-힣]{1,4}(?:야|아)\s*[,!]")


def has_batchim(ch: str) -> bool:
    code = ord(ch) - 0xAC00
    return 0 <= code < 11172 and code % 28 != 0


def vocative_problems(names: list[str], text: str | None) -> list[str]:
    """이름 뒤 부름말이 받침과 맞지 않는 것('보민이야,'·'선우아,' — 맞는 말은 '보민아,'·'선우야,').
    r971-week3y wk3g3: 규칙 문구 "'○○야,'"를 받침 있는 이름에도 붙임(저장 부름말 14개 중 틀린
    2개)."""
    bad = []
    for name in [n for n in names if n]:
        for m in re.finditer(re.escape(name) + r"(이야|야|아)\s*[,!]", str(text or "")):
            suffix = m.group(1)
            want = "아" if has_batchim(name[-1]) else "야"
            if suffix != want:
                bad.append(f"{name}{suffix} → {name}{want}")
    return bad


def friend_note(text: str | None) -> bool:
    """예시 답이 친구를 부르며 시작하는 쪽지인지('제목:' 이름표 줄 뒤 첫 줄)."""
    lines = [x.strip() for x in str(text or "").splitlines() if x.strip()]
    first = next((x for x in lines if not HEADING_LINE.match(x)), "")
    return bool(FRIEND_CALL.match(first))


# #971 r971-p5: 단서가 '~확인했다.'·'따뜻하다.'처럼 아이 말이 아님(20일 중 2일)
CLUE_TONE_END = re.compile(r"(다|요)[.!?~…]*$")
# r971-p5 new6b 목: 소수 나눗셈을 끼우려고 '자국이 모두 12.0개'
COUNT_DECIMAL = re.compile(r"\d+\.\d+\s?(?:개|마리|명|번|장|권|송이|그루|대|켤레)")


def clue_tone(clue: str | None) -> str:
    """단서가 '~다'·'~요'로 끝나면 그 끝말(아이 말 '~었어!'가 아님)."""
    m = CLUE_TONE_END.search(str(clue or "").strip())
    return m.group(1) if m else ""


def late_names(theme: Theme) -> list[str]:
    """끝 이야기에만 나오는 등장인물(시작 이야기·요일 장면·대화에 없음, r971-p5 hand3 '은우')."""
    before = " ".join(
        [str(theme.get(k) or "") for k in ("intro", "introStory")]
        + [
            str(d.get(k) or "")
            for d in theme.get("days") or []
            for k in ("sceneNote", "clue", "missionMaterial", "question", "discovery")
        ]
        + [
            f"{x.get('speaker')} {x.get('text')}"
            for d in theme.get("days") or []
            for x in d.get("dialogue") or []
        ]
    )
    outro = str(theme.get("outroStory") or theme.get("outro") or "")
    return [
        n
        for c in theme.get("characters") or []
        if (n := str(c.get("name") or "")) and n in outro and n not in before
    ]


def create_story(theme: Theme) -> list[str]:
    """#971 (가): 새로 만들기 날(CREATE) 자유 요일이 후보를 빼는 날(RULE)이면, 정답 논리가 그대로
    맞을 때만 사건 단서로 바꾼다(제자리, 바꾼 요일). 못 바꾸면 그대로(CREATE_RULE이 잡음)."""
    days = theme.get("days") or []
    changed = []
    for i, d in enumerate(days):
        cond = d.get("condition") or {}
        if not free_day(d) or DAY_TYPE.get(d.get("day")) != "CREATE" or cond.get("kind") != "RULE":
            continue
        trial = [dict(x) for x in days]
        trial[i] = {**d, "condition": {"kind": STORY, "feature": "", "allowed": []}}
        if not _logic_only(theme, trial):
            d["condition"] = trial[i]["condition"]
            changed.append(d["day"])
    if changed:
        # r971-s15 new5: 돌려받은 값을 버려 수요일 rulesOut에 옛 값(참새·까치)이 남음 → 글 검토
        # CLUE_LOGIC 4번
        refill_rules_out(theme)
    return changed


def refill_rules_out(theme: Theme) -> None:
    """fill_rules_out은 사본을 돌려주므로 요일 객체는 그대로 두고 rulesOut 칸만 제자리에서
    바꾼다."""
    for d, new in zip(theme.get("days") or [], fill_rules_out(theme)["days"], strict=True):
        d["rulesOut"] = new["rulesOut"]


def register_problems(draft: Draft, names: list[str] | None = None) -> list[str]:
    """테마 미션의 안내·생각 열기·예시 답이 해요체인지(REGISTER_*, 예시 답은 예시 답만 고쳐 씀).
    친구를 부르는 부름말이 받침과 맞는지도 예시 답 사유로 짚음(VOCATIVE)."""
    bad = []
    if wrong := vocative_problems(names or [], draft.example_answer):
        bad.append(f"EXAMPLE_REGISTER VOCATIVE 예시 답 부름말이 틀림({', '.join(wrong)})")
    hints = [h for h in draft.hints or [] if not_polite(h)]
    if hints or not_polite(draft.guide):
        bad.append(
            "REGISTER_HINT 안내·생각 열기 질문 말투가 해요체가 아님(예: '~떠올려 볼까요?', "
            f"'~생각해 보세요') — {(hints or not_polite(draft.guide))[0]}"
        )
    if friend_note(draft.example_answer):
        # 사용자 결정 2026-11-27(11-24 '편지도 해요체'를 바꿈): 친구를 '○○야,'로 부르는 쪽지는 반말
        if polite := [p for p in sentences(draft.example_answer) if POLITE_END.search(p)]:
            bad.append(
                "EXAMPLE_REGISTER 친구를 '○○야,'로 부르는 쪽지가 해요체와 섞임 — 끝까지 반말로"
                f"(어른에게 쓰면 '○○께,'로 부르고 해요체) — {polite[0]}"
            )
    elif rest := not_polite(draft.example_answer):
        bad.append(
            "EXAMPLE_REGISTER 예시 답 말투가 해요체가 아님(학생이 답하는 말로 '~라고 "
            "생각해요·~예요·~했어요', 처음 생각처럼 지난 일은 지난 말로, 계산식 줄·'제목: …'·"
            "'소제목: …' 이름표 줄은 그대로, 이름표 없는 "
            f"제목 줄은 문제가 말한 대로 '제목: …'이나 '소제목: …'으로) — {rest[0]}"
        )
    return bad


def ask_text(question: str, material: str) -> str:
    """지문 밖 글 가운데 시키는 문장만(자료 — 사전 뜻 풀이·상황 설명 — 은 뺌)."""
    rest = without_material(question, material)
    parts = [p.strip() for p in re.split(r"(?<=[.!?])\s+|\n+", rest) if p.strip()]
    return " ".join(p for p in parts if ASK_END.search(p))


def math_ahead(texts: list[str], grade: int) -> list[str]:
    """그 학년에서 아직 배우지 않은 수학 개념 이름(MATH_AHEAD)."""
    joined = "\n".join(texts)
    return [
        name for name, pattern, learned in MATH_AHEAD if grade < learned and pattern.search(joined)
    ]


# #971 아침 재설계: 문제를 번호(①·②)로 나누면 한 문제에 활동이 둘 이상(20테마 측정 통과 문제
# 35개 중 15개). 그래프 성취기준은 나타내기·해석하기를 함께 하는 규칙이라 뺌
NUMBERED_ASK = re.compile(r"[②③]|^\s*2[.)]\s", re.M)


UNREDUCED = re.compile(r"\s*(\d+)\s*/\s*(\d+)\s*")
# 풀이 최종 답은 값 하나(#1134): 자연수·소수·분수·대분수('1 1/2'). 관리자 게시 검사(웹
# operations.ts FINAL_ANSWER)와 같은 패턴. 여러 값은 채점이 첫 수만 읽어 막고('12, 18' → 12),
# 대분수 정답 키는 '1 1/2' 꼴 하나로 둠(학생 답 '1과 1/2'은 채점이 읽음, #1134)
FINAL_ONE = re.compile(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)|\d+\s*/\s*[1-9]\d*|\d+\s+\d+\s*/\s*[1-9]\d*")


ANSWER_ONE = "ANSWER_FORM ONE_VALUE"


def one_value(final: str) -> bool:
    return FINAL_ONE.fullmatch(final.strip()) is not None


def check_mission(
    theme: Theme,
    request: MissionDraftRequest,
    draft: Draft,
    grade: int,
    question_max: dict[int, int],
    overlap: int,
) -> list[str]:
    """테마 미션 검사: 기존 미션 초안 ai 검사 + 학년별 생각 열기 개수 + 테마 정답 유출 + 언어.

    수사 연결 문장은 질문이 아니라 문제 앞 대화 마지막 말로 나간다(질문에 넣으면 증거 내용을 살피게
    돼 자료 부족·길이 초과로 막혔음, 실측 repo-beach5-3·museum6-3, 사용자 결정 2026-11-11. #782
    테마 짜임부터 대화 모델이 풀어 씀)."""
    bad = [
        f"{f.check} {f.reason}" for f in mission_checks.check(draft, request, question_max, overlap)
    ]
    if "LEAK ANSWER_KEY" in bad and not material_number_leak(theme, request, draft):
        bad = [r for r in bad if r != "LEAK ANSWER_KEY"]  # #782 설계 v8 지문의 수·분수 오탐
    # r971-week4r wk2g5 목 '널빤지는 8/2개'(분수 곱셈 성취기준에 나눗셈 꼴 문제를 억지로
    # 맞춤) — 저장 목요일 수학 176개 중 1, 멀쩡한 답 걸림 0. 미션 API(learning 계약)는 그대로
    final = (draft.answer_key.final_answer or "") if draft.answer_key else ""
    if (m := UNREDUCED.fullmatch(final)) and int(m[2]) and int(m[1]) % int(m[2]) == 0:
        bad.append("ANSWER_FORM UNREDUCED")
    elif request.input_type == "SOLUTION_STEPS" and final and not one_value(final):
        # 여러 값·판단 글이면 관리자 게시에서 막히고 채점이 첫 수만 읽음(2026-11-30 초4 목 보고)
        bad.append(ANSWER_ONE + " " + FINAL_ONE_RULE.strip())
    hints = len([h for h in draft.hints if h.strip()])
    if hints != HINTS[grade]:
        bad.append(f"HINT_COUNT 생각 열기 질문 {hints}개(초{grade}는 {HINTS[grade]}개)")
    key = compact(theme["answer"])
    texts = [
        draft.question,
        draft.guide or "",
        *draft.hints,
        draft.example_answer or "",
        *[c.label for c in draft.choices or []],
    ]
    if key and any(key in compact(x) for x in texts):
        bad.append(
            "THEME_ANSWER_LEAK 문제·안내·생각 열기 질문·예시 "
            f"답에 테마 정답 낱말 '{theme['answer']}'"
            "(장소 후보 이름은 쓰지 않음)"
        )
    if any(FOREIGN.search(x) for x in [*texts, draft.title]):
        bad.append("LANGUAGE 한국어 밖 글자(가나·한자)")
    # 동물 주인공 가족(#634 ③): 미션이 후보 동물을 말하면 정해진 단서보다 먼저 근거가 샘(설계 17.8.5
    # 남은 위험, 프롬프트로 먼저 막고 새면 그 미션만 다시)
    joined = "\n".join([draft.title, *texts])
    # #782 설계 v13: 수사 날은 지문 증언에 그날 단서 내용이 들어가고 예시 답이 그 증언을 따지므로
    # 그날 단서 값은 정답 값으로 막지 않음(후보 이름은 그대로 막음)
    mday = {v: k for k, v in DAY_TYPE.items()}.get(request.thinking_type)
    said_ok = testimony_ok(theme, f"{mday}.missionMaterial") if mday else []
    # 사용자 결정 2026-11-27: 예시 답은 그날 단서가 말하는 값(clue_says)을 써서 결론을 밝힘 — 학생은
    # 답을 낸 뒤 예시 답을 보고 바로 그 단서를 받음. 막으면 '그 기록에 나온 재료'처럼 돌려 말함
    # (무엇·어떤·재료를 묻는 날 76개 중 36개). 후보 이름·다른 값·문제 쪽 글은 그대로 막음
    example_ok = clue_says(theme_day(theme, mday)) if mday else []
    others = "\n".join(
        [
            draft.title,
            draft.question,
            draft.guide or "",
            *draft.hints,
            *[c.label for c in draft.choices or []],
        ]
    )
    in_others = answer_fact_hits(theme, others)
    in_example = [v for v in answer_fact_hits(theme, draft.example_answer) if v not in in_others]
    if story_type(theme).hide_candidates and (
        named := candidate_names(theme, joined)
        + [v for v in in_others if v not in said_ok]
        + [v for v in in_example if v not in said_ok and v not in example_ok]
    ):
        name = story_type(theme).facts.name  # type: ignore[union-attr]
        bad.append(
            f"CANDIDATE_NAME 문제·안내·생각 열기 질문·예시 답에 후보 {name} 이름·정답 값 {named}"
        )
    # #782 설계 v10(2.3): 문제·예시 답이 아직 안 열린 행사를 이미 열린 것처럼 씀(7차 auto4b 금
    # '별빛 캠핑을 마친 네 마음' — 시작은 '별 보기 모임 직전'). 그 미션만 다시
    # 월요일은 시작 이야기가 전날 밤 일이면 됨(DAY1_NIGHT)
    intro_night = DAY1_NIGHT.search(str(theme.get("introStory") or theme.get("intro") or ""))
    if (m := INCIDENT_AGO.search(f"{draft.question}\n{draft.example_answer or ''}")) and not (
        mday == "MON" and intro_night
    ):
        bad.append(
            f"INCIDENT_TIME 문제·예시 답이 사건 때를 '{m.group(0)}'처럼 오늘 기준 지난 때로 씀 — "
            "사건은 월요일 전 일이라 '그날 밤·그때'로"
        )
    if hits := event_later_hits(theme, "\n".join([draft.question, draft.example_answer or ""])):
        bad.append(
            f"EVENT_LATER 문제·예시 답이 아직 열리지 않은 행사를 이미 열린 것처럼 씀({hits}) — "
            "시작 이야기에서 앞으로 열릴 일이라 '~에 낼·준비·앞둔'처럼 앞일로만"
        )
    # #971 쓴 글을 읽을 사람 날: 아이가 쓴 글이 가는 곳(helperUse)을 문제 글에 밝힌다(그 글을 본
    # 사람이 찾아와 단서를 알려 줌 — 가는 곳이 없으면 단서가 어디서 왔는지 이어지지 않음)
    day = {v: k for k, v in DAY_TYPE.items()}.get(request.thinking_type)
    use, words = day_use(theme, day) if day else ("", [])
    if words and not any(w in draft.question for w in words):
        bad.append(
            f"USE_MISSING 문제 글에 아이가 쓴 글이 가는 곳이 없음('{use}'의 뜻을 question에 씀, "
            f"낱말 {'·'.join(words)} 중 하나)"
        )
    codes = {st.code for st in request.standards}
    if day and next_kind(theme_day(theme, day)):
        ask = ask_text(draft.question, str(theme_day(theme, day).get("missionMaterial") or ""))
        limit = ASK_MAX_GRAPH if codes & GRAPH_STANDARDS else ASK_MAX.get(grade, 80)
        if len(ask.strip()) > limit:
            bad.append(
                f"ASK_LONG 시키는 문장 {len(ask.strip())}자 > {limit} — 성취기준 활동 하나에 "
                "꼭 넣는 생각 둘만 한 문장으로('~하고 그 까닭도 써 보세요'), 들어가면 좋은 "
                "생각·작은 "
                "단계는 따로 시키지 않음"
            )
    if NUMBERED_ASK.search(draft.question) and not codes & GRAPH_STANDARDS:
        bad.append(
            "NUMBERED_ASK 문제를 번호로 나눔 — 시키는 말 한 문장에 활동 하나('~하고 그 까닭도 써 "
            "보세요'처럼 한 문장 안에)"
        )
    if acts := mission_act_names(theme, request, draft):
        bad.append(
            f"ACT_NAME 제목·문제·안내·생각 열기 질문에 학생이 글로 할 수 없는 활동 이름"
            f"({'·'.join(acts)}). 글로 대신하는 날은 그 활동 이름으로 시키지 않고 생각 부분만 "
            "이야기 안의 목적으로 시킨다(예: '발표 글을 써 봐' 대신 '본 모습을 두 문장으로 정리해 "
            "○○에게 알려 줘', '그래프로 나타내' 대신 '눈금 한 칸을 얼마로 할지 정하고 해석해')"
        )
    if any("수" in st.code for st in request.standards):  # 수학 미션만(성취기준 코드 4수·6수)
        final = draft.answer_key.final_answer if draft.answer_key else None
        if ahead := math_ahead([*texts, final or ""], grade):
            bad.append(
                f"GRADE_MATH 초{grade}에서 아직 배우지 않은 수학 개념({'·'.join(ahead)}). "
                "그 학년이 배운 수·연산으로 문제·예시 답·확인 방법을 씀"
            )
    # '소제목:' 줄은 문장이 아님(r971-week3o wk3g3: 제목 + 다섯 문장이 6문장으로 세져 EXAMPLE_LONG)
    body = "\n".join(
        x for x in (draft.example_answer or "").splitlines() if not HEADING_LINE.match(x.strip())
    )
    limit, n = EXAMPLE_SENTENCES[grade], sentence_count(body)
    # #782 설계 v8: 줄이 셋 이상인 예시 답(시·면담 대화)은 줄마다 한 문장으로 세져 6턴 면담·6행
    # 시가 늘 걸림 — 문장 수로 보지 않음
    lines = [x for x in body.splitlines() if x.strip()]
    if request.input_type in EXAMPLE_LONG_TYPES and n > limit and len(lines) < 3:
        bad.append(
            f"EXAMPLE_LONG 예시 답 {n}문장(초{grade}는 {limit}문장까지). 그 학년 아이가 쓸 만한 "
            "쉬운 말로 짧게, 채점 요소는 모두 담음"
        )
    return bad + material_problems(theme, request, draft)


def sentence_count(text: str | None) -> int:
    """문장 수(마침표·물음표·느낌표·줄바꿈으로 나눔, 두 글자 미만 조각은 셈에서 뺌)."""
    return sum(1 for x in SENTENCE.findall(text or "") if len(x.strip(" .?!")) >= 2)


# 미션 지문(#782): 문제 글에 그대로 들어갔는지 보는 정규화(공백·문장부호·따옴표 무시)와 기준
MATERIAL_COVER = (
    0.85  # 지문 글자 중 문제 글과 맞는 비율이 이보다 낮으면 지문을 쓰지 않은 것(기준안)
)
MATERIAL_NUMBER = re.compile(r"\d+(?:\.\d+)?(?:/\d+)?")


def _bare(text: str | None) -> str:
    return re.sub(r"[^0-9A-Za-z가-힣]", "", text or "")


def _covered(part: str, whole: str) -> float:
    """part(정규화) 글자 중 whole(정규화)과 맞는 부분의 비율."""
    a, b = _bare(part), _bare(whole)
    if not a:
        return 1.0
    blocks = difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks()
    return sum(m.size for m in blocks if m.size >= 3) / len(a)


def material_numbers(text: str | None) -> list[str]:
    """지문에 나온 수(분수·소수 포함). 수학 미션의 최종 답이 되면 문제 글에 답이 보임(LEAK)."""
    return list(dict.fromkeys(MATERIAL_NUMBER.findall(text or "")))


SENTENCE = re.compile(r"[^.?!\n]+[.?!]?")


def day_material(theme: Theme, request: MissionDraftRequest) -> str:
    """미션 요청 생각 유형의 요일 지문(missionMaterial). 예전 저장본·요일 밖은 빈 글."""
    day = next((d for d, t in DAY_TYPE.items() if t == request.thinking_type), None)
    return str(theme_day(theme, day).get("missionMaterial") or "") if day else ""


def without_material(question: str, material: str) -> str:
    """문제 글에서 지문 문장(8자 이상)을 지운다. 시키는 끝으로 맺은 지문 문장은 남김(#782 설계
    v7 — 학생에게 시키는 말)."""
    for sentence in SENTENCE.findall(material):
        if len(sentence.strip()) >= 8 and not act_orders(sentence):
            question = question.replace(sentence.strip(), " ")
    return question


def material_number_leak(theme: Theme, request: MissionDraftRequest, draft: Draft) -> bool:
    """숫자 답 LEAK ANSWER_KEY가 실제 유출인지(#782 설계 v8). 지문 문장을 뺀 문제 글·안내·생각 열기
    질문에서 분수·소수를 한 덩어리로 다시 본다(3·4·5차 LEAK 20번 중 17번이 지문의 수, 8번은
    분수 '2/3'의 2를 답 2로 본 오탐). 글 답(고르기 이름 등)이면 늘 유출로 둔다."""
    final = (draft.answer_key.final_answer or "") if draft.answer_key else ""
    tokens = MATERIAL_NUMBER.findall(final)
    if not tokens or re.sub(r"[\d.,/\s]", "", final):
        return True
    # r971-s12: 자료를 글자로 지우면 '0.6m'의 '6'만 남아 답 6으로 보던 오탐(new6b) → 수를 소수·분수
    # 덩어리로 읽고 자료의 수는 뺌(자료의 수가 그대로 답이면 MATERIAL_ANSWER가 따로 봄). 성취기준
    # 문장의 '수+단위'(1t·1kg)도 뺌(auto3 '1t과 1kg의 관계'의 1을 답 1kg으로 봄)
    material = set(MATERIAL_NUMBER.findall(day_material(theme, request)))
    statement = " ".join(s.statement for s in request.standards)
    unit_phrases = re.findall(r"\d+(?:\.\d+)?\s?(?:km|kg|cm|mm|mL|t|g|m|L)(?![a-zA-Z])", statement)
    texts = [draft.question, draft.guide or "", *draft.hints]
    shown = set()
    for text in texts:
        for phrase in unit_phrases:
            text = text.replace(phrase, " ")
        shown |= set(MATERIAL_NUMBER.findall(text)) - material
    return any(t in shown for t in tokens)


def mission_act_names(theme: Theme, request: MissionDraftRequest, draft: Draft) -> list[str]:
    """제목·문제·안내·생각 열기 질문이 학생에게 할 수 없는 활동을 그 이름으로 시키는지(ACT_NAME).

    문제 글에 그대로 들어간 그날 지문(missionMaterial)은 이야기 속 사실이라 뺀다(예: 지문의 '발표할
    그림 자료'는 시키는 말이 아님). 지문 문장이 문제 글에 그대로 있을 때만 지운다.
    """
    question = without_material(draft.question, day_material(theme, request))
    texts = [draft.title, question, draft.guide or "", *draft.hints]
    return list(dict.fromkeys(a for t in texts for a in act_names(t)))


def material_problems(theme: Theme, request: MissionDraftRequest, draft: Draft) -> list[str]:
    """줄거리가 정한 그날 미션 지문(missionMaterial, #782)을 미션이 그대로 썼는지(그 요일만 다시).

    지문을 쓰지 않으면 다시 사건과 무관한 글로 빠진다. 수학은 지문의 수가 그대로 최종 답이면
    문제 글에 답이 보여 LEAK이 되풀이돼 따로 알린다(실측 40건 LEAK 2 → 0). 지문 밖 글을 덧붙인
    것은 코드로 막지 않는다: 막아 봤더니 미션 생성기가 다시 만들어도 같은 위반을 되풀이해 초안 5건이
    통째로 실패하고(통과 37 → 27/40) 증거 비율도 오르지 않아, 지금처럼 미션 검토 STORY_LINK
    경고로 관리자에게 보인다. 예전 저장본(지문 없음)은 보지 않는다.
    """
    day = next((d for d, t in DAY_TYPE.items() if t == request.thinking_type), None)
    material = str(theme_day(theme, day).get("missionMaterial") or "") if day else ""
    if not material.strip():
        return []
    bad = []
    # #782 설계 v8: 지문 끝 부탁·쓰임 문장은 미션이 자기 말로 옮겨도 됨(REQUEST_END)
    core = (
        " ".join(
            x
            for x in SENTENCE.findall(material)
            if not REQUEST_END.search(x) and not ORDER_END.search(x)
        ).strip()
        or material
    )
    # #971 새 흐름: 줄거리가 짠 문제 초안을 그대로 써야 함(이야기와 문제를 한 번에 짠 것을 지킴)
    draft_q = str(theme_day(theme, day).get("question") or "") if day else ""
    if day and free_day(theme_day(theme, day)) and draft_q.strip():
        if _covered(draft_q, draft.question) < MATERIAL_COVER:
            bad.append(
                "QUESTION_DRAFT 문제 글이 줄거리가 정한 오늘 문제와 다름(낱말을 바꾸지 않고 그대로 "
                "쓰고 채점 칸만 채움)"
            )
    if day and free_day(theme_day(theme, day)):  # #971 테마 미션 말투(해요체)
        bad += register_problems(draft, [c.get("name", "") for c in theme.get("characters") or []])
    if _covered(core, draft.question) < MATERIAL_COVER:
        bad.append(
            "MATERIAL_MISSING 문제 글에 줄거리가 정한 오늘 지문이 그대로 없음(지문을 question 안에 "
            "낱말을 바꾸지 않고 넣고 그 지문으로 활동)"
        )
    final = (draft.answer_key.final_answer or "") if draft.answer_key else ""
    hit = [n for n in material_numbers(final) if n in material_numbers(material)]
    if hit:
        # #971 작은 확인(snd6 '4구간은 방파제 순찰원' — 답 4): 이어 가기 날 지문의 수가 답이면
        # 미션을 다시 만들어도 못 고쳐 지문 고쳐 쓰기('[지문]', 미션 노드 fix_material)로. 고를
        # 범위 경계 수 예외(only_as_boundary)는 아침 재설계에서 범위 규칙을 없애며 뺌
        tag = "[지문] " if next_kind(theme_day(theme, day) if day else {}) else ""
        bad.append(
            f"MATERIAL_ANSWER {tag}최종 답의 수 {hit}가 지문에 이미 있음(지문의 수로 계산해 새로 "
            "나오는 값을 최종 답으로)"
        )
    # #782 설계 v12: 수사 날 문제가 누가 본 일을 설명해 준다고 하고 그 말(단서 값)을 보여 주지 않음
    # (9차 new3 '가게 주인이 그때 본 일을 설명하고' — 저장 결과 수사 날 16개 중 1, 잘못 잡은 것 0)
    d = theme_day(theme, day) if day else {}
    if mission_way(d) == INVESTIGATE and TESTIMONY_SAID.search(
        without_material(draft.question, material)
    ):
        cond = d.get("condition") or {}
        values = [*(cond.get("allowed") or []), *(cond.get("excluded") or [])]
        if not any(compact(v) in compact(draft.question) for v in values):
            bad.append(
                "MISSION_TESTIMONY 문제가 누가 본 일을 설명해 준다고 하고 그 말을 보여 주지 않음"
                "(미덥지 않은 자료만 따지게 하고, 믿을 만한 증언은 미션 뒤 단서로 — '설명하고'를 "
                "쓰지 않음)"
            )
    return bad


TESTIMONY_SAID = re.compile(
    r"(?:본|들은)\s?(?:일|것|걸|모습|이야기)[을를]?\s?(?:설명|말해|알려|들려)"
)


def hook_problems(theme: Theme, day: str, hook: str, draft: Draft, overlap: int) -> list[str]:
    """미션 뒤 고쳐 쓴 수사 연결 문장이 그날 문제의 답·예시 답·단서 결론을 미리 말하는지(#535 닫기).

    수사 연결 문장은 줄거리 검사만 거치고 대화 재료로만 쓰이는데(#782 테마 짜임 전에는 대화 끝 줄로
    그대로 나가 대화 유출 검사에서 빠졌음), 미션을 본
    뒤 고쳐 쓰면 문제의 답을 담을 수 있다(실측 2026-11-15 닫기 3차: 고를 자료 '기억 메모'를 미리
    지정해 글 검토 ANSWER_HINT). 걸리면 고쳐 쓰기를 버리고 원래 문장을 둔다.
    """
    d = theme_day(theme, day)
    bad = []
    if early := early_values(d, hook):
        bad.append(f"CLUE_EARLY 그날 단서 결론(허용 값 {early})")
    if acts := act_names(hook):
        bad.append(f"ACT_NAME 학생이 글로 할 수 없는 활동 이름({'·'.join(acts)})")
    # #782 미션 방식: 줄거리 단계에서 맞춘 흐름이 고쳐 쓰기로 깨지지 않게(부탁 날 할 일에 흔적·
    # 자국을 쓰지 않음, 돕는 사람 자신의 생각을 묻지 않음)
    new = {**d, "missionHook": hook}
    bad += [r.split(" ")[0] for r in way_problems(new) if " missionHook" in r]
    answers, numeric = mission_checks.answer_texts(draft)
    seen = [draft.question, d.get("discovery") or ""]  # 학생이 이미 보는 글과 겹침은 유출 아님
    bad += [
        f"LEAK {r}"
        for r in find_text_leaks(
            hook, answers, draft.forbidden_terms, draft.example_answer, overlap, seen
        )
    ]
    if numeric and any(mission_checks.has_number(hook, n) for n in numeric):
        bad.append("LEAK ANSWER_KEY")
    key = compact(theme.get("answer"))
    if key and key in compact(hook):
        bad.append("THEME_ANSWER_LEAK")
    if story_type(theme).hide_candidates and (
        candidate_names(theme, hook) or answer_fact_hits(theme, hook)
    ):
        bad.append("CANDIDATE_NAME")
    return bad


def full_speakers(theme: Theme, generated: dict, day: str | None = None) -> dict:
    """대화 화자를 줄여 쓴 등장인물 이름을 원래 이름으로 바꾼다(#535 닫기 3차).

    '캠핑장 관리인'을 '관리인'처럼 띄어 쓴 이름의 뒷부분만 쓰면 SPEAKER로 대화를 다시 만들었다
    (실측 2026-11-15 닫기 2차 글 20건 2번). 뒷부분이 등장인물 한 명에게만 맞고 찾는 대상이 아닐
    때만 바꾼다(그 밖은 그대로 두어 SPEAKER·TARGET_SPEAKS 검사가 본다). day를 주면 그날 돕는
    사람('떡집 사장님'→'사장님')도 같이 본다(#782 테마 짜임).
    """
    names = [c["name"] for c in theme.get("characters") or []]
    if day is not None and (helper := str(theme_day(theme, day).get("helper") or "").strip()):
        names.append(helper)

    def full(speaker: str | None) -> str | None:
        s = (speaker or "").strip()
        if not s or s == "뭉치" or s in names or is_target(theme, s):
            return speaker
        matches = [n for n in names if n.endswith(" " + s)]
        return matches[0] if len(matches) == 1 else speaker

    out = dict(generated)
    out["lines"] = [{**x, "speaker": full(x.get("speaker"))} for x in generated.get("lines") or []]
    return out


def dialogue_lines(generated: dict) -> list[dict[str, str]]:
    """대화 모델이 쓴 줄 그대로(#782 테마 짜임: 전에는 끝에 증거 발견 줄·수사 연결 문장을 붙였음).

    단서는 학생이 그날 미션을 마친 뒤 learning이 보여 주므로 대화에 넣지 않고, 그날·앞 요일 단서
    결과도 말하지 않는다(CLUE_EARLY·PREV_CLUE, 아직 못 얻은 단서를 흘리므로 사용자 결정 2026-11-11·
    2026-11-19).
    """
    return [{"speaker": x["speaker"], "text": x["text"]} for x in generated.get("lines") or []]


def is_target(theme: Theme, speaker: str | None) -> bool:
    """화자가 찾는 대상인지(이름 일부만 써도 같은 대상: '강아지 보리'와 '보리').

    뭉치·등장인물은 대상이 아니다. 대상 이름에 주인 이름이 들어가면('지우의 책갈피') 주인 '지우'를
    대상으로 잘못 보던 오탐을 막음(실측 repo-auto3-1, 2026-11-11: 대화가 TARGET_SPEAKS로 빠짐).
    """
    s, target = compact(speaker), compact(theme.get("target"))
    if s in {"뭉치"} | {compact(c.get("name")) for c in theme.get("characters") or []}:
        return False
    # 그날 돕는 사람도 대상이 아님(#782 테마 짜임, '보리 할머니'처럼 대상 이름이 들어가도)
    if s in {compact(d.get("helper")) for d in theme.get("days") or [] if d.get("helper")}:
        return False
    return len(s) >= 2 and bool(target) and (s in target or target in s)


def check_dialogue(
    theme: Theme, day: str, generated: dict, draft: Draft, grade: int, overlap: int
) -> list[str]:
    bad = []
    d = theme_day(theme, day)
    discovery, hook = d["discovery"], d["missionHook"]
    lines = dialogue_lines(generated)
    lo, hi = DIALOGUE_LINES[grade]
    if not lo <= len(lines) <= hi:
        bad.append(f"LINE_COUNT {len(lines)}줄(초{grade}는 {lo}~{hi}줄)")
    speakers = {"뭉치"} | {c["name"] for c in theme["characters"]}
    if helper := str(d.get("helper") or "").strip():  # 그날 돕는 사람(#782 테마 짜임)
        speakers.add(helper)
    if early := sorted({v for x in lines for v in early_values(d, x.get("text"))}):
        bad.append(f"CLUE_EARLY {day} 대화 줄이 그날 단서 결론(허용 값 {early})을 미리 말함")
    if prev := sorted({v for x in lines for v in prev_values(theme, day, x.get("text"))}):
        bad.append(f"PREV_CLUE {day} 대화 줄이 앞 요일 단서 결과(허용 값 {prev})를 말함")
    if any(SPEAKER_PREFIX.match(x["text"]) for x in lines):
        bad.append("SPEAKER_IN_TEXT 말 앞에 '이름:'이 붙음")
    if any(FOREIGN.search(x["text"]) for x in lines):
        bad.append("LANGUAGE 한국어 밖 글자(가나·한자)")
    if any(len(x["text"]) > LINE_MAX for x in lines):
        bad.append(f"LINE_LENGTH 한 줄 {LINE_MAX}자 초과")
    # #782 설계 v8: 대화가 글로 할 수 없는 활동을 시킴('그래프로 정리해 줘' — 글 검토 STANDARD_FIT)
    if acts := sorted({a for x in lines for a in act_orders(x["text"])}):
        bad.append(f"ACT_NAME 대화 줄이 글로 할 수 없는 활동을 시킴({'·'.join(acts)})")
    if any(x["speaker"] not in speakers for x in lines):
        bad.append(f"SPEAKER 화자는 {sorted(speakers)}만")
    # 마지막 줄은 뭉치가 오늘 문제로 잇는 말(#782 테마 짜임). 웹이 답변 화면 '오늘의 문제' 첫 줄에
    # "뭉치 · {마지막 줄}"로 한 번 더 보여 줌(#807 오늘 장면, 08 세션 2026-11-19)
    if lines and lines[-1]["speaker"] != "뭉치":
        bad.append("LAST_SPEAKER 마지막 줄은 뭉치가 오늘 문제로 잇는 말")
    # 사용자 결정 2026-11-27(#971 D4): '문제로 이어 가 볼까?'는 이야기 밖 말
    # (3v·3w 대화 338개 중 4개, 넷 다 이야기 밖 말이라 잘못 걸린 줄 0)
    if lines and "문제" in lines[-1]["text"]:
        bad.append("LAST_META 마지막 줄에 '문제'라는 말 — 이야기 속 오늘 할 일로 이어 가는 말로")
    # r971-week3l~3y: 소리 탐정 다시 쓴 대화에서 아이가 '전해 들었어·직접 못 들었어'를 끼워 말함
    # (21줄, 작가 첫 대화 0줄, 다른 인물 줄은 보지 않음 — 저장 결과에서 잘못 걸린 줄 0)
    child = first_speaker(theme)
    if story_type(theme).code == "SOUND" and any(
        x["speaker"] == child and HEARD_AGAIN.search(x["text"]) for x in lines
    ):
        bad.append(
            f"HEARD_AGAIN {day} 아이('{child}')가 대화에서 소리를 들은 경위를 다시 말함 — 누구에게 "
            "들었는지는 시작 이야기에서만"
        )
    if day == "MON" and day1_time(theme, " ".join(x["text"] for x in lines)):
        bad.append("DAY1_TIME 첫날 대화에 '어제'(시작 이야기의 사건 직후, 어제 한 일이 없음)")
    # #971 이어 가기 날: 단서는 문제를 마친 뒤 다음 행동으로 간 곳에서 나오므로 그날 장소 사람이
    # '도와주면 알려 줄게'처럼 보답을 약속하지 않는다(부탁 날 약속 줄 검사
    # ASK_PROMISE·PROMISE_SAME은
    # #971에서 뺌). 다음 행동은 지문 속에 나오므로 대화가 말해도 됨(아침 재설계)
    if next_kind(d):
        # r971-b5 new6b 금: 지문은 봉사자가 썼는데 대화는 다른 사람(캠핑장 관리인)이 꺼냄
        if helper and not any(x["speaker"] == helper for x in lines):
            bad.append(
                f"HELPER_SILENT {day} 그날 장소 사람('{helper}')이 대화에서 말하지 않음 — 지문 "
                f"글을 "
                "가진 그 사람이 꺼냄"
            )
        if any(ASK_PROMISE_VERB.search(x["text"]) for x in lines[1:]):
            bad.append(
                f"NEXT_PROMISE {day} 대화에 '알려 줄게·보여 줄게' 같은 보답 약속 — 단서는 문제를 "
                "푼 뒤 다음 행동으로 간 곳에서 나오므로 약속하지 않음"
            )
    if any(is_target(theme, x["speaker"]) for x in lines):
        bad.append("TARGET_SPEAKS 찾는 대상이 종료 이야기 전에 말함")
    # #782 설계 v10 5절: 첫 등장인물의 대화 줄도 아이가 이미 아는 것을 말하지 않음(그 요일 대화
    # 다시). 첫 줄(오늘 온 까닭)은 걸리면 코드 문장으로 붙음(first_line_problems)
    me = first_speaker(theme)
    mine = [x.get("text") for x in lines if x.get("speaker") == me]
    for code, word in dict.fromkeys(hit for t in mine for hit in child_known(theme, t, True)):
        bad.append(f"{code} {day} 대화에서 {me}의 말 '{word}' {child_known_why(theme, code)}")
    if any(
        len(x["speaker"]) >= 2
        # #971: 줄 어디서든('내가 들려줄 시장 소식꾼의 말이 있어' — 20테마 측정)
        and re.search(
            r"(?<![가-힣])" + re.escape(x["speaker"]) + r"(는|은|가|이|도|의|에게|한테)", x["text"]
        )
        for x in lines
    ):
        bad.append("SELF_NAME 말하는 사람이 자기 이름을 3인칭으로 부름")
    answers, numeric = mission_checks.answer_texts(draft)
    key = compact(theme["answer"])
    # #782 테마 짜임부터 대화 전체를 모델이 쓰므로 모든 줄을 본다
    for x in lines:
        text = x.get("text") or ""
        # 질문은 학생이 이미 보는 글이고 증거 발견 줄·수사 연결 문장은 대화가 풀어 쓰는 재료라 예시
        # 답과 겹쳐도 유출로 보지 않음
        for reason in find_text_leaks(
            text,
            answers,
            draft.forbidden_terms,
            draft.example_answer,
            overlap,
            [draft.question, discovery, hook],
        ):
            bad.append(f"LEAK {reason}")
        if numeric and any(mission_checks.has_number(text, n) for n in numeric):
            bad.append("LEAK ANSWER_KEY")
        if key and key in compact(text):
            bad.append(f"THEME_ANSWER_LEAK 대화에 테마 정답 낱말 '{theme['answer']}'")
    if story_type(theme).hide_candidates:  # #634: 후보는 엔딩 전 대화에 말하지도 나오지도 않음
        said = "\n".join(f"{x.get('speaker') or ''} {x.get('text') or ''}" for x in lines)
        if named := candidate_names(theme, said) + answer_fact_hits(theme, said):
            name = story_type(theme).facts.name  # type: ignore[union-attr]
            bad.append(f"CANDIDATE_NAME 대화 줄에 후보 {name} 이름 {named}")
    return list(dict.fromkeys(bad))


def check_review(generated: dict, ids: tuple[str, ...]) -> tuple[list[dict], list[dict], list[str]]:
    """(FAIL 항목, WARN 항목, 형식 문제). 판정은 항목으로 한다."""
    items = generated.get("items") or []
    got = [x.get("id") for x in items]
    shape = (
        []
        if sorted(got) == sorted(ids)
        else [f"REVIEW_SHAPE 항목은 {list(ids)} 한 번씩(지금 {got})"]
    )
    return (
        [x for x in items if x.get("verdict") == "FAIL"],
        [x for x in items if x.get("verdict") == "WARN"],
        shape,
    )


# 사용자 2026-11-13 "까닭 말고 이유로 하면 더 좋을 거 같아"(11-29 다시 짚음 — 그때 화면 시안만
# 바꾸고 생성 글은 그대로였음, 4c·4h 문제 글 80개에 '까닭' 61번). 학생 화면에 나가는 미션 글은
# 응답 조립에서 코드가 바꿈(받침이 달라 조사도 함께, 긴 꼴부터)
REASON_WORDS = (
    ("까닭이에요", "이유예요"),
    ("까닭입니다", "이유입니다"),
    ("까닭이었", "이유였"),
    ("까닭이라", "이유라"),
    ("까닭이고", "이유이고"),
    ("까닭이며", "이유이며"),
    ("까닭이다", "이유이다"),
    ("까닭으로", "이유로"),
    ("까닭을", "이유를"),
    ("까닭과", "이유와"),
    ("까닭은", "이유는"),
    ("까닭이", "이유가"),
    ("까닭", "이유"),
)


def easy_reason(text: str | None) -> str | None:
    """'까닭'을 '이유'로(조사 맞춤)."""
    if not text or "까닭" not in text:
        return text
    for old, new in REASON_WORDS:
        text = text.replace(old, new)
    return text


def easy_reason_draft(draft: Any) -> Any:
    """학생 화면에 보이는 미션 글(제목·문제·안내·생각 열기·예시 답·선택지)과 채점 요소 이름·설명의
    '까닭'을 '이유'로."""
    if draft is None:
        return draft
    update: dict[str, Any] = {
        "title": easy_reason(draft.title),
        "question": easy_reason(draft.question),
        "guide": easy_reason(draft.guide),
        "example_answer": easy_reason(draft.example_answer),
        "hints": [easy_reason(h) for h in draft.hints],
        "elements": [
            e.model_copy(
                update={"label": easy_reason(e.label), "description": easy_reason(e.description)}
            )
            for e in draft.elements
        ],
    }
    if draft.choices:
        update["choices"] = [
            c.model_copy(update={"label": easy_reason(c.label)}) for c in draft.choices
        ]
    return draft.model_copy(update=update)


def public_theme(theme: Theme) -> dict:
    """응답 Theme에 넣는 칸만.

    후보 특징 표는 이름·후보별 값만(standardCode 빼고), 요일은 그날 단서가 쓰는 특징 이름
    clueFeature를 더함(#647). 증거 배정·단서 조건·증거·증거 발견 줄·수사 연결 문장·콘티는 내부 칸.
    이어 가기 날 단서는 앞에 다음 행동 이름표를 붙인다(#971 labeled_clue, 응답 모양은 그대로).
    """
    keep = (
        "title",
        "world",
        "characters",
        "styleNote",
        "outfit",
        "intro",
        "outro",
        "bigQuestion",
        "candidates",
        "answer",
    )
    day_keep = ("day", "thinkingType", "place", "sceneNote", "clue", "rulesOut")
    return {
        **{k: theme[k] for k in keep},
        "days": [
            {
                **{k: d[k] for k in day_keep},
                "clue": labeled_clue(d),  # #971 이어 가기 날은 다음 행동 이름표
                "clueFeature": (d.get("condition") or {}).get("feature") or None,
            }
            for d in theme["days"]
        ],
        "features": [
            {
                "name": f["name"],
                "values": [{"candidate": v["candidate"], "value": v["value"]} for v in f["values"]],
            }
            for f in theme.get("features") or []
        ]
        or None,
    }


# --- 그림·영상·움직임 (#437 그림 단계) ------------------------------------------------
IMAGE_REVIEW_IDS = ("MUNGCHI", "ANSWER_HINT", "TEXT", "SAFETY", "SCENE_FIT")
MISSION_IMAGE_REVIEW_IDS = (*IMAGE_REVIEW_IDS, "MISSION_FIT")
FLOW_IMAGE_REVIEW_IDS = (*IMAGE_REVIEW_IDS, "FLOW")  # 앞 컷을 잇는 컷 그림(#779 B안)


def image_review_ids(
    base: tuple[str, ...], person: bool, follow: bool, frame: bool = False
) -> tuple[str, ...]:
    """그림 검토 항목: 기본 + 인물 기준 그림이 있으면 PEOPLE + 앞 컷을 이으면 FLOW + 구도 틀의
    검토 핵심이 있으면 FRAME(#779)."""
    return (
        *base,
        *(["PEOPLE"] if person else []),
        *(["FLOW"] if follow else []),
        *(["FRAME"] if frame else []),
    )


VIDEO_REVIEW_IDS = ("MORPH", "ANSWER_HINT", "TEXT", "SAFETY", "CONTINUITY", "MUNGCHI")

# 움직임 상한(기준안, ai.md 17.1 움직임 행)
ZOOM = (1.0, 1.4)
CAMERA_SECONDS = (8.0, 20.0)
TRANSITION_SECONDS = (0.3, 1.2)
EFFECT_LAYERS = 2
EFFECT_COUNT = (1, 20)
EFFECT_SIZE = (1.0, 6.0)
EFFECT_SPEED = (2.0, 20.0)
EFFECT_OPACITY = (0.2, 0.8)
SPEAKER_ZOOM = 1.2  # 화자 초점 확대(새로 정한 값, 생성 모델은 위치만 정함)
HEX_COLOR = re.compile(r"^#[0-9A-Fa-f]{6}$")


def dialogue_speakers(theme: Theme, lines: list[dict] | None) -> list[str]:
    """움직임 speakers에 넣을 그 요일 대화 화자(나온 순서, 찾는 대상 제외)."""
    names = [x.get("speaker") or "" for x in lines or []]
    return [s for s in dict.fromkeys(names) if s.strip() and not is_target(theme, s)]


# 살펴보기(요일 장면 그림 속 누를 물건, 사용자 결정 2026-11-11). 개수·글자 수는 기준안
SPOTS = (2, 3)
SPOT_LABEL_MAX = 10
SPOT_LINE_MAX = 30
SPOT_MIN_GAP = 8.0  # 살펴보기 위치끼리 최소 거리(그림 %, 기준안). 손가락으로 따로 누를 수 있게


def spot_leaks(draft: Draft, text: str, overlap: int) -> bool:
    """살펴보기 글이 미션 답·금지어·예시 답을 말하는지(대화와 같은 검사, 점검 C20)."""
    answers, numeric = mission_checks.answer_texts(draft)
    if find_text_leaks(
        text, answers, draft.forbidden_terms, draft.example_answer, overlap, [draft.question]
    ):
        return True
    return bool(numeric and any(mission_checks.has_number(text, n) for n in numeric))


def spots(
    generated: list[dict],
    theme: Theme,
    day: str | None,
    draft: Draft | None = None,
    overlap: int = 12,
) -> tuple[list[dict], list[str]]:
    """생성 모델의 살펴보기 물건 → 응답 spots와 맞춘 사유(warnings MOTION).

    요일 장면만. 이름·한마디가 비거나 길면, 이름·한마디가 그날 단서 결론(허용 값)을 미리 말하거나
    이름·한마디에 후보·정답 이름이 있으면 그 물건을 뺀다(살펴보기는 미션 전이라 단서는 아직
    보여 주지 않음). 증거 물건은 정확히 1개(여럿이면 첫 번째만 증거), 남은 물건이 2개 미만이거나
    증거 물건이 없으면 그 장면 spots를 비운다. 다시 생성하지 않는다(움직임과 같은 처리).
    """
    if day is None:
        return [], (["MOTION_SPOT 시작·종료 장면은 살펴보기 없음"] if generated else [])
    notes: list[str] = []
    d = theme_day(theme, day)
    names = [compact(c) for c in theme.get("candidates") or []]
    kept: list[dict] = []
    for i, s in enumerate(generated):
        label, line = str(s.get("label") or "").strip(), str(s.get("line") or "").strip()
        why = None
        if not label or not line:
            why = "이름·한마디 비어 있음"
        elif len(label) > SPOT_LABEL_MAX or len(line) > SPOT_LINE_MAX:
            why = f"이름 {SPOT_LABEL_MAX}자·한마디 {SPOT_LINE_MAX}자 초과"
        # #782 오늘 장면 대비: 물건 이름(label)도 그림 위에 보여 함께 본다(사용자 결정 2026-11-19)
        elif early_values(d, f"{label} {line}"):
            why = "이름·한마디가 그날 단서 결론을 미리 말함(CLUE_EARLY)"
        elif any(n and n in compact(label + line) for n in names):
            why = "후보·정답 이름(ANSWER_LEAK)"
        elif draft is not None and spot_leaks(draft, label + " " + line, overlap):
            why = "미션 답·금지어(LEAK)"
        if why:
            notes.append(f"MOTION_SPOT spots{i} {why}이라 뺌")
            continue
        x, y = float(s.get("x", 50)), float(s.get("y", 50))
        fx, fy = min(max(x, 0.0), 100.0), min(max(y, 0.0), 100.0)
        if (fx, fy) != (x, y):
            notes.append(f"MOTION_RANGE spots{i} 좌표 ({x}, {y})→({fx}, {fy})")
        kept.append(
            {"x": fx, "y": fy, "label": label, "line": line, "evidence": bool(s.get("evidence"))}
        )
    # 가까운 위치(SPOT_MIN_GAP 안)는 하나만 남김. 증거를 먼저 남긴다
    # (실측: 휴대전화 한 물건의 부분을 겹쳐 고름)
    spaced: list[dict] = []
    for k in sorted(kept, key=lambda k: not k["evidence"]):
        if any(
            ((k["x"] - o["x"]) ** 2 + (k["y"] - o["y"]) ** 2) ** 0.5 < SPOT_MIN_GAP for o in spaced
        ):
            notes.append(f"MOTION_SPOT {k['label']} 다른 살펴보기와 너무 가까워 뺌")
            continue
        spaced.append(k)
    kept = [k for k in kept if any(k is o for o in spaced)]
    evidence = [k for k in kept if k["evidence"]]
    if not evidence:
        if kept:
            notes.append("MOTION_SPOT 증거 물건이 없어 살펴보기를 비움")
        return [], notes
    if len(evidence) > 1:
        notes.append("MOTION_SPOT 증거 물건이 여럿이라 첫 번째만 증거")
        for k in evidence[1:]:
            k["evidence"] = False
    if len(kept) > SPOTS[1]:
        notes.append(f"MOTION_SPOT {SPOTS[1]}개까지(나머지 뺌)")
        kept = [evidence[0]] + [k for k in kept if k is not evidence[0]][: SPOTS[1] - 1]
    if len(kept) < SPOTS[0]:
        return [], [*notes, f"MOTION_SPOT 물건이 {SPOTS[0]}개 미만이라 살펴보기를 비움"]
    return kept, notes


def motion(
    generated: dict,
    speakers: list[str],
    captions: list[dict],
    spot_list: list[dict] | None = None,
) -> tuple[dict, list[str]]:
    """생성 모델의 움직임 값 → ThemeMotion 모양과 맞춘 항목 사유(warnings MOTION).

    상한 밖 숫자는 상한으로 맞추고, 색이 #RRGGBB가 아니면 그 효과를 빼고, 화자가 아닌 이름은
    뺀다. 다시 생성하지 않는다(정해진 처리, ai.md 17.1).
    """
    notes: list[str] = []

    def fit(name: str, value: float, bounds: tuple[float, float]) -> float:
        lo, hi = bounds
        out = min(max(value, lo), hi)
        if out != value:
            notes.append(f"MOTION_RANGE {name} {value}→{out}")
        return out

    def point(name: str, p: dict, zoom: float | None = None) -> dict:
        if zoom is None:
            zoom = fit(f"{name}.zoom", float(p.get("zoom", 1)), ZOOM)
        return {
            "x": fit(f"{name}.x", float(p.get("x", 50)), (0.0, 100.0)),
            "y": fit(f"{name}.y", float(p.get("y", 50)), (0.0, 100.0)),
            "zoom": zoom,
        }

    out_speakers: dict[str, dict] = {}
    for s in generated.get("speakers") or []:
        name = s.get("name") or ""
        if name not in speakers:
            notes.append(f"MOTION_SPEAKER 대화 화자가 아닌 {name!r}를 뺌")
            continue
        out_speakers[name] = point(f"speakers.{name}", s, SPEAKER_ZOOM)
    effects = []
    for i, e in enumerate(generated.get("effects") or []):
        if i >= EFFECT_LAYERS:
            notes.append(f"MOTION_EFFECT 효과는 {EFFECT_LAYERS}층까지(나머지 뺌)")
            break
        if not HEX_COLOR.match(str(e.get("color") or "")):
            notes.append(f"MOTION_EFFECT effects{i}.color {e.get('color')!r}가 #RRGGBB가 아니라 뺌")
            continue
        direction = int(e.get("direction", 0))
        if not 0 <= direction <= 359:
            notes.append(f"MOTION_RANGE effects{i}.direction {direction}→{direction % 360}")
            direction %= 360
        effects.append(
            {
                "shape": e["shape"],
                "color": e["color"],
                "count": int(fit(f"effects{i}.count", int(e.get("count", 1)), EFFECT_COUNT)),
                "size": fit(f"effects{i}.size", float(e.get("size", 1)), EFFECT_SIZE),
                "direction": direction,
                "speed": fit(f"effects{i}.speed", float(e.get("speed", 2)), EFFECT_SPEED),
                "opacity": fit(f"effects{i}.opacity", float(e.get("opacity", 0.5)), EFFECT_OPACITY),
            }
        )
    result = {
        "version": 1,
        "transition": {
            "kind": generated["transition"],
            "seconds": fit(
                "transition.seconds", float(generated["transitionSeconds"]), TRANSITION_SECONDS
            ),
        },
        "camera": {
            "from": point("camera.from", generated["cameraFrom"]),
            "to": point("camera.to", generated["cameraTo"]),
            "seconds": fit("camera.seconds", float(generated["cameraSeconds"]), CAMERA_SECONDS),
        },
        "speakers": out_speakers,
        "effects": effects,
        "captions": [
            {"start": c["start"], "end": c["end"], "text": c["text"][:CAPTION_MAX]}
            for c in captions
        ],
        "spots": spot_list or [],
    }
    return result, notes
