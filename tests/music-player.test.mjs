import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const catalog = JSON.parse(html.match(/<script type="application\/json" id="musicCatalog">([\s\S]*?)<\/script>/)[1]);
const client = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
  .map(match => match[1]).find(script => script.includes("const audio=document.getElementById('bsideAudio')"));
assert.ok(client, 'The actual page must contain its shared audio client.');

class Element {
  constructor(tagName = 'div') {
    this.tagName = tagName.toUpperCase();
    this.children = [];
    this.dataset = {};
    this.attributes = new Map();
    this.listeners = new Map();
    this.className = '';
    this.textContent = '';
    this.disabled = false;
    this.style = { setProperty() {} };
    this.classList = {
      toggle: (name, enabled) => {
        const names = new Set(this.className.split(/\s+/).filter(Boolean));
        if (enabled) names.add(name); else names.delete(name);
        this.className = [...names].join(' ');
      },
    };
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  append(...elements) { for (const element of elements) this.appendChild(element); }
  appendChild(element) { this.children.push(element); element.parentElement = this; return element; }
  replaceChildren(...elements) { this.children = []; this.append(...elements); }
  addEventListener(name, listener) {
    if (!this.listeners.has(name)) this.listeners.set(name, []);
    this.listeners.get(name).push(listener);
  }
  dispatch(name) { for (const listener of this.listeners.get(name) ?? []) listener({ target: this }); }
  click() { if (!this.disabled) this.dispatch('click'); }
  getBoundingClientRect() { return { height: 136 }; }
}

class Audio extends Element {
  constructor() {
    super('audio');
    this.paused = true;
    this.ended = false;
    this.muted = false;
    this.currentTime = 0;
    this.playCalls = 0;
    this.pending = [];
    this.deferNextPlay = false;
  }
  get src() { return this._src; }
  set src(value) { this._src = value; this.currentTime = 0; this.ended = false; }
  pause() {
    const changed = !this.paused;
    this.paused = true;
    if (changed) this.dispatch('pause');
  }
  play() {
    this.playCalls++;
    if (this.deferNextPlay) {
      this.deferNextPlay = false;
      return new Promise((resolve, reject) => this.pending.push({
        resolve: () => { this.paused = false; this.ended = false; this.dispatch('playing'); resolve(); },
        reject,
      }));
    }
    this.paused = false;
    this.ended = false;
    this.dispatch('playing');
    return Promise.resolve();
  }
  finish() { this.paused = true; this.ended = true; this.dispatch('ended'); }
}

const descendants = element => element.children.flatMap(child => [child, ...descendants(child)]);
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup(changeCatalog = () => {}) {
  const data = structuredClone(catalog);
  changeCatalog(data);
  const ids = new Map();
  for (const id of ['siteMusicbar', 'musicToggle', 'musicStop', 'musicNowTitle', 'musicPrevious',
    'musicNext', 'musicTrackList', 'musicTrackCount', 'musicLive', 'siteHeader', 'musicCatalog']) {
    const element = new Element(id.startsWith('music') && /Toggle|Stop|Previous|Next/.test(id) ? 'button' : 'div');
    element.id = id;
    ids.set(id, element);
  }
  const audio = new Audio();
  audio.id = 'bsideAudio';
  ids.set('bsideAudio', audio);
  ids.get('musicCatalog').textContent = JSON.stringify(data);
  let createdAudio = 0;
  const document = {
    baseURI: 'https://postmindcorp-create.github.io/bside/',
    documentElement: new Element('html'),
    fonts: { ready: Promise.resolve() },
    getElementById: id => ids.get(id) ?? null,
    createElement(tag) { if (tag === 'audio') createdAudio++; return new Element(tag); },
  };
  const window = { addEventListener() {}, ResizeObserver: class { observe() {} } };
  vm.runInNewContext(client, { document, window, URL });
  const list = ids.get('musicTrackList');
  const rows = () => descendants(list).filter(element => element.dataset.musicTrack);
  const row = id => rows().find(element => element.dataset.musicTrack === id);
  const groups = () => list.children.filter(element => element.dataset.musicAlbum);
  return { audio, ids, data, document, rows, row, groups, get createdAudio() { return createdAudio; } };
}

test('the page starts with one silent, unloaded audio and opt-in controls', () => {
  const tags = [...html.matchAll(/<audio\b[^>]*>/g)].map(match => match[0]);
  assert.equal(tags.length, 1);
  assert.match(tags[0], /\bmuted\b/);
  assert.match(tags[0], /preload="none"/);
  assert.doesNotMatch(tags[0], /\bsrc=|\bautoplay\b/);
  const app = setup();
  assert.equal(app.createdAudio, 0);
  assert.equal(app.audio.muted, true);
  assert.equal(app.audio.paused, true);
  assert.equal(app.audio.src, undefined);
  assert.equal(app.audio.playCalls, 0);
  assert.equal(app.ids.get('siteMusicbar').dataset.state, 'off');
  assert.equal(app.ids.get('musicToggle').getAttribute('aria-pressed'), 'false');
});

test('EP1 and EP2 each show four unique tracks numbered 01–04', () => {
  const app = setup();
  assert.equal(app.ids.get('musicTrackCount').textContent, '8 TRACKS');
  assert.deepEqual(app.groups().map(group => group.dataset.musicAlbum), ['ep1', 'ep2']);
  assert.equal(app.rows().length, 8);
  assert.equal(new Set(app.rows().map(row => row.dataset.musicTrack)).size, 8);
  for (const [index, group] of app.groups().entries()) {
    const heading = group.children[0];
    assert.equal(heading.children[0].textContent, ['EP1', 'EP2'][index]);
    assert.equal(heading.children[1].textContent, ['그냥해', '달리기'][index]);
    assert.equal(group.getAttribute('aria-labelledby'), heading.children[1].id);
    assert.deepEqual(group.children.slice(1).map(row => row.children[0].textContent), ['01', '02', '03', '04']);
  }
});

for (const track of catalog.tracks.filter(track => track.album === 'ep2')) {
  test(`clicking EP2 ${track.title} uses the shared audio and updates the header`, async () => {
    const app = setup();
    const sameAudio = app.audio;
    app.row(track.id).click();
    await flush();
    assert.equal(app.audio, sameAudio);
    assert.equal(app.createdAudio, 0);
    assert.equal(app.audio.src, track.src);
    assert.equal(app.ids.get('musicNowTitle').textContent, track.title);
    assert.equal(app.audio.paused, false);
    assert.equal(app.audio.muted, false);
    assert.equal(app.rows().filter(row => row.getAttribute('aria-pressed') === 'true').length, 1);
    assert.equal(app.row(track.id).getAttribute('aria-pressed'), 'true');
    assert.equal(app.row(track.id).children[3].textContent, '재생 중');
  });
}

test('next and previous cross the EP boundary while playing', async () => {
  const app = setup();
  app.row('morning').click();
  await flush();
  app.ids.get('musicNext').click();
  await flush();
  assert.equal(app.audio.src, 'media/music/seven-oclock.mp3');
  assert.equal(app.ids.get('musicNowTitle').textContent, '일곱시');
  assert.equal(app.audio.paused, false);
  app.ids.get('musicPrevious').click();
  await flush();
  assert.equal(app.audio.src, 'media/music/morning.mp3');
  assert.equal(app.ids.get('musicNowTitle').textContent, '아침');
  assert.equal(app.audio.paused, false);
});

test('the end of EP1 advances to EP2 and the last EP2 song loops to EP1', async () => {
  const app = setup();
  app.row('morning').click();
  await flush();
  app.audio.finish();
  await flush();
  assert.equal(app.audio.src, 'media/music/seven-oclock.mp3');
  app.row('running').click();
  await flush();
  app.audio.finish();
  await flush();
  assert.equal(app.audio.src, 'media/music/just-do-it.mp3');
  assert.equal(app.ids.get('musicNowTitle').textContent, '그냥해');
  assert.equal(app.audio.paused, false);
});

test('quiet next/previous selects songs without loading or starting audio', () => {
  const app = setup();
  app.ids.get('musicPrevious').click();
  assert.equal(app.ids.get('musicNowTitle').textContent, '달리기');
  app.ids.get('musicNext').click();
  assert.equal(app.ids.get('musicNowTitle').textContent, '그냥해');
  assert.equal(app.audio.src, undefined);
  assert.equal(app.audio.playCalls, 0);
  assert.equal(app.audio.muted, true);
});

test('pause preserves position and Stop resets the selected EP2 track to zero', async () => {
  const app = setup();
  app.row('ten-minutes').click();
  await flush();
  app.audio.currentTime = 42;
  app.ids.get('musicToggle').click();
  assert.equal(app.audio.paused, true);
  assert.equal(app.audio.currentTime, 42);
  app.ids.get('musicToggle').click();
  await flush();
  assert.equal(app.audio.currentTime, 42);
  app.ids.get('musicStop').click();
  assert.equal(app.audio.currentTime, 0);
  assert.equal(app.audio.paused, true);
  assert.equal(app.audio.muted, true);
  assert.equal(app.ids.get('musicNowTitle').textContent, '십분');
});

test('Stop wins over a pending EP2 play promise and leaves no active row', async () => {
  const app = setup();
  app.audio.deferNextPlay = true;
  app.row('that-far').click();
  assert.equal(app.ids.get('siteMusicbar').dataset.state, 'loading');
  app.audio.currentTime = 17;
  app.ids.get('musicStop').click();
  assert.equal(app.audio.currentTime, 0);
  app.audio.pending.shift().resolve();
  await flush();
  assert.equal(app.audio.paused, true);
  assert.equal(app.audio.muted, true);
  assert.equal(app.audio.currentTime, 0);
  assert.equal(app.ids.get('siteMusicbar').dataset.state, 'off');
  assert.equal(app.rows().some(row => row.getAttribute('aria-pressed') === 'true'), false);
});

test('a rejected play promise can recover on retry', async () => {
  const app = setup();
  app.audio.deferNextPlay = true;
  app.row('running').click();
  app.audio.pending.shift().reject(new Error('play blocked'));
  await flush();
  assert.equal(app.ids.get('siteMusicbar').dataset.state, 'error');
  assert.equal(app.audio.muted, true);
  app.ids.get('musicToggle').click();
  await flush();
  assert.equal(app.ids.get('siteMusicbar').dataset.state, 'playing');
  assert.equal(app.audio.paused, false);
});

test('a future album automatically receives a group and shared playback controls', async () => {
  const app = setup(data => {
    data.albums.push({ id: 'ep3', label: 'EP3', title: '다음 장' });
    data.tracks.push({ id: 'future-song', title: '다음 곡', album: 'ep3', src: 'media/music/future.mp3', duration: 183 });
  });
  assert.equal(app.groups().length, 3);
  assert.equal(app.ids.get('musicTrackCount').textContent, '9 TRACKS');
  assert.equal(app.row('future-song').children[0].textContent, '01');
  assert.equal(app.row('future-song').children[2].textContent, '03:03');
  app.row('running').click();
  await flush();
  app.ids.get('musicNext').click();
  await flush();
  assert.equal(app.audio.src, 'media/music/future.mp3');
  assert.equal(app.ids.get('musicNowTitle').textContent, '다음 곡');
});

test('an unknown album keeps the track visible and playable in the ungrouped list', async () => {
  const app = setup(data => {
    data.tracks.push({ id: 'standalone', title: '싱글', album: 'not-configured', src: 'media/music/standalone.mp3' });
  });
  const row = app.row('standalone');
  assert.ok(row);
  assert.equal(row.parentElement, app.ids.get('musicTrackList'));
  assert.equal(app.ids.get('musicTrackCount').textContent, '9 TRACKS');
  row.click();
  await flush();
  assert.equal(app.audio.src, 'media/music/standalone.mp3');
  assert.equal(app.ids.get('musicNowTitle').textContent, '싱글');
});

test('a legacy catalog without albums still renders every track', () => {
  const app = setup(data => { delete data.albums; });
  assert.equal(app.groups().length, 0);
  assert.equal(app.rows().length, 8);
  assert.deepEqual(app.rows().map(row => row.children[0].textContent), ['01', '02', '03', '04', '05', '06', '07', '08']);
});
