import { Suspense } from "react";
import { getSidebarData } from "@/server/queries/sidebar";
import { ActiveSidebar } from "./ActiveSidebar";
import { SidebarView, type SidebarViewProps } from "./SidebarView";

/**
 * The sidebar with the current page marked. Reading the URL suspends on routes with
 * dynamic params (Cache Components), so the prerendered shell shows the same sidebar
 * with nothing marked until the path is known.
 */
export function Sidebar(props: Omit<SidebarViewProps, "pathname">) {
  return (
    <Suspense fallback={<SidebarView pathname={null} {...props} />}>
      <ActiveSidebar {...props} />
    </Suspense>
  );
}

/** Loads the signed-in user's inbox and boards (and checks the session) before rendering. */
async function SidebarWithData() {
  const { email, boards, sync, canSuggest, suggestLocked, supportEmail } = await getSidebarData();
  return (
    <Sidebar
      email={email}
      boards={boards}
      sync={sync}
      canSuggest={canSuggest}
      suggestLocked={suggestLocked}
      supportEmail={supportEmail}
    />
  );
}

/**
 * The sidebar for the signed-in layout. Session and database reads are request-time
 * data, so they sit behind <Suspense>: the page streams first, with the sidebar's
 * loading state (no address, no boards) until the data arrives.
 */
export function UserSidebar() {
  return (
    <Suspense fallback={<SidebarView pathname={null} email={null} boards={[]} sync={null} />}>
      <SidebarWithData />
    </Suspense>
  );
}
