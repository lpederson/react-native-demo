import type { AuthDirectory } from './directory';
import type { ListsServer } from './lists';

export interface Env {
  LISTS: DurableObjectNamespace<ListsServer>;
  DIRECTORY: DurableObjectNamespace<AuthDirectory>;

  /** Secret for keyed hashes of emails, phones, codes. Never change it. */
  PII_PEPPER: string;
  /** Base64 of 32 random bytes: encrypts names and the lists at rest. */
  DATA_KEY: string;
  /** Bearer token for the /admin routes. */
  ADMIN_TOKEN: string;

  RESEND_API_KEY?: string;
  /** Sender for code emails, e.g. "Shoplist <signin@yourdomain.com>". */
  EMAIL_FROM?: string;
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_VERIFY_SERVICE_SID?: string;
  /**
   * "true" lets people sign in and be invited by phone number (needs the
   * Twilio secrets). Anything else, or unset, allows email only.
   */
  PHONE_SIGN_IN?: string;

  /**
   * "true" only in worker/.dev.vars: codes are printed and returned instead
   * of sent. Honoured only for requests to localhost.
   */
  AUTH_DEV_MODE?: string;
}
