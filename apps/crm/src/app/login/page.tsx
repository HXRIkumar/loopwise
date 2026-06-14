import { Sparkles } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { LoginForm } from "@/components/login-form";
import { IntroCard } from "@/components/intro-card";

export const metadata = { title: "Sign in · Loop" };

/** Login (Part B/D) — standalone (root layout, no app shell), on the light-blue background. The sign-in
 *  card is the centered hero; the "Built by Hari K" card is a smaller notification-style aside, floated
 *  to the bottom-left corner on desktop and stacked below the form on mobile. Reads ?next (sanitized,
 *  no open redirect); Google enabled only if its client id is set (bonus). */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  const googleEnabled = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center gap-6 px-5 py-10">
      {/* Hero — the sign-in card is the focal element */}
      <div className="w-full max-w-md">
        <div className="mb-5 flex flex-col items-center text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Loop" className="h-10 w-auto object-contain" />
          <h1 className="mt-3 inline-flex items-center gap-1.5 text-xl font-semibold tracking-tight">
            Welcome to Loop <Sparkles className="h-4 w-4 text-primary" />
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">Sign in to your StyleArc workspace.</p>
        </div>
        <Card>
          <CardContent className="p-6">
            <LoginForm next={safeNext} googleEnabled={googleEnabled} />
          </CardContent>
        </Card>
      </div>

      {/* Aside — "Built by Hari K"; in-flow below the form on mobile, floated to the corner on desktop */}
      <IntroCard className="w-full max-w-md lg:fixed lg:bottom-6 lg:left-6 lg:z-10 lg:w-64" />
    </main>
  );
}
