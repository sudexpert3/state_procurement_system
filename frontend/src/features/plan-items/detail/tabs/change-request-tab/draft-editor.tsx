import type { ApiSchemas } from "@/shared/api/schema";

import { useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2Icon } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { rqClient } from "@/shared/api/instance";
import { queryClient } from "@/shared/api/query-client";
import { MoneyInput } from "@/shared/components/form/money-input";
import { SectionCard } from "@/shared/components/section-card";
import { Button } from "@/shared/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { Skeleton } from "@/shared/components/ui/skeleton";
import { handleHttpError } from "@/shared/lib/helpers/handle-http-error";

const invalidatePlanQueries = () => {
  queryClient.invalidateQueries({
    queryKey: ["get", "/api/plan_items_details/"],
  });
  queryClient.invalidateQueries({ queryKey: ["get", "/api/budget_costs/"] });
  queryClient.invalidateQueries({ queryKey: ["get", "/api/plan_shares/"] });
  queryClient.invalidateQueries({ queryKey: ["get", "/api/plan_items/{id}/"] });
  queryClient.invalidateQueries({ queryKey: ["get", "/api/plan_items/"] });
  queryClient.invalidateQueries({
    queryKey: ["get", "/api/plan_items/{id}/data-changes/"],
  });
};

const detailSchema = z.object({
  title: z.string().min(1, "Укажите наименование"),
  okrb: z.string().min(1, "Укажите код ОКРБ"),
  val_type: z.string(),
  type: z.enum(["job", "product"]),
  unp_budget: z.string(),
  procedure_months: z.array(z.number().int().min(1).max(12)),
  is_by_organizator: z.boolean(),
  val_amount: z.coerce.number<number>().min(0, "Не может быть отрицательным"),
  fund_cost: z.coerce.number<number>().min(0, "Не может быть отрицательным"),
  inner_cost: z.coerce.number<number>().min(0, "Не может быть отрицательным"),
});

type DetailFormValues = z.output<typeof detailSchema>;

