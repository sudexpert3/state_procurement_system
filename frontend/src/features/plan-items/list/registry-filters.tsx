import type { Table } from "@tanstack/react-table";
import type { Department, PlanItemShort } from "@/shared/api/schema";

import { useEffect, useMemo } from "react";

import { rqClient } from "@/shared/api/instance";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/shared/components/ui/combobox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { flattenDepartments } from "@/shared/lib/helpers/flatten-tree";

type FacetOption = { id: string; label: string };

type FacetComboboxProps = {
  table: Table<PlanItemShort>;
  columnId: string;
  options: FacetOption[];
  isLoading?: boolean;
  placeholder: string;
  inputClassName?: string;
};

// Значение фильтра живёт в columnFilters таблицы (поднято наружу страницей
// реестра — там же оно превращается в query-параметр запроса к бэкенду,
// см. plans-items.page.tsx), сам комбобокс об этом не знает.
const FacetCombobox = ({
  table,
  columnId,
  options,
  isLoading,
  placeholder,
  inputClassName = "w-56 bg-white",
}: FacetComboboxProps) => {
  const column = table.getColumn(columnId);
  const filterValue = column?.getFilterValue() as string | undefined;
  const selected = options.find((option) => option.id === filterValue) ?? null;

  return (
    <Combobox
      items={options}
      value={selected}
      onValueChange={(item) => column?.setFilterValue(item?.id)}
      itemToStringLabel={(item) => item?.label ?? ""}
      itemToStringValue={(item) => item?.id ?? ""}>
      <ComboboxInput
        placeholder={isLoading ? "Загрузка..." : placeholder}
        showClear
        disabled={isLoading}
        className={inputClassName}
      />
      <ComboboxContent>
        <ComboboxEmpty>Ничего не найдено</ComboboxEmpty>
        <ComboboxList>
          {(item: FacetOption) => (
            <ComboboxItem key={item.id} value={item}>
              {item.label}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
};

// Узел дерева /api/internal_economic_code/. В OpenAPI-схеме sub_codes
// типизирован как string (известный баг бэка — см. CurrentStatus.md), реально
// всегда массив узлов того же вида (возможно пустой у листьев).
type InternalEconomicNode = {
  code: string;
  name: string;
  sub_codes: unknown;
};

// Присваиваемые коды ЭКР внутренние — только листья дерева (узлы без
// дочерних элементов); промежуточные узлы — группы классификатора, их
// нельзя выбрать как значение internal_economic_class_detail.code.
const flattenLeaves = (nodes: InternalEconomicNode[]): FacetOption[] => {
  const leaves: FacetOption[] = [];

  const visit = (node: InternalEconomicNode) => {
    const children = Array.isArray(node.sub_codes)
      ? (node.sub_codes as InternalEconomicNode[])
      : [];

    if (children.length === 0) {
      leaves.push({ id: node.code, label: `${node.code} — ${node.name}` });
      return;
    }

    children.forEach(visit);
  };

  nodes.forEach(visit);

  return leaves;
};

const sortOptions = (options: FacetOption[]) =>
  [...options].sort((a, b) => a.label.localeCompare(b.label, "ru"));

/** "unset" — пункт "Не определён" (`?buyer_unset=true`), "all" — без фильтра. */
export type BuyerFilterValue = "all" | "unset" | number;
export type DepartmentFilterValue = "all" | number;

/**
 * Категория позиций плана (`?status_category=`, backend — CurrentStatus.md,
 * запись 2026-11-24). "active" — значение по умолчанию, при нём параметр в
 * запрос не отправляется вовсе (совпадает с поведением бэкенда без параметра).
 */
export type StatusCategoryFilterValue =
  | "all"
  | "active"
  | "public"
  | "non_public"
  | "excluded";

const STATUS_CATEGORY_OPTIONS: {
  value: StatusCategoryFilterValue;
  label: string;
}[] = [
  { value: "all", label: "Все" },
  { value: "active", label: "Активная" },
  { value: "public", label: "Публикуемая" },
  { value: "non_public", label: "Не публикуемая" },
  { value: "excluded", label: "Исключена" },
];

type RegistryFiltersProps = {
  table: Table<PlanItemShort>;
  /**
   * Фильтр по исполнителю (`?buyer=<id>` / `?buyer_unset=true`), по
   * подразделению-держателю (`?department=<id>`) и
   * по категории позиции (`?status_category=`) — ни один из них не привязан
   * ни к одной отображаемой колонке реестра, поэтому, в отличие от фильтров
   * по кодам ЭКР выше, управляются явными пропами, а не через
   * `table.getColumn(id).setFilterValue()`.
   */
  buyerFilter: BuyerFilterValue;
  onBuyerFilterChange: (value: BuyerFilterValue) => void;
  departmentFilter: DepartmentFilterValue;
  onDepartmentFilterChange: (value: DepartmentFilterValue) => void;
  beneficiaryDepartments: number[];
  onBeneficiaryDepartmentsChange: (ids: number[]) => void;
  hasContracts: string;
  onHasContractsChange: (value: string) => void;
  statusCategoryFilter: StatusCategoryFilterValue;
  onStatusCategoryFilterChange: (value: StatusCategoryFilterValue) => void;
  /**
   * Чекбокс «Распределение по подразделениям не добавлено»
   * (`?plan_shares_unset=true`, backend — CurrentStatus.md, запись
   * 2026-11-26): позиции, у которых финансирование заведено (есть активная
   * `BudgetCosts`), но ни разу не распределено по держателям (`PlanShare`).
   */
  planSharesUnsetFilter: boolean;
  onPlanSharesUnsetFilterChange: (value: boolean) => void;
};

export const RegistryFilters = ({
  table,
  buyerFilter,
  onBuyerFilterChange,
  departmentFilter,
  onDepartmentFilterChange,
  beneficiaryDepartments,
  onBeneficiaryDepartmentsChange,
  hasContracts,
  onHasContractsChange,
  statusCategoryFilter,
  onStatusCategoryFilterChange,
  planSharesUnsetFilter,
  onPlanSharesUnsetFilterChange,
}: RegistryFiltersProps) => {
  const { data: functionalCodes, isLoading: isFunctionalLoading } =
    rqClient.useQuery("get", "/api/functional_code/", {});
  const { data: economicCodes, isLoading: isEconomicLoading } =
    rqClient.useQuery("get", "/api/economic_code/", {});

  // Сужение селекта "Внутренний код ЭКР" по выбранной статье (запрос
  // пользователя, 2026-11-27, п.6). На этой странице фильтр статьи — КОД
  // (code_api), не id (см. economicCodeOptions ниже, тот же ключ, что
  // ожидает колонка таблицы "economic_code") — для `?economic_class=<id>`
  // бэкенду нужен числовой id, резолвим его через справочник economicCodes.
  const economicCodeFilterValue = table
    .getColumn("economic_code")
    ?.getFilterValue() as string | undefined;
  const economicClassId = useMemo(
    () =>
      (economicCodes ?? []).find((c) => c.code_api === economicCodeFilterValue)
        ?.id,
    [economicCodes, economicCodeFilterValue],
  );
  // `is_active: undefined` нужен, чтобы TS не включил weak-type detection на
  // объекте без ни одного легитимного по OpenAPI-схеме ключа (параметр
  // `economic_class` там необъявленный).
  const internalCodesQueryParams = economicClassId
    ? { is_active: undefined, economic_class: economicClassId }
    : {};
  const {
    data: internalCodes,
    isLoading: isInternalLoading,
    isSuccess: areInternalCodesLoaded,
  } = rqClient.useQuery("get", "/api/internal_economic_code/", {
    params: { query: internalCodesQueryParams },
  });

  const { data: buyers, isLoading: isBuyersLoading } = rqClient.useQuery(
    "get",
    "/api/buyers/",
    { params: { query: { is_active: true } } },
  );
  const { data: departmentsTree, isLoading: isDepartmentsLoading } =
    rqClient.useQuery("get", "/api/departments/", {
      params: { query: { is_active: true } },
    });

  // Подразделения — списком по алфавиту (запрос пользователя, 2026-11-27,
  // п.7), а не в порядке ответа API.
  const departments = useMemo(
    () =>
      [
        ...flattenDepartments(
          (departmentsTree ?? []) as unknown as Department[],
        ),
      ].sort((a, b) => a.short_name.localeCompare(b.short_name, "ru")),
    [departmentsTree],
  );

  const functionalCodeOptions = useMemo(
    () =>
      sortOptions(
        (functionalCodes ?? [])
          .filter((code) => code.is_active !== false)
          .map((code) => ({
            id: code.code_api,
            label: code.description
              ? `${code.code_api} — ${code.description}`
              : code.code_api,
          })),
      ),
    [functionalCodes],
  );

  const economicCodeOptions = useMemo(
    () =>
      sortOptions(
        (economicCodes ?? [])
          .filter((code) => code.is_active !== false)
          .map((code) => ({ id: code.code_api, label: code.code_api })),
      ),
    [economicCodes],
  );

  const internalEconomicCodeOptions = useMemo(() => {
    if (economicClassId) {
      // Уже плоский список (см. internalCodesQueryParams выше) — без
      // sub_codes, flattenLeaves() тут не нужен (и сломался бы).
      return sortOptions(
        (
          (internalCodes ?? []) as unknown as {
            id: number;
            code: string;
            name: string;
          }[]
        ).map((c) => ({ id: c.code, label: `${c.code} — ${c.name}` })),
      );
    }
    return sortOptions(
      flattenLeaves((internalCodes ?? []) as unknown as InternalEconomicNode[]),
    );
  }, [internalCodes, economicClassId]);

  // Если сменили статью и ранее выбранный внутренний код выпал из нового
  // (суженного) списка — сбрасываем его, а не оставляем "невидимое" значение.
  const internalCodeFilterValue = table
    .getColumn("internal_economic_code")
    ?.getFilterValue() as string | undefined;
  useEffect(() => {
    if (
      areInternalCodesLoaded &&
      !isEconomicLoading &&
      internalCodeFilterValue &&
      !internalEconomicCodeOptions.some((o) => o.id === internalCodeFilterValue)
    ) {
      table.getColumn("internal_economic_code")?.setFilterValue(undefined);
    }
  }, [
    internalEconomicCodeOptions,
    areInternalCodesLoaded,
    isEconomicLoading,
    internalCodeFilterValue,
    table,
  ]);

  return (
    <>
      <FacetCombobox
        table={table}
        columnId="functional_code"
        options={functionalCodeOptions}
        isLoading={isFunctionalLoading}
        placeholder="Параграф..."
        inputClassName="w-[16.8rem] bg-white"
      />
      <FacetCombobox
        table={table}
        columnId="economic_code"
        options={economicCodeOptions}
        isLoading={isEconomicLoading}
        placeholder="Экономический код..."
      />
      <FacetCombobox
        table={table}
        columnId="internal_economic_code"
        options={internalEconomicCodeOptions}
        isLoading={isInternalLoading}
        placeholder="Код ЭКР внутренний..."
        inputClassName="w-[21rem] bg-white"
      />
      <Select
        value={String(buyerFilter)}
        onValueChange={(v) =>
          onBuyerFilterChange(v === "all" || v === "unset" ? v : Number(v))
        }>
        <SelectTrigger className="w-56 bg-white">
          <SelectValue placeholder="Исполнитель..." />
        </SelectTrigger>
        <SelectContent position="popper">
          <SelectGroup>
            <SelectItem value="all">Все исполнители</SelectItem>
            <SelectItem value="unset">Не определён</SelectItem>
            {isBuyersLoading ? (
              <SelectItem value="loading" disabled>
                Загрузка...
              </SelectItem>
            ) : (
              (buyers ?? []).map((buyer) => (
                <SelectItem key={buyer.id} value={String(buyer.id)}>
                  {buyer.shot_name}
                </SelectItem>
              ))
            )}
          </SelectGroup>
        </SelectContent>
      </Select>
      <Select
        value={String(departmentFilter)}
        onValueChange={(v) =>
          onDepartmentFilterChange(v === "all" ? v : Number(v))
        }>
        <SelectTrigger
          aria-label="Подразделения-держатели"
          className="w-56 bg-white">
          <SelectValue>
            {departmentFilter === "all"
              ? "Подразделения-держатели"
              : `Держатели: ${departments.find(({ id }) => id === departmentFilter)?.short_name ?? departmentFilter}`}
          </SelectValue>
        </SelectTrigger>
        <SelectContent position="popper">
          <SelectGroup>
            <SelectItem value="all">Подразделения-держатели</SelectItem>
            {isDepartmentsLoading ? (
              <SelectItem value="loading" disabled>
                Загрузка...
              </SelectItem>
            ) : (
              departments.map((department) => (
                <SelectItem key={department.id} value={String(department.id)}>
                  {department.short_name}
                </SelectItem>
              ))
            )}
          </SelectGroup>
        </SelectContent>
      </Select>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="bg-white">
            Подразделения-бенефициары
            {beneficiaryDepartments.length > 0 &&
              ` (${beneficiaryDepartments.length})`}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
          <DropdownMenuItem
            disabled={!beneficiaryDepartments.length}
            onSelect={() => onBeneficiaryDepartmentsChange([])}>
            Сбросить выбор
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {isDepartmentsLoading && (
            <DropdownMenuItem disabled>Загрузка…</DropdownMenuItem>
          )}
          {departments.map((department) => (
            <DropdownMenuCheckboxItem
              key={department.id}
              checked={beneficiaryDepartments.includes(department.id)}
              onSelect={(event) => event.preventDefault()}
              onCheckedChange={(checked) =>
                onBeneficiaryDepartmentsChange(
                  checked
                    ? [...beneficiaryDepartments, department.id]
                    : beneficiaryDepartments.filter(
                        (id) => id !== department.id,
                      ),
                )
              }>
              {department.short_name}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Select value={hasContracts} onValueChange={onHasContractsChange}>
        <SelectTrigger aria-label="Наличие договора" className="w-56 bg-white">
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper">
          <SelectGroup>
            <SelectItem value="all">Все закупки</SelectItem>
            <SelectItem value="true">С договором</SelectItem>
            <SelectItem value="false">Без договора</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
      <Select
        value={statusCategoryFilter}
        onValueChange={(v) =>
          onStatusCategoryFilterChange(v as StatusCategoryFilterValue)
        }>
        <SelectTrigger className="w-56 bg-white">
          <SelectValue placeholder="Категория позиции..." />
        </SelectTrigger>
        <SelectContent position="popper">
          <SelectGroup>
            {STATUS_CATEGORY_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <label className="border-input flex h-8 items-center gap-1.5 rounded-lg border bg-white px-2.5 text-sm whitespace-nowrap">
        <Checkbox
          checked={planSharesUnsetFilter}
          onCheckedChange={(checked) =>
            onPlanSharesUnsetFilterChange(checked === true)
          }
        />
        Распределение по подразделениям не добавлено
      </label>
    </>
  );
};
