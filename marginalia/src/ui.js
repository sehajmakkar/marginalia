// Interface pieces. Everything lives in closed shadow roots attached to <html>,
// outside <body>, so page styles and page scripts do not collide with it.
(() => {
  const SVG = 'http://www.w3.org/2000/svg';

  const ICONS = {
    highlight: 'M7 15 12 4l5 11M8.8 11h6.4M4 20h16',
    pencil: 'M4 20l1.2-4.4L16.6 4.2a1.6 1.6 0 0 1 2.3 0l.9.9a1.6 1.6 0 0 1 0 2.3L8.4 18.8zM14.5 6.3l3.2 3.2',
    marker: 'M8.5 12.5 17 4l4 4-8.5 8.5zM8.5 12.5 7 15.5l2.5 2.5 3-1.5M7.5 16.5 5 19h4M3 21.5h18',
    eraser: 'M8.5 20 3.6 15.100a1.500 1.500 0 0 1 0-2.100L12.500 4.100a1.500 1.500 0 0 1 2.100 0l5.300 5.300a1.500 1.500 0 0 1 0 2.100L11.500 20zM8 8.600l7.400 7.400M8.500 20H20',
    rect: 'M6 5h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
    ellipse: 'M12 5c5 0 9 3.100 9 7s-4 7-9 7-9-3.100-9-7 4-7 9-7z',
    arrow: 'M4.500 19.500 19 5M10 5h9v9',
    line: 'M5 19 19 5',
    move: 'M6 4l13 7.500-5.800 1.500L10.500 19z',
    laser: 'M3.500 19.500c1.500-5 4-6 5.500-3.500s4 1.500 5-3M17 5a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7M17 8.500h.01',
    undo: 'M8 5 4 9l4 4M4 9h10.500a5 5 0 0 1 0 10H9',
    moon: 'M20 14.200A8 8 0 1 1 9.800 4 6.400 6.400 0 0 0 20 14.200z',
    sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400',
    list: 'M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01',
    close: 'M6 6l12 12M18 6 6 18',
    note: 'M5 4h14v10l-5 5H5zM14 19v-5h5M8.500 8.500h7M8.500 12h3',
    trash: 'M4.500 7h15M9.500 7V4.500h5V7M6.500 7l1 12.500h9l1-12.500M10 10.500v5.500M14 10.500v5.500',
  };

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; margin: 0; }
    .ui {
      --bg: #fff; --fg: #22221f; --dim: #6b6a65; --line: #deddd8; --hover: #f0efeb; --on: #22221f; --on-fg: #fff;
      font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--fg);
    }
    .ui.dark { --bg: #2a2a28; --fg: #efeeea; --dim: #aaa9a3; --line: #454542; --hover: #3a3a37; --on: #efeeea; --on-fg: #22221f; }
    [hidden] { display: none !important; }
    button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; border-radius: 6px; }
    button:focus-visible, textarea:focus-visible, input:focus-visible { outline: 2px solid #2f7de1; outline-offset: 1px; }
    svg.i { width: 20px; height: 20px; display: block; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
    .box { position: fixed; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; box-shadow: 0 4px 18px rgba(0,0,0,.14); }

    .ink { position: fixed; inset: 0; cursor: crosshair; touch-action: none; }
    .ink.eraser { cursor: cell; }
    .ink.move { cursor: default; }
    .ink.laser { cursor: none; }
    .ink canvas { width: 100%; height: 100%; display: block; }

    .dock { right: 14px; top: 50%; transform: translateY(-50%); padding: 5px; display: flex; flex-direction: column; align-items: center; gap: 2px; max-height: 96vh; overflow-y: auto; scrollbar-width: none; }
    .tool { width: 34px; height: 34px; display: grid; place-items: center; flex: none; }
    .tool:hover { background: var(--hover); }
    .tool[aria-pressed=true] { background: var(--on); color: var(--on-fg); }
    .tool:disabled { opacity: .35; cursor: default; background: none; }
    .more { position: relative; }
    .more::after { content: ""; position: absolute; right: 4px; bottom: 4px; border: 2.5px solid; border-color: transparent currentColor currentColor transparent; opacity: .55; }
    .flyout { right: 70px; }
    .busy .flyout { opacity: 0; pointer-events: none; }
    .sep { width: 22px; height: 1px; background: var(--line); margin: 4px 0; flex: none; }
    .swatches { display: flex; gap: 2px; align-items: center; }
    .swatch { width: 26px; height: 26px; display: grid; place-items: center; border-radius: 50%; flex: none; }
    .swatch::before { content: ""; width: 17px; height: 17px; border-radius: 50%; background: var(--c); box-shadow: inset 0 0 0 1px rgba(0,0,0,.18); }
    .swatch:hover::before { transform: scale(1.12); }
    .swatch[aria-pressed=true] { box-shadow: inset 0 0 0 2px var(--fg); }

    .bar { display: flex; align-items: center; padding: 4px; gap: 2px; }
    .bar .sep { width: 1px; height: 20px; margin: 0 4px; }
    .text { display: flex; align-items: center; gap: 6px; padding: 5px 9px; white-space: nowrap; }
    .text:hover { background: var(--hover); }
    .text svg { width: 17px; height: 17px; }

    .card { width: 290px; padding: 10px; }
    .card .body { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 220px; overflow-y: auto; padding: 2px 4px 6px; }
    .card textarea { width: 100%; min-height: 84px; max-height: 260px; resize: vertical; font: inherit; color: inherit; background: transparent; border: 1px solid var(--line); border-radius: 6px; padding: 7px 9px; display: block; margin-bottom: 8px; }
    .card textarea::placeholder { color: var(--dim); }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .row .tool { width: 30px; height: 30px; }
    .row .tool svg { width: 17px; height: 17px; }
    .go { background: var(--on); color: var(--on-fg); padding: 4px 11px; }

    .panel { right: 72px; top: 50%; transform: translateY(-50%); width: 330px; max-width: calc(100vw - 90px); max-height: min(620px, 86vh); display: flex; flex-direction: column; }
    .panel header { display: flex; align-items: center; justify-content: space-between; padding: 10px 10px 8px 14px; border-bottom: 1px solid var(--line); }
    .panel h2 { font-size: 14px; font-weight: 600; }
    .list { overflow-y: auto; padding: 6px; flex: 1; }
    .entry { display: flex; align-items: flex-start; border-radius: 6px; }
    .entry:hover, .entry:focus-within { background: var(--hover); }
    .entry .jump { flex: 1; min-width: 0; text-align: left; padding: 8px; }
    .entry .tool { width: 28px; height: 28px; margin: 5px 4px 0 0; color: var(--dim); opacity: 0; }
    .entry:hover .tool, .entry .tool:focus-visible { opacity: 1; }
    .entry .tool svg { width: 16px; height: 16px; }
    .quote { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
    .quote span { background: var(--c); color: #1c1c1a; padding: 1px 2px; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
    .entry p { margin-top: 5px; white-space: pre-wrap; overflow-wrap: anywhere; }
    .dim { color: var(--dim); font-size: 13px; }
    .empty { padding: 14px 10px 18px; color: var(--dim); }
    .panel footer { border-top: 1px solid var(--line); padding: 8px 8px 8px 14px; display: flex; flex-direction: column; gap: 4px; }
    .panel label { display: flex; gap: 8px; align-items: center; cursor: pointer; font-size: 13px; }
    .panel .clear { align-self: flex-start; margin-left: -8px; padding: 4px 8px; font-size: 13px; color: #b3261e; }
    .ui.dark .clear { color: #ff9a92; }
    .clear:hover { background: var(--hover); }

    .toast { left: 50%; bottom: 24px; transform: translateX(-50%); padding: 6px 6px 6px 14px; display: flex; align-items: center; gap: 8px; max-width: 90vw; min-height: 42px; }
    .toast span { padding-right: 8px; }
    .toast button { font-weight: 600; padding: 4px 10px; }
    .toast button:hover { background: var(--hover); }
  `;

  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'style') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
      else if (k === 'class') el.className = v;
      else if (k in el && k !== 'list') el[k] = v;
      else el.setAttribute(k, v);
    }
    el.append(...kids.flat().filter((x) => x != null && x !== false));
    return el;
  }

  function s(tag, attrs = {}) {
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  }

  function icon(name) {
    const el = s('svg', { class: 'i', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    el.append(s('path', { d: ICONS[name] }));
    return el;
  }

  const button = (name, label, onclick, props = {}) =>
    h('button', { class: 'tool', title: label, 'aria-label': label, onclick, ...props }, icon(name));

  /** An element with a closed shadow root. The page cannot read what is inside. */
  function host(kind, css) {
    const el = document.createElement('marginalia-ui');
    el.setAttribute('data-part', kind);
    const set = (k, v) => el.style.setProperty(k, v, 'important');
    set('all', 'initial');
    set('z-index', kind === 'marks' ? '2147483000' : '2147483646');
    set('position', kind === 'marks' ? 'absolute' : 'fixed');
    set('top', '0'); set('left', '0'); set('width', '0'); set('height', '0');
    if (kind === 'marks') set('pointer-events', 'none');
    const shadow = el.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    shadow.adoptedStyleSheets = [sheet];
    return { el, shadow };
  }

  MG.ui = { h, s, icon, button, host, CSS, ICONS };
})();
