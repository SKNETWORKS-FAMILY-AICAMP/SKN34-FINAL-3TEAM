// 최종 발표 본문 슬라이드 생성. 내용 기준: docs/presentation/storyboard.md (S01~S49), 모양 기준: theme-design.md
// 실행: NODE_PATH=<pptxgenjs 설치 폴더>/node_modules node docs/presentation/build_presentation.js [출력경로]
// 아직 없는 화면 캡처·새 그림은 점선 "자리" 상자로 둔다. 말할 요점은 발표자 노트에 넣는다.
const path = require("path");
const { createDeck, TOKENS, S, W, H, F, X, CW, TOP, GAP, LOGO, LOGO_FILE, asset } = require("./deck_theme");

const OUT = process.argv[2] || path.join(__dirname, "presentation.pptx");
const { pres, card, imageCard, chip, points, rabbit, slot, badge, eyebrow, write } = createDeck("사고뭉치 최종 발표");
const P = TOKENS.parent, A = TOKENS.admin, C = TOKENS.chart;
const R = W - X; // 본문 오른쪽 끝
const BOTTOM = 6.55; // 본문 아래 끝 (쪽 번호·로고 위)
const EVI = "docs/report/evidence/issue803-kind-20261119/";

// ---- 공통 조각 ----
function text(s, t, x, y, w, h, o = {}) {
  s.addText(t, { x, y, w, h, fontFace: S.body, fontSize: 15, color: S.ink, valign: "top", margin: 0, isTextBox: true, ...o });
}
function head(s, t, x, y, w, o = {}) {
  text(s, t, x, y, w, o.h || 0.45, { fontFace: S.head, fontSize: 19, valign: "middle", ...o });
}
function bullets(s, items, x, y, w, h, o = {}) {
  const runs = items.map((t, i) => ({ text: t, options: { bullet: { indent: 14 }, breakLine: i < items.length - 1, paraSpaceAfter: o.space ?? 8 } }));
  text(s, runs, x, y, w, h, o);
}
function caption(s, t, x = X, y = 6.2, w = CW, o = {}) {
  text(s, t, x, y, w, o.h || 0.32, { fontSize: 11, color: S.sub, valign: "top", ...o });
}
function yellow(s, t, x, y, w, h, o = {}) {
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, fill: { color: S.yellow }, line: { type: "none" }, rectRadius: 0.12, objectName: "강조 상자" });
  text(s, t, x + 0.3, y, w - 0.6, h, { fontSize: 17, valign: "middle", ...o });
}
function arrow(s, x, y, w = 0.4, color = S.line, o = {}) {
  text(s, o.down ? "↓" : "→", x, y, w, o.h || 0.4, { fontFace: S.head, fontSize: o.size || 22, color, align: "center", valign: "middle" });
}
function notes(s, lines) {
  s.addNotes(lines.join("\n"));
}
function content(eb, title, master = "CONTENT") {
  const s = pres.addSlide({ masterName: master });
  const font = master === "SCREEN_PARENT" ? P.font : master === "SCREEN_ADMIN" ? A.font : S.body;
  const color = master === "SCREEN_PARENT" ? P.muted : master === "SCREEN_ADMIN" ? A.muted : S.sub;
  eyebrow(s, eb, color, font);
  const size = master === "CONTENT" ? (title.length > 21 ? 30 : 34) : (title.length > 24 ? 26 : 30);
  s.addText(title, { placeholder: "title", fontSize: size });
  return s;
}
function section(num, title, desc, cell) {
  const s = pres.addSlide({ masterName: "SECTION" });
  chip(s, num, X, 2.55, 1.1, { fontSize: 20, name: "장 번호" });
  s.addText(title, { placeholder: "title" });
  if (desc) s.addText(desc, { placeholder: "body" });
  if (cell) rabbit(s, cell[0], cell[1], 8.6, 1.9, 3.7);
  return s;
}
// 숫자 카드 (칩·큰 숫자·설명)
function statCards(s, items, y = TOP + 0.3, ch = 3.0, numSize = 54) {
  const n = items.length, cw = (CW - GAP * (n - 1)) / n;
  items.forEach(([label, num, desc], i) => {
    const cx = X + i * (cw + GAP);
    card(s, `수치 카드 ${i + 1}`, cx, y, cw, ch);
    chip(s, label, cx + 0.35, y + 0.35, Math.min(cw - 0.7, 0.5 + label.length * 0.2), { fontSize: 13, name: `수치 ${i + 1} 이름` });
    text(s, num, cx + 0.35, y + 0.9, cw - 0.7, 1.2, { fontFace: S.head, fontSize: numSize, valign: "middle", objectName: `수치 ${i + 1}` });
    text(s, desc, cx + 0.35, y + 2.15, cw - 0.7, ch - 2.3, { fontSize: 15, color: S.sub, objectName: `수치 ${i + 1} 설명` });
  });
}
// 표: rows[0]은 머리줄
function table(s, rows, x, y, colW, o = {}) {
  const fs = o.fontSize || 12;
  const data = rows.map((r, ri) => r.map((c) => {
    const cell = typeof c === "string" ? { text: c } : c;
    const base = ri === 0
      ? { fontFace: S.head, fontSize: fs + 1, color: S.ink, fill: { color: S.soft } }
      : { fontFace: S.body, fontSize: fs, color: S.ink, fill: { color: "FFFFFF" } };
    return { text: cell.text, options: { ...base, valign: "middle", margin: [3, 6, 3, 6], ...(cell.options || {}) } };
  }));
  s.addTable(data, { x, y, w: colW.reduce((a, b) => a + b, 0), colW, rowH: o.rowH, border: { type: "solid", pt: 0.75, color: "B9C7D1" }, autoPage: false });
}
const statusCell = (t) => ({ text: t, options: { fill: { color: t.startsWith("운영 중") ? "DDF0D8" : t.startsWith("로컬") ? "FFF3C4" : "F1F3F4" }, align: "center" } });
const barOpts = (o = {}) => ({
  barDir: "col", barGapWidthPct: 60,
  showValue: true, dataLabelPosition: "outEnd", dataLabelFontFace: S.body, dataLabelFontSize: 11, dataLabelColor: S.ink,
  catAxisLabelFontFace: S.body, catAxisLabelFontSize: 12, catAxisLabelColor: S.sub, catAxisLineShow: true, catAxisLineColor: S.sub,
  valAxisLabelFontFace: S.body, valAxisLabelFontSize: 10, valAxisLabelColor: S.sub, valAxisLineShow: false,
  valGridLine: { color: TOKENS.grid, size: 0.75 }, catGridLine: { style: "none" },
  legendFontFace: S.body, legendFontSize: 12, legendColor: S.ink,
  titleFontFace: S.body, titleFontSize: 14, titleColor: S.ink,
  ...o,
});
const SP = { circle: S.accent, num: S.ink, head: S.ink, body: S.sub };
const PP = { circle: P.accent, num: "FFFFFF", head: P.ink, body: P.muted, font: { head: P.font, body: P.font, bold: true } };
const AP = { circle: A.accent, num: "FFFFFF", head: A.ink, body: A.muted, font: { head: A.font, body: A.font, bold: true } };
// 관리자·학부모 화면용 캡처 자리 (해당 테마 선·바탕)
function screenSlot(s, label, x, y, w, h, detail) {
  slot(s, "캡처", label, x, y, w, h, detail);
}

// =====================================================================
// 1. 서비스 소개
// =====================================================================
// S01 표지
{
  const s = pres.addSlide({ masterName: "COVER" });
  s.addImage({ path: asset(LOGO_FILE), x: X - 0.1, y: 1.45, w: 3.4, h: 3.4 * LOGO.h / LOGO.w, objectName: "로고" });
  s.addText("사고뭉치", { placeholder: "title" });
  s.addText("아이가 직접 생각하고, 보호자가 근거로 확인하는 사고력 학습", { placeholder: "body" });
  chip(s, "3팀", X, 5.63, 1.2, { name: "팀" });
  imageCard(s, "표지 그림", "frontend/web/public/student-assets/home/lake.jpg", 1280, 1024, 7.45, 1.45, R - 7.45, 4.6);
  notes(s, ["팀·서비스 이름만 말하고 바로 다음 장으로."]);
}
// S02 한 줄 소개
{
  const s = content("01 서비스 소개", "사고뭉치는");
  card(s, "한 줄 소개", X, TOP, CW, 1.55, S.soft);
  text(s, "아이의 생각을 기록하고, 그 기록을 학부모가 대화로 분석하는 사고력 학습 플랫폼", X + 0.45, TOP, CW - 0.9, 1.55, { fontFace: S.head, fontSize: 26, valign: "middle" });
  const users = [
    ["학생 (초3~6)", "매주 이야기 속 문제를 풀며 자기 생각을 글로 씀. AI는 답을 써 주지 않고 되묻기만 함", S.accent, S.ink],
    ["학부모", "숫자와 아이의 실제 문장으로 학습 과정을 확인하고, 궁금한 점은 대화로 물음", P.accent, "FFFFFF"],
    ["관리자", "AI가 만든 주간 테마 초안을 검수해 게시하고, 신고·모델·AI 사용량을 살핌", A.accent, "FFFFFF"],
  ];
  const cw = (CW - 2 * GAP) / 3, cy = TOP + 1.95, ch = 2.6;
  users.forEach(([who, role, fill, color], i) => {
    const cx = X + i * (cw + GAP);
    card(s, `사용자 ${who}`, cx, cy, cw, ch);
    chip(s, who, cx + 0.35, cy + 0.35, 1.8, { fill, color, fontSize: 15 });
    text(s, role, cx + 0.35, cy + 1.0, cw - 0.7, ch - 1.2, { fontSize: 16 });
  });
  notes(s, [
    "1. 초3~6 학생이 매주 이야기 속 문제를 풀며 자기 생각을 글로 씀",
    "2. AI는 답을 써 주지 않고 되묻기만 함",
    "3. 학부모는 숫자와 아이의 실제 문장으로 학습 과정을 확인하고, 궁금한 점은 대화로 물음",
    "근거: 기획서 PDF 1장, docs/README.md 1~8행·구현 제약",
  ]);
}

