// Run with: npm test. Gemini is mocked, so no API key or network is needed.
process.env.RELAY_API_TOKEN  = 'test-token';
process.env.EXTENSION_ORIGIN = 'chrome-extension://testextension';
process.env.GEMINI_API_KEY   = 'unused';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const app = require('./server');
const { buildPrompt } = require('../prompt-builder');

let server;
let baseUrl;
let prompts; // every prompt sent to the fake Gemini
let replies; // what it answers, in order
let nextIp = 1;

// A fenced reply that stops partway through, as Gemini's does at its output limit
const TRUNCATED = '```json\n{"title":"Shop","codeFiles":[{"filename":"a.js"},{"latestCode":"const secret';

GoogleGenerativeAI.prototype.getGenerativeModel = () => ({
  generateContent: async (prompt) => {
    prompts.push(prompt);
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    const text = typeof reply === 'string' ? reply : JSON.stringify(reply);
    const finishReason = text === TRUNCATED ? 'MAX_TOKENS' : 'STOP';
    return { response: { text: () => text, candidates: [{ finishReason }] } };
  }
});

before(async () => {
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  baseUrl = 'http://localhost:' + server.address().port;
});
after(() => server.close());
beforeEach(() => { prompts = []; replies = []; });

const messages = [
  { role: 'user', text: 'Help me build a login endpoint in Express with JWT', codeBlocks: [] },
  { role: 'assistant', text: '', codeBlocks: [{ language: 'javascript', code: 'jwt.sign({ id }, secret)' }] }
];
const transfer = { messages, source: 'gemini', target: 'perplexity' };

// Each call gets its own client IP unless one is given, so the rate limiter stays out of the way.
async function post(path, body, headers) {
  const res = await fetch(baseUrl + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer test-token',
      'X-Forwarded-For': '10.0.0.' + nextIp++,
      ...headers
    },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });
  return { status: res.status, json: await res.json() };
}

test('rejects requests without the right token', async () => {
  for (const path of ['/api/parse-context', '/api/classify-chat']) {
    assert.equal((await post(path, transfer, { Authorization: '' })).status, 401);
    assert.equal((await post(path, transfer, { Authorization: 'Bearer wrong' })).status, 401);
  }
  assert.equal(prompts.length, 0);
});

test('/health answers without a token, so the popup can wake the server', async () => {
  const res = await fetch(baseUrl + '/health');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'ok');
});

test('CORS allows only the extension origin', async () => {
  const preflight = async (origin) => {
    const res = await fetch(baseUrl + '/api/parse-context', {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type'
      }
    });
    return res.headers;
  };
  const allowed = await preflight('chrome-extension://testextension');
  assert.equal(allowed.get('access-control-allow-origin'), 'chrome-extension://testextension');
  assert.match(allowed.get('access-control-allow-headers'), /Authorization/);
  assert.equal((await preflight('https://evil.example')).get('access-control-allow-origin'), null);
});

test('rate limit counts each client behind the proxy separately', async () => {
  const from = (ip) => post('/api/parse-context', {}, { 'X-Forwarded-For': ip });
  for (let i = 0; i < 10; i++) assert.equal((await from('203.0.113.1')).status, 400);
  assert.equal((await from('203.0.113.1')).status, 429);
  assert.equal((await from('203.0.113.2')).status, 400);
});

