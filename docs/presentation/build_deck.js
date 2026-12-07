// 최종 발표 슬라이드 틀 생성. 기준: docs/presentation/theme-design.md
// 실행: NODE_PATH=<pptxgenjs 설치 폴더>/node_modules node docs/presentation/build_deck.js [출력경로]
// 슬라이드 틀(레이아웃)과 틀별 샘플 1장만 만든다. 발표 내용·목차는 넣지 않는다.
const { createDeck, TOKENS, S, W, X, CW, TOP, GAP, LOGO, asset, fit } = require("./deck_theme");
const path = require("path");

const OUT = process.argv[2] || path.join(__dirname, "final-presentation.pptx");
const { pres, card, imageCard, chip, points, rabbit, write } = createDeck("최종 발표");

const SAMPLE_POINTS = [
  ["요점 제목 예시", "보여 줄 기능을 한두 줄로 설명하는 자리"],
  ["요점 제목 예시", "보여 줄 기능을 한두 줄로 설명하는 자리"],
  ["요점 제목 예시", "보여 줄 기능을 한두 줄로 설명하는 자리"],
];

// 1. 표지
{
  const s = pres.addSlide({ masterName: "COVER" });
  s.addImage({ path: asset("frontend/web/public/brand-idea-transparent.png"), x: X - 0.1, y: 1.45, w: 3.4, h: 3.4 * LOGO.h / LOGO.w, objectName: "로고" });
  s.addText("발표 제목 예시", { placeholder: "title" });
  s.addText("부제 예시", { placeholder: "body" });
  chip(s, "팀 이름 · 발표 날짜", X, 5.63, 2.9, { name: "발표 정보" });
  imageCard(s, "표지 그림", "frontend/web/public/student-assets/home/lake.jpg", 1280, 1024, 7.45, 1.45, W - X - 7.45, 4.6);
}
// 2. 장 구분
{
  const s = pres.addSlide({ masterName: "SECTION" });
  chip(s, "01", X, 2.55, 1.1, { fontSize: 20, name: "장 번호" });
  s.addText("장 제목 예시", { placeholder: "title" });
  s.addText("장 설명 한 줄 예시", { placeholder: "body" });
  rabbit(s, 0, 0, 8.6, 1.9, 3.7);
}
// 3. 본문 + 이미지
{
  const s = pres.addSlide({ masterName: "CONTENT" });
  s.addText("본문과 이미지 예시", { placeholder: "title" });
  const lw = 5.6;
  s.addText("소제목 예시", { x: X, y: TOP, w: lw, h: 0.5, fontFace: S.head, fontSize: 20, color: S.ink, margin: 0, isTextBox: true, objectName: "소제목" });
  s.addText(
    ["본문 예시 문장 하나", "본문 예시 문장 둘", "본문 예시 문장 셋"].map((t, i, a) => ({ text: t, options: { bullet: true, breakLine: i < a.length - 1, paraSpaceAfter: 10 } })),
    { x: X, y: TOP + 0.7, w: lw, h: 2.2, fontSize: 16, color: S.ink, valign: "top", margin: 0, isTextBox: true, objectName: "본문" }
  );
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: X, y: 5.0, w: lw, h: 1.15, fill: { color: S.yellow }, line: { type: "none" }, rectRadius: 0.12, objectName: "강조 상자" });
  s.addText("강조하고 싶은 한 문장 예시", { x: X + 0.3, y: 5.0, w: lw - 0.6, h: 1.15, fontSize: 18, color: S.ink, valign: "middle", margin: 0, isTextBox: true, objectName: "강조 문장" });
  const rx = X + lw + 0.5;
  imageCard(s, "이미지", "frontend/web/public/student-assets/home/forest.jpg", 1280, 1024, rx, TOP, W - X - rx, 4.4);
}
// 4. 핵심 수치
{
  const s = pres.addSlide({ masterName: "CONTENT" });
  s.addText("핵심 수치 예시", { placeholder: "title" });
  const n = 3, cw = (CW - GAP * (n - 1)) / n, ch = 3.0, cy = TOP + 0.85;
  for (let i = 0; i < n; i++) {
    const cx = X + i * (cw + GAP);
    card(s, `수치 카드 ${i + 1}`, cx, cy, cw, ch);
    chip(s, "항목 이름", cx + 0.4, cy + 0.4, 1.7, { fontSize: 13, name: `수치 ${i + 1} 이름` });
    s.addText("00", { x: cx + 0.4, y: cy + 1.0, w: cw - 0.8, h: 1.3, fontFace: S.head, fontSize: 60, color: S.ink, valign: "middle", margin: 0, isTextBox: true, objectName: `수치 ${i + 1}` });
    s.addText("수치를 설명하는 짧은 문장 예시", { x: cx + 0.4, y: cy + 2.4, w: cw - 0.8, h: 0.8, fontSize: 15, color: S.sub, valign: "top", margin: 0, isTextBox: true, objectName: `수치 ${i + 1} 설명` });
  }
}
// 5. 차트 + 해설
{
  const s = pres.addSlide({ masterName: "CONTENT" });
  s.addText("차트와 해설 예시", { placeholder: "title" });
  const lw = 7.3, ch = 4.55;
  card(s, "차트 카드", X, TOP, lw, ch);
  s.addChart(pres.charts.BAR, [{ name: "예시 계열", labels: ["항목 A", "항목 B", "항목 C", "항목 D"], values: [12, 20, 28, 24] }], {
    x: X + 0.3, y: TOP + 0.25, w: lw - 0.6, h: ch - 0.5, barDir: "col", barGapWidthPct: 80,
    chartColors: [TOKENS.chart[0]], showLegend: false,
    showTitle: true, title: "차트 제목 예시", titleFontFace: S.body, titleFontSize: 14, titleColor: S.ink,
    showValue: true, dataLabelPosition: "outEnd", dataLabelFontFace: S.body, dataLabelFontSize: 12, dataLabelColor: S.ink,
    catAxisLabelFontFace: S.body, catAxisLabelFontSize: 12, catAxisLabelColor: S.sub, catAxisLineShow: true, catAxisLineColor: S.sub,
    valAxisLabelFontFace: S.body, valAxisLabelFontSize: 11, valAxisLabelColor: S.sub, valAxisLineShow: false,
    valGridLine: { color: TOKENS.grid, size: 0.75 }, catGridLine: { style: "none" },
  });
  const rx = X + lw + GAP, rw = W - X - rx;
  card(s, "해설 카드", rx, TOP, rw, ch, S.soft);
  s.addText("해설 소제목 예시", { x: rx + 0.35, y: TOP + 0.35, w: rw - 0.7, h: 0.5, fontFace: S.head, fontSize: 20, color: S.ink, margin: 0, isTextBox: true, objectName: "해설 소제목" });
  s.addText(
    ["차트에서 읽어야 할 점 예시", "차트에서 읽어야 할 점 예시"].map((t, i, a) => ({ text: t, options: { bullet: true, breakLine: i < a.length - 1, paraSpaceAfter: 10 } })),
    { x: rx + 0.35, y: TOP + 1.05, w: rw - 0.7, h: 2.2, fontSize: 16, color: S.ink, valign: "top", margin: 0, isTextBox: true, objectName: "해설 본문" }
  );
  s.addText("예시 데이터", { x: rx + 0.35, y: TOP + ch - 0.6, w: rw - 0.7, h: 0.3, fontSize: 11, color: S.sub, margin: 0, isTextBox: true, objectName: "출처" });
}
// 6~8. 화면 소개 (학생·학부모·관리자)
const IW = 6.6; // 화면 그림 카드 폭
{
  const s = pres.addSlide({ masterName: "CONTENT" });
  s.addText("학생 화면 소개 예시", { placeholder: "title" });
  imageCard(s, "학생 화면", "docs/report/evidence/issue803-kind-20261119/01-first-answer.jpg", 800, 600, X, TOP - 0.05, IW, 4.75);
  const rx = X + IW + 0.45;
  points(s, rx, W - X - rx, SAMPLE_POINTS, { circle: S.accent, num: S.ink, head: S.ink, body: S.sub });
}
{
  const P = TOKENS.parent;
  const s = pres.addSlide({ masterName: "SCREEN_PARENT" });
  s.addText("학부모 화면 소개 예시", { placeholder: "title" });
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: X, y: TOP - 0.05, w: IW, h: 4.75, fill: { color: P.bg }, line: { color: P.line, width: 1 }, rectRadius: 0.08, objectName: "학부모 화면 카드" });
  s.addImage({ path: asset("docs/report/evidence/issue803-kind-20261119/05-parent-daily-private.jpg"), ...fit(800, 600, X + 0.16, TOP + 0.11, IW - 0.32, 4.43), objectName: "학부모 화면" });
  const rx = X + IW + 0.45;
  points(s, rx, W - X - rx, SAMPLE_POINTS, { circle: P.accent, num: "FFFFFF", head: P.ink, body: P.muted, font: { head: P.font, body: P.font, bold: true } });
}
{
  const A = TOKENS.admin;
  const s = pres.addSlide({ masterName: "SCREEN_ADMIN" });
  s.addText("관리자 화면 소개 예시", { placeholder: "title" });
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: X, y: TOP - 0.05, w: IW, h: 4.75, fill: { color: "FFFFFF" }, line: { color: A.line, width: 1 }, rectRadius: 0.08, objectName: "관리자 화면 카드" });
  s.addImage({ path: asset("docs/assets/readme/admin.png"), ...fit(2880, 1920, X + 0.16, TOP + 0.11, IW - 0.32, 4.43), objectName: "관리자 화면" });
  const rx = X + IW + 0.45;
  points(s, rx, W - X - rx, SAMPLE_POINTS, { circle: A.accent, num: "FFFFFF", head: A.ink, body: A.muted, font: { head: A.font, body: A.font, bold: true } });
}
// 9. 마무리
{
  const s = pres.addSlide({ masterName: "CLOSING" });
  rabbit(s, 3, 3, (W - 2.8) / 2, 1.1, 2.8);
  s.addText("감사합니다", { placeholder: "title" });
  s.addText("마무리 문구 예시", { placeholder: "body" });
}

write(OUT);
