<script setup lang="ts">
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from "vue";
import axios from "axios";
import api from "@/services/api";
import { useToast } from "vue-toastification";
import { useUiStore } from "@/stores/uiStore";
import PageLayout from "@/components/PageLayout.vue";

interface KatalogItem {
  kode: string;
  nama: string;
  gambar_url: string | null;
  urutan: number;
  jenis_kain: string;
  lengan: string;
  jumlah_gambar: number;
}

interface GallerySlot {
  index: number;
  url: string | null;
}

interface GalleryImage {
  img_index: number;
  img_url: string;
}

interface UploadResponse {
  imageUrl: string;
}

interface ApiErrorBody {
  message?: string;
}

type StatusFilter = "ALL" | "HAS" | "NONE";

const MAX_SLOT = 6;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // batas server (uploadMiddleware)
const MAX_EDGE = 1600; // server tetap memotong ke 500x500, 1600px sudah lebih dari cukup
const ACCEPT_TYPES = ["image/jpeg", "image/png", "image/webp"];
const ACCEPT_ATTR = ACCEPT_TYPES.join(",");

const toast = useToast();
const uiStore = useUiStore();

// --- STATE DAFTAR ---
const items = ref<KatalogItem[]>([]);
const originalUrutanMap = ref<Record<string, number>>({});
const search = ref("");
const isLoading = ref(false);
const isSaving = ref(false);
const isDirty = ref(false);
const page = ref(1);
const itemsPerPage = ref(100);
const statusFilter = ref<StatusFilter>("ALL");
const selectedKategori = ref("ALL");
const selectedLengan = ref("ALL");

// --- STATE GALERI ---
const isGalleryVisible = ref(false);
const selectedKode = ref<string | null>(null);
const gallerySlots = ref<GallerySlot[]>([]);
const isGalleryLoading = ref(false);
const busySlot = ref<number | null>(null);
const isSwapping = ref(false);
const dragSlot = ref<number | null>(null);
const pendingSlot = ref<number | null>(null);
const slotFileInput = ref<HTMLInputElement | null>(null);
const multiFileInput = ref<HTMLInputElement | null>(null);

const dialogConfirmDelete = reactive({
  show: false,
  index: null as number | null,
});

const headers = [
  { title: "Foto", key: "gambar_url", width: 84, sortable: false },
  { title: "Kode", key: "kode", width: 190 },
  { title: "Nama Barang", key: "nama" },
  { title: "Urutan", key: "urutan", width: 120, align: "center" as const },
  { title: "Aksi", key: "actions", width: 140, sortable: false, align: "center" as const },
];

// --- HELPER ---
const errorMessage = (e: unknown, fallback: string): string => {
  if (axios.isAxiosError<ApiErrorBody>(e)) return e.response?.data?.message ?? fallback;
  if (e instanceof Error) return e.message;
  return fallback;
};

const fotoCount = (item: KatalogItem): number =>
  Math.max(Number(item.jumlah_gambar) || 0, item.gambar_url ? 1 : 0);

const isChanged = (item: KatalogItem): boolean =>
  Number(item.urutan) !== originalUrutanMap.value[item.kode];

// --- DATA TURUNAN ---
const filteredItems = computed(() => {
  let result = items.value;

  if (statusFilter.value === "HAS") result = result.filter((i) => !!i.gambar_url);
  if (statusFilter.value === "NONE") result = result.filter((i) => !i.gambar_url);

  if (selectedKategori.value !== "ALL") {
    result = result.filter((i) => i.jenis_kain === selectedKategori.value);
  }
  if (selectedLengan.value !== "ALL") {
    result = result.filter((i) => i.lengan === selectedLengan.value);
  }
  if (search.value) {
    const q = search.value.toLowerCase();
    result = result.filter(
      (i) => i.kode.toLowerCase().includes(q) || i.nama.toLowerCase().includes(q)
    );
  }
  return result;
});

const totalItems = computed(() => items.value.length);
const withImage = computed(() => items.value.filter((i) => !!i.gambar_url).length);
const withoutImage = computed(() => items.value.filter((i) => !i.gambar_url).length);
const changedCount = computed(() => items.value.filter(isChanged).length);

const kategoriList = computed(() => {
  const set = new Set(items.value.map((i) => i.jenis_kain));
  return ["ALL", ...Array.from(set).sort()];
});

const lenganList = computed(() => {
  const set = new Set(items.value.map((i) => i.lengan));
  return ["ALL", ...Array.from(set).sort()];
});

const hasActiveFilter = computed(
  () =>
    statusFilter.value !== "ALL" ||
    selectedKategori.value !== "ALL" ||
    selectedLengan.value !== "ALL" ||
    search.value !== ""
);

const selectedItem = computed(() => items.value.find((i) => i.kode === selectedKode.value) ?? null);

const filledCount = computed(() => gallerySlots.value.filter((s) => !!s.url).length);

