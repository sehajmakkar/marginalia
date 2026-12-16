// Small local pages that behave like awkward real ones.
import http from 'node:http';

const paragraph = (id, n) => `<p id="${id}${n}">Paragraph ${n} talks about widgets and how the number ${n} changes everything for
  <a href="/other">a linked phrase</a> in a longer sentence that wraps over lines so there is something to select here.</p>`;
const paragraphs = (id) => [1, 2, 3, 4, 5, 6].map((n) => paragraph(id, n)).join('');

const PAGES = {
  '/dark': { css: 'body { background: #111; color: #eee }' },
  '/inner': { css: 'html, body { height: 100%; margin: 0; overflow: hidden } main { display: block; height: 400px; overflow: auto }', body: paragraphs('p') + paragraphs('q') },
  '/strict': { csp: "default-src 'none'; require-trusted-types-for 'script'" },
};

export const start = () => new Promise((resolve) => {
  const server = http.createServer((req, res) => {
    const { css = '', body = paragraphs('p'), csp } = PAGES[new URL(req.url, 'http://x').pathname] || {};
    res.setHeader('content-type', 'text/html');
    if (csp) res.setHeader('content-security-policy', csp);
    const base = 'body { font: 18px/1.6 Georgia, serif; width: 600px; margin: 60px auto }';
    res.end(`<!doctype html><title>Test page</title>${csp ? '' : `<style>${base} ${css}</style>`}<main id="m">${body}</main>`);
  }).listen(0, 'localhost', () => resolve({ url: `http://localhost:${server.address().port}`, close: () => server.close() }));
});
