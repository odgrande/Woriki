# Sign-in email templates

Apply these once custom email sending (SMTP through Resend, with a verified
domain) is set up, because Supabase only lets you edit templates then.

1. Supabase → Authentication → Emails → **Magic link or OTP**: subject and
   body from `magic-link.html`.
2. Supabase → Authentication → Emails → **Confirm sign up**: subject and body
   from `confirm-signup.html`.

Each email has the 6-digit code (works in any browser) and an "Open sign-in"
button that goes to `/auth/confirm`. That page signs in only when the person
taps **Sign in**, so email scanners and in-app previews cannot use the link up.
