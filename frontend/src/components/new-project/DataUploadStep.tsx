import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ErrorDetail } from "@/components/engine/ErrorDetail";
import { Upload, FileText, X, FileCode, Loader2, CheckCircle2, Info, RefreshCw, Wand2, AlertTriangle } from "lucide-react";
import { toErrorDetail, type ProjectFormData } from "@/pages/NewProject";
import { useTaskExample, useUploadSeedDataset, useGenerateDataset, useSdgPipelineModels, queryKeys } from "@/hooks/queries";
import { getDataset } from "@/api/endpoints/datasets";
import type { JobStatus, ToolDefinition } from "@/api/types";
import { useLanguage } from "@/i18n/LanguageContext";
import { normalizeToolDefinitions, type ToolDefinitionsResult } from "@/lib/toolDefinitions";

const fileIcons: Record<string, React.ElementType> = {
  json: FileCode,
  jsonl: FileCode,
};

const isTerminal = (status: JobStatus | null | undefined) =>
  status === "completed" || status === "failed" || status === "cancelled";

// Example placeholder for the tool-definitions JSON editor (no-seed +
// tool_calling). Kept as a plain literal — it's a code sample, not prose,
// so it isn't run through i18n.
const toolsPlaceholder = `[
  {
    "name": "set_oven",
    "description": "Set oven temperature",
    "parameters": {"celsius": {"type": "integer", "required": true}}
  }
]`;

// One-line shape reminder shown under the editor (code sample, not prose).
const toolsExample = `{"name": "get_order_status", "description": "Look up an order", "parameters": {"order_id": {"type": "string", "required": true}}}`;

type SdgMode = "with_seed" | "description_only";

interface DataUploadStepProps {
  formData: ProjectFormData;
  updateForm: (p: Partial<ProjectFormData>) => void;
  projectId: string | null;
}

