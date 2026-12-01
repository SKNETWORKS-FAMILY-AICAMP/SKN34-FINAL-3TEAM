"""#971 새 흐름(사용자 결정 2026-11-24 "뼈대는 코드가, 흐름은 모델이").

줄거리가 요일마다 장면·만나는 사람·증거 글·대화·문제 초안·단서를 한 번에 짠다. 미션 단계는 문제
초안을 그대로 쓰고 채점 칸만 채우며(QUESTION_DRAFT), 대화 단계는 줄거리가 짠 대화를 먼저 검사해
걸릴 때만 고쳐 쓴다. 코드는 뼈대(줄거리 종류·특징·정답 논리·단서 꼴·새는 말·학년 수학·길이·안전)만
지키고 흐름 칸(다음 행동·미션 방식 배정·증거 종류 배정)은 정하지 않는다.
"""

import copy
import json
from typing import Any

import pytest

from app.mission_draft.models import Draft, MissionDraftRequest
from app.theme_draft import checks, families, prompts
from app.theme_draft.models import ThemeDraftRequest
from tests.theme_draft.fixtures import (
    ANSWER,
    DAY_TYPES,
    MATERIAL,
    QUESTION,
    dialogue,
    generated_theme,
    mission_draft,
    valid_theme,
)
from tests.theme_draft.helpers import request_body
from tests.theme_draft.test_graph import FREE_FOUND, gen_llm, review_llm, run


def free_theme() -> dict[str, Any]:
    """기본 줄거리의 모든 요일을 새 흐름으로(줄거리 노드 plan_theme이 하는 표시와 같음)."""
    theme = valid_theme()
    for d in theme["days"]:
        d["missionWay"] = checks.FREE
    return checks.fill_rules_out(theme)


def free_day_of(theme: dict[str, Any], day: str) -> dict[str, Any]:
    return checks.theme_day(theme, day)


def codes(reasons: list[str]) -> list[str]:
    return [" ".join(r.split(" ")[:2]) for r in reasons]


# ---------------------------------------------------------------- 줄거리 검사
def test_free_day_needs_question_draft() -> None:
    theme = free_theme()
    free_day_of(theme, "MON")["question"] = ""
    assert "REQUIRED MON.question" in checks.check_theme(theme, 3)
    # 예전 저장본(미션 방식 칸 없음)은 문제 초안이 없어도 됨
    old = checks.fill_rules_out(valid_theme())
    checks.theme_day(old, "MON")["question"] = ""
    assert "REQUIRED MON.question" not in checks.check_theme(old, 3)


def test_question_must_carry_the_material_word_for_word() -> None:
    """문제 초안에 그날 증거 글이 그대로 있어야 함(QUESTION_MATERIAL) — 학생이 증거를 읽고 푼다."""
    theme = free_theme()
    free_day_of(theme, "MON")["question"] = "이 글을 읽고 까닭을 써 보자."
    assert "QUESTION_MATERIAL MON" in codes(checks.check_theme(theme, 3))
    assert "QUESTION_MATERIAL MON" not in codes(checks.check_theme(free_theme(), 3))


def test_question_must_not_copy_the_clue_or_numbered_asks() -> None:
    """#971 한 묶음: 단서 문장을 문제에 거의 그대로 옮기면 결론을 대 놓고 쓴 것(CLUE_COPY)."""
    theme = free_theme()
    tue = free_day_of(theme, "TUE")  # 수요일(새로 만들기)은 옮겨도 되는 날(#971 (가))
    tue["question"] = f"{tue['missionMaterial']} {tue['clue']} 까닭을 써 보세요."
    # 월요일 문제에 ①②로 여러 일을 시킴(그래프 성취기준 아님)
    mon = free_day_of(theme, "MON")
    mon["question"] = f"{mon['missionMaterial']} ① 보리가 간 곳을 쓰고 ② 까닭을 써 보자."
    got = codes(checks.check_theme(theme, 3))
    assert "CLUE_COPY TUE" in got and "NUMBERED_ASK MON" in got


def test_material_may_carry_the_clue_fact_the_student_works_out() -> None:
    """#971 한 묶음(사용자 결정 2026-11-24 "단서 미션 테마 이게 한묶음", 작은 확인 3차): 자유
    요일 자료에는 단서 재료(사실)가 들어가 학생이 풀어 알아냄 — 예전 날처럼 CLUE_EARLY로 막지 않음.
    대화·증거 발견 줄은 문제 전이라 그대로 막음."""
    theme = free_theme()
    wed = free_day_of(theme, "WED")
    fact = "보리가 지나간 곳은 지붕이 없는 길이었다고 적혀 있다."
    wed["missionMaterial"] = fact
    wed["question"] = f"{fact} 이 기록으로 보리가 간 곳의 모습을 까닭과 함께 써 보자."
    got = codes(checks.check_theme(theme, 3))
    assert not [c for c in got if c.startswith(("CLUE_EARLY WED", "CLUE_COPY WED"))]
    wed["discovery"] = "지붕 없음이라 적힌 기록"
    assert "CLUE_EARLY WED" in codes(checks.check_theme(theme, 3))


def test_free_day_needs_clue_link() -> None:
    """그날 문제의 답이 어떻게 단서가 되는지(clueLink)는 검토용 필수 칸, 고쳐 쓰기로 써 넣음."""
    theme = free_theme()
    free_day_of(theme, "MON")["clueLink"] = ""
    reasons = checks.check_theme(theme, 3)
    assert "REQUIRED MON.clueLink" in reasons
    assert checks.fix_targets(reasons)["MON.clueLink"] == ["REQUIRED MON.clueLink"]
    request = ThemeDraftRequest.model_validate(request_body())
    assert "clueLink" in prompts.PLAN_SYSTEM
    drafts = {
        d: Draft.model_validate(mission_draft(DAY_TYPES[d]).model_dump()) for d in checks.DAYS
    }
    assert '"clueLink"' in prompts.review_user(request, theme, drafts, {})


def test_question_length_follows_grade() -> None:
    theme = {**free_theme(), "grade": 3}
    mon = free_day_of(theme, "MON")
    assert checks.day_text_max(mon, "question", theme) == checks.QUESTION_MAX[3]
    mon["question"] = mon["missionMaterial"] + " 써 보자." + "가" * checks.QUESTION_MAX[3]
    assert "LENGTH MON.question" in codes(checks.check_theme(theme, 3))


# ---------------------------------------------------------------- 단서 출처(자유 요일)
def test_free_day_clue_is_a_fact_found_from_evidence() -> None:
    """전해 들은 말 끝(~대)은 코드가 직접 말로 다듬고, 남이 본 것은 검사가 잡아 단서만 고쳐 씀."""
    theme = free_theme()
    tue = free_day_of(theme, "TUE")
    assert checks.clue_source_problems(theme, tue)  # '달려갔대.'
    checks.normalize_clue_source(theme)
    assert tue["clue"] == "보리가 공을 물고 골목 쪽으로 달려갔어."
    assert checks.clue_source_problems(theme, tue) == []
    tue["clue"] = "빵집 아저씨가 봤는데 보리가 골목으로 갔어."
    checks.normalize_clue_source(theme)  # 남이 본 것은 끝말만 바꾸지 않음
    assert tue["clue"] == "빵집 아저씨가 봤는데 보리가 골목으로 갔어."
    assert "아저씨" in checks.clue_source_problems(theme, tue)[0]


# ---------------------------------------------------------------- 미션 단계
def mission_reasons(theme: dict[str, Any], day: str, question: str) -> list[str]:
    req = MissionDraftRequest.model_validate(
        {**request_body()["missions"][list(DAY_TYPES).index(day)], "gradeMin": 3, "gradeMax": 3}
    )
    draft = Draft.model_validate(mission_draft(DAY_TYPES[day], question=question).model_dump())
    return checks.material_problems(theme, req, draft)


def test_mission_must_use_the_question_draft() -> None:
    """미션 문제 글은 줄거리 문제 초안을 그대로(QUESTION_DRAFT). 지문만 넣고 시키는 말을 바꿔도
    걸림."""
    theme = free_theme()
    assert not [r for r in mission_reasons(theme, "MON", QUESTION["MON"]) if "QUESTION" in r]
    other = f"{MATERIAL['MON']} 보리가 어디로 갔는지 그림으로 그려 보고 친구에게 발표해 보자."
    assert [r for r in mission_reasons(theme, "MON", other) if r.startswith("QUESTION_DRAFT")]


def test_mission_prompt_gives_the_question_without_answer_or_clue() -> None:
    theme = free_theme()
    text = prompts.free_story_text(theme, "MON", 3)
    assert f"- 오늘 문제(줄거리가 정함): {QUESTION['MON']}" in text
    assert "QUESTION_DRAFT" in text
    # r971-s6: 미션이 단서를 모른 채 예시 답 결론을 반대로 씀 → 그날 단서는 '알아낼 사실'로 줌
    # 11-24·27 '못 하면 넘기기': 단서는 결론으로도, 문제 뒤 이야기로도
    assert f"오늘 단서(학생이 문제를 마친 뒤 봄): {free_day_of(theme, 'MON')['clue']}" in text
    # 정답(텃밭)은 '쓰지 말 것' 목록에만 나옴
    told = [line for line in text.splitlines() if ANSWER in line]
    assert len(told) == 1 and "쓰지 않는다" in told[0]
    assert prompts.mission_extra(theme, "MON", 3, []).count(QUESTION["MON"]) == 1


# ---------------------------------------------------------------- 대화 단계(그래프)
def planned_theme(bad_day: str | None = None) -> dict[str, Any]:
    """요일마다 대화까지 짠 줄거리(bad_day는 정답 이름을 말하는 대화)."""
    theme = valid_theme()
    for d in theme["days"]:
        d["dialogue"] = [line.model_dump() for line in dialogue(d["day"]).lines]
    if bad_day:
        day = checks.theme_day(theme, bad_day)
        day["dialogue"] = copy.deepcopy(day["dialogue"])
        day["dialogue"][1]["text"] = "보리는 텃밭에 숨어 있을 거야!"
    return theme


def test_graph_uses_planned_dialogue_without_calling_the_model() -> None:
    gen = gen_llm(theme=lambda n, d: generated_theme(planned_theme()))
    response = run(gen, review_llm())
    assert response.failure is None
    assert gen.count("GeneratedDialogue") == 0  # 줄거리가 짠 대화를 그대로(모델 호출 없음)
    mon = next(x for x in response.dialogues if x.day == "MON")
    assert [line.text for line in mon.lines] == [line.text for line in dialogue("MON").lines]


def test_graph_rewrites_only_the_day_whose_planned_dialogue_fails() -> None:
    gen = gen_llm(theme=lambda n, d: generated_theme(planned_theme("WED")))
    response = run(gen, review_llm())
    assert response.failure is None
    assert gen.count("GeneratedDialogue") == 1 and gen.count("GeneratedDialogue", "WED") == 1
    user = gen.users("GeneratedDialogue", "WED")[0]
    assert FREE_FOUND in user and "텃밭" in user  # 걸린 사유를 넣어 그 요일만 고쳐 씀


def test_plan_prompt_has_no_flow_slots() -> None:
    """흐름 칸은 코드가 정하지 않음: 줄거리 요청에 증거 종류·미션 방식·다음 행동 배정이 없음."""
    user = prompts.plan_user(ThemeDraftRequest.model_validate(request_body()), [])
    for words in ("증거 계획", "미션 방식 배정", "다음 행동 배정"):
        assert words not in user, words
    for words in ("- question:", "- dialogue:", "하루 짜기"):
        assert words in prompts.PLAN_SYSTEM, words


# ---------------------------------------------------------------- 한 묶음 2차(r971-g5 원인)
def test_bundle_targets_fix_material_question_clue_together() -> None:
    """자료·문제를 고치면 단서·이어짐도 함께, 단서만 고치면 이어짐만 더함(문제 뒤 길에서 문제를
    바꾸지 않음). 예전 날은 그대로."""
    from app.theme_draft.nodes.plan import bundle_targets

    theme = free_theme()
    got = bundle_targets(theme, {"MON.question": ["r"]})
    assert set(got) == {"MON.question", "MON.missionMaterial", "MON.clue", "MON.clueLink"}
    assert set(bundle_targets(theme, {"TUE.clue": ["r"]})) == {"TUE.clue", "TUE.clueLink"}
    old = checks.fill_rules_out(valid_theme())
    assert bundle_targets(old, {"MON.missionMaterial": ["r"]}) == {"MON.missionMaterial": ["r"]}


def test_free_day_skips_old_clue_form_checks() -> None:
    """자유 요일은 단서 꼴(CLUE_TEXT 부정형·값 낱말)·증거 종류 낱말(CLUE_EVIDENCE)·대상 낱말
    (CLUE_OWNER)을 보지 않음 — 자료와 같은 쪽의 사실을 아이 말로(r971-g5 hand3 화 정반대 단서)."""
    theme = free_theme()
    mon = free_day_of(theme, "MON")  # TRACE 날, 허용 값 '젖음'
    mon["clue"] = "발자국이 축축했어!"  # 값 낱말·대상 낱말(보리) 없음
    wed = free_day_of(theme, "WED")  # SIGHTING 날
    wed["clue"] = "사진을 보니 지붕 없는 길이었어!"  # 기록 낱말
    got = codes(checks.check_theme(theme, 3))
    assert not [c for c in got if c.startswith(("CLUE_TEXT", "CLUE_EVIDENCE", "CLUE_OWNER"))]


def test_question_act_name_is_caught_at_plan_stage() -> None:
    """r971-g5 auto4 목: 문제 초안의 '그래프로 나타내'가 미션 단계에서야 걸려 문제를 못 고쳐
    실패."""
    theme = free_theme()
    thu = free_day_of(theme, "THU")
    thu["question"] = f"{thu['missionMaterial']} 걸음 수를 막대그래프로 나타내 보세요."
    reasons = checks.check_theme(theme, 3)
    assert "ACT_NAME THU" in codes(reasons)
    path = next(p for p in checks.fix_targets(reasons) if p.startswith("THU"))
    assert path == "THU.question"
    assert "'그래프로 나타내'·'그래프를 그려'라고" in prompts.PLAN_SYSTEM


def test_plan_clears_old_slots_on_free_days() -> None:
    """r971-g5 new6b: 새 흐름에 없는 칸(dayStep·missionHook)을 모델이 써 그 검사로 실패 → 비움."""
    theme = valid_theme()
    theme["days"][0]["dayStep"] = "지호가 왔어."  # 자기 이름(SELF_NAME 대상)
    gen = gen_llm(theme=lambda n, d: generated_theme(theme))
    response = run(gen, review_llm())
    assert response.failure is None
    regen = response.regen or {}
    assert all(not d["dayStep"] and not d["missionHook"] for d in regen["theme"]["days"])


