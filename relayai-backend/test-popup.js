// Runs the real popup page and background script together, with and without a server in config.js.
// Chrome's APIs and all network requests are faked.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const EMPTY_CONFIG  = fs.readFileSync(path.join(ROOT, 'config.example.js'), 'utf8');
const SERVER_CONFIG = EMPTY_CONFIG.replace(/backendUrl: '.*'/, "backendUrl: 'https://relay.example/'").replace("token: ''", "token: 'TOKEN'");
const CAPTURED = { source: 'chatgpt', messages: [{ role: 'user', text: 'What is a tree?', codeBlocks: [] }] };

// Reading a key back in alphabetical order is what Chrome does too.
function sortKeys(value) {
  if (Array.isArray(value) || value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]));
}

function tick() {
  return new Promise((resolve) => setTimeout(resolve, 20));
}

// config: the text of config.js, or null when the file doesn't exist.
async function openExtension({ config, stored = {}, keyWorks = true }) {
  const storage = structuredClone(stored);
  const requests = [];
  const errors = [];
  const openedTabs = [];
  let listener;

  const fetch = async (url, init = {}) => {
    if (url === 'chrome-extension://id/config.js') {
      if (config === null) throw new TypeError('Failed to fetch');
      return new Response(config);
    }
    requests.push({ url, body: init.body || '', headers: init.headers || {} });
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
    if (url.endsWith('/health')) return reply({ status: 'ok' });
    if (url.endsWith('/api/classify-chat')) return reply({ chatType: 'learning' });
    if (url.endsWith('/api/parse-context')) return reply({ manifest: { title: 'From server', chatType: 'learning' } });
    if (!keyWorks) return reply({ error: { details: [{ reason: 'API_KEY_INVALID' }] } }, 400);
    const text = init.body.includes('Classify the conversation') ? '{"chatType":"learning"}' : '{"title":"From own key"}';
    return reply({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] });
  };

  const local = {
    setAccessLevel: async () => {},
    get(keys, callback) {
      const found = {};
      [].concat(keys).forEach((key) => { if (key in storage) found[key] = sortKeys(structuredClone(storage[key])); });
      if (callback) callback(found);
      return Promise.resolve(found);
    },
    set(values, callback) { Object.assign(storage, JSON.parse(JSON.stringify(values))); if (callback) callback(); },
    remove(keys, callback) { [].concat(keys).forEach((key) => delete storage[key]); if (callback) callback(); }
  };
  const chrome = {
    storage: { local },
    tabs: {
      query: (query, callback) => callback([{ id: 1, url: 'https://chatgpt.com/c/1' }]),
      sendMessage: (id, message, callback) => callback({ success: true, data: CAPTURED }),
      create: async (tab) => { openedTabs.push(tab.url); return { id: 2 }; }
    },
    runtime: {
      getURL: (file) => 'chrome-extension://id/' + file,
      onMessage: { addListener: (fn) => { listener = fn; } },
      sendMessage: (message, callback = () => {}) => { listener(structuredClone(message), {}, callback); }
    }
  };
  const console = { log() {}, warn() {}, error: (...args) => errors.push(args.join(' ')) };

  const worker = vm.createContext({ chrome, fetch, console, AbortSignal, URL, setTimeout, setInterval, clearInterval, structuredClone });
  worker.importScripts = (...files) => files.forEach((file) => {
    // Chrome shows users an error for a missing script, even inside try/catch.
    assert.notEqual(file, 'config.js');
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), worker, { filename: file });
  });
  worker.importScripts('background.js');

  const dom = await JSDOM.fromFile(path.join(ROOT, 'popup.html'), {
    runScripts: 'dangerously',
    resources: 'usable',
    beforeParse(window) {
      Object.assign(window, { chrome, fetch, AbortSignal, console });
      window.addEventListener('error', (event) => errors.push(event.message));
    }
  });
  await new Promise((resolve) => dom.window.addEventListener('load', resolve));
  await tick();

  const $ = (id) => dom.window.document.getElementById(id);
  return {
    $, storage, requests, errors, openedTabs,
    isVisible: (id) => dom.window.getComputedStyle($(id)).display !== 'none',
    page: () => dom.window.document.querySelector('.page.active').id,
    click: async (id) => { $(id).click(); await tick(); },
    save: async () => { $('settingsForm').requestSubmit(); await tick(); },
    visibleText: () => {
      const body = dom.window.document.body.cloneNode(true);
      body.querySelectorAll('[hidden], script').forEach((node) => node.remove());
      return body.textContent;
    }
  };
}

// ── Public release: no server ──────────────────────────
for (const [name, config] of [['config.js missing', null], ['config.js without a token', EMPTY_CONFIG]]) {
  test(name + ': opens Settings, hides the server and blocks transfers', async () => {
    const ext = await openExtension({ config });
    assert.deepEqual(ext.errors, []);
    assert.equal(ext.page(), 'page-settings');
    assert.match(ext.$('settingsIntro').textContent, /needs an API key/);
    assert.match(ext.$('modeText').textContent, /No key set/);
    assert.equal(ext.isVisible('removeKeyBtn'), false);
    assert.doesNotMatch(ext.visibleText(), /server/i);
    assert.equal(ext.$('providerSelect').value, 'gemini');

    await ext.click('captureBtn');
    assert.equal(ext.$('transferBtn').disabled, true);
    assert.deepEqual(ext.requests, []); // no wake-up call, and no chat sent anywhere
  });
}

