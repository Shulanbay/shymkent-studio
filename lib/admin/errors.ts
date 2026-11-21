import { decodeMessage, isMessageKey, translate, type Vars } from '@/lib/admin-i18n';

/**
 * A business-rule violation whose message is safe to show to staff.
 * `new RuleError('Текст')` — a fixed Russian text (translated through the dictionary);
 * `new RuleError('rule.someKey', { n: 5 })` — a dictionary key with values. The
 * message stays Russian (logs, tests); the CRM shows it in the user's language.
 */
export class RuleError extends Error {
  readonly key?: string;
  readonly vars?: Vars;
  constructor(messageOrKey: string, vars?: Vars) {
    const decoded = decodeMessage(messageOrKey);
    const key = decoded?.key ?? (isMessageKey(messageOrKey) ? messageOrKey : undefined);
    const values = decoded?.vars ?? vars;
    super(key ? translate('ru', key, values) : messageOrKey);
    this.key = key;
    this.vars = values;
  }
}
