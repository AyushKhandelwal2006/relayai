// The shared parsing code and the extension's provider layer. fetch is mocked, so no keys are needed.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { extractJson, generateJson, summarizeConversation } = require('./shared/summarizer');
const { PROVIDERS, sendPrompt, cleanSettings } = require('../providers');
const manifest = require('../manifest.json');

// ── Shared parsing and retries ─────────────────────────
// Answers with the given replies in order. An Error is thrown; a string becomes a complete reply.
function fakeAi(...replies) {
  const send = async (prompt) => {
    send.prompts.push(prompt);
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return typeof reply === 'string' ? { text: reply, truncated: false } : reply;
  };
  send.prompts = [];
  return send;
}

function apiError(status, extra) {
  return Object.assign(new Error('failed'), { status }, extra);
}

test('extractJson reads JSON however it is wrapped', () => {
  const expected = { a: 'x\ny', code: '```js\nhi\n```' };
  const json = JSON.stringify(expected);
  const wrapped = [
    json,
    '```json\n' + json + '\n```',
    '```\n' + json + '\n```\n',
    'Here you go:\n' + json + '\nAnything else?',
    '<think>Maybe {"a": 1}?</think>\n' + json,
    json.replace('x\\ny', 'x\ny') // a raw line break inside a string
  ];
  for (const text of wrapped) assert.deepEqual(extractJson(text), expected);
});

test('extractJson reports unreadable replies without quoting them', () => {
  for (const text of ['', 'sorry', '{"secret": "cut o']) {
    assert.throws(() => extractJson(text), (err) => err instanceof SyntaxError && !err.message.includes('secret'));
  }
});

test('generateJson retries an unreadable reply once, asking for less only if it was cut off', async () => {
  const cutOff = fakeAi({ text: '{"a": "b', truncated: true }, '{"a": 1}');
  assert.deepEqual((await generateJson(cutOff, 'PROMPT', { maxAttempts: 1 })).json, { a: 1 });
  assert.match(cutOff.prompts[1], /^PROMPT[\s\S]*got cut off/);

  const broken = fakeAi('nope', 'nope', '{"a": 1}');
  await assert.rejects(generateJson(broken, 'PROMPT'), SyntaxError);
  assert.deepEqual(broken.prompts, ['PROMPT', 'PROMPT']);
});

test('generateJson waits and retries only errors that can pass', async () => {
  const waits = [];
  const options = { sleep: async (ms) => { waits.push(ms); } };

  const flaky = fakeAi(apiError(429), apiError(529), '{"a": 1}');
  assert.equal((await generateJson(flaky, 'P', options)).attempt, 3);
  assert.deepEqual(waits, [12000, 4000]);

  for (const err of [apiError(401), apiError(429, { retryable: false }), new Error('offline')]) {
    const failing = fakeAi(err, '{"a": 1}');
    await assert.rejects(generateJson(failing, 'P', options), err);
    assert.equal(failing.prompts.length, 1);
  }
});

test('summarizeConversation detects the type, then uses its format', async () => {
  const ai = fakeAi('{"chatType": "learning"}', '{"title": "Trees"}');
  const result = await summarizeConversation(ai, [{ role: 'user', text: 'What is a tree?' }], { source: 'claude', target: 'gemini' });
  assert.match(ai.prompts[1], /"openDoubts"/);
  assert.equal(result.chatType, 'learning');
  assert.deepEqual(result.openDoubts, []);
  assert.equal(result._meta.target, 'gemini');
});

// ── Provider request formats ───────────────────────────
let requests;
let responses;
beforeEach(() => { requests = []; responses = []; });

globalThis.fetch = async (url, init) => {
  requests.push({ url, headers: init.headers, body: JSON.parse(init.body) });
  const { status = 200, body } = responses.shift();
  return new Response(JSON.stringify(body), { status });
};

const settingsFor = (provider) => ({ provider, apiKey: 'KEY', model: 'some/model', baseUrl: 'https://ai.example/v1' });
const chatReply = (content, finish_reason = 'stop') => ({ body: { choices: [{ message: { content }, finish_reason }] } });

