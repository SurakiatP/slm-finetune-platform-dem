import { useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { PageTransition, StaggerContainer, StaggerItem } from "@/components/motion";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ArrowLeft, Ban, Clock, Cpu, Database, Gauge, Layers } from "lucide-react";
import { PipelineSteps } from "@/components/training/PipelineSteps";
import { LossCurveChart, type LossChartPoint } from "@/components/training/LossCurveChart";
import { DiagnosticPanel } from "@/components/training/DiagnosticPanel";
import { EvaluationViewer } from "@/components/training/EvaluationViewer";
import { MetricsTable } from "@/components/training/MetricsTable";
import { HpoTrialsTable } from "@/components/training/HpoTrialsTable";
import { HpoTuningHistory, HpoTuningReport } from "@/components/training/HpoTuningReport";
import { TrainingLog } from "@/components/training/TrainingLog";
import type { PipelineStep, TrainingLogEntry } from "@/data/trainingMockData";
import { getBaseModelLabel } from "@/data/mockData";
import { TrainingMonitorSkeleton } from "@/components/skeletons/TrainingMonitorSkeleton";
import { StatusBadge } from "@/components/engine/StatusBadge";
import { QueueBadge } from "@/components/engine/QueueBadge";
import { ConfirmDialog } from "@/components/engine/ConfirmDialog";
import { EngineEmptyState } from "@/components/engine/EngineEmptyState";
import { useLanguage } from "@/i18n/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import {
  useProject,
  useTrainings,
  useLossHistory,
  useTrainingMetrics,
  useCancelTraining,
  useModels,
} from "@/hooks/queries";
import { useJobProgress } from "@/hooks/useJobProgress";
import { isTerminalStatus, type Training, type MetricPoint } from "@/api/types";
import { formatDuration, formatNumber, shortId, formatTime, formatDateTime } from "@/lib/format";
import { useTaskTypeLabel } from "@/lib/labels";
import { manualConfigSummary } from "@/lib/trainingConfig";
import { cn } from "@/lib/utils";

const clockTime = (iso: string | null | undefined) => formatTime(iso);

/** Builds the terminal-style log feed the original rendered with `TrainingLog`,
 *  from real Engine state (run lifecycle + live WS steps) instead of the mock
 *  `mockTrainingLog` fixture. */
function buildTrainingLog(
  run: Training,
  live: { step: number; steps_total: number; epoch: number; epochs_total: number; train_loss: number | null } | null,
  errorMessage: string | null,
  t: (key: string) => string,
): TrainingLogEntry[] {
  const entries: TrainingLogEntry[] = [
    {
      timestamp: clockTime(run.created_at),
      level: "info",
      message: t(run.mode === "hpo" ? "trainingMonitor.log.queuedHpo" : "trainingMonitor.log.queuedManual").replace("{id}", shortId(run.id)),
    },
    {
      timestamp: clockTime(run.created_at),
      level: "info",
      message: t("trainingMonitor.log.baseModel").replace("{model}", run.base_model).replace("{dataset}", shortId(run.dataset_id)),
    },
  ];
  if (run.started_at) {
    entries.push({ timestamp: clockTime(run.started_at), level: "info", message: t("trainingMonitor.log.started") });
  }
  if (run.mlflow_run_id) {
    entries.push({ timestamp: clockTime(run.started_at), level: "info", message: `MLflow run: ${run.mlflow_run_id}` });
  }
  if (live) {
    entries.push({
      timestamp: clockTime(new Date().toISOString()),
      level: "info",
      message:
        `step ${live.step}/${live.steps_total} · epoch ${live.epoch.toFixed(2)}/${live.epochs_total}` +
        (live.train_loss !== null ? ` · train_loss ${live.train_loss.toFixed(4)}` : ""),
    });
  }
  if (run.best_metric_value !== null) {
    entries.push({
      timestamp: clockTime(run.ended_at ?? run.updated_at),
      level: "info",
      message: t("trainingMonitor.log.bestMetric").replace("{value}", formatNumber(run.best_metric_value)),
    });
  }
  if (run.status === "completed") {
    entries.push({ timestamp: clockTime(run.ended_at), level: "success", message: t("trainingMonitor.log.completed") });
  } else if (run.status === "failed") {
    entries.push({ timestamp: clockTime(run.ended_at), level: "error", message: errorMessage ?? t("trainingMonitor.log.failed") });
  } else if (run.status === "cancelled") {
    entries.push({ timestamp: clockTime(run.ended_at), level: "warning", message: t("trainingMonitor.log.cancelled") });
  }
  return entries;
}

