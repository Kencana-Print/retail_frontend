import { defineStore } from "pinia";
import { ref, shallowRef, watch } from "vue";
import type { RouteLocationNormalized, RouteLocationNormalizedLoaded } from "vue-router";
import { useAuthStore } from "@/stores/authStore"; // sesuaikan path

export const MAX_TABS = 20;

interface TabMeta {
  title?: string;
  requiresAuth?: boolean;
  noTab?: boolean;
  printLayout?: boolean;
  layout?: string;
}

export interface TabItem {
  id: string; // = route.path
  key: number; // unik per pembukaan tab → pane baru = cache baru
  title: string;
  route: RouteLocationNormalizedLoaded;
}

type RouteLike = Pick<RouteLocationNormalizedLoaded, "meta" | "path" | "params">;

type RouteForId = Pick<RouteLocationNormalized, "path" | "query" | "matched">;

const NON_TAB_LAYOUTS = ["PrintLayout", "AuthLayout"]; // sesuaikan nama layout kamu

// Form = path punya segmen buat/ubah (FORM_PATH) ATAU komponennya bernama *CreateView / *FormView
const FORM_PATH = /(^|\/)(baru|buat|tambah|new|create|ubah|edit|form)(\/|$)/;
const FORM_COMPONENT = /(CreateView|FormView)$/;

const componentName = (component: unknown): string => {
  const c = component as { __name?: string; name?: string };
  return c.__name ?? c.name ?? "";
};

export const isFormRoute = (route: Pick<RouteLocationNormalized, "path" | "matched">): boolean =>
  FORM_PATH.test(route.path.toLowerCase()) ||
  route.matched.some((record) =>
    Object.values(record.components ?? {}).some((c) => FORM_COMPONENT.test(componentName(c)))
  );

// Id tab. Route form yang dokumennya dibedakan lewat query (?nomorKirim=..., ?refSo=...)
// harus punya tab sendiri per dokumen, kalau tidak view lama (KeepAlive) tidak membaca ulang query.
// Route non-form (browse) tetap pakai path saja supaya filter di query tidak membuat tab baru.
export const tabIdOf = (route: RouteForId): string => {
  if (!isFormRoute(route)) return route.path;
  const query = Object.entries(route.query)
    .flatMap(([key, value]) =>
      (Array.isArray(value) ? value : [value]).map((v) => [key, v ?? ""] as const)
    )
    .filter(([, v]) => v !== "")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  return query ? `${route.path}?${query}` : route.path;
};

export const isTabbableRoute = (route: RouteLike): boolean => {
  const meta = route.meta as TabMeta;
  if (!meta.requiresAuth || !meta.title) return false;
  if (meta.noTab || meta.printLayout) return false;
  if (meta.layout && NON_TAB_LAYOUTS.includes(meta.layout)) return false;
  return true;
};

const firstParam = (route: RouteLike): string => {
  for (const value of Object.values(route.params)) {
    const v = Array.isArray(value) ? value[0] : value;
    if (v) return v;
  }
  return "";
};

const buildTitle = (route: RouteLike): string => {
  const base = (route.meta as TabMeta).title ?? route.path;
  const suffix = firstParam(route);
  return suffix ? `${base} (${suffix})` : base;
};

export const useTabsStore = defineStore("tabs", () => {
  // shallowRef + update immutable: route/komponen tidak dibungkus proxy deep
  const tabs = shallowRef<TabItem[]>([]);
  const activeId = ref<string | null>(null);
  const limitHits = ref(0);
  let seq = 0;

  // Tab browse yang datanya mungkin sudah usang (ada form yang baru ditutup/disimpan).
  // Dibuka lagi -> pane dibuat ulang supaya view memuat data baru.
  const staleIds = new Set<string>();

  const canOpen = (to: RouteLike & RouteForId): boolean =>
    !isTabbableRoute(to) ||
    tabs.value.some((t) => t.id === tabIdOf(to)) ||
    tabs.value.length < MAX_TABS;

  const syncFromRoute = (route: RouteLocationNormalizedLoaded): void => {
    if (!isTabbableRoute(route)) {
      activeId.value = null;
      return;
    }
    const id = tabIdOf(route);
    const title = buildTitle(route);
    if (tabs.value.some((t) => t.id === id)) {
      const refresh = staleIds.delete(id);
      if (refresh) seq += 1;
      tabs.value = tabs.value.map((t) =>
        t.id === id ? { ...t, title, route, key: refresh ? seq : t.key } : t
      );
    } else {
      seq += 1;
      tabs.value = [...tabs.value, { id, key: seq, title, route }];
    }
    activeId.value = id;
  };

  // tujuan setelah tab ditutup: tab di bawahnya, kalau tidak ada yang di atasnya
  const neighborTarget = (id: string): string | null => {
    const idx = tabs.value.findIndex((t) => t.id === id);
    if (idx === -1) return null;
    const next = tabs.value[idx + 1] ?? tabs.value[idx - 1];
    return next ? next.route.fullPath : null;
  };

  const closeTab = (id: string): void => {
    tabs.value = tabs.value.filter((t) => t.id !== id);
    staleIds.delete(id);
    if (activeId.value === id) activeId.value = null;
  };

  // Tutup semua tab kecuali yang sedang dibuka (tanpa navigasi)
  const closeOthers = (): void => {
    tabs.value = tabs.value.filter((t) => t.id === activeId.value);
    staleIds.clear();
  };

  const markBrowseStale = (): void => {
    tabs.value.forEach((t) => {
      if (!isFormRoute(t.route)) staleIds.add(t.id);
    });
  };

  // Navigasi yang dipicu dari dalam view (push/replace/back lewat router milik pane)
  let viewNavFrom: string | null = null;
  const noteViewNavigation = (tabId: string): void => {
    viewNavFrom = tabId;
  };
  const dropViewNavigation = (): void => {
    viewNavFrom = null;
  };

  // Form ditinggalkan lewat navigasi view (simpan / batal / kembali):
  // 1. tab browse ditandai usang, jadi dimuat ulang saat dibuka (view di-KeepAlive, tidak fetch ulang sendiri)
  // 2. kalau tujuannya bukan form, tab form ikut hilang. Tab yang masih kotor tidak ditutup
  //    supaya data tidak hilang diam-diam.
  // Harus dipanggil SEBELUM syncFromRoute agar penanda usang terbaca saat tab tujuan diaktifkan.
  const afterFormLeave = (
    from: RouteLocationNormalized,
    to: RouteLocationNormalized,
    isDirty: (id: string) => boolean
  ): void => {
    const initiator = viewNavFrom;
    viewNavFrom = null;
    const fromId = tabIdOf(from);
    if (initiator === null || initiator !== fromId || fromId === tabIdOf(to)) return;
    if (!isFormRoute(from)) return;
    markBrowseStale();
    if (isFormRoute(to)) return;
    // tunggu 1 tick: view biasanya memanggil markAsSaved() tepat setelah push
    setTimeout(() => {
      if (activeId.value === fromId || isDirty(fromId)) return;
      closeTab(fromId);
    }, 0);
  };

  const reset = (): void => {
    tabs.value = [];
    staleIds.clear();
    activeId.value = null;
  };

  const authStore = useAuthStore();
  watch(
    () => authStore.isAuthenticated,
    (ok) => {
      if (!ok) reset();
    }
  );

  return {
    tabs,
    activeId,
    limitHits,
    canOpen,
    syncFromRoute,
    neighborTarget,
    closeTab,
    closeOthers,
    reset,
    noteViewNavigation,
    dropViewNavigation,
    afterFormLeave,
  };
});
