import type { ColumnDef } from "@tanstack/react-table";
import type { Contract } from "@/shared/api/schema";

import { useMemo } from "react";

import { DataTable } from "@/shared/components/data-table/data-table";
import { Badge } from "@/shared/components/ui/badge";
import { formatDate } from "@/shared/lib/helpers/format-date";
import { formatByn } from "@/shared/lib/helpers/format-money";

import { ContractPaymentBalance } from "../contract-payment-balance";
import { getContractPaymentTotals } from "../contract-payment-totals";

type ContractRow = Contract & ReturnType<typeof getContractPaymentTotals>;

const columns: ColumnDef<ContractRow>[] = [
  { accessorKey: "number", header: "№ договора" },
  {
    accessorKey: "contract_date",
    header: "Дата заключения",
    cell: ({ getValue }) => formatDate(getValue<string | undefined>()),
  },
  {
    id: "supplier",
    header: "Поставщик",
    cell: ({ row }) => row.original.supplier_detail.name,
  },
  {
    accessorKey: "total_cost",
    header: "Сумма договора",
    cell: ({ getValue }) => formatByn(getValue<string>()),
  },
  {
    accessorKey: "paidCents",
    header: "Сумма оплат",
    cell: ({ getValue }) => formatByn(getValue<number>() / 100),
  },
  {
    accessorKey: "balanceCents",
    header: "Остаток по договору",
    cell: ({ row }) => (
      <ContractPaymentBalance
        balanceCents={row.original.balanceCents}
        totalCents={row.original.totalCents}
        className="text-[18px]"
      />
    ),
  },
  {
    id: "urgent",
    header: "",
    cell: ({ row }) =>
      row.original.is_urgent_warning ? (
        <Badge variant="destructive" className="h-auto text-[18px]">
          Осталось {row.original.days_remaining} дн.
        </Badge>
      ) : null,
  },
];

export const ContractPickerList = ({
  contracts,
  onSelect,
}: {
  contracts: Contract[];
  onSelect: (contract: Contract) => void;
}) => {
  const rows = useMemo(
    () =>
      contracts.map((contract) => ({
        ...contract,
        ...getContractPaymentTotals(contract),
      })),
    [contracts],
  );

  return (
    <DataTable
      data={rows}
      columns={columns}
      cellClassName="text-[18px] leading-normal"
      pagination={false}
      getRow={rows.length > 1 ? onSelect : undefined}
    />
  );
};
