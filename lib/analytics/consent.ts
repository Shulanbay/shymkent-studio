// Cookie consent state. Pure module (browser, server, inline head script, tests).
//
// Categories: necessary (always on), analytics, advertising. The choice is kept
// in a first-party cookie for 180 days; bumping CONSENT_VERSION asks again.

export const CONSENT_COOKIE = 'ss_consent';
export const CONSENT_VERSION = 1;
export const CONSENT_MAX_AGE_DAYS = 180;

export interface ConsentState {
  analytics: boolean;
  advertising: boolean;
  /** Unix ms of the decision. */
  updatedAt: number;
  version: number;
}

/** Cookie value: "1.a1.m0.1763600000000" (version, analytics, marketing, time). */
export function serializeConsent(state: ConsentState): string {
  return `${state.version}.a${state.analytics ? 1 : 0}.m${state.advertising ? 1 : 0}.${Math.round(state.updatedAt)}`;
}

export function parseConsent(value: string | null | undefined): ConsentState | null {
  if (!value) return null;
  const m = /^(\d+)\.a([01])\.m([01])\.(\d{10,14})$/.exec(value.trim());
  if (!m) return null;
  const version = Number(m[1]);
  if (version !== CONSENT_VERSION) return null;
  return { version, analytics: m[2] === '1', advertising: m[3] === '1', updatedAt: Number(m[4]) };
}

export function readConsentCookie(cookieHeader: string | null | undefined): ConsentState | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === CONSENT_COOKIE) return parseConsent(decodeURIComponent(rest.join('=')));
  }
  return null;
}

export type GoogleConsentValue = 'granted' | 'denied';
export interface GoogleConsent {
  ad_storage: GoogleConsentValue;
  ad_user_data: GoogleConsentValue;
  ad_personalization: GoogleConsentValue;
  analytics_storage: GoogleConsentValue;
  functionality_storage: GoogleConsentValue;
  personalization_storage: GoogleConsentValue;
  security_storage: GoogleConsentValue;
}

/** Google Consent Mode v2 signals for a consent state (null = no decision yet → all optional denied). */
export function googleConsent(state: Pick<ConsentState, 'analytics' | 'advertising'> | null): GoogleConsent {
  const a = state?.analytics ? 'granted' : 'denied';
  const m = state?.advertising ? 'granted' : 'denied';
  return {
    ad_storage: m,
    ad_user_data: m,
    ad_personalization: m,
    analytics_storage: a,
    functionality_storage: 'granted',
    personalization_storage: 'denied',
    security_storage: 'granted',
  };
}

/**
 * Initial choices of the banner. With Global Privacy Control (navigator.globalPrivacyControl)
 * advertising is pre-set to off and "Accept all" does not switch it on; the visitor can still
 * enable it explicitly in the settings.
 */
export function acceptAllFor(gpc: boolean, now = Date.now()): ConsentState {
  return { version: CONSENT_VERSION, analytics: true, advertising: !gpc, updatedAt: now };
}

export function rejectAll(now = Date.now()): ConsentState {
  return { version: CONSENT_VERSION, analytics: false, advertising: false, updatedAt: now };
}

/**
 * Inline script for <head>/<body> start: creates dataLayer + gtag() and sets the
 * Consent Mode v2 defaults before any Google tag can load. A choice saved
 * earlier is applied immediately (no flash of "denied" for returning visitors).
 */
export function consentBootstrapScript(): string {
  return `(function(){try{window.dataLayer=window.dataLayer||[];window.gtag=window.gtag||function(){window.dataLayer.push(arguments)};var d={ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied',functionality_storage:'granted',personalization_storage:'denied',security_storage:'granted',wait_for_update:500};gtag('consent','default',d);gtag('set','ads_data_redaction',true);gtag('set','url_passthrough',false);var m=document.cookie.match(/(?:^|; )${CONSENT_COOKIE}=(\\d+)\\.a([01])\\.m([01])\\./);if(m&&Number(m[1])===${CONSENT_VERSION}){var a=m[2]==='1'?'granted':'denied',k=m[3]==='1'?'granted':'denied';gtag('consent','update',{analytics_storage:a,ad_storage:k,ad_user_data:k,ad_personalization:k});if(k==='granted')gtag('set','ads_data_redaction',false);}}catch(e){}})();`;
}
