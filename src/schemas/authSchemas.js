import { z } from 'zod';
import { isValidPhoneNumber, toE164USPhoneNumber } from '../utils/phone';
import { emailFieldSchema, textField, websiteField } from './fieldSchemas';

// The sign-up forms show no +1, so the message names the country instead.
const contactNumberFieldSchema = z.string().trim()
  .refine(value => isValidPhoneNumber(value), 'Enter a valid US phone number.')
  .transform(toE164USPhoneNumber);

export const loginFormSchema = z.object({
  email: emailFieldSchema,
  password: z.string().min(1, 'Enter your password.'),
});

export const passwordResetRequestSchema = z.object({
  email: emailFieldSchema.max(254).toLowerCase(),
});

export const passwordResetSchema = z.object({
  password: z.string().min(8, 'Use at least 8 characters.').max(128, 'Use no more than 128 characters.'),
  confirmPassword: z.string().min(1, 'Confirm your password.'),
}).refine(value => value.password === value.confirmPassword, {
  message: 'Your passwords do not match.',
  path: ['confirmPassword'],
});

export const signupFormSchema = z.object({
  email: emailFieldSchema.max(254).toLowerCase(),
  password: z.string().min(8, 'Use at least 8 characters.').max(128, 'Use no more than 128 characters.'),
  confirmPassword: z.string().min(1, 'Confirm your password.'),
}).refine(value => value.password === value.confirmPassword, {
  message: 'Your passwords do not match.',
  path: ['confirmPassword'],
});

export const registerFormSchema = z
  .object({
    firstName: textField(80, 'Enter your first name.'),
    lastName: textField(80).default(''),
    email: emailFieldSchema.max(254).toLowerCase(),
    contactNumber: contactNumberFieldSchema,
    companyName: textField(160, 'Enter your company name.'),
    companyWebsite: websiteField(500, true),
    termsAccepted: z.literal(true, { error: 'Accept the registration terms to continue.' }),
  })

export const unifiedSignupSchema = registerFormSchema.extend({
  password: z.string().min(8, 'Use at least 8 characters.').max(128),
  confirmPassword: z.string().min(1, 'Confirm your password.'),
}).refine((value) => value.password === value.confirmPassword, {
  message: 'Your passwords do not match.',
  path: ['confirmPassword'],
})

export const registrationApplicationSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['pending', 'approved', 'rejected']),
  revision: z.number().int().nonnegative(),
  companyName: z.string(),
  email: z.string(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  contactNumber: z.string().optional(),
  companyWebsite: z.string().optional(),
  reason: z.string().optional(),
})

export const onboardingStatusSchema = z.object({
  termsVersion: z.string().min(1),
  application: registrationApplicationSchema.nullable(),
  phase: z.string().optional(),
  recovery: z.enum(['accept_current_terms', 'retry_or_contact_support']).nullable().optional(),
})
