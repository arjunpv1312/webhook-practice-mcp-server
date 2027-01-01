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

test("malformed server stdout rejects requests and permits cleanup", async () => {
  const client = startServer([
    "-e",
    'process.stdout.write("not-json\\n"); process.stdin.resume();'
  ]);

  try {
    await assert.rejects(client.initialize(), /Invalid JSON from MCP server stdout/);
  } finally {
    await client.close();
  }
});

function parseToolResult(result) {
  assert.notEqual(result.isError, true, JSON.stringify(result.content));
  const text = result.content?.find((item) => item.type === "text")?.text;
  assert.equal(typeof text, "string", "Tool response should contain text.");
  return JSON.parse(text);
}

async function assertToolError(client, name, args) {
  try {
    const result = await client.callTool(name, args);
    assert.equal(result.isError, true, `${name} should report an error.`);
  } catch (error) {
    assert.ok(error instanceof RpcError, `${name} request failed unexpectedly.`);
  }
}

test("webhook tools validate inputs and keep bounded, secret-safe state", async () => {
  const client = startServer();

  try {
    await client.initialize();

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

    const initialWebhooks = parseToolResult(
      await client.callTool("list_webhooks")
    );
    assert.equal(initialWebhooks.length, 2);
    assert.ok(initialWebhooks.every((webhook) => !("secret" in webhook)));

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
    await assertToolError(client, "delete_webhook", { id: "   " });
    await assertToolError(client, "update_webhook", {
      id: "x".repeat(65),
      enabled: false
    });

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
    assert.match(first.id, /^wh_mock_/);
    assert.match(second.id, /^wh_mock_/);
    assert.notEqual(first.id, second.id);
    assert.ok(!("secret" in first));
    assert.ok(!("secret" in second));
    await assertToolError(client, "update_webhook", {
      id: first.id,
      events: ["test.completed", "test.completed"]
    });
    await assertToolError(client, "update_webhook", {
      id: first.id,
      events: ["test.completed", " test.completed "]
    });
    const unchangedFirst = parseToolResult(
      await client.callTool("list_webhooks")
    ).find((webhook) => webhook.id === first.id);
    assert.deepEqual(unchangedFirst.events, ["test.completed"]);

    const firstInitialRotation = parseToolResult(
      await client.callTool("rotate_webhook_secret", { id: first.id })
    );
    const secondInitialRotation = parseToolResult(
      await client.callTool("rotate_webhook_secret", { id: second.id })
    );
    assert.equal(typeof firstInitialRotation.secret, "string");
    assert.equal(typeof secondInitialRotation.secret, "string");
    assert.notEqual(
      firstInitialRotation.secret,
      secondInitialRotation.secret
    );

    const disabled = parseToolResult(
      await client.callTool("update_webhook", {
        id: first.id,
        events: ["test.completed"],
        enabled: false
      })
    );
    assert.equal(disabled.status, "disabled");
    assert.ok(!("secret" in disabled));
    await assertToolError(client, "send_test_event", {
      id: first.id,
      event: "test.completed"
    });

    const enabled = parseToolResult(
      await client.callTool("update_webhook", {
        id: first.id,
        enabled: true
      })
    );
    assert.equal(enabled.status, "healthy");
    const rotated = parseToolResult(
      await client.callTool("rotate_webhook_secret", { id: first.id })
    );
    assert.equal(typeof rotated.secret, "string");
    assert.notEqual(rotated.secret, firstInitialRotation.secret);

    await assertToolError(client, "send_test_event", {
      id: first.id,
      event: "   "
    });
    const sent = parseToolResult(
      await client.callTool("send_test_event", {
        id: first.id,
        event: "test.completed"
      })
    );
    assert.equal(sent.simulated, true);
    assert.equal(sent.status, "success");

    const redelivery = parseToolResult(
      await client.callTool("redeliver", { deliveryId: sent.id })
    );
    assert.equal(redelivery.originalDeliveryId, sent.id);
    assert.notEqual(redelivery.newDelivery.id, sent.id);

    const firstWebhookDeliveries = parseToolResult(
      await client.callTool("list_deliveries", { webhookId: first.id })
    );
    assert.deepEqual(
      firstWebhookDeliveries.map((delivery) => delivery.id).sort(),
      [sent.id, redelivery.newDelivery.id].sort()
    );

    const retryWebhook = parseToolResult(
      await client.callTool("create_webhook", {
        url: "https://example.com/retry-after-unsubscribe",
        events: ["retry.original"]
      })
    );
    const retryDelivery = parseToolResult(
      await client.callTool("send_test_event", {
        id: retryWebhook.id,
        event: "retry.original"
      })
    );
    parseToolResult(
      await client.callTool("update_webhook", {
        id: retryWebhook.id,
        events: ["retry.current"]
      })
    );

    const deliveriesBeforeRejectedRedelivery = parseToolResult(
      await client.callTool("list_deliveries", {
        webhookId: retryWebhook.id
      })
    );
    const rejectedRedelivery = await client.callTool("redeliver", {
      deliveryId: retryDelivery.id
    });
    assert.equal(rejectedRedelivery.isError, true);
    assert.match(
      rejectedRedelivery.content
        .map((item) => item.text ?? "")
        .join(" "),
      /Webhook is not subscribed to event: retry\.original/
    );
    const deliveriesAfterRejectedRedelivery = parseToolResult(
      await client.callTool("list_deliveries", {
        webhookId: retryWebhook.id
      })
    );
    assert.deepEqual(
      deliveriesAfterRejectedRedelivery.map((delivery) => delivery.id),
      deliveriesBeforeRejectedRedelivery.map((delivery) => delivery.id)
    );

    const deleted = parseToolResult(
      await client.callTool("delete_webhook", { id: second.id })
    );
    assert.ok(!("secret" in deleted.deletedWebhook));

    const currentWebhooks = parseToolResult(
      await client.callTool("list_webhooks")
    );
    assert.ok(!currentWebhooks.some((webhook) => webhook.id === second.id));
    const additionalWebhookCount = 100 - currentWebhooks.length;
    const additionalWebhooks = await Promise.all(
      Array.from({ length: additionalWebhookCount }, (_, index) =>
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
    await assertToolError(client, "create_webhook", {
      url: "https://example.com/over-cap",
      events: ["cap.test"]
    });
    assert.equal(
      parseToolResult(await client.callTool("list_webhooks")).length,
      100
    );

    const sentBatch = await Promise.all(
      Array.from({ length: 1_001 }, () =>
        client.callTool("send_test_event", {
          id: "wh_mock_001",
          event: "run.completed"
        })
      )
    );
    const sentDeliveries = sentBatch.map(parseToolResult);
    const sentIds = sentDeliveries.map((delivery) => delivery.id);
    assert.equal(new Set(sentIds).size, sentIds.length);

    const newestRedelivery = parseToolResult(
      await client.callTool("redeliver", {
        deliveryId: sentIds[sentIds.length - 1]
      })
    );
    assert.ok(!new Set(sentIds).has(newestRedelivery.newDelivery.id));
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
  } finally {
    await client.close();
  }
});
