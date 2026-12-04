import type { PlanItemFull } from "@/shared/api/schema";

import { useMemo, useState } from "react";

import { useCurrentUser } from "@/services/auth";
import { ContractForm, ContractRegistration } from "@/services/contracts";
import { ContractDetailBody } from "@/services/contracts";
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

  const [createOpen, setCreateOpen] = useState(false);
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
          <Button onClick={() => setCreateOpen(true)}>Добавить договор</Button>
        )}
        <Drawer
          open={createOpen}
          onOpenChange={setCreateOpen}
          direction="right">
          <DrawerContent className="h-full data-[vaul-drawer-direction=right]:w-full data-[vaul-drawer-direction=right]:sm:max-w-[72rem]">
            <DrawerHeader>
              <DrawerTitle>Новый договор</DrawerTitle>
            </DrawerHeader>
            <ContractForm
              item={null}
              initialPlan={{
                id: plan.id,
                num: plan.num,
                buyer_detail: plan.buyer_detail as unknown as {
                  id: number;
                } | null,
              }}
              onCancel={() => setCreateOpen(false)}
              onSuccess={(contract) => {
                setSelectedId(contract.id);
                setCreateOpen(false);
              }}
            />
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
                {canEdit && !selectedContract.contract_date && (
                  <div className="bg-yellow-50 p-2">
                    <ContractRegistration
                      key={selectedContract.id}
                      item={selectedContract}
                    />
                  </div>
                )}
                <ContractDetailBody contract={selectedContract} />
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
