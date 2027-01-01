import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import test from "node:test";

class RpcError extends Error {}

function startServer(args = ["--import", "tsx", "src\\index.ts"]) {
  const child = spawn(process.execPath, args, {
    stdio: ["pipe", "pipe", "pipe"]
  });
  const lines = createInterface({ input: child.stdout });
  const pending = new Map();
  const stderr = [];
  let nextId = 1;
  let stdoutError;
  const exitPromise = once(child, "exit");

  child.stderr.on("data", (chunk) => stderr.push(chunk.toString()));

  lines.on("line", (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch (error) {
      stdoutError = new Error(
        `Invalid JSON from MCP server stdout: ${error.message}`
      );
      for (const request of pending.values()) {
        clearTimeout(request.timer);
        request.reject(stdoutError);
      }
      pending.clear();
      return;
    }

    if (message.id === undefined || !pending.has(message.id)) {
      return;
    }

    const request = pending.get(message.id);
    clearTimeout(request.timer);
    pending.delete(message.id);

    if (message.error) {
      request.reject(new RpcError(JSON.stringify(message.error)));
    } else {
      request.resolve(message.result);
    }
  });

  child.on("error", (error) => {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    pending.clear();
  });

  child.on("exit", (code, signal) => {
    const error = new Error(
      `MCP server exited (code ${code}, signal ${signal}). ${stderr.join("")}`
    );
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    pending.clear();
  });

  function request(method, params) {
    if (stdoutError) {
      return Promise.reject(stdoutError);
    }

    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timed out waiting for MCP method "${method}".`));
      }, 15_000);
      pending.set(id, { resolve, reject, timer });
      child.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`
      );
    });
  }

  async function close() {
    child.stdin.end();
    await exitPromise;
    lines.close();
  }

  return {
    async initialize() {
      await request("initialize", {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "webhook-practice-tests", version: "1.0.0" }
      });
      child.stdin.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          method: "notifications/initialized"
        })}\n`
      );
    },
    callTool(name, args = {}) {
      return request("tools/call", { name, arguments: args });
    },
    listTools() {
      return request("tools/list", {});
    },
    close
  };
}

async function withServer(run) {
  const client = startServer();

  try {
    await client.initialize();
    await run(client);
  } finally {
    await client.close();
  }
}

function parseToolResult(result) {
  assert.notEqual(result.isError, true, JSON.stringify(result.content));
  const text = result.content?.find((item) => item.type === "text")?.text;
  assert.equal(typeof text, "string", "Tool response should contain text.");
  return JSON.parse(text);
}

async function assertToolError(client, name, args) {
  let result;
  try {
    result = await client.callTool(name, args);
  } catch (error) {
    assert.ok(error instanceof RpcError, `${name} request failed unexpectedly.`);
    return error;
  }

  assert.equal(result.isError, true, `${name} should report an error.`);
  return result;
}

function toolErrorText(result) {
  assert.notEqual(result instanceof RpcError, true);
  return result.content.map((item) => item.text ?? "").join(" ");
}

test("malformed server stdout rejects requests and permits cleanup", async () => {
  const client = startServer([
    "-e",
    'process.stdout.write("not-json\\n"); process.stdin.resume();'
  ]);

  try {
    await assert.rejects(
      client.initialize(),
      /Invalid JSON from MCP server stdout/
    );
  } finally {
    await client.close();
  }
});

test("lists the seeded webhook tools and redacts webhook secrets", async () => {
  await withServer(async (client) => {
    const toolList = await client.listTools();
    assert.deepEqual(
      toolList.tools.map((tool) => tool.name).sort(),
      [
        "create_webhook",
        "delete_webhook",
        "list_deliveries",
        "list_webhooks",
        "redeliver",
        "rotate_webhook_secret",
        "send_test_event",
        "update_webhook"
      ].sort()
    );

    const webhooks = parseToolResult(await client.callTool("list_webhooks"));
    assert.equal(webhooks.length, 2);
    assert.deepEqual(
      webhooks.map((webhook) => webhook.id),
      ["wh_mock_001", "wh_mock_002"]
    );
    assert.ok(webhooks.every((webhook) => !("secret" in webhook)));
    assert.equal(webhooks[0].status, "healthy");
    assert.equal(webhooks[1].status, "disabled");
  });
});

test("creates, validates, updates, and deletes webhooks without corrupting state", async () => {
  await withServer(async (client) => {
    const initialWebhooks = parseToolResult(
      await client.callTool("list_webhooks")
    );

    await assertToolError(client, "create_webhook", {
      url: "not-a-url",
      events: ["valid.event"]
    });
    await assertToolError(client, "create_webhook", {
      url: `https://example.com/${"x".repeat(2_050)}`,
      events: ["valid.event"]
    });
    await assertToolError(client, "create_webhook", {
      url: "https://example.com/blank-event",
      events: ["   "]
    });
    await assertToolError(client, "create_webhook", {
      url: "https://example.com/long-event",
      events: ["x".repeat(129)]
    });
    await assertToolError(client, "create_webhook", {
      url: "https://example.com/too-many-events",
      events: Array.from({ length: 51 }, (_, index) => `event.${index}`)
    });
    await assertToolError(client, "create_webhook", {
      url: "https://example.com/duplicate-events",
      events: ["run.completed", "run.completed"]
    });
    await assertToolError(client, "create_webhook", {
      url: "https://example.com/trimmed-duplicate-events",
      events: ["run.completed", " run.completed "]
    });
    await assertToolError(client, "update_webhook", {
      id: "wh_mock_001"
    });
    await assertToolError(client, "delete_webhook", { id: "   " });
    await assertToolError(client, "update_webhook", {
      id: "x".repeat(65),
      enabled: false
    });

    assert.deepEqual(
      parseToolResult(await client.callTool("list_webhooks")),
      initialWebhooks
    );

    const first = parseToolResult(
      await client.callTool("create_webhook", {
        url: "https://example.com/first",
        events: ["test.completed"]
      })
    );
    const second = parseToolResult(
      await client.callTool("create_webhook", {
        url: "https://example.com/second",
        events: ["test.completed"]
      })
    );
    assert.match(first.id, /^wh_mock_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
    assert.match(second.id, /^wh_mock_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
    assert.notEqual(first.id, second.id);
    assert.ok(!("secret" in first));
    assert.ok(!("secret" in second));

    const updated = parseToolResult(
      await client.callTool("update_webhook", {
        id: first.id,
        url: "https://example.com/updated",
        events: ["test.updated"],
        enabled: false
      })
    );
    assert.equal(updated.url, "https://example.com/updated");
    assert.deepEqual(updated.events, ["test.updated"]);
    assert.equal(updated.status, "disabled");
    assert.ok(!("secret" in updated));

    await assertToolError(client, "update_webhook", {
      id: first.id,
      events: ["test.updated", " test.updated "]
    });
    const unchanged = parseToolResult(
      await client.callTool("list_webhooks")
    ).find((webhook) => webhook.id === first.id);
    assert.equal(unchanged.url, "https://example.com/updated");
    assert.deepEqual(unchanged.events, ["test.updated"]);

    const deleted = parseToolResult(
      await client.callTool("delete_webhook", { id: second.id })
    );
    assert.equal(deleted.deletedWebhook.id, second.id);
    assert.ok(!("secret" in deleted.deletedWebhook));
    assert.ok(
      !parseToolResult(await client.callTool("list_webhooks")).some(
        (webhook) => webhook.id === second.id
      )
    );
  });
});

