#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { callApi, type ApiConfig } from "./http.js";
import type { ToolDef } from "./types.js";

// stdout carries the MCP protocol, so anything human-readable goes to stderr.
const log = (msg: string) => process.stderr.write(`[socialdesk-mcp] ${msg}\n`);

const readJson = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));

async function main() {
  const apiKey = process.env.SOCIALDESK_API_KEY;
  if (!apiKey) {
    log("SOCIALDESK_API_KEY is not set. Create a key in SocialDesk (Settings, API keys) and pass it in the env.");
    process.exit(1);
  }
  const config: ApiConfig = {
    baseUrl: (process.env.SOCIALDESK_API_URL ?? "https://app.socialdesk.ai/api").replace(/\/$/, ""),
    token: apiKey,
  };

  const tools: ToolDef[] = readJson("../tools.json");
  const byName = new Map(tools.map((t) => [t.name, t]));
  const { version } = readJson("../package.json") as { version: string };

  const server = new Server({ name: "socialdesk", version }, { capabilities: { tools: {} } });

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema: t.inputSchema,
      annotations: t.annotations,
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = byName.get(request.params.name);
    if (!tool) {
      return { content: [{ type: "text", text: `Unknown tool: ${request.params.name}` }], isError: true };
    }
    try {
      const { text, isError } = await callApi(config, tool, (request.params.arguments ?? {}) as Record<string, unknown>);
      return { content: [{ type: "text", text }], isError };
    } catch (error) {
      return {
        content: [{ type: "text", text: `Request failed: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });

  await server.connect(new StdioServerTransport());
  log(`ready: ${tools.length} tools, ${config.baseUrl}`);
}

main().catch((error) => {
  log(`fatal: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
  process.exit(1);
});
