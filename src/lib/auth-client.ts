import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { createAuthClient } from "better-auth/client";
import { multiSessionClient } from "better-auth/client/plugins";

import { fromExternalStore } from "./external-store";

// better-auth/solid を使わないのは、Solid 1 の solid-js/store を import していて、Solid 2 では読み込めないため
export const authClient = createAuthClient({
  plugins: [multiSessionClient(), oauthProviderClient()],
});

type SessionState = ReturnType<typeof authClient.useSession.get>;

const PENDING: SessionState = {
  data: null,
  error: null,
  isPending: true,
  isRefetching: false,
  refetch: async () => {},
};

export function useSessionState() {
  return fromExternalStore(
    (onChange) => authClient.useSession.subscribe(onChange),
    () => authClient.useSession.get(),
    PENDING,
  );
}

export async function startGoogleLogin(): Promise<void> {
  const { error } = await authClient.signIn.social({ provider: "google", callbackURL: "/board" });
  if (error) throw error;
}
