import type {
  PlanItemHistoryEvent,
  PlanItemHistoryEventType,
} from "@/shared/api/schema";

import { useMemo } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2Icon } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

import { rqClient } from "@/shared/api/instance";
import { DatePickerField } from "@/shared/components/form/date-picker-field";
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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Textarea } from "@/shared/components/ui/textarea";
import { handleHttpError } from "@/shared/lib/helpers/handle-http-error";

import {
  type HistoryEventFormInput,
  historyEventSchema,
} from "./history-event.schema";

type Props = {
  open: boolean;
  item: PlanItemHistoryEvent | null;
  eventTypes: PlanItemHistoryEventType[];
  onClose: () => void;
  onSuccess: () => void;
};

// Только правка — создание события идёт напрямую по клику на кнопку вида
// события в history-tab.tsx, без этой формы.
export const HistoryEventForm = ({
  open,
  item,
  eventTypes,
  onClose,
  onSuccess,
}: Props) => {
  const updateMutation = rqClient.useMutation(
    "patch",
    "/api/plan_item_history_events/{id}/",
  );

  // Мемоизация обязательна — react-hook-form сверяет `values` на каждый
  // рендер и делает reset(), если ссылка изменилась; немемоизированный
  // объект с `new Date()` внутри создавал бы новый объект на КАЖДЫЙ рендер
  // (разная миллисекунда) → reset() зацикливался ("Maximum update depth
  // exceeded"), тот же баг и тот же фикс, что уже был в
  // department-limit-form.tsx (см. CurrentStatus.md).
  const formdata: HistoryEventFormInput = useMemo(
    () => ({
      event_type: item?.event_type ?? 0,
      occurred_at: item?.occurred_at ? new Date(item.occurred_at) : new Date(),
      note: item?.note ?? "",
    }),
    [item],
  );

  const { handleSubmit, control } = useForm<HistoryEventFormInput>({
    resolver: zodResolver(historyEventSchema),
    values: formdata,
  });

  const submit = handleSubmit((values) => {
    if (!item) return;

    updateMutation.mutate(
      {
        params: { path: { id: item.id } },
        body: {
          event_type: values.event_type,
          occurred_at: values.occurred_at.toISOString(),
          note: values.note,
        },
      },
      {
        onSuccess: () => {
          toast.success("Событие обновлено");
          onClose();
          onSuccess();
        },
        onError: (error) =>
          handleHttpError(error, "Не удалось сохранить событие", true),
      },
    );
  });

  return (
    <Drawer open={open} onOpenChange={(v) => !v && onClose()} direction="right">
      <DrawerContent className="flex flex-col">
        <DrawerHeader>
          <DrawerTitle>Редактировать событие истории</DrawerTitle>
        </DrawerHeader>

        <form
          id="history-event-form"
          onSubmit={submit}
          className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-2">
          <Controller
            name="event_type"
            control={control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel>Вид события</FieldLabel>
                <Select
                  name={field.name}
                  value={String(field.value)}
                  onValueChange={(val) => field.onChange(Number(val))}>
                  <SelectTrigger aria-invalid={fieldState.invalid}>
                    <SelectValue placeholder="Выберите вид события" />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    <SelectGroup>
                      {eventTypes.map((type) => (
                        <SelectItem key={type.id} value={String(type.id)}>
                          {type.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                {fieldState.invalid && (
                  <FieldError errors={[fieldState.error]} />
                )}
              </Field>
            )}
          />

          <DatePickerField
            control={control}
            name="occurred_at"
            label="Дата события"
            placeholder="Выберите дату"
          />
          <Controller
            name="note"
            control={control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel>Примечание</FieldLabel>
                <Textarea
                  {...field}
                  aria-invalid={fieldState.invalid}
                  placeholder="Свободная запись"
                  style={{ minHeight: "300px" }}
                />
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
            form="history-event-form"
            disabled={updateMutation.isPending}>
            {updateMutation.isPending && (
              <Loader2Icon size={16} className="animate-spin" />
            )}
            Сохранить
          </Button>
          <DrawerClose asChild>
            <Button variant="outline" disabled={updateMutation.isPending}>
              Отмена
            </Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
};
