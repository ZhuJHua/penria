import type { InjectionKey } from "vue";

export const OPEN_SEARCH_KEY: InjectionKey<() => void> = Symbol("penria:open-search");
