// DFD 그리기 공용 스크립트. 색·글꼴은 docs/presentation/theme-design.md 1절(학생 "맑은 하늘") 기준.
// PNG 출력(2배 해상도, 창 크기 = 각 HTML의 render w·h):
//   chrome --headless=new --hide-scrollbars --force-device-scale-factor=2 --virtual-time-budget=3000 \
//     --window-size=1470,760 --screenshot=../dfd-level1.png file:///<절대경로>/dfd-level1.html
//   dfd-level2-feedback 1400,650 / dfd-level2-report 1340,690
// 표기: 외부 개체 = 각진 상자, 처리 = 둥근 상자(번호), 저장소 = 오른쪽이 열린 상자(D번호), 데이터 흐름 = 화살표.
const C = {
  ink: '#0F3B36', sub: '#3F5A66', line: '#1F4E6B', soft: '#EEF7FF',
  accent: '#FF8A1F', yellow: '#FFD84D', store: '#FFF8DC', ai: '#FFEBD6',
  shadow: 'rgba(31,78,107,.18)',
};
const TITLE = "'Black Han Sans','Malgun Gothic',sans-serif";
const BODY = "'Gowun Dodum','Malgun Gothic',sans-serif";
const NS = 'http://www.w3.org/2000/svg';
const N = {};

