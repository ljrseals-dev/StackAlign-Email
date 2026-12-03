# Optional IMAP adapter

The IMAP adapter is intentionally isolated from the browser application. Browsers
cannot safely implement generic IMAP/SMTP connections. A future bridge service will
translate IMAP/SMTP operations into the StackAlign domain contract.

This directory is a boundary placeholder, not an implemented IMAP client.
