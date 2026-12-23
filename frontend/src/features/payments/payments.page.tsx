import type { DateRange } from "react-day-picker";
import type { TreasuryPayment } from "@/shared/api/schema";

import { useCallback, useMemo, useState } from "react";

import { keepPreviousData } from "@tanstack/react-query";
import { format } from "date-fns";
import { PlusIcon } from "lucide-react";
import { useSearchParams } from "react-router";

import { hasScopedProcurementAccess, useCurrentUser } from "@/services/auth";
import { PaymentForm } from "@/services/payments";
import { rqClient } from "@/shared/api/instance";
import { queryClient } from "@/shared/api/query-client";
import { DataTable } from "@/shared/components/data-table/data-table";
import { DataTablePagination } from "@/shared/components/data-table/data-table-pagination";
import { useServerPagination } from "@/shared/components/data-table/hooks/use-server-pagination";
import { useServerSearch } from "@/shared/components/data-table/hooks/use-server-search";
import { Button } from "@/shared/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import { useLocalStorageState } from "@/shared/lib/react/use-local-storage-state";

import { usePaymentsDelete } from "./hooks/use-payments-delete";
import { createColumns } from "./columns";
import { PaymentsMoneySummary } from "./payments-money-summary";
import {
  type ClassFilterValue,
  PaymentsToolbar,
  type QuarterFilterValue,
} from "./payments-toolbar";

// Сумма под таблицей считается по ПОЛНОМУ списку, подходящему под текущие
// фильтры, не по текущей странице — тот же приём, что и на "Реестре закупок"
// и "Реестре договоров" (см. contracts.page.tsx/FULL_LIST_LIMIT).
const FULL_LIST_LIMIT = 10000;

// Фильтры страницы (кроме поиска/пагинации, которые уже синхронизированы с
// URL через useServerSearch/useServerPagination) раньше жили только в
// useState — при перезагрузке страницы или переходе на другую страницу и
// обратно (без query-параметров) полностью слетали. Та же схема
// URL→localStorage→дефолт, что уже реализована на "Реестре договоров"
// (contracts.page.tsx) и "Распределении лимитов" (department-limits.page.tsx):
// URL в приоритете (переживает browser back/forward с сохранённой строкой
// запроса), а если его нет — откат на последнее значение из localStorage.
type StoredPaymentsFilters = {
  quarterFilter: QuarterFilterValue;
  yearFilter: number | "all";
  kindFilter: number | "all";
  economicClassFilter: ClassFilterValue;
  functionalClassFilter: ClassFilterValue;
  internalEconomicClassFilter: ClassFilterValue;
  departmentsFilter: number[];
  // Границы периода — строками (yyyy-MM-dd), не Date: localStorage хранит
  // через JSON.stringify/parse, а Date после разбора обратно в объект не
  // восстанавливается (останется строкой) — та же причина, что у
  // effective_date в department-limit-form.tsx. Date-объект для
  // PaymentsToolbar/календаря собирается из этих строк отдельно (см.
  // dateRange ниже).
  dateFrom: string | null;
  dateTo: string | null;
};

// Дефолт "Года" — текущий год (как и было раньше), остальные фильтры —
// "все"/пусто. Функция, а не статическое поле — чтобы не "заморозить" год на
// момент сборки модуля, а брать его при каждом обращении к дефолту (тот же
// приём, что и getDefaultStoredFilters в contracts.page.tsx).
const getDefaultStoredFilters = (): StoredPaymentsFilters => ({
  quarterFilter: "all",
  yearFilter: new Date().getFullYear(),
  kindFilter: "all",
  economicClassFilter: "all",
  functionalClassFilter: "all",
  internalEconomicClassFilter: "all",
  departmentsFilter: [],
  dateFrom: null,
  dateTo: null,
});

