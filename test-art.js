// Run with: node test-art.js
const assert = require('assert');
const Cards = require('./cards');
const Art = require('./art');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ', name); }
  catch (e) { console.error('  FAIL', name, '\n', e.message); process.exitCode = 1; }
}

const VOID = new Set(); // no void elements are used in the art
function checkWellFormed(svg, label) {
  assert.ok(typeof svg === 'string', label + ': not a string');
  assert.ok(svg.startsWith('<svg'), label + ': must start with <svg');
  assert.ok(svg.trimEnd().endsWith('</svg>'), label + ': must end with </svg>');
  assert.ok(/viewBox="0 0 100 100"/.test(svg), label + ': missing viewBox');
  assert.ok(!/<script/i.test(svg), label + ': contains <script');
  assert.ok(!/<image|<foreignObject|<use\b|<style|<text/i.test(svg), label + ': contains disallowed element');
  assert.ok(!/\son[a-z]+\s*=/i.test(svg), label + ': contains event handler');
  assert.ok(!/javascript:/i.test(svg), label + ': contains javascript:');
  assert.ok(!/(href|src)\s*=/i.test(svg), label + ': contains href/src');
  const urls = svg.match(/https?:\/\/[^\s"')]+/g) || [];
  assert.deepStrictEqual(urls.filter((u) => u !== 'http://www.w3.org/2000/svg'), [], label + ': external URL');
  assert.ok(!/NaN|undefined|Infinity|\[object/.test(svg), label + ': contains NaN/undefined');
  // balanced tags
  const stack = [];
  const re = /<(\/?)([A-Za-z][\w:-]*)([^>]*?)(\/?)>/g;
  let m;
  while ((m = re.exec(svg))) {
    const [, close, tag, , self] = m;
    if (self) continue;
    if (close) { assert.strictEqual(stack.pop(), tag, label + ': unbalanced </' + tag + '>'); } else stack.push(tag);
  }
  assert.strictEqual(stack.length, 0, label + ': unclosed tags ' + stack.join(','));
  // id uniqueness and references
  const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map((x) => x[1]);
  assert.strictEqual(new Set(ids).size, ids.length, label + ': duplicate ids in one svg');
  for (const r of svg.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(r[1]), label + ': dangling url(#' + r[1] + ')');
  return ids;
}

test('every card id yields well-formed, namespaced SVG', () => {
  for (const id of Object.keys(Cards.DEFS)) {
    const ids = checkWellFormed(Art.svg(id), id);
    for (const x of ids) assert.ok(x.includes(id.replace(/[^A-Za-z0-9_-]/g, '_')), `${id}: id "${x}" is not namespaced`);
  }
});

test('Art.has reports bespoke art, Art.fallback works for every def', () => {
  assert.strictEqual(Art.has('kael'), true);
  assert.strictEqual(Art.has('definitely_not_a_card'), false);
  for (const def of Object.values(Cards.DEFS)) checkWellFormed(Art.fallback(def), 'fallback:' + def.id);
});

test('every unlockable card has bespoke art that renders (not the emblem fallback)', () => {
  for (const pool of Object.values(Cards.UNLOCKS)) {
    for (const id of Object.keys(pool)) {
      assert.strictEqual(Art.has(id), true, `${id} has bespoke art`);
      const svg = Art.svg(id);
      checkWellFormed(svg, id);
      assert.ok(!svg.includes('M50,20L76,28L76,54'), `${id} fell back to the procedural emblem (its scene threw)`);
    }
  }
});

test('unknown / odd ids never throw and still give valid SVG', () => {
  for (const id of ['nope', '', 'a b', '<script>', '../x', 'x"y', null, undefined, 42, '__proto__', 'constructor', 'toString']) {
    let s;
    assert.doesNotThrow(() => { s = Art.svg(id); }, 'svg(' + id + ')');
    checkWellFormed(s, 'odd:' + String(id));
  }
  assert.doesNotThrow(() => Art.fallback());
  assert.doesNotThrow(() => Art.fallback({}));
  assert.doesNotThrow(() => Art.fallback({ id: 'newcard', kind: 'unit', faction: 'brand_new_faction', row: 'siege', ability: 'spy', hero: true, name: 'A "quoted" <name>' }));
  checkWellFormed(Art.fallback({ id: 'newcard', kind: 'weather', weather: 'melee', name: 'x' }), 'fallback-weather');
  checkWellFormed(Art.fallback({ id: 'newcard2', kind: 'mystery' }), 'fallback-mystery');
});

test('ids are globally unique when every card is on one page', () => {
  const all = Object.keys(Cards.DEFS).map((id) => Art.svg(id)).join('\n');
  const ids = [...all.matchAll(/\bid="([^"]+)"/g)].map((x) => x[1]);
  assert.ok(ids.length > 0);
  const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  assert.deepStrictEqual(dup, [], 'duplicate ids across cards: ' + dup.slice(0, 5).join(', '));
  // the same card rendered twice yields identical markup (deterministic, so duplicates on a page are the caller's call)
  assert.strictEqual(Art.svg('kael'), Art.svg('kael'));
});

test('file stays compact', () => {
  const size = require('fs').statSync(require('path').join(__dirname, 'art.js')).size;
  assert.ok(size < 120 * 1024, 'art.js is ' + size + ' bytes');
  for (const id of Object.keys(Cards.DEFS)) assert.ok(Art.svg(id).length < 40 * 1024, id + ' svg too large');
});

console.log(`\n${passed} passed`);
