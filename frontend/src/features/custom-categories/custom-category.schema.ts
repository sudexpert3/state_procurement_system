import z from "zod";

// Значение мульти-комбобокса (ComboboxMultipleField) — элементы списка, а не
// голые id: конвертация в id[] для API происходит только при сабмите
// (см. custom-category-form.tsx), сама форма работает с полными объектами,
// чтобы комбобокс мог отрисовать подписи выбранных чипов без отдельного
// справочника id→подпись.
const comboboxItemSchema = z.object({
  id: z.number(),
  value: z.string(),
});

export const customCategorySchema = z.object({
  name: z.string().min(1, "Обязательное поле"),
  is_active: z.boolean(),
  internal_codes: z.array(comboboxItemSchema),
});

export type CustomCategoryValues = z.input<typeof customCategorySchema>;
