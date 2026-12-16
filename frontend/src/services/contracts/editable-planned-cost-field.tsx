import type { ApiSchemas } from "@/shared/api/schema";

import { useId, useState } from "react";

import { Loader2Icon, PencilIcon } from "lucide-react";
import { toast } from "sonner";

import { rqClient } from "@/shared/api/instance";
import { queryClient } from "@/shared/api/query-client";
import { Button } from "@/shared/components/ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/shared/components/ui/drawer";
import { Field, FieldLabel } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { formatByn } from "@/shared/lib/helpers/format-money";
import { handleHttpError } from "@/shared/lib/helpers/handle-http-error";

type Props = {
  canEdit: boolean;
  actionOnly?: boolean;
} & (
  | { id: number; plannedCost: string }
  | {
      id?: undefined;
      plannedCost?: undefined;
      contractId: number;
      year: number;
      quarter: ApiSchemas["ContractQuarterlyFinance"]["quarter"];
      economicClass?: number;
      internalEconomicClass?: number;
      initialPlannedCost?: string;
    }
);

// Drawer справа вместо инлайн-инпута в строке — тот же паттерн, что и у
// остальных точечных правок на карточке позиции плана (EditableBuyerField,
// EditableInternalEconomicClassField), для единообразия интерфейса.
export const EditablePlannedCostField = (props: Props) => {
  const formId = useId();
  const { id, plannedCost, canEdit } = props;
  const [open, setOpen] = useState(false);
  const initialValue =
    plannedCost ??
    (props.id === undefined ? props.initialPlannedCost : undefined);
  const [value, setValue] = useState(initialValue ?? "");

  const mutation = rqClient.useMutation(
    "patch",
    "/api/contract_quarterly_finance/{id}/",
  );
  const create = rqClient.useMutation(
    "post",
    "/api/contract_quarterly_finance/",
  );

  const openDrawer = () => {
    setValue(initialValue ?? "");
    setOpen(true);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();

    const callbacks = {
      onSuccess: () => {
        // Остаток считается на бэкенде от planned_cost — перезапрос подтянет
        // и его пересчитанное значение, не только новый план.
        queryClient.invalidateQueries({
          queryKey: ["get", "/api/contract_quarterly_finance/"],
        });
        toast.success("Плановая сумма сохранена");
        setOpen(false);
      },
      onError: (error: unknown) =>
        handleHttpError(error, "Не удалось сохранить плановую сумму", true),
    };
    if (props.id === undefined) {
      create.mutate(
        {
          body: {
            contract: props.contractId,
            year: props.year,
            quarter: props.quarter,
            planned_cost: value,
            economic_class: props.economicClass,
            internal_economic_class: props.internalEconomicClass,
          } as ApiSchemas["ContractQuarterlyFinance"],
        },
        callbacks,
      );
    } else {
      mutation.mutate(
        { params: { path: { id: props.id } }, body: { planned_cost: value } },
        callbacks,
      );
    }
  };

  if (!canEdit) return <span>{formatByn(initialValue) ?? "—"}</span>;

  return (
    <>
      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={id === undefined ? "Задать план" : "Изменить план"}
          className="size-5"
          onClick={openDrawer}>
          <PencilIcon size={12} className="text-muted-foreground" />
        </Button>
        {!props.actionOnly && <span>{formatByn(initialValue) ?? "—"}</span>}
      </div>

      <Drawer open={open} onOpenChange={setOpen} direction="right">
        <DrawerContent className="flex flex-col">
          <DrawerHeader>
            <DrawerTitle>Изменить плановую сумму</DrawerTitle>
          </DrawerHeader>

          <form
            id={formId}
            onSubmit={submit}
            className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-2">
            <Field>
              <FieldLabel>План (правится вручную), BYN</FieldLabel>
              <Input
                type="number"
                step="0.01"
                min={0}
                required
                value={value}
                onChange={(event) => setValue(event.target.value)}
              />
            </Field>
          </form>

          <DrawerFooter>
            <Button
              type="submit"
              form={formId}
              disabled={mutation.isPending || create.isPending}>
              {mutation.isPending && (
                <Loader2Icon size={16} className="animate-spin" />
              )}
              Сохранить
            </Button>
            <DrawerClose asChild>
              <Button type="button" variant="outline">
                Отмена
              </Button>
            </DrawerClose>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </>
  );
};
