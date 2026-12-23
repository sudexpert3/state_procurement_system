import type { ColumnDef } from "@tanstack/react-table";
import type { ApiSchemas, PlanItemHistoryEvent } from "@/shared/api/schema";

import { useCallback, useMemo, useState } from "react";

import { PencilIcon } from "lucide-react";
import { toast } from "sonner";

import { useCurrentUser } from "@/services/auth";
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
import { handleHttpError } from "@/shared/lib/helpers/handle-http-error";

import { HistoryEventForm } from "./history-event-form";

const invalidate = () =>
  queryClient.invalidateQueries({
    queryKey: ["get", "/api/plan_item_history_events/"],
  });

export const HistoryTab = ({
  planItemId,
  buyerId,
}: {
  planItemId: number;
  buyerId?: number;
}) => {
  const { data: currentUser } = useCurrentUser();
  const canManage =
    currentUser?.role === "ADMIN_MAIN" || currentUser?.role === "FINANCIER";
  const isAssigned = buyerId != null && currentUser?.buyer === buyerId;
  const canAdd =
    canManage || isAssigned || currentUser?.role === "MAIN_PURCHASER";

  const eventTypesQuery = rqClient.useQuery(
    "get",
    "/api/plan_item_history_event_types/",
    {},
  );
  const eventTypes = useMemo(
    () =>
      [...(eventTypesQuery.data ?? [])]
        .filter((type) => type.is_active !== false)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [eventTypesQuery.data],
  );

  const eventsQuery = rqClient.useQuery(
    "get",
    "/api/plan_item_history_events/",
    { params: { query: { plan_item: planItemId, limit: 1000 } } },
  );
  // Последние события сверху — тот же порядок чтения, что у любой ленты
  // истории.
  const events = useMemo(
    () =>
      [...(eventsQuery.data?.results ?? [])].sort(
        (a, b) =>
          new Date(b.occurred_at ?? b.created_at).getTime() -
          new Date(a.occurred_at ?? a.created_at).getTime(),
      ),
    [eventsQuery.data],
  );

  const createMutation = rqClient.useMutation(
    "post",
    "/api/plan_item_history_events/",
  );
  const deleteMutation = rqClient.useMutation(
    "delete",
    "/api/plan_item_history_events/{id}/",
  );
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [editingItem, setEditingItem] = useState<PlanItemHistoryEvent | null>(
    null,
  );

  const handleAddEvent = (eventTypeId: number) => {
    createMutation.mutate(
      {
        // readonly-поля (id/event_type_detail/created_at) DRF игнорирует на
        // вход, но без них объектный литерал не проходит структурную
        // проверку типа — тот же приём, что и в остальных create-мутациях
        // проекта (см. department-limit-form.tsx): реальное тело без
        // readonly-полей, приведённое к полному типу через unknown.
        body: {
          plan_item: planItemId,
          event_type: eventTypeId,
        } as unknown as ApiSchemas["PlanItemHistoryEvent"],
      },
      {
        onSuccess: () => {
          toast.success("Событие добавлено");
          invalidate();
        },
        onError: (error) =>
          handleHttpError(error, "Не удалось добавить событие", true),
      },
    );
  };

  const handleDelete = useCallback(
    (id: number) => {
      setDeletingId(id);
      deleteMutation.mutate(
        { params: { path: { id } } },
        {
          onSuccess: () => {
            setDeletingId(null);
            invalidate();
            toast.success("Событие удалено");
          },
          onError: (error) => {
            setDeletingId(null);
            handleHttpError(error, "Не удалось удалить событие", true);
          },
        },
      );
    },
    [deleteMutation],
  );

  const columns = useMemo<ColumnDef<PlanItemHistoryEvent>[]>(() => {
    const base: ColumnDef<PlanItemHistoryEvent>[] = [
      {
        accessorKey: "occurred_at",
        header: "Дата",
        cell: ({ getValue }) => {
          const value = getValue<string | undefined>();
          return value
            ? new Date(value).toLocaleString("ru-RU", {
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })
            : formatDate(value);
        },
      },
      {
        id: "event_type",
        header: "Событие",
        cell: ({ row }) => row.original.event_type_detail.name,
      },
      {
        accessorKey: "note",
        header: "Примечание",
        cell: ({ getValue }) => getValue<string>() || "—",
      },
      {
        id: "user",
        header: "Пользователь",
        cell: ({ row }) => row.original.user_detail?.username ?? "Не указан",
      },
    ];

    if (!canManage && !isAssigned) return base;

    return [
      {
        id: "actions",
        size: 70,
        cell: ({ row }) => (
          <DataTableCell>
            {(canManage ||
              row.original.user_detail?.id === currentUser?.id) && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setEditingItem(row.original)}>
                <PencilIcon size={16} className="text-muted-foreground" />
              </Button>
            )}
            {canManage && (
              <DeleteButton
                onConfirm={() => handleDelete(row.original.id)}
                isPending={deletingId === row.original.id}
              />
            )}
          </DataTableCell>
        ),
        enableSorting: false,
        enableHiding: false,
      },
      ...base,
    ];
  }, [canManage, currentUser?.id, deletingId, handleDelete, isAssigned]);

  return (
    <SectionCard title="История реализации">
      <CardContent className="space-y-4 px-2">
        {canAdd &&
          (eventTypesQuery.isLoading ? (
            <Skeleton className="h-9 w-full" />
          ) : (
            <div className="flex flex-wrap gap-2">
              {eventTypes.map((type) => (
                <Button
                  key={type.id}
                  variant="outline"
                  size="sm"
                  disabled={createMutation.isPending}
                  onClick={() => handleAddEvent(type.id)}>
                  {type.name}
                </Button>
              ))}
            </div>
          ))}

        <DataTable
          data={events}
          columns={columns}
          isLoading={eventsQuery.isLoading}
          pagination={false}
        />
      </CardContent>

      <HistoryEventForm
        open={editingItem !== null}
        item={editingItem}
        eventTypes={eventTypes}
        onClose={() => setEditingItem(null)}
        onSuccess={invalidate}
      />
    </SectionCard>
  );
};