const PaymentsPage = () => {
  const { data: user } = useCurrentUser();
  const readOnly = hasScopedProcurementAccess(user);
  const [searchParams, setSearchParams] = useSearchParams();
  const { limit, offset, pagination, onPaginationChange } =
    useServerPagination();
  const { search, debouncedSearch, setSearch } = useServerSearch();

  const [storedFilters, setStoredFilters] =
    useLocalStorageState<StoredPaymentsFilters>(
      "payments-list:filters",
      getDefaultStoredFilters(),
    );

  const quarterParam = searchParams.get("quarter");
  const quarterFilter: QuarterFilterValue =
    (quarterParam as QuarterFilterValue | null) ?? storedFilters.quarterFilter;

  const yearParam = searchParams.get("year");
  const yearFilter: number | "all" =
    yearParam != null
      ? yearParam === "all"
        ? "all"
        : Number(yearParam)
      : (storedFilters.yearFilter ?? new Date().getFullYear());

  const kindParam = searchParams.get("kind");
  const kindFilter: number | "all" =
    kindParam != null
      ? kindParam === "all"
        ? "all"
        : Number(kindParam)
      : storedFilters.kindFilter;

  const economicClassParam = searchParams.get("economic_class");
  const economicClassFilter: ClassFilterValue =
    economicClassParam != null
      ? Number(economicClassParam)
      : storedFilters.economicClassFilter;

  const functionalClassParam = searchParams.get("functional_class");
  const functionalClassFilter: ClassFilterValue =
    functionalClassParam != null
      ? Number(functionalClassParam)
      : storedFilters.functionalClassFilter;

  const internalEconomicClassParam = searchParams.get(
    "internal_economic_class",
  );
  const internalEconomicClassFilter: ClassFilterValue =
    internalEconomicClassParam != null
      ? Number(internalEconomicClassParam)
      : storedFilters.internalEconomicClassFilter;

  const departmentsParam = searchParams.get("departments");
  const departmentsFilter: number[] = departmentsParam
    ? departmentsParam.split(",").map(Number)
    : storedFilters.departmentsFilter;

  const dateFrom = searchParams.get("date_from") ?? storedFilters.dateFrom;
  const dateTo = searchParams.get("date_to") ?? storedFilters.dateTo;

  // PaymentsToolbar/календарь ждут DateRange с Date, а не строки — собираем
  // из dateFrom/dateTo только для отображения.
  const dateRange: DateRange | undefined = useMemo(() => {
    if (!dateFrom && !dateTo) return undefined;
    return {
      from: dateFrom ? new Date(`${dateFrom}T00:00:00`) : undefined,
      to: dateTo ? new Date(`${dateTo}T00:00:00`) : undefined,
    };
  }, [dateFrom, dateTo]);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<TreasuryPayment | null>(null);
  // Клик по строке открывает ту же карточку в режиме просмотра (readOnly) —
  // кнопка "Сохранить" скрыта, поля недоступны для правки; карандаш в
  // колонке "actions" сразу открывает её в режиме редактирования.
  const [viewOnly, setViewOnly] = useState(false);

  const kindOfPaymentQuery = rqClient.useQuery("get", "/api/kind_of_payment/");

  const handleQuarterFilterChange = (value: QuarterFilterValue) => {
    setStoredFilters((prev) => ({ ...prev, quarterFilter: value }));
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (value === "all") params.delete("quarter");
      else params.set("quarter", value);
      params.set("offset", "0");
      return params;
    });
  };

  const handleYearFilterChange = (value: number | "all") => {
    setStoredFilters((prev) => ({ ...prev, yearFilter: value }));
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (value === "all") params.delete("year");
      else params.set("year", String(value));
      params.set("offset", "0");
      return params;
    });
  };

  const handleKindFilterChange = (value: number | "all") => {
    setStoredFilters((prev) => ({ ...prev, kindFilter: value }));
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (value === "all") params.delete("kind");
      else params.set("kind", String(value));
      params.set("offset", "0");
      return params;
    });
  };

  const handleEconomicClassFilterChange = (value: ClassFilterValue) => {
    setStoredFilters((prev) => ({ ...prev, economicClassFilter: value }));
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (value === "all") params.delete("economic_class");
      else params.set("economic_class", String(value));
      params.set("offset", "0");
      return params;
    });
  };

  const handleFunctionalClassFilterChange = (value: ClassFilterValue) => {
    setStoredFilters((prev) => ({ ...prev, functionalClassFilter: value }));
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (value === "all") params.delete("functional_class");
      else params.set("functional_class", String(value));
      params.set("offset", "0");
      return params;
    });
  };

  const handleInternalEconomicClassFilterChange = (value: ClassFilterValue) => {
    setStoredFilters((prev) => ({
      ...prev,
      internalEconomicClassFilter: value,
    }));
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (value === "all") params.delete("internal_economic_class");
      else params.set("internal_economic_class", String(value));
      params.set("offset", "0");
      return params;
    });
  };

  const handleDepartmentsFilterChange = (value: number[]) => {
    setStoredFilters((prev) => ({ ...prev, departmentsFilter: value }));
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (value.length === 0) params.delete("departments");
      else params.set("departments", value.join(","));
      params.set("offset", "0");
      return params;
    });
  };

  const handleDateRangeChange = (value: DateRange | undefined) => {
    const nextFrom = value?.from ? format(value.from, "yyyy-MM-dd") : null;
    const nextTo = value?.to ? format(value.to, "yyyy-MM-dd") : null;
    setStoredFilters((prev) => ({
      ...prev,
      dateFrom: nextFrom,
      dateTo: nextTo,
    }));
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (nextFrom) params.set("date_from", nextFrom);
      else params.delete("date_from");
      if (nextTo) params.set("date_to", nextTo);
      else params.delete("date_to");
      params.set("offset", "0");
      return params;
    });
  };

  // Границы периода включительно (бэкенд добавил 2026-11-18, см.
  // CurrentStatus.md) — формат YYYY-MM-DD, как ожидает DRF DateFilter;
  // dateFrom/dateTo уже строки в этом формате, доп. форматирование не нужно.
  const dateRangeParams = {
    payment_date_after: dateFrom ?? undefined,
    payment_date_before: dateTo ?? undefined,
  };

  const { data, isLoading } = rqClient.useQuery(
    "get",
    "/api/payments/",
    {
      params: {
        query: {
          limit,
          offset,
          search: debouncedSearch || undefined,
          quarter: quarterFilter !== "all" ? quarterFilter : undefined,
          payment_year: yearFilter !== "all" ? yearFilter : undefined,
          kind: kindFilter !== "all" ? kindFilter : undefined,
          economic_class:
            economicClassFilter !== "all" ? economicClassFilter : undefined,
          functional_class:
            functionalClassFilter !== "all" ? functionalClassFilter : undefined,
          internal_economic_class:
            internalEconomicClassFilter !== "all"
              ? internalEconomicClassFilter
              : undefined,
          departments: departmentsFilter.length ? departmentsFilter : undefined,
          ...dateRangeParams,
        },
      },
    },
    { placeholderData: keepPreviousData },
  );

  // Тот же набор условий, но без пагинации — только для суммы снизу.
  // Специально без placeholderData: пока считается новая сумма, старая не
  // должна молча выдаваться за актуальную — PaymentsMoneySummary покажет
  // "считается...".
  const { data: fullFilteredData, isLoading: isSumLoading } = rqClient.useQuery(
    "get",
    "/api/payments/",
    {
      params: {
        query: {
          limit: FULL_LIST_LIMIT,
          search: debouncedSearch || undefined,
          quarter: quarterFilter !== "all" ? quarterFilter : undefined,
          payment_year: yearFilter !== "all" ? yearFilter : undefined,
          kind: kindFilter !== "all" ? kindFilter : undefined,
          economic_class:
            economicClassFilter !== "all" ? economicClassFilter : undefined,
          functional_class:
            functionalClassFilter !== "all" ? functionalClassFilter : undefined,
          internal_economic_class:
            internalEconomicClassFilter !== "all"
              ? internalEconomicClassFilter
              : undefined,
          departments: departmentsFilter.length ? departmentsFilter : undefined,
          ...dateRangeParams,
        },
      },
    },
  );

  const invalidate = useCallback(
    () =>
      queryClient.invalidateQueries({ queryKey: ["get", "/api/payments/"] }),
    [],
  );

  const { handleDelete, deletingId } = usePaymentsDelete(invalidate);

  const handleAdd = () => {
    setEditingItem(null);
    setViewOnly(false);
    setDrawerOpen(true);
  };

  const handleEdit = useCallback((item: TreasuryPayment) => {
    setEditingItem(item);
    setViewOnly(false);
    setDrawerOpen(true);
  }, []);

  const handleView = useCallback((item: TreasuryPayment) => {
    setEditingItem(item);
    setViewOnly(true);
    setDrawerOpen(true);
  }, []);

  const columns = useMemo(
    () =>
      createColumns(handleEdit, handleDelete, deletingId).filter(
        (column) => !readOnly || column.id !== "actions",
      ),
    [handleEdit, handleDelete, deletingId, readOnly],
  );

  return (
    <Card className="max-w-full flex-1 gap-2 bg-transparent ring-0">
      <CardHeader>
        <CardTitle>Платежи</CardTitle>
        <CardDescription>
          Платёжные поручения: по договорам и свободные платежи по статьям
        </CardDescription>
        {!readOnly && (
          <CardAction>
            <Button onClick={handleAdd}>
              <PlusIcon size={16} />
              Новый платёж
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="@container/payments flex min-h-0 flex-1 flex-col">
        <DataTable
          data={data?.results ?? []}
          columns={columns}
          isLoading={isLoading}
          fixedLayout
          cellClassName="px-1.5 wrap-anywhere whitespace-normal"
          headerClassName="h-auto px-1.5 py-2 wrap-anywhere whitespace-normal [&:nth-child(6)]:text-right @max-[52.5rem]/payments:[&:nth-child(4)]:w-26! @max-[52.5rem]/payments:[&:nth-child(5)]:w-24! @max-[56rem]/payments:[&:nth-child(7)]:w-34!"
          getRow={handleView}
          fillAvailableHeight
          actions={() => (
            <div className="py-4">
              <PaymentsToolbar
                search={search}
                onSearchChange={setSearch}
                dateRange={dateRange}
                onDateRangeChange={handleDateRangeChange}
                quarterFilter={quarterFilter}
                onQuarterFilterChange={handleQuarterFilterChange}
                yearFilter={yearFilter}
                onYearFilterChange={handleYearFilterChange}
                kindFilter={kindFilter}
                onKindFilterChange={handleKindFilterChange}
                kindOptions={kindOfPaymentQuery.data ?? []}
                economicClassFilter={economicClassFilter}
                onEconomicClassFilterChange={handleEconomicClassFilterChange}
                functionalClassFilter={functionalClassFilter}
                onFunctionalClassFilterChange={
                  handleFunctionalClassFilterChange
                }
                internalEconomicClassFilter={internalEconomicClassFilter}
                onInternalEconomicClassFilterChange={
                  handleInternalEconomicClassFilterChange
                }
                departmentsFilter={departmentsFilter}
                onDepartmentsFilterChange={handleDepartmentsFilterChange}
              />
            </div>
          )}
          pagination={{
            type: "default",
            manual: {
              pageIndex: pagination.pageIndex,
              pageSize: pagination.pageSize,
              rowCount: data?.count ?? 0,
              onChange: onPaginationChange,
            },
            render: (table) => (
              <DataTablePagination
                table={table}
                summary={
                  <PaymentsMoneySummary
                    items={fullFilteredData?.results}
                    isLoading={isSumLoading}
                  />
                }
              />
            ),
          }}
        />
      </CardContent>

      <PaymentForm
        open={drawerOpen}
        item={editingItem}
        readOnly={viewOnly}
        onClose={() => setDrawerOpen(false)}
        onSuccess={invalidate}
      />
    </Card>
  );
};

export const Component = PaymentsPage;
