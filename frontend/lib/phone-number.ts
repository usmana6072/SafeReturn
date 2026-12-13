import { getCountries, getCountryCallingCode, parsePhoneNumberFromString } from "libphonenumber-js/max";
import type { CountryCode } from "libphonenumber-js";

export const defaultPhoneCountry = "PK";
export const internationalPhonePattern = /^\+[1-9][0-9]{7,14}$/;
export const phoneCountries = getCountries().map((iso) => ({
  iso,
  code: getCountryCallingCode(iso),
  flag: String.fromCodePoint(...Array.from(iso, (letter) => letter.charCodeAt(0) + 127397)),
}));

export type PhoneDraft = {
  text: string;
  country: CountryCode;
  code: string;
  canonical: string;
};

export function phoneDigits(text: string) {
  return text.normalize("NFKC").replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) =>
    String(digit.charCodeAt(0) & 15));
}

function parse(text: string, country: CountryCode) {
  const digits = phoneDigits(text).trim();
  if (!/^[+\d().\s-]+$/.test(digits)) return undefined;
  return parsePhoneNumberFromString(digits, { defaultCountry: country, extract: false });
}

export function phoneDraft(text: string, country: CountryCode = defaultPhoneCountry, format = false): PhoneDraft {
  const number = parse(text, country);
  const international = /^\+|^00/.test(phoneDigits(text).trim());
  const canonical = number?.isValid() && internationalPhonePattern.test(number.number) ? number.number : "";
  const resolved = international || canonical ? number?.country : country;
  return {
    text: canonical && format && number ? (resolved ? number.formatNational() : canonical) : text,
    country: resolved ?? country,
    code: ((international || canonical) && number?.countryCallingCode) || getCountryCallingCode(country),
    canonical,
  };
}

export function savedPhoneDraft(value: string): PhoneDraft {
  const draft = phoneDraft(value, defaultPhoneCountry, true);
  if (!internationalPhonePattern.test(value) || draft.canonical) return draft;
  const number = parse(value, defaultPhoneCountry);
  return { ...draft, canonical: value, text: number?.country ? number.formatNational() : value };
}
