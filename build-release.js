// Makes the public release: the release/ folder and relayai-<version>.zip for the Chrome Web Store.
// Only the files listed here are copied, so config.js and .env can never end up in it.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const FILES = [
  'popup.html', 'offscreen.html',
  'background.js', 'content.js', 'offscreen.js', 'popup.js', 'prompt-builder.js', 'providers.js',
  'icons/icon16.png', 'icons/icon48.png', 'icons/icon128.png',
  'relayai-backend/shared/summarizer.js'
];
// Only copies with their own server need these. Public users would see them as extra permissions.
const SERVER_HOSTS = ['https://relayai-u8bk.onrender.com/*', 'http://localhost:3000/*'];

const root = __dirname;
const out = path.join(root, 'release');

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
manifest.host_permissions = manifest.host_permissions.filter((host) => !SERVER_HOSTS.includes(host));

fs.rmSync(out, { recursive: true, force: true });
for (const file of FILES) {
  fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
  fs.copyFileSync(path.join(root, file), path.join(out, file));
}
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

const zip = path.join(root, 'relayai-' + manifest.version + '.zip');
fs.rmSync(zip, { force: true });
const entries = fs.readdirSync(out);
if (process.platform === 'win32') {
  // Windows' own tar can write zip files. Git Bash has another tar that can't.
  execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, ...entries], { cwd: out });
} else {
  execFileSync('zip', ['-q', '-r', zip, ...entries], { cwd: out });
}
console.log('Created ' + zip);
