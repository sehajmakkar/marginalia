// Dark mode. Runs before the page paints so a remembered site does not flash white.
(() => {
  const root = document.documentElement;
  const siteKey = 'site:' + (location.hostname || 'file');
  const ATTR = 'data-marginalia-dark';

  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 })
    .getContext('2d', { willReadFrequently: true });
  /** Any CSS colour -> [r, g, b, a], each 0..255. */
  function rgba(color) {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    return ctx.getImageData(0, 0, 1, 1).data;
  }
  const opaque = (el) => {
    const c = rgba(getComputedStyle(el).backgroundColor);
    return c[3] > 128 ? c : null;
  };
  const isDark = (c) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722 < 100;

  /** What the browser paints behind everything, measured without our own style. */
  function canvasColour() {
    const on = root.hasAttribute(ATTR);
    if (on) root.removeAttribute(ATTR);
    const c = opaque(root) || (document.body && opaque(document.body));
    const scheme = getComputedStyle(root).colorScheme;
    const darkDefault = /dark/.test(scheme) && (!/light/.test(scheme) || matchMedia('(prefers-color-scheme: dark)').matches);
    if (on) root.setAttribute(ATTR, '');
    return c || (darkDefault ? [18, 18, 18, 255] : [255, 255, 255, 255]);
  }

  /** Does the page look dark by itself? Samples what is behind the content. */
  function nativeDark() {
    const base = canvasColour();
    let dark = 0, total = 0;
    for (const fy of [0.3, 0.5, 0.7, 0.9]) {
      let el = document.elementsFromPoint(innerWidth / 2, innerHeight * fy)
        .find((e) => !e.localName.startsWith('marginalia-'));
      let c = null;
      while (el && el !== root && !(c = opaque(el))) el = el.parentElement;
      total++;
      if (isDark(c || base)) dark++;
    }
    return dark > total / 2;
  }

  const dark = {
    siteKey,
    wanted: false,
    native: false,
    get on() { return root.hasAttribute(ATTR); },
    apply() {
      if (document.body) {
        this.native = nativeDark();
        root.toggleAttribute('data-marginalia-native-dark', this.native);
        const [r, g, b] = canvasColour();
        root.style.setProperty('--marginalia-canvas', `rgb(${r}, ${g}, ${b})`);
      }
      root.toggleAttribute(ATTR, this.wanted && !this.native);
      if (!this.on) root.style.removeProperty('--marginalia-canvas');
    },
    off() {
      root.removeAttribute(ATTR);
      root.removeAttribute('data-marginalia-native-dark');
      root.style.removeProperty('--marginalia-canvas');
    },
  };
  MG.dark = dark;

  dark.ready = chrome.storage.local.get(siteKey).then((got) => {
    const site = got[siteKey] || {};
    dark.wanted = !!site.dark;
    if (dark.wanted) dark.apply();
    return site;
  });
})();