def test_mission_question_fix_also_rewrites_clue() -> None:
    """r971-g5 new5 금: 미션 단계가 자료만 고쳐 단서와 정반대가 됨 → 문제 초안을 고치면
    단서·이어짐도 함께 고쳐 쓰고 테마에 반영(미션 검토 성취기준 실패로 문제 초안 고쳐 쓰기)."""
    from tests.theme_draft.fixtures import mission_review
    from tests.theme_draft.test_graph import fixes

    new_material = MATERIAL["MON"] + " 발자국은 축축했다."
    new_question = QUESTION["MON"].replace(MATERIAL["MON"], new_material)
    flagged: list[int] = []

    def review(n: int, d: str | None):
        if not flagged and MATERIAL["MON"] in review_side.calls[-1][2]:
            flagged.append(n)
            return mission_review({"STANDARD_FIT": "FAIL"})
        return mission_review()

    review_side = review_llm(mission=review)
    gen = gen_llm(
        fix=lambda n, d: fixes(
            ("MON.missionMaterial", new_material),
            ("MON.question", new_question),
            ("MON.clue", "발자국이 축축하게 젖어 있었어!"),
            ("MON.clueLink", "자료의 축축한 발자국에서 젖은 곳을 알아냄"),
        ),
    )
    response = run(gen, review_side)
    assert response.theme is not None, response.failure
    assert response.theme.days[0].clue == "발자국이 축축하게 젖어 있었어!"
    assert "path: MON.clue" in gen.users("GeneratedFixes")[0]


def test_paraphrased_material_in_question_is_repaired_by_code() -> None:
    """r971-f5·g5 QUESTION_MATERIAL 84번(다섯 요일이 한꺼번에, 칸 고쳐 쓰기로도 남음): 문제 초안이
    자료를 말 바꿔 넣으면 코드가 자료 원문 + 시키는 말로 다시 맞춤. 시키는 말이 없으면 그대로."""
    theme = free_theme()
    mon = free_day_of(theme, "MON")
    mon["question"] = (
        "지호 일지에는 보리가 비 그친 뒤 공을 물고 달려갔대. 왜 그랬는지 까닭을 써 보세요."
    )
    checks.repair_questions(theme)
    assert mon["question"] == f"{MATERIAL['MON']} 왜 그랬는지 까닭을 써 보세요."
    assert "QUESTION_MATERIAL MON" not in codes(checks.check_theme(theme, 3))
    tue = free_day_of(theme, "TUE")
    tue["question"] = "보리가 달려간 이야기."  # 시키는 말 없음
    checks.repair_questions(theme)
    assert tue["question"] == "보리가 달려간 이야기."
    assert "QUESTION_MATERIAL TUE" in codes(checks.check_theme(theme, 3))


# ---------------------------------------------------------------- 테마 미션 말투(해요체)
def test_theme_mission_register_is_haeyo() -> None:
    """사용자 결정 2026-11-24 "해요체로 통일하고 테마 미션에만": r971-g5 미션 15일 중 예시 답
    반말 8·'~다' 4일, 생각 열기 반말 2일. 따옴표 안(자료·인물 말)·계산식 줄은 보지 않음."""
    theme = free_theme()
    plain = mission_reasons(theme, "MON", QUESTION["MON"])
    assert not [r for r in plain if "REGISTER" in r]  # 픽스처는 해요체
    req = MissionDraftRequest.model_validate(
        {**request_body()["missions"][0], "gradeMin": 3, "gradeMax": 3}
    )
    rude = Draft.model_validate(
        mission_draft(
            DAY_TYPES["MON"],
            exampleAnswer="보리는 공터로 갔어. 3+4=7",
            hints=1,
        ).model_dump()
        | {"hints": ["무엇을 보았을까?"]}
    )
    got = [r.split(" ")[0] for r in checks.material_problems(theme, req, rude)]
    assert "EXAMPLE_REGISTER" in got and "REGISTER_HINT" in got
    quoted = "일지에 '보리가 달려갔다'고 적혀 있어서 공터로 갔다고 생각해요. 3+4=7"
    assert checks.not_polite(quoted) == []
    # r971-week3o wk3g3: 보고하는 글의 '소제목:' 줄은 문장이 아님, 이름표 없는 제목 줄은 계속 짚음
    report = "소제목: 살핀 차례와 상자의 모습\n먼저 선반의 상자를 살폈어요."
    assert checks.not_polite(report) == []
    bare_title = "선반 상자 살피기\n먼저 선반의 상자를 살폈어요."
    assert checks.not_polite(bare_title) == ["선반 상자 살피기"]
    from app.config import get_settings

    s = get_settings()
    essay = req.model_copy(update={"input_type": "ESSAY"})
    five = "소제목: 살핀 차례\n" + " ".join(f"{i}번째로 살폈어요." for i in range(1, 6))

    def example_codes(answer: str) -> list[str]:
        d = rude.model_copy(update={"example_answer": answer})
        got = checks.check_mission(
            theme, essay, d, 3, s.theme_question_max_chars, s.followup_example_overlap_chars
        )
        return [r.split(" ")[0] for r in got if r.startswith("EXAMPLE_")]

    assert example_codes(five) == []  # 제목 줄은 문장 수에도 안 셈
    assert example_codes(five + " 6번째로 살폈어요.") == ["EXAMPLE_LONG"]
    # 예전 날(미션 방식 칸 없음)은 보지 않음
    old = checks.fill_rules_out(valid_theme())
    assert not [r for r in checks.material_problems(old, req, rude) if "REGISTER" in r]


def test_question_ask_must_be_haeyo_at_plan_stage() -> None:
    theme = free_theme()
    mon = free_day_of(theme, "MON")
    mon["question"] = f"{MATERIAL['MON']} 이 글을 읽고 까닭과 함께 써 봐."
    reasons = checks.check_theme(theme, 3)
    assert "QUESTION_REGISTER MON" in codes(reasons)
    assert "MON.question" in checks.fix_targets(reasons)
    assert "시키는 말은 해요체로 쓴다" in prompts.PLAN_SYSTEM
    assert "말투는 해요체로 통일한다" in prompts.free_story_text(theme, "MON", 3)


# ---------------------------------------------------------------- 줄거리 단계 확인(r971-p5) 뒤
def test_create_day_never_rules_out_and_may_restate_material() -> None:
    """#971 (가)(사용자 결정 2026-11-24): 새로 만들기 날(수요일)은 후보를 빼지 않는 날 — 자료 속
    사건 사실을 학생 글에 담아 전하고 단서가 그 사실(그대로 옮겨도 됨). 후보를 빼는 날로 짜이면
    정답 논리가 맞을 때 코드가 사건 단서로 바꿈."""
    theme = free_theme()
    wed = free_day_of(theme, "WED")  # HINT(후보를 빼지 않음)
    wed["question"] = f"{wed['missionMaterial']} {wed['clue']} 이웃에게 알리는 글을 써 보세요."
    assert not [c for c in codes(checks.check_theme(theme, 3)) if c.startswith("CLUE_COPY WED")]
    wed["condition"] = {"kind": "RULE", "feature": "지붕", "allowed": ["없음"]}
    # r971-s15 new5: RULE이던 때 채운 rulesOut이 사건 단서로 바뀐 뒤에도 남았음(사본을 버림)
    wed["rulesOut"] = list(theme["candidates"][:1])
    assert "CREATE_RULE WED" in codes(checks.check_theme(theme, 3))
    assert checks.create_story(theme) == ["WED"]
    assert wed["condition"]["kind"] == "STORY" and wed["rulesOut"] == []
    assert free_day_of(theme, "WED") is wed  # 요일 객체는 그대로(제자리에서 rulesOut만)
    assert "새로 만들기 날(수요일)은 후보를 빼지 않는 날이다" in prompts.PLAN_SYSTEM
    # 사용자 결정 2026-11-27: (가) 사실 전하기 → 표현 글(WED_EXPRESS_RULE)
    assert prompts.WED_EXPRESS_RULE.strip() in prompts.FOLLOW_RULE


def test_p5_fixes_clue_tone_count_decimal_graph_and_late_name() -> None:
    """r971-p5: 단서 '~확인했다.'·'따뜻하다.', 개수 '12.0개', 그래프 성취기준인데 눈금 없음,
    끝 이야기에만 나오는 인물('은우가 사는 집')."""
    theme = free_theme()
    free_day_of(theme, "MON")["clue"] = "발자국은 젖어 있었다."
    tue = free_day_of(theme, "TUE")
    tue["missionMaterial"] += " 발자국은 모두 12.0개였다."
    tue["question"] = f"{tue['missionMaterial']} 까닭과 함께 써 보세요."
    theme["characters"].append({"name": "은우", "look": "파란 모자를 쓴 아이"})
    theme["outro"] = "보리는 은우가 사는 집 텃밭에 있었어요."
    got = codes(checks.check_theme(theme, 3))
    assert "CLUE_TONE MON" in got and "COUNT_DECIMAL TUE" in got
    assert any(c.startswith("NAME_LATE") for c in got)
    assert checks.clue_tone("발자국은 젖어 있었어!") == "" and checks.clue_tone("따뜻해요.") == "요"
    assert "CLUE_TONE" in prompts.PLAN_SYSTEM and "COUNT_DECIMAL" in prompts.PLAN_SYSTEM


# ---------------------------------------------------------------- 역할 나누기(2026-11-24)
def test_one_author_writes_the_whole_week_then_cuts() -> None:
    """#971 작가 한 명(사용자 결정 2026-11-25): 줄거리 전체를 아는 작가가 한 주(뼈대 + 다섯 요일
    글)를 한 호출로 쓰고, 콘티는 따로. 작가 지시문은 뼈대·요일 글 규칙을 그대로 합친 것."""
    gen = gen_llm()
    response = run(gen, review_llm())
    assert response.failure is None
    assert gen.count("GeneratedWeek") == 1 and gen.count("GeneratedCuts") == 1
    assert gen.count("GeneratedDayBundle") == 0 and gen.count("GeneratedFrame") == 0
    assert "하루 짜기" in prompts.AUTHOR_SYSTEM and "컷 틀" not in prompts.AUTHOR_SYSTEM
    assert "다른 단계가 이 뼈대를 보고 쓴다" not in prompts.AUTHOR_SYSTEM
    for system in (prompts.AUTHOR_SYSTEM, prompts.FRAME_SYSTEM, prompts.DAY_SYSTEM):
        assert "자료는 단서를 직접 말하지 않는다" in system and "뭉치 역할" in system


def test_review_day_issue_on_free_day_fixes_that_day_not_whole_plan(final_review: None) -> None:
    """요일을 짚은 ANSWER_HINT도 그 요일 묶음 고쳐 쓰기(줄거리 통째로 다시 만들지 않음)."""
    from tests.theme_draft.fixtures import story_review
    from tests.theme_draft.test_graph import fixes

    review = review_llm(
        story=lambda n, d: (
            story_review({"ANSWER_HINT": "FAIL"}, {"ANSWER_HINT": ["WED"]})
            if n == 1
            else story_review()
        )
    )
    gen = gen_llm(fix=lambda n, d: fixes(("WED.discovery", "기둥 곁 바닥 자국")))
    response = run(gen, review)
    assert response.failure is None
    assert gen.count("GeneratedWeek") == 1 and gen.count("GeneratedDraft", "WED") == 2


def test_visible_words_are_dropped_from_theme_mission_forbidden_terms() -> None:
    """r971-s7 new5: 문제 글에 이미 보이는 낱말을 금지어로 넣어 LEAK FORBIDDEN_TERM이 세 번 되풀이 —
    테마 미션은 학생이 이미 읽는 낱말을 금지어에서 뺌(미션 초안 계약·검사는 그대로)."""
    from app.theme_draft.nodes.mission import drop_visible_forbidden

    draft = Draft.model_validate(
        mission_draft(DAY_TYPES["MON"], forbiddenTerms=["공터", "비밀낱말"]).model_dump()
    )
    assert "공터" in draft.question
    assert drop_visible_forbidden(draft).forbidden_terms == ["비밀낱말"]


# ---------------------------------------------------------------- 요일 고르기(2026-11-24)
def test_failing_day_is_rewritten_once_and_passes() -> None:
    """#971 설계 v2: 요일 검토가 그날 글 문제(DAY)를 짚으면 그 요일만 한 번 다시 쓰고 다시 봄."""
    from tests.theme_draft.fixtures import day_check

    def check(n: int, d: str | None):
        return day_check({"FLOW": "FAIL"} if n == 1 and d == "WED" else {})

    gen = gen_llm(rewrite={"WED": {"clueLink": "WED 다시 쓴 판"}})
    response = run(gen, review_llm(check=check))
    assert response.failure is None
    # #971 작가 한 명: 걸린 요일은 같은 작가가 한 호출로 고쳐 씀(요일 묶음을 따로 부르지 않음)
    assert gen.count("GeneratedDaysFix") == 1 and gen.count("GeneratedDayBundle") == 0
    assert gen.count("GeneratedWeek") == 1
    assert not [w for w in response.warnings if w.item.startswith("DAY_FLAG")]
    assert "DAY_CHECK FLOW" in gen.users("GeneratedDaysFix")[0]
    assert "다시 쓸 요일: WED" in gen.users("GeneratedDaysFix")[0]


def test_day_never_passing_is_flagged_not_thrown_away() -> None:
    """다시 써도 요일 검토를 못 넘으면 테마를 버리지 않고 그 요일 '확인 필요'(사용자 결정 11-25)."""
    from tests.theme_draft.fixtures import day_check

    def check(n: int, d: str | None):
        return day_check({"GRADE": "FAIL"} if d == "THU" else {})

    gen = gen_llm()
    response = run(gen, review_llm(check=check))
    assert response.failure is None
    assert gen.count("GeneratedDaysFix") == 1
    assert [w.item for w in response.warnings if w.item.startswith("DAY_FLAG")] == ["DAY_FLAG THU"]


def test_plan_level_day_problem_redoes_frame_once() -> None:
    """요일 검토가 설계 문제(PLAN — 특징 표·빠지는 후보·증거 준 사람)를 짚으면 요일에서 못 고치므로
    뼈대부터 한 번 다시(사유를 넣어). 두 번째도 남으면 더 다시 하지 않고 요일 고치기·확인 필요로."""
    from tests.theme_draft.fixtures import day_check

    def check(n: int, d: str | None):
        return day_check({"CLUE": "FAIL"}, level="PLAN") if n == 1 and d == "THU" else day_check()

    gen = gen_llm()
    response = run(gen, review_llm(check=check))
    assert response.failure is None
    assert gen.count("GeneratedWeek") == 2
    assert "DAY_CHECK CLUE" in gen.users("GeneratedWeek")[1]
    assert not [w for w in response.warnings if w.item.startswith("DAY_FLAG")]


def test_frame_review_fail_redoes_only_the_frame_before_day_texts() -> None:
    """한 주 설계 검토가 FAIL이면 요일 글을 쓰기 전에 뼈대만 다시(요일 묶음은 통과한 뼈대로
    한 번)."""
    from tests.theme_draft.fixtures import frame_review

    def frame(n: int, d: str | None):
        return frame_review({"SOURCE": "FAIL"} if n == 1 else {})

    gen = gen_llm()
    response = run(gen, review_llm(frame=frame))
    assert response.failure is None
    assert gen.count("GeneratedWeek") == 2
    assert "FRAME_REVIEW SOURCE" in gen.users("GeneratedWeek")[1]
    assert gen.count("GeneratedDayBundle") == 0  # #971 작가 한 명: 요일 글도 한 주 호출 안에


def test_hint_frame_is_redone_and_flagged_if_it_stays() -> None:
    """HINT 단서 날이 있는 뼈대는 코드 검사 FRAME_HINT로 뼈대만 다시, 끝내 남으면 PLAN_FLAG 경고."""
    from tests.theme_draft.fixtures import valid_theme

    gen = gen_llm(theme=lambda n, d: generated_theme(valid_theme()))  # 수요일 HINT
    response = run(gen, review_llm())
    assert gen.count("GeneratedWeek") == 2  # 처음 + 다시 1번(FRAME_REDO, r971-v3 시간 최대 1172초)
    assert "FRAME_HINT WED" in gen.users("GeneratedWeek")[1]
    assert any(w.item == "PLAN_FLAG" and "FRAME_HINT WED" in w.reason for w in response.warnings)


