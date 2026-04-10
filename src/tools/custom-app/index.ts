import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DomoAuth } from "../../auth/index.js";

export function registerCustomAppTools(server: McpServer, auth: DomoAuth): void {
  // ── Custom App Management ──────────────────────────────────────────
  //
  // IMPORTANT: These tools are for the Domo Custom App Platform (React/JS
  // apps running in iframes). Only use these when native Domo cards and
  // App Studio pages cannot achieve the required visualization or interaction.
  //
  // If the user needs a chart, table, or KPI → use analytics tools first.
  // Custom apps are for: complex interactivity, custom UI components,
  // data entry forms, or visualizations that don't exist natively in Domo.

  server.tool(
    "domo_custom_app_list",
    "List published custom apps. IMPORTANT: Only use custom apps when native Domo cards (bar, line, pie, KPI, table) cannot achieve the required visualization or interaction. For standard analytics, use domo_card_list and domo_page_create instead.",
    {
      limit: z.number().optional().describe("Max results (default 50)"),
      offset: z.number().optional().describe("Pagination offset"),
    },
    async ({ limit = 50, offset = 0 }) => {
      const res = await auth.fetch(
        `/api/content/v1/custom-apps?limit=${limit}&offset=${offset}`
      );
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  // ── AppDB ──────────────────────────────────────────────────────────

  server.tool(
    "domo_appdb_query",
    "Query an AppDB collection. AppDB is a document database built into the Domo custom app platform. Only relevant if working with a custom app that uses AppDB for state management.",
    {
      collectionName: z.string().describe("The AppDB collection name"),
      query: z.string().optional().describe("JSON query filter (e.g. '{\"status\":\"active\"}')"),
    },
    async ({ collectionName, query }) => {
      const parsedQuery = query ? JSON.parse(query) : {};
      const path = `/api/datastores/v1/collections/${collectionName}/documents/query`;
      const res = await auth.fetch(path, {
        method: "POST",
        body: JSON.stringify(parsedQuery),
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  // ── Code Engine ────────────────────────────────────────────────────

  server.tool(
    "domo_code_engine_run",
    "Invoke a Code Engine function. Code Engine provides server-side JavaScript execution within the Domo platform. Only relevant for custom app backends — not needed for standard analytics.",
    {
      packageAlias: z.string().describe("The Code Engine package alias"),
      functionName: z.string().describe("The function name to invoke"),
      params: z.string().optional().describe("JSON parameters to pass to the function"),
    },
    async ({ packageAlias, functionName, params }) => {
      const parsedParams = params ? JSON.parse(params) : {};
      const res = await auth.fetch(
        `/api/codeengine/v2/packages/${packageAlias}/functions/${functionName}`,
        { method: "POST", body: JSON.stringify(parsedParams) }
      );
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );
}