test("rotates unique mock secrets while keeping them out of public webhook data", async () => {
  await withServer(async (client) => {
    const firstRotation = parseToolResult(
      await client.callTool("rotate_webhook_secret", { id: "wh_mock_001" })
    );
    const secondRotation = parseToolResult(
      await client.callTool("rotate_webhook_secret", { id: "wh_mock_002" })
    );
    assert.match(
      firstRotation.secret,
      /^mock_secret_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
    );
    assert.match(
      secondRotation.secret,
      /^mock_secret_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
    );
    assert.notEqual(firstRotation.secret, secondRotation.secret);

    const nextRotation = parseToolResult(
      await client.callTool("rotate_webhook_secret", { id: "wh_mock_001" })
    );
    assert.notEqual(nextRotation.secret, firstRotation.secret);

    const webhooks = parseToolResult(await client.callTool("list_webhooks"));
    assert.ok(webhooks.every((webhook) => !("secret" in webhook)));
    await assertToolError(client, "rotate_webhook_secret", {
      id: "wh_mock_missing"
    });
  });
});

test("delivers subscribed events, records redeliveries, and rejects invalid retries", async () => {
  await withServer(async (client) => {
    const sent = parseToolResult(
      await client.callTool("send_test_event", {
        id: "wh_mock_001",
        event: "run.completed"
      })
    );
    assert.equal(sent.simulated, true);
    assert.equal(sent.status, "success");
    assert.match(sent.id, /^delivery_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);

    const redelivery = parseToolResult(
      await client.callTool("redeliver", { deliveryId: sent.id })
    );
    assert.equal(redelivery.originalDeliveryId, sent.id);
    assert.notEqual(redelivery.newDelivery.id, sent.id);
    assert.equal(redelivery.newDelivery.event, sent.event);

    const deliveries = parseToolResult(
      await client.callTool("list_deliveries", { webhookId: "wh_mock_001" })
    );
    assert.deepEqual(
      deliveries.map((delivery) => delivery.id).sort(),
      [sent.id, redelivery.newDelivery.id].sort()
    );

    await assertToolError(client, "send_test_event", {
      id: "wh_mock_002",
      event: "workspace.updated"
    });
    const unsubscribedSend = await assertToolError(client, "send_test_event", {
      id: "wh_mock_001",
      event: "not.subscribed"
    });
    assert.match(toolErrorText(unsubscribedSend), /not subscribed to event/);

    await client.callTool("update_webhook", {
      id: "wh_mock_001",
      events: ["run.failed"]
    });
    const beforeRejectedRedelivery = parseToolResult(
      await client.callTool("list_deliveries", { webhookId: "wh_mock_001" })
    );
    const rejectedRedelivery = await assertToolError(client, "redeliver", {
      deliveryId: sent.id
    });
    assert.match(toolErrorText(rejectedRedelivery), /not subscribed to event/);
    const afterRejectedRedelivery = parseToolResult(
      await client.callTool("list_deliveries", { webhookId: "wh_mock_001" })
    );
    assert.deepEqual(afterRejectedRedelivery, beforeRejectedRedelivery);
  });
});

