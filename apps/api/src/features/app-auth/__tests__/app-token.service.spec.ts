import {
  Logger,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AppTokenService } from '../app-token.service';

// How one of our own apps signs a person in here with their Dynamic token. Dynamic's check and the token issuing are faked: what is tested is who
// may ask, and that nothing is issued unless the app and the token are both right.
const APP = { clientId: 'stocks', clientSecret: 'a-long-shared-secret' };

function setup(
  config: object = APP,
  signIn: jest.Mock = jest
    .fn()
    .mockResolvedValue({ user: { id: 'user-7' }, roles: [] }),
) {
  const configService = { getOrThrow: () => config } as any;
  const issueTokenPair = jest.fn().mockResolvedValue({
    accessToken: 'access',
    refreshToken: 'refresh',
    accessTokenExpires: new Date(Date.now() + 15 * 60 * 1000),
    refreshTokenExpires: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  });
  const service = new AppTokenService(
    configService,
    { signIn } as any,
    { issueTokenPair } as any,
  );
  return { service, signIn, issueTokenPair };
}

const asked = { ...APP, dynamicToken: 'dynamic-jwt' };

describe('AppTokenService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('signs the person in with their Dynamic token and issues their token pair', async () => {
    const { service, signIn, issueTokenPair } = setup();
    const signedIn = await service.signIn(asked);

    expect(signIn).toHaveBeenCalledWith('dynamic-jwt');
    expect(issueTokenPair).toHaveBeenCalledWith('user-7');
    expect(signedIn).toMatchObject({
      user: { id: 'user-7' },
      accessToken: 'access',
      refreshToken: 'refresh',
    });
  });

  it('is off until an app is set', async () => {
    const { service, signIn } = setup({});
    await expect(service.signIn(asked)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(signIn).not.toHaveBeenCalled();
  });

  it('refuses a wrong secret, a wrong id and an empty one, before looking at the token', async () => {
    const { service, signIn, issueTokenPair } = setup();
    await expect(
      service.signIn({ ...asked, clientSecret: 'wrong' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      service.signIn({ ...asked, clientId: 'someone-else' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      service.signIn({ ...asked, clientSecret: '' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(signIn).not.toHaveBeenCalled();
    expect(issueTokenPair).not.toHaveBeenCalled();
  });

  it("issues nothing when Dynamic's token is refused, and passes the refusal on as the login gives it", async () => {
    const refused = new UnprocessableEntityException({
      errors: { user: 'wrongToken' },
    });
    const { service, issueTokenPair } = setup(
      APP,
      jest.fn().mockRejectedValue(refused),
    );

    await expect(service.signIn(asked)).rejects.toBe(refused);
    expect(issueTokenPair).not.toHaveBeenCalled();
  });

  it('takes a second secret while the first is being changed, and says which one was used', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const { service } = setup({ ...APP, nextClientSecret: 'the-new-secret' });

    await expect(
      service.signIn({ ...asked, clientSecret: 'the-new-secret' }),
    ).resolves.toBeDefined();
    await expect(service.signIn(asked)).resolves.toBeDefined();
    await expect(
      service.signIn({ ...asked, clientSecret: 'wrong' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(log).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('secret=next'),
    );
    expect(log).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('secret=current'),
    );
  });

  it('logs who signed in and every refusal, never the secret or the tokens', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const { service } = setup();

    await service.signIn({ ...asked, ip: '10.0.0.9' });
    await service
      .signIn({ ...asked, clientSecret: 'wrong', ip: '10.0.0.9' })
      .catch(() => undefined);

    expect(log).toHaveBeenCalledWith(
      'App sign-in: app=stocks user=user-7 ip=10.0.0.9 secret=current',
    );
    expect(warn).toHaveBeenCalledWith(
      'App sign-in refused: app=stocks ip=10.0.0.9 reason=credentials',
    );
    const everything = JSON.stringify([...log.mock.calls, ...warn.mock.calls]);
    expect(everything).not.toContain('a-long-shared-secret');
    expect(everything).not.toContain('refresh');
  });

  it('logs a refusal from Dynamic', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const { service } = setup(
      APP,
      jest.fn().mockRejectedValue(new UnprocessableEntityException()),
    );

    await service.signIn({ ...asked, ip: '10.0.0.9' }).catch(() => undefined);

    expect(warn).toHaveBeenCalledWith(
      'App sign-in refused: app=stocks ip=10.0.0.9 reason=dynamic-token',
    );
  });
});
