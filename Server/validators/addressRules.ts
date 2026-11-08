import { ParamSchema } from 'express-validator';

/**
 * One definition of "a valid address" for every place one is entered (account,
 * guest checkout, address edit), so they can't drift apart again. Deliberately
 * international: postal codes and phone numbers of any country, free-form state.
 * Values are stored as typed (React and the email templates escape on output;
 * escaping on the way in would store "O&#x27;Brien").
 */
const text = (min: number, max: number, label: string): ParamSchema => ({
  in: ['body'], isString: true, trim: true, isLength: { options: { min, max } },
  errorMessage: `${label} must be ${min}-${max} characters`,
});

export const POSTAL_RE = /^[A-Za-z0-9][A-Za-z0-9 -]{1,10}[A-Za-z0-9]$/;
export const PHONE_RE = /^\+?[0-9][0-9 ()-]{5,18}[0-9]$/;

export const addressRules = (): Record<string, ParamSchema> => ({
  // The form submits HOME/WORK and the column holds them in capitals: accept any case, store capitals.
  addressType: { in: ['body'], customSanitizer: { options: (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase() : v) }, isIn: { options: [['HOME', 'WORK']] }, errorMessage: 'Choose Home or Work' },
  userName: text(2, 64, 'Name'),
  contactNumber: { in: ['body'], isString: true, trim: true, matches: { options: PHONE_RE }, errorMessage: 'Enter a valid phone number (7-15 digits, an optional leading +)' },
  addressLine1: text(2, 128, 'Address'),
  addressLine2: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 128 } }, errorMessage: 'Address line 2 must be at most 128 characters' },
  city: text(2, 60, 'City'),
  state: text(2, 64, 'State / province'),
  country: text(2, 56, 'Country'),
  postalCode: { in: ['body'], isString: true, trim: true, matches: { options: POSTAL_RE }, errorMessage: 'Enter a valid postal code (3-12 letters, numbers, spaces or hyphens)' },
});
