import type { ColumnDef } from "@tanstack/react-table";
import type { Contract } from "@/shared/api/schema";

import { href, Link } from "react-router";

import { ContractRegistration } from "@/services/contracts";
import { DataTableCell } from "@/shared/components/data-table/data-table-cell";
import { Badge } from "@/shared/components/ui/badge";
import { formatDate } from "@/shared/lib/helpers/format-date";
import { formatByn } from "@/shared/lib/helpers/format-money";
import { ROUTES } from "@/shared/model/routes";

type ContractWithPlanItemDetail = Contract & {
  plan_item_detail?: { num: string | null } | null;
  payment_totals?: {
    paid: string;
    remaining: string;
    paid_by_year: Record<string, string>;
    remaining_by_year: Record<string, string>;
    is_multi_year: boolean;
  };
};

const paymentBreakdown = (values: Record<string, string> | undefined) =>
  Object.entries(values ?? {}).map(
    ([year, amount]) => `${year} — ${formatByn(amount)}`,
  );

export const createColumns = (canEdit: boolean): ColumnDef<Contract>[] => [
  {
    accessorKey: "number",
    header: "№ договора",
    size: 120,
    cell: ({ getValue }) => <DataTableCell>{getValue<string>()}</DataTableCell>,
  },
  {
    accessorKey: "contract_date",
    header: () => (
      <>
        Дата
        <br />
        заключения
      </>
    ),
    meta: { label: "Дата заключения" },
    size: 96,
    cell: ({ getValue, row }) => (
      <DataTableCell
        className={getValue() ? undefined : "bg-yellow-100 text-yellow-950"}>
        {canEdit && !row.original.contract_date ? (
          <div className="[&_button]:px-1 [&_button]:text-xs">
            <ContractRegistration item={row.original} />
          </div>
        ) : (
          formatDate(getValue<string | null | undefined>())
        )}
      </DataTableCell>
    ),
  },
  {
    id: "supplier",
    size: 240,
    header: "Контрагент",
    cell: ({ row }) => (
      <DataTableCell>{row.original.supplier_detail.name}</DataTableCell>
    ),
  },
  {
    id: "procurement_subject",
    header: "Предмет закупки",
    cell: ({ row }) => (
      <DataTableCell>
        <div className="flex flex-col gap-1">
          <span>
            {[
              ...new Set(
                row.original.items.map((item) => item.title).filter(Boolean),
              ),
            ].join(", ") || "—"}
          </span>
          {row.original.plan_item != null && (
            <span className="text-muted-foreground text-xs">
              Пункт плана:{" "}
              <Link
                className="text-primary underline-offset-4 hover:underline"
                to={href(ROUTES.PLAN_ITEM, {
                  id: String(row.original.plan_item),
                })}
                onClick={(event) => event.stopPropagation()}>
                {(row.original as ContractWithPlanItemDetail).plan_item_detail
                  ?.num ?? "—"}
              </Link>
            </span>
          )}
        </div>
      </DataTableCell>
    ),
  },
  {
    accessorKey: "total_cost",
    header: () => (
      <>
        Сумма
        <br />
        договора
      </>
    ),
    meta: { label: "Сумма договора" },
    size: 138,
    cell: ({ getValue }) => (
      <DataTableCell>{formatByn(getValue<string>())}</DataTableCell>
    ),
  },
  {
    accessorKey: "planned_delivery_date",
    header: () => (
      <>
        Плановая
        <br />
        дата
        <br />
        исполнения
      </>
    ),
    meta: { label: "Плановая дата исполнения" },
    size: 160,
    cell: ({ row }) => (
      <DataTableCell className="flex flex-col items-start gap-1">
        <span className="whitespace-nowrap">
          {formatDate(row.original.planned_delivery_date)}
        </span>
        {row.original.is_urgent_warning && (
          <Badge variant="destructive" className="whitespace-nowrap">
            Осталось {row.original.days_remaining} дн.
          </Badge>
        )}
      </DataTableCell>
    ),
  },
  {
    id: "payments_total",
    header: "Сумма платежей",
    size: 170,
    cell: ({ row }) => {
      const totals = (row.original as ContractWithPlanItemDetail)
        .payment_totals;
      return (
        <DataTableCell>
          <div>{formatByn(totals?.paid ?? "0")}</div>
          {totals?.is_multi_year && (
            <div className="text-muted-foreground text-xs">
              из них по годам:
              <br />
              {paymentBreakdown(totals?.paid_by_year).map((line) => (
                <div key={line}>{line}</div>
              ))}
            </div>
          )}
        </DataTableCell>
      );
    },
  },
  {
    id: "contract_remaining",
    header: "Остаток по договору",
    size: 175,
    cell: ({ row }) => {
      const totals = (row.original as ContractWithPlanItemDetail)
        .payment_totals;
      return (
        <DataTableCell>
          <div>{formatByn(totals?.remaining ?? row.original.total_cost)}</div>
          {totals?.is_multi_year && (
            <div className="text-muted-foreground text-xs">
              по годам:
              <br />
              {paymentBreakdown(totals?.remaining_by_year).map((line) => (
                <div key={line}>{line}</div>
              ))}
            </div>
          )}
        </DataTableCell>
      );
    },
  },
];
