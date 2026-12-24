import type { ApiSchemas, Contract, PlanItemFull } from "@/shared/api/schema";
import type { QuarterlyCodeTarget } from "./quarterly-finance-code-editor";
import type { FundingCodes } from "./quarterly-finance-codes";

import { useState } from "react";

import { PencilIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";

import { useCurrentUser } from "@/services/auth";
import { rqClient } from "@/shared/api/instance";
import { queryClient } from "@/shared/api/query-client";
import { DeleteButton } from "@/shared/components/delete-button";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { Skeleton } from "@/shared/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components/ui/table";
import { formatByn } from "@/shared/lib/helpers/format-money";
import { handleHttpError } from "@/shared/lib/helpers/handle-http-error";

import { EditablePlannedCostField } from "./editable-planned-cost-field";
import { QuarterlyFinanceCodeEditor } from "./quarterly-finance-code-editor";
import { quarterlyCodeLabels } from "./quarterly-finance-codes";
import { getQuarterlyFinanceGroups } from "./quarterly-finance-rows";
import { getQuarterlyFinanceYears } from "./quarterly-finance-years";

const QUARTER_LABELS = {
  Q1: "I квартал",
  Q2: "II квартал",
  Q3: "III квартал",
  Q4: "IV квартал",
} as const;

export type QuarterlyPaymentTarget = {
  year: number;
  quarter: ApiSchemas["ContractQuarterlyFinance"]["quarter"];
  codes: FundingCodes;
};

function FinanceAmount({
  cents,
  highlight,
}: {
  cents: number;
  highlight: boolean;
}) {
  const amount = formatByn(cents / 100);
  return highlight ? (
    <Badge variant="destructive" className="h-auto text-base">
      {amount}
    </Badge>
  ) : (
    amount
  );
}

export const QuarterlyFinanceTable = ({
  contract,
  plan: currentPlan,
  allowCodeEditing = false,
  onAddPayment,
}: {
  contract: Contract;
  plan?: PlanItemFull;
  allowCodeEditing?: boolean;
  onAddPayment?: (target: QuarterlyPaymentTarget) => void;
}) => {
  const { data: user } = useCurrentUser();
  const canEdit = user?.role === "ADMIN_MAIN" || user?.role === "FINANCIER";
  const planId = contract.plan_item ?? 0;
  const planQuery = rqClient.useQuery(
    "get",
    "/api/plan_items/{id}/",
    { params: { path: { id: planId } } },
    { enabled: !currentPlan && planId > 0 },
  );
  const plan = currentPlan ?? (planQuery.data as PlanItemFull | undefined);
  const purchaseId = plan?.plan_purchase ?? 0;
  const purchaseQuery = rqClient.useQuery(
    "get",
    "/api/purchases/{id}/",
    { params: { path: { id: purchaseId } } },
    { enabled: purchaseId > 0 },
  );
  const years = getQuarterlyFinanceYears(
    contract,
    plan,
    purchaseQuery.data?.year,
  );

  if (planQuery.isLoading || purchaseQuery.isLoading) {
    return <Skeleton className="h-24 w-full" />;
  }

  return (
    <div className="space-y-4">
      {years.map((year) => (
        <QuarterlyFinanceYear
          key={year}
          contract={contract}
          plan={plan}
          year={year}
          canEdit={canEdit}
          canEditCodes={canEdit && allowCodeEditing}
          onAddPayment={onAddPayment}
        />
      ))}
    </div>
  );
};

function QuarterlyFinanceYear({
  contract,
  plan,
  year,
  canEdit,
  canEditCodes,
  onAddPayment,
}: {
  contract: Contract;
  plan?: PlanItemFull;
  year: number;
  canEdit: boolean;
  canEditCodes: boolean;
  onAddPayment?: (target: QuarterlyPaymentTarget) => void;
}) {
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [codeTarget, setCodeTarget] = useState<QuarterlyCodeTarget | null>(
    null,
  );

  const query = rqClient.useQuery("get", "/api/contract_quarterly_finance/", {
    params: {
      query: {
        contract: contract.id,
        year,
        limit: 10000,
      },
    },
  });

  const deleteMutation = rqClient.useMutation(
    "delete",
    "/api/contract_quarterly_finance/{id}/",
  );

  const handleDelete = (id: number) => {
    setDeletingId(id);
    deleteMutation.mutate(
      { params: { path: { id } } },
      {
        onSuccess: () => {
          setDeletingId(null);
          queryClient.invalidateQueries({
            queryKey: ["get", "/api/contract_quarterly_finance/"],
          });
          toast.success("Запись квартального плана удалена");
        },
        onError: (error) => {
          setDeletingId(null);
          handleHttpError(error, "Не удалось удалить запись", true);
        },
      },
    );
  };

  const entries = query.data?.results ?? [];
  const contractTotal = Math.round(Number(contract.total_cost) * 100);

  return (
    <section className="space-y-2" aria-label={`Финансовый год ${year}`}>
      <h3 className="text-base font-medium">{year} год</h3>
      {query.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : query.isError ? (
        <p role="alert">Не удалось загрузить квартальный план.</p>
      ) : (
        <Table className="text-base">
          <TableHeader>
            <TableRow>
              <TableHead>Квартал</TableHead>
              <TableHead>Экономический код</TableHead>
              <TableHead>Код ЭКР внутренний</TableHead>
              <TableHead>План (правится вручную)</TableHead>
              <TableHead>Факт (авторасчёт по платежам)</TableHead>
              <TableHead>Остаток</TableHead>
              {canEdit && <TableHead>Действия</TableHead>}
            </TableRow>
          </TableHeader>
          {getQuarterlyFinanceGroups(contract, plan, entries, year).map(
            (group) => (
              <TableBody key={group.key}>
                {group.rows.map(
                  ({
                    quarter,
                    codes,
                    saved,
                    imported,
                    planned,
                    hasPlan,
                    actual,
                    unassigned,
                  }) => {
                    const editable =
                      saved ??
                      (!codes.economic &&
                      !codes.internal &&
                      imported.length === 1
                        ? imported[0]
                        : undefined);
                    const editAllowed = canEdit && (!unassigned || hasPlan);
                    const remainder = planned - actual;
                    return (
                      <TableRow key={quarter}>
                        <TableCell>{QUARTER_LABELS[quarter]}</TableCell>
                        {(["economic", "internal"] as const).map((field) => (
                          <TableCell key={field}>
                            <div className="flex items-center gap-2">
                              {canEditCodes && imported.length === 0 && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="size-5"
                                  aria-label={`Изменить: ${quarterlyCodeLabels[field]}, ${QUARTER_LABELS[quarter]}, ${year}`}
                                  onClick={() =>
                                    setCodeTarget({
                                      field,
                                      quarter,
                                      codes,
                                      saved,
                                    })
                                  }>
                                  <PencilIcon
                                    size={12}
                                    className="text-muted-foreground"
                                  />
                                </Button>
                              )}
                              {field === "economic"
                                ? (codes.economic?.code_api ??
                                  (unassigned ? "Без однозначного кода" : "—"))
                                : (codes.internal?.code ?? "—")}
                            </div>
                          </TableCell>
                        ))}
                        <TableCell>
                          <div className="flex items-center gap-2">
                            {editAllowed &&
                              (editable ? (
                                <EditablePlannedCostField
                                  id={editable.id}
                                  plannedCost={editable.planned_cost ?? "0"}
                                  canEdit
                                  actionOnly
                                />
                              ) : (
                                <EditablePlannedCostField
                                  contractId={contract.id}
                                  year={year}
                                  quarter={quarter}
                                  economicClass={codes.economic?.id}
                                  internalEconomicClass={codes.internal?.id}
                                  initialPlannedCost={
                                    hasPlan
                                      ? (planned / 100).toFixed(2)
                                      : undefined
                                  }
                                  canEdit
                                  actionOnly
                                />
                              ))}
                            {hasPlan ? formatByn(planned / 100) : "—"}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            {canEdit && onAddPayment && (
                              <Button
                                type="button"
                                variant="outline"
                                size="icon-sm"
                                aria-label="Добавить платёж"
                                title="Добавить платёж"
                                onClick={() =>
                                  onAddPayment({ year, quarter, codes })
                                }>
                                <PlusIcon aria-hidden="true" />
                              </Button>
                            )}
                            {formatByn(actual / 100)}
                          </div>
                        </TableCell>
                        <TableCell>
                          <FinanceAmount
                            cents={remainder}
                            highlight={remainder < 0}
                          />
                        </TableCell>
                        {canEdit && (
                          <TableCell>
                            {saved && (
                              <DeleteButton
                                onConfirm={() => handleDelete(saved.id)}
                                isPending={deletingId === saved.id}
                                description={
                                  imported.length
                                    ? "Будет восстановлена сумма из спецификации."
                                    : "Плановая сумма за квартал будет удалена."
                                }
                              />
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  },
                )}
                <TableRow className="bg-muted/50 font-medium">
                  <TableHead scope="row" colSpan={3}>
                    Итого
                  </TableHead>
                  <TableCell>
                    <FinanceAmount
                      cents={group.planned}
                      highlight={group.planned > contractTotal}
                    />
                  </TableCell>
                  <TableCell>
                    <FinanceAmount
                      cents={group.actual}
                      highlight={group.actual < 0}
                    />
                  </TableCell>
                  <TableCell>
                    {formatByn((group.planned - group.actual) / 100)}
                  </TableCell>
                  {canEdit && <TableCell />}
                </TableRow>
              </TableBody>
            ),
          )}
        </Table>
      )}
      {codeTarget && (
        <QuarterlyFinanceCodeEditor
          contractId={contract.id}
          year={year}
          quarterLabel={QUARTER_LABELS[codeTarget.quarter]}
          target={codeTarget}
          onClose={() => setCodeTarget(null)}
        />
      )}
    </section>
  );
}
