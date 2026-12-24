import type { RefObject } from "react";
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

import {
  type ContractPlanOption,
  ContractPlanPicker,
} from "./contract-plan-picker";

type Form = UseFormReturn<ContractFormInput, unknown, ContractFormValues>;

type EditorProps = {
  form: Form;
  initialPlan?: ContractPlanOption | null;
  fixedPlan?: boolean;
  portalContainer: RefObject<HTMLDivElement | null>;
};

function SpecificationRow({
  form,
  initialPlan,
  fixedPlan,
  portalContainer,
  index,
  rowId,
  initialPurchase,
  existing,
  onRemove,
}: EditorProps & {
  index: number;
  rowId: string;
  initialPurchase?: number;
  existing?: Contract["items"][number];
  onRemove: () => void;
}) {
  const { data: user } = useCurrentUser();
  const {
    control,
    register,
    setValue,
    getValues,
    formState: { errors },
  } = form;
  const path = `specification.${index}` as const;
  const planId = useWatch({ control, name: `${path}.plan_item` });
  const planQuery = rqClient.useQuery(
    "get",
    "/api/plan_items/{id}/",
    { params: { path: { id: planId ?? 0 } } },
    { enabled: planId !== null },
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
  const oldShare =
    existing &&
    existing.plan_item === planId &&
    !shares.some((share) => share.id === existing.plan_share)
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
  const rowErrors = errors.specification?.[index];

  return (
    <div className="space-y-3 rounded-md border p-3">
      {!fixedPlan && (
        <ContractPlanPicker
          value={planId}
          initialPlan={initialPlan}
          initialPurchase={initialPurchase}
          portalContainer={portalContainer}
          onChange={(position) => {
            if ((position?.id ?? null) === getValues(`${path}.plan_item`))
              return;
            setValue(`${path}.plan_item`, position?.id ?? null, {
              shouldDirty: true,
            });
            setValue(`${path}.plan_purchase`, position?.plan_purchase, {
              shouldDirty: true,
            });
            setValue(`${path}.plan_share`, 0, { shouldDirty: true });
            setValue(`${path}.title`, position?.title?.slice(0, 2048) ?? "", {
              shouldDirty: true,
            });
          }}
        />
      )}
      {rowErrors?.plan_item && <FieldError errors={[rowErrors.plan_item]} />}
      <Field>
        <FieldLabel htmlFor={`title-${rowId}`}>Наименование</FieldLabel>
        <Input
          id={`title-${rowId}`}
          maxLength={2048}
          {...register(`${path}.title`)}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field data-invalid={!!rowErrors?.contract_amount}>
          <FieldLabel htmlFor={`amount-${rowId}`}>Количество</FieldLabel>
          <Input
            id={`amount-${rowId}`}
            type="number"
            step="0.001"
            min={existing ? undefined : 0}
            required
            {...register(`${path}.contract_amount`)}
          />
          {rowErrors?.contract_amount && (
            <FieldError errors={[rowErrors.contract_amount]} />
          )}
        </Field>
        <InputField
          control={control}
          name={`${path}.contract_cost`}
          id={`cost-${rowId}`}
          label="Сумма, BYN"
          money
          allowNegative={Boolean(existing)}
          required
        />
      </div>
      <Field data-invalid={!!rowErrors?.plan_share}>
        <FieldLabel htmlFor={`share-${rowId}`}>Доля финансирования</FieldLabel>
        <Controller
          control={control}
          name={`${path}.plan_share`}
          render={({ field }) => (
            <select
              id={`share-${rowId}`}
              className="bg-background w-full rounded-md border p-2"
              name={field.name}
              ref={field.ref}
              value={field.value || ""}
              onBlur={field.onBlur}
              disabled={!planId || (!oldShare && !shares.length)}
              onChange={(event) => field.onChange(Number(event.target.value))}>
              <option value="">
                {!planId
                  ? "Выберите пункт плана закупок"
                  : planQuery.isError
                    ? "Не удалось загрузить доли финансирования"
                    : planQuery.isLoading
                      ? "Загрузка долей финансирования…"
                      : !shares.length && !oldShare
                        ? "У пункта плана нет действующих долей финансирования"
                        : "Выберите долю финансирования"}
              </option>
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
      <Button type="button" variant="ghost" onClick={onRemove}>
        Убрать строку
      </Button>
    </div>
  );
}

export function ContractSpecificationFields({
  contract,
  form,
  initialPlan,
  fixedPlan,
  portalContainer,
}: EditorProps & { contract: Contract | null }) {
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "specification",
  });
  const appendRow = () => {
    const plan = fixedPlan || fields.length === 0 ? initialPlan : null;
    append({
      plan_item: plan?.id ?? null,
      plan_purchase: plan?.plan_purchase,
      plan_share: 0,
      title: plan?.title?.slice(0, 2048) ?? "",
      contract_amount: "1",
      contract_cost: "",
    });
  };

  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 text-base font-semibold">Спецификация</legend>
      {fields.map((row, index) => {
        const existing = contract?.items.find(
          (item) => item.id === row.line_id,
        );
        return (
          <SpecificationRow
            key={row.id}
            rowId={row.id}
            form={form}
            index={index}
            existing={existing}
            initialPurchase={row.plan_purchase}
            fixedPlan={fixedPlan}
            initialPlan={
              existing?.plan_item != null
                ? {
                    id: existing.plan_item,
                    plan_purchase: existing.plan_purchase,
                    num: existing.plan_item_number,
                    title: existing.title,
                  }
                : initialPlan
            }
            portalContainer={portalContainer}
            onRemove={() => remove(index)}
          />
        );
      })}
      <Button
        type="button"
        variant="outline"
        disabled={fixedPlan && !initialPlan}
        onClick={appendRow}>
        Добавить строку спецификации
      </Button>
    </fieldset>
  );
}
