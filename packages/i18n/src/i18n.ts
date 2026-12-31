import { DI, IEventAggregator, resolve } from '@aurelia/kernel';
import { nowrap } from '@aurelia/runtime';
import { ISignaler } from '@aurelia/runtime-html';
import type * as i18next from 'i18next';
import { I18nInitOptions } from './i18n-configuration-options';
import { II18nextWrapper } from './i18next-wrapper';
import { Signals } from './utils';

_START_CONST_ENUM();
const enum TimeSpan {
  Second = 1000,
  Minute = Second * 60,
  Hour = Minute * 60,
  Day = Hour * 24,
  Week = Day * 7,
  Month = Day * 30,
  Year = Day * 365
}
_END_CONST_ENUM();

export class I18nKeyEvaluationResult {
  public key: string;
  public value: string = (void 0)!;
  public attributes: string[];

  public constructor(keyExpr: string) {
    const re = /\[([a-z\-, ]*)\]/ig;
    this.attributes = [];

    // check if a attribute was specified in the key
    const matches = re.exec(keyExpr);
    if (matches) {
      keyExpr = keyExpr.replace(matches[0], '');
      this.attributes = matches[1].split(',');
    }
    this.key = keyExpr;
  }
}

type OptionsForKey = (attributes: readonly string[]) => i18next.TOptions | undefined;

export interface I18N {
  i18next: i18next.i18n;
  readonly initPromise: Promise<void>;
  /**
   * Evaluates the `keyExpr` to translated values.
   * For a single key, `I18nService#tr` method can also be easily used.
   *
   * @example
   *  evaluate('key1;[attr]key2;[attr1,attr2]key3', [options]) => [
   *    {key: 'key1', attributes:[], value: 'translated_value_of_key1'}
   *    {key: 'key2', attributes:['attr'], value: 'translated_value_of_key2'}
   *    {key: 'key3', attributes:['attr1', 'attr2'], value: 'translated_value_of_key3'}
   *  ]
   */
  evaluate(keyExpr: string, options?: i18next.TOptions): I18nKeyEvaluationResult[];
  /** @internal */
  evaluate(keyExpr: string, options: i18next.TOptions | undefined, optionsForKey: OptionsForKey): I18nKeyEvaluationResult[];
  tr(key: string | string[], options?: i18next.TOptions): string;
  getLocale(): string;
  setLocale(newLocale: string): Promise<void>;
  /**
   * Returns `Intl.NumberFormat` instance with given `[options]`, and `[locales]` which can be used to format a number.
   * If the `locales` is skipped, then the `Intl.NumberFormat` instance is created using the currently active locale.
   */
  createNumberFormat(options?: Intl.NumberFormatOptions, locales?: string | string[]): Intl.NumberFormat;
  /**
   * Formats the given `input` number according to the given `[options]`, and `[locales]`.
   * If the `locales` is skipped, then the number is formatted using the currently active locale.
   *
   * @returns Formatted number.
   */
  nf(input: number, options?: Intl.NumberFormatOptions, locales?: string | string[]): string;
  /**
   * Unformats a given numeric string to a number.
   */
  uf(numberLike: string, locale?: string): number;
  /**
   * Returns `Intl.DateTimeFormat` instance with given `[options]`, and `[locales]` which can be used to format a date.
   * If the `locales` is skipped, then the `Intl.DateTimeFormat` instance is created using the currently active locale.
   */
  createDateTimeFormat(options?: Intl.DateTimeFormatOptions, locales?: string | string[]): Intl.DateTimeFormat;
  /**
   * Formats the given `input` date according to the given `[options]` and `[locales]`.
   * If the `locales` is skipped, then the date is formatted using the currently active locale.
   *
   * @returns Formatted date.
   */
  df(input: number | Date, options?: Intl.DateTimeFormatOptions, locales?: string | string[]): string;
  /**
   * Returns `Intl.RelativeTimeFormat` instance with given `[options]`, and `[locales]` which can be used to format a value with associated time unit.
   * If the `locales` is skipped, then the `Intl.RelativeTimeFormat` instance is created using the currently active locale.
   */
  createRelativeTimeFormat(options?: Intl.RelativeTimeFormatOptions, locales?: string | string[]): Intl.RelativeTimeFormat;
  /**
   * Returns a relative time format of the given `input` date as per the given `[options]`, and `[locales]`.
   * If the `locales` is skipped, then the currently active locale is used for formatting.
   */
  rt(input: Date, options?: Intl.RelativeTimeFormatOptions, locales?: string | string[]): string;
  /**
   * Queue a subscriber to be invoked for when the locale of a I18N service changes
   */
  subscribeLocaleChange(subscriber: ILocalChangeSubscriber): void;
  /**
   * Remove a subscriber from the list of subscribers to be invoked for when the locale of a I18N service changes
   */
  unsubscribeLocaleChange(subscriber: ILocalChangeSubscriber): void;
}
export const I18N = /*@__PURE__*/DI.createInterface<I18N>('I18N');

