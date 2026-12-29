import { isNavigationFailure, NavigationFailureType } from "vue-router";
import {
  dropNavigationRequest,
  resolvePublicRequest,
  startNavigationRequest,
} from "~/utils/public-request";

/**
 * Loads a page's data alongside its chunks and holds the navigation until both are ready,
 * so the current page stays interactive meanwhile.
 */
export default defineNuxtPlugin({
  enforce: "pre",
  setup(nuxtApp) {
    const router = useRouter();
    let ready: Promise<unknown> | undefined;

    router.beforeEach((to, from) => {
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

    router.afterEach((_to, _from, failure) => {
      // Clicking a link to the current page cancels the pending navigation without running guards.
      if (isNavigationFailure(failure, NavigationFailureType.duplicated)) dropNavigationRequest();
    });

    router.beforeResolve(async () => {
      await ready;
    });
  },
});
