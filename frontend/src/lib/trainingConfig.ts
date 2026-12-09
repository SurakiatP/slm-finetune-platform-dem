import type { Training } from "@/api/types";

/** Below this many rows the default manual config gives QLoRA too few
 *  optimizer steps (UAT DEF-031); the Engine scales epochs/grad_accum. */
export const SMALL_DATASET_ROWS = 200;

export interface ManualConfigSummary {
  epochs: number;
  gradAccum: number;
  batchSize: number | null;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Epochs / grad_accum a manual run actually used, read from the server's
 *  `config_json` (which records any automatic small-dataset adjustment),
 *  never from client-side defaults. */
export function manualConfigSummary(training: Training): ManualConfigSummary | null {
  if (training.mode !== "manual") return null;
  const cfg = training.config_json ?? {};
  const epochs = num(cfg.num_train_epochs);
  const gradAccum = num(cfg.gradient_accumulation_steps);
  if (epochs === null || gradAccum === null) return null;
  return { epochs, gradAccum, batchSize: num(cfg.per_device_train_batch_size) };
}
