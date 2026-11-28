import type { ColumnDef } from "@tanstack/react-table";
import type { CustomCategory } from "@/shared/api/schema";

import { ArrowUpDownIcon, PencilIcon } from "lucide-react";

import { DataTableCell } from "@/shared/components/data-table/data-table-cell";
import { DeleteButton } from "@/shared/components/delete-button";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";

export const createColumns = (
  onEdit: (item: CustomCategory) => void,
  onDelete: (id: number) => void,
  deletingId?: number | null,
): ColumnDef<CustomCategory>[] => [
  {
    id: "actions",
    size: 50,
    cell: ({ row }) => (
      <DataTableCell>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => onEdit(row.original)}>
          <PencilIcon size={16} className="text-muted-foreground" />
        </Button>
        <DeleteButton
          onConfirm={() => onDelete(row.original.id)}
          isPending={deletingId === row.original.id}
          description="Категория будет удалена безвозвратно. Сами внутренние коды ЭКР не затрагиваются — только привязка к этой категории."
        />
      </DataTableCell>
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "name",
    header: ({ column }) => (
      <Button
        variant="ghost"
        size="sm"
        className="p-0"
        onClick={column.getToggleSortingHandler()}>
        Категория <ArrowUpDownIcon size={14} className="ml-1" />
      </Button>
    ),
    cell: ({ getValue }) => <DataTableCell>{getValue<string>()}</DataTableCell>,
  },
  {
    id: "internal_codes",
    header: "Внутренние коды ЭКР",
    size: 400,
    cell: ({ row }) => (
      <DataTableCell className="flex flex-wrap justify-start gap-1 text-left">
        {row.original.internal_codes_detail.length === 0
          ? "—"
          : row.original.internal_codes_detail.map((code) => (
              <Badge key={code.id} variant="secondary">
                {code.code}
              </Badge>
            ))}
      </DataTableCell>
    ),
  },
  {
    accessorKey: "is_active",
    header: "Статус",
    size: 130,
    cell: ({ row }) => (
      <DataTableCell>
        {row.original.is_active ? (
          <Badge variant="secondary">Действующая</Badge>
        ) : (
          <Badge variant="outline">Не действующая</Badge>
        )}
      </DataTableCell>
    ),
  },
];
