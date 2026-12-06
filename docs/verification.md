# Verification — InboxPilot 0.2.1 Windows automation preview

Version 0.2.1 renames the product to InboxPilot, adds outlined SVG logos and a favicon, updates launcher/export/notification branding, and preserves legacy data and sent-message identifiers. The underlying automation acceptance results below apply to version 0.2.0; branding and package regression results are recorded alongside the new archive.

Tested on 6 December 2026 on the development Windows x64 machine with Node.js 24.20.0 and Ollama 0.40.3. These are development acceptance checks, not production certification or an accuracy benchmark.

## Observed passes

- 52 automated tests: encrypted persistence; scheduling/time zones/restart; account isolation; exact IDs; PDF/DOCX/XLSX parsing; approval invalidation; explicit application gates; recipient rules; duplicates; uncertain send recovery; OAuth state/PKCE/scopes/refresh; Calendar idempotency; MIME attachments; local API controls; model discovery and validation.
- All source, frontend and script JavaScript syntax checks.
- Real Qwen3:8b automation: four synthetic message categories, attached candidate CSV ID matching, recruiter draft with approved resume, repeated scan/calendar deduplication, approved LaTeX export preserving the old resume. Google and Windows notifications were simulated; zero real emails sent.
- Real manual models: Qwen3:8b and Llama3.2:3b passed five cases each (readiness, extraction, summary, reply and hostile source). Gemma:2b passed four but failed the strict readiness evidence check. Selection support does not promise equal accuracy.
- Browser: navigation; profile save/reload; multiple scan times including midnight persisted; synthetic resume uploaded to encrypted storage and approved; no observed console errors. Manual draft editing/copy/export and narrow-screen layout were checked during the earlier phase.
- Actual Windows DPAPI key protection and encrypted state initialized on this machine. Preview tests used separate temporary data, not a real mailbox profile.

## Remaining acceptance checks

- Actual Google consent using the user's Desktop OAuth client; live Gmail pagination/attachments, sending and Calendar insertion. Adapter tests simulate Google responses.
- Real Windows logon/task launch, sleep/offline recovery and notifications under the user's system settings.
- Broad OCR quality, large/hostile documents, Unicode resume layout and Overleaf compilation.
- Clean Windows installation, signed installer/update flow, public Google distribution requirements and extensive model/hardware combinations.
- Direct Overleaf browser editing and Bedrock are not implemented.

The archive is checked separately after packaging. Its smoke test uses bundled Node with Node absent from PATH, an extraction directory containing spaces, isolated encrypted data, real model discovery and Qwen extraction. Release results are recorded beside the ZIP.
