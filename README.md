# RelayAI

RelayAI is a Chrome extension that moves a conversation from one AI site to another. It reads the chat you have open, has Google Gemini summarize it, and opens the AI you choose with that summary, so you can carry on without explaining everything again.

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

## How it works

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

## Setup

You need Node.js 20 or later, Chrome 109 or later and a [Gemini API key](https://aistudio.google.com/apikey).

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

Gemini is mocked, so the tests need no API key or network access.

## Troubleshooting

| Message | What to do |
| --- | --- |
| `Missing or invalid RelayAI token` | Make `token` in `config.js` match `RELAY_API_TOKEN` on the server, then reload the extension. |
| `config.js is missing or has no token` | Copy `config.example.js` to `config.js` and fill it in. |
| `Failed to fetch` | Check that the server is running and that `EXTENSION_ORIGIN` matches the extension's ID. |
| `Content script not ready` | Refresh the AI page and try again. |

## Security and privacy

Captured chats are sent to the RelayAI server and to Google Gemini. See [PRIVACY.md](PRIVACY.md).

The token keeps casual traffic off your server, but anyone you give the extension to can read it in `config.js`. If you publish the extension, replace the shared token with per-user sign-in.

## Project layout

| Path | Purpose |
| --- | --- |
| `content.js` | Reads the conversation from each AI site |
| `popup.html`, `popup.js` | The popup |
| `background.js` | Calls the server and opens the target site |
| `prompt-builder.js` | Turns a summary into the prompt for the target AI |
| `offscreen.html`, `offscreen.js` | Copies long summaries to the clipboard |
| `relayai-backend/` | The Express server that calls Gemini |
