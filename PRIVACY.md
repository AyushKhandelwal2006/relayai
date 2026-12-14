# RelayAI privacy

RelayAI moves a conversation from one AI site to another. To do that, it sends the conversation to our server and to Google Gemini. This page explains what is sent, when, and what is kept.

## What is sent, and when

Nothing is read or sent until you click **Capture Context**.

1. **When you click Capture Context**, the extension reads the conversation open in the current tab: the message text, the code blocks and who wrote each message. It sends them to the RelayAI server, which passes a shortened copy to Google Gemini to detect the chat type.
2. **When you click Transfer**, the conversation is sent to the server again, with the names of the AI sites you are moving from and to. The server passes it to Google Gemini, which writes the summary. Very long conversations are shortened first.
3. **The summary is then given to the AI site you chose.** Short summaries are placed in the link that opens the site, so they also appear in your browser history. Longer ones are copied to your clipboard for you to paste. For Gemini, the summary is typed into the message box.

The page address, your account details on those sites and your other tabs are not sent.

Everything in the conversation is included, so **do not capture chats that contain passwords, API keys or other people's private information.**

## What is stored

| Where | What | How long |
| --- | --- | --- |
| RelayAI server | Conversations and summaries are held in memory while a request is processed. They are not saved to a database or file. | Until the request finishes |
| RelayAI server | Your IP address and request times, kept in memory to limit how many requests each person can make | Up to about 6 minutes |
| Server logs, kept by our hosting provider (Render) | IP address, number of messages, detected chat type and error messages | Set by the hosting provider |
| Your browser | Your last 20 summaries, shown in the History tab | Until you delete them, click **Clear history** or remove the extension |

## Google Gemini

Google handles the conversation under the [Gemini API terms](https://ai.google.dev/gemini-api/terms). If the server uses Gemini's free tier, those terms allow Google to use the content to improve its products, and human reviewers may read it.

## The AI site you transfer to

Once the summary is in ChatGPT, Claude, Gemini or Perplexity, that site's own privacy policy applies.

## What we don't do

RelayAI has no analytics, advertising or tracking, and we don't sell data.

## Questions

Open an issue at <https://github.com/AyushKhandelwal2006/relayai/issues>. Issues are public, so don't include private conversations.
