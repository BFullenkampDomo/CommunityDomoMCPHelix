import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DomoAuth } from "../../auth/index.js";

export function registerDataTools(server: McpServer, auth: DomoAuth): void {
  // ── Datasets ────────────────────────────────────────────────────────

  server.tool(
    "domo_dataset_list",
    "List datasets in the Domo instance. Returns dataset IDs, names, row counts, and last updated timestamps. Use this to discover available data before building cards or ETLs.",
    {
      limit: z.number().optional().describe("Max datasets to return (default 50, max 50)"),
      offset: z.number().optional().describe("Pagination offset"),
      nameContains: z.string().optional().describe("Filter by name substring"),
    },
    async ({ limit = 50, offset = 0, nameContains }) => {
      const params = new URLSearchParams({
        limit: String(Math.min(limit, 50)),
        offset: String(offset),
      });
      if (nameContains) params.set("nameLike", nameContains);

      const res = await auth.fetch(`/api/data/v3/datasources?${params}`);
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }

      const data = await res.json() as { dataSources: unknown[]; _metaData: unknown };
      return { content: [{ type: "text", text: JSON.stringify(data.dataSources, null, 2) }] };
    }
  );

  server.tool(
    "domo_dataset_get",
    "Get metadata for a specific dataset: schema, row count, owner, last updated. Use this to understand a dataset's structure before querying or building cards.",
    {
      datasetId: z.string().describe("The dataset ID"),
    },
    async ({ datasetId }) => {
      const res = await auth.fetch(`/api/data/v3/datasources/${datasetId}`);
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      const dataset = await res.json();
      return { content: [{ type: "text", text: JSON.stringify(dataset, null, 2) }] };
    }
  );

  server.tool(
    "domo_dataset_schema",
    "Get the full column schema for a dataset including column names, types, and AI metadata.",
    {
      datasetId: z.string().describe("The dataset ID"),
    },
    async ({ datasetId }) => {
      const res = await auth.fetch(`/api/data/v3/datasources/${datasetId}/schema`);
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      const data = await res.json() as any;
      const columns = data.schemaContract?.schema?.columns ?? [];
      return { content: [{ type: "text", text: JSON.stringify(columns, null, 2) }] };
    }
  );

  server.tool(
    "domo_dataset_query",
    "Run a SQL query against a Domo dataset. Returns columns and rows as JSON. Use 'table' as the table name.",
    {
      datasetId: z.string().describe("The dataset ID to query"),
      sql: z.string().describe("SQL query (use 'table' as the table name, e.g. 'SELECT * FROM table LIMIT 100')"),
    },
    async ({ datasetId, sql }) => {
      const res = await auth.fetch(`/api/query/v1/execute/${datasetId}`, {
        method: "POST",
        body: JSON.stringify({ sql }),
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      const result = await res.json();
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    "domo_dataset_create",
    "Create a new empty dataset in Domo with a specified schema. After creation, populate via ETL, connector, or upload.",
    {
      name: z.string().describe("Dataset name"),
      description: z.string().optional().describe("Dataset description"),
      columns: z.string().describe("JSON array of column defs: [{\"name\":\"Col1\",\"type\":\"STRING\"}]. Types: STRING, DECIMAL, LONG, DOUBLE, DATE, DATETIME"),
    },
    async ({ name, description, columns }) => {
      const schema = { columns: JSON.parse(columns) };
      const res = await auth.fetch("/api/data/v3/datasources", {
        method: "POST",
        body: JSON.stringify({ name, description, schema }),
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_search",
    "Search across Domo for datasets, cards, pages, and other entities by keyword.",
    {
      query: z.string().describe("Search query"),
      entities: z.string().optional().describe("Comma-separated entity types to search: CARD, PAGE, DATASET (default: all three)"),
      limit: z.number().optional().describe("Max results (default 20)"),
    },
    async ({ query, entities, limit = 20 }) => {
      const entityTypes = (entities ?? "CARD,PAGE,DATASET").split(",").map(e => e.trim());
      const params = new URLSearchParams({ q: query, limit: String(limit) });
      for (const e of entityTypes) params.append("entity", e);

      const res = await auth.fetch(`/api/search/v1/query?${params}`);
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  // ── Magic ETL ───────────────────────────────────────────────────────

  server.tool(
    "domo_etl_list",
    "List Magic ETL dataflows. Magic ETL is the preferred way to build data pipelines in Domo — always suggest this before custom code or external orchestration.",
    {
      limit: z.number().optional().describe("Max results (default 50)"),
      offset: z.number().optional().describe("Pagination offset"),
    },
    async ({ limit = 50, offset = 0 }) => {
      const res = await auth.fetch(
        `/api/dataprocessing/v1/dataflows?limit=${limit}&offset=${offset}`
      );
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_etl_get",
    "Get the full definition of a Magic ETL dataflow including all actions, inputs, outputs, and DAG structure.",
    {
      dataflowId: z.string().describe("The dataflow ID"),
    },
    async ({ dataflowId }) => {
      const res = await auth.fetch(`/api/dataprocessing/v1/dataflows/${dataflowId}`);
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_etl_create",
    "Create a Magic ETL dataflow. Provide the full dataflow definition as JSON including inputs, outputs, and actions (LoadFromVault, MergeJoin, GroupBy, PublishToVault, etc.). The dataflow can be executed immediately after creation. databaseType MUST be 'MAGIC'. Use relationshipType 'MTM' for joins (not MANY_TO_MANY). Set dataSourceId to null in outputs to auto-create the output dataset.",
    {
      definition: z.string().describe("Full dataflow JSON definition. Must include: name, databaseType ('MAGIC'), inputs[], outputs[], actions[]. See Magic ETL reference for action type schemas."),
    },
    async ({ definition }) => {
      const body = JSON.parse(definition);
      if (!body.databaseType) body.databaseType = "MAGIC";

      const res = await auth.fetch("/api/dataprocessing/v1/dataflows", {
        method: "POST",
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_etl_update",
    "Update an existing Magic ETL dataflow definition. PUT replaces the entire definition — always GET first, modify, then PUT back. Does NOT execute the dataflow.",
    {
      dataflowId: z.string().describe("The dataflow ID to update"),
      definition: z.string().describe("Full updated dataflow JSON definition"),
    },
    async ({ dataflowId, definition }) => {
      const res = await auth.fetch(`/api/dataprocessing/v1/dataflows/${dataflowId}`, {
        method: "PUT",
        body: definition,
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_etl_run",
    "Trigger a Magic ETL dataflow execution. Use this to refresh transformed data. Poll the execution status with domo_etl_execution_status.",
    {
      dataflowId: z.string().describe("The dataflow ID to execute"),
    },
    async ({ dataflowId }) => {
      const res = await auth.fetch(
        `/api/dataprocessing/v1/dataflows/${dataflowId}/executions`,
        { method: "POST" }
      );
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_etl_execution_status",
    "Check the status of a Magic ETL execution. Poll until state is SUCCESS or FAILED_DATA_FLOW.",
    {
      dataflowId: z.string().describe("The dataflow ID"),
      executionId: z.string().describe("The execution ID returned from domo_etl_run"),
    },
    async ({ dataflowId, executionId }) => {
      const res = await auth.fetch(
        `/api/dataprocessing/v1/dataflows/${dataflowId}/executions/${executionId}`
      );
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );
}
