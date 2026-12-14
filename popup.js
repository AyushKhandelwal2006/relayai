var capturedData = null;
var currentManifest = null;
var currentTarget = 'claude';
var isTransferring = false;
var detectedPlatform = null;
var currentHostname = '';

var captureBtn      = document.getElementById('captureBtn');
var transferBtn     = document.getElementById('transferBtn');
var copyBtn         = document.getElementById('copyBtn');
var logBox          = document.getElementById('logBox');
var statusDot       = document.getElementById('statusDot');
var statusText      = document.getElementById('statusText');
var manifestPreview = document.getElementById('manifestPreview');
var manifestBox     = document.getElementById('manifestBox');
var chatTypeSelect  = document.getElementById('chatTypeSelect');
var chatTypeHint    = document.getElementById('chatTypeHint');
var captureId       = 0; // increases per capture, so a late detection result can be ignored

var SUPPORTED_SOURCES = {
  'chatgpt.com':           { id: 'chatgpt',    name: 'ChatGPT'    },
  'chat.openai.com':       { id: 'chatgpt',    name: 'ChatGPT'    },
  'gemini.google.com':     { id: 'gemini',     name: 'Gemini'     },
  'copilot.microsoft.com': { id: 'copilot',    name: 'Copilot'    },
  'perplexity.ai':         { id: 'perplexity', name: 'Perplexity' },
  'claude.ai':             { id: 'claude',     name: 'Claude'     }
};

// The ids match CHAT_TYPES in relayai-backend/shared/summarizer.js. An empty value lets the AI decide.
var CHAT_TYPES = [
  { id: '',         name: 'Detect automatically' },
  { id: 'coding',   name: 'Coding project'       },
  { id: 'learning', name: 'Study or learning'    },
  { id: 'research', name: 'Research or writing'  },
  { id: 'general',  name: 'General questions'    }
];

CHAT_TYPES.forEach(function(t) {
  chatTypeSelect.add(new Option(t.name, t.id));
});
chatTypeSelect.addEventListener('change', function() { chatTypeHint.textContent = ''; });

var TARGETS = [
  { id: 'claude',     name: 'Claude'     },
  { id: 'chatgpt',    name: 'ChatGPT'    },
  { id: 'gemini',     name: 'Gemini'     },
  { id: 'perplexity', name: 'Perplexity' }
];

chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
  var tab = tabs[0];
  if (!tab || !tab.url) { setStatus('red', 'Cannot detect page'); return; }

  currentHostname = new URL(tab.url).hostname;
  var platform = null;

  Object.keys(SUPPORTED_SOURCES).forEach(function(key) {
    if (currentHostname.includes(key)) platform = SUPPORTED_SOURCES[key];
  });

  if (platform) {
    detectedPlatform = platform;
    setStatus('green', platform.name + ' detected — ready to capture');
    captureBtn.disabled = false;
    // Never preselect the site the chat is already on.
    if (currentTarget === platform.id) {
      selectTarget(TARGETS.find(function(t) { return t.id !== platform.id; }));
    }
    renderTargetSelector();
  } else {
    setStatus('red', 'Open ChatGPT, Gemini, Copilot, Perplexity or Claude');
  }
});

function targetName(id) {
  return TARGETS.find(function(t) { return t.id === id; }).name;
}

function selectTarget(t) {
  currentTarget = t.id;
  renderTransferButton();
}

function renderTransferButton() {
  transferBtn.disabled = isTransferring || !canTransfer();
  document.getElementById('transferBtnContent').textContent =
    isTransferring ? 'Parsing with AI...' :
    canTransfer()  ? 'Transfer to ' + targetName(currentTarget) :
    'Set up your API key in Settings first';
}

