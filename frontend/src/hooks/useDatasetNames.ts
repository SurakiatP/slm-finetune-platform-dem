import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";

import { getDataset } from "@/api/endpoints/datasets";
import type { Dataset } from "@/api/types";
import { queryKeys } from "@/hooks/queries";

/**
 * id → name for `ids`. Names come from `known` (e.g. the project's dataset
 * list) where possible; the rest — an evaluation set from another project —
 * are fetched individually so tables never fall back to an id (DEF-038).
 */
export function useDatasetNames(ids: string[], known: Dataset[]): Record<string, string> {
  const knownNames = useMemo(() => new Map(known.map((d) => [d.id, d.name])), [known]);
  const missing = useMemo(() => [...new Set(ids)].filter((id) => !knownNames.has(id)), [ids, knownNames]);
  const fetched = useQueries({
    queries: missing.map((id) => ({ queryKey: queryKeys.dataset(id), queryFn: () => getDataset(id), staleTime: 60_000 })),
  });
  const result: Record<string, string> = {};
  for (const id of ids) {
    const name = knownNames.get(id);
    if (name) result[id] = name;
  }
  for (const query of fetched) {
    if (query.data) result[query.data.id] = query.data.name;
  }
  return result;
}
