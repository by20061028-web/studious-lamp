// Runs game/index.html's own script in Node with a recording canvas stub.
// Usage: node tools/harness.mjs <scene|test>  -> JSON draw ops / test result on stdout.
// Used because this machine has no usable headless browser; the game's own
// drawing code produces every op, tools/render.py only rasterizes them.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(root, "game/index.html"), "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const mode = process.argv[2] || "aim";

const ops = [];
let mat = [1, 0, 0, 1, 0, 0]; // a b c d e f
const stack = [];
const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const pt = (x, y) => [mat[0] * x + mat[2] * y + mat[4], mat[1] * x + mat[3] * y + mat[5]];
const scaleF = () => Math.hypot(mat[0], mat[1]);

function gradient(kind, coords) {
  return { __grad: kind, coords, stops: [],
    addColorStop(o, c) { this.stops.push([o, c]); } };
}
const ctx = {
  fillStyle: "#000", strokeStyle: "#000", lineWidth: 1, font: "10px sans",
  textAlign: "left", _path: [], _dash: [],
  save() { stack.push({ mat: [...mat], f: this.fillStyle, s: this.strokeStyle,
    lw: this.lineWidth, font: this.font, ta: this.textAlign }); },
  restore() { const s = stack.pop(); if (!s) return;
    mat = s.mat; this.fillStyle = s.f; this.strokeStyle = s.s;
    this.lineWidth = s.lw; this.font = s.font; this.textAlign = s.ta; },
  translate(x, y) { mat = mul(mat, [1, 0, 0, 1, x, y]); },
  rotate(a) { const c = Math.cos(a), s = Math.sin(a); mat = mul(mat, [c, s, -s, c, 0, 0]); },
  scale(x, y) { mat = mul(mat, [x, 0, 0, y, 0, 0]); },
  beginPath() { this._path = []; },
  arc(x, y, r) { const pts = [];
    for (let i = 0; i <= 48; i++) { const a = i / 48 * Math.PI * 2;
      pts.push(pt(x + Math.cos(a) * r, y + Math.sin(a) * r)); }
    this._path.push({ t: "poly", pts }); },
  ellipse(x, y, rx, ry) { const pts = [];
    for (let i = 0; i <= 48; i++) { const a = i / 48 * Math.PI * 2;
      pts.push(pt(x + Math.cos(a) * rx, y + Math.sin(a) * ry)); }
    this._path.push({ t: "poly", pts }); },
  roundRect(x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); const pts = [];
    const corners = [[x + w - r, y + r, -Math.PI / 2], [x + w - r, y + h - r, 0],
                     [x + r, y + h - r, Math.PI / 2], [x + r, y + r, Math.PI]];
    for (const [cx, cy, a0] of corners)
      for (let i = 0; i <= 8; i++) { const a = a0 + i / 8 * Math.PI / 2;
        pts.push(pt(cx + Math.cos(a) * r, cy + Math.sin(a) * r)); }
    this._path.push({ t: "poly", pts }); },
  rect(x, y, w, h) { this._path.push({ t: "poly",
    pts: [pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h)] }); },
  moveTo(x, y) { this._path.push({ t: "line", pts: [pt(x, y)] }); },
  lineTo(x, y) { const l = this._path[this._path.length - 1];
    if (l && l.t === "line") l.pts.push(pt(x, y));
    else this._path.push({ t: "line", pts: [pt(x, y)] }); },
  closePath() {},
  setLineDash(d) { this._dash = d; },
  fill() { ops.push({ op: "fill", path: this._path, style: ser(this.fillStyle) }); },
  stroke() { ops.push({ op: "stroke", path: this._path, style: ser(this.strokeStyle),
    lw: this.lineWidth * scaleF(), dash: this._dash }); },
  fillRect(x, y, w, h) { ops.push({ op: "fill", style: ser(this.fillStyle),
    path: [{ t: "poly", pts: [pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h)] }] }); },
  fillText(text, x, y) { const [px, py] = pt(x, y);
    ops.push({ op: "text", text, x: px, y: py, font: this.font,
      style: ser(this.fillStyle), align: this.textAlign, scale: scaleF() }); },
  measureText(text) { const size = parseFloat((this.font.match(/([\d.]+)px/) || [0, 10])[1]);
    return { width: text.length * size * 0.60 }; },
  createLinearGradient(x0, y0, x1, y1) { return gradient("linear", [x0, y0, x1, y1]); },
  createRadialGradient(x0, y0, r0, x1, y1, r1) { return gradient("radial", [x0, y0, r0, x1, y1, r1]); },
};
function ser(s) { return typeof s === "string" ? s : { grad: s.__grad, stops: s.stops }; }

const canvasEl = { width: 1280, height: 800, style: {},
  getContext: () => ctx, addEventListener() {},
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 800 }) };
const bodyAttrs = {};
globalThis.document = { getElementById: () => canvasEl, title: "",
  body: { setAttribute: (k, v) => { bodyAttrs[k] = v; } } };
globalThis.window = globalThis;
globalThis.innerWidth = 1280; globalThis.innerHeight = 800;
globalThis.addEventListener = () => {};
globalThis.requestAnimationFrame = () => {};
globalThis.location = { search: mode === "test" ? "?test=1" : "?scene=" + mode };

eval(script);

if (mode === "test") console.log(JSON.stringify({ title: document.title, data: bodyAttrs["data-test"] }));
else console.log(JSON.stringify(ops));