/** Merges MLflow's separate train/eval loss series (from useLossHistory) into
 *  one step-indexed array for the chart — used to backfill when the WS
 *  socket has no history yet (revisits, page reload mid-run). */
function mergeLossHistory(train: MetricPoint[], evalPts: MetricPoint[]): LossChartPoint[] {
  const byStep = new Map<number, LossChartPoint>();
  for (const p of train) byStep.set(p.step, { step: p.step, trainLoss: p.value, valLoss: null });
  for (const p of evalPts) {
    const existing = byStep.get(p.step);
    if (existing) existing.valLoss = p.value;
    else byStep.set(p.step, { step: p.step, trainLoss: null, valLoss: p.value });
  }
  return [...byStep.values()].sort((a, b) => a.step - b.step);
}

export default function TrainingMonitor() {
  const { id: projectId } = useParams<{ id: string }>();
  const { t } = useLanguage();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const taskTypeLabel = useTaskTypeLabel();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);

  const { data: project, isLoading: projectLoading } = useProject(projectId ?? "");

  const { data: trainingsPage, isLoading: trainingsLoading } = useTrainings(
    { project_id: projectId, limit: 50 },
    {
      refetchInterval: (query) => {
        const items = query.state.data?.items ?? [];
        return items.some((tr) => !isTerminalStatus(tr.status)) ? 6000 : false;
      },
    },
  );
  const trainingList = useMemo(() => trainingsPage?.items ?? [], [trainingsPage]);

  // Auto-select the active run, falling back to the most recent one; keeps
  // the current selection if it's still present in a refetched list.
  useEffect(() => {
    if (trainingList.length === 0) return;
    if (selectedId && trainingList.some((tr) => tr.id === selectedId)) return;
    const active = trainingList.find((tr) => !isTerminalStatus(tr.status));
    setSelectedId((active ?? trainingList[0]).id);
  }, [trainingList, selectedId]);

  const selected: Training | null = trainingList.find((tr) => tr.id === selectedId) ?? null;
  const hpoRuns = useMemo(() => trainingList.filter((tr) => tr.mode === "hpo"), [trainingList]);
  const selectedTerminal = selected ? isTerminalStatus(selected.status) : true;

  // REST list is authoritative for status; WS enriches with per-step detail
  // while the run is live. No socket is opened once terminal.
  const progress = useJobProgress(selectedTerminal ? null : (selected?.celery_task_id ?? null), {
    onTerminal: () => {
      void queryClient.invalidateQueries({ queryKey: ["trainings"] });
    },
  });

  // MLflow-backed backfill — only needed when the WS has nothing yet
  // (fresh page load on a run that already has history).
  const { data: storedLoss } = useLossHistory(
    selected?.id ?? "",
    !!selected && !!selected.mlflow_run_id && progress.lossHistory.length === 0,
  );

  const { data: trainingMetrics, isLoading: metricsLoading } = useTrainingMetrics(
    selected?.id ?? "",
    !!selected,
  );

  // Model artifact produced by the selected run — feeds the evaluation tab.
  const { data: projectModels } = useModels(projectId, { limit: 100 });
  const selectedArtifact = (projectModels?.items ?? []).find((m) => m.training_job_id === selectedId) ?? null;

  const lossData: LossChartPoint[] =
    progress.lossHistory.length > 0
      ? progress.lossHistory.map((p) => ({ step: p.step, trainLoss: p.train_loss, valLoss: p.eval_loss }))
      : mergeLossHistory(storedLoss?.train_loss ?? [], storedLoss?.eval_loss ?? []);

  const liveTraining = progress.hpo?.inner_progress ?? progress.training ?? null;
  const latestLoss = lossData[lossData.length - 1];
  const currentTrainLoss = liveTraining?.train_loss ?? latestLoss?.trainLoss ?? null;
  const currentValLoss = liveTraining?.eval_loss ?? latestLoss?.valLoss ?? null;

  // After a run ends there is no live frame (`/jobs/{id}/progress` 404s once
  // the snapshot is gone) — fall back to the stored metrics' last epoch value.
  const storedEpoch = (() => {
    const points = trainingMetrics?.metrics?.epoch;
    return points && points.length > 0 ? points[points.length - 1].value : null;
  })();
  // Epochs/grad_accum the server actually used (it may have resized them for
  // a small dataset — DEF-031), not the dialog's defaults.
  const selectedConfig = selected ? manualConfigSummary(selected) : null;
  const epochProgressLabel = liveTraining
    ? `${liveTraining.epoch.toFixed(1)} / ${liveTraining.epochs_total}`
    : storedEpoch !== null
      ? selectedConfig
        ? `${storedEpoch.toFixed(1)} / ${selectedConfig.epochs}`
        : storedEpoch.toFixed(1)
      : selected?.status === "completed"
        ? t("training.completed")
        : "—";

  const cancelMutation = useCancelTraining();

  if (projectLoading || trainingsLoading) return <TrainingMonitorSkeleton />;

  if (!project) {
    return (
      <div className="text-center py-20">
        <p className="text-muted-foreground">{t("projectDetail.notFound")}</p>
        <Button variant="link" asChild><Link to="/projects">{t("projectDetail.backToProjects")}</Link></Button>
      </div>
    );
  }

  const canCancel = !!selected && (selected.status === "pending" || selected.status === "running");

  const pipelineSteps: PipelineStep[] = selected
    ? [
        {
          id: "dataset",
          label: t("trainingMonitor.step.dataset"),
          description: t("trainingMonitor.step.datasetDesc").replace("{id}", shortId(selected.dataset_id)),
          status: "completed",
        },
        {
          id: "training",
          label: selected.mode === "hpo" ? t("trainingMonitor.step.hpo") : t("trainingMonitor.step.finetune"),
          description:
            selected.mode === "hpo"
              ? t("trainingMonitor.step.hpoDesc")
              : t("trainingMonitor.step.finetuneDesc"),
          status:
            selected.status === "completed"
              ? "completed"
              : selected.status === "failed" || selected.status === "cancelled"
                ? "failed"
                : selected.status === "running"
                  ? "active"
                  : "pending",
          duration: selectedTerminal ? formatDuration(selected.started_at, selected.ended_at) : undefined,
        },
        {
          id: "export",
          label: t("trainingMonitor.step.export"),
          description: t("trainingMonitor.step.exportDesc"),
          // A registered model artifact for this run means export finished,
          // even after the live progress frame is gone (page reload).
          status: progress.completed?.model_artifact_id || selectedArtifact ? "completed" : "pending",
        },
      ]
    : [];

  return (
    <PageTransition>
    <div className="space-y-6 max-w-6xl">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link to={`/projects/${projectId}`} aria-label={t("common.back")}><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <div className="flex-1">
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-bold text-foreground">{project.name}</h1>
            {selected && <StatusBadge status={selected.status} />}
          </div>
          <p className="text-sm text-muted-foreground mt-0.5">{t("training.title")}</p>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">{t("trainingMonitor.runs")}</CardTitle>
        </CardHeader>
        <CardContent>
          {trainingList.length === 0 ? (
            <EngineEmptyState
              icon={Layers}
              title={t("trainingMonitor.noRuns")}
              hint={t("trainingMonitor.noRunsHint")}
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("trainingMonitor.col.mode")}</TableHead>
                  <TableHead>{t("trainingMonitor.col.status")}</TableHead>
                  <TableHead>{t("trainingMonitor.col.baseModel")}</TableHead>
                  <TableHead>{t("trainingMonitor.col.started")}</TableHead>
                  <TableHead>{t("trainingMonitor.col.run")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {trainingList.map((tr) => (
                  <TableRow
                    key={tr.id}
                    onClick={() => setSelectedId(tr.id)}
                    aria-selected={tr.id === selectedId}
                    className={cn("cursor-pointer", tr.id === selectedId && "bg-accent/60 hover:bg-accent/60")}
                  >
                    <TableCell>
                      <Badge variant={tr.mode === "hpo" ? "secondary" : "outline"} className="text-[10px] capitalize">
                        {t(`trainingMonitor.mode.${tr.mode}`)}
                      </Badge>
                    </TableCell>
                    <TableCell><StatusBadge status={tr.status} /></TableCell>
                    <TableCell className="font-mono text-xs">{getBaseModelLabel(tr.base_model)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDateTime(tr.started_at)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {tr.training_name ?? shortId(tr.id)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {selected && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant={selected.mode === "hpo" ? "secondary" : "outline"} className="capitalize">
                {t(`trainingMonitor.mode.${selected.mode}`)}
              </Badge>
              <StatusBadge status={selected.status} />
              <QueueBadge queueState={selected.queue_state} queuePosition={selected.queue_position} />
              {selectedConfig && (
                <span className="text-xs text-muted-foreground">
                  {t("trainingMonitor.configSummary")
                    .replace("{epochs}", String(selectedConfig.epochs))
                    .replace("{gradAccum}", String(selectedConfig.gradAccum))
                    .replace("{batch}", selectedConfig.batchSize != null ? String(selectedConfig.batchSize) : "—")}
                </span>
              )}
            </div>
            {canCancel && (
              <Button variant="destructive" size="sm" onClick={() => setCancelOpen(true)} disabled={cancelMutation.isPending}>
                <Ban className="h-3.5 w-3.5" /> {t("training.cancel")}
              </Button>
            )}
          </div>

          <StaggerContainer className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: t("training.baseModel"), value: getBaseModelLabel(selected.base_model), icon: Cpu },
              { label: t("training.taskType"), value: taskTypeLabel(project.task_type), icon: Database },
              {
                label: t("training.epochProgress"),
                value: epochProgressLabel,
                icon: Gauge,
              },
              { label: t("training.elapsedTime"), value: formatDuration(selected.started_at, selected.ended_at), icon: Clock },
            ].map((s) => (
              <StaggerItem key={s.label}>
                <Card>
                  <CardContent className="p-3.5 flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-accent">
                      <s.icon className="h-4 w-4 text-accent-foreground" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-foreground">{s.value}</p>
                      <p className="text-[10px] text-muted-foreground">{s.label}</p>
                    </div>
                  </CardContent>
                </Card>
              </StaggerItem>
            ))}
          </StaggerContainer>

          {liveTraining && (
            <Card>
              <CardContent className="p-4 space-y-3">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">{t("trainingMonitor.steps")}</span>
                    <span className="font-semibold text-foreground">
                      {liveTraining.step} / {liveTraining.steps_total}
                    </span>
                  </div>
                  <Progress
                    value={liveTraining.steps_total > 0 ? (liveTraining.step / liveTraining.steps_total) * 100 : 0}
                    className="h-2.5"
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">{t("training.epochProgress")}</span>
                    <span className="font-semibold text-foreground">
                      {liveTraining.epoch.toFixed(1)} / {liveTraining.epochs_total}
                    </span>
                  </div>
                  <Progress
                    value={liveTraining.epochs_total > 0 ? (liveTraining.epoch / liveTraining.epochs_total) * 100 : 0}
                    className="h-2.5"
                  />
                </div>
                {progress.hpo && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">{t("trainingMonitor.trials")}</span>
                      <span className="font-semibold text-foreground">
                        {progress.hpo.trial_number + 1} / {progress.hpo.trials_total}
                      </span>
                    </div>
                    <Progress
                      value={
                        progress.hpo.trials_total > 0
                          ? ((progress.hpo.trial_number + 1) / progress.hpo.trials_total) * 100
                          : 0
                      }
                      className="h-2.5"
                    />
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <DiagnosticPanel status={selected.status} errorMessage={progress.failed?.error ?? selected.error_message} />

          <Tabs defaultValue="pipeline">
            <TabsList>
              <TabsTrigger value="pipeline">{t("training.pipeline")}</TabsTrigger>
              <TabsTrigger value="loss">{t("training.lossCurve")}</TabsTrigger>
              <TabsTrigger value="metrics">{t("training.metrics")}</TabsTrigger>
              <TabsTrigger value="logs">{t("training.trainingLog")}</TabsTrigger>
              <TabsTrigger value="evaluation">{t("training.evaluation")}</TabsTrigger>
            </TabsList>

            <TabsContent value="pipeline" className="mt-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">{t("training.trainingPipeline")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <PipelineSteps steps={pipelineSteps} />
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="loss" className="mt-4">
              <Card>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm">{t("training.lossCurve")}</CardTitle>
                    <div className="flex gap-3 text-[10px] text-muted-foreground">
                      <span>{t("trainingMonitor.currentTrainLoss")}: <span className="font-bold text-foreground">{formatNumber(currentTrainLoss)}</span></span>
                      <span>{t("trainingMonitor.currentValLoss")}: <span className="font-bold text-foreground">{formatNumber(currentValLoss)}</span></span>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  {lossData.length > 0 ? (
                    <LossCurveChart data={lossData} />
                  ) : (
                    <p className="py-16 text-center text-sm text-muted-foreground">
                      {t("trainingMonitor.noLoss")}
                    </p>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="metrics" className="mt-4 space-y-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">{t("training.metrics")}</CardTitle>
                </CardHeader>
                <CardContent>
                  {metricsLoading ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">{t("common.loading")}</p>
                  ) : (
                    <MetricsTable metrics={trainingMetrics?.metrics ?? {}} />
                  )}
                </CardContent>
              </Card>

              {selected.mode === "hpo" && trainingMetrics?.hpo_children && (
                <HpoTuningReport run={selected} trials={trainingMetrics.hpo_children} />
              )}

              {hpoRuns.length > 1 && (
                <HpoTuningHistory runs={hpoRuns} selectedId={selectedId} onSelect={setSelectedId} />
              )}

              {selected.mode === "hpo" && trainingMetrics?.hpo_children && (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">{t("training.hpoTrials")}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <HpoTrialsTable trials={trainingMetrics.hpo_children} />
                  </CardContent>
                </Card>
              )}
            </TabsContent>

            <TabsContent value="logs" className="mt-4">
              <Card>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm">{t("training.trainingLog")}</CardTitle>
                    <Badge variant="outline" className="text-[10px]">{t("trainingMonitor.engineDataOnly")}</Badge>
                  </div>
                </CardHeader>
                <CardContent>
                  <TrainingLog
                    active={!selectedTerminal}
                    logs={buildTrainingLog(
                      selected,
                      liveTraining,
                      progress.failed?.error ?? selected.error_message,
                      t,
                    )}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="evaluation" className="mt-4">
              {selectedArtifact ? (
                <EvaluationViewer modelArtifactId={selectedArtifact.id} modelName={selectedArtifact.name} />
              ) : (
                <Card>
                  <CardContent className="py-16 text-center text-sm text-muted-foreground">
                    {t("trainingMonitor.exportFirst")}
                  </CardContent>
                </Card>
              )}
            </TabsContent>
          </Tabs>
        </>
      )}

      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        onConfirm={() => {
          if (!selected) return;
          cancelMutation.mutate(selected.id, {
            onSuccess: () => {
              setCancelOpen(false);
              toast({ title: t("training.cancel") });
            },
            onError: (err) => {
              toast({
                title: t("common.error"),
                description: err instanceof Error ? err.message : String(err),
                variant: "destructive",
              });
            },
          });
        }}
        title={t("training.cancel")}
        description={t("training.cancelConfirm")}
        confirmLabel={t("common.confirm")}
        destructive
        loading={cancelMutation.isPending}
      />
    </div>
    </PageTransition>
  );
}
