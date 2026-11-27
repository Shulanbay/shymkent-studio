'use server';

import { revalidatePath, revalidateTag } from 'next/cache';
import { redirect } from 'next/navigation';
import { actionError, errorState, okState, type ActionState } from '@/lib/admin/action-state';
import { assertPermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { LANDINGS_CACHE_TAG, createLanding, deleteLanding, duplicateLanding, updateLanding } from '@/lib/landing/store';
import { SECRET_FIELDS, TRACKING_CACHE_TAG, type SecretField } from '@/lib/marketing/tracking';
import { saveTrackingSecret, saveTrackingSettings } from '@/lib/marketing/tracking-store';

function parseJson(formData: FormData): unknown {
  try {
    return JSON.parse(String(formData.get('payload') ?? 'null'));
  } catch {
    return null;
  }
}

/** Public pages carry the tracking config (ISR): refresh them after a change. */
function refreshPublicSite() {
  revalidateTag(TRACKING_CACHE_TAG);
  revalidateTag(LANDINGS_CACHE_TAG);
  revalidatePath('/', 'layout');
}

export async function saveTrackingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const actor = await assertPermission('marketing:manage');
    const payload = parseJson(formData);
    if (!payload) return errorState('rule.badJson');
    await saveTrackingSettings(prisma, actor.id, payload);
    refreshPublicSite();
    revalidatePath('/admin/marketing');
    return okState('msg.trackingSaved');
  } catch (error) {
    return actionError(error);
  }
}

export async function saveSecretAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const actor = await assertPermission('marketing:manage');
    const field = String(formData.get('field') ?? '') as SecretField;
    if (!(SECRET_FIELDS as readonly string[]).includes(field)) return errorState('errors.checkInput');
    const clear = formData.get('op') === 'clear';
    const value = String(formData.get('value') ?? '');
    if (!clear && value.trim().length < 3) return errorState('rule.secretEmpty');
    await saveTrackingSecret(prisma, actor.id, field, clear ? null : value);
    revalidatePath('/admin/marketing');
    return okState(clear ? 'msg.secretCleared' : 'msg.secretSaved');
  } catch (error) {
    return actionError(error);
  }
}

export async function createLandingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let id: string;
  try {
    const actor = await assertPermission('marketing:manage');
    const row = await createLanding(prisma, actor.id, {
      title: String(formData.get('title') ?? ''),
      slug: String(formData.get('slug') ?? ''),
      locale: formData.get('locale') === 'kk' ? 'kk' : 'ru',
      template: formData.get('template') === 'blank' ? 'blank' : 'starter',
    });
    id = row.id;
  } catch (error) {
    return actionError(error);
  }
  redirect(`/admin/marketing/landings/${id}`);
}

export async function saveLandingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const actor = await assertPermission('marketing:manage');
    const id = String(formData.get('id') ?? '');
    const payload = parseJson(formData);
    if (!payload) return errorState('rule.badJson');
    await updateLanding(prisma, actor.id, id, payload);
    refreshPublicSite();
    revalidatePath(`/admin/marketing/landings/${id}`);
    return okState('msg.landingSaved');
  } catch (error) {
    return actionError(error);
  }
}

export async function duplicateLandingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let id: string;
  try {
    const actor = await assertPermission('marketing:manage');
    const row = await duplicateLanding(prisma, actor.id, String(formData.get('id') ?? ''));
    id = row.id;
  } catch (error) {
    return actionError(error);
  }
  redirect(`/admin/marketing/landings/${id}`);
}

export async function deleteLandingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const actor = await assertPermission('marketing:manage');
    await deleteLanding(prisma, actor.id, String(formData.get('id') ?? ''));
    refreshPublicSite();
  } catch (error) {
    return actionError(error);
  }
  redirect('/admin/marketing/landings');
}