// =====================================================================
// 2. 문제 정의
// =====================================================================
section("02", "문제 정의", "문제 풀이 시험의 패러다임이 바뀐다", [0, 0]);
// S04 AI 시험 부정행위와 평가 패러다임 변화
{
  const s = content("02 문제 정의 · AI 시험 부정행위와 평가 변화", "단순 문제 풀이에서, 생각 과정을 보는 평가로");
  const ev = [
    ["2025.11", "연세대·고려대 비대면 중간고사에서 생성형 AI 집단 부정, 고려대는 시험 무효화"],
    ["2026.10", "연세대·서울시립대 수리논술 고사장에서 AI 안경 착용 수험생 적발"],
    ["2026.11", "세무사 시험 수석 합격자가 초소형 카메라 + 생성형 AI 시인 → 국가자격시험 528종목 전수조사"],
    ["2026.11", "대학 정기시험 첫 전수조사: AI 부정행위 19건(2020.1~2026.8, 교육부 자료)"],
    ["2026.11", "논술·면접 앞둔 대학: 일회용 가운·스마트안경 반입 금지·금속탐지기·전파 차단 검토"],
  ];
  const tw = (CW - 4 * 0.2) / 5, ty = TOP - 0.05;
  s.addShape(pres.shapes.LINE, { x: X, y: ty + 0.21, w: CW, h: 0, line: { color: S.line, width: 1.5 }, objectName: "타임라인 선" });
  ev.forEach(([d, t], i) => {
    const cx = X + i * (tw + 0.2);
    chip(s, d, cx, ty, 1.15, { fill: S.yellow, fontSize: 13, h: 0.42 });
    text(s, t, cx, ty + 0.55, tw, 1.55, { fontSize: 14 });
  });
  const by = 3.85, bh = 2.25;
  const q1w = 3.55, mw = CW - 2 * q1w - 2 * GAP;
  card(s, "인용 1", X, by, q1w, bh, S.soft);
  text(s, [
    { text: "“인공지능 시대에 우리가 두려워해야 할 것은 학생들이 정답을 찾아내는 능력만을 지성이라고 믿는 낡은 교육관”", options: { breakLine: true, fontSize: 13 } },
    { text: "이진우 포스텍 명예교수, 경향신문 11/24", options: { fontSize: 11, color: S.sub } },
  ], X + 0.25, by + 0.2, q1w - 0.5, bh - 0.4, { valign: "middle" });
  const mx = X + q1w + GAP;
  card(s, "전환", mx, by, mw, bh);
  chip(s, "지금", mx + 0.3, by + 0.25, 0.9, { fill: "E3E6E8", fontSize: 12, h: 0.34 });
  text(s, "정해진 시간 안에 정답 찾기 (결과)", mx + 1.35, by + 0.2, mw - 1.6, 0.45, { fontSize: 15, valign: "middle" });
  arrow(s, mx + 0.45, by + 0.68, 0.6, S.accent, { down: true, h: 0.5 });
  chip(s, "앞으로", mx + 0.3, by + 1.25, 0.9, { fontSize: 12, h: 0.34 });
  text(s, "생각을 설명하고, 근거를 대고, 되묻기에 답하기 (과정)", mx + 1.35, by + 1.12, mw - 1.6, 0.65, { fontFace: S.head, fontSize: 16, valign: "middle" });
  const q2x = mx + mw + GAP;
  card(s, "인용 2", q2x, by, q1w, bh, S.soft);
  text(s, [
    { text: "“AI 커닝 막기보다 평가 바꿔야”", options: { breakLine: true, fontFace: S.head, fontSize: 19 } },
    { text: "대학 교수 의견, 뉴시스 2025-11-11 기사 제목", options: { fontSize: 11, color: S.sub } },
  ], q2x + 0.25, by + 0.2, q1w - 0.5, bh - 0.4, { valign: "middle" });
  caption(s, "출처: 헤럴드경제·천지일보·머니투데이·파이낸셜뉴스(11/16), YTN(11/17), ㅍㅍㅅㅅ(11/16), 한국일보(11/20), 경향신문(11/24), 뉴시스·주간경향(2025-11) — 2026-11-26 조회", X, 6.22);
  notes(s, [
    "1. 올해 AI 부정행위는 대학 비대면 시험을 넘어 대면 논술 고사장과 국가자격시험까지 번짐. 세무사 수석 합격자 사건으로 정부가 국가자격시험 528종목을 전수조사",
    "2. 대학과 시험 기관의 대응은 감시 강화(가운·금속탐지기·전파 차단·AI 전담 감독관). 하지만 초소형 기기는 찾기 어렵고 감시와 회피의 경쟁이 됨",
    "3. 그래서 시험의 방식이 바뀌어야 한다는 논의가 나옴. 평가 중심을 결과에서 과정으로 옮기고 AI를 쓴 과제에도 설명·반론·구술 확인을 요구하자는 주장(경향 칼럼), \"AI 커닝을 막기보다 평가를 바꿔야 한다\"는 교수 의견(뉴시스), AI 도움 없이 실무 능력을 보는 새 평가 체계(한국세무사회)",
    "4. 시험은 계속 필요함. 바뀌는 것은 무엇을 재느냐: 단순 문제 풀이 결과에서 스스로 생각하고 설명하는 과정으로",
    "5. 이 변화에 맞는 준비는 정답 맞히기 훈련이 아니라 자기 생각을 쓰고, 까닭을 대고, 되물음에 답하는 연습 → S06 해결 전략으로",
    "",
    "[표현 주의] \"시험이 필요 없다\"고 말하지 않음 / 패러다임 전환은 \"바뀌는 방향\"으로 말함 / 대학생 사례라 \"초등학생도 곧 같은 문제\"로 단정하지 않음(초등 연결은 S05) / 세무사 합격 취소·전수조사 결과는 발표 직전 최신 보도로 다시 확인",
  ]);
}
// S05 초등학생도 이미 AI로 쓴다
{
  const s = content("02 문제 정의 · 학생은 이미 AI로 쓴다", "AI를 쓸수록, 혼자 생각하는 시간이 줄어듭니다");
  statCards(s, [
    ["학생", "94.7%", "서울 학생 생성형 AI 사용 경험"],
    ["교사", "93.4%", "학생의 과의존을 걱정하는 교사"],
    ["학부모", "3.8%", "“AI가 최종 답안을 만들어도 된다”는 학부모"],
  ], TOP, 2.85);
  yellow(s, [
    { text: "제한 없이 GPT를 쓴 학생은 연습 성적 +48%, AI 없이 본 시험 −17%", options: { breakLine: true } },
    { text: "Bastani et al. (2025), PNAS 122(26)", options: { fontSize: 12, color: S.sub } },
  ], X, 4.9, CW, 1.05);
  caption(s, "94.7%·93.4%: 서울시교육청교육연구정보원 「생성형 AI의 교육적 활용 실태 및 요구 조사 연구」(서울 학생 26,531명, 2026.1.11 발표) / 3.8%: (주)깔로 조사(중·고생 학부모 318명, 2026.7) — 기획서 2장", X, 6.07, CW, { h: 0.45 });
  notes(s, [
    "1. S04의 문제는 대학만의 일이 아님. 2022 개정 교육과정은 서술·논술형 평가를 늘리는데, 학생은 이미 생성형 AI로 글을 씀",
    "2. 학부모 대다수는 AI가 답을 대신 만드는 것을 원하지 않음",
    "3. 연구에서도 제한 없는 AI 사용은 연습 성적만 올리고 실제 실력은 떨어뜨림. 단, 힌트만 주도록 보호 장치를 넣은 AI 튜터 반은 AI 없이 본 시험 점수가 AI를 안 쓴 반과 통계적으로 차이 없음(−0.004점, 1점 만점) → 손해를 막는 설계가 우리 출발점",
    "",
    "[표현 주의] 튜터 반은 손해가 없었을 뿐 점수가 오르지 않음. \"AI 튜터가 실력을 높인다\"로 말하지 않음",
    "[확인 필요] 설문 원 출처 표기(기획서 기준 중·고생 대상 조사임), Bastani 수치는 저자 공개본 Table 1 기준 — PNAS 최종본과 같은지",
  ]);
}
// S06 문제 해결 전략
{
  const s = content("02 문제 정의 · 해결 전략", "효과가 확인된 활동을, 매일 연습하도록");
  const cols = [
    ["자기 설명 유도", "g = 0.55 · Bisra 2018", "“까닭을 말해 보기” 질문, “더 말해 보기” 되묻기"],
    ["메타인지·자기 조절", "+8개월 · EEF", "돌아보기, “다시 살펴보기” 되묻기"],
    ["쓰기를 통한 학습", "g = 0.30 · Graham 2020", "서술·논술 미션"],
  ];
  const cw = (CW - 2 * GAP) / 3, ch = 2.85;
  cols.forEach(([act, eff, feat], i) => {
    const cx = X + i * (cw + GAP);
    card(s, `전략 ${i + 1}`, cx, TOP, cw, ch);
    text(s, "연구로 확인된 활동", cx + 0.35, TOP + 0.25, cw - 0.7, 0.3, { fontSize: 12, color: S.sub });
    head(s, act, cx + 0.35, TOP + 0.55, cw - 0.7, { fontSize: 21 });
    chip(s, eff, cx + 0.35, TOP + 1.05, Math.min(cw - 0.7, 2.6), { fill: S.soft, line: S.line, fontSize: 12, h: 0.34 });
    arrow(s, cx + 0.35, TOP + 1.45, 0.4, S.accent, { down: true, h: 0.4, size: 18 });
    text(s, feat, cx + 0.35, TOP + 1.85, cw - 0.7, 0.85, { fontSize: 16 });
  });
  yellow(s, "AI는 답을 대신 써 주지 않는다 — 판정과 되묻기만", X, 4.95, CW, 0.85, { fontFace: S.head, fontSize: 19 });
  caption(s, "효과 수치는 활동에 대한 문헌 결과이며, 우리 서비스의 효과는 아직 측정하지 않았음", X, 5.95);
  notes(s, [
    "1. S04에서 본 것처럼 평가는 문제 풀이 결과에서 생각 과정으로 옮겨 가는 중. 그래서 정답보다 생각하는 과정을 직접 쓰고 남기는 연습을 목표로 함",
    "2. 사고력은 가르쳐서 기를 수 있다는 메타분석이 있음(Abrami 2015, 평균 g+=0.30)",
    "3. 그중 효과가 확인된 활동 세 가지를 미션 구조에 그대로 넣음",
    "4. 우리 서비스가 사고력을 얼마나 바꾸는지는 측정 전이라 주장하지 않음. 대신 판정이 믿을 만한지는 6장에서 측정 결과로 보여 줌",
    "근거: 목차 초안 A2, functional-spec.md 1.3 효과 표현",
  ]);
}

