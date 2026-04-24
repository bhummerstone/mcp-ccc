# mcp-ccc

An [MCP](https://modelcontextprotocol.io/) server that exposes [FINOS Common Cloud Controls (CCC)](https://github.com/finos/common-cloud-controls) data as tools for AI assistants.

Query cloud security controls, threats, and capabilities across 24 cloud services — directly from Claude Desktop, GitHub Copilot, or any MCP client.

## Quick Start

```bash
npm install
npm run build
node dist/index.js          # runs on stdio
```

## Tools

| Tool | Description |
|------|-------------|
| `list_categories` | List all CCC service categories (Storage, Compute, Networking, etc.) |
| `list_services` | List all services, optionally filtered by category |
| `list_controls` | List controls for a service (service-specific + inherited core controls) |
| `get_control` | Get detail for a specific control by ID (e.g. `CCC.ObjStor.CN01`) |
| `list_threats` | List threats for a service |
| `get_threat` | Get detail for a specific threat by ID |
| `list_capabilities` | List capabilities for a service |
| `search` | Full-text search across all controls, threats, and capabilities |

## Configuration

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `GITHUB_TOKEN` | _(none)_ | Optional GitHub token for higher API rate limits (60 → 5000 req/hr) |
| `CCC_REF` | `main` | Git ref to fetch (branch, tag, or commit SHA) |

### Claude Desktop

Add to your `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "ccc": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-ccc/dist/index.js"]
    }
  }
}
```

### GitHub Copilot CLI

Add to your MCP server config:

```json
{
  "mcp-ccc": {
    "command": "node",
    "args": ["/absolute/path/to/mcp-ccc/dist/index.js"]
  }
}
```

## How It Works

1. On first run, fetches the CCC catalog data from GitHub (2 API calls + raw file downloads)
2. Parses all YAML catalogs and builds an in-memory index
3. Caches the dataset to `~/.cache/mcp-ccc/dataset.json` (1-hour TTL)
4. Subsequent starts load from cache instantly

## Example Queries

Once connected, you can ask your AI assistant things like:

- *"What security controls apply to object storage?"*
- *"Show me threats related to encryption"*
- *"What capabilities does CCC define for container orchestration?"*
- *"Search for controls about access control across all services"*

## License

Apache-2.0
