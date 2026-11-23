import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ToolDef } from "./types.js";


const MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".mpeg": "video/mpeg",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

const MAX_RESPONSE_CHARS = 60_000;

export interface ApiConfig {
  /** e.g. https://app.socialdesk.ai/api */
  baseUrl: string;
  /** Bearer credential: an sk_live_ API key. */
  token: string;
}

/** The API's own error message when it sent one (`{ error: { message } }` on /v1,
 * `{ error: "…" }` on app routes), else a plain sentence for the status. */
function errorText(status: number, body: string): string {
  let message: unknown;
  try {
    const json = JSON.parse(body);
    message = typeof json?.error === "string" ? json.error : (json?.error?.message ?? json?.message);
  } catch {
    // not JSON — fall through to the status sentence
  }
  if (typeof message !== "string" || !message) {
    message =
      status === 401
        ? "Not signed in to SocialDesk, or the sign-in expired. Reconnect SocialDesk and try again."
        : status === 403
          ? "This SocialDesk account doesn't have access to that."
          : status === 404
            ? "Not found in SocialDesk."
            : status === 429
              ? "Too many requests. Wait a moment and try again."
              : "SocialDesk couldn't complete the request. Try again in a moment.";
  }
  return `${message} (HTTP ${status})`;
}

/** Re-serialise JSON without null fields: they cost the model tokens and say nothing. */
function withoutNulls(body: string): string {
  try {
    return JSON.stringify(JSON.parse(body), (_key, value) => (value === null ? undefined : value));
  } catch {
    return body;
  }
}

export async function callApi(
  config: ApiConfig,
  tool: ToolDef,
  input: Record<string, unknown>,
): Promise<{ text: string; isError: boolean }> {
  // Only declared inputs reach the API, so fields left out of a curated tool
  // can't be sent even if the model invents them.
  const declared = Object.keys((tool.inputSchema.properties as Record<string, unknown>) ?? {});
  let urlPath = tool.path;
  const query = new URLSearchParams();
  const consumed = new Set<string>();

  for (const p of tool.params) {
    if (!declared.includes(p.name)) continue;
    const value = input[p.name];
    if (value === undefined || value === null) continue;
    consumed.add(p.name);
    if (p.in === "path") {
      urlPath = urlPath.replace(`{${p.name}}`, encodeURIComponent(String(value)));
    } else if (Array.isArray(value)) {
      for (const v of value) query.append(p.name, String(v));
    } else {
      query.append(p.name, String(value));
    }
  }

  const unresolved = urlPath.match(/\{[^}]+\}/);
  if (unresolved) {
    return { text: `Missing required path parameter ${unresolved[0]}`, isError: true };
  }

  const url = `${config.baseUrl}${urlPath}${query.size ? `?${query}` : ""}`;
  const headers: Record<string, string> = { Authorization: `Bearer ${config.token}` };
  let body: string | FormData | undefined;

  if (tool.bodyKind === "multipart") {
    const filePath = String(input.filePath ?? "");
    const bytes = await readFile(filePath);
    const type = MIME[path.extname(filePath).toLowerCase()] ?? "application/octet-stream";
    const form = new FormData();
    form.append("file", new Blob([bytes], { type }), path.basename(filePath));
    body = form; // fetch sets the multipart boundary header itself
  } else if (tool.bodyKind === "json") {
    // A body whose fields clash with path/query names is nested under `body`.
    const nestedBody = declared.includes("body") && !tool.params.some((p) => p.name === "body");
    const payload = nestedBody
      ? input.body
      : Object.fromEntries(
          Object.entries(input).filter(([k]) => declared.includes(k) && !consumed.has(k)),
        );
    body = JSON.stringify(payload ?? {});
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(url, { method: tool.method.toUpperCase(), headers, body });
  const raw = await response.text();
  if (!response.ok) {
    return { text: errorText(response.status, raw), isError: true };
  }
  let text = withoutNulls(raw);
  if (text.length > MAX_RESPONSE_CHARS) {
    text = `${text.slice(0, MAX_RESPONSE_CHARS)}\n… [truncated ${text.length - MAX_RESPONSE_CHARS} characters]`;
  }
  return { text: text || "Done.", isError: false };
}
