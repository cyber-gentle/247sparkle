import { z } from 'zod';
import { normalizePhone } from '@/lib/identity';

export const customerSignupSchema = z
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

export type CustomerSignupFormData = z.infer<typeof customerSignupSchema>;
