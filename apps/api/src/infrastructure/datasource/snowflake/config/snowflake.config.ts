import { registerAs } from '@nestjs/config';
import { SnowflakeConfig } from './snowflake-config.type';

// Like cdp.config: unset SNOWFLAKE_* must not crash the API at boot; the source
// just shows offline and a query fails in its block.
export default registerAs<SnowflakeConfig>('snowflake', () => ({
  account: process.env.SNOWFLAKE_ACCOUNT ?? '',
  user: process.env.SNOWFLAKE_USER ?? '',
  // An unencrypted PKCS#8 PEM (rsa_key.p8), often stored with escaped newlines.
  privateKey: (process.env.SNOWFLAKE_PRIVATE_KEY ?? '').replace(/\\n/g, '\n'),
  warehouse: process.env.SNOWFLAKE_WAREHOUSE ?? '',
  database: process.env.SNOWFLAKE_DATABASE ?? '',
  schema: process.env.SNOWFLAKE_SCHEMA ?? '',
  role: process.env.SNOWFLAKE_ROLE ?? '',
}));
