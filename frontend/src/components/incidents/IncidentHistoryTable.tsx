/* Incident history — BoardUI's Table primitive (React Aria) driven
 * by TanStack for sorting + pagination. Calm by design: history is
 * reference, so status colour stays in small chips and dots, times
 * and durations are mono, and the row hover is a whisper. */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { RiArrowDownSLine, RiArrowUpDownLine, RiArrowUpSLine } from "@remixicon/react";
import {
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
} from "@/components/base/table/table";
import { Chip } from "@/components/base/badges/chip";
import { Pagination } from "@/components/base/pagination/pagination";
import { cx } from "@/utils/cx";
import type { IncidentRow } from "../../lib/client.ts";
import {
  INCIDENT_KIND,
  INCIDENT_STATUS_LABEL,
  formatDuration,
  formatRelative,
} from "../../lib/status.ts";

const PAGE_SIZE = 10;

function startedLabel(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function IncidentHistoryTable({
  incidents,
  nowMs,
}: {
  incidents: IncidentRow[];
  nowMs: number;
}) {
  const navigate = useNavigate();
  const [sorting, setSorting] = useState<SortingState>([
    { id: "started_at", desc: true },
  ]);
  const [page, setPage] = useState(1);

  const columns = useMemo<ColumnDef<IncidentRow>[]>(
    () => [
      {
        id: "project",
        header: "Project",
        accessorFn: (row) => row.project_name,
        cell: ({ row }) => (
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-body-medium text-text-primary">
              {row.original.project_name}
            </span>
            <span className="truncate font-mono text-caption-1-medium text-text-tertiary">
              {row.original.project_slug}
            </span>
          </div>
        ),
      },
      {
        id: "kind",
        header: "Kind",
        accessorFn: (row) => row.kind,
        cell: ({ row }) => (
          <Chip variant="caption" color={INCIDENT_KIND[row.original.kind].chip}>
            {INCIDENT_KIND[row.original.kind].label}
          </Chip>
        ),
      },
      {
        id: "status",
        header: "Status",
        accessorFn: (row) => row.status,
        cell: ({ row }) => (
          <span className="text-body-regular text-text-secondary">
            {INCIDENT_STATUS_LABEL[row.original.status]}
          </span>
        ),
      },
      {
        id: "started_at",
        header: "Started",
        accessorFn: (row) => row.started_at,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-body-regular text-text-secondary">
            {formatRelative(row.original.started_at, nowMs)}
            <span className="ml-2 font-mono text-caption-1-medium text-text-tertiary">
              {startedLabel(row.original.started_at)}
            </span>
          </span>
        ),
      },
      {
        id: "duration_s",
        header: "Duration",
        accessorFn: (row) => row.duration_s ?? -1,
        cell: ({ row }) => (
          <span className="font-mono text-body-regular text-text-primary tabular-nums">
            {formatDuration(row.original.duration_s)}
          </span>
        ),
      },
      {
        id: "resolution",
        header: "Resolution",
        accessorFn: (row) => row.resolution ?? "",
        cell: ({ row }) => (
          <span className="text-body-regular text-text-secondary">
            {row.original.resolution === "recovered"
              ? "Recovered"
              : row.original.resolution === "manual"
                ? "Resolved manually"
                : "—"}
          </span>
        ),
      },
    ],
    [nowMs],
  );

  const table = useReactTable({
    data: incidents,
    columns,
    state: {
      sorting,
      pagination: { pageIndex: page - 1, pageSize: PAGE_SIZE },
    },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  const totalPages = Math.max(1, table.getPageCount());
  const safePage = Math.min(page, totalPages);

  if (incidents.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-1.5 px-6 py-12 text-center">
        <p className="text-body-medium text-text-primary">
          No resolved incidents yet
        </p>
        <p className="max-w-sm text-body-regular text-text-secondary">
          When an incident closes — by recovery or by your hand — it lands
          here with its duration.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Table
        size="sm"
        aria-label="Incident history"
        sortDescriptor={
          sorting[0]
            ? {
                column: sorting[0].id,
                direction: sorting[0].desc ? "descending" : "ascending",
              }
            : undefined
        }
        onSortChange={(descriptor) =>
          setSorting([
            {
              id: String(descriptor.column),
              desc: descriptor.direction === "descending",
              },
          ])
        }
      >
        <TableHeader>
          {table.getHeaderGroups()[0].headers.map((header) => {
            const sortable = header.column.getCanSort();
            const sorted = header.column.getIsSorted();
            return (
              <TableColumn
                key={header.id}
                id={header.id}
                isRowHeader={header.id === "project"}
                allowsSorting={sortable}
                className={cx(sortable && "cursor-pointer select-none")}
              >
                <span className="inline-flex items-center gap-1">
                  {flexRender(header.column.columnDef.header, header.getContext())}
                  {sortable ? (
                    sorted === "asc" ? (
                      <RiArrowUpSLine className="size-3.5" aria-hidden />
                    ) : sorted === "desc" ? (
                      <RiArrowDownSLine className="size-3.5" aria-hidden />
                    ) : (
                      <RiArrowUpDownLine
                        className="size-3.5 opacity-40"
                        aria-hidden
                      />
                    )
                  ) : null}
                </span>
              </TableColumn>
            );
          })}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow
              key={row.id}
              id={row.id}
              onAction={() => navigate(`/projects/${row.original.project_id}`)}
              className="cursor-pointer"
            >
              {row.getVisibleCells().map((cell) => (
                <TableCell key={cell.id}>
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {totalPages > 1 ? (
        <div className="flex items-center justify-between px-2 pb-1">
          <p className="text-caption-1-medium text-text-tertiary">
            {incidents.length} incidents · page {safePage} of {totalPages}
          </p>
          <Pagination page={safePage} totalPages={totalPages} onChange={setPage} />
        </div>
      ) : null}
    </div>
  );
}
