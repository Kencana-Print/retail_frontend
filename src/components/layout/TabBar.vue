<script setup lang="ts">
import { computed, ref } from "vue";
import { isNavigationFailure, NavigationFailureType, useRouter } from "vue-router";
import { useDisplay } from "vuetify";
import IconPin from "~icons/tabler/pin";
import IconPinned from "~icons/tabler/pinned";
import IconTrash from "~icons/tabler/trash";
import IconX from "~icons/tabler/x";
import { pageIconFor } from "@/config/pageIcons";
import { useTabsStore, type TabItem } from "@/stores/tabsStore";
import { useUiStore } from "@/stores/uiStore";

const HOME_PATH = "/"; // sesuaikan: halaman tujuan kalau semua tab ditutup
const PIN_KEY = "retail.tabbar.pinned";

const router = useRouter();
const props = withDefaults(defineProps<{ location?: "left" | "right" }>(), { location: "left" });
const tabsStore = useTabsStore();
const uiStore = useUiStore();
const { mdAndUp } = useDisplay();

const readPinned = (): boolean => {
  try {
    return localStorage.getItem(PIN_KEY) === "1";
  } catch {
    return false;
  }
};
const pinned = ref(readPinned());
const togglePin = (): void => {
  pinned.value = !pinned.value;
  try {
    localStorage.setItem(PIN_KEY, pinned.value ? "1" : "0");
  } catch {
    // storage tidak tersedia: abaikan
  }
};

const goTo = async (target: string): Promise<boolean> => {
  const failure = await router.push(target);
  return !failure || isNavigationFailure(failure, NavigationFailureType.duplicated);
};

const openTab = async (tab: TabItem): Promise<void> => {
  if (tab.id !== tabsStore.activeId) await router.push(tab.route.fullPath);
};

// tab aktif: pindah dulu ke tetangga, baru dihapus (kalau pindah gagal/dibatalkan, tab tetap)
const closeNow = async (tab: TabItem): Promise<void> => {
  if (tab.id === tabsStore.activeId) {
    const ok = await goTo(tabsStore.neighborTarget(tab.id) ?? HOME_PATH);
    if (!ok) return;
  }
  tabsStore.closeTab(tab.id);
};

// Tab yang sedang dibuka dipertahankan, jadi tidak ada navigasi
const otherTabs = computed(() => tabsStore.tabs.filter((t) => t.id !== tabsStore.activeId));
const closeOthersLabel = computed(() =>
  tabsStore.activeId ? "Tutup tab lainnya" : "Tutup semua tab"
);

// konfirmasi untuk tab bertipe form
const confirmOpen = ref(false);
const confirmText = ref("");
let confirmAction: (() => Promise<void>) | null = null;

const ask = (text: string, action: () => Promise<void>): void => {
  confirmText.value = text;
  confirmAction = action;
  confirmOpen.value = true;
};

const runConfirmed = async (): Promise<void> => {
  confirmOpen.value = false;
  const action = confirmAction;
  confirmAction = null;
  if (action) await action();
};

const requestClose = (tab: TabItem): void => {
  if (uiStore.isTabDirty(tab.id)) {
    ask(`"${tab.title}" punya perubahan yang belum disimpan. Tutup tab ini?`, () => closeNow(tab));
  } else {
    void closeNow(tab);
  }
};

const requestCloseOthers = (): void => {
  if (otherTabs.value.some((t) => uiStore.isTabDirty(t.id))) {
    ask("Ada tab lain dengan perubahan yang belum disimpan. Tetap tutup?", async () =>
      tabsStore.closeOthers()
    );
  } else {
    tabsStore.closeOthers();
  }
};
</script>

