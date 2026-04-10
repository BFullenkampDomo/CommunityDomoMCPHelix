import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DomoAuth } from "../../auth/index.js";

export function registerAdminTools(server: McpServer, auth: DomoAuth): void {
  // ── Users ──────────────────────────────────────────────────────────

  server.tool(
    "domo_user_list",
    "List users in the Domo instance. Returns user IDs, names, emails, and roles.",
    {
      limit: z.number().optional().describe("Max results (default 50)"),
      offset: z.number().optional().describe("Pagination offset"),
    },
    async ({ limit = 50, offset = 0 }) => {
      const res = await auth.fetch(`/api/content/v2/users?limit=${limit}&offset=${offset}`);
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_user_get",
    "Get details for a specific user including role, groups, and permissions.",
    {
      userId: z.string().describe("The user ID"),
    },
    async ({ userId }) => {
      const res = await auth.fetch(`/api/content/v2/users/${userId}`);
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  // ── Groups ─────────────────────────────────────────────────────────

  server.tool(
    "domo_group_list",
    "List groups in the Domo instance.",
    {
      limit: z.number().optional().describe("Max results (default 50)"),
      offset: z.number().optional().describe("Pagination offset"),
    },
    async ({ limit = 50, offset = 0 }) => {
      const res = await auth.fetch(`/api/content/v2/groups?limit=${limit}&offset=${offset}&includeDeleted=false`);
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  // ── PDP (Personalized Data Permissions) ────────────────────────────

  server.tool(
    "domo_pdp_list",
    "List PDP (Personalized Data Permissions) policies for a dataset. PDP controls row-level access based on user/group membership.",
    {
      datasetId: z.string().describe("The dataset ID"),
    },
    async ({ datasetId }) => {
      const res = await auth.fetch(
        `/api/data/v1/datasources/${datasetId}/pdp/policies`
      );
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  // ── Instance Info ──────────────────────────────────────────────────

  server.tool(
    "domo_whoami",
    "Get the currently authenticated user's information. Useful for verifying auth is working and checking your own permissions.",
    {},
    async () => {
      const res = await auth.fetch("/api/content/v2/users/me");
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );
}