export interface ILocalChangeSubscriber {
  handleLocaleChange(locales: { oldLocale: string; newLocale: string }): void;
}
/**
 * Translation service class.
 */
export class I18nService implements I18N {
  @nowrap
  public i18next: i18next.i18n;
  /**
   * This is used for i18next initialization and awaited for before the bind phase.
   * If need be (usually there is none), this can be awaited for explicitly in client code.
   */
  public readonly initPromise: Promise<void>;
  private options!: I18nInitOptions;
  private readonly _localeSubscribers: Set<ILocalChangeSubscriber> = new Set();
  private readonly _signaler: ISignaler = resolve(ISignaler);
  private readonly ea: IEventAggregator = resolve(IEventAggregator);

  public constructor() {
    this.i18next = resolve(II18nextWrapper).i18next;
    this.initPromise = this._initializeI18next(resolve(I18nInitOptions));
  }

  public evaluate(keyExpr: string, options?: i18next.TOptions): I18nKeyEvaluationResult[];
  public evaluate(
    keyExpr: string,
    options?: i18next.TOptions,
    optionsForKey: OptionsForKey | undefined = void 0,
  ): I18nKeyEvaluationResult[] {
    const parts = keyExpr.split(';');
    const results: I18nKeyEvaluationResult[] = [];
    for (const part of parts) {
      const result = new I18nKeyEvaluationResult(part);
      const key = result.key;
      // Each key can target text or HTML. Let the binding choose how to escape
      // its values without duplicating parsing or missing-key handling.
      const translation = this.tr(key, typeof optionsForKey === 'function' ? optionsForKey(result.attributes) : options);
      if (this.options.skipTranslationOnMissingKey && translation === key) {
        // TODO change this once the logging infra is there.
        // eslint-disable-next-line no-console
        console.warn(`[DEV:aurelia] Couldn't find translation for key: ${key}`);
      } else {
        result.value = translation;
        results.push(result);
      }
    }
    return results;
  }

  public tr(key: string | string[], options?: i18next.TOptions): string {
    return this.i18next.t(key, options);
  }

  public getLocale(): string {
    return this.i18next.language;
  }
  public async setLocale(newLocale: string): Promise<void> {
    const oldLocale = this.getLocale();
    const locales = { oldLocale, newLocale };
    await this.i18next.changeLanguage(newLocale);
    this.ea.publish(Signals.I18N_EA_CHANNEL, locales);
    this._localeSubscribers.forEach(sub => sub.handleLocaleChange(locales));
    this._signaler.dispatchSignal(Signals.I18N_SIGNAL);
  }

  public createNumberFormat(options?: Intl.NumberFormatOptions, locales?: string | string[]): Intl.NumberFormat {
    // eslint-disable-next-line @typescript-eslint/strict-boolean-expressions
    return Intl.NumberFormat(locales || this.getLocale(), options);
  }

  public nf(input: number, options?: Intl.NumberFormatOptions, locales?: string | string[]): string {
    return this.createNumberFormat(options, locales).format(input);
  }

  public createDateTimeFormat(options?: Intl.DateTimeFormatOptions, locales?: string | string[]): Intl.DateTimeFormat {
    // eslint-disable-next-line @typescript-eslint/strict-boolean-expressions
    return Intl.DateTimeFormat(locales || this.getLocale(), options);
  }

