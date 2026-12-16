import type { ColumnDef } from "@tanstack/react-table";
import type { ApiSchemas } from "@/shared/api/schema";

import { useMemo, useState } from "react";

import { rqClient } from "@/shared/api/instance";
import { DataTable } from "@/shared/components/data-table/data-table";
import { Button } from "@/shared/components/ui/button";
import { formatMoneyAmount } from "@/shared/lib/helpers/format-money";

const pageSize = 100;

const dateFormat = new Intl.DateTimeFormat("ru-BY", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const timeFormat = new Intl.DateTimeFormat("ru-BY", {
  timeStyle: "short",
});

const fieldLabels: Record<string, string> = {
  beneficiary_departments: "Подразделения-бенефициары",
  buyer: "Исполнитель",
  title: "Предмет закупки",
  okrb_title: "Наименование по ОКРБ",
};

const moneyFields = new Set(["cost", "fund_cost", "inner_cost"]);

function displayValue(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Да" : "Нет";
  if (Array.isArray(value)) return value.map(displayValue).join(", ") || "—";
  return String(value);
}

function displayChangeValue(field: string, value: unknown): string {
  if (
    moneyFields.has(field) &&
    (typeof value === "number" ||
      (typeof value === "string" && value.trim())) &&
    Number.isFinite(Number(value))
  ) {
    return formatMoneyAmount(value);
  }
  return displayValue(value);
}

type ChangeRow = {
  event: ApiSchemas["PlanItemChange"];
  change: ApiSchemas["ChangedField"];
};

const columns: ColumnDef<ChangeRow>[] = [
  {
    id: "date",
    header: "Дата",
    size: 100,
    cell: ({ row }) => {
      const { created_at } = row.original.event;
      const date = new Date(created_at);
      return (
        <time dateTime={created_at} className="whitespace-nowrap tabular-nums">
          <span className="block">{dateFormat.format(date)}</span>
          <span className="text-muted-foreground block text-xs">
            {timeFormat.format(date)}
          </span>
        </time>
      );
    },
  },
  {
    id: "author",
    header: "Пользователь",
    size: 230,
    cell: ({
      row: {
        original: { event },
      },
    }) =>
      event.author_name ??
      (event.source === "goszakupki" ? "Синхронизация с ЭТП" : "—"),
  },
  {
    id: "field",
    header: "Поле",
    size: 450,
    cell: ({
      row: {
        original: { event, change },
      },
    }) => (
      <>
        <div>{fieldLabels[change.field] ?? change.label}</div>
        {event.target === "financing" && (
          <div className="text-muted-foreground text-xs">
            Финансирование · {event.financing_year} г. · строка №
            {event.target_id}
          </div>
        )}
      </>
    ),
  },
  {
    id: "old",
    header: "Было",
    cell: ({
      row: {
        original: { change },
      },
    }) => displayChangeValue(change.field, change.old_display ?? change.old),
  },
  {
    id: "new",
    header: "Стало",
    cell: ({
      row: {
        original: { change },
      },
    }) => displayChangeValue(change.field, change.new_display ?? change.new),
  },
];

export const DataChangesTab = ({ planItemId }: { planItemId: number }) => {
  const [offset, setOffset] = useState(0);
  const { data, isLoading, isError, refetch } = rqClient.useQuery(
    "get",
    "/api/plan_items/{id}/data-changes/",
    {
      params: { path: { id: planItemId }, query: { offset, limit: pageSize } },
    },
  );
  const rows = useMemo(
    () =>
      data?.results.flatMap((event) =>
        event.changes.map((change) => ({ event, change })),
      ) ?? [],
    [data],
  );

  if (isError) {
    return (
      <div className="flex items-center gap-3 p-4">
        <p>Не удалось загрузить историю изменений.</p>
        <Button variant="outline" onClick={() => void refetch()}>
          Повторить
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="[&_table]:min-w-176">
        <DataTable
          data={rows}
          columns={columns}
          isLoading={isLoading}
          fixedLayout
          cellClassName="px-1.5 align-top wrap-anywhere whitespace-pre-wrap"
          headerClassName="h-auto px-1.5 py-2 whitespace-normal"
          pagination={false}
        />
      </div>
      {(offset > 0 || data?.next) && (
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            disabled={!offset}
            onClick={() => setOffset(offset - pageSize)}>
            Назад
          </Button>
          <Button
            variant="outline"
            disabled={!data?.next}
            onClick={() => setOffset(offset + pageSize)}>
            Далее
          </Button>
        </div>
      )}
    </div>
  );
};
