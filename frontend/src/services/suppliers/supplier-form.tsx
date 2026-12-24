import type { RefObject } from "react";
import type { Supplier } from "@/shared/api/schema";

import { useId, useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2Icon } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { rqClient } from "@/shared/api/instance";
import { queryClient } from "@/shared/api/query-client";
import { InputField } from "@/shared/components/form/input-field";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/shared/components/ui/drawer";
import { Field, FieldLabel } from "@/shared/components/ui/field";

const supplierSchema = z.object({
  name: z.string().trim().min(1, "Введите наименование").max(512),
  unp: z.string().trim().min(1, "Введите УНП").max(16),
  is_active: z.boolean(),
});

type FormValues = z.input<typeof supplierSchema>;

type Props = {
  item?: Supplier | null;
  search?: string;
  returnFocus?: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onSaved?: (supplier: Supplier) => void;
};

export function SupplierForm({
  item,
  search = "",
  returnFocus,
  onClose,
  onSaved,
}: Props) {
  const id = useId();
  const [serverError, setServerError] = useState("");
  const createMutation = rqClient.useMutation("post", "/api/suppliers/");
  const updateMutation = rqClient.useMutation("patch", "/api/suppliers/{id}/");
  const isPending = createMutation.isPending || updateMutation.isPending;
  const isUnpSearch = /^\d{1,16}$/.test(search);
  const { handleSubmit, control, setError } = useForm<FormValues>({
    resolver: zodResolver(supplierSchema),
    defaultValues: {
      name: item?.name ?? (isUnpSearch ? "" : search.slice(0, 512)),
      unp: item?.unp ?? (isUnpSearch ? search : ""),
      is_active: item?.is_active ?? true,
    },
  });
  const { queryKey } = rqClient.queryOptions("get", "/api/suppliers/");

  const save = handleSubmit(async (values) => {
    setServerError("");
    const suppliers = queryClient.getQueryData<Supplier[]>(queryKey);
    if (
      suppliers?.some(
        (supplier) => supplier.id !== item?.id && supplier.unp === values.unp,
      )
    ) {
      setError(
        "unp",
        { message: "Поставщик с таким УНП уже есть в справочнике" },
        { shouldFocus: true },
      );
      return;
    }
    try {
      const supplier = item
        ? await updateMutation.mutateAsync({
            params: { path: { id: item.id } },
            body: values,
          })
        : await createMutation.mutateAsync({ body: { id: 0, ...values } });
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<Supplier[]>(queryKey, (current) =>
        [
          ...(current ?? []).filter((entry) => entry.id !== supplier.id),
          supplier,
        ].sort((left, right) => left.name.localeCompare(right.name, "ru")),
      );
      void queryClient.invalidateQueries({ queryKey });
      onSaved?.(supplier);
      toast.success(item ? "Поставщик обновлён" : "Поставщик добавлен");
      onClose();
    } catch (error) {
      setServerError(
        error instanceof Error
          ? error.message
          : "Не удалось сохранить поставщика",
      );
    }
  });

  return (
    <Drawer
      open
      onOpenChange={(open) => {
        if (!open && !isPending) onClose();
      }}
      direction={returnFocus ? "bottom" : "right"}
      dismissible={!isPending}
      autoFocus>
      <DrawerContent
        className="data-[vaul-drawer-direction=bottom]:mx-auto data-[vaul-drawer-direction=bottom]:sm:max-w-lg"
        onCloseAutoFocus={(event) => {
          if (returnFocus?.current) {
            event.preventDefault();
            returnFocus.current.focus();
          }
        }}>
        <DrawerHeader>
          <DrawerTitle>
            {item ? "Редактировать поставщика" : "Добавить поставщика"}
          </DrawerTitle>
          <DrawerDescription>
            {returnFocus
              ? "Активный поставщик сразу подставится в договор."
              : "Название и УНП для справочника контрагентов."}
          </DrawerDescription>
        </DrawerHeader>
        <form
          id={id}
          onSubmit={save}
          className="flex flex-col gap-4 overflow-y-auto px-4 py-2">
          <InputField
            control={control}
            name="name"
            id={`${id}-name`}
            label="Наименование организации"
            placeholder="ООО «Пример»"
            maxLength={512}
            required
          />
          <InputField
            control={control}
            name="unp"
            id={`${id}-unp`}
            label="УНП"
            placeholder="123456789"
            maxLength={16}
            required
          />
          <Controller
            control={control}
            name="is_active"
            render={({ field }) => (
              <Field orientation="horizontal">
                <Checkbox
                  id={`${id}-active`}
                  checked={field.value}
                  onCheckedChange={(checked) =>
                    field.onChange(checked === true)
                  }
                />
                <FieldLabel htmlFor={`${id}-active`}>Активный</FieldLabel>
              </Field>
            )}
          />
          {serverError && (
            <p role="alert" className="text-destructive text-sm">
              {serverError}
            </p>
          )}
        </form>
        <DrawerFooter
          className={returnFocus ? "flex-row justify-end" : undefined}>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isPending}>
            Отмена
          </Button>
          <Button type="submit" form={id} disabled={isPending}>
            {isPending && <Loader2Icon size={16} className="animate-spin" />}
            {item ? "Сохранить" : "Добавить"}
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
