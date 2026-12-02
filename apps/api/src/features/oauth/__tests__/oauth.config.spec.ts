import oauthConfig from '../config/oauth.config';

// OAUTH_APPS decides which apps may sign people in, so a value that is wrong has to stop the API, not leave an app quietly off or too open
const secret = 'a-long-shared-secret-of-32-chars!!';
const app = {
  id: 'stocks',
  name: 'Stocks',
  secrets: [secret],
  redirectUris: ['https://stocks.test/cb'],
};
const read = (value?: string) => {
  if (value === undefined) delete process.env.OAUTH_APPS;
  else process.env.OAUTH_APPS = value;
  return oauthConfig();
};

describe('oauth config', () => {
  afterEach(() => delete process.env.OAUTH_APPS);

  it('has no apps when nothing is set', () => {
    expect(read(undefined)).toEqual({ apps: [] });
  });

  it('reads the apps', () => {
    expect(read(JSON.stringify([app]))).toEqual({ apps: [app] });
  });

  it.each([
    ['a secret that is too short', { ...app, secrets: ['short'] }],
    ['no secret', { ...app, secrets: [] }],
    ['three secrets', { ...app, secrets: [secret, secret, secret] }],
    ['no redirect URL', { ...app, redirectUris: [] }],
    ['a redirect that is not a URL', { ...app, redirectUris: ['stocks'] }],
    ['no name', { ...app, name: '' }],
  ])('stops the API on %s', (_, wrong) => {
    expect(() => read(JSON.stringify([wrong]))).toThrow('OAUTH_APPS is wrong');
  });
});
