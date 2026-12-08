import { isTerminalStatus, type JobStatus, type Training } from "@/api/types";

// Terminal statuses ranked by how much they say about the project: a finished
// model outranks a failed attempt, which outranks one the user cancelled.
const TERMINAL_RANK: Partial<Record<JobStatus, number>> = { completed: 0, failed: 1, cancelled: 2 };

/**
 * The training run that best represents a project's state (UAT DEF-030):
 * the latest active run, else the latest completed, then failed, then
 * cancelled. "Just the newest" let a cancelled duplicate hide a run that
 * had already finished.
 */
export function pickRepresentativeTraining(trainings: Training[]): Training | null {
  const newestFirst = [...trainings].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
  const active = newestFirst.find((tr) => !isTerminalStatus(tr.status));
  if (active) return active;
  for (const rank of [0, 1, 2]) {
    const match = newestFirst.find((tr) => TERMINAL_RANK[tr.status] === rank);
    if (match) return match;
  }
  return null;
}
