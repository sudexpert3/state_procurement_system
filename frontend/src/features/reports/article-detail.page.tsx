import type { ColumnDef, VisibilityState } from "@tanstack/react-table";
import type { GeneralMoneyRow } from "@/services/reports";

import { useEffect } from "react";

import { useQuery } from "@tanstack/react-query";
import { getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { PrinterIcon } from "lucide-react";
import { useSearchParams } from "react-router";

import { useGeneralMoneyReportQuery } from "@/services/reports";
import { ColumnVisibilityDropdown } from "@/shared/components/data-table/column-visibility-dropdown";
import { Button } from "@/shared/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import { Label } from "@/shared/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Skeleton } from "@/shared/components/ui/skeleton";
import {
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components/ui/table";
import { authorizedFetch } from "@/shared/lib/helpers/authorized-fetch";
import { formatByn } from "@/shared/lib/helpers/format-money";
import { useLocalStorageState } from "@/shared/lib/react/use-local-storage-state";

import { MONEY_COLUMNS } from "./money-columns";

type ElementRow = GeneralMoneyRow & {
  element_code: string | null;
  element_name: string;
};

const storageKey = "article-detail-filters";
const currentYear = new Date().getFullYear();
const years = Array.from({ length: 16 }, (_, index) =>
  String(currentYear + 5 - index),
);
const emptyRows: ElementRow[] = [];
const columns: ColumnDef<ElementRow>[] = MONEY_COLUMNS.map(
  ({ key, label }) => ({
    accessorKey: key,
    header: label,
  }),
);

export function Component() {
  "use no memo";

  const [params, setParams] = useSearchParams();
  const [columnVisibility, setColumnVisibility] =
    useLocalStorageState<VisibilityState>(
      "data-table:reports-article-detail:column-visibility",
      {},
    );
  const saved = new URLSearchParams(localStorage.getItem(storageKey) ?? "");
  const filters = params.size ? params : saved;
  const year = Number(filters.get("year")) || currentYear;
  const article = filters.get("economic_class") ?? "";
  const paragraph = filters.get("functional_class") ?? "";
  const general = useGeneralMoneyReportQuery(year);

  useEffect(() => {
    if (params.size) localStorage.setItem(storageKey, params.toString());
  }, [params]);

  const articles = new Map(
    general.data?.map((row) => [row.economic_class_id, row.economic_code]),
  );
  const paragraphs = (general.data ?? []).filter(
    (row) => String(row.economic_class_id) === article,
  );
  const selected = paragraphs.find(
    (row) => String(row.functional_class_id) === paragraph,
  );

  const detail = useQuery({
    queryKey: ["reports", "article-detail", year, article, paragraph],
    enabled: Boolean(selected),
    queryFn: () =>
      authorizedFetch<{ total: GeneralMoneyRow; rows: ElementRow[] }>(
        "/api/reports/general_money/?" +
          new URLSearchParams({
            year: String(year),
            economic_class: article,
            functional_class: paragraph,
          }),
      ),
  });
  // TanStack Table возвращает API, который React Compiler не может мемоизировать.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: detail.data?.rows ?? emptyRows,
    columns,
    getCoreRowModel: getCoreRowModel(),
    state: { columnVisibility },
    onColumnVisibilityChange: setColumnVisibility,
  });
  const visibleMoneyColumns = MONEY_COLUMNS.filter(
    ({ key }) => columnVisibility[key] !== false,
  );

  function changeFilters(
    nextYear: string,
    nextArticle = "",
    nextParagraph = "",
  ) {
    setParams({
      year: nextYear,
      economic_class: nextArticle,
      functional_class: nextParagraph,
    });
  }

  return (
    <Card
      data-print-article
      className="max-w-full flex-1 gap-2 bg-transparent ring-0 print:block print:overflow-visible print:p-0">
      <style>{`
        @media print {
          @page { size: landscape; margin: 8mm; }
          body:has([data-print-article]) [data-sidebar],
          body:has([data-print-article]) [data-slot="sidebar-gap"],
          body:has([data-print-article]) header { display: none; }
          body:has([data-print-article]) [data-slot="sidebar-inset"],
          body:has([data-print-article]) main { height: auto; overflow: visible; }
        }
      `}</style>
      <CardHeader className="print:mb-3 print:px-0">
        <CardTitle>
          <h1>Статья подробно</h1>
        </CardTitle>
        <CardDescription>
          {selected
            ? `${year} · ${selected.economic_code} · Параграф ${selected.functional_code}`
            : "Финансовая аналитика по элементам ЭКР"}
        </CardDescription>
        <CardAction className="print:hidden">
          <Button
            variant="outline"
            onClick={() => window.print()}
            disabled={!detail.data}>
            <PrinterIcon size={16} />
            Печать
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col gap-4 print:block print:px-0">
        <div className="flex flex-wrap items-end gap-4 print:hidden">
          <div className="grid gap-2">
            <Label htmlFor="article-detail-year">Год</Label>
            <Select value={String(year)} onValueChange={changeFilters}>
              <SelectTrigger
                id="article-detail-year"
                className="bg-background w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {!years.includes(String(year)) && (
                  <SelectItem value={String(year)}>{year}</SelectItem>
                )}
                {years.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="article-detail-article">Статья ЭКР</Label>
            <Select
              value={articles.has(Number(article)) ? article : ""}
              onValueChange={(value) => changeFilters(String(year), value)}
              disabled={!articles.size}>
              <SelectTrigger
                id="article-detail-article"
                className="bg-background w-48">
                <SelectValue placeholder="Выберите статью" />
              </SelectTrigger>
              <SelectContent>
                {[...articles].map(([id, code]) => (
                  <SelectItem key={id} value={String(id)}>
                    {code}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid w-96 max-w-full min-w-0 gap-2">
            <Label htmlFor="article-detail-paragraph">Параграф</Label>
            <Select
              value={selected ? paragraph : ""}
              onValueChange={(value) =>
                changeFilters(String(year), article, value)
              }
              disabled={!paragraphs.length}>
              <SelectTrigger
                id="article-detail-paragraph"
                className="bg-background w-full">
                <SelectValue placeholder="Выберите параграф" />
              </SelectTrigger>
              <SelectContent
                position="popper"
                align="start"
                className="max-w-(--radix-select-content-available-width)">
                {paragraphs.map((row) => (
                  <SelectItem
                    key={row.functional_class_id}
                    value={String(row.functional_class_id)}>
                    <span className="whitespace-normal">
                      {row.functional_code} — {row.functional_description}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="ml-auto w-72 max-w-full">
            <ColumnVisibilityDropdown table={table} className="max-w-72" />
          </div>
        </div>
        {(general.isError || detail.isError) && (
          <p role="alert" className="text-destructive text-sm">
            Не удалось загрузить отчёт.
          </p>
        )}
        <div className="bg-background min-h-0 flex-1 overflow-auto rounded-md border print:overflow-visible print:rounded-none">
          <table className="w-full text-sm print:text-[7pt] print:[&_td]:p-1 print:[&_th]:h-auto print:[&_th]:p-1">
            <TableHeader className="bg-background sticky top-0 z-10 print:static">
              <TableRow>
                <TableHead scope="col" className="w-64 align-bottom">
                  Элемент ЭКР
                </TableHead>
                {visibleMoneyColumns.map(({ key, label }) => (
                  <TableHead
                    scope="col"
                    key={key}
                    className="text-center align-bottom whitespace-normal">
                    {label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {detail.data?.rows.map((row) => (
                <TableRow
                  key={row.element_code ?? "unclassified"}
                  className="print:break-inside-avoid">
                  <th scope="row" className="p-2 text-left font-medium">
                    {row.element_code && <div>{row.element_code}</div>}
                    <div
                      className={
                        row.element_code
                          ? "text-muted-foreground text-xs print:text-[7pt]"
                          : undefined
                      }>
                      {row.element_name}
                    </div>
                  </th>
                  {visibleMoneyColumns.map(({ key }) => (
                    <TableCell key={key} className="text-center tabular-nums">
                      {formatByn(Number(row[key]))}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
              {(general.isLoading || detail.isLoading) &&
                Array.from({ length: 5 }, (_, index) => (
                  <TableRow key={index} aria-hidden="true">
                    <TableCell>
                      <Skeleton className="h-4 w-full" />
                    </TableCell>
                    {visibleMoneyColumns.map(({ key }) => (
                      <TableCell key={key}>
                        <Skeleton className="h-4 w-full" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              {!general.isLoading &&
                !detail.isLoading &&
                !general.isError &&
                !detail.isError &&
                !detail.data?.rows.length && (
                  <TableRow>
                    <TableCell
                      colSpan={visibleMoneyColumns.length + 1}
                      className="text-muted-foreground h-24 text-center whitespace-normal">
                      {general.data?.length && !selected
                        ? "Выберите статью и параграф для просмотра отчёта."
                        : "Нет результатов."}
                    </TableCell>
                  </TableRow>
                )}
            </TableBody>
            {detail.data && (
              <TableFooter>
                <TableRow className="font-semibold print:break-inside-avoid">
                  <th scope="row" className="p-2 text-left">
                    Итого по статье {detail.data.total.economic_code}
                  </th>
                  {visibleMoneyColumns.map(({ key }) => (
                    <TableCell key={key} className="text-center tabular-nums">
                      {formatByn(Number(detail.data.total[key]))}
                    </TableCell>
                  ))}
                </TableRow>
              </TableFooter>
            )}
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
