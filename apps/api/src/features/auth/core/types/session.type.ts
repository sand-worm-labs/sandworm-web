import { UserResponse } from "@/features/user/model/http/user.model";

export class Session {
  id: string;
  user: UserResponse;
  hash: string;
  roles?: Record<string, string>[]; 
  // Which of our apps the person signed in through, from their token; missing for the web app
  app?: string;
}