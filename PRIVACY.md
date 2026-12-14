# RelayAI privacy

RelayAI moves a conversation from one AI site to another. To do that, it sends the conversation to an AI that writes a summary. Where it goes depends on the mode you use:

- **RelayAI server (the default):** the conversation goes to our server, which sends it to Google Gemini.
- **Your own API key:** the conversation goes straight from your browser to the AI provider you chose in Settings. Our server receives nothing.

The bottom of the popup shows which mode is on.

## What is sent, and when

No conversation is read or sent until you click **Capture Context**.

1. **When you click Capture Context**, the extension reads the conversation open in the current tab: the message text, the code blocks and who wrote each message. To detect the chat type, it sends them to the RelayAI server, which passes a shortened copy to Google Gemini. With your own key, it sends the shortened copy straight to your provider instead.
2. **When you click Transfer**, the conversation is sent again the same way, and the AI writes the summary. Our server also receives the names of the AI sites you are moving from and to. Very long conversations are shortened first.
3. **The summary is then given to the AI site you chose.** Short summaries are placed in the link that opens the site, so they also appear in your browser history. Longer ones are copied to your clipboard for you to paste. For Gemini, the summary is typed into the message box.

If you have no key set, opening the popup also sends an empty request to our server to wake it up. Like any web request, it shows your IP address.

The page address, your account details on those sites and your other tabs are not sent.

Everything in the conversation is included, so **do not capture chats that contain passwords, API keys or other people's private information.**

## Your API key

If you add your own key, it is saved only in this browser, in the extension's local storage. It is not synced to your Google account, and websites can't read it. Chrome does not encrypt it, so someone with access to your computer account could find it.

The key is sent only to the provider it belongs to, or to the custom address you entered. It is never sent to our server. **Remove key** in Settings deletes it.

## What is stored

| Where | What | How long |
| --- | --- | --- |
| RelayAI server | Conversations and summaries are held in memory while a request is processed. They are not saved to a database or file. | Until the request finishes |
| RelayAI server | Your IP address and request times, kept in memory to limit how many requests each person can make | Up to about 6 minutes |
| Server logs, kept by our hosting provider (Render) | IP address, number of messages, detected chat type and error messages | Set by the hosting provider |
| Your browser | Your API key, provider, model and base URL, if you set them | Until you click **Remove key** or remove the extension |
| Your browser | Your last 20 summaries, shown in the History tab | Until you delete them, click **Clear history** or remove the extension |

## The AI that writes the summary

**With the RelayAI server**, Google handles the conversation under the [Gemini API terms](https://ai.google.dev/gemini-api/terms). If the server uses Gemini's free tier, those terms allow Google to use the content to improve its products, and human reviewers may read it.

**With your own key**, the provider's terms for your account apply. Some providers use content from free plans to train their models, so check before you capture anything sensitive. OpenRouter passes requests on to other companies that run the models. The provider also sees your IP address.

## The AI site you transfer to

Once the summary is in ChatGPT, Claude, Gemini or Perplexity, that site's own privacy policy applies.

## What we don't do

RelayAI has no analytics, advertising or tracking, and we don't sell data.

## Questions

Open an issue at <https://github.com/AyushKhandelwal2006/relayai/issues>. Issues are public, so don't include private conversations.
