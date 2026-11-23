/** One MCP tool and the SocialDesk API call behind it (see tools.json). */
export interface ToolDef {
  name: string;
  /** Human-readable name shown by MCP clients. */
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    title: string;
    /** true = strictly reads; never changes state. */
    readOnlyHint: boolean;
    /** true = irreversible outcome (delete, overwrite, publish, send). */
    destructiveHint: boolean;
    /** true = reaches a social network. */
    openWorldHint: boolean;
  };
  method: "get" | "post" | "put" | "patch" | "delete";
  path: string;
  params: { name: string; in: "path" | "query" }[];
  /** "json" = remaining input fields form the JSON body; "none" = no body. */
  bodyKind: "json" | "multipart" | "none";
}
