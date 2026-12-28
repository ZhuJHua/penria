import { type PublicRequest, takeNavigationRequest } from "~/utils/public-request";

/** Loads a public page's data, picking up the request its navigation already started. */
export function usePublicFetch() {
  const requestFetch = useRequestFetch();
  return <T>({ key, url, query }: PublicRequest): Promise<T> =>
    (takeNavigationRequest(key) as Promise<T> | undefined) ??
    (requestFetch(url, { query }) as Promise<T>);
}
