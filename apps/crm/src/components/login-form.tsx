"use client";

import { useState } from "react";
import { Loader2, ArrowRight } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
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

/** Login form (Item 10) — session gate. "Continue" / "Continue with Google" set a session cookie and
 *  enter the app. No password check (presentation gate). Full navigation after login so the gate
 *  middleware re-evaluates with the fresh cookie. */
export function LoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<null | "email" | "google">(null);

  async function login(method: "email" | "google") {
    if (busy) return;
    setBusy(method);
    try {
      await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ method, email: method === "email" ? email || undefined : undefined }),
      });
      // hard navigation so middleware sees the new cookie
      window.location.href = next;
    } catch {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          login("email");
        }}
        className="space-y-3"
      >
        <div className="space-y-1.5 text-left">
          <Label htmlFor="email">Work email</Label>
          <Input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@stylearc.com"
            autoComplete="email"
          />
        </div>
        <Button type="submit" className="w-full" disabled={busy !== null}>
          {busy === "email" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
          Continue
        </Button>
      </form>

      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <div className="h-px flex-1 bg-border" /> or <div className="h-px flex-1 bg-border" />
      </div>

      <Button type="button" variant="outline" className="w-full" onClick={() => login("google")} disabled={busy !== null}>
        {busy === "google" ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleG />}
        Continue with Google
      </Button>
    </div>
  );
}
