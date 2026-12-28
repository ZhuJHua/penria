import {
  isNavigationFailure,
  NavigationFailureType,
  type RouteLocationNormalized,
} from "vue-router";
import { markSupersededNavigation } from "~/utils/page-transition";
import {
  dropNavigationRequest,
  resolvePublicRequest,
  startNavigationRequest,
} from "~/utils/public-request";

/**
 * Loads a page's data alongside its chunks, and holds the navigation until both are ready.
 * The current page stays interactive until the next view is ready to animate in.
 */
export default defineNuxtPlugin({
  name: "navigation-data",
  // Registers its guards before those that start the page transition.
  enforce: "pre",
  setup(nuxtApp) {
    const router = useRouter();
    let latest: RouteLocationNormalized | undefined;
    let ready: Promise<unknown> | undefined;

    router.beforeEach((to, from) => {
      latest = to;
      const request =
        from.matched.length > 0 && to.path !== from.path ? resolvePublicRequest(to) : undefined;
      ready = startNavigationRequest(
        request && nuxtApp.payload.data[request.key] === undefined ? request : undefined,
        ({ url, query }) => $fetch(url, { query }),
      )
        ?.then((data) => {
          if ((data as { hasMath?: boolean }).hasMath) {
            return import("~/components/public/KatexStyles.vue");
          }
        })
        // The page reports the failure when it picks the request up.
        .catch(() => {});
    });

    router.afterEach((to, _from, failure) => {
      // Clicking a link to the current page cancels the pending navigation without running guards.
      if (!isNavigationFailure(failure, NavigationFailureType.duplicated)) return;
      latest = to;
      dropNavigationRequest();
    });

    router.beforeResolve(async (to) => {
      await ready;
      // The router only drops a superseded navigation after every guard has run.
      if (to !== latest) markSupersededNavigation(to);
    });
  },
});
