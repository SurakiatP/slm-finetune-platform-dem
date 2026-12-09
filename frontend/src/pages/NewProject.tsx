import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ArrowLeft, ArrowRight, Check, Sparkles, Loader2 } from "lucide-react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { TaskPromptStep } from "@/components/new-project/TaskPromptStep";
import { TaskSelectionStep } from "@/components/new-project/TaskSelectionStep";
import { DataUploadStep } from "@/components/new-project/DataUploadStep";
import { ModelSelectionStep } from "@/components/new-project/ModelSelectionStep";
import { ErrorDetail } from "@/components/engine/ErrorDetail";
import { ApiError } from "@/api/client";
import { useCreateProject, useStartTraining } from "@/hooks/queries";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import type { JobStatus, Project, TaskType } from "@/api/types";
import { useLanguage } from "@/i18n/LanguageContext";
import { suggestTrainingName } from "@/components/model/modelNaming";
import { useToast } from "@/hooks/use-toast";

export interface ProjectFormData {
  projectName: string;
  taskPrompt: string;
  taskType: TaskType | null;
  baseModel: string | null;
  maxSeqLength: number | null;
  /** Set once the seed file has been uploaded via useUploadSeedDataset. */
  seedDatasetId: string | null;
  /** The dataset actually used for training — the SDG job's target dataset,
   *  produced via useGenerateDataset in with_seed mode. */
  trainingDatasetId: string | null;
  trainingDatasetStatus: JobStatus | null;
  /** The template's ready-made train split, when the project came from a
   *  template — DataUploadStep offers it instead of the upload form. */
  templateDataset: { id: string; numSamples: number | null } | null;
}

const initialFormData: ProjectFormData = {
  projectName: "",
  taskPrompt: "",
  taskType: null,
  baseModel: null,
  maxSeqLength: null,
  seedDatasetId: null,
  trainingDatasetId: null,
  trainingDatasetStatus: null,
  templateDataset: null,
};

/** The template's train split from a ProjectResponse, if any (DEF-028). */
function templateTrainDataset(project: Project): ProjectFormData["templateDataset"] {
  const snapshot = project.template_snapshot;
  const id = snapshot?.train_dataset_id;
  if (typeof id !== "string" || !id) return null;
  const count = snapshot?.train_sample_count;
  return { id, numSamples: typeof count === "number" ? count : null };
}

/** Normalizes a caught error into the ApiErrorLike shape ErrorDetail expects. */
export function toErrorDetail(err: unknown): { detail: string; code?: string | null; reason?: string | null } {
  if (err instanceof ApiError) {
    const reason = err.extra?.reason;
    return { detail: err.message, code: err.code, reason: typeof reason === "string" ? reason : null };
  }
  return { detail: err instanceof Error ? err.message : String(err) };
}

