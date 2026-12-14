# RelayAI privacy

RelayAI moves a conversation from one AI site to another. To do that, it sends the conversation to an AI that writes a summary. You choose that AI and use your own API key for it, so the conversation goes straight from your browser to the provider. We don't receive your conversations, your summaries or your key.

Developers can also build RelayAI with a server of their own. The public version has no server. If your copy has one, see [Copies that use a server](#copies-that-use-a-server).

## What is sent, and when

No conversation is read or sent until you click **Capture Context**.

1. **When you click Capture Context**, the extension reads the conversation open in the current tab: the message text, the code blocks and who wrote each message. To detect the chat type, it sends a shortened copy to your AI provider.
2. **When you click Transfer**, the conversation is sent to your provider again, which writes the summary. Very long conversations are shortened first.
3. **The summary is then given to the AI site you chose.** Short summaries are placed in the link that opens the site, so they also appear in your browser history. Longer ones are copied to your clipboard for you to paste. For Gemini, the summary is typed into the message box.

**When you click Test key**, the extension sends your provider one short fixed message with no conversation in it.

The page address, your account details on those sites and your other tabs are not sent.

Everything in the conversation is included, so **do not capture chats that contain passwords, API keys or other people's private information.**

## Your API key

Your key is saved only in this browser, in the extension's local storage. It is not synced to your Google account, and websites can't read it. Chrome does not encrypt it, so someone with access to your computer account could find it.

The key is sent only to the provider it belongs to, or to the custom address you entered. It is never sent to us. **Remove key** in Settings deletes it.

## What is stored

| Where | What | How long |
| --- | --- | --- |
| Your browser | Your API key, provider, model and base URL | Until you click **Remove key** or remove the extension |
| Your browser | Your last 20 summaries, shown in the History tab | Until you delete them, click **Clear history** or remove the extension |

## The AI that writes the summary

Your provider's terms apply to what you send. It also sees your IP address.

**If you use a free Google Gemini key**, the [Gemini API terms](https://ai.google.dev/gemini-api/terms) allow Google to use your chats to improve its products, and human reviewers may read them. Other providers may do the same on free plans, so check before you capture anything sensitive.

OpenRouter passes requests on to other companies that run the models.

## The AI site you transfer to

Once the summary is in ChatGPT, Claude, Gemini or Perplexity, that site's own privacy policy applies.

## Copies that use a server

If someone gave you a copy of RelayAI that is set up with a server, the bottom of the popup says **Using the RelayAI server** until you save your own key. In that mode:

- Conversations go to that server, which passes them to Google Gemini under the Gemini API terms above. The server also receives the names of the AI sites you are moving from and to.
- The server holds conversations and summaries in memory only while it handles a request. It doesn't save them to a database or file.
- It keeps your IP address and request times in memory for up to about 6 minutes, to limit how many requests each person can make.
- Its logs, kept by the hosting provider, contain your IP address, the number of messages, the detected chat type and error messages.
- Opening the popup sends the server an empty request to wake it up, which shows it your IP address.

Once you save your own key, none of this applies.

## What we don't do

RelayAI has no analytics, advertising or tracking, and we don't sell data.

RelayAI's use of information received from Chrome APIs adheres to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements.

## Questions

Open an issue at <https://github.com/AyushKhandelwal2006/relayai/issues>. Issues are public, so don't include private conversations.
