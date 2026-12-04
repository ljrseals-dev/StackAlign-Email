# Campaigns
1. Write and save an email in the editor.
2. Campaigns tab → fill **From name** and **Sender physical postal address**, tick the two sending prerequisites, and connect delivery (sign in to the StackAlign server, or enter a service URL and API token).
3. Enter a name, subject, content and send time → **Schedule to all active contacts**.
4. **Run scheduler now** re-checks `AudienceManager.canSend()`; blocked campaigns stay "scheduled" and list the reasons.
5. **Send queued now** delivers the outbox through the server over SMTP, then applies any one-click unsubscribes. A send counts as submitted, and a `sent` analytics event is written, only when SMTP accepted the recipient.

Each message ends with your name and address and an unsubscribe link, and carries `List-Unsubscribe` and `List-Unsubscribe-Post` headers.
