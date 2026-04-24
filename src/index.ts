#!/usr/bin/env node

/**
 * MCP server for FINOS Common Cloud Controls (CCC).
 *
 * Exposes CCC controls, threats, and capabilities as MCP tools
 * so AI assistants can query cloud security standards.
 *
 * Environment variables:
 *   GITHUB_TOKEN  — optional, raises GitHub API rate limit from 60 to 5000 req/hr
 *   CCC_REF       — git ref to fetch (default: "main")
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadDataset } from "./ccc-data.js";
import { createServer } from "./server.js";

async function main() {
  const ref = process.env.CCC_REF ?? "main";

  const dataset = await loadDataset(ref);
  console.error(
    `Loaded ${dataset.services.length} services, ${dataset.categories.length} categories`
  );

  const server = createServer(dataset);
  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error("MCP CCC server running on stdio");
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