// =====================================================================
// 3. 서비스 기능
// =====================================================================
section("03", "서비스 기능", "만들고 → 풀고 → 확인하고 → 살피고", [0, 1]);
// S08 세 사용자의 한 주
{
  const s = content("03 서비스 기능 · 한 주의 흐름", "한 주 동안 세 사람이 하는 일");
  const steps = [
    ["관리자", "만들기", "LLM 초안 → 검수 → 게시", A.accent, "FFFFFF"],
    ["학생", "풀기", "월~금 하루 한 문제", S.accent, S.ink],
    ["학부모", "확인하기", "일일·주간 리포트, 리포트 대화", P.accent, "FFFFFF"],
    ["관리자", "살피기", "신고·표현 검토·모델 승인·AI 사용량", A.accent, "FFFFFF"],
  ];
  const aw = 0.45, cw = (CW - 3 * aw) / 4, ch = 2.35;
  steps.forEach(([who, verb, desc, fill, color], i) => {
    const cx = X + i * (cw + aw);
    card(s, `흐름 ${i + 1}`, cx, TOP, cw, ch);
    chip(s, who, cx + 0.3, TOP + 0.3, 1.2, { fill, color, fontSize: 13, h: 0.36 });
    head(s, verb, cx + 0.3, TOP + 0.8, cw - 0.6, { fontSize: 24 });
    text(s, desc, cx + 0.3, TOP + 1.35, cw - 0.6, 0.9, { fontSize: 15, color: S.sub });
    if (i < 3) arrow(s, cx + cw, TOP + ch / 2 - 0.2, aw, S.line);
  });
  // 되돌아오는 화살표: 매주 한 바퀴
  const ly = TOP + ch + 0.25;
  s.addShape(pres.shapes.LINE, { x: X + cw / 2, y: ly, w: CW - cw, h: 0, line: { color: S.line, width: 1.5, dashType: "dash", beginArrowType: "triangle" }, objectName: "다시 처음으로" });
  text(s, "매주 한 바퀴 — 처음과 끝에 사람(관리자)", X + cw / 2, ly + 0.05, CW - cw, 0.35, { fontSize: 13, color: S.sub, align: "center" });
  const ty = 5.05;
  text(s, "한 주 다섯 문제 = 다섯 생각 유형", X, ty, CW, 0.4, { fontFace: S.head, fontSize: 17 });
  const types = ["분석하기", "따져 보기", "새로 만들기", "문제 해결하기", "돌아보기"];
  const tw = (CW - 4 * 0.2) / 5;
  types.forEach((t, i) => chip(s, t, X + i * (tw + 0.2), ty + 0.55, tw, { fill: i % 2 ? S.yellow : S.soft, line: i % 2 ? undefined : S.line, fontSize: 15, h: 0.5 }));
  notes(s, [
    "1. 콘텐츠 생성 → 학습 → 리포트 → 모니터링이 한 바퀴로 돎. 이 순서대로 화면을 보여 줌",
    "2. 한 주의 다섯 문제는 다섯 생각 유형 하나씩",
    "3. 루프 처음과 끝에 사람(관리자)이 있음. AI는 초안을 만들고 사람은 게시를 결정",
    "근거: functional-spec.md P23, 목차 초안 H1",
  ]);
}
// S09 관리자 ① 주간 테마 만들기
const IW = 6.6;
{
  const s = content("03 서비스 기능 · 관리자 ① 주간 테마 만들기", "AI가 초안을, 사람이 게시를", "SCREEN_ADMIN");
  screenSlot(s, "/admin/theme-drafts 상세", X, TOP - 0.05, IW, 4.75, "장면 7개 스토리보드, 선택본·재생성본 나란히");
  const rx = X + IW + 0.45;
  points(s, rx, R - rx, [
    ["매주 수요일 03:00 자동 초안", "다음 주 학년별(초3~6) 이야기·미션 5개·장면 그림·영상"],
    ["장면마다 비교해 고르기", "선택본과 재생성본을 나란히 보고, 일부만 다시 생성"],
    ["사람이 편성하고 게시", "미션 검토 → 4주 달력 배치 → 게시 확정. 자동 게시 없음, 게시한 주는 잠김"],
  ], { ...AP, headSize: 18 });
  notes(s, [
    "1. 매주 수요일 03:00, 다음 주 학년별(초3~6) 테마 초안을 자동 생성: 이야기·미션 5개·장면 그림·영상",
    "2. 관리자는 장면마다 선택본과 재생성본을 비교해 고르고, 부분만 다시 생성할 수 있음",
    "3. 채택 → 요일별 미션 검토 → 앞으로 4주 달력에 학년별 테마 배치(이동·맞바꾸기 가능) → 게시 확정. 자동 게시는 없고, 게시한 주는 잠겨 바꿀 수 없음",
    "[캡처 필요] /admin/theme-drafts 상세",
    "근거: functional-spec.md FN-ADM-20·22, user-flow.md 관리자 흐름, report/learning.md #882",
  ]);
}
// S10 학생 ① 이야기 속 한 주
{
  const s = content("03 서비스 기능 · 학생 ① 이야기 속 한 주", "월요일부터 금요일까지, 한 편의 이야기");
  const shots = [["/student/home", "우리 집 홈"], ["/student/theme/scene/{day}", "오늘 장면 대화"], ["/student/theme/pick", "금요일 정답 고르기"]];
  const aw = 0.45, sw = (CW - 2 * aw) / 3, sh = 2.75;
  shots.forEach(([route, name], i) => {
    const cx = X + i * (sw + aw);
    slot(s, "캡처", `${name}\n${route}`, cx, TOP - 0.05, sw, sh);
    if (i < 2) arrow(s, cx + sw, TOP - 0.05 + sh / 2 - 0.2, aw, S.accent);
  });
  const py = TOP + sh + 0.3, pw = (CW - 2 * GAP) / 3;
  [
    ["시작 영상 → 장면 대화", "주 처음 시작 영상, 이후 매일 장면 대화의 마지막 대사에서 문제 시작"],
    ["단서를 모아 금요일에", "월~금 하루 하나씩 열리고 토요일까지 풀 수 있음. 금요일에 큰 질문의 정답을 고름"],
    ["주말엔 되돌아보기", "그 주 문제를 다시 풀어 볼 수 있음"],
  ].forEach(([h, d], i) => {
    const cx = X + i * (pw + GAP);
    text(s, String(i + 1), cx, py, 0.5, 0.5, { shape: pres.shapes.OVAL, fill: { color: S.accent }, fontSize: 16, align: "center", valign: "middle" });
    head(s, h, cx + 0.65, py + 0.02, pw - 0.65, { fontSize: 17 });
    text(s, d, cx + 0.65, py + 0.55, pw - 0.65, 1.1, { fontSize: 14, color: S.sub });
  });
  notes(s, [
    "1. 주 처음 '오늘 문제 풀기'를 누르면 시작 영상, 이후 매일 장면 대화가 이어지고 마지막 대사에서 문제 시작",
    "2. 월~금 하루 하나씩 문제가 열리고 토요일까지 풀 수 있음. 풀면서 단서가 모이고 금요일에 큰 질문의 정답을 고름",
    "3. 주말에는 되돌아보기로 그 주 문제를 다시 풀 수 있음",
    "[캡처 필요] /student/home, /student/theme/scene/{day}, /student/theme/pick (docs/assets/readme/student.png는 맑은 하늘 이전 화면이라 쓰지 않음)",
    "근거: functional-spec.md P23, user-flow.md 학생 흐름",
  ]);
}
// S11 학생 ② 미션 한 번의 흐름
{
  const s = content("03 서비스 기능 · 학생 ② 미션 한 번의 흐름", "정답은 생각을 다 낸 뒤에");
  const shots = [["01-first-answer.jpg", "첫 답"], ["02-followup.jpg", "되묻기"], ["03-followup-answer.jpg", "보완 답"]];
  const iw = (CW - 2 * GAP) / 3, ih = iw * 0.75 + 0.1;
  shots.forEach(([f, name], i) => {
    const cx = X + i * (iw + GAP);
    imageCard(s, `화면 ${name}`, EVI + f, 800, 600, cx, TOP - 0.1, iw, ih);
    chip(s, `${i + 1} ${name}`, cx + 0.12, TOP - 0.25, 1.35, { fontSize: 13, h: 0.36 });
  });
  const sy = TOP - 0.1 + ih + 0.3, aw = 0.4, bw = (CW - 3 * aw) / 4, bh = 1.25;
  [
    ["쓰기", "직접 씀(붙여넣기 막음), 생각 열기·낱말 물어보기·메모장"],
    ["판정", "기준표 요소별 근거 구절을 코드가 원문과 대조"],
    ["되묻기", "한 걸음 더 · 더 말해 보기 · 다시 살펴보기 (최대 2회)"],
    ["정답·돌아보기", "생각을 다 낸 뒤에만 정답·예시 답 공개"],
  ].forEach(([h, d], i) => {
    const cx = X + i * (bw + aw);
    card(s, `단계 ${h}`, cx, sy, bw, bh, i === 3 ? S.yellow : S.soft);
    head(s, h, cx + 0.2, sy + 0.1, bw - 0.4, { fontSize: 17, h: 0.4 });
    text(s, d, cx + 0.2, sy + 0.5, bw - 0.4, bh - 0.55, { fontSize: 12.5, color: S.sub });
    if (i < 3) arrow(s, cx + bw, sy + bh / 2 - 0.2, aw, S.line);
  });
  notes(s, [
    "1. 답을 직접 씀(붙여넣기 막음). 막히면 생각 열기 질문, 낱말 물어보기(국립국어원 사전 뜻을 쉬운 말로), 나만 보는 메모장",
    "2. 판정: AI가 기준표 요소별 근거 구절을 찾고, 코드가 그 구절이 답에 실제 있는지 확인. 근거가 없으면 판정 보류",
    "3. 결과에 따라 \"한 걸음 더·더 말해 보기·다시 살펴보기\" 중 하나로 되묻기(최대 2회)",
    "4. 생각을 다 낸 뒤에만 정답·예시 답 공개, 돌아보기로 마무리",
    "캡처: issue803-kind-20261119 01~03 (800×600, 해상도 부족하면 재캡처)",
    "근거: docs/README.md 서비스 흐름, functional-spec.md FN-JDG-06·FN-LRN-21·P04·P28",
  ]);
}
// S12 학생 ③ 매주 다시 오게 (추천안: 2칸)
{
  const s = content("03 서비스 기능 · 학생 ③ 리텐션", "매주 다시 오고 싶게");
  const items = [
    ["친구 생각 (커뮤니티)", "같은 미션을 마친 친구 답만 보임. 정해진 반응 4종, 순위 없음", "/student 친구 생각"],
    ["추억 앨범 · 기억으로 찾기", "테마 5문제를 다 풀면 기념 액자. 지난 기록을 말로 검색", "/student 추억 앨범"],
  ];
  const cw = (CW - GAP) / 2;
  items.forEach(([name, line, route], i) => {
    const cx = X + i * (cw + GAP);
    slot(s, "캡처", route, cx, TOP - 0.05, cw, 2.75);
    head(s, name, cx, TOP + 2.85, cw, { fontSize: 20 });
    text(s, line, cx, TOP + 3.35, cw, 0.7, { fontSize: 15, color: S.sub });
  });
  yellow(s, "비교·순위를 만들지 않음 · 포인트는 참여로만(판정과 무관) · 모두 무료·프리미엄 동일", X, 5.65, CW, 0.75, { fontSize: 16 });
  notes(s, [
    "1. 리텐션 기능은 비교·순위를 만들지 않는 방향(반응 수는 작성자·학부모만, 포인트는 판정과 무관)",
    "2. 모두 무료·프리미엄 동일. 결제 안내는 아이 화면에 두지 않음(학부모 쪽 결제 유도는 BM S44)",
    "3. 추억 검색은 6장 S31에서 성능 결과로 다시 다룸",
    "(시간이 남으면) 포인트로 내 방 꾸미기·친구 방 구경: 참여로만 적립, 캐릭터·테마 해금",
    "[확인 필요] 2칸(친구 생각·추억 앨범) 추천안, 시간이 남으면 내 방 꾸미기까지 3칸",
    "근거: functional-spec.md P13·P20~P22·P27·FN-RET-01~14, report/retention-expansion.md",
  ]);
}
// S13 학부모 ① 일일·주간 리포트
{
  const s = content("03 서비스 기능 · 학부모 ① 일일·주간 리포트", "숫자와 아이의 실제 문장으로", "SCREEN_PARENT");
  slot(s, "캡처", "/parent/report 주간 리포트", X, TOP - 0.05, 4.9, 3.4, "생각 유형별 수치·전후 변화·원문 인용", { valign: "top" });
  const iw2 = 4.3, ih2 = iw2 * 0.75 + 0.2, ix = X + IW - iw2, iy = BOTTOM - 0.1 - ih2;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: ix, y: iy, w: iw2, h: ih2, fill: { color: P.bg }, line: { color: P.line, width: 1 }, rectRadius: 0.08, shadow: { type: "outer", blur: 6, offset: 2, angle: 90, color: "000000", opacity: 0.12 }, objectName: "일일 리포트 카드" });
  s.addImage({ path: asset(EVI + "06-parent-daily-public.jpg"), x: ix + 0.1, y: iy + 0.1, w: iw2 - 0.2, h: (iw2 - 0.2) * 0.75, objectName: "일일 리포트 화면" });
  const rx = X + IW + 0.45;
  points(s, rx, R - rx, [
    ["일일 리포트", "매일 자정, 템플릿만 사용(LLM 없음), 무료도 전체"],
    ["주간 리포트", "월요일 자정. 유형별 수치·전후 변화·원문 인용·“이번 주 저녁 질문”"],
    ["원문은 동의 아래", "법정대리인 동의 + 학생 첫 안내. 생각 메모는 보호자도 못 봄"],
    ["변화는 있는 그대로", "“답변이 이렇게 달라졌다”로만, 사고력 향상으로 단정 안 함"],
  ], { ...PP, step: 1.17, headSize: 17, bodySize: 13.5, descH: 0.6, top: TOP });
  notes(s, [
    "1. 일일 리포트: 매일 자정 생성, 그날 문제 중심, 템플릿만 사용(LLM 없음), 무료도 전체 제공",
    "2. 주간 리포트: 월요일 자정 생성. 생각 유형별 수치·전후 변화·원문 인용·\"이번 주 저녁 질문\", 프리미엄은 대표 답변 설명(Gemma)까지",
    "3. 원문은 자녀 등록 때 법정대리인 동의(동의서 1.2)로 제공하고, 학생에게는 첫 안내에서 알림. 생각 메모는 보호자에게도 보이지 않음",
    "4. 전후 변화는 \"답변이 이렇게 달라졌다\"로만 쓰고 사고력 향상으로 단정하지 않음",
    "[캡처 필요] 주간 리포트. 일일 리포트는 issue803 06 공개본 사용(05 비공개 캡처는 #1064로 설정이 없어져 쓰지 않음)",
    "근거: functional-spec.md P24·FN-RPT-01~09·FN-ACC-02·16, usecase.md 4.7",
  ]);
}
// S14 학부모 ② 리포트에 물어보기
{
  const s = content("03 서비스 기능 · 학부모 ② 리포트에 물어보기", "숫자는 코드가 세고, 인용은 원문과 맞춰 봅니다", "SCREEN_PARENT");
  screenSlot(s, "/parent/report?view=chat", X, TOP - 0.05, IW, 4.75, "질문 → 답 → 근거 펼침");
  const rx = X + IW + 0.45, rw = R - rx, bh = 0.68, gap = 0.17;
  [
    ["질문 분류", "예: “이번 주 따져 보기 답은 지난주와 뭐가 달라?”"],
    ["기록 조회", "권한 확인 뒤 학습 기록 조회"],
    ["코드 계산", "수치는 LLM이 아니라 코드가 계산"],
    ["답 작성", "LLM이 계산 결과·원문으로 답을 씀"],
    ["숫자·인용 대조", "실제 기록과 안 맞으면 규칙 응답으로"],
  ].forEach(([h, d], i) => {
    const y = TOP - 0.05 + i * (bh + gap);
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: rx, y, w: rw, h: bh, fill: { color: i === 4 ? P.accentSoft : P.panel }, line: { color: i === 4 ? P.accent : P.line, width: 1 }, rectRadius: 0.08, objectName: `처리 ${i + 1}` });
    text(s, `${i + 1}. ${h}`, rx + 0.2, y + 0.04, rw - 0.4, 0.3, { fontFace: P.font, bold: true, fontSize: 14, color: P.ink });
    text(s, d, rx + 0.2, y + 0.34, rw - 0.4, 0.3, { fontFace: P.font, fontSize: 11.5, color: P.muted });
  });
  chip(s, "프리미엄 전용 · 하루 30회", rx, TOP - 0.05 + 5 * (bh + gap) + 0.02, 2.6, { fill: P.accent, color: "FFFFFF", fontFace: P.font, fontSize: 13, h: 0.36 });
  notes(s, [
    "1. 학부모가 리포트를 보며 자연어로 질문(예: \"이번 주 따져 보기 답은 지난주와 뭐가 달라?\")",
    "2. 에이전트가 권한을 확인하고 학습 기록을 조회, 수치는 LLM이 아니라 코드가 계산",
    "3. 답의 숫자·따옴표 인용을 실제 기록과 대조, 맞지 않으면 규칙 응답으로 바꿈",
    "4. 프리미엄 전용, 하루 30회",
    "[캡처 필요] /parent/report?view=chat",
    "근거: functional-spec.md FN-AGT-02·05·06·P25, report/ai.md 분석 그래프",
  ]);
}
// S15 관리자 ② 운영 살피기
{
  const s = content("03 서비스 기능 · 관리자 ② 운영 살피기", "고치는 것도 사람이", "SCREEN_ADMIN");
  screenSlot(s, "/admin/home 운영 홈", X, TOP - 0.05, IW, 2.95, "처리 대기 건수");
  const sw = (IW - 2 * 0.2) / 3;
  [["/admin/expressions", "표현 검토"], ["/admin/models", "모델 승인"], ["/admin/usage", "AI 사용량"]].forEach(([r, n], i) => {
    slot(s, "캡처", `${n}\n${r}`, X + i * (sw + 0.2), TOP + 3.1, sw, 1.6);
  });
  const rx = X + IW + 0.45;
  points(s, rx, R - rx, [
    ["신고 → 검토 → 정정", "판정을 고쳐도 원판정은 지우지 않고 정정 기록을 쌓음. 영향받은 리포트에 안내"],
    ["표현 검토", "경계 구간 답변에 라벨. 이름·ID 없이 글만, 열람마다 감사 기록"],
    ["승인한 모델만 켜짐", "되돌리기 가능. AI 사용량에서 실패율·지연·토큰·비용 확인"],
  ], { ...AP, headSize: 18, bodySize: 14 });
  notes(s, [
    "1. 학생은 판정을, 학부모는 분석 답변·리포트를 신고 → 관리자 검토. 판정이 틀렸으면 정정하고, 원판정은 지우지 않은 채 정정 기록을 쌓음. 영향받은 리포트·대화에는 정정 안내 표시(정정은 판정만 가능)",
    "2. 표현 검토: 경계 구간 답변에 라벨. 이름·ID 없이 글만 보이고 열람마다 감사 기록",
    "3. 모델·프롬프트는 승인한 버전만 켜지고 되돌릴 수 있음. AI 사용량 화면에서 호출 종류별 실패율·지연·토큰·비용 확인",
    "[캡처 필요] /admin/home, /admin/expressions, /admin/models, /admin/usage",
    "근거: functional-spec.md FN-SUP-01~03·FN-ADM-18·24, SupportService.kt, report/core-gateway.md AI 사용량(#1067)",
  ]);
}

