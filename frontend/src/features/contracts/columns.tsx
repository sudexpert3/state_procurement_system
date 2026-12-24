import type { ColumnDef } from "@tanstack/react-table";
import type { Contract } from "@/shared/api/schema";

import { href, Link } from "react-router";

import { ContractRegistration } from "@/services/contracts";
import { DataTableCell } from "@/shared/components/data-table/data-table-cell";
import { Badge } from "@/shared/components/ui/badge";
import { formatDate } from "@/shared/lib/helpers/format-date";
import { formatByn } from "@/shared/lib/helpers/format-money";
import { ROUTES } from "@/shared/model/routes";

type ContractWithPaymentTotals = Contract & {
  payment_totals?: {
    paid: string;
    remaining: string;
    paid_by_year: Record<string, string>;
    remaining_by_year: Record<string, string>;
    is_multi_year: boolean;
  };
};

function renderContractSubjects(contract: Contract) {
  const subjects = contract.items.map((line) => ({
    id: line.plan_item,
    num: line.plan_item_number,
    title: line.title,
  }));
  if (!subjects.length && contract.plan_item_detail) {
    subjects.push(contract.plan_item_detail);
  }
  const unique = new Map(
    subjects.map((subject) => [
      JSON.stringify([subject.id, subject.title]),
      subject,
    ]),
  );
  return (
    <div className="space-y-2">
      {[...unique].map(([key, subject]) => (
        <div key={key} className="wrap-anywhere whitespace-normal">
          <div>{subject.title || "—"}</div>
          {subject.id != null && (
            <div className="text-muted-foreground text-xs">
              Пункт плана:{" "}
              <Link
                className="text-primary underline-offset-4 hover:underline"
                to={href(ROUTES.PLAN_ITEM, { id: String(subject.id) })}
                onClick={(event) => event.stopPropagation()}>
                {subject.num ?? subject.id}
              </Link>
            </div>
          )}
        </div>
      ))}
      {!unique.size && "—"}
    </div>
  );
}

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
      <DataTableCell>{renderContractSubjects(row.original)}</DataTableCell>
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
      const totals = (row.original as ContractWithPaymentTotals).payment_totals;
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
      const totals = (row.original as ContractWithPaymentTotals).payment_totals;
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
