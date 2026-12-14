chrome.runtime.onMessage.addListener(function(message, sender, sendResponse) {
  if (message.action === 'SCRAPE_CHAT') {
    try {
      var platform = detectPlatform();
      var result   = scrapeByPlatform(platform);
      sendResponse({ success: true, data: result });
    } catch(err) {
      sendResponse({ success: false, error: err.message });
    }
  }
  if (message.action === 'PING') {
    sendResponse({ alive: true });
  }
});

// ── Platform detection ─────────────────────────────────
function detectPlatform() {
  var host = window.location.hostname;
  if (host.includes('chatgpt.com') || host.includes('chat.openai.com')) return 'chatgpt';
  if (host.includes('gemini.google.com')) return 'gemini';
  if (host.includes('copilot.microsoft.com')) return 'copilot';
  if (host.includes('perplexity.ai')) return 'perplexity';
  if (host.includes('claude.ai')) return 'claude';
  return 'unknown';
}

// ── Route to correct scraper ───────────────────────────
function scrapeByPlatform(platform) {
  if (platform === 'chatgpt')   return scrapeChatGPT();
  if (platform === 'gemini')    return scrapeGemini();
  if (platform === 'copilot')   return scrapeCopilot();
  if (platform === 'perplexity') return scrapePerplexity();
  if (platform === 'claude')    return scrapeClaude();
  throw new Error('Unsupported platform: ' + window.location.hostname);
}

// ── Shared helpers ─────────────────────────────────────
function extractCodeBlocks(el) {
  var blocks = [];
  el.querySelectorAll('pre code').forEach(function(block) {
    var lang = (block.className || '').replace(/language-/g, '').trim() || 'unknown';
    var code = (block.innerText || block.textContent || '').trim();
    if (code) blocks.push({ language: lang, code: code });
  });
  return blocks;
}

// Boxes the user types in, e.g. the composer. Never part of the conversation.
var INPUT_SELECTOR = 'textarea, input, [role="textbox"], [contenteditable]:not([contenteditable="false"])';

