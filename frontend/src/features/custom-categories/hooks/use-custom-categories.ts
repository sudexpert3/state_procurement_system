import { useCallback, useMemo, useState } from "react";

import { rqClient } from "@/shared/api/instance";
import { queryClient } from "@/shared/api/query-client";

// `/api/custom_categories/` не поддерживает `search` (справочник короткий) —
// фильтруем на клиенте, без дебаунса, тот же приём, что в
// kind-of-payment/hooks/use-kind-of-payment.ts.
export const useCustomCategories = () => {
  const [search, setSearch] = useState("");

  const query = rqClient.useQuery("get", "/api/custom_categories/", {});

  const data = useMemo(() => {
    const result = query.data ?? [];
    if (!search.trim()) return result;

    const needle = search.trim().toLowerCase();
    return result.filter((item) => item.name.toLowerCase().includes(needle));
  }, [query.data, search]);

  const invalidate = useCallback(
    () =>
      queryClient.invalidateQueries({
        queryKey: ["get", "/api/custom_categories/"],
      }),
    [],
  );

  return {
    search,
    setSearch,
    data,
    isLoading: query.isLoading,
    invalidate,
  };
};
