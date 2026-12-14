importScripts('prompt-builder.js', 'providers.js', 'relayai-backend/shared/summarizer.js');

// Reads our server's address and token from config.js. Returns null when there is no token:
// public releases leave the file out, and people use their own API key.
// It is read as text because importScripts() on a missing file puts an error on the extension's card.
async function getServer() {
  var text = await fetch(chrome.runtime.getURL('config.js')).then(function(res) {
    return res.ok ? res.text() : '';
  }).catch(function() { return ''; });

  function valueOf(name) {
    var match = text.match(new RegExp('(?:^|[{,])\\s*' + name + '\\s*:\\s*[\'"]([^\'"]+)', 'm'));
    return match ? match[1] : '';
  }
  var server = { url: valueOf('backendUrl').replace(/\/$/, ''), token: valueOf('token') };
  return server.url && server.token ? server : null;
}

// By default, content scripts on the AI sites could read the user's API key from storage.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

// AI sites and their proxies reject long URLs, typically somewhere past 8KB.
var MAX_PROMPT_URL_LENGTH = 6000;

var TARGET_URLS = {
  claude:     'https://claude.ai/new',
  chatgpt:    'https://chatgpt.com/',
  gemini:     'https://gemini.google.com/app',
  perplexity: 'https://www.perplexity.ai/'
};

chrome.runtime.onMessage.addListener(function(message, sender, sendResponse) {
  if (message.action === 'CAPTURE_CONTEXT') {
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
      var tab = tabs[0];
      if (!tab || !tab.id) {
        sendResponse({ success: false, error: 'No active tab found' });
        return;
      }
      chrome.tabs.sendMessage(tab.id, { action: 'SCRAPE_CHAT' }, function(response) {
        if (chrome.runtime.lastError) {
          sendResponse({ success: false, error: 'Content script not ready. Refresh the page.' });
        } else {
          sendResponse(response);
        }
      });
    });
    return true;
  }

  if (message.action === 'CLASSIFY_CHAT') {
    classifyChat(message.data.messages).then(function(chatType) {
      sendResponse({ success: true, chatType: chatType });
    }).catch(function(err) {
      sendResponse({ success: false, error: err.message });
    });
    return true;
  }

  if (message.action === 'TRANSFER_CONTEXT') {
    handleTransfer(message, sendResponse);
    return true;
  }

  if (message.action === 'HAS_SERVER') {
    getServer().then(function(server) { sendResponse(server !== null); });
    return true;
  }

  if (message.action === 'WAKE_SERVER') {
    wakeServer();
  }

  if (message.action === 'RETRANSFER_MANIFEST') {
    openTarget(message.target || 'claude', buildPrompt(message.manifest));
  }
});

// ── Summarizing: the user's own key, or our server ─────
// Returns a function that sends a prompt with the user's key, or null when no key is set.
async function getOwnAi() {
  var settings = (await chrome.storage.local.get('relayai_provider')).relayai_provider;
  if (!settings) return null;
  return function(prompt) { return sendPrompt(prompt, settings); };
}

async function classifyChat(messages) {
  var ownAi = await getOwnAi();
  // One attempt only: someone is waiting, and the transfer can still classify later.
  if (ownAi) return RelaySummarizer.classifyConversation(ownAi, messages, { maxAttempts: 1 });
  return (await callBackend('/api/classify-chat', { messages: messages })).chatType;
}

async function summarizeChat(messages, transfer) {
  var ownAi = await getOwnAi();
  if (ownAi) return RelaySummarizer.summarizeConversation(ownAi, messages, transfer);
  return (await callBackend('/api/parse-context', Object.assign({ messages: messages }, transfer))).manifest;
}

// Render stops idle servers, and starting one takes a while. This starts it before it's needed.
async function wakeServer() {
  var server = await getServer();
  if (!server || await getOwnAi()) return;
  fetch(server.url + '/health').catch(function() {});
}

async function callBackend(path, body) {
  var server = await getServer();
  if (!server) throw new Error('Add your own API key in Settings first.');

  var res = await fetch(server.url + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + server.token
    },
    body: JSON.stringify(body)
  });

  var json = await res.json().catch(function() { return {}; });
  if (!res.ok) throw new Error(json.error || 'Backend error: ' + res.status);
  return json;
}

// Chrome stops the service worker when a reply takes over 30 seconds and the popup was closed,
// which would silently lose the transfer. Calling any extension API resets that timer.
async function keepAwake(work) {
  var timer = setInterval(function() { chrome.runtime.getPlatformInfo(); }, 20000);
  try {
    return await work;
  } finally {
    clearInterval(timer);
  }
}

async function handleTransfer(message, sendResponse) {
  var manifest;
  try {
    manifest = await keepAwake(summarizeChat(message.data.messages, {
      source:   message.data.source,
      target:   message.target,
      chatType: message.chatType || undefined
    }));
  } catch (err) {
    console.error('[RelayAI] Transfer failed:', err);
    sendResponse({ success: false, error: err.message });
    return;
  }

  // Respond first: opening the tab closes the popup, which still has to save the history.
  sendResponse({ success: true, manifest: manifest });
  openTarget(message.target, buildPrompt(manifest));
}