function cleanText(el) {
  var clone = el.cloneNode(true);
  clone.querySelectorAll('pre, button, svg, ' + INPUT_SELECTOR).forEach(function(e) { e.remove(); });
  // Code in a <pre> is captured by extractCodeBlocks. Any other code is inline, so it stays in the sentence.
  var insidePre = el.closest('pre');
  clone.querySelectorAll('code').forEach(function(code) {
    var text = code.textContent;
    if (insidePre) code.remove();
    else if (text.trim()) code.textContent = text.includes('\n') ? '\n```\n' + text + '\n```\n' : '`' + text + '`';
  });
  return (clone.innerText || clone.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

// A copy of el without the given descendants.
function cloneWithout(el, descendants) {
  var clone = el.cloneNode(true);
  var copies = Array.from(clone.querySelectorAll('*'));
  el.querySelectorAll('*').forEach(function(original, i) {
    if (descendants.includes(original)) copies[i].remove();
  });
  return clone;
}

// className is not a string on SVG elements, so read the attribute.
function classOf(el) {
  return el.getAttribute('class') || '';
}

// Selectors like [class*="message"] match the list, each message and the parts of a message,
// so the same text would be captured several times. This keeps one element per message.
// getRole(el) returns 'user', 'assistant' or null when the element doesn't say.
// Returns [{ el, role }] in the order given.
function pickMessages(elements, getRole) {
  var items = Array.from(elements).filter(function(el) {
    return !el.closest(INPUT_SELECTOR);
  }).map(function(el) {
    return { el: el, role: getRole(el) };
  });

  function inside(item) {
    return items.filter(function(other) { return other !== item && item.el.contains(other.el); });
  }

  // Messages in one list have the same classes, or share one such as "message" beside "user-message".
  function looksAlike(a, b) {
    if (classOf(a) === classOf(b)) return true;
    return Array.from(a.classList).some(function(name) {
      return /message|turn/i.test(name) && b.classList.contains(name);
    });
  }

  // A wrapper holds several messages: both roles, or repeated elements when it has no role itself.
  function isWrapper(item) {
    var children = inside(item);
    var roles = children.map(function(c) { return c.role; });
    if (roles.includes('user') && roles.includes('assistant')) return true;
    if (item.role) return false;
    return children.some(function(a) {
      return children.some(function(b) {
        return a !== b && looksAlike(a.el, b.el) && !a.el.contains(b.el) && !b.el.contains(a.el);
      });
    });
  }

  items = items.filter(function(item) { return !isWrapper(item); });

  // Of what is left, keep the outermost. It takes its role from its parts if it has none.
  return items.filter(function(item) {
    return !items.some(function(other) { return other !== item && other.el.contains(item.el); });
  }).map(function(item) {
    var labelled = inside(item).find(function(c) { return c.role; });
    return { el: item.el, role: item.role || (labelled ? labelled.role : null) };
  });
}

function roleFromMarker(marker) {
  if (/user|human/i.test(marker)) return 'user';
  if (/assistant|model|\bbot\b|response/i.test(marker)) return 'assistant';
  return null;
}

// The same message twice in a row is a duplicate copy in the page, not something that was said twice.
function dropRepeats(messages) {
  return messages.filter(function(m, i) {
    var prev = messages[i - 1];
    return !prev || prev.role !== m.role || prev.text !== m.text ||
      JSON.stringify(prev.codeBlocks) !== JSON.stringify(m.codeBlocks);
  });
}

function buildResult(messages, platform) {
  messages = dropRepeats(messages);
  if (messages.length === 0) {
    throw new Error('No messages found on ' + platform + '. Make sure a conversation is open.');
  }
  return {
    messages:     messages,
    rawText:      messages.map(function(m) { return '[' + m.role.toUpperCase() + ']: ' + m.text; }).join('\n\n'),
    capturedAt:   new Date().toISOString(),
    source:       platform,
    url:          window.location.href,
    messageCount: messages.length
  };
}

// ── ChatGPT scraper ────────────────────────────────────
function scrapeChatGPT() {
  var messages = [];
  var usingTurnFallback = false;

  // Strategy 1: data-message-author-role
  var turns = document.querySelectorAll('[data-message-author-role]');

  // Strategy 2: ChatGPT conversation-turn wrappers
  if (turns.length === 0) {
    turns = document.querySelectorAll('[data-testid^="conversation-turn-"]');
    usingTurnFallback = turns.length > 0;
  }

  if (turns.length === 0) {
    return scrapeChatGPTTranscript();
  }

  turns.forEach(function(turn, index) {
    var roleEl = turn.matches('[data-message-author-role]')
      ? turn
      : turn.querySelector('[data-message-author-role]');
    var role = (roleEl && roleEl.getAttribute('data-message-author-role')) ||
      turn.getAttribute('data-message-author-role');
    if (!role && usingTurnFallback) {
      var marker = (turn.getAttribute('data-testid') || '') + ' ' + (turn.className || '');
      if (/user|human/i.test(marker)) role = 'user';
      else if (/assistant|model/i.test(marker)) role = 'assistant';
      else role = index % 2 === 0 ? 'user' : 'assistant';
    }
    if (!role) return;

    var contentEl = roleEl || turn;
    contentEl = contentEl.querySelector('.markdown, [class*="prose"], [class*="markdown"]') || contentEl;
    var codeBlocks = extractCodeBlocks(contentEl);
    var text = cleanText(contentEl);
    if (text || codeBlocks.length > 0) {
      messages.push({ role: role, text: text, codeBlocks: codeBlocks });
    }
  });

  return buildResult(messages, 'chatgpt');
}

function scrapeChatGPTTranscript() {
  var transcript = document.querySelector('.thread-scroll-container');
  if (!transcript) {
    throw new Error('Could not find the ChatGPT conversation transcript. Reload the page and try again.');
  }

  var blocks = [];
  var seen = new Set();
  var walker = document.createTreeWalker(transcript, NodeFilter.SHOW_TEXT);
  var node;

  while ((node = walker.nextNode())) {
    if (!node.textContent.trim()) continue;

    var element = node.parentElement;
    if (!element || element.closest('button, [role="button"], [role="status"], ' + INPUT_SELECTOR)) continue;

    var block = element.closest('p, li, pre, blockquote, h1, h2, h3, h4, h5, h6, div') || element;
    if (!seen.has(block)) {
      seen.add(block);
      blocks.push(block);
    }
  }

  var messages = [];
  var transcriptRect = transcript.getBoundingClientRect();

  blocks.forEach(function(block) {
    // Nested blocks, such as a list inside a list item, are captured on their own.
    var nested = blocks.filter(function(other) { return other !== block && block.contains(other); });
    var own = nested.length ? cloneWithout(block, nested) : block;
    var codeBlocks = extractCodeBlocks(own);
    var text = cleanText(own);
    if (!text && codeBlocks.length === 0) return;

    var marker = (block.getAttribute('data-message-author-role') || '') + ' ' +
      (typeof block.className === 'string' ? block.className : '');
    var role;
    if (/user|human/i.test(marker)) {
      role = 'user';
    } else if (/assistant|model/i.test(marker)) {
      role = 'assistant';
    } else {
      // ChatGPT's current transcript layout distinguishes user bubbles by their right-side alignment.
      var blockRect = block.getBoundingClientRect();
      role = blockRect.left > transcriptRect.left + transcriptRect.width * 0.35
        ? 'user'
        : 'assistant';
    }

    var previous = messages[messages.length - 1];
    if (previous && previous.role === role) {
      if (text) previous.text = previous.text ? previous.text + '\n' + text : text;
      previous.codeBlocks = previous.codeBlocks.concat(codeBlocks);
    } else {
      messages.push({ role: role, text: text, codeBlocks: codeBlocks });
    }
  });

  return buildResult(messages, 'chatgpt');
}

// ── Gemini scraper ─────────────────────────────────────
function scrapeGemini() {
  var messages = [];

  // Gemini uses model-response and user-query containers
  var turns = document.querySelectorAll('user-query, model-response, .conversation-container > *');

  if (turns.length === 0) {
    // Fallback: look for message bubbles
    turns = document.querySelectorAll('[data-message-id], .message-content, [class*="user-query"], [class*="model-response"]');
  }

  if (turns.length === 0) {
    throw new Error('No Gemini messages found. Make sure a conversation is open.');
  }

  pickMessages(turns, function(el) {
    var marker = el.tagName.toLowerCase() + ' ' + classOf(el);
    if (/user-query|human/.test(marker)) return 'user';
    if (/model-response|assistant/.test(marker)) return 'assistant';
    return null;
  }).forEach(function(item) {
    var turn = item.el;
    var role = item.role;

    if (!role) return;

    var contentEl  = turn.querySelector('.message-content, .response-content, [class*="content"]') || turn;
    var codeBlocks = extractCodeBlocks(contentEl);
    var text       = cleanText(contentEl);

    if (text || codeBlocks.length > 0) {
      messages.push({ role: role, text: text, codeBlocks: codeBlocks });
    }
  });

  return buildResult(messages, 'gemini');
}

// ── Copilot scraper ────────────────────────────────────
function scrapeCopilot() {
  var messages = [];

  // Copilot uses cib-chat-turn web components
  var turns = document.querySelectorAll('cib-chat-turn');

  if (turns.length === 0) {
    // Fallback for newer Copilot UI
    turns = document.querySelectorAll('[class*="ChatTurn"], [class*="chat-turn"], [data-turn]');
  }

  if (turns.length === 0) {
    // Last resort: look for message containers
    turns = document.querySelectorAll('[class*="message"], [role="listitem"]');
  }

  if (turns.length === 0) {
    throw new Error('No Copilot messages found. Make sure a conversation is open.');
  }

  pickMessages(turns, function(el) {
    return roleFromMarker((el.getAttribute('slot') || '') + ' ' + classOf(el));
  }).forEach(function(item) {
    var turn = item.el;
    var role = item.role || 'assistant';

    var contentEl  = turn.querySelector('[class*="message-content"], [class*="response"]') || turn;
    var codeBlocks = extractCodeBlocks(contentEl);
    var text       = cleanText(contentEl);

    if (text || codeBlocks.length > 0) {
      messages.push({ role: role, text: text, codeBlocks: codeBlocks });
    }
  });

  return buildResult(messages, 'copilot');
}

// ── Perplexity scraper ─────────────────────────────────
function scrapePerplexity() {
  var messages = [];

  // Perplexity uses prose class for answers
  var answers = document.querySelectorAll('.prose, [class*="prose"], [data-testid*="answer"]');

  // Get questions separately
  var questions = document.querySelectorAll('[class*="query"], [data-testid*="query"]');

  // An element that matches both lists counts as a question
  var userEls = new Set(questions);
  var allEls = pickMessages(new Set([...questions, ...answers]), function(el) {
    return userEls.has(el) ? 'user' : 'assistant';
  });

  // Sort by vertical position
  allEls.sort(function(a, b) {
    return a.el.getBoundingClientRect().top - b.el.getBoundingClientRect().top;
  });

  if (allEls.length === 0) {
    // Fallback
    var containers = document.querySelectorAll('[class*="Thread"], [class*="thread"] > *');
    pickMessages(containers, function() { return null; }).forEach(function(item) {
      var text = cleanText(item.el);
      if (text) messages.push({ role: 'user', text: text, codeBlocks: [] });
    });
  } else {
    allEls.forEach(function(item) {
      var codeBlocks = extractCodeBlocks(item.el);
      var text = cleanText(item.el);
      if (text || codeBlocks.length > 0) {
        messages.push({ role: item.role, text: text, codeBlocks: codeBlocks });
      }
    });
  }

  return buildResult(messages, 'perplexity');
}

// ── Claude scraper ─────────────────────────────────────
function scrapeClaude() {
  var messages = [];

  // Claude uses human/assistant turn structure
  var turns = document.querySelectorAll('[data-testid="human-turn"], [data-testid="assistant-turn"]');

  if (turns.length === 0) {
    turns = document.querySelectorAll('.human-turn, .assistant-turn, [class*="HumanTurn"], [class*="AssistantTurn"]');
  }

  if (turns.length === 0) {
    // Generic fallback
    turns = document.querySelectorAll('[class*="message"], [class*="Message"]');
  }

  if (turns.length === 0) {
    throw new Error('No Claude messages found. Make sure a conversation is open.');
  }

  pickMessages(turns, function(el) {
    return roleFromMarker((el.getAttribute('data-testid') || '') + ' ' + classOf(el));
  }).forEach(function(item) {
    var turn = item.el;
    var role = item.role || 'assistant';

    var codeBlocks = extractCodeBlocks(turn);
    var text = cleanText(turn);

    if (text || codeBlocks.length > 0) {
      messages.push({ role: role, text: text, codeBlocks: codeBlocks });
    }
  });

  return buildResult(messages, 'claude');
}