// =====================================================================
// 4. 서비스 전체 구조
// =====================================================================
section("04", "서비스 전체 구조", "", [0, 2]);
// S17 기술 스택
{
  const s = content("04 서비스 전체 구조 · 기술 스택", "서비스 5개, 언어 3개, 클러스터 1개");
  const rows = [
    ["프론트", ["React 19", "TypeScript", "Vite", "Tailwind CSS", "TanStack Query"]],
    ["백엔드", ["Spring Boot 3 · Kotlin (core·learning)", "FastAPI · LangGraph (ai)", "PyTorch · Transformers (scoring)", "SQLAlchemy · Jinja2 · Playwright (report)"]],
    ["데이터·메시징", ["PostgreSQL 17 (RDS) + pgvector", "Redis", "RabbitMQ", "S3"]],
    ["인프라", ["AWS EKS", "Karpenter", "HPA", "ALB", "CloudFront", "SageMaker", "Argo CD", "GitHub Actions (OIDC)", "ECR"]],
    ["관측", ["OpenTelemetry", "Prometheus", "Grafana", "Tempo", "Discord 경보"]],
  ];
  const lw = 1.85, cx0 = X + lw + 0.25, maxX = R, chH = 0.42, rowGap = 0.22;
  let y = TOP;
  rows.forEach(([label, items]) => {
    let x = cx0, lines = 1;
    const placed = items.map((t) => {
      const w = 0.4 + [...t].reduce((a, c) => a + (/[가-힣]/.test(c) ? 0.165 : c === " " ? 0.05 : 0.095), 0);
      if (x + w > maxX) { x = cx0; lines++; }
      const p = { t, x, line: lines - 1, w };
      x += w + 0.14;
      return p;
    });
    const rh = lines * chH + (lines - 1) * 0.12;
    chip(s, label, X, y + (rh - chH) / 2, lw, { fontSize: 14, h: chH });
    placed.forEach((p) => chip(s, p.t, p.x, y + p.line * (chH + 0.12), p.w, { fill: S.soft, line: S.line, fontSize: 13, h: chH, name: p.t }));
    y += rh + rowGap;
  });
  caption(s, "배포된 것만 적음", X, y + 0.05);
  notes(s, [
    "1. 업무 API는 Kotlin, AI·모델·리포트는 Python으로 나눔",
    "2. 메시징은 Kafka보다 운영 부담이 작은 RabbitMQ",
    "3. 표에서 뺀 것: Langfuse(계측 코드만 있고 미연결), KEDA·Spot(미사용). 질문이 오면 \"예정\"으로 답함",
    "근거: architecture.md 6장(6장 표의 Langfuse·KEDA 행은 현재 상태와 다름), report/infra.md 2.3",
  ]);
}
// S18 시스템 아키텍처
{
  const s = content("04 서비스 전체 구조 · 시스템 아키텍처", "공개 입구는 하나, 나머지는 사설망 안에");
  imageCard(s, "시스템 아키텍처", "docs/presentation/images/system-architecture-review.png", 4400, 2480, X, TOP - 0.15, CW, BOTTOM - TOP + 0.1, "FFFFFF");
  notes(s, [
    "(물리 배치만 말하고, 서비스 나눔·통신은 S19, 클러스터는 S20에서)",
    "1. 입구는 CloudFront 하나. 웹은 S3, /api/*는 ALB를 거쳐 core로. 공개 API는 core뿐",
    "2. EKS 노드와 RDS는 private subnet에 있고, 외부 LLM·결제 호출은 NAT로 나감. S3는 Gateway 엔드포인트라 NAT를 거치지 않음",
    "3. 리포트 sLLM은 같은 계정·VPC의 SageMaker라 학생 글이 AWS 밖으로 나가지 않음",
    "그림: images/system-architecture-review.png (검토 반영판, 원본 images/src/system-architecture-review.html)",
    "근거: architecture.md 1.2·4.3, infra.md 9.26",
  ]);
}
// S19 서비스 나눔과 이벤트 기반 통신
{
  const s = content("04 서비스 전체 구조 · MSA·EDA", "기다리는 일은 바로, 오래 걸리는 일은 메시지로");
  const lw = 5.35;
  head(s, "서비스 5개", X, TOP - 0.1, lw, { fontSize: 18 });
  const svc = [
    ["core", "공개 API·인증·결제·알림"],
    ["learning", "미션·기록·규칙 판정·추억 검색"],
    ["ai", "LangGraph·LLM 호출(판정·되묻기·분석·서술·초안)"],
    ["scoring", "M2 점수·M1 수학 점검·표현 분류"],
    ["report", "리포트·추억 그림책 PDF (report-api / report-worker)"],
  ];
  svc.forEach(([n, d], i) => {
    const y = TOP + 0.45 + i * 0.6;
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: X, y, w: lw, h: 0.5, fill: { color: S.soft }, line: { color: S.line, width: 1 }, rectRadius: 0.08, objectName: `서비스 ${n}` });
    text(s, n, X + 0.15, y, 1.15, 0.5, { fontFace: S.head, fontSize: 15, valign: "middle" });
    text(s, d, X + 1.3, y, lw - 1.4, 0.5, { fontSize: 12.5, valign: "middle" });
  });
  caption(s, "서비스마다 자기 DB, ai·scoring은 DB 없음", X, TOP + 3.5, lw);
  const rx = X + lw + 0.4, rw = R - rx;
  head(s, "통신 방식", rx, TOP - 0.1, rw, { fontSize: 18 });
  table(s, [
    ["무슨 일", "방식", "예"],
    ["사용자가 기다리는 일", "동기 HTTP (+SSE)", "답변 제출·판정·되묻기·분석 대화"],
    ["오래 걸리는 일", "명령 메시지", "report.generate · memorybook.generate → report-worker"],
    ["상태 알림", "이벤트", "report.completed · student.deleted · model.version.activated · llm.usage.recorded"],
  ], rx, TOP + 0.45, [1.55, 1.3, rw - 2.85], { fontSize: 12, rowH: [0.4, 0.7, 0.8, 0.95] });
  const by = 5.55;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: X, y: by, w: CW, h: 0.8, fill: { color: S.yellow }, line: { type: "none" }, rectRadius: 0.12, objectName: "신뢰성 띠" });
  text(s, [
    { text: "메시지 신뢰성  ", options: { fontFace: S.head, fontSize: 15 } },
    { text: "Outbox(DB 저장과 발행을 한 트랜잭션) → 소비 실패 시 1·5·15분 재시도 → DLQ   |   멱등 소비(processed_event)   |   CloudEvents 봉투", options: { fontSize: 14 } },
  ], X + 0.3, by, CW - 0.6, 0.8, { valign: "middle" });
  notes(s, [
    "1. 기능 경계로 5개로 나눔. 업무 API는 Kotlin, AI·모델·리포트는 Python 서비스로 떼어 따로 배포·확장함. 서킷 브레이커를 기능마다 나눠 한 기능의 ai 장애가 다른 호출까지 막지 않음",
    "2. 학생 삭제는 student.deleted 이벤트 하나로 learning·report가 각자 지우고 완료를 보고함. 보내는 쪽이 받는 쪽을 몰라 소비자가 늘어도 생산자는 바꾸지 않음",
    "3. 메시지 유실 대비: DB 변경과 발행을 같은 트랜잭션에 묶는 Outbox, 3회 재시도 후 DLQ, 관리자 화면에서 DLQ 현황 확인",
    "[표현 주의] KEDA(큐 길이로 report-worker 0~N 확장)는 설계·로컬 설정만 있고 prod 미적용이라 말하지 않음. 질문이 오면 \"예정\"",
    "근거: architecture.md 1.1·1.3·1.4·1.6",
  ]);
}
// S20 쿠버네티스 운영 클러스터
{
  const s = content("04 서비스 전체 구조 · 쿠버네티스", "평소엔 작게, 몰리면 늘리고, 기본은 막는다");
  const lw = 6.3;
  slot(s, "그림", "EKS 클러스터 그림", X, TOP - 0.05, lw, 4.35,
    "namespace 4개: app(서비스 5개 + 재학습 CronJob) · platform(RabbitMQ·Redis) · observability(Collector·Prometheus·Tempo·Grafana) · argocd\n노드그룹: application t3.medium 2대 / platform-observability t3.medium 2대(taint)\nHPA core·learning·ai 1~3개(CPU 70%) · Karpenter application-burst 평소 0대");
  const rx = X + lw + 0.4, rw = R - rx;
  const blocks = [
    ["왜 EKS", "control plane HA·업그레이드를 AWS가 맡음. 직접 구축과 비용 차이 작음(수수료 시간당 $0.10)"],
    ["배치", "상태 저장(RabbitMQ·Redis·관측)은 전용 노드, 앱은 앱 노드"],
    ["확장", "HPA가 Pod를, 자리가 없으면 Karpenter가 노드를 늘림. 데모 외 기간엔 노드 0대 + RDS 정지"],
    ["보안", "NetworkPolicy 기본 거부 + 필요한 호출만 허용 · Pod Identity(서비스별 IAM) · Secrets Manager → ESO"],
  ];
  blocks.forEach(([h, d], i) => {
    const y = TOP - 0.05 + i * 1.12;
    head(s, h, rx, y, rw, { fontSize: 17, h: 0.36 });
    text(s, d, rx, y + 0.38, rw, 0.7, { fontSize: 13.5, color: S.sub });
  });
  caption(s, "HPA·Karpenter는 구성만 했고 부하로 늘어나는 것은 실측하지 않음 · Spot·KEDA·앱 PDB 미적용", X, 6.25);
  notes(s, [
    "1. 왜 EKS: control plane HA·업그레이드를 AWS가 맡아 12/7 일정 안 운영 부담을 줄임. 직접 구축도 control plane EC2가 필요해 비용 차이가 작음(EKS 수수료 시간당 $0.10)",
    "2. 상태 저장(RabbitMQ·Redis·관측)은 전용 노드, 앱은 앱 노드에 둠. 부하가 오면 HPA가 Pod를, 자리가 없으면 Karpenter가 노드를 늘림",
    "3. 서비스 사이 통신은 기본으로 막고 필요한 호출만 열며, AWS 권한도 서비스별로 나눔",
    "4. 데모 외 기간에는 노드 0대 + RDS 정지로 비용을 줄임",
    "[표현 주의] \"늘어나는 것을 확인했다\"고 말하지 않음. Spot·KEDA·앱 PDB는 미적용. 배포(Argo CD)는 S37에서",
    "[그림 필요] EKS 간단 그림(새로 그리거나 S18 그림의 EKS 부분 확대 — 확인 필요)",
    "근거: architecture.md 4.1~4.4, report/infra.md 4·6·9.26",
  ]);
}
// S21 데이터 흐름(레벨 1)
{
  const s = content("04 서비스 전체 구조 · 데이터 흐름 레벨 1", "누가 어떤 데이터를 넣고, 무엇을 받는가");
  imageCard(s, "DFD 레벨 1", "docs/presentation/images/dfd-level1.png", 2940, 1520, X, TOP - 0.15, CW, BOTTOM - TOP + 0.1, "FFFFFF");
  notes(s, [
    "1. 외부 개체: 관리자·학생·학부모·외부 LLM API·리포트 sLLM",
    "2. 처리 5개: 콘텐츠 생성·게시 → 미션 학습 → AI 피드백 → 리포트 생성 → 분석 대화",
    "3. 외부 LLM으로 가는 화살표에는 학생 이름·ID가 없음. 5장에서 3번(피드백)과 4번(리포트)을 레벨 2로 펼침",
    "근거: images/src/dfd-level1.html, architecture.md 1.4·1.5",
  ]);
}

