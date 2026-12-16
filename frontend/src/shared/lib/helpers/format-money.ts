const fractionDigits = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

const moneyAmount = new Intl.NumberFormat("ru-RU", fractionDigits);
const moneyCurrency = new Intl.NumberFormat("ru-RU", {
  ...fractionDigits,
  style: "currency",
  currency: "BYN",
});
const moneyInput = new Intl.NumberFormat("ru-RU", {
  ...fractionDigits,
  useGrouping: false,
});

export const formatMoneyAmount = (value: number | string) =>
  moneyAmount.format(Number(value));

export const formatMoney = (value?: number | string) =>
  value === undefined ? undefined : moneyCurrency.format(Number(value));

export const formatByn = (value?: number | string) =>
  value === undefined ? undefined : `${formatMoneyAmount(value)} BYN`;

export const formatMoneyInput = (value?: number | string | null) =>
  value == null || value === "" || !Number.isFinite(Number(value))
    ? ""
    : moneyInput.format(Number(value));
