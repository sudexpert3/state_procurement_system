import type { Buyer, PlanItemFull } from "@/shared/api/schema";

import { useCallback } from "react";

import { useCurrentUser } from "@/services/auth";
import { rqClient } from "@/shared/api/instance";
import { queryClient } from "@/shared/api/query-client";
import { DetailField } from "@/shared/components/detail-field";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import { Separator } from "@/shared/components/ui/separator";
import { formatMoney } from "@/shared/lib/helpers/format-money";

import { typeLabel } from "../plan-meta";

import { EditableBeneficiaryDepartmentsField } from "./editable-beneficiary-departments-field";
import { EditableBuyerField } from "./editable-buyer-field";

const getTypeLabel = (type: string) =>
  type in typeLabel ? typeLabel[type as keyof typeof typeLabel] : type;

// Сводка по предмету закупки — общий для всех вкладок карточки позиции
// плана блок над табами (раньше часть этих же полей дублировалась в табе
// «Информация», см. CurrentStatus.md).
export const SubjectInfoCard = ({ plan }: { plan: PlanItemFull }) => {
  const { data: currentUser } = useCurrentUser();
  // Прямое редактирование исполнителя (минуя заявку на изменение) —
  // доступно только этим двум ролям, см. core/choices.py (описание прав
  // FINANCIER).
  const canEditDirectly =
    plan.is_active !== false &&
    (currentUser?.role === "ADMIN_MAIN" || currentUser?.role === "FINANCIER");

  // Для PATCH /api/plan_items_details/{id}/ нужен id активной версии
  // PlanItemDetail — PlanItemFull.id (из /api/plan_items/{id}/) это id
  // корневого неизменяемого PlanItem, другая сущность.
  const activeDetailQuery = rqClient.useQuery(
    "get",
    "/api/plan_items_details/",
    { params: { query: { plan_item: plan.id, status: "ACTIVE" } } },
    { enabled: canEditDirectly },
  );
  const activeDetailId = activeDetailQuery.data?.results[0]?.id ?? null;

  const invalidate = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["get", "/api/plan_items/{id}/"],
        }),
        queryClient.invalidateQueries({
          queryKey: ["get", "/api/plan_items/{id}/data-changes/"],
        }),
      ]),
    [],
  );

  return (
    <Card className="ring-0">
      <CardHeader className="px-2">
        <CardTitle className="text-lg font-semibold tracking-wide uppercase">
          План закупки № {plan.num}
        </CardTitle>
      </CardHeader>
      <Separator />
      {/* Три ряда вместо единой grid-сетки (запрос пользователя, 2026-11-27,
          п.4.1) — поля сгруппированы по смыслу: 1) номер/наименование
          предмета, 2) количественно-денежные показатели + исполнитель,
          3) классификация по ОКРБ/тип. Сами поля/компоненты не менялись. */}
      <CardContent className="flex flex-col gap-4 px-2">
        <div className="flex flex-wrap gap-4">
          <DetailField
            label="Номер пункта плана"
            value={plan.num}
            className="w-32 shrink-0 text-green-600 dark:text-green-400"
          />
          <DetailField
            label="Наименование предмета закупки"
            value={plan.title}
            className="min-w-48 flex-1 text-green-600 dark:text-green-400"
          />
        </div>
        <div className="flex flex-wrap gap-4">
          <DetailField
            label="Тип (работа/услуга/товар)"
            value={getTypeLabel(plan.type)}
            className="w-56 shrink-0"
          />
          <DetailField
            label="Ед. измерения"
            value={plan.val_unit}
            className="min-w-32 flex-1"
          />
          <DetailField
            label="Общее количество"
            value={plan.val_amount}
            className="min-w-32 flex-1 text-green-600 dark:text-green-400"
          />
          <DetailField
            label="Общая сумма"
            value={formatMoney(plan.aggregated_cost.total_cost)}
            className="min-w-32 flex-1 text-green-600 dark:text-green-400"
          />
          {/* EditableBuyerField className не принимает (сам рендерит
              DetailField внутри) — оборачиваем, чтобы он тоже участвовал в
              общей раскладке ряда наравне с соседями. */}
          <div className="min-w-32 flex-1">
            <EditableBuyerField
              detailId={activeDetailId}
              // В OpenAPI-схеме buyer_detail типизирован как массив
              // (Buyer[]), но реально бэкенд всегда отдаёт один объект
              // Buyer — см. CurrentStatus.md, раздел "хвосты бэка".
              currentBuyer={plan.buyer_detail as unknown as Buyer | null}
              canEdit={canEditDirectly}
              onSuccess={invalidate}
            />
          </div>
          <div className="min-w-40 flex-1">
            <EditableBeneficiaryDepartmentsField
              detailId={activeDetailId}
              departments={plan.beneficiary_departments ?? []}
              canEdit={canEditDirectly}
              onSuccess={invalidate}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-4">
          <DetailField
            label="Код ОКРБ"
            value={plan.okrb}
            className="w-32 shrink-0"
          />
          <DetailField
            label="Наименование по ОКРБ"
            value={plan.okrb_title}
            className="min-w-48 flex-1"
          />
        </div>
      </CardContent>
    </Card>
  );
};
