import { Sidebar } from "@/components/sidebar";
import { FloatingLoop } from "@/components/floating-loop";
import { WelcomeToast } from "@/components/welcome-toast";
import { PageHintProvider } from "@/components/page-hint";

/**
 * The app shell (sidebar + floating assistant + toasts). Lives in the (app) route group so the
 * marketing/auth pages (/landing, /login) — which sit at the root — render standalone on the shared
 * background without the sidebar. Route groups don't change URLs: (app)/page.tsx is still "/".
 */
export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar />
      {/* mobile: clear the fixed top bar (pt-14) + the floating button (pb-20); desktop unchanged */}
      <main className="flex-1 overflow-y-auto pt-14 pb-20 md:pt-0 md:pb-0">
        {/* cap + center content on very wide screens; w-full below that; h-full preserves the
            height chain the /loop chat relies on. */}
        <div className="mx-auto h-full w-full max-w-[1440px]">
          <PageHintProvider>{children}</PageHintProvider>
        </div>
      </main>
      <FloatingLoop />
      <WelcomeToast />
    </div>
  );
}
