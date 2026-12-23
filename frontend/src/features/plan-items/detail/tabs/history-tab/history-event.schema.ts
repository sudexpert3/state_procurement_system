import { z } from "zod";

// Только правка уже созданного события (вид события + дата) — создание идёт
// напрямую по клику на кнопку вида события, без формы (см. history-tab.tsx).
export const historyEventSchema = z.object({
  event_type: z.number({ error: "Выберите вид события" }),
  occurred_at: z.coerce.date<Date>({ error: "Укажите дату события" }),
  note: z.string().max(10000),
});

export type HistoryEventFormInput = z.input<typeof historyEventSchema>;
export type HistoryEventFormValues = z.output<typeof historyEventSchema>;
