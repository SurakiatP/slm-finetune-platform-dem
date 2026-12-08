import type { ToolDefinition, ToolParameterSpec } from "@/api/types";

/** Mirrors api/schemas/data_formats.py ToolDefinition / ToolParameterSpec. */
const PARAM_TYPES = new Set(["string", "integer", "number", "boolean", "array", "object"]);
const TOOL_KEYS = new Set(["name", "description", "parameters"]);

export type ToolDefinitionsResult =
  | { tools: ToolDefinition[] }
  | { errorKey: string; index: number; param?: string };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

/** `{"type":"object","properties":{…},"required":[…]}` → the server's
 *  `{name: {type, required: true}}` map. Anything else is returned as is. */
function fromJsonSchema(params: Record<string, unknown>): Record<string, unknown> {
  if (params.type !== "object" || !isObject(params.properties)) return params;
  const required = new Set(Array.isArray(params.required) ? params.required : []);
  const out: Record<string, unknown> = {};
  for (const [name, spec] of Object.entries(params.properties)) {
    out[name] = isObject(spec) && required.has(name) ? { ...spec, required: true } : spec;
  }
  return out;
}

/**
 * Validates tool definitions against the same rules the Engine enforces and
 * normalises the common alternative shapes (UAT DEF-026): JSON Schema
 * `parameters`, and the OpenAI `{type:"function", function:{…}}` envelope.
 * Errors carry an i18n key, the 0-based tool index (-1 = the whole list) and,
 * where relevant, the offending parameter or key name.
 */
export function normalizeToolDefinitions(input: unknown): ToolDefinitionsResult {
  if (!Array.isArray(input) || input.length === 0) return { errorKey: "sdgNoSeed.toolsError", index: -1 };

  const tools: ToolDefinition[] = [];
  const seen = new Set<string>();
  for (const [index, raw] of input.entries()) {
    let item: unknown = raw;
    if (isObject(item) && item.type === "function" && isObject(item.function)) item = item.function;
    if (!isObject(item)) return { errorKey: "sdgNoSeed.toolsErrShape", index };

    const extra = Object.keys(item).find((k) => !TOOL_KEYS.has(k));
    if (extra) return { errorKey: "sdgNoSeed.toolsErrExtraKey", index, param: extra };
    if (!nonEmpty(item.name)) return { errorKey: "sdgNoSeed.toolsErrName", index };
    const name = item.name.trim();
    if (seen.has(name)) return { errorKey: "sdgNoSeed.toolsErrDuplicate", index };
    seen.add(name);
    if (!nonEmpty(item.description)) return { errorKey: "sdgNoSeed.toolsErrDescription", index };

    const rawParams = item.parameters ?? {};
    if (!isObject(rawParams)) return { errorKey: "sdgNoSeed.toolsErrShape", index };
    const parameters: Record<string, ToolParameterSpec> = {};
    for (const [param, spec] of Object.entries(fromJsonSchema(rawParams))) {
      if (!isObject(spec) || typeof spec.type !== "string" || !PARAM_TYPES.has(spec.type)) {
        return { errorKey: "sdgNoSeed.toolsErrParamType", index, param };
      }
      const badDescription = spec.description != null && typeof spec.description !== "string";
      const badRequired = spec.required !== undefined && typeof spec.required !== "boolean";
      if (badDescription || badRequired) return { errorKey: "sdgNoSeed.toolsErrParamSpec", index, param };
      parameters[param] = spec as ToolParameterSpec;
    }
    tools.push({ name, description: item.description.trim(), parameters });
  }
  return { tools };
}
