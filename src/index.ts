
import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";

const MAX_WEBHOOKS = 100;
const MAX_DELIVERIES = 1_000;
const MAX_URL_LENGTH = 2_048;
const MAX_EVENT_NAME_LENGTH = 128;
const MAX_EVENTS_PER_WEBHOOK = 50;
const MAX_ID_LENGTH = 64;

const webhookIdSchema = z.string().trim().min(1).max(MAX_ID_LENGTH);
const webhookUrlSchema = z.string().url().max(MAX_URL_LENGTH);
const eventNameSchema = z.string().trim().min(1).max(MAX_EVENT_NAME_LENGTH);
const eventsSchema = z
  .array(eventNameSchema)
  .min(1)
  .max(MAX_EVENTS_PER_WEBHOOK)
  .refine((events) => new Set(events).size === events.length, {
    message: "Event names must be unique."
  });

// Fictional data for local practice only.
const mockWebhooks = [
  {
    id: "wh_mock_001",
    url: "https://example.com/webhook-one",
    events: ["run.completed", "run.failed"],
    enabled: true,
    status: "healthy",
    secret: "mock_secret_001"
  },
  {
    id: "wh_mock_002",
    url: "https://example.com/webhook-two",
    events: ["workspace.updated"],
    enabled: false,
    status: "disabled",
    secret: "mock_secret_002"
  }
];

function toPublicWebhook(webhook: (typeof mockWebhooks)[number]) {
  const { secret: _secret, ...publicWebhook } = webhook;
  return publicWebhook;
}

type Delivery = {
  id: string;
  webhookId: string;
  event: string;
  status: "success";
  message: string;
  createdAt: string;
};

// Stores fictional delivery history.
const mockDeliveries: Delivery[] = [];

function storeDelivery(delivery: Delivery) {
  mockDeliveries.push(delivery);
  if (mockDeliveries.length > MAX_DELIVERIES) {
    mockDeliveries.shift();
  }
}