test('invalid requests get a 400 that names the problem', async () => {
  const withMessage = (m) => ({ ...transfer, messages: [messages[0], m] });
  const cases = [
    [{}, /messages array is required/],
    [{ ...transfer, messages: 'hi' }, /messages array is required/],
    [withMessage(null), /messages\[1\] must be an object/],
    [withMessage({ text: 'hi' }), /messages\[1\]\.role/],
    [withMessage({ role: 5, text: 'hi' }), /messages\[1\]\.role/],
    [withMessage({ role: 'user' }), /messages\[1\]\.text/],
    [withMessage({ role: 'user', text: { a: 1 } }), /messages\[1\]\.text/],
    [withMessage({ role: 'user', text: '', codeBlocks: 'x' }), /codeBlocks must be an array/],
    [withMessage({ role: 'user', text: '', codeBlocks: [{ code: 1 }] }), /codeBlocks\[0\]\.code/],
    [{ ...transfer, messages: Array(2001).fill(messages[0]) }, /Too many messages/],
    [{ ...transfer, source: 'myspace' }, /source must be one of/],
    [{ ...transfer, target: undefined }, /target must be one of/],
    [{ ...transfer, chatType: 'toString' }, /chatType must be one of/],
    ['{not json', /not valid JSON/]
  ];
  for (const [body, expected] of cases) {
    const { status, json } = await post('/api/parse-context', body);
    assert.equal(status, 400);
    assert.match(json.error, expected);
  }
  assert.equal(prompts.length, 0);
});

test('classify-chat returns the type, or general when Gemini invents one', async () => {
  replies = [{ chatType: 'learning' }, { chatType: 'cooking' }];
  assert.equal((await post('/api/classify-chat', { messages })).json.chatType, 'learning');
  assert.equal((await post('/api/classify-chat', { messages })).json.chatType, 'general');
});

test('parse-context uses the chosen type and records the chosen platforms', async () => {
  replies = [{ title: 'Essay', draft: 'Once upon a time', keyPoints: 'not a list' }];
  const { status, json } = await post('/api/parse-context', { ...transfer, chatType: 'research' });

  assert.equal(status, 200);
  assert.equal(prompts.length, 1); // no extra classification
  assert.match(prompts[0], /"keyPoints"/);
  assert.equal(json.manifest.chatType, 'research');
  assert.deepEqual(json.manifest.keyPoints, []);
  assert.equal(json.manifest._meta.source, 'gemini');
  assert.equal(json.manifest._meta.target, 'perplexity');
});

test('parse-context classifies the chat first when no type is given', async () => {
  replies = [{ chatType: 'coding' }, { title: 'Login API', techStack: { backend: ['Express'] } }];
  const { json } = await post('/api/parse-context', transfer);

  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /"codeFiles"/);
  assert.equal(json.manifest.chatType, 'coding');
  assert.deepEqual(json.manifest.techStack.backend, ['Express']);
  assert.deepEqual(json.manifest.techStack.frontend, []);
});

test('each type asks Gemini for its own format', async () => {
  const fields = { coding: 'techStack', learning: 'openDoubts', research: 'draft', general: 'unresolved' };
  for (const [chatType, field] of Object.entries(fields)) {
    prompts = [];
    replies = [{}];
    await post('/api/parse-context', { ...transfer, chatType });
    for (const other of Object.values(fields)) {
      assert.equal(prompts[0].includes('"' + other + '"'), other === field, chatType + ' / ' + other);
    }
  }
});

test('AI failures become clear errors', async () => {
  const cases = [
    ['no json here', 502, /malformed JSON/], // sent twice, because an unreadable reply is retried
    [new Error('API_KEY_INVALID'), 401, /Invalid Gemini API key/],
    [new Error('429 quota'), 429, /quota exceeded/]
  ];
  for (const [reply, status, expected] of cases) {
    replies = [reply, reply];
    const res = await post('/api/classify-chat', { messages });
    assert.equal(res.status, status);
    assert.match(res.json.error, expected);
  }
});

test('reads a reply wrapped in a code fence, including fences inside the JSON', async () => {
  const summary = { title: 'Docs', draft: 'Run:\n```sh\nnpm test\n```' };
  for (const open of ['```json\n', '```\n']) {
    prompts = [];
    replies = [open + JSON.stringify(summary) + '\n```\n'];
    const { status, json } = await post('/api/parse-context', { ...transfer, chatType: 'research' });
    assert.equal(status, 200);
    assert.equal(prompts.length, 1);
    assert.equal(json.manifest.draft, summary.draft);
  }
});

