import { createClient, type BackendClient } from "@aws-amplifygen3/backend-client-js";

export type UserDataClient = BackendClient;

/**
 * ユーザーの JWT で Data API を呼ぶクライアント。JWT は Bearer としてそのまま送られ、
 * 所有者と 2 段階認証の確認は RLS が行う（service_role ではない）。リクエストごとに作る。
 */
export function createUserDataClient(
  backendUrl: string,
  publishableKey: string,
  userJwt: string,
): UserDataClient {
  return createClient(backendUrl, publishableKey, { webTokenProvider: () => userJwt });
}
