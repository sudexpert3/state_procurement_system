import type {
  Contract,
  Department,
  PlanItemFull,
  TreasuryPayment,
} from "@/shared/api/schema";

import { useEffect, useMemo, useRef, useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useDebounceValue } from "@siberiacancode/reactuse";
import { format, getQuarter } from "date-fns";
import { Loader2Icon, XIcon } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

import {
  findPaymentFundingCodes,
  fundingCodeKey,
  getContractFundingCodes,
  type QuarterlyPaymentTarget,
} from "@/services/contracts";
import { rqClient } from "@/shared/api/instance";
import { DatePickerField } from "@/shared/components/form/date-picker-field";
import { InputField } from "@/shared/components/form/input-field";
import { Badge } from "@/shared/components/ui/badge";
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
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/shared/components/ui/drawer";
import { Field, FieldError, FieldLabel } from "@/shared/components/ui/field";
import { Textarea } from "@/shared/components/ui/textarea";
import { flattenDepartments } from "@/shared/lib/helpers/flatten-tree";
import { handleHttpError } from "@/shared/lib/helpers/handle-http-error";
import { useInternalEconomicCodes } from "@/shared/lib/react/use-internal-economic-codes";
import { cn } from "@/shared/lib/utils";

import { invalidateContractPayments } from "./invalidate-contract-payments";
import {
  type PaymentFormInput,
  type PaymentFormValues,
  paymentSchema,
} from "./payment.schema";

const defaultValues: PaymentFormInput = {
  mode: "contract",
  contract: null,
  plan_item: null,
  departments: [],
  economic_class: null,
  functional_class: null,
  program_class: null,
  internal_economic_class: null,
  kind: null,
  amount: 0,
  payment_date: new Date(),
  save_date: null,
  payment_number: "",
  notice: "",
};

type Props = {
  open: boolean;
  item: TreasuryPayment | null;
  /**
   * Режим просмотра (открыт кликом по строке реестра) — поля остаются как
   * обычно, скрыта только кнопка «Сохранить» (переключиться в редактирование
   * можно отдельно, карандашом в колонке действий списка).
   */
  readOnly?: boolean;
  /**
   * Договор уже зафиксирован контекстом (таб «Платежи» на карточке позиции
   * плана, см. CurrentStatus.md) — переключатель режима и выбор договора
   * скрыты, платёж всегда создаётся/редактируется привязанным к этому договору.
   */
  fixedContract?: Contract;
  directPlanPayment?: boolean;
  plan?: PlanItemFull;
  initialQuarter?: QuarterlyPaymentTarget;
  onClose: () => void;
  onSuccess: () => void;
};

