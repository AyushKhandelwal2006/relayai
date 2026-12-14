// Calls AI providers directly from the extension with the user's own key.
// Loaded by background.js (importScripts), popup.html and the backend tests.

// Every send function takes (prompt, settings) and resolves to { text, truncated }.
// settings: { provider, apiKey, model, baseUrl }
var PROVIDERS = {
  gemini: {
    name: 'Google Gemini',
    keyUrl: 'https://aistudio.google.com/apikey',
    defaultModel: 'gemini-3.8-flash',
    models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'],
    send: sendGemini
  },
  openai: {
    name: 'OpenAI',
    keyUrl: 'https://platform.openai.com/api-keys',
    defaultModel: 'gpt-6.2-sol',
    models: ['gpt-6.2-sol', 'gpt-6.3-astra', 'gpt-6-luna'],
    send: sendOpenAI
  },
  anthropic: {
    name: 'Anthropic Claude',
    keyUrl: 'https://platform.claude.com/settings/keys',
    defaultModel: 'claude-opus-5-5',
    models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
    send: sendAnthropic
  },
  groq: {
    name: 'Groq',
    keyUrl: 'https://console.groq.com/keys',
    defaultModel: 'openai/gpt-oss-120b',
    models: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'],
    send: sendGroq
  },
  openrouter: {
    name: 'OpenRouter',
    keyUrl: 'https://openrouter.ai/settings/keys',
    defaultModel: 'openai/gpt-6.2-sol',
    models: ['openai/gpt-6.2-sol', 'google/gemini-3.8-flash', 'anthropic/claude-sonnet-5.5'],
    send: sendOpenRouter
  },
  custom: {
    name: 'Custom (OpenAI-compatible)',
    keyUrl: null,
    defaultModel: '',
    models: [],
    send: sendCustom
  }
};

var REQUEST_TIMEOUT_MS = 5 * 60 * 1000;

function sendPrompt(prompt, settings) {
  return PROVIDERS[settings.provider].send(prompt, settings);
}

// ── One function per provider ──────────────────────────
async function sendGemini(prompt, settings) {
  var model = settings.model.replace(/^models\//, '');
  var json = await postJson(settings,
    'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
    { 'x-goog-api-key': settings.apiKey },
    {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.1, maxOutputTokens: 65536 }
    });

  var candidate = json.candidates && json.candidates[0];
  if (!candidate) throw declinedError(settings);
  var parts = (candidate.content && candidate.content.parts) || [];
  var text = parts.filter(function(p) { return !p.thought; }).map(function(p) { return p.text || ''; }).join('');
  if (!text && candidate.finishReason !== 'STOP' && candidate.finishReason !== 'MAX_TOKENS') throw declinedError(settings);
  return { text: text, truncated: candidate.finishReason === 'MAX_TOKENS' };
}

async function sendAnthropic(prompt, settings) {
  // Claude has no plain JSON mode, and current models reject temperature. The prompt asks for JSON instead.
  var json = await postJson(settings, 'https://api.anthropic.com/v1/messages', {
    'x-api-key': settings.apiKey,
    'anthropic-version': '2026-10-21',
    'anthropic-dangerous-direct-browser-access': 'true'
  }, {
    model: settings.model,
    max_tokens: 32000,
    messages: [{ role: 'user', content: prompt }]
  });

  if (json.stop_reason === 'refusal') throw declinedError(settings);
  return {
    // Thinking blocks can come before the text.
    text: (json.content || []).filter(function(b) { return b.type === 'text'; }).map(function(b) { return b.text; }).join(''),
    truncated: json.stop_reason === 'max_tokens'
  };
}

function sendOpenAI(prompt, settings) {
  return sendChatCompletion(prompt, settings, 'https://api.openai.com/v1');
}

function sendGroq(prompt, settings) {
  // Groq's default limit can be as low as 1024 tokens, which would cut every summary off.
  return sendChatCompletion(prompt, settings, 'https://api.groq.com/openai/v1', { max_completion_tokens: 32768 });
}

function sendOpenRouter(prompt, settings) {
  return sendChatCompletion(prompt, settings, 'https://openrouter.ai/api/v1');
}

function sendCustom(prompt, settings) {
  return sendChatCompletion(prompt, settings, settings.baseUrl);
}

