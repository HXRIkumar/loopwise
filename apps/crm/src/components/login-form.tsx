"use client";

import { useState } from "react";
import { Loader2, ArrowRight, Mail, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** A small Google "G" so the SSO button reads as real (lucide has no brand glyph). */
function GoogleG() {
  return (
    <svg viewBox="0 0 18 18" className="h-4 w-4" aria-hidden>
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.71-1.57 2.68-3.89 2.68-6.62z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z" />
      <path fill="#FBBC05" d="M3.97 10.72a5.41 5.41 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z" />
    </svg>
  );
}

// Seeded demo accounts (match scripts/seed-users.ts / NEEDS-HARI-V2) — for reviewer one-tap access.
// Demo-only credentials meant to be shared; NOT production secrets.
const DEMO_LOGINS = [
  { label: "Admin", sub: "full company view", email: "admin@loop.test", password: "loop-admin-2026" },
  { label: "Employee", sub: "own data only", email: "rahul@loop.test", password: "loop-rahul-2026" },
];

/** Login (Part B) — REAL email + password against the User table. Uses a real <form> + correct
 *  autocomplete attrs so the browser's own password manager offers to fill (the safe version of
 *  "auto-filled password"). Google is a bonus: disabled unless GOOGLE_CLIENT_ID is configured. */
export function LoginForm({ next, googleEnabled }: { next: string; googleEnabled: boolean }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn(em: string, pw: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: em, password: pw }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(j.error ?? "Could not sign in.");
        setBusy(false);
        return;
      }
      // Admins land on their control center by default; employees on the operational dashboard.
      const dest = j.role === "ADMIN" && next === "/" ? "/admin" : next;
      window.location.assign(dest); // hard nav so the middleware sees the new cookie
    } catch {
      setError("Network error — try again.");
      setBusy(false);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    signIn(email, password);
  }

  // One-tap demo logins for reviewers — these are the SEEDED demo accounts (NEEDS-HARI-V2 /
  // scripts/seed-users.ts), not production secrets. Auto-fill + sign in.
  function demo(d: { email: string; password: string }) {
    setEmail(d.email);
    setPassword(d.password);
    signIn(d.email, d.password);
  }

  return (
    <div className="space-y-4">
      {/* PLUS: one-tap demo logins for reviewers (seeded accounts; no secrets typed). */}
      <div className="space-y-2">
        <p className="text-center text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          Demo logins — for reviewer access
        </p>
        <div className="grid grid-cols-2 gap-2">
          {DEMO_LOGINS.map((d) => (
            <Button
              key={d.label}
              type="button"
              variant="secondary"
              onClick={() => demo(d)}
              disabled={busy}
              className="h-auto flex-col gap-0.5 py-2"
            >
              <span className="text-sm font-medium">{d.label}</span>
              <span className="text-[11px] font-normal text-muted-foreground">{d.sub}</span>
            </Button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <div className="h-px flex-1 bg-border" /> or sign in <div className="h-px flex-1 bg-border" />
      </div>

      <form onSubmit={submit} method="post" className="space-y-3">
        <div className="space-y-1.5 text-left">
          <Label htmlFor="email">Work email</Label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@loop.test"
              className="pl-9"
            />
          </div>
        </div>
        <div className="space-y-1.5 text-left">
          <Label htmlFor="password">Password</Label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="pl-9"
            />
          </div>
        </div>
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />} Sign in
        </Button>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </form>

      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <div className="h-px flex-1 bg-border" /> or <div className="h-px flex-1 bg-border" />
      </div>

      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={!googleEnabled}
        title={googleEnabled ? undefined : "configure GOOGLE_CLIENT_ID to enable"}
      >
        <GoogleG /> Continue with Google
      </Button>
      {!googleEnabled && (
        <p className="text-center text-[11px] text-muted-foreground">
          Google sign-in is optional — configure <code>GOOGLE_CLIENT_ID</code> to enable it.
        </p>
      )}
    </div>
  );
}