// Foto utama = slot terisi dengan nomor terkecil (sama dengan aturan di server)
const primaryIndex = computed(() => gallerySlots.value.find((s) => !!s.url)?.index ?? null);

const galleryPosition = computed(() =>
  filteredItems.value.findIndex((i) => i.kode === selectedKode.value)
);

const resetFilters = (): void => {
  statusFilter.value = "ALL";
  selectedKategori.value = "ALL";
  selectedLengan.value = "ALL";
  search.value = "";
};

watch([statusFilter, selectedKategori, selectedLengan, search], () => {
  page.value = 1;
});

// Tab tidak boleh ditutup diam-diam saat urutan belum disimpan
watch(isDirty, (value) => uiStore.setUnsavedChanges(value));
onBeforeUnmount(() => uiStore.setUnsavedChanges(false));

// --- DAFTAR & URUTAN ---
const fetchKatalog = async (): Promise<void> => {
  isLoading.value = true;
  try {
    const response = await api.get<KatalogItem[]>("/katalog/list");
    items.value = response.data;
    originalUrutanMap.value = {};
    response.data.forEach((item) => {
      originalUrutanMap.value[item.kode] = item.urutan;
    });
    isDirty.value = false;
  } catch (e) {
    toast.error(errorMessage(e, "Gagal memuat daftar katalog."));
  } finally {
    isLoading.value = false;
  }
};

const onUrutanChange = (): void => {
  isDirty.value = items.value.some(isChanged);
};

const saveUrutan = async (): Promise<void> => {
  const changedItems = items.value.filter(isChanged);
  if (changedItems.length === 0) {
    toast.info("Tidak ada perubahan urutan yang perlu disimpan.");
    isDirty.value = false;
    return;
  }

  isSaving.value = true;
  try {
    const payload = changedItems.map((item) => ({
      kode: item.kode,
      urutan: Math.max(1, Math.floor(Number(item.urutan))) || 9999,
    }));
    await api.put("/katalog/update-urutan", { urutanList: payload });
    toast.success(`${payload.length} urutan berhasil disimpan.`);
    isDirty.value = false;
    await fetchKatalog();
  } catch (e) {
    toast.error(errorMessage(e, "Gagal menyimpan urutan."));
  } finally {
    isSaving.value = false;
  }
};

// --- GALERI ---
// Samakan kolom foto & jumlah di tabel dengan isi slot, tanpa memuat ulang 800 baris.
const syncItemFromSlots = (): void => {
  const item = selectedItem.value;
  if (!item) return;
  const filled = gallerySlots.value.filter((s) => !!s.url);
  item.gambar_url = filled.length > 0 ? filled[0].url : null;
  item.jumlah_gambar = filled.length;
};

const setSlotUrl = (index: number, url: string | null): void => {
  const slot = gallerySlots.value.find((s) => s.index === index);
  if (slot) slot.url = url;
  syncItemFromSlots();
};

const openGalleryManager = async (item: KatalogItem): Promise<void> => {
  selectedKode.value = item.kode;
  gallerySlots.value = Array.from({ length: MAX_SLOT }, (_, i) => ({ index: i + 1, url: null }));
  isGalleryVisible.value = true;
  isGalleryLoading.value = true;

  try {
    const res = await api.get<GalleryImage[]>(`/katalog/gallery/${item.kode}`);
    res.data.forEach((img) => {
      const slot = gallerySlots.value.find((s) => s.index === img.img_index);
      if (slot) slot.url = img.img_url;
    });
  } catch (e) {
    toast.error(errorMessage(e, "Gagal memuat galeri."));
  } finally {
    isGalleryLoading.value = false;
  }
};

const openAdjacent = (offset: number): void => {
  const target = filteredItems.value[galleryPosition.value + offset];
  if (target && busySlot.value === null) openGalleryManager(target);
};

// Kompres di browser: foto HP (3-8 MB) otomatis jadi < 2 MB sebelum dikirim.
const toJpegBlob = (canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> =>
  new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));

const prepareImage = async (file: File): Promise<File> => {
  if (!ACCEPT_TYPES.includes(file.type)) {
    throw new Error("Format harus JPG, PNG, atau WEBP.");
  }

  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = window.document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);

    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Browser tidak mendukung pemrosesan gambar.");
    ctx.fillStyle = "#ffffff"; // PNG transparan jadi latar putih
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    for (const quality of [0.88, 0.75, 0.6]) {
      const blob = await toJpegBlob(canvas, quality);
      if (blob && blob.size <= MAX_UPLOAD_BYTES) {
        const baseName = file.name.replace(/\.[^.]+$/, "") || "foto";
        return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
      }
    }
    throw new Error("Gambar terlalu besar dan tidak bisa dikompres di bawah 2 MB.");
  } finally {
    bitmap.close();
  }
};

