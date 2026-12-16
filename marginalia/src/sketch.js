// Hand-drawn looking shapes. The wobble comes from the shape's id, so a shape
// looks the same on every redraw and does not shimmer while it is dragged.
(() => {
  function randomFrom(seed) {
    let a = 0;
    for (const ch of seed) a = (Math.imul(a, 31) + ch.charCodeAt(0)) | 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 31 - 1; // -1..1
    };
  }
  const n = (v) => Math.round(v * 10) / 10;

  /** One side, gone over twice with a slight bow. */
  function side([x1, y1], [x2, y2], rnd) {
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const wobble = Math.min(1.6, len / 40), bow = Math.min(3, len / 90);
    const nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
    let d = '';
    for (let pass = 0; pass < 2; pass++) {
      const j = () => rnd() * wobble, b = rnd() * bow;
      d += `M${n(x1 + j())} ${n(y1 + j())}Q${n((x1 + x2) / 2 + nx * b)} ${n((y1 + y2) / 2 + ny * b)} ${n(x2 + j())} ${n(y2 + j())}`;
    }
    return d;
  }

  function ring(cx, cy, rx, ry, rnd) {
    const wobble = Math.min(0.035, 2 / (Math.max(rx, ry) || 1));
    let d = '';
    for (let pass = 0; pass < 2; pass++) {
      const steps = 10, start = rnd() * 0.5;
      const pts = [];
      for (let i = 0; i <= steps + 1; i++) { // one extra step, so the ends overlap like a pen would
        const a = start + (i / steps) * Math.PI * 2, k = 1 + rnd() * wobble;
        pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
      }
      // Catmull-Rom through the points
      d += `M${n(pts[1][0])} ${n(pts[1][1])}`;
      for (let i = 1; i < pts.length - 1; i++) {
        const p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || pts[3];
        d += `C${n(p1[0] + (p2[0] - p0[0]) / 6)} ${n(p1[1] + (p2[1] - p0[1]) / 6)} ${n(p2[0] - (p3[0] - p1[0]) / 6)} ${n(p2[1] - (p3[1] - p1[1]) / 6)} ${n(p2[0])} ${n(p2[1])}`;
      }
    }
    return d;
  }

  /** Path and plain outline of a shape dragged from a to b. */
  MG.sketch = (kind, a, b, seed) => {
    const rnd = randomFrom(seed);
    if (kind === 'rect') {
      const c = [a, [b[0], a[1]], b, [a[0], b[1]], a];
      return { d: c.slice(1).map((p, i) => side(c[i], p, rnd)).join(''), outline: c };
    }
    if (kind === 'ellipse') {
      const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, rx = Math.abs(b[0] - a[0]) / 2, ry = Math.abs(b[1] - a[1]) / 2;
      const outline = Array.from({ length: 37 }, (_, i) => [cx + Math.cos(i * Math.PI / 18) * rx, cy + Math.sin(i * Math.PI / 18) * ry]);
      return { d: ring(cx, cy, rx, ry, rnd), outline };
    }
    if (kind === 'line') return { d: side(a, b, rnd), outline: [a, b] };
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const size = Math.min(18, len * 0.45);
    const tip = (t) => [b[0] - Math.cos(angle + t) * size, b[1] - Math.sin(angle + t) * size];
    const l = tip(0.45), r = tip(-0.45);
    return { d: side(a, b, rnd) + side(l, b, rnd) + side(r, b, rnd), outline: [a, b, l, b, r] };
  };
})();
