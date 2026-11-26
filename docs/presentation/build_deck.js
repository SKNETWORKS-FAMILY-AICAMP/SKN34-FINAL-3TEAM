// 최종 발표 슬라이드 틀 생성. 기준: docs/presentation/theme-design.md
// 실행: NODE_PATH=<pptxgenjs 설치 폴더>/node_modules node docs/presentation/build_deck.js [출력경로]
// 슬라이드 틀(레이아웃)과 틀별 샘플 1장만 만든다. 발표 내용·목차는 넣지 않는다.
const fs = require("fs");
const path = require("path");
const pptxgen = require("pptxgenjs");
const JSZip = require(require.resolve("jszip", { paths: [require.resolve("pptxgenjs")] }));

const ROOT = path.resolve(__dirname, "../..");
const OUT = process.argv[2] || path.join(__dirname, "final-presentation.pptx");
const asset = (p) => path.join(ROOT, p);

// 색·글꼴 토큰 (theme-design.md 1~3·6절)
const TOKENS = {
  student: { frame: "3EAFED", paper: "FFFFFF", ink: "0F3B36", sub: "3F5A66", accent: "FF8A1F", yellow: "FFD84D", line: "1F4E6B", soft: "EEF7FF", head: "Black Han Sans", body: "Gowun Dodum" },
  parent: { bg: "F7F8F9", panel: "FFFFFF", line: "E3E6E8", ink: "202629", muted: "596268", accent: "2F7A4F", accentSoft: "EDF4EF", font: "IBM Plex Sans KR" },
  admin: { side: "16332F", bg: "F3F5F7", ink: "38403D", muted: "727A75", line: "E1E5DF", accent: "16766B", font: "Noto Sans KR" },
  chart: ["2B86C9", "FF8A1F", "8E62D9", "4FA83D"],
  grid: "E3E6E8",
};
const S = TOKENS.student;

const THEME = {
  name: "사고뭉치 맑은 하늘",
  headFontFace: S.head,
  bodyFontFace: S.body,
  colors: {
    dk1: S.ink, lt1: S.paper, dk2: S.line, lt2: S.soft,
    accent1: S.accent, accent2: S.frame, accent3: S.yellow,
    accent4: TOKENS.chart[0], accent5: TOKENS.chart[2], accent6: TOKENS.chart[3],
    hlink: TOKENS.chart[0], folHlink: TOKENS.chart[2],
  },
};

// 슬라이드 규격 (theme-design.md 4절)
const W = 13.333, H = 7.5;
const F = 0.32; // 바깥 틀 두께
const X = 0.87; // 본문 왼쪽 (틀 + 종이 안 여백)
const CW = W - 2 * X; // 본문 폭
const TOP = 1.75; // 본문 시작 (제목 아래)
const GAP = 0.3;
const LOGO = { w: 2070, h: 760 };

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE";
pres.title = "최종 발표";
pres.theme = { headFontFace: S.head, bodyFontFace: S.body };

const shadow = () => ({ type: "outer", blur: 0, offset: 3, angle: 90, color: S.line, opacity: 0.18 });
const fit = (iw, ih, bx, by, bw, bh) => {
  const r = Math.min(bw / iw, bh / ih);
  const w = iw * r, h = ih * r;
  return { x: bx + (bw - w) / 2, y: by + (bh - h) / 2, w, h };
};

// 레이아웃 공통 조각
const paper = (fill = S.paper, radius = 0.16, line) => ({
  text: { text: "", options: { shape: pres.shapes.ROUNDED_RECTANGLE, x: F, y: F, w: W - 2 * F, h: H - 2 * F, fill: { color: fill }, rectRadius: radius, line: line || { type: "none" } } },
});
const footerLogo = () => ({ image: { path: asset("frontend/web/public/brand-idea-transparent.png"), x: W - X - 0.95, y: H - F - 0.5, w: 0.95, h: 0.95 * LOGO.h / LOGO.w } });
const slideNo = (color, fontFace) => ({ x: X, y: H - F - 0.48, w: 0.8, h: 0.3, fontSize: 11, color, fontFace });
const titlePh = (opts) => ({ placeholder: { options: { name: "title", type: "title", x: X, y: 0.62, w: CW - 1.2, h: 0.85, fontSize: 34, color: S.ink, align: "left", valign: "middle", margin: 0, ...opts }, text: "" } });

