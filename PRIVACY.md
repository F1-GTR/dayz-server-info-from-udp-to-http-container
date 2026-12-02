# Privacy Policy — DayZ Server Tracker & HTTP→UDP Relay

**Last updated:** 2026-12-02

This policy covers:

- the **DayZ Server Tracker** browser extension (Chrome / Firefox)
- the open-source **HTTPS→UDP relay** container in this repository

## Summary

The extension developer does **not** collect personal data and does **not** receive analytics, advertising identifiers, or account data from users of the extension.

## What stays on your device (browser extension)

Settings are stored only in the browser’s local extension storage:

- address of **your** HTTPS→UDP relay
- list of DayZ servers you added (host / query port / label)
- widget appearance (opacity, size, position, fields)
- sites where the widget may appear

## What leaves your browser

When you configure a relay and an active DayZ server, the extension sends HTTPS/HTTP requests **only to the relay URL you entered**. The request contains the game server host and query port you configured, so the relay can perform an A2S query.

- No default relay is hard-coded.
- The extension developer does not operate or receive those requests unless **you** point the extension at a relay you control (or a third party you chose).
- Website page content is not uploaded to the extension developer.

## Self-hosted relay (this repository)

If you run the relay container yourself:

- requests hit **your** server only;
- the relay forwards A2S UDP queries to the DayZ server you asked about;
- this open-source project does not phone home and does not send your traffic to the extension developer.

If someone else hosts a relay for you, their own hosting/privacy rules also apply to that service.

## Chrome Web Store / Firefox Add-ons disclosure

- Personally identifiable information: **not collected** by the extension developer
- Health / financial / authentication / location / web history for the developer: **not collected**
- Remote code: **not used** by the extension
- User data is not sold and not used for purposes unrelated to showing DayZ server status via the user’s own relay

## Contact

Use the Issues page of this repository:  
https://github.com/F1-GTR/dayz-server-info-from-udp-to-http-container/issues
