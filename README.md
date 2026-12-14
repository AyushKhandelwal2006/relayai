# RelayAI

RelayAI is a Chrome extension that moves a conversation from one AI site to another. It reads the chat you have open, has an AI summarize it, and opens the AI you choose with that summary, so you can carry on without explaining everything again.

- **Capture from:** ChatGPT, Claude, Gemini, Copilot, Perplexity
- **Transfer to:** ChatGPT, Claude, Gemini, Perplexity

## Smart summaries

RelayAI detects what kind of chat it is and uses a format that suits it. The popup shows the detected type, and you can change it before transferring.

| Chat type | What the summary contains |
| --- | --- |
| Coding project | Goal, tech stack, files and code, errors, what's done, next steps |
| Study or learning | Topic, what was explained, what you understood, open doubts, next topics |
| Research or writing | Topic, key points and sources, draft so far, what's left |
| General questions | Main questions, answers given, anything unresolved |

## Install

You need Chrome 110 or later and **your own API key** from one of the supported providers. The easiest is a free [Google Gemini key](https://aistudio.google.com/apikey).

1. Download this project and unzip it, or clone it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the project folder.
4. Click the RelayAI icon. It opens on **Settings** until a key is set up.
5. Pick a provider and paste your key. **Get a key** opens the provider's key page.
6. Click **Test key**, which makes one tiny call, then **Save**. You can now transfer chats.

Refresh any AI tabs that were already open before you capture from them.

### Supported providers

| Provider | Default model |
| --- | --- |
| Google Gemini | `gemini-3.8-flash` |
| OpenAI | `gpt-6.2-sol` |
| Anthropic Claude | `claude-opus-5-5` |
| Groq | `openai/gpt-oss-120b` |
| OpenRouter | `openai/gpt-6.2-sol` |
| Custom (OpenAI-compatible) | None. Enter the model and the base URL, such as `https://example.com/v1`. |

You can choose another model or type its name. Your provider bills you for what you use, unless you are on a free plan. Google may use chats sent on Gemini's free plan to improve its products; see [PRIVACY.md](PRIVACY.md).

A custom server must use `https://`, unless it runs on your own computer (`http://localhost` or `http://127.0.0.1`). Chrome asks for permission the first time you use one. Ollama also has to allow the extension: start it with `OLLAMA_ORIGINS=chrome-extension://*`.

## How it works

```mermaid
sequenceDiagram
    actor You
    participant Ext as RelayAI extension
    participant AI as Your AI provider
    participant Target as Target AI site

    You->>Ext: Capture Context
    Ext->>Ext: Read the messages on the page
    Ext->>AI: What type of chat is this?
    AI-->>Ext: Chat type
    You->>Ext: Check or change the type, then Transfer
    Ext->>AI: Summarize in that type's format
    AI-->>Ext: Summary
    Ext->>Target: Open with the summary filled in
    Note over Ext,Target: Summaries too long for a link are copied,<br/>and a note on the page asks you to paste
```

## Running it with your own server (optional)

This is for developers who want to use or demo RelayAI without entering a key in the extension. The extension sends chats to your server, which summarizes them with your Gemini key. This mode is on only when `config.js` contains a server token. Without one, the popup never mentions a server.

You also need Node.js 20 or later and a [Gemini API key](https://aistudio.google.com/apikey).

### 1. Prepare the extension

1. Load the extension as described in [Install](#install).
2. Copy the ID shown on the RelayAI card in `chrome://extensions`.
3. In the project folder, copy `config.example.js` to `config.js`.

### 2. Configure the server

```sh
cd relayai-backend
npm install
```

Copy `.env.example` to `.env` and fill it in:

| Variable | Value |
| --- | --- |
| `GEMINI_API_KEY` | Your Gemini API key |
| `RELAY_API_TOKEN` | A long random secret. `.env.example` has a command that generates one. |
| `EXTENSION_ORIGIN` | `chrome-extension://` followed by the ID you copied |
| `GEMINI_MODEL` | Optional. Defaults to `gemini-3.8-flash`. |
| `PORT` | Optional. Defaults to `3000`. |

### 3. Connect the two

1. In `config.js`, set `token` to the same value as `RELAY_API_TOKEN`.
2. Set `backendUrl` to `http://localhost:3000`, or to the address of your deployed server.
3. Start the server with `npm start` in `relayai-backend`.
4. Click the reload icon on the RelayAI card in `chrome://extensions`, and refresh any AI tabs that were already open.

When the popup opens and no key is set, it calls the server's `/health` route. Render stops idle servers, so this wakes yours while you get ready to capture. If you save your own key in **Settings**, the extension uses that instead of the server.

### Deploying to Render

Set `GEMINI_API_KEY`, `RELAY_API_TOKEN` and `EXTENSION_ORIGIN` as environment variables on the service. The server won't start without `RELAY_API_TOKEN`.

### Making a public release

Run this in the project folder:

```sh
node build-release.js
```

It copies only the files the public version needs into `release/`, takes the server addresses out of the manifest, and makes `relayai-<version>.zip` for the Chrome Web Store. To try the result first, load the `release` folder in `chrome://extensions`.

If you make a release by hand, never include `config.js` or `relayai-backend/.env`: they contain your token and your Gemini key.

## Tests

```sh
cd relayai-backend
npm test
```

Run `npm install` first. The tests cover the popup with and without a server, the server itself, the shared parsing code and each provider's request format. All AI calls are mocked, so they need no API key or network access.

## Troubleshooting

| Message | What to do |
| --- | --- |
| `Missing or invalid RelayAI token` | Make `token` in `config.js` match `RELAY_API_TOKEN` on the server, then reload the extension. |
| `Set up your API key in Settings first` | Save a key in **Settings** and click **Test key**. If you expected server mode, check that `config.js` has a `backendUrl` and a `token`. |
| `Failed to fetch` | Check that the server is running and that `EXTENSION_ORIGIN` matches the extension's ID. |
| `... did not accept the API key` | Check the key in **Settings**, and that it belongs to the selected provider. |
| `... could not find the model` | Check the model name in **Settings**. Providers retire models over time. |
| `... rate limit reached` or `too large` | Free plans often have small limits. Wait a minute, or use another model or provider. |
| `Content script not ready` | Refresh the AI page and try again. |

## Security and privacy

Captured chats go only to the AI provider you chose. Your key is kept in `chrome.storage.local` and is sent only to that provider. See [PRIVACY.md](PRIVACY.md).

In server mode, chats go to your server and to Google Gemini instead. Anyone you give `config.js` to can read the server token, so leave it out of public releases.

## Project layout

| Path | Purpose |
| --- | --- |
| `content.js` | Reads the conversation from each AI site |
| `popup.html`, `popup.js` | The popup |
| `background.js` | Gets the summary, from the server or your provider, and opens the target site |
| `providers.js` | Sends prompts to each AI provider with your own key |
| `prompt-builder.js` | Turns a summary into the prompt for the target AI |
| `offscreen.html`, `offscreen.js` | Copies long summaries to the clipboard |
| `build-release.js` | Makes the public release, without the server or any secrets |
| `relayai-backend/` | The Express server that calls Gemini |
| `relayai-backend/shared/summarizer.js` | Chat types, prompts, reply parsing and retries, used by both the server and the extension |
