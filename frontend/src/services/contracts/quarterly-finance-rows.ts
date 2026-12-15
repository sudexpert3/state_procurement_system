import type { ApiSchemas, Contract, PlanItemFull } from "@/shared/api/schema";

import {
  findPaymentFundingCodes,
  fundingCodeKey,
  getContractFundingCodes,
  getFundingCodes,
} from "./quarterly-finance-codes";

type Finance = ApiSchemas["ContractQuarterlyFinance"];
type Quarter = Finance["quarter"];

const quarters: Quarter[] = ["Q1", "Q2", "Q3", "Q4"];
const codeOrder = new Intl.Collator("ru-BY", { numeric: true });

const cents = (value: string | undefined) =>
  Math.round(Number(value ?? 0) * 100);
const noCodes = getFundingCodes();
const noCodeKey = fundingCodeKey(noCodes);

function getQuarterlyFinanceRows(
  contract: Contract,
  plan: PlanItemFull | undefined,
  entries: Finance[],
  year: number,
  quarter: Quarter,
) {
  const payments = contract.payments.filter(
    (payment) => payment.payment_year === year,
  );
  const specification = new Map(
    contract.items.map((item) => [item.id, getFundingCodes(item)]),
  );
  const pairs = new Map(
    getContractFundingCodes(contract, plan, year).map((codes) => [
      fundingCodeKey(codes),
      codes,
    ]),
  );
  for (const entry of entries) {
    const codes =
      specification.get(entry.contract_item ?? 0) ?? getFundingCodes(entry);
    if (codes.economic || codes.internal)
      pairs.set(fundingCodeKey(codes), codes);
  }
  for (const payment of payments) {
    const codes = getFundingCodes(payment);
    if (codes.economic && codes.internal)
      pairs.set(fundingCodeKey(codes), codes);
  }

  const actualByCode = new Map<string, number>();
  const eligibleCodes = [...pairs.values()];
  for (const payment of payments.filter((item) => item.quarter === quarter)) {
    const economic =
      payment.economic_class ?? payment.economic_class_detail?.id;
    const internal =
      payment.internal_economic_class ??
      payment.internal_economic_class_detail?.id;
    const codes = findPaymentFundingCodes(eligibleCodes, economic, internal);
    const key = codes ? fundingCodeKey(codes) : noCodeKey;
    const amount =
      cents(payment.amount) * (payment.kind_detail?.is_refund ? -1 : 1);
    actualByCode.set(key, (actualByCode.get(key) ?? 0) + amount);
  }

  const periodEntries = entries.filter((entry) => entry.quarter === quarter);
  const importedPlans = new Map<string, Finance[]>();
  const manualPlans = new Map<string, Finance>();
  for (const entry of periodEntries) {
    if (entry.contract_item == null) {
      manualPlans.set(fundingCodeKey(getFundingCodes(entry)), entry);
    } else {
      const key = fundingCodeKey(
        specification.get(entry.contract_item) ?? noCodes,
      );
      importedPlans.set(key, [...(importedPlans.get(key) ?? []), entry]);
    }
  }
  const legacyPlan = manualPlans.get(noCodeKey);
  if (
    !pairs.size ||
    actualByCode.has(noCodeKey) ||
    cents(legacyPlan?.planned_cost) ||
    importedPlans.has(noCodeKey)
  ) {
    pairs.set(noCodeKey, noCodes);
  }

  return [...pairs.entries()].map(([key, codes]) => {
    const imported = importedPlans.get(key) ?? [];
    const saved = manualPlans.get(key);
    const planned = saved
      ? cents(saved.planned_cost)
      : imported.reduce((total, entry) => total + cents(entry.planned_cost), 0);
    const hasPlan = !!saved || imported.length > 0;
    return {
      key,
      quarter,
      codes,
      saved,
      imported,
      planned,
      hasPlan,
      actual: actualByCode.get(key) ?? 0,
      unassigned: key === noCodeKey && eligibleCodes.length > 0,
    };
  });
}

export function getQuarterlyFinanceGroups(
  contract: Contract,
  plan: PlanItemFull | undefined,
  entries: Finance[],
  year: number,
) {
  type Row = ReturnType<typeof getQuarterlyFinanceRows>[number];
  const groups = new Map<
    string,
    {
      key: string;
      codes: Row["codes"];
      rows: Row[];
      planned: number;
      actual: number;
    }
  >();

  for (const quarter of quarters) {
    for (const row of getQuarterlyFinanceRows(
      contract,
      plan,
      entries,
      year,
      quarter,
    )) {
      let group = groups.get(row.key);
      if (!group) {
        group = {
          key: row.key,
          codes: row.codes,
          rows: [],
          planned: 0,
          actual: 0,
        };
        groups.set(row.key, group);
      }
      group.rows.push(row);
      group.planned += row.planned;
      group.actual += row.actual;
    }
  }

  return [...groups.values()].sort(
    (first, second) =>
      Number(first.key === noCodeKey) - Number(second.key === noCodeKey) ||
      codeOrder.compare(
        first.codes.economic?.code_api ?? "",
        second.codes.economic?.code_api ?? "",
      ) ||
      codeOrder.compare(
        first.codes.internal?.code ?? "",
        second.codes.internal?.code ?? "",
      ),
  );
}
