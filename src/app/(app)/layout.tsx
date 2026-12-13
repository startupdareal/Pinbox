import { UserSidebar } from "@/components/sidebar/Sidebar";
import { FunnelLink } from "@/components/auth/FunnelBeacon";
import { BrowserTimeZone } from "@/components/settings/BrowserTimeZone";
import { ToastProvider } from "@/components/ui/Toast";
import { saveBrowserTimeZone } from "./configuracoes/actions";

/**
 * Layout for every signed-in screen: sidebar + page (PRD §4.10).
 * Not a security boundary (layouts don't re-run on navigation): each page's data loader
 * calls requireUser(). The sidebar's loader does too.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <ToastProvider>
      <BrowserTimeZone action={saveBrowserTimeZone} />
      {/* Links a signup to the landing visit in this tab, once (PRD 0006, D133). */}
      <FunnelLink />
      <a
        href="#conteudo"
        // not-sr-only resets padding to 0, so the padding must also be set on focus.
        className="sr-only rounded-m bg-primary font-bold focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-3"
      >
        Pular para o conteúdo
      </a>
      <div className="flex min-h-screen flex-col nav:flex-row">
        <UserSidebar />
        <main id="conteudo" tabIndex={-1} className="min-w-0 flex-1 p-6 outline-none nav:p-10">
          {children}
        </main>
      </div>
    </ToastProvider>
  );
}
