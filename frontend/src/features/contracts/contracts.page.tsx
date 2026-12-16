import type { Contract } from "@/shared/api/schema";

import { useMemo, useState } from "react";

import { keepPreviousData } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { useSearchParams } from "react-router";

import { useCurrentUser } from "@/services/auth";
import { ContractForm } from "@/services/contracts";
import { rqClient } from "@/shared/api/instance";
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
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/shared/components/ui/drawer";
import { useLocalStorageState } from "@/shared/lib/react/use-local-storage-state";

import { createColumns } from "./columns";
import { ContractDetail } from "./contract-detail";
import { ContractsMoneySummary } from "./contracts-money-summary";
import {
  type ClassFilterValue,
  ContractsToolbar,
  type DepartmentFilterValue,
  type ExpiringWithinDaysFilterValue,
  type HasPaymentsFilterValue,
  type YearFilterValue,
} from "./contracts-toolbar";

// Сумма под таблицей считается по ПОЛНОМУ списку, подходящему под текущие
// фильтры, не по текущей странице — отдельный запрос с большим limit без
// среза по страницам, тот же приём, что и на "Реестре закупок" (см.
// plans-items.page.tsx/FULL_YEAR_LIMIT).
const FULL_LIST_LIMIT = 10000;

// Фильтры страницы (кроме поиска/пагинации, которые уже синхронизированы с
// URL через useServerSearch/useServerPagination) раньше жили только в
// useState — при перезагрузке страницы или переходе на карточку договора и
// обратно (без query-параметров) полностью слетали. Теперь — та же схема
// URL→localStorage→дефолт, что уже реализована на "Реестре закупок" (см.
// plans-items.page.tsx): URL в приоритете (переживает browser back/forward с
// сохранённой строкой запроса), а если его нет — откат на последнее значение
// из localStorage.
type StoredContractsFilters = {
  yearFilter: YearFilterValue;
  hasPaymentsFilter: HasPaymentsFilterValue;
  expiringFilter: ExpiringWithinDaysFilterValue;
  departmentFilter: DepartmentFilterValue;
  economicClassFilter: ClassFilterValue;
  functionalClassFilter: ClassFilterValue;
  internalEconomicClassFilter: ClassFilterValue;
};

// В отличие от остальных фильтров страницы дефолт "Года" — НЕ "all", а
// текущий год (запрос пользователя: "селект года, по умолчанию — текущий").
// Вычисляется функцией (а не статическим полем в объекте), чтобы не
// "заморозить" год на момент сборки модуля, а брать его при каждом обращении
// к дефолту (тот же приём, что и new Date().getFullYear() в
// general-money-tab.tsx).
const getDefaultStoredFilters = (): StoredContractsFilters => ({
  yearFilter: new Date().getFullYear(),
  hasPaymentsFilter: "all",
  expiringFilter: "all",
  departmentFilter: "all",
  economicClassFilter: "all",
  functionalClassFilter: "all",
  internalEconomicClassFilter: "all",
});

const ContractsPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { limit, offset, pagination, onPaginationChange } =
    useServerPagination();
  const { search, debouncedSearch, setSearch } = useServerSearch();

  const [storedFilters, setStoredFilters] =
    useLocalStorageState<StoredContractsFilters>(
      "contracts-list:filters",
      getDefaultStoredFilters(),
    );

  const yearParam = searchParams.get("year");
  // storedFilters.yearFilter может быть undefined у пользователей, которые
  // уже сохранили contracts-list:filters в localStorage ДО появления этого
  // поля — откат на текущий год, тот же приём, что у statusCategoryFilter на
  // "Реестре закупок" (plans-items.page.tsx).
  const yearFilter: YearFilterValue =
    yearParam != null
      ? Number(yearParam)
      : (storedFilters.yearFilter ?? new Date().getFullYear());

  const hasPaymentsParam = searchParams.get("has_payments");
  const hasPaymentsFilter: HasPaymentsFilterValue =
    (hasPaymentsParam as HasPaymentsFilterValue | null) ??
    storedFilters.hasPaymentsFilter;

  const expiringParam = searchParams.get("expiring_within_days");
  const expiringFilter: ExpiringWithinDaysFilterValue =
    (expiringParam as ExpiringWithinDaysFilterValue | null) ??
    storedFilters.expiringFilter;

  const departmentParam = searchParams.get("department");
  const departmentFilter: DepartmentFilterValue =
    departmentParam != null
      ? Number(departmentParam)
      : storedFilters.departmentFilter;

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

  const handleYearFilterChange = (value: YearFilterValue) => {
    setStoredFilters((prev) => ({ ...prev, yearFilter: value }));
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (value === "all") {
        params.delete("year");
      } else {
        params.set("year", String(value));
      }
      params.set("offset", "0");
      return params;
    });
  };

  const handleHasPaymentsFilterChange = (value: HasPaymentsFilterValue) => {
    setStoredFilters((prev) => ({ ...prev, hasPaymentsFilter: value }));
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (value === "all") {
        params.delete("has_payments");
      } else {
        params.set("has_payments", value);
      }
      params.set("offset", "0");
      return params;
    });
  };

  const handleExpiringFilterChange = (value: ExpiringWithinDaysFilterValue) => {
    setStoredFilters((prev) => ({ ...prev, expiringFilter: value }));
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (value === "all") {
        params.delete("expiring_within_days");
      } else {
        params.set("expiring_within_days", value);
      }
      params.set("offset", "0");
      return params;
    });
  };

  const handleDepartmentFilterChange = (value: DepartmentFilterValue) => {
    setStoredFilters((prev) => ({ ...prev, departmentFilter: value }));
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (value === "all") {
        params.delete("department");
      } else {
        params.set("department", String(value));
      }
      params.set("offset", "0");
      return params;
    });
  };

  const handleEconomicClassFilterChange = (value: ClassFilterValue) => {
    setStoredFilters((prev) => ({ ...prev, economicClassFilter: value }));
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (value === "all") {
        params.delete("economic_class");
      } else {
        params.set("economic_class", String(value));
      }
      params.set("offset", "0");
      return params;
    });
  };

  const handleFunctionalClassFilterChange = (value: ClassFilterValue) => {
    setStoredFilters((prev) => ({ ...prev, functionalClassFilter: value }));
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (value === "all") {
        params.delete("functional_class");
      } else {
        params.set("functional_class", String(value));
      }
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
      if (value === "all") {
        params.delete("internal_economic_class");
      } else {
        params.set("internal_economic_class", String(value));
      }
      params.set("offset", "0");
      return params;
    });
  };

  const [selected, setSelected] = useState<Contract | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  // Редактирование/создание записи договора — доступно только этим двум
  // ролям (capability edit_contracts на бэке, см. core/choices.py и
  // CurrentStatus.md). Тот же принцип проверки, что и в info-tab.tsx/
  // contract-detail-body.tsx.
  const { data: currentUser } = useCurrentUser();
  const canEdit =
    currentUser?.role === "ADMIN_MAIN" || currentUser?.role === "FINANCIER";

  const { data, isLoading } = rqClient.useQuery(
    "get",
    "/api/contracts/",
    {
      params: {
        query: {
          limit,
          offset,
          search: debouncedSearch || undefined,
          year: yearFilter !== "all" ? yearFilter : undefined,
          has_payments:
            hasPaymentsFilter === "all"
              ? undefined
              : hasPaymentsFilter === "true",
          expiring_within_days:
            expiringFilter === "all" ? undefined : Number(expiringFilter),
          department: departmentFilter === "all" ? undefined : departmentFilter,
          economic_class:
            economicClassFilter !== "all" ? economicClassFilter : undefined,
          functional_class:
            functionalClassFilter !== "all" ? functionalClassFilter : undefined,
          internal_economic_class:
            internalEconomicClassFilter !== "all"
              ? internalEconomicClassFilter
              : undefined,
        },
      },
    },
    { placeholderData: keepPreviousData },
  );

  // Тот же набор условий, но без пагинации — только для суммы снизу.
  // Специально без placeholderData: пока считается новая сумма, старая не
  // должна молча выдаваться за актуальную — ContractsMoneySummary покажет
  // "считается...".
  const { data: fullFilteredData, isLoading: isSumLoading } = rqClient.useQuery(
    "get",
    "/api/contracts/",
    {
      params: {
        query: {
          limit: FULL_LIST_LIMIT,
          search: debouncedSearch || undefined,
          year: yearFilter !== "all" ? yearFilter : undefined,
          has_payments:
            hasPaymentsFilter === "all"
              ? undefined
              : hasPaymentsFilter === "true",
          expiring_within_days:
            expiringFilter === "all" ? undefined : Number(expiringFilter),
          department: departmentFilter === "all" ? undefined : departmentFilter,
          economic_class:
            economicClassFilter !== "all" ? economicClassFilter : undefined,
          functional_class:
            functionalClassFilter !== "all" ? functionalClassFilter : undefined,
          internal_economic_class:
            internalEconomicClassFilter !== "all"
              ? internalEconomicClassFilter
              : undefined,
        },
      },
    },
  );

  const columns = useMemo(() => createColumns(canEdit), [canEdit]);

  return (
    <Card className="max-w-full flex-1 gap-2 bg-transparent ring-0">
      <CardHeader>
        <CardTitle>Реестр договоров</CardTitle>
        <CardDescription>
          Казначейский контроль исполнения договоров ГКСЭ
        </CardDescription>
        {canEdit && (
          <CardAction>
            <Button onClick={() => setCreateOpen(true)}>
              <PlusIcon size={16} />
              Добавить договор
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="@container/contracts flex min-h-0 flex-1 flex-col">
        <DataTable
          data={data?.results ?? []}
          columns={columns}
          isLoading={isLoading}
          fixedLayout
          cellClassName="px-1.5 wrap-anywhere whitespace-normal"
          headerClassName="h-auto px-1.5 py-2 wrap-anywhere whitespace-normal @max-[52.5rem]/contracts:[&:nth-child(1)]:w-20! @max-[52.5rem]/contracts:[&:nth-child(3)]:w-40! @max-[52.5rem]/contracts:[&:nth-child(5)]:w-23!"
          getRow={setSelected}
          getRowClassName={(contract) =>
            contract.contract_date ? undefined : "bg-yellow-50"
          }
          fillAvailableHeight
          actions={() => (
            <div className="py-4">
              <ContractsToolbar
                search={search}
                onSearchChange={setSearch}
                yearFilter={yearFilter}
                onYearFilterChange={handleYearFilterChange}
                hasPaymentsFilter={hasPaymentsFilter}
                onHasPaymentsFilterChange={handleHasPaymentsFilterChange}
                expiringFilter={expiringFilter}
                onExpiringFilterChange={handleExpiringFilterChange}
                departmentFilter={departmentFilter}
                onDepartmentFilterChange={handleDepartmentFilterChange}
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
                  <ContractsMoneySummary
                    items={fullFilteredData?.results}
                    isLoading={isSumLoading}
                    yearFilter={yearFilter}
                    economicClassFilter={economicClassFilter}
                    functionalClassFilter={functionalClassFilter}
                    internalEconomicClassFilter={internalEconomicClassFilter}
                  />
                }
              />
            ),
          }}
        />
      </CardContent>

      <ContractDetail
        item={selected}
        canEdit={canEdit}
        onClose={() => setSelected(null)}
        onUpdated={setSelected}
      />

      <Drawer open={createOpen} onOpenChange={setCreateOpen} direction="right">
        <DrawerContent className="data-[vaul-drawer-direction=right]:w-full data-[vaul-drawer-direction=right]:sm:max-w-[72rem]">
          <DrawerHeader>
            <DrawerTitle>Новый договор</DrawerTitle>
          </DrawerHeader>
          <ContractForm
            item={null}
            onCancel={() => setCreateOpen(false)}
            onSuccess={() => setCreateOpen(false)}
            onOpenLinkedContract={(contract) => {
              setCreateOpen(false);
              setSelected(contract);
            }}
          />
        </DrawerContent>
      </Drawer>
    </Card>
  );
};

export const Component = ContractsPage;
