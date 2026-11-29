"""학생 화면 글꼴(#1095) 부분 집합 woff2 만들기.

원본(공식 배포 파일, 저장소에 넣지 않음)
  - 나눔스퀘어라운드 R/B/EB: https://hangeul.naver.com/hangeul_static/webfont/zips/nanum-square-round.zip 안의 TTF
  - Black Han Sans: https://raw.githubusercontent.com/google/fonts/main/ofl/blackhansans/BlackHanSans-Regular.ttf

하는 일
  1. 같은 글자 목록(2,551자: KS X 1001 완성형 한글 2,350 + ASCII 0x20~0x7E 95 + 낱자 ㄱ~ㅣ 51
     + 자주 쓰는 기호 55(첫 글자는 NBSP U+00A0))으로 pyftsubset(--flavor=woff2 --layout-features='*').
     나눔스퀘어라운드 원본에는 U+2022(•)가 없어 결과 cmap은 2,550자
  2. 나눔스퀘어라운드는 OFL Reserved Font Name 때문에 파일 안 이름(name 1·2·3·4·6·16·17)을 SagoRound로 바꾼다.
     7(상표, "NanumSquareRound… is a registered trademark of NAVER")은 지운다(새 이름으로 바꾸면 사실이 아닌 상표 문장이 됨).
     0(저작권)·13·14(라이선스)는 그대로. BHS는 RFN이 없어 이름을 그대로 둔다
  3. 다시 읽어서 name 표를 출력하고, 0·13·14 밖에 옛 이름(Nanum·나눔)이 남았거나
     바꾼 번호에 Naver가 들어 있으면 실패

사용(fonttools는 의존성에 넣지 않고 한 번만 받아 쓴다):
  uvx --from "fonttools[woff]" python scripts/build-student-fonts.py \
    --nanum-dir <R·B·EB TTF 폴더> --bhs <BlackHanSans-Regular.ttf> [--out src/assets/fonts/student]
"""
import argparse
import os
import sys
import tempfile

from fontTools import subset
from fontTools.ttLib import TTFont


def chars() -> str:
    hangul = [chr(c) for c in range(0xAC00, 0xD7A4) if len(chr(c).encode('euc-kr', 'ignore')) == 2]  # KS X 1001 완성형 2,350자
    assert len(hangul) == 2350, len(hangul)
    out = set(hangul)
    out |= {chr(c) for c in range(0x20, 0x7F)}  # 영문·숫자·기호(ASCII)
    out |= {chr(c) for c in range(0x3131, 0x3164)}  # 낱자 ㄱ~ㅣ
    # 자주 쓰는 기호 55자. 첫 글자는 NBSP(U+00A0)라 복사하다 보통 공백으로 바뀌지 않게 이스케이프로 적는다
    out |= set(' ·…‘’“”–—•※○●◎△▲▽▼□■◇◆☆★♥♡♪→←↑↓①②③④⑤⑥⑦⑧⑨⑩〈〉《》「」『』【】～×÷°')
    # 홈 주황 단추의 ▶(U+25B6). 맑은 고딕으로 그려지던 것을 전체 점검에서 찾음(#1095, 2026-11-29). Black Han Sans 원본에는 없다
    out |= {'▶'}
    assert len(out) == 2552, len(out)
    return ''.join(sorted(out))


