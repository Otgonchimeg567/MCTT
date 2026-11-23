import type { ReactNode } from "react";
import { Tr } from "./Tr";

/** Wraps a plain string in <Tr> so it is translated; anything else (elements, numbers, null) passes through. */
export function tx(node: ReactNode): ReactNode {
  return typeof node === "string" ? <Tr>{node}</Tr> : node;
}
