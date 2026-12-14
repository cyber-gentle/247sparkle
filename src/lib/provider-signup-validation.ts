import { z } from 'zod';
import { normalizePhone } from '@/lib/identity';

export const riderSignupSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(1, 'Full name is required')
      .min(2, 'Full name must be at least 2 characters'),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .min(1, 'Email address is required')
      .email('Enter a valid email address'),
    phone: z
      .string()
      .trim()
      .min(1, 'Phone number is required')
      // A phone number identifies one person now, so it has to be a real
      // mobile number rather than any ten characters. Every format people
      // type is accepted; normalizePhone reduces them all to 234XXXXXXXXXX.
      .refine((value) => normalizePhone(value) !== null, {
        message: 'Enter a valid Nigerian mobile number, e.g. 08012345678',
      }),
    address: z
      .string()
      .trim()
      .min(1, 'Pickup-area address is required')
      .min(5, 'Pickup-area address must be at least 5 characters'),
    // Same approach as partner signup: a live selfie checked against the NIN,
    // not an upload that a file picker can fill with any photo of anybody.
    nin: z
      .string({ error: 'NIN is required' })
      .trim()
      .min(1, 'NIN is required')
      .regex(/^\d{11}$/, 'Enter your 11-digit NIN'),
    selfie: z
      .string({ error: 'Take a live selfie to continue' })
      .trim()
      .min(100, 'Take a live selfie to continue')
      .max(8_000_000, 'That image is too large'),
    password: z
      .string()
      .min(1, 'Password is required')
      .min(8, 'Password must be at least 8 characters'),
    confirmPassword: z.string().min(1, 'Please confirm your password'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export type RiderSignupFormData = z.infer<typeof riderSignupSchema>;

export const partnerSignupSchema = z
  .object({
    businessName: z
      .string()
      .trim()
      .min(1, 'Business name is required')
      .min(2, 'Business name must be at least 2 characters'),
    ownerName: z
      .string()
      .trim()
      .min(1, 'Owner name is required')
      .min(2, 'Owner name must be at least 2 characters'),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .min(1, 'Email address is required')
      .email('Enter a valid email address'),
    phone: z
      .string()
      .trim()
      .min(1, 'Phone number is required')
      .refine((value) => normalizePhone(value) !== null, {
        message: 'Enter a valid Nigerian mobile number, e.g. 08012345678',
      }),
    address: z
      .string()
      .trim()
      .min(1, 'Business address is required')
      .min(5, 'Business address must be at least 5 characters'),
    // The NIN the selfie is matched against. Never stored or logged.
    nin: z
      .string({ error: 'NIN is required' })
      .trim()
      .min(1, 'NIN is required')
      .regex(/^\d{11}$/, 'Enter your 11-digit NIN'),
    // Captured live during signup and matched against the NIN above. A file
    // picker accepted any photo of anybody; the camera cannot.
    selfie: z
      .string({ error: 'Take a live selfie to continue' })
      .trim()
      .min(100, 'Take a live selfie to continue')
      // ~8MB of base64 is generous for a phone camera, bounded so a huge body
      // cannot exhaust memory. Same ceiling as the rider flow.
      .max(8_000_000, 'That image is too large'),
    // Checked against the CAC register at signup. Required because it is the
    // only thing that proves the business exists, and a partner who supplies
    // it later is a partner nobody can approve in the meantime.
    cacNumber: z
      .string({ error: 'CAC registration number is required' })
      .trim()
      .min(1, 'CAC registration number is required')
      .max(20, 'CAC number is too long')
      .regex(/^\d{4,}$/, 'Enter the RC or BN number as digits'),
    openingTime: z.string().trim().min(1, 'Opening time is required'),
    closingTime: z.string().trim().min(1, 'Closing time is required'),
    password: z
      .string()
      .min(1, 'Password is required')
      .min(8, 'Password must be at least 8 characters'),
    confirmPassword: z.string().min(1, 'Please confirm your password'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export type PartnerSignupFormData = z.infer<typeof partnerSignupSchema>;

export const partnerSignupRequestSchema = partnerSignupSchema.extend({
  daysOfOpening: z
    .array(z.string().trim().min(1, 'Opening day is required'))
    .min(1, 'Select at least one day your business is open.'),
});

export function getOperatingDaysError(selectedDays: string[]) {
  return selectedDays.length === 0 ? 'Select at least one day your business is open.' : null;
}
