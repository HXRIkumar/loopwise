import { Sidebar } from "@/components/sidebar";
import { FloatingLoop } from "@/components/floating-loop";
import { AppContent } from "@/components/app-content";
import { getSession } from "@/lib/session";

/**
 * The app shell (sidebar + floating assistant). Lives in the (app) route group so the marketing/auth
 * pages (/landing, /login) — which sit at the root — render standalone on the shared background
 * without the sidebar. Route groups don't change URLs: (app)/page.tsx is still "/".
 */
export default async function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const session = await getSession();
  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar session={session} />
      {/* mobile: clear the fixed top bar (pt-14) + the floating button (pb-20); desktop unchanged */}
      <main className="flex-1 overflow-y-auto pt-14 pb-20 md:pt-0 md:pb-0">
        {/* AppContent centers + caps width, and applies h-full only on /loop (its chat needs the full
            height chain); other pages get natural height so the scroll area can't over-scroll. */}
        <AppContent>{children}</AppContent>
      </main>
      <FloatingLoop />
    </div>
  );
}
