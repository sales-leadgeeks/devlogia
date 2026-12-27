import type { MDXRemoteProps } from "next-mdx-remote/rsc";

import { Callout } from "@/mdx-components/Callout";
import { InlineCode, Pre } from "@/mdx-components/code";
import { Table } from "@/mdx-components/Table";

export const mdxComponents: MDXRemoteProps["components"] = {
  pre: Pre,
  code: InlineCode,
  Callout,
  table: Table,
};

type MdxComponentMap = NonNullable<MDXRemoteProps["components"]>;

export function useMDXComponents(components: MdxComponentMap = {}): MdxComponentMap {
  return {
    ...mdxComponents,
    ...components,
  };
}