const uploadToSlot = async (file: File, index: number): Promise<boolean> => {
  const item = selectedItem.value;
  if (!item) return false;

  busySlot.value = index;
  try {
    const prepared = await prepareImage(file);
    const formData = new FormData();
    formData.append("image", prepared);
    formData.append("index", String(index));

    const res = await api.post<UploadResponse>(`/katalog/upload/${item.kode}`, formData);
    setSlotUrl(index, res.data.imageUrl);
    return true;
  } catch (e) {
    toast.error(`Slot ${index}: ${errorMessage(e, "Gagal upload gambar.")}`);
    return false;
  } finally {
    busySlot.value = null;
  }
};

const pickFile = (index: number): void => {
  if (busySlot.value !== null) return;
  pendingSlot.value = index;
  slotFileInput.value?.click();
};

const onSlotFileChange = async (event: Event): Promise<void> => {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  const index = pendingSlot.value;
  target.value = "";
  pendingSlot.value = null;
  if (!file || index === null) return;

  const hadImage = !!gallerySlots.value.find((s) => s.index === index)?.url;
  if (await uploadToSlot(file, index)) {
    toast.success(hadImage ? `Foto slot ${index} diganti.` : `Foto slot ${index} ditambahkan.`);
  }
};

const onDrop = async (event: DragEvent, index: number): Promise<void> => {
  dragSlot.value = null;
  const file = event.dataTransfer?.files?.[0];
  if (!file || busySlot.value !== null) return;
  if (await uploadToSlot(file, index)) toast.success(`Foto slot ${index} tersimpan.`);
};

const triggerMultiUpload = (): void => {
  if (busySlot.value !== null) return;
  multiFileInput.value?.click();
};

const handleMultiUpload = async (event: Event): Promise<void> => {
  const target = event.target as HTMLInputElement;
  const files = target.files ? Array.from(target.files) : [];
  target.value = "";
  if (files.length === 0) return;

  const emptySlots = gallerySlots.value.filter((s) => !s.url);
  if (emptySlots.length === 0) {
    toast.warning("Semua slot sudah terisi. Hapus atau ganti foto yang ada.");
    return;
  }
  if (files.length > emptySlots.length) {
    toast.warning(`Hanya ${emptySlots.length} slot kosong. Sisa file diabaikan.`);
  }

  const queue = files.slice(0, emptySlots.length);
  let success = 0;
  for (let i = 0; i < queue.length; i++) {
    if (await uploadToSlot(queue[i], emptySlots[i].index)) success++;
  }
  if (success > 0) toast.success(`${success} foto berhasil diupload.`);
};

const promptDelete = (index: number): void => {
  dialogConfirmDelete.index = index;
  dialogConfirmDelete.show = true;
};

const executeDelete = async (): Promise<void> => {
  const index = dialogConfirmDelete.index;
  const item = selectedItem.value;
  dialogConfirmDelete.show = false;
  if (!item || index === null) return;

  busySlot.value = index;
  try {
    await api.delete(`/katalog/gallery/${item.kode}/${index}`);
    setSlotUrl(index, null);
    toast.success(`Foto slot ${index} dihapus.`);
  } catch (e) {
    toast.error(errorMessage(e, "Gagal menghapus gambar."));
  } finally {
    busySlot.value = null;
  }
};

const swapSlot = async (indexA: number, indexB: number): Promise<void> => {
  const item = selectedItem.value;
  if (!item || isSwapping.value || busySlot.value !== null) return;
  if (indexB < 1 || indexB > MAX_SLOT) return;

  const slotA = gallerySlots.value.find((s) => s.index === indexA);
  const slotB = gallerySlots.value.find((s) => s.index === indexB);
  if (!slotA || !slotB || (!slotA.url && !slotB.url)) return;

  // Tukar dulu di layar supaya terasa instan, batalkan jika server menolak
  const urlA = slotA.url;
  slotA.url = slotB.url;
  slotB.url = urlA;
  syncItemFromSlots();

  isSwapping.value = true;
  try {
    await api.put(`/katalog/gallery/swap/${item.kode}/${indexA}/${indexB}`);
  } catch (e) {
    slotB.url = slotA.url;
    slotA.url = urlA;
    syncItemFromSlots();
    toast.error(errorMessage(e, "Gagal menukar urutan gambar."));
  } finally {
    isSwapping.value = false;
  }
};

onMounted(fetchKatalog);
</script>

