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

## Two ways to use it

| | RelayAI server (default) | Your own API key |
| --- | --- | --- |
| Who summarizes the chat | Google Gemini, through the RelayAI server | The provider you choose, called directly by the extension |
| Who pays for it | Whoever runs the server | You, on your provider account |
| What you need | A configured server ([Setup](#setup)) | An API key |

Both use the same prompts, chat types and summary formats.

### Use your own API key

1. Open the popup and go to **Settings**.
2. Pick a provider and paste your key. **Get a key** opens the provider's key page.
3. Choose or type a model, or keep the default.
4. Click **Test key** to make one tiny call, then **Save**.

To go back to the server, click **Remove key and use the RelayAI server**.

| Provider | Default model |
| --- | --- |
| Google Gemini | `gemini-3.8-flash` |
| OpenAI | `gpt-6.2-sol` |
| Anthropic Claude | `claude-opus-5-5` |
| Groq | `openai/gpt-oss-120b` |
| OpenRouter | `openai/gpt-6.2-sol` |
| Custom (OpenAI-compatible) | None. Enter the model and the base URL, such as `https://example.com/v1`. |

A custom server must use `https://`, unless it runs on your own computer (`http://localhost` or `http://127.0.0.1`). Chrome asks for permission the first time you use one. Ollama also has to allow the extension: start it with `OLLAMA_ORIGINS=chrome-extension://*`.

## How it works

With the RelayAI server:

```mermaid
sequenceDiagram
    actor You
    participant Ext as RelayAI extension
    participant Server as RelayAI server
    participant Gemini as Google Gemini
    participant Target as Target AI site

    You->>Ext: Capture Context
    Ext->>Ext: Read the messages on the page
    Ext->>Server: POST /api/classify-chat
    Server->>Gemini: What type of chat is this?
    Gemini-->>Ext: Chat type, through the server
    You->>Ext: Check or change the type, then Transfer
    Ext->>Server: POST /api/parse-context
    Server->>Gemini: Summarize in that type's format
    Gemini-->>Ext: Summary, through the server
    Ext->>Target: Open with the summary filled in
    Note over Ext,Target: Summaries too long for a link are copied,<br/>and a note on the page asks you to paste
```

With your own key, the extension sends the same two prompts straight to your provider and the server isn't involved.

When the popup opens and no key is set, it calls the server's `/health` route. Render stops idle servers, so this wakes yours while you get ready to capture.

## Setup

You need Chrome 109 or later. **If you only want to use your own API key**, follow steps 2 and 3 under "Load the extension" and skip the rest.

To run the server, you also need Node.js 20 or later and a [Gemini API key](https://aistudio.google.com/apikey).

### 1. Load the extension

1. In the project folder, copy `config.example.js` to `config.js`.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the project folder.
4. Copy the ID shown on the RelayAI card. You need it in the next step.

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
| `GEMINI_MODEL` | Optional. Defaults to `gemini-2.5-flash`. |
| `PORT` | Optional. Defaults to `3000`. |

### 3. Connect the two

1. In `config.js`, set `token` to the same value as `RELAY_API_TOKEN`.
2. Set `backendUrl` to `http://localhost:3000`, or to the address of your deployed server.
3. Start the server with `npm start` in `relayai-backend`.
4. Click the reload icon on the RelayAI card in `chrome://extensions`, and refresh any AI tabs that were already open.

### Deploying to Render

Set `GEMINI_API_KEY`, `RELAY_API_TOKEN` and `EXTENSION_ORIGIN` as environment variables on the service. The server won't start without `RELAY_API_TOKEN`.

## Tests

```sh
cd relayai-backend
npm test
```

The tests cover the server, the shared parsing code and each provider's request format. All AI calls are mocked, so they need no API key or network access.

## Troubleshooting

| Message | What to do |
| --- | --- |
| `Missing or invalid RelayAI token` | Make `token` in `config.js` match `RELAY_API_TOKEN` on the server, then reload the extension. |
| `config.js is missing or has no token` | Copy `config.example.js` to `config.js` and fill it in. |
| `Failed to fetch` | Check that the server is running and that `EXTENSION_ORIGIN` matches the extension's ID. |
| `... did not accept the API key` | Check the key in **Settings**, and that it belongs to the selected provider. |
| `... could not find the model` | Check the model name in **Settings**. Providers retire models over time. |
| `... rate limit reached` or `too large` | Free plans often have small limits. Wait a minute, or use another model or provider. |
| `Content script not ready` | Refresh the AI page and try again. |

## Security and privacy

By default, captured chats go to the RelayAI server and to Google Gemini. With your own key, they go only to the provider you chose. The key is kept in `chrome.storage.local` and is never sent to the RelayAI server. See [PRIVACY.md](PRIVACY.md).

The token keeps casual traffic off your server, but anyone you give the extension to can read it in `config.js`. If you publish the extension, replace the shared token with per-user sign-in.

## Project layout

| Path | Purpose |
| --- | --- |
| `content.js` | Reads the conversation from each AI site |
| `popup.html`, `popup.js` | The popup |
| `background.js` | Gets the summary, from the server or your provider, and opens the target site |
| `providers.js` | Sends prompts to each AI provider with your own key |
| `prompt-builder.js` | Turns a summary into the prompt for the target AI |
| `offscreen.html`, `offscreen.js` | Copies long summaries to the clipboard |
| `relayai-backend/` | The Express server that calls Gemini |
| `relayai-backend/shared/summarizer.js` | Chat types, prompts, reply parsing and retries, used by both the server and the extension |
