import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../assets/music-compact.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup({ mobile = true, legacyMedia = false, omitted = null } = {}) {
  const observers = [];
  const documentListeners = new Map();
  const windowListeners = new Map();
  const mediaListeners = [];
  let document;
  let createdAudio = 0;

  function notify(element, type, attributeName) {
    for (const observer of observers) {
      if (!observer.targets.some(({ target, options }) =>
        (target === element || (options.subtree && target.contains(element))) &&
        options[type] && (!attributeName || !options.attributeFilter || options.attributeFilter.includes(attributeName)))) continue;
      if (observer.queued) continue;
      observer.queued = true;
      queueMicrotask(() => { observer.queued = false; observer.callback(); });
    }
  }

  class Element {
    constructor(tag = 'div') {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.parentElement = null;
      this.attributes = new Map();
      this.listeners = new Map();
      this.className = '';
      this._text = '';
      this._disabled = false;
      this.hidden = false;
      this.classList = {
        contains: name => this.className.split(/\s+/).includes(name),
        add: name => this.classList.toggle(name, true),
        toggle: (name, enabled) => {
          const values = new Set(this.className.split(/\s+/).filter(Boolean));
          const add = enabled === undefined ? !values.has(name) : enabled;
          if (add) values.add(name); else values.delete(name);
          this.className = [...values].join(' ');
          return add;
        },
      };
    }
    get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
    set textContent(value) {
      this._text = String(value);
      this.children.forEach(child => { child.parentElement = null; });
      this.children = [];
      notify(this, 'childList');
    }
    get disabled() { return this._disabled; }
    set disabled(value) { this._disabled = Boolean(value); notify(this, 'attributes', 'disabled'); }
    setAttribute(name, value) { this.attributes.set(name, String(value)); notify(this, 'attributes', name); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    removeAttribute(name) { this.attributes.delete(name); notify(this, 'attributes', name); }
    remove() {
      if (!this.parentElement) return;
      const parent = this.parentElement;
      parent.children.splice(parent.children.indexOf(this), 1);
      this.parentElement = null;
    }
    appendChild(child) { child.remove(); this.children.push(child); child.parentElement = this; return child; }
    append(...children) { children.forEach(child => this.appendChild(child)); }
    prepend(child) { child.remove(); this.children.unshift(child); child.parentElement = this; }
    contains(element) { return this === element || this.children.some(child => child.contains(element)); }
    addEventListener(name, listener) {
      if (!this.listeners.has(name)) this.listeners.set(name, []);
      this.listeners.get(name).push(listener);
    }
    click() { if (!this.disabled) for (const listener of this.listeners.get('click') ?? []) listener({ target: this }); }
    focus(options) {
      document.activeElement = this;
      this.lastFocusOptions = options;
      dispatchDocument('focusin', { target: this });
    }
    cloneNode(deep) {
      const clone = new Element(this.tagName);
      clone.id = this.id;
      clone.className = this.className;
      clone._text = this._text;
      clone._disabled = this._disabled;
      clone.hidden = this.hidden;
      clone.attributes = new Map(this.attributes);
      if (deep) clone.append(...this.children.map(child => child.cloneNode(true)));
      return clone;
    }
  }

  const body = new Element('body');
  const bar = new Element(); bar.id = 'siteMusicbar'; bar.className = 'music-layer';
  const controls = ['musicPrevious', 'musicToggle', 'musicStop', 'musicNext'].map(id => {
    const button = new Element('button'); button.id = id; button.className = 'music-layer__button'; return button;
  });
  const [previous, toggle, stop, next] = controls;
  toggle.classList.add('music-layer__play');
  toggle.setAttribute('aria-label', '재생');
  toggle.setAttribute('aria-pressed', 'false');
  toggle.setAttribute('aria-busy', 'false');
  toggle.appendChild(new Element('svg'));
  const title = new Element('a'); title.id = 'musicNowTitle'; title.textContent = '그냥해';
  const live = new Element('span'); live.id = 'musicLive';
  bar.append(...controls, title, live);
  const outside = new Element('button'); outside.id = 'outside';
  body.append(bar, outside);
  const all = element => [element, ...element.children.flatMap(all)];
  document = {
    body,
    activeElement: body,
    getElementById: id => id === omitted ? null : all(body).find(element => element.id === id) ?? null,
    createElement(tag) { if (tag === 'audio') createdAudio++; return new Element(tag); },
    addEventListener(name, listener) {
      if (!documentListeners.has(name)) documentListeners.set(name, []);
      documentListeners.get(name).push(listener);
    },
  };
  function dispatchDocument(name, event = {}) {
    for (const listener of documentListeners.get(name) ?? []) listener({ target: body, ...event });
  }
  const media = { matches: mobile };
  if (legacyMedia) media.addListener = listener => mediaListeners.push(listener);
  else media.addEventListener = (name, listener) => { if (name === 'change') mediaListeners.push(listener); };
  const window = {
    matchMedia(query) { assert.equal(query, '(max-width: 760px)'); return media; },
    addEventListener(name, listener) {
      if (!windowListeners.has(name)) windowListeners.set(name, []);
      windowListeners.get(name).push(listener);
    },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); }
      observe(target, options) { this.targets.push({ target, options }); }
    },
  };
  const audio = { paused: true, muted: true, currentTime: 37, playCalls: 0 };
  let originalToggleCalls = 0;
  toggle.addEventListener('click', () => {
    originalToggleCalls++;
    audio.playCalls++;
    audio.paused = !audio.paused;
  });
  const context = vm.createContext({ document, window });
  const run = () => vm.runInContext(source, context);
  run();
  return {
    document, bar, controls, previous, toggle, stop, next, title, outside, audio, all: () => all(body), run,
    get panel() { return document.getElementById('musicControlsPanel'); },
    get compactPlay() { return document.getElementById('musicCompactToggle'); },
    get expand() { return document.getElementById('musicCompactExpand'); },
    get originalToggleCalls() { return originalToggleCalls; },
    get createdAudio() { return createdAudio; },
    dispatchDocument,
    dispatchWindow(name) { for (const listener of windowListeners.get(name) ?? []) listener(); },
    setMobile(value) { media.matches = value; mediaListeners.forEach(listener => listener({ matches: value })); },
  };
}

