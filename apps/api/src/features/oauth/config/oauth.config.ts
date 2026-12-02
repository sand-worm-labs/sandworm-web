import { registerAs } from '@nestjs/config';
import { z } from 'zod';
import { OauthConfig } from './oauth-config.type';

const appsSchema = z.array(
  z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    secrets: z.array(z.string().min(32)).min(1).max(2),
    redirectUris: z.array(z.url()).min(1),
  }),
);

// OAUTH_APPS is a JSON list; a value that is set but wrong stops the API with what is wrong, instead of leaving an app quietly off
export default registerAs<OauthConfig>('oauth', () => {
  const raw = process.env.OAUTH_APPS;
  if (!raw) return { apps: [] };

  const parsed = appsSchema.safeParse(JSON.parse(raw));
  if (!parsed.success)
    throw new Error(`OAUTH_APPS is wrong: ${z.prettifyError(parsed.error)}`);
  return { apps: parsed.data };
});
