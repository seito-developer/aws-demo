import type { AuthBackendClient, AuthResult } from "./authBackendClient";

type Method = keyof AuthBackendClient;
type Input<M extends Method> = Parameters<AuthBackendClient[M]>[0];
type Data<M extends Method> = Awaited<ReturnType<AuthBackendClient[M]>> extends AuthResult<infer T> ? T : never;

export type FakeAuthScript = { [M in Method]?: AuthResult<Data<M>> | ((input: Input<M>) => AuthResult<Data<M>>) };

export type FakeAuthBackendClient = AuthBackendClient & { readonly calls: { method: Method; input: unknown }[] };

const OK = { ok: true, status: 200, data: {}, setCookies: [] } as const;

/** Every method returns an empty 200 unless `script` says otherwise. Calls are recorded in `calls`. */
export function createFakeAuthBackendClient(script: FakeAuthScript = {}): FakeAuthBackendClient {
  const calls: { method: Method; input: unknown }[] = [];
  function make<M extends Method>(method: M) {
    return async (input: Input<M>) => {
      calls.push({ method, input });
      const entry = script[method] as AuthResult<Data<M>> | ((i: Input<M>) => AuthResult<Data<M>>) | undefined;
      if (typeof entry === "function") return entry(input);
      return entry ?? (OK as unknown as AuthResult<Data<M>>);
    };
  }
  return {
    calls,
    signUp: make("signUp"),
    signInEmail: make("signInEmail"),
    sendOtp: make("sendOtp"),
    verifyOtp: make("verifyOtp"),
    resendVerificationEmail: make("resendVerificationEmail"),
    signOut: make("signOut"),
    changePassword: make("changePassword"),
    getToken: make("getToken"),
  } as FakeAuthBackendClient;
}