export const PaymentForm = ({
  open,
  item,
  readOnly = false,
  fixedContract,
  directPlanPayment = false,
  plan: currentPlan,
  initialQuarter,
  onClose,
  onSuccess,
}: Props) => {
  "use no memo";

  const portalContainerRef = useRef<HTMLDivElement | null>(null);
  const [positionSearch, setPositionSearch] = useState("");
  const [positionPurchaseId, setPositionPurchaseId] = useState<number>();
  const positionQuery = useDebounceValue(positionSearch.trim(), 300);
  const [chosenPosition, setChosenPosition] = useState<{
    id: number;
    num?: string | null;
    title?: string | null;
  } | null>(null);
  const isEdit = item !== null;
  const isNewFixedPayment = fixedContract != null && !isEdit;
  const specificationOnly = isNewFixedPayment && !initialQuarter;
  const initialPaymentDate = useMemo(() => {
    if (!initialQuarter) return defaultValues.payment_date;
    const { year, quarter } = initialQuarter;
    const quarterNumber = Number(quarter.slice(1));
    const today = new Date();
    return today.getFullYear() === year && getQuarter(today) === quarterNumber
      ? today
      : new Date(year, (quarterNumber - 1) * 3, 1);
  }, [initialQuarter]);

  const contractsQuery = rqClient.useQuery(
    "get",
    "/api/contracts/",
    { params: { query: { limit: 1000 } } },
    { enabled: !fixedContract && !directPlanPayment },
  );
  const departmentsQuery = rqClient.useQuery("get", "/api/departments/", {
    params: { query: { is_active: true } },
  });
  const economicCodeQuery = rqClient.useQuery("get", "/api/economic_code/", {
    params: { query: { is_active: true } },
  });
  const functionalCodeQuery = rqClient.useQuery(
    "get",
    "/api/functional_code/",
    { params: { query: { is_active: true } } },
  );
  const programCodeQuery = rqClient.useQuery("get", "/api/program_code/", {
    params: { query: { is_active: true } },
  });
  const kindOfPaymentQuery = rqClient.useQuery("get", "/api/kind_of_payment/");

  const departments = useMemo(
    // TODO: убрать приведение после исправления sub_departments в OpenAPI.
    () =>
      flattenDepartments(
        (departmentsQuery.data ?? []) as unknown as Department[],
      ),
    [departmentsQuery.data],
  );

  const createMutation = rqClient.useMutation("post", "/api/payments/");
  const updateMutation = rqClient.useMutation("patch", "/api/payments/{id}/");
  const isPending = createMutation.isPending || updateMutation.isPending;

  const formValues: PaymentFormInput = item
    ? {
        mode: item.contract ? "contract" : "free",
        contract: item.contract ?? null,
        plan_item: item.plan_item ?? null,
        departments: item.departments ?? [],
        economic_class: item.economic_class ?? null,
        functional_class: item.functional_class ?? null,
        program_class: item.program_class ?? null,
        internal_economic_class: item.internal_economic_class ?? null,
        kind: item.kind ?? null,
        amount: Number(item.amount ?? 0),
        payment_date: item.payment_date
          ? new Date(item.payment_date)
          : new Date(),
        save_date: item.save_date ? new Date(item.save_date) : null,
        payment_number: item.payment_number ?? "",
        notice: item.notice ?? "",
      }
    : fixedContract
      ? {
          ...defaultValues,
          contract: fixedContract.id,
          payment_date: initialPaymentDate,
          economic_class: initialQuarter?.codes.economic?.id ?? null,
          internal_economic_class: initialQuarter?.codes.internal?.id ?? null,
        }
      : directPlanPayment
        ? { ...defaultValues, mode: "free" }
        : defaultValues;

  const {
    control,
    handleSubmit,
    watch,
    setValue,
    setError,
    clearErrors,
    formState,
  } = useForm<PaymentFormInput, unknown, PaymentFormValues>({
    resolver: zodResolver(paymentSchema),
    values: formValues,
  });

  const contractKindId = kindOfPaymentQuery.data?.find(
    (kind) =>
      !kind.is_refund &&
      kind.name.trim().toLocaleLowerCase("ru") === "по договору",
  )?.id;
  const defaultKindApplied = useRef(false);
  useEffect(() => {
    if (!open || !isNewFixedPayment) {
      defaultKindApplied.current = false;
      return;
    }
    if (!defaultKindApplied.current && contractKindId != null) {
      setValue("kind", contractKindId);
      defaultKindApplied.current = true;
    }
  }, [contractKindId, isNewFixedPayment, open, setValue]);

  // React Hook Form watch() не поддерживает безопасную мемоизацию React Compiler.
  // eslint-disable-next-line react-hooks/incompatible-library
  const mode = watch("mode");
  const selectedPositionId = watch("plan_item");
  const canLinkPosition =
    open && mode === "free" && !readOnly && !directPlanPayment;
  const { data: purchases } = rqClient.useQuery(
    "get",
    "/api/purchases/",
    {},
    { enabled: canLinkPosition },
  );
  const { data: positions } = rqClient.useQuery(
    "get",
    "/api/plan_items/",
    {
      params: {
        query: {
          search: positionQuery,
          purchase: positionPurchaseId,
          limit: 30,
        },
      },
    },
    {
      enabled: canLinkPosition && positionQuery.length > 1,
    },
  );
  const selectedPosition =
    chosenPosition?.id === selectedPositionId
      ? chosenPosition
      : selectedPositionId === item?.plan_item && selectedPositionId != null
        ? {
            id: selectedPositionId,
            num: item?.plan_item_num,
            title: item?.procurement_title,
          }
        : null;
  const economicClassId = watch("economic_class");
  const selectedDepartmentIds = watch("departments");
  const contractId = watch("contract");
  const selectedContract =
    fixedContract ??
    contractsQuery.data?.results.find((contract) => contract.id === contractId);
  const planId = selectedContract?.plan_item ?? 0;
  const fundingPlan =
    initialQuarter && currentPlan?.id !== planId ? undefined : currentPlan;
  const planQuery = rqClient.useQuery(
    "get",
    "/api/plan_items/{id}/",
    { params: { path: { id: planId } } },
    { enabled: mode === "contract" && !fundingPlan && planId > 0 },
  );
  const plan = fundingPlan ?? (planQuery.data as PlanItemFull | undefined);
  const financialYear = (date: Date) => {
    const calendarYear = date.getFullYear();
    return item?.payment_date?.slice(0, 4) === String(calendarYear)
      ? (item.payment_year ?? calendarYear)
      : calendarYear;
  };
  const paymentDate = watch("payment_date");
  const paymentYear = paymentDate ? financialYear(paymentDate) : undefined;
  const availableCodes =
    specificationOnly && fixedContract
      ? getContractFundingCodes(fixedContract, undefined).filter(
          (pair) => pair.internal != null,
        )
      : mode === "contract" && selectedContract && paymentYear != null
        ? getContractFundingCodes(selectedContract, plan, paymentYear)
        : [];
  const initialCodes = initialQuarter?.codes;
  const fundingCodes =
    availableCodes.length === 0 &&
    initialQuarter?.year === paymentYear &&
    (initialCodes?.economic || initialCodes?.internal)
      ? [initialCodes]
      : availableCodes;
  const selectedCodes = findPaymentFundingCodes(
    fundingCodes,
    economicClassId,
    watch("internal_economic_class"),
  );
  const internalCodeQuery = useInternalEconomicCodes(
    mode === "free" ? economicClassId : null,
    { enabled: open && !specificationOnly && fundingCodes.length === 0 },
  );
  const internalCodeLeaves = internalCodeQuery.codes;

  const handleSuccess = (message: string) => {
    invalidateContractPayments();
    toast.success(message);
    onClose();
    onSuccess();
  };

  const submit = handleSubmit((values) => {
    if ((specificationOnly || fundingCodes.length > 0) && !selectedCodes) {
      setError("economic_class", {
        message: fundingCodes.length
          ? "Выберите коды ЭКР платежа."
          : "Заполните внутренний код ЭКР в спецификации договора.",
      });
      return;
    }
    // Сериализатор платежей читает readonly-поля (quarter/*_detail) как обязательные
    // в сгенерированном типе (drf-spectacular не умеет отмечать их optional при
    // вложенных сериализаторах) — на вход бэкенд их игнорирует. См. ту же причину
    // в services/change-requests/types.ts.
    const body = {
      contract: values.mode === "contract" ? values.contract : null,
      plan_item:
        values.mode === "free"
          ? ((directPlanPayment ? currentPlan?.id : values.plan_item) ?? null)
          : null,
      departments: values.mode === "free" ? values.departments : [],
      economic_class:
        selectedCodes?.economic?.id ??
        (values.mode === "free" || !fundingCodes.length
          ? values.economic_class
          : null),
      functional_class: values.mode === "free" ? values.functional_class : null,
      program_class: values.mode === "free" ? values.program_class : null,
      internal_economic_class:
        selectedCodes?.internal?.id ?? values.internal_economic_class,
      kind: values.kind,
      amount: String(values.amount),
      payment_date: format(values.payment_date, "yyyy-MM-dd"),
      payment_year: financialYear(values.payment_date),
      // Дата разнесения по умолчанию совпадает с датой платежа, если не указана отдельно.
      save_date: format(values.save_date ?? values.payment_date, "yyyy-MM-dd"),
      payment_number: values.payment_number || null,
      notice: values.notice || null,
    } as unknown as TreasuryPayment;

    if (item) {
      updateMutation.mutate(
        { params: { path: { id: item.id } }, body },
        {
          onSuccess: () => handleSuccess("Платёж обновлён"),
          onError: (error) =>
            handleHttpError(error, "Не удалось сохранить платёж", true),
        },
      );
    } else {
      createMutation.mutate(
        { body },
        {
          onSuccess: () => handleSuccess("Платёж добавлен"),
          onError: (error) =>
            handleHttpError(error, "Не удалось создать платёж", true),
        },
      );
    }
  });

  return (
    <Drawer open={open} onOpenChange={(v) => !v && onClose()} direction="right">
      <DrawerContent
        className={cn(
          "flex flex-col",
          "data-[vaul-drawer-direction=right]:w-full",
          "data-[vaul-drawer-direction=right]:sm:w-[max(24rem,33.333%)]",
          "data-[vaul-drawer-direction=right]:sm:max-w-none",
        )}
        ref={portalContainerRef}>
        <DrawerHeader>
          <DrawerTitle>
            {readOnly
              ? "Платёж"
              : isEdit
                ? "Редактировать платёж"
                : "Новый платёж"}
          </DrawerTitle>
        </DrawerHeader>

        <form
          id="payment-form"
          onSubmit={submit}
          className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-2">
          {!fixedContract && !directPlanPayment && (
            <Controller
              name="mode"
              control={control}
              render={({ field }) => (
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant={field.value === "contract" ? "default" : "outline"}
                    onClick={() => field.onChange("contract")}>
                    По договору
                  </Button>
                  <Button
                    type="button"
                    variant={field.value === "free" ? "default" : "outline"}
                    onClick={() => field.onChange("free")}>
                    Свободный платёж
                  </Button>
                </div>
              )}
            />
          )}

          {fixedContract && (
            <Field>
              <FieldLabel>Договор</FieldLabel>
              <p className="text-sm font-medium">
                {fixedContract.number} — {fixedContract.supplier_detail.name}
              </p>
            </Field>
          )}

          {mode === "contract" && !fixedContract && (
            <Controller
              name="contract"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel>Договор</FieldLabel>
                  <Combobox
                    items={contractsQuery.data?.results ?? []}
                    value={
                      contractsQuery.data?.results.find(
                        (c) => c.id === field.value,
                      ) ?? null
                    }
                    onValueChange={(contract) =>
                      field.onChange(contract?.id ?? null)
                    }
                    itemToStringLabel={(c) => (c ? `${c.number}` : "")}
                    itemToStringValue={(c) => (c ? String(c.id) : "")}
                    autoHighlight>
                    <ComboboxInput
                      placeholder="Поиск по номеру договора..."
                      disabled={contractsQuery.isLoading}
                      showClear
                      aria-invalid={fieldState.invalid}
                    />
                    <ComboboxContent portalContainer={portalContainerRef}>
                      <ComboboxEmpty>
                        {contractsQuery.isLoading
                          ? "Загрузка..."
                          : "Договор не найден"}
                      </ComboboxEmpty>
                      <ComboboxList>
                        {(c) => (
                          <ComboboxItem key={c.id} value={c}>
                            {c.number} — {c.supplier_detail.name}
                          </ComboboxItem>
                        )}
                      </ComboboxList>
                    </ComboboxContent>
                  </Combobox>
                  {fieldState.invalid && (
                    <FieldError errors={[fieldState.error]} />
                  )}
                </Field>
              )}
            />
          )}

          {mode === "free" && (
            <>
              {directPlanPayment || readOnly ? (
                (directPlanPayment || item?.plan_item != null) && (
                  <Field>
                    <FieldLabel>Позиция плана</FieldLabel>
                    <p className="text-sm">
                      {currentPlan?.title ??
                        item?.procurement_title ??
                        item?.plan_item_num}
                    </p>
                  </Field>
                )
              ) : (
                <Field>
                  <FieldLabel htmlFor="payment-position-year">
                    Год плана
                  </FieldLabel>
                  <select
                    id="payment-position-year"
                    className="border-input h-9 rounded-md border bg-transparent px-3 text-sm"
                    value={positionPurchaseId ?? ""}
                    onChange={(event) =>
                      setPositionPurchaseId(
                        event.target.value
                          ? Number(event.target.value)
                          : undefined,
                      )
                    }>
                    <option value="">Последний план</option>
                    {purchases?.map((purchase) => (
                      <option key={purchase.id} value={purchase.id}>
                        {purchase.year}
                      </option>
                    ))}
                  </select>
                  <FieldLabel>Позиция плана</FieldLabel>
                  <Combobox
                    items={positions?.results ?? []}
                    value={selectedPosition}
                    isItemEqualToValue={(option, value) =>
                      option?.id === value?.id
                    }
                    itemToStringLabel={(row) =>
                      [row?.num, row?.title].filter(Boolean).join(" · ")
                    }
                    itemToStringValue={(row) => (row ? String(row.id) : "")}
                    filter={null}
                    onInputValueChange={(value, details) => {
                      if (details?.reason === "input-change" || !value)
                        setPositionSearch(value);
                    }}
                    onValueChange={(row) => {
                      setValue("plan_item", row?.id ?? null);
                      setChosenPosition(row);
                    }}>
                    <ComboboxInput
                      placeholder="Номер или наименование позиции"
                      showClear
                    />
                    <ComboboxContent portalContainer={portalContainerRef}>
                      <ComboboxEmpty>
                        Введите номер или наименование позиции
                      </ComboboxEmpty>
                      <ComboboxList>
                        {(row) => (
                          <ComboboxItem key={row.id} value={row}>
                            {[row.num, row.title].filter(Boolean).join(" · ")}
                          </ComboboxItem>
                        )}
                      </ComboboxList>
                    </ComboboxContent>
                  </Combobox>
                </Field>
              )}
              <Field>
                <FieldLabel>Подразделения</FieldLabel>
                <div className="flex flex-wrap gap-2">
                  {selectedDepartmentIds.map((id) => (
                    <Badge key={id} variant="secondary" className="gap-1">
                      {departments.find((d) => d.id === id)?.short_name ?? id}
                      <button
                        type="button"
                        onClick={() =>
                          setValue(
                            "departments",
                            selectedDepartmentIds.filter((d) => d !== id),
                          )
                        }>
                        <XIcon size={12} />
                      </button>
                    </Badge>
                  ))}
                </div>
                <Combobox
                  items={departments.filter(
                    (d) => !selectedDepartmentIds.includes(d.id),
                  )}
                  value={null as Department | null}
                  onValueChange={(department) => {
                    if (department) {
                      setValue("departments", [
                        ...selectedDepartmentIds,
                        department.id,
                      ]);
                    }
                  }}
                  itemToStringLabel={(d) => d?.short_name ?? ""}
                  itemToStringValue={(d) => (d ? String(d.id) : "")}>
                  <ComboboxInput
                    placeholder="Добавить подразделение..."
                    disabled={departmentsQuery.isLoading}
                  />
                  <ComboboxContent portalContainer={portalContainerRef}>
                    <ComboboxEmpty>Подразделение не найдено</ComboboxEmpty>
                    <ComboboxList>
                      {(d) => (
                        <ComboboxItem key={d.id} value={d}>
                          {d.short_name}
                        </ComboboxItem>
                      )}
                    </ComboboxList>
                  </ComboboxContent>
                </Combobox>
              </Field>

              <Controller
                name="economic_class"
                control={control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel>Статья ЭКР (внешняя)</FieldLabel>
                    <Combobox
                      items={economicCodeQuery.data ?? []}
                      value={
                        (economicCodeQuery.data ?? []).find(
                          (c) => c.id === field.value,
                        ) ?? null
                      }
                      onValueChange={(c) => {
                        const nextId = c?.id ?? null;
                        if (nextId != null && nextId !== field.value) {
                          setValue("internal_economic_class", null, {
                            shouldDirty: true,
                          });
                        }
                        field.onChange(nextId);
                      }}
                      itemToStringLabel={(c) =>
                        c ? `${c.code_api} ${c.description ?? ""}` : ""
                      }
                      itemToStringValue={(c) => (c ? String(c.id) : "")}>
                      <ComboboxInput
                        placeholder="Поиск по коду..."
                        showClear
                        aria-invalid={fieldState.invalid}
                      />
                      <ComboboxContent portalContainer={portalContainerRef}>
                        <ComboboxEmpty>Не найдено</ComboboxEmpty>
                        <ComboboxList>
                          {(c) => (
                            <ComboboxItem key={c.id} value={c}>
                              {c.code_api} — {c.description}
                            </ComboboxItem>
                          )}
                        </ComboboxList>
                      </ComboboxContent>
                    </Combobox>
                    {fieldState.invalid && (
                      <FieldError errors={[fieldState.error]} />
                    )}
                  </Field>
                )}
              />

              <Controller
                name="functional_class"
                control={control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel>Функциональная классификация</FieldLabel>
                    <Combobox
                      items={functionalCodeQuery.data ?? []}
                      value={
                        (functionalCodeQuery.data ?? []).find(
                          (c) => c.id === field.value,
                        ) ?? null
                      }
                      onValueChange={(c) => field.onChange(c?.id ?? null)}
                      itemToStringLabel={(c) =>
                        c ? `${c.code_api} ${c.description ?? ""}` : ""
                      }
                      itemToStringValue={(c) => (c ? String(c.id) : "")}>
                      <ComboboxInput
                        placeholder="Поиск по коду..."
                        showClear
                        aria-invalid={fieldState.invalid}
                      />
                      <ComboboxContent portalContainer={portalContainerRef}>
                        <ComboboxEmpty>Не найдено</ComboboxEmpty>
                        <ComboboxList>
                          {(c) => (
                            <ComboboxItem key={c.id} value={c}>
                              {c.code_api} — {c.description}
                            </ComboboxItem>
                          )}
                        </ComboboxList>
                      </ComboboxContent>
                    </Combobox>
                    {fieldState.invalid && (
                      <FieldError errors={[fieldState.error]} />
                    )}
                  </Field>
                )}
              />

              <Controller
                name="program_class"
                control={control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel>Программная классификация</FieldLabel>
                    <Combobox
                      items={programCodeQuery.data ?? []}
                      value={
                        (programCodeQuery.data ?? []).find(
                          (c) => c.id === field.value,
                        ) ?? null
                      }
                      onValueChange={(c) => field.onChange(c?.id ?? null)}
                      itemToStringLabel={(c) =>
                        c ? `${c.code_api} ${c.description ?? ""}` : ""
                      }
                      itemToStringValue={(c) => (c ? String(c.id) : "")}>
                      <ComboboxInput
                        placeholder="Поиск по коду..."
                        showClear
                        aria-invalid={fieldState.invalid}
                      />
                      <ComboboxContent portalContainer={portalContainerRef}>
                        <ComboboxEmpty>Не найдено</ComboboxEmpty>
                        <ComboboxList>
                          {(c) => (
                            <ComboboxItem key={c.id} value={c}>
                              {c.code_api} — {c.description}
                            </ComboboxItem>
                          )}
                        </ComboboxList>
                      </ComboboxContent>
                    </Combobox>
                    {fieldState.invalid && (
                      <FieldError errors={[fieldState.error]} />
                    )}
                  </Field>
                )}
              />
            </>
          )}

          {specificationOnly || fundingCodes.length > 0 ? (
            <Field data-invalid={!!formState.errors.economic_class}>
              <FieldLabel htmlFor="payment-funding-codes">
                {specificationOnly
                  ? "Экономическая классификация внутренняя"
                  : "Коды ЭКР платежа"}
              </FieldLabel>
              <select
                id="payment-funding-codes"
                className="bg-background w-full min-w-0 rounded-md border p-2"
                value={selectedCodes ? fundingCodeKey(selectedCodes) : ""}
                disabled={fundingCodes.length === 0}
                onChange={(event) => {
                  const codes = fundingCodes.find(
                    (pair) => fundingCodeKey(pair) === event.target.value,
                  );
                  setValue("economic_class", codes?.economic?.id ?? null);
                  setValue(
                    "internal_economic_class",
                    codes?.internal?.id ?? null,
                  );
                  clearErrors("economic_class");
                }}>
                <option value="">
                  {specificationOnly
                    ? "Выберите внутренний код из спецификации"
                    : "Выберите коды ЭКР"}
                </option>
                {fundingCodes.map((pair) => (
                  <option
                    value={fundingCodeKey(pair)}
                    key={fundingCodeKey(pair)}>
                    {specificationOnly
                      ? [
                          pair.internal?.code,
                          pair.internal?.name,
                          pair.economic?.code_api,
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : `${pair.economic?.code_api ?? "—"} · ${pair.internal?.code ?? "—"}`}
                  </option>
                ))}
              </select>
              {specificationOnly && fundingCodes.length === 0 && (
                <p className="text-muted-foreground text-sm">
                  В спецификации договора нет внутренних кодов ЭКР.
                </p>
              )}
              {formState.errors.economic_class && (
                <FieldError errors={[formState.errors.economic_class]} />
              )}
            </Field>
          ) : (
            <Controller
              name="internal_economic_class"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel>
                    Экономическая классификация внутренняя
                  </FieldLabel>
                  <Combobox
                    items={internalCodeLeaves}
                    value={
                      internalCodeLeaves.find((c) => c.id === field.value) ??
                      (item?.internal_economic_class === field.value
                        ? (item?.internal_economic_class_detail ?? null)
                        : null)
                    }
                    onValueChange={(c) => field.onChange(c?.id ?? null)}
                    itemToStringLabel={(c) =>
                      c ? `${c.code} - ${c.name}` : ""
                    }
                    itemToStringValue={(c) => (c ? String(c.id) : "")}>
                    <ComboboxInput
                      placeholder="Поиск по коду/наименованию..."
                      disabled={internalCodeQuery.isLoading}
                      showClear
                      aria-invalid={fieldState.invalid}
                    />
                    <ComboboxContent portalContainer={portalContainerRef}>
                      <ComboboxEmpty>
                        {internalCodeQuery.isLoading
                          ? "Загрузка..."
                          : internalCodeQuery.isError
                            ? "Не удалось загрузить коды"
                            : "Подходящие коды не найдены"}
                      </ComboboxEmpty>
                      <ComboboxList>
                        {(c) => (
                          <ComboboxItem key={c.id} value={c}>
                            {c.code} - {c.name}
                          </ComboboxItem>
                        )}
                      </ComboboxList>
                    </ComboboxContent>
                  </Combobox>
                  {fieldState.invalid && (
                    <FieldError errors={[fieldState.error]} />
                  )}
                </Field>
              )}
            />
          )}

          <Controller
            name="kind"
            control={control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel>Вид платежа</FieldLabel>
                <Combobox
                  items={kindOfPaymentQuery.data ?? []}
                  value={
                    (kindOfPaymentQuery.data ?? []).find(
                      (k) => k.id === field.value,
                    ) ?? null
                  }
                  onValueChange={(k) => field.onChange(k?.id ?? null)}
                  itemToStringLabel={(k) => k?.name ?? ""}
                  itemToStringValue={(k) => (k ? String(k.id) : "")}>
                  <ComboboxInput
                    placeholder="Выберите вид платежа..."
                    disabled={kindOfPaymentQuery.isLoading}
                    showClear
                    aria-invalid={fieldState.invalid}
                  />
                  <ComboboxContent portalContainer={portalContainerRef}>
                    <ComboboxEmpty>
                      {kindOfPaymentQuery.isLoading
                        ? "Загрузка..."
                        : "Не найдено"}
                    </ComboboxEmpty>
                    <ComboboxList>
                      {(k) => (
                        <ComboboxItem key={k.id} value={k}>
                          {k.name}
                          {k.is_refund && " (возврат)"}
                        </ComboboxItem>
                      )}
                    </ComboboxList>
                  </ComboboxContent>
                </Combobox>
                {fieldState.invalid && (
                  <FieldError errors={[fieldState.error]} />
                )}
              </Field>
            )}
          />

          <InputField
            control={control}
            name="amount"
            label="Сумма платежа, BYN"
            money
            required
          />

          <DatePickerField
            control={control}
            name="payment_date"
            label="Дата платежа"
            placeholder="Выберите дату"
          />

          <DatePickerField
            control={control}
            name="save_date"
            label="Дата разнесения платежа"
            placeholder="Как дата платежа, если не указано"
            className="w-full max-w-sm [&_label]:whitespace-nowrap"
          />

          <InputField
            control={control}
            name="payment_number"
            label="Номер платёжного поручения"
            placeholder="Необязательно"
          />

          <Controller
            name="notice"
            control={control}
            render={({ field }) => (
              <Field>
                <FieldLabel htmlFor="payment-notice">Примечание</FieldLabel>
                <Textarea id="payment-notice" {...field} />
              </Field>
            )}
          />
        </form>

        <DrawerFooter>
          {readOnly ? (
            <DrawerClose asChild>
              <Button type="button" variant="outline" onClick={onClose}>
                Закрыть
              </Button>
            </DrawerClose>
          ) : (
            <>
              <Button type="submit" form="payment-form" disabled={isPending}>
                {isPending && (
                  <Loader2Icon size={16} className="animate-spin" />
                )}
                {isEdit ? "Сохранить" : "Добавить"}
              </Button>
              <DrawerClose asChild>
                <Button type="button" variant="outline" onClick={onClose}>
                  Отмена
                </Button>
              </DrawerClose>
            </>
          )}
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
};