// =====================================================================
// 5. AI/LLM 활용 구조
// =====================================================================
section("05", "AI/LLM 활용 구조", "LLM이 만들고, 코드가 검사하고, 사람이 결정한다", [0, 3]);
// S23 어디에 어떤 모델을 쓰나
{
  const s = content("05 AI/LLM 활용 구조 · 호출별 모델", "일은 작은 모델에게, 검사는 코드에게");
  const cols = [
    ["생성", [["테마 글", "gpt-6-luna"], ["테마 검토", "gpt-6.1-terra"], ["장면 그림", "gpt-image-2.6-sunburst"], ["영상", "veo-3.1-fast"], ["미션 초안", "gpt-6-luna"]]],
    ["학습", [["판정·되묻기", "gpt-6-luna"], ["교차 확인 M2", "klue/roberta"], ["표현 필터", "KoELECTRA-small 증류"]]],
    ["리포트", [["서술·저녁 질문·대표 답변 설명", "Gemma + LoRA (SageMaker)"], ["분석 대화", "gpt-6-luna"], ["추억 검색 임베딩", "text-embedding-3-small"]]],
  ];
  const cw = (CW - 2 * GAP) / 3, ch = 4.75;
  cols.forEach(([name, rows], i) => {
    const cx = X + i * (cw + GAP);
    card(s, `모델 ${name}`, cx, TOP - 0.05, cw, ch);
    chip(s, name, cx + 0.3, TOP + 0.2, 1.2, { fontSize: 15 });
    rows.forEach(([call, model], j) => {
      const y = TOP + 0.85 + j * 0.76;
      text(s, call, cx + 0.3, y, cw - 0.6, 0.32, { fontSize: 14 });
      chip(s, model, cx + 0.3, y + 0.33, Math.min(cw - 0.6, 0.4 + model.length * 0.105), { fill: S.soft, line: S.line, fontSize: 12, h: 0.32 });
    });
  });
  notes(s, [
    "1. 실시간 호출은 저가 모델 하나(luna)로 통일하고, 품질은 코드 검사로 보완 → BM 원가 조건과 연결",
    "2. 테마는 생성과 검토를 다른 모델로 나눠 서로 확인",
    "3. 리포트는 AI Hub 데이터로 학습한 sLLM(Gemma LoRA)을 AWS 안에서 씀",
    "근거: backend/ai-service/app/config.py, infrastructure/gitops/environments/prod/ai-service.json, ai.md 19절",
  ]);
}
// S24 생성 — 주간 테마 파이프라인
{
  const s = content("05 AI/LLM 활용 구조 · 생성", "사람이 반복 확인할 일을 코드로");
  const lw = 7.3;
  slot(s, "그림", "주간 테마 파이프라인 (LangGraph)", X, TOP - 0.05, lw, 4.75,
    "계획 → 검사 → 미션×5 → 대화 → 검토 → 그림 → 영상 → 움직임\n코드 검사 단계(단서 논리·금지 컷)에 주황 표시");
  const rx = X + lw + GAP, rw = R - rx, ch = 2.05;
  [["수사 연결 문장·문제 소재 불일치", "44/100 → 0/100", "100건 기준"], ["그림에 나오면 안 되는 대상 이름이 남은 컷", "10건 → 0건", "60건 기준"]].forEach(([h, n, d], i) => {
    const y = TOP - 0.05 + i * (ch + GAP);
    card(s, `개선 수치 ${i + 1}`, rx, y, rw, ch);
    text(s, h, rx + 0.3, y + 0.2, rw - 0.6, 0.6, { fontSize: 14, color: S.sub });
    text(s, n, rx + 0.3, y + 0.8, rw - 0.6, 0.8, { fontFace: S.head, fontSize: 27, valign: "middle" });
    text(s, d, rx + 0.3, y + 1.6, rw - 0.6, 0.3, { fontSize: 11, color: S.sub });
  });
  caption(s, "고친 전후로 같은 요청을 반복 생성해 측정", rx, TOP - 0.05 + 2 * ch + GAP + 0.1, rw);
  notes(s, [
    "1. LangGraph로 단계를 나누고, 단서 논리·금지 컷 같은 검사는 코드가 판정",
    "2. 고친 전후로 같은 요청을 반복 생성해 측정",
    "3. 사람은 최종 선택·편성·게시만. 말투처럼 치명적이지 않은 것은 관리자 검수에 맡김",
    "[그림 필요] 가로 파이프라인 그림",
    "근거: ai.md 17.6·17.8·23.5·27절, 목차 초안 H3",
  ]);
}
// S25 학습 — 판정과 되묻기
{
  const s = content("05 AI/LLM 활용 구조 · 학습", "근거가 없으면 판정하지 않습니다");
  const ih = 3.75;
  imageCard(s, "DFD 레벨 2 피드백", "docs/presentation/images/dfd-level2-feedback.png", 2800, 1300, X, TOP - 0.15, CW, ih, "FFFFFF");
  const y = TOP - 0.15 + ih + 0.3;
  text(s, "보류 사유 (검사 순서)", X, y, 2.4, 0.5, { fontFace: S.head, fontSize: 16, valign: "middle" });
  const items = ["너무 짧음", "범위 밖", "근거 부족", "인용 불일치"];
  const x0 = X + 2.5, aw = 0.45, cw = (R - x0 - 3 * aw) / 4;
  items.forEach((t, i) => {
    chip(s, t, x0 + i * (cw + aw), y, cw, { fill: i < 2 ? S.soft : S.yellow, line: i < 2 ? S.line : undefined, fontSize: 15, h: 0.5 });
    if (i < 3) arrow(s, x0 + i * (cw + aw) + cw, y + 0.05, aw, S.line);
  });
  caption(s, "너무 짧음·범위 밖은 LLM 호출 전에 거름", x0, y + 0.6, R - x0);
  notes(s, [
    "1. LLM은 점수를 매기지 않고 기준표 요소별 근거 구절만 찾음. 코드가 그 구절이 답에 실제 있는지 대조",
    "2. 너무 짧은 답·범위 밖은 LLM 호출 전에 걸러 비용도 아낌. 예시 답은 LLM에 보내지 않고 유출 검사에만 씀",
    "3. 되묻기는 생성 뒤 정답·금지어 유출을 검사하고, 실패하면 한 번 재생성, 그래도 실패하면 질문 은행에서 꺼냄",
    "4. M2 승인 범위에서는 채점 모델과 교차 확인, 어긋나면 보류",
    "근거: images/src/dfd-level2-feedback.html, ai.md 1절 앞부분·보류 순서",
  ]);
}
// S26 리포트 — 서술과 분석 대화
{
  const s = content("05 AI/LLM 활용 구조 · 리포트", "LLM은 고르고, 코드는 맞춰 본다");
  const cw = (CW - GAP) / 2;
  head(s, "주간 서술 · 대표 답변 설명", X, TOP - 0.15, cw, { fontSize: 17, h: 0.4 });
  imageCard(s, "DFD 레벨 2 리포트", "docs/presentation/images/dfd-level2-report.png", 2680, 1380, X, TOP + 0.3, cw, 3.3, "FFFFFF");
  const rx = X + cw + GAP;
  head(s, "분석 대화 (LangGraph 그래프 1개)", rx, TOP - 0.15, cw, { fontSize: 17, h: 0.4 });
  slot(s, "그림", "분석 대화 그래프", rx, TOP + 0.3, cw, 3.3, "분류 → 조회 → 계산 → 답 → 검사, 실패 분기 3개");
  bullets(s, [
    "주간 서술: LLM은 “후보 번호 + 원문 구절”만 고르고 report가 원문과 대조, 실패하면 템플릿 요약",
    "대표 답변 설명(Gemma LoRA): 금지어·숫자 든 문장은 버리고, 실패하면 설명 없이 발행",
  ], X, TOP + 3.75, cw, 1.1, { fontSize: 13.5, space: 4 });
  bullets(s, [
    "조회 도구 5개는 LLM이 아니라 질문 유형별 표로 정해 엉뚱한 조회를 막음",
  ], rx, TOP + 3.75, cw, 1.1, { fontSize: 13.5, space: 4 });
  notes(s, [
    "1. 주간 서술: LLM은 \"후보 번호 + 원문 구절\"만 고르고 report가 원문과 대조. 실패하면 템플릿 요약",
    "2. 대표 답변 설명은 Gemma LoRA. 금지어·숫자가 든 문장은 버리고, 실패하면 \"설명 미포함\"으로 리포트는 그대로 발행",
    "3. 분석 대화는 LangGraph 그래프 하나. 조회 도구 5개는 LLM이 아니라 질문 유형별 표로 정해 엉뚱한 조회를 막음",
    "[표현 주의] \"오케스트레이터 + 서브 에이전트\" 표현은 쓰지 않음(구현은 분기 그래프 1개)",
    "[그림 필요] 분석 대화 그래프",
    "근거: images/src/dfd-level2-report.html, ai.md 분석 그래프·24·25절, report/planning.md 4절",
  ]);
}
// S27 사람이 개입하는 곳과 개인정보
{
  const s = content("05 AI/LLM 활용 구조 · 사람의 개입과 개인정보", "실시간은 코드가, 공개와 배포는 사람이");
  table(s, [
    ["흐름", "LLM·모델", "코드", "사람"],
    ["주간 테마", "초안 생성", "단서·금지 컷 검사", { text: "장면 선택·편성·게시", options: { fill: { color: "FFF3C4" } } }],
    ["미션", "성취기준 기반 초안", "필수 항목·정답 노출 검사", { text: "채택·수정·게시", options: { fill: { color: "FFF3C4" } } }],
    ["판정", "근거 구절 찾기", "원문 대조·보류", { text: "신고 검토·정정", options: { fill: { color: "FFF3C4" } } }],
    ["표현 필터", "경계 구간 검토 대기", "주 1회 재학습·평가", { text: "라벨·활성화 승인", options: { fill: { color: "FFF3C4" } } }],
    ["모델·프롬프트", "품질 지표 수집", "사전 검사", { text: "승인·되돌리기", options: { fill: { color: "FFF3C4" } } }],
  ], X, TOP - 0.05, [2.1, 3.1, 3.2, CW - 8.4], { fontSize: 14, rowH: 0.5 });
  const cy = 5.5, cw = (CW - 2 * 0.2) / 3;
  text(s, "개인정보", X, cy - 0.45, 2, 0.4, { fontFace: S.head, fontSize: 16, valign: "middle" });
  ["이름·ID는 외부 AI로 보내지 않음", "리포트 sLLM은 AWS 안", "관리자는 이름 없이 글만, 열람마다 감사 기록"].forEach((t, i) => {
    chip(s, t, X + i * (cw + 0.2), cy, cw, { fill: S.soft, line: S.line, fontSize: 13.5, h: 0.6 });
  });
  notes(s, [
    "1. 학생 실시간 판정과 학부모 대화는 사람이 매번 볼 수 없어 코드 검사와 \"근거 없으면 보류\"로 대신함",
    "2. 무엇을 공개하고 어떤 모델을 켤지는 모두 사람이 결정",
    "3. 판정·되묻기·분석은 이름·ID를 뺀 글을 OpenAI로 보냄(리포트 3종만 AWS 안 Gemma). 이 경계를 그대로 말함",
    "[표현 주의] \"모든 곳에 사람이 있다\"고 말하지 않음",
    "근거: 목차 초안 H2·H3, functional-spec.md NFR-SEC-03·FN-ADM-24, architecture.md 7장",
  ]);
}

