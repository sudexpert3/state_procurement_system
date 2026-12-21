import type { ColumnDef } from "@tanstack/react-table";
import type { TreasuryPayment } from "@/shared/api/schema";

import { PencilIcon } from "lucide-react";
import { href, Link } from "react-router";

import { DataTableCell } from "@/shared/components/data-table/data-table-cell";
import { DeleteButton } from "@/shared/components/delete-button";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { formatDate } from "@/shared/lib/helpers/format-date";
import { formatByn } from "@/shared/lib/helpers/format-money";
import { ROUTES } from "@/shared/model/routes";

export const createColumns = (
  onEdit: (item: TreasuryPayment) => void,
  onDelete: (id: number) => void,
  deletingId?: number | null,
): ColumnDef<TreasuryPayment>[] => [
  {
    id: "actions",
    size: 76,
    // Строка целиком кликабельна (открывает тот же Drawer с полной
    // информацией, см. payments.page.tsx `getRow`) — stopPropagation здесь
    // не даёт клику по кнопкам "провалиться" в обработчик строки и, для
    // корзины, случайно открыть Drawer вместо диалога подтверждения удаления.
    cell: ({ row }) => (
      <DataTableCell className="flex" onClick={(e) => e.stopPropagation()}>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => onEdit(row.original)}>
          <PencilIcon size={16} className="text-muted-foreground" />
        </Button>
        <DeleteButton
          onConfirm={() => onDelete(row.original.id)}
          isPending={deletingId === row.original.id}
        />
      </DataTableCell>
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "payment_date",
    header: "Дата",
    size: 88,
    cell: ({ getValue }) => (
      <DataTableCell>
        {formatDate(getValue<string | undefined>())}
      </DataTableCell>
    ),
  },
  {
    accessorKey: "notice",
    header: "Примечание",
    cell: ({ row }) => {
      const { notice, procurement_title, plan_item_id, plan_item_num } =
        row.original;
      const hasPlanItem = plan_item_id != null && plan_item_num;
      const summary = [procurement_title, notice].filter(Boolean).join(" | ");

      return (
        <DataTableCell className="whitespace-pre-wrap">
          {summary && <div>{summary}</div>}
          {hasPlanItem && (
            <div>
              <Link
                className="text-primary underline-offset-4 hover:underline"
                to={href(ROUTES.PLAN_ITEM, { id: String(plan_item_id) })}
                onClick={(event) => event.stopPropagation()}>
                {plan_item_num}
              </Link>
            </div>
          )}
          {!summary && !hasPlanItem && "—"}
        </DataTableCell>
      );
    },
  },
  {
    id: "type",
    header: "Тип",
    size: 148,
    cell: ({ row }) => (
      <DataTableCell>
        {row.original.contract ? (
          <Badge variant="secondary">По договору</Badge>
        ) : (
          <Badge
            variant="outline"
            className="h-auto min-h-5 max-w-full text-center whitespace-normal">
            Свободный платёж
          </Badge>
        )}
      </DataTableCell>
    ),
  },
  {
    id: "departments",
    header: "Подразделения",
    size: 124,
    cell: ({ row }) => (
      <DataTableCell>
        {row.original.departments_detail.map((d) => d.short_name).join(", ") ||
          "—"}
      </DataTableCell>
    ),
  },
  {
    accessorKey: "amount",
    header: "Сумма",
    size: 136,
    cell: ({ getValue }) => (
      <DataTableCell className="text-right whitespace-nowrap tabular-nums">
        {formatByn(getValue<string>())}
      </DataTableCell>
    ),
  },
  {
    id: "kind",
    header: "Вид платежа",
    size: 235.2,
    cell: ({ row }) => {
      const kind = row.original.kind_detail;
      return (
        <DataTableCell className="flex flex-col items-start gap-1">
          {kind?.name ?? "—"}
          {kind?.is_refund && (
            <Badge variant="destructive" className="text-xs">
              Возврат
            </Badge>
          )}
        </DataTableCell>
      );
    },
  },
];
