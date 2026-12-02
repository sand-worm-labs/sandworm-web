export type AppAuthConfig = {
  // The one of our own server-side apps (Sandworm Stocks) that may sign a person in with the Dynamic token they signed in with there, and its
  // secret. Unset means that is off.
  clientId?: string;
  clientSecret?: string;
  // A second secret that works at the same time, so the secret can be changed without a moment when the app is refused: set it here, give it to
  // the app, then move it to `clientSecret` and clear this one.
  nextClientSecret?: string;
};
