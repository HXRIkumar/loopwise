import { Card, CardContent } from "@/components/ui/card";
import { LoginForm } from "@/components/login-form";

export const metadata = { title: "Sign in · Loop" };

/** Login (Part B) — standalone (root layout, no app shell). Reads ?next, sanitizes it to an internal
 *  path (no open redirect), and hands it to the real email+password form. Google enabled only if its
 *  OAuth client id is configured (bonus; never blocks email+password). */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  const googleEnabled = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

  return (
    <main className="flex min-h-screen items-center justify-center px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Loop" className="h-10 w-auto object-contain" />
          <h1 className="mt-4 text-xl font-semibold tracking-tight">Welcome to Loop</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Sign in to your StyleArc marketing workspace.
          </p>
        </div>

        <Card>
          <CardContent className="p-6">
            <LoginForm next={safeNext} googleEnabled={googleEnabled} />
          </CardContent>
        </Card>

        <p className="mt-4 text-center text-[11px] leading-relaxed text-muted-foreground">
          Human-in-the-loop · the agent proposes, you approve. Nothing fires unsupervised.
        </p>
      </div>
    </main>
  );
}