<template>
  <PageLayout
    title="Admin Katalog"
    subtitle="Atur foto dan urutan tampil di Katalog dan Cek Stok publik"
    icon="mdi-image-multiple-outline"
    menu-id="256"
    desktop-mode
  >
    <template #header-actions>
      <v-btn
        size="small"
        variant="text"
        prepend-icon="mdi-refresh"
        :loading="isLoading"
        :disabled="isSaving"
        @click="fetchKatalog"
      >
        Muat ulang
      </v-btn>
      <v-btn
        color="primary"
        size="small"
        variant="flat"
        prepend-icon="mdi-content-save-outline"
        :loading="isSaving"
        :disabled="!isDirty"
        @click="saveUrutan"
      >
        {{ isDirty ? `Simpan ${changedCount} urutan` : "Simpan urutan" }}
      </v-btn>
    </template>

    <div class="katalog-layout">
      <!-- RINGKASAN + FILTER -->
      <div class="kt-toolbar">
        <div class="kt-tiles" role="group" aria-label="Filter status foto">
          <button
            type="button"
            class="kt-tile"
            :class="{ 'kt-tile--active': statusFilter === 'ALL' }"
            :aria-pressed="statusFilter === 'ALL'"
            @click="statusFilter = 'ALL'"
          >
            <v-icon size="18">mdi-shape-outline</v-icon>
            <span class="kt-tile__num">{{ totalItems.toLocaleString("id-ID") }}</span>
            <span class="kt-tile__label">Semua barang</span>
          </button>
          <button
            type="button"
            class="kt-tile"
            :class="{ 'kt-tile--active': statusFilter === 'HAS' }"
            :aria-pressed="statusFilter === 'HAS'"
            @click="statusFilter = 'HAS'"
          >
            <v-icon size="18">mdi-image-check-outline</v-icon>
            <span class="kt-tile__num">{{ withImage.toLocaleString("id-ID") }}</span>
            <span class="kt-tile__label">Sudah ada foto</span>
          </button>
          <button
            type="button"
            class="kt-tile kt-tile--warn"
            :class="{ 'kt-tile--active': statusFilter === 'NONE' }"
            :aria-pressed="statusFilter === 'NONE'"
            @click="statusFilter = 'NONE'"
          >
            <v-icon size="18">mdi-image-off-outline</v-icon>
            <span class="kt-tile__num">{{ withoutImage.toLocaleString("id-ID") }}</span>
            <span class="kt-tile__label">Belum ada foto</span>
          </button>
        </div>

        <v-spacer />

        <div class="kt-filters">
          <v-select
            v-model="selectedLengan"
            :items="lenganList"
            density="compact"
            variant="outlined"
            hide-details
            bg-color="white"
            class="kt-select"
            label="Lengan"
            style="width: 130px"
          />
          <v-select
            v-model="selectedKategori"
            :items="kategoriList"
            density="compact"
            variant="outlined"
            hide-details
            bg-color="white"
            class="kt-select"
            label="Jenis kain"
            style="width: 160px"
          />
          <label class="kt-search">
            <v-icon size="16" color="grey-darken-1">mdi-magnify</v-icon>
            <input v-model="search" placeholder="Cari kode atau nama barang" />
            <button
              v-if="search"
              type="button"
              class="kt-search__clear"
              aria-label="Hapus pencarian"
              @click="search = ''"
            >
              <v-icon size="14">mdi-close</v-icon>
            </button>
          </label>
        </div>
      </div>

      <p class="kt-hint">
        <v-icon size="14">mdi-sort-numeric-ascending</v-icon>
        Urutan kecil tampil lebih dulu. Klik foto atau tombol Kelola Foto untuk mengubah galeri
        (maksimal {{ MAX_SLOT }} foto per barang).
      </p>

      <!-- TABEL -->
      <div class="table-container">
        <v-skeleton-loader
          v-if="isLoading && items.length === 0"
          type="table-row@10"
          class="kt-skeleton"
        />
        <v-data-table
          v-else
          v-model:page="page"
          v-model:items-per-page="itemsPerPage"
          :headers="headers"
          :items="filteredItems"
          :loading="isLoading"
          :row-props="(row) => ({ class: isChanged(row.item as KatalogItem) ? 'row-changed' : '' })"
          class="katalog-table"
          density="compact"
          fixed-header
          height="100%"
        >
          <template #[`item.gambar_url`]="{ item }">
            <button
              type="button"
              class="kt-thumb"
              :title="`Kelola foto ${item.kode}`"
              @click="openGalleryManager(item as KatalogItem)"
            >
              <v-img
                v-if="item.gambar_url"
                :src="item.gambar_url"
                width="52"
                height="52"
                cover
                class="kt-thumb__img"
              >
                <template #error>
                  <span class="kt-thumb__empty">
                    <v-icon size="18" color="grey">mdi-image-broken-variant</v-icon>
                  </span>
                </template>
              </v-img>
              <span v-else class="kt-thumb__empty">
                <v-icon size="18" color="grey">mdi-image-plus-outline</v-icon>
              </span>
              <span
                class="kt-thumb__count"
                :class="{ 'kt-thumb__count--zero': fotoCount(item as KatalogItem) === 0 }"
              >
                {{ fotoCount(item as KatalogItem) }}/{{ MAX_SLOT }}
              </span>
            </button>
          </template>

          <template #[`item.kode`]="{ item }">
            <span class="kode-text">{{ item.kode }}</span>
          </template>

          <template #[`item.nama`]="{ item }">
            <span class="nama-text">{{ item.nama }}</span>
          </template>

          <template #[`item.urutan`]="{ item }">
            <div class="urutan-cell">
              <input
                v-model.number="item.urutan"
                type="number"
                min="1"
                class="urutan-input"
                :class="{ 'urutan-default': item.urutan >= 9999 }"
                :aria-label="`Urutan ${item.kode}`"
                @input="onUrutanChange"
              />
            </div>
          </template>

          <template #[`item.actions`]="{ item }">
            <v-btn
              size="x-small"
              color="primary"
              variant="outlined"
              prepend-icon="mdi-image-edit-outline"
              class="text-none"
              @click="openGalleryManager(item as KatalogItem)"
            >
              Kelola Foto
            </v-btn>
          </template>

          <template #no-data>
            <div class="kt-empty">
              <v-icon size="36" color="grey-lighten-1">mdi-image-search-outline</v-icon>
              <p>Tidak ada barang yang cocok dengan filter.</p>
              <v-btn v-if="hasActiveFilter" size="small" variant="tonal" @click="resetFilters">
                Reset filter
              </v-btn>
            </div>
          </template>

          <template #bottom="{ pageCount }">
            <div class="table-footer">
              <div class="footer-left">
                <span class="footer-meta">Tampilkan</span>
                <select v-model.number="itemsPerPage" class="footer-select">
                  <option :value="50">50</option>
                  <option :value="100">100</option>
                  <option :value="200">200</option>
                  <option :value="-1">Semua</option>
                </select>
                <span class="footer-meta">baris</span>
              </div>

              <div class="footer-pages">
                <button
                  class="fp-btn"
                  :disabled="page === 1"
                  aria-label="Halaman pertama"
                  @click="page = 1"
                >
                  <v-icon size="14">mdi-page-first</v-icon>
                </button>
                <button
                  class="fp-btn"
                  :disabled="page === 1"
                  aria-label="Halaman sebelumnya"
                  @click="page--"
                >
                  <v-icon size="14">mdi-chevron-left</v-icon>
                </button>
                <span class="fp-info">Hal. {{ page }} / {{ pageCount }}</span>
                <button
                  class="fp-btn"
                  :disabled="page >= pageCount"
                  aria-label="Halaman berikutnya"
                  @click="page++"
                >
                  <v-icon size="14">mdi-chevron-right</v-icon>
                </button>
                <button
                  class="fp-btn"
                  :disabled="page >= pageCount"
                  aria-label="Halaman terakhir"
                  @click="page = pageCount"
                >
                  <v-icon size="14">mdi-page-last</v-icon>
                </button>
              </div>

              <div class="footer-right">
                <span class="footer-meta">
                  <strong>{{ filteredItems.length.toLocaleString("id-ID") }}</strong> barang
                </span>
              </div>
            </div>
          </template>
        </v-data-table>
      </div>
    </div>
  </PageLayout>

  <!-- DIALOG GALERI -->
  <v-dialog v-model="isGalleryVisible" max-width="780px" scrollable>
    <v-card class="kg-dialog">
      <div class="kg-head">
        <div class="kg-head__title">
          <span class="kg-head__kode">{{ selectedItem?.kode }}</span>
          <span class="kg-head__nama">{{ selectedItem?.nama }}</span>
        </div>
        <span class="kg-head__count">{{ filledCount }}/{{ MAX_SLOT }} foto</span>

        <div class="kg-head__nav">
          <v-btn
            icon="mdi-chevron-left"
            size="small"
            variant="text"
            color="white"
            title="Barang sebelumnya"
            :disabled="galleryPosition <= 0 || busySlot !== null"
            @click="openAdjacent(-1)"
          />
          <span class="kg-head__pos"> {{ galleryPosition + 1 }} / {{ filteredItems.length }} </span>
          <v-btn
            icon="mdi-chevron-right"
            size="small"
            variant="text"
            color="white"
            title="Barang berikutnya"
            :disabled="
              galleryPosition < 0 ||
              galleryPosition >= filteredItems.length - 1 ||
              busySlot !== null
            "
            @click="openAdjacent(1)"
          />
        </div>

        <v-btn
          icon="mdi-close"
          size="small"
          variant="text"
          color="white"
          title="Tutup"
          @click="isGalleryVisible = false"
        />
      </div>

      <v-card-text class="kg-body">
        <div class="kg-actions">
          <v-btn
            size="small"
            color="primary"
            variant="flat"
            prepend-icon="mdi-image-multiple-outline"
            class="text-none"
            :disabled="busySlot !== null || filledCount >= MAX_SLOT"
            @click="triggerMultiUpload"
          >
            Upload beberapa foto
          </v-btn>
          <span class="kg-actions__hint">
            Foto otomatis dikompres dan dipotong persegi. Tarik file langsung ke kotak untuk mengisi
            atau mengganti.
          </span>
        </div>

        <div class="kg-grid">
          <div
            v-for="slot in gallerySlots"
            :key="slot.index"
            class="kg-slot"
            :class="{
              'kg-slot--filled': !!slot.url,
              'kg-slot--drag': dragSlot === slot.index,
            }"
            @dragover.prevent="dragSlot = slot.index"
            @dragleave="dragSlot = null"
            @drop.prevent="onDrop($event, slot.index)"
          >
            <div class="kg-slot__media">
              <v-skeleton-loader v-if="isGalleryLoading" type="image" class="kg-slot__skeleton" />
              <template v-else>
                <img
                  v-if="slot.url"
                  :key="slot.url"
                  :src="slot.url"
                  :alt="`Foto slot ${slot.index}`"
                  class="kg-slot__img"
                />
                <button
                  v-else
                  type="button"
                  class="kg-slot__empty"
                  :disabled="busySlot !== null"
                  @click="pickFile(slot.index)"
                >
                  <v-icon size="28">mdi-image-plus-outline</v-icon>
                  <span>Tambah foto</span>
                  <small>atau tarik file ke sini</small>
                </button>
              </template>

              <span class="kg-slot__no">{{ slot.index }}</span>
              <span v-if="slot.index === primaryIndex" class="kg-slot__main">Utama</span>

              <div v-if="busySlot === slot.index" class="kg-slot__busy">
                <v-progress-circular indeterminate size="28" width="3" color="white" />
              </div>
            </div>

            <div class="kg-slot__bar">
              <v-btn
                icon="mdi-chevron-left"
                size="x-small"
                variant="text"
                title="Geser ke kiri"
                :disabled="slot.index === 1 || isSwapping || busySlot !== null || !slot.url"
                @click="swapSlot(slot.index, slot.index - 1)"
              />
              <v-btn
                size="x-small"
                variant="flat"
                :color="slot.url ? 'secondary' : 'primary'"
                class="text-none kg-slot__main-btn"
                :disabled="busySlot !== null"
                @click="pickFile(slot.index)"
              >
                {{ slot.url ? "Ganti" : "Upload" }}
              </v-btn>
              <v-btn
                icon="mdi-delete-outline"
                size="x-small"
                variant="text"
                color="error"
                title="Hapus foto"
                :disabled="!slot.url || busySlot !== null"
                @click="promptDelete(slot.index)"
              />
              <v-btn
                icon="mdi-chevron-right"
                size="x-small"
                variant="text"
                title="Geser ke kanan"
                :disabled="slot.index === MAX_SLOT || isSwapping || busySlot !== null || !slot.url"
                @click="swapSlot(slot.index, slot.index + 1)"
              />
            </div>
          </div>
        </div>

        <input
          ref="slotFileInput"
          type="file"
          class="d-none"
          :accept="ACCEPT_ATTR"
          @change="onSlotFileChange"
        />
        <input
          ref="multiFileInput"
          type="file"
          multiple
          class="d-none"
          :accept="ACCEPT_ATTR"
          @change="handleMultiUpload"
        />
      </v-card-text>
    </v-card>
  </v-dialog>

  <!-- KONFIRMASI HAPUS -->
  <v-dialog v-model="dialogConfirmDelete.show" max-width="380px">
    <v-card class="kg-dialog kg-confirm">
      <div class="kg-confirm__head">
        <v-icon size="20">mdi-alert-outline</v-icon>
        Hapus foto slot {{ dialogConfirmDelete.index }}?
      </div>
      <v-card-text class="kg-confirm__body">
        Foto ini dihapus dari galeri {{ selectedItem?.kode }} dan tidak bisa dikembalikan. Foto lain
        tidak terpengaruh.
      </v-card-text>
      <v-card-actions class="kg-confirm__foot">
        <v-spacer />
        <v-btn variant="text" size="small" @click="dialogConfirmDelete.show = false">Batal</v-btn>
        <v-btn
          color="primary"
          variant="flat"
          size="small"
          prepend-icon="mdi-delete-outline"
          @click="executeDelete"
        >
          Hapus foto
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.katalog-layout,
.kg-dialog {
  --k-red: #b71c1c;
  --k-red-dark: #8e0000;
  --k-red-tint: #fdecea;
  --k-red-line: #f3c4c0;
  --k-yellow: #ffc107;
  --k-ink: #1a1a1a;
  --k-muted: #5f5f5f;
  font-size: 11px;
}

