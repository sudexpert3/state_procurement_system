import type { Contract, PlanItemFull } from "@/shared/api/schema";

import { useMemo, useState } from "react";

import { ChevronDownIcon, PencilIcon } from "lucide-react";

import { hasScopedProcurementAccess, useCurrentUser } from "@/services/auth";
import {
  ContractDetailBody,
  ContractForm,
  ContractRegistration,
  EditablePaymentTermsField,
  type QuarterlyPaymentTarget,
} from "@/services/contracts";
import { PaymentForm } from "@/services/payments";
import { rqClient } from "@/shared/api/instance";
import { queryClient } from "@/shared/api/query-client";
import { SectionCard } from "@/shared/components/section-card";
import { Button } from "@/shared/components/ui/button";
import { CardContent } from "@/shared/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/shared/components/ui/collapsible";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/shared/components/ui/drawer";
import { Skeleton } from "@/shared/components/ui/skeleton";
import { formatDate } from "@/shared/lib/helpers/format-date";
import { formatByn, formatMoney } from "@/shared/lib/helpers/format-money";
import { cn } from "@/shared/lib/utils";

import { StatCard } from "../components/stat-card";

import { ContractPaymentBalance } from "./contract-payment-balance";
import { getContractPaymentTotals } from "./contract-payment-totals";
import { usePlanItemContracts } from "./contract-picker";

function getPlanItemContractCents(contract: Contract, planId: number) {
  if (!contract.items.length && contract.plan_item === planId) {
    return Math.round(Number(contract.total_cost) * 100);
  }
  return contract.items.reduce(
    (total, line) =>
      line.plan_item === planId
        ? total + Math.round(Number(line.contract_cost) * 100)
        : total,
    0,
  );
}

const ContractCard = ({
  contract,
  plan,
  buyerName,
  defaultOpen,
  onEdit,
  onAddPayment,
}: {
  contract: Contract;
  plan: PlanItemFull;
  buyerName?: string;
  defaultOpen: boolean;
  onEdit?: () => void;
  onAddPayment?: (target: QuarterlyPaymentTarget) => void;
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const { paidCents, balanceCents, totalCents } =
    getContractPaymentTotals(contract);
  const mainFields = [
    { label: "Контрагент", value: contract.supplier_detail.name },
    {
      label: "Дата заключения",
      value: formatDate(contract.contract_date ?? undefined),
    },
    {
      label: "Сумма договора по пункту плана",
      value: formatByn(getPlanItemContractCents(contract, plan.id) / 100),
    },
    { label: "Сумма оплат по договору", value: formatByn(paidCents / 100) },
    {
      label: "Остаток денег по договору",
      value: (
        <ContractPaymentBalance
          balanceCents={balanceCents}
          totalCents={totalCents}
          className="text-lg font-bold"
        />
      ),
    },
  ];
  const otherFields = [
    {
      label: "Дата поступления в ООБФиЦ",
      value: formatDate(contract.received_date),
    },
    {
      label: "Плановая дата исполнения",
      value: formatDate(contract.planned_delivery_date),
    },
    { label: "Закупщик", value: buyerName },
  ];

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="rounded-md border">
      <div className="flex items-start justify-between gap-2 px-4 py-2">
        <h3 className="min-w-0 text-xl font-bold wrap-break-word">
          Договор № {contract.number}
        </h3>
        <div className="flex shrink-0 items-center gap-1">
          {onEdit && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`Редактировать договор № ${contract.number}`}
              onClick={onEdit}>
              <PencilIcon size={16} aria-hidden="true" />
              <span className="hidden sm:inline">Редактировать договор</span>
            </Button>
          )}
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`${open ? "Свернуть" : "Раскрыть"} договор № ${contract.number}`}>
              <ChevronDownIcon
                aria-hidden="true"
                className="size-5 transition-transform group-data-[state=open]/button:rotate-180"
              />
            </Button>
          </CollapsibleTrigger>
        </div>
      </div>

      <dl className="space-y-2 px-4 pt-1 pb-3">
        <div className="flex flex-wrap gap-x-6 gap-y-1">
          {mainFields.map(({ label, value }) => (
            <div key={label} className="min-w-0 wrap-break-word">
              <dt className="inline">{label}: </dt>
              <dd className="inline text-lg font-bold">{value || "—"}</dd>
            </div>
          ))}
        </div>
        <div>
          <dt className="flex items-center gap-1">
            Условия оплаты:
            {open && onEdit && (
              <EditablePaymentTermsField
                contractId={contract.id}
                paymentTerms={contract.payment_terms ?? null}
                canEdit
                actionOnly
              />
            )}
          </dt>
          <dd className="text-lg font-bold wrap-break-word whitespace-pre-line">
            {contract.payment_terms || "—"}
          </dd>
        </div>
        <div className="grid gap-x-4 gap-y-2 sm:grid-cols-3">
          {otherFields.map(({ label, value }) => (
            <div key={label}>
              <dt className="text-muted-foreground text-xs">{label}</dt>
              <dd className="text-lg font-bold wrap-break-word">
                {value || "—"}
              </dd>
            </div>
          ))}
        </div>
      </dl>

      <CollapsibleContent className="space-y-2 border-t">
        {onEdit && !contract.contract_date && (
          <div className="bg-yellow-50 p-2">
            <ContractRegistration item={contract} />
          </div>
        )}
        <ContractDetailBody
          contract={contract}
          plan={plan}
          showSummary={false}
          allowCodeEditing
          onAddPayment={onAddPayment}
        />
      </CollapsibleContent>
    </Collapsible>
  );
};