pres.defineSlideMaster({
  title: "COVER", background: { color: S.frame },
  objects: [
    paper(),
    { placeholder: { options: { name: "title", type: "title", x: X, y: 2.95, w: 6.3, h: 1.25, fontSize: 44, color: S.ink, align: "left", valign: "middle", margin: 0 }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: X, y: 4.3, w: 6.3, h: 0.6, fontSize: 20, color: S.sub, align: "left", valign: "top", margin: 0 }, text: "" } },
  ],
});
pres.defineSlideMaster({
  title: "SECTION", background: { color: S.frame },
  objects: [
    paper(),
    { placeholder: { options: { name: "title", type: "title", x: X, y: 3.15, w: 7.4, h: 1.2, fontSize: 48, color: S.ink, align: "left", valign: "middle", margin: 0 }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: X, y: 4.5, w: 7.4, h: 0.6, fontSize: 18, color: S.sub, align: "left", valign: "top", margin: 0 }, text: "" } },
  ],
});
pres.defineSlideMaster({
  title: "CONTENT", background: { color: S.frame },
  objects: [paper(), footerLogo(), titlePh()],
  slideNumber: slideNo(S.sub, S.body),
});
pres.defineSlideMaster({
  title: "SCREEN_PARENT", background: { color: TOKENS.parent.bg },
  objects: [
    paper(TOKENS.parent.panel, 0.08, { color: TOKENS.parent.line, width: 1 }),
    footerLogo(),
    titlePh({ fontFace: TOKENS.parent.font, bold: true, fontSize: 30, color: TOKENS.parent.ink }),
  ],
  slideNumber: slideNo(TOKENS.parent.muted, TOKENS.parent.font),
});
pres.defineSlideMaster({
  title: "SCREEN_ADMIN", background: { color: TOKENS.admin.side },
  objects: [
    paper(TOKENS.admin.bg, 0.08),
    footerLogo(),
    titlePh({ fontFace: TOKENS.admin.font, bold: true, fontSize: 30, color: TOKENS.admin.ink }),
  ],
  slideNumber: slideNo(TOKENS.admin.muted, TOKENS.admin.font),
});
pres.defineSlideMaster({
  title: "CLOSING", background: { color: S.frame },
  objects: [
    paper(),
    { placeholder: { options: { name: "title", type: "title", x: X, y: 4.1, w: CW, h: 1.2, fontSize: 48, color: S.ink, align: "center", valign: "middle", margin: 0 }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: X, y: 5.3, w: CW, h: 0.6, fontSize: 18, color: S.sub, align: "center", valign: "top", margin: 0 }, text: "" } },
  ],
});

