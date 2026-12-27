import bcrypt from "bcrypt";
import { PrismaClient, RoleName } from "@prisma/client";

/**
 * Creates the first owner, or lets an owner who is locked out back in: with a new password, without
 * two-factor sign-in, and without the sessions from before. Whoever can run this has the database
 * anyway. See "The first account" in docs/DEPLOYMENT.md.
 */
function readOwner() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required");
  }
  const email = process.env.SEED_SUPERADMIN_EMAIL?.trim().toLowerCase();
  if (!email || !/^\S+@\S+\.\S+$/.test(email) || email.endsWith(".test")) {
    throw new Error("SEED_SUPERADMIN_EMAIL must be the real address of the owner");
  }
  const password = process.env.SEED_SUPERADMIN_PASSWORD ?? "";
  if (password.length < 16) {
    throw new Error("SEED_SUPERADMIN_PASSWORD must have at least 16 characters");
  }
  return { email, password };
}

async function main() {
  const { email, password } = readOwner();
  const passwordHash = await bcrypt.hash(password, 12);
  const prisma = new PrismaClient();

  try {
    const isNew = await prisma.$transaction(async (tx) => {
      const role = await tx.role.upsert({ where: { name: RoleName.SUPERADMIN }, update: {}, create: { name: RoleName.SUPERADMIN } });
      const existing = await tx.user.findUnique({ where: { email }, select: { id: true } });
      const access = { passwordHash, isActive: true, failedLogins: 0, lockedUntil: null, mfaSecret: null, mfaEnabledAt: null, mfaLastStep: null };
      const user = existing
        ? await tx.user.update({ where: { email }, data: { ...access, tokenVersion: { increment: 1 } } })
        : await tx.user.create({ data: { email, ...access } });

      await tx.userSession.deleteMany({ where: { userId: user.id } });
      await tx.recoveryCode.deleteMany({ where: { userId: user.id } });
      await tx.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId: role.id } },
        update: {},
        create: { userId: user.id, roleId: role.id },
      });
      await tx.auditLog.create({ data: { userId: null, action: existing ? "auth:owner_recovered" : "user:create", targetId: user.id, meta: { by: "command line" } } });
      return !existing;
    });
    console.log(isNew ? `${email} is an owner now.` : `${email} has the new password. Two-factor sign-in is off: turn it on again.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
