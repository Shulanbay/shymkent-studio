'use client';

import { LocaleLink } from '@/components/LocaleLink';
import { formatPrice, useCatalog } from '@/components/CatalogContext';
import { useLanguage } from '@/components/LanguageContext';

const PLANS = [
  {
    name: 'Starter',
    slug: 'starter',
    prefix: 'starter',
    features: 6,
    fallbackPrice: 20000,
    fallbackMinutes: 60,
  },
  {
    name: 'Pro',
    slug: 'pro',
    prefix: 'pro',
    features: 10,
    badge: true,
    fallbackPrice: 40000,
    fallbackMinutes: 90,
  },
  {
    name: 'Premium',
    slug: 'premium',
    prefix: 'premium',
    features: 7,
    tagline: true,
    fallbackPrice: 60000,
    fallbackMinutes: 90,
  },
] as const;

function Check() {
  return (
    <svg className="w-4 h-4 text-brand-strong mt-0.5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
        clipRule="evenodd"
      />
    </svg>
  );
}

/** Tariff cards. Prices and durations come from the catalog (CRM), the same data the booking form uses. */
export function PricingSection({ asPage = false }: { asPage?: boolean }) {
  const { t } = useLanguage();
  const catalog = useCatalog();
  const Title = asPage ? 'h1' : 'h2';
  const CardTitle = asPage ? 'h2' : 'h3';

  const plans = PLANS.map((plan) => {
    const service = catalog.services.find((s) => s.slug === plan.slug);
    const minutes = service?.defaultDuration ?? plan.fallbackMinutes;
    return {
      ...plan,
      available: Boolean(service),
      price: formatPrice(service?.basePrice ?? plan.fallbackPrice),
      duration: t(`pricingPlan.${plan.prefix}Duration`).replace('{n}', String(minutes)),
      addOn:
        service?.extraStepMinutes && service.extraStepPrice
          ? t('pricingPlan.starterAddOn')
              .replace('{minutes}', String(service.extraStepMinutes))
              .replace('{price}', formatPrice(service.extraStepPrice))
          : null,
    };
  }).filter((plan) => plan.available || !catalog.live);

  const subscriptionFeatures = {
    basic: ['subscription.basicFeature1', 'subscription.basicFeature2'],
    premium: ['subscription.premiumFeature1', 'subscription.premiumFeature2', 'subscription.premiumFeature3', 'subscription.premiumFeature4'],
  };
  const whatsapp = `https://wa.me/${catalog.contacts.whatsapp}`;

  return (
    <section data-analytics-section="pricing" id="pricing" className={`bg-white ${asPage ? 'pt-12 pb-16 md:pt-24 md:pb-20' : 'py-20 md:py-32'}`}>
      <div className="container-max">
        <div className="text-center mb-12 md:mb-16">
          <Title className="mb-4 text-text-primary">{asPage ? t('pricingPage.title') : t('pricing.title')}</Title>
          <p className="text-lg text-text-secondary max-w-2xl mx-auto">{asPage ? t('pricingPage.subtitle') : t('pricing.subtitle')}</p>
        </div>

        <div className="mx-auto mb-10 max-w-3xl rounded-2xl border border-border-light bg-bg-light p-5 md:mb-14 md:p-6">
          <p className="mb-3 font-bold text-text-primary">{t('pricing.helperTitle')}</p>
          <ul className="space-y-1">
            {plans.map((plan) => (
              <li key={plan.slug}>
                <LocaleLink
                  href={`/book?service=${plan.slug}`}
                  className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm hover:bg-white sm:text-base"
                >
                  <span className="text-text-primary">{t(`pricing.helper${{ starter: 1, pro: 2, premium: 3 }[plan.prefix]}`)}</span>
                  <span className="shrink-0 font-semibold text-brand-ink">
                    {plan.name} · {plan.price} ₸ →
                  </span>
                </LocaleLink>
              </li>
            ))}
          </ul>
          <p className="mt-3 border-t border-border-light pt-3 text-sm text-text-secondary">
            <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-ink underline underline-offset-2">
              {t('pricing.unsure')}
              <span className="sr-only"> {t('common.opensInNewTab')}</span>
            </a>
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-16 md:mb-20">
          {plans.map((plan) => {
            const highlighted = 'badge' in plan && plan.badge;
            return (
              <div
                key={plan.slug}
                data-analytics-view="package"
                data-analytics-id={plan.slug}
                data-analytics-label={plan.name}
                className={`relative rounded-2xl overflow-hidden flex flex-col ${
                  highlighted ? 'md:scale-105 ring-1 ring-brand/50 shadow-[0_4px_36px_rgba(191,90,20,0.18)] bg-white' : 'bg-bg-light border border-border-light shadow-sm'
                }`}
              >
                {highlighted && (
                  <p className="badge-brand block text-xs py-2 px-4 text-center">{t('pricingPlan.proBadge')}</p>
                )}
                <div className="p-6 md:p-8 flex flex-col flex-grow">
                  <div className="mb-6">
                    <CardTitle className="text-2xl font-bold text-text-primary mb-1">{plan.name}</CardTitle>
                    <p className="text-brand-ink text-sm font-semibold mb-4">{t(`pricingPlan.${plan.prefix}Subtitle`)}</p>
                    <p className="text-text-secondary text-sm mb-6">{t(`pricingPlan.${plan.prefix}For`)}</p>
                    <p className="mb-2">
                      <span className="text-4xl md:text-5xl font-bold text-brand-strong whitespace-nowrap">{plan.price} ₸</span>
                    </p>
                    <p className="text-sm text-text-secondary">{plan.duration}</p>
                    <p className="mt-1 text-sm font-semibold text-text-primary">{t(`pricingPlan.${plan.prefix}Delivery`)}</p>
                  </div>

                  {'tagline' in plan && plan.tagline && (
                    <p className="text-sm italic text-text-secondary mb-6 pb-6 border-b border-border-light">
                      «{t('pricingPlan.premiumTagline')}»
                    </p>
                  )}

                  <ul className="space-y-3 mb-8 flex-grow">
                    {Array.from({ length: plan.features }, (_, i) => `pricingPlan.${plan.prefix}Feature${i + 1}`).map((key) => (
                      <li key={key} className="flex items-start gap-3 text-text-secondary text-sm">
                        <Check />
                        <span>{t(key)}</span>
                      </li>
                    ))}
                  </ul>

                  {(plan.addOn || plan.prefix !== 'premium') && (
                    <div className="mb-6 space-y-1 border-t border-border-light pt-5 text-sm text-text-secondary">
                      {plan.addOn && <p>{plan.addOn}</p>}
                      {plan.prefix !== 'premium' && <p>{t(`pricingPlan.${plan.prefix}Excluded`)}</p>}
                    </div>
                  )}

                  <LocaleLink
                    href={`/book?service=${plan.slug}`}
                    data-analytics-click="select_package"
                    data-analytics-package-id={plan.slug}
                    data-analytics-package-name={plan.name}
                    className={`text-center ${highlighted ? 'btn-primary' : 'btn-secondary'}`}>
                    {t('pricing.book')}
                    <span className="sr-only"> — {plan.name}</span>
                  </LocaleLink>
                </div>
              </div>
            );
          })}
        </div>

        <div className="bg-bg-light rounded-2xl p-6 md:p-12 border border-border-light">
          <CardTitle className="text-2xl font-bold text-text-primary mb-2">{t('subscription.title')}</CardTitle>
          <p className="text-text-secondary mb-8">{t('subscription.subtitle')}</p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8">
            {(['basic', 'premium'] as const).map((tier) => (
              <div
                key={tier}
                className={`bg-white rounded-xl p-6 md:p-8 flex flex-col ${
                  tier === 'premium' ? 'ring-1 ring-brand/50 shadow-[0_4px_36px_rgba(191,90,20,0.14)]' : 'border border-border-light'
                }`}
              >
                {tier === 'premium' && (
                  <p className="badge-brand self-start mb-4 px-3 py-1 rounded-full text-xs">{t('subscription.recommended')}</p>
                )}
                <p className="font-bold text-lg text-text-primary mb-4">{t(`subscription.${tier}Title`)}</p>
                <p className="text-3xl font-bold text-brand-strong mb-6">
                  {t(`subscription.${tier}Price`)}
                  <span className="text-sm text-text-secondary ml-2">{t(`subscription.${tier}PriceText`)}</span>
                </p>
                <ul className="space-y-2 text-sm text-text-secondary mb-6 flex-grow">
                  {subscriptionFeatures[tier].map((key) => (
                    <li key={key} className="flex items-start gap-2">
                      <Check />
                      {t(key)}
                    </li>
                  ))}
                </ul>
                <a
                  href={whatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`w-full text-center ${tier === 'premium' ? 'btn-primary' : 'btn-secondary'}`}
                >
                  {t(`subscription.${tier}Button`)}
                  <span className="sr-only">
                    {' '}
                    — {t(`subscription.${tier}Title`)} {t('common.opensInNewTab')}
                  </span>
                </a>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
