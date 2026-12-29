# Gmail MCP spike (Phase 0)

> **Update, 29 December 2026 (Phase 5).** Google's pages were read again and this page is partly out of date. What holds now:
>
> - **Only MCP from 1 February 2027.** The [Workspace AI Tools Addendum](https://workspace.google.com/terms/ai-tools) allows an AI-driven tool to reach Gmail only through a Google MCP. REST does not stay for attachments or history. Google counts its Workspace CLI as such a tool interface, which may be a way to attached files later.
> - **Sending without a click each time is possible.** Google's question offers **Always allow** answers, which hold for 90 days ([elicitation guide](https://developers.google.com/workspace/guides/mcp-elicitation)). InboxPilot shows the question and never answers it.
> - **What replies need.** `get_message` with the raw format gives `Reply-To` and `Message-ID` for messages without attachments, and `create_draft` threads a reply by the message it answers.
> - **Drafts.** The server has no tool that deletes a draft. `trash_message` needs the wider `gmail.modify` permission and Google's confirmation every time, so a discarded draft stays in Gmail.
> - **Daily allowance.** 5,000 requests a project. A search or a list of drafts counts as 10.
> - **Still not seen live:** every call that reads or sends, until the two settings below are in place in the Google app.
>
> How it was built is in the [0.10 report](../reports/inboxpilot-0.10-phase5-report.md).

8 December 2026. Plan section 4.3, decision 2.

Google wants AI tools to reach Gmail through its Gmail MCP server from 1 February 2027. This spike checked what that server can do for InboxPilot from a local Node client, before any of InboxPilot's Gmail access moves to it.

The result is `src/mail/gmail-mcp.mjs`, a `MailGateway` for Gmail MCP. Nothing used it before 0.10. Its tests (`test/gmail-mcp.test.mjs`) copy the server's behaviour seen today, and `scripts/gmail-mcp-check.mjs` repeats the live check.

## What ran against Google's server

The check used a copy of a real InboxPilot data folder, the account's existing sign-in (scope `gmail.readonly`) and only calls that read. It printed counts and field names, never mail text.

| Step | Result |
|---|---|
| `server/discover` | Works. The server is `gmailmcp`. It accepts protocol versions 2024-11-05 to 2026-07-28. |
| `tools/list` | Works. It lists 30 tools, as the plan expected. |
| `tools/call search_threads` | Refused with HTTP 403: the Gmail MCP API is not turned on in the Google Cloud project of the account's Google app. |

Two details Google's guides do not mention, found by trial:

- Each request must carry `io.modelcontextprotocol/protocolVersion` and `io.modelcontextprotocol/clientCapabilities` in `params._meta`. Without them the server answers `-32602`. This includes `server/discover`.
- Each request must repeat its JSON-RPC method in an `Mcp-Method` header, and a `tools/call` must repeat the tool name in `Mcp-Name`. Without them the server answers `-32020 Header mismatch`.

The server is stateless: no `initialize`, one JSON-RPC request per POST. It may answer as JSON or as server-sent events, and the client reads both.

**Not yet seen live:** a successful search, a message read, and whether the shared Google app also needs **Use this client for an AI-powered agent** ticked. Google's troubleshooting guide lists a missing setting as one cause of a 403 on the first `tools/call`. To finish the live check, turn on the Gmail MCP API in the project of the Google app, then run `node scripts/gmail-mcp-check.mjs <copy of a data folder>`.

## What Google's documentation says

Pages read on 8 December 2026:

- the Gmail MCP setup guide;
- the tool reference;
- Google Workspace's MCP configuration and elicitation guides;
- Google Cloud's *Manage OAuth clients* help.

- **Setup.** The Google Cloud project must turn on both the Gmail API and the Gmail MCP API (`gmailmcp.googleapis.com`). The OAuth client must have **Use this client for an AI-powered agent** selected. Personal-mode onboarding selects it for you, and an existing client can be changed later under Google Auth Platform > Clients. The setting grants no extra access and changes nothing for REST calls.
- **Scopes.** The scopes InboxPilot already asks for are enough:
  - `gmail.readonly` covers `search_threads`, `get_thread`, `get_message` and `list_labels`;
  - `gmail.send` covers `send_message` and `reply`.
- **Search.** `search_threads` finds threads, not messages. It returns at most 50 threads a page and at most 5 messages of each thread. `get_thread` returns a whole thread.
- **Reading.** `get_message` returns the sender, the recipients, the subject, the date, labels, the plain text (or HTML) and the attachments' names and ids. It returns no `Reply-To` or `Message-ID` header. Raw MIME is available only for messages without attachments.
- **Attachments.** No tool downloads them.
- **Sending.** The server decides on each call whether a person must confirm it in a form that Google supplies, through MCP *form elicitation*. Its rules:
  - Sending to someone outside your organisation usually needs that confirmation, and creating a draft never does.
  - A client that cannot show the form gets error `-32021` whenever a confirmation is needed.
  - Google offers "Always allow for these recipients" and "Always allow this tool" where its policy permits.
  - A second endpoint, `/mcp/v1self`, has no sending tools at all.
- **Sync.** There is no history, watch or push tool.

## What this means for each gateway method

| Gateway method | Over Gmail MCP |
|---|---|
| `listMessages` | Yes, through threads. A matching thread brings all of its messages, including ones the search alone would not match. The scan already skips messages it has processed. |
| `messageSummary` | Yes. |
| `message` | Text, sender, subject and date, yes. Replies go to the sender because there is no `Reply-To`, and there is no `Message-ID` to thread a reply on. Calendar invitations are attachments, so they cannot be read. |
| `attachment` | No. |
| `send` | Only after Google's confirmation form for most recipients. Each recruiter is a new recipient, so "always allow" rarely helps. |
| `findSent` | Approximate: the newest message of the matching sent thread. |
| Incremental sync (Phase 1) | No. A history-based sync needs REST. |

## Recommendation

1. **Reads.** Gmail MCP can carry search, summaries and message text once its project settings are in place. Attachments, `Reply-To`, `Message-ID` and history-based sync still need the REST API, which Google's rule limits to Standard Tier quotas for AI tools rather than forbidding. A single person's inbox stays well within them. Phase 5 makes MCP the default for what it can do and keeps REST for the rest.
2. **Sending.** InboxPilot already asks you to approve every send. Over MCP, Google asks for its own confirmation as well, in a form InboxPilot would show (form elicitation, Phase 5). Sending in Automatic mode cannot happen without a person for new recipients. The options for 1 February 2027 are:
   - Show Google's confirmation inside InboxPilot's approval step.
   - Prepare a Gmail draft (no confirmation needed) for you to send from Gmail.
   - Keep sending on REST within Standard Tier quotas.

   The plan's risks (section 12) leave this choice to you, before 1 February 2027.
3. **Connection steps.** The Personal-mode steps now tell you to leave **Use this client for an AI-powered agent** ticked. The shared Google app needs two more steps for MCP: turn on the Gmail MCP API and tick that setting. They join the connection steps, in all five places, in the release that switches MCP on. Steps for a feature that is off would only confuse.
4. **Network list.** `gmailmcp.googleapis.com` joins InboxPilot's allowed destinations in the same release, not before.
