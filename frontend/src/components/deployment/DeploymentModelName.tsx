import { useModel } from "@/hooks/queries";
import { modelDisplayName } from "@/components/model/modelNaming";

interface DeploymentModelNameProps {
  artifactId: string | null;
  /** Name resolved from the page's model list, when the artifact is in it. */
  knownName: string | undefined;
  /** Last resort: the deployment's own name. */
  fallback: string;
  trainingNames: Record<string, string>;
}

/** A deployment slot's model name. Artifacts outside the page's model list
 *  are fetched one by one so the slot never shows a bare id (DEF-038). */
export function DeploymentModelName({ artifactId, knownName, fallback, trainingNames }: DeploymentModelNameProps) {
  const { data: artifact } = useModel(artifactId ?? "", { enabled: !!artifactId && !knownName });
  const name = knownName ?? (artifact ? modelDisplayName(artifact, trainingNames) : fallback);
  return <>{name}</>;
}