function createServer() {
  const server = new McpServer({
    name: "webhook-practice-server",
    version: "1.0.0"
  });

  // 1. List webhooks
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
          text: JSON.stringify(mockWebhooks.map(toPublicWebhook), null, 2)
        }
      ]
    })
  );

  // 2. Create webhook
  server.registerTool(
    "create_webhook",
    {
      description: "Create a fictional webhook endpoint in local mock data.",
      inputSchema: z.object({
        url: webhookUrlSchema,
        events: eventsSchema
      })
    },
    async ({ url, events }) => {
      if (mockWebhooks.length >= MAX_WEBHOOKS) {
        throw new Error(`Maximum of ${MAX_WEBHOOKS} mock webhooks reached.`);
      }

      const newWebhook = {
        id: `wh_mock_${randomUUID()}`,
        url,
        events,
        enabled: true,
        status: "healthy",
        secret: `mock_secret_${randomUUID()}`
      };

      mockWebhooks.push(newWebhook);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(toPublicWebhook(newWebhook), null, 2)
          }
        ]
      };
    }
  );

  // 3. Update webhook
  server.registerTool(
    "update_webhook",
    {
      description: "Update an existing fictional webhook.",
      inputSchema: z.object({
        id: webhookIdSchema,
        url: webhookUrlSchema.optional(),
        events: eventsSchema.optional(),
        enabled: z.boolean().optional()
      }).refine(
        (data) =>
          data.url !== undefined ||
          data.events !== undefined ||
          data.enabled !== undefined,
        {
          message: "Provide at least one field to update."
        }
      )
    },
    async ({ id, url, events, enabled }) => {
      const webhook = mockWebhooks.find(
        (item) => item.id === id
      );

      if (!webhook) {
        throw new Error(`Webhook with ID ${id} not found.`);
      }

      if (url !== undefined) {
        webhook.url = url;
      }

      if (events !== undefined) {
        webhook.events = events;
      }

      if (enabled !== undefined) {
        webhook.enabled = enabled;
        webhook.status = enabled ? "healthy" : "disabled";
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(toPublicWebhook(webhook), null, 2)
          }
        ]
      };
    }
  );

  // 4. Delete webhook
  server.registerTool(
    "delete_webhook",
    {
      description: "Delete a fictional webhook using its ID.",
      inputSchema: z.object({
        id: webhookIdSchema
      })
    },
    async ({ id }) => {
      const webhookIndex = mockWebhooks.findIndex(
        (webhook) => webhook.id === id
      );

      if (webhookIndex === -1) {
        throw new Error(`Webhook with ID ${id} not found.`);
      }

      const deletedWebhook = mockWebhooks.splice(webhookIndex, 1)[0];

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                message: "Webhook deleted successfully.",
                deletedWebhook: toPublicWebhook(deletedWebhook)
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  // 5. Rotate webhook secret
  server.registerTool(
    "rotate_webhook_secret",
    {
      description: "Replace the fictional secret of an existing webhook.",
      inputSchema: z.object({
        id: webhookIdSchema
      })
    },
    async ({ id }) => {
      const webhook = mockWebhooks.find(
        (webhook) => webhook.id === id
      );

      if (!webhook) {
        throw new Error(`Webhook with ID ${id} not found.`);
      }

      const newSecret = `mock_secret_${randomUUID()}`;

      webhook.secret = newSecret;

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                message: "Webhook secret rotated successfully.",
                id: webhook.id,
                secret: webhook.secret
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  // 6. Send test event
  server.registerTool(
    "send_test_event",
    {
      description: "Simulate sending a test event to a fictional webhook.",
      inputSchema: z.object({
        id: webhookIdSchema,
        event: eventNameSchema
      })
    },
    async ({ id, event }) => {
      const webhook = mockWebhooks.find(
        (webhook) => webhook.id === id
      );

      if (!webhook) {
        throw new Error(`Webhook with ID ${id} not found.`);
      }

      if (!webhook.enabled) {
        throw new Error(`Webhook with ID ${id} is disabled.`);
      }

      if (!webhook.events.includes(event)) {
        throw new Error(
          `Webhook is not subscribed to event: ${event}`
        );
      }

      const delivery: Delivery = {
        id: `delivery_${randomUUID()}`,
        webhookId: webhook.id,
        event,
        status: "success",
        message: "Test event delivered successfully (simulated).",
        createdAt: new Date().toISOString()
      };

      storeDelivery(delivery);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                ...delivery,
                simulated: true
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  // 7. List webhook deliveries
  server.registerTool(
    "list_deliveries",
    {
      description: "List fictional webhook delivery history.",
      inputSchema: z.object({
        webhookId: webhookIdSchema.optional()
      })
    },
    async ({ webhookId }) => {
      const deliveries = webhookId
        ? mockDeliveries.filter(
            (delivery) => delivery.webhookId === webhookId
          )
        : mockDeliveries;

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(deliveries, null, 2)
          }
        ]
      };
    }
  );

  // 8. Redeliver a webhook event
  server.registerTool(
    "redeliver",
    {
      description: "Simulate another delivery attempt using an existing delivery ID.",
      inputSchema: z.object({
        deliveryId: z.string().trim().min(1).max(MAX_ID_LENGTH)
      })
    },
    async ({ deliveryId }) => {
      const originalDelivery = mockDeliveries.find(
        (delivery) => delivery.id === deliveryId
      );

      if (!originalDelivery) {
        throw new Error(
          `Delivery with ID ${deliveryId} not found.`
        );
      }

      const webhook = mockWebhooks.find(
        (item) => item.id === originalDelivery.webhookId
      );

      if (!webhook) {
        throw new Error(
          `Webhook with ID ${originalDelivery.webhookId} not found.`
        );
      }

      if (!webhook.enabled) {
        throw new Error(
          `Webhook with ID ${webhook.id} is disabled.`
        );
      }

      if (!webhook.events.includes(originalDelivery.event)) {
        throw new Error(
          `Webhook is not subscribed to event: ${originalDelivery.event}`
        );
      }

      const newDelivery: Delivery = {
        id: `delivery_${randomUUID()}`,
        webhookId: webhook.id,
        event: originalDelivery.event,
        status: "success",
        message: "Redelivery successful (simulated).",
        createdAt: new Date().toISOString()
      };

      storeDelivery(newDelivery);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                message: "Webhook redelivered successfully (simulated).",
                originalDeliveryId: originalDelivery.id,
                newDelivery
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  return server;
}

void serveStdio(createServer);

console.error("Local webhook practice MCP server started.");
