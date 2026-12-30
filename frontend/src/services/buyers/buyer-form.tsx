import type { RefObject } from "react";
import type { Buyer } from "@/shared/api/schema";

import { useId } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2Icon } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

import { rqClient } from "@/shared/api/instance";
import { queryClient } from "@/shared/api/query-client";
import { Button } from "@/shared/components/ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/shared/components/ui/drawer";
import { Field, FieldError, FieldLabel } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { handleHttpError } from "@/shared/lib/helpers/handle-http-error";

import { buyerSchema, type BuyerValues } from "./buyer.schema";

type Props = {
  open: boolean;
  item: Buyer | null;
  returnFocus?: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onSaved?: (buyer: Buyer) => void | Promise<void>;
};

const defaultValues = {
  shot_name: "",
  full_name: "",
  is_active: true,
};
export const BuyerForm = ({
  open,
  item,
  returnFocus,
  onClose,
  onSaved,
}: Props) => {
  const formId = useId();
  const isEdit = item !== null;

  const createMutation = rqClient.useMutation("post", "/api/buyers/");
  const updateMutation = rqClient.useMutation("patch", "/api/buyers/{id}/");

  const formdata = {
    ...defaultValues,
    ...item,
    is_active: item?.is_active ?? true,
  };

  const {
    handleSubmit,
    control,
    formState: { isSubmitting },
  } = useForm<BuyerValues>({
    resolver: zodResolver(buyerSchema),
    values: formdata,
  });

  const submit = handleSubmit(async (values) => {
    let buyer: Buyer;
    try {
      buyer = item
        ? await updateMutation.mutateAsync({
            params: { path: { id: item.id } },
            body: values,
          })
        : await createMutation.mutateAsync({ body: { id: 0, ...values } });
    } catch (error) {
      handleHttpError(error, "Не удалось сохранить закупщика", true);
      return;
    }
    await onSaved?.(buyer);
    void queryClient.invalidateQueries({ queryKey: ["get", "/api/buyers/"] });
    toast.success(isEdit ? "Закупщик обновлён" : "Закупщик добавлен");
    onClose();
  });

  return (
    <Drawer
      open={open}
      onOpenChange={(value) => {
        if (!value && !isSubmitting) onClose();
      }}
      direction={returnFocus ? "bottom" : "right"}
      dismissible={!isSubmitting}
      autoFocus={!!returnFocus}>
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
            {isEdit ? "Редактировать закупщика" : "Добавить закупщика"}
          </DrawerTitle>
          {returnFocus && (
            <DrawerDescription>
              Действующий закупщик сразу подставится в договор.
            </DrawerDescription>
          )}
        </DrawerHeader>

        <form
          id={formId}
          onSubmit={submit}
          className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-2">
          <Controller
            name="shot_name"
            control={control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor={`${formId}-short-name`}>
                  Фамилия и инициалы
                </FieldLabel>
                <Input
                  id={`${formId}-short-name`}
                  placeholder="Иванов И.И."
                  aria-invalid={fieldState.invalid}
                  {...field}
                />
                {fieldState.invalid && (
                  <FieldError errors={[fieldState.error]} />
                )}
              </Field>
            )}
          />

          <Controller
            name="full_name"
            control={control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor={`${formId}-full-name`}>
                  ФИО полностью
                </FieldLabel>
                <Input
                  id={`${formId}-full-name`}
                  placeholder="Иванов Иван Иванович"
                  aria-invalid={fieldState.invalid}
                  {...field}
                />
                {fieldState.invalid && (
                  <FieldError errors={[fieldState.error]} />
                )}
              </Field>
            )}
          />

          <Controller
            name="is_active"
            control={control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel>Статус</FieldLabel>
                <Select
                  name={field.name}
                  value={String(field.value)}
                  onValueChange={(val) => field.onChange(val === "true")}>
                  <SelectTrigger aria-invalid={fieldState.invalid}>
                    <SelectValue placeholder="Выберите статус" />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    <SelectGroup>
                      <SelectItem value="true">Действующий</SelectItem>
                      <SelectItem value="false">Не действующий</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
                {fieldState.invalid && (
                  <FieldError errors={[fieldState.error]} />
                )}
              </Field>
            )}
          />
        </form>

        <DrawerFooter>
          <Button type="submit" form={formId} disabled={isSubmitting}>
            {isSubmitting && <Loader2Icon size={16} className="animate-spin" />}
            {isEdit ? "Сохранить" : "Добавить"}
          </Button>
          <DrawerClose asChild>
            <Button type="button" variant="outline" disabled={isSubmitting}>
              Отмена
            </Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
};
