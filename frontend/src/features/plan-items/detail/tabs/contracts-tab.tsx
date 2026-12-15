import type { Contract, PlanItemFull } from "@/shared/api/schema";

import { useMemo, useState } from "react";

import { PencilIcon } from "lucide-react";

import { useCurrentUser } from "@/services/auth";
import {
  ContractDetailBody,
  ContractForm,
  ContractRegistration,
} from "@/services/contracts";
import { SectionCard } from "@/shared/components/section-card";
import { Button } from "@/shared/components/ui/button";
import { CardContent } from "@/shared/components/ui/card";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/shared/components/ui/drawer";
import { Skeleton } from "@/shared/components/ui/skeleton";
import { formatMoney } from "@/shared/lib/helpers/format-money";
import { cn } from "@/shared/lib/utils";

import { StatCard } from "../components/stat-card";

import { ContractPickerList, usePlanItemContracts } from "./contract-picker";

// Таб «Договоры» на карточке позиции плана — договоры, привязанные к этому
// пункту через ContractItem (фильтр `?plan_item=` бэкенд добавил 2026-11-17,
// см. CurrentStatus.md). 0 → сообщение, 1 → сразу карточка, >1 → список +
// карточка выбранного.
export const ContractsTab = ({ plan }: { plan: PlanItemFull }) => {
  const { contracts, isLoading, selectedContract, setSelectedId } =
    usePlanItemContracts(plan.id);

  const [editor, setEditor] = useState<{ item: Contract | null } | null>(null);
  const { data: user } = useCurrentUser();
  const canEdit = user?.role === "ADMIN_MAIN" || user?.role === "FINANCIER";
  const planTotal = Number(plan.aggregated_cost?.total_cost ?? 0);
  const contractsTotal = useMemo(
    () => contracts.reduce((sum, c) => sum + Number(c.total_cost), 0),
    [contracts],
  );
  const balance = planTotal - contractsTotal;

  return (
    <SectionCard title="Договоры">
      <CardContent className="space-y-4 px-2">
        {canEdit && (
          <Button onClick={() => setEditor({ item: null })}>
            Добавить договор
          </Button>
        )}
        <Drawer
          open={editor !== null}
          onOpenChange={(open) => {
            if (!open) setEditor(null);
          }}
          direction="right">
          <DrawerContent className="h-full data-[vaul-drawer-direction=right]:w-full data-[vaul-drawer-direction=right]:sm:max-w-[72rem]">
            <DrawerHeader>
              <DrawerTitle>
                {editor?.item
                  ? `Редактирование договора № ${editor.item.number}`
                  : "Новый договор"}
              </DrawerTitle>
            </DrawerHeader>
            {editor && (
              <ContractForm
                item={editor.item}
                initialPlan={{
                  id: plan.id,
                  plan_purchase: plan.plan_purchase,
                  num: plan.num,
                  buyer_detail: plan.buyer_detail as unknown as {
                    id: number;
                  } | null,
                }}
                onCancel={() => setEditor(null)}
                onSuccess={(contract) => {
                  setSelectedId(contract.id);
                  setEditor(null);
                }}
              />
            )}
          </DrawerContent>
        </Drawer>
        {isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : contracts.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            По этому пункту плана договоров нет.
          </p>
        ) : (
          <>
            <div className="flex flex-col gap-4 md:flex-row">
              <StatCard
                title="Общая сумма позиции"
                value={formatMoney(planTotal)}
              />
              <StatCard
                title="Сумма всех договоров"
                value={formatMoney(contractsTotal)}
              />
              <StatCard
                title="Остаток денег по пункту"
                value={formatMoney(balance)}
                valueClassName={cn(balance < 0 && "text-destructive")}
              />
            </div>

            {contracts.length > 1 && (
              <ContractPickerList
                contracts={contracts}
                onSelect={(c) => setSelectedId(c.id)}
              />
            )}

            {selectedContract ? (
              <div className="rounded-md border">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
                  <h3 className="font-medium">
                    Договор № {selectedContract.number}
                  </h3>
                  {canEdit && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setEditor({ item: selectedContract })}>
                      <PencilIcon size={16} aria-hidden="true" />
                      Редактировать договор
                    </Button>
                  )}
                </div>
                {canEdit && !selectedContract.contract_date && (
                  <div className="bg-yellow-50 p-2">
                    <ContractRegistration
                      key={selectedContract.id}
                      item={selectedContract}
                    />
                  </div>
                )}
                <ContractDetailBody contract={selectedContract} plan={plan} />
              </div>
            ) : (
              contracts.length > 1 && (
                <p className="text-muted-foreground text-sm">
                  Выберите договор в списке выше.
                </p>
              )
            )}
          </>
        )}
      </CardContent>
    </SectionCard>
  );
};
