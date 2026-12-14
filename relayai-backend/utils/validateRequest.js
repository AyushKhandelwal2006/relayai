const { CHAT_TYPES } = require('../shared/summarizer');

// Long chats are trimmed before they reach Gemini; this only stops absurd requests.
const MAX_MESSAGES = 2000;
const SOURCES = ['chatgpt', 'claude', 'gemini', 'copilot', 'perplexity'];
const TARGETS = ['claude', 'chatgpt', 'gemini', 'perplexity'];

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Each validator returns an error message, or null when the input is fine.
function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return 'messages array is required and must not be empty';
  }
  if (messages.length > MAX_MESSAGES) {
    return 'Too many messages (max ' + MAX_MESSAGES + '). Please use a shorter conversation.';
  }

  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    const at = 'messages[' + i + ']';

    if (!isObject(m)) return at + ' must be an object';
    if (typeof m.role !== 'string' || !m.role.trim()) return at + '.role must be a non-empty string';
    // Empty text is allowed: a message can consist of code blocks only.
    if (typeof m.text !== 'string') return at + '.text must be a string';

    if (m.codeBlocks === undefined) continue;
    if (!Array.isArray(m.codeBlocks)) return at + '.codeBlocks must be an array';
    for (let j = 0; j < m.codeBlocks.length; j++) {
      const block = m.codeBlocks[j];
      if (!isObject(block) || typeof block.code !== 'string') {
        return at + '.codeBlocks[' + j + '].code must be a string';
      }
    }
  }
  return null;
}

function validateTransfer(body) {
  if (!SOURCES.includes(body.source)) return 'source must be one of: ' + SOURCES.join(', ');
  if (!TARGETS.includes(body.target)) return 'target must be one of: ' + TARGETS.join(', ');
  if (body.chatType !== undefined && !Object.hasOwn(CHAT_TYPES, body.chatType)) {
    return 'chatType must be one of: ' + Object.keys(CHAT_TYPES).join(', ');
  }
  return null;
}

module.exports = { validateMessages, validateTransfer };
