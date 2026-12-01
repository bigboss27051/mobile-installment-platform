import { SetMetadata } from '@nestjs/common';

export const ALLOW_SUPPORT_SESSION_KEY = 'allow_support_session';

/** Marks a handler/controller as allowlisted for SUPER_ADMIN support-session tenant injection. */
export const AllowSupportSession = () =>
  SetMetadata(ALLOW_SUPPORT_SESSION_KEY, true);
