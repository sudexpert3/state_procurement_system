import type { ApiSchemas } from "@/shared/api/schema";
import type { FundingCodes } from "./quarterly-finance-codes";

import { useId, useRef, useState } from "react";

import { toast } from "sonner";

import { rqClient } from "@/shared/api/instance";
import { queryClient } from "@/shared/api/query-client";
import { Button } from "@/shared/components/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/shared/components/ui/combobox";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/shared/components/ui/drawer";
import { Field, FieldLabel } from "@/shared/components/ui/field";
import { handleHttpError } from "@/shared/lib/helpers/handle-http-error";
import { useInternalEconomicCodes } from "@/shared/lib/react/use-internal-economic-codes";

import { quarterlyCodeLabels } from "./quarterly-finance-codes";

type Finance = ApiSchemas["ContractQuarterlyFinance"];
type CodeOption = { id: number; code: string; name?: string };

export type QuarterlyCodeTarget = {
  field: keyof FundingCodes;
  quarter: Finance["quarter"];
  codes: FundingCodes;
  saved?: Finance;
};

export function QuarterlyFinanceCodeEditor({
  contractId,
  year,
  quarterLabel,
  target,
  onClose,
}: {
  contractId: number;
  year: number;
  quarterLabel: string;
  target: QuarterlyCodeTarget;
  onClose: () => void;
}) {
  const inputId = useId();
  const portalContainer = useRef<HTMLDivElement>(null);
  const { field, quarter, saved, codes } = target;
  const { economic, internal } = codes;
  const isEconomic = field === "economic";
  const original = isEconomic
    ? economic && { id: economic.id, code: economic.code_api }
    : internal;
  const [selected, setSelected] = useState<CodeOption | null>(original);
  const label = quarterlyCodeLabels[field];
  const externalQuery = rqClient.useQuery(
    "get",
    "/api/economic_code/",
    { params: { query: { is_active: true } } },
    { enabled: isEconomic },
  );
  const internalQuery = useInternalEconomicCodes(economic?.id, {
    enabled: !isEconomic,
  });
  const options = isEconomic
    ? (externalQuery.data ?? []).map(({ id, code_api, description }) => ({
        id,
        code: code_api,
        name: description,
      }))
    : internalQuery.codes;
  const isLoading = isEconomic
    ? externalQuery.isLoading
    : internalQuery.isLoading;
  const isError = isEconomic ? externalQuery.isError : internalQuery.isError;

  const refreshQuarterlyFinance = () =>
    queryClient.invalidateQueries({
      queryKey: ["get", "/api/contract_quarterly_finance/"],
    });
  const patch = rqClient.useMutation(
    "patch",
    "/api/contract_quarterly_finance/{id}/",
    { onSuccess: refreshQuarterlyFinance },
  );
  const create = rqClient.useMutation(
    "post",
    "/api/contract_quarterly_finance/",
    { onSuccess: refreshQuarterlyFinance },
  );
  const pending = patch.isPending || create.isPending;
  const changed = Boolean(selected || saved) && selected?.id !== original?.id;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!changed || pending) return;

    const updatedField = isEconomic
      ? { economic_class: selected?.id ?? null }
      : { internal_economic_class: selected?.id ?? null };
    const callbacks = {
      onSuccess: () => {
        toast.success("Код квартального плана сохранён");
        onClose();
      },
      onError: (error: unknown) =>
        handleHttpError(
          error,
          "Не удалось сохранить код квартального плана",
          true,
        ),
    };
    if (saved) {
      patch.mutate(
        { params: { path: { id: saved.id } }, body: updatedField },
        callbacks,
      );
    } else {
      create.mutate(
        {
          body: {
            contract: contractId,
            year,
            quarter,
            planned_cost: "0",
            economic_class: economic?.id ?? null,
            internal_economic_class: internal?.id ?? null,
            ...updatedField,
          } as Finance,
        },
        callbacks,
      );
    }
  };

  return (
    <Drawer
      open
      dismissible={!pending}
      onOpenChange={(open) => !open && !pending && onClose()}
      direction="right">
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{label}</DrawerTitle>
          <DrawerDescription>
            {quarterLabel}, {year} год
          </DrawerDescription>
        </DrawerHeader>
        <form className="flex flex-1 flex-col" onSubmit={submit}>
          <Field className="px-4 pb-4">
            <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
            <Combobox
              items={options}
              value={selected}
              onValueChange={setSelected}
              itemToStringLabel={(option: CodeOption) => option.code}
              itemToStringValue={(option: CodeOption) =>
                option.name ? `${option.code} ${option.name}` : option.code
              }
              isItemEqualToValue={(option, value) => option.id === value.id}>
              <ComboboxInput
                id={inputId}
                placeholder="Введите код или название"
                disabled={pending}
                showClear={saved !== undefined}
              />
              <ComboboxContent portalContainer={portalContainer}>
                <ComboboxEmpty>
                  {isLoading
                    ? "Загрузка…"
                    : isError
                      ? "Справочник недоступен"
                      : "Код не найден"}
                </ComboboxEmpty>
                <ComboboxList>
                  {(option: CodeOption) => (
                    <ComboboxItem key={option.id} value={option}>
                      {option.code}
                      {option.name && ` · ${option.name}`}
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
            <div ref={portalContainer} />
          </Field>
          <DrawerFooter>
            <Button type="submit" disabled={!changed || pending}>
              {pending ? "Сохранение…" : "Сохранить"}
            </Button>
            <DrawerClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                Отмена
              </Button>
            </DrawerClose>
          </DrawerFooter>
        </form>
      </DrawerContent>
    </Drawer>
  );
}
