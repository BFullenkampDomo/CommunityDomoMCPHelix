import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DomoAuth } from "../../auth/index.js";

export function registerAnalyticsTools(server: McpServer, auth: DomoAuth): void {
  // ── Cards (native, always prefer) ──────────────────────────────────

  server.tool(
    "domo_page_cards",
    "List all cards on a page (works for both App Studio views and classic pages). Cards are the building blocks — bar charts, line charts, pie charts, KPIs, tables, etc. Always explore native card types before considering a custom app. For App Studio apps, the viewId doubles as a pageId.",
    {
      pageId: z.string().describe("The page/view ID to list cards for (use viewId from App Studio apps)"),
    },
    async ({ pageId }) => {
      const res = await auth.fetch(`/api/content/v1/pages/${pageId}/cards`);
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_card_get_details",
    "Get a card's column definitions, dataset binding, and BeastMode references. Returns column names, types, and which dataset columns or calculations they map to.",
    {
      cardId: z.string().describe("The card ID"),
    },
    async ({ cardId }) => {
      const res = await auth.fetch(`/api/content/v1/cards/${cardId}/details`);
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_card_get_data",
    "Get a card's rendered data including chart role mappings (ITEM, VALUE, TARGET, SERIES), number formats, summary number, and actual row data. Useful for understanding how a card is configured.",
    {
      cardId: z.string().describe("The card ID"),
    },
    async ({ cardId }) => {
      const res = await auth.fetch(`/api/content/v1/cards/${cardId}/data`);
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_card_create",
    `Create a native Domo card on a page. ALWAYS prefer native cards before custom apps. For App Studio apps use viewId as pageId.

BODY STRUCTURE (all fields required unless noted):
{
  "definition": {
    "subscriptions": {
      "big_number": { "name": "big_number", "columns": [<first VALUE column with aggregation+alias+format>], "filters": [] },
      "main": { "name": "main", "columns": [<column mappings>], "filters": [], "orderBy": [], "groupBy": [<auto from ITEM/SERIES columns>], "fiscal": false, "projection": false, "distinct": false }
    },
    "formulas": { "dsUpdated": [], "dsDeleted": [], "card": [] },
    "annotations": { "new": [], "modified": [], "deleted": [] },
    "conditionalFormats": { "card": [], "datasource": [] },
    "controls": [],
    "segments": { "active": [], "create": [], "update": [], "delete": [] },
    "charts": { "main": { "component": "main", "chartType": "<type>", "overrides": {}, "goal": null } },
    "dynamicTitle": { "text": [{"text": "<title>", "type": "TEXT"}] },
    "dynamicDescription": { "text": [{"text": "<desc>", "type": "TEXT"}], "displayOnCardDetails": true },
    "chartVersion": "12", "inputTable": false, "noDateRange": false, "title": "<title>", "description": "<desc>"
  },
  "dataProvider": { "dataSourceId": "<DATASET_UUID>" },
  "variables": true,
  "columns": false
}

COLUMN MAPPINGS: {"column":"Name","mapping":"ITEM"} or {"column":"Revenue","mapping":"VALUE","aggregation":"SUM"} or {"column":"Category","mapping":"SERIES"}. For BeastModes use "formulaId" instead of "column". groupBy auto-built from ITEM+SERIES columns: [{"column":"Name"}].

BIG_NUMBER: Must have columns populated for all chart types EXCEPT badge_singlevalue (use empty []). First VALUE column with aggregation, alias, format: {"type":"abbreviated","format":"#A"}.

CHART TYPES: badge_vert_bar, badge_horiz_bar, badge_vert_stackedbar, badge_horiz_stackedbar, badge_pie, badge_donut, badge_two_trendline (NOT badge_line — returns 400), badge_singlevalue, badge_table, badge_area, badge_scatter, badge_funnel, badge_bubble, badge_heat_map, badge_treemap, badge_radar, badge_waterfall, badge_gauge, badge_gauge_fill, badge_multi_value_cols, badge_pop_multi_value.

CRITICAL: conditionalFormats and segments must be OBJECTS not arrays. variables must be true. columns must be false. dataProvider.dataSourceId NOT dsId.`,
    {
      pageId: z.string().describe("The page/view ID to create the card on (use viewId from App Studio apps)"),
      body: z.string().describe("Full card body JSON per the schema above"),
    },
    async ({ pageId, body }) => {
      const res = await auth.fetch(`/api/content/v3/cards/kpi?pageId=${pageId}`, {
        method: "PUT",
        body,
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_card_update",
    "Update an existing card's definition. PUT replaces the entire definition. Always read first via domo_card_get_definition, modify, then write back.",
    {
      cardId: z.string().describe("The card ID to update"),
      body: z.string().describe("Full updated card body JSON"),
    },
    async ({ cardId, body }) => {
      const res = await auth.fetch(`/api/content/v3/cards/kpi/${cardId}`, {
        method: "PUT",
        body,
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_beastmode_validate",
    "Validate a BeastMode formula before creating it. Auto-fetches the dataset schema and checks that the expression is syntactically valid and all referenced columns exist. Returns allValid, resolved dataType, and any invalidColumns. Always validate before creating.",
    {
      expression: z.string().describe("The BeastMode expression to validate (e.g. SUM(`Revenue`))"),
      name: z.string().describe("Display name for the calculated field"),
      dataSourceId: z.string().describe("The dataset UUID to validate against"),
    },
    async ({ expression, name, dataSourceId }) => {
      // Fetch dataset schema
      const schemaRes = await auth.fetch(`/api/data/v3/datasources/${dataSourceId}/schema`);
      if (!schemaRes.ok) {
        return { content: [{ type: "text", text: `Error fetching schema: ${schemaRes.status}` }] };
      }
      const schemaData = await schemaRes.json() as any;
      const rawColumns = schemaData.schemaContract?.schema?.columns ?? [];

      const typeMap: Record<string, string> = {
        STRING: "string", LONG: "numeric", DOUBLE: "numeric", DECIMAL: "numeric",
        DATE: "date", DATETIME: "datetime",
      };

      const columns = rawColumns.map((col: any) => ({
        id: col.name, name: col.name,
        type: typeMap[col.type] ?? col.type?.toLowerCase() ?? "string",
        isCalculation: false, isAggregatable: true, isEncrypted: false,
        hidden: false, order: 0, sourceId: dataSourceId, isControlled: false, label: col.name,
      }));

      const meRes = await auth.fetch("/api/content/v2/users/me");
      const me = await meRes.json() as any;

      const res = await auth.fetch("/api/query/v1/functions/validateFormulas", {
        method: "POST",
        body: JSON.stringify({
          dataSourceId,
          columns,
          formulas: {
            validate_target: {
              id: "validate_target", name, formula: expression,
              status: "valid", dataType: "STRING", persistedOnDataSource: false,
              isAggregatable: true, bignumber: false,
              owner: { id: String(me.id), name: me.displayName ?? "", type: "USER", group: false },
              nonAggregatedColumns: [], legacyId: 0, variable: false,
              referenceCount: 0, usedByOtherCards: false, formulaDependencies: [],
            },
          },
        }),
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_beastmode_create",
    "Create a BeastMode calculated field on a dataset. BeastModes add computed columns (e.g. YoY growth, running totals) without modifying the underlying data. Prefer BeastMode over Magic ETL for presentation-layer calculations. Returns the created BeastMode with its legacyId (calculation_uuid) used for card column references.",
    {
      expression: z.string().describe("The BeastMode expression (e.g. SUM(`Revenue`) / SUM(`Cost`)). Use backticks around column names."),
      name: z.string().describe("Display name for the calculated field"),
      dataSourceId: z.string().describe("The dataset UUID to create the BeastMode on"),
      dataType: z.string().optional().describe("Result data type: LONG, DOUBLE, DECIMAL, STRING, DATE, DATETIME (default DOUBLE)"),
    },
    async ({ expression, name, dataSourceId, dataType = "DOUBLE" }) => {
      // Get current user ID for owner field
      const meRes = await auth.fetch("/api/content/v2/users/me");
      const me = await meRes.json() as any;

      const res = await auth.fetch("/api/query/v1/functions/template?strict=false", {
        method: "POST",
        body: JSON.stringify({
          expression,
          id: 0,
          name,
          owner: Number(me.id ?? me.userId),
          status: "VALID",
          persistedOnDataSource: true,
          locked: false,
          dataType,
          containsAggregation: expression.match(/SUM|AVG|COUNT|MIN|MAX|MEDIAN/i) !== null,
          links: [{ resource: { id: dataSourceId, type: "DATA_SOURCE" }, visible: true }],
        }),
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  // ── App Studio Pages (native layout surface) ───────────────────────

  server.tool(
    "domo_page_list",
    "List CLASSIC Domo pages (legacy dashboards). These are NOT App Studio apps. For App Studio apps (preferred for new work), use domo_app_list instead. Classic pages have no programmatic layout API.",
    {
      limit: z.number().optional().describe("Max results (default 50)"),
      offset: z.number().optional().describe("Pagination offset"),
    },
    async ({ limit = 50, offset = 0 }) => {
      const res = await auth.fetch(`/api/content/v2/pages?limit=${limit}&offset=${offset}`);
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  // ── App Studio App CRUD ────────────────────────────────────────────

  server.tool(
    "domo_app_list",
    "List App Studio apps in the Domo instance. App Studio apps are the preferred way to deliver analytics — they support multi-page views, custom navigation, canvas layouts, and theming. Use this instead of domo_page_list for discovering existing analytics experiences.",
    {
      limit: z.number().optional().describe("Max results (default 50)"),
    },
    async ({ limit = 50 }) => {
      const res = await auth.fetch(`/api/content/v1/dataapps?limit=${limit}`);
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_app_create",
    "Create a new App Studio app (PREFERRED method for building analytics experiences). Returns the dataAppId and landingViewId. The landing view's viewId doubles as a pageId for card and layout operations. Use this instead of classic pages for all new work.",
    {
      title: z.string().describe("App title"),
      description: z.string().optional().describe("App description"),
    },
    async ({ title, description }) => {
      const res = await auth.fetch("/api/content/v1/dataapps", {
        method: "POST",
        body: JSON.stringify({ title, description: description ?? "" }),
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_app_get",
    "Get the full structure of an App Studio app including views, navigation, and theme.",
    {
      dataAppId: z.string().describe("The App Studio app ID"),
    },
    async ({ dataAppId }) => {
      const res = await auth.fetch(`/api/content/v1/dataapps/${dataAppId}?includeHiddenViews=true`);
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_app_update",
    `Update an App Studio app's configuration. Must send the FULL app object — partial updates cause 400. Always domo_app_get first, modify, then PUT back.

Key fields you can change:
  navOrientation: "TOP" | "LEFT" | "BOTTOM" — controls nav bar position. LEFT gives a sidebar nav.
  showDomoNavigation: true|false — MUST be false when navOrientation is LEFT
  showNavigation: true|false — whether nav is visible
  showTitle: true|false — set false for LEFT nav (wastes space)
  showLogo: true|false — set false for LEFT nav
  title: string — app title
  description: string
  iconDataFileId: number|null — custom app icon (upload PNG via data file API first)
  navIconDataFileId: number|null — nav sidebar icon (usually same as iconDataFileId)

Read-only fields (ignored on PUT): userAccess, isOwner, isFavorite, canEdit.
Does NOT update views, navigations, or layouts — use dedicated endpoints for those.`,
    {
      dataAppId: z.string().describe("The App Studio app ID"),
      body: z.string().describe("Full app object JSON as returned by domo_app_get, with modifications"),
    },
    async ({ dataAppId, body }) => {
      const res = await auth.fetch(`/api/content/v1/dataapps/${dataAppId}?includeHiddenViews=true`, {
        method: "PUT",
        body,
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_app_add_view",
    "Add a new view (page) to an App Studio app. Returns the view with assigned pageId and layoutId.",
    {
      dataAppId: z.string().describe("The App Studio app ID"),
      title: z.string().describe("View/page title"),
    },
    async ({ dataAppId, title }) => {
      const instance = await auth.getInstance();
      // Get current user ID for the owners array
      const meRes = await auth.fetch("/api/content/v2/users/me");
      const me = await meRes.json() as any;
      const userId = me.id ?? me.userId;

      const res = await auth.fetch(`/api/content/v1/dataapps/${dataAppId}/views`, {
        method: "POST",
        body: JSON.stringify({
          owners: [{ id: userId, type: "USER", displayName: null }],
          type: "dataappview",
          title,
          pageName: title,
          locked: false,
          mobileEnabled: true,
          sharedViewPage: true,
          virtualPage: false,
        }),
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_app_navigation_update",
    `Update App Studio app navigation — reorder pages, rename labels, set icons. Must send the FULL navigation array — missing system items causes 400.

GET the current nav first via domo_app_get (navigations field), modify, then PUT here.

Nav entry structure:
{ "dataAppId": 12345, "entity": "VIEW", "entityId": "993651024", "title": "Page Name", "navOrder": 2, "visible": true, "icon": { "value": "dashboard", "size": "DEFAULT" }, "iconPosition": "LEFT" }

Entity types: HOME, VIEW, AI_ASSISTANT, CONTROLS, DISTRIBUTE, MORE.
Only VIEW entries correspond to your pages. System entries (HOME, AI_ASSISTANT, etc.) must be included or you get 400.
Common icon values: home, dashboard, chart_bar, chart_line, table, settings, search, filter, globe, people, money, clock, star, flag.`,
    {
      dataAppId: z.string().describe("The App Studio app ID"),
      navigation: z.string().describe("Full navigation array JSON"),
    },
    async ({ dataAppId, navigation }) => {
      const res = await auth.fetch(`/api/content/v1/dataapps/${dataAppId}/navigation/reorder`, {
        method: "PUT",
        body: navigation,
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  // ── Page Layout ────────────────────────────────────────────────────

  server.tool(
    "domo_stack_get",
    "Get the full structure of an App Studio view (page) including the layout grid, all card placements, page metadata, and display settings. The response contains pageLayoutV4 with: content[] (cards/headers/separators with display props), standard.template[] (desktop grid, 60 units wide), and compact.template[] (mobile grid, 12 units wide). Items are linked by contentKey. Use this to understand or replicate a page layout.",
    {
      viewId: z.string().describe("The view/page ID (use viewId from App Studio apps)"),
    },
    async ({ viewId }) => {
      const res = await auth.fetch(`/api/content/v3/stacks/${viewId}`);
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_layout_update",
    `Update an App Studio page layout — position cards on the canvas grid. MUST acquire write lock first via domo_layout_lock. Release after with domo_layout_unlock.

WORKFLOW: domo_stack_get (read current layout + layoutId) → domo_layout_lock → domo_layout_update → domo_layout_unlock.

Cards created via API land in the APPENDIX by default. Use this tool to move them to the main canvas.

LAYOUT STRUCTURE: The body is the full pageLayoutV4 object from domo_stack_get, modified. Key sections:

content[]: Array of content items. Each has a contentKey (integer), type (CARD/HEADER/SEPARATOR/PAGE_BREAK), and display properties.
  Card content: { "contentKey": 1, "cardId": 12345, "cardUrn": "12345", "type": "CARD", "hideTitle": false, "hideFooter": true, "hideSummary": false, "summaryNumberOnly": true, "hideDescription": true, "acceptFilters": true, "acceptDateFilter": true, "showMoreContent": false, ... }
  Header: { "contentKey": 10, "text": "Section Title", "type": "HEADER", ... }
  Separator: { "contentKey": 9, "type": "SEPARATOR", ... }

standard.template[]: Desktop grid (60 units wide). Each entry positions a content item:
  { "contentKey": 1, "x": 0, "y": 0, "width": 15, "height": 16, "type": "CARD", "virtual": false, "virtualAppendix": false, "children": [] }

compact.template[]: Mobile grid (12 units wide). Same structure, different dimensions.

CRITICAL RULES:
- Every contentKey in content[] MUST appear in BOTH standard.template AND compact.template — missing entries cause 400
- Main canvas items: virtual: false, virtualAppendix: false
- Appendix items: virtual: true, virtualAppendix: true
- Grid is 60 units wide (standard). Common layouts: 4 KPIs across top = 15 wide each. Full width chart = 60 wide.
- Height is relative — KPI cards ~16 units, charts ~25-30 units, tables ~20 units
- Cards stack vertically by y position. No overlap allowed.

EXAMPLE — 4 KPIs across top + full-width chart below:
standard.template: [
  { contentKey:1, x:0,  y:0,  width:15, height:16, type:"CARD", virtual:false, virtualAppendix:false, children:[] },
  { contentKey:2, x:15, y:0,  width:15, height:16, type:"CARD", virtual:false, virtualAppendix:false, children:[] },
  { contentKey:3, x:30, y:0,  width:15, height:16, type:"CARD", virtual:false, virtualAppendix:false, children:[] },
  { contentKey:4, x:45, y:0,  width:15, height:16, type:"CARD", virtual:false, virtualAppendix:false, children:[] },
  { contentKey:5, x:0,  y:16, width:60, height:25, type:"CARD", virtual:false, virtualAppendix:false, children:[] }
]`,
    {
      layoutId: z.string().describe("The layout ID (from pageLayoutV4.layoutId in domo_stack_get response)"),
      body: z.string().describe("Full pageLayoutV4 object JSON with modified content and template arrays"),
    },
    async ({ layoutId, body }) => {
      const res = await auth.fetch(`/api/content/v4/pages/layouts/${layoutId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json;charset=utf-8" },
        body,
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_layout_lock",
    "Acquire a write lock on a page layout. REQUIRED before any layout update. Returns lock details.",
    {
      layoutId: z.string().describe("The layout ID to lock"),
    },
    async ({ layoutId }) => {
      const res = await auth.fetch(`/api/content/v4/pages/layouts/${layoutId}/writelock`, {
        method: "PUT",
        body: "{}",
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: JSON.stringify(await res.json(), null, 2) }] };
    }
  );

  server.tool(
    "domo_layout_unlock",
    "Release a write lock on a page layout. Always release after updating.",
    {
      layoutId: z.string().describe("The layout ID to unlock"),
    },
    async ({ layoutId }) => {
      const res = await auth.fetch(`/api/content/v4/pages/layouts/${layoutId}/writelock`, {
        method: "DELETE",
      });
      if (!res.ok) {
        return { content: [{ type: "text", text: `Error ${res.status}: ${await res.text()}` }] };
      }
      return { content: [{ type: "text", text: "Lock released successfully." }] };
    }
  );
}
