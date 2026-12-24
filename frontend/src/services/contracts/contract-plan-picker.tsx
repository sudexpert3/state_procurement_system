import type { RefObject } from "react";

import { useId, useState } from "react";

import { useCurrentUser } from "@/services/auth";
import { rqClient } from "@/shared/api/instance";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/shared/components/ui/combobox";
import { Field, FieldLabel } from "@/shared/components/ui/field";

export type ContractPlanOption = {
  id: number;
  plan_purchase?: number;
  num?: string | null;
  title?: string | null;
};

export function ContractPlanPicker({
  value,
  initialPlan,
  initialPurchase,
  onChange,
  portalContainer,
}: {
  value: number | null;
  initialPlan?: ContractPlanOption | null;
  initialPurchase?: number;
  onChange: (plan: ContractPlanOption | null) => void;
  portalContainer: RefObject<HTMLDivElement | null>;
}) {
  const id = useId();
  const { data: user } = useCurrentUser();
  const { data: purchases } = rqClient.useQuery("get", "/api/purchases/");
  const [selectedPurchase, setSelectedPurchase] = useState(
    initialPurchase ?? initialPlan?.plan_purchase,
  );
  const purchase =
    selectedPurchase ??
    purchases?.find((plan) => plan.year === new Date().getFullYear())?.id ??
    purchases?.[0]?.id;
  const plans = rqClient.useQuery(
    "get",
    "/api/plan_items/",
    {
      params: {
        query: {
          limit: 10000,
          purchase,
          department:
            user?.role === "DEPARTMENT_FINANCIER"
              ? (user.department ?? undefined)
              : undefined,
        },
      },
    },
    { enabled: purchase !== undefined },
  );
  const options = (plans.data?.results ?? []).filter(
    (plan) => plan.is_active !== false,
  );
  const selected =
    options.find((plan) => plan.id === value) ??
    (initialPlan?.id === value ? initialPlan : null);

  return (
    <div className="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
      <Field>
        <FieldLabel htmlFor={`${id}-year`}>Год плана закупок</FieldLabel>
        <select
          id={`${id}-year`}
          className="bg-background h-8 rounded-md border px-2"
          value={purchase ?? ""}
          disabled={!purchases?.length}
          onChange={(event) => {
            setSelectedPurchase(Number(event.target.value));
            onChange(null);
          }}>
          {(purchases ?? []).map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.year}
            </option>
          ))}
        </select>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-plan`}>Пункт плана закупок</FieldLabel>
        <Combobox
          items={options}
          value={selected}
          isItemEqualToValue={(option, current) => option?.id === current?.id}
          onValueChange={(plan) =>
            onChange(plan ? { ...plan, plan_purchase: purchase } : null)
          }
          itemToStringLabel={(plan) =>
            [plan.num ?? plan.id, plan.title].filter(Boolean).join(" — ")
          }
          itemToStringValue={(plan) => String(plan.id)}>
          <ComboboxInput
            id={`${id}-plan`}
            className="w-full min-w-0"
            placeholder="Поиск по номеру или наименованию"
            showClear
          />
          <ComboboxContent
            portalContainer={portalContainer}
            className="min-w-0">
            <ComboboxEmpty>
              {plans.isFetching
                ? "Загрузка…"
                : plans.isError
                  ? "Не удалось загрузить пункты плана"
                  : "Пункты плана не найдены"}
            </ComboboxEmpty>
            <ComboboxList>
              {(plan) => (
                <ComboboxItem
                  key={plan.id}
                  value={plan}
                  className="wrap-anywhere whitespace-normal">
                  <div className="min-w-0">
                    <div className="font-medium">{plan.num ?? plan.id}</div>
                    <div className="text-muted-foreground">{plan.title}</div>
                  </div>
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </Field>
    </div>
  );
}
