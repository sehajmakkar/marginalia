// Regenerates docs/images from the live article. Run: npm run screenshots
import { fileURLToPath } from 'node:url';
import { launch, openPage, sleep, ARTICLE } from '../tests/harness.mjs';

const out = (name) => fileURLToPath(new URL(`../docs/images/${name}.png`, import.meta.url));
const browser = await launch();
const page = await openPage(browser, ARTICLE, { width: 1200, height: 760, scale: 2 });
const command = (type) => browser.command(type, 'building-effective-agents');

await page.rejectCookies();

const paragraph = `[...document.querySelectorAll('article p')].find((p) => p.textContent.startsWith('When building applications with LLMs'))`;
await page.run(`${paragraph}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
await sleep(900);
const [x, y, w, h] = await page.run(`(() => { const r = ${paragraph}.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`);
const around = (top, height) => ({ x: x - 60, y: y + top, width: w + 120, height });
const away = () => page.move(x - 100, y - 160);

await page.selectWords('simplest solution possible');
await page.screenshot(out('select'), around(-70, 250));
await page.tap('yellow');
await page.selectWords('latency and cost');
await page.tap('Add note');
await page.type('Same tradeoff we hit with the search agent. Measure before adding steps.');
await page.screenshot(out('note-edit'), around(0, 330));
await page.tap('Done');
await page.selectWords('optimizing single LLM calls');
await page.tap('green');
await away(); await sleep(500);
const [note] = await page.words('latency and cost');
await page.move(note[0] + 20, note[1]); await sleep(60);
await page.move(note[0] + 24, note[1]); await sleep(500);
await page.screenshot(out('note-hover'), around(0, 270));
await away(); await sleep(600);

await command('dock');
await page.tap('Shapes');
await page.tap('Box');
await page.drag([[x - 12, y - 8], [x + 200, y + 60], [x + w + 12, y + h + 8]]);
await page.tap('Arrow');
await page.tap('blue');
await page.drag([[x - 150, y + 110], [x - 100, y + 90], [x - 20, y + 60]]);
await page.tap('Draw');
await page.tap('red');
const [a, b] = await page.words('predictability');
await page.drag([[a[0], a[1] + 12], [(a[0] + b[0]) / 2, a[1] + 14], [b[0], b[1] + 11]]);
await page.tap('Move');
await page.click(x - 85, y + 85);
await page.screenshot(out('shapes'));
await page.key('Escape');
await page.key('Escape');
await page.move(note[0] + 20, note[1]); await sleep(60);
await page.move(note[0] + 24, note[1]); await sleep(500);
await page.screenshot(out('hero'));
await away(); await sleep(600);

await page.tap('Laser');
const loop = (t) => [x + w / 2 + 130 * Math.cos(t), y + h + 70 + 34 * Math.sin(t)];
await page.press(loop(-2));
for (let t = -2; t < 4; t += 0.1) { await page.dragTo(loop(t)); await sleep(6); }
await page.screenshot(out('laser'), around(60, 330));
await page.release(loop(4));
await page.key('Escape');

await page.tap('Dark mode'); await away(); await sleep(400);
await page.screenshot(out('dark'));
await page.tap('Turn off dark mode');
await page.tap('Highlights and notes'); await away(); await sleep(300);
await page.screenshot(out('list'));

console.log(page.errors.length ? page.errors : 'done');
await browser.close();
