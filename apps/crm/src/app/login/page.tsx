import { Sparkles } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { LoginForm } from "@/components/login-form";
import { IntroCard } from "@/components/intro-card";

export const metadata = { title: "Sign in · Loop" };

/** Login (Part B/D) — standalone (root layout, no app shell), on the light-blue background. Two-column
 *  on desktop: a "Built by Hari K" intro panel (collapsible details) beside the sign-in card; stacks on
 *  mobile. Reads ?next (sanitized, no open redirect); Google enabled only if its client id is set (bonus). */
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
      <div className="grid w-full max-w-4xl items-stretch gap-6 md:grid-cols-2">
        {/* Built-by intro panel (collapsible details) */}
        <IntroCard />

        {/* Sign-in */}
        <div className="flex flex-col justify-center">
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
      </div>
    </main>
  );
}
