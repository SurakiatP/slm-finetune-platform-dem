import type { Dataset, SDGRequest } from "@/api/types";

export interface RegenerateOptions {
  numSamples: number;
  holdoutSize: number;
  datasetName: string;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/**
 * Rebuilds the SDG request behind a cancelled/failed dataset from what the
 * Engine stored in `generation_metadata` (api/services/sdg_service.py), so the
 * user can retry without re-entering anything (UAT DEF-027/029).
 *
 * Returns null when the original inputs are not recoverable — e.g. a
 * description_only tool_calling run, whose tool definitions are not stored.
 */
export function buildRegenerateRequest(dataset: Dataset, opts: RegenerateOptions): SDGRequest | null {
  const meta = dataset.generation_metadata ?? {};
  const taskDescription = str(meta.task_description);
  if (!taskDescription || !dataset.project_id) return null;

  const base = {
    project_id: dataset.project_id,
    task_type: dataset.task_type,
    task_description: taskDescription,
    num_samples: opts.numSamples,
    holdout_size: opts.holdoutSize > 0 ? opts.holdoutSize : undefined,
    temperature: typeof meta.temperature === "number" ? meta.temperature : undefined,
    dataset_name: opts.datasetName.trim() || null,
  };

  if (meta.sdg_mode === "with_seed") {
    const seedId = str(meta.seed_dataset_id);
    return seedId ? { ...base, sdg_mode: "with_seed", seed_dataset_id: seedId } : null;
  }
  if (meta.sdg_mode !== "description_only") return null;

  if (dataset.task_type === "classification") {
    const labels = Array.isArray(meta.labels) ? meta.labels.filter((l): l is string => typeof l === "string") : [];
    return labels.length >= 2 ? { ...base, sdg_mode: "description_only", classification_config: { labels } } : null;
  }
  if (dataset.task_type === "tool_calling") return null;
  return { ...base, sdg_mode: "description_only" };
}

/** Default target size for a retry: what the original run asked for. */
export function requestedSamples(dataset: Dataset): number {
  const n = dataset.generation_metadata?.requested_samples;
  return typeof n === "number" && n > 0 ? n : 200;
}
