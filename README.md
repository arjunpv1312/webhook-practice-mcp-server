# Webhook Practice MCP Server

A local TypeScript Model Context Protocol (MCP) server for practicing webhook tools.
It uses fictional, in-memory data and is being developed iteratively toward a more complete webhook workflow.

## Project Status

**In active development**

The server currently runs over stdio and provides basic create, read, update, and delete operations for mock webhooks.
All data is reset whenever the server process restarts.

## Current Features

### `list_webhooks`

Lists all fictional webhook endpoints currently stored in memory.

Each webhook contains:

- `id`
- `url`
- `events`
- `enabled`
- `status`

### `create_webhook`

Creates a new fictional webhook and adds it to the local mock data.

**Input**

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `url` | string | Yes | A valid webhook URL |
| `events` | string[] | Yes | A non-empty list of event names |

**Example**

```json
{
  "url": "https://example.com/my-webhook",
  "events": ["run.completed", "run.failed"]
}
```

New webhooks receive a generated mock ID, are enabled by default, and start with a `healthy` status.

### `update_webhook`

Updates an existing webhook by ID.

**Input**

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string | Yes | ID of the webhook to update |
| `url` | string | No | A new valid webhook URL |
| `events` | string[] | No | A new non-empty list of event names |
| `enabled` | boolean | No | Enables or disables the webhook |

At least one of `url`, `events`, or `enabled` must be provided.

**Example**

```json
{
  "id": "wh_mock_001",
  "enabled": false,
  "events": ["run.completed"]
}
```

If the ID does not exist, the tool returns a text response stating that the webhook was not found.

### `delete_webhook`

Deletes a fictional webhook by ID and returns the deleted webhook information.

**Input**

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | string | Yes | ID of the webhook to delete |

**Example**

```json
{
  "id": "wh_mock_002"
}
```

If the ID does not exist, the tool reports an error.

## Technology Stack

- TypeScript
- Node.js
- MCP Server SDK
- Zod schema validation
- `tsx` development runner

## Requirements

- Node.js
- npm

## Getting Started

Install dependencies:

```powershell
npm install
```

Start the MCP server:

```powershell
npm start
```

The server communicates over stdio. A compatible MCP client or development tool is required to discover and invoke the registered tools.

## Available Scripts

| Command | Description |
| --- | --- |
| `npm start` | Starts `src/index.ts` with `tsx` |
| `npm test` | Runs tests through Node's test runner with `tsx` loaded |

## Project Structure

```text
.
├── src/
│   └── index.ts
├── package.json
├── tsconfig.json
└── README.md
```

## Development Notes

- All webhook data is local and fictional.
- Webhook changes exist only while the server process is running.
- Webhook URLs are limited to 2,048 characters; event names are trimmed, non-empty, and limited to 128 characters, with at most 50 events per webhook.
- The server allows up to 100 webhooks and keeps the newest 1,000 delivery records, removing the oldest record when the history is full.
- URLs and events are never sent to external services.
- The project intentionally uses mock operations while new functionality is developed.
- Package dependencies should only be changed when a feature requires them.

## Planned Improvements

This project is a work in progress. Future updates may include:

- Webhook filtering and search
- Pagination for larger webhook lists
- Consistent structured error responses
- Persistent storage
- Delivery history and retry behavior
- Input and action tests
- Example MCP client configurations
- Authentication or secret-management examples
- Real webhook endpoint integrations where appropriate

## Contributing

This repository is an ongoing learning project. When contributing or extending it:

- Keep mock behavior local and fictional.
- Preserve the existing MCP server architecture.
- Add or update documentation for every new tool.
- Keep package changes intentional and well tested.

This README will continue to be updated as the project grows.
