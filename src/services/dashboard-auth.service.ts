import { Prisma } from '@prisma/client';
import { env, isPlatformAdminEmail } from '../config/env.js';
import {
  createOpaqueToken,
  hashOpaqueToken,
  hashPassword,
  verifyPassword,
} from '../domain/auth/dashboard-credentials.js';
import { prisma } from '../lib/prisma.js';
import type { LoginInput, SignupInput } from '../schemas/dashboard.schema.js';
import { AppError } from '../utils/app-error.js';
import { defaultQuota } from './early-access.service.js';

const SESSION_SECONDS = env.DASHBOARD_SESSION_TTL_HOURS * 60 * 60;

const publicUser = (user: { id: string; email: string; name: string }) => ({
  id: user.id,
  email: user.email,
  name: user.name,
});

const membershipsForUser = async (userId: string) => prisma.organizationMembership.findMany({
  where: { userId },
  include: { organization: { select: { id: true, name: true, accessStatus: true } } },
  orderBy: { createdAt: 'asc' },
});

export const createSession = async (userId: string, now = new Date()) => {
  const sessionToken = createOpaqueToken();
  const csrfToken = createOpaqueToken();
  const expiresAt = new Date(now.getTime() + SESSION_SECONDS * 1000);
  const session = await prisma.dashboardSession.create({
    data: {
      userId,
      tokenHash: hashOpaqueToken(sessionToken),
      csrfHash: hashOpaqueToken(csrfToken),
      expiresAt,
    },
  });
  return { session, sessionToken, csrfToken, maxAgeSeconds: SESSION_SECONDS };
};

const authResponse = async (user: { id: string; email: string; name: string }, csrfToken: string) => {
  const memberships = await membershipsForUser(user.id);
  return {
    user: publicUser(user),
    isPlatformAdmin: isPlatformAdminEmail(user.email),
    memberships: memberships.map(({ role, organization }) => ({ role, organization })),
    csrfToken,
  };
};

export const signup = async (input: SignupInput) => {
  const { passwordHash, passwordSalt } = await hashPassword(input.password);
  let user: { id: string; email: string; name: string };
  try {
    user = await prisma.$transaction(async (transaction) => {
      const createdUser = await transaction.user.create({
        data: { email: input.email, name: input.name, passwordHash, passwordSalt },
      });
      const organization = await transaction.organization.create({ data: {
        name: input.organizationName, accessStatus: 'PENDING', monthlyRequestLimit: defaultQuota(),
      } });
      await transaction.organizationMembership.create({
        data: { userId: createdUser.id, organizationId: organization.id, role: 'OWNER' },
      });
      return publicUser(createdUser);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(409, 'EMAIL_ALREADY_REGISTERED', 'An account with this email already exists');
    }
    throw error;
  }

  const session = await createSession(user.id);
  return { session, response: await authResponse(user, session.csrfToken) };
};

export const login = async (input: LoginInput) => {
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  if (!user?.passwordHash || !user.passwordSalt || !(await verifyPassword(input.password, user.passwordHash, user.passwordSalt))) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
  }
  const session = await createSession(user.id);
  return { session, response: await authResponse(user, session.csrfToken) };
};

export const ownerLogin = async (input: LoginInput) => {
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  if (!user?.passwordHash || !user.passwordSalt || !(await verifyPassword(input.password, user.passwordHash, user.passwordSalt))) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
  }
  if (!isPlatformAdminEmail(user.email)) {
    throw new AppError(403, 'PLATFORM_ADMIN_REQUIRED', 'This account is not authorized for the LocalPrice owner console');
  }
  const session = await createSession(user.id);
  return { session, response: await authResponse(user, session.csrfToken) };
};

export const authenticateSession = async (rawToken: string, now = new Date()) => {
  const session = await prisma.dashboardSession.findUnique({
    where: { tokenHash: hashOpaqueToken(rawToken) },
    include: { user: { select: { id: true, email: true, name: true } } },
  });
  if (!session) throw new AppError(401, 'DASHBOARD_AUTH_REQUIRED', 'Dashboard session is required');
  if (session.expiresAt <= now) {
    await prisma.dashboardSession.delete({ where: { id: session.id } }).catch(() => undefined);
    throw new AppError(401, 'SESSION_EXPIRED', 'Dashboard session has expired');
  }
  await prisma.dashboardSession.update({ where: { id: session.id }, data: { lastSeenAt: now } });
  return {
    sessionId: session.id,
    userId: session.user.id,
    email: session.user.email,
    name: session.user.name,
    csrfHash: session.csrfHash,
    expiresAt: session.expiresAt,
  };
};

export const getCurrentSession = async (userId: string) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, name: true } });
  if (!user) throw new AppError(401, 'DASHBOARD_AUTH_REQUIRED', 'Dashboard session is required');
  return authResponse(user, '');
};

export const logout = async (sessionId: string): Promise<void> => {
  await prisma.dashboardSession.delete({ where: { id: sessionId } }).catch(() => undefined);
};