# 새 이름(이름 표 1·2·3·4·6·16·17). 굵기별 RIBBI: R·B는 같은 가족, EB는 가족 이름에 굵기를 붙인다
FAMILY = 'SagoRound'
NAMES = {
    'R': {1: FAMILY, 2: 'Regular', 4: f'{FAMILY} Regular', 6: f'{FAMILY}-Regular', 16: FAMILY, 17: 'Regular'},
    'B': {1: FAMILY, 2: 'Bold', 4: f'{FAMILY} Bold', 6: f'{FAMILY}-Bold', 16: FAMILY, 17: 'Bold'},
    'EB': {1: f'{FAMILY} ExtraBold', 2: 'Regular', 4: f'{FAMILY} ExtraBold', 6: f'{FAMILY}-ExtraBold', 16: FAMILY, 17: 'ExtraBold'},
}
OLD = ('nanum', '나눔')  # 0·13·14(저작권·라이선스) 밖 어디에도 남으면 안 됨
OLD_IN_RENAMED = OLD + ('naver', '네이버')  # 바꾼 번호에는 회사 이름도 들어가면 안 됨
RENAMED_IDS = (1, 2, 3, 4, 6, 16, 17)
DROPPED_IDS = (7,)  # 상표 줄
KEPT_IDS = (0, 13, 14)


def subset_font(src: str, dst: str, text_file: str) -> None:
    # pyftsubset과 같은 진입점. name은 모든 ID를 남겨 0·13·14(저작권·라이선스)를 지키고, 언어는 기본(영어 0x409)만
    subset.main([src, f'--text-file={text_file}', f'--output-file={dst}', '--flavor=woff2', '--layout-features=*',
                 '--name-IDs=*', '--notdef-outline'])


def rename(path: str, weight: str) -> None:
    f = TTFont(path)
    name = f['name']
    version = (name.getDebugName(5) or 'Version 1.000').replace('Version ', '').split(';')[0]
    new = dict(NAMES[weight])
    new[3] = f'{version};{new[6]};subset-1095'
    platforms = {(r.platformID, r.platEncID, r.langID) for r in name.names if r.nameID in RENAMED_IDS}
    name.names = [r for r in name.names if r.nameID not in RENAMED_IDS + DROPPED_IDS]
    for pid, eid, lid in sorted(platforms or {(3, 1, 0x409)}):
        if pid == 3 and lid != 0x409:
            continue  # 다른 언어 이름(예: 한국어 '나눔스퀘어라운드')은 다시 만들지 않는다
        for nid, value in new.items():
            name.setName(value, nid, pid, eid, lid)
    f.save(path)


def dump(path: str, check: bool) -> bool:
    f = TTFont(path)
    ok = True
    print(f'== {os.path.basename(path)} ({os.path.getsize(path):,} bytes, cmap {len(f.getBestCmap())}자)')
    for r in sorted(f['name'].names, key=lambda r: (r.nameID, r.platformID, r.langID)):
        s = r.toUnicode()
        bad = check and r.nameID not in KEPT_IDS and any(
            o in s.lower() for o in (OLD_IN_RENAMED if r.nameID in RENAMED_IDS else OLD))
        print(f'  {r.platformID},{r.platEncID},0x{r.langID:x} #{r.nameID}: {s[:120]}' + ('  <- 옛 이름' if bad else ''))
        ok = ok and not bad
    return ok


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--nanum-dir', required=True)
    ap.add_argument('--bhs', required=True)
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'src', 'assets', 'fonts', 'student'))
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    text = chars()
    print(f'글자 수 {len(text)}')
    with tempfile.NamedTemporaryFile('w', encoding='utf-8', suffix='.txt', delete=False) as t:
        t.write(text)
    ok = True
    try:
        for weight, file in (('R', 'NanumSquareRoundR.ttf'), ('B', 'NanumSquareRoundB.ttf'), ('EB', 'NanumSquareRoundEB.ttf')):
            dst = os.path.join(a.out, f'SagoRound-{NAMES[weight][17]}.woff2')
            subset_font(os.path.join(a.nanum_dir, file), dst, t.name)
            rename(dst, weight)
            ok = dump(dst, check=True) and ok
        dst = os.path.join(a.out, 'BlackHanSans-Regular.woff2')
        subset_font(a.bhs, dst, t.name)
        dump(dst, check=False)
    finally:
        os.unlink(t.name)
    if not ok:
        print('옛 이름이 남았습니다', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
