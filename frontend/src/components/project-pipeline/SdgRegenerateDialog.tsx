import { useState } from "react";
import { Loader2 } from "lucide-react";

import type { Dataset } from "@/api/types";
import { ErrorDetail } from "@/components/engine/ErrorDetail";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useGenerateDataset } from "@/hooks/queries";
import { useLanguage } from "@/i18n/LanguageContext";
import { toErrorDetail } from "@/pages/NewProject";
import { buildRegenerateRequest, requestedSamples } from "./regenerateRequest";

interface SdgRegenerateDialogProps {
  dataset: Dataset;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Retries a cancelled/failed SDG run with the inputs the Engine stored on the
 *  dataset (UAT DEF-027/029). Only size and name are editable. */
export function SdgRegenerateDialog({ dataset, open, onOpenChange }: SdgRegenerateDialogProps) {
  const { t } = useLanguage();
  const generate = useGenerateDataset();
  const [datasetName, setDatasetName] = useState(`${dataset.name}-retry`);
  const [numSamples, setNumSamples] = useState(String(requestedSamples(dataset)));
  const [holdoutSize, setHoldoutSize] = useState("0");

  const submit = () => {
    const body = buildRegenerateRequest(dataset, {
      datasetName,
      numSamples: Number(numSamples) || requestedSamples(dataset),
      holdoutSize: Number(holdoutSize) || 0,
    });
    if (!body || generate.isPending) return;
    generate.mutate(body, { onSuccess: () => onOpenChange(false) });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("sdgRegen.title")}</DialogTitle>
          <DialogDescription>{t("sdgRegen.description")}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="sdg-regen-name">{t("sdgRegen.nameLabel")}</Label>
            <Input id="sdg-regen-name" value={datasetName} onChange={(e) => setDatasetName(e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sdg-regen-samples">{t("sdgRegen.samplesLabel")}</Label>
              <Input id="sdg-regen-samples" type="number" min={1} value={numSamples} onChange={(e) => setNumSamples(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sdg-regen-holdout">{t("sdgRegen.holdoutLabel")}</Label>
              <Input id="sdg-regen-holdout" type="number" min={0} value={holdoutSize} onChange={(e) => setHoldoutSize(e.target.value)} />
            </div>
          </div>
          {generate.isError && <ErrorDetail error={toErrorDetail(generate.error)} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={generate.isPending} className="gap-2">
              {generate.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t("sdgRegen.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
