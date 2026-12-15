import { queryClient } from "@/shared/api/query-client";

export const invalidateContractPayments = () => {
  for (const path of [
    "/api/contracts/",
    "/api/contracts/{id}/",
    "/api/contract_quarterly_finance/",
  ]) {
    void queryClient.invalidateQueries({ queryKey: ["get", path] });
  }
};
