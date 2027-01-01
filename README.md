# Webhook Practice MCP Server

A TypeScript [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server for practicing webhook-related tools. It runs locally over standard input/output (stdio) and uses fictional, in-memory data. It does not send webhook requests or contact external services.

## Project Status

The eight mock tools and automated stdio integration tests are implemented. This is a local learning project, not a production webhook service. Webhooks, mock secrets, and delivery history exist only in process memory and reset when the server stops.

## MCP Tools

| Tool | Behavior |
| --- | --- |
| `list_webhooks` | Lists all current webhooks. Secret values are omitted. |
| `create_webhook` | Creates an enabled, `healthy` webhook with a generated ID and a mock secret. The secret is not included in the response. |
| `update_webhook` | Updates an existing webhook's URL, subscribed events, and/or enabled state. At least one field besides `id` is required. Enabling sets status to `healthy`; disabling sets it to `disabled`. |
| `delete_webhook` | Deletes a webhook and returns its public fields without its secret. Its existing delivery history is retained. |
| `rotate_webhook_secret` | Replaces a webhook's mock secret and returns the new secret. |
| `send_test_event` | Records a simulated successful delivery if the webhook exists, is enabled, and is subscribed to the event. No network request is made. |
| `list_deliveries` | Lists retained delivery records, optionally filtered by webhook ID. |
| `redeliver` | Records a new simulated delivery for an existing delivery if its webhook still exists, is enabled, and remains subscribed to the original event. |

Tool results contain JSON text. Invalid input and failed operations are reported as MCP tool errors; for example, a webhook cannot be updated with duplicate events, an event cannot be sent to a disabled or unsubscribed webhook, and an ineligible delivery cannot be redelivered.

### Example tool inputs

Create a webhook:

```json
{
  "url": "https://example.com/my-webhook",
  "events": ["run.completed", "run.failed"]
}
```

Update a webhook:

```json
{
  "id": "wh_mock_001",
  "enabled": false
}
```

Send a simulated event:

```json
{
  "id": "wh_mock_001",
  "event": "run.completed"
}
```

## Validation and Limits

- URLs must pass URL validation and be no longer than 2,048 characters.
- Event names are trimmed, must not be blank, and may be up to 128 characters.
- Each webhook must have 1–50 unique event names. Duplicate names are rejected after trimming.
- Webhook IDs and delivery IDs supplied as inputs are trimmed, must not be blank, and are limited to 64 characters.
- The server holds at most 100 webhooks, including the two seeded examples.
- Delivery history holds at most 1,000 records. Adding a delivery beyond the limit removes the oldest record. This applies to test deliveries and redeliveries.

## IDs, Secrets, and Delivery History

The two seeded webhook IDs are fixed (`wh_mock_001` and `wh_mock_002`). Newly created webhook IDs use `wh_mock_` plus a UUID generated with Node.js `randomUUID()`. Delivery IDs use `delivery_` plus a UUID. Newly generated mock secrets also use UUIDs.

Secrets are fictional. `list_webhooks`, `create_webhook`, `update_webhook`, and `delete_webhook` responses omit them; `rotate_webhook_secret` returns the replacement secret. The server does not provide production secret storage or authentication.

Deleting a webhook leaves its existing delivery records in history. Those records cannot be redelivered after their webhook has been deleted. Redelivery also fails when the webhook is disabled or no longer subscribed to the event in the original delivery.

## Requirements and Installation

- Node.js 20 or later and npm. The installed MCP Server SDK declares Node.js `>=20`.

From the repository root, install the locked dependencies:

```powershell
npm install
```

## Run and Connect an MCP Client

The server communicates over stdio. Configure an MCP client that supports launching a local stdio server with:

- **Command:** `npm`
- **Arguments:** `start`
- **Working directory:** the repository root

For example, enter those values in the client's local-server configuration or use the equivalent fields in its JSON configuration. Client configuration schemas vary. The project does not include MCP Inspector as a dependency; an Inspector or another MCP client can be used if installed separately and configured to launch this command from the repository root.

To start it manually from a PowerShell terminal at the repository root:

```powershell
npm start
```

The process then waits for MCP protocol messages on stdio; starting it in a terminal does not open a graphical interface.

## Demo Video

This two-minute demonstration shows the local MCP server running through MCP Inspector, including webhook listing, successful event delivery, and error handling.

[Watch the project demonstration](https://drive.google.com/file/d/1lTzKnrf2ok12EM6Fk57ewrhTATC9mc87/view?usp=sharing)

## Tests and Type Checking

Run the automated tests:

```powershell
npm test
```

The suite uses Node's built-in `node:test` runner and starts local child processes. It currently has **6 independently named top-level test cases** covering malformed stdout and cleanup, tool registration and initial secret redaction, webhook creation/update/deletion and validation, secret rotation, delivery and redelivery behavior, and webhook/delivery-history limits. Tests use only fictional local data and make no external network calls.

Run the TypeScript type check:

```powershell
npx tsc --noEmit
```

`tsconfig.json` enables strict checking and includes `src/**/*.ts`. There is no build script; `npm start` runs `src/index.ts` directly with `tsx`.

## Technology

- TypeScript and Node.js
- `@modelcontextprotocol/server` for the MCP server and stdio transport
- Zod for tool input validation
- `tsx` to run the TypeScript source
- Node's built-in test runner for integration tests

## Project Structure

```text
.
├── src/
│   └── index.ts
├── test/
│   └── server.test.js
├── .gitignore
├── package.json
├── package-lock.json
├── README.md
└── tsconfig.json
```

## Possible Future Improvements

- Persist mock data between server runs.
- Add more simulated delivery outcomes and failure modes.
- Add filtering or searching for webhook and delivery lists.

These are possible extensions, not implemented capabilities. The server remains local and mock-only; it does not deliver real webhooks or provide a database or production authentication.
