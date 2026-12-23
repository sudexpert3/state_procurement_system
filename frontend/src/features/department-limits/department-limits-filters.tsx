import type {
  Department,
  DepartmentArticleLimitStatus,
  InternalEconomicCode,
} from "@/shared/api/schema";

import { useEffect, useMemo, useRef } from "react";

import { rqClient } from "@/shared/api/instance";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/shared/components/ui/combobox";
import { Input } from "@/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import {
  flattenDepartments,
  flattenInternalCodeLeaves,
} from "@/shared/lib/helpers/flatten-tree";

export type StatusFilterValue = "all" | DepartmentArticleLimitStatus;

const STATUS_FILTER_OPTIONS: { value: StatusFilterValue; label: string }[] = [
  { value: "all", label: "Все" },
  { value: "ACTIVE", label: "Действующий" },
  { value: "ARCHIVE", label: "Архив" },
  { value: "DRAFT", label: "Черновик" },
];

// Узел дерева /api/internal_economic_code/, у которого код — ровно 7 знаков
// (группа-"элемент" в иерархии InternalEconomicClassifier, например
// "1101008") — родитель 10-значных листовых кодов. В отличие от
// flattenInternalCodeLeaves() нужны именно ПРОМЕЖУТОЧНЫЕ узлы этого уровня,
// не листья — специфично для этого фильтра, в shared не выносил.
const flattenElementNodes = (
  nodes: InternalEconomicCode[],
): InternalEconomicCode[] =>
  nodes.flatMap((node) => [
    ...(node.code.length === 7 ? [node] : []),
    ...flattenElementNodes(node.sub_codes),
  ]);

// Только id (не целые объекты) — переживает сериализацию в URL/localStorage
// при персисте фильтров (см. department-limits.page.tsx), полные объекты для
// отображения в Combobox резолвятся здесь же из уже загруженных справочников.
export type DepartmentLimitsFiltersValue = {
  year: number;
  functionalClassId: number | null;
  economicClassId: number | null;
  departmentId: number | null;
  internalEconomicClassId: number | null;
  // "Элемент" (запрос пользователя, 2026-11-27, п.5) — 7-значный код-группа,
  // фильтруется на бэке по префиксу (`?element=<код>`), поэтому значение —
  // сам код-строка, а не числовой id (у группы нет собственного FK-фильтра).
  elementCode: string | null;
  // Кастомная категория внутренних кодов (п.8) — реальная модель
  // `CustomCategory` с числовым id (`?category=<id>`).
  categoryId: number | null;
  status: StatusFilterValue;
};

type Props = {
  readOnly?: boolean;
  value: DepartmentLimitsFiltersValue;
  onChange: (value: DepartmentLimitsFiltersValue) => void;
};

