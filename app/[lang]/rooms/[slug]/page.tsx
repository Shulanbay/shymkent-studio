import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { RoomDetail } from '@/components/site/RoomDetail';
import { isLocale } from '@/lib/i18n';
import { ROOM_CONTENT, roomContent } from '@/lib/rooms-content';
import { pageMetadata, publicSiteUrl } from '@/lib/seo';

// The three rooms are pre-rendered; any other slug renders notFound() (a real 404).
export function generateStaticParams() {
  return ROOM_CONTENT.map((room) => ({ slug: room.slug }));
}

export async function generateMetadata(props: { params: Promise<{ lang: string; slug: string }> }): Promise<Metadata> {
  const { lang, slug } = await props.params;
  const room = roomContent(slug);
  if (!room) return {};
  return pageMetadata(`/rooms/${room.slug}`, isLocale(lang) ? lang : 'ru', { images: [{ url: room.images[0] }] });
}

export default async function RoomDetailPage(props: { params: Promise<{ lang: string; slug: string }> }) {
  const { slug } = await props.params;
  const room = roomContent(slug);
  if (!room) notFound();
  return <RoomDetail slug={room.slug} siteUrl={publicSiteUrl()} />;
}
