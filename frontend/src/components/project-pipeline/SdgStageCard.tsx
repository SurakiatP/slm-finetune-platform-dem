import { useState } from "react";
import { RotateCcw, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { SdgJobCard } from "@/components/dataset/SdgJobCard";
import { useLanguage } from "@/i18n/LanguageContext";
import type { Dataset } from "@/api/types";
import { buildRegenerateRequest } from "./regenerateRequest";
import { SdgRegenerateDialog } from "./SdgRegenerateDialog";
import { StageBadge } from "./StageBadge";

/** SDG stage detail: delegates the running/failed states to the existing
 *  `SdgJobCard` (already wired to `useJobProgress` for live phase/sample
 *  counts) so this hub doesn't duplicate that WebSocket + REST-fallback
 *  logic — it only adds the pending/completed framing `SdgJobCard` doesn't
 *  cover (it assumes a dataset row already exists and is in flight or just
 *  failed). */
export function SdgStageCard({ currentDataset }: { currentDataset: Dataset | null }) {
  const { t } = useLanguage();
  const [regenOpen, setRegenOpen] = useState(false);

  if (!currentDataset) {
    return (
      <div className="rounded-lg border border-dashed border-border p-4 text-center">
        <Sparkles className="mx-auto h-5 w-5 text-muted-foreground/50" aria-hidden />
        <p className="mt-2 text-xs text-muted-foreground">{t("pipelineHub.sdgNotStarted")}</p>
      </div>
    );
  }

  if (currentDataset.status === "pending" || currentDataset.status === "running" || currentDataset.status === "failed") {
    return <SdgJobCard dataset={currentDataset} />;
  }

  if (currentDataset.status === "cancelled") {
    // A user's own cancel is not an error (DEF-029): neutral badge, plus a
    // one-click retry with the same inputs (DEF-027).
    const canRegenerate =
      buildRegenerateRequest(currentDataset, { numSamples: 1, holdoutSize: 0, datasetName: "" }) !== null;
    return (
      <div className="flex flex-col items-start gap-3 rounded-lg border border-border bg-muted/30 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <StageBadge status="cancelled" label={t("pipelineHub.status.cancelled")} />
          <p className="text-xs text-muted-foreground">
            {t("pipelineHub.sdgCancelled")} {!canRegenerate && t("pipelineHub.regenerateUnavailable")}
          </p>
        </div>
        {canRegenerate && (
          <>
            <Button size="sm" className="gap-2 shrink-0" onClick={() => setRegenOpen(true)}>
              <RotateCcw className="h-3.5 w-3.5" /> {t("pipelineHub.regenerateData")}
            </Button>
            <SdgRegenerateDialog dataset={currentDataset} open={regenOpen} onOpenChange={setRegenOpen} />
          </>
        )}
      </div>
    );
  }

  // completed
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground truncate">{currentDataset.name}</p>
        <p className="text-xs text-muted-foreground">
          {currentDataset.num_samples.toLocaleString()} {t("pipelineHub.samplesReady")}
        </p>
      </div>
    </div>
  );
}
