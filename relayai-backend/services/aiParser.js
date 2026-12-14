const { GoogleGenerativeAI } = require('@google/generative-ai');
const { buildParserPrompt, buildClassifierPrompt } = require('../utils/buildprompt');
const { CHAT_TYPES, normalizeManifest } = require('../utils/chatTypes');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const MAX_RETRIES    = 3;
const RETRY_DELAY_MS = 12000; // 12s — Gemini free tier resets per minute

// The most gemini-2.5-flash allows. A summary with full code files easily passes 8192.
const MAX_OUTPUT_TOKENS = 65536;

const SHORTER_REPLY_NOTE = '\n\nYour previous reply was too long and got cut off. Keep every field, but be brief: ' +
  'for long files, include only the parts that matter for the next steps.';

function sleep(ms) {
  return new Promise(function(resolve) { setTimeout(resolve, ms); });
}

// In long code strings Gemini sometimes writes a real line break or tab, which JSON forbids,
// instead of \n or \t. Escapes them inside strings only; valid JSON is left unchanged.
function escapeControlChars(json) {
  return json.replace(/"[^"\\]*(?:\\[\s\S][^"\\]*)*"/g, (string) =>
    string.replace(/[\u0000-\u001f]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')));
}

function extractJson(text) {
  // Only the outer fence is removed: code inside the JSON can contain fences of its own.
  const unfenced = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  // Drop any words before or after the object
  const json = unfenced.slice(unfenced.indexOf('{'), unfenced.lastIndexOf('}') + 1);
  try {
    return JSON.parse(escapeControlChars(json));
  } catch (err) {
    // JSON.parse quotes its input in the message, which would put chat content in our logs.
    throw new SyntaxError('AI returned malformed JSON');
  }
}

function logBadReply(text, finishReason) {
  console.error('[RelayAI] Could not parse the Gemini reply. Finish reason: ' + finishReason + ', length: ' + text.length);
  // The reply contains the user's conversation, so it must never reach production logs.
  if (process.env.NODE_ENV !== 'production') {
    console.error('[RelayAI] Raw Gemini reply:\n' + text);
  }
}

// Retries API errors up to maxAttempts, and an unreadable reply once on top of that.
async function generateJson(prompt, maxAttempts) {
  let retriedParse = false;

  for (let attempt = 1; ; attempt++) {
    try {
      const model = genAI.getGenerativeModel({
        model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1,
          maxOutputTokens: MAX_OUTPUT_TOKENS
        }
      });

      const { response } = await model.generateContent(prompt);
      const text = response.text();
      try {
        return { json: extractJson(text), attempt: attempt };
      } catch (err) {
        const finishReason = response.candidates?.[0]?.finishReason;
        logBadReply(text, finishReason);
        if (retriedParse) throw err;

        retriedParse = true;
        maxAttempts++;
        // The same prompt would be cut off at the same place, so ask for less.
        if (finishReason === 'MAX_TOKENS') prompt += SHORTER_REPLY_NOTE;
        console.log('[RelayAI] Asking Gemini once more...');
      }

    } catch (err) {
      const message = err.message || '';
      console.error('[RelayAI] Attempt ' + attempt + ' of ' + maxAttempts + ' failed:', message);

      const isRateLimit = message.includes('429') || message.includes('quota') || message.includes('Too Many');
      const isRetryable = isRateLimit || message.includes('500') || message.includes('503');

      if (!isRetryable || attempt >= maxAttempts) throw err;

      const waitMs = isRateLimit ? RETRY_DELAY_MS * attempt : 2000 * attempt;
      console.log('[RelayAI] Waiting ' + (waitMs / 1000) + 's before retry...');
      await sleep(waitMs);
    }
  }
}

async function classifyConversation(messages, maxAttempts) {
  const { json } = await generateJson(buildClassifierPrompt(messages), maxAttempts || MAX_RETRIES);
  return Object.hasOwn(CHAT_TYPES, json.chatType) ? json.chatType : 'general';
}

// options: { source, target, chatType }. Without a chatType, Gemini classifies the chat first.
async function parseConversation(messages, options) {
  const chatType = options.chatType || await classifyConversation(messages);
  const { json, attempt } = await generateJson(buildParserPrompt(messages, chatType), MAX_RETRIES);

  const manifest = normalizeManifest(json, chatType);
  manifest._meta = {
    capturedAt:   new Date().toISOString(),
    source:       options.source,
    target:       options.target,
    messageCount: messages.length,
    version:      '2.1',
    attempt:      attempt
  };
  return manifest;
}

module.exports = { parseConversation, classifyConversation };
