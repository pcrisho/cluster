import type { ComponentType } from "react"
import {
  CheckSquareIcon,
  ChevronRightIcon,
  CodeIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  InfoIcon,
  ListIcon,
  ListOrderedIcon,
  QuoteIcon,
  TextIcon,
} from "lucide-react"

import type { BlockKind } from "@/lib/rich-text/block-types"

export const BLOCK_ICONS: Record<
  BlockKind,
  ComponentType<{ className?: string }>
> = {
  paragraph: TextIcon,
  heading1: Heading1Icon,
  heading2: Heading2Icon,
  heading3: Heading3Icon,
  bulletList: ListIcon,
  orderedList: ListOrderedIcon,
  taskList: CheckSquareIcon,
  blockquote: QuoteIcon,
  callout: InfoIcon,
  details: ChevronRightIcon,
  codeBlock: CodeIcon,
}
