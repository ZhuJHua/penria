import { shallowRef } from "vue";

interface RouteLike {
  path: string;
  params: Record<string, unknown>;
}

/** Slug of the post whose title is shared by both sides of the current page transition. */
export const morphingPostSlug = shallowRef<string | null>(null);

const POST_LIST_PATH = /^\/(?:archives\/?|(?:categories|tags)\/.+)?$/;

function postSlug({ path, params }: RouteLike): string | null {
  return path.startsWith("/posts/") && typeof params.slug === "string" ? params.slug : null;
}

/** Only navigations between a post and a page that lists post titles share a title. */
export function resolveMorphingPostSlug(to: RouteLike, from: RouteLike): string | null {
  if (POST_LIST_PATH.test(from.path)) return postSlug(to);
  if (POST_LIST_PATH.test(to.path)) return postSlug(from);
  return null;
}