export default function NewProject() {
  const location = useLocation();
  const templateState = (location.state as { template?: { id: string; version: string; name: string; taskType: TaskType; prompt: string; baseModel?: string; epochs?: number; learningRate?: number } } | undefined)?.template;

  const [currentStep, setCurrentStep] = useState(0);
  const [formData, setFormData] = useState<ProjectFormData>(() => {
    if (templateState) {
      return {
        ...initialFormData,
        projectName: templateState.name,
        taskPrompt: templateState.prompt,
        taskType: templateState.taskType,
        baseModel: templateState.baseModel ?? null,
      };
    }
    return initialFormData;
  });
  const [engineProject, setEngineProject] = useState<Project | null>(null);
  const [projectError, setProjectError] = useState<ReturnType<typeof toErrorDetail> | null>(null);
  const [launchError, setLaunchError] = useState<ReturnType<typeof toErrorDetail> | null>(null);
  // One Idempotency-Key per project-creation request: a retry of the same
  // request reuses it, a changed task type (= a new project) gets a new one.
  const [createKey, setCreateKey] = useState(() => crypto.randomUUID());
  const { t } = useLanguage();
  const { toast } = useToast();
  const navigate = useNavigate();

  const createProjectMutation = useCreateProject();
  const startTrainingMutation = useStartTraining();
  const launch = useSingleFlight();
  const launching = launch.busy;

  const updateForm = (partial: Partial<ProjectFormData>) => {
    setFormData((prev) => {
      const next = { ...prev, ...partial };
      // Task type is immutable on the Engine project once created — if it
      // changes, every downstream selection (project, datasets, model) is
      // invalidated so the next "Next" click creates a fresh project.
      if (partial.taskType !== undefined && partial.taskType !== prev.taskType) {
        next.seedDatasetId = null;
        next.trainingDatasetId = null;
        next.trainingDatasetStatus = null;
        next.templateDataset = null;
        next.baseModel = null;
        next.maxSeqLength = null;
      }
      return next;
    });
    if (partial.taskType !== undefined && partial.taskType !== formData.taskType) {
      setCreateKey(crypto.randomUUID());
    }
    if (partial.taskType !== undefined) {
      setEngineProject(null);
      setProjectError(null);
    }
  };

  const steps = [
    { id: "prompt", label: t("newProject.taskPrompt") },
    { id: "task", label: t("newProject.taskType") },
    { id: "data", label: t("newProject.uploadData") },
    { id: "model", label: t("newProject.baseModel") },
  ];

  const canProceed = () => {
    switch (currentStep) {
      case 0:
        return formData.taskPrompt.trim().length > 10;
      case 1:
        return formData.taskType !== null;
      case 2:
        return formData.trainingDatasetId !== null && formData.trainingDatasetStatus === "completed";
      case 3:
        return formData.baseModel !== null;
      default:
        return false;
    }
  };

  const isLastStep = currentStep === steps.length - 1;

  // Explains a disabled Next/Launch button instead of leaving it silently greyed out.
  const blockedHintKeys = [
    "newProject.blocked.prompt",
    "newProject.blocked.taskType",
    "newProject.blocked.dataset",
    "newProject.blocked.baseModel",
  ];
  const blockedHint = canProceed() ? null : blockedHintKeys[currentStep] ?? null;

  const handleNext = async () => {
    // Leaving the task-selection step is what actually creates the Engine
    // project — it's the first point we have every field ProjectCreate needs.
    if (currentStep === 1 && !engineProject) {
      setProjectError(null);
      try {
        const created = await createProjectMutation.mutateAsync({ idempotencyKey: createKey, body: {
          name: formData.projectName.trim() || formData.taskPrompt.slice(0, 60) || "Untitled Project",
          description: formData.taskPrompt,
          task_type: formData.taskType!,
          template_id: templateState?.id,
          template_version: templateState?.version,
          template_overrides: templateState ? {
            base_model: formData.baseModel,
            system_prompt: formData.taskPrompt,
            epochs: templateState.epochs,
            learning_rate: templateState.learningRate,
          } : undefined,
        } });
        setEngineProject(created);
        const templateDataset = templateTrainDataset(created);
        if (templateDataset) {
          updateForm({ templateDataset, trainingDatasetId: templateDataset.id, trainingDatasetStatus: "completed" });
        }
      } catch (e) {
        setProjectError(toErrorDetail(e));
        return;
      }
    }
    setCurrentStep((s) => s + 1);
  };

  const handleLaunch = async () => {
    if (!engineProject || !formData.trainingDatasetId || !formData.baseModel) return;
    const body = {
      project_id: engineProject.id,
      dataset_id: formData.trainingDatasetId,
      base_model: formData.baseModel,
      training_name: suggestTrainingName(engineProject.name),
      mode: "manual" as const,
      manual_config: formData.maxSeqLength ? { max_seq_length: formData.maxSeqLength } : undefined,
    };

    try {
      const started = await launch.run((idempotencyKey) => {
        setLaunchError(null);
        return startTrainingMutation.mutateAsync({ body, idempotencyKey });
      });
      if (!started) return;
      toast({ title: t("newProject.launched"), description: engineProject.name });
      navigate(`/projects/${engineProject.id}`);
    } catch (e) {
      const detail = toErrorDetail(e);
      setLaunchError(detail);
      toast({ title: t("newProject.launchFailed"), description: detail.detail, variant: "destructive" });
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild>
            <Link to="/projects" aria-label={t("common.back")}><ArrowLeft className="h-4 w-4" /></Link>
          </Button>
          <div>
            <h1 className="text-xl font-bold text-foreground">{t("newProject.title")}</h1>
            <p className="text-sm text-muted-foreground">{t("newProject.subtitle")}</p>
          </div>
        </div>
        {templateState && (
          <div className="flex items-center gap-1.5 text-xs bg-primary/10 text-primary px-3 py-1.5 rounded-full border border-primary/20">
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span className="font-medium">Template: {templateState.name}</span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1">
        {steps.map((step, i) => (
          <div key={step.id} className="flex items-center flex-1">
            <button
              onClick={() => i <= currentStep && setCurrentStep(i)}
              className={`flex items-center gap-2 text-xs font-medium px-3 py-2 rounded-md transition-colors w-full ${
                i === currentStep
                  ? "bg-primary text-primary-foreground"
                  : i < currentStep
                  ? "bg-accent text-accent-foreground cursor-pointer"
                  : "bg-secondary text-muted-foreground"
              }`}
            >
              <span className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold border border-current/30 shrink-0">
                {i < currentStep ? <Check className="h-3 w-3" /> : i + 1}
              </span>
              <span className="hidden sm:inline truncate">{step.label}</span>
            </button>
            {i < steps.length - 1 && <div className="w-2 shrink-0" />}
          </div>
        ))}
      </div>

      <Card>
        <CardContent className="p-6">
          {currentStep === 0 && <TaskPromptStep formData={formData} updateForm={updateForm} />}
          {currentStep === 1 && <TaskSelectionStep formData={formData} updateForm={updateForm} />}
          {currentStep === 2 && (
            <DataUploadStep formData={formData} updateForm={updateForm} projectId={engineProject?.id ?? null} />
          )}
          {currentStep === 3 && <ModelSelectionStep formData={formData} updateForm={updateForm} />}
        </CardContent>
      </Card>

      {engineProject && currentStep >= 2 && (
        <p role="status" className="rounded-md border border-border bg-secondary/30 px-3 py-2 text-xs text-muted-foreground">
          {t("newProject.draftNotice").replace("{name}", engineProject.name)}{" "}
          <Link className="font-medium text-primary underline" to={`/projects/${engineProject.id}`}>
            {t("newProject.draftResume")}
          </Link>
        </p>
      )}

      {currentStep === 1 && projectError && <ErrorDetail error={projectError} />}
      {isLastStep && launchError && <ErrorDetail error={launchError} />}

      {blockedHint && (
        <p role="status" className="text-right text-xs text-muted-foreground">{t(blockedHint)}</p>
      )}

      <div className="flex justify-between">
        <Button
          variant="outline"
          onClick={() => setCurrentStep((s) => s - 1)}
          disabled={currentStep === 0 || launching}
          className="gap-2"
        >
          <ArrowLeft className="h-4 w-4" /> {t("common.back")}
        </Button>
        {!isLastStep ? (
          <Button onClick={handleNext} disabled={!canProceed() || createProjectMutation.isPending} className="gap-2">
            {createProjectMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t("common.next")} <ArrowRight className="h-4 w-4" />
          </Button>
        ) : (
          <Button
            className="gap-2"
            onClick={handleLaunch}
            disabled={launching || !canProceed()}
            aria-label={t("newProject.launchTraining")}
          >
            {launching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {t("newProject.launchTraining")}
          </Button>
        )}
      </div>
    </div>
  );
}
