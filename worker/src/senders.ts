/**
 * Sends sign-in codes. Email: we make the code and Resend delivers it.
 * Phone: Twilio Verify makes, sends and checks the code itself.
 */
import type { Env } from './env';

export class SendError extends Error {}

export async function sendEmailCode(
  env: Env,
  to: string,
  code: string,
): Promise<void> {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    throw new SendError('Email sign-in is not set up on the server');
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [to],
      subject: `${code} is your Shoplist sign-in code`,
      text: `Your sign-in code is ${code}. It expires in 10 minutes.\n\nIf you did not ask for it, ignore this email.`,
    }),
  });
  if (!response.ok) {
    console.error('Resend failed', response.status, await response.text());
    throw new SendError('Could not send the email');
  }
}

function twilio(env: Env) {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_VERIFY_SERVICE_SID } =
    env;
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_VERIFY_SERVICE_SID) {
    throw new SendError('Phone sign-in is not set up on the server');
  }
  return (path: string, form: Record<string, string>) =>
    fetch(
      `https://verify.twilio.com/v2/Services/${TWILIO_VERIFY_SERVICE_SID}/${path}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${btoa(
            `${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`,
          )}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams(form),
      },
    );
}

export async function startPhoneVerification(
  env: Env,
  phone: string,
): Promise<void> {
  const response = await twilio(env)('Verifications', {
    To: phone,
    Channel: 'sms',
  });
  if (!response.ok) {
    console.error(
      'Twilio start failed',
      response.status,
      await response.text(),
    );
    throw new SendError('Could not send the text message');
  }
}

export async function checkPhoneVerification(
  env: Env,
  phone: string,
  code: string,
): Promise<boolean> {
  const response = await twilio(env)('VerificationCheck', {
    To: phone,
    Code: code,
  });
  if (response.status === 404) {
    return false; // expired or already used
  }
  if (!response.ok) {
    console.error(
      'Twilio check failed',
      response.status,
      await response.text(),
    );
    throw new SendError('Could not check the code');
  }
  const result = (await response.json()) as { status?: string };
  return result.status === 'approved';
}