export function DataUploadStep({ formData, updateForm, projectId }: DataUploadStepProps) {
  const { t } = useLanguage();
  const inputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<SdgMode>("with_seed");
  const [file, setFile] = useState<File | null>(null);
  const [seedName, setSeedName] = useState("");
  const [numSamples, setNumSamples] = useState("200");
  const [holdoutSize, setHoldoutSize] = useState("0");
  const [temperature, setTemperature] = useState("0.9");
  const [datasetName, setDatasetName] = useState("");
  const [holdoutName, setHoldoutName] = useState("");
  // No-seed (description_only) mode only — per-task-type generation config.
  const [labelsText, setLabelsText] = useState("");
  const [toolsText, setToolsText] = useState("");
  const [toolsFormatError, setToolsFormatError] = useState<string | null>(null);
  const [fileTypeError, setFileTypeError] = useState<string | null>(null);

  const taskType = formData.taskType;
  // Drag & drop bypasses <input accept>, so handleFiles re-checks the same list.
  const acceptedExtensions = taskType === "qa" ? [".json", ".jsonl", ".pdf"] : [".json", ".jsonl"];
  const { data: example } = useTaskExample(taskType ?? undefined, !!taskType);
  const { data: pipelineModels } = useSdgPipelineModels();
  const uploadSeed = useUploadSeedDataset();
  const generateDataset = useGenerateDataset();

  // Poll the SDG target dataset until it leaves pending/running — this is
  // what unblocks "Next" (canProceed requires status === 'completed').
  const trainingDatasetId = formData.trainingDatasetId;
  const { data: trainingDataset } = useQuery({
    queryKey: trainingDatasetId ? queryKeys.dataset(trainingDatasetId) : ["datasets", "detail", "__none__"],
    queryFn: () => getDataset(trainingDatasetId!),
    enabled: !!trainingDatasetId && !isTerminal(formData.trainingDatasetStatus),
    refetchInterval: 2000,
  });

  useEffect(() => {
    if (trainingDataset && trainingDataset.status !== formData.trainingDatasetStatus) {
      updateForm({ trainingDatasetStatus: trainingDataset.status });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trainingDataset]);

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList) return;
    const f = fileList.item(0);
    if (!f) return;
    // A new pick starts clean: drop the previous upload's error (DEF-025).
    uploadSeed.reset();
    const ext = f.name.includes(".") ? `.${f.name.split(".").pop()!.toLowerCase()}` : "";
    if (!acceptedExtensions.includes(ext)) {
      setFile(null);
      setFileTypeError(t("newProject.data.fileTypeError").replace("{types}", acceptedExtensions.join(", ")));
      return;
    }
    setFileTypeError(null);
    setFile(f);
  };

  const getIcon = (name: string) => {
    const ext = name.split(".").pop()?.toLowerCase() || "";
    const Icon = fileIcons[ext] || FileText;
    return <Icon className="h-4 w-4" />;
  };

  const handleUpload = () => {
    if (!file || !projectId || !taskType) return;
    // Naming convention: SDG-launched datasets default to `${seedName}-training`
    // and `${seedName}-hold-out` so the seed → training/holdout lineage is
    // obvious from the dataset list without opening each one.
    const effectiveSeedName = seedName.trim() || file.name.replace(/\.(jsonl|json|pdf)$/i, "");
    uploadSeed.mutate(
      { project_id: projectId, task_type: taskType, file, name: seedName.trim() || undefined },
      {
        onSuccess: (res) => {
          setDatasetName(`${effectiveSeedName}-training`);
          setHoldoutName(`${effectiveSeedName}-hold-out`);
          updateForm({ seedDatasetId: res.dataset_id, trainingDatasetId: null, trainingDatasetStatus: null });
        },
      },
    );
  };

  const handleGenerate = () => {
    if (!projectId || !taskType || !formData.seedDatasetId) return;
    generateDataset.mutate(
      {
        project_id: projectId,
        task_type: taskType,
        task_description: formData.taskPrompt,
        num_samples: Number(numSamples) || 200,
        holdout_size: Number(holdoutSize) || 0,
        holdout_name: (Number(holdoutSize) || 0) > 0 ? holdoutName.trim() || undefined : undefined,
        temperature: Number(temperature) || 0.9,
        dataset_name: datasetName.trim() || null,
        sdg_mode: "with_seed",
        seed_dataset_id: formData.seedDatasetId,
      },
      {
        onSuccess: (res) => {
          updateForm({ trainingDatasetId: res.dataset_id, trainingDatasetStatus: res.status });
        },
      },
    );
  };

  // --- No-seed (description_only) mode helpers --------------------------

  const parseLabels = (): string[] =>
    [...new Set(labelsText.split(",").map((l) => l.trim()).filter(Boolean))];

  // Same rules as the Engine's ToolDefinition schema (DEF-026); null = empty
  // or not JSON at all (the Format button reports syntax errors).
  const checkTools = (): ToolDefinitionsResult | null => {
    if (!toolsText.trim()) return null;
    try {
      return normalizeToolDefinitions(JSON.parse(toolsText) as unknown);
    } catch {
      return null;
    }
  };

  const parseTools = (): ToolDefinition[] | null => {
    const result = checkTools();
    return result && "tools" in result ? result.tools : null;
  };

  const toolsIssue = (() => {
    const result = checkTools();
    if (!result || "tools" in result) return null;
    return t(result.errorKey)
      .replace("{n}", String(result.index + 1))
      .replace("{param}", result.param ?? "");
  })();

  // Pretty-print the tool definitions JSON. Tolerates the common copy-paste
  // failure where line wrapping injects raw newlines/tabs inside string
  // literals ("Bad control character") by collapsing control whitespace to a
  // single space before parsing — then re-indents the result.
  const formatToolsJson = () => {
    if (!toolsText.trim()) return;
    // Valid definitions are rewritten in the Engine's own shape (e.g. a JSON
    // Schema `parameters` block becomes {name: {type, required}}).
    const tryParse = (s: string) => {
      const parsed = JSON.parse(s) as unknown;
      const normalized = normalizeToolDefinitions(parsed);
      return "tools" in normalized ? normalized.tools : parsed;
    };
    try {
      setToolsText(JSON.stringify(tryParse(toolsText), null, 2));
      setToolsFormatError(null);
    } catch {
      try {
        setToolsText(JSON.stringify(tryParse(toolsText.replace(/[\r\n\t]+/g, " ")), null, 2));
        setToolsFormatError(null);
      } catch {
        setToolsFormatError(t("sdgNoSeed.toolsError"));
      }
    }
  };

  // `datasetName`/`holdoutName` are one pair of state shared by both modes,
  // but the two modes have opposite naming rules: with-seed prefills
  // `${seed}-training` / `${seed}-hold-out` on upload, while no-seed mode
  // requires the user to type both and must show NO prefill. Switching tabs
  // therefore parks the current mode's names and restores the incoming
  // mode's own (empty until typed for no-seed) instead of letting the
  // with-seed prefill leak across.
  const namesByMode = useRef<Record<SdgMode, { dataset: string; holdout: string }>>({
    with_seed: { dataset: "", holdout: "" },
    description_only: { dataset: "", holdout: "" },
  });

  const handleModeChange = (next: SdgMode) => {
    if (next === mode) return;
    namesByMode.current[mode] = { dataset: datasetName, holdout: holdoutName };
    setDatasetName(namesByMode.current[next].dataset);
    setHoldoutName(namesByMode.current[next].holdout);
    setMode(next);
  };

  const holdoutRequired = (Number(holdoutSize) || 0) > 0;

  // Translation keys for every requirement still unmet; empty means the
  // generate button is enabled. Shown under the button so a disabled state
  // is never unexplained.
  const missingNoSeed = (): string[] => {
    const missing: string[] = [];
    if (!projectId || !taskType) missing.push("sdgNoSeed.missingProject");
    if (!datasetName.trim()) missing.push("sdgNoSeed.missingDatasetName");
    if (holdoutRequired && !holdoutName.trim()) missing.push("sdgNoSeed.missingHoldoutName");
    if (taskType === "classification" && parseLabels().length < 2) missing.push("sdgNoSeed.missingLabels");
    if (taskType === "tool_calling" && parseTools() === null) missing.push("sdgNoSeed.missingTools");
    // qa needs only the task description already gathered in step 1.
    return missing;
  };

  const canGenerateNoSeed = (): boolean => missingNoSeed().length === 0;

  const handleGenerateNoSeed = () => {
    if (!projectId || !taskType || !canGenerateNoSeed()) return;
    const labels = taskType === "classification" ? parseLabels() : null;
    const tools = taskType === "tool_calling" ? parseTools() : null;
    generateDataset.mutate(
      {
        project_id: projectId,
        task_type: taskType,
        task_description: formData.taskPrompt,
        num_samples: Number(numSamples) || 200,
        holdout_size: Number(holdoutSize) || 0,
        holdout_name: holdoutRequired ? holdoutName.trim() || undefined : undefined,
        temperature: Number(temperature) || 0.9,
        dataset_name: datasetName.trim(),
        sdg_mode: "description_only",
        classification_config: labels ? { labels } : undefined,
        tool_calling_config: tools ? { tool_definitions: tools } : undefined,
      },
      {
        onSuccess: (res) => {
          updateForm({ trainingDatasetId: res.dataset_id, trainingDatasetStatus: res.status });
        },
      },
    );
  };

  const resetGeneration = () => {
    updateForm({ trainingDatasetId: null, trainingDatasetStatus: null });
  };

  const removeFile = () => setFile(null);

  const pipelineRows = [
    { role: t("newProject.data.roleGenerator"), model: pipelineModels?.generator },
    { role: t("newProject.data.roleJudge"), model: pipelineModels?.judge },
    { role: t("newProject.data.roleDiversity"), model: pipelineModels?.diversity_rules },
  ];

  const pipelineInfoBox = (
    <div className="flex items-start gap-2 rounded-md border border-border bg-secondary/30 p-3">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      <div className="text-xs text-muted-foreground">
        <p className="font-medium text-foreground">{t("newProject.data.pipelineModels")}</p>
        <dl className="mt-1 space-y-0.5 font-mono text-[11px]">
          {pipelineRows.map((m) => (
            <div key={m.role} className="flex gap-2">
              <dt className="w-28 shrink-0">{m.role}:</dt>
              <dd className="text-muted-foreground/80">{m.model ?? "—"}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );

  const templateDataset = formData.templateDataset;
  const usingTemplateData = !!templateDataset && formData.trainingDatasetId === templateDataset.id;

  if (usingTemplateData) {
    const count = templateDataset.numSamples != null ? templateDataset.numSamples.toLocaleString() : "—";
    return (
      <div className="space-y-4">
        <div>
          <p className="text-sm font-semibold text-foreground">{t("newProject.data.title")}</p>
        </div>
        <div className="flex flex-col items-start gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
            <div>
              <p className="text-sm font-medium text-foreground">
                {t("newProject.data.templateDataset").replace("{count}", count)}
              </p>
              <p className="text-xs text-muted-foreground">{t("newProject.data.templateDatasetHint")}</p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => updateForm({ templateDataset: null, trainingDatasetId: null, trainingDatasetStatus: null })}
          >
            {t("newProject.data.useOwnData")}
          </Button>
        </div>
      </div>
    );
  }

  const seedUploaded = !!formData.seedDatasetId;
  // Partially broken seed files are accepted but must not pass silently (DEF-025).
  const uploadResult = uploadSeed.data;
  const seedWarnings: string[] = [];
  if (uploadResult?.unparseable_lines?.length) {
    seedWarnings.push(
      t("newProject.data.unparseableLines")
        .replace("{count}", String(uploadResult.unparseable_lines.length))
        .replace("{lines}", uploadResult.unparseable_lines.join(", ")),
    );
  }
  if (uploadResult?.invalid_rows?.length) {
    seedWarnings.push(t("newProject.data.invalidRows").replace("{count}", String(uploadResult.invalid_rows.length)));
  }
  const status = formData.trainingDatasetStatus;
  const generationStarted = !!formData.trainingDatasetId;

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-semibold text-foreground">{t("newProject.data.title")}</p>
        <p className="text-xs text-muted-foreground mt-0.5">
          {mode === "with_seed"
            ? t("newProject.data.subtitleSeed")
            : t("sdgNoSeed.subtitle")}
        </p>
      </div>

      {!projectId && (
        <p className="text-xs text-muted-foreground">{t("newProject.data.waitingProject")}</p>
      )}

      {!generationStarted && (
        <Tabs value={mode} onValueChange={(v) => handleModeChange(v as SdgMode)}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="with_seed">{t("sdgNoSeed.modeWithSeed")}</TabsTrigger>
            <TabsTrigger value="description_only">{t("sdgNoSeed.modeNoSeed")}</TabsTrigger>
          </TabsList>
        </Tabs>
      )}

      {mode === "with_seed" && !generationStarted && (
        <>
          {!seedUploaded && (
            <>
              <div
                onClick={() => inputRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
                onDrop={(e) => { e.preventDefault(); e.stopPropagation(); handleFiles(e.dataTransfer.files); }}
                className="border-2 border-dashed border-border rounded-lg p-10 text-center cursor-pointer hover:border-primary/50 hover:bg-accent/50 transition-colors"
              >
                <Upload className="h-8 w-8 text-muted-foreground mx-auto mb-3" />
                <p className="text-sm font-medium text-foreground">{t("newProject.data.dropzone")}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  {taskType === "qa" ? t("newProject.data.limitsQa") : t("newProject.data.limits")}
                </p>
                <input
                  ref={inputRef}
                  type="file"
                  accept={acceptedExtensions.join(",")}
                  className="hidden"
                  onChange={(e) => handleFiles(e.target.files)}
                />
              </div>

              {file && (
                <div className="space-y-2">
                  <div className="flex items-center gap-3 p-2.5 rounded-md bg-secondary/50 border border-border">
                    <div className="text-muted-foreground">{getIcon(file.name)}</div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">{file.name}</p>
                      <p className="text-[10px] text-muted-foreground">{(file.size / 1024).toFixed(1)} KB</p>
                    </div>
                    <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label={t("newProject.data.removeFile")} onClick={removeFile}>
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>

                  <div>
                    <Label className="text-xs">{t("newProject.data.seedName")}</Label>
                    <Input
                      className="mt-1"
                      placeholder={file.name.replace(/\.(jsonl|json|pdf)$/i, "")}
                      value={seedName}
                      onChange={(e) => setSeedName(e.target.value)}
                    />
                  </div>

                  <Button
                    type="button"
                    onClick={handleUpload}
                    disabled={!projectId || uploadSeed.isPending}
                    className="gap-2"
                  >
                    {uploadSeed.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    {t("newProject.data.uploadSeed")}
                  </Button>
                </div>
              )}

              {fileTypeError && (
                <p role="alert" className="text-xs text-destructive">{fileTypeError}</p>
              )}
              {uploadSeed.isError && <ErrorDetail error={toErrorDetail(uploadSeed.error)} />}
            </>
          )}

          {seedUploaded && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm text-foreground">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                {t("newProject.data.seedUploaded")}
              </div>

              {seedWarnings.length > 0 && (
                <div role="status" className="flex items-start gap-2 rounded-md border border-yellow-500/30 bg-yellow-500/5 p-3 text-xs text-yellow-700 dark:text-yellow-400">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  <ul className="space-y-0.5">
                    {seedWarnings.map((w) => <li key={w}>{w}</li>)}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label className="text-xs">{t("newProject.data.samples")}</Label>
                  <Input
                    className="mt-1"
                    type="number"
                    min={1}
                    max={10000}
                    value={numSamples}
                    onChange={(e) => setNumSamples(e.target.value)}
                  />
                </div>
                <div>
                  <Label className="text-xs">{t("newProject.data.holdoutRows")}</Label>
                  <Input
                    className="mt-1"
                    type="number"
                    min={0}
                    max={2000}
                    value={holdoutSize}
                    onChange={(e) => setHoldoutSize(e.target.value)}
                  />
                </div>
                <div>
                  <Label className="text-xs">{t("newProject.data.temperature")}</Label>
                  <Input
                    className="mt-1"
                    type="number"
                    min={0}
                    max={2}
                    step={0.1}
                    value={temperature}
                    onChange={(e) => setTemperature(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <Label className="text-xs">{t("newProject.data.trainingName")}</Label>
                <Input className="mt-1" value={datasetName} onChange={(e) => setDatasetName(e.target.value)} />
              </div>

              {holdoutRequired && (
                <div>
                  <Label className="text-xs">{t("newProject.data.holdoutName")}</Label>
                  <Input className="mt-1" value={holdoutName} onChange={(e) => setHoldoutName(e.target.value)} />
                </div>
              )}

              {pipelineInfoBox}

              <Button type="button" onClick={handleGenerate} disabled={generateDataset.isPending} className="gap-2">
                {generateDataset.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {t("newProject.data.generate")}
              </Button>

              {generateDataset.isError && <ErrorDetail error={toErrorDetail(generateDataset.error)} />}
            </div>
          )}
        </>
      )}

      {mode === "description_only" && !generationStarted && (
        <div className="space-y-4">
          {taskType === "qa" && (
            <p className="text-xs text-muted-foreground rounded-md border border-border bg-secondary/30 p-3">
              {t("sdgNoSeed.qaNote")}
            </p>
          )}

          <div className="rounded-md border border-border bg-secondary/30 p-3">
            <p className="text-xs font-medium text-foreground">{t("sdgNoSeed.usingTaskPrompt")}</p>
            <p className="text-xs text-muted-foreground mt-1 line-clamp-3">{formData.taskPrompt}</p>
          </div>

          {taskType === "classification" && (
            <div>
              <Label className="text-xs">{t("sdgNoSeed.labelsLabel")}</Label>
              <Input
                className="mt-1"
                value={labelsText}
                onChange={(e) => setLabelsText(e.target.value)}
                placeholder="billing, technical, general"
              />
              <p className="text-[10px] text-muted-foreground mt-1">{t("sdgNoSeed.labelsHint")}</p>
              <p className="text-[10px] text-muted-foreground mt-1">{t("sentinel.wizardHint")}</p>
            </div>
          )}

          {taskType === "tool_calling" && (
            <div className="space-y-2">
              <Label htmlFor="sdg-tools-json" className="text-xs">{t("sdgNoSeed.toolsLabel")}</Label>
              <Textarea
                id="sdg-tools-json"
                value={toolsText}
                onChange={(e) => setToolsText(e.target.value)}
                placeholder={toolsPlaceholder}
                className="min-h-36 font-mono text-xs"
              />
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] text-muted-foreground">{t("sdgNoSeed.toolsHint")} {t("sentinel.wizardHint")}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={formatToolsJson}
                  disabled={!toolsText.trim()}
                >
                  {t("sdgNoSeed.formatJson")}
                </Button>
              </div>
              <p className="text-[10px] text-muted-foreground">
                {t("sdgNoSeed.toolsExampleLabel")}{" "}
                <code className="font-mono">{toolsExample}</code>
              </p>
              {(toolsFormatError ?? toolsIssue) && (
                <p role="alert" className="text-xs text-destructive">
                  {toolsFormatError ?? toolsIssue}
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label className="text-xs">{t("newProject.data.samples")}</Label>
              <Input
                className="mt-1"
                type="number"
                min={1}
                max={10000}
                value={numSamples}
                onChange={(e) => setNumSamples(e.target.value)}
              />
            </div>
            <div>
              <Label className="text-xs">{t("newProject.data.holdoutRows")}</Label>
              <Input
                className="mt-1"
                type="number"
                min={0}
                max={2000}
                value={holdoutSize}
                onChange={(e) => setHoldoutSize(e.target.value)}
              />
            </div>
            <div>
              <Label className="text-xs">{t("newProject.data.temperature")}</Label>
              <Input
                className="mt-1"
                type="number"
                min={0}
                max={2}
                step={0.1}
                value={temperature}
                onChange={(e) => setTemperature(e.target.value)}
              />
            </div>
          </div>

          <div>
            <Label className="text-xs">
              {t("sdgNoSeed.datasetNameLabel")} <span className="text-destructive">*</span>
            </Label>
            <Input className="mt-1" value={datasetName} onChange={(e) => setDatasetName(e.target.value)} required />
            <p className="text-[10px] text-muted-foreground mt-1">{t("sdgNoSeed.datasetNameHint")}</p>
          </div>

          {holdoutRequired && (
            <div>
              <Label className="text-xs">
                {t("sdgNoSeed.holdoutNameLabel")} <span className="text-destructive">*</span>
              </Label>
              <Input className="mt-1" value={holdoutName} onChange={(e) => setHoldoutName(e.target.value)} required />
              <p className="text-[10px] text-muted-foreground mt-1">{t("sdgNoSeed.holdoutNameHint")}</p>
            </div>
          )}

          {pipelineInfoBox}

          <Button
            type="button"
            onClick={handleGenerateNoSeed}
            disabled={!canGenerateNoSeed() || generateDataset.isPending}
            className="gap-2"
          >
            {generateDataset.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            {t("sdgNoSeed.generateButton")}
          </Button>

          {!canGenerateNoSeed() && (
            <div role="status" className="rounded-md border border-border bg-secondary/30 p-3 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">{t("sdgNoSeed.missingTitle")}</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {missingNoSeed().map((key) => (
                  <li key={key}>{t(key)}</li>
                ))}
              </ul>
            </div>
          )}

          {generateDataset.isError && <ErrorDetail error={toErrorDetail(generateDataset.error)} />}
        </div>
      )}

      {formData.trainingDatasetId && (
        <div className="rounded-lg border border-border p-4 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-foreground">{t("newProject.data.sdgTitle")}</p>
            <Badge variant={status === "completed" ? "default" : status === "failed" ? "destructive" : "outline"}>
              {t(`status.${status ?? "pending"}`)}
            </Badge>
          </div>
          {!isTerminal(status) && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {mode === "with_seed"
                ? t("newProject.data.generatingSeed")
                : t("sdgNoSeed.generatingFromDescription")}
            </div>
          )}
          {status === "completed" && trainingDataset && (
            <p className="text-xs text-muted-foreground">
              {t("newProject.data.rowsReady").replace("{n}", trainingDataset.num_samples.toLocaleString())}
            </p>
          )}
          {status === "failed" && (
            <>
              <ErrorDetail error={{ detail: trainingDataset?.error_message ?? t("newProject.data.generationFailed") }} />
              <Button type="button" variant="outline" size="sm" className="gap-2" onClick={resetGeneration}>
                <RefreshCw className="h-3.5 w-3.5" /> {t("common.tryAgain")}
              </Button>
            </>
          )}
        </div>
      )}

      {/* Format guide — the sample now comes from the Engine's per-task
          example (GET /api/v1/tasks/{task_type}/example) instead of a
          hard-coded classification snippet. Only relevant to the with_seed
          upload flow (it documents the seed file's expected shape). */}
      {mode === "with_seed" && example && (
        <div className="bg-accent/50 rounded-lg p-4 space-y-2">
          <p className="text-xs font-semibold text-foreground">{t("newProject.data.expectedFormat")}</p>
          <div className="bg-background rounded-md p-3 font-mono text-[11px] text-muted-foreground overflow-x-auto">
            <pre>{JSON.stringify(example, null, 2)}</pre>
          </div>
        </div>
      )}
    </div>
  );
}
