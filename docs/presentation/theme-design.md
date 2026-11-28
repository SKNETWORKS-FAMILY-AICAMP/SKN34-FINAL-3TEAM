# 최종 발표 슬라이드 테마 디자인

최종 발표 PPT(`final-presentation.pptx`)에 쓰는 색·글꼴·모양 기준. 값은 모두 프론트 CSS 원본에서 가져옴. 화면 색을 바꾸면 이 문서와 `build_deck.js`의 `TOKENS`를 함께 고침.

- 기본 틀: 학생 화면 "맑은 하늘"
- 학부모·관리자 화면을 소개하는 슬라이드만 해당 화면의 테마 사용
- 결정 기록: `docs/report/frontend.md` 11절(학부모 `achromatic-ledger`), 26절 표 "디자인 기준"(학생 색·글꼴), "화면 테마 그림 (#648)" 절(테마별 틀 색·두께)

## 1. 학생 — 맑은 하늘 (기본)

원본: `frontend/web/src/presentation/student/world/student-world.css` 6~25행

| 역할 | 변수 | 값 | 슬라이드 사용처 |
|---|---|---|---|
| 바깥 틀 | `--sk-frame` | `#3EAFED` | 슬라이드 배경(흰 종이 바깥) |
| 종이 | `--sk-paper` | `#FFFFFF` | 본문 영역 |
| 글자 | `--sk-ink` | `#0F3B36` | 제목·본문 |
| 보조 글자 | `--sk-sub` | `#3F5A66` | 설명·캡션 |
| 강조 | `--sk-accent` | `#FF8A1F` | 강조 칩·버튼 모양·핵심 수치 바탕 |
| 노랑 | `--sk-yellow` | `#FFD84D` | 보조 강조(밑바탕·스티커) |
| 선 | `--sk-line` | `#1F4E6B` | 카드·이미지 테두리 2px |
| 옅은 바탕 | `--sk-soft` | `#EEF7FF` | 카드 안쪽 바탕·표 머리 |
| 그림자 | `--sk-shadow` | `0 4px 0 rgb(31 78 107 / .18)` | 카드 아래 번지지 않는 그림자 |

- 글꼴: 제목 Black Han Sans, 본문 Gowun Dodum, 손글씨 느낌 Gowun Batang(`--st-hand`), 대체 Malgun Gothic
- 대비 규칙: 주황 `#FF8A1F` 위 글자는 진한 색 `#0F3B36`(5.2:1). 흰 글자는 2.3:1로 미달이라 사용 금지
- 틀 위에는 글자를 두지 않음(틀 색은 대비 기준 대상 아님)
- 테마별 틀 색(장 구분 등 변화가 필요할 때만): 호수 `#3EAFED`, 숲 `#6DBF5A`, 공장 `#8FA8CC`, 우주 `#A47BEA`, 바닷속 `#1BBBD4`
- 모서리: 주로 12px, 다음 16px, 버튼은 알약형(999px)

## 2. 학부모 — achromatic-ledger

원본: `frontend/web/src/presentation/common/workspace-parent.css` 6~8행

| 역할 | 변수 | 값 |
|---|---|---|
| 바탕 | `--pd-bg` | `#F7F8F9` |
| 패널 | `--pd-panel` | `#FFFFFF` |
| 선 | `--pd-line` / `--pd-line-soft` | `#E3E6E8` / `#EEF0F1` |
| 글자 | `--pd-ink` | `#202629` |
| 보조 글자 | `--pd-muted` | `#596268` |
| 강조 | `--pd-accent` | `#2F7A4F` |
| 강조 글자 | `--pd-accent-ink` | `#245D3D` |
| 강조 바탕 | `--pd-accent-soft` | `#EDF4EF` |

- 글꼴: IBM Plex Sans KR(400·500·600·700), 대체 Malgun Gothic
- 모양: 무채색 바탕에 1px 선, 모서리 8px, 그림자 없음. 색은 강조 초록 한 가지만

## 3. 관리자 — 작업대

원본: `frontend/web/src/presentation/admin/admin-design.css` 288~290행, 공통 기반 `frontend/web/src/presentation/classroom.css` 122~132행

