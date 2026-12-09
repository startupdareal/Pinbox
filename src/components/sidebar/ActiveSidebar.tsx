"use client";

import { usePathname } from "next/navigation";
import { SidebarView, type SidebarViewProps } from "./SidebarView";

export function ActiveSidebar(props: Omit<SidebarViewProps, "pathname">) {
  return <SidebarView pathname={usePathname()} {...props} />;
}