export const ContractsTab = ({ plan }: { plan: PlanItemFull }) => {
  const { contracts, contractCount, isLoading } = usePlanItemContracts(plan.id);

  const [editor, setEditor] = useState<{ item: Contract | null } | null>(null);
  const [savedContractId, setSavedContractId] = useState<number | null>(null);
  const [paymentDraft, setPaymentDraft] = useState<{
    contract: Contract;
    target: QuarterlyPaymentTarget;
  } | null>(null);
  const { data: user } = useCurrentUser();
  const { data: buyers } = rqClient.useQuery("get", "/api/buyers/", undefined, {
    enabled: contracts.length > 0,
  });
  const buyerNames = new Map(
    buyers?.map((buyer) => [buyer.id, buyer.shot_name]),
  );
  const canEdit = user?.role === "ADMIN_MAIN" || user?.role === "FINANCIER";
  const canCreate =
    plan.is_active !== false &&
    (canEdit ||
      (user?.role === "DEPARTMENT_FINANCIER" &&
        plan.economic_details.some((row) =>
          row.cost_departments.some(
            (share) =>
              share.status === "ACTIVE" &&
              share.department_detail.id === user.department,
          ),
        )));
  const planTotal = Number(plan.aggregated_cost?.total_cost ?? 0);
  const contractsTotal = useMemo(
    () =>
      contracts.reduce(
        (sum, contract) => sum + getPlanItemContractCents(contract, plan.id),
        0,
      ) / 100,
    [contracts, plan.id],
  );
  const balance = planTotal - contractsTotal;

  return (
    <SectionCard title="Договоры">
      <CardContent className="space-y-4 px-2">
        {canCreate && (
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
                key={editor.item?.id ?? "new"}
                item={editor.item}
                initialPlan={{
                  id: plan.id,
                  plan_purchase: plan.plan_purchase,
                  num: plan.num,
                  title: plan.title,
                  buyer_detail: plan.buyer_detail as unknown as {
                    id: number;
                  } | null,
                }}
                onCancel={() => setEditor(null)}
                onOpenLinkedContract={(contract) =>
                  setEditor({ item: contract })
                }
                onSuccess={(contract) => {
                  setSavedContractId(contract.id);
                  setEditor(null);
                }}
              />
            )}
          </DrawerContent>
        </Drawer>
        {isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <>
            <div className="flex flex-col gap-4 md:flex-row">
              <StatCard
                title="Общая сумма позиции"
                value={formatMoney(planTotal)}
              />
              <StatCard
                title="Количество договоров"
                value={String(contractCount)}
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

            {contracts.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                По этому пункту плана договоров нет.
              </p>
            ) : (
              <ul className="space-y-3">
                {contracts.map((contract) => (
                  <li key={contract.id}>
                    <ContractCard
                      contract={contract}
                      plan={plan}
                      buyerName={
                        contract.buyer == null
                          ? undefined
                          : buyerNames.get(contract.buyer)
                      }
                      defaultOpen={
                        contractCount === 1 || contract.id === savedContractId
                      }
                      onEdit={
                        canEdit
                          ? () => setEditor({ item: contract })
                          : undefined
                      }
                      onAddPayment={
                        hasScopedProcurementAccess(user)
                          ? undefined
                          : (target) => setPaymentDraft({ contract, target })
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {paymentDraft && (
          <PaymentForm
            open
            item={null}
            fixedContract={paymentDraft.contract}
            plan={plan}
            initialQuarter={paymentDraft.target}
            onClose={() => setPaymentDraft(null)}
            onSuccess={() =>
              void queryClient.invalidateQueries({
                queryKey: ["get", "/api/payments/"],
              })
            }
          />
        )}
      </CardContent>
    </SectionCard>
  );
};
