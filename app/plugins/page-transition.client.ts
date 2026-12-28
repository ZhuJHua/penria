import { morphingPostSlug, resolveMorphingPostSlug } from "~/utils/post-morph";

/** The browser freezes the page while a transition waits for data, so slow loads skip the animation. */
const MAX_FROZEN_MS = 400;

/** Whether the page being left shows the title, so the morph never starts from offscreen. */
function isPostTitleVisible(slug: string): boolean {
  const title = document.querySelector(
    `.penria-post-title, #main a[href="/posts/${encodeURIComponent(slug)}"]`,
  );
  if (!title) return false;
  const { top, bottom } = title.getBoundingClientRect();
  return bottom > 0 && top < window.innerHeight;
}

export default defineNuxtPlugin((nuxtApp) => {
  let skipTimer: ReturnType<typeof setTimeout> | undefined;

  useRouter().beforeEach((to, from) => {
    const slug = resolveMorphingPostSlug(to, from);
    morphingPostSlug.value = slug && isPostTitleVisible(slug) ? slug : null;
  });

  nuxtApp.hook("page:view-transition:start", (transition) => {
    clearTimeout(skipTimer);
    skipTimer = setTimeout(() => transition.skipTransition(), MAX_FROZEN_MS);
  });
  nuxtApp.hook("page:finish", () => clearTimeout(skipTimer));
});
