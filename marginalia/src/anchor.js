// Remembers a place in a page by its words, so it can be found again after a
// reload, a re-render or a small edit. All whitespace is ignored when matching.
(() => {
  const isSpace = (c) =>
    c <= 32 || c === 160 || c === 0xfeff || c === 0x1680 || c === 0x202f || c === 0x205f ||
    c === 0x3000 || c === 0x2028 || c === 0x2029 || (c >= 0x2000 && c <= 0x200b);

  const strip = (s) => {
    let out = '';
    for (let i = 0; i < s.length; i++) if (!isSpace(s.charCodeAt(i))) out += s[i];
    return out;
  };

  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'TEMPLATE', 'SELECT']);
  const CONTEXT = 40;

  class TextIndex {
    constructor(root) {
      this.nodes = [];
      this.starts = []; // index of each node's first character in `text`
      this.offs = []; // offset of each character inside its own node
      this.nodeIds = new Map();
      const parts = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
        acceptNode: (n) =>
          n.nodeType === 3 ? NodeFilter.FILTER_ACCEPT
            : SKIP.has(n.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP,
      });
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const data = node.data;
        const start = this.offs.length;
        let part = '';
        for (let i = 0; i < data.length; i++) {
          if (!isSpace(data.charCodeAt(i))) { part += data[i]; this.offs.push(i); }
        }
        if (!part) continue;
        this.nodeIds.set(node, this.nodes.length);
        this.nodes.push(node);
        this.starts.push(start);
        parts.push(part);
      }
      this.text = parts.join('');
    }

    nodeAt(pos) {
      let lo = 0, hi = this.starts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (this.starts[mid] <= pos) lo = mid; else hi = mid - 1;
      }
      return this.nodes[lo];
    }

    /** Position of the first character at or after (node, offset), or -1. */
    posOf(node, offset) {
      const id = this.nodeIds.get(node);
      if (id === undefined) return -1;
      const end = id + 1 < this.starts.length ? this.starts[id + 1] : this.offs.length;
      let p = this.starts[id];
      while (p < end && this.offs[p] < offset) p++;
      return p;
    }

    /** [start, end) covered by a DOM range, trimmed to real characters. */
    span(range) {
      let s = -1, e = -1;
      for (const node of this.nodes) {
        if (!range.intersectsNode(node)) { if (s >= 0) break; continue; }
        const from = this.posOf(node, node === range.startContainer ? range.startOffset : 0);
        const to = this.posOf(node, node === range.endContainer ? range.endOffset : node.length);
        if (to <= from) continue;
        if (s < 0) s = from;
        e = to;
      }
      return s < 0 ? null : [s, e];
    }

    range(s, e) {
      const r = document.createRange();
      r.setStart(this.nodeAt(s), this.offs[s]);
      r.setEnd(this.nodeAt(e - 1), this.offs[e - 1] + 1);
      return r;
    }

    describe(s, e) {
      return {
        exact: this.text.slice(s, e),
        prefix: this.text.slice(Math.max(0, s - CONTEXT), s),
        suffix: this.text.slice(e, e + CONTEXT),
        start: s,
      };
    }

    score(a, s, e) {
      let n = 0;
      for (let i = 1; i <= a.prefix.length && this.text[s - i] === a.prefix[a.prefix.length - i]; i++) n++;
      for (let i = 0; i < a.suffix.length && this.text[e + i] === a.suffix[i]; i++) n++;
      return n - Math.min(1, Math.abs(s - a.start) / 1e6); // distance only breaks ties
    }

    locate(a) {
      let best = null, bestScore = -Infinity;
      const consider = (s, e) => {
        const score = this.score(a, s, e);
        if (score > bestScore) { bestScore = score; best = [s, e]; }
      };
      for (let i = this.text.indexOf(a.exact); i >= 0; i = this.text.indexOf(a.exact, i + 1)) {
        consider(i, i + a.exact.length);
      }
      if (best) {
        // A very short quote with none of its surroundings left is a coincidence.
        return a.exact.length < 8 && bestScore < 4 && a.prefix.length + a.suffix.length > 8 ? null : best;
      }
      // The passage was edited: match its beginning and end instead.
      if (a.exact.length < 48) return null;
      const head = a.exact.slice(0, 20), tail = a.exact.slice(-20);
      for (let i = this.text.indexOf(head); i >= 0; i = this.text.indexOf(head, i + 1)) {
        const j = this.text.indexOf(tail, i + 20);
        const len = j + 20 - i;
        if (j >= 0 && len > a.exact.length * 0.7 && len < a.exact.length * 1.3) consider(i, j + 20);
      }
      return best;
    }
  }

  // --- Blocks (paragraphs, pictures...) for drawings that are not tied to a word ---

  const BLOCKS = 'p,h1,h2,h3,h4,h5,h6,li,pre,blockquote,img,figure,table,video,dt,dd';

  const fingerprint = (el) =>
    el.tagName === 'IMG' ? 'src:' + (el.getAttribute('src') || '') : strip(el.textContent.slice(0, 200)).slice(0, 60);

  function pathOf(el) {
    const steps = [];
    for (; el && el !== document.body && el.parentElement; el = el.parentElement) {
      let n = 0;
      for (let s = el; s; s = s.previousElementSibling) if (s.tagName === el.tagName) n++;
      steps.unshift(el.tagName + ':' + n);
    }
    return steps.join('>');
  }

  function followPath(path) {
    let el = document.body;
    for (const step of path ? path.split('>') : []) {
      const [tag, n] = step.split(':');
      el = [...el.children].filter((c) => c.tagName === tag)[n - 1];
      if (!el) return null;
    }
    return el;
  }

  function nearestBlock(x, y) {
    let best = document.body, bestScore = Infinity;
    for (const el of document.querySelectorAll(BLOCKS)) {
      const r = el.getBoundingClientRect();
      if (r.width < 20 || r.height < 8) continue;
      const dx = Math.max(r.left - x, 0, x - r.right);
      const dy = Math.max(r.top - y, 0, y - r.bottom);
      const score = dy * 4 + dx + Math.min(0.9, (r.width * r.height) / 1e7); // inner block wins ties
      if (score < bestScore) { bestScore = score; best = el; }
    }
    return best;
  }

  const describeBlock = (el) => ({ path: pathOf(el), tag: el.tagName, fp: fingerprint(el) });

  function locateBlock(d) {
    const el = followPath(d.path);
    if (el && (el === document.body || fingerprint(el) === d.fp)) return el;
    if (d.fp) for (const c of document.getElementsByTagName(d.tag)) if (fingerprint(c) === d.fp) return c;
    return null;
  }

  globalThis.MG = { TextIndex, strip, nearestBlock, describeBlock, locateBlock };
})();