function renderTargetSelector() {
  var container = document.getElementById('targetSelector');
  if (!container) return;

  var wrapper = document.createElement('div');

  var label = document.createElement('div');
  label.style.cssText = 'font-size:10px;color:#555;margin-bottom:6px;letter-spacing:.5px;';
  label.textContent = 'TRANSFER TO';
  wrapper.appendChild(label);

  var btnRow = document.createElement('div');
  btnRow.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;';

  TARGETS.forEach(function(t) {
    var isSource = t.id === detectedPlatform.id;
    var isActive = t.id === currentTarget;

    var btn = document.createElement('button');
    btn.textContent = t.name;
    btn.dataset.targetId = t.id;

    btn.style.cssText = 'padding:4px 10px;border-radius:6px;border:1px solid;font-size:11px;transition:all .15s;' +
      (isActive ? 'background:#6d56fa;color:#fff;border-color:#6d56fa;' : 'background:#111;color:#888;border-color:#222;') +
      (isSource  ? 'opacity:.4;cursor:not-allowed;' : 'cursor:pointer;');

    if (isSource) {
      btn.disabled = true;
    } else {
      btn.addEventListener('click', function() {
        selectTarget(t);
        renderTargetSelector();
      });
    }

    btnRow.appendChild(btn);
  });

  wrapper.appendChild(btnRow);
  container.replaceChildren(wrapper);
}

function setStep(n) {
  for (var i = 1; i <= 3; i++) {
    var circle = document.getElementById('sc' + i);
    var label  = document.getElementById('sl' + i);
    if (i < n)  { circle.classList.add('done'); circle.classList.remove('active'); circle.textContent = 'v'; }
    if (i === n){ circle.classList.add('active'); circle.classList.remove('done'); circle.textContent = i; }
    if (i > n)  { circle.classList.remove('done','active'); circle.textContent = i; }
    if (i < n)  { label.classList.add('active'); }
  }
  for (var j = 1; j <= 2; j++) {
    document.getElementById('line' + j).classList.toggle('done', j < n);
  }
}

function log(msg, type) {
  type = type || 'info';
  var div = document.createElement('div');
  div.className = type;
  div.textContent = msg;
  logBox.appendChild(div);
  logBox.scrollTop = logBox.scrollHeight;
}

function clearLog() { logBox.replaceChildren(); }

function setStatus(color, text) {
  statusDot.className = 'dot ' + color;
  statusText.textContent = text;
}

captureBtn.addEventListener('click', function() {
  captureBtn.disabled = true;
  document.getElementById('captureBtnContent').textContent = 'Capturing...';
  clearLog();
  setStatus('amber', 'Scraping conversation...');
  log('Connecting to page...', 'info');

  chrome.runtime.sendMessage({ action: 'CAPTURE_CONTEXT' }, function(response) {
    document.getElementById('captureBtnContent').textContent = 'Capture Context';
    captureBtn.disabled = false;

    if (response && response.success) {
      capturedData = response.data;
      currentManifest = null;
      var count = (capturedData && capturedData.messages) ? capturedData.messages.length : 0;
      setStatus('green', 'Captured ' + count + ' messages');
      setStep(2);
      log('Captured ' + count + ' messages', 'ok');
      log('Source: ' + (capturedData.source || currentHostname), 'info');
      renderManifestPreview(null);
      manifestPreview.style.display = 'block';
      detectChatType();
    } else {
      setStatus('red', 'Capture failed');
      log('Error: ' + ((response && response.error) || 'Unknown error'), 'err');
    }
  });
});

function detectChatType() {
  var id = ++captureId;
  chatTypeSelect.value = '';
  chatTypeHint.textContent = '';
  if (!canTransfer()) return; // there is no AI to ask yet
  chatTypeHint.textContent = 'Detecting...';

  chrome.runtime.sendMessage({ action: 'CLASSIFY_CHAT', data: capturedData }, function(response) {
    // Ignore the result if there was a newer capture, or the user already chose a type.
    if (id !== captureId || chatTypeSelect.value !== '') return;

    if (response && response.success) {
      showDetectedType(response.chatType);
      log('Chat type: ' + chatTypeSelect.selectedOptions[0].text, 'ok');
    } else {
      chatTypeHint.textContent = '';
      log('Could not detect the chat type: ' + ((response && response.error) || 'Unknown error'), 'err');
      log('Choose one above, or transfer to try again', 'info');
    }
  });
}

function showDetectedType(chatType) {
  chatTypeSelect.value = chatType;
  chatTypeHint.textContent = 'Detected';
}