test('Gemini request and reply', async () => {
  responses = [{ body: { candidates: [{
    finishReason: 'MAX_TOKENS',
    content: { parts: [{ text: 'thinking', thought: true }, { text: '{"a"' }, { text: ':1' }] }
  }] } }];
  const reply = await sendPrompt('PROMPT', { ...settingsFor('gemini'), model: 'models/gemini-x' });

  assert.equal(requests[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent');
  assert.equal(requests[0].headers['x-goog-api-key'], 'KEY');
  assert.equal(requests[0].body.contents[0].parts[0].text, 'PROMPT');
  assert.equal(requests[0].body.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(reply, { text: '{"a":1', truncated: true });
});

test('Anthropic request and reply', async () => {
  responses = [{ body: { stop_reason: 'max_tokens', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"a":1' }] } }];
  const reply = await sendPrompt('PROMPT', settingsFor('anthropic'));

  const { url, headers, body } = requests[0];
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  assert.equal(headers['x-api-key'], 'KEY');
  assert.equal(headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.ok(headers['anthropic-version']);
  assert.ok(body.max_tokens > 0);
  assert.deepEqual(body.messages, [{ role: 'user', content: 'PROMPT' }]);
  assert.ok(!('temperature' in body)); // current Claude models reject it
  assert.deepEqual(reply, { text: '{"a":1', truncated: true });
});

test('OpenAI-compatible requests and replies', async () => {
  const urls = {
    openai:     'https://api.openai.com/v1/chat/completions',
    groq:       'https://api.groq.com/openai/v1/chat/completions',
    openrouter: 'https://openrouter.ai/api/v1/chat/completions',
    custom:     'https://ai.example/v1/chat/completions'
  };
  for (const [provider, url] of Object.entries(urls)) {
    requests = [];
    responses = [chatReply('{"a":1', 'length')];
    const reply = await sendPrompt('PROMPT', settingsFor(provider));
    assert.equal(requests[0].url, url);
    assert.equal(requests[0].headers.Authorization, 'Bearer KEY');
    assert.equal(requests[0].body.model, 'some/model');
    assert.deepEqual(requests[0].body.messages, [{ role: 'user', content: 'PROMPT' }]);
    assert.deepEqual(requests[0].body.response_format, { type: 'json_object' });
    assert.equal(requests[0].body.max_completion_tokens, provider === 'groq' ? 32768 : undefined);
    assert.deepEqual(reply, { text: '{"a":1', truncated: true });
  }
});

test('a custom server without a key gets no Authorization header', async () => {
  responses = [chatReply('{}')];
  await sendPrompt('PROMPT', { ...settingsFor('custom'), apiKey: '' });
  assert.ok(!('Authorization' in requests[0].headers));
});

test('falls back when a model has no JSON mode', async () => {
  responses = [{ status: 400, body: { error: { message: "'response_format.type' is not supported" } } }, chatReply('{}')];
  await sendPrompt('PROMPT', settingsFor('custom'));
  assert.equal(requests.length, 2);
  assert.ok(!('response_format' in requests[1].body));
});

test('errors are explained, with a status for the retry logic', async () => {
  const cases = [
    ['openai',     401, { error: { code: 'invalid_api_key', message: 'Incorrect API key provided: KEY' } }, /did not accept the API key/, true],
    ['anthropic',  401, { error: { type: 'authentication_error' } }, /Anthropic Claude did not accept/, true],
    ['gemini',     400, { error: { message: 'API key not valid', details: [{ reason: 'API_KEY_INVALID' }] } }, /did not accept/, true],
    ['groq',       429, { error: { message: 'slow down' } }, /rate limit/, true],
    ['openai',     429, { error: { code: 'insufficient_quota' } }, /out of credit/, false],
    ['openrouter', 402, { error: { code: 402 } }, /out of credit/, false],
    ['groq',       413, { error: { message: 'too large' } }, /too large/, true],
    ['openai',     404, { error: { code: 'model_not_found' } }, /could not find the model "some\/model"/, true],
    ['anthropic',  529, { error: { type: 'overloaded_error' } }, /having problems/, true],
    ['custom',     400, { error: 'context too long' }, /\(400\): context too long/, true],
    // OpenRouter can report an error inside a 200 response
    ['openrouter', 200, { error: { code: 429, message: 'upstream' } }, /rate limit/, true]
  ];
  for (const [provider, status, body, expected, retryable] of cases) {
    responses = [{ status, body }];
    await assert.rejects(sendPrompt('PROMPT', settingsFor(provider)), (err) => {
      assert.match(err.message, expected);
      assert.equal(err.status, status === 200 ? 429 : status);
      assert.equal(err.retryable, retryable);
      assert.ok(!err.message.includes('KEY'));
      return true;
    });
  }
});

test('a declined request says so', async () => {
  const cases = [
    ['anthropic', { stop_reason: 'refusal', content: [] }],
    ['gemini',    { promptFeedback: { blockReason: 'SAFETY' } }],
    ['openai',    { choices: [{ message: { content: null, refusal: 'No' }, finish_reason: 'stop' }] }]
  ];
  for (const [provider, body] of cases) {
    responses = [{ body }];
    await assert.rejects(sendPrompt('PROMPT', settingsFor(provider)), /declined to answer/);
  }
});

test('cleanSettings fills in defaults and rejects incomplete forms', () => {
  const form = (over) => ({ provider: 'openai', apiKey: ' KEY\n', model: '', baseUrl: '', ...over });
  assert.deepEqual(cleanSettings(form()), { provider: 'openai', apiKey: 'KEY', model: PROVIDERS.openai.defaultModel });
  assert.throws(() => cleanSettings(form({ apiKey: ' ' })), /Paste your API key/);
  assert.throws(() => cleanSettings(form({ apiKey: 'two keys' })), /spaces or unusual/);

  const custom = (baseUrl, model = 'm') => cleanSettings(form({ provider: 'custom', apiKey: '', model, baseUrl })).baseUrl;
  assert.equal(custom('https://ai.example/v1/'), 'https://ai.example/v1');
  assert.equal(custom('https://ai.example/v1/chat/completions'), 'https://ai.example/v1');
  assert.equal(custom('http://localhost:11434/v1'), 'http://localhost:11434/v1');
  assert.throws(() => custom('http://ai.example/v1'), /https/);
  assert.throws(() => custom('ai.example'), /full base URL/);
  assert.throws(() => custom('https://ai.example/v1', ''), /model name/);
});

test('the manifest allows every built-in provider', async () => {
  for (const provider of Object.keys(PROVIDERS).filter((id) => id !== 'custom')) {
    requests = [];
    responses = [{ status: 401, body: {} }];
    await assert.rejects(sendPrompt('PROMPT', settingsFor(provider)));
    assert.ok(manifest.host_permissions.includes(new URL(requests[0].url).origin + '/*'), provider);
  }
});