// =====================================================================
// 6. 실험 및 성능 결과
// =====================================================================
section("06", "실험 및 성능 결과", "무엇을 쟀고, 어디까지 말할 수 있나", [1, 0]);
// S29 AI 판정은 믿을 만한가
{
  const s = content("06 실험 · 판정 일치도", "사람끼리 맞는 만큼, AI도 사람과 맞았다");
  const lw = 7.4, ch = 4.4;
  card(s, "차트 카드", X, TOP - 0.05, lw, ch);
  // 원천: evaluation/results/judgment/judgment-p11@1__judge@2__gpt-6-luna.json (missions), report/ai.md 62~69행
  const labels = ["전체", "분석", "평가", "창의", "해결", "성찰"];
  s.addChart(pres.charts.BAR, [
    { name: "사람-사람", labels, values: [0.809, 0.755, 0.944, 0.826, 0.701, 0.856] },
    { name: "사람-AI", labels, values: [0.792, 0.845, 0.740, 0.857, 0.676, 0.784] },
  ], barOpts({
    x: X + 0.25, y: TOP + 0.1, w: lw - 0.5, h: ch - 0.3, chartColors: [C[0], C[1]],
    showTitle: true, title: "결과 QWK (미션별)", showLegend: true, legendPos: "t",
    valAxisMinVal: 0, valAxisMaxVal: 1, valAxisMajorUnit: 0.2, dataLabelFormatCode: "0.000", dataLabelFontSize: 9,
  }));
  const rx = X + lw + GAP, rw = R - rx;
  card(s, "해설 카드", rx, TOP - 0.05, rw, ch, S.soft);
  head(s, "읽는 법", rx + 0.3, TOP + 0.15, rw - 0.6, { fontSize: 18 });
  bullets(s, [
    "전체 QWK: 사람-사람 0.809 / 사람-AI 0.792",
    "요소 일치율: 0.880 / 0.875",
    "인용을 지어내 보류한 경우 0건",
    "약한 곳: 해결 0.676·보류 25%, 평가 0.740(사람끼리 0.944)",
  ], rx + 0.3, TOP + 0.7, rw - 0.6, 3.4, { fontSize: 14.5 });
  caption(s, "팀이 만든 답안 100건(5개 미션 × 20), 평가자 2명은 기준표를 아는 팀원, 1회 실행. 사람-AI는 보류 12건 제외(88건). 실제 학생 글 아님, 허용 기준 미정", X, 6.12, CW, { h: 0.45 });
  notes(s, [
    "1. 같은 답안 100건을 사람 둘과 AI가 각각 판정해 일치도를 비교",
    "2. 전체로는 사람끼리(0.809)와 사람-AI(0.792)가 비슷. 인용을 지어낸 경우는 0건",
    "3. 약한 곳도 보임: 문제 해결 미션 0.676·보류 25%, 평가 미션 0.740(사람끼리 0.944)",
    "4. 실제 학생 글이 아니라는 한계. 허용 기준은 아직 정하지 않음",
    "근거: ai.md 1절 \"기준선 결과 (#585)\", evaluation/results/judgment/",
  ]);
}
// S30 리포트 sLLM: 왜, 어디서
{
  const s = content("06 실험 · 리포트 sLLM", "데이터가 밖으로 못 나가서, 모델을 안으로");
  const ch = 4.35, w1 = 3.3, w2 = 4.0, w3 = CW - w1 - w2 - 2 * GAP;
  card(s, "왜 sLLM", X, TOP - 0.05, w1, ch, S.soft);
  head(s, "왜 sLLM", X + 0.3, TOP + 0.1, w1 - 0.6, { fontSize: 18 });
  bullets(s, [
    "AI Hub 71818 전문가 문장은 외부 LLM API로 보낼 수 없음",
    "학생 글이 AWS 밖으로 나가지 않게",
  ], X + 0.3, TOP + 0.65, w1 - 0.6, 1.8, { fontSize: 14 });
  head(s, "운영", X + 0.3, TOP + 2.45, w1 - 0.6, { fontSize: 16, h: 0.35 });
  text(s, "평소 0대, 깨어나는 데 20.5분 → 일요일 23:30 예약 확장, 월 약 $35", X + 0.3, TOP + 2.85, w1 - 0.6, 1.3, { fontSize: 13.5, color: S.sub });
  const x2 = X + w1 + GAP;
  card(s, "기반 vs LoRA", x2, TOP - 0.05, w2, ch);
  head(s, "기반 vs LoRA (상세 설명 15회)", x2 + 0.25, TOP + 0.1, w2 - 0.5, { fontSize: 16 });
  table(s, [
    ["지표", "기반", "LoRA"],
    ["최대 길이에서 잘림", "7/15", { text: "1/15", options: { fill: { color: "FFF3C4" } } }],
    ["규칙 통과", "8/15", { text: "14/15", options: { fill: { color: "FFF3C4" } } }],
    ["지연 p50", "5.14초", "5.69초"],
  ], x2 + 0.25, TOP + 0.7, [1.7, 0.9, w2 - 0.5 - 2.6], { fontSize: 13, rowH: 0.55 });
  text(s, "지연은 0.5초 늘었지만 배치 작업이라 사용자가 기다리지 않음", x2 + 0.25, TOP + 3.1, w2 - 0.5, 0.9, { fontSize: 13, color: S.sub });
  const x3 = x2 + w2 + GAP;
  card(s, "서빙 비교", x3, TOP - 0.05, w3, ch);
  s.addChart(pres.charts.BAR, [{ name: "상세 설명 1건(초)", labels: ["클러스터 CPU", "GPU", "SageMaker g6e"], values: [50.2, 16.4, 5] }], barOpts({
    x: x3 + 0.15, y: TOP + 0.05, w: w3 - 0.3, h: ch - 0.2, chartColors: [C[0]], showLegend: false,
    showTitle: true, title: "상세 설명 1건 지연(초)", catAxisLabelFontSize: 11, dataLabelFormatCode: "0.0",
  }));
  caption(s, "같은 가상 글 1편 15회, 의미 품질은 사람 검수 50건으로 따로 확인. SageMaker는 약 5초. 범용 LLM 대비 품질 우위는 주장하지 않음", X, 6.12, CW, { h: 0.45 });
  notes(s, [
    "1. sLLM을 쓴 이유는 성능이 아니라 데이터 조건",
    "2. LoRA를 붙이니 설명이 잘리지 않고 형식을 지킴. 지연은 0.5초 늘었지만 배치 작업이라 사용자가 기다리지 않음",
    "3. CPU는 너무 느리고 RunPod 서버리스는 콜드 대기 191~315초에 데이터가 밖으로 나가 SageMaker GPU를 고름. 비용은 배치 시간에만 켜서 줄임",
    "근거: infra.md 9.13, architecture.md 7장, report/gemma-explanation-validation.md, report/explanation-output-review.md, docs/outputs/[모델링 및 평가]자체_sLLM_인공지능_사고뭉치_v0.4.0.pdf",
  ]);
}
// S31 추억 검색: 기간이 섞이지 않게
{
  const s = content("06 실험 · 추억 검색", "‘지난달 둘째 주’를 코드가 계산하자");
  const pairs = [
    ["다른 기간 기록이 섞인 질문 비율", [0.108, 0], "0.000", "기준 ≤ 0.10"],
    ["Recall@3", [0.626, 0.984], "0.000", ""],
    ["응답 시간 p95 (초)", [5.5, 3.7], "0.0", "목표 2초"],
  ];
  const cw = (CW - 2 * GAP) / 3, ch = 2.85;
  pairs.forEach(([title, [b, a], fmt, note], i) => {
    const cx = X + i * (cw + GAP);
    card(s, `차트 ${i + 1}`, cx, TOP - 0.05, cw, ch);
    s.addChart(pres.charts.BAR, [
      { name: "고치기 전", labels: [""], values: [b] },
      { name: "고친 뒤", labels: [""], values: [a] },
    ], barOpts({
      x: cx + 0.15, y: TOP + 0.0, w: cw - 0.3, h: ch - 0.15, chartColors: [C[0], C[1]],
      showTitle: true, title: title, titleFontSize: 13, showLegend: true, legendPos: "b", legendFontSize: 11,
      dataLabelFormatCode: fmt, valAxisMinVal: 0, valAxisHidden: true, valGridLine: { style: "none" }, barGapWidthPct: 40,
    }));
    if (note) text(s, note, cx + cw - 1.55, TOP + 0.45, 1.4, 0.3, { fontSize: 11, color: S.sub, align: "right" });
  });
  const ey = TOP - 0.05 + ch + 0.2, eh = 1.2;
  card(s, "해설 카드", X, ey, CW, eh, S.soft);
  bullets(s, [
    "벡터 + 키워드 하이브리드(RRF)로 상위 3개를 찾고, 설명에는 근거 번호를 붙임",
    "기록이 많을수록 다른 기간이 섞임(기록 30개 0.05 → 260개 0.15) → “N째 주”를 LLM이 아니라 코드가 계산, 질의 변환이 실패해도 기간을 지킴",
  ], X + 0.3, ey + 0.15, CW - 0.6, eh - 0.25, { fontSize: 14, space: 4 });
  caption(s, "가상 학생 기록, 질문 120개. 정답표는 사람이 아닌 Claude가 확인. 응답 시간 3.7초는 아직 목표(2초)보다 김", X, 6.08);
  notes(s, [
    "1. 추억 검색은 벡터 + 키워드 하이브리드(RRF)로 상위 3개를 찾고, 설명은 근거 번호를 붙임",
    "2. 기록이 많을수록 다른 기간 기록이 섞이는 문제(기록 30개 0.05 → 260개 0.15)를 찾음",
    "3. \"N째 주\"를 LLM이 아니라 코드가 계산하고, 질의 변환이 실패해도 기간을 지키게 고쳐 섞임 0",
    "4. 응답 시간 3.7초는 아직 목표(2초)보다 김",
    "근거: report/retention-expansion.md 18절(18.5·18.6), evaluation/results/memory/",
  ]);
}
// S32 표현 필터: 아이 말투를 잡게
{
  const s = content("06 실험 · 표현 필터", "작고 빠른 모델로, 아이 말투까지");
  statCards(s, [
    ["속도", "99ms", "1,200자 p95 (이전 767ms)"],
    ["아이 말투", "76/100", "아이 말투 모욕 문장 탐지 (이전 34)"],
    ["오탐", "0/16,385", "실제 초5·6 답에서 잘못 막은 글"],
  ], TOP + 0.1, 3.1, 46);
  caption(s, "아이 말투 문장은 Claude가 지은 것이라 수치가 부풀었을 수 있음. 어른 시험셋 탐지율은 이전 모델보다 낮음(71.58% → 66.79%). 운영 Pod p95는 332ms", X, 5.3, CW, { h: 0.5, fontSize: 13 });
  notes(s, [
    "(시간 조정) 요점 1·2를 한 문장으로 합치고 수치 카드만 짚음",
    "1. 첫 모델은 어른 혐오 표현 데이터로 학습해 아이 말투 모욕을 잘 못 잡음",
    "2. 큰 모델에서 작은 모델로 증류해 속도는 8배 빠르게, 아이 모욕 탐지는 2배로",
    "3. 실제 초등 답 1만 6천여 개에서 잘못 막은 글 0개. 어른 기준 일부는 미달이라 한계로 남김",
    "근거: ml/tox/results/eval_tox.md, report/learning.md 표현 분류 모델 교체(#690 후속), infra.md 9.26.3",
  ]);
}

// =====================================================================
// 7. 데모
// =====================================================================
{
  const s = section("07", "데모", "www.sagomungchi.co.kr", null);
  slot(s, "그림", "접속 QR", 9.0, 2.0, 3.0, 3.0, "www.sagomungchi.co.kr");
  notes(s, ["실제 배포 환경에서 시연함을 알림", "[준비] 접속 QR 이미지"]);
}
// S34 시연 순서
{
  const s = content("07 데모 · 시연 순서", "관리자 → 학생 → 학부모, 3분");
  const steps = [
    ["관리자", "30초", "운영 홈 → 테마 검수 장면 비교 → 게시 편성표", A.accent, "FFFFFF"],
    ["학생", "90초", "PIN 로그인 → 우리 집 → 장면 대화 → 답 → 되묻기 → 보완 답 → 정답·돌아보기", S.accent, S.ink],
    ["학부모", "60초", "일일 리포트 → 주간 리포트 원문 인용 → 리포트 대화 질문 1개", P.accent, "FFFFFF"],
  ];
  const aw = 0.45, cw = (CW - 2 * aw) / 3, ch = 3.4;
  steps.forEach(([who, t, flow, fill, color], i) => {
    const cx = X + i * (cw + aw);
    card(s, `시연 ${who}`, cx, TOP + 0.2, cw, ch);
    chip(s, who, cx + 0.35, TOP + 0.55, 1.3, { fill, color, fontSize: 16, h: 0.45 });
    text(s, t, cx + 0.35, TOP + 1.2, cw - 0.7, 0.9, { fontFace: S.head, fontSize: 40, valign: "middle" });
    text(s, flow, cx + 0.35, TOP + 2.2, cw - 0.7, 1.45, { fontSize: 14.5, color: S.sub });
    if (i < 2) arrow(s, cx + cw, TOP + 0.2 + ch / 2 - 0.2, aw, S.line);
  });
  notes(s, [
    "[시연 대본]",
    "1. 관리자 30초: 운영 홈 대기 건수 → 테마 검수 상세에서 장면 비교 → 게시 관리 편성표",
    "2. 학생 90초: PIN 로그인 → 우리 집 → 오늘 장면 대화 → 짧은 답 제출 → 되묻기 → 보완 답 → 정답·돌아보기",
    "3. 학부모 60초: 일일 리포트 → 주간 리포트 원문 인용 → 리포트 대화 질문 1개",
    "",
    "[사전 준비]",
    "- 시연 계정·데이터(#854 가상 가족, 4주 풀이 기록)와 미리 생성된 주간 리포트",
    "- A 계정 야간 정지(화·목·금·토·일 01:00~07:15)와 겹치지 않는지 확인",
    "- 결제 위젯은 대본에서 뺌(테스트 환경)",
    "- 실패 대비 녹화 영상 준비, 네트워크 문제 시 바로 전환",
    "- 심사위원 공동 사용(추천안): 발표 중에는 발표자 시연만, 체험 계정 QR은 발표 뒤 질의응답 때 안내 [확인 필요]",
    "근거: infra.md 9.22·9.26.7·#854 계획, 목차 초안 D",
  ]);
}

