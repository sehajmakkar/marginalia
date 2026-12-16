(() => {
  const { TextIndex, strip, nearestBlock, describeBlock, locateBlock, dark, ui, sketch } = MG;
  const { h, s, icon, button } = ui;
  const store = chrome.storage.local;

  // If an older copy of this script is still in the page (the extension was
  // reloaded), tell it to stop and remove what it drew.
  document.dispatchEvent(new CustomEvent('marginalia:stop'));
  document.querySelectorAll('marginalia-ui').forEach((e) => e.remove());

  // Marker colours sit behind text; ink colours are for thin pencil lines.
  const MARKER = { yellow: '#ffe27a', green: '#b5ebb0', blue: '#b3dcff', pink: '#ffc2dc', orange: '#ffcf9e' };
  const MARKER_INK = { yellow: '#ffc800', green: '#3ecb46', blue: '#2f9bff', pink: '#ff4d97', orange: '#ff8a1f' };
  const PENCIL = { graphite: '#33332f', red: '#d92c2c', blue: '#1f66d1', green: '#1d8a3b', orange: '#d9730d' };
  const pencils = () => (dark.native ? { ...PENCIL, graphite: '#e8e7e2' } : PENCIL);
  const WIDTH = { pencil: 2.4, marker: 18, rect: 2, ellipse: 2, arrow: 2, line: 2 };
  const SHAPES = ['rect', 'ellipse', 'arrow', 'line'];
  const isShape = (t) => SHAPES.includes(t);
  const TOOLS = {
    highlight: 'Highlight text: select words to colour them',
    pencil: 'Pencil (hold Shift for a straight line)',
    marker: 'Marker: thick and see-through (hold Shift for a straight line)',
    rect: 'Box (hold Shift for a square)',
    ellipse: 'Ellipse (hold Shift for a circle)',
    arrow: 'Arrow (hold Shift to snap the angle)',
    line: 'Line (hold Shift to snap the angle)',
    laser: 'Laser pointer: hold the button for a longer trail. Nothing is saved',
    move: 'Move: select a drawing to move, resize or recolour it',
    eraser: 'Eraser: drag over drawings or highlights',
  };
  // One button on the bar each; the choices inside open beside it.
  const GROUPS = {
    draw: { label: 'Draw', tools: ['pencil', 'marker'], current: 'pencil' },
    shapes: { label: 'Shapes', tools: SHAPES, current: 'rect' },
  };

  let pageKey = keyFor(location.href);
  let items = []; // replaced on every change, never mutated, so undo is a list of old arrays
  let undoStack = [];
  let site = {};
  let rev = ''; // identifies our own writes when storage reports them back
  let tool = null;
  const colours = { highlight: 'yellow', marker: 'yellow', pencil: 'red', shape: 'red' };
  const colourSlot = (t) => (isShape(t) ? 'shape' : t);
  let selected = null; // id of the drawing showing handles
  let edit = null; // { id, pts } while it is being dragged
  let lastHighlight = 'yellow';
  let stopped = false;

  const placed = new Map(); // item id -> where it currently is on the page
  let index = null; // text index, dropped whenever the page changes

  const getIndex = () => (index ||= new TextIndex(document.body));
  const newId = () => crypto.randomUUID().slice(0, 13);
  const round = (n) => Math.round(n * 10) / 10;

  // ---------------------------------------------------------------- storage

  /** Same article, same key: drops #section links and campaign parameters. */
  function keyFor(href) {
    const u = new URL(href);
    for (const p of [...u.searchParams.keys()]) {
      if (/^(utm_|mc_|fbclid|gclid|dclid|msclkid|igshid|_hs|ref$|ref_src$|source$|si$)/.test(p)) u.searchParams.delete(p);
    }
    u.searchParams.sort();
    const path = u.pathname.replace(/\/+$/, '') || '/';
    const route = /^#[!/]/.test(u.hash) ? u.hash : '';
    return 'page:' + u.protocol + '//' + u.host + path + u.search + route;
  }

  async function write(fn) {
    try { await fn(); } catch (err) {
      if (stopped) return;
      toast(chrome.runtime?.id
        ? 'Could not save your last change. ' + err.message
        : 'Marginalia was updated. Reload this page to keep your marks saving.');
    }
  }

  const savePage = () => write(async () => {
    if (!items.length) { rev = ''; return store.remove(pageKey); }
    rev = newId();
    await store.set({ [pageKey]: { title: document.title, url: location.href, updated: Date.now(), rev, items } });
  });

  const saveSite = (patch) => {
    site = { ...site, ...patch };
    return write(() => store.set({ [dark.siteKey]: site }));
  };

  async function loadPage() {
    const key = pageKey;
    const got = await store.get(key);
    if (key !== pageKey) return; // navigated again meanwhile
    adopt(got[key]);
  }

  function adopt(page) {
    items = page?.items || [];
    rev = page?.rev || '';
    undoStack = [];
    refresh();
  }

  function onStorage(changes, area) {
    if (area !== 'local') return;
    const page = changes[pageKey];
    if (page && (page.newValue?.rev || '') !== rev) adopt(page.newValue);
    const s2 = changes[dark.siteKey];
    if (s2) {
      site = s2.newValue || {};
      if (dark.wanted !== !!site.dark) { dark.wanted = !!site.dark; dark.apply(); layout(); syncDock(); }
    }
  }

  function commit(next) {
    if (next === items) return;
    undoStack.push(items);
    if (undoStack.length > 100) undoStack.shift();
    items = next;
    savePage();
    refresh();
  }

  function undo() {
    if (!undoStack.length) return;
    closeCard(true);
    items = undoStack.pop();
    savePage();
    refresh();
  }

  const patch = (id, change) => commit(items.map((i) => (i.id === id ? { ...i, ...change } : i)));
  const removeItems = (ids) => commit(items.filter((i) => !ids.includes(i.id)));

  // ---------------------------------------------------------------- finding marks on the page

  function isValid(item, p) {
    if (!p) return false;
    if (item.type === 'stroke' && item.place.kind === 'block') return p.a.isConnected && p.b.isConnected;
    const r = p.range;
    return r.startContainer.isConnected && !r.collapsed && strip(r.toString()) === p.text;
  }

  function place(item) {
    if (item.type === 'stroke' && item.place.kind === 'block') {
      const a = locateBlock(item.place.a);
      const b = item.place.b ? locateBlock(item.place.b) : a;
      return a && b ? { a, b } : null;
    }
    const anchor = item.type === 'text' ? item.anchor : item.place.anchor;
    const hit = getIndex().locate(anchor);
    if (!hit) return null;
    const range = getIndex().range(...hit);
    return { range, text: strip(range.toString()) };
  }

  function placeAll() {
    const ids = new Set(items.map((i) => i.id));
    for (const id of placed.keys()) if (!ids.has(id)) placed.delete(id);
    for (const item of items) {
      if (isValid(item, placed.get(item.id))) continue;
      const p = place(item);
      if (p) placed.set(item.id, p); else placed.delete(item.id);
    }
  }

  function paintHighlights() {
    const groups = {};
    items.forEach((item, order) => {
      const p = item.type === 'text' && placed.get(item.id);
      if (!p) return;
      const g = (groups[item.color] ||= { ranges: [], order });
      g.ranges.push(p.range);
      g.order = order;
    });
    for (const c of Object.keys(MARKER)) {
      if (!groups[c]) { CSS.highlights.delete('mg-' + c); continue; }
      const hl = new Highlight(...groups[c].ranges);
      hl.priority = groups[c].order;
      CSS.highlights.set('mg-' + c, hl);
    }
  }

  function refresh() {
    if (stopped || !document.body) return;
    if (items.length) { placeAll(); watch(); }
    paintHighlights();
    layout();
    syncDock();
    if (panel) renderPanel();
  }

  // ---------------------------------------------------------------- drawings layer

  let marks = null; // { el, svg, strokes, dots }
  const drawn = new Map(); // drawing id -> geometry as last drawn, for the eraser and the move tool

  function marksLayer() {
    if (!marks) {
      const { el, shadow } = ui.host('marks', ':host{all:initial}svg{position:absolute;top:0;left:0;width:1px;height:1px;overflow:visible;pointer-events:none}');
      const svg = s('svg', { 'aria-hidden': 'true' });
      const strokes = s('g'), dots = s('g'), handles = s('g');
      svg.append(strokes, dots, handles);
      shadow.append(svg);
      marks = { el, svg, strokes, dots, handles };
    }
    if (!marks.el.isConnected) document.documentElement.append(marks.el);
    return marks;
  }

  const edge = (f, d, start, size) => start + f * size + d;

  /** Points of a stroke in viewport coordinates, or null if its place is not visible. */
  function strokePoints(item) {
    const p = placed.get(item.id);
    if (!p) return null;
    const pl = item.place;
    if (pl.kind === 'text') {
      const r = p.range.getClientRects()[0];
      if (!r || !r.height) return null;
      const k = r.height / pl.h;
      return { k, pts: pl.pts.map(([x, y]) => [r.left + x * k, r.top + y * k]) };
    }
    const a = p.a.getBoundingClientRect(), b = p.b.getBoundingClientRect();
    if (!a.width || !b.width) return null;
    const x0 = edge(...pl.x0, a.left, a.width), x1 = edge(...pl.x1, a.left, a.width);
    const y0 = edge(...pl.y0, a.top, a.height), y1 = edge(...pl.y1, b.top, b.height);
    return { k: 1, pts: pl.pts.map(([x, y]) => [x0 + x * (x1 - x0), y0 + y * (y1 - y0)]) };
  }

  function pathData(pts) {
    const f = ([x, y]) => round(x) + ' ' + round(y);
    if (pts.length < 3) return 'M' + pts.map(f).join('L');
    let d = 'M' + f(pts[0]);
    for (let i = 1; i < pts.length - 1; i++) {
      const mid = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2];
      d += 'Q' + f(pts[i]) + ' ' + f(mid);
    }
    return d + 'L' + f(pts.at(-1));
  }

  function strokeAttrs(kind, color) {
    return {
      fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      stroke: kind === 'marker' ? MARKER_INK[color] : pencils()[color],
      'stroke-opacity': kind === 'marker' ? 0.36 : 0.92,
    };
  }

  /** What to paint for a drawing, and the outline used to tell if the pointer is on it. */
  function geometry(kind, pts, seed) {
    return isShape(kind) && pts.length > 1 ? sketch(kind, pts[0], pts.at(-1), seed) : { d: pathData(pts), outline: pts };
  }

  function layout() {
    const needed = items.some((i) => i.type === 'stroke' || i.note);
    if (!needed && !marks) return;
    const { svg, strokes, dots, handles } = marksLayer();
    const o = svg.getBoundingClientRect();
    const paths = [], circles = [];
    drawn.clear();
    for (const item of items) {
      if (item.type === 'stroke') {
        const g = strokePoints(item);
        if (!g) continue;
        const pts = edit?.id === item.id ? edit.pts : g.pts.map(([x, y]) => [x - o.left, y - o.top]);
        const w = WIDTH[item.tool] * g.k;
        const { d, outline } = geometry(item.tool, pts, item.id);
        drawn.set(item.id, { pts, outline, w, tool: item.tool });
        paths.push(s('path', { d, 'stroke-width': round(w), ...strokeAttrs(item.tool, item.color) }));
      } else if (item.note && placed.get(item.id)) {
        const r = [...placed.get(item.id).range.getClientRects()].filter((q) => q.width).at(-1);
        if (r) circles.push(s('circle', { cx: round(r.right - o.left + 1), cy: round(r.top - o.top + 1), r: 4, fill: dark.on ? '#2a2a28' : MARKER_INK[item.color], stroke: '#fff', 'stroke-width': 1.5 }));
      }
    }
    strokes.replaceChildren(...paths);
    dots.replaceChildren(...circles);
    if (selected && !items.some((i) => i.id === selected)) selected = null;
    handles.replaceChildren(...(drawn.has(selected) ? selectionMarks(drawn.get(selected)) : []));
  }

  const bounds = (pts) => {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };

  /** Draggable points: both ends of a line, the corners of a box. Each lists which
      end supplies its x and its y, so dragging it changes only those. */
  function handlesOf({ tool: kind, pts: [a, b] }) {
    if (kind === 'line' || kind === 'arrow') return [{ at: a, x: 0, y: 0 }, { at: b, x: 1, y: 1 }];
    if (!isShape(kind)) return [];
    return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => ({ at: [(x ? b : a)[0], (y ? b : a)[1]], x, y }));
  }

  function selectionMarks(g) {
    const blue = '#2f7de1', out = [];
    if (g.tool !== 'line' && g.tool !== 'arrow') {
      const [l, t, r, b] = bounds(g.outline), pad = isShape(g.tool) ? 0 : g.w / 2 + 4;
      out.push(s('rect', { x: round(l - pad), y: round(t - pad), width: round(r - l + pad * 2), height: round(b - t + pad * 2), fill: 'none', stroke: blue, 'stroke-width': 1, 'stroke-dasharray': '4 3' }));
    }
    for (const { at } of handlesOf(g)) out.push(s('rect', { x: round(at[0] - 4), y: round(at[1] - 4), width: 8, height: 8, rx: 2, fill: '#fff', stroke: blue, 'stroke-width': 1.5 }));
    return out;
  }

  function select(id) {
    if (selected === id) return;
    selected = id;
    layout();
    syncDock();
  }

  /** Decide what a finished stroke should stick to. `pts` are viewport coordinates. */
  function anchorStroke(pts) {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const L = Math.min(...xs), R = Math.max(...xs), T = Math.min(...ys), B = Math.max(...ys);
    const cx = (L + R) / 2, cy = (T + B) / 2;

    // Small strokes (underlines, circled words, arrows) follow the nearest word,
    // so they stay with it when the window is resized.
    if (B - T < 110) {
      const caret = document.caretRangeFromPoint(cx, cy);
      const idx = getIndex();
      const at = caret && caret.startContainer.nodeType === 3 ? idx.posOf(caret.startContainer, caret.startOffset) : -1;
      for (const pos of at < 0 ? [] : [Math.min(at, idx.text.length - 1), Math.max(0, at - 1)]) {
        const r = idx.range(pos, pos + 1).getClientRects()[0];
        if (!r || !r.height) continue;
        const gap = Math.max(r.top - cy, cy - r.bottom, 0);
        const side = Math.max(r.left - cx, cx - r.right, 0);
        if (gap > r.height || side > 40) continue;
        return {
          kind: 'text', h: round(r.height), anchor: idx.describe(pos, Math.min(pos + 24, idx.text.length)),
          pts: pts.map(([x, y]) => [round(x - r.left), round(y - r.top)]),
        };
      }
    }

    // Larger ones are pinned to the paragraphs or pictures they begin and end beside.
    const a = nearestBlock(cx, T), b = nearestBlock(cx, B);
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    const rel = (v, start, size) => {
      const f = Math.min(1, Math.max(0, (v - start) / (size || 1)));
      return [Math.round(f * 1e4) / 1e4, round(v - start - f * size)];
    };
    const W = R - L || 1, H = B - T || 1;
    return {
      kind: 'block', a: describeBlock(a), b: a === b ? null : describeBlock(b),
      x0: rel(L, ra.left, ra.width), x1: rel(L + W, ra.left, ra.width),
      y0: rel(T, ra.top, ra.height), y1: rel(T + H, rb.top, rb.height),
      pts: pts.map(([x, y]) => [Math.round((x - L) / W * 1e4) / 1e4, Math.round((y - T) / H * 1e4) / 1e4]),
    };
  }

  // ---------------------------------------------------------------- interface root

  let chromeUi = null; // { el, root, wrap }
  let dock = null, flyout = null, panel = null, bar = null, card = null, ink = null, toastEl = null, toastTimer = 0;

  function mount(node) {
    if (!chromeUi) {
      const { el, shadow } = ui.host('tools', ui.CSS);
      const wrap = h('div', { class: 'ui' });
      shadow.append(wrap);
      // Keep typing in a note from triggering the site's own shortcuts.
      for (const t of ['keydown', 'keyup', 'keypress', 'input', 'paste', 'copy', 'cut', 'mousedown', 'mouseup', 'click', 'dblclick']) {
        el.addEventListener(t, (e) => e.stopPropagation());
      }
      // Pressing a button must not clear the page's text selection.
      wrap.addEventListener('mousedown', (e) => { if (!e.target.closest('textarea, input, label')) e.preventDefault(); });
      chromeUi = { el, shadow, wrap };
    }
    chromeUi.wrap.classList.toggle('dark', dark.native);
    if (!chromeUi.el.isConnected) document.documentElement.append(chromeUi.el);
    chromeUi.wrap.append(node);
    return node;
  }
  const inUi = (e) => chromeUi && e.target === chromeUi.el;

  function swatches(palette, current, onpick) {
    return h('div', { class: 'swatches', role: 'group', 'aria-label': 'Colour' },
      Object.entries(palette).map(([name, c]) => h('button', {
        class: 'swatch', title: name[0].toUpperCase() + name.slice(1), 'aria-label': name,
        'aria-pressed': String(name === current), style: { '--c': c }, onclick: () => onpick(name),
      })));
  }

  function toast(text, action, fn) {
    toastEl?.remove();
    clearTimeout(toastTimer);
    const done = () => { toastEl?.remove(); toastEl = null; };
    toastEl = mount(h('div', { class: 'box toast', role: 'status' }, h('span', {}, text),
      action && h('button', { onclick: () => { done(); fn(); } }, action)));
    toastTimer = setTimeout(done, 6000);
  }

  function near(el, rect) {
    const w = el.offsetWidth, ht = el.offsetHeight, gap = 8;
    const left = Math.max(8, Math.min(rect.left + rect.width / 2 - w / 2, innerWidth - w - 8));
    const below = rect.bottom + gap, above = rect.top - ht - gap;
    const wantsAbove = el === bar;
    let top = wantsAbove ? (above >= 8 ? above : below) : (below + ht <= innerHeight - 8 ? below : above);
    top = Math.max(8, Math.min(top, innerHeight - ht - 8));
    el.style.left = left + 'px';
    el.style.top = top + 'px';
  }

  // ---------------------------------------------------------------- dock

  function toggleDock() {
    if (dock) { setTool(null); closePanel(); dock.remove(); dock = null; syncDock(); return; }
    dock = mount(h('div', { class: 'box dock', role: 'toolbar', 'aria-label': 'Marginalia reading tools' }));
    syncDock();
  }

  function syncDock() {
    chromeUi?.wrap.classList.toggle('dark', dark.native);
    const focused = chromeUi?.shadow.activeElement?.getAttribute('aria-label');
    flyout?.remove();
    flyout = null;
    if (!dock) return;
    const sep = () => h('div', { class: 'sep' });
    const one = (name) => button(name, TOOLS[name], () => setTool(tool === name ? null : name), { 'aria-pressed': String(tool === name) });
    const many = (g) => {
      const active = g.tools.includes(tool);
      return button(g.current, g.label, () => setTool(active ? null : g.current), { class: 'tool more', 'aria-pressed': String(active) });
    };
    dock.replaceChildren(
      one('highlight'), many(GROUPS.draw), many(GROUPS.shapes), one('laser'),
      sep(),
      one('move'), one('eraser'),
      button('undo', 'Undo', undo, { disabled: !undoStack.length }),
      sep(),
      button(dark.on ? 'sun' : 'moon', dark.on ? 'Turn off dark mode on this site' : 'Dark mode on this site', toggleDark),
      button('list', 'Highlights and notes on this page', togglePanel, { 'aria-pressed': String(!!panel) }),
      button('close', 'Close tools', toggleDock),
    );
    if (!panel) showFlyout();
    if (focused) [...chromeUi.shadow.querySelectorAll('.dock button, .flyout button')].find((b) => b.getAttribute('aria-label') === focused)?.focus();
  }

  /** Choices for the active tool, or for the selected drawing, beside its button. */
  function showFlyout() {
    const group = Object.values(GROUPS).find((g) => g.tools.includes(tool));
    const item = selected && items.find((i) => i.id === selected);
    const kind = item ? item.tool : tool;
    const palette = kind === 'highlight' ? MARKER : kind === 'marker' ? MARKER_INK : kind === 'pencil' || isShape(kind) ? pencils() : null;
    if (!palette) return;
    flyout = h('div', { class: 'box bar flyout', role: 'toolbar', 'aria-label': 'Tool options' },
      group && group.tools.map((name) => button(name, TOOLS[name], () => setTool(name), { 'aria-pressed': String(tool === name) })),
      group && h('div', { class: 'sep' }),
      swatches(palette, item ? item.color : colours[colourSlot(tool)], (c) => {
        if (tool !== 'move') colours[colourSlot(tool)] = c;
        if (tool === 'highlight') lastHighlight = c;
        if (item) patch(item.id, { color: c }); else syncDock();
      }),
      item && h('div', { class: 'sep' }),
      item && button('trash', 'Delete drawing', () => removeItems([item.id])));
    mount(flyout);
    const from = dock.querySelector('[aria-pressed=true]').getBoundingClientRect();
    const top = from.top + from.height / 2 - flyout.offsetHeight / 2;
    flyout.style.top = Math.max(8, Math.min(top, innerHeight - flyout.offsetHeight - 8)) + 'px';
  }

  function setTool(next) {
    tool = next;
    for (const g of Object.values(GROUPS)) if (g.tools.includes(tool)) g.current = tool;
    closeBar();
    closeCard();
    stopLaser();
    ink?.remove();
    ink = null;
    selected = edit = null;
    if (marks) layout();
    if (tool) closePanel();
    if (tool && tool !== 'highlight') {
      ink = h('div', { class: 'ink ' + tool, onpointerdown: startInk, onpointermove: hoverInk });
      mount(ink);
      chromeUi.wrap.prepend(ink); // under the dock
      if (tool === 'laser') startLaser();
    }
    if (tool === 'highlight') highlightSelection(colours.highlight);
    syncDock();
  }

  function toggleDark() {
    dark.apply();
    if (dark.native) return toast('This page is already dark, so there is nothing to change.');
    dark.wanted = !dark.wanted;
    dark.apply();
    saveSite({ dark: dark.wanted });
    layout();
    syncDock();
  }

  // ---------------------------------------------------------------- drawing, moving, erasing

  const toLayer = (ev) => {
    const o = marksLayer().svg.getBoundingClientRect();
    return [ev.clientX - o.left, ev.clientY - o.top];
  };

  /** Anchor points given in the drawing layer's coordinates. */
  function anchorDrawn(pts) {
    const o = marksLayer().svg.getBoundingClientRect();
    // Look through our own overlay to what is underneath it.
    if (ink) ink.style.pointerEvents = 'none';
    const where = anchorStroke(pts.map(([x, y]) => [x + o.left, y + o.top]));
    if (ink) ink.style.pointerEvents = '';
    return where;
  }

  /** With Shift: squares and circles, or lines at steps of 15 degrees. */
  function constrain(kind, from, to) {
    const dx = to[0] - from[0], dy = to[1] - from[1];
    if (kind === 'line' || kind === 'arrow') {
      const step = Math.PI / 12, a = Math.round(Math.atan2(dy, dx) / step) * step, n = Math.hypot(dx, dy);
      return [from[0] + Math.cos(a) * n, from[1] + Math.sin(a) * n];
    }
    const n = Math.max(Math.abs(dx), Math.abs(dy));
    return [from[0] + (dx < 0 ? -n : n), from[1] + (dy < 0 ? -n : n)];
  }

  function drawingAt([x, y]) {
    return [...drawn].reverse().find(([, g]) => strokeHit(g.outline, x, y, g.w / 2 + 7))?.[0] ?? null;
  }

  /** What pressing here would take hold of: { id, handle? }, or null. */
  function grabAt(at) {
    const g = drawn.get(selected);
    const handle = g && handlesOf(g).find((q) => Math.hypot(q.at[0] - at[0], q.at[1] - at[1]) <= 9);
    if (handle) return { id: selected, handle };
    if (tool === 'move') {
      const id = drawingAt(at);
      if (id) return { id };
      const [l, t, r, b] = g ? bounds(g.outline) : [];
      return g && at[0] >= l && at[0] <= r && at[1] >= t && at[1] <= b ? { id: selected } : null;
    }
    return g && strokeHit(g.outline, ...at, g.w / 2 + 6) ? { id: selected } : null;
  }

  function hoverInk(e) {
    if (e.buttons || !(tool === 'move' || selected)) return;
    const grab = grabAt(toLayer(e));
    ink.style.cursor = grab ? (grab.handle ? 'pointer' : 'move') : '';
  }

  function startInk(e) {
    if (e.button !== 0 || tool === 'laser') return;
    e.preventDefault();
    checkUrl();
    if (tool === 'eraser') return startErase(e);
    const grab = grabAt(toLayer(e));
    if (grab) return startEdit(e, grab);
    select(null);
    if (tool !== 'move') startDraw(e);
  }

  function startDraw(e) {
    const kind = tool, color = colours[colourSlot(tool)], id = newId();
    const { strokes } = marksLayer();
    let pts = [toLayer(e)];
    const live = s('path', { 'stroke-width': WIDTH[kind], ...strokeAttrs(kind, color) });
    strokes.append(live);

    const move = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      if (isShape(kind)) pts = [pts[0], ev.shiftKey ? constrain(kind, pts[0], toLayer(ev)) : toLayer(ev)];
      else if (ev.shiftKey) pts = [pts[0], toLayer(ev)];
      else for (const c of ev.getCoalescedEvents?.().length ? ev.getCoalescedEvents() : [ev]) {
        const p = toLayer(c), q = pts.at(-1);
        if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= 2) pts.push(p);
      }
      if (!live.isConnected) strokes.append(live); // the page changed and everything was redrawn
      live.setAttribute('d', geometry(kind, pts, id).d);
    };
    track(e, move, (cancelled) => {
      live.remove();
      const length = pts.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
      if (cancelled || length < 5) return;
      if (isShape(kind)) selected = id; // ready to adjust straight away
      commit([...items, { id, type: 'stroke', tool: kind, color, created: Date.now(), place: anchorDrawn(pts) }]);
    });
  }

  /** Drag a whole drawing, or one of its handles. */
  function startEdit(e, { id, handle }) {
    select(id);
    const { pts: from, tool: kind } = drawn.get(id);
    const start = toLayer(e);
    const move = (ev) => {
      const at = toLayer(ev), dx = at[0] - start[0], dy = at[1] - start[1];
      if (!edit && Math.hypot(dx, dy) < 3) return; // a click, not a drag
      let pts;
      if (handle) {
        const fixed = [from[1 - handle.x][0], from[1 - handle.y][1]];
        const to = ev.shiftKey ? constrain(kind, fixed, at) : at;
        pts = [[...from[0]], [...from[1]]];
        pts[handle.x][0] = to[0];
        pts[handle.y][1] = to[1];
      } else pts = from.map(([x, y]) => [x + dx, y + dy]);
      edit = { id, pts };
      layout();
    };
    track(e, move, (cancelled) => {
      const done = edit;
      edit = null;
      if (done && !cancelled && items.some((i) => i.id === id)) {
        placed.delete(id); // it may now belong to a different word or paragraph
        patch(id, { place: anchorDrawn(done.pts) });
      } else layout();
    });
  }

  // ---------------------------------------------------------------- laser pointer

  let laser = null; // { canvas, trail, at, down, frame }

  function startLaser() {
    const canvas = h('canvas');
    ink.append(canvas);
    laser = { canvas, trail: [], at: null, down: false, frame: 0 };
    const add = (ev) => {
      for (const c of ev.getCoalescedEvents?.().length ? ev.getCoalescedEvents() : [ev]) {
        laser.trail.push({ x: c.clientX, y: c.clientY, t: performance.now(), life: laser.down ? 1300 : 220 });
      }
      laser.at = [ev.clientX, ev.clientY];
      laser.frame ||= requestAnimationFrame(drawLaser);
    };
    ink.addEventListener('pointermove', add);
    ink.addEventListener('pointerdown', (ev) => { ev.preventDefault(); laser.down = true; ink.setPointerCapture(ev.pointerId); add(ev); });
    for (const t of ['pointerup', 'pointercancel']) ink.addEventListener(t, () => { if (laser) laser.down = false; });
    ink.addEventListener('pointerleave', () => { if (laser) { laser.at = null; laser.frame ||= requestAnimationFrame(drawLaser); } });
  }

  function stopLaser() {
    if (laser) cancelAnimationFrame(laser.frame);
    laser = null;
  }

  function drawLaser() {
    const { canvas, at } = laser, now = performance.now(), k = devicePixelRatio;
    const w = Math.round(innerWidth * k), ht = Math.round(innerHeight * k);
    if (canvas.width !== w || canvas.height !== ht) { canvas.width = w; canvas.height = ht; }
    const c = canvas.getContext('2d');
    c.setTransform(k, 0, 0, k, 0, 0);
    c.clearRect(0, 0, innerWidth, innerHeight);
    const trail = laser.trail = laser.trail.filter((p) => now - p.t < p.life);
    c.strokeStyle = c.fillStyle = dark.on ? '#e00000' : '#ff2a2a'; // dark mode's filter brightens the first
    c.shadowColor = 'rgba(255, 30, 30, .8)';
    c.shadowBlur = 8 * k;
    c.lineCap = 'round';
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1], b = trail[i];
      if (b.t - a.t > 120 && Math.hypot(b.x - a.x, b.y - a.y) > 60) continue; // came back from elsewhere
      c.lineWidth = Math.max(0.5, 5.5 * (1 - (now - b.t) / b.life));
      c.beginPath();
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
      c.stroke();
    }
    if (at) { c.beginPath(); c.arc(...at, 5, 0, 7); c.fill(); }
    laser.frame = trail.length ? requestAnimationFrame(drawLaser) : 0; // idle when nothing is fading
  }

  function startErase(e) {
    const gone = new Set();
    const before = items;
    let last = [e.clientX, e.clientY];
    const hit = (ev) => {
      // Check the whole way from the last position, so a quick swipe skips nothing.
      const [x0, y0] = last, dx = ev.clientX - x0, dy = ev.clientY - y0;
      last = [ev.clientX, ev.clientY];
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 6));
      const o = marks?.svg.getBoundingClientRect();
      const fresh = new Set();
      for (let i = 1; i <= steps; i++) {
        const x = x0 + dx * i / steps, y = y0 + dy * i / steps;
        for (const [id, { outline, w }] of drawn) {
          if (strokeHit(outline, x - o.left, y - o.top, w / 2 + 6)) fresh.add(id);
        }
        const t = textAt(x, y);
        if (t) fresh.add(t.id);
      }
      if (!fresh.size) return;
      fresh.forEach((id) => gone.add(id));
      items = items.filter((i) => !gone.has(i.id));
      refresh();
    };
    hit(e);
    track(e, hit, () => {
      if (!gone.size) return;
      const after = items;
      items = before;
      commit(after); // one drag is one undo step
      if (before.some((i) => gone.has(i.id) && i.note)) toast('Erased a highlight that had a note.', 'Undo', undo);
    });
  }

  function strokeHit(pts, x, y, max) {
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], dx = pts[i][0] - ax, dy = pts[i][1] - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(ax + t * dx - x, ay + t * dy - y) <= max) return true;
    }
    return false;
  }

  function track(e, move, end) {
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    chromeUi.wrap.classList.add('busy'); // keeps the options out of the way
    const stop = (ev) => {
      chromeUi.wrap.classList.remove('busy');
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', stop);
      target.removeEventListener('pointercancel', stop);
      end(ev.type === 'pointercancel');
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', stop);
    target.addEventListener('pointercancel', stop);
  }

  // ---------------------------------------------------------------- text highlights

  const editable = (n) => {
    const el = n?.nodeType === 1 ? n : n?.parentElement;
    return !!el && (el.isContentEditable || !!el.closest('input, textarea, select'));
  };

  function selectedRange() {
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return null;
    const r = sel.getRangeAt(0);
    if (!document.body.contains(r.commonAncestorContainer) || editable(r.commonAncestorContainer) || editable(document.activeElement)) return null;
    return strip(sel.toString()) ? r : null;
  }

  /** Highlights the current selection and returns the highlight, or null. */
  function highlightSelection(color) {
    checkUrl();
    const range = selectedRange();
    if (!range) return null;
    index = null; // the page may have changed while nothing was being watched
    const idx = getIndex();
    const span = idx.span(range);
    if (!span) return null;
    const [a, b] = span;
    const quote = getSelection().toString().trim();
    getSelection().removeAllRanges();
    closeBar();

    const covered = [];
    for (const item of items) {
      const p = item.type === 'text' && placed.get(item.id);
      const q = p && idx.span(p.range);
      if (!q) continue;
      if (q[0] === a && q[1] === b) { // same words again: just change the colour
        if (item.color !== color) patch(item.id, { color });
        return items.find((i) => i.id === item.id);
      }
      if (q[0] <= a && q[1] >= b && item.color === color) return item; // already inside one
      if (q[0] >= a && q[1] <= b && !item.note) covered.push(item.id);
    }
    const item = { id: newId(), type: 'text', color, quote, note: '', created: Date.now(), anchor: idx.describe(a, b) };
    commit([...items.filter((i) => !covered.includes(i.id)), item]);
    return item;
  }

  function addNote() {
    const item = highlightSelection(lastHighlight);
    if (item) openCard(item, true);
  }

  function rectsOf(item) {
    const p = placed.get(item.id);
    return p ? [...p.range.getClientRects()].filter((r) => r.width) : [];
  }

  function textAt(x, y) {
    for (let i = items.length - 1; i >= 0; i--) {
      const p = items[i].type === 'text' && placed.get(items[i].id);
      if (!p) continue;
      const b = p.range.getBoundingClientRect();
      if (x < b.left - 2 || x > b.right + 8 || y < b.top - 5 || y > b.bottom + 2) continue;
      const rects = rectsOf(items[i]);
      if (rects.some((r) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top && y <= r.bottom)) return items[i];
      const last = rects.at(-1); // the note dot
      if (items[i].note && last && Math.hypot(x - last.right - 1, y - last.top - 1) < 8) return items[i];
    }
    return null;
  }

  function showBar() {
    closeBar();
    const r = selectedRange();
    if (!r) return;
    const rects = r.getClientRects();
    const rect = rects.length ? rects[0] : r.getBoundingClientRect();
    bar = mount(h('div', { class: 'box bar', role: 'toolbar', 'aria-label': 'Highlight selection' },
      swatches(MARKER, null, (c) => { lastHighlight = c; highlightSelection(c); }),
      h('div', { class: 'sep' }),
      h('button', { class: 'text', onclick: addNote }, icon('note'), 'Add note')));
    near(bar, rect);
  }
  function closeBar() { bar?.remove(); bar = null; }

  // ---------------------------------------------------------------- note card

  let hoverTimer = 0, hoverId = null;

  function openCard(item, edit, at) {
    if (card?.item.id === item.id && card.edit === edit) return;
    closeCard();
    clearTimeout(hoverTimer);
    hoverId = edit ? null : item.id;
    const el = h('div', { class: 'box card', role: 'dialog', 'aria-label': 'Note' });
    card = { el, item, edit, at, area: null };
    if (edit) {
      const area = card.area = h('textarea', {
        placeholder: 'Write a note. It shows when you hover over this highlight.', value: item.note, 'aria-label': 'Note',
        onkeydown: (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) closeCard(); },
        onblur: () => saveNote(),
      });
      const row = h('div', { class: 'row' });
      const drawRow = () => row.replaceChildren(
        swatches(MARKER, items.find((i) => i.id === item.id)?.color, (c) => { lastHighlight = c; saveNote(); patch(item.id, { color: c }); drawRow(); }),
        h('div', { class: 'row' },
          button('trash', 'Delete highlight', () => {
            const hadNote = !!area.value.trim();
            closeCard();
            removeItems([item.id]);
            if (hadNote) toast('Deleted the highlight and its note.', 'Undo', undo);
          }),
          h('button', { class: 'go', onclick: () => closeCard() }, 'Done')));
      drawRow();
      el.append(area, row);
    } else {
      el.append(
        h('div', { class: item.note ? 'body' : 'body dim' }, item.note || 'No note yet.'),
        h('div', { class: 'row' }, h('span'), h('button', { class: 'text', onclick: () => openCard(item, true, at) }, item.note ? 'Edit' : 'Add note')));
    }
    mount(el);
    placeCard();
    card.area?.focus({ preventScroll: true });
  }

  function placeCard() {
    if (!card) return;
    const rects = rectsOf(card.item);
    if (!rects.length) return;
    const { at } = card;
    const r = (at != null && rects[at]) || rects.at(-1);
    near(card.el, r);
  }

  function saveNote() {
    if (!card?.area) return;
    const note = card.area.value.trim();
    const now = items.find((i) => i.id === card.item.id);
    if (now && now.note !== note) patch(now.id, { note });
  }

  function closeCard(discard) {
    if (!card) return;
    if (!discard) saveNote();
    const { el } = card;
    card = null; // first, so the blur caused by removing it is ignored
    el.remove();
  }

  const lineAt = (item, x, y) => {
    const i = rectsOf(item).findIndex((r) => x >= r.left - 1 && x <= r.right + 8 && y >= r.top - 5 && y <= r.bottom + 2);
    return i < 0 ? null : i;
  };

  let moveQueued = null;
  function onMove(e) {
    if (!items.length || e.buttons || ink || card?.edit) return;
    if (moveQueued) { moveQueued = e; return; }
    moveQueued = e;
    requestAnimationFrame(() => {
      const ev = moveQueued;
      moveQueued = null;
      if (card?.edit || ink) return;
      if (inUi(ev)) { if (card) { clearTimeout(hoverTimer); hoverId = card.item.id; } return; }
      const x = ev.clientX, y = ev.clientY;
      const hit = textAt(x, y);
      // Clicking a highlighted link follows it, so those get the card on hover.
      const item = hit && (hit.note || ev.target.closest?.('a[href]')) ? hit : null;
      if ((item?.id ?? null) === hoverId) return;
      hoverId = item?.id ?? null;
      clearTimeout(hoverTimer);
      if (item) hoverTimer = setTimeout(() => openCard(item, false, lineAt(item, x, y)), item.note ? 120 : 500);
      else if (card) hoverTimer = setTimeout(() => closeCard(), 280);
    });
  }

  function onClick(e) {
    if (inUi(e) || e.button !== 0 || e.defaultPrevented) return;
    if (!items.length || !getSelection().isCollapsed) return;
    if (e.target.closest?.('a[href], button, input, textarea, select, summary, label, [role=button]')) return;
    const item = textAt(e.clientX, e.clientY);
    if (item) openCard(item, true, lineAt(item, e.clientX, e.clientY));
  }

  // ---------------------------------------------------------------- list of notes

  function togglePanel() { if (panel) closePanel(); else { panel = mount(h('div', { class: 'box panel', role: 'dialog', 'aria-label': 'On this page' })); renderPanel(); } syncDock(); }
  function closePanel() { panel?.remove(); panel = null; }

  const inOrder = () => {
    const top = (i) => placed.get(i.id)?.range?.getBoundingClientRect() || { top: Infinity, left: 0 };
    return items.filter((i) => i.type === 'text').map((i) => [i, top(i)])
      .sort((p, q) => p[1].top - q[1].top || p[1].left - q[1].left).map((p) => p[0]);
  };

  function renderPanel() {
    const texts = inOrder();
    const drawings = items.length - texts.length;
    const scroll = panel.querySelector('.list')?.scrollTop || 0;
    const list = h('div', { class: 'list' },
      texts.map((item) => {
        const found = placed.has(item.id);
        return h('div', { class: 'entry' },
          h('button', { class: 'jump', onclick: () => found && jump(item) },
            h('div', { class: 'quote', style: { '--c': MARKER[item.color] } }, h('span', {}, item.quote)),
            item.note && h('p', {}, item.note),
            !found && h('p', { class: 'dim' }, 'This passage is not on the page right now.')),
          button('trash', 'Delete highlight', () => {
            removeItems([item.id]);
            toast(item.note ? 'Deleted the highlight and its note.' : 'Deleted the highlight.', 'Undo', undo);
          }));
      }),
      !texts.length && h('p', { class: 'empty' }, 'Select some text to highlight it or add a note. Everything you mark is listed here.'));
    panel.replaceChildren(...[
      h('header', {}, h('h2', {}, 'On this page'),
        texts.length ? h('button', { class: 'text', onclick: copyAll }, 'Copy all') : null),
      list,
      h('footer', {},
        drawings ? h('span', { class: 'dim' }, drawings === 1 ? '1 drawing' : drawings + ' drawings') : null,
        h('label', {}, h('input', { type: 'checkbox', checked: !site.barOff, onchange: (e) => saveSite({ barOff: !e.target.checked }) }),
          'Show colours when I select text on this site'),
        items.length ? h('button', { class: 'clear', onclick: () => { commit([]); toast('Cleared this page.', 'Undo', undo); } }, 'Clear this page') : null),
    ]);
    list.scrollTop = scroll;
  }

  async function copyAll() {
    const text = [`# ${document.title}`, location.href, '',
      ...inOrder().flatMap((i) => ['> ' + i.quote.replace(/\s*\n\s*/g, '\n> '), ...(i.note ? ['', i.note] : []), ''])].join('\n');
    try { await navigator.clipboard.writeText(text); toast('Copied your highlights and notes.'); }
    catch { toast('Chrome did not allow copying on this page.'); }
  }

  let flashTimer = 0;
  function jump(item) {
    const p = placed.get(item.id);
    if (!p) return;
    const el = p.range.startContainer.parentElement;
    el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const hl = new Highlight(p.range);
    hl.priority = 1e6;
    CSS.highlights.set('mg-flash', hl);
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => CSS.highlights.delete('mg-flash'), 1400);
  }

  // ---------------------------------------------------------------- keeping up with the page

  let observer = null, sizes = null, settleTimer = 0, lastSettle = 0, frame = 0;

  const relayout = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; layout(); placeCard(); }); };

  function watch() {
    if (observer) return;
    observer = new MutationObserver((list) => {
      if (list.every((m) => m.target === document.documentElement && [...m.addedNodes, ...m.removedNodes].every((n) => n.localName === 'marginalia-ui')) && (!marks || marks.el.isConnected)) return;
      index = null;
      if (settleTimer) return;
      settleTimer = setTimeout(settle, Math.max(150, 1200 - (Date.now() - lastSettle)));
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    sizes = new ResizeObserver(relayout);
    sizes.observe(document.body);
  }

  function settle() {
    settleTimer = 0;
    lastSettle = Date.now();
    if (stopped || !document.body) return;
    if (chromeUi && !chromeUi.el.isConnected) document.documentElement.append(chromeUi.el);
    if (!items.length) return;
    placeAll();
    paintHighlights();
    layout();
  }

  /** Single-page sites change article without reloading. */
  function checkUrl() {
    const key = keyFor(location.href);
    if (key === pageKey) return;
    closeCard(); // saves an open note under the old page
    pageKey = key;
    items = [];
    undoStack = [];
    placed.clear();
    index = null;
    refresh();
    loadPage();
  }

  // ---------------------------------------------------------------- events

  const listeners = new AbortController();
  const on = (target, type, fn, opts = {}) => target.addEventListener(type, fn, { signal: listeners.signal, ...opts });

  function afterSelect(e) {
    if (inUi(e)) return;
    setTimeout(() => {
      if (stopped || ink) return;
      if (!selectedRange()) return closeBar();
      if (tool === 'highlight') highlightSelection(colours.highlight);
      else if (!site.barOff) showBar();
    });
  }

  on(document, 'mouseup', afterSelect, { capture: true });
  on(document, 'keyup', (e) => { if (e.shiftKey && /^(Arrow|Home|End|Page)/.test(e.key)) afterSelect(e); }, { capture: true });
  on(document, 'mousedown', (e) => { if (!inUi(e)) { closeBar(); closeCard(); } }, { capture: true });
  on(document, 'selectionchange', () => { if (bar && getSelection().isCollapsed) closeBar(); });
  on(document, 'mousemove', onMove, { passive: true });
  on(document, 'click', onClick);
  on(document, 'scroll', (e) => {
    closeBar();
    if (card) placeCard();
    if (e.target !== document && items.length) relayout(); // an inner scrolling area moved
  }, { capture: true, passive: true });
  on(window, 'resize', () => { closeBar(); if (flyout) syncDock(); if (items.length) relayout(); });
  on(document, 'load', () => { if (items.length) relayout(); }, { capture: true }); // late pictures
  on(document, 'keydown', (e) => {
    if (e.key === 'Escape') {
      if (card) closeCard();
      else if (bar) closeBar();
      else if (selected) select(null);
      else if (tool) setTool(null);
      else if (panel) { closePanel(); syncDock(); }
      else return;
      e.stopPropagation();
      e.preventDefault();
    } else if (selected && !card && (e.key === 'Delete' || e.key === 'Backspace') && !editable(e.target)) {
      e.preventDefault();
      e.stopPropagation();
      removeItems([selected]);
    } else if (tool && !card && (e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !editable(e.target)) {
      e.preventDefault();
      e.stopPropagation();
      undo();
    }
  }, { capture: true });
  on(window, 'pagehide', () => closeCard());

  function onMessage(msg) {
    if (!document.body) return;
    if (msg.type === 'dock') toggleDock();
    else if (msg.type === 'dark') toggleDark();
    else if (msg.type === 'highlight') { if (!highlightSelection(lastHighlight)) toast('Select some text first, then highlight it.'); }
    else if (msg.type === 'note') { if (selectedRange()) addNote(); else toast('Select some text first, then add a note.'); }
  }
  chrome.runtime.onMessage.addListener(onMessage);
  chrome.storage.onChanged.addListener(onStorage);
  const urlTimer = setInterval(checkUrl, 700);

  on(document, 'marginalia:stop', () => {
    stopped = true;
    listeners.abort();
    observer?.disconnect();
    sizes?.disconnect();
    clearInterval(urlTimer);
    for (const c of [...Object.keys(MARKER), 'flash']) CSS.highlights.delete('mg-' + c);
  });

  // ---------------------------------------------------------------- start

  const when = (ok, target, type) => ok ? Promise.resolve() : new Promise((r) => target.addEventListener(type, r, { once: true }));

  (async () => {
    site = await dark.ready;
    await when(document.readyState !== 'loading', document, 'DOMContentLoaded');
    dark.apply();
    // Wait for the site's own start-up before adding anything next to <body>,
    // but not for slow pictures or ads.
    await Promise.race([when(document.readyState === 'complete', window, 'load'), new Promise((r) => setTimeout(r, 2500))]);
    dark.apply();
    await loadPage();
    document.fonts?.ready.then(relayout);
    syncDock();
  })();
})();
