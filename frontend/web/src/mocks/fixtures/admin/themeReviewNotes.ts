/** 초안 검수 메모 화면 확인용 가상 경고 13개(ai warnings 원문 모양 그대로, 5학년 「연못에 남은 작은 실마리」 화면과 같은 구성) */
export const REVIEW_NOTES_DRAFT_ID = 'mock-review-notes'
export const reviewNotesWarnings = [
  { stage: 'MISSION', item: 'THU', reason: 'MISSION_REVIEW EXAMPLE_COMPLETE 판단과 다른 의견에 대한 답은 들어 있습니다. 다만 쉼터 바닥이라는 장소는 돌이 아니라는 별도의 까닭으로 보기 어려워, 나뭇결과 나무 판자를 서로 다른 두 까닭으로 인정할지 확인이 필요합니다.' },
  { stage: 'IMAGE', item: 'INTRO1', reason: 'TEXT 안내원의 종이에 읽을 수 없는 짧은 물결선이 보인다.' },
  { stage: 'IMAGE', item: 'MON', reason: 'SCENE_FIT 다리 난간 곁에 소율과 뭉치와 구슬이 보이지만 뭉치는 구슬보다 정면을 향하고 있습니다.' },
  { stage: 'IMAGE', item: 'INTRO2', reason: 'SCENE_FIT 숲길과 천, 갈대는 보이지만 소율과 뭉치가 나란히 카메라를 보고 있다.' },
  { stage: 'IMAGE', item: 'WED', reason: 'SCENE_FIT 수련 연못 옆 의자 곁에서 소율이 관찰 도구를 들고 있지만, 도구가 의자 위에 놓인 모습은 보이지 않는다.' },
  { stage: 'IMAGE', item: 'OUTRO2', reason: 'FLOW 같은 쉼터와 돋보기를 든 상태는 이어지지만 앞 컷과 돋보기의 형태가 다르다.' },
  { stage: 'IMAGE', item: 'FRI', reason: 'SCENE_FIT 수련 쉼터에서 소율이 돋보기를 들고 뭉치를 향하지만 뭉치는 정면을 향해 있어 서로 마주 보는 구도는 다소 애매합니다.' },
  { stage: 'VIDEO', item: 'INTRO3', reason: '안전한 영상으로 대신함: 시도1 CONTINUITY 마지막 장면에서 양쪽 남자아이가 걸어가 화면 밖으로 사라진다.' },
  { stage: 'VIDEO', item: 'INTRO2', reason: 'MUNGCHI 달리는 동안 앞의 동그란 손이 팔처럼 움직이고 옷의 나뭇잎 배지가 달라진다.' },
  { stage: 'VIDEO', item: 'INTRO4', reason: 'MUNGCHI 뭉치의 짧은 팔이 달리는 동안 들리고 몸과 이어져 보인다.' },
  { stage: 'VIDEO', item: 'OUTRO1', reason: 'MUNGCHI 뭉치의 앞쪽 동그란 손이 옆으로 길게 들리지만 모자와 옷은 유지된다.' },
  { stage: 'VIDEO', item: 'OUTRO3', reason: 'MUNGCHI 뭉치가 몸 앞의 팔을 옆으로 들고 흰 발이 보인다.' },
  { stage: 'VIDEO', item: 'OUTRO1', reason: '안전한 영상으로 대신함: 시도1 MUNGCHI 뭉치가 기준 장면과 영상 초반보다 후반에 눈에 띄게 커진다.' },
]
