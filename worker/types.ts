import type { Auth, Session } from "./auth";

export type AppEnv = {
  Bindings: Env;
  Variables: {
    auth: Auth;
    user: Session["user"] | null;
    session: Session["session"] | null;
  };
};
