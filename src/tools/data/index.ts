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
      const res = await auth.fetch("/api/data/v2/datasources", {
        method: "POST",
        body: JSON.stringify({ dataSourceName: name, description, schema }),
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_dataset_upload",
    "Upload CSV data into an existing Domo dataset. Handles the full flow: init upload → upload parts → commit via Stream API → trigger indexing. Supports multi-part uploads for large CSV (splits at ~10MB boundaries). Use updateMethod REPLACE to overwrite all data or APPEND to add rows.",
    {
      datasetId: z.string().describe("The dataset UUID to upload data into"),
      csvData: z.string().describe("CSV string with header row and data rows"),
      updateMethod: z.string().optional().describe("REPLACE (default) to overwrite all data, or APPEND to add rows"),
    },
    async ({ datasetId, csvData, updateMethod = "REPLACE" }) => {
      // Step 1: Get streamId (may need an init upload to assign one first)
      let dsRes = await auth.fetch(`/api/data/v3/datasources/${datasetId}`);
      let ds = await dsRes.json() as any;
      let streamId = ds.streamId;

      if (!streamId) {
        // First upload — init assigns the streamId
        await auth.fetch(`/api/data/v3/datasources/${datasetId}/uploads/`, { method: "POST" });
        dsRes = await auth.fetch(`/api/data/v3/datasources/${datasetId}`);
        ds = await dsRes.json() as any;
        streamId = ds.streamId;
      }
      if (!streamId) {
        return { content: [{ type: "text", text: `No streamId found for dataset ${datasetId}.` }] };
      }

      // Step 2: Create execution (REPLACE or APPEND)
      const execRes = await auth.fetch(`/api/data/v1/streams/${streamId}/executions`, {
        method: "POST",
        body: JSON.stringify({ updateMethod }),
      });
      if (!execRes.ok) {
        return { content: [{ type: "text", text: `Execution create failed (${execRes.status}): ${await execRes.text()}` }] };
      }
      const exec = await execRes.json() as any;
      const execId = exec.executionId;

      // Step 3: Upload parts via Stream API (split at ~10MB boundaries)
      const PART_SIZE = 10 * 1024 * 1024;
      const csvBytes = new TextEncoder().encode(csvData);
      const totalParts = Math.max(1, Math.ceil(csvBytes.length / PART_SIZE));

      for (let partNum = 1; partNum <= totalParts; partNum++) {
        const start = (partNum - 1) * PART_SIZE;
        const end = Math.min(partNum * PART_SIZE, csvBytes.length);
        const partData = new TextDecoder().decode(csvBytes.slice(start, end));

        const partRes = await auth.fetch(
          `/api/data/v1/streams/${streamId}/executions/${execId}/part/${partNum}`,
          { method: "PUT", headers: { "Content-Type": "text/csv" }, body: partData }
        );
        if (!partRes.ok) {
          return { content: [{ type: "text", text: `Part ${partNum}/${totalParts} failed (${partRes.status}): ${await partRes.text()}` }] };
        }
      }

      // Step 4: Commit
      const commitRes = await auth.fetch(
        `/api/data/v1/streams/${streamId}/executions/${execId}/commit`,
        { method: "PUT" }
      );
      if (!commitRes.ok) {
        return { content: [{ type: "text", text: `Commit failed (${commitRes.status}): ${await commitRes.text()}` }] };
      }

      // Step 5: Trigger indexing
      await auth.fetch(`/api/data/v3/datasources/${datasetId}/indexes`, {
        method: "POST",
        body: "{}",
      });

      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            success: true,
            datasetId,
            executionId: execId,
            streamId,
            parts: totalParts,
            bytes: csvBytes.length,
            method: updateMethod,
            indexed: true,
          }, null, 2),
        }],
      };
    }
  );

  server.tool(
    "domo_dataset_create_with_data",
    "Create a new dataset AND populate it with CSV data in one operation. The agent generates CSV data natively — no separate data generation tool needed. Handles create → upload → commit → index automatically. Data is queryable within ~10-15 seconds.",
    {
      name: z.string().describe("Dataset name"),
      description: z.string().optional().describe("Dataset description"),
      columns: z.string().describe("JSON array of column defs: [{\"name\":\"Col1\",\"type\":\"STRING\"}]. Types: STRING, DECIMAL, LONG, DOUBLE, DATE, DATETIME"),
      csvData: z.string().describe("CSV string with header row and data rows matching the column schema"),
    },
    async ({ name, description, columns, csvData }) => {
      // Step 1: Create the dataset (v2 API, field is dataSourceName)
      const schema = { columns: JSON.parse(columns) };
      const createRes = await auth.fetch("/api/data/v2/datasources", {
        method: "POST",
        body: JSON.stringify({ dataSourceName: name, description, schema }),
      });
      if (!createRes.ok) {
        return { content: [{ type: "text", text: `Dataset creation failed (${createRes.status}): ${await createRes.text()}` }] };
      }
      const created = await createRes.json() as any;
      const datasetId = created.dataSource?.dataSourceId;

      // Step 2: Init upload (assigns streamId)
      const initRes = await auth.fetch(`/api/data/v3/datasources/${datasetId}/uploads/`, {
        method: "POST",
      });
      if (!initRes.ok) {
        return { content: [{ type: "text", text: `Created ${datasetId} but upload init failed: ${await initRes.text()}` }] };
      }
      const upload = await initRes.json() as any;

      // Step 3: Get streamId
      const dsRes = await auth.fetch(`/api/data/v3/datasources/${datasetId}`);
      const ds = await dsRes.json() as any;

      // Step 4: Upload CSV
      const partRes = await auth.fetch(
        `/api/data/v3/datasources/${datasetId}/uploads/${upload.uploadId}/parts/1`,
        { method: "PUT", headers: { "Content-Type": "text/csv" }, body: csvData }
      );
      if (!partRes.ok) {
        return { content: [{ type: "text", text: `Created ${datasetId} but upload failed: ${await partRes.text()}` }] };
      }

      // Step 5: Commit via Stream API
      await auth.fetch(
        `/api/data/v1/streams/${ds.streamId}/executions/${upload.uploadId}/commit`,
        { method: "PUT" }
      );

      // Step 6: Trigger indexing
      await auth.fetch(`/api/data/v3/datasources/${datasetId}/indexes`, {
        method: "POST",
        body: "{}",
      });

      const rowCount = csvData.split("\n").filter(line => line.trim()).length - 1;

      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            success: true,
            datasetId,
            name,
            streamId: ds.streamId,
            estimatedRows: rowCount,
            indexed: true,
            note: "Data will be queryable within ~10-15 seconds.",
          }, null, 2),
        }],
      };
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
    `Create a Magic ETL dataflow. Executes immediately after creation — no UI save required.

TOP-LEVEL STRUCTURE:
{ "name": "...", "databaseType": "MAGIC", "draft": false, "enabled": true, "runState": "ENABLED",
  "engineProperties": { "kettle.mode": "STRICT" },
  "computeCloud": "<cloudId>",  // REQUIRED if inputs are Snowflake native — get from dataset metadata cloudId
  "inputs": [...], "outputs": [...], "actions": [...],
  "gui": { "version": "1.0", "useGraphUI": true, "canvases": { "default": { "canvasSettings": {}, "elements": [...], "disabledActions": [] } } }
}

INPUTS: [{ "dataSourceId": "<UUID>", "dataSourceName": "...", "executeFlowWhenUpdated": false, "onlyLoadNewVersions": false, "recentVersionCutoffMs": 0 }]

OUTPUTS: [{ "dataSourceId": null, "dataSourceName": "...", "versionChainType": "REPLACE" }]  (null = auto-create on first run)

ACTION TYPES (each has id, type, name, dependsOn[], settings: { preferredDatabaseEntityType: "TEMP_VIEW" }, gui, tables: [{}]):

LoadFromVault (input): { "type": "LoadFromVault", "id": "LoadFromVault-xxx", "dataSourceId": "<UUID>", "sourceType": "AUTO", "propagateAi": false, "filterPolicy": "LEGACY" }

MergeJoin: { "type": "MergeJoin", "joinType": "LEFT OUTER|INNER|RIGHT OUTER|FULL OUTER", "relationshipType": "MTM" (NOT MANY_TO_MANY), "step1": "<leftActionId>", "step2": "<rightActionId>", "keys1": ["col"], "keys2": ["col"], "schemaModification2": [{ "name": "col", "rename": "", "remove": true }] }

GroupBy: { "type": "GroupBy", "input": "<actionId>", "groups": [{"name":"col"}], "fields": [{ "name": "Output Name", "source": "col", "type": "SUM|AVERAGE|COUNT_ALL|MIN|MAX", "valuefield": null, "expression": null, "settings": null }] }
  Expression aggregation: { "name": "...", "source": null, "type": null, "expression": "SUM(IFNULL(\`col\`,0))", ... }

ExpressionEvaluator: { "type": "ExpressionEvaluator", "input": "<actionId>", "expressions": [{ "expression": "YEAR(\`date_col\`)", "fieldName": "YEAR", "settings": {} }] }

WindowAction: { "type": "WindowAction", "input": "<actionId>", "groupRules": [{"column":"col","caseSensitive":false}], "orderRules": [{"column":"col","ascending":true}], "additions": [{"name":"Rank","operation":{"type":"RANKING","operationType":"ROW_NUMBER"}}] }

SelectValues: { "type": "SelectValues", "input": "<actionId>", "fields": [{ "name": "col", "rename": null, "remove": false }] }

PublishToVault: { "type": "PublishToVault", "dependsOn": ["<actionId>"], "inputs": ["<actionId>"], "settings": { "preferredDatabaseEntityType": "DYNAMIC_TABLE" }, "dataSource": { "guid": null, "type": "DataFlow", "name": "..." }, "versionChainType": "REPLACE", "schemaSource": "DATAFLOW", "partitioned": false }

CANVAS GUI: Organize tiles left-to-right in colored sections:
Section: { "id": "<uuid>", "type": "Section", "x": 24, "y": 24, "width": 384, "height": 560, "name": "Inputs", "backgroundColor": "var(--colorChartBlue6)" }
Tile: { "id": "<actionId>", "type": "Tile", "x": 72, "y": 56, "parentId": "<sectionId>" }
Colors: Blue6=inputs, Orange6=transforms, Green6=aggregation, Purple6=output.

SNOWFLAKE CLOUD: If input datasets have cloudEngine:"SNOWFLAKE", set computeCloud to their cloudId. Check dataset metadata first. Mismatched clouds cause indexing failures.`,
    {
      definition: z.string().describe("Full dataflow JSON definition per the schema above"),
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
