import type { ColumnDef } from "@tanstack/react-table";
import type { PlanItemFull, TreasuryPayment } from "@/shared/api/schema";

import { useCallback, useMemo, useState } from "react";

import { PencilIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";

import { hasScopedProcurementAccess, useCurrentUser } from "@/services/auth";
import { QuarterlyFinanceTable } from "@/services/contracts";
import { invalidateContractPayments, PaymentForm } from "@/services/payments";
import { rqClient } from "@/shared/api/instance";
import { queryClient } from "@/shared/api/query-client";
import { DataTable } from "@/shared/components/data-table/data-table";
import { DataTableCell } from "@/shared/components/data-table/data-table-cell";
import { DeleteButton } from "@/shared/components/delete-button";
import { SectionCard } from "@/shared/components/section-card";
import { Button } from "@/shared/components/ui/button";
import { CardContent } from "@/shared/components/ui/card";
import { Skeleton } from "@/shared/components/ui/skeleton";
import { formatDate } from "@/shared/lib/helpers/format-date";
import { formatByn } from "@/shared/lib/helpers/format-money";

import { ContractPickerList, usePlanItemContracts } from "./contract-picker";

const invalidatePayments = () =>
  queryClient.invalidateQueries({ queryKey: ["get", "/api/payments/"] });

const columns = (
  onEdit: (item: TreasuryPayment) => void,
  onDelete: (id: number) => void,
  deletingId: number | null,
): ColumnDef<TreasuryPayment>[] => [
  {
    id: "actions",
    size: 50,
    cell: ({ row }) => (
      <DataTableCell>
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
    cell: ({ getValue }) => formatDate(getValue<string | undefined>()),
  },
  {
    accessorKey: "amount",
    header: "Сумма",
    cell: ({ getValue }) => formatByn(getValue<string>()),
  },
  {
    id: "kind",
    header: "Вид платежа",
    cell: ({ row }) => row.original.kind_detail?.name ?? "—",
  },
  {
    accessorKey: "notice",
    header: "Примечание",
    cell: ({ getValue }) => getValue<string | null>() ?? "—",
  },
];

export const PaymentsTab = ({ plan }: { plan: PlanItemFull }) => {
  const { data: user } = useCurrentUser();
  const readOnly = hasScopedProcurementAccess(user);
  const { contracts, isLoading, selectedContract, setSelectedId } =
    usePlanItemContracts(plan.id);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<TreasuryPayment | null>(null);
  const [directPayment, setDirectPayment] = useState(false);

  const directPayments = rqClient.useQuery("get", "/api/payments/", {
    params: { query: { plan_item: plan.id, limit: 1000 } },
  });

  const paymentsQuery = rqClient.useQuery(
    "get",
    "/api/payments/",
    { params: { query: { contract: selectedContract?.id, limit: 1000 } } },
    { enabled: selectedContract !== null },
  );

  const deleteMutation = rqClient.useMutation("delete", "/api/payments/{id}/");
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const handleAdd = () => {
    setDirectPayment(false);
    setEditingItem(null);
    setDrawerOpen(true);
  };
  const handleEdit = useCallback(
    (item: TreasuryPayment) => {
      setDirectPayment(item.plan_item === plan.id);
      setEditingItem(item);
      setDrawerOpen(true);
    },
    [plan.id],
  );
  const handleDelete = useCallback(
    (id: number) => {
      setDeletingId(id);
      deleteMutation.mutate(
        { params: { path: { id } } },
        {
          onSuccess: () => {
            setDeletingId(null);
            invalidatePayments();
            invalidateContractPayments();
            toast.success("Платёж удалён");
          },
          onError: () => {
            setDeletingId(null);
            toast.error("Не удалось удалить платёж");
          },
        },
      );
    },
    [deleteMutation],
  );

  const paymentColumns = useMemo(
    () =>
      columns(handleEdit, handleDelete, deletingId).filter(
        (column) => !readOnly || column.id !== "actions",
      ),
    [handleEdit, handleDelete, deletingId, readOnly],
  );

  return (
    <SectionCard title="Платежи">
      <CardContent className="space-y-4 px-2">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">
              Платежи по позиции без договора
            </p>
            {!readOnly && plan.is_active !== false && (
              <Button
                size="sm"
                onClick={() => {
                  setEditingItem(null);
                  setDirectPayment(true);
                  setDrawerOpen(true);
                }}>
                <PlusIcon size={16} />
                Добавить платёж
              </Button>
            )}
          </div>
          <DataTable
            data={directPayments.data?.results ?? []}
            columns={paymentColumns}
            isLoading={directPayments.isLoading}
            pagination={false}
          />
        </div>
        {isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : contracts.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            По этому пункту плана договоров нет.
          </p>
        ) : (
          <>
            <ContractPickerList
              contracts={contracts}
              onSelect={(c) => setSelectedId(c.id)}
            />

            {!selectedContract ? (
              contracts.length > 1 && (
                <p className="text-muted-foreground text-sm">
                  Выберите договор в списке выше.
                </p>
              )
            ) : (
              <div className="space-y-4 rounded-md border p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">
                    Договор № {selectedContract.number}
                  </p>
                  {!readOnly && (
                    <Button size="sm" onClick={handleAdd}>
                      <PlusIcon size={16} />
                      Добавить платёж
                    </Button>
                  )}
                </div>

                <DataTable
                  data={paymentsQuery.data?.results ?? []}
                  columns={paymentColumns}
                  cellClassName="text-[16px]"
                  isLoading={paymentsQuery.isLoading}
                  pagination={false}
                />

                <div>
                  <p className="mb-2 text-sm font-medium">
                    Квартальный план/факт
                  </p>
                  <QuarterlyFinanceTable
                    key={selectedContract.id}
                    contract={selectedContract}
                    plan={plan}
                  />
                </div>
              </div>
            )}
          </>
        )}
        {drawerOpen && (
          <PaymentForm
            open={drawerOpen}
            item={editingItem}
            fixedContract={
              directPayment ? undefined : (selectedContract ?? undefined)
            }
            directPlanPayment={directPayment}
            plan={plan}
            onClose={() => setDrawerOpen(false)}
            onSuccess={invalidatePayments}
          />
        )}
      </CardContent>
    </SectionCard>
  );
};
