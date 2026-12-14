require('dotenv').config();
const express = require('express');
const cors = require('cors');
const contextRoutes = require('./routes/context');
const requireToken = require('./middleware/requireToken');

const app = express();
const PORT = process.env.PORT || 3000;

// Comma-separated, e.g. chrome-extension://abcdefghijklmnopabcdefghijklmnop
const allowedOrigins = (process.env.EXTENSION_ORIGIN || '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

// Render puts one proxy in front of the app; without this req.ip is the proxy's address.
app.set('trust proxy', 1);

app.use(cors({
  origin: allowedOrigins,
  methods: ['POST', 'GET'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.get('/health', (req, res) => res.json({ status: 'ok', version: '1.0' }));

// The token is checked before the body is parsed, so strangers can't make us read 2mb of JSON.
app.use('/api', requireToken, express.json({ limit: '2mb' }), contextRoutes);

// Body-parser errors would otherwise come back as an HTML page.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Conversation is too large (max 2mb)' });
  }
  console.error('[RelayAI] Unhandled error:', err.message);
  res.status(err.status || 500).json({ error: 'Request failed' });
});

if (require.main === module) {
  if (!process.env.RELAY_API_TOKEN) {
    console.error('[RelayAI] RELAY_API_TOKEN is not set. Add it to .env (see .env.example).');
    process.exit(1);
  }
  if (allowedOrigins.length === 0) {
    console.warn('[RelayAI] EXTENSION_ORIGIN is not set, so CORS will block every browser origin. See .env.example.');
  }
  app.listen(PORT, '0.0.0.0', () => console.log('[RelayAI] Server running on http://localhost:' + PORT));
}

module.exports = app;
