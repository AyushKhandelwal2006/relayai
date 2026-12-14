const crypto = require('crypto');

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest();
}

// Expects "Authorization: Bearer <RELAY_API_TOKEN>".
function requireToken(req, res, next) {
  const expected = process.env.RELAY_API_TOKEN;
  if (!expected) {
    return res.status(500).json({ error: 'Server has no RELAY_API_TOKEN configured' });
  }

  const match = /^Bearer (.+)$/.exec(req.get('Authorization') || '');
  // Hashing gives equal-length buffers, which timingSafeEqual requires.
  if (!match || !crypto.timingSafeEqual(sha256(match[1]), sha256(expected))) {
    return res.status(401).json({ error: 'Missing or invalid RelayAI token — check config.js in the extension' });
  }
  next();
}

module.exports = requireToken;
