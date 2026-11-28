// 최종 발표 슬라이드 공통 틀. 기준: docs/presentation/theme-design.md
// build_deck.js(틀·샘플)와 build_presentation.js(발표 본문)가 함께 쓴다.
const fs = require("fs");
const path = require("path");
const pptxgen = require("pptxgenjs");
const JSZip = require(require.resolve("jszip", { paths: [require.resolve("pptxgenjs")] }));

const ROOT = path.resolve(__dirname, "../..");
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
const LOGO_FILE = "frontend/web/public/brand-idea-transparent.png";

const shadow = () => ({ type: "outer", blur: 0, offset: 3, angle: 90, color: S.line, opacity: 0.18 });
const fit = (iw, ih, bx, by, bw, bh) => {
  const r = Math.min(bw / iw, bh / ih);
  const w = iw * r, h = ih * r;
  return { x: bx + (bw - w) / 2, y: by + (bh - h) / 2, w, h };
};

// 상태 배지 (storyboard.md 머리말)
const BADGE = {
  "운영 중": { fill: "CDEBC4", color: S.ink },
  "로컬 검증": { fill: S.yellow, color: S.ink },
  "미적용": { fill: "E3E6E8", color: S.sub },
  "해결됨": { fill: "CDEBC4", color: S.ink },
  "확인 필요": { fill: "FFFFFF", color: S.sub, line: S.sub },
};

function createDeck(title) {
  const pres = new pptxgen();
  pres.layout = "LAYOUT_WIDE";
  pres.title = title;
  pres.theme = { headFontFace: S.head, bodyFontFace: S.body };

  // 레이아웃 공통 조각
  const paper = (fill = S.paper, radius = 0.16, line) => ({
    text: { text: "", options: { shape: pres.shapes.ROUNDED_RECTANGLE, x: F, y: F, w: W - 2 * F, h: H - 2 * F, fill: { color: fill }, rectRadius: radius, line: line || { type: "none" } } },
  });
  const footerLogo = () => ({ image: { path: asset(LOGO_FILE), x: W - X - 0.95, y: H - F - 0.5, w: 0.95, h: 0.95 * LOGO.h / LOGO.w } });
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
    slide.addText(text, { x, y, w, h: opts.h || 0.42, shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: (opts.h || 0.42) / 2, fill: { color: opts.fill || S.accent }, line: opts.line ? { color: opts.line, width: 1 } : undefined, color: opts.color || S.ink, fontSize: opts.fontSize || 14, fontFace: opts.fontFace, align: "center", valign: "middle", margin: 0, isTextBox: true, objectName: opts.name || "강조 칩" });
  }
  function points(slide, x, w, items, style) {
    const { circle, num, head, body, font } = style;
    const step = style.step || 1.5, top = style.top ?? TOP + 0.15, descH = style.descH || 0.8;
    items.forEach(([h, d], i) => {
      const y = top + i * step;
      slide.addText(String(i + 1), { x, y, w: 0.5, h: 0.5, shape: pres.shapes.OVAL, fill: { color: circle }, color: num, fontSize: 16, align: "center", valign: "middle", margin: 0, isTextBox: true, fontFace: font?.head, objectName: `번호 ${i + 1}` });
      slide.addText(h, { x: x + 0.7, y: y - 0.02, w: w - 0.7, h: 0.5, fontSize: style.headSize || 20, color: head, valign: "middle", margin: 0, isTextBox: true, fontFace: font?.head, bold: font?.bold, objectName: `요점 ${i + 1} 제목` });
      slide.addText(d, { x: x + 0.7, y: y + 0.52, w: w - 0.7, h: descH, fontSize: style.bodySize || 15, color: body, valign: "top", margin: 0, isTextBox: true, fontFace: font?.body, objectName: `요점 ${i + 1} 설명` });
    });
  }
  // 랜딩 토끼 그림은 4×4 동작 모음이라 한 칸만 잘라 쓴다
  function rabbit(slide, row, col, x, y, d) {
    slide.addImage({ path: asset("frontend/web/public/landing/rabbit-turn-v3.png"), x, y, w: 4 * d, h: 4 * d, sizing: { type: "crop", x: col * d, y: row * d, w: d, h: d }, objectName: "토끼" });
  }
  // 아직 없는 캡처·그림 자리: 점선 상자 + 무엇이 들어갈지
  function slot(slide, kind, label, x, y, w, h, detail, opts = {}) {
    slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, fill: { color: "F4F6F8" }, line: { color: "8A99A3", width: 1.25, dashType: "dash" }, rectRadius: 0.12, objectName: `${kind} 자리` });
    const runs = [{ text: `${kind} 자리`, options: { fontFace: S.head, fontSize: 14, color: S.sub, breakLine: true } }, { text: label, options: { fontSize: 12, color: S.sub, breakLine: !!detail } }];
    if (detail) runs.push({ text: detail, options: { fontSize: 11, color: "6B7C86" } });
    slide.addText(runs, { x: x + 0.15, y: y + 0.1, w: w - 0.3, h: h - 0.2, fontFace: S.body, align: "center", valign: opts.valign || "middle", margin: 0, isTextBox: true, objectName: `${kind} 자리 설명` });
  }
  function badge(slide, text, x, y, opts = {}) {
    const b = BADGE[text];
    const w = opts.w || 0.25 + text.length * 0.17;
    chip(slide, text, x, y, w, { h: opts.h || 0.32, fontSize: opts.fontSize || 11, fill: b.fill, color: b.color, line: b.line, name: `상태 배지 ${text}` });
    return w;
  }
  // 제목 위 작은 장·슬라이드 이름
  function eyebrow(slide, text, color = S.sub, fontFace = S.body) {
    slide.addText(text, { x: X, y: 0.42, w: CW - 1.2, h: 0.26, fontSize: 12, color, fontFace, margin: 0, isTextBox: true, objectName: "장 이름" });
  }

  // pptxgenjs는 테마 색을 쓰지 못하고 테마 글꼴도 라틴 문자에만 넣는다.
  // 테마 색을 THEME으로 바꾸고, 한글(ea·Hang)도 같은 글꼴을 쓰도록 테마를 고친다.
  // koWrap: 한글을 어절 단위로 줄바꿈(글자 언어 ko-KR + 동아시아 단어 잘림 끔)
  async function fixTheme(file, koWrap) {
    const zip = await JSZip.loadAsync(fs.readFileSync(file));
    if (koWrap) {
      for (const name of Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))) {
        let xml = await zip.file(name).async("string");
        xml = xml.replace(/lang="en-US"/g, 'lang="ko-KR"').replace(/<a:pPr(?![^>]*eaLnBrk)/g, '<a:pPr eaLnBrk="0"').replace(/<a:p>(?!<a:pPr)/g, '<a:p><a:pPr eaLnBrk="0"/>');
        zip.file(name, xml);
      }
    }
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

  async function write(out, opts = {}) {
    await pres.writeFile({ fileName: out });
    await fixTheme(out, opts.koWrap);
    console.log(out);
  }

  return { pres, card, imageCard, chip, points, rabbit, slot, badge, eyebrow, write };
}

module.exports = { createDeck, TOKENS, S, W, H, F, X, CW, TOP, GAP, LOGO, LOGO_FILE, asset, fit, shadow };
