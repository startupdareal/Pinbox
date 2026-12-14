"use client";

import { usePathname } from "next/navigation";
import { appSuggestionActions } from "../suggestions/app-actions";
import { SidebarView, type SidebarViewProps } from "./SidebarView";

/** The sidebar with the current page marked; "Sugerir quadros" calls the app unless told otherwise. */
export function ActiveSidebar({
  suggestions = appSuggestionActions,
  ...props
}: Omit<SidebarViewProps, "pathname">) {
  return <SidebarView pathname={usePathname()} suggestions={suggestions} {...props} />;
}
