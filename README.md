# Webhook Practice MCP Server

A local TypeScript Model Context Protocol (MCP) server for practicing webhook-related tools. It uses fictional data stored in memory and communicates over standard input/output (stdio). It does not send real webhook requests or contact external services.

## Project Status

This project is in active development as a learning exercise. Webhooks, secrets, and delivery records are mock data. All in-memory changes are lost when the server process stops.

## Implemented MCP Tools

The server registers eight tools:

| Tool | What it does |
| --- | --- |
| `list_webhooks` | Lists all current mock webhooks. Secret values are omitted. |
| `create_webhook` | Adds a mock webhook with a generated ID, enabled state, and `healthy` status. |
| `update_webhook` | Updates an existing webhook's URL, events, or enabled state. At least one update field is required. |
| `delete_webhook` | Deletes a webhook and returns its public fields. Existing delivery history is retained. |
| `rotate_webhook_secret` | Replaces a webhook's mock secret and returns the new mock secret. |
| `send_test_event` | Simulates a successful event delivery when the webhook exists, is enabled, and subscribes to the event. No network request is made. |
| `list_deliveries` | Lists retained mock deliveries, optionally filtered by webhook ID. |
| `redeliver` | Simulates another successful delivery for an existing delivery, if its webhook still exists, is enabled, and subscribes to that event. |

Tool results are returned as text containing JSON, except for tool errors reported by the MCP server.

### Input examples

Create a webhook:

```json
{
  "url": "https://example.com/my-webhook",
  "events": ["run.completed", "run.failed"]
}
```

Update a webhook (one or more of `url`, `events`, and `enabled` must be supplied along with `id`):

```json
{
  "id": "wh_mock_001",
  "enabled": false
}
```

Send a simulated test event:

```json
{
  "id": "wh_mock_001",
  "event": "run.completed"
}
```

### Validation and storage limits

- Webhook URLs must be valid URLs no longer than 2,048 characters.
- Event names are trimmed, must not be blank, and may be up to 128 characters.
- A webhook must have 1–50 event names.
- Webhook IDs and delivery IDs are trimmed, must not be blank, and are limited to 64 characters.
- The server holds at most 100 webhooks, including the two seeded examples. Creating another webhook at the limit returns a tool error.
- Delivery history holds at most 1,000 records. When another simulated delivery is added, the oldest record is removed. This applies to test events and redeliveries.

Webhook IDs and delivery IDs use UUIDs with the `wh_mock_` and `delivery_` prefixes. Secrets are fictional: regular list, create, update, and delete responses omit them; `rotate_webhook_secret` returns the replacement mock secret.

Deleting a webhook does not remove its existing delivery history. A retained delivery for a deleted webhook cannot be redelivered because its webhook no longer exists.

## Requirements

- Node.js
- npm

The project does not declare a specific Node.js version in `package.json`.

## Getting Started

Install the dependencies from the repository root:

```powershell
npm install
```

Start the MCP server:

```powershell
npm start
```

The server runs over stdio. Connect to it from an MCP-compatible client or development tool; starting it in a terminal alone does not provide a graphical interface.

## Tests and Type Checking

Run the automated MCP stdio integration test:

```powershell
npm test
```

The test runner uses Node's built-in `node:test` and the existing `tsx` package. The integration test starts the server as a child process and exercises its registered tools without making external requests.

Run the TypeScript check:

```powershell
npx tsc --noEmit
```

`tsconfig.json` enables strict checking, uses the `NodeNext` module settings, and includes TypeScript files under `src/`. There is no separate build script; `npm start` runs `src/index.ts` with `tsx`.

## Technology

- TypeScript and Node.js
- MCP Server SDK (`@modelcontextprotocol/server`)
- Zod for tool input validation
- `tsx` for running TypeScript
- Node's built-in test runner for integration tests

## Project Structure

```text
.
├── src/
│   └── index.ts
├── test/
│   └── server.test.js
├── package.json
├── package-lock.json
├── tsconfig.json
└── README.md
```

## Possible Future Improvements

Future work may extend this local practice server with:

- Filtering and searching the mock webhook and delivery lists
- More simulated delivery outcomes and error cases
- Additional focused tests for tool validation and edge cases
- Examples for connecting an MCP-compatible client

These are ideas, not implemented capabilities. The project remains a local mock server: it does not deliver real webhooks, use a database, or provide production authentication.
