import type { Contract, PlanItemFull } from "@/shared/api/schema";

const yearFromDate = (date: string | null | undefined) => {
  const year = Number(date?.match(/^\d{4}(?=-)/)?.[0]);
  return Number.isInteger(year) && year > 0 ? year : undefined;
};

const isYear = (year: unknown): year is number =>
  typeof year === "number" &&
  Number.isInteger(year) &&
  year > 0 &&
  year <= 9999;

const hasAmount = (value: unknown) =>
  (typeof value === "number" || typeof value === "string") &&
  Math.abs(Number(value)) > 0;

export function getQuarterlyFinanceYears(
  contract: Pick<
    Contract,
    | "contract_date"
    | "planned_delivery_date"
    | "items"
    | "payments"
    | "quarterly_finance"
  >,
  plan: PlanItemFull | undefined,
  purchaseYear: number | null | undefined,
) {
  const planYear = purchaseYear ?? yearFromDate(plan?.num);
  const executionYear = yearFromDate(contract.planned_delivery_date);
  const fundedYears = [
    planYear,
    ...contract.items.map((item) => item.year),
    ...contract.payments.map((payment) => payment.payment_year),
    ...contract.quarterly_finance.flatMap((entry) => {
      if (!entry || typeof entry !== "object" || !("year" in entry)) {
        return [];
      }

      const hasPlan = "planned_cost" in entry && hasAmount(entry.planned_cost);
      const hasActual = "actual_cost" in entry && hasAmount(entry.actual_cost);
      return hasPlan || hasActual ? [entry.year] : [];
    }),
    ...(plan?.economic_details.map((row) => row.year) ?? []),
  ].filter(isYear);

  const start = fundedYears.length
    ? Math.min(...fundedYears)
    : (yearFromDate(contract.contract_date) ??
      executionYear ??
      new Date().getFullYear());
  const end = Math.max(start, executionYear ?? start, ...fundedYears);

  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}