def test_free_day_mission_picks_the_candidate_with_fewest_check_failures(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """#971 미션 고르기(r971-s10 미션 단계 실패 4/5): 자유 요일 미션은 후보를 동시에 만들어 검사에
    덜 걸린 것을 고르고, 문제 글은 줄거리 문제 초안으로 덮어씀(QUESTION_DRAFT)."""
    from app.theme_draft.nodes import mission

    monkeypatch.setattr(mission, "MISSION_CANDIDATES", 3)

    def draft(n: int, d: str | None):
        if (
            d == "MON" and n == 1
        ):  # 첫 후보는 번호 물음으로 바꿔 쓴 문제(덮어써짐) + 생각 열기 개수 틀림
            return mission_draft(DAY_TYPES["MON"], question="① 바꿔 쓴 문제 ② 까닭", hints=1)
        return mission_draft(DAY_TYPES[d or "MON"], question="모델이 바꿔 쓴 문제 글")

    gen = gen_llm(draft=draft)
    response = run(gen, review_llm())
    assert response.failure is None
    assert gen.count("GeneratedDraft", "MON") == 3  # 한 번에 후보 3개
    mon = next(m for m in response.missions if m.day == "MON")
    assert mon.draft.question == checks.easy_reason(QUESTION["MON"])  # 초안 그대로(까닭→이유만)
    assert len(mon.draft.hints) == 3  # 검사에 덜 걸린 후보


def test_number_leak_ignores_decimal_fragments_and_standard_units() -> None:
    """r971-s12: 자료 '3.6m·0.6m'의 6을 답 6으로(new6b), 성취기준 '1t과 1kg'의 1을 답 1로(auto3)
    잘못 잡아 미션 실패 — 수를 소수 덩어리로 읽고 자료의 수·성취기준의 '수+단위'는 뺌. 시키는 말에
    답이 보이면 그대로 유출."""
    from app.mission_draft.prompts import GeneratedAnswerKey

    req = MissionDraftRequest.model_validate(
        {**request_body()["missions"][list(DAY_TYPES).index("THU")], "gradeMin": 3, "gradeMax": 3}
    )
    req = req.model_copy(
        update={
            "standards": [
                req.standards[0].model_copy(update={"statement": "1t과 1kg의 관계를 이해한다."})
            ]
        }
    )
    theme = {"days": [{"day": "THU", "missionMaterial": "자국은 3.6m, 눈금 한 칸은 0.6m예요."}]}

    def leak(question: str, final: str) -> bool:
        draft = Draft.model_validate(
            mission_draft("SOLVE", question=question).model_dump()
            | {
                "answerKey": GeneratedAnswerKey(
                    choiceIds=None, assignments=None, finalAnswer=final
                ).model_dump()
            }
        )
        return checks.material_number_leak(theme, req, draft)

    assert not leak("자국은 3.6m, 눈금 한 칸은 0.6m예요. 몇 구간인지 구해 보세요.", "6")
    assert not leak("자국은 3.6m, 눈금 한 칸은 0.6m예요. 1t과 1kg의 관계로 확인해 보세요.", "1")
    assert leak("자국은 3.6m, 눈금 한 칸은 0.6m예요. 답이 6구간인지 확인해 보세요.", "6")


def test_frame_sees_rules_for_fields_it_decides() -> None:
    """r971-s16: 뼈대가 정하는 칸(요일 조건·그날 만나는 사람)의 규칙이 요일 묶음 단계에만 있어
    목요일 수학 날이 4테마 모두 빼지 않는 날, hand3 정답 집 주인이 날마다 증거를 줌. 뼈대 지시문에
    목요일 조건 고르기·helper 규칙이 있고, 예전 '계산값에서 단서를 만들지 않는다'는 없음. 자료 속
    때 규칙(읽는 요일에 따라 뜻이 바뀌는 말 금지)은 요일 묶음이 봄."""
    frame = prompts.FRAME_SYSTEM
    # #971 2026-11-25: 목요일을 계산으로 후보를 빼는 날로 정하던 규칙은 뺌(억지 장치, r971-cand10)
    assert "목요일(수학 날)은 계산 결과가 그날 단서" not in frame
    assert "어느 요일로 할지는 이야기 흐름에 맞게" in frame
    assert "정답 쪽 사람(대상의 주인" in frame
    assert "계산값·학생 답)에서" not in frame + prompts.DAY_SYSTEM
    assert "읽는 요일에 따라 뜻이 바뀌는 말" in prompts.DAY_SYSTEM


def test_reflect_label_matches_rubric_and_numeric_values_are_ranges() -> None:
    """r971-s17: 미션 검토가 보는 돌아보기 이름이 '자기 경험과 잇기'라 경험을 묻지 않은 돌아보기가
    STANDARD_FIT로 떨어짐(way3) — 채점 요소 정의('생각 과정이나 경험')로 맞춤. 목요일 수 특징은
    정확한 수 대신 기준과 견준 범위(hand6 '90m도 120m도 아니었어')."""
    assert "자기 생각 과정이나 경험과 잇기" in prompts.THINKING_LABEL["REFLECT"]
    assert prompts.THINKING_LABEL["SOLVE"].startswith("문제 해결하기")
    assert "한 기준과 견준 두 범위로 정하" in prompts.FRAME_SYSTEM
    assert "후보마다의 값을 늘어놓지 않고" in prompts.DAY_SYSTEM


def test_plan_model_sends_only_frame_and_day_texts_to_review_client() -> None:
    """#971 설계 v2(사용자 결정 2026-11-25): theme_plan_model을 검토 모델과 같게 두면 한 주
    설계·요일 글을 검토 클라이언트가 쓰고, 콘티는 생성 클라이언트 그대로. 2026-11-27부터 미션 초안도
    작가 모델(사용자 결정, 같은 입력 비교 예시 답 결함 luna 28 → terra 16)."""
    from app.config import get_settings
    from app.mission_draft.prompts import GeneratedDraft
    from app.theme_draft.models import (
        GeneratedCuts,
        GeneratedDaysFix,
        GeneratedDialogue,
        GeneratedWeek,
    )

    gen, review = gen_llm(), review_llm()
    for kind in (GeneratedWeek, GeneratedDaysFix, GeneratedDraft, GeneratedDialogue):
        review.handlers[kind] = gen.handlers[kind]
    settings = get_settings()
    before = settings.theme_plan_model
    settings.theme_plan_model = review.model
    try:
        response = run(gen, review)
    finally:
        settings.theme_plan_model = before
    assert response.failure is None
    assert review.count("GeneratedWeek") == 1 and gen.count("GeneratedWeek") == 0
    assert gen.count("GeneratedCuts") == 1 and gen.count("GeneratedDraft") == 0
    assert review.count("GeneratedDraft") == 5
    assert GeneratedCuts not in review.handlers


def test_frame_logic_caps_record_days_and_needs_story_leads() -> None:
    """r971-v2-plan: 그때 대상을 찍은 기록(RECORD)이 30일 중 21일·찍은 사람이 장소를 앎 → 한 주 최대
    2일. 사건 단서 날은 다음 날 장소로 이끄는 까닭(leadsTo, 다음 날 place 낱말)."""
    places = ["역 안내소", "역 앞 정류장", "역 앞 게시판", "역 입구", "역 옆 쉼터"]
    days = [
        {
            "day": d,
            "place": places[i],
            "sourceKnows": "까닭",
            "leadsTo": "",
            "condition": {"kind": "RULE", "feature": "바닥", "allowed": ["나무"]},
            "evidence": {"kind": "RECORD", "when": "그때"},
        }
        for i, d in enumerate(checks.DAYS)
    ]
    days[1]["condition"] = {"kind": "STORY", "feature": "", "allowed": []}
    out = checks.frame_logic({"days": days})
    assert any(r.startswith("FRAME_RECORD MON TUE WED THU FRI") for r in out)
    assert any(r.startswith("FRAME_LEADS TUE") for r in out)
    for d in days[2:]:
        d["evidence"] = {"kind": "SIGHTING", "when": "그때"}
    days[1]["leadsTo"] = "종이가 날아간 쪽 → 역 앞 게시판"
    assert checks.frame_logic({"days": days}) == []


def test_author_picks_one_standard_from_candidates_and_response_carries_it() -> None:
    """#971(사용자 결정 2026-11-25): learning이 후보 여럿(chooseStandard)을 보내면 작가가 테마에
    맞는
    하나를 standardCode로 고르고, 뒤 단계(미션 초안)는 고른 하나만 보며, 응답 미션에 그 코드가 실림.
    후보에 없는 코드를 고르면 첫 후보. 고르지 않는 요일(관리자 지정)은 그대로."""
    from tests.theme_draft.helpers import mission_body, request_body

    body = request_body()
    thu = mission_body("SOLVE")
    real = thu["standards"][0]
    thu["standards"] = [
        {"code": "4수03-22", "statement": "1t을 알고 1t과 1kg의 관계를 이해한다."},
        real,
        {"code": "4수01-08", "statement": "여러 가지 상황에서 어림셈을 할 수 있다."},
    ]
    thu["chooseStandard"] = True
    wed = mission_body("CREATE")
    wed["standards"] = [wed["standards"][0], {"code": "4국03-04", "statement": "마음을 전하는 글"}]
    wed["chooseStandard"] = True
    body["missions"] = [
        thu if m["thinkingType"] == "SOLVE" else wed if m["thinkingType"] == "CREATE" else m
        for m in body["missions"]
    ]
    gen = gen_llm(choose={"THU": real["code"], "WED": "없는코드"})
    response = run(gen, review_llm(), body)
    assert response.failure is None
    codes = {m.day: m.standard_codes for m in response.missions}
    assert codes["THU"] == [real["code"]]
    assert codes["WED"] == [wed["standards"][0]["code"]]  # 후보 밖 → 첫 후보
    assert codes["MON"] == [mission_body("ANALYZE")["standards"][0]["code"]]
    author = gen.users("GeneratedWeek")[0]
    assert "성취기준 후보(하나를 골라 standardCode에)" in author and "4수03-22" in author
    assert "4수03-22" not in gen.users("GeneratedDraft", "THU")[0]


def test_free_days_need_no_helper_and_author_writes_outro_recap() -> None:
    """#971 자유도(사용자 결정 2026-11-25): 그날 사람이 없는 날은 모르는 까닭도 없어도 됨
    (FRAME_SOURCE는 사람이 증거를 준 날만). 끝 이야기 정리는 작가가 쓰고(코드 틀 문장이 10테마
    모두 같았음, r971-cand10), 길거나 정답 이름이 없으면 코드 정리로 돌아감."""
    day = {"day": "MON", "helper": "", "sourceKnows": "", "leadsTo": ""}
    day |= {"condition": {"kind": "RULE", "feature": "바닥", "allowed": ["나무"]}}
    assert not [r for r in checks.frame_logic({"days": [day]}) if r.startswith("FRAME_SOURCE")]
    day["helper"] = "시장 관리인"
    assert [r for r in checks.frame_logic({"days": [day]}) if r.startswith("FRAME_SOURCE MON")]

    theme = valid_theme()
    theme["outroStory"] = "보리는 텃밭 고랑에서 낮잠을 자고 있었어요."
    theme["outroRecap"] = "흙 묻은 발자국과 젖은 고랑 이야기를 이어 보니 텃밭만 남았어요."
    assert checks.compose_outro(copy.deepcopy(theme))["outro"].startswith("흙 묻은 발자국과")
    code = checks.outro_recap(theme)
    for bad in ("정답 이름 없는 정리예요.", f"{ANSWER}" + "가" * checks.OUTRO_RECAP_MAX):
        theme["outroRecap"] = bad
        assert checks.compose_outro(copy.deepcopy(theme))["outro"].startswith(code)
    # 설계 검토가 작가 정리를 봄(단서와 맞는지는 STORY_FIT — 코드는 정답 이름만 봄)
    frame = {"outroRecap": "흙 발자국으로 텃밭만 남았어요.", "days": []}
    request = ThemeDraftRequest(**request_body())
    assert "흙 발자국으로 텃밭만" in prompts.frame_review_user(request, frame)


def test_mission_review_and_example_fix_see_the_day_clue() -> None:
    """#971 사용자 결정 2026-11-25(#535 '미션 쪽에 단서 안 줌'을 검토·예시 답 고쳐 쓰기에서 거둠):
    검토가 단서를 몰라 자료가 결론을 못 받치는 것을 예시 답 탓으로 적고, 예시 답 고쳐 쓰기가
    '알 수 없다'로 물러나 단서와 반대가 됨(8건 중 4건, free10 new4c 화). 단서를 결론으로 주고,
    자료가 못 받치면 MATERIAL(문제·자료 묶음 고쳐 쓰기)로."""
    from tests.theme_draft.test_theme_structure import _draft, _request

    clue = "기념 메달을 든 관장님은 세모 문을 지났어!"
    review = json.loads(
        prompts.mission_review_user(_request("EVALUATE"), _draft("EVALUATE"), 4, None, clue=clue)
    )
    assert review["clue"] == clue
    # 11-27 '못 하면 넘기기': 자료가 단서를 안 받쳐도 MATERIAL FAIL 아님, 어긋나면 결함
    assert "받치지 않는다는 까닭으로 MATERIAL·EXAMPLE_COMPLETE를 FAIL로 하지 않는다" in (
        prompts.MISSION_REVIEW_SYSTEM
    )
    fix = json.loads(
        prompts.example_fix_user(_request("EVALUATE"), _draft("EVALUATE"), 4, ["사유"], clue)
    )
    assert fix["clue"] == clue
    assert "clue와 어긋나지 않는다" in prompts.EXAMPLE_FIX_SYSTEM
    assert "clue" not in json.loads(
        prompts.mission_review_user(_request("EVALUATE"), _draft("EVALUATE"), 4, None)
    )


def test_thursday_math_opens_the_way_and_clue_has_no_number() -> None:
    """#971 사용자 결정 2026-11-26: 수학 날은 인물이 나아가려다 부딪힌 일을 그 셈으로 해결하고
    단서는 문제 답과 끊음(동물·때 테마 목요일 0/14, 계산 값 단서를 만들려고 장치를 지어냄).
    목요일 단서에 수가 있으면 그 단서만 고쳐 씀, 미션 검토·예시 답 고쳐 쓰기에는 목요일 단서를
    주지 않음, 목요일 그림은 증거 대신 길을 막은 모습."""
    from app.theme_draft.nodes.mission import day_clue
    from tests.theme_draft.test_theme_structure import _draft

    theme = valid_theme()
    for d in theme["days"]:
        d["missionWay"] = checks.FREE
    thu = checks.theme_day(theme, "THU")
    thu["clue"] = "0.8m 판자를 끼우고 개울을 건넜어!"
    bad = [r for r in checks.check_theme(theme, 4) if r.startswith("THU_CLUE_NUMBER")]
    assert bad and checks.fix_targets(bad) == {"THU.clue": bad}
    assert any("숫자" in r for r in prompts.fix_rules(theme, "THU.clue"))
    thu["clue"] = "맞는 판자를 끼우고 개울을 건넜어!"
    assert not [r for r in checks.check_theme(theme, 4) if r.startswith("THU_CLUE_NUMBER")]

    assert day_clue(theme, "THU") is None
    assert day_clue(theme, "MON") == checks.theme_day(theme, "MON")["clue"]

    image = prompts.mission_image_prompt(theme, "THU", _draft("SOLVE"), [])
    assert "Today's obstacle" in image and "Today's evidence" not in image
    # 11-30(#779): 그림 검토 재료도 같은 조건(sound3 THU가 없는 증거를 찾다 MISSION_FIT 2번 실패)
    from types import SimpleNamespace

    from app.theme_draft.nodes.images import mission_shot

    ctx = SimpleNamespace(prompt=SimpleNamespace(body=prompts))
    thu_shot = mission_shot(ctx, theme, "THU", _draft("SOLVE"), b"", None)  # type: ignore[arg-type]
    assert thu_shot.evidence == "" and thu_shot.discovery == ""
    mon_shot = mission_shot(ctx, theme, "MON", _draft("SOLVE"), b"", None)  # type: ignore[arg-type]
    assert mon_shot.discovery == checks.theme_day(theme, "MON")["discovery"]

    assert "수학 날(목요일)은 한 묶음의 예외다" in prompts.AUTHOR_SYSTEM
    assert "수학 날(목요일)은 한 묶음의 예외다" in prompts.DAYS_FIX_SYSTEM
    assert "계산 결과가 곧 단서" not in prompts.AUTHOR_SYSTEM
    assert "흩어진 목격 쪽지" not in prompts.AUTHOR_SYSTEM
    assert "그 셈으로" in prompts.FRAME_REVIEW_SYSTEM
    # 2026-11-26: 수학 날 계산과 단서는 잇지 않고, 후보를 빼는 수학 날 단서의 출처(대화)만 봄
    assert "잇지 않은 날(수학 날·새로 만들기 날 포함)" in prompts.DAY_CHECK_SYSTEM
    assert "단서를 보게 될 사람·자리를 대화에 미리 둔다" in prompts.AUTHOR_SYSTEM
    assert "사람이 없으면 아이와 뭉치가 그 자리에서" in prompts.AUTHOR_SYSTEM  # 11-29 흐름 규칙


def test_text_stage_leaves_media_time_when_drawing() -> None:
    """#971 사용자 결정 2026-11-26: 마감 하나에 글·그림·영상이 다 들어가므로, 그림을 그리는 실행이면
    글 단계는 그림·영상·움직임 몫(480초)을 남기고 다시 쓰기를 판단한다(남은 시간 300초 미만이면
    영상이 빠짐). 그림·영상 단계의 다시 그리기는 몫 없이 180초."""
    from app.config import Settings
    from app.theme_draft.nodes import ThemeContext

    settings = Settings()
    now = [0.0]
    ctx = ThemeContext(
        request=None,  # type: ignore[arg-type]
        settings=settings,
        llm=None,  # type: ignore[arg-type]
        review_llm=None,  # type: ignore[arg-type]
        missions=None,  # type: ignore[arg-type]
        prompt=None,  # type: ignore[arg-type]
        deadline=settings.theme_draft_deadline,
        clock=lambda: now[0],
    )
    assert settings.theme_draft_deadline == 1500 and settings.theme_media_reserve_seconds == 480
    now[0] = 1000.0  # 500초 남음
    assert ctx.can_regenerate()  # 그림 없는 실행(측정)은 180초만 봄
    ctx.image = object()  # type: ignore[assignment]
    assert not ctx.can_regenerate() and ctx.can_redraw()
    now[0] = 800.0  # 700초 남음
    assert ctx.can_regenerate()


def test_thursday_mission_prompt_does_not_get_the_clue() -> None:
    """r971-thu10: 미션 지시문이 '오늘 단서 — 예시 답 결론은 이 사실과 맞아야'를 목요일에도 줘서
    예시 답 끝에 단서 문장을 붙임(6/10). 수학 날은 단서를 주지 않고 계산·확인만 쓰게 한다."""
    theme = valid_theme()
    for d in theme["days"]:
        d["missionWay"] = checks.FREE
    thu = prompts.free_story_text(theme, "THU", 4)
    mon = prompts.free_story_text(theme, "MON", 4)
    assert checks.theme_day(theme, "THU")["clue"] not in thu and "수학 날이라" in thu
    assert checks.theme_day(theme, "MON")["clue"] in mon


def test_clue_fix_names_the_hard_word_in_the_feature_name() -> None:
    """r971-fin10 auto4: 특징 이름 '바닥 무늬'의 '무늬'를 묶음 고쳐 쓰기가 단서에 다시 써
    CLUE_PLAIN에 걸려 자료·문제 고쳐 쓰기가 세 번 모두 버려짐. 단서 칸 고쳐 쓰기에 검사와 같은
    낱말을 짚어 준다."""
    theme = valid_theme()
    day = next(d for d in theme["days"] if (d.get("condition") or {}).get("feature"))
    name = day["condition"]["feature"]
    assert not any("CLUE_PLAIN" in r for r in prompts.fix_rules(theme, f"{day['day']}.clue"))
    for f in theme["features"]:
        if f["name"] == name:
            f["name"] = f"{name} 무늬"
    for d in theme["days"]:
        if (d.get("condition") or {}).get("feature") == name:
            d["condition"]["feature"] = f"{name} 무늬"
    rules = " ".join(prompts.fix_rules(theme, f"{day['day']}.clue"))
    assert "['무늬']" in rules and "CLUE_PLAIN" in rules


# ---------------------------------------------------------------- 검토 보강(2026-11-26, r971-week3)
def test_reviews_share_judging_notes_and_fact_tables_from_code() -> None:
    """설계 v2에서 요일 검토를 새로 쓰며 빠진 글 검토 기준을 같은 상수로 씀. 사실표 종류는 코드에서
    뽑아(선물·재료 포함) 검토가 작가가 바꿀 수 없는 값을 FAIL로 판정하지 않게(wk2g5 마감 실패)."""
    from app.theme_draft.families import STORY_TYPES

    for system in (prompts.REVIEW_SYSTEM, prompts.FRAME_REVIEW_SYSTEM, prompts.DAY_CHECK_SYSTEM):
        assert prompts.JUDGE_STANCE in system and prompts.FACT_TABLE_NOTE in system
    for t in STORY_TYPES.values():
        assert (f"({t.code})" in prompts.FACT_TABLE_NOTE) == (t.facts is not None)
    # 판정 눈높이만 옮기면 자료가 결론을 못 받치는 구멍까지 넘김 — 요일 검토는 둘을 같이
    assert prompts.EVIDENCE_GAP in prompts.DAY_CHECK_SYSTEM
    assert prompts.PARTIAL_SIGHT in prompts.DAY_CHECK_SYSTEM
    assert prompts.PARTIAL_SIGHT in prompts.REVIEW_SYSTEM
    # 수학 날은 오늘 바꾸지 않음(사용자 결정 2026-11-26: 더 엄격한 두 기준이 21개 중 5~14개를
    # '해 보면 된다'로 걸었고, 놓친 3개도 괜찮다고 봄)
    assert "계산은 그 해결에 쓰인다" in prompts.AUTHOR_SYSTEM
    assert "구한 값" not in prompts.FRAME_REVIEW_SYSTEM + prompts.DAY_CHECK_SYSTEM
    # 자료가 정답 특징과 반대되지 않게(작가·요일 검토), 끝맺음 요약은 그 주에 나온 것만
    assert "정답의 특징 표 값과 반대" in prompts.AUTHOR_SYSTEM
    assert "정답의 특징 표 값과 반대" in prompts.DAY_CHECK_SYSTEM
    assert "요일에 없던 기록·사람을 새로 넣지" in prompts.AUTHOR_SYSTEM
    assert "outroRecap)에 요일에 없던" in prompts.FRAME_REVIEW_SYSTEM
    # 같은 핑계 되풀이: 설계 검토 항목·작가 원칙·요일 고쳐 쓰기에 뼈대 세 칸 허용
    assert "SOURCE_REPEAT" in checks.FRAME_REVIEW_IDS
    assert "SOURCE_REPEAT" in prompts.FRAME_REVIEW_SYSTEM
    assert "SOURCE_REPEAT" in prompts.AUTHOR_SYSTEM
    assert "SOURCE_REPEAT가 있는 요일은 helper" in prompts.DAYS_FIX_SYSTEM


def test_repeated_excuse_rewrites_only_those_days_not_the_week() -> None:
    """설계 검토 SOURCE_REPEAT는 한 주를 다시 쓰지 않고 걸린 요일만 고쳐 씀 — 그 요일만 만나는
    사람·모르는 까닭을 받고(다른 요일이 보낸 뼈대 칸은 버림), 고친 뒤 되풀이만 한 번 더 봄."""
    from app.theme_draft.models import FrameReviewItem, GeneratedDaysFix, GeneratedFrameReview

    def frame(n: int, d: str | None) -> GeneratedFrameReview:
        items = [
            FrameReviewItem(
                id=i,  # type: ignore[arg-type]
                verdict="FAIL" if i == "SOURCE_REPEAT" and n == 1 else "PASS",
                days=["MON", "TUE"] if i == "SOURCE_REPEAT" and n == 1 else [],
                reason=f"{i} 사유",
            )
            for i in checks.FRAME_REVIEW_IDS
        ]
        return GeneratedFrameReview(items=items)

    gen = gen_llm()
    plain = gen.handlers[GeneratedDaysFix]

    def days_fix(n: int, d: str | None):
        made = plain(n, d).model_dump()
        for x in made["days"]:
            x["helper"] = f"{x['day']} 새 사람"
            x["sourceKnows"] = f"{x['day']} 새 까닭"
        return GeneratedDaysFix.model_validate(made)

    gen.handlers[GeneratedDaysFix] = days_fix
    response = run(gen, review_llm(frame=frame))
    assert response.failure is None
    assert gen.count("GeneratedWeek") == 1  # 한 주를 다시 쓰지 않음
    assert gen.count("GeneratedDaysFix") == 1
    assert "SOURCE_REPEAT" in gen.users("GeneratedDaysFix")[0]
    assert not [w for w in response.warnings if w.item in ("PLAN_FLAG", "DAY_FLAG MON")]
    # 걸린 요일(월·화)만 새 사람을 받고 다른 요일은 그대로(뒤 단계 입력으로 확인)
    names = ("GeneratedDialogue", "GeneratedDraft")
    seen = {
        d: any(f"{d} 새 사람" in u for n in names for u in gen.users(n, d)) for d in checks.DAYS
    }
    assert seen == {"MON": True, "TUE": True, "WED": False, "THU": False, "FRI": False}


def test_outro_recap_is_rewritten_after_days_change() -> None:
    """요일 글을 고쳐 쓰면 작가 끝맺음 요약만 다시 맞춤(설계 검토는 요일 글 전에만 봄 — wk2g6 요약에
    요일에 없던 기록). 요약을 고칠 때 지금 요일 단서를 보여 줌."""
    from tests.theme_draft.fixtures import day_check
    from tests.theme_draft.test_graph import fixes

    def check(n: int, d: str | None):
        return day_check({"FLOW": "FAIL"} if n == 1 and d == "WED" else {})

    from app.theme_draft.models import GeneratedWeek

    recap: list[str] = []

    def fix(n: int, d: str | None):
        recap.append("x")
        return fixes(("outroRecap", "흙 묻은 발자국을 따라가 보니 텃밭만 남았어요."))

    gen = gen_llm(rewrite={"WED": {"clue": "내가 봤는데 보리는 꼬리를 흔들며 달려갔어."}}, fix=fix)
    plain = gen.handlers[GeneratedWeek]

    def week(n: int, d: str | None):  # 작가가 끝맺음 요약을 씀
        return GeneratedWeek.model_validate(
            {**plain(n, d).model_dump(), "outroRecap": "예전 정리로 텃밭만 남았어요."}
        )

    gen.handlers[GeneratedWeek] = week
    response = run(gen, review_llm(check=check))
    assert response.failure is None
    assert recap and "그 주 단서(차례대로" in gen.users("GeneratedFixes")[-1]
    assert response.theme is not None
    assert response.theme.outro.startswith("흙 묻은 발자국을 따라가 보니 텃밭만 남았어요.")


def test_fact_table_clue_words_are_passed_as_words_to_avoid() -> None:
    """r971-week3c·3d: 미션 검토가 단서 결론('교통카드였다')을 밝히라 해서 예시 답에 정답 값이
    들어가 사실표 미션 검사 CANDIDATE_NAME으로 실패(3건) — 검토·예시 답 고쳐 쓰기에 못 쓸 낱말을
    줌. r971-rep21 t15: 단서('개굴개굴 소리')에 없는 후보 이름 '개구리'가 목록에 빠져 못 냄 — 미션
    검사가 막는 후보 이름 전부·정답 값 전부를 줌."""
    from app.theme_draft.checks import answer_facts, day_clue_avoid
    from tests.theme_draft.test_families_when_how import vehicle_theme

    theme = vehicle_theme()
    mon = day_clue_avoid(theme, "MON")  # 단서 '드르륵·따르릉 소리도 아니었어' — 후보 이름 없음
    assert set(theme["candidates"]) <= set(mon)
    assert set(answer_facts(theme)) <= set(mon)
    assert day_clue_avoid(theme, "THU") == []  # 수학 날
    assert day_clue_avoid(valid_theme(), "MON") == []  # 사실표 종류 아님
    req = MissionDraftRequest.model_validate(
        {**request_body()["missions"][4], "gradeMin": 4, "gradeMax": 4}
    )
    draft = Draft.model_validate(mission_draft(DAY_TYPES["FRI"]).model_dump())
    user = prompts.mission_review_user(req, draft, 4, None, clue="c", avoid=["교통카드"])
    assert json.loads(user)["clueAvoid"] == ["교통카드"]
    assert "clueAvoid" in prompts.MISSION_REVIEW_SYSTEM
    assert "clueAvoid" in prompts.EXAMPLE_FIX_SYSTEM


# ---------------------------------------------------------------- 버려지던 고쳐 쓰기(2026-11-26)
def test_rewrite_caught_by_code_check_gets_the_reason_and_one_more_try() -> None:
    """r971-week3c~3e: 검토가 짚은 것을 고친 판이 말투·길이 같은 코드 검사에 새로 걸리면 통째로
    버려 '확인 필요'로 남음(약 30번). 버리기 전에 걸린 사유를 주고 한 번 더 고쳐 씀. 칸 고쳐 쓰기
    단서 규칙에 작가 지시문의 단서 말 규칙을, 요일 검토 GRADE에 다른 관점 허용을 같이 씀."""
    from tests.theme_draft.fixtures import mission_review
    from tests.theme_draft.test_graph import fixes

    new_material = MATERIAL["MON"] + " 발자국은 축축했다."
    new_question = QUESTION["MON"].replace(MATERIAL["MON"], new_material)
    flagged: list[int] = []

    def review(n: int, d: str | None):
        if not flagged and MATERIAL["MON"] in review_side.calls[-1][2]:
            flagged.append(n)
            return mission_review({"STANDARD_FIT": "FAIL"})
        return mission_review()

    def fix(n: int, d: str | None):
        clue = "발자국이 축축하게 젖어 있었다." if n == 1 else "발자국이 축축하게 젖어 있었어!"
        return fixes(
            ("MON.missionMaterial", new_material),
            ("MON.question", new_question),
            ("MON.clue", clue),
            ("MON.clueLink", "자료의 축축한 발자국에서 젖은 곳을 알아냄"),
        )

    review_side = review_llm(mission=review)
    gen = gen_llm(fix=fix)
    response = run(gen, review_side)
    assert response.theme is not None, response.failure
    assert response.theme.days[0].clue == "발자국이 축축하게 젖어 있었어!"
    assert "CLUE_TONE MON" in gen.users("GeneratedFixes")[1]
    assert "CLUE_TONE" in " ".join(prompts.fix_rules(valid_theme(), "MON.clue"))
    assert prompts.OTHER_VIEW in prompts.DAY_CHECK_SYSTEM
    assert prompts.OTHER_VIEW in prompts.MISSION_REVIEW_SYSTEM
    assert prompts.OTHER_VIEW in prompts.REVIEW_SYSTEM


def test_days_fix_caught_by_code_check_retries_only_that_day() -> None:
    """요일 고쳐 쓰기도 코드 검사에 걸린 요일만 그 사유를 받아 한 번 더(r971-week3e wk2g4 화요일
    CLUE_EARLY로 버려져 같은 가림 장치가 남음). 두 번째 판이 통과하면 채택."""
    from app.theme_draft.models import GeneratedDaysFix
    from tests.theme_draft.fixtures import day_check

    def check(n: int, d: str | None):
        return day_check({"FLOW": "FAIL"} if n == 1 and d == "WED" else {})

    good = "내가 봤는데 보리는 꼬리를 흔들며 달려갔어."
    gen = gen_llm(rewrite={"WED": {"clue": good}})
    plain = gen.handlers[GeneratedDaysFix]

    def days_fix(n: int, d: str | None):
        made = plain(n, d).model_dump()
        for x in made["days"]:
            if n == 1 and x["day"] == "WED":
                x["clue"] = "내가 봤는데 보리는 꼬리를 흔들며 달려갔다."
        return GeneratedDaysFix.model_validate(made)

    gen.handlers[GeneratedDaysFix] = days_fix
    response = run(gen, review_llm(check=check))
    assert response.theme is not None, response.failure
    assert gen.count("GeneratedDaysFix") == 2
    assert "CLUE_TONE WED" in gen.users("GeneratedDaysFix")[1]
    assert response.theme.days[2].clue == good
    assert not [w for w in response.warnings if w.item == "DAY_FLAG WED"]


def test_rewrites_keep_the_deliberate_mistake_the_student_fixes() -> None:
    """r971-week3f wk3g6 금: 띄어쓰기 활동용으로 일부러 둔 '자세히보니'를 다른 지적을 고치던
    고쳐 쓰기가 바로잡아 고칠 거리가 사라짐. 칸 고쳐 쓰기·요일 고쳐 쓰기 모두 그대로 둔다."""
    assert prompts.KEEP_FIX_TARGET in prompts.fix_rules(free_theme(), "MON.missionMaterial")
    assert prompts.KEEP_FIX_TARGET in prompts.DAYS_FIX_SYSTEM


def test_reflect_ask_does_not_ask_thought_and_method_together() -> None:
    """r971-week3g: 채점 요소 원문의 '생각(방법)' 괄호를 둘 다 시키라는 뜻으로 읽어 금요일 묻는 말이
    '처음 한 생각과 읽은 방법, 달라진 생각과 바꾼 방법 및 까닭'처럼 여섯 가지가 됨."""
    reflect = prompts.THINK_ASK["REFLECT"]
    assert "(방법)" not in reflect and "함께 묻지 않음" in reflect


def test_plan_model_default_matches_review_model() -> None:
    """2026-11-26: 작가 모델 기본값이 비어 운영(gitops에 값 없음)에서는 측정과 달리 생성 모델이
    한 주를 씀. 기본값을 검토 모델과 같은 이름으로 둬 검토 클라이언트가 쓰게 한다."""
    from app.config import Settings

    fields = Settings.model_fields
    assert fields["theme_plan_model"].default == fields["theme_review_model"].default


def test_question_with_candidate_value_is_caught_by_theme_checks() -> None:
    """r971-week3h wk2g6 월: 고쳐 쓴 문제에 후보를 가르는 값이 들어가도 줄거리 검사가 문제 칸을 보지
    않아 받아들였고, 미션 검사 CANDIDATE_NAME이 매번 막아 테마가 실패함. 문제 칸도 같이 본다."""
    from tests.theme_draft.test_families_when_how import vehicle_theme

    theme = vehicle_theme()
    for d in theme["days"]:
        d["missionWay"] = checks.FREE
    tue = checks.theme_day(theme, "TUE")
    tue["question"] = f"{tue.get('missionMaterial') or ''} 할머니가 버스를 탔는지 까닭과 써 보세요."
    got = codes(checks.check_theme(theme, 4))
    assert "CANDIDATE_NAME TUE.question에" in got


def test_question_fix_is_not_taken_when_no_time_is_left_to_remake(monkeypatch) -> None:
    """r971-week3i wk2g3 수: 미션 검토만 걸린 요일의 문제를 고쳐 쓰는 동안 다시 만들 시간이 다 지나
    테마가 실패함. 그럴 때는 고친 판을 받지 않고 지금 판을 '확인 필요'로 남긴다."""
    from app.theme_draft.nodes import ThemeContext
    from app.theme_draft.nodes import mission as mission_node
    from tests.theme_draft.fixtures import mission_review

    left = {"time": True}
    real_fix = mission_node.fix_question

    async def fix_and_run_out(*a, **kw):
        out = await real_fix(*a, **kw)
        left["time"] = False  # 고쳐 쓰는 동안 시간이 다 감
        return out

    monkeypatch.setattr(mission_node, "fix_question", fix_and_run_out)
    monkeypatch.setattr(ThemeContext, "can_regenerate", lambda self: left["time"])
    from tests.theme_draft.test_graph import fixes

    def review(n: int, d: str | None):
        if MATERIAL["MON"] in review_side.calls[-1][2]:
            return mission_review({"MATERIAL": "FAIL"})
        return mission_review()

    review_side = review_llm(mission=review)
    new_material = MATERIAL["MON"] + " 발자국은 축축했다."
    gen = gen_llm(
        fix=lambda n, d: fixes(
            ("MON.missionMaterial", new_material),
            ("MON.question", QUESTION["MON"].replace(MATERIAL["MON"], new_material)),
            ("MON.clue", "발자국이 축축하게 젖어 있었어!"),
            ("MON.clueLink", "자료의 축축한 발자국에서 젖은 곳을 알아냄"),
        ),
    )
    response = run(gen, review_side)
    assert response.failure is None
    assert response.theme is not None
    assert response.theme.days[0].clue != "발자국이 축축하게 젖어 있었어!"  # 고친 판을 안 받음
    assert [w for w in response.warnings if w.item == "MON" and "확인 필요" in w.reason]


def test_question_fix_is_told_which_fact_words_to_avoid(monkeypatch) -> None:
    """r971-week3h wk2g6 월: 문제 고쳐 쓰기가 미션 검토를 따라 시키는 말에 후보 값을 넣어
    CANDIDATE_NAME으로 매번 실패. 미션 검토·예시 답 고쳐 쓰기처럼 못 쓸 낱말을 사유로 준다."""
    import asyncio
    from types import SimpleNamespace

    from app.theme_draft.nodes import mission as mission_node
    from tests.theme_draft.test_families_when_how import vehicle_theme

    theme = vehicle_theme()
    for d in theme["days"]:
        d["missionWay"] = checks.FREE
    checks.theme_day(theme, "MON")["clue"] = "할머니가 들고 온 교통카드를 봤어!"
    seen: list[list[str]] = []

    async def fake_fix(ctx, fixed, paths, reasons, before, codes, repair=True):
        seen.append(list(reasons))
        return ["X"]  # 새로 걸림 → 고친 판 안 받음(사유만 봄)

    monkeypatch.setattr(mission_node, "fix_checked", fake_fix)
    ctx = SimpleNamespace(request=SimpleNamespace(missions=[]), grade=4)
    out = asyncio.run(mission_node.fix_question(ctx, "MON", theme, ["MISSION_REVIEW MATERIAL x"]))
    assert out is None
    assert any("'교통카드'" in r and "'버스'" in r and "시키는 말" in r for r in seen[0])


def test_material_judges_know_words_the_code_forbids() -> None:
    """r971-week3k wk2g5 금: 자료 '엔진에서 낮고 힘찬 소리'(남은 후보 중 버스뿐)인데 미션 검토가
    정답 값 낱말('부릉')을 요구 → 고쳐 쓰기가 그 낱말을 넣다 ANSWER_FACT로 세 번 버려짐. 미션 검토·
    요일 검토가 못 쓸 낱말을 알고 그 낱말 없이 이어지는 재료면 받친 것으로 본다."""
    from tests.theme_draft.test_families_when_how import vehicle_theme

    theme = vehicle_theme()
    for d in theme["days"]:
        d["missionWay"] = checks.FREE
    checks.theme_day(theme, "FRI")["clue"] = "할머니가 들고 온 교통카드를 봤어!"
    # 11-29: 그날 단서 값(교통카드)은 그날 자료에 써도 됨, 후보 이름은 그대로 막음
    assert "버스" in checks.day_clue_avoid(theme, "FRI")
    assert "교통카드" not in checks.day_clue_avoid(theme, "FRI")
    assert "교통카드" in checks.day_clue_avoid(theme, "MON")
    assert checks.day_clue_avoid(theme, "THU") == []  # 수학 날은 단서를 주지 않음
    req = ThemeDraftRequest.model_validate(request_body())
    user = prompts.day_check_user(req, theme, "FRI")
    assert '"clueAvoid": [' in user and '"버스"' in user
    assert prompts.CLUE_AVOID_MATERIAL in prompts.DAY_CHECK_SYSTEM
    assert prompts.CLUE_AVOID_MATERIAL in prompts.MISSION_REVIEW_SYSTEM
    assert prompts.CLUE_AVOID_UNIQUE in prompts.DAY_CHECK_SYSTEM
    assert prompts.CLUE_AVOID_UNIQUE not in prompts.MISSION_REVIEW_SYSTEM
    # 11-30 wk3g4: 요일 검토가 작가의 허용 값 규칙과 반대로 판정해 줄거리를 통째로 다시 씀
    assert prompts.ALLOWED_FIT_RULE.strip() in prompts.DAY_CHECK_SYSTEM
    assert "둘 이상에 맞으면" not in prompts.CLUE_AVOID_UNIQUE


def test_mungchi_hands_in_scene_writers_only():
    """11-30 gift4: sceneNote '뭉치가 끈을 들고' → 미션 그림 MUNGCHI FAIL. 작가만(검토는 그림)."""
    rule = prompts.MUNGCHI_HANDS_SCENE
    assert rule in prompts.PLAN_SYSTEM and rule in prompts.DAY_SYSTEM
    for review in (
        prompts.DAY_CHECK_SYSTEM,
        prompts.FRAME_REVIEW_SYSTEM,
        prompts.MISSION_REVIEW_SYSTEM,
    ):
        assert rule not in review


def test_text_level_standard_days_allow_longer_material() -> None:
    """사용자 결정 2026-11-26: 문단·글 전체를 간추리거나 요약·고쳐 쓰는 성취기준 날만 지문 상한을
    늘림(r971-week3l·3m '자료가 두세 문장이라 간추리거나 고쳐 쓸 글이 없어 너무 쉬움'). 검사·고쳐
    쓰기(day_text_max)와 작가·요일 다시 쓰기 지시문이 같은 값을 씀."""
    assert checks.material_max_for(6, ["6국02-01"]) == 150
    assert checks.material_max_for(6, ["6국02-04"]) == 150  # 11-29 초5·6은 모든 날 150자
    assert checks.material_max_for(4, ["4국02-02"]) == 120
    theme = free_theme()
    theme["grade"] = 4
    theme["dayFrames"] = {"MON": {"codes": ["4국02-02"]}, "TUE": {"codes": ["4국02-04"]}}
    assert checks.text_max("MON.missionMaterial", theme) == 120
    assert checks.text_max("TUE.missionMaterial", theme) == 90
    body = request_body()
    body["missions"][1]["standards"][0] = {"code": "4국02-02", "statement": "중심 생각 간추리기"}
    req = ThemeDraftRequest.model_validate(body)
    assert "TUE(4국02-02)" in prompts.plan_user(req, [])
    assert "TUE(4국02-02)" not in prompts.plan_user(
        ThemeDraftRequest.model_validate(request_body()), []
    )


# ---------------------------------------------------------------- 2026-11-27 판정 두 갈래 뒤 설계
def test_wed_is_an_expression_day_for_every_writer_and_review() -> None:
    """사용자 결정 2026-11-27: 수요일은 표현 글(초3·4 다짐, 초5·6 느낀 점을 새 꼴로), 단서는
    미션에서 끌어내지 않음 — 작가·문제 고쳐 쓰기·요일 검토·흐름 기준이 같은 상수를 씀."""
    rule = prompts.WED_EXPRESS_RULE
    assert "다짐" in rule and "느낀 점" in rule and "시·소설·극" in rule
    assert rule in prompts.PLAN_SYSTEM
    assert rule.strip() in prompts.FOLLOW_RULE
    assert rule.strip() in prompts.DAY_CHECK_SYSTEM
    theme = free_theme()
    assert rule in prompts.fix_rules(theme, "WED.question")
    assert rule not in prompts.fix_rules(theme, "MON.question")
    assert prompts.CLUE_LINK_RULE in " ".join(prompts.fix_rules(theme, "WED.question"))
    assert "수학 날·새로 만들기 날 빼고" in prompts.PLAN_SYSTEM


def test_narration_mix_in_intro_and_between_recap_and_outro_story() -> None:
    """D1: 한 이야기 글 안에서 '-어'·'-다'가 섞이면 그 칸을 고침. 끝 이야기는 정리 뒤에 마무리
    장면을 코드가 붙이므로 정리와 다른 말투면 마무리 장면을 고침. 따옴표 속 말은 보지 않음."""
    theme = free_theme()
    theme["introStory"] = "보리가 사라졌다. 아이들은 공터로 달려갔어."
    assert codes(checks.narration_problems(theme)) == ["NARRATION_MIX intro"]
    theme["introStory"] = '보리가 사라졌다. 할머니가 "어디 갔을까?" 하고 물었다.'
    assert checks.narration_problems(theme) == []
    theme["outroRecap"] = "월요일 발자국은 젖어 있었다. 결국 보리는 텃밭에 있었다."
    theme["outroStory"] = "아이들은 텃밭으로 달려갔어. 보리가 꼬리를 흔들었어."
    assert codes(checks.narration_problems(theme)) == ["NARRATION_MIX outro"]
    assert "NARRATION_MIX outro" in codes(checks.check_theme(theme, 3))
    assert "outro" in checks.fix_targets(checks.narration_problems(theme))
    assert prompts.NARRATION_RULE in prompts.fix_rules(theme, "outro")
    assert prompts.NARRATION_RULE in prompts.fix_rules(theme, "outroRecap")
    # 정리 다시 맞추기는 뒤에 붙는 장면을 보고 말투를 맞춤(그 뒤 검사가 다시 돌지 않음)
    assert "보리가 꼬리를 흔들었어." in prompts.fix_user(theme, {"outroRecap": ["r"]})


def test_example_may_state_the_value_the_day_clue_reveals() -> None:
    """D2: 예시 답은 그날 단서가 알려 주는 값(clue_says)으로 결론을 밝힘 — 막으면 '그 기록에 나온
    것'처럼 돌려 말함(76개 중 36개). 후보 이름은 그대로 막음."""
    from app.config import get_settings
    from app.theme_draft.nodes.mission import example_avoid
    from tests.theme_draft.test_families_when_how import vehicle_theme

    theme = vehicle_theme()
    for d in theme["days"]:
        d["missionWay"] = checks.FREE
    req = MissionDraftRequest.model_validate(
        {**request_body()["missions"][4], "gradeMin": 4, "gradeMax": 4}
    )
    base = Draft.model_validate(mission_draft(DAY_TYPES["FRI"]).model_dump())
    s = get_settings()

    def named(answer: str) -> bool:
        d = base.model_copy(update={"example_answer": answer})
        got = checks.check_mission(
            theme, req, d, 4, s.theme_question_max_chars, s.followup_example_overlap_chars
        )
        return any(r.startswith("CANDIDATE_NAME") for r in got)

    assert checks.clue_says(checks.theme_day(theme, "FRI")) == ["교통카드"]
    assert not named("사진 속 손에 교통카드가 있어서 그 카드를 찍고 타는 것이라고 생각해요.")
    assert named("사진 속 손에 교통카드가 있어서 버스를 타고 왔다고 생각해요.")
    assert "교통카드" not in example_avoid(theme, "FRI")
    user = json.loads(prompts.example_fix_user(req, base, 4, ["r"], "c", ["버스"], ["교통카드"]))
    assert user["exampleMayUse"] == ["교통카드"] and user["clueAvoid"] == ["버스"]
    review = prompts.mission_review_user(req, base, 4, None, avoid=["버스"], may_use=["교통카드"])
    assert json.loads(review)["exampleMayUse"] == ["교통카드"]
    assert "exampleMayUse" in prompts.MISSION_REVIEW_SYSTEM
    assert "exampleMayUse" in prompts.EXAMPLE_FIX_SYSTEM
    # 처음 쓰는 미션 초안도 같은 값을 받음
    assert "교통카드" in prompts.free_story_text(theme, "FRI", 4).split("오늘 단서가 밝히는 값")[1]


def test_last_dialogue_line_does_not_say_problem() -> None:
    """D4: 마지막 줄 '이제 문제로 이어 가 볼까?'는 이야기 밖 말(3v·3w 338개 중 4개, 둘은 옛 규칙
    문구 '문제로 이어 가는 말'을 따라 씀). 작가·대화 다시 쓰기가 같은 상수를 씀."""
    assert "문제로 이어 가는 말" not in prompts.PLAN_SYSTEM
    assert prompts.LAST_LINE_RULE in prompts.PLAN_SYSTEM
    assert prompts.LAST_LINE_RULE in prompts.DIALOGUE_FREE_SYSTEM
    theme = free_theme()
    lines = [{"speaker": theme["characters"][0]["name"], "text": "여기 발자국이 있어!"}, {}]
    draft = Draft.model_validate(mission_draft(DAY_TYPES["MON"]).model_dump())

    def last_meta(text: str) -> bool:
        out = {"lines": [*lines[:-1], {"speaker": "뭉치", "text": text}]}
        return any(
            r.startswith("LAST_META")
            for r in checks.check_dialogue(theme, "MON", out, draft, 3, 12)
        )

    assert last_meta("이제 문제로 이어 가 볼까?")
    assert not last_meta("발자국을 같이 따라가 보자!")


def test_field_fix_sees_intro_and_the_day_scene() -> None:
    """D5: 칸 고쳐 쓰기가 이야기·그날 장면을 몰라 사람·물건을 새로 지어냄 — 시작 이야기와 그날
    장소·사람·장면·대화를 함께 줌."""
    theme = free_theme()
    mon = free_day_of(theme, "MON")
    mon["dialogue"] = [{"speaker": "뭉치", "text": "여기 발자국이 있어!"}]
    got = prompts.fix_user(theme, {"MON.clue": ["r"]})
    assert f"시작 이야기: {checks.intro_story(theme)}" in got
    assert f"- 장면: {mon['sceneNote']}" in got
    assert "- 대화: 뭉치: 여기 발자국이 있어!" in got


@pytest.mark.parametrize(
    ("second", "starts"),
    [
        ("흙 묻은 발자국을 따라가 보니 텃밭만 남았어요.", "흙 묻은 발자국을 따라가 보니 텃밭만"),
        ("흙 묻은 발자국을 따라가 보니 텃밭만 남았다.", None),  # 또 다르면 코드 정리
    ],
)
def test_recap_redo_matches_the_outro_story_register(second: str, starts: str | None) -> None:
    """D1(사용자 결정 2026-11-27): 정리 다시 맞추기 뒤로는 말투 검사가 다시 돌지 않음 — 다시 쓴
    정리가 마무리 장면('…있었어요.')과 말투가 다르면 정리만 한 번 더, 그래도 다르면 코드 정리."""
    from app.theme_draft.models import GeneratedWeek
    from app.theme_draft.nodes.plan import OUTRO_RECAP_TONE
    from tests.theme_draft.fixtures import day_check
    from tests.theme_draft.test_graph import fixes

    def check(n: int, d: str | None):
        return day_check({"FLOW": "FAIL"} if n == 1 and d == "WED" else {})

    recaps = ["흙 묻은 발자국을 따라가 보니 텃밭만 남았다.", second]

    def fix(n: int, d: str | None):
        return fixes(("outroRecap", recaps.pop(0) if recaps else second))

    gen = gen_llm(rewrite={"WED": {"clue": "내가 봤는데 보리는 꼬리를 흔들며 달려갔어."}}, fix=fix)
    plain = gen.handlers[GeneratedWeek]
    gen.handlers[GeneratedWeek] = lambda n, d: GeneratedWeek.model_validate(
        {**plain(n, d).model_dump(), "outroRecap": "예전 정리로 텃밭만 남았어요."}
    )
    response = run(gen, review_llm(check=check))
    assert response.failure is None and response.theme is not None
    assert OUTRO_RECAP_TONE in gen.users("GeneratedFixes")[-1]
    outro = response.theme.outro
    assert len(checks.narration_styles(outro)) == 1, outro
    if starts:
        assert outro.startswith(starts)
    else:  # 코드 정리(장면 말투 '-요'에 맞춤)
        assert "남았다" not in outro and outro.endswith("낮잠을 자고 있었어요.")


def test_code_recap_reads_narration_before_a_closing_quote() -> None:
    """저장 끝 이야기 721개 중 4개가 '…반갑게 말했다. “맞아!”'로 끝나 코드 정리가 '-어'로 맞춤."""
    theme = checks.fill_rules_out(valid_theme())
    theme["outroStory"] = "공방 주인이 반갑게 말했다. “맞아, 우리 공방에서 보낸 상자야!”"
    recap = checks.outro_recap(theme)
    assert recap.endswith("남았다.") and "빠졌어" not in recap


# ------------------------------------------------------------ r971-week3x 못 냄 고침(11-27)
def test_wed_gets_no_clue_and_reviews_know_the_wed_rule() -> None:
    """3x: 미션 검토가 수요일 규칙을 몰라 '단서를 받칠 자료가 없다'며 자료·단서를 고쳐 쓰게 해
    정답과
    어긋난 '창가'가 들어감(wk2g6), 6국03-03을 '남이 겪은 일'로 떨어뜨림(wk1g6), 맞히기 이야기에
    '찾아 줄게'(3테마). 수요일도 수학 날처럼 미션 단계에 단서를 주지 않고, 미션 검토·예시 답 고쳐
    쓰기가 같은 수요일 규칙을 씀."""
    from app.theme_draft.nodes.mission import day_clue

    theme = free_theme()
    assert day_clue(theme, "WED") is None and day_clue(theme, "THU") is None
    assert day_clue(theme, "MON")
    wed = prompts.free_story_text(theme, "WED", 3)
    assert "새로 만들기 날이라" in wed and "오늘 단서):" not in wed
    rule = prompts.WED_EXPRESS_RULE
    assert "'찾아 줄게'는 잃어버린 것을 찾는 이야기에서만" in rule
    # 11-29: '함께 조사한 일'로 두자 조사 소감으로 굳음 → 그날 사건 장면
    assert "6국03-03의 '체험한 일'은 학생이 이야기 속 아이와 함께 그날" in rule
    assert rule in prompts.MISSION_REVIEW_SYSTEM and rule in prompts.EXAMPLE_FIX_SYSTEM
    assert "큰 질문의 답을 어떻게 알아낼지" in prompts.THINK_ASK["CREATE"]
    assert "새로 만들기 날은 표현할 그날 사건 자료만" in " ".join(
        prompts.fix_rules(theme, "WED.missionMaterial")
    )


def test_material_must_be_solvable_from_text_for_every_writer_and_review() -> None:
    """3x: 값 낱말을 피하려고 '첫소리가 ㄷ·ㅂ·ㅃ 중 하나'(wk2g5), 깃털 구조 풀이(wk1g5)처럼 숨김.
    작가·자료 고쳐 쓰기·요일 검토·미션 검토가 같은 상수를 씀."""
    rule = prompts.MATERIAL_PLAIN_RULE
    assert "첫소리·받침 같은 글자 조각" in rule
    assert rule in prompts.PLAN_SYSTEM and rule in prompts.MISSION_REVIEW_SYSTEM
    assert rule.strip() in prompts.DAY_CHECK_SYSTEM
    assert rule in prompts.fix_rules(free_theme(), "MON.missionMaterial")
    assert "누구인지" in prompts.THINK_ASK["EVALUATE"]


def test_field_fix_knows_the_answer_side_facts_and_day_check_sees_clues() -> None:
    """3u·3x: 미션 단계 고쳐 쓰기가 정답을 몰라 정답과 어긋난 가게·자리를 지어냄(대화 맞춤 검토
    MATERIAL 3건 중 2건). 고쳐 쓰는 쪽에 정답과 정답의 특징 값을 주고, 요일 검토는 단서도 봄."""
    from tests.theme_draft.test_families_when_how import vehicle_theme

    theme = vehicle_theme()
    for d in theme["days"]:
        d["missionWay"] = checks.FREE
    got = prompts.fix_user(theme, {"MON.clue": ["r"]})
    assert "정답 버스 — " in got and "들고 온 것 교통카드" in got
    assert "자료 묘사와 단서(사건 단서 포함)가 정답의 특징 표" in prompts.DAY_CHECK_SYSTEM


def test_friend_note_is_banmal_to_the_end() -> None:
    """사용자 결정 2026-11-27(11-24 '편지도 해요체'를 바꿈): 친구를 '○○야,'로 부르는 쪽지는 끝까지
    반말 — 저장 예시 답 2,340개 중 친구 부르기로 시작 18개, 그중 14개가 해요체와 섞임(오탐 0)."""
    base = Draft.model_validate(mission_draft(DAY_TYPES["WED"]).model_dump())

    def reg(answer: str) -> list[str]:
        d = base.model_copy(update={"example_answer": answer, "hints": [], "guide": None})
        return [r.split(" ")[0] for r in checks.register_problems(d)]

    assert reg("선우야, 꼭 알아낼게. 화단부터 살펴볼 거야!") == []
    assert reg("선우야, 꼭 알아낼게. 화단부터 살펴볼게요.") == ["EXAMPLE_REGISTER"]
    assert reg("할아버지께, 꼭 알아낼게요. 화단부터 살펴볼게요.") == []
    assert reg("제목: 다짐\n선우야, 꼭 알아낼게!") == []
    assert reg("꼭 알아낼게. 화단부터 살펴볼 거야.") == ["EXAMPLE_REGISTER"]  # 부르지 않으면 해요체
    assert "이름을 불러 시작하고 끝까지 반말" in prompts.WED_EXPRESS_RULE
    assert "끝까지 반말로 쓴다" in prompts.free_story_text(free_theme(), "WED", 3)


def test_vocative_follows_batchim_in_example_and_question() -> None:
    """r971-week3y wk3g3: 규칙 문구 "'○○야,'" 때문에 '보민이야,'(맞는 말 '보민아,'). 저장 결과
    488테마에서 이 검사에 걸린 것은 그 2개뿐."""
    assert checks.vocative_problems(["보민", "선우"], "보민이야, 꼭 알아낼게!") == [
        "보민이야 → 보민아"
    ]
    assert checks.vocative_problems(["선우"], "선우아, 꼭 알아낼게!") == ["선우아 → 선우야"]
    assert checks.vocative_problems(["보민", "선우"], "보민아, 선우야! 같이 가자.") == []
    assert checks.vocative_problems(["보민"], "그 아이는 보민이야.") == []  # 부름말이 아님
    base = Draft.model_validate(mission_draft(DAY_TYPES["WED"]).model_dump())
    d = base.model_copy(
        update={"example_answer": "보민이야, 꼭 알아낼게!", "hints": [], "guide": None}
    )
    assert any("VOCATIVE" in r for r in checks.register_problems(d, ["보민"]))
    theme = free_theme()
    wed = free_day_of(theme, "WED")
    name = theme["characters"][0]["name"]
    wrong = name + ("야" if checks.has_batchim(name[-1]) else "아")
    wed["question"] = f"{wed['missionMaterial']} '{wrong},'로 시작해 쪽지를 써 보세요."
    assert "QUESTION_REGISTER WED" in codes(checks.check_theme(theme, 3))
    assert prompts.VOCATIVE_RULE in prompts.WED_EXPRESS_RULE
    assert prompts.VOCATIVE_RULE in prompts.free_story_text(free_theme(), "WED", 3)


def test_sound_child_does_not_retell_hearing_in_dialogue() -> None:
    """r971-week3l~3y: 소리 탐정 다시 쓴 대화에서만 아이가 '전해 들었어'를 끼움(저장 결과 47줄,
    작가 첫 대화 0줄). 대화·오늘 온 까닭 고쳐 쓰기에는 '다시 말하지 않음', 시작 이야기는 그대로."""
    from tests.theme_draft.test_families_sound import sound_theme

    theme = sound_theme()
    child = checks.first_speaker(theme)
    draft = Draft.model_validate(mission_draft(DAY_TYPES["TUE"]).model_dump())

    def heard(text: str, who: str = child) -> bool:
        lines = [{"speaker": who, "text": text}, {"speaker": "뭉치", "text": "같이 살펴보자!"}]
        got = checks.check_dialogue(theme, "TUE", {"lines": lines}, draft, 4, 12)
        return any(r.startswith("HEARD_AGAIN") for r in got)

    assert heard("난 직접 듣진 못했고, 집에서 전해 들었어.")
    assert not heard("녹음을 같이 들어 보자.")
    assert not heard("직접 듣진 못했구나.", "뭉치")  # 아이 줄만 봄
    assert "다시 말하지도 않는다" in prompts.child_known_rule(theme, in_dialogue=True)
    assert "'전해 들었어'·'이야기를 들었어'는 됨" in prompts.child_known_rule(theme)


def test_claim_is_not_made_by_someone_who_just_saw_the_counter_evidence() -> None:
    """r971-week3x·3y: 판단할 주장을 반대 근거를 방금 보거나 들은 사람이 함(억지 6건 중 5건, 3y는
    미션 단계 문제·자료 고쳐 쓰기에서 3건 생김 — 그 단계엔 규칙이 없었음). 출처 꼴은 주지 않고 나쁜
    경우 하나만 막는 상수를 작가·고쳐 쓰기·요일 검토·미션 검토·흐름 기준이 같이 씀."""
    rule = prompts.CLAIM_RULE
    assert "반대 근거를 방금 보거나 들은 사람" in rule and "소문" not in rule
    theme = free_theme()
    assert rule in prompts.PLAN_SYSTEM and rule in prompts.DAYS_FIX_SYSTEM
    assert rule in prompts.fix_rules(theme, "TUE.question")
    assert rule in prompts.fix_rules(theme, "TUE.missionMaterial")
    for system in (prompts.DAY_CHECK_SYSTEM, prompts.MISSION_REVIEW_SYSTEM, prompts.FOLLOW_RULE):
        assert rule.strip() in system


def test_clue_link_is_optional_everywhere() -> None:
    """사용자 결정 2026-11-24 '할 수 있는 건 하고 못 하면 넘기기'(11-27에야 지시문·검토에 넣음):
    성취기준 활동·생각 유형이 먼저, 결론이 자연스럽게 단서가 되면 잇고 억지가 필요하면 잇지 않음.
    r971-week3x·3y '자료가 단서를 못 받침' 미션 검토 MATERIAL FAIL 33번·요일 검토 CLUE 16번이 고쳐
    쓰기로 이어졌음 — 작가·고쳐 쓰기·요일 검토·미션 검토·흐름 기준이 같은 상수를 씀."""
    rule = prompts.CLUE_LINK_RULE
    assert "성취기준 활동과 생각 유형이 먼저" in rule and "잇지 않는다" in rule
    theme = free_theme()
    assert rule in prompts.PLAN_SYSTEM and rule in prompts.DAYS_FIX_SYSTEM
    assert rule in " ".join(prompts.fix_rules(theme, "MON.question"))
    assert rule.strip() in " ".join(prompts.fix_rules(theme, "MON.missionMaterial"))
    for system in (
        prompts.FOLLOW_RULE,
        prompts.DAY_CHECK_SYSTEM,
        prompts.MISSION_REVIEW_SYSTEM,
        prompts.REVIEW_SYSTEM,
    ):
        assert rule.strip() in system
    src = prompts.MISSION_REVIEW_SYSTEM + prompts.EXAMPLE_FIX_SYSTEM + prompts.PLAN_SYSTEM
    assert "닿아야 할 결론이다" not in src and "clue와 같은 쪽이다" not in src
    assert "어긋나지 않게" in prompts.free_story_text(theme, "MON", 3)


def test_mission_and_dialogue_rewrites_use_the_author_model() -> None:
    """사용자 결정 2026-11-27: 같은 입력 비교(저장 3x·3y, 같은 학생 눈 검토)에서 예시 답 결함
    luna 28 →
    terra 16, 대화 다시 쓰기 20 → 9 — 미션 초안·예시 답·미션 단계 칸 고쳐 쓰기·대화 다시 쓰기를 작가
    모델(theme_plan_model)로, 미션 후보는 1개."""
    import inspect

    from app.theme_draft import service
    from app.theme_draft.nodes import dialogue, mission

    assert mission.MISSION_CANDIDATES == 1
    assert "ctx.plan_llm.generate" in inspect.getsource(mission.fix_example)
    assert "llm=ctx.plan_llm" in inspect.getsource(mission.fix_checked)
    assert "ctx.plan_llm.generate" in inspect.getsource(dialogue.generate_dialogue)
    assert "plan_client(self._settings, self._llm, self._review_llm)" in inspect.getsource(
        service.ThemeDraftGraphRunner.run
    )
    assert "계산한 결과" in prompts.THINK_ASK["SOLVE"]  # 요일 검토 GRADE와 같게


def test_dialogue_does_not_defer_the_clue() -> None:
    """r971-week3z 수요일 9/12: 사람에게 단서를 묻고 뭉치가 '먼저 다짐을 적어 보자'로 미룸.
    대화를 쓰는 두 곳은 미루기를 막고, 단서 잇기 규칙은 대화에서 단서를 꺼내지 않게 함
    (검토 쪽 CLUE 항목에는 대화 흐름 문장을 넣지 않음)."""
    assert "듣기를 미루지 않는다" in prompts.LAST_LINE_RULE
    assert prompts.LAST_LINE_RULE in prompts.PLAN_SYSTEM
    assert prompts.LAST_LINE_RULE in prompts.DIALOGUE_FREE_SYSTEM
    # 11-29: 그 사람을 대화에 미리 내보내라는 괄호도 지움(할 말 없이 나와 끊김, r971-week4a 5건)
    assert "미리" not in prompts.CLUE_LINK_RULE


def test_shared_clue_value_may_be_said_in_that_day_material() -> None:
    """r971-week4a wk1g5 월: 정답 값 낱말 '깃털'을 막아 자료가 '가운데 줄 양옆에 가는 갈래'로 돌려
    쓴 지식 퀴즈가 됨(사용자 2026-11-29). 자유 요일은 그날 단서 값이 후보 둘 이상에게 있으면 그날
    자료·문제에 써도 됨(코드 검사·못 쓸 낱말 목록이 같은 함수). 한 후보만 가진 값도 그날은
    허용(11-29 '해바라기 꽃잎과 같은 빛깔'), 수학 날·다른 칸은 그대로."""
    from tests.theme_draft.test_families_when_how import vehicle_theme

    theme = vehicle_theme()
    for d in theme["days"]:
        d["missionWay"] = checks.FREE
    mon = checks.theme_day(theme, "MON")
    mon["condition"] = {"kind": "RULE", "feature": "들고 온 것", "allowed": ["헬멧"]}
    mon["clue"] = "삼촌 손에 헬멧이 있었어!"
    assert checks.testimony_ok(theme, "MON.missionMaterial") == ["헬멧"]  # 자전거·킥보드
    # 교통카드는 버스만 — 정답을 정하는 그날 단서 값이라 그날 자료에서는 허용
    assert checks.testimony_ok(theme, "FRI.missionMaterial") == ["교통카드"]
    assert checks.testimony_ok(theme, "MON.clue") == []
    thu = checks.theme_day(theme, "THU")
    thu["condition"] = {"kind": "RULE", "feature": "들고 온 것", "allowed": ["헬멧"]}
    thu["clue"] = "삼촌 손에 헬멧이 있었어!"
    assert checks.testimony_ok(theme, "THU.missionMaterial") == []  # 수학 날
    assert "깃털" in prompts.MATERIAL_PLAIN_RULE
    assert prompts.MATERIAL_PLAIN_RULE in prompts.PLAN_SYSTEM


def test_evaluate_ask_does_not_make_a_reply_to_someone() -> None:
    """3x·3y·3z '○○에게 답해요' 문제 10개 중 9개가 예시 답을 '○○의 생각은'처럼 제삼자로 써 어긋남 —
    따져 보기 묻는 말은 그 사람의 생각을 따지게 하고 그 사람에게 답하게 하지 않음."""
    ask = prompts.THINK_ASK["EVALUATE"]
    assert "에게도 답" not in ask and "왜 맞거나 맞지 않는지" in ask


def test_dialogue_is_a_real_exchange_and_line_count_matches_the_check() -> None:
    """사용자 2026-11-29 "애초에 대화 진행이 안되는거아니야??": 작가·대화 다시 쓰기가 같은 흐름 규칙
    (서로 묻고 답하며, 만나는 사람이 겪은 일·본 것을 이야기 — 값·결론은 자료로 남김)을 쓰고, 작가 줄
    수는 코드 검사 DIALOGUE_LINES와 같은 값(전에는 3~5줄이라 LINE_COUNT로 다시 쓴 것 4a·4c 16번)."""
    rule = prompts.DIALOGUE_FLOW_RULE
    assert rule in prompts.PLAN_SYSTEM and rule in prompts.DIALOGUE_FREE_SYSTEM
    assert prompts.DIALOGUE_RANGE == "2~6" and "대화 2~6줄" in prompts.PLAN_SYSTEM
    assert "3~5줄" not in prompts.PLAN_SYSTEM
    for system in (prompts.DIALOGUE_FREE_SYSTEM, prompts.DIALOGUE_SYSTEM):
        assert "25자" not in system and "한 줄에 한 가지" not in system


def test_clue_teller_does_not_call_a_new_person_every_day() -> None:
    """r971-week4c·4e: 사람이 나오는 날 120일 중 97일, 그중 새 사람 86일 — '그날 만난 사람·장면이
    단서를 알려 준다'가 날마다 새 증인을 부름(대화의 '○○ 보셨어요? 아니요' 되풀이 뿌리, 사용자
    2026-11-29). 단서 잇기 규칙·수요일 규칙·작가 증거 고르기가 앞서 만난 사람·찾은 것도 되게 함."""
    teller = "앞서 만난 사람도 됨"
    assert teller in prompts.CLUE_LINK_RULE and teller in prompts.WED_EXPRESS_RULE
    assert "그날 만난 사람·장면" not in prompts.CLUE_LINK_RULE + prompts.WED_EXPRESS_RULE
    assert "앞 요일에 나온 사람이어도 된다" in prompts.PLAN_SYSTEM


def test_source_knows_is_kept_not_announced() -> None:
    """r971-week4f: '정답을 모르는 까닭(자료에 드러나게 씀)' 때문에 사람이 나오는 날마다 '잠깐 봐서
    몰라요'가 자료·대화에 들어가 되풀이(사용자 2026-11-29 '가'). 요일 글 입력은 지키기만 하게."""
    from app.theme_draft.models import ThemeDraftRequest

    theme = free_theme()
    checks.theme_day(theme, "MON")["sourceKnows"] = "멀리서 잠깐 봄"
    user = prompts.day_user(ThemeDraftRequest.model_validate(request_body()), theme, "MON", [])
    assert "자료·대화에 밝히지 않아도 됨): 멀리서 잠깐 봄" in user
    assert "모르는 까닭(자료에 드러나게 씀)" not in user


def test_material_carries_the_activity_not_one_answer_line() -> None:
    """사용자 2026-11-29 "문제 따라쓰기": 자료가 답 한 줄만 담아 옮겨 적기가 됨. 길이는 그대로 두고
    작가·자료 고쳐 쓰기가 같은 문장(시키는 말의 활동을 실제로 하게), '한 번 읽고 알 만큼
    짧게'는 뺌."""
    theme = free_theme()
    rule = prompts.MATERIAL_ACTIVITY_RULE
    assert rule in prompts.PLAN_SYSTEM
    assert rule in " ".join(prompts.fix_rules(theme, "MON.missionMaterial"))
    assert "한 번 읽고 알 만큼 짧게" not in prompts.PLAN_SYSTEM


def test_reason_word_is_easy_in_student_text() -> None:
    """사용자 2026-11-13 "까닭 말고 이유로"(11-29 다시 짚음): 학생에게 나가는 미션 글의 '까닭'을
    조사와 함께 '이유'로(응답 조립 assemble이 씀)."""
    assert checks.easy_reason("그렇게 생각한 까닭을 써요.") == "그렇게 생각한 이유를 써요."
    assert checks.easy_reason("판단과 까닭과 근거") == "판단과 이유와 근거"
    assert checks.easy_reason("까닭은 짧아요. 까닭이 있어요.") == "이유는 짧아요. 이유가 있어요."
    assert checks.easy_reason("그것이 까닭이에요.") == "그것이 이유예요."
    assert checks.easy_reason(None) is None
    draft = Draft.model_validate(mission_draft("EVALUATE").model_dump())
    draft = draft.model_copy(update={"question": "판단하고 까닭을 써요.", "hints": ["까닭은?"]})
    easy = checks.easy_reason_draft(draft)
    assert easy.question == "판단하고 이유를 써요." and easy.hints == ["이유는?"]


def test_day_check_does_not_rewrite_for_next_day_link_and_quiz_asker_is_not_a_method() -> None:
    """r971-week4i: 요일 검토 CLUE '다음 날로 이어지지 않음' FAIL로 다시 쓴 요일이 다른 요일과
    어긋남(불 켜짐 ↔ 어두움, 보여 준 그림 ↔ 수거함, 4c·4i 다시 쓰기 81번 중 15번) — WARN으로(뼈대
    FRAME_LEADS는 그대로). 다짐 쪽지 '은우에게 물어서 알아낼게'는 맞히기 놀이를 깸 — 다짐 규칙(작가·
    칸 고쳐 쓰기·미션 예시 답·미션 검토·요일 검토가 같이 씀)에."""
    assert "다음 날 장소로 이어지지 않으면 FAIL이 아니라 WARN" in prompts.DAY_CHECK_SYSTEM
    rule = prompts.WED_EXPRESS_RULE
    assert "답을 아는 사람(퀴즈를 낸 사람·선물을 산 사람)에게 묻기, 상자·포장을 열어 보기" in rule
    # 11-29 4k: '묻기'를 막자 '파티 때 상자를 열어서'로 빠져나감, 자료에 방법 실마리가 없었음
    assert "알아낼 방법을 떠올릴 실마리" in rule
    for system in (prompts.PLAN_SYSTEM, prompts.MISSION_REVIEW_SYSTEM, prompts.DAY_CHECK_SYSTEM):
        assert rule.strip() in system


def test_too_easy_is_a_warning_and_mission_review_shares_judge_stance() -> None:
    """r971-week4j: 요일 검토 '너무 쉬움' FAIL로 다시 쓴 초6 금요일이 시작 이야기와 어긋남(사용자
    11-29 '쉬운 건 괜찮다' → WARN, 어려움·핵심 활동 없음은 그대로 FAIL). 미션 검토만 판정 눈높이가
    빠져 문제에 없는 조건을 상상해 FAIL → 초3 목요일 생성 실패 — 다른 검토와 같은 상수."""
    assert "너무 쉬운 것 — 답이 바로 보임 — 은 FAIL이 아니라 WARN" in prompts.DAY_CHECK_SYSTEM
    assert "핵심 활동이 문제에 실제로 담겼는가" in prompts.DAY_CHECK_SYSTEM
    for system in (
        prompts.MISSION_REVIEW_SYSTEM,
        prompts.DAY_CHECK_SYSTEM,
        prompts.FRAME_REVIEW_SYSTEM,
        prompts.DIALOGUE_FIT_SYSTEM,
    ):
        assert prompts.JUDGE_STANCE in system


def test_wed_scene_titles_example_conclusion_and_plain_names() -> None:
    """사용자 11-29 r971-week4l: 초5·6 수요일이 '함께 조사하며 느낀 점'(62개 중 46개)으로 사건과
    끊김,
    미션 제목이 활동 이름(화 12개 중 9개 '~을 따져 봐요'), 예시 답이 '확실하지 않다'로 끝나 단서와
    어긋남(4곳), 후보가 아닌 것도 '그 동물'·'그쪽'으로 돌려 부름(4곳), 엇나간 대답. 요구는 쓰는 쪽만
    — 검토가 읽으면 FAIL→다시 쓰기가 늚(11-29 어긋남 대부분이 다시 쓴 판)."""
    assert "함께 조사하며 겪은 일" not in prompts.WED_EXPRESS_RULE
    assert "그날 겪는 사건 장면" in prompts.WED_EXPRESS_RULE
    scene = prompts.WED_SCENE_RULE
    theme = free_theme()
    assert scene in prompts.PLAN_SYSTEM and scene in prompts.fix_rules(theme, "WED.question")
    assert scene not in prompts.fix_rules(theme, "MON.question")
    for review in (prompts.MISSION_REVIEW_SYSTEM, prompts.DAY_CHECK_SYSTEM, prompts.FOLLOW_RULE):
        assert scene not in review
    for day in ("MON", "TUE", "WED", "THU", "FRI"):
        assert prompts.MISSION_TITLE_RULE in prompts.free_story_text(theme, day, 5)
    tue = prompts.free_story_text(theme, "TUE", 5)
    assert prompts.EXAMPLE_CONCLUDE_RULE in tue and prompts.NAME_PLAIN_RULE in tue
    assert "'그 동물'·'그곳'처럼 쓴다" not in tue
    assert prompts.EXAMPLE_CONCLUDE_RULE in prompts.EXAMPLE_FIX_SYSTEM
    assert prompts.NAME_PLAIN_RULE in prompts.EXAMPLE_FIX_SYSTEM
    assert "그 물음에 먼저 답하고" in prompts.DIALOGUE_FLOW_RULE


def test_frame_does_not_rule_out_twice_with_one_feature_when_others_can() -> None:
    """같은 특징(꼬리)으로 두 날 빼면 정답만 가진 값을 숨기느라 '꼬리 깃이 바닥과 나란'처럼 돌려 씀
    (사용자 11-29). 표의 다른 특징으로 날마다 가를 수 있을 때만 뼈대 검사가 막음(요일 글 전)."""

    def frame(feats: list[str], cands: list[str]) -> dict:
        days, out = [], []
        for day, f, c in zip(("MON", "TUE", "FRI"), feats, cands, strict=True):
            out = [*out, c]
            days.append({"day": day, "rulesOut": out, "condition": {"kind": "RULE", "feature": f}})
        return {"storyType": "FOOTPRINT", "answer": "비둘기", "days": days}

    twice = frame(["꼬리 모양", "몸을 덮은 것", "꼬리 모양"], ["고양이", "너구리", "까치"])
    (reason,) = checks.feature_repeat(twice)
    assert reason.startswith("FRAME_FEATURE_REPEAT 같은 특징(꼬리 모양)")
    assert any(r.startswith("FRAME_FEATURE_REPEAT") for r in checks.frame_logic(twice))
    apart = frame(["발자국의 발톱", "몸을 덮은 것", "꼬리 모양"], ["고양이", "너구리", "까치"])
    assert checks.feature_repeat(apart) == []
    # 산토끼·너구리는 털·발 수가 같아 하루 하나씩 빼려면 꼬리를 또 써야 함 — 길이 없으니 막지 않음
    # (예전 검사는 차례를 안 보고 '가를 수 있음'이라 해 지킬 수 없는 예를 줌, 4p)
    forced = frame(["꼬리 모양", "몸을 덮은 것", "꼬리 모양"], ["산토끼", "너구리", "까치"])
    assert checks.feature_repeat(forced) == []
    # 새 셋이면 꼬리로만 갈림 — 다른 길이 없으니 막지 않음
    birds = frame(["몸을 덮은 것", "꼬리 모양", "꼬리 모양"], ["생쥐", "암탉", "까치"])
    assert checks.feature_repeat(birds) == []
    assert "FRAME_FEATURE_REPEAT" in prompts.PLAN_SYSTEM
    assert "꼬리가 몸통 뒤로 조금만 이어짐" not in prompts.PLAN_SYSTEM
    assert prompts.MATERIAL_KID_WORDS in prompts.PLAN_SYSTEM
    assert prompts.MATERIAL_KID_WORDS in prompts.fix_rules(free_theme(), "MON.missionMaterial")
    for review in (prompts.MISSION_REVIEW_SYSTEM, prompts.DAY_CHECK_SYSTEM):
        assert prompts.MATERIAL_KID_WORDS not in review


def test_seen_facts_are_written_plainly_and_asks_do_not_end_in_copying() -> None:
    """사용자 11-29 '글은 쉽게, 생각은 물음에서': '답이 글에 그대로 있으면 안 됨'이 눈·귀로 아는
    값을 숨기게 해 '깃대와 깃줄'처럼 돌려 씀(4m). 쓰는 쪽은 본 사실을 그대로·옮겨 적기 물음
    금지, 검토는 본 사실 낱말을 FAIL로 보지 않고 이유·결론까지 있어 옮기기로 끝날 때만(검토가
    요구를 읽어 다시 쓰기가 늘지 않게 예시는 넣지 않음)."""
    theme = free_theme()
    assert prompts.FACT_PLAIN_RULE in prompts.PLAN_SYSTEM
    assert prompts.FACT_PLAIN_RULE in prompts.fix_rules(theme, "MON.missionMaterial")
    assert any(prompts.COPY_ASK_RULE in r for r in prompts.fix_rules(theme, "MON.question"))
    assert "읽기만 하면 단서가 나오면 안 됨" not in prompts.PLAN_SYSTEM
    assert "답이 자료에 그대로 적혀 있지 않은가" not in prompts.DAY_CHECK_SYSTEM
    assert "본 사실 낱말이 자료에 그대로 있는 것은 FAIL이 아님" in prompts.DAY_CHECK_SYSTEM
    assert "본 사실을 아이 말로 그대로 쓴 것은 억지가 아님" in prompts.FOLLOW_RULE.replace("\n", "")
    for review in (prompts.DAY_CHECK_SYSTEM, prompts.FOLLOW_RULE, prompts.MISSION_REVIEW_SYSTEM):
        assert prompts.COPY_ASK_RULE.strip() not in review


def test_feature_repeat_works_on_the_frame_before_rules_out_is_filled() -> None:
    """r971-week4n: 뼈대 검사 때는 rulesOut이 비어 있어(plan_theme이 뒤에 채움) 꼬리 두 번이
    통과함 — 특징 표·조건으로 직접 계산."""
    tails = {"까치": "긴 꼬리", "고양이": "가는 꼬리", "너구리": "굵은 꼬리", "비둘기": "넓은 꼬리"}
    bodies = {"까치": "깃털", "고양이": "부드러운 털", "너구리": "부드러운 털", "비둘기": "깃털"}

    def table(name: str, vals: dict[str, str]) -> dict:
        return {"name": name, "values": [{"candidate": c, "value": v} for c, v in vals.items()]}

    def rule(day: str, feature: str, allowed: list[str]) -> dict:
        return {"day": day, "condition": {"kind": "RULE", "feature": feature, "allowed": allowed}}

    frame = {
        "storyType": "FOOTPRINT",
        "answer": "비둘기",
        "candidates": list(tails),
        "features": [table("꼬리 모양", tails), table("몸을 덮은 것", bodies)],
        "days": [
            rule("MON", "꼬리 모양", ["긴 꼬리", "굵은 꼬리", "넓은 꼬리"]),
            rule("TUE", "몸을 덮은 것", ["깃털"]),
            {"day": "WED", "condition": {"kind": "STORY"}},
            {"day": "THU", "condition": {"kind": "STORY"}},
            rule("FRI", "꼬리 모양", ["넓은 꼬리"]),
        ],
    }
    assert not any(d.get("rulesOut") for d in frame["days"])
    (reason,) = checks.feature_repeat(frame)
    assert "고양이 → 발자국의 발톱" in reason and "까치 → 꼬리 모양" in reason


def test_wed_example_writer_knows_the_promise_rule_and_story_bans() -> None:
    """r971-week4n wk3g3: 수요일 예시 답을 처음 쓰는 미션 채우기에만 다짐 규칙이 없어 '상자를
    흔들어 볼게'(쪽지 '흔들지 마세요'). 4n wk2g5: 울림 풀이를 막자 음절 세기로 빠져나감 — 보고
    듣는 대로."""
    theme = free_theme()
    assert prompts.WED_EXPRESS_RULE in prompts.free_story_text(theme, "WED", 3)
    assert prompts.WED_EXPRESS_RULE not in prompts.free_story_text(theme, "MON", 3)
    assert "이야기 속에서 하지 말라고 한 일" in prompts.WED_EXPRESS_RULE
    assert "귀에 들리는 대로" in prompts.MATERIAL_KID_WORDS
    assert "음절 세기" in prompts.MATERIAL_KID_WORDS


def test_recap_redo_is_checked_and_gift_box_opens_on_saturday() -> None:
    """4m·4n 끝 이야기 지적 5테마가 모두 요일을 다시 쓴 테마 — 다시 맞춘 정리를 아무도 안 봄. 설계
    검토 STORY_FIT 중 정리를 짚은 것만 받아 정리만 고침. 선물 쪽지 '토요일에 열어 보세요'(4l·4m·4n
    wk3g3 세 번 연속 금요일 뒤 바로 엶)."""
    from app.theme_draft.nodes.plan import recap_fit_reasons

    reasons = [
        "FRAME_REVIEW STORY_FIT 끝 이야기 정리가 사진 두 장에 자국이 있다고 바꿔 말함",
        "FRAME_REVIEW STORY_FIT 시작 이야기가 정답을 암시함",
        "FRAME_REVIEW SOURCE MON 증거 준 사람이 정답을 앎",
    ]
    assert recap_fit_reasons(reasons) == [reasons[0]]
    assert families.STORY_TYPES["GIFT"].outro_rule.startswith("토요일이 되어 쪽지대로")


def test_code_assigns_features_hearing_last_and_writer_rules_from_all_past_defects() -> None:
    """사용자 11-30 예측 수정(3z~4o 학생 눈 185개를 원인별로 묶음): 코드가 후보마다 뺄 특징을 정하고
    들은 소리는 마지막(4o '부우웅…릉'), 일부만 본 목격도 특징·대상·때는 드러나게(39번), 분석 날 '그
    까닭'(4번), 수학 조건·'손수레의 무게'(9번), 대화(42번), 단서 '동물은 넓은 꼬리였어'(19/60). 모두
    쓰는 쪽만 — 검토가 읽으면 FAIL→다시 쓰기가 늚."""
    vehicles = families.STORY_TYPES["VEHICLE"].facts
    assert vehicles is not None
    order = vehicles.elimination_plan("버스", ["기차", "자전거", "경운기"])
    # 들은 소리는 쓰면 마지막(함께 온 사람을 더한 뒤로는 소리 없이도 뺄 수 있음, 11-30)
    assert order and not any(f in families.HEARD_FEATURES for f, _, _ in order[:-1])
    assert len({f for f, _, _ in order}) == 3
    frame = {
        "storyType": "VEHICLE",
        "answer": "버스",
        "candidates": ["기차", "자전거", "버스", "경운기"],
        "days": [
            {
                "day": "MON",
                "rulesOut": ["기차"],
                "condition": {"kind": "RULE", "feature": "들린 소리"},
            },
            {"day": "TUE", "rulesOut": ["기차", "자전거"], "condition": {"feature": "들고 온 것"}},
            {
                "day": "FRI",
                "rulesOut": ["기차", "자전거", "경운기"],
                "condition": {"feature": "도착한 곳 바퀴 자국"},
            },
        ],
    }
    assert any(r.startswith("FRAME_HEARD_EARLY MON") for r in checks.feature_repeat(frame))
    assert "꼬리를 가졌어" in prompts.CLUE_VALUE_PLAIN
    assert "그렇게 판단한 근거" in prompts.THINK_ASK["ANALYZE"]
    theme = free_theme()
    for rule in (prompts.SIGHT_ENOUGH_RULE, prompts.MATH_SETUP_RULE):
        assert rule in prompts.PLAN_SYSTEM
        for review in (
            prompts.DAY_CHECK_SYSTEM,
            prompts.MISSION_REVIEW_SYSTEM,
            prompts.FOLLOW_RULE,
        ):
            assert rule not in review
    assert prompts.SIGHT_ENOUGH_RULE in prompts.fix_rules(theme, "MON.missionMaterial")
    assert prompts.MATH_SETUP_RULE in prompts.fix_rules(theme, "THU.question")
    assert "처음 나오는 사람·물건·장소" in prompts.DIALOGUE_FLOW_RULE


def test_gift_box_opened_without_saying_the_note_day_is_fixed_in_the_outro() -> None:
    """4l·4m·4n·small4p wk3g3: 쪽지 '토요일에 열어 보세요'인데 끝 이야기가 토요일 말 없이 상자를
    엶 — 끝 이야기 규칙만으로는 빠뜨려 코드 검사로 마무리 장면만 고쳐 씀(저장 420테마 중 그 테마만
    걸림)."""
    theme = {
        "intro": "쪽지에는 '토요일에 열어 보세요'라고 적혀 있었어.",
        "outro": "건우가 상자를 열었어.",
    }
    assert checks.open_before_day(theme) == "토요일"
    reason = f"OPEN_DAY outro {checks.open_before_day(theme)}"
    assert checks.fix_targets([reason]) == {"outro": [reason]}
    theme["outro"] = "토요일이 되자 건우가 상자를 열었어."
    assert checks.open_before_day(theme) == ""
    assert checks.open_before_day({"intro": "상자가 왔어.", "outro": "상자를 열었어."}) == ""


def test_claims_keep_what_was_learned_and_material_narration_is_not_banmal() -> None:
    """small4p wk1g5: 깃털을 본 다음 날 '네 발일 것' 짐작, 4k~4o 바탕 글 반말('130cm야') — 쓰는
    쪽만."""
    theme = free_theme()
    for rule in (prompts.CLAIM_KNOWN_RULE, prompts.MATERIAL_VOICE_RULE):
        assert rule in prompts.PLAN_SYSTEM
        assert rule in prompts.fix_rules(theme, "TUE.question")
        for review in (
            prompts.DAY_CHECK_SYSTEM,
            prompts.MISSION_REVIEW_SYSTEM,
            prompts.FOLLOW_RULE,
        ):
            assert rule not in review


def test_story_clue_is_about_the_big_question_event_on_the_writer_side_only() -> None:
    """사용자 11-30 '밭길의 모습을 마음에 담는 게 말이 돼?'(4q wk2g5 수 '할머니는 밭고랑 곁을
    걸었어'): 사건 단서는 큰 질문의 그 일(탈것은 온 사람이 도착한 일). 작가·뼈대·사건 단서 고쳐
    쓰기가
    같은 상수를 쓰고 검토는 읽지 않음(다시 쓰기·'정답 뒷받침 안 함' 오판). 고쳐 쓰기의 '창틀' 예시는
    11-26 작가 쪽에서만 빼고 남아 있던 것."""
    rule = prompts.STORY_POINT_RULE
    assert rule in prompts.PLAN_SYSTEM and rule in prompts.FRAME_SYSTEM
    theme = copy.deepcopy(free_theme())
    wed = next(d for d in theme["days"] if d["day"] == "WED")
    wed["condition"] = {"kind": "STORY", "feature": "", "allowed": []}
    fix = "\n".join(prompts.fix_rules(theme, "WED.clue"))
    assert rule in fix and "창틀" not in fix
    for review in (
        prompts.DAY_CHECK_SYSTEM,
        prompts.FRAME_REVIEW_SYSTEM,
        prompts.MISSION_REVIEW_SYSTEM,
    ):
        assert rule not in review
    vehicle = families.STORY_TYPES["VEHICLE"].rules
    assert "온 사람이 탈것에서 내린 곳·때만" in vehicle
    assert "내린 뒤 걷거나 무엇을 한 일은 사건 단서가 아님" in vehicle
    # r971-week4r 목 '8/2개': 나눠떨어지는 분수 답은 테마 미션 검사가 막음(미션 API는 그대로)
    for answer, caught in (("8/2", True), ("3/4", False), ("4", False), ("17/12", False)):
        m = checks.UNREDUCED.fullmatch(answer)
        assert bool(m and int(m[1]) % int(m[2]) == 0) is caught
    assert "한 탈것을 가리키는 곳은 쓰지 않음" in vehicle
