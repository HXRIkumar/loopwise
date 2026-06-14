import { Mail, Phone, Hash, Sparkles } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { LoginForm } from "@/components/login-form";

export const metadata = { title: "Sign in · Loop" };

const BUILDER = {
  name: "Hari",
  email: "hk0219@srmist.edu.in",
  registerNo: "RA2311003011666",
  phone: "7418692770",
};

/** Login (Part B/D) — standalone (root layout, no app shell), on the light-blue background. Two-column
 *  on desktop: a "built by" intro card beside the sign-in card; stacks on mobile. Reads ?next (sanitized,
 *  no open redirect); Google enabled only if its OAuth client id is configured (bonus). */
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
        {/* About / built-by intro */}
        <Card className="overflow-hidden">
          <CardContent className="flex h-full flex-col gap-4 p-6">
            <div className="flex items-center gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/Hari.png"
                alt={BUILDER.name}
                className="h-24 w-20 shrink-0 rounded-2xl object-cover object-top ring-2 ring-primary/25"
              />
              <div>
                <div className="text-[11px] font-medium uppercase tracking-wide text-primary">Built by</div>
                <div className="text-2xl font-semibold tracking-tight">{BUILDER.name}</div>
                <div className="text-sm text-muted-foreground">Loop — AI marketing co-pilot</div>
              </div>
            </div>

            <p className="text-sm leading-relaxed text-muted-foreground">
              A CRM co-pilot for StyleArc: it understands customers, predicts churn &amp; intent, proposes
              campaigns with its reasoning shown, and learns from results — human-in-the-loop.
            </p>

            <div className="mt-auto space-y-2 border-t pt-4 text-sm">
              <a href={`mailto:${BUILDER.email}`} className="flex items-center gap-2.5 text-foreground/90 hover:text-primary">
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Mail className="h-3.5 w-3.5" />
                </span>
                <span className="truncate">{BUILDER.email}</span>
              </a>
              <div className="flex items-center gap-2.5 text-foreground/90">
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Hash className="h-3.5 w-3.5" />
                </span>
                <span>Reg. no — {BUILDER.registerNo}</span>
              </div>
              <a href={`tel:${BUILDER.phone}`} className="flex items-center gap-2.5 text-foreground/90 hover:text-primary">
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Phone className="h-3.5 w-3.5" />
                </span>
                <span>{BUILDER.phone}</span>
              </a>
            </div>
          </CardContent>
        </Card>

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