const DetailForm = ({
  detailId,
  defaultValues,
  isDraft,
}: {
  detailId: number;
  defaultValues: DetailFormValues;
  isDraft: boolean;
}) => {
  const mutation = rqClient.useMutation(
    "patch",
    "/api/plan_items_details/{id}/",
  );

  const { control, handleSubmit } = useForm<DetailFormValues>({
    resolver: zodResolver(detailSchema),
    values: defaultValues,
  });

  const submit = handleSubmit((values) => {
    mutation.mutate(
      {
        params: { path: { id: detailId } },
        body: {
          title: values.title,
          okrb: values.okrb,
          ...(values.val_type ? { val_type: values.val_type } : {}),
          ...(values.unp_budget ? { unp_budget: values.unp_budget } : {}),
          type: values.type,
          procedure_months: values.procedure_months,
          is_by_organizator: values.is_by_organizator,
          val_amount: String(values.val_amount),
          fund_cost: String(values.fund_cost),
          inner_cost: String(values.inner_cost),
        },
      },
      {
        onSuccess: () => {
          invalidatePlanQueries();
          toast.success(isDraft ? "Черновик сохранён" : "Позиция сохранена");
        },
        onError: (error) =>
          handleHttpError(error, "Не удалось сохранить позицию", true),
      },
    );
  });

  return (
    <form
      onSubmit={submit}
      className="grid grid-cols-1 gap-4 px-2 py-4 md:grid-cols-4">
      <Controller
        name="type"
        control={control}
        render={({ field }) => (
          <Field>
            <FieldLabel htmlFor={`type-${detailId}`}>
              Вид предмета закупки
            </FieldLabel>
            <select
              {...field}
              id={`type-${detailId}`}
              className="border-input bg-background h-8 rounded-md border px-2 text-sm">
              <option value="product">Товар</option>
              <option value="job">Работа или услуга</option>
            </select>
          </Field>
        )}
      />
      <Controller
        name="unp_budget"
        control={control}
        render={({ field }) => (
          <Field>
            <FieldLabel htmlFor={`unp-${detailId}`}>УНП организации</FieldLabel>
            <Input {...field} id={`unp-${detailId}`} />
          </Field>
        )}
      />
      <Controller
        name="title"
        control={control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid} className="md:col-span-4">
            <FieldLabel>Наименование предмета закупки</FieldLabel>
            <Input {...field} aria-invalid={fieldState.invalid} />
            {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
          </Field>
        )}
      />
      <Controller
        name="okrb"
        control={control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel>Код ОКРБ</FieldLabel>
            <Input {...field} aria-invalid={fieldState.invalid} />
            {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
          </Field>
        )}
      />
      <Controller
        name="val_type"
        control={control}
        render={({ field }) => (
          <Field>
            <FieldLabel>Код единицы измерения</FieldLabel>
            <Input {...field} />
          </Field>
        )}
      />
      <Controller
        name="val_amount"
        control={control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel>Количество</FieldLabel>
            <Input
              {...field}
              type="number"
              step="any"
              min={0}
              aria-invalid={fieldState.invalid}
            />
          </Field>
        )}
      />
      <Controller
        name="fund_cost"
        control={control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel>Внебюджетные фонды, BYN</FieldLabel>
            <MoneyInput
              {...field}
              onValueChange={field.onChange}
              aria-invalid={fieldState.invalid}
            />
          </Field>
        )}
      />
      <Controller
        name="inner_cost"
        control={control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel>Собственные средства, BYN</FieldLabel>
            <MoneyInput
              {...field}
              onValueChange={field.onChange}
              aria-invalid={fieldState.invalid}
            />
          </Field>
        )}
      />
      <Controller
        name="procedure_months"
        control={control}
        render={({ field }) => (
          <fieldset className="md:col-span-4">
            <legend className="mb-2 text-sm font-medium">
              Месяцы проведения закупки
            </legend>
            <div className="flex flex-wrap gap-3">
              {Array.from({ length: 12 }, (_, index) => index + 1).map(
                (month) => (
                  <label
                    key={month}
                    className="flex items-center gap-1 text-sm">
                    <input
                      type="checkbox"
                      checked={field.value.includes(month)}
                      onChange={(event) =>
                        field.onChange(
                          event.target.checked
                            ? [...field.value, month]
                            : field.value.filter((value) => value !== month),
                        )
                      }
                    />
                    {month}
                  </label>
                ),
              )}
            </div>
          </fieldset>
        )}
      />
      <Controller
        name="is_by_organizator"
        control={control}
        render={({ field }) => (
          <label className="flex items-center gap-2 text-sm md:col-span-4">
            <input
              type="checkbox"
              checked={field.value}
              onChange={(event) => field.onChange(event.target.checked)}
            />
            Закупку проводит организатор
          </label>
        )}
      />
      <div className="flex items-end md:col-span-4">
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending && (
            <Loader2Icon size={16} className="animate-spin" />
          )}
          {isDraft ? "Сохранить черновик" : "Сохранить позицию"}
        </Button>
      </div>
    </form>
  );
};

const codeFields = [
  ["functional_class", "Функциональный код"],
  ["economic_class", "Статья ЭКР"],
  ["program_class", "Программный код"],
] as const;

type CodeField = (typeof codeFields)[number][0];
type CodeOptions = Record<CodeField, { id: number; code_api: string }[]>;

