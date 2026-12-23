import type { DepartmentArticleLimit } from "@/shared/api/schema";

import { formatByn } from "@/shared/lib/helpers/format-money";

type Props = {
  // Полный список, подходящий под текущие фильтры (не только текущая
  // страница) — отдельный запрос с большим limit, см. department-limits.page.tsx
  // (тот же приём, что в contracts-money-summary.tsx/registry-money-summary.tsx).
  // Статус по умолчанию в фильтрах — "Действующий", поэтому без явных
  // фильтров сумма сама по себе и есть "сумма всех действующих".
  items: DepartmentArticleLimit[] | undefined;
  isLoading: boolean;
};

export const DepartmentLimitsMoneySummary = ({ items, isLoading }: Props) => {
  if (isLoading || !items) {
    return <span className="text-muted-foreground">На сумму: считается…</span>;
  }

  const totals = items.reduce(
    (sum, item) => ({
      amount: sum.amount + Number(item.amount ?? 0),
      plan: sum.plan + Number(item.plan_amount ?? 0),
      paid: sum.paid + Number(item.paid_amount ?? 0),
    }),
    { amount: 0, plan: 0, paid: 0 },
  );

  return (
    <div className="text-muted-foreground flex flex-wrap gap-x-3">
      <span>На сумму: {formatByn(totals.amount)}</span>
      <span>План: {formatByn(totals.plan)}</span>
      <span>Свободный остаток: {formatByn(totals.amount - totals.plan)}</span>
      <span>Оплата: {formatByn(totals.paid)}</span>
    </div>
  );
};