/* ===== LAYOUT ===== */
.katalog-layout {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;
}

/* ===== TOOLBAR ===== */
.kt-toolbar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 8px 12px;
  background: rgb(var(--v-theme-surface));
  border-bottom: 1px solid var(--k-red-line);
}

.kt-tiles {
  display: flex;
  gap: 8px;
}

.kt-tile {
  display: grid;
  grid-template-columns: auto auto;
  grid-template-areas:
    "icon num"
    "label label";
  align-items: center;
  column-gap: 6px;
  min-width: 118px;
  padding: 6px 10px;
  text-align: left;
  color: var(--k-ink);
  background: #fff;
  border: 1px solid #e0e0e0;
  border-radius: 6px;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}

.kt-tile .v-icon {
  grid-area: icon;
  color: var(--k-muted);
}

.kt-tile__num {
  grid-area: num;
  font-size: 16px;
  font-weight: 700;
  line-height: 1.1;
}

.kt-tile__label {
  grid-area: label;
  font-size: 11px;
  color: var(--k-muted);
}

.kt-tile:hover {
  border-color: var(--k-red);
}

.kt-tile--active {
  background: var(--k-red-tint);
  border-color: var(--k-red);
  box-shadow: inset 3px 0 0 var(--k-red);
}

.kt-tile--active .v-icon,
.kt-tile--active .kt-tile__num {
  color: var(--k-red);
}