// Everything below shows AI output, so it only ever goes in through textContent.
function el(tag, className, text) {
  var node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function row(label, value) {
  var div = el('div', 'm-row');
  div.appendChild(el('span', 'm-label', label));
  div.appendChild(el('span', 'm-value', value));
  return div;
}

function badgeRow(label, items, badgeClass) {
  var div = row(label, '');
  items.forEach(function(item) {
    div.lastChild.appendChild(el('span', 'm-badge ' + (badgeClass || ''), item));
  });
  return div;
}

function shorten(text, max) {
  text = String(text || '');
  return text.length > max ? text.slice(0, max) + '...' : text;
}

function stackOf(manifest) {
  var stack = manifest.techStack || {};
  return [].concat(stack.frontend || [], stack.backend || [], stack.database || []);
}

function renderManifestPreview(manifest) {
  if (!manifest) {
    manifestBox.replaceChildren(row('Status', 'Ready — check the chat type, then click Transfer'));
    return;
  }

  var rows = [
    row('Title', manifestTitle(manifest)),
    row('Summary', shorten(manifest.summary, 120))
  ];
  function addList(label, items, toText, badgeClass) {
    if (items && items.length) rows.push(badgeRow(label, items.map(toText), badgeClass));
  }
  function addText(label, text) {
    if (text) rows.push(row(label, shorten(text, 100)));
  }
  function short(item) { return shorten(item, 60); }

  if (manifest.chatType === 'learning') {
    addText('Topic', manifest.topic);
    addList('Explained', manifest.explained, function(e) { return short(e.concept); });
    addList('Understood', manifest.understood, short, 'file');
    addList('Doubts', manifest.openDoubts, short, 'error');
    addList('Next', manifest.nextTopics, short);
  } else if (manifest.chatType === 'research') {
    addText('Topic', manifest.topic);
    addList('Key points', manifest.keyPoints, function(k) { return short(k.point); });
    addText('Draft', manifest.draft);
    addList('Left to do', manifest.remaining, short);
  } else if (manifest.chatType === 'general') {
    addList('Questions', manifest.questions, function(q) { return short(q.question); });
    addList('Unresolved', manifest.unresolved, short, 'error');
  } else {
    addText('Goal', manifest.goal);
    addList('Stack', stackOf(manifest), String);
    addList('Endpoints', manifest.apiEndpoints, function(e) { return e.method + ' ' + e.path; });
    addList('Files', manifest.codeFiles, function(f) { return f.filename; }, 'file');
    addList('Errors', manifest.errorsEncountered, function(e) { return shorten(e.error, 30); }, 'error');
    addList('Done', manifest.completedFeatures, short, 'file');
    addList('Next', manifest.nextSteps, short);
    addText('Status', manifest.currentStatus);
  }
  manifestBox.replaceChildren.apply(manifestBox, rows);
}

copyBtn.addEventListener('click', function() {
  if (!currentManifest) { log('No manifest yet — transfer first', 'err'); return; }
  navigator.clipboard.writeText(JSON.stringify(currentManifest, null, 2)).then(function() {
    copyBtn.textContent = 'Copied!';
    setTimeout(function() { copyBtn.textContent = 'Copy Manifest'; }, 2000);
  });
});

transferBtn.addEventListener('click', function() {
  if (!capturedData || !canTransfer()) return;
  var target     = currentTarget; // the selection can change while the request runs
  var targetText = targetName(target);
  var chatType   = chatTypeSelect.value;
  isTransferring = true;
  renderTransferButton();
  setStatus('amber', 'Generating manifest...');
  setStep(2);
  log('Sending to ' + (savedSettings ? PROVIDERS[savedSettings.provider].name : 'the RelayAI server') + '...', 'info');
  log('Target: ' + targetText, 'info');

  chrome.runtime.sendMessage({
    action:   'TRANSFER_CONTEXT',
    data:     capturedData,
    target:   target,
    chatType: chatType
  }, function(response) {
    isTransferring = false;
    renderTransferButton();

    if (response && response.success) {
      currentManifest = response.manifest;
      renderManifestPreview(currentManifest);
      if (chatTypeSelect.value === '') showDetectedType(currentManifest.chatType);
      setStep(3);
      setStatus('green', 'Transferred to ' + targetText + '!');
      log('Manifest generated', 'ok');
      log('Opening ' + targetText + ' in new tab', 'ok');
      saveToHistory(currentManifest, capturedData, target);
    } else {
      setStatus('red', 'Transfer failed');
      log('Error: ' + ((response && response.error) || 'Unknown error'), 'err');
      if (!savedSettings && response && response.error && response.error.includes('fetch')) {
        log('The RelayAI server could not be reached', 'info');
      }
    }
  });
});

function saveToHistory(manifest, rawData, target) {
  chrome.storage.local.get('relayai_history', function(data) {
    var history = data.relayai_history;
    if (!Array.isArray(history)) history = [];
    history.unshift({
      id: Date.now(),
      projectName: manifestTitle(manifest),
      chatType: manifest.chatType,
      summary: (manifest.summary || '').slice(0,100),
      stack: stackOf(manifest),
      messageCount: (rawData && rawData.messages) ? rawData.messages.length : 0,
      capturedAt: new Date().toISOString(),
      target: target,
      manifest: manifest
    });
    chrome.storage.local.set({ relayai_history: history.slice(0,20) });
  });
}

function renderHistory() {
  var list = document.getElementById('historyList');
  list.replaceChildren(el('div', 'empty-state', 'Loading...'));
  chrome.storage.local.get('relayai_history', function(data) {
    var history = data.relayai_history || [];
    if (!Array.isArray(history) || !history.length) {
      list.replaceChildren(el('div', 'empty-state', 'No transfers yet. Capture a conversation to get started.'));
      return;
    }

    list.replaceChildren.apply(list, history.map(historyItem));
  });
}

function historyItem(item) {
  var div = el('div', 'history-item');

  var top = el('div', 'hi-top');
  top.appendChild(el('span', 'hi-name', item.projectName));
  top.appendChild(el('span', 'hi-time', timeAgo(item.capturedAt)));
  div.appendChild(top);

  var type = CHAT_TYPES.find(function(t) { return t.id && t.id === item.chatType; });
  var details = (type ? [type.name] : []).concat((item.stack || []).slice(0, 5), (item.messageCount || 0) + ' msgs');
  div.appendChild(el('div', 'hi-stack', details.join(' · ')));
  div.appendChild(el('div', 'hi-summary', item.summary || ''));

  var actions = el('div', 'hi-actions');
  function addAction(label, className, onClick) {
    var btn = el('button', className, label);
    btn.addEventListener('click', function() { onClick(item.id); });
    actions.appendChild(btn);
  }
  addAction('Re-transfer', 'hi-btn', retransfer);
  addAction('Copy', 'hi-btn', copyHistoryItem);
  addAction('Delete', 'hi-btn danger', deleteHistoryItem);
  div.appendChild(actions);

  return div;
}

function retransfer(id) {
  chrome.storage.local.get('relayai_history', function(data) {
    var item = (data.relayai_history||[]).find(function(h) { return h.id === id; });
    if (item) chrome.runtime.sendMessage({ action: 'RETRANSFER_MANIFEST', manifest: item.manifest, target: item.target || 'claude' });
  });
}

function copyHistoryItem(id) {
  chrome.storage.local.get('relayai_history', function(data) {
    var item = (data.relayai_history||[]).find(function(h) { return h.id === id; });
    if (item) navigator.clipboard.writeText(JSON.stringify(item.manifest, null, 2));
  });
}

function deleteHistoryItem(id) {
  chrome.storage.local.get('relayai_history', function(data) {
    var filtered = (data.relayai_history||[]).filter(function(h) { return h.id !== id; });
    chrome.storage.local.set({ relayai_history: filtered }, renderHistory);
  });
}

function timeAgo(iso) {
  var diff = Date.now() - new Date(iso).getTime();
  var m = Math.floor(diff/60000), h = Math.floor(m/60), d = Math.floor(h/24);
  if (d > 0) return d + 'd ago';
  if (h > 0) return h + 'h ago';
  if (m > 0) return m + 'm ago';
  return 'just now';
}

function showTab(name) {
  document.querySelectorAll('.page').forEach(function(p) { p.classList.toggle('active', p.id === 'page-' + name); });
  document.querySelectorAll('.tab').forEach(function(t)  { t.classList.toggle('active', t.id === 'tab-' + name); });
}

document.getElementById('tab-transfer').addEventListener('click', function() { showTab('transfer'); });
document.getElementById('tab-settings').addEventListener('click', function() { showTab('settings'); });
document.getElementById('tab-history').addEventListener('click', function() {
  showTab('history');
  renderHistory();
});

document.getElementById('clearHistoryBtn').addEventListener('click', function() {
  // pendingManifest is a copy of the last summary that older versions saved.
  chrome.storage.local.remove(['relayai_history', 'pendingManifest'], renderHistory);
});

// ── Settings: use my own API key ───────────────────────
var savedSettings  = null;  // what is in storage, plus tested: true once Test key has passed
var serverExists   = false; // false in public releases, which have no config.js
var testedSettings = null;  // the last settings that passed Test key
var providerSelect = document.getElementById('providerSelect');
var baseUrlInput   = document.getElementById('baseUrlInput');
var apiKeyInput    = document.getElementById('apiKeyInput');
var modelInput     = document.getElementById('modelInput');
var settingsStatus = document.getElementById('settingsStatus');
var testKeyBtn     = document.getElementById('testKeyBtn');
var removeKeyBtn   = document.getElementById('removeKeyBtn');

Object.keys(PROVIDERS).forEach(function(id) {
  providerSelect.add(new Option(PROVIDERS[id].name, id));
});

chrome.storage.local.get(['relayai_provider', 'relayai_provider_draft'], function(data) {
  chrome.runtime.sendMessage({ action: 'HAS_SERVER' }, function(response) {
    serverExists = response === true;
    applySaved(data.relayai_provider || null);
    if (!canTransfer()) showTab('settings');
    if (data.relayai_provider_draft) restoreDraft(data.relayai_provider_draft);
    if (serverExists && !savedSettings) chrome.runtime.sendMessage({ action: 'WAKE_SERVER' });
  });
});

function sameSettings(a, b) {
  return Boolean(a && b) && ['provider', 'apiKey', 'model', 'baseUrl'].every(function(key) { return a[key] === b[key]; });
}

// Without our server, a key must be saved and have passed Test key.
function canTransfer() {
  return serverExists || Boolean(savedSettings && savedSettings.tested);
}

function introText() {
  if (serverExists) {
    return 'Use my own API key. Your chats go straight to the provider you pick, not to the RelayAI server. The key stays in this browser.';
  }
  if (!savedSettings) {
    return 'RelayAI needs an API key to summarize your chats. Pick a provider, paste your key, then click Test key and Save. ' +
      'A free Google Gemini key is the easiest way to start.';
  }
  if (!canTransfer()) return 'Your key is saved but not tested yet. Click Test key to finish.';
  return 'Your chats go straight to the provider you pick. The key stays in this browser.';
}

function modeText() {
  if (!savedSettings) return serverExists ? 'Using the RelayAI server' : 'No key set';
  return 'Using ' + aiName() + (canTransfer() ? '' : ' (not tested)');
}

function applySaved(settings) {
  savedSettings = settings;
  providerSelect.value = settings ? settings.provider : 'gemini';
  removeKeyBtn.hidden = !settings;
  removeKeyBtn.textContent = serverExists ? 'Remove key and use the RelayAI server' : 'Remove key';
  document.getElementById('settingsIntro').textContent = introText();
  document.getElementById('modeText').textContent = 'RelayAI v2.0 · ' + modeText();
  renderProviderFields();
  renderTransferButton();
}

function aiName() {
  return savedSettings.provider === 'custom' ? 'your custom provider' : 'your ' + PROVIDERS[savedSettings.provider].name + ' key';
}

// Fills the form for the selected provider, with the saved values if it is the saved one.
function renderProviderFields() {
  var provider = PROVIDERS[providerSelect.value];
  var isCustom = providerSelect.value === 'custom';
  var saved = savedSettings && savedSettings.provider === providerSelect.value ? savedSettings : {};

  document.getElementById('baseUrlField').hidden = !isCustom;
  document.getElementById('apiKeyLabel').textContent = isCustom ? 'API key (leave empty if not needed)' : 'API key';
  var keyLink = document.getElementById('keyLink');
  keyLink.hidden = !provider.keyUrl;
  if (provider.keyUrl) keyLink.href = provider.keyUrl;

  baseUrlInput.value = saved.baseUrl || '';
  apiKeyInput.value = saved.apiKey || '';
  modelInput.value = saved.model || provider.defaultModel;
  document.getElementById('modelList').replaceChildren.apply(document.getElementById('modelList'),
    provider.models.map(function(m) { return new Option(m, m); }));
  showSettingsStatus('');
}

function showSettingsStatus(text, type) {
  settingsStatus.className = 'settings-status ' + (type || '');
  settingsStatus.textContent = text;
}

// Reads the form and passes valid settings to use(). Chrome asks before the extension may call a custom server.
function withFormSettings(use) {
  var settings;
  try {
    settings = cleanSettings({
      provider: providerSelect.value,
      apiKey:   apiKeyInput.value,
      model:    modelInput.value,
      baseUrl:  baseUrlInput.value
    });
  } catch (err) {
    showSettingsStatus(err.message, 'err');
    return;
  }
  if (settings.provider !== 'custom') { use(settings); return; }

  // Chrome's prompt can close the popup, so keep what was typed until it is answered.
  chrome.storage.local.set({ relayai_provider_draft: settings });
  // Must run directly in the click, or Chrome refuses to show its prompt.
  chrome.permissions.request({ origins: [new URL(settings.baseUrl).origin + '/*'] }, function(granted) {
    chrome.storage.local.remove('relayai_provider_draft');
    if (granted) use(settings);
    else showSettingsStatus('RelayAI needs permission to contact that server.', 'err');
  });
}

function restoreDraft(draft) {
  chrome.storage.local.remove('relayai_provider_draft');
  providerSelect.value = draft.provider;
  renderProviderFields();
  baseUrlInput.value = draft.baseUrl;
  apiKeyInput.value = draft.apiKey;
  modelInput.value = draft.model;
  showSettingsStatus('Not saved yet. Click Test key or Save to continue.');
  showTab('settings');
}

providerSelect.addEventListener('change', renderProviderFields);

testKeyBtn.addEventListener('click', function() {
  withFormSettings(function(settings) {
    testKeyBtn.disabled = true;
    showSettingsStatus('Testing...');
    sendPrompt('Reply with this JSON and nothing else: {"ok": true}', Object.assign({ timeoutMs: 30000 }, settings)).then(function() {
      testedSettings = settings;
      if (sameSettings(settings, savedSettings)) saveSettings(settings, 'The key works with ' + settings.model + '.');
      else showSettingsStatus('The key works with ' + settings.model + '. Click Save to use it.', 'ok');
    }, function(err) {
      showSettingsStatus(err.message, 'err');
    }).finally(function() {
      testKeyBtn.disabled = false;
    });
  });
});

document.getElementById('settingsForm').addEventListener('submit', function(event) {
  event.preventDefault();
  withFormSettings(function(settings) {
    saveSettings(settings, 'Saved.');
  });
});

function saveSettings(settings, message) {
  var saved = Object.assign({}, settings);
  if (sameSettings(settings, testedSettings)) saved.tested = true;

  chrome.storage.local.set({ relayai_provider: saved }, function() {
    applySaved(saved);
    if (canTransfer()) showSettingsStatus(message + ' RelayAI now uses ' + aiName() + '.', 'ok');
    else showSettingsStatus(message + ' Now click Test key to finish.');
  });
}

removeKeyBtn.addEventListener('click', function() {
  chrome.storage.local.remove('relayai_provider', function() {
    applySaved(null);
    showSettingsStatus(serverExists ? 'Key removed. RelayAI now uses its own server.' : 'Key removed.', 'ok');
    if (serverExists) chrome.runtime.sendMessage({ action: 'WAKE_SERVER' });
  });
});
