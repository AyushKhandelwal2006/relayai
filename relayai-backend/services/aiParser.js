const { GoogleGenerativeAI } = require('@google/generative-ai');
const shared = require('../shared/summarizer');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// The same limit the extension uses for Gemini. A summary with full code files easily passes 8192.
const MAX_OUTPUT_TOKENS = 65536;

async function askGemini(prompt) {
  const model = genAI.getGenerativeModel({
    model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1,
      maxOutputTokens: MAX_OUTPUT_TOKENS
    }
  });
  const { response } = await model.generateContent(prompt);
  return {
    text: response.text(),
    truncated: response.candidates?.[0]?.finishReason === 'MAX_TOKENS'
  };
}

function options(maxAttempts) {
  return {
    maxAttempts,
    // A raw reply contains the user's conversation, so it must never reach production logs.
    logRawReplies: process.env.NODE_ENV !== 'production'
  };
}

function classifyConversation(messages, maxAttempts) {
  return shared.classifyConversation(askGemini, messages, options(maxAttempts));
}

function parseConversation(messages, transfer) {
  return shared.summarizeConversation(askGemini, messages, transfer, options());
}

module.exports = { parseConversation, classifyConversation };
