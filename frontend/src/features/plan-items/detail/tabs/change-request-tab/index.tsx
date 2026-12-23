import { useState } from "react";

import { useNavigate } from "react-router";
import { toast } from "sonner";

import { useCurrentUser } from "@/services/auth";
import {
  CHANGE_REQUEST_KIND_LABELS,
  ChangeRequestActions,
  useCreateChangeRequest,
  usePlanItemChangeRequestsQuery,
} from "@/services/change-requests";
import { rqClient } from "@/shared/api/instance";
import { queryClient } from "@/shared/api/query-client";
import { SectionCard } from "@/shared/components/section-card";
import { Button } from "@/shared/components/ui/button";
import { Skeleton } from "@/shared/components/ui/skeleton";
import { handleHttpError } from "@/shared/lib/helpers/handle-http-error";
import { ROUTES } from "@/shared/model/routes";

import { PlanDataEditor } from "./draft-editor";
import { ReasonDialog } from "./reason-dialog";

type DialogState = "PLAN_ITEM_CHANGE" | "PLAN_ITEM_EXCLUSION" | null;

export const ChangeRequestTab = ({
  planItemId,
  isPublic,
  isPendingCreation,
}: {
  planItemId: number;
  isPublic: boolean;
  isPendingCreation: boolean;
}) => {
  const [dialog, setDialog] = useState<DialogState>(null);
  const navigate = useNavigate();

  const { data, isLoading } = usePlanItemChangeRequestsQuery(planItemId);
  const { create, isPending: isCreating } = useCreateChangeRequest();
  const { data: user } = useCurrentUser();
  const isDepartmentFinancier = user?.role === "DEPARTMENT_FINANCIER";
  const canSend =
    user?.role === "ADMIN_MAIN" || user?.role === "MAIN_PURCHASER";
  const send = rqClient.useMutation(
    "post",
    "/api/change_requests/{id}/send-to-portal/",
  );

  const openRequest = data?.results.find(
    (item) => item.status === "DRAFT" || item.status === "ON_REVIEW",
  );
  const history = data?.results.filter((item) => item !== openRequest) ?? [];

  const handleCreate = (reason: string) => {
    if (!dialog) return;

    create(
      { plan_item: planItemId, kind: dialog, reason: reason || undefined },
      {
        onSuccess: () => {
          setDialog(null);
          toast.success("Заявка создана");
        },
        onError: (error) =>
          handleHttpError(error, "Не удалось создать заявку", true),
      },
    );
  };

  if (isLoading) {
    return <Skeleton className="h-24 w-full" />;
  }

  return (
    <div className="flex flex-col gap-4">
      {!openRequest && !isPendingCreation && (
        <div className="flex gap-2">
          <Button onClick={() => setDialog("PLAN_ITEM_CHANGE")}>
            Изменить позицию
          </Button>
          {!isDepartmentFinancier && (
            <Button
              variant="destructive"
              onClick={() => setDialog("PLAN_ITEM_EXCLUSION")}>
              Исключить позицию
            </Button>
          )}
        </div>
      )}

      {openRequest && (
        <SectionCard
          title={`Заявка №${openRequest.id} — ${CHANGE_REQUEST_KIND_LABELS[openRequest.kind]}`}>
          <div className="flex flex-col gap-4 px-2 py-4">
            {(openRequest.kind === "PLAN_ITEM_CHANGE" ||
              openRequest.kind === "PLAN_ITEM_CREATION") && (
              <PlanDataEditor
                changeRequestId={openRequest.id}
                showDistribution={!isPublic || openRequest.department != null}
                review={openRequest.status === "ON_REVIEW"}
                departmentId={
                  isDepartmentFinancier
                    ? (user.department ?? undefined)
                    : undefined
                }
              />
            )}
            <ChangeRequestActions
              item={openRequest}
              onDeleted={
                isPendingCreation
                  ? () => navigate(ROUTES.CHANGE_REQUESTS)
                  : undefined
              }
            />
          </div>
        </SectionCard>
      )}

      {history.length > 0 && (
        <SectionCard title="История заявок по этой позиции">
          <div className="flex flex-col gap-2 px-2 py-4 text-sm">
            {history.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2">
                <span>
                  №{item.id} — {CHANGE_REQUEST_KIND_LABELS[item.kind]}
                </span>
                {item.portal_status === "DRAFT_APPROVED" && canSend ? (
                  <Button
                    size="sm"
                    disabled={send.isPending}
                    onClick={() =>
                      send.mutate(
                        { params: { path: { id: item.id } } },
                        {
                          onSuccess: () => {
                            void queryClient.invalidateQueries({
                              queryKey: ["get", "/api/change_requests/"],
                            });
                            toast.success(
                              "Черновик отправлен. Подпишите его ЭЦП на ЭТП.",
                            );
                          },
                          onError: (error) =>
                            handleHttpError(
                              error,
                              "Не удалось отправить черновик на ЭТП",
                              true,
                            ),
                        },
                      )
                    }>
                    Отправить на ЭТП
                  </Button>
                ) : (
                  <span className="text-muted-foreground">
                    {item.portal_status === "UPLOAD"
                      ? "Отправлено на ЭТП"
                      : item.status_display}
                  </span>
                )}
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      <ReasonDialog
        open={dialog === "PLAN_ITEM_CHANGE"}
        title="Создать заявку на изменение позиции"
        description="Обоснование опционально — можно уточнить позже перед отправкой на проверку."
        onOpenChange={(open) => !open && setDialog(null)}
        onConfirm={handleCreate}
        isPending={isCreating}
      />
      <ReasonDialog
        open={dialog === "PLAN_ITEM_EXCLUSION"}
        title="Создать заявку на исключение позиции"
        description="Обоснование обязательно — заявка сразу уйдёт на проверку финансисту."
        required
        onOpenChange={(open) => !open && setDialog(null)}
        onConfirm={handleCreate}
        isPending={isCreating}
      />
    </div>
  );
};
