// Server-side only. This is the ONLY place that builds a service_role client (RLS bypass).
// Never import it from a client component.
import { createClient, type AwsCredentialsProvider, type BackendClient } from "@aws-amplifygen3/backend-client-js";
import { defaultChainCredentialsProvider } from "@aws-amplifygen3/auth-js/server";

export type ServerAdmin = BackendClient;

export type ServerAdminOptions = {
  /** Test seam. Default: the ambient AWS credential chain (ignored by a local backend). */
  awsCredentialsProvider?: AwsCredentialsProvider;
};

/**
 * Data API client signed with SigV4, which the backend treats as service_role.
 * `backendUrl` must be the backend's own endpoint with no path (a signature covers the path).
 * The default provider is resolved lazily so building the client needs no AWS credentials.
 */
export function createServerAdmin(backendUrl: string, options: ServerAdminOptions = {}): ServerAdmin {
  if (typeof window !== "undefined") {
    throw new Error("lib/serverAdmin must only be used on the server");
  }
  const awsCredentialsProvider: AwsCredentialsProvider =
    options.awsCredentialsProvider ?? (() => defaultChainCredentialsProvider("createServerAdmin")());
  return createClient(backendUrl, { awsCredentialsProvider });
}