.kt-tile--warn:not(.kt-tile--active) .kt-tile__num {
  color: var(--k-red-dark);
}

.kt-tile:focus-visible,
.kg-slot__empty:focus-visible,
.kt-thumb:focus-visible {
  outline: 2px solid var(--k-red);
  outline-offset: 2px;
}

.kt-filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.kt-select :deep(.v-field__input),
.kt-select :deep(.v-label) {
  font-size: 11px;
}

.kt-select :deep(.v-field) {
  --v-field-input-padding-top: 4px;
  --v-field-input-padding-bottom: 4px;
}

.kt-search {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 240px;
  height: 36px;
  padding: 0 8px;
  background: #fff;
  border: 1px solid #bdbdbd;
  border-radius: 4px;
  cursor: text;
}

.kt-search:focus-within {
  border-color: var(--k-red);
  box-shadow: 0 0 0 1px var(--k-red);
}

.kt-search input {
  flex: 1;
  min-width: 0;
  font-size: 11px;
  background: transparent;
  border: none;
  outline: none;
}

.kt-search__clear {
  display: inline-flex;
  padding: 2px;
  color: var(--k-muted);
  border-radius: 50%;
}

.kt-search__clear:hover {
  background: var(--k-red-tint);
  color: var(--k-red);
}

