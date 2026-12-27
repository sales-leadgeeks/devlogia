import type { ComponentPropsWithoutRef } from "react";

import { CodeFrame, readCode } from "@/mdx-components/CodeFrame";
import { TableFrame, type TableProps } from "@/mdx-components/TableFrame";

/**
 * Code as plain HTML. The preview in the editor is made on the server without a page around it, where
 * components that need the browser cannot be rendered.
 */
function StaticPre({ children, ...props }: ComponentPropsWithoutRef<"pre">) {
  const { language } = readCode(children);
  return (
    <CodeFrame language={language} label={`Code, ${language}`} {...props}>
      {children}
    </CodeFrame>
  );
}

/** Pictures need nothing: without a component they are normal `<img>` elements. */
export const staticComponents = { pre: StaticPre, table: (props: TableProps) => <TableFrame label="Table" {...props} /> };
