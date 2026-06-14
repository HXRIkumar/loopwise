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
    // Natural WINDOW scroll: body sizes to content, so a page can never over-scroll into empty space.
    // The sidebar is sticky (stays pinned while content scrolls); /loop locks itself to the viewport
    // for its internally-scrolling chat (see AppContent). pt-14 clears the fixed mobile top bar.
    <div className="flex min-h-dvh">
      <Sidebar session={session} />
      <main className="min-w-0 flex-1 pt-14 md:pt-0">
        <AppContent>{children}</AppContent>
      </main>
      <FloatingLoop />
    </div>
  );
}