// ── Shared by the OpenAI-compatible providers ──────────
async function sendChatCompletion(prompt, settings, baseUrl, extra) {
  var url = baseUrl + '/chat/completions';
  // Local servers such as Ollama need no key.
  var headers = settings.apiKey ? { 'Authorization': 'Bearer ' + settings.apiKey } : {};
  var body = Object.assign({ model: settings.model, messages: [{ role: 'user', content: prompt }] }, extra);

  var json;
  try {
    json = await postJson(settings, url, headers, Object.assign({ response_format: { type: 'json_object' } }, body));
  } catch (err) {
    // Not every model or server has JSON mode. The prompt also asks for JSON, so it works without.
    if (err.status !== 400 || !/json|response_format/i.test(err.message)) throw err;
    json = await postJson(settings, url, headers, body);
  }

  var choice = json.choices && json.choices[0];
  // OpenRouter reports some failures inside a successful response.
  var failure = json.error || (choice && choice.error);
  if (failure) throw providerError(settings, Number(failure.code) || 502, { error: failure });
  if (!choice || !choice.message) throw providerError(settings, 502, {});
  if (choice.message.refusal || choice.finish_reason === 'content_filter') throw declinedError(settings);
  return { text: choice.message.content || '', truncated: choice.finish_reason === 'length' };
}

// ── Requests and errors ────────────────────────────────
async function postJson(settings, url, headers, body) {
  var res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(settings.timeoutMs || REQUEST_TIMEOUT_MS)
    });
  } catch (err) {
    var reason = err.name === 'TimeoutError' ? ' took too long to answer.' : ' could not be reached. Check your connection' +
      (settings.provider === 'custom' ? ', the base URL and that the server allows requests from extensions.' : '.');
    throw new Error(PROVIDERS[settings.provider].name + reason);
  }

  var json = await res.json().catch(function() { return {}; });
  if (!res.ok) throw providerError(settings, res.status, json);
  return json;
}

function declinedError(settings) {
  return new Error(PROVIDERS[settings.provider].name + ' declined to answer. Try another model or provider.');
}

// Returns an Error with the HTTP status, and retryable: false when trying again can't help.
function providerError(settings, status, json) {
  var name   = PROVIDERS[settings.provider].name;
  var detail = (json && json.error) || {};
  var said   = typeof detail === 'string' ? detail : String(detail.message || '');
  var codes  = JSON.stringify(detail);
  var message;
  var retryable = true;

  // Gemini answers 400, not 401, for a wrong key.
  if (status === 401 || /API_KEY_INVALID/.test(codes)) {
    message = name + ' did not accept the API key. Check it in Settings.';
  } else if (status === 402 || /insufficient_quota|enforced_spend_limit_reached/.test(codes)) {
    message = name + ': this account is out of credit or over its spending limit.';
    retryable = false;
  } else if (status === 429) {
    message = name + ' rate limit reached. Wait a minute and try again.';
  } else if (status === 404) {
    message = name + ' could not find the model "' + settings.model + '". Check the name in Settings.';
  } else if (status === 413) {
    message = 'This chat is too large for ' + name + ' with this model or plan. Try another model or provider.';
  } else if (status >= 500) {
    message = name + ' is having problems (' + status + '). Try again shortly.';
  } else {
    message = name + ' returned an error (' + status + ')' + (said ? ': ' + said.slice(0, 200) : '');
  }

  var err = new Error(message);
  err.status = status;
  err.retryable = retryable;
  return err;
}

// ── Settings ───────────────────────────────────────────
// Trims the form values. Throws an Error with a message for the user if something is missing.
function cleanSettings(form) {
  var settings = {
    provider: form.provider,
    apiKey:   form.apiKey.trim(),
    model:    form.model.trim() || PROVIDERS[form.provider].defaultModel
  };

  if (settings.provider === 'custom') {
    settings.baseUrl = cleanBaseUrl(form.baseUrl);
  } else if (!settings.apiKey) {
    throw new Error('Paste your API key first.');
  }
  if (!settings.model) throw new Error('Enter a model name.');
  // Header values can't hold other characters, and no real key does.
  if (!/^[\x21-\x7e]*$/.test(settings.apiKey)) throw new Error('The API key contains spaces or unusual characters. Copy it again.');
  return settings;
}

function cleanBaseUrl(text) {
  var url;
  try {
    url = new URL(text.trim());
  } catch (err) {
    throw new Error('Enter the full base URL, such as https://example.com/v1');
  }
  var isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  // Plain http would send the key and the chat unencrypted.
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal)) {
    throw new Error('The base URL must start with https:// (http:// works only for localhost).');
  }
  // People often paste the full endpoint.
  return url.origin + url.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
}

if (typeof module !== 'undefined') module.exports = { PROVIDERS, sendPrompt, cleanSettings };
