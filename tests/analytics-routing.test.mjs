import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('/* Single-file routing:');
const end = html.indexOf('  const intro=', start);
assert.ok(start >= 0 && end > start, 'Locate the production router before the entrance animation');
const router = html.slice(start, end) + '\n})();';
const root = 'https://postmindcorp-create.github.io/bside/';
const externalReferrer = 'https://www.linkedin.com/';

function boot(hash = '', search = '') {
  const listeners = { window: new Map(), document: new Map() };
  const nodes = new Map();
  const pages = ['home', 'bside', 'base', 'side', 'letter', 'contact'].map(id => {
    const node = {
      id,
      inert: false,
      classList: { toggle() {} },
      setAttribute() {},
      closest: () => node,
      querySelector: () => ({ focus() {} }),
      querySelectorAll: () => [],
    };
    nodes.set(id, node);
    return node;
  });
  // These are DOM ownership relationships, not a second routing implementation.
  for (const [id, owner] of Object.entries({ profile: 'base', proof: 'base', skills: 'base', book: 'side', music: 'side' })) {
    assert.match(html, new RegExp('id="' + id + '"'), 'The test target exists in the real document');
    nodes.set(id, { id, closest: () => nodes.get(owner), scrollIntoView() {} });
  }
  const location = new URL(root + search + hash);
  const document = {
    referrer: externalReferrer,
    title: '',
    getElementById: id => nodes.get(id) || null,
    querySelectorAll: selector => selector === '[data-page]' ? pages : [],
    querySelector: () => ({ focus() {} }),
    addEventListener: (type, fn) => listeners.document.set(type, fn),
  };
  const window = {
    dataLayer: [],
    innerWidth: 1280,
    matchMedia: () => ({ matches: false }),
    scrollTo() {},
    addEventListener: (type, fn) => listeners.window.set(type, fn),
  };
  vm.runInNewContext(router, { document, window, location, URL, requestAnimationFrame: fn => fn() });
  const eventCopy = () => JSON.parse(JSON.stringify(window.dataLayer.filter(value => value.event === 'bside_page_view')));
  return {
    events: eventCopy,
    location,
    document,
    navigate(nextHash) {
      location.hash = nextHash;
      listeners.window.get('hashchange')();
    },
    repeatCurrentLink() {
      let prevented = false;
      listeners.document.get('click')({
        target: { closest: () => ({ hash: location.hash }) },
        preventDefault() { prevented = true; },
      });
      assert.equal(prevented, true);
    },
  };
}

test('fresh home sends one titled page view with the external referrer', () => {
  const app = boot();
  assert.deepEqual(app.events(), [{
    event: 'bside_page_view',
    page_location: root + '#home',
    page_title: 'B.Side — 차준영',
    page_referrer: externalReferrer,
    page_name: 'home',
  }]);
  assert.equal(app.location.hash, '', 'Measurement must not rewrite the visitor URL');
});

test('chapter navigation and repeated links do not inflate page views', () => {
  const app = boot();
  app.navigate('#base');
  app.navigate('#proof');
  app.navigate('#skills');
  app.repeatCurrentLink();
  assert.equal(app.events().length, 2);
  app.navigate('#side');
  app.navigate('#music');
  app.navigate('#font');
  assert.equal(app.events().length, 3);
  app.navigate('#contact');
  app.navigate('#music'); // Equivalent to navigating back to the previous SIDE chapter.
  assert.deepEqual(app.events().map(event => event.page_name), ['home', 'base', 'side', 'contact', 'side']);
  assert.equal(app.events().at(-1).page_referrer, root + '#contact');
});

test('all six canonical screens retain distinct titles and virtual referrers', () => {
  const app = boot();
  for (const page of ['bside', 'base', 'side', 'letter', 'contact']) app.navigate('#' + page);
  const events = app.events();
  assert.equal(events.length, 6);
  assert.equal(new Set(events.map(event => event.page_title)).size, 6);
  for (let i = 0; i < events.length; i++) {
    assert.equal(events[i].page_location, root + '#' + events[i].page_name);
    assert.equal(events[i].page_referrer, i === 0 ? externalReferrer : events[i - 1].page_location);
  }
});

test('direct chapter and legacy URLs send one canonical BASE or SIDE view', () => {
  for (const [hash, page] of [['#proof', 'base'], ['#cv', 'base'], ['#book', 'side'], ['#music', 'side'], ['#font', 'side']]) {
    const app = boot(hash);
    assert.equal(app.events().length, 1, hash);
    assert.equal(app.events()[0].page_name, page, hash);
    assert.equal(app.events()[0].page_location, root + '#' + page, hash);
    assert.equal(app.location.hash, hash);
  }
});

test('unknown and malformed hashes resolve HOME without duplicate fallback views', () => {
  for (const hash of ['#missing-page', '#%E0%A4%A']) {
    const app = boot(hash);
    assert.equal(app.events().length, 1);
    assert.equal(app.events()[0].page_name, 'home');
    app.navigate('#another-missing-page');
    assert.equal(app.events().length, 1);
    assert.equal(app.location.hash, '#another-missing-page');
  }
});

test('canonical measurement preserves campaign query parameters and browser chapter URL', () => {
  const app = boot('#proof', '?utm_source=linkedin&utm_medium=social');
  assert.equal(app.events()[0].page_location, root + '?utm_source=linkedin&utm_medium=social#base');
  assert.equal(app.location.href, root + '?utm_source=linkedin&utm_medium=social#proof');
  app.navigate('#music');
  assert.equal(app.events()[1].page_referrer, app.events()[0].page_location);
  assert.equal(app.events()[1].page_title, 'SIDE · 프로젝트와 경험 — B.Side');
});
