// Highlights, notes, drawing, undo, dark mode and persistence on local pages. Works offline.
import { launch, openPage, checker, sleep } from './harness.mjs';
import { start } from './server.mjs';

const { ok, finish } = checker();
const site = await start();
const browser = await launch();
const page = await openPage(browser, site.url + '/a');
const command = (type, path) => browser.command(type, site.url + path);
const marks = (path = '/a') => page.marks('page:' + site.url + path);
const select = async (selector, width, dy = 14) => {
  const [x, y] = await page.box(selector);
  await page.drag([[x + 2, y + dy], [x + width / 2, y + dy], [x + width, y + dy]]);
};
const hover = async (x, y, wait) => { await page.move(x, y); await sleep(60); await page.move(x + 1, y); await sleep(wait); };
const isDark = () => page.run(`document.documentElement.hasAttribute('data-marginalia-dark')`);

// Highlighter tool
await command('dock', '/a');
await page.tap('Highlight text');
await select('#p1', 150);
await select('#p2', 200);
ok('highlighter marks each selection', (await marks()).length === 2);
await select('#p1', 300);
ok('a larger highlight absorbs the smaller one', (await marks()).length === 2);
await page.key('Escape');

// Notes
let [x, y] = await page.box('#p2');
await page.click(x + 60, y + 14);
await page.type('second note');
await page.click(x - 100, y + 100);
ok('clicking away saves the note', (await marks()).some((i) => i.note === 'second note'));
await hover(x + 60, y + 14, 400);
ok('hovering shows the note', (await page.toolsText()).includes('second note'));
await hover(x - 100, y + 150, 500);
ok('leaving hides the note', !(await page.toolsText()).includes('second note'));

// Drawing, undo, eraser
const underline = [[x + 10, y + 32], [x + 60, y + 33], [x + 140, y + 32]];
const band = [[x + 10, y + 200], [x + 60, y + 203], [x + 240, y + 200]];
await page.tap('Draw');
await page.drag(underline);
await page.tap('Marker');
await page.drag(band);
ok('pencil and marker draw', (await page.drawings()).length === 2);
await page.key('z', { code: 'KeyZ', vk: 90, modifiers: 4 });
ok('Cmd+Z removes the last stroke', (await marks()).length === 3);
await page.drag(band);
await page.tap('Eraser');
await page.drag([[x + 80, y - 5], [x + 80, y + 10], [x + 80, y + 40]]);
ok('one quick eraser swipe takes a highlight and a stroke', (await marks()).length === 2, await marks());
await page.tap('Undo');
ok('one undo brings both back', (await marks()).length === 4);
await page.key('Escape');

// Pages that change underneath
await page.run(`document.querySelector('#m').innerHTML = document.querySelector('#m').innerHTML`);
await sleep(1600);
ok('highlights survive a re-render', (await page.highlighted()).length === 2 && (await page.highlighted()).every((t) => t.length > 10));
await page.run(`document.querySelector('#m').insertAdjacentHTML('afterbegin', '<div style="height: 100px">Ad</div>')`);
await sleep(1600);
const [, top] = await page.box('#p2');
ok('drawings follow a layout shift', Math.abs((await page.drawings())[0][1] - (top + 32 + await page.run('scrollY'))) < 4);
await page.run(`document.querySelectorAll('marginalia-ui').forEach((e) => e.remove())`);
await sleep(1600);
ok('layers return if the site removes them', await page.run(`document.querySelectorAll('marginalia-ui').length`) === 2);

// URLs and tabs
const second = await openPage(browser, site.url + '/a?utm_source=news');
ok('tracking parameters do not matter', (await second.highlighted()).length === 2);
await page.send('Page.bringToFront');
await page.run(`history.pushState({}, '', '/b')`);
await sleep(1000);
ok('a new address starts clean', !(await page.highlighted()).length && !(await page.drawings()).length);
await page.run(`history.pushState({}, '', '/a')`);
await sleep(1000);
ok('going back restores the marks', (await page.highlighted()).length === 2);
await page.tap('Highlights');
await page.tap('Clear this page');
await sleep(300);
ok('clearing reaches the other tab', !(await marks()).length && !(await second.highlighted()).length);
await page.tap('Undo');
ok('clearing can be undone', (await marks()).length === 4);

// Links
await page.goto(site.url + '/a');
const link = await page.box('#p3 a');
await page.drag([[link[0] - 60, link[1] + 10], [link[0], link[1] + 10], [link[0] + link[2] + 60, link[1] + 10]]);
await page.tap('blue');
await hover(link[0] + 30, link[1] + 10, 800);
ok('a highlighted link offers its card on hover', (await page.toolsText()).includes('Add note'));
await page.click(link[0] + 30, link[1] + 10);
await sleep(1500);
ok('a highlighted link still works', await page.run('location.pathname') === '/other');

// Awkward pages
await page.goto(site.url + '/dark');
await command('dark', '/dark');
ok('an already dark page is left alone', !(await isDark()) && (await page.toolsText()).includes('already dark'));
await page.goto(site.url + '/strict');
await select('#p1', 200, 8);
await page.tap('green');
ok('works under a strict content security policy', (await page.highlighted()).length === 1);
await page.goto(site.url + '/inner');
await command('dock', '/inner');
[x, y] = await page.box('#p2');
await page.tap('Draw');
await page.drag([[x + 10, y + 32], [x + 60, y + 33], [x + 140, y + 32]]);
const before = await page.drawings();
await page.run(`document.querySelector('main').scrollTop = 60`);
await sleep(400);
ok('drawings follow an inner scrolling area', before[0][1] - (await page.drawings())[0][1] === 60);

// Dark mode is remembered
await page.goto(site.url + '/a');
await command('dark', '/a');
await page.goto(site.url + '/a');
ok('dark mode is remembered', await isDark());
await command('dark', '/a');
await page.goto(site.url + '/a');
ok('turning it off is remembered', !(await isDark()));

// Reloading the extension with tabs open
const { length } = await marks();
const id = browser.extensionId;
ok('the extension id is stable', await browser.loadExtension() === id);
await sleep(800);
await command('dock', '/a');
await sleep(3500);
ok('reloading leaves one copy of the interface', await page.run(`document.querySelectorAll('marginalia-ui').length`) === 2);
await page.goto(site.url + '/a');
ok('marks survive an extension reload', length > 0 && (await marks()).length === length);
ok('no page errors', !page.errors.length && !second.errors.length, [page.errors, second.errors]);

await browser.close();
site.close();
finish();
