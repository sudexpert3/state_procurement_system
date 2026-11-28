import type { CustomCategory, InternalEconomicCode } from "@/shared/api/schema";

import { useEffect, useMemo, useRef } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2Icon } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

import { rqClient } from "@/shared/api/instance";
import { ComboboxMultipleField } from "@/shared/components/form/multiple-combobox-field";
import { Button } from "@/shared/components/ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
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
import { flattenInternalCodeLeaves } from "@/shared/lib/helpers/flatten-tree";
import { handleHttpError } from "@/shared/lib/helpers/handle-http-error";

import {
  customCategorySchema,
  type CustomCategoryValues,
} from "./custom-category.schema";

type Props = {
  open: boolean;
  item: CustomCategory | null;
  onClose: () => void;
  onSuccess: () => void;
};

const codeLabel = (code: { code: string; name: string }) =>
  `${code.code} — ${code.name}`;

export const CustomCategoryForm = ({
  open,
  item,
  onClose,
  onSuccess,
}: Props) => {
  const isEdit = item !== null;
  const portalContainerRef = useRef<HTMLDivElement | null>(null);

  const internalCodeTreeQuery = rqClient.useQuery(
    "get",
    "/api/internal_economic_code/",
    {},
  );
  const internalCodeOptions = useMemo(
    () =>
      flattenInternalCodeLeaves(
        // TODO: убрать приведение после исправления sub_codes в OpenAPI.
        (internalCodeTreeQuery.data ?? []) as unknown as InternalEconomicCode[],
      ).map((code) => ({ id: code.id, value: codeLabel(code) })),
    [internalCodeTreeQuery.data],
  );

  const createMutation = rqClient.useMutation(
    "post",
    "/api/custom_categories/",
  );
  const updateMutation = rqClient.useMutation(
    "patch",
    "/api/custom_categories/{id}/",
  );
  const isPending = createMutation.isPending || updateMutation.isPending;

  // Мемоизация по `item` — без неё объект/массив внутри пересоздавался бы на
  // КАЖДЫЙ рендер (новая ссылка при том же содержимом), react-hook-form
  // постоянно "видел" бы новый `values` и дёргал пересинхронизацию поля
  // `internal_codes` прямо во время выбора пользователем кодов — это и было
  // причиной дублей при повторном клике по уже выбранному коду (см.
  // CurrentStatus.md/чат: баг нашёлся через сравнение с рабочим
  // payments-toolbar.tsx, где value приходит из обычного useState).
  const formdata: CustomCategoryValues = useMemo(
    () => ({
      name: item?.name ?? "",
      is_active: item?.is_active ?? true,
      internal_codes: (item?.internal_codes_detail ?? []).map((code) => ({
        id: code.id,
        value: codeLabel(code),
      })),
    }),
    [item],
  );

  const { handleSubmit, control, reset } = useForm<CustomCategoryValues>({
    resolver: zodResolver(customCategorySchema),
    values: formdata,
  });

  // `values` синхронизирует форму только когда САМ formdata реально
  // меняется — а он не меняется между двумя открытиями "Добавить" подряд
  // (`item` оба раза null). Форсируем reset на каждый переход открытия
  // drawer'а, иначе название/выбранные коды предыдущей попытки оставались
  // в полях при повторном "Добавить" без перезагрузки страницы.
  useEffect(() => {
    if (open) reset(formdata);
  }, [open, formdata, reset]);

  const handleSuccess = (message: string) => {
    toast.success(message);
    onClose();
    onSuccess();
  };

  const submit = handleSubmit((values) => {
    const body = {
      name: values.name,
      is_active: values.is_active,
      internal_codes: values.internal_codes.map((code) => code.id),
    };

    if (item) {
      updateMutation.mutate(
        { params: { path: { id: item.id } }, body },
        {
          onSuccess: () => handleSuccess("Категория обновлена"),
          onError: (error) =>
            handleHttpError(error, "Не удалось сохранить категорию", true),
        },
      );
    } else {
      createMutation.mutate(
        { body: { id: 0, internal_codes_detail: [], ...body } },
        {
          onSuccess: () => handleSuccess("Категория добавлена"),
          onError: (error) =>
            handleHttpError(error, "Не удалось создать категорию", true),
        },
      );
    }
  });

  return (
    <Drawer open={open} onOpenChange={(v) => !v && onClose()} direction="right">
      <DrawerContent
        className="flex flex-col data-[vaul-drawer-direction=right]:sm:max-w-3xl"
        ref={portalContainerRef}>
        <DrawerHeader>
          <DrawerTitle>
            {isEdit
              ? "Редактировать категорию"
              : "Добавить кастомную категорию"}
          </DrawerTitle>
        </DrawerHeader>

        <form
          id="custom-category-form"
          onSubmit={submit}
          className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-2">
          <Controller
            name="name"
            control={control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="field-name">Название категории</FieldLabel>
                <Input
                  id="field-name"
                  placeholder="Реагенты"
                  aria-invalid={fieldState.invalid}
                  {...field}
                />
                {fieldState.invalid && (
                  <FieldError errors={[fieldState.error]} />
                )}
              </Field>
            )}
          />

          <ComboboxMultipleField
            control={control}
            name="internal_codes"
            label="Внутренние коды ЭКР"
            items={internalCodeOptions}
            showClear
            placeholder={
              internalCodeTreeQuery.isLoading
                ? "Загрузка..."
                : "Поиск по коду/наименованию..."
            }
            chipsClassName="w-full max-w-none bg-white"
            portalContainer={portalContainerRef}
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
                      <SelectItem value="true">Действующая</SelectItem>
                      <SelectItem value="false">Не действующая</SelectItem>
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
          <Button
            type="submit"
            form="custom-category-form"
            disabled={isPending}>
            {isPending && <Loader2Icon size={16} className="animate-spin" />}
            {isEdit ? "Сохранить" : "Добавить"}
          </Button>
          <DrawerClose asChild>
            <Button
              variant="destructive"
              onClick={onClose}
              disabled={isPending}>
              Отмена
            </Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
};