function el(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

function text(parent, x, y, str, o = {}) {
  const lines = String(str).split('\n');
  const size = o.size || 16, lh = o.lh || size * 1.25;
  const t = el('text', {
    x, 'font-family': o.font || BODY, 'font-size': size, fill: o.fill || C.ink,
    'text-anchor': o.anchor || 'middle', 'dominant-baseline': 'central',
  }, parent);
  lines.forEach((s, i) => {
    const ts = el('tspan', { x, y: y + (i - (lines.length - 1) / 2) * lh }, t);
    ts.textContent = s;
  });
  return t;
}

// 노드 테두리 위 점: side l·r·t·b, t는 변을 따라 0~1
function p(id, side, t = 0.5) {
  const n = N[id];
  if (side === 'l') return [n.x, n.y + n.h * t];
  if (side === 'r') return [n.x + n.w, n.y + n.h * t];
  if (side === 't') return [n.x + n.w * t, n.y];
  return [n.x + n.w * t, n.y + n.h];
}
// 나란한 두 점(한 축만 맞추기)
const atX = (pt, x) => [x, pt[1]];
const atY = (pt, y) => [pt[0], y];

function drawProcess(g, n) {
  el('rect', { x: n.x, y: n.y + 4, width: n.w, height: n.h, rx: 14, fill: C.shadow }, g);
  el('rect', {
    x: n.x, y: n.y, width: n.w, height: n.h, rx: 14, fill: '#fff', stroke: C.line,
    'stroke-width': 2.2, 'stroke-dasharray': n.dashed ? '8 5' : 'none',
  }, g);
  const cx = n.x + n.w / 2;
  const ty = n.sub ? n.y + n.h / 2 - 13 : n.y + n.h / 2;
  const title = text(g, cx, ty, n.title, { font: TITLE, size: n.size || 21 });
  const tw = title.getBBox().width;
  const badgeR = 14, gap = 8;
  const badgeW = Math.max(badgeR * 2, String(n.no).length * 10 + 14);
  const shift = (badgeW + gap) / 2;
  title.setAttribute('transform', `translate(${shift},0)`);
  const bx = cx - tw / 2 - gap - badgeW + shift;
  el('rect', { x: bx, y: ty - badgeR, width: badgeW, height: badgeR * 2, rx: badgeR, fill: C.accent }, g);
  text(g, bx + badgeW / 2, ty + 1, n.no, { font: TITLE, size: 15 });
  if (n.sub) text(g, cx, n.y + n.h / 2 + 17, n.sub, { size: 14.5, fill: C.sub });
}

function drawEntity(g, n) {
  el('rect', {
    x: n.x, y: n.y, width: n.w, height: n.h, rx: 3,
    fill: n.type === 'ai' ? C.ai : C.soft, stroke: C.line, 'stroke-width': 2,
  }, g);
  const cx = n.x + n.w / 2, cy = n.y + n.h / 2;
  if (n.sub) {
    text(g, cx, cy - 11, n.title, { font: TITLE, size: n.size || 19 });
    text(g, cx, cy + 14, n.sub, { size: 13.5, fill: C.sub });
  } else {
    text(g, cx, cy, n.title, { font: TITLE, size: n.size || 19 });
  }
}

function drawStore(g, n) {
  const idw = 52;
  el('rect', { x: n.x, y: n.y, width: n.w, height: n.h, fill: C.store }, g);
  el('rect', { x: n.x, y: n.y, width: idw, height: n.h, fill: C.yellow }, g);
  const s = { stroke: C.line, 'stroke-width': 2, fill: 'none' };
  el('path', { d: `M${n.x + n.w},${n.y} H${n.x} V${n.y + n.h} H${n.x + n.w}`, ...s }, g);
  el('path', { d: `M${n.x + idw},${n.y} V${n.y + n.h}`, ...s }, g);
  text(g, n.x + idw / 2, n.y + n.h / 2, n.id, { font: TITLE, size: 17 });
  const tx = n.x + idw + 12;
  if (n.sub) {
    text(g, tx, n.y + n.h / 2 - 9, n.title, { font: TITLE, size: 17, anchor: 'start' });
    text(g, tx, n.y + n.h / 2 + 12, n.sub, { size: 13, fill: C.sub, anchor: 'start' });
  } else {
    text(g, tx, n.y + n.h / 2, n.title, { font: TITLE, size: 17, anchor: 'start' });
  }
}

// e: { pts:[[x,y],...], label, seg(라벨을 둘 구간, 기본 가장 긴 구간), side:'above'|'below'|'left'|'right', t, both }
function drawEdge(gLine, gLabel, e) {
  const d = e.pts.map((q, i) => (i ? 'L' : 'M') + q[0] + ',' + q[1]).join(' ');
  el('path', {
    d, fill: 'none', stroke: C.line, 'stroke-width': 2, 'stroke-linejoin': 'round',
    'marker-end': 'url(#arrow)', 'marker-start': e.both ? 'url(#arrowStart)' : 'none',
    'stroke-dasharray': e.dashed ? '7 5' : 'none',
  }, gLine);
  if (!e.label) return;
  let si = e.seg;
  if (si === undefined) {
    let best = -1;
    for (let i = 0; i < e.pts.length - 1; i++) {
      const len = Math.hypot(e.pts[i + 1][0] - e.pts[i][0], e.pts[i + 1][1] - e.pts[i][1]);
      if (len > best) { best = len; si = i; }
    }
  }
  const a = e.pts[si], b = e.pts[si + 1], t = e.t ?? 0.5;
  const mx = a[0] + (b[0] - a[0]) * t, my = a[1] + (b[1] - a[1]) * t;
  const horiz = a[1] === b[1];
  const side = e.side || (horiz ? 'above' : 'right');
  const nLines = String(e.label).split('\n').length;
  const half = (nLines * 19) / 2;
  let x = mx, y = my, anchor = 'middle';
  if (side === 'above') y = my - 6 - half;
  if (side === 'below') y = my + 6 + half;
  if (side === 'right') { x = mx + 9; anchor = 'start'; }
  if (side === 'left') { x = mx - 9; anchor = 'end'; }
  const tl = text(gLabel, x, y, e.label, { size: 15.5, lh: 19, anchor });
  const bb = tl.getBBox();
  const bg = el('rect', {
    x: bb.x - 4, y: bb.y - 1, width: bb.width + 8, height: bb.height + 2, rx: 3, fill: '#fff', opacity: 0.92,
  });
  gLabel.insertBefore(bg, tl);
}

function drawLegend(g, x, y, vertical) {
  const items = [
    ['entity', '외부 개체'], ['ai', 'AI 모델(외부 개체)'], ['process', '처리'], ['store', '저장소'], ['flow', '데이터 흐름'],
  ];
  let cx = x;
  const x0 = x;
  for (const [k, label] of items) {
    if (k === 'entity' || k === 'ai') {
      el('rect', { x: cx, y: y - 11, width: 30, height: 22, rx: 2, fill: k === 'ai' ? C.ai : C.soft, stroke: C.line, 'stroke-width': 1.6 }, g);
    } else if (k === 'process') {
      el('rect', { x: cx, y: y - 11, width: 30, height: 22, rx: 7, fill: '#fff', stroke: C.line, 'stroke-width': 1.6 }, g);
    } else if (k === 'store') {
      el('rect', { x: cx, y: y - 10, width: 30, height: 20, fill: C.store }, g);
      el('rect', { x: cx, y: y - 10, width: 10, height: 20, fill: C.yellow }, g);
      el('path', { d: `M${cx + 30},${y - 10} H${cx} V${y + 10} H${cx + 30}`, fill: 'none', stroke: C.line, 'stroke-width': 1.6 }, g);
    } else {
      el('path', { d: `M${cx},${y} H${cx + 30}`, stroke: C.line, 'stroke-width': 2, 'marker-end': 'url(#arrow)' }, g);
    }
    const t = text(g, cx + 38, y, label, { size: 14.5, anchor: 'start', fill: C.sub });
    if (vertical) { y += 32; cx = x0; } else cx += 38 + t.getBBox().width + 26;
  }
}

function render(cfg) {
  const svg = el('svg', { width: cfg.w, height: cfg.h, viewBox: `0 0 ${cfg.w} ${cfg.h}`, xmlns: NS }, document.body);
  el('rect', { width: cfg.w, height: cfg.h, fill: '#fff' }, svg);
  const defs = el('defs', {}, svg);
  const mk = (id, d) => {
    const m = el('marker', { id, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 11, markerHeight: 11, markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' }, defs);
    el('path', { d, fill: C.line }, m);
  };
  mk('arrow', 'M0,0 L10,5 L0,10 z');
  mk('arrowStart', 'M0,0 L10,5 L0,10 z');
  for (const n of cfg.nodes) N[n.id] = n;
  const gLine = el('g', {}, svg), gNode = el('g', {}, svg), gLabel = el('g', {}, svg), gEtc = el('g', {}, svg);
  const edges = typeof cfg.edges === 'function' ? cfg.edges() : cfg.edges;
  for (const n of cfg.nodes) {
    if (n.type === 'process') drawProcess(gNode, n);
    else if (n.type === 'store') drawStore(gNode, n);
    else drawEntity(gNode, n);
  }
  for (const e of edges) drawEdge(gLine, gLabel, e);
  if (cfg.legend) drawLegend(gEtc, cfg.legend[0], cfg.legend[1], cfg.legend[2]);
  for (const nt of cfg.notes || []) text(gEtc, nt[0], nt[1], nt[2], { size: 14, anchor: 'start', fill: C.sub });
}