test('no server: Test key, then Save, allows transfers with the own key only', async () => {
  const ext = await openExtension({ config: null });
  await ext.click('captureBtn');
  ext.$('apiKeyInput').value = 'KEY';

  await ext.click('testKeyBtn');
  assert.match(ext.$('settingsStatus').textContent, /works.*Click Save/);
  assert.equal(ext.$('transferBtn').disabled, true);

  await ext.save();
  assert.equal(ext.$('transferBtn').disabled, false);
  assert.match(ext.$('modeText').textContent, /Using your Google Gemini key$/);
  assert.equal(ext.isVisible('removeKeyBtn'), true);
  assert.equal(ext.$('removeKeyBtn').textContent, 'Remove key');

  await ext.click('transferBtn');
  assert.equal(ext.openedTabs.length, 1);
  assert.match(decodeURIComponent(ext.openedTabs[0]), /From own key/);
  assert.ok(ext.requests.every((r) => r.url.startsWith('https://generativelanguage.googleapis.com/')));

  await ext.click('removeKeyBtn');
  assert.equal(ext.storage.relayai_provider, undefined);
  assert.equal(ext.$('transferBtn').disabled, true);
  assert.match(ext.$('modeText').textContent, /No key set/);
  assert.doesNotMatch(ext.visibleText(), /server/i);
});

test('no server: a key saved first needs Test key, also after reopening the popup', async () => {
  const first = await openExtension({ config: null });
  first.$('apiKeyInput').value = 'KEY';
  await first.save();
  assert.match(first.$('settingsStatus').textContent, /click Test key/);
  assert.equal(first.$('transferBtn').disabled, true);

  const second = await openExtension({ config: null, stored: first.storage });
  assert.equal(second.page(), 'page-settings');
  assert.match(second.$('modeText').textContent, /not tested/);
  assert.match(second.$('settingsIntro').textContent, /Click Test key to finish/);
  await second.click('testKeyBtn');
  assert.equal(second.$('transferBtn').disabled, false);

  const third = await openExtension({ config: null, stored: second.storage });
  assert.equal(third.page(), 'page-transfer');
  assert.equal(third.$('transferBtn').disabled, false);
});

test('no server: a key that fails, or is changed after testing, does not allow transfers', async () => {
  const wrong = await openExtension({ config: null, keyWorks: false });
  wrong.$('apiKeyInput').value = 'WRONG';
  await wrong.click('testKeyBtn');
  assert.match(wrong.$('settingsStatus').textContent, /did not accept the API key/);
  await wrong.save();
  assert.equal(wrong.$('transferBtn').disabled, true);

  const changed = await openExtension({ config: null });
  changed.$('apiKeyInput').value = 'KEY';
  await changed.click('testKeyBtn');
  changed.$('apiKeyInput').value = 'OTHER';
  await changed.save();
  assert.equal(changed.$('transferBtn').disabled, true);
});

// ── Own setup: config.js has a server token ────────────
test('with a server: works without a key, as before', async () => {
  const ext = await openExtension({ config: SERVER_CONFIG });
  assert.deepEqual(ext.errors, []);
  assert.equal(ext.page(), 'page-transfer');
  assert.match(ext.$('modeText').textContent, /Using the RelayAI server/);
  assert.equal(ext.$('transferBtn').disabled, false);
  assert.deepEqual(ext.requests.map((r) => r.url), ['https://relay.example/health']);

  await ext.click('captureBtn');
  assert.equal(ext.$('chatTypeSelect').value, 'learning');
  await ext.click('transferBtn');
  assert.match(decodeURIComponent(ext.openedTabs[0]), /From server/);
  assert.equal(ext.requests.at(-1).headers.Authorization, 'Bearer TOKEN');
});

test('with a server: config.js can also be written on one line', async () => {
  const ext = await openExtension({ config: 'var RELAY_CONFIG={backendUrl:"https://relay.example",token:"TOKEN"};' });
  assert.deepEqual(ext.requests.map((r) => r.url), ['https://relay.example/health']);
});

test('with a server: a saved key is used without testing, and can be removed', async () => {
  const ext = await openExtension({ config: SERVER_CONFIG });
  ext.$('apiKeyInput').value = 'KEY';
  await ext.save();
  assert.equal(ext.$('transferBtn').disabled, false);
  assert.equal(ext.isVisible('removeKeyBtn'), true);
  assert.match(ext.$('removeKeyBtn').textContent, /use the RelayAI server/);

  ext.requests.length = 0;
  await ext.click('captureBtn');
  await ext.click('transferBtn');
  assert.ok(ext.requests.length > 0);
  assert.ok(ext.requests.every((r) => !r.url.includes('relay.example')));

  await ext.click('removeKeyBtn');
  assert.match(ext.$('modeText').textContent, /Using the RelayAI server/);
  assert.equal(ext.requests.at(-1).url, 'https://relay.example/health');
});
