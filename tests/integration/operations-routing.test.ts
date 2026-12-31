import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { changeBookingStatus } from '@/lib/admin/bookings';
import { bookingAttentionWhere, firstContactDue, leadAttentionWhere, taskAttentionWhere, validateOperationsOwners } from '@/lib/admin/operations-routing';
import { createLead } from '@/lib/admin/leads';
import { createLandingLead } from '@/lib/landing/leads';
import { DEFAULT_OPERATIONS_ROUTING, DEFAULT_WORKING_HOURS, SETTING_KEYS } from '@/lib/settings-schema';
import { writeSetting } from '@/lib/settings';
import { randomUUID } from 'node:crypto';
import { futureDay, useFakeIntegrationEnv } from '../support/api';
import { db, resetCatalog, truncateAll } from '../support/db';
import { makeStaff, publicBooking, publicTour } from '../support/fixtures';

beforeAll(async () => { useFakeIntegrationEnv(); await resetCatalog(); });
beforeEach(async () => { await truncateAll(); });

describe('operations routing and internal attention', () => {
  it('counts working time across a closed day and overnight', () => {
    // Studio Tuesday 21:30: 30 working minutes on Dec 29 and 30 from Thursday 10:00.
    const hours = { ...DEFAULT_WORKING_HOURS, exceptions: { '2026-12-30': null } };
    expect(firstContactDue(new Date('2026-12-29T16:30:00Z'), 60, hours).toISOString()).toBe('2026-12-31T05:30:00.000Z');
  });

  it('uses only explicit eligible configured staff, preserves booking status and task uniqueness', async () => {
    const manager = await makeStaff('MANAGER');
    const operator = await makeStaff('OPERATOR');
    const editor = await makeStaff('EDITOR');
    const marketer = await makeStaff('MARKETER');
    const routing = { ...DEFAULT_OPERATIONS_ROUTING, leadOwner: manager.id, bookingOwner: manager.id, recordingOwner: operator.id, postOwner: editor.id, publishingOwner: manager.id };
    await expect(validateOperationsOwners(db, { ...routing, recordingOwner: marketer.id })).rejects.toThrow();
    await expect(validateOperationsOwners(db, { ...routing, postOwner: operator.id })).rejects.toThrow();
    await validateOperationsOwners(db, routing);
    await writeSetting(db, SETTING_KEYS.operationsRouting, routing, manager.id);
    await writeSetting(db, SETTING_KEYS.crmOptions, { autoLeadFromBooking: true }, manager.id);

    const b = await publicBooking({ service: 'premium', duration: 90 });
    expect(b.status).toBe('REQUESTED');
    expect(b.paymentStatus).toBe('UNPAID');
    expect(b.assignedToId).toBe(manager.id);
    const lead = await db.lead.findUniqueOrThrow({ where: { bookingId: b.id } });
    expect(lead.assignedToId).toBe(manager.id);
    expect(lead.nextContactAt).not.toBeNull();
    expect(await db.productionTask.count({ where: { bookingId: b.id } })).toBe(0);
    await changeBookingStatus(db, manager, { bookingId: b.id, status: 'CONFIRMED' });
    await changeBookingStatus(db, manager, { bookingId: b.id, status: 'CONFIRMED' });
    const tasks = await db.productionTask.findMany({ where: { bookingId: b.id } });
    expect(tasks).toHaveLength(8);
    expect(tasks.filter((t) => ['PREPARATION','RECORDING'].includes(t.type)).every((t) => t.assignedToId === operator.id)).toBe(true);
    expect(tasks.filter((t) => ['EDITING','THUMBNAIL','SHORTS','REVIEW','DELIVERY'].includes(t.type)).every((t) => t.assignedToId === editor.id)).toBe(true);
    expect(tasks.find((t) => t.type === 'PUBLISHING')?.assignedToId).toBe(manager.id);

    // The chosen operator's deactivation is honored at the next confirmation.
    await db.user.update({ where: { id: operator.id }, data: { active: false } });
    const b2 = await publicBooking({ date: futureDay(11), phone: '+7 704 000 00 42' });
    await changeBookingStatus(db, manager, { bookingId: b2.id, status: 'CONFIRMED' });
    const rec = await db.productionTask.findFirstOrThrow({ where: { bookingId: b2.id, type: 'RECORDING' } });
    expect(rec.assignedToId).toBeNull();
    expect(await db.productionTask.count({ where: taskAttentionWhere() })).toBeGreaterThanOrEqual(3);
  });

  it('surfaces no-email, unassigned and overdue items without inventing an assignee', async () => {
    const manager = await makeStaff('MANAGER');
    const b = await publicBooking({ email: '', date: futureDay(10) });
    expect(b.assignedToId).toBeNull();
    expect(await db.booking.count({ where: bookingAttentionWhere('email_missing') })).toBe(1);
    expect(await db.booking.count({ where: bookingAttentionWhere('owner_missing') })).toBe(1);
    const lead = await createLead(db, manager, { name: 'Test Lead', phone: '+7 704 000 00 53', source: 'whatsapp' });
    expect(lead.assignedToId).toBeNull();
    expect(lead.nextContactAt).not.toBeNull();
    await db.lead.update({ where: { id: lead.id }, data: { nextContactAt: new Date(Date.now() - 60_000) } });
    expect(await db.lead.count({ where: leadAttentionWhere('overdue') })).toBe(1);
    expect(await db.lead.count({ where: leadAttentionWhere('owner_missing') })).toBe(1);
    await db.lead.update({ where: { id: lead.id }, data: { nextContactAt: null } });
    expect(await db.lead.count({ where: leadAttentionWhere('no_deadline') })).toBe(1);
    await changeBookingStatus(db, manager, { bookingId: b.id, status: 'CONFIRMED' });
    expect(await db.productionTask.count({ where: taskAttentionWhere() })).toBeGreaterThan(0);
  });

  it('applies configured first-contact routing to tours, landing forms, and manual leads', async () => {
    const manager = await makeStaff('MANAGER');
    await writeSetting(db, SETTING_KEYS.operationsRouting, { ...DEFAULT_OPERATIONS_ROUTING, leadOwner: manager.id }, manager.id);
    const tour = await publicTour({ date: futureDay(10), phone: '+7 704 000 00 61' });
    const tourLead = await db.lead.findUniqueOrThrow({ where: { tourRequestId: tour.id } });
    const landing = await createLandingLead(db, { name: 'Landing Test', phone: '+7 704 000 00 62', slug: 'test-landing', email: undefined, comment: undefined, agreePrivacy: true, locale: 'ru', idempotencyKey: randomUUID() }, { slug: 'test-landing', title: 'Test landing' });
    const landingLead = await db.lead.findUniqueOrThrow({ where: { id: landing.leadId } });
    const manualLead = await createLead(db, manager, { name: 'Manual Test', phone: '+7 704 000 00 63', source: 'phone' });
    for (const lead of [tourLead, landingLead, manualLead]) {
      expect(lead.assignedToId).toBe(manager.id);
      expect(lead.nextContactAt).not.toBeNull();
    }
  });
});
