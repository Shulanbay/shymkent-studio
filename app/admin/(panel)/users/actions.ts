'use server';

import { revalidatePath } from 'next/cache';
import { actionError, okState, type ActionState } from '@/lib/admin/action-state';
import { createStaffUser, inviteStaffUser, resetStaffPassword, updateStaffUser } from '@/lib/admin/users';
import { ROLE_LABELS } from '@/lib/auth/permissions';
import { LOGIN_PATH } from '@/lib/auth/constants';
import { getSiteUrl } from '@/lib/env';
import { getIntegrationConfig, isDryRun } from '@/lib/integrations/config';
import { log } from '@/lib/log';
import { staffInviteEmail } from '@/lib/notifications/templates';
import { getTransports } from '@/lib/outbox/transports';
import { assertPermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';

function handle(error: unknown): ActionState {
  // UserRuleError is a RuleError: actionError keeps its text and adds the translation key.
  return actionError(error);
}

export async function createUserAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const actor = await assertPermission('users:manage');
    await createStaffUser(prisma, actor, {
      name: String(formData.get('name') ?? ''),
      email: String(formData.get('email') ?? ''),
      role: formData.get('role'),
      password: String(formData.get('password') ?? ''),
    });
    revalidatePath('/admin/users');
    return okState('msg.userAdded');
  } catch (error) {
    return handle(error);
  }
}

export async function updateUserAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const actor = await assertPermission('users:manage');
    await updateStaffUser(prisma, actor, {
      userId: String(formData.get('userId') ?? ''),
      role: formData.get('role'),
      active: formData.get('active') === 'on',
    });
    revalidatePath('/admin/users');
    return okState('msg.saved');
  } catch (error) {
    return handle(error);
  }
}

export async function resetPasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const actor = await assertPermission('users:manage');
    await resetStaffPassword(prisma, actor, {
      userId: String(formData.get('userId') ?? ''),
      password: String(formData.get('password') ?? ''),
    });
    return okState('msg.userPasswordReset');
  } catch (error) {
    return handle(error);
  }
}

export async function inviteUserAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const actor = await assertPermission('users:manage');
    const user = await inviteStaffUser(prisma, actor, {
      name: String(formData.get('name') ?? ''),
      email: String(formData.get('email') ?? ''),
      role: formData.get('role'),
    });
    revalidatePath('/admin/users');
    const loginUrl = new URL(LOGIN_PATH, getSiteUrl()).toString();
    if (!getIntegrationConfig().email && !isDryRun()) {
      return okState('msg.inviteNoEmail', { url: loginUrl });
    }
    try {
      await getTransports().sendEmail({ to: user.email, ...staffInviteEmail({ name: user.name, loginUrl, roleLabel: ROLE_LABELS[user.role] }) });
    } catch (error) {
      log.error('user.invite_email_failed', { error });
      return okState('msg.inviteSendFailed', { url: loginUrl });
    }
    return okState('msg.inviteSent', { email: user.email });
  } catch (error) {
    return handle(error);
  }
}