// =====================================================================
// 8. 운영
// =====================================================================
section("08", "운영", "모든 운영 작업은 기록으로 남습니다", [1, 1]);
// S36 운영 기록 지도
{
  const s = content("08 운영 · 운영 기록 지도", "모든 운영 작업은 기록으로 남습니다");
  table(s, [
    ["무엇을", "남는 기록", "어디서 보나", "상태"],
    ["배포", "배포 PR 본문(원본 커밋 SHA·이미지 digest·배포 계획·호환성 근거), 승인·병합 기록, Argo CD 동기화 이력", "GitHub PR·Argo CD", statusCell("운영 중")],
    ["모델·프롬프트", "버전 등록과 평가 결과, 승인자·승인 범위, 되돌린 사람·사유", "관리자 모델 화면", statusCell("운영 중")],
    ["AI 판정·리포트", "결과마다 쓴 기준표·모델·프롬프트 버전. 판정을 고쳐도 원판정은 지우지 않고 정정 기록을 쌓음", "관리자 신고 처리·DB", statusCell("운영 중")],
    ["LLM 호출", "호출마다 모델·프롬프트 버전·토큰·지연·실패·비용(학생 ID·답변 원문 없음)", "관리자 AI 사용량", statusCell("운영 중")],
    ["관리자 행동", "학생 글 열람·표현 라벨·작업 재처리·기기 등록마다 감사 기록. 감사 기록이 실패하면 표현 검토 글을 보여 주지 않음", "감사 로그 조회(ADMIN)", statusCell("운영 중")],
    ["서비스 간 메시지", "모든 업무 메시지의 id·종류·보낸 곳·대상·시각(내용 제외), 90일 보관", "event_log(운영 SQL)", statusCell("운영 중")],
  ], X, TOP - 0.05, [1.75, 6.35, 2.2, CW - 10.3], { fontSize: 12.5, rowH: [0.42, 0.68, 0.55, 0.68, 0.55, 0.68, 0.55] });
  caption(s, "설계 결정·실측은 이슈별 보고서(docs/report/)에 날짜와 함께 기록 · 대시보드·Langfuse처럼 로컬 검증·미적용인 것은 이 표에 넣지 않음", X, 6.0, CW, { h: 0.45, fontSize: 12 });
  notes(s, [
    "1. 운영에서 바뀌는 것은 배포·모델·AI 결과·관리자 행동 네 가지. 넷 다 누가·언제·무엇을 했는지 남음",
    "2. 기록 자체가 되돌리기의 근거: 배포는 PR revert, 모델은 이전 승인 버전으로 복귀, 판정은 원판정 보존 후 정정",
    "3. 학생 글은 기록에 넣지 않음(LLM 호출·메시지 기록 모두 원문 없음). 학생 글을 본 행동만 감사 기록으로 남김",
    "[확인 필요] LLM 호출 행의 화면 상태는 S39 배지를 따름, 관리자 행동 감사 로그 prod 화면",
    "근거: infra.md 9.18.4, api-spec.md 34·35·143·526·538·965·1474행, functional-spec.md FN-ADM-17·FN-SUP-03, architecture.md 1.4·1.6",
  ]);
}
// S37 CI/CD
{
  const s = content("08 운영 · CI/CD", "Git에 적힌 것이 곧 운영");
  const lw = 7.2;
  slot(s, "그림", "배포 흐름 그림", X, TOP - 0.05, lw, 3.3,
    "배포 실행(수동) → 검사·이미지 빌드 → ECR 게시 → 새 이미지 버전만 적은 브랜치 자동 생성 → 사람이 배포 PR 열기 → code owner 승인·병합 → Argo CD 동기화 → DB migration 먼저 → 앱 교체");
  caption(s, "이미지 버전 = digest(이미지 고유 해시). 태그와 달리 바뀌지 않아 어떤 이미지가 배포됐는지 정확히 남음", X, TOP + 3.3, lw, { h: 0.45, fontSize: 12 });
  const ry = TOP + 3.85;
  text(s, "기록으로 남은 되돌리기", X, ry, lw, 0.35, { fontFace: S.head, fontSize: 15 });
  const cw2 = (lw - 2 * 0.45) / 3;
  [["배포 PR #991", S.soft], ["revert #1008", S.yellow], ["복구 #1010", S.soft]].forEach(([t, fill], i) => {
    chip(s, t, X + i * (cw2 + 0.45), ry + 0.42, cw2, { fill, line: fill === S.soft ? S.line : undefined, fontSize: 14, h: 0.45 });
    if (i < 2) arrow(s, X + i * (cw2 + 0.45) + cw2, ry + 0.45, 0.45, S.line);
  });
  const rx = X + lw + GAP, rw = R - rx;
  card(s, "상태", rx, TOP - 0.05, rw, 2.35, S.soft);
  head(s, "상태", rx + 0.25, TOP + 0.05, rw - 0.5, { fontSize: 16, h: 0.4 });
  ["서비스·검사 CI (계약·DB 스키마·GitOps·비밀 정보 스캔)", "cd-release", "prod Argo CD"].forEach((t, i) => {
    const y = TOP + 0.55 + i * 0.55;
    badge(s, "운영 중", rx + 0.25, y);
    text(s, t, rx + 1.3, y - 0.05, rw - 1.5, 0.45, { fontSize: 12.5, valign: "middle" });
  });
  const ky = TOP - 0.05 + 2.35 + GAP;
  card(s, "실측", rx, ky, rw, 1.3);
  text(s, [
    { text: "11/24 A 계정", options: { fontFace: S.head, fontSize: 15, breakLine: true } },
    { text: "Application 17개 10분 14초에 Synced/Healthy, 배포 뒤 경로 확인 6단계 통과", options: { fontSize: 13 } },
  ], rx + 0.25, ky + 0.15, rw - 0.5, 1.35);
  caption(s, "워크플로 19개: 서비스 CI 6 · 검사 CI 4 · 모델 CI 3 · 배포 2 · E2E 1 · 재사용 틀 3", rx, ky + 1.4, rw, { h: 0.5 });
  notes(s, [
    "1. 배포는 이미지 버전(digest)만 바꾸는 PR 한 장. 조직 정책상 Actions가 PR을 못 만들어 사람이 링크로 열고, 승인·병합하면 Argo CD가 맞추며 DB migration이 앱보다 먼저 돎",
    "2. 되돌리기는 그 PR의 revert. 실제로 되돌려 보니 migration이 낀 경우 실패해 \"그럴 땐 고쳐서 새로 배포\" 기준을 만듦",
    "3. 기록으로 남은 것: 배포 PR #991 → revert #1008 → 복구 #1010",
    "남는 기록: 배포 PR 본문(원본 SHA·digest·계획 JSON·호환성 근거), 승인·병합 기록, Argo CD 동기화 이력. Argo CD 화면의 되돌리기는 Git과 어긋나 쓰지 않음",
    "[그림 필요] 배포 흐름 그림",
    "근거: report/testing-ci.md, infra.md 7·9.18·9.26, .github/workflows/cd-release.yml, docs/README.md",
  ]);
}
// S38 MLOps
{
  const s = content("08 운영 · MLOps", "등록은 자동, 활성화는 사람");
  const lw = 7.0;
  slot(s, "그림", "모델 수명 주기 그림", X, TOP - 0.05, lw, 4.75,
    "학습 → 등록 → 파일 검사(SHA-256) → 사람 승인 → 활성화 → 되돌리기\n재학습 루프: 관리자 라벨 → 주 1회 재학습 → 평가·추천 태그 → 등록");
  const rx = X + lw + GAP, rw = R - rx;
  const items = [
    ["운영 중", "모델 레지스트리·사전 검사"],
    ["운영 중", "표현 분류 1.0-1119 활성화 (11/24)"],
    ["운영 중", "Gemma 엔드포인트 예약 확장"],
    ["로컬 검증", "표현 분류 재학습 CronJob (kind에서 라벨 200건 학습·등록 확인, prod는 B 계정 첫 배포 때)"],
  ];
  card(s, "상태", rx, TOP - 0.05, rw, 3.0, S.soft);
  items.forEach(([b, t], i) => {
    const y = TOP + 0.2 + i * 0.62;
    badge(s, b, rx + 0.25, y, { w: 1.05 });
    text(s, t, rx + 1.45, y - 0.08, rw - 1.65, 0.62, { fontSize: 12.5, valign: "middle" });
  });
  yellow(s, "학생 글이 들어간 재학습은 클러스터 안 CPU에서만, 끝나면 데이터 삭제", rx, TOP + 3.25, rw, 1.45, { fontSize: 15 });
  notes(s, [
    "1. 모든 모델(M2·표현 분류·Gemma LoRA)이 같은 레지스트리를 거침. 파일 해시가 다르면 켜지지 않음",
    "2. 관리자가 붙인 라벨이 200건 이상 쌓인 주에만 1회 학습하고, 이전 모델 대비 추천·비추천을 붙여 등록만 함",
    "3. 학생 글이 들어간 재학습은 클러스터 안 CPU에서만, 끝나면 데이터 삭제",
    "남는 기록: 버전마다 평가 결과·승인자·승인 범위, 되돌릴 때 수행자·사유(원 승인 기록은 보존). 판정·되묻기·리포트마다 쓴 모델·프롬프트 버전",
    "[그림 필요] 모델 수명 주기 그림",
    "근거: ai.md 3·11·12절, infra.md 9.23·9.25·9.26.3, functional-spec.md FN-ADM-18·24",
  ]);
}
// S39 LLMOps
{
  const s = content("08 운영 · LLMOps", "토큰 하나, 보류 하나까지 기록");
  const cols = [
    ["기록", "운영 중", ["LLM 호출마다 모델·프롬프트 버전·토큰·비용 저장", "학생 ID·답변 원문 없음", "단가 미산정 표시"]],
    ["지표·경보", "로컬 검증", ["LLM 지연·오류 지표 (#1028)", "ai-service trace·HTTP 지표 (#1029)", "AI 품질 대시보드 — 판정 보류율 등 (#1030)", "Discord 경보 규칙", "prod는 B 계정 첫 배포 때"]],
    ["화면", "확인 필요", ["관리자 AI 사용량 (#1067)", "호출 종류·모델·프롬프트 버전별 실패율·지연·토큰·비용", "11/26 develop 병합, prod 반영 여부 확인"]],
  ];
  const cw = (CW - 2 * GAP) / 3, ch = 4.15;
  cols.forEach(([name, b, items], i) => {
    const cx = X + i * (cw + GAP);
    card(s, `LLMOps ${name}`, cx, TOP - 0.05, cw, ch);
    head(s, name, cx + 0.3, TOP + 0.15, cw - 0.6, { fontSize: 20 });
    badge(s, b, cx + cw - 0.3 - 1.15, TOP + 0.2, { w: 1.15 });
    bullets(s, items, cx + 0.3, TOP + 0.8, cw - 0.6, ch - 1.0, { fontSize: 14 });
  });
  caption(s, "호출 기록은 원가 계산(BM)과 사용량 화면의 원천. 프롬프트도 모델처럼 버전으로 관리하고 품질이 떨어지면 되돌림", X, 6.0, CW, { h: 0.45, fontSize: 12 });
  notes(s, [
    "1. 호출 기록은 원가 계산(BM)과 사용량 화면의 원천",
    "2. 프롬프트도 모델처럼 버전으로 관리하고 품질이 떨어지면 되돌림",
    "3. 대시보드 1주 실측은 B 배포 뒤라 아직 숫자로 말하지 않음 [확인 필요: 발표 전 확보 여부]",
    "Langfuse(계측 코드만, 기본 꺼짐)는 슬라이드에 넣지 않음",
    "근거: infra.md 2.3·9.27·9.28·9.32, ai.md 28절, core-gateway.md AI 사용량(#1067)",
  ]);
}

// =====================================================================
// 9. 결과 및 성과
// =====================================================================
section("09", "결과와 앞으로", "", [1, 2]);
// S41 무엇을 만들었고, 무엇이 다른가
{
  const s = content("09 결과 · 성과와 차별점", "결과물이 아니라 생각의 과정을");
  const lw = 3.55;
  [["판정 사람 수준 일치", "사람-AI 0.792 vs 사람끼리 0.809"], ["근거 없는 숫자·인용은 내보내지 않음", "리포트·대화의 수치·인용을 원문과 대조"], ["실제 배포·되돌리기까지 검증", "배포 PR → revert → 복구 기록"]].forEach(([h, d], i) => {
    const y = TOP - 0.05 + i * 1.55;
    card(s, `성과 ${i + 1}`, X, y, lw, 1.35, i === 0 ? S.yellow : S.paper);
    text(s, h, X + 0.25, y + 0.15, lw - 0.5, 0.65, { fontFace: S.head, fontSize: 15, valign: "middle" });
    text(s, d, X + 0.25, y + 0.8, lw - 0.5, 0.45, { fontSize: 12.5, color: S.sub });
  });
  const rx = X + lw + GAP, rw = R - rx;
  const hl = (t) => ({ text: t, options: { fill: { color: "FFF3C4" } } });
  table(s, [
    ["", "무엇을 보나", "AI 대필 방지", "학부모 근거 확인", "가격"],
    [hl("사고뭉치"), hl("생각 과정 기록 (원문·되묻기 전후)"), hl("붙여넣기 막음, 답을 대신 쓰지 않음"), hl("숫자·원문 인용 리포트 + 대화"), hl("무료 / 월 14,900원")],
    ["써봄", "완성된 글 첨삭·점수", "첨삭으로 고쳐 줌", "확인되지 않음", "개인 월 9,900원"],
    ["하이러닝", "학교 서·논술형 평가", "—", "가정·학부모용 확인되지 않음", "공교육 무료"],
    ["독서논술 학원", "사람이 1:1 지도", "사람 지도", "상담", "월 12~15만 원"],
  ], rx, TOP - 0.05, [1.35, 1.75, 1.7, 1.65, rw - 6.45], { fontSize: 12, rowH: [0.45, 0.95, 0.75, 0.75, 0.75] });
  caption(s, "기획서 3.4 경쟁 분석 기준(2026-10-23 확인)", rx, TOP + 3.75, rw);
  notes(s, [
    "1. 다른 서비스는 결과물 채점·첨삭 중심, 우리는 생각이 바뀌는 과정을 기록하고 보여 줌",
    "2. 학부모에게 주는 숫자·인용은 모두 원문과 대조된 것",
    "3. 근거 세 층 다시 정리: 문헌(활동 효과) / 측정(판정·검색·필터) / 측정 전(사고력 변화)",
    "[확인 필요] 경쟁 서비스 가격·기능 최신 여부",
    "근거: 기획서 PDF 3.4 경쟁 분석, 6장 결과",
  ]);
}
// S42 사용자 만족도 (설문 전)
{
  const s = content("09 결과 · 사용자 만족도", "체험한 사람들의 평가");
  statCards(s, [["전체 만족도", "—", "5점 척도 평균"], ["다시 쓰고 싶음", "—", "“다음 주에도 쓰고 싶다”"], ["리포트 유용성", "—", "“숫자와 인용이 믿을 만했다”"]], TOP - 0.05, 2.7);
  const cw = (CW - GAP) / 2;
  slot(s, "인용", "자유 의견 1", X, 4.95, cw, 1.1);
  slot(s, "인용", "자유 의견 2", X + cw + GAP, 4.95, cw, 1.1);
  caption(s, "설문 진행 전: 데모 체험자(팀 외 학부모·학생) 5문항 설문 결과로 채움. 못 하면 사람 검수 결과(대표 답변 설명 50건)로 바꿈", X, 6.15, CW, { h: 0.45, fontSize: 12 });
  notes(s, [
    "[확인 필요] 저장소에 실제 사용자 설문 결과 없음",
    "추천안: 데모 계정 체험자(팀 외 학부모·학생)에게 5점 척도 5문항 + 자유 의견 1문항",
    "1. 아이가 혼자 생각해서 답을 썼다",
    "2. 되묻기 질문이 생각을 이어 가는 데 도움이 됐다",
    "3. 리포트의 숫자와 인용이 믿을 만했다",
    "4. 리포트 대화가 궁금한 점을 풀어 줬다",
    "5. 다음 주에도 쓰고 싶다",
    "설문을 못 하면: 이 슬라이드를 \"사람 검수 결과(대표 답변 설명 50건)\"로 바꿈(report/explanation-output-review.md). 결과가 없으면 S41에 한 줄로 합침",
  ]);
}