  public df(input: number | Date, options?: Intl.DateTimeFormatOptions, locales?: string | string[]): string {
    return this.createDateTimeFormat(options, locales).format(input);
  }

  public uf(numberLike: string, locale?: string): number {
    // Read the separators and the minus sign from formatToParts. Taking them from fixed positions of a
    // formatted number fails for locales that don't group four-digit numbers, such as es or pl.
    let groupSeparator = '';
    let decimalSeparator = '.';
    let minusSign = '-';
    for (const { type, value } of this.createNumberFormat(void 0, locale).formatToParts(-12345.6)) {
      switch (type) {
        case 'group': groupSeparator = value; break;
        case 'decimal': decimalSeparator = value; break;
        case 'minusSign': minusSign = value; break;
      }
    }
    // Locales such as ar-EG format with their own digits; this lists them from 0 to 9.
    const digits = Array.from(this.nf(9876543210, { useGrouping: false }, locale)).reverse().join('');

    let result = '';
    for (const char of numberLike) {
      if (char === groupSeparator) {
        continue;
      }
      if (char === decimalSeparator) {
        result += '.';
      } else if (char === minusSign) {
        result += '-';
      } else if ('0123456789.,-'.includes(char)) {
        result += char;
      } else if (digits.length === 10 && digits.includes(char)) {
        result += digits.indexOf(char);
      }
    }

    return Number(result);
  }

  public createRelativeTimeFormat(options?: Intl.RelativeTimeFormatOptions, locales?: string | string[]): Intl.RelativeTimeFormat {
    // eslint-disable-next-line @typescript-eslint/strict-boolean-expressions
    return new Intl.RelativeTimeFormat(locales || this.getLocale(), options);
  }

  public rt(input: Date, options?: Intl.RelativeTimeFormatOptions, locales?: string | string[]): string {
    let difference = input.getTime() - this.now();
    const epsilon = this.options.rtEpsilon! * (difference > 0 ? 1 : 0);

    const formatter = this.createRelativeTimeFormat(options, locales);

    let value: number = difference / TimeSpan.Year;
    if (Math.abs(value + epsilon) >= 1) {
      return formatter.format(Math.round(value), 'year');
    }

    value = difference / TimeSpan.Month;
    if (Math.abs(value + epsilon) >= 1) {
      return formatter.format(Math.round(value), 'month');
    }

    value = difference / TimeSpan.Week;
    if (Math.abs(value + epsilon) >= 1) {
      return formatter.format(Math.round(value), 'week');
    }

    value = difference / TimeSpan.Day;
    if (Math.abs(value + epsilon) >= 1) {
      return formatter.format(Math.round(value), 'day');
    }

    value = difference / TimeSpan.Hour;
    if (Math.abs(value + epsilon) >= 1) {
      return formatter.format(Math.round(value), 'hour');
    }

    value = difference / TimeSpan.Minute;
    if (Math.abs(value + epsilon) >= 1) {
      return formatter.format(Math.round(value), 'minute');
    }

    difference = Math.abs(difference) < TimeSpan.Second ? TimeSpan.Second : difference;
    value = difference / TimeSpan.Second;
    return formatter.format(Math.round(value), 'second');
  }

  public subscribeLocaleChange(subscriber: ILocalChangeSubscriber): void {
    this._localeSubscribers.add(subscriber);
  }

  public unsubscribeLocaleChange(subscriber: ILocalChangeSubscriber): void {
    this._localeSubscribers.delete(subscriber);
  }

  private now() {
    return new Date().getTime();
  }

  /** @internal */
  private async _initializeI18next(options: I18nInitOptions) {
    const defaultOptions: I18nInitOptions = {
      lng: 'en',
      fallbackLng: ['en'],
      debug: false,
      plugins: [],
      rtEpsilon: 0.01,
      skipTranslationOnMissingKey: false,
    };
    this.options = { ...defaultOptions, ...options };
    for (const plugin of this.options.plugins!) {
      this.i18next.use(plugin);
    }
    await this.i18next.init(this.options);
  }
}
