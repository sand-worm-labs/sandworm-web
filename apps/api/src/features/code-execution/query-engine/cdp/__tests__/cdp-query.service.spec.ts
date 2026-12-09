import { generateKeyPairSync, verify } from 'node:crypto';
import { CdpQueryService } from '../cdp-query.service';

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString());
const service = (apiKeySecret: string) =>
  new CdpQueryService({} as any, {} as any, { getOrThrow: () => ({ apiKeyId: 'key-1', apiKeySecret }) } as any);

describe('CdpQueryService.token', () => {
  it('signs with an Ed25519 key given as base64 seed + public key', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const { d, x } = privateKey.export({ format: 'jwk' });
    const secret = Buffer.concat([Buffer.from(d!, 'base64url'), Buffer.from(x!, 'base64url')]).toString('base64');

    const [header, payload, signature] = service(secret).token('POST', '/platform/v2/data/query/run').split('.');

    expect(decode(header)).toMatchObject({ alg: 'EdDSA', kid: 'key-1', typ: 'JWT' });
    expect(decode(payload)).toMatchObject({ sub: 'key-1', iss: 'cdp', uris: ['POST api.cdp.coinbase.com/platform/v2/data/query/run'] });
    expect(verify(null, Buffer.from(`${header}.${payload}`), publicKey, Buffer.from(signature, 'base64url'))).toBe(true);
  });

  it('signs with an ES256 PEM key', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const pem = privateKey.export({ format: 'pem', type: 'sec1' }).toString();

    const [header, payload, signature] = service(pem).token('POST', '/platform/v2/data/query/run').split('.');

    expect(decode(header).alg).toBe('ES256');
    expect(
      verify('sha256', Buffer.from(`${header}.${payload}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')),
    ).toBe(true);
  });
});