| 역할 | 변수 | 값 |
|---|---|---|
| 바탕 | `--cj-bg` | `#F3F5F7` |
| 사이드바 | (직접 값) | `#16332F`, 글자 `#D9E5E0` |
| 강조 | `--cj-accent` | `#16766B` |
| 강조 진하게 | `--cj-accent-dark` | `#0C574F` |
| 글자 | `--cj-ink` | `#38403D` |
| 보조 글자 | `--cj-muted` | `#727A75` |
| 선 | `--cj-line` | `#E1E5DF` |

- 글꼴: Noto Sans KR, 대체 Arial·Malgun Gothic
- 모양: 어두운 사이드바 + 밝은 작업면, 모서리 8px

## 4. 슬라이드 규격

| 항목 | 값 |
|---|---|
| 크기 | 16:9 와이드(13.333 × 7.5in) |
| 바깥 틀 두께 | 0.32in (화면 44px를 1440px 폭 기준으로 환산한 비율) |
| 종이 모서리 | 0.16in |
| 종이 안 여백 | 0.5in 이상 |
| 블록 사이 간격 | 0.3in 고정 |
| 카드 | 흰 바탕 + `#1F4E6B` 1.5pt 선 + 모서리 0.12in + 아래 4px 그림자(번짐 0, 18%) |
| 이미지 프레임 | 카드와 같은 선·모서리, 원본 비율 유지 |
| 제목 | Black Han Sans 34pt, `#0F3B36`, 왼쪽 정렬 |
| 소제목 | Black Han Sans 20pt |
| 본문 | Gowun Dodum 16pt (최소 14pt) |
| 캡션 | Gowun Dodum 11pt, `#3F5A66` |
| 핵심 수치 | Black Han Sans 54pt |

- Black Han Sans·Gowun Dodum은 굵기가 하나뿐이라 굵게(B) 지정 금지(가짜 굵기로 번짐)
- 제목 밑줄·가장자리 색 띠 금지. 강조는 주황 알약 칩, 노랑 밑바탕, 카드로만 표현
- 본문은 왼쪽 정렬, 가운데 정렬은 표지·장 구분 제목만

## 5. 레이아웃

`build_deck.js`가 PowerPoint 레이아웃 6종과 구성 샘플 9장 생성. 발표 내용·목차는 넣지 않음(샘플 글자는 모두 "예시").

| 레이아웃 | 용도 | 배경 |
|---|---|---|
| `COVER` | 표지: 제목·부제 자리 | 학생 틀 |
| `SECTION` | 장 구분: 장 제목·설명 자리 | 학생 틀 |
| `CONTENT` | 일반 본문: 제목 자리 + 쪽 번호 + 작은 로고 | 학생 틀 |
| `SCREEN_PARENT` | 학부모 화면 소개 | 학부모 바탕 `#F7F8F9` + 1px 선 패널 |
| `SCREEN_ADMIN` | 관리자 화면 소개 | 관리자 사이드바 색 `#16332F` 틀 + `#F3F5F7` 종이 |
| `CLOSING` | 마무리: 가운데 제목 | 학생 틀 |

| 샘플 | 레이아웃 | 구성 |
|---|---|---|
| 1 표지 | `COVER` | 로고 + 제목 + 부제 + 주황 칩 + 우리 집 그림 카드 |
| 2 장 구분 | `SECTION` | 번호 칩 + 장 제목 + 토끼 |
| 3 본문·이미지 | `CONTENT` | 소제목·글머리표 + 노랑 강조 상자 + 그림 카드 |
| 4 핵심 수치 | `CONTENT` | 수치 카드 3칸(칩·큰 숫자·설명) |
| 5 차트·해설 | `CONTENT` | PowerPoint 기본 막대 차트 카드 + 옅은 바탕 해설 카드 |
| 6 학생 화면 | `CONTENT` | 화면 캡처 카드 + 번호 요점 3개(주황 원·진한 숫자) |
| 7 학부모 화면 | `SCREEN_PARENT` | 같은 구성, IBM Plex Sans KR·초록 원 |
| 8 관리자 화면 | `SCREEN_ADMIN` | 같은 구성, Noto Sans KR·청록 원 |
| 9 마무리 | `CLOSING` | 토끼 + 가운데 제목 |