const BudgetCostRow = ({
  row,
  codes,
}: {
  row: ApiSchemas["BudgetCosts"];
  codes: CodeOptions;
}) => {
  const mutation = rqClient.useMutation("patch", "/api/budget_costs/{id}/");
  const [cost, setCost] = useState(row.cost);

  const save = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const year = Number(form.get("year"));
    const department_code = String(form.get("department_code")).trim() || null;
    const budget_code = Number(form.get("budget_code"));
    const classifications = Object.fromEntries(
      codeFields.map(([key]) => {
        const selected = form.get(key);
        return [key, selected ? Number(selected) : null];
      }),
    );

    mutation.mutate(
      {
        params: { path: { id: row.id } },
        body: { cost, year, department_code, budget_code, ...classifications },
      },
      {
        onSuccess: () => {
          invalidatePlanQueries();
          toast.success(`Финансирование за ${year} год сохранено`);
        },
        onError: (error) =>
          handleHttpError(error, "Не удалось сохранить финансирование", true),
      },
    );
  };

  return (
    <form
      onSubmit={save}
      className="grid items-end gap-3 rounded-md border p-3 sm:grid-cols-2 lg:grid-cols-3">
      <Field>
        <FieldLabel htmlFor={`year-${row.id}`}>Год финансирования</FieldLabel>
        <Input
          id={`year-${row.id}`}
          name="year"
          type="number"
          min={1}
          required
          defaultValue={row.year}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`budget-${row.id}`}>Код бюджета</FieldLabel>
        <Input
          id={`budget-${row.id}`}
          name="budget_code"
          type="number"
          required
          defaultValue={row.budget_code}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`department-${row.id}`}>
          Ведомственный код
        </FieldLabel>
        <Input
          id={`department-${row.id}`}
          name="department_code"
          defaultValue={row.department_code ?? ""}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`cost-${row.id}`}>Сумма, BYN</FieldLabel>
        <MoneyInput
          id={`cost-${row.id}`}
          required
          value={cost}
          onValueChange={setCost}
        />
      </Field>
      {codeFields.map(([key, label]) => (
        <Field key={key}>
          <FieldLabel htmlFor={`${key}-${row.id}`}>{label}</FieldLabel>
          <select
            className="border-input bg-background h-8 rounded-md border px-2 text-sm"
            id={`${key}-${row.id}`}
            name={key}
            defaultValue={row[key] ?? ""}>
            <option value="">Не указан</option>
            {row[key] && !codes[key].some(({ id }) => id === row[key]) && (
              <option value={row[key]}>
                {row[`${key}_code_api`] ?? `#${row[key]}`}
              </option>
            )}
            {codes[key].map(({ id, code_api }) => (
              <option key={id} value={id}>
                {code_api}
              </option>
            ))}
          </select>
        </Field>
      ))}
      <Button type="submit" variant="outline" disabled={mutation.isPending}>
        Сохранить строку
      </Button>
    </form>
  );
};

const PlanShareRow = ({
  id,
  departmentName,
  sharedCost,
}: {
  id: number;
  departmentName: string;
  sharedCost: string;
}) => {
  const mutation = rqClient.useMutation("patch", "/api/plan_shares/{id}/");
  const [cost, setCost] = useState(sharedCost);

  const handleBlur = () => {
    if (cost === "") {
      setCost(sharedCost);
      return;
    }
    if (Number(cost) === Number(sharedCost)) return;

    mutation.mutate(
      { params: { path: { id } }, body: { shared_cost: cost } },
      {
        onSuccess: () => {
          invalidatePlanQueries();
          toast.success(`Сумма для «${departmentName}» сохранена`);
        },
        onError: (error) =>
          handleHttpError(error, "Не удалось сохранить сумму", true),
      },
    );
  };

  return (
    <div className="flex items-center gap-4">
      <span className="w-48 text-sm">{departmentName}</span>
      <MoneyInput
        value={cost}
        onValueChange={setCost}
        onBlur={handleBlur}
        disabled={mutation.isPending}
        className="max-w-48"
      />
    </div>
  );
};

type Props =
  | {
      changeRequestId: number;
      planItemId?: never;
      showDistribution?: boolean;
      review?: boolean;
      departmentId?: number;
    }
  | {
      planItemId: number;
      changeRequestId?: never;
      showDistribution?: never;
      review?: never;
      departmentId?: never;
    };

