import type { Contract, PlanItemFull } from "@/shared/api/schema";

export const quarterlyCodeLabels = {
  economic: "Экономический код",
  internal: "Код ЭКР внутренний",
};

type EconomicLine = {
  economic_class_detail?: { id: number; code_api: string } | null;
  internal_economic_class_detail?: {
    id: number;
    code: string;
    name?: string;
  } | null;
};

export function getFundingCodes(line?: EconomicLine) {
  return {
    economic: line?.economic_class_detail ?? null,
    internal: line?.internal_economic_class_detail ?? null,
  };
}

export type FundingCodes = ReturnType<typeof getFundingCodes>;

export const fundingCodeKey = ({ economic, internal }: FundingCodes) =>
  `${economic?.id ?? ""}:${internal?.id ?? ""}`;

export function getContractFundingCodes(
  contract: Contract,
  plan: PlanItemFull | undefined,
  year?: number,
) {
  const specification =
    year == null
      ? contract.items
      : contract.items.filter((item) => item.year === year);
  const funding =
    year == null
      ? []
      : (plan?.economic_details.filter((item) => item.year === year) ?? []);
  const source = specification.length ? specification : funding;
  const codes = source
    .map(getFundingCodes)
    .filter(({ economic, internal }) => economic || internal);
  return [
    ...new Map(codes.map((pair) => [fundingCodeKey(pair), pair])).values(),
  ];
}

export function findPaymentFundingCodes(
  pairs: FundingCodes[],
  economicId: number | null | undefined,
  internalId: number | null | undefined,
) {
  const matches = pairs.filter(
    ({ economic, internal }) =>
      (economicId == null || economic?.id === economicId) &&
      (internalId == null || internal?.id === internalId),
  );
  return matches.length === 1 ? matches[0] : undefined;
}