test('reads a reply with raw line breaks and tabs inside its strings', async () => {
  replies = ['{\n\t"title": "Say \\"hi\\"",\n\t"codeFiles": [{ "latestCode": "if (a) {\n\tb();\\n}" }]\n}'];
  const { status, json } = await post('/api/parse-context', { ...transfer, chatType: 'coding' });
  assert.equal(status, 200);
  assert.equal(prompts.length, 1);
  assert.equal(json.manifest.title, 'Say "hi"');
  assert.equal(json.manifest.codeFiles[0].latestCode, 'if (a) {\n\tb();\n}');
});

test('a truncated reply is retried once, asking for a shorter one', async () => {
  replies = [TRUNCATED, { title: 'Shop' }];
  const ok = await post('/api/parse-context', { ...transfer, chatType: 'coding' });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.manifest.title, 'Shop');
  assert.doesNotMatch(prompts[0], /got cut off/);
  assert.match(prompts[1], /got cut off/);

  prompts = [];
  replies = [TRUNCATED, TRUNCATED, { title: 'never reached' }];
  const failed = await post('/api/parse-context', { ...transfer, chatType: 'coding' });
  assert.equal(failed.status, 502);
  assert.equal(prompts.length, 2);
});

test('the raw reply is logged when parsing fails, except in production', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const logged = async (env) => {
    if (env) process.env.NODE_ENV = env;
    else delete process.env.NODE_ENV;
    errors.mock.resetCalls();
    replies = [TRUNCATED, TRUNCATED];
    await post('/api/parse-context', { ...transfer, chatType: 'coding' });
    return errors.mock.calls.map((call) => call.arguments.join(' ')).join('\n');
  };
  const original = process.env.NODE_ENV;
  t.after(() => {
    if (original === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = original;
  });

  assert.match(await logged(), /const secret/);
  const production = await logged('production');
  assert.match(production, /Cut off: true/);
  assert.doesNotMatch(production, /const secret/);
});

test('long chats keep the newest messages and all code', async () => {
  const longCode = 'x'.repeat(20000) + 'END_OF_CODE';
  const long = Array.from({ length: 300 }, (_, i) => ({
    role: 'user',
    text: 'message-' + i + '. ' + 'a'.repeat(2000),
    codeBlocks: i === 5 ? [{ language: 'js', code: longCode }] : []
  }));
  replies = [{ title: 'Long' }];
  const { status } = await post('/api/parse-context', { ...transfer, messages: long, chatType: 'coding' });

  assert.equal(status, 200);
  assert.ok(prompts[0].includes(longCode));
  assert.ok(prompts[0].includes('message-299.'));
  assert.ok(!prompts[0].includes('message-0.'));
  assert.ok(!prompts[0].includes('message-5.'));
  assert.ok(prompts[0].length < 200000);
});

test('buildPrompt renders every type, and old history without one', () => {
  const build = (m) => buildPrompt({ title: 'T', _meta: { source: 'gemini' }, ...m });

  const learning = build({ chatType: 'learning', openDoubts: ['why log n?'], understood: [] });
  assert.match(learning, /OPEN DOUBTS\n- why log n\?/);
  assert.match(learning, /previous Gemini session/);
  assert.doesNotMatch(learning, /WHAT I UNDERSTOOD/); // empty sections are left out

  assert.match(build({ chatType: 'research', draft: 'My draft', keyPoints: [{ point: 'P', source: 'S' }] }),
    /- P \(source: S\)[\s\S]*DRAFT SO FAR\nMy draft/);
  assert.match(build({ chatType: 'general', questions: [{ question: 'Q1', answer: 'A1' }] }), /Q: Q1\nA: A1/);
  assert.match(build({ chatType: 'coding', goal: 'Ship it' }), /GOAL\nShip it[\s\S]*TECH STACK/);
  assert.match(buildPrompt({ projectName: 'Old project' }), /previous AI session[\s\S]*PROJECT: Old project/);
});