// 슬라이드 조각
function card(slide, name, x, y, w, h, fill = S.paper) {
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, fill: { color: fill }, line: { color: S.line, width: 1.5 }, rectRadius: 0.12, shadow: shadow(), objectName: name });
}
function imageCard(slide, name, file, iw, ih, x, y, w, h, fill = S.soft) {
  card(slide, name, x, y, w, h, fill);
  const pad = 0.16;
  slide.addImage({ path: asset(file), ...fit(iw, ih, x + pad, y + pad, w - 2 * pad, h - 2 * pad), objectName: `${name} 그림` });
}
function chip(slide, text, x, y, w, opts = {}) {
  slide.addText(text, { x, y, w, h: 0.42, shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: 0.21, fill: { color: opts.fill || S.accent }, color: opts.color || S.ink, fontSize: opts.fontSize || 14, align: "center", valign: "middle", margin: 0, isTextBox: true, objectName: opts.name || "강조 칩" });
}
function points(slide, x, w, items, style) {
  const { circle, num, head, body, font } = style;
  items.forEach(([h, d], i) => {
    const y = TOP + 0.15 + i * 1.5;
    slide.addText(String(i + 1), { x, y, w: 0.5, h: 0.5, shape: pres.shapes.OVAL, fill: { color: circle }, color: num, fontSize: 16, align: "center", valign: "middle", margin: 0, isTextBox: true, fontFace: font?.head, objectName: `번호 ${i + 1}` });
    slide.addText(h, { x: x + 0.7, y: y - 0.02, w: w - 0.7, h: 0.5, fontSize: 20, color: head, valign: "middle", margin: 0, isTextBox: true, fontFace: font?.head, bold: font?.bold, objectName: `요점 ${i + 1} 제목` });
    slide.addText(d, { x: x + 0.7, y: y + 0.52, w: w - 0.7, h: 0.8, fontSize: 15, color: body, valign: "top", margin: 0, isTextBox: true, fontFace: font?.body, objectName: `요점 ${i + 1} 설명` });
  });
}
// 랜딩 토끼 그림은 4×4 동작 모음이라 한 칸만 잘라 쓴다
function rabbit(slide, row, col, x, y, d) {
  slide.addImage({ path: asset("frontend/web/public/landing/rabbit-turn-v3.png"), x, y, w: 4 * d, h: 4 * d, sizing: { type: "crop", x: col * d, y: row * d, w: d, h: d }, objectName: "토끼" });
}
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

// pptxgenjs는 테마 색을 쓰지 못하고 테마 글꼴도 라틴 문자에만 넣는다.
// 테마 색을 THEME으로 바꾸고, 한글(ea·Hang)도 같은 글꼴을 쓰도록 테마를 고친다.
async function fixTheme(file) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const clr = Object.entries(THEME.colors).map(([k, v]) => `<a:${k}><a:srgbClr val="${v}"/></a:${k}>`).join("");
  for (const name of Object.keys(zip.files).filter((n) => /^ppt\/theme\/theme\d+\.xml$/.test(n))) {
    let xml = await zip.file(name).async("string");
    xml = xml.replace(/<a:clrScheme [^>]*>[\s\S]*?<\/a:clrScheme>/, `<a:clrScheme name="${THEME.name}">${clr}</a:clrScheme>`);
    xml = xml.replace(/(<a:theme [^>]*name=")[^"]*"/, `$1${THEME.name}"`);
    for (const [tag, face] of [["majorFont", S.head], ["minorFont", S.body]]) {
      xml = xml.replace(new RegExp(`<a:${tag}>([\\s\\S]*?)</a:${tag}>`), (_, inner) => {
        let body = inner.replace(/<a:ea typeface="[^"]*"\s*\/>/, "").replace(/<a:font script="Hang" typeface="[^"]*"\s*\/>/, "");
        body = body.replace(/(<a:latin [^>]*\/>)/, `$1<a:ea typeface="${face}"/>`);
        body = body.replace(/(<a:cs [^>]*\/>)|$/, (m) => (m ? `${m}<a:font script="Hang" typeface="${face}"/>` : `<a:font script="Hang" typeface="${face}"/>`));
        return `<a:${tag}>${body}</a:${tag}>`;
      });
    }
    zip.file(name, xml);
  }
  // JSZip이 다시 쓸 때 생기는 폴더 항목은 클라우드 열기·공동 편집 실패 원인이라 지운다
  // (zip.remove()는 폴더 안 파일까지 지우므로 항목만 뺀다)
  for (const n of Object.keys(zip.files)) if (zip.files[n].dir) delete zip.files[n];
  fs.writeFileSync(file, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}

(async () => {
  await pres.writeFile({ fileName: OUT });
  await fixTheme(OUT);
  console.log(OUT);
})();
