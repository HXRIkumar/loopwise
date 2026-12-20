/**
 * Seed demo users for real auth (Part B). IDEMPOTENT (upsert by email). Passwords are bcrypt-hashed;
 * the script NEVER prints them. The DEMO credentials are in USERS below
 * and on the login page's one-tap buttons (demo-only, fine to share). Run AFTER the migration:
 *   cd apps/crm && npx dotenv -e .env -- npx tsx scripts/seed-users.ts
 */
import { PrismaClient, type UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

// DEMO credentials (take-home only). The login page offers them as one-tap demo logins. 1 admin + 3 employees.
const USERS: { email: string; name: string; role: UserRole; password: string }[] = [
  { email: "admin@loop.test", name: "Avni Sharma", role: "ADMIN", password: "loop-admin-2026" },
  { email: "rahul@loop.test", name: "Rahul Verma", role: "EMPLOYEE", password: "loop-rahul-2026" },
  { email: "meera@loop.test", name: "Meera Iyer", role: "EMPLOYEE", password: "loop-meera-2026" },
  { email: "sana@loop.test", name: "Sana Khan", role: "EMPLOYEE", password: "loop-sana-2026" },
];

async function main() {
  for (const u of USERS) {
    const passwordHash = await bcrypt.hash(u.password, 10);
    await prisma.user.upsert({
      where: { email: u.email },
      update: { name: u.name, role: u.role, passwordHash },
      create: { email: u.email, name: u.name, role: u.role, passwordHash },
    });
  }
  const admins = USERS.filter((u) => u.role === "ADMIN").length;
  console.log(
    `[seed-users] upserted ${USERS.length} users (${admins} admin + ${USERS.length - admins} employees). ` +
      "Passwords NOT printed — see USERS in scripts/seed-users.ts."
  );
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error("[seed-users] failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