test('the page loads the responsive player stylesheet and script', () => {
  assert.match(html, /<link rel="stylesheet" href="assets\/music-compact\.css">/);
  assert.match(html, /<script src="assets\/music-compact\.js"><\/script>/);
});

test('desktop retains the original controls and title while compact controls are hidden', () => {
  const app = setup({ mobile: false });
  assert.deepEqual(app.panel.children, [...app.controls, app.title]);
  assert.equal(app.panel.hidden, false);
  assert.equal(app.compactPlay.hidden, true);
  assert.equal(app.expand.hidden, true);
  for (const control of app.controls) assert.equal(app.all().filter(element => element === control).length, 1);
});

test('mobile starts collapsed with two compact controls and no audio side effects', () => {
  const app = setup();
  assert.equal(app.panel.hidden, true);
  assert.equal(app.compactPlay.hidden, false);
  assert.equal(app.expand.hidden, false);
  assert.equal(app.expand.getAttribute('aria-expanded'), 'false');
  assert.equal(app.expand.getAttribute('aria-controls'), app.panel.id);
  assert.equal(app.createdAudio, 0);
  assert.deepEqual(app.audio, { paused: true, muted: true, currentTime: 37, playCalls: 0 });
});

test('compact playback delegates exactly once to the original player button', () => {
  const app = setup();
  app.compactPlay.click();
  assert.equal(app.originalToggleCalls, 1);
  assert.equal(app.audio.playCalls, 1);
  assert.equal(app.audio.paused, false);
  assert.equal(app.audio.currentTime, 37);
});

test('opening and closing updates disclosure state and keyboard focus', () => {
  const app = setup();
  app.expand.click();
  assert.equal(app.panel.hidden, false);
  assert.equal(app.expand.getAttribute('aria-expanded'), 'true');
  assert.equal(app.bar.classList.contains('is-expanded'), true);
  assert.equal(app.document.activeElement, app.toggle);
  assert.match(app.expand.getAttribute('aria-label'), /접기$/);
  app.expand.click();
  assert.equal(app.panel.hidden, true);
  assert.equal(app.document.activeElement, app.expand);
  assert.match(app.expand.getAttribute('aria-label'), /펼치기$/);
});

