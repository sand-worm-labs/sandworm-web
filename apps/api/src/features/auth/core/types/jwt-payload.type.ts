export type JwtPayloadType = {
  id: string;
  sub: string;
  // The user's tokenVersion when the token was issued. Missing on old tokens.
  ver?: number;
  // Which of our apps the person signed in through ("Sign in with Sandworm"); missing for the web app
  app?: string;
  iat: number;
  exp: number;
};