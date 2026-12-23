import type { UseFormReturn } from "react-hook-form";
import type { Contract, PlanItemFull } from "@/shared/api/schema";
import type { ContractFormInput, ContractFormValues } from "./contract.schema";

import { Controller, useFieldArray, useWatch } from "react-hook-form";

import { useCurrentUser } from "@/services/auth";
import { rqClient } from "@/shared/api/instance";
import { InputField } from "@/shared/components/form/input-field";
import { Button } from "@/shared/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";

export function ContractSpecificationFields({
  contract,
  form,
}: {
  contract: Contract | null;
  form: UseFormReturn<ContractFormInput, unknown, ContractFormValues>;
}) {
  const { data: user } = useCurrentUser();
  const {
    control,
    register,
    formState: { errors },
  } = form;
  const { fields, append, remove } = useFieldArray({
    control,
    name: "specification",
  });
  const planId = useWatch({ control, name: "plan_item" });
  const planQuery = rqClient.useQuery(
    "get",
    "/api/plan_items/{id}/",
    { params: { path: { id: planId ?? 0 } } },
    { enabled: planId != null },
  );
  const plan = planQuery.data as PlanItemFull | undefined;
  const shares = (plan?.economic_details ?? []).flatMap((budget) =>
    budget.cost_departments
      .filter(
        (share) =>
          share.status === "ACTIVE" &&
          (user?.role !== "DEPARTMENT_FINANCIER" ||
            share.department_detail.id === user.department),
      )
      .map((share) => ({
        id: share.id,
        label: [
          `${budget.year} г.`,
          share.department_detail.short_name,
          budget.economic_class_detail?.code_api,
          budget.internal_economic_class_detail?.code,
        ]
          .filter(Boolean)
          .join(" · "),
      })),
  );

  return (
    <fieldset className="space-y-3 rounded-md border p-3">
      <legend className="px-1 font-medium">Спецификация</legend>
      {fields.map((row, index) => {
        const rowErrors = errors.specification?.[index];
        const existing = contract?.items.find(
          (item) => item.id === row.line_id,
        );
        const oldShare =
          existing && !shares.some((share) => share.id === existing.plan_share)
            ? {
                id: existing.plan_share,
                label: [
                  `${existing.year} г.`,
                  existing.department_detail?.short_name,
                  existing.economic_class_detail?.code_api,
                  existing.internal_economic_class_detail?.code,
                ]
                  .filter(Boolean)
                  .join(" · "),
              }
            : undefined;
        return (
          <div className="space-y-2 border-b pb-3 last:border-b-0" key={row.id}>
            <Field data-invalid={!!rowErrors?.plan_share}>
              <FieldLabel htmlFor={`share-${row.id}`}>
                Доля финансирования
              </FieldLabel>
              <Controller
                control={control}
                name={`specification.${index}.plan_share`}
                render={({ field }) => (
                  <select
                    id={`share-${row.id}`}
                    className="bg-background w-full rounded-md border p-2"
                    name={field.name}
                    ref={field.ref}
                    value={field.value || ""}
                    onBlur={field.onBlur}
                    onChange={(event) =>
                      field.onChange(Number(event.target.value))
                    }>
                    <option value="">Выберите подразделение и коды ЭКР</option>
                    {oldShare && (
                      <option value={oldShare.id}>{oldShare.label}</option>
                    )}
                    {shares.map((share) => (
                      <option value={share.id} key={share.id}>
                        {share.label}
                      </option>
                    ))}
                  </select>
                )}
              />
              {rowErrors?.plan_share && (
                <FieldError errors={[rowErrors.plan_share]} />
              )}
            </Field>
            <Field>
              <FieldLabel htmlFor={`title-${row.id}`}>Наименование</FieldLabel>
              <Input
                id={`title-${row.id}`}
                maxLength={2048}
                {...register(`specification.${index}.title`)}
              />
            </Field>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field data-invalid={!!rowErrors?.contract_amount}>
                <FieldLabel htmlFor={`amount-${row.id}`}>Количество</FieldLabel>
                <Input
                  id={`amount-${row.id}`}
                  type="number"
                  step="0.001"
                  min={existing ? undefined : 0}
                  required
                  {...register(`specification.${index}.contract_amount`)}
                />
                {rowErrors?.contract_amount && (
                  <FieldError errors={[rowErrors.contract_amount]} />
                )}
              </Field>
              <InputField
                control={control}
                name={`specification.${index}.contract_cost`}
                id={`cost-${row.id}`}
                label="Сумма, BYN"
                money
                allowNegative={Boolean(existing)}
                required
              />
            </div>
            <Button type="button" variant="ghost" onClick={() => remove(index)}>
              {existing ? "Удалить строку" : "Убрать строку"}
            </Button>
          </div>
        );
      })}
      {!planId ? (
        <p className="text-muted-foreground text-sm">
          Выберите пункт плана закупок.
        </p>
      ) : planQuery.isError ? (
        <p role="alert" className="text-sm">
          Не удалось загрузить доли финансирования.
        </p>
      ) : planQuery.isLoading ? (
        <p className="text-muted-foreground text-sm">
          Загрузка долей финансирования…
        </p>
      ) : !shares.length ? (
        <p className="text-muted-foreground text-sm">
          У пункта плана нет действующих долей финансирования.
        </p>
      ) : (
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            append({
              plan_share: 0,
              title: plan?.title?.slice(0, 2048) ?? "",
              contract_amount: "1",
              contract_cost: "",
            })
          }>
          Добавить строку спецификации
        </Button>
      )}
    </fieldset>
  );
}
