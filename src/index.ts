
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";

// Fictional data for local practice only.
const mockWebhooks = [
  {
    id: "wh_mock_001",
    url: "https://example.com/webhook-one",
    events: ["run.completed", "run.failed"],
    enabled: true,
    status: "healthy"
  },
  {
    id: "wh_mock_002",
    url: "https://example.com/webhook-two",
    events: ["workspace.updated"],
    enabled: false,
    status: "disabled"
  }
];

function createServer() {
  const server = new McpServer({
    name: "webhook-practice-server",
    version: "1.0.0"
  });

  server.registerTool(
    "list_webhooks",
    {
      description: "List fictional webhook endpoints from local mock data.",
      inputSchema: z.object({})
    },
    async () => ({
      content: [
        {
          type: "text",
          text: JSON.stringify(mockWebhooks, null, 2)
        }
      ]
    })
  );

  return server;
}

void serveStdio(createServer);

console.error("Local webhook practice MCP server started.");
