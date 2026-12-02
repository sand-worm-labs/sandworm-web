export type OauthApp = {
  id: string;
  // Shown on the consent page
  name: string;
  // One or two. Two at once lets a secret be changed without a gap: add the new one, give it to the app, then drop the old one.
  secrets: string[];
  // The only places the app can be sent back to
  redirectUris: string[];
};

export type OauthConfig = {
  // Our own server-side apps (Sandworm Stocks, and any other we add) that sign a person in here with "Sign in with Sandworm". Empty means none.
  apps: OauthApp[];
};
