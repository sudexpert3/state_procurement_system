import { z } from "zod";

export const contractSchema = z
  .object({
    number: z.string().min(1, { error: "Обязательное поле" }),
    contract_date: z.coerce.date<Date>().nullable(),
    received_date: z.coerce.date<Date>().nullable(),
    plan_item: z.number().nullable(),
    supplier: z.number().nullable(),
    total_cost: z.coerce.number<number>({ error: "Должно быть числом" }),
    buyer: z.number().nullable(),
    payment_terms: z.string(),
    planned_delivery_date: z.coerce.date<Date>().nullable(),
    notice: z.string(),
    is_registered_in_treasury: z.boolean(),
    construction_type: z.string(),
    procurement_method_detail: z.number().nullable(),
    fixed_assets_plan_item: z.string(),
    /** Основной договор (для Доп. соглашений) */
    parent_contract: z.number().nullable(),
    specification: z.array(
      z
        .object({
          line_id: z.number().int().positive().optional(),
          plan_item: z.number().nullable(),
          plan_purchase: z.number().optional(),
          plan_share: z
            .number({ error: "Выберите долю финансирования" })
            .int()
            .positive("Выберите долю финансирования"),
          title: z.string().max(2048),
          contract_amount: z
            .string()
            .regex(/^-?\d+(?:\.\d{1,3})?$/, "Укажите количество"),
          contract_cost: z
            .string()
            .regex(/^-?\d+(?:\.\d{1,2})?$/, "Укажите сумму до копеек"),
        })
        .refine((line) => line.plan_item !== null, {
          error: "Выберите пункт плана закупок",
          path: ["plan_item"],
        })
        .refine(
          (line) =>
            line.line_id !== undefined || Number(line.contract_amount) >= 0,
          {
            error: "Количество не может быть отрицательным",
            path: ["contract_amount"],
          },
        )
        .refine(
          (line) =>
            line.line_id !== undefined || Number(line.contract_cost) > 0,
          {
            error: "Сумма должна быть больше 0",
            path: ["contract_cost"],
          },
        ),
    ),
  })
  .refine(
    (values) => values.specification.length > 0 || values.total_cost > 0,
    {
      error: "Сумма должна быть больше 0",
      path: ["total_cost"],
    },
  )
  .refine((values) => values.supplier !== null, {
    error: "Выберите поставщика",
    path: ["supplier"],
  })
  .refine((values) => values.planned_delivery_date !== null, {
    error: "Укажите плановую дату исполнения",
    path: ["planned_delivery_date"],
  });

export type ContractFormInput = z.input<typeof contractSchema>;
export type ContractFormValues = z.output<typeof contractSchema>;
