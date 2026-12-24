import type { Contract, PlanItemFull } from "@/shared/api/schema";

import { href, Link } from "react-router";

import { useCurrentUser } from "@/services/auth";
import { rqClient } from "@/shared/api/instance";
import { DetailField } from "@/shared/components/detail-field";
import { Badge } from "@/shared/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components/ui/table";
import { formatDate } from "@/shared/lib/helpers/format-date";
import { formatByn } from "@/shared/lib/helpers/format-money";
import { ROUTES } from "@/shared/model/routes";

import { EditablePaymentTermsField } from "./editable-payment-terms-field";
import {
  QuarterlyFinanceTable,
  type QuarterlyPaymentTarget,
} from "./quarterly-finance-table";

type Props = {
  contract: Contract;
  plan?: PlanItemFull;
  showSummary?: boolean;
  allowCodeEditing?: boolean;
  onAddPayment?: (target: QuarterlyPaymentTarget) => void;
};

const ContractRegistrySummary = ({ contract }: { contract: Contract }) => {
  const { data: currentUser } = useCurrentUser();
  const canEditPaymentTerms =
    currentUser?.role === "ADMIN_MAIN" || currentUser?.role === "FINANCIER";

  // Contract.buyer — только id, без денормализованного имени (в отличие от
  // supplier_detail/procurement_method_detail_info, которые бэкенд уже
  // отдаёт вложенными объектами) — резолвим именем из общего справочника
  // закупщиков. Без фильтра is_active — иначе у договора, за которым
  // закреплён уже деактивированный закупщик, имя не найдётся.
  const buyersQuery = rqClient.useQuery("get", "/api/buyers/");
  const buyerName = buyersQuery.data?.find(
    (buyer) => buyer.id === contract.buyer,
  )?.shot_name;

  return (
    <>
      <div className="flex flex-wrap gap-4 text-base">
        <span>
          Контрагент:{" "}
          <span className="font-bold">{contract.supplier_detail.name}</span>
        </span>
        <span>
          Дата заключения:{" "}
          <span className="font-bold">
            {formatDate(contract.contract_date ?? undefined)}
          </span>
        </span>
        <EditablePaymentTermsField
          contractId={contract.id}
          paymentTerms={contract.payment_terms ?? null}
          canEdit={canEditPaymentTerms}
        />
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-3">
        <DetailField
          label="Дата поступления в ООБФиЦ"
          value={formatDate(contract.received_date)}
        />
        <DetailField
          className="w-[200px] shrink-0"
          label="Плановая дата исполнения"
          value={formatDate(contract.planned_delivery_date)}
        />
        <DetailField label="Закупщик" value={buyerName} />
      </div>
    </>
  );
};

export const ContractDetailBody = ({
  contract,
  plan,
  showSummary = true,
  allowCodeEditing,
  onAddPayment,
}: Props) => {
  const planItemDetail = contract.plan_item_detail;
  const parentContractQuery = rqClient.useQuery(
    "get",
    "/api/contracts/{id}/",
    { params: { path: { id: contract.parent_contract ?? 0 } } },
    { enabled: contract.parent_contract != null },
  );

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-2">
      {showSummary && <ContractRegistrySummary contract={contract} />}
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-3">
        {!contract.items.length && contract.plan_item != null && (
          <DetailField
            label="Пункт плана закупок"
            value={
              <Link
                className="text-primary underline-offset-4 hover:underline"
                to={href(ROUTES.PLAN_ITEM, {
                  id: String(contract.plan_item),
                })}>
                {planItemDetail?.num ?? "—"}
                {planItemDetail?.title && ` — ${planItemDetail.title}`}
              </Link>
            }
          />
        )}
        <DetailField
          label="Вид процедуры закупки"
          value={contract.procurement_method_detail_info?.name}
        />
        <DetailField
          label="Регистрация в территориальном казначействе"
          value={
            contract.is_registered_in_treasury ? (
              <Badge
                variant="outline"
                className="h-auto border-green-200 bg-green-100 text-base text-green-700 dark:border-green-800 dark:bg-green-950 dark:text-green-300">
                Да
              </Badge>
            ) : (
              <Badge variant="destructive" className="h-auto text-base">
                Нет
              </Badge>
            )
          }
        />
        <DetailField
          label="Вид строительных работ / объект строительства"
          value={contract.construction_type}
        />
        <DetailField
          label="Пункт перечня основных средств"
          value={contract.fixed_assets_plan_item}
        />
        <DetailField
          label="Основной договор (для Доп. соглашений)"
          value={parentContractQuery.data?.number}
        />
        <DetailField
          label="Примечание / дополнительная информация"
          value={contract.notice}
          className="col-span-2 md:col-span-3"
        />
      </div>

      <DetailField
        label="Общая сумма договора"
        value={formatByn(contract.total_cost)}
      />
      <section className="bg-card min-w-0 overflow-hidden rounded-lg border">
        <h3 className="bg-muted/70 border-b px-4 py-2.5 text-base font-semibold">
          Спецификация
        </h3>
        {contract.items.length === 0 ? (
          <p className="text-muted-foreground px-4 py-3 text-base">
            В договоре нет строк спецификации.
          </p>
        ) : (
          <Table className="text-base">
            <TableHeader>
              <TableRow>
                <TableHead className="w-full whitespace-normal">
                  Наименование
                </TableHead>
                <TableHead>Экономический код</TableHead>
                <TableHead>Код ЭКР внутренний</TableHead>
                <TableHead>Подразделение</TableHead>
                <TableHead>Год финансирования</TableHead>
                <TableHead>Количество</TableHead>
                <TableHead>Сумма</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {contract.items.map((line) => (
                <TableRow
                  key={line.id}
                  className={
                    line.plan_item != null && line.plan_item === plan?.id
                      ? "bg-green-50 hover:bg-green-100 dark:bg-green-950/40 dark:hover:bg-green-950/65"
                      : undefined
                  }>
                  <TableCell className="w-full min-w-64 break-words whitespace-normal">
                    <div>{line.title || "—"}</div>
                    {line.plan_item != null && (
                      <div className="text-muted-foreground text-sm">
                        Пункт плана {line.plan_year} г.{" "}
                        <Link
                          className="text-primary underline-offset-4 hover:underline"
                          to={href(ROUTES.PLAN_ITEM, {
                            id: String(line.plan_item),
                          })}>
                          {line.plan_item_number ?? line.plan_item}
                        </Link>
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    {line.economic_class_detail?.code_api ?? "—"}
                  </TableCell>
                  <TableCell>
                    {line.internal_economic_class_detail?.code ?? "—"}
                  </TableCell>
                  <TableCell>
                    {line.department_detail?.short_name ?? "—"}
                  </TableCell>
                  <TableCell>{line.year}</TableCell>
                  <TableCell>{line.contract_amount}</TableCell>
                  <TableCell>{formatByn(line.contract_cost)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <div>
        <p className="mb-2 text-base font-medium">Квартальный план/факт</p>
        <QuarterlyFinanceTable
          key={contract.id}
          contract={contract}
          plan={plan}
          allowCodeEditing={allowCodeEditing}
          onAddPayment={onAddPayment}
        />
      </div>
    </div>
  );
};
