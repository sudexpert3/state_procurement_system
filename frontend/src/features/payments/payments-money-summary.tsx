import type { TreasuryPayment } from "@/shared/api/schema";

import { formatByn } from "@/shared/lib/helpers/format-money";

type Props = {
  // Полный список платежей, подходящих под текущие фильтры (не только
  // текущая страница) — отдельный запрос с большим limit, см.
  // payments.page.tsx. Пока он не пришёл — показываем "считается...", как
  // и в registry-money-summary.tsx на "Реестре закупок".
  items: TreasuryPayment[] | undefined;
  isLoading: boolean;
};

export const PaymentsMoneySummary = ({ items, isLoading }: Props) => {
  if (isLoading || !items) {
    return <span className="text-muted-foreground">Сумма: считается…</span>;
  }

  // Возврат (восстановление кассового расхода) должен вычитаться, а не
  // складываться — та же нетто-логика ("уплачено минус возвращено"), что в
  // _paid_actual() на бэкенде (см. CurrentStatus.md, запись 2026-11-27).
  const total = items.reduce((sum, item) => {
    const amount = Number(item.amount ?? 0);
    return sum + (item.kind_detail?.is_refund ? -amount : amount);
  }, 0);

  return (
    <span className="text-muted-foreground">Сумма: {formatByn(total)}</span>
  );
};
