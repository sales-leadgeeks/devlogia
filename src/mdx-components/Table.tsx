"use client";

import { useTranslator } from "@/i18n/client";
import { TableFrame, type TableProps } from "@/mdx-components/TableFrame";

export function Table(props: TableProps) {
  return <TableFrame label={useTranslator()("table.label")} {...props} />;
}