test('outside pointer closes the panel without stealing the clicked target focus', () => {
  const app = setup();
  app.expand.click();
  app.dispatchDocument('pointerdown', { target: app.outside });
  app.outside.focus();
  assert.equal(app.panel.hidden, true);
  assert.equal(app.expand.getAttribute('aria-expanded'), 'false');
  assert.equal(app.document.activeElement, app.outside);
});

test('a pointer inside the player keeps the panel open', () => {
  const app = setup();
  app.expand.click();
  app.dispatchDocument('pointerdown', { target: app.next });
  assert.equal(app.panel.hidden, false);
});

test('moving keyboard focus outside closes the panel', () => {
  const app = setup();
  app.expand.click();
  app.outside.focus();
  assert.equal(app.panel.hidden, true);
  assert.equal(app.document.activeElement, app.outside);
});

test('Escape closes the panel and returns focus to its disclosure button', () => {
  const app = setup();
  let prevented = false;
  app.expand.click();
  app.dispatchDocument('keydown', { key: 'Escape', preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(app.panel.hidden, true);
  assert.equal(app.document.activeElement, app.expand);
});

test('page navigation closes an expanded mobile panel', () => {
  const app = setup();
  app.expand.click();
  app.dispatchWindow('hashchange');
  assert.equal(app.panel.hidden, true);
  assert.equal(app.expand.getAttribute('aria-expanded'), 'false');
});

test('switching to desktop restores controls and keeps ongoing audio untouched', () => {
  const app = setup();
  app.compactPlay.click();
  app.audio.currentTime = 54;
  app.expand.focus();
  const before = { ...app.audio };
  app.setMobile(false);
  assert.equal(app.panel.hidden, false);
  assert.equal(app.compactPlay.hidden, true);
  assert.equal(app.expand.hidden, true);
  assert.equal(app.document.activeElement, app.toggle);
  assert.deepEqual(app.audio, before);
});

test('switching to mobile closes the panel and keeps focus on a visible playback control', () => {
  const app = setup({ mobile: false });
  app.next.focus();
  app.setMobile(true);
  assert.equal(app.panel.hidden, true);
  assert.equal(app.document.activeElement, app.compactPlay);
  assert.equal(app.audio.playCalls, 0);
});

test('source title, playback attributes and disabled state stay synchronized', async () => {
  const app = setup();
  app.title.textContent = '달리기';
  app.toggle.setAttribute('aria-label', '일시정지');
  app.toggle.setAttribute('aria-pressed', 'true');
  app.toggle.setAttribute('aria-busy', 'true');
  app.toggle.disabled = true;
  await flush();
  assert.equal(app.expand.children[1].textContent, '달리기');
  assert.equal(app.expand.title, '달리기');
  assert.match(app.expand.getAttribute('aria-label'), /^달리기/);
  assert.equal(app.compactPlay.getAttribute('aria-label'), '일시정지');
  assert.equal(app.compactPlay.getAttribute('aria-pressed'), 'true');
  assert.equal(app.compactPlay.getAttribute('aria-busy'), 'true');
  assert.equal(app.compactPlay.disabled, true);
  app.compactPlay.click();
  assert.equal(app.originalToggleCalls, 0);
  app.toggle.removeAttribute('aria-busy');
  app.toggle.disabled = false;
  await flush();
  assert.equal(app.compactPlay.getAttribute('aria-busy'), null);
  assert.equal(app.compactPlay.disabled, false);
});

test('initializing twice creates no duplicate controls or delegated clicks', () => {
  const app = setup();
  app.run();
  for (const id of ['musicControlsPanel', 'musicCompactToggle', 'musicCompactExpand']) {
    assert.equal(app.all().filter(element => element.id === id).length, 1);
  }
  app.compactPlay.click();
  assert.equal(app.originalToggleCalls, 1);
});

test('legacy media change listeners still restore desktop controls', () => {
  const app = setup({ legacyMedia: true });
  app.expand.click();
  app.setMobile(false);
  assert.equal(app.panel.hidden, false);
  assert.equal(app.expand.hidden, true);
});

test('an incomplete original player is left unchanged', () => {
  const app = setup({ omitted: 'musicNext' });
  assert.equal(app.panel, null);
  assert.equal(app.compactPlay, null);
  assert.equal(app.createdAudio, 0);
  assert.deepEqual(app.bar.children.slice(0, 4), app.controls);
});
