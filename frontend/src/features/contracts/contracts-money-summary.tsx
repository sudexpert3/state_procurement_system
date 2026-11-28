import type { Contract } from "@/shared/api/schema";
import type { ClassFilterValue, YearFilterValue } from "./contracts-toolbar";

import { formatByn } from "@/shared/lib/helpers/format-money";

type Props = {
  // Полный список договоров, подходящих под текущие поиск/фильтры (не
  // только текущая страница) — отдельный запрос с большим limit, см.
  // contracts.page.tsx. Пока он не пришёл — показываем "считается...", как
  // и в registry-money-summary.tsx на "Реестре закупок".
  items: Contract[] | undefined;
  isLoading: boolean;
  // Фильтр по году позиции спецификации (`ContractItem.year`) — тот же
  // единый механизм CombinedRelationFilterSetMixin на бэке (строка должна
  // подходить под год И под остальные активные фильтры одновременно).
  yearFilter: YearFilterValue;
  // Фильтры по статье/параграфу/внутреннему коду ЭКР — бэкенд отбирает
  // ДОГОВОР, если хотя бы одна строка его спецификации (ContractItem)
  // подходит под фильтр (см. CombinedRelationFilterSetMixin,
  // backend/procurement/filters.py). Если такой фильтр активен, суммировать
  // нужно не total_cost договора целиком, а contract_cost только тех строк,
  // что реально попадают под фильтр — иначе в сумму попадает и стоимость
  // других статей/параграфов того же договора (баг, см. CurrentStatus.md,
  // запись 2026-11-27).
  economicClassFilter: ClassFilterValue;
  functionalClassFilter: ClassFilterValue;
  internalEconomicClassFilter: ClassFilterValue;
};

export const ContractsMoneySummary = ({
  items,
  isLoading,
  yearFilter,
  economicClassFilter,
  functionalClassFilter,
  internalEconomicClassFilter,
}: Props) => {
  if (isLoading || !items) {
    return <span className="text-muted-foreground">Сумма: считается…</span>;
  }

  const hasLineFilter =
    yearFilter !== "all" ||
    economicClassFilter !== "all" ||
    functionalClassFilter !== "all" ||
    internalEconomicClassFilter !== "all";

  // Строка спецификации, чей `plan_share`/`budget_cost` уже заархивирован
  // (заменён новой версией при перераспределении лимитов), не должна
  // учитываться в поэлементной сумме — иначе сумма разойдётся с "Общие
  // деньги" (`committed_obligations` считает строго ACTIVE-строки), см.
  // CurrentStatus.md, запись 2026-11-27 ("сверка «Общие деньги»..."). При
  // полном подсчёте по total_cost (без активных фильтров) эта проверка не
  // нужна — total_cost уже посчитан бэкендом по всему договору.
  const total = !hasLineFilter
    ? items.reduce((sum, item) => sum + Number(item.total_cost), 0)
    : items.reduce(
        (sum, contract) =>
          sum +
          contract.items
            .filter(
              (item) =>
                item.is_active_budget_line &&
                (yearFilter === "all" || item.year === yearFilter) &&
                (economicClassFilter === "all" ||
                  item.economic_class_detail.id === economicClassFilter) &&
                (functionalClassFilter === "all" ||
                  item.functional_class_detail.id === functionalClassFilter) &&
                (internalEconomicClassFilter === "all" ||
                  item.internal_economic_class_detail.id ===
                    internalEconomicClassFilter),
            )
            .reduce((itemSum, item) => itemSum + Number(item.contract_cost), 0),
        0,
      );

  return (
    <span className="text-muted-foreground">Сумма: {formatByn(total)}</span>
  );
};