<template>
  <v-navigation-drawer
    v-if="mdAndUp"
    permanent
    :location="props.location"
    :rail="!pinned"
    :expand-on-hover="!pinned"
    :rail-width="48"
    :width="232"
    class="tabbar"
    aria-label="Tab yang sedang dibuka"
  >
    <div class="tabbar__list" role="tablist" aria-orientation="vertical">
      <div
        v-for="tab in tabsStore.tabs"
        :key="tab.key"
        class="tabbar__item"
        :class="{ 'tabbar__item--active': tab.id === tabsStore.activeId }"
        @auxclick.middle.prevent="requestClose(tab)"
      >
        <button
          type="button"
          role="tab"
          class="tabbar__main"
          :aria-selected="tab.id === tabsStore.activeId"
          :title="tab.title"
          @click="openTab(tab)"
        >
          <span class="tabbar__icon"><v-icon :icon="pageIconFor(tab.route.path)" size="18" /></span>
          <span v-if="uiStore.isTabDirty(tab.id)" class="tabbar__dirty" title="Belum disimpan" />
          <span class="tabbar__title">{{ tab.title }}</span>
        </button>
        <button
          type="button"
          class="tabbar__close"
          :aria-label="`Tutup ${tab.title}`"
          @click.stop="requestClose(tab)"
        >
          <IconX />
        </button>
      </div>
    </div>

    <template #append>
      <div class="tabbar__footer">
        <button
          type="button"
          class="tabbar__main"
          :title="pinned ? 'Lepas pin' : 'Pin sidebar'"
          @click="togglePin"
        >
          <span class="tabbar__icon"><component :is="pinned ? IconPinned : IconPin" /></span>
          <span class="tabbar__title">{{ pinned ? "Lepas pin" : "Pin sidebar" }}</span>
        </button>
        <button
          type="button"
          class="tabbar__main"
          :title="closeOthersLabel"
          :disabled="otherTabs.length === 0"
          @click="requestCloseOthers"
        >
          <span class="tabbar__icon"><IconTrash /></span>
          <span class="tabbar__title">{{ closeOthersLabel }}</span>
        </button>
      </div>
    </template>
  </v-navigation-drawer>

  <v-dialog v-model="confirmOpen" max-width="380">
    <v-card>
      <v-card-title>Tutup tab?</v-card-title>
      <v-card-text>{{ confirmText }}</v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="confirmOpen = false">Batal</v-btn>
        <v-btn color="error" variant="flat" @click="runConfirmed">Tutup</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.tabbar__list {
  padding: 4px 0;
}
.tabbar__item {
  position: relative;
  display: flex;
  align-items: center;
  height: 36px;
}
.tabbar__item--active {
  background: rgba(var(--v-theme-primary), 0.12);
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-primary));
}
.tabbar__item--active .tabbar__icon {
  color: rgb(var(--v-theme-primary));
}
.tabbar__item--active .tabbar__title {
  font-weight: 600;
}
.tabbar__main {
  flex: 1;
  min-width: 0;
  height: 36px;
  display: flex;
  align-items: center;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  overflow: hidden;
}
.tabbar__main:hover:not(:disabled) {
  background: rgba(var(--v-theme-on-surface), 0.06);
}
.tabbar__main:disabled {
  opacity: 0.4;
  cursor: default;
}
.tabbar__main:focus-visible,
.tabbar__close:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: -2px;
}
.tabbar__icon {
  position: relative;
  flex: 0 0 48px;
  width: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
}
.tabbar__title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
/* ruang untuk tombol X hanya disisihkan saat X tampil */
.tabbar__item:hover .tabbar__title,
.tabbar__item:focus-within .tabbar__title,
.tabbar__item--active .tabbar__title {
  padding-right: 34px;
}
.tabbar__close {
  position: absolute;
  top: 50%;
  right: 6px;
  transform: translateY(-50%);
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 4px;
  background: none;
  color: inherit;
  cursor: pointer;
  opacity: 0;
}
.tabbar__item:hover .tabbar__close,
.tabbar__item--active .tabbar__close,
.tabbar__close:focus-visible {
  opacity: 0.7;
}
.tabbar__close:hover {
  opacity: 1;
  background: rgba(var(--v-theme-on-surface), 0.12);
}
/* rail menyusut (tidak di-hover): tombol X disembunyikan total */
.tabbar.v-navigation-drawer--rail:not(.v-navigation-drawer--is-hovering) .tabbar__close {
  display: none;
}
.tabbar__dirty {
  position: absolute;
  top: 6px;
  right: 11px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: rgb(var(--v-theme-warning));
}
.tabbar__footer {
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.12);
}
</style>
