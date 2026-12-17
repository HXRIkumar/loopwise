import { Sparkles } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { LoginForm } from "@/components/login-form";
import { IntroCard } from "@/components/intro-card";

export const metadata = { title: "Sign in · Loopwise" };

/** Login (Part B/D) — standalone (root layout, no app shell), on the light-blue background. The sign-in
 *  card is the centered hero; the "Built by Hari K" card is a smaller notification-style aside, floated
 *  to the bottom-left corner on desktop and stacked below the form on mobile. Reads ?next (sanitized,
 *  no open redirect). */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center gap-6 px-5 py-10">
      {/* Hero — the sign-in card is the focal element */}
      <div className="w-full max-w-md">
        <div className="mb-5 flex flex-col items-center text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl border bg-card shadow-card">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="Loopwise" className="h-7 w-auto object-contain" />
          </span>
          <h1 className="mt-4 text-2xl font-semibold tracking-[-0.02em]">Sign in to Loopwise</h1>
          <p className="mt-1 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
            <Sparkles className="h-3.5 w-3.5 text-primary" /> The AI marketing co-pilot for StyleArc
          </p>
        </div>
        <Card className="shadow-pop">
          <CardContent className="p-6">
            <LoginForm next={safeNext} />
          </CardContent>
        </Card>
      </div>

      {/* Aside — "Built by Hari K"; in-flow below the form on mobile, floated to the corner on desktop */}
      <IntroCard className="w-full max-w-md lg:fixed lg:bottom-6 lg:left-6 lg:z-10 lg:w-64" />
    </main>
  );
}
