import type { ApiSchemas, InternalEconomicCode } from "@/shared/api/schema";

import { useMemo } from "react";

import { rqClient } from "@/shared/api/instance";
import { flattenInternalCodeLeaves } from "@/shared/lib/helpers/flatten-tree";

type InternalCode = Pick<
  ApiSchemas["InternalEconomicClassifier"],
  "id" | "code" | "name"
>;

export function useInternalEconomicCodes(
  economicClassId: number | null | undefined,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const narrowed = economicClassId != null;
  const query = narrowed
    ? { economic_class: economicClassId, is_active: undefined }
    : {};
  const { data, isLoading, isError, isSuccess } = rqClient.useQuery(
    "get",
    "/api/internal_economic_code/",
    { params: { query } },
    { enabled },
  );
  const codes = useMemo<InternalCode[]>(() => {
    if (!data) return [];
    // С выбранной статьёй API отдаёт плоский список, без неё — дерево.
    return narrowed
      ? data
      : flattenInternalCodeLeaves(data as unknown as InternalEconomicCode[]);
  }, [data, narrowed]);
  return { codes, isLoading, isError, isSuccess };
}