export const PlanDataEditor = ({
  changeRequestId,
  planItemId,
  showDistribution,
  review,
  departmentId,
}: Props) => {
  const isDraft = changeRequestId !== undefined;
  const draftStatus = review ? "DRAFT_ON_REVIEW" : "DRAFT";
  const query = isDraft
    ? ({ change_request: changeRequestId, status: draftStatus } as const)
    : { plan_item: planItemId, status: "ACTIVE" as const };
  const detailQuery = rqClient.useQuery("get", "/api/plan_items_details/", {
    params: { query },
  });
  const budgetCostsQuery = rqClient.useQuery("get", "/api/budget_costs/", {
    params: { query },
  });
  const functionalCodes = rqClient.useQuery("get", "/api/functional_code/", {});
  const economicCodes = rqClient.useQuery("get", "/api/economic_code/", {});
  const programCodes = rqClient.useQuery("get", "/api/program_code/", {});
  const codes: CodeOptions = {
    functional_class: functionalCodes.data ?? [],
    economic_class: economicCodes.data ?? [],
    program_class: programCodes.data ?? [],
  };
  const planSharesQuery = rqClient.useQuery(
    "get",
    "/api/plan_shares/",
    {
      params: {
        query: {
          change_request: changeRequestId,
          status: draftStatus,
          limit: 1000,
        },
      },
    },
    { enabled: !!showDistribution },
  );
  const departmentsQuery = rqClient.useQuery(
    "get",
    "/api/departments/",
    {
      params: { query: { is_active: true } },
    },
    { enabled: !!showDistribution },
  );

  const departmentNameById = new Map<number, string>();
  const collectNames = (
    nodes: { id: number; short_name: string; sub_departments: unknown }[],
  ) => {
    for (const node of nodes) {
      departmentNameById.set(node.id, node.short_name);
      // TODO: убрать приведение после исправления sub_departments в OpenAPI (см. Department в shared/api/schema).
      collectNames((node.sub_departments ?? []) as typeof nodes);
    }
  };
  collectNames(
    (departmentsQuery.data ?? []) as {
      id: number;
      short_name: string;
      sub_departments: unknown;
    }[],
  );

  const detail = detailQuery.data?.results[0];
  const shares = planSharesQuery.data?.results ?? [];
  const canEditDetails =
    departmentId == null ||
    (shares.length > 0 &&
      shares.every((share) => share.department === departmentId));

  if (
    detailQuery.isLoading ||
    budgetCostsQuery.isLoading ||
    planSharesQuery.isLoading
  ) {
    return <Skeleton className="h-48 w-full" />;
  }

  if (!detail) {
    return (
      <p className="text-muted-foreground text-sm">
        {isDraft
          ? "Черновик недоступен для редактирования."
          : "Действующая версия позиции не найдена."}
      </p>
    );
  }

  return (
    <fieldset disabled={review} className="flex min-w-0 flex-col gap-4">
      <SectionCard title="Предмет закупки">
        <fieldset disabled={!canEditDetails}>
          <DetailForm
            detailId={detail.id}
            isDraft={isDraft}
            defaultValues={{
              title: detail.title ?? "",
              okrb: detail.okrb ?? "",
              val_type: detail.val_type ?? "",
              type: detail.type ?? "product",
              unp_budget: detail.unp_budget ?? "",
              procedure_months: Array.isArray(detail.procedure_months)
                ? detail.procedure_months
                    .map(Number)
                    .filter(
                      (month) =>
                        Number.isInteger(month) && month >= 1 && month <= 12,
                    )
                : [],
              is_by_organizator: detail.is_by_organizator ?? false,
              val_amount: Number(detail.val_amount ?? 0),
              fund_cost: Number(detail.fund_cost ?? 0),
              inner_cost: Number(detail.inner_cost ?? 0),
            }}
          />
        </fieldset>
      </SectionCard>

      <SectionCard title="Финансирование по годам">
        <div className="flex flex-col gap-3 px-2 py-4">
          {budgetCostsQuery.data?.results.length ? (
            budgetCostsQuery.data.results.map((row) => (
              <fieldset
                key={row.id}
                disabled={
                  departmentId != null &&
                  (!shares.some(
                    (share) =>
                      share.budget_cost === row.id &&
                      share.department === departmentId,
                  ) ||
                    shares.some(
                      (share) =>
                        share.budget_cost === row.id &&
                        share.department !== departmentId,
                    ))
                }>
                <BudgetCostRow
                  key={`${row.id}:${row.year}:${row.cost}:${row.functional_class}:${row.economic_class}:${row.program_class}`}
                  row={row}
                  codes={codes}
                />
              </fieldset>
            ))
          ) : (
            <p className="text-muted-foreground text-sm">Нет данных</p>
          )}
        </div>
      </SectionCard>

      {showDistribution && (
        <SectionCard title="Распределение по подразделениям (черновик)">
          <div className="flex flex-col gap-3 px-2 py-4">
            {shares.length ? (
              shares
                .filter(
                  (row) =>
                    departmentId == null || row.department === departmentId,
                )
                .map((row) => (
                  <PlanShareRow
                    key={`${row.id}:${row.shared_cost}`}
                    id={row.id}
                    departmentName={
                      departmentNameById.get(row.department) ??
                      `#${row.department}`
                    }
                    sharedCost={row.shared_cost ?? "0"}
                  />
                ))
            ) : (
              <p className="text-muted-foreground text-sm">
                Лимит ещё не распределён по подразделениям
              </p>
            )}
          </div>
        </SectionCard>
      )}
    </fieldset>
  );
};
