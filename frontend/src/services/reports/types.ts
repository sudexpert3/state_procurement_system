// Эндпоинты /api/reports/* — обычные APIView без serializer_class, drf-spectacular
// не генерирует для них ни параметров запроса, ни формы ответа (см.
// doc/frontend_handoff.md, раздел 8: «у новых APIView те же unable to guess
// serializer предупреждения»). Формы ниже заданы руками по текстовому описанию
// бэкенд-агента, а не из generated.ts — поэтому запросы идут через обычный fetch,
// а не через типизированный rqClient (см. ./api.ts).

export type GeneralMoneyRow = {
  functional_class_id: number;
  economic_class_id: number;
  functional_code: string;
  functional_description: string;
  economic_code: string;
  economic_description: string;
  year: number;
  planned_annual: number;
  prior_years_obligations: number;
  available_limit: number;
  allocated_limit: number;
  is_calibrated: boolean;
  unassigned_limit: number;
  entered_into_plan: number;
  // Разбивка entered_into_plan по PlanItem.is_public (добавлено 2026-11-27
  // по запросу пользователя) — entered_into_plan_public + _non_public ==
  // entered_into_plan.
  entered_into_plan_public: number;
  entered_into_plan_non_public: number;
  committed_obligations: number;
  // Компоненты нового (более широкого) committed_obligations — добавлены
  // 2026-11-27 отдельными столбцами (см. general_money_report.py):
  // "Сумма договоров" (старая формула committed_obligations) и "Нет
  // реализации ГПЗ" (BudgetCosts позиций плана без ни одного ContractItem).
  contracts_sum: number;
  no_contract_items_sum: number;
  paid_actual: number;
  unallocated_limit: number;
  remainder_unobligated: number;
  remainder_with_actual: number;
};

export type BudgetExecutionRow = {
  department_id: number;
  department: string;
  year: number;
  quarter: string | null;
  internal_economic_class_id: number;
  internal_economic_class_code: string;
  internal_economic_class_name: string;
  allocated: number;
  committed_obligations: number;
  paid: number;
  remainder: number;
};
