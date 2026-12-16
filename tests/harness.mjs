// Drives a real, installed Chrome over the DevTools pipe. No dependencies.
// Every run uses its own temporary profile, never your normal one.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const EXTENSION = fileURLToPath(new URL('../marginalia', import.meta.url));
export const ARTICLE = 'https://www.anthropic.com/research/building-effective-agents';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CHROME = process.env.CHROME_PATH || {
  darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  win32: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
}[process.platform] || 'google-chrome';

export const tempProfile = () => fs.mkdtempSync(path.join(os.tmpdir(), 'marginalia-'));

export function checker() {
  let failed = 0;
  return {
    ok(name, pass, detail = '') {
      if (!pass) failed++;
      console.log(pass ? 'ok  ' : 'FAIL', name, pass ? '' : JSON.stringify(detail));
    },
    finish() {
      console.log(failed ? `${failed} failed` : 'all passed');
      process.exitCode = failed ? 1 : 0;
    },
  };
}

/** Starts Chrome with the extension loaded. */
export async function launch(profile = tempProfile()) {
  const proc = spawn(CHROME, [
    '--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
    '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

  let nextId = 0, buffer = '';
  const waiting = new Map(), listeners = [];
  proc.stdio[4].on('data', (data) => {
    buffer += data;
    for (let end; (end = buffer.indexOf('\0')) >= 0; buffer = buffer.slice(end + 1)) {
      const msg = JSON.parse(buffer.slice(0, end));
      if (!msg.id) { listeners.forEach((f) => f(msg)); continue; }
      const { resolve, reject, method } = waiting.get(msg.id);
      waiting.delete(msg.id);
      if (msg.error) reject(new Error(`${method}: ${msg.error.message}`)); else resolve(msg.result);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++nextId;
    waiting.set(id, { resolve, reject, method });
    proc.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });

  const browser = {
    send,
    on: (f) => listeners.push(f),
    async loadExtension() {
      browser.extensionId = (await send('Extensions.loadUnpacked', { path: EXTENSION })).id;
      return browser.extensionId;
    },
    /** Sends a command the way the toolbar icon and keyboard shortcuts do. */
    async command(type, urlPart) {
      let worker;
      for (let i = 0; i < 30 && !worker; i++) {
        worker = (await send('Target.getTargets')).targetInfos
          .find((t) => t.type === 'service_worker' && t.url.includes(browser.extensionId));
        if (!worker) await sleep(100);
      }
      const { sessionId } = await send('Target.attachToTarget', { targetId: worker.targetId, flatten: true });
      const expression = `chrome.tabs.query({}).then((tabs) => tell(tabs.find((t) => t.url?.includes('${urlPart}')), '${type}'))`;
      await send('Runtime.evaluate', { expression, awaitPromise: true }, sessionId);
      await sleep(300);
    },
    async close() {
      const exited = new Promise((r) => proc.on('exit', r));
      await send('Browser.close').catch(() => {});
      await exited;
    },
  };
  await browser.loadExtension();
  return browser;
}

/** Opens a tab with helpers for real mouse and keyboard input. */
export async function openPage(browser, url, { width = 1280, height = 900, scale = 1 } = {}) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => browser.send(method, params, sessionId);

  const contexts = new Map(), errors = [];
  browser.on(({ method, params, sessionId: from }) => {
    if (from !== sessionId) return;
    if (method === 'Runtime.executionContextCreated') contexts.set(params.context.id, params.context);
    if (method === 'Runtime.executionContextsCleared') contexts.clear();
    if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text);
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') errors.push(params.args.map((a) => a.value || a.description || '').join(' '));
  });
  await send('Page.enable');
  await send('Runtime.enable');

  async function evaluate(expression, contextId) {
    const r = await send('Runtime.evaluate', { expression, contextId, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  const mouse = (type, [x, y], o = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'none', buttons: 0, clickCount: 0, modifiers: 0, ...o });

  const page = {
    send, errors,
    run: (expression) => evaluate(expression),
    /** Runs in the extension's isolated world, where chrome.* exists. */
    inExtension(expression) {
      const context = [...contexts.values()].filter((c) => c.origin === 'chrome-extension://' + browser.extensionId).at(-1);
      return evaluate(expression, context?.id);
    },
    async resize(w, h, s = scale) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s, mobile: false });
      await sleep(600);
    },
    async goto(to) {
      await send('Page.navigate', { url: to });
      for (let i = 0; i < 60; i++) {
        await sleep(250);
        if (await page.run('document.readyState').catch(() => '') === 'complete') break;
      }
      await sleep(1800);
    },
    async move(...at) { await mouse('mouseMoved', at); },
    async press(at) { await mouse('mouseMoved', at); await mouse('mousePressed', at, { button: 'left', buttons: 1, clickCount: 1 }); },
    async dragTo(at, modifiers = 0) { await mouse('mouseMoved', at, { button: 'left', buttons: 1, modifiers }); },
    async release(at, modifiers = 0) { await mouse('mouseReleased', at, { button: 'left', clickCount: 1, modifiers }); await sleep(200); },
    async click(...at) { await page.press(at); await page.release(at); },
    async drag(points, modifiers = 0) {
      await page.press(points[0]);
      for (const p of points.slice(1)) await page.dragTo(p, modifiers);
      await page.release(points.at(-1), modifiers);
    },
    type: (text) => send('Input.insertText', { text }),
    async key(key, { code = key, vk = 0, modifiers = 0 } = {}) {
      const event = { key, code, windowsVirtualKeyCode: vk, modifiers };
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...event });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
      await sleep(100);
    },
    /** `clip` is in viewport coordinates; Chrome wants document coordinates. */
    async screenshot(file, clip) {
      if (clip) clip = { ...clip, y: clip.y + await page.run('scrollY') };
      const { data } = await send('Page.captureScreenshot', { format: 'png', ...(clip && { clip: { scale: 1, ...clip } }) });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
    },
    /** Declines the article's cookie banner, which slides in late and would cover things. */
    async rejectCookies() {
      const find = `(() => { const b = [...document.querySelectorAll('button')].find((b) => /^reject\\s+all/i.test(b.textContent.trim()) && b.getBoundingClientRect().height); if (!b) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`;
      let seen = false;
      for (let i = 0; i < 20; i++) {
        const at = await page.run(find);
        if (at) { seen = true; await page.click(...at); } else if (seen) return;
        await sleep(400);
      }
      if (seen) throw new Error('the cookie banner would not close');
    },
    box: (selector) => page.run(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`),
    /** Points just inside the first and last character of some words in one text node. */
    words: (text) => page.run(`(() => {
      const walk = document.createTreeWalker(document.querySelector('article') || document.body, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const i = walk.currentNode.data.indexOf(${JSON.stringify(text)});
        if (i < 0) continue;
        const r = document.createRange();
        r.setStart(walk.currentNode, i); r.setEnd(walk.currentNode, i + ${text.length});
        const q = [...r.getClientRects()], a = q[0], b = q.at(-1);
        return [[a.left + 1, a.top + a.height / 2], [b.right - 1, b.top + b.height / 2]];
      }
      return null;
    })()`),
    async selectWords(text) {
      const [a, b] = await page.words(text);
      await page.drag([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], b]);
    },

    // --- Marginalia's own interface, inside its closed shadow roots ---
    inTools: (body) => page.inExtension(`(() => {
      const host = document.querySelector('marginalia-ui[data-part=tools]');
      if (!host) return null;
      const root = chrome.dom.openOrClosedShadowRoot(host);
      ${body}
    })()`),
    async button(label) {
      const at = await page.inTools(`
        const b = [...root.querySelectorAll('button, input, textarea')].find((b) => (b.getAttribute('aria-label') || b.textContent).startsWith(${JSON.stringify(label)}));
        if (!b) return null;
        const r = b.getBoundingClientRect();
        return [r.x + r.width / 2, r.y + r.height / 2];`);
      if (!at) throw new Error('no button: ' + label);
      return at;
    },
    async tap(label) { await page.click(...await page.button(label)); },
    toolsText: async () => (await page.inTools(`return root.querySelector('.ui').innerText;`)) || '',
    stored: () => page.inExtension('chrome.storage.local.get(null)'),
    async marks(key) {
      const all = Object.entries(await page.stored());
      return all.find(([k]) => (key ? k === key : k.startsWith('page:')))?.[1].items || [];
    },
    /** Every drawing as [x, y in the document, width, height]. */
    drawings: () => page.inExtension(`(() => {
      const host = document.querySelector('marginalia-ui[data-part=marks]');
      if (!host) return [];
      return [...chrome.dom.openOrClosedShadowRoot(host).querySelectorAll('path')].map((p) => {
        const r = p.getBoundingClientRect();
        return [r.x, r.y + scrollY, r.width, r.height].map(Math.round);
      });
    })()`),
    highlighted: () => page.inExtension('[...CSS.highlights.values()].flatMap((h) => [...h].map((r) => r.toString()))'),
  };
  await page.resize(width, height);
  if (url) await page.goto(url);
  return page;
}