test("enforces webhook and delivery-history limits", async () => {
  await withServer(async (client) => {
    const additionalWebhooks = await Promise.all(
      Array.from({ length: 98 }, (_, index) =>
        client.callTool("create_webhook", {
          url: `https://example.com/cap-${index}`,
          events: ["cap.test"]
        })
      )
    );
    const createdIds = additionalWebhooks.map(
      (result) => parseToolResult(result).id
    );
    assert.equal(new Set(createdIds).size, createdIds.length);
    assert.equal(
      parseToolResult(await client.callTool("list_webhooks")).length,
      100
    );

    const overCap = await assertToolError(client, "create_webhook", {
      url: "https://example.com/over-cap",
      events: ["cap.test"]
    });
    assert.match(toolErrorText(overCap), /Maximum of 100 mock webhooks/);

    const sentBatch = await Promise.all(
      Array.from({ length: 1_001 }, () =>
        client.callTool("send_test_event", {
          id: "wh_mock_001",
          event: "run.completed"
        })
      )
    );
    const sentIds = sentBatch.map((result) => parseToolResult(result).id);
    assert.equal(new Set(sentIds).size, sentIds.length);

    const newestRedelivery = parseToolResult(
      await client.callTool("redeliver", {
        deliveryId: sentIds[sentIds.length - 1]
      })
    );
    const deliveryHistory = parseToolResult(
      await client.callTool("list_deliveries")
    );
    const retainedDeliveryIds = new Set(
      deliveryHistory.map((delivery) => delivery.id)
    );
    assert.equal(deliveryHistory.length, 1_000);
    assert.ok(!retainedDeliveryIds.has(sentIds[0]));
    assert.ok(
      retainedDeliveryIds.has(newestRedelivery.newDelivery.id)
    );
    await assertToolError(client, "redeliver", {
      deliveryId: sentIds[0]
    });
  });
});
