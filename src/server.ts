/**
 * MCP server definition — registers all CCC tools.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { CCCDataset, CCCService } from "./types.js";

export function createServer(dataset: CCCDataset): McpServer {
  const server = new McpServer({
    name: "mcp-ccc",
    version: "0.1.0",
  });

  const provenance = {
    source: "finos/common-cloud-controls",
    ref: dataset.ref,
    commitSha: dataset.commitSha,
    fetchedAt: dataset.fetchedAt,
  };

  // ── Helpers ──────────────────────────────────────────────────────────

  function findService(serviceId: string): CCCService | undefined {
    return dataset.services.find(
      (s) => s.metadata.id.toLowerCase() === serviceId.toLowerCase()
    );
  }

  function allServiceIds(): string[] {
    return dataset.services.map((s) => s.metadata.id);
  }

  function formatJSON(obj: unknown): { type: "text"; text: string }[] {
    return [{ type: "text" as const, text: JSON.stringify(obj, null, 2) }];
  }

  // ── Tools ───────────────────────────────────────────────────────────

  server.tool(
    "list_categories",
    "List all FINOS CCC service categories (e.g. Storage, Compute, Networking)",
    {},
    async () => ({
      content: formatJSON({
        categories: dataset.categories,
        ...provenance,
      }),
    })
  );

  server.tool(
    "list_services",
    "List all CCC services, optionally filtered by category ID",
    { categoryId: z.string().optional().describe("Filter by category ID (e.g. 'CCC.Storage')") },
    async ({ categoryId }) => {
      let services = dataset.services.map((s) => ({
        id: s.metadata.id,
        title: s.metadata.title,
        version: s.metadata.version,
        path: s.path,
        controlCount: s.controls.length + s.importedControls.reduce((n, g) => n + g.entries.length, 0),
        threatCount: s.threats.length + s.importedThreats.reduce((n, g) => n + g.entries.length, 0),
        capabilityCount: s.capabilities.length + s.importedCapabilities.reduce((n, g) => n + g.entries.length, 0),
      }));

      if (categoryId) {
        const catPrefix = categoryId.toLowerCase();
        services = services.filter((s) =>
          s.path.toLowerCase().includes(catPrefix.replace("ccc.", "").toLowerCase())
        );
      }

      return {
        content: formatJSON({ services, ...provenance }),
      };
    }
  );

  server.tool(
    "list_controls",
    "List controls for a CCC service. Returns both service-specific and inherited (core) controls.",
    { serviceId: z.string().describe("Service ID (e.g. 'CCC.ObjStor'). Use list_services to discover IDs.") },
    async ({ serviceId }) => {
      const svc = findService(serviceId);
      if (!svc) {
        return {
          content: formatJSON({
            error: `Service '${serviceId}' not found. Available: ${allServiceIds().join(", ")}`,
          }),
          isError: true,
        };
      }

      return {
        content: formatJSON({
          serviceId: svc.metadata.id,
          serviceTitle: svc.metadata.title,
          controls: svc.controls,
          importedControls: svc.importedControls,
          ...provenance,
        }),
      };
    }
  );

  server.tool(
    "get_control",
    "Get detailed information about a specific control by its ID (e.g. 'CCC.ObjStor.CN01' or 'CCC.Core.CN01')",
    { controlId: z.string().describe("Control ID (e.g. 'CCC.ObjStor.CN01')") },
    async ({ controlId }) => {
      const id = controlId.toUpperCase();

      for (const svc of dataset.services) {
        // Check service-specific controls
        const control = svc.controls.find((c) => c.id.toUpperCase() === id);
        if (control) {
          return {
            content: formatJSON({
              control,
              service: { id: svc.metadata.id, title: svc.metadata.title },
              ...provenance,
            }),
          };
        }

        // Check imported controls
        for (const group of svc.importedControls) {
          const entry = group.entries.find(
            (e) => e["reference-id"].toUpperCase() === id
          );
          if (entry) {
            return {
              content: formatJSON({
                importedControl: entry,
                importedFrom: group["reference-id"],
                service: { id: svc.metadata.id, title: svc.metadata.title },
                ...provenance,
              }),
            };
          }
        }
      }

      return {
        content: formatJSON({ error: `Control '${controlId}' not found.` }),
        isError: true,
      };
    }
  );

  server.tool(
    "list_threats",
    "List threats for a CCC service. Returns both service-specific and inherited (core) threats.",
    { serviceId: z.string().describe("Service ID (e.g. 'CCC.ObjStor')") },
    async ({ serviceId }) => {
      const svc = findService(serviceId);
      if (!svc) {
        return {
          content: formatJSON({
            error: `Service '${serviceId}' not found. Available: ${allServiceIds().join(", ")}`,
          }),
          isError: true,
        };
      }

      return {
        content: formatJSON({
          serviceId: svc.metadata.id,
          serviceTitle: svc.metadata.title,
          threats: svc.threats,
          importedThreats: svc.importedThreats,
          ...provenance,
        }),
      };
    }
  );

  server.tool(
    "get_threat",
    "Get detailed information about a specific threat by its ID (e.g. 'CCC.ObjStor.TH01')",
    { threatId: z.string().describe("Threat ID (e.g. 'CCC.ObjStor.TH01')") },
    async ({ threatId }) => {
      const id = threatId.toUpperCase();

      for (const svc of dataset.services) {
        const threat = svc.threats.find((t) => t.id.toUpperCase() === id);
        if (threat) {
          return {
            content: formatJSON({
              threat,
              service: { id: svc.metadata.id, title: svc.metadata.title },
              ...provenance,
            }),
          };
        }

        for (const group of svc.importedThreats) {
          const entry = group.entries.find(
            (e) => e["reference-id"].toUpperCase() === id
          );
          if (entry) {
            return {
              content: formatJSON({
                importedThreat: entry,
                importedFrom: group["reference-id"],
                service: { id: svc.metadata.id, title: svc.metadata.title },
                ...provenance,
              }),
            };
          }
        }
      }

      return {
        content: formatJSON({ error: `Threat '${threatId}' not found.` }),
        isError: true,
      };
    }
  );

  server.tool(
    "list_capabilities",
    "List capabilities for a CCC service. Returns both service-specific and inherited (core) capabilities.",
    { serviceId: z.string().describe("Service ID (e.g. 'CCC.ObjStor')") },
    async ({ serviceId }) => {
      const svc = findService(serviceId);
      if (!svc) {
        return {
          content: formatJSON({
            error: `Service '${serviceId}' not found. Available: ${allServiceIds().join(", ")}`,
          }),
          isError: true,
        };
      }

      return {
        content: formatJSON({
          serviceId: svc.metadata.id,
          serviceTitle: svc.metadata.title,
          capabilities: svc.capabilities,
          importedCapabilities: svc.importedCapabilities,
          ...provenance,
        }),
      };
    }
  );

  server.tool(
    "search",
    "Full-text search across all CCC controls, threats, and capabilities",
    {
      query: z.string().describe("Search text (case-insensitive)"),
      type: z
        .enum(["all", "control", "threat", "capability"])
        .optional()
        .describe("Filter by entity type"),
      serviceId: z.string().optional().describe("Filter by service ID"),
    },
    async ({ query, type, serviceId }) => {
      const q = query.toLowerCase();
      const results: Array<{
        type: string;
        id: string;
        title: string;
        serviceId: string;
        serviceTitle: string;
        description?: string;
      }> = [];

      const searchServices = serviceId
        ? dataset.services.filter(
            (s) => s.metadata.id.toLowerCase() === serviceId.toLowerCase()
          )
        : dataset.services;

      for (const svc of searchServices) {
        if (!type || type === "all" || type === "control") {
          for (const c of svc.controls) {
            if (matches(c, q)) {
              results.push({
                type: "control",
                id: c.id,
                title: c.title,
                serviceId: svc.metadata.id,
                serviceTitle: svc.metadata.title,
                description: c.description,
              });
            }
          }
        }

        if (!type || type === "all" || type === "threat") {
          for (const t of svc.threats) {
            if (matches(t, q)) {
              results.push({
                type: "threat",
                id: t.id,
                title: t.title,
                serviceId: svc.metadata.id,
                serviceTitle: svc.metadata.title,
                description: t.description,
              });
            }
          }
        }

        if (!type || type === "all" || type === "capability") {
          for (const cap of svc.capabilities) {
            if (matches(cap, q)) {
              results.push({
                type: "capability",
                id: cap.id,
                title: cap.title,
                serviceId: svc.metadata.id,
                serviceTitle: svc.metadata.title,
                description: cap.description,
              });
            }
          }
        }
      }

      return {
        content: formatJSON({
          query,
          resultCount: results.length,
          results,
          ...provenance,
        }),
      };
    }
  );

  return server;
}

function matches(
  item: { id: string; title: string; description?: string },
  query: string
): boolean {
  return (
    item.id.toLowerCase().includes(query) ||
    item.title.toLowerCase().includes(query) ||
    (item.description?.toLowerCase().includes(query) ?? false)
  );
}
