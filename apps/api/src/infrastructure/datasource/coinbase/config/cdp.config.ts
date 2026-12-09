import { registerAs } from '@nestjs/config';
import { CdpConfig } from './cdp-config.type';

// Like trino.config: unset CDP_* must not crash the API at boot; the source
// just shows offline and a query fails in its block.
export default registerAs<CdpConfig>('cdp', () => ({
  apiKeyId: process.env.CDP_API_KEY_ID ?? '',
  // An ES256 secret is a PEM, often stored with escaped newlines.
  apiKeySecret: (process.env.CDP_API_KEY_SECRET ?? '').replace(/\\n/g, '\n'),
}));
