# Mailchimp
Create an API key (data centre suffix, e.g. `-us21`). Build `MailchimpConnector` with the key, the data centre and your audience id. Webhook secret: a long random string embedded in the webhook URL (`subscribeWebhooks(url, audienceId)`); the receiver compares it in constant time. Status mapping follows the documented enums. Not tested against a live account.
