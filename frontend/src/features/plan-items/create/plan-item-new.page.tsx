import type { Department, Purchase } from "@/shared/api/schema";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  FormProvider,
  useController,
  useForm,
  useFormContext,
  useWatch,
} from "react-hook-form";
import { href, Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import { useCurrentUser } from "@/services/auth";
import { rqClient } from "@/shared/api/instance";
import { queryClient } from "@/shared/api/query-client";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";
import { flattenDepartments } from "@/shared/lib/helpers/flatten-tree";
import { handleHttpError } from "@/shared/lib/helpers/handle-http-error";
import { ROUTES } from "@/shared/model/routes";

import { BeneficiaryDepartmentsSelect } from "../beneficiary-departments-select";
import { CheckboxOptions } from "../checkbox-options";

import {
  type LookupOption,
  PositionDecimal,
  PositionLookup,
  PositionSection,
} from "./form/position-fields";
import { PositionFinancing } from "./form/position-financing";
import {
  createPositionSchema,
  type CreatePositionValues,
} from "./create-position.schema";

const currentYear = new Date().getFullYear();
const monthFormat = new Intl.DateTimeFormat("ru", { month: "long" });
const months = Array.from({ length: 12 }, (_, index) => ({
  id: index + 1,
  label: monthFormat.format(new Date(currentYear, index, 1)),
}));

const lookupParams = { params: { query: { is_active: true } } };
const selectClass = "h-8 w-full rounded-md border bg-background px-2 text-sm";
const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : undefined;

const MultiChoice = ({
  name,
  label,
  options,
}: {
  name: "detail.procedure_months";
  label: string;
  options: LookupOption[];
}) => {
  const { field } = useController<CreatePositionValues, typeof name>({ name });
  return (
    <CheckboxOptions
      label={label}
      options={options}
      selected={field.value}
      onChange={field.onChange}
    />
  );
};

const SubjectFields = ({ purchases }: { purchases: Purchase[] }) => {
  const {
    control,
    register,
    setValue,
    formState: { errors },
  } = useFormContext<CreatePositionValues>();
  const isPublic = useWatch({ control, name: "is_public" });
  const okrb = rqClient.useQuery("get", "/api/okrb/", lookupParams);
  const units = rqClient.useQuery(
    "get",
    "/api/units_of_measurement/",
    lookupParams,
  );

  return (
    <PositionSection title="Общие сведения">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <PositionLookup
          name="plan_purchase"
          label="Годовой план закупок"
          required
          options={purchases.map((plan) => ({
            id: plan.id,
            label: [plan.year ?? "Год не указан", plan.purchase_num]
              .filter(Boolean)
              .join(" · "),
          }))}
        />
        <label className="block space-y-1 text-sm font-medium">
          <span>Категория позиции</span>
          <select
            className={selectClass}
            value={isPublic ? "public" : "internal"}
            onChange={(event) =>
              setValue("is_public", event.target.value === "public", {
                shouldDirty: true,
              })
            }>
            <option value="internal">Непубликуемая</option>
            <option value="public">Публикуемая</option>
          </select>
        </label>
        {isPublic && (
          <label className="block space-y-1 text-sm font-medium">
            <span>Регистрационный номер позиции</span>
            <Input
              maxLength={32}
              placeholder="Если номер уже присвоен"
              {...register("num")}
            />
          </label>
        )}
        <label className="block space-y-1 text-sm font-medium md:col-span-2 xl:col-span-3">
          <span>Наименование предмета закупки</span>
          <Textarea
            required
            aria-invalid={Boolean(errors.detail?.title)}
            {...register("detail.title")}
          />
          {errors.detail?.title && (
            <span className="text-destructive">
              {errors.detail.title.message}
            </span>
          )}
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>Вид предмета закупки</span>
          <select className={selectClass} {...register("detail.type")}>
            <option value="product">Товар</option>
            <option value="job">Работа / услуга</option>
          </select>
        </label>
        <PositionLookup
          name="detail.okrb_product"
          label="Код и наименование ОКРБ 007"
          options={(okrb.data ?? []).map((code) => ({
            id: code.id,
            label: `${code.code} · ${code.title}`,
          }))}
        />
        <PositionLookup
          name="detail.val_unit"
          label="Единица измерения"
          options={(units.data ?? []).map((unit) => ({
            id: unit.id,
            label: `${unit.short_name} · ${unit.code}`,
          }))}
        />
        <PositionDecimal name="detail.val_amount" label="Общее количество" />
        <label className="block space-y-1 text-sm font-medium">
          <span>Валюта позиции</span>
          <select className={selectClass} {...register("detail.val_currency")}>
            {["BYN", "RUB", "USD", "EUR", "CNY"].map((currency) => (
              <option key={currency}>{currency}</option>
            ))}
          </select>
        </label>
      </div>
      {(okrb.isError || units.isError) && (
        <p role="alert" className="text-destructive text-sm">
          Не удалось загрузить ОКРБ или единицы измерения.
        </p>
      )}
      <MultiChoice
        name="detail.procedure_months"
        label="Месяцы проведения процедуры"
        options={months}
      />
      <label className="inline-flex items-center gap-2 text-sm">
        <input type="checkbox" {...register("detail.is_by_organizator")} />
        Закупку проводит организатор
      </label>
    </PositionSection>
  );
};

const PositionForm = ({
  purchases,
  initialPlan,
}: {
  purchases: Purchase[];
  initialPlan: number;
}) => {
  const navigate = useNavigate();
  const { data: user } = useCurrentUser();
  const isDraft = user?.role === "DEPARTMENT_FINANCIER";
  const form = useForm<CreatePositionValues>({
    resolver: zodResolver(createPositionSchema),
    defaultValues: {
      plan_purchase: initialPlan,
      is_public: false,
      num: "",
      detail: {
        title: "",
        type: "product",
        okrb_product: null,
        val_unit: null,
        val_amount: "0",
        val_currency: "BYN",
        fund_cost: "0",
        inner_cost: "0",
        procedure_months: [],
        is_by_organizator: false,
        buyer: null,
        beneficiary_departments: [],
      },
      financing: [],
    },
  });
  const purchaseId = useWatch({ control: form.control, name: "plan_purchase" });
  const { field: beneficiaries } = useController({
    control: form.control,
    name: "detail.beneficiary_departments",
  });
  const year =
    purchases.find((plan) => plan.id === purchaseId)?.year ?? currentYear;
  const buyers = rqClient.useQuery("get", "/api/buyers/", lookupParams);
  const departmentTree = rqClient.useQuery(
    "get",
    "/api/departments/",
    lookupParams,
  );
  const functional = rqClient.useQuery(
    "get",
    "/api/functional_code/",
    lookupParams,
  );
  const economic = rqClient.useQuery(
    "get",
    "/api/economic_code/",
    lookupParams,
  );
  const program = rqClient.useQuery("get", "/api/program_code/", lookupParams);
  const departments = flattenDepartments(
    (departmentTree.data ?? []) as unknown as Department[],
  )
    .map((department) => ({ id: department.id, label: department.short_name }))
    .sort((a, b) => a.label.localeCompare(b.label, "ru"));

  const create = rqClient.useMutation(
    "post",
    "/api/plan_items/create-with-financing/",
  );
  const onSubmit = form.handleSubmit((values) => {
    if (create.isPending) return;
    create.mutate(
      {
        body: {
          ...values,
          num: values.is_public ? values.num : "",
          financing: values.financing.map((line) => ({
            ...line,
            unk: line.unk || undefined,
            budget_code_name: line.budget_code_name || undefined,
          })),
        },
      },
      {
        onSuccess: (item) => {
          void queryClient.invalidateQueries({
            queryKey: ["get", "/api/plan_items/"],
          });
          void queryClient.invalidateQueries({
            queryKey: ["get", "/api/change_requests/"],
          });
          toast.success(
            isDraft ? "Черновик позиции создан" : "Позиция плана создана",
          );
          navigate(href(ROUTES.PLAN_ITEM, { id: String(item.id) }));
        },
        onError: (error) =>
          handleHttpError(error, "Не удалось создать позицию", true),
      },
    );
  });

  return (
    <FormProvider {...form}>
      <form className="space-y-4 pb-8" onSubmit={onSubmit}>
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">Новая позиция плана закупок</h1>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending
              ? "Сохранение…"
              : isDraft
                ? "Сохранить черновик"
                : "Сохранить позицию"}
          </Button>
        </header>
        <fieldset disabled={create.isPending} className="min-w-0 space-y-4">
          <SubjectFields purchases={purchases} />
          <PositionSection title="Исполнитель и подразделения-бенефициары">
            <div className="grid gap-3 md:grid-cols-2">
              <PositionLookup
                name="detail.buyer"
                label="Исполнитель"
                options={(buyers.data ?? []).map((buyer) => ({
                  id: buyer.id,
                  label: buyer.full_name || buyer.shot_name,
                }))}
              />
              <BeneficiaryDepartmentsSelect
                options={departments}
                selected={beneficiaries.value}
                onChange={beneficiaries.onChange}
                disabled={create.isPending}
              />
            </div>
          </PositionSection>
          <PositionFinancing
            year={year}
            departments={
              isDraft
                ? departments.filter(
                    (department) => department.id === user.department,
                  )
                : departments
            }
            functionalCodes={(functional.data ?? []).map((code) => ({
              id: code.id,
              label: `${code.code_api} · ${code.description ?? ""}`,
            }))}
            economicCodes={(economic.data ?? []).map((code) => ({
              id: code.id,
              label: `${code.code_api} · ${code.description ?? ""}`,
            }))}
            programCodes={(program.data ?? []).map((code) => ({
              id: code.id,
              label: `${code.code_api} · ${code.description ?? ""}`,
            }))}
          />
        </fieldset>
        {[buyers, departmentTree, functional, economic, program].some(
          (query) => query.isError,
        ) && (
          <p role="alert" className="text-destructive text-sm">
            Не удалось загрузить часть справочников.
          </p>
        )}
        {create.isError && (
          <div
            role="alert"
            className="text-destructive space-y-1 rounded-md border p-3">
            <p className="font-medium">Не удалось сохранить позицию</p>
            <p>{errorMessage(create.error)}</p>
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button asChild variant="ghost">
            <Link to={ROUTES.PLAN_ITEMS}>Отмена</Link>
          </Button>
          <Button type="submit" disabled={create.isPending}>
            Сохранить позицию
          </Button>
        </div>
      </form>
    </FormProvider>
  );
};

export const Component = () => {
  const [params] = useSearchParams();
  const purchases = rqClient.useQuery("get", "/api/purchases/", {});
  if (purchases.isPending) return <p>Загрузка годовых планов…</p>;
  if (purchases.isError)
    return <p role="alert">Не удалось загрузить годовые планы закупок.</p>;
  const plans = purchases.data;
  const initialPlan =
    plans.find((plan) => plan.id === Number(params.get("purchase"))) ??
    plans.find((plan) => plan.year === currentYear) ??
    plans[0];
  if (!initialPlan)
    return <p>Для создания позиции нужен годовой план закупок.</p>;
  return <PositionForm purchases={plans} initialPlan={initialPlan.id} />;
};