// ── Opening the target AI ──────────────────────────────
async function openTarget(target, prompt) {
  if (target === 'gemini') {
    openGemini(prompt);
    return;
  }

  var url = (TARGET_URLS[target] || TARGET_URLS.claude) + '?q=' + encodeURIComponent(prompt);
  if (url.length <= MAX_PROMPT_URL_LENGTH) {
    chrome.tabs.create({ url: url });
    return;
  }

  var copied = await copyToClipboard(prompt);
  var tab = await chrome.tabs.create({ url: TARGET_URLS[target] || TARGET_URLS.claude });
  showPasteNote(tab.id, prompt, copied);
}

// Service workers have no clipboard access, so an offscreen document does the copy.
async function copyToClipboard(text) {
  try {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['CLIPBOARD'],
      justification: 'Copy a long summary so it can be pasted into the AI site.'
    });
    return await chrome.runtime.sendMessage({ action: 'OFFSCREEN_COPY', text: text }) === true;
  } catch (err) {
    console.error('[RelayAI] Clipboard copy failed:', err);
    return false;
  } finally {
    chrome.offscreen.closeDocument().catch(function() {});
  }
}

function showPasteNote(tabId, prompt, copied) {
  function onUpdated(updatedId, info) {
    if (updatedId !== tabId || info.status !== 'complete') return;
    stop();
    chrome.scripting.executeScript({
      target: { tabId: tabId },
      func: renderPasteNote,
      args: [prompt, copied]
    }).catch(function(err) {
      console.error('[RelayAI] Could not show the paste note:', err);
    });
  }
  function onRemoved(removedId) {
    if (removedId === tabId) stop();
  }
  function stop() {
    chrome.tabs.onUpdated.removeListener(onUpdated);
    chrome.tabs.onRemoved.removeListener(onRemoved);
  }
  chrome.tabs.onUpdated.addListener(onUpdated);
  chrome.tabs.onRemoved.addListener(onRemoved);
}

// Runs inside the AI site, so it can't use anything defined outside this function.
function renderPasteNote(prompt, copied) {
  var PASTE_TEXT = 'RelayAI: your summary is too long for a link, so it was copied. Click the message box and press Ctrl+V (Cmd+V on Mac) to paste it.';
  var COPY_TEXT  = 'RelayAI: your summary is too long for a link. Click Copy, then paste it into the message box.';

  var note = document.createElement('div');
  note.id = 'relayai-paste-note';
  note.setAttribute('role', 'status');
  note.style.cssText = 'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;' +
    'display:flex;align-items:center;gap:12px;box-sizing:border-box;max-width:min(560px,calc(100vw - 32px));' +
    'padding:12px 16px;border-radius:10px;background:#6d56fa;color:#fff;font:14px/1.4 system-ui,sans-serif;' +
    'box-shadow:0 6px 24px rgba(0,0,0,.35);';

  var text = document.createElement('span');
  text.textContent = copied ? PASTE_TEXT : COPY_TEXT;
  note.appendChild(text);

  function addButton(label, onClick) {
    var btn = document.createElement('button');
    btn.textContent = label;
    btn.style.cssText = 'flex-shrink:0;padding:5px 10px;border:1px solid rgba(255,255,255,.6);border-radius:6px;' +
      'background:transparent;color:#fff;font:inherit;cursor:pointer;';
    btn.addEventListener('click', onClick);
    note.appendChild(btn);
  }

  addButton(copied ? 'Copy again' : 'Copy', function() {
    navigator.clipboard.writeText(prompt).then(function() {
      text.textContent = PASTE_TEXT;
    }, function() {
      text.textContent = 'RelayAI: copying failed. Open the extension and use Copy in the History tab.';
    });
  });
  addButton('Close', function() { note.remove(); });

  // Attached to <html> because these sites re-render <body> while loading.
  document.documentElement.appendChild(note);
}

// Gemini has no ?q= parameter, so the prompt is typed into its editor.
function openGemini(prompt) {
  chrome.tabs.create({ url: 'https://gemini.google.com/app' }, function(tab) {
    var checkReady = setInterval(function() {
      chrome.tabs.get(tab.id, function(t) {
        if (chrome.runtime.lastError) { clearInterval(checkReady); return; }
        if (t.status === 'complete') {
          clearInterval(checkReady);
          // Wait extra time for Gemini's React to mount
          setTimeout(function() {
            chrome.scripting.executeScript({
              target: { tabId: tab.id },
              func: function(promptText) {
                var tries = 0;
                var timer = setInterval(function() {
                  tries++;

                  var input =
                    document.querySelector('.ql-editor') ||
                    document.querySelector('rich-textarea .ql-editor') ||
                    document.querySelector('div[contenteditable="true"]') ||
                    document.querySelector('rich-textarea') ||
                    document.querySelector('textarea') ||
                    document.querySelector('p[data-placeholder]');

                  if (input) {
                    clearInterval(timer);
                    input.click();
                    input.focus();

                    // Try execCommand first — best for contenteditable
                    var success = document.execCommand('insertText', false, promptText);

                    if (!success) {
                      // Fallback: set textContent and fire events
                      input.textContent = promptText;
                      input.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true }));
                      input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));
                      input.dispatchEvent(new KeyboardEvent('keyup',  { bubbles: true }));
                    }
                  }

                  if (tries > 30) {
                    clearInterval(timer);
                    // Last resort — copy to clipboard and alert user
                    navigator.clipboard.writeText(promptText).then(function() {
                      alert('RelayAI: Could not auto-fill. Your context has been copied to clipboard — press Ctrl+V to paste it.');
                    });
                  }
                }, 600);
              },
              args: [prompt]
            });
          }, 3000);
        }
      });
    }, 500);
  });
}