// =====================================================================
// BM
// =====================================================================
// S43 시장 성장성
{
  const s = content("BM · 시장 성장성", "초등 사교육 12조 원, 서술·논술은 아직 학원 몫");
  const cx0 = X + 0.1, by = BOTTOM - 0.25;
  const circles = [
    ["TAM", "483.8만 명", "1.1~1.68조 원", 4.5, "DCEEFB"],
    ["SAM", "208.6만 명", "4,756~7,260억 원", 3.05, "A9D8F6"],
    ["SOM", "1.04만 명", "23.8~36.3억 원", 1.65, S.accent],
  ];
  circles.forEach(([name, n, m, d, fill]) => {
    const x = cx0 + (4.5 - d) / 2, y = by - d;
    s.addShape(pres.shapes.OVAL, { x, y, w: d, h: d, fill: { color: fill }, line: { color: S.line, width: 1 }, objectName: name });
  });
  const lab = (name, n, m, y) => text(s, [
    { text: name + "  ", options: { fontFace: S.head, fontSize: 15 } }, { text: n, options: { fontFace: S.head, fontSize: 15, breakLine: true } },
    { text: m, options: { fontSize: 12, color: S.ink } },
  ], cx0 + 0.5, y, 3.5, 0.6, { align: "center" });
  lab("TAM", "483.8만 명", "1.1~1.68조 원", by - 4.5 + 0.3);
  lab("SAM", "208.6만 명", "4,756~7,260억 원", by - 3.05 + 0.3);
  text(s, [
    { text: "SOM", options: { fontFace: S.head, fontSize: 14, breakLine: true } }, { text: "1.04만 명", options: { fontFace: S.head, fontSize: 14, breakLine: true } },
    { text: "23.8~36.3억 원", options: { fontSize: 11 } },
  ], cx0 + 1.25, by - 1.65 + 0.3, 2.0, 1.0, { align: "center" });
  const rx = X + 5.1, rw = R - rx;
  card(s, "해설", rx, TOP - 0.05, rw, 4.2, S.soft);
  head(s, "왜 지금", rx + 0.3, TOP + 0.15, rw - 0.6, { fontSize: 18 });
  bullets(s, [
    "사교육비 총액 27.5조 원, 그중 초등 12.17조 원",
    "초등 사교육 참여율 84.4%",
    "서술·논술 대비는 월 12~15만 원 학원이 주류 → 온라인 대안 수요",
    "첫 목표(SOM) 약 1만 명, 학원비의 약 1/8 가격(월 14,900원)으로 시작",
  ], rx + 0.3, TOP + 0.7, rw - 0.6, 3.3, { fontSize: 15 });
  caption(s, "교육부·국가데이터처 2025 초중고 사교육비 조사(2026.3), 교육기본통계 2026 · 시장 규모는 기획서 3.3(10/25 제출본, 연 매출은 월 19,000~29,000원 가정)", rx, TOP + 4.3, rw, { h: 0.5 });
  notes(s, [
    "(시간 조정) 화면 문구와 SOM 한 줄만 말하고 15초 안에 넘김",
    "1. 초등 사교육 시장 규모와 참여율",
    "2. 서술·논술 대비는 월 12~15만 원 학원이 주류라 온라인 대안 수요가 있음",
    "3. 첫 목표(SOM)는 1만 명 수준",
    "4. 학원비의 약 1/8 가격(월 14,900원)으로 시작 → S44 요금제로",
    "[확인 필요] 기준 연도 표기. 기획서 시장 규모 매출은 옛 가격(월 19,000~29,000원) 기준",
    "근거: 기획서 PDF 3장",
  ]);
}
// S44 요금제
{
  const s = content("BM · 요금제", "매일의 학습은 무료, 깊은 분석은 프리미엄");
  const cw = (CW - GAP) / 2, ch = 2.85;
  const plans = [
    ["무료", null, ["테마 문제 주 5개", "일일 리포트 전체", "주간 리포트 수치", "커뮤니티·포인트·꾸미기·내 방"], S.paper],
    ["프리미엄", "자녀 1명 월 14,900원", ["추가 문제, 일요일 이용", "리포트 대화 하루 30회", "주간 리포트 전체(대표 답변 설명 포함)", "추억 그림책 발급"], S.soft],
  ];
  plans.forEach(([name, price, items, fill], i) => {
    const cx = X + i * (cw + GAP);
    card(s, `요금제 ${name}`, cx, TOP - 0.05, cw, ch, fill);
    head(s, name, cx + 0.3, TOP + 0.15, 2, { fontSize: 22 });
    if (price) chip(s, price, cx + cw - 0.3 - 2.6, TOP + 0.17, 2.6, { fontSize: 14 });
    bullets(s, items, cx + 0.3, TOP + 0.75, cw - 0.6, ch - 0.9, { fontSize: 15, space: 6 });
  });
  const sy = TOP - 0.05 + ch + 0.25, sh = 1.4;
  slot(s, "캡처", "무료 주간 리포트의 잠긴 프리미엄 칸", X, sy, cw, sh);
  slot(s, "캡처", "추억 그림책 책장 (최근 4주 표지)", X + cw + GAP, sy, cw, sh);
  caption(s, "결제 유도는 학부모 화면에서만, 아이 화면에는 결제 안내 없음 · 결제는 토스페이먼츠 테스트 환경까지 연동, 실결제 미도입", X, sy + sh + 0.1, CW, { fontSize: 12 });
  notes(s, [
    "1. 아이가 매일 하는 학습과 일일 리포트는 무료로 열어 둠",
    "2. 비용이 드는 분석(대화·설명)과 확장 기능이 프리미엄",
    "3. 결제 유도는 학부모 화면에서만: 무료 학부모도 주간 리포트의 프리미엄 칸 제목과 그림책 책장(끝난 최근 4주 표지)을 보고, 누르면 비교표로 감. 아이 화면에는 결제 안내 없음",
    "4. 추억 그림책: 한 주 기록을 PDF 그림책으로 발급(프리미엄, 학부모만). 토요일 저녁 '같이 읽기' 알림으로 아이와 함께 읽게 함",
    "5. 확장 채널: 학원 B2B2C(학생당 월 5천~1만 원, 기획서안)",
    "[캡처 필요] 무료 주간 리포트의 잠긴 프리미엄 칸, 그림책 책장",
    "근거: functional-spec.md P13(비교표 #997)·P14·FN-RPT-18·FN-SUP-08, 기획서 PDF 3.7",
  ]);
}
// S45 원가 구조
{
  const s = content("BM · 원가 구조", "한도를 다 써도 가격의 9.6%");
  const lw = 7.4, ch = 4.4;
  card(s, "차트 카드", X, TOP - 0.05, lw, ch);
  const labels = ["프리미엄 실사용", "프리미엄 한도 상한", "기획서 단가였다면", "월 구독료(기준선)"];
  // 계열 1개 + 막대별 색: 변동비 3개는 파랑, 기준선(구독료)은 회색
  s.addChart(pres.charts.BAR, [{ name: "원", labels, values: [75, 1429, 28574, 14900] }], barOpts({
    x: X + 0.2, y: TOP + 0.05, w: lw - 0.4, h: ch - 0.2, barDir: "bar", chartColors: [C[0], C[0], C[0], "8A99A3"],
    showTitle: true, title: "1인 월 LLM 변동비 (원)", showLegend: false, dataLabelFormatCode: "#,##0",
    catAxisOrientation: "maxMin", valAxisLabelFormatCode: "#,##0", valAxisMaxVal: 35000, catAxisLabelFontSize: 12, barGapWidthPct: 50,
  }));
  const rx = X + lw + GAP, rw = R - rx;
  card(s, "해설", rx, TOP - 0.05, rw, ch, S.soft);
  head(s, "읽는 법", rx + 0.3, TOP + 0.15, rw - 0.6, { fontSize: 18 });
  bullets(s, [
    "판정 1회 약 $0.0002, 미션 하나 약 $0.001",
    "한도를 매일 다 써도 변동비는 가격의 9.6%, 실사용 가정은 0.5%",
    "Sonnet급 단가였다면 적자 → 저가 모델 + 코드 검사가 원가 조건",
    "고정비: 주간 테마 월 약 $71(약 10만 원, 대부분 영상) → 프리미엄 7~9명이면 충당",
  ], rx + 0.3, TOP + 0.7, rw - 0.6, 3.5, { fontSize: 14 });
  caption(s, "AWS 실측 1회 비용 기준, 동시 1명 측정. 영상 단가는 제3자 자료", X, 6.2);
  notes(s, [
    "1. 판정 1회 약 $0.0002, 미션 하나 약 $0.001",
    "2. 프리미엄 한도를 매일 다 써도 변동비는 가격의 9.6%, 실사용 가정은 0.5%",
    "3. Sonnet급 단가였다면 적자. 저가 모델 + 코드 검사 조합이 원가 조건이고, 원가는 학생 수와 무관한 테마 영상이 지배",
    "근거: ai.md 19절(AWS 실측 원가 산식), infra.md 9.10",
  ]);
}

// =====================================================================
// 10. 한계 및 개선
// =====================================================================
// S46 데이터·모델의 한계
{
  const s = content("10 한계 · 데이터·모델", "아직 진짜 아이의 글로 재 보지 못했다");
  const lw = 5.5, aw = 0.6, rw = CW - lw - aw;
  chip(s, "한계", X, TOP - 0.1, 1.1, { fill: "E3E6E8", fontSize: 14, h: 0.38 });
  chip(s, "개선", X + lw + aw, TOP - 0.1, 1.1, { fontSize: 14, h: 0.38 });
  const rows = [
    ["평가 데이터 대부분 합성 (팀 작성 답안·가상 학생·Claude가 지은 아이 문장)", "시연 이후 실제 사용 기록으로 재평가"],
    ["실제 아이 모욕 데이터 부족 → 표현 필터 어른 기준 미달", "표현 검토 라벨이 쌓이면 재학습 루프로 개선·최신화"],
    ["허용 기준 미정(판정·M2·설명 sLLM), M2 처음 보는 주제 0.538 (사람끼리 0.694)", "국어 한 과목 먼저"],
  ];
  rows.forEach(([l, r], i) => {
    const y = TOP + 0.45 + i * 1.22;
    card(s, `한계 ${i + 1}`, X, y, lw, 1.02);
    text(s, l, X + 0.25, y, lw - 0.5, 1.02, { fontSize: 14.5, valign: "middle" });
    arrow(s, X + lw, y + 0.31, aw, S.accent);
    card(s, `개선 ${i + 1}`, X + lw + aw, y, rw, 1.02, S.soft);
    text(s, r, X + lw + aw + 0.25, y, rw - 0.5, 1.02, { fontSize: 14.5, valign: "middle" });
  });
  caption(s, "AI Hub 71818 피드백 문장의 서비스 이용 조건 확인 중", X, TOP + 0.45 + 3 * 1.22 + 0.05);
  notes(s, [
    "위 3줄을 한계 → 개선 짝으로 읽음",
    "근거: ai.md 1절 한계, ml/tox/results/eval_tox.md, report/planning.md 2.3·4절, 목차 초안 G2",
  ]);
}
// S47 인프라·운영의 한계
{
  const s = content("10 한계 · 인프라·운영", "자동화하지 못한 곳은 기록으로 남겼다");
  const cw = (CW - GAP) / 2, ch = 2.2;
  const items = [
    ["배포 PR은 사람이 엶", "조직 정책상 Actions가 PR을 만들 수 없음. prod 승인 단계(의도)와 권한 때문에 남은 수동 단계(의도 아님)를 나눠 표시", null],
    ["손으로 하는 단계", "웹(S3·CloudFront) 배포는 cd-release 밖, Argo CD 설치·DB 초기화는 손으로. 모두 런북으로 기록", null],
    ["승인 없는 병합 → 보호 규칙 적용", "첫 배포 때 main 보호 규칙이 꺼져 배포 PR 4건이 승인 없이 병합됨 → 11/26 ruleset 적용(#1004): PR·승인 필수, 배포 PR은 code owner 승인", "해결됨"],
    ["비용·부하 측정의 빈칸", "Cost Explorer가 막혀 공시 단가로 추정, 실제 LLM으로 동시 부하는 재지 않음", null],
  ];
  items.forEach(([h, d, done], i) => {
    const cx = X + (i % 2) * (cw + GAP), y = TOP - 0.05 + Math.floor(i / 2) * (ch + GAP);
    card(s, `한계 ${i + 1}`, cx, y, cw, ch, done ? S.soft : S.paper);
    head(s, h, cx + 0.3, y + 0.2, cw - 1.8, { fontSize: 18 });
    if (done) badge(s, done, cx + cw - 0.3 - 1.0, y + 0.25, { w: 1.0 });
    text(s, d, cx + 0.3, y + 0.75, cw - 0.6, ch - 0.9, { fontSize: 14, color: S.sub });
  });
  notes(s, [
    "1. \"완전 자동화 실패\"가 아니라 사람이 남아야 할 승인과 권한 때문에 남은 수동 단계가 섞여 있음",
    "2. 남은 수동 단계는 모두 런북으로 기록",
    "(해결됨, 발견 → 해결 사례로 말함) 배포 PR 4건(#991·#1008·#1010·#1077)이 승인 기록 없이 병합됨 → 11/26 ruleset main-protection-1004 적용(#1004): main은 PR·승인 1명 필수, 배포 PR(environments/prod/images/)은 code owner 승인 필수, 관리자 우회 없음. 적용 뒤 병합된 #1089·#1090은 승인 1건씩 있음",
    "근거: infra.md 7·9.16·9.18.4·9.26.1, infrastructure/cd/README.md, 목차 초안 G1",
  ]);
}

// =====================================================================
// 11. 결론 및 확장성
// =====================================================================
// S48 서비스 가치와 확장
{
  const s = content("11 결론 · 가치와 확장", "AI 시대에도 생각은 아이의 몫");
  const vals = [["아이", "답 대신 생각", S.accent, S.ink], ["학부모", "숫자와 원문으로 확인", P.accent, "FFFFFF"], ["운영", "코드가 검사하고 사람이 결정", A.accent, "FFFFFF"]];
  const vw = (CW - 2 * GAP) / 3, vh = 1.6;
  vals.forEach(([who, v, fill, color], i) => {
    const cx = X + i * (vw + GAP);
    card(s, `가치 ${who}`, cx, TOP - 0.05, vw, vh);
    chip(s, who, cx + 0.3, TOP + 0.2, 1.1, { fill, color, fontSize: 14, h: 0.38 });
    text(s, v, cx + 0.3, TOP + 0.7, vw - 0.6, 0.7, { fontFace: S.head, fontSize: 20, valign: "middle" });
  });
  const ry = TOP - 0.05 + vh + 0.45;
  text(s, "다음 단계", X, ry, CW, 0.4, { fontFace: S.head, fontSize: 18, valign: "middle" });
  const exts = [["학년", "초1~2 · 중학교"], ["과목", "M1 수학 풀이"], ["데이터", "실사용 기록으로 판정·필터 재학습, 효과 측정 설계"], ["채널", "학원 B2B2C"]];
  const ew = (CW - 3 * 0.25) / 4, eh = 1.75;
  exts.forEach(([h, d], i) => {
    const cx = X + i * (ew + 0.25);
    card(s, `확장 ${h}`, cx, ry + 0.5, ew, eh, i === 2 ? S.yellow : S.soft);
    head(s, h, cx + 0.25, ry + 0.65, ew - 0.5, { fontSize: 18 });
    text(s, d, cx + 0.25, ry + 1.15, ew - 0.5, eh - 0.75, { fontSize: 14 });
  });
  notes(s, [
    "1. 세 사용자에게 주는 가치 한 줄씩",
    "2. 다음 단계는 실제 사용 기록으로 판정 품질을 다시 재고, 서비스 효과를 측정할 수 있는 설계를 만드는 것",
    "근거: docs/README.md 구현 제약(확장 범위), planning.md 2절",
  ]);
}
// S49 마무리
{
  const s = pres.addSlide({ masterName: "CLOSING" });
  rabbit(s, 3, 3, (W - 2.8) / 2, 1.1, 2.8);
  s.addText("감사합니다", { placeholder: "title" });
  s.addText("www.sagomungchi.co.kr", { placeholder: "body" });
  notes(s, ["질의응답 안내"]);
}

write(OUT, { koWrap: true });
