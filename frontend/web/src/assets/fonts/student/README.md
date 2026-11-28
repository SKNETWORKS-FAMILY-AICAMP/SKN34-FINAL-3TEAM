# 학생 화면 글꼴 (#1095)

학생 화면(`/student/…`)에서만 쓰는 글꼴입니다. CSS `@font-face`의 `url()`로 불러오며, 빌드할 때 파일 이름에 해시가 붙습니다.

| 파일 | 크기(B) | SHA-256 | 원본 | 라이선스 |
|---|---|---|---|---|
| `SagoRound-Regular.woff2` | 178,128 | `c5d12daa8079637711a2d6b8c633e7c894dcb6f36eacf7f7140f31473fcc434d` | 나눔스퀘어라운드 `NanumSquareRoundR.ttf` | `OFL-NanumSquareRound.txt` |
| `SagoRound-Bold.woff2` | 164,584 | `5a59995fd649f787cd33072b6908c74d627035be9784fbd41a31fba478525999` | 나눔스퀘어라운드 `NanumSquareRoundB.ttf` | `OFL-NanumSquareRound.txt` |
| `SagoRound-ExtraBold.woff2` | 159,436 | `64c38151510b2c30f49fc6c047c78496c8c36cbdf88959fb84c0bfe0ad23b3c9` | 나눔스퀘어라운드 `NanumSquareRoundEB.ttf` | `OFL-NanumSquareRound.txt` |
| `BlackHanSans-Regular.woff2` | 169,160 | `aea6e8f0b595b4c5423a5d2ac0003c17ff36ecc4232277deef587ec37847fc07` | Black Han Sans `BlackHanSans-Regular.ttf` | `OFL-BlackHanSans.txt` |

## SagoRound는 수정본입니다

SagoRound는 NanumSquareRound를 부분 집합으로 줄이고 이름을 바꾼 수정본(OFL의 Modified Version)입니다.
NanumSquareRound는 OFL Reserved Font Name이라서, 수정본의 파일 안 이름에 쓸 수 없습니다.

- name 표 1·2·3·4·6·16·17번: `SagoRound`(Regular / Bold / ExtraBold)로 바꿈
- name 표 7번(상표, "NanumSquareRound… is a registered trademark of NAVER Coporation"): 지움
- name 표 0번(저작권)·13·14번(라이선스): 원본 그대로
- 다른 언어(한국어 등) 이름 줄은 부분 집합을 만들 때 빠짐(fonttools 기본값: 영어 0x409만 남김)

Black Han Sans는 Reserved Font Name이 없어서 이름은 그대로 두고 부분 집합만 만들었습니다.

## 출처와 SHA-256 (2026-11-28에 받음)

| 원본 | 주소 | SHA-256 |
|---|---|---|
| `nanum-square-round.zip` (2,535,434B) | https://hangeul.naver.com/hangeul_static/webfont/zips/nanum-square-round.zip | `7ebb5ef72983dceb6856fd21c977877aa2a031a26d17de639c98e8818ef4d6aa` |
| └ `NanumSquareRoundR.ttf` (1,063,276B) | zip 안 | `52862fdf05b55ba886ca21998222d9598ef84c975e68046b9a8d8f1af09228a0` |
| └ `NanumSquareRoundB.ttf` (1,030,948B) | zip 안 | `61fd37816a1ee1a9336876742392d80bdafd340e5124a088aeda20446e2e15de` |
| └ `NanumSquareRoundEB.ttf` (1,029,388B) | zip 안 | `9e845fc35c5bc4a5b7ed59d85a1760059de5ce55b5e5a4d7535f7efa87695e39` |
| `BlackHanSans-Regular.ttf` (998,424B) | https://raw.githubusercontent.com/google/fonts/main/ofl/blackhansans/BlackHanSans-Regular.ttf | `31960809284026681774a8e52dc19ebcad26cf69b0ad9d560f288296fbb52739` |
| `OFL.txt` (Black Han Sans) | https://raw.githubusercontent.com/google/fonts/main/ofl/blackhansans/OFL.txt | `c324192c8b3a988bae45a9a7e4ac1258b684739003bda114e0523423440457c9` |

### 라이선스 원문을 어디서 가져왔는지

- `OFL-BlackHanSans.txt`: google/fonts의 `OFL.txt`를 그대로 둔 것입니다.
- `OFL-NanumSquareRound.txt`: 네이버 공식 zip 안에는 라이선스 파일이 없습니다(zip 안 파일은 TTF 4개·OTF 4개뿐).
  그래서 맨 위 저작권·Reserved Font Name 문장은 네이버 글꼴 라이선스 안내 페이지를 2026-11-28에 저장해 둔 사본에서 글자 그대로 옮겼습니다.
  - 연 주소: https://help.naver.com/support/contents/contents.help?serviceNo=1074&categoryNo=3497
  - 저장한 페이지가 스스로 밝힌 주소(`og:url`): https://help.naver.com/service/30016/contents/18088?osType=PC&lang=ko
  - 그 아래 본문은 SIL Open Font License 1.1 표준 본문입니다(위 `OFL-BlackHanSans.txt`의 본문과 같음).
- 원본 TTF name 0번의 저작권 문장은 "Copyright © 2017 NAVER Corporation…"이고, 안내 페이지의 문장은 "Copyright (c) 2010, NAVER Corporation…"입니다. 파일 안의 문장은 바꾸지 않았습니다.

## 부분 집합 규칙

- 글자 2,552자: KS X 1001 완성형 한글 2,350 + ASCII 0x20~0x7E 95 + 낱자 ㄱ~ㅣ(U+3131~U+3163) 51 + 자주 쓰는 기호 56(NBSP U+00A0 포함)
- 기호 56자 중 ▶(U+25B6)는 2026-11-29 전체 점검에서 더했습니다(홈 주황 단추의 ▶가 맑은 고딕으로 그려지던 것)
- 나눔스퀘어라운드에는 U+2022(•)가 없어서 SagoRound 파일에는 2,551자가 들어 있습니다. Black Han Sans에는 ▶를 비롯한 기호 일부가 없어서 2,501자가 들어 있습니다(▶를 더하기 전과 같은 파일).
- `pyftsubset --flavor=woff2 --layout-features='*' --name-IDs='*' --notdef-outline`

## 다시 만들기

fonttools는 의존성에 넣지 않고 `uvx`로 한 번만 받아 씁니다. `frontend/web`에서 실행합니다.

```
uvx --from "fonttools[woff]" python scripts/build-student-fonts.py \
  --nanum-dir <NanumSquareRoundR/B/EB.ttf 폴더> --bhs <BlackHanSans-Regular.ttf>
```

스크립트는 만든 뒤 name 표를 다시 읽어서 출력하고, 옛 이름이 남아 있으면 실패합니다.
