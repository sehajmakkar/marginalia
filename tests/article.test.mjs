// Shapes, the laser and a full browser restart on a real article. Needs a connection.
import { launch, openPage, checker, sleep, tempProfile, ARTICLE } from './harness.mjs';

const { ok, finish } = checker();
const profile = tempProfile();
let browser = await launch(profile);
let page = await openPage(browser, ARTICLE);
const PARAGRAPH = `[...document.querySelectorAll('article p')].find((p) => p.textContent.startsWith('When building applications with LLMs'))`;
const centre = async () => {
  await page.run(`${PARAGRAPH}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await sleep(700);
  return page.run(`(() => { const r = ${PARAGRAPH}.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`);
};
const near = (a, b, within = 5) => Math.abs(a - b) <= within;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

ok('the article loads without errors', !page.errors.length, page.errors);
await page.rejectCookies();
const [x, y, w, h] = await centre();
await page.selectWords('latency and cost');
await page.tap('Add note');
await page.type('Kept across restarts');
await page.tap('Done');

// Shapes
await browser.command('dock', 'building-effective-agents');
await page.tap('Shapes');
await page.tap('Box');
await page.drag([[x - 12, y - 8], [x + 200, y + 60], [x + w + 12, y + h + 8]]);
let d = await page.drawings();
ok('box', d.length === 1 && near(d[0][2], w + 24) && near(d[0][3], h + 16), d);
await page.drag([[x + w + 12, y + h + 8], [x + w + 20, y + h + 12], [x + w + 32, y + h + 18]]);
d = await page.drawings();
ok('dragging a corner resizes it', d.length === 1 && near(d[0][2], w + 44) && near(d[0][3], h + 26), d);
await page.tap('Ellipse');
await page.drag([[x + 395, y - 2], [x + 450, y + 15], [x + 520, y + 27]]);
await page.tap('Arrow');
await page.tap('blue');
await page.drag([[x - 140, y + 70], [x - 100, y + 50], [x - 16, y + 20]]);
await page.tap('Line');
await page.drag([[x + 2, y + h - 2], [x + 100, y + h + 10], [x + 300, y + h + 6]], 8);
d = await page.drawings();
ok('Shift snaps a line flat', d.length === 4 && d[3][3] <= 6, d);

// Select, move, recolour, delete
await page.tap('Move');
const before = d;
await page.drag([[x - 80, y + 45], [x - 90, y + 70], [x - 100, y + 105]]);
d = await page.drawings();
ok('dragging moves an arrow', near(d[2][0], before[2][0] - 20) && near(d[2][1], before[2][1] + 60), [before[2], d[2]]);
await page.tap('green');
ok('a selected shape can be recoloured', (await page.marks()).find((i) => i.tool === 'arrow').color === 'green');
await page.key('Delete');
ok('Delete removes it', !(await page.marks()).some((i) => i.tool === 'arrow'));
for (let i = 0; i < 3; i++) await page.tap('Undo');
ok('undo steps back through all of that', same(await page.drawings(), before));
await page.tap('Eraser');
await page.drag([[x + w / 2, y - 30], [x + w / 2, y - 5]]);
ok('the eraser takes a box by its edge', !(await page.marks()).some((i) => i.tool === 'rect'));
await page.tap('Undo');

// Laser
await page.tap('Laser');
const saved = await page.marks();
const loop = (t) => [x + 300 + 110 * Math.cos(t), y + 70 + 45 * Math.sin(t)];
const lit = () => page.inTools(`
  const c = root.querySelector('canvas'), { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  let n = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]) n++;
  return n;`);
await page.press(loop(0));
for (let t = 0; t < 6; t += 0.15) await page.dragTo(loop(t));
await sleep(60);
const bright = await lit();
await page.release(loop(6));
await sleep(1700);
const faded = await lit();
ok('the laser trail fades to a dot', bright > faded * 4 && faded > 50, [bright, faded]);
ok('the laser saves nothing', same(await page.marks(), saved));
await page.key('Escape');
ok('Escape puts the laser away', await page.inTools(`return !root.querySelector('.ink');`));

// Close Chrome completely, then come back
const last = await page.drawings();
ok('no page errors', !page.errors.length, page.errors);
await browser.close();
await sleep(400);
browser = await launch(profile);
page = await openPage(browser, ARTICLE);
ok('drawings are identical after a restart', same(await page.drawings(), last), [await page.drawings(), last]);
ok('the highlight and its note are back', same(await page.highlighted(), ['latency and cost']) && (await page.marks()).some((i) => i.note === 'Kept across restarts'));
await page.resize(820, 600);
await sleep(400);
const [X, , W, H] = await centre();
d = await page.drawings();
ok('a box still frames its paragraph in a narrow window', near(d[0][0], X - 12, 6) && near(d[0][2], W + 44, 8) && near(d[0][3], H + 26, 8), [d[0], X, W, H]);

await browser.close();
finish();