.kt-hint {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 6px 12px;
  color: var(--k-muted);
  background: #fafafa;
  border-bottom: 1px solid #eee;
}

/* ===== TABEL ===== */
.table-container {
  flex: 1;
  min-height: 0;
  background: #fff;
}

.kt-skeleton {
  padding: 8px 12px;
}

.katalog-table {
  height: 100%;
  font-size: 11px;
}

.katalog-table :deep(.v-table__wrapper) {
  overflow: auto;
}

.katalog-table :deep(thead tr th) {
  height: 36px !important;
  font-size: 11px !important;
  font-weight: 700 !important;
  color: var(--k-red-dark) !important;
  background-color: var(--k-red-tint) !important;
  border-bottom: 2px solid var(--k-red) !important;
  white-space: nowrap;
}

.katalog-table :deep(tbody tr td) {
  height: 64px !important;
  font-size: 11px !important;
  border-bottom: 1px solid #f0f0f0 !important;
}

.katalog-table :deep(tbody tr:hover td) {
  background: #fff6f5 !important;
}

.katalog-table :deep(tbody tr.row-changed td) {
  background: #fffbe6 !important;
}

.katalog-table :deep(tbody tr.row-changed td:first-child) {
  box-shadow: inset 3px 0 0 var(--k-yellow);
}

/* Foto */
.kt-thumb {
  position: relative;
  display: block;
  width: 52px;
  height: 52px;
  padding: 0;
  overflow: hidden;
  background: #f5f5f5;
  border: 1px solid #e0e0e0;
  border-radius: 6px;
  cursor: pointer;
}

.kt-thumb:hover {
  border-color: var(--k-red);
}

.kt-thumb__img {
  border-radius: 5px;
}

.kt-thumb__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  background: #f5f5f5;
}

.kt-thumb__count {
  position: absolute;
  right: 2px;
  bottom: 2px;
  padding: 0 4px;
  font-size: 10px;
  font-weight: 700;
  line-height: 14px;
  color: #fff;
  background: rgba(26, 26, 26, 0.78);
  border-radius: 3px;
}

.kt-thumb__count--zero {
  background: var(--k-red);
}

.kode-text {
  font-family: "Roboto Mono", "Consolas", monospace;
  font-weight: 600;
  color: var(--k-red-dark);
}

.nama-text {
  color: var(--k-ink);
}

.urutan-cell {
  display: flex;
  justify-content: center;
}

.urutan-input {
  width: 72px;
  height: 28px;
  padding: 0 6px;
  font-size: 11px;
  font-weight: 700;
  text-align: center;
  background: #fff;
  border: 1px solid #bdbdbd;
  border-radius: 4px;
  outline: none;
  -moz-appearance: textfield;
  appearance: textfield;
}

