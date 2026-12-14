const express = require('express');
const router  = express.Router();
const { parseConversation, classifyConversation } = require('../services/aiParser');
const { validateMessages, validateTransfer } = require('../utils/validateRequest');

// Simple in-memory rate limiter (per IP)
var requestLog = {};
var RATE_LIMIT  = 10;   // max requests
var RATE_WINDOW = 60000; // per 60 seconds

// Periodic cleanup of inactive IPs every 5 minutes to prevent memory leak
setInterval(function() {
  var now = Date.now();
  for (var ip in requestLog) {
    requestLog[ip] = requestLog[ip].filter(function(t) { return now - t < RATE_WINDOW; });
    if (requestLog[ip].length === 0) {
      delete requestLog[ip];
    }
  }
}, 300000).unref();

function isRateLimited(ip) {
  var now = Date.now();
  if (!requestLog[ip]) requestLog[ip] = [];
  requestLog[ip] = requestLog[ip].filter(function(t) { return now - t < RATE_WINDOW; });
  if (requestLog[ip].length >= RATE_LIMIT) return true;
  requestLog[ip].push(now);
  return false;
}

router.use(function(req, res, next) {
  if (isRateLimited(req.ip || 'unknown')) {
    return res.status(429).json({ error: 'Too many requests — wait 60 seconds and try again' });
  }
  next();
});

function sendAiError(res, err) {
  var message = err.message || '';
  console.error('[RelayAI] Final error:', message);

  if (message.includes('API_KEY')) {
    return res.status(401).json({ error: 'Invalid Gemini API key — check your .env file' });
  }
  if (message.includes('429') || message.includes('quota')) {
    return res.status(429).json({ error: 'Gemini quota exceeded — wait a minute and try again' });
  }
  if (err instanceof SyntaxError) {
    return res.status(502).json({ error: 'AI returned malformed JSON — please try again' });
  }
  res.status(500).json({ error: 'Failed to parse conversation', details: message });
}

// Detects the chat type so the popup can show it before the transfer.
router.post('/classify-chat', async function(req, res) {
  var body  = req.body || {};
  var error = validateMessages(body.messages);
  if (error) return res.status(400).json({ error: error });

  try {
    // One attempt only: someone is waiting, and /parse-context can still classify later.
    var chatType = await classifyConversation(body.messages, 1);
    console.log('[RelayAI] Classified ' + body.messages.length + ' messages as ' + chatType);
    res.json({ success: true, chatType: chatType });
  } catch (err) {
    sendAiError(res, err);
  }
});

router.post('/parse-context', async function(req, res) {
  var body  = req.body || {};
  var error = validateMessages(body.messages) || validateTransfer(body);
  if (error) return res.status(400).json({ error: error });

  console.log('[RelayAI] Parsing ' + body.messages.length + ' messages from ' + req.ip);

  try {
    var manifest = await parseConversation(body.messages, {
      source:   body.source,
      target:   body.target,
      chatType: body.chatType
    });
    console.log('[RelayAI] Success. Type: ' + manifest.chatType);
    res.json({ success: true, manifest: manifest });
  } catch (err) {
    sendAiError(res, err);
  }
});

module.exports = router;