- 새 슬라이드는 샘플을 복제하거나 같은 레이아웃으로 추가. 본문 슬라이드는 `CONTENT` 위에 카드·그림을 얹는 방식
- 토끼 그림(`rabbit-turn-v3.png`)은 4×4 동작 모음이라 한 칸만 잘라 사용

## 6. 차트 색

`dataviz` 스킬 검증기(`validate_palette.js --mode light`, 흰 바탕)로 확인한 순서 고정 팔레트. 학생 테마 색에서 출발해 밝기·색약 구분 기준에 맞춤.

| 순서 | 값 | 출처 |
|---|---|---|
| 1 | `#2B86C9` | 틀 하늘색을 진하게 |
| 2 | `#FF8A1F` | 강조 주황 그대로 |
| 3 | `#8E62D9` | 우주 틀 색을 진하게 |
| 4 | `#4FA83D` | 숲 틀 색을 진하게 |

- 결과: 밝기·채도·색약 구분·일반 구분 통과. 주황·초록은 흰 바탕 대비 3:1 미만이라 값 표시(데이터 레이블) 필수
- 순서를 바꾸면 주황·초록이 이웃해 적색약 구분 실패(ΔE 1.8)
- 축·격자: 글자 `#3F5A66`, 격자 `#E3E6E8`, 계열 1개면 범례 숨김, 이중 축 금지
- 남청 `#1F4E6B`는 채도 부족으로 차트 계열 색에서 제외(선·글자 전용)

## 7. 이미지 자료

| 자료 | 경로 | 비고 |
|---|---|---|
| 로고 | `frontend/web/public/brand-idea-transparent.png` | 2070×760, 투명 배경 |
| 우리 집 그림 | `frontend/web/public/student-assets/home/{lake,forest,factory,space,sea}.jpg` | 1280×1024 |
| 토끼 캐릭터 | `frontend/web/public/landing/rabbit-*.png` | 1254×1254, 투명 배경 |
| 현재 학생·학부모 화면 | `docs/report/evidence/issue803-kind-20261119/*.jpg` | 800×600, 맑은 하늘 적용 후 캡처 |
| 관리자 화면 | `docs/assets/readme/admin.png` | 2026-11-06 캡처 |
| 구조도 | `docs/outputs/architecture/*.png`, `docs/assets/readme/erd-overview.png` | |

- `docs/assets/readme/student.png`(2026-11-06)는 맑은 하늘 이전 화면이라 학생 화면 소개에 쓰지 않음. 해상도 높은 최신 캡처가 필요하면 실행 중인 앱에서 다시 캡처

## 8. 만들기·확인

```bash
# 1회 준비 (저장소 밖 임시 폴더, 프로젝트 의존성에 넣지 않음)
npm install pptxgenjs
# 생성 (NODE_PATH = 위 폴더의 node_modules, 출력 경로 생략 시 docs/presentation/final-presentation.pptx)
NODE_PATH=<임시폴더>/node_modules node docs/presentation/build_deck.js [출력경로]
```

- 발표 본문(스토리보드 S01~S49): `node docs/presentation/build_presentation.js [출력경로]` → 기본 출력 `docs/presentation/presentation.pptx`. 색·마스터·조각 함수는 `deck_theme.js`를 `build_deck.js`와 함께 씀. 아직 없는 캡처·그림은 점선 "자리" 상자, 말할 요점은 발표자 노트, 한글은 어절 단위 줄바꿈
- 생성 스크립트는 테마 색과 한글 테마 글꼴(ea·Hang)도 함께 고침. pptxgenjs만으로는 한글이 맑은 고딕으로 표시됨
- 폰트 Black Han Sans·Gowun Dodum·IBM Plex Sans KR(Google Fonts, OFL)을 PC에 설치한 뒤 PowerPoint에서 "파일에 글꼴 포함"으로 저장. 저장된 `final-presentation.pptx`는 4종(Black Han Sans·Gowun Dodum·IBM Plex Sans KR·Noto Sans KR) 포함 상태라 폰트 없는 PC에서도 같은 모양 유지
- 스크립트로 다시 만들면 글꼴 포함이 빠지므로 PowerPoint에서 다시 저장 필요
- 확인: PowerPoint로 슬라이드를 PNG로 내보내 글자 넘침·폰트 대체·대비 확인
