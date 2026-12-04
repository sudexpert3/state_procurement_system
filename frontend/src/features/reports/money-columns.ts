import type { GeneralMoneyRow } from "@/services/reports";

export type MoneyKey = Exclude<
  keyof GeneralMoneyRow,
  | "functional_class_id"
  | "economic_class_id"
  | "functional_code"
  | "functional_description"
  | "economic_code"
  | "economic_description"
  | "year"
  | "is_calibrated"
>;

export const MONEY_COLUMNS: { key: MoneyKey; label: string }[] = [
  { key: "planned_annual", label: "Плановое назначение на год" },
  {
    key: "prior_years_obligations",
    label: "Принятые обязательства прошлых лет",
  },
  { key: "available_limit", label: "Доступные лимиты" },
  { key: "allocated_limit", label: "Доведённые лимиты" },
  { key: "unassigned_limit", label: "Резерв лимита" },
  { key: "entered_into_plan", label: "Всего внесено в ГПЗ" },
  { key: "entered_into_plan_public", label: "Публикуемые пункты ГПЗ" },
  { key: "entered_into_plan_non_public", label: "Непубликуемые пункты" },
  { key: "committed_obligations", label: "Принято обязательств" },
  { key: "contracts_sum", label: "Сумма договоров" },
  { key: "no_contract_items_sum", label: "Нет реализации ГПЗ" },
  { key: "paid_actual", label: "Фактическая оплата" },
  { key: "unallocated_limit", label: "Остаток незапланированных средств" },
  { key: "remainder_unobligated", label: "Остаток от принятых обязательств" },
  {
    key: "remainder_with_actual",
    label: "Остаток с учётом фактических расходов",
  },
];
