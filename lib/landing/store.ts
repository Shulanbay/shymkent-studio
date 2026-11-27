import 'server-only';
import { Prisma, type LandingPage, type PrismaClient } from '@prisma/client';
import { unstable_cache } from 'next/cache';
import { z } from 'zod';
import { logActivity } from '@/lib/activity';
import { RuleError } from '@/lib/admin/errors';
import { prisma } from '@/lib/db';
import { snippetSchema, type TrackingSnippet } from '@/lib/marketing/tracking';
import { blocksSchema, duplicateTrackingIds, landingMetaSchema, starterBlocks, type Block } from './blocks';

export const LANDINGS_CACHE_TAG = 'landings';

export const landingScriptsSchema = z.array(snippetSchema).max(10, 'Не больше 10 кодов на странице');

export interface LandingView {
  id: string;
  slug: string;
  locale: 'ru' | 'kk';
  title: string;
  metaDescription: string;
  isPublished: boolean;
  indexable: boolean;
  blocks: Block[];
  scripts: TrackingSnippet[];
  updatedAt: Date;
}

/** Parses stored JSON defensively: a broken block is dropped instead of breaking the page. */
export function toView(row: LandingPage): LandingView {
  const raw = Array.isArray(row.blocks) ? row.blocks : [];
  const blocks: Block[] = [];
  for (const item of raw) {
    const parsed = blocksSchema.element.safeParse(item);
    if (parsed.success) blocks.push(parsed.data);
  }
  const scripts = landingScriptsSchema.safeParse(row.scripts);
  return {
    id: row.id,
    slug: row.slug,
    locale: row.locale === 'kk' ? 'kk' : 'ru',
    title: row.title,
    metaDescription: row.metaDescription,
    isPublished: row.isPublished,
    indexable: row.indexable,
    blocks,
    scripts: scripts.success ? scripts.data : [],
    updatedAt: row.updatedAt,
  };
}

/** Published page for the public site (cached; CRM saves revalidate the tag). */
export const getPublishedLanding = unstable_cache(
  async (slug: string, locale: 'ru' | 'kk'): Promise<LandingView | null> => {
    const row = await prisma.landingPage.findUnique({ where: { slug } }).catch(() => null);
    if (!row || !row.isPublished || (row.locale === 'kk' ? 'kk' : 'ru') !== locale) return null;
    return toView(row);
  },
  ['published-landing'],
  { tags: [LANDINGS_CACHE_TAG], revalidate: 300 },
);

/** Indexable published pages for sitemap.xml. */
export async function indexableLandings(): Promise<{ slug: string; locale: 'ru' | 'kk'; updatedAt: Date }[]> {
  const rows = await prisma.landingPage
    .findMany({ where: { isPublished: true, indexable: true }, select: { slug: true, locale: true, updatedAt: true } })
    .catch(() => []);
  return rows.map((r) => ({ slug: r.slug, locale: r.locale === 'kk' ? 'kk' : 'ru', updatedAt: r.updatedAt }));
}

function slugTaken(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export const createLandingSchema = z.object({
  title: landingMetaSchema.shape.title,
  slug: landingMetaSchema.shape.slug,
  locale: landingMetaSchema.shape.locale,
  template: z.enum(['starter', 'blank']).default('starter'),
});

export async function createLanding(db: PrismaClient, actorId: string, input: unknown): Promise<LandingPage> {
  const data = createLandingSchema.parse(input);
  try {
    const row = await db.landingPage.create({
      data: {
        title: data.title,
        slug: data.slug,
        locale: data.locale,
        blocks: (data.template === 'starter' ? starterBlocks(data.locale) : []) as unknown as Prisma.InputJsonValue,
        scripts: [],
        updatedById: actorId,
      },
    });
    await logActivity(db, { userId: actorId, entityType: 'LandingPage', entityId: row.id, action: 'landing.create', metadata: { slug: row.slug } });
    return row;
  } catch (error) {
    if (slugTaken(error)) throw new RuleError('rule.slugInUse');
    throw error;
  }
}

export const updateLandingSchema = landingMetaSchema.extend({
  blocks: blocksSchema,
  scripts: landingScriptsSchema,
});

export async function updateLanding(db: PrismaClient, actorId: string, landingId: string, input: unknown): Promise<LandingPage> {
  const data = updateLandingSchema.parse(input);
  const dup = duplicateTrackingIds(data.blocks);
  if (dup.length) throw new RuleError('rule.duplicateButtonIds', { ids: dup.join(', ') });
  try {
    return await db.$transaction(async (tx) => {
      const before = await tx.landingPage.findUnique({ where: { id: landingId } });
      if (!before) throw new RuleError('rule.notFound');
      const row = await tx.landingPage.update({
        where: { id: landingId },
        data: {
          title: data.title,
          slug: data.slug,
          locale: data.locale,
          metaDescription: data.metaDescription,
          isPublished: data.isPublished,
          indexable: data.indexable,
          blocks: data.blocks as unknown as Prisma.InputJsonValue,
          scripts: data.scripts as unknown as Prisma.InputJsonValue,
          updatedById: actorId,
        },
      });
      await logActivity(tx, {
        userId: actorId,
        entityType: 'LandingPage',
        entityId: row.id,
        action: before.isPublished !== row.isPublished ? (row.isPublished ? 'landing.publish' : 'landing.unpublish') : 'landing.update',
        metadata: { slug: row.slug, blocks: data.blocks.length, scripts: data.scripts.map((s) => s.name) },
      });
      return row;
    });
  } catch (error) {
    if (slugTaken(error)) throw new RuleError('rule.slugInUse');
    throw error;
  }
}

export async function duplicateLanding(db: PrismaClient, actorId: string, landingId: string): Promise<LandingPage> {
  const src = await db.landingPage.findUnique({ where: { id: landingId } });
  if (!src) throw new RuleError('rule.notFound');
  for (let i = 2; i < 50; i++) {
    const slug = `${src.slug.slice(0, 54)}-${i}`;
    if (await db.landingPage.findUnique({ where: { slug }, select: { id: true } })) continue;
    const row = await db.landingPage.create({
      data: { title: `${src.title} (копия)`, slug, locale: src.locale, metaDescription: src.metaDescription, blocks: src.blocks ?? [], scripts: src.scripts ?? [], isPublished: false, updatedById: actorId },
    });
    await logActivity(db, { userId: actorId, entityType: 'LandingPage', entityId: row.id, action: 'landing.create', metadata: { slug, copyOf: src.slug } });
    return row;
  }
  throw new RuleError('rule.slugInUse');
}

export async function deleteLanding(db: PrismaClient, actorId: string, landingId: string): Promise<void> {
  const row = await db.landingPage.delete({ where: { id: landingId } }).catch(() => null);
  if (!row) throw new RuleError('rule.notFound');
  await logActivity(db, { userId: actorId, entityType: 'LandingPage', entityId: landingId, action: 'landing.delete', metadata: { slug: row.slug } });
}
