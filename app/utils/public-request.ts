import type { LocationQuery, RouteLocationNormalized } from "vue-router";

/** Payload key and endpoint of a public page, shared by the page and the navigation that opens it. */
export interface PublicRequest {
  key: string;
  url: string;
  query?: Record<string, string | number>;
}

export function parseHomePage({ page }: LocationQuery): number {
  const value = Number(page);
  return Number.isSafeInteger(value) && value > 1 ? value : 1;
}

export function parseMomentsQuery({ tag, page }: LocationQuery): Record<string, string> {
  const query: Record<string, string> = {};
  if (typeof tag === "string" && tag) query.tag = tag;
  if (typeof page === "string" && page) query.page = page;
  return query;
}

export const homeRequest = (page: number): PublicRequest => ({
  key: `public-home-${page}`,
  url: "/api/public/home",
  query: page > 1 ? { page } : undefined,
});

export const archivesRequest: PublicRequest = {
  key: "public-archives",
  url: "/api/public/archives",
};

export const momentsRequest = (query: Record<string, string>): PublicRequest => ({
  key: `public-moments-${query.tag ?? ""}-${query.page ?? "1"}`,
  url: "/api/public/moments",
  query,
});

const slugRequest = (kind: string, path: string) => (slug: string) => ({
  key: `public-${kind}-${slug}`,
  url: `/api/public/${path}/${encodeURIComponent(slug)}`,
});

export const postRequest = slugRequest("post", "posts");
export const pageRequest = slugRequest("page", "pages");
export const tagRequest = slugRequest("tag", "tags");
export const categoryRequest = slugRequest("category", "categories");

export function resolvePublicRequest({
  name,
  params,
  query,
}: Pick<RouteLocationNormalized, "name" | "params" | "query">): PublicRequest | undefined {
  const slug = "slug" in params ? String(params.slug) : "";
  switch (name) {
    case "index":
      return homeRequest(parseHomePage(query));
    case "archives":
      return archivesRequest;
    case "moments":
      return momentsRequest(parseMomentsQuery(query));
    case "posts-slug":
      // Previews share the post's key but must never reuse its response.
      return query.preview ? undefined : postRequest(slug);
    case "slug":
      return query.preview ? undefined : pageRequest(slug);
    case "tags-slug":
      return tagRequest(slug);
    case "categories-slug":
      return categoryRequest(slug);
  }
}

let navigation: { key: string; data: Promise<unknown> } | undefined;

/** Starts the request of the page being opened, or joins it when the same link is clicked again. */
export function startNavigationRequest(
  request: PublicRequest | undefined,
  fetcher: (request: PublicRequest) => Promise<unknown>,
): Promise<unknown> | undefined {
  if (request?.key !== navigation?.key) {
    navigation = request && { key: request.key, data: fetcher(request) };
  }
  return navigation?.data;
}

/** Forgets a request whose page will not open, so a later click starts afresh. */
export function dropNavigationRequest() {
  navigation = undefined;
}

/** Hands the response, or its failure, to the opened page once; later refreshes hit the network. */
export function takeNavigationRequest(key: string): Promise<unknown> | undefined {
  if (navigation?.key !== key) return undefined;
  const { data } = navigation;
  navigation = undefined;
  return data;
}