export const DepartmentLimitsFilters = ({
  value,
  onChange,
  readOnly,
}: Props) => {
  const portalContainerRef = useRef<HTMLDivElement | null>(null);

  const functionalCodeQuery = rqClient.useQuery(
    "get",
    "/api/functional_code/",
    { params: { query: { is_active: true } } },
  );
  const economicCodeQuery = rqClient.useQuery("get", "/api/economic_code/", {
    params: { query: { is_active: true } },
  });
  const departmentsQuery = rqClient.useQuery("get", "/api/departments/", {
    params: { query: { is_active: true } },
  });
  // Полное дерево — источник и для "Элемента" (7-значные промежуточные
  // узлы, нужны независимо от выбранной статьи), и для листьев внутреннего
  // кода, когда статья НЕ выбрана.
  const internalCodeTreeQuery = rqClient.useQuery(
    "get",
    "/api/internal_economic_code/",
    {},
  );
  // Суженный ПЛОСКИЙ список (только коды, хоть раз встречавшиеся с этой
  // статьёй в BudgetCosts) — запрос пользователя, 2026-11-27, п.6. Отдельный
  // запрос, а не переиспользование дерева выше: при ?economic_class=<id>
  // бэкенд форсирует плоский сериализатор без sub_codes.
  // `economic_class` — ручной/необъявленный параметр (см. тот же приём в
  // department-limit-form.tsx) — `is_active: undefined` нужен, чтобы TS не
  // включил weak-type detection ("no properties in common") на объекте без
  // ни одного легитимного по схеме ключа.
  const internalCodeNarrowedQueryParams = {
    is_active: undefined,
    economic_class: value.economicClassId ?? 0,
  };
  const internalCodeNarrowedQuery = rqClient.useQuery(
    "get",
    "/api/internal_economic_code/",
    { params: { query: internalCodeNarrowedQueryParams } },
    { enabled: value.economicClassId != null },
  );
  const categoriesQuery = rqClient.useQuery("get", "/api/custom_categories/", {
    params: { query: { is_active: true } },
  });

  const departments = useMemo(
    () =>
      [
        ...flattenDepartments(
          // TODO: убрать приведение после исправления sub_departments в OpenAPI.
          (departmentsQuery.data ?? []) as unknown as Department[],
        ),
      ].sort((a, b) => a.short_name.localeCompare(b.short_name, "ru")),
    [departmentsQuery.data],
  );
  const internalCodeLeaves = useMemo(() => {
    if (value.economicClassId != null) {
      return (internalCodeNarrowedQuery.data ??
        []) as unknown as InternalEconomicCode[];
    }
    return flattenInternalCodeLeaves(
      // TODO: убрать приведение после исправления sub_codes в OpenAPI.
      (internalCodeTreeQuery.data ?? []) as unknown as InternalEconomicCode[],
    );
  }, [
    internalCodeTreeQuery.data,
    internalCodeNarrowedQuery.data,
    value.economicClassId,
  ]);
  const elementOptions = useMemo(
    () =>
      flattenElementNodes(
        // TODO: убрать приведение после исправления sub_codes в OpenAPI.
        (internalCodeTreeQuery.data ?? []) as unknown as InternalEconomicCode[],
      ).sort((a, b) => a.code.localeCompare(b.code)),
    [internalCodeTreeQuery.data],
  );

  const functionalClass =
    (functionalCodeQuery.data ?? []).find(
      (c) => c.id === value.functionalClassId,
    ) ?? null;
  const economicClass =
    (economicCodeQuery.data ?? []).find(
      (c) => c.id === value.economicClassId,
    ) ?? null;
  const department =
    departments.find((d) => d.id === value.departmentId) ?? null;
  const internalEconomicClass =
    internalCodeLeaves.find((c) => c.id === value.internalEconomicClassId) ??
    null;
  const element =
    elementOptions.find((c) => c.code === value.elementCode) ?? null;
  const category =
    (categoriesQuery.data ?? []).find((c) => c.id === value.categoryId) ?? null;

  const patch = (next: Partial<DepartmentLimitsFiltersValue>) =>
    onChange({ ...value, ...next });

  // Если сменили статью и ранее выбранный внутренний код выпал из нового
  // (суженного) списка — сбрасываем его, а не оставляем "невидимое" значение
  // в фильтре (тот же приём, что в department-limit-form.tsx).
  const narrowedLoaded =
    value.economicClassId == null || !internalCodeNarrowedQuery.isLoading;
  useEffect(() => {
    if (
      narrowedLoaded &&
      value.internalEconomicClassId != null &&
      !internalCodeLeaves.some((c) => c.id === value.internalEconomicClassId)
    ) {
      onChange({ ...value, internalEconomicClassId: null });
    }
  }, [internalCodeLeaves, narrowedLoaded, value, onChange]);

  return (
    <div className="flex flex-col gap-2" ref={portalContainerRef}>
      <div className="flex flex-wrap items-center gap-4">
        <Input
          type="number"
          value={value.year}
          onChange={(e) => patch({ year: Number(e.target.value) })}
          className="w-32 bg-white"
        />

        <Combobox
          items={functionalCodeQuery.data ?? []}
          value={functionalClass}
          onValueChange={(v) => patch({ functionalClassId: v?.id ?? null })}
          itemToStringLabel={(c) => (c ? `${c.code_api} ${c.description}` : "")}
          itemToStringValue={(c) => (c ? String(c.id) : "")}>
          <ComboboxInput
            placeholder="Параграф: все..."
            showClear
            className="w-[35rem] bg-white"
          />
          <ComboboxContent portalContainer={portalContainerRef}>
            <ComboboxEmpty>Не найдено</ComboboxEmpty>
            <ComboboxList>
              {(c) => (
                <ComboboxItem key={c.id} value={c}>
                  {c.code_api} — {c.description}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>

        <Combobox
          items={economicCodeQuery.data ?? []}
          value={economicClass}
          onValueChange={(v) => patch({ economicClassId: v?.id ?? null })}
          itemToStringLabel={(c) => (c ? `${c.code_api} ${c.description}` : "")}
          itemToStringValue={(c) => (c ? String(c.id) : "")}>
          <ComboboxInput
            placeholder="Статья ЭКР: все..."
            showClear
            className="w-[40rem] bg-white"
          />
          <ComboboxContent portalContainer={portalContainerRef}>
            <ComboboxEmpty>Не найдено</ComboboxEmpty>
            <ComboboxList>
              {(c) => (
                <ComboboxItem key={c.id} value={c}>
                  {c.code_api} — {c.description}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        {!readOnly && (
          <Combobox
            items={departments}
            value={department}
            onValueChange={(v) => patch({ departmentId: v?.id ?? null })}
            itemToStringLabel={(d) => d?.short_name ?? ""}
            itemToStringValue={(d) => (d ? String(d.id) : "")}>
            <ComboboxInput
              placeholder="Подразделение: все..."
              showClear
              className="w-56 bg-white"
            />
            <ComboboxContent portalContainer={portalContainerRef}>
              <ComboboxEmpty>Подразделение не найдено</ComboboxEmpty>
              <ComboboxList>
                {(d) => (
                  <ComboboxItem key={d.id} value={d}>
                    {d.short_name}
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
        )}

        <Combobox
          items={internalCodeLeaves}
          value={internalEconomicClass}
          onValueChange={(v) =>
            patch({ internalEconomicClassId: v?.id ?? null })
          }
          itemToStringLabel={(c) => (c ? `${c.code} ${c.name}` : "")}
          itemToStringValue={(c) => (c ? String(c.id) : "")}>
          <ComboboxInput
            placeholder="Внутренний код ЭКР: все..."
            showClear
            className="w-[70rem] bg-white"
          />
          <ComboboxContent portalContainer={portalContainerRef}>
            <ComboboxEmpty>Не найдено</ComboboxEmpty>
            <ComboboxList>
              {(c) => (
                <ComboboxItem key={c.id} value={c}>
                  {c.code} — {c.name}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        {!readOnly && (
          <Select
            value={value.status}
            onValueChange={(v) => patch({ status: v as StatusFilterValue })}>
            <SelectTrigger className="w-44 bg-white">
              <SelectValue placeholder="Статус..." />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectGroup>
                {STATUS_FILTER_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        )}

        <Combobox
          items={elementOptions}
          value={element}
          onValueChange={(v) => patch({ elementCode: v?.code ?? null })}
          itemToStringLabel={(c) => (c ? `${c.code} ${c.name}` : "")}
          itemToStringValue={(c) => (c ? String(c.id) : "")}>
          <ComboboxInput
            placeholder="Элемент: все..."
            showClear
            className="w-[58rem] bg-white"
          />
          <ComboboxContent portalContainer={portalContainerRef}>
            <ComboboxEmpty>Не найдено</ComboboxEmpty>
            <ComboboxList>
              {(c) => (
                <ComboboxItem key={c.id} value={c}>
                  {c.code} — {c.name}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>

        <Combobox
          items={categoriesQuery.data ?? []}
          value={category}
          onValueChange={(v) => patch({ categoryId: v?.id ?? null })}
          itemToStringLabel={(c) => c?.name ?? ""}
          itemToStringValue={(c) => (c ? String(c.id) : "")}>
          <ComboboxInput
            placeholder="Категория: все..."
            showClear
            disabled={categoriesQuery.isLoading}
            className="w-56 bg-white"
          />
          <ComboboxContent portalContainer={portalContainerRef}>
            <ComboboxEmpty>Не найдено</ComboboxEmpty>
            <ComboboxList>
              {(c) => (
                <ComboboxItem key={c.id} value={c}>
                  {c.name}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </div>
    </div>
  );
};