.urutan-input::-webkit-inner-spin-button,
.urutan-input::-webkit-outer-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.urutan-input:focus {
  border-color: var(--k-red);
  box-shadow: 0 0 0 1px var(--k-red);
}

.urutan-input.urutan-default {
  font-weight: 400;
  color: #9e9e9e;
  background: #fafafa;
}

.kt-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 32px 0;
  color: var(--k-muted);
}

.kt-empty p {
  margin: 0;
}

/* ===== FOOTER TABEL ===== */
.table-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 12px;
  background: #fafafa;
  border-top: 1px solid var(--k-red-line);
}

.footer-left,
.footer-right,
.footer-pages {
  display: flex;
  align-items: center;
  gap: 6px;
}

.footer-meta {
  color: var(--k-muted);
}

.footer-select {
  height: 24px;
  padding: 0 4px;
  background: #fff;
  border: 1px solid #bdbdbd;
  border-radius: 4px;
}

.fp-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  background: #fff;
  border: 1px solid #d0d0d0;
  border-radius: 4px;
}

.fp-btn:hover:not(:disabled) {
  color: var(--k-red);
  border-color: var(--k-red);
}

.fp-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.fp-info {
  min-width: 80px;
  text-align: center;
  font-weight: 600;
}

/* ===== DIALOG GALERI ===== */
.kg-dialog {
  overflow: hidden;
  border-radius: 10px !important;
}

.kg-head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 8px 8px 16px;
  color: #fff;
  background: linear-gradient(135deg, var(--k-red) 0%, var(--k-red-dark) 100%);
}

.kg-head__title {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.kg-head__kode {
  font-family: "Roboto Mono", "Consolas", monospace;
  font-size: 13px;
  font-weight: 700;
}

.kg-head__nama {
  overflow: hidden;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
  opacity: 0.9;
}

.kg-head__count {
  padding: 2px 8px;
  font-weight: 700;
  color: var(--k-ink);
  background: var(--k-yellow);
  border-radius: 10px;
  white-space: nowrap;
}

.kg-head__nav {
  display: flex;
  align-items: center;
  gap: 2px;
}

.kg-head__pos {
  min-width: 56px;
  text-align: center;
  white-space: nowrap;
}

.kg-body {
  padding: 12px 16px 16px !important;
  background: #fafafa;
}

.kg-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}

.kg-actions__hint {
  color: var(--k-muted);
}

.kg-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.kg-slot {
  overflow: hidden;
  background: #fff;
  border: 1px dashed #cfcfcf;
  border-radius: 8px;
  transition: border-color 0.15s, box-shadow 0.15s;
}

.kg-slot--filled {
  border-style: solid;
  border-color: #e0e0e0;
}

.kg-slot--drag {
  border-color: var(--k-red);
  box-shadow: 0 0 0 2px var(--k-red-line);
}

.kg-slot__media {
  position: relative;
  aspect-ratio: 1 / 1;
  background: #f3f3f3;
}

.kg-slot__img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.kg-slot__skeleton,
.kg-slot__skeleton :deep(.v-skeleton-loader__image) {
  width: 100%;
  height: 100%;
}

.kg-slot__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  width: 100%;
  height: 100%;
  color: var(--k-muted);
}

.kg-slot__empty:hover:not(:disabled) {
  color: var(--k-red);
  background: var(--k-red-tint);
}

.kg-slot__empty small {
  font-size: 10px;
  opacity: 0.8;
}

.kg-slot__no {
  position: absolute;
  top: 6px;
  left: 6px;
  width: 20px;
  height: 20px;
  font-size: 11px;
  font-weight: 700;
  line-height: 20px;
  text-align: center;
  color: #fff;
  background: rgba(26, 26, 26, 0.7);
  border-radius: 50%;
}

.kg-slot__main {
  position: absolute;
  top: 6px;
  right: 6px;
  padding: 0 6px;
  font-size: 10px;
  font-weight: 700;
  line-height: 18px;
  color: var(--k-ink);
  background: var(--k-yellow);
  border-radius: 9px;
}

.kg-slot__busy {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(142, 0, 0, 0.55);
}

.kg-slot__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 2px;
  padding: 4px;
  border-top: 1px solid #eee;
}

.kg-slot__main-btn {
  flex: 1;
  font-weight: 700;
}

/* ===== KONFIRMASI HAPUS ===== */
.kg-confirm__head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  font-size: 13px;
  font-weight: 700;
  color: #fff;
  background: var(--k-red);
}

.kg-confirm__body {
  padding: 16px !important;
  font-size: 12px;
  line-height: 1.5;
}

.kg-confirm__foot {
  padding: 8px 12px;
  background: #fafafa;
  border-top: 1px solid #eee;
}

@media (max-width: 720px) {
  .kg-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .kg-actions {
    flex-direction: column;
    align-items: flex-start;
  }

  .kt-search {
    width: 100%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .kt-tile,
  .kg-slot {
    transition: none;
  }
}
</style>
