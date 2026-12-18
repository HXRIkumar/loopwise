"use client";

import { useState } from "react";
import { Loader2, ArrowRight, Mail, Lock, Building2, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Seeded demo accounts (match scripts/seed-users.ts / NEEDS-HARI-V2) — for reviewer one-tap access.
// Demo-only credentials meant to be shared; NOT production secrets.
const DEMO_LOGINS = [
  { label: "Admin", sub: "full company view", email: "admin@loop.test", password: "loop-admin-2026" },
  { label: "Employee", sub: "own data only", email: "rahul@loop.test", password: "loop-rahul-2026" },
];

/** Login (Part B) — REAL email + password against the User table. Uses a real <form> + correct
 *  autocomplete attrs so the browser's own password manager offers to fill (the safe version of
 *  "auto-filled password"). */
export function LoginForm({ next }: { next: string }) {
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
        <p className="eyebrow text-center">Demo logins for reviewers</p>
        <div className="grid grid-cols-2 gap-2">
          {DEMO_LOGINS.map((d) => (
            <Button
              key={d.label}
              type="button"
              variant="outline"
              onClick={() => demo(d)}
              disabled={busy}
              className="group h-auto justify-start gap-2.5 px-3 py-2.5 text-left hover:border-primary/40"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                {d.label === "Admin" ? <Building2 aria-hidden /> : <User aria-hidden />}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">{d.label}</span>
                <span className="block text-[11px] font-normal text-muted-foreground">{d.sub}</span>
              </span>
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
    </div>
  );
}
