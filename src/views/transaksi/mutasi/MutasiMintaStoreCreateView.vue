<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch, nextTick } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import { useUnsavedChanges } from "@/composables/useUnsavedChanges";
import api from "@/services/api";
import { format, parseISO } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import SoSearchModal from "@/components/lookup/SoSearchModal.vue";
import ProductSidePanel from "@/components/panel/ProductSidePanel.vue";
import type { ProductPanelSelection } from "@/components/panel/ProductSidePanel.vue";
import type { AxiosError } from "axios";
import type { DataTableHeader } from "vuetify";

// --- Tipe Data ---
interface Header {
  nomor: string;
  tanggal: string;
  storePengirimKode: string;
  dropShipping: boolean;
  workshopKode: string;
  soNomor: string;
  keterangan: string;
}

interface Item {
  id: number;
  kode: string;
  nama: string;
  ukuran: string;
  barcode: string;
  stokPengirim: number;
  stokPeminta: number;
  jumlah: number;
}

interface ProductLookup {
  kode: string;
  nama: string;
  ukuran: string;
  barcode: string;
  stokPengirim: number | string;
  stokPeminta: number | string;
}

interface GudangOption {
  kode: string;
  nama: string;
  label: string;
}

interface GudangRaw {
  kode: string;
  nama: string;
}

interface EditResponse {
  header: {
    nomor: string;
    tanggal: string;
    storePengirimKode: string;
    dropShipping: string;
    workshopKode: string;
    soNomor: string | null;
    keterangan: string | null;
  };
  items: Array<{
    kode: string;
    nama: string;
    ukuran: string;
    barcode: string | null;
    jumlah: number | string;
    stokPengirim: number | string;
    stokPeminta: number | string;
  }>;
}

// --- Inisialisasi & State ---
const router = useRouter();
const route = useRoute();
const toast = useToast();
const authStore = useAuthStore();
const uiStore = useUiStore();
const { markAsSaved } = useUnsavedChanges();
const MENU_ID = "228";
const BASE = "/mutasi-minta-store-form";

const isEditMode = computed(() => !!route.params.nomor);
const pageTitle = computed(() =>
  isEditMode.value ? "Ubah Mutasi Antar Store Minta" : "Buat Mutasi Antar Store Minta"
);
const canSave = computed(() => authStore.can(MENU_ID, isEditMode.value ? "edit" : "insert"));

const header = reactive<Header>({
  nomor: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  storePengirimKode: "",
  dropShipping: false,
  workshopKode: "",
  soNomor: "",
  keterangan: "",
});

const items = ref<Item[]>([]);
const storeList = ref<GudangOption[]>([]);
const workshopList = ref<GudangOption[]>([]);
const isLoading = ref(true);
const isSaving = ref(false);
const isScanning = ref(false);

const dialog = reactive({ soSearch: false });
const isProductPanelVisible = ref(false);
const scannedBarcode = ref("");
const barcodeInputRef = ref<{ focus: () => void } | null>(null);

const dialogConfirm = reactive({
  show: false,
  title: "",
  text: "",
  onConfirm: () => {},
});

const tableHeaders: DataTableHeader[] = [
  { title: "NO.", key: "no", sortable: false, align: "center", width: "48px" },
  { title: "KODE BARANG", key: "kode", sortable: false, width: "175px" },
  { title: "NAMA BARANG", key: "nama", sortable: false, width: "260px" },
  { title: "SIZE", key: "ukuran", sortable: false, align: "center", width: "68px" },
  { title: "STOK PENGIRIM", key: "stokPengirim", sortable: false, align: "end", width: "105px" },
  { title: "STOK PEMINTA", key: "stokPeminta", sortable: false, align: "end", width: "100px" },
  { title: "JUMLAH MINTA", key: "jumlah", sortable: false, align: "end", width: "105px" },
  { title: "BARCODE", key: "barcode", sortable: false, width: "135px" },
  { title: "AKSI", key: "actions", sortable: false, align: "center", width: "52px" },
];

// --- Computed ---
const validItems = computed(() => items.value.filter((i) => i.kode && i.kode.trim() !== ""));

const totalJumlah = computed(() =>
  validItems.value.reduce((sum, item) => sum + (Number(item.jumlah) || 0), 0)
);

const overStockCount = computed(() => validItems.value.filter((i) => isOverStock(i)).length);

const namaStorePengirim = computed(
  () => storeList.value.find((s) => s.kode === header.storePengirimKode)?.nama ?? ""
);

const namaWorkshop = computed(
  () => workshopList.value.find((w) => w.kode === header.workshopKode)?.nama ?? ""
);

// Tujuan fisik barang: workshop (drop shipping) atau store peminta sendiri
const tujuanLabel = computed(() => {
  if (header.dropShipping) {
    return header.workshopKode
      ? `${header.workshopKode} - ${namaWorkshop.value}`
      : "Workshop belum dipilih";
  }
  return `${authStore.user?.cabang ?? ""} - ${authStore.user?.cabangNama ?? ""}`;
});

// --- Helpers ---
const moveCursorToEnd = (event: Event) => {
  const target = event.target as HTMLInputElement | null;
  if (!target) return;
  requestAnimationFrame(() => {
    const len = target.value.length;
    if (target.type === "number") {
      target.type = "text";
      target.setSelectionRange(len, len);
      target.type = "number";
    } else {
      target.setSelectionRange(len, len);
    }
  });
};

// Hanya peringatan: ini permintaan, batas stok diterapkan di Mutasi Kirim
const isOverStock = (item: Item): boolean => {
  if (!item.kode) return false;
  return Number(item.jumlah || 0) > Number(item.stokPengirim || 0);
};

const getRowTextColor = (item: Item): string => {
  if (!item.kode) return "";
  if (isOverStock(item)) return "row-warning-amber";
  return "";
};

const toOption = (g: GudangRaw): GudangOption => ({
  kode: g.kode,
  nama: g.nama,
  label: `${g.kode} - ${g.nama}`,
});

const keBrowse = () => {
  router.push({ name: "MutasiMintaStore" });
};

// --- Methods ---
const addNewRow = () => {
  const lastItem = items.value[items.value.length - 1];
  if (!lastItem || lastItem.kode) {
    items.value.push({
      id: Date.now() + Math.random(),
      kode: "",
      nama: "",
      ukuran: "",
      barcode: "",
      stokPengirim: 0,
      stokPeminta: 0,
      jumlah: 0,
    });
  }
};

const removeRow = (id: number) => {
  items.value = items.value.filter((item) => item.id !== id);
  if (items.value.length === 0) addNewRow();
};

const fetchByBarcode = async (barcode: string): Promise<ProductLookup> => {
  const response = await api.get<ProductLookup>(`${BASE}/lookup/by-barcode/${barcode}`, {
    params: { pengirim: header.storePengirimKode },
  });
  return response.data;
};

const toItem = (p: ProductLookup, jumlah: number): Item => ({
  id: Date.now() + Math.random(),
  kode: p.kode,
  nama: p.nama,
  ukuran: p.ukuran,
  barcode: p.barcode || "",
  stokPengirim: Number(p.stokPengirim || 0),
  stokPeminta: Number(p.stokPeminta || 0),
  jumlah,
});

const placeItems = (newItems: Item[]) => {
  const emptyIdx = items.value.findIndex((item) => !item.kode);
  if (emptyIdx !== -1) {
    items.value.splice(emptyIdx, 1, ...newItems);
  } else {
    items.value.push(...newItems);
  }
  addNewRow();
};

const butuhPengirim = (): boolean => {
  if (header.storePengirimKode) return true;
  toast.error("Pilih store yang diminta mengirim terlebih dahulu.");
  return false;
};

const openProductSearch = () => {
  if (!butuhPengirim()) return;
  isProductPanelVisible.value = true;
};

const onPanelProductsAdded = async (selections: ProductPanelSelection[]) => {
  const productsToAdd = selections.filter(
    (p) => !items.value.some((item) => item.kode === p.kode && item.ukuran === p.ukuran)
  );

  if (productsToAdd.length === 0 && selections.length > 0) {
    return toast.info("Semua produk yang dipilih sudah ada di daftar.");
  }

  try {
    const lookups = await Promise.all(productsToAdd.map((p) => fetchByBarcode(p.barcode)));
    const newItems = lookups.map((res, idx) =>
      toItem(res, Math.max(1, Math.floor(Number(productsToAdd[idx].jumlah) || 1)))
    );
    placeItems(newItems);
  } catch (error: unknown) {
    const axiosError = error as AxiosError<{ message: string }>;
    toast.error(axiosError.response?.data?.message || "Gagal memuat detail produk.");
  }
};

const validateJumlah = (item: Item) => {
  if (!item.kode) return;
  const qty = Math.floor(Number(item.jumlah) || 0);
  item.jumlah = qty < 0 ? 0 : qty;
};

// Stok milik pengirim berubah saat store pengirim diganti: muat ulang semua baris
const refreshStok = async () => {
  const targets = items.value.filter((i) => i.kode && i.barcode);
  if (targets.length === 0) return;

  const results = await Promise.allSettled(targets.map((i) => fetchByBarcode(i.barcode)));
  let gagal = 0;
  results.forEach((res, idx) => {
    if (res.status === "fulfilled") {
      targets[idx].stokPengirim = Number(res.value.stokPengirim || 0);
      targets[idx].stokPeminta = Number(res.value.stokPeminta || 0);
    } else {
      gagal += 1;
    }
  });
  if (gagal > 0) toast.warning(`${gagal} baris gagal dimuat ulang stoknya.`);
};

const WORKSHOP_BORDIR = "W01";
const isBordir = computed(() => header.dropShipping && header.workshopKode === WORKSHOP_BORDIR);

// Sumber SO berbeda untuk workshop bordir, jadi SO lama dikosongkan saat mode berubah.
// flush sync + isLoading mencegah SO hilang saat dokumen dimuat di mode ubah.
watch(
  isBordir,
  (now, before) => {
    if (isLoading.value || now === before) return;
    header.soNomor = "";
  },
  { flush: "sync" }
);

const onDropShipToggle = (value: boolean | null) => {
  if (!value) header.workshopKode = "";
};

const onSoSelected = (so: { Nomor: string }) => {
  dialog.soSearch = false;
  header.soNomor = so.Nomor || "";
};

const save = () => {
  if (!header.storePengirimKode) return toast.error("Store yang diminta mengirim harus diisi.");
  if (header.dropShipping && !header.workshopKode) {
    return toast.error("Workshop tujuan harus dipilih untuk Drop Shipping.");
  }

  const currentValidItems = items.value.filter((i) => i.kode);
  if (currentValidItems.length === 0) return toast.error("Detail barang harus diisi.");
  if (currentValidItems.some((i) => (i.jumlah || 0) <= 0))
    return toast.error("Jumlah harus diisi lebih dari 0.");

  const tujuan = header.dropShipping
    ? `Barang akan dikirim ke Workshop ${header.workshopKode}.`
    : "Barang akan dikirim ke store Anda.";

  showConfirmation(
    "Konfirmasi Simpan Permintaan",
    `Minta ke ${header.storePengirimKode} - ${namaStorePengirim.value} sebanyak ${totalJumlah.value} pcs (${currentValidItems.length} SKU). ${tujuan}`,
    executeSave
  );
};

const executeSave = async () => {
  if (isSaving.value) return;
  isSaving.value = true;

  const isNew = !isEditMode.value;

  try {
    const response = await api.post(`${BASE}/save`, {
      header: {
        nomor: header.nomor,
        tanggal: header.tanggal,
        storePengirimKode: header.storePengirimKode,
        dropShipping: header.dropShipping ? "Y" : "N",
        workshopKode: header.workshopKode,
        soNomor: header.soNomor,
        keterangan: header.keterangan,
      },
      items: items.value
        .filter((i) => i.kode)
        .map((i) => ({ kode: i.kode, ukuran: i.ukuran, jumlah: i.jumlah })),
      isNew,
    });
    markAsSaved();
    toast.success(response.data.message);
    keBrowse();
  } catch (err: unknown) {
    const error = err as AxiosError<{ message: string }>;
    toast.error(error.response?.data?.message || "Gagal menyimpan data.");
  } finally {
    isSaving.value = false;
  }
};

const showConfirmation = (title: string, text: string, onConfirm: () => void) => {
  dialogConfirm.title = title;
  dialogConfirm.text = text;
  dialogConfirm.onConfirm = onConfirm;
  dialogConfirm.show = true;
};

const resetForm = () => {
  Object.assign(header, {
    nomor: "",
    tanggal: format(new Date(), "yyyy-MM-dd"),
    storePengirimKode: "",
    dropShipping: false,
    workshopKode: "",
    soNomor: "",
    keterangan: "",
  });
  items.value = [];
  addNewRow();
  markAsSaved();
  toast.info("Form telah dibersihkan.");
};

const closeForm = () => {
  markAsSaved();
  keBrowse();
};

const handleCancel = () => {
  showConfirmation("Konfirmasi Batal", "Batalkan semua perubahan dan kosongkan form?", resetForm);
};

const handleClose = () => {
  showConfirmation(
    "Konfirmasi Tutup",
    "Tutup form? Perubahan yang belum disimpan akan hilang.",
    closeForm
  );
};

const handleBarcodeScan = async () => {
  const barcode = scannedBarcode.value.trim();
  if (!barcode) return;
  if (!butuhPengirim()) return;

  const existingItem = items.value.find((item) => item.barcode === barcode && item.kode);
  if (existingItem) {
    existingItem.jumlah = (existingItem.jumlah || 0) + 1;
    toast.info(`Jumlah untuk ${existingItem.nama} ditambah.`);
    scannedBarcode.value = "";
    nextTick(() => barcodeInputRef.value?.focus());
    return;
  }

  isScanning.value = true;
  try {
    const product = await fetchByBarcode(barcode);
    placeItems([toItem(product, 1)]);
    toast.success(`Ditambah: ${product.nama} (${product.ukuran})`, { timeout: 1500 });
  } catch (err: unknown) {
    const error = err as AxiosError<{ message: string }>;
    toast.error(error.response?.data?.message || `Barcode ${barcode} tidak valid.`);
  } finally {
    isScanning.value = false;
    scannedBarcode.value = "";
    nextTick(() => barcodeInputRef.value?.focus());
  }
};

const handleProductKeydown = (e: KeyboardEvent) => {
  if (e.key === "F1" || e.key === "F2") {
    e.preventDefault();
    openProductSearch();
  }
};

const loadLookups = async () => {
  try {
    const [stores, workshops] = await Promise.all([
      api.get<GudangRaw[]>(`${BASE}/lookup/store-pengirim`),
      api.get<GudangRaw[]>(`${BASE}/lookup/workshop`),
    ]);
    storeList.value = stores.data.map(toOption);
    workshopList.value = workshops.data.map(toOption);
  } catch (err: unknown) {
    const error = err as AxiosError<{ message: string }>;
    toast.error(error.response?.data?.message || "Gagal memuat daftar store dan workshop.");
  }
};

// --- WATCHERS ---
watch(
  () => header.storePengirimKode,
  (newVal, oldVal) => {
    if (isLoading.value || newVal === oldVal) return;
    refreshStok();
  }
);

watch(
  [header, items],
  () => {
    if (isLoading.value || isSaving.value) return;

    const hasHeader =
      header.storePengirimKode !== "" ||
      header.soNomor !== "" ||
      header.keterangan.trim() !== "" ||
      header.dropShipping;
    const hasItems = items.value.some((i) => i.kode !== "");

    uiStore.setUnsavedChanges(hasHeader || hasItems);
  },
  { deep: true }
);

onMounted(async () => {
  markAsSaved();

  if (!canSave.value) {
    toast.error(
      `Anda tidak memiliki izin untuk ${isEditMode.value ? "mengubah" : "membuat"} data ini.`
    );
    router.back();
    return;
  }

  await loadLookups();

  const nomor = route.params.nomor as string;
  if (isEditMode.value && nomor) {
    try {
      const response = await api.get<EditResponse>(`${BASE}/${nomor}`);
      const h = response.data.header;
      Object.assign(header, {
        nomor: h.nomor,
        tanggal: format(parseISO(h.tanggal), "yyyy-MM-dd"),
        storePengirimKode: h.storePengirimKode,
        dropShipping: h.dropShipping === "Y",
        workshopKode: h.workshopKode || "",
        soNomor: h.soNomor || "",
        keterangan: h.keterangan || "",
      });
      items.value = response.data.items.map((it, idx) => ({
        id: idx + 1,
        kode: it.kode,
        nama: it.nama,
        ukuran: it.ukuran,
        barcode: it.barcode || "",
        stokPengirim: Number(it.stokPengirim || 0),
        stokPeminta: Number(it.stokPeminta || 0),
        jumlah: Number(it.jumlah || 0),
      }));
    } catch (err: unknown) {
      const error = err as AxiosError<{ message: string }>;
      toast.error(error.response?.data?.message || "Gagal memuat dokumen.");
      router.replace({ name: "MutasiMintaStore" });
      return;
    }
  }
  addNewRow();
  isLoading.value = false;
});
</script>

<template>
  <PageLayout :title="pageTitle" desktop-mode icon="mdi-clipboard-arrow-down-outline">
    <template #header-actions>
      <v-btn
        v-if="canSave"
        size="small"
        prepend-icon="mdi-magnify"
        class="btn-header-action"
        @click="openProductSearch()"
      >
        Cari Produk
      </v-btn>
      <v-btn
        v-if="canSave"
        size="small"
        prepend-icon="mdi-content-save"
        class="btn-primary-red"
        :loading="isSaving"
        @click="save"
      >
        Simpan
      </v-btn>
      <v-btn
        size="small"
        prepend-icon="mdi-refresh"
        class="btn-header-action"
        @click="handleCancel"
      >
        Batal
      </v-btn>
      <v-btn size="small" prepend-icon="mdi-close" class="btn-header-action" @click="handleClose">
        Tutup
      </v-btn>
    </template>

    <div class="form-grid-container">
      <!-- Kolom Kiri: Header Permintaan -->
      <div class="left-column">
        <div class="desktop-form-section header-section panel-card">
          <div class="panel-heading">
            <span>Informasi Permintaan</span>
            <v-chip size="x-small" color="red-darken-4" variant="tonal" class="font-weight-bold">
              {{ authStore.user?.cabang || "-" }}
            </v-chip>
          </div>

          <!-- Blok Info Baca-Saja -->
          <div class="kv-grid">
            <div class="kv-box">
              <span class="kv-label">Nomor Permintaan</span>
              <span class="kv-value doc-number">
                {{ header.nomor || "Otomatis saat simpan" }}
              </span>
            </div>
            <div class="kv-box">
              <span class="kv-label">Store Peminta</span>
              <span class="kv-value">
                {{ authStore.user?.cabang }} — {{ authStore.user?.cabangNama }}
              </span>
            </div>
          </div>

          <v-text-field
            v-model="header.tanggal"
            label="Tanggal Permintaan"
            type="date"
            variant="outlined"
            density="compact"
            hide-details
            class="form-field"
          />

          <v-autocomplete
            v-model="header.storePengirimKode"
            :items="storeList"
            item-title="label"
            item-value="kode"
            label="Diminta Dari (Store Pengirim) *"
            prepend-inner-icon="mdi-store-search-outline"
            placeholder="Pilih store yang diminta mengirim..."
            no-data-text="Store tidak ditemukan"
            density="compact"
            hide-details
            variant="outlined"
            class="form-field"
          />

          <!-- Jalur Pengiriman -->
          <div class="route-box">
            <v-switch
              class="switch-field"
              v-model="header.dropShipping"
              label="Drop Shipping ke Workshop"
              color="primary"
              density="compact"
              hide-details
              @update:model-value="onDropShipToggle"
            />
            <v-select
              v-if="header.dropShipping"
              v-model="header.workshopKode"
              :items="workshopList"
              item-title="label"
              item-value="kode"
              label="Workshop Tujuan *"
              placeholder="Pilih workshop..."
              density="compact"
              hide-details
              variant="outlined"
              class="form-field"
            />
          </div>

          <!-- Kartu Pratinjau Tujuan Fisik Barang -->
          <div class="target-store-card">
            <div class="target-card-title">Barang Dikirim Ke</div>
            <div class="target-store-name">{{ tujuanLabel }}</div>
            <div v-if="header.dropShipping" class="target-store-empty mt-1">
              Barang tidak singgah di store Anda. Workshop menerima lewat Terima Workshop.
            </div>
          </div>

          <v-text-field
            v-model="header.soNomor"
            :label="isBordir ? 'Referensi SO Bordir (opsional)' : 'Referensi SO (opsional)'"
            readonly
            prepend-inner-icon="mdi-file-document-outline"
            append-inner-icon="mdi-magnify"
            clearable
            placeholder="Klik untuk cari SO..."
            density="compact"
            hide-details
            variant="outlined"
            class="form-field"
            @click="dialog.soSearch = true"
            @click:append-inner="dialog.soSearch = true"
            @click:clear="header.soNomor = ''"
          />

          <v-textarea
            v-model="header.keterangan"
            label="Keterangan"
            variant="outlined"
            rows="3"
            density="compact"
            hide-details
            placeholder="Catatan permintaan barang antar store..."
            class="form-field"
          />
        </div>
      </div>

      <!-- Kolom Kanan: Scanner, Tabel Barang & Bar Total -->
      <div class="right-column">
        <!-- Bar Scan Barcode -->
        <div class="scanner-wrapper">
          <v-text-field
            ref="barcodeInputRef"
            v-model="scannedBarcode"
            label="Scan Barcode di Sini..."
            placeholder="Arahkan scanner barcode lalu tekan Enter..."
            variant="outlined"
            density="compact"
            prepend-inner-icon="mdi-barcode-scan"
            hide-details
            clearable
            autofocus
            class="form-field"
            :loading="isScanning"
            :disabled="isScanning"
            @keydown.enter.prevent="handleBarcodeScan"
          />
        </div>

        <!-- Panel Tabel Barang -->
        <div class="table-panel">
          <div class="table-panel-header">
            <div class="d-flex align-center ga-3">
              <span class="table-panel-title">Detail Barang Diminta</span>
              <span v-if="overStockCount > 0" class="legend-amber">
                <span class="legend-dot-amber" />
                {{ overStockCount }} item melebihi stok pengirim
              </span>
            </div>

            <div class="d-flex align-center ga-2">
              <v-btn
                size="x-small"
                prepend-icon="mdi-magnify"
                class="btn-header-action"
                @click="openProductSearch()"
              >
                Cari Produk
              </v-btn>
              <v-btn
                size="x-small"
                prepend-icon="mdi-plus"
                class="btn-header-action"
                @click="addNewRow"
              >
                Tambah Baris
              </v-btn>
            </div>
          </div>

          <div class="table-wrapper-scroll">
            <v-data-table
              :headers="tableHeaders"
              :items="items"
              :loading="isLoading"
              density="compact"
              class="desktop-table detail-table-grid"
              fixed-header
              :items-per-page="-1"
              hide-default-footer
            >
              <template #item="{ item, index }">
                <tr :class="getRowTextColor(item)">
                  <td class="text-center tabular-num">{{ index + 1 }}</td>

                  <td>
                    <v-text-field
                      v-model="item.kode"
                      variant="underlined"
                      density="compact"
                      hide-details
                      placeholder="F1 / Cari..."
                      class="cell-input"
                      append-inner-icon="mdi-magnify"
                      readonly
                      @click:append-inner="openProductSearch()"
                      @keydown="handleProductKeydown($event)"
                    />
                  </td>

                  <td>{{ item.nama }}</td>

                  <td class="text-center">
                    <span v-if="item.ukuran" class="size-tag">{{ item.ukuran }}</span>
                  </td>

                  <td class="text-end tabular-num">
                    {{ item.kode ? Number(item.stokPengirim || 0).toLocaleString("id-ID") : "" }}
                  </td>

                  <td class="text-end tabular-num">
                    {{ item.kode ? Number(item.stokPeminta || 0).toLocaleString("id-ID") : "" }}
                  </td>

                  <td class="text-end">
                    <v-text-field
                      v-if="item.kode"
                      v-model.number="item.jumlah"
                      type="number"
                      min="0"
                      variant="underlined"
                      density="compact"
                      hide-details
                      class="cell-input cell-input-num"
                      @focus="moveCursorToEnd"
                      @click="moveCursorToEnd"
                      @blur="validateJumlah(item)"
                    />
                  </td>

                  <td class="tabular-num">{{ item.barcode }}</td>

                  <td class="text-center">
                    <v-btn
                      v-if="item.kode"
                      icon="mdi-delete-outline"
                      size="x-small"
                      variant="text"
                      color="red-darken-4"
                      title="Hapus baris"
                      @click="removeRow(item.id)"
                    />
                  </td>
                </tr>
              </template>
            </v-data-table>
          </div>
        </div>

        <!-- Ringkasan & Bar Total Quantity -->
        <div class="summary-footer-bar">
          <div class="summary-metrics">
            <div class="sum-cell">
              <span class="sum-label">Total SKU</span>
              <span class="sum-val tabular-num">{{ validItems.length }} item</span>
            </div>
            <div class="sum-cell">
              <span class="sum-label">Diminta Dari</span>
              <span class="sum-val text-truncate" style="max-width: 200px">
                {{
                  header.storePengirimKode
                    ? `${header.storePengirimKode} - ${namaStorePengirim}`
                    : "Belum dipilih"
                }}
              </span>
            </div>
            <div class="sum-cell">
              <span class="sum-label">Status Stok Pengirim</span>
              <span
                class="sum-val"
                :class="overStockCount > 0 ? 'text-warning-amber' : 'text-success-green'"
              >
                {{ overStockCount > 0 ? `${overStockCount} item melebihi stok` : "Stok mencukupi" }}
              </span>
            </div>
          </div>

          <div class="grand-total-box">
            <span class="gt-label">Total Quantity</span>
            <span class="gt-amount tabular-num">
              {{ totalJumlah.toLocaleString("id-ID") }} <small class="gt-unit">Pcs</small>
            </span>
          </div>
        </div>
      </div>
    </div>

    <SoSearchModal
      v-if="dialog.soSearch"
      :source="isBordir ? 'surat-jalan-bordir' : 'minta-barang'"
      :cabang="authStore.user?.cabang || ''"
      @close="dialog.soSearch = false"
      @selected="onSoSelected"
    />

    <ProductSidePanel
      v-model="isProductPanelVisible"
      theme="red"
      :gudang="header.storePengirimKode"
      @products-added="onPanelProductsAdded"
    />

    <!-- Dialog Konfirmasi -->
    <v-dialog v-model="dialogConfirm.show" max-width="420px" persistent>
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="confirm-title">
          <div class="d-flex align-center ga-2">
            <v-icon size="18" color="white">mdi-help-circle-outline</v-icon>
            <span>{{ dialogConfirm.title }}</span>
          </div>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            color="white"
            @click="dialogConfirm.show = false"
          />
        </div>
        <v-card-text class="pa-4 confirm-body">{{ dialogConfirm.text }}</v-card-text>
        <v-card-actions class="pa-3 confirm-actions">
          <v-spacer />
          <v-btn class="btn-header-action" size="small" @click="dialogConfirm.show = false">
            Tidak
          </v-btn>
          <v-btn
            class="btn-primary-red"
            size="small"
            @click="
              dialogConfirm.onConfirm();
              dialogConfirm.show = false;
            "
          >
            Ya, Lanjutkan
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
/* ==========================================================================
   APLIKASI RETAIL KAOSAN — TEMA MERAH (#B71C1C)
   ========================================================================== */

.form-grid-container,
.dialog-card {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
}

/* Tombol Header */
.btn-primary-red {
  background: linear-gradient(180deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 6px !important;
  height: 26px !important;
  padding: 0 10px !important;
}

.btn-header-action {
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  border: 1px solid rgba(183, 28, 28, 0.22) !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 6px !important;
  height: 26px !important;
  padding: 0 10px !important;
}

.btn-header-action:hover {
  background-color: rgba(183, 28, 28, 0.14) !important;
}

.btn-header-action:disabled {
  opacity: 0.4;
}

.btn-primary-red:focus-visible,
.btn-header-action:focus-visible {
  outline: 2px solid #b71c1c;
  outline-offset: 2px;
}

/* Tata Letak Form Terkunci Satu Layar */
.form-grid-container {
  display: grid;
  grid-template-columns: 330px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 12px;
  height: calc(100vh - 64px - 32px);
  padding: 12px;
  overflow: hidden;
}

.left-column,
.right-column {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  overflow: hidden;
}

/* Panel Kolom Kiri */
.left-column .panel-card {
  background-color: rgb(var(--v-theme-surface)) !important;
  border: 1px solid rgba(183, 28, 28, 0.18) !important;
  border-radius: 10px !important;
  padding: 12px !important;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow-y: auto;
}

.panel-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 700;
  color: #b71c1c;
  padding-bottom: 6px;
  border-bottom: 1px solid rgba(183, 28, 28, 0.18);
}

/* Blok Info Baca-Saja */
.kv-grid {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.kv-box {
  padding: 6px 10px;
  border-radius: 8px;
  background-color: rgba(var(--v-theme-on-surface), 0.04);
  border-left: 3px solid #b71c1c;
}

.kv-label {
  display: block;
  font-size: 10px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.kv-value {
  font-size: 11px;
  font-weight: 700;
  color: rgb(var(--v-theme-on-surface));
}

.kv-value.doc-number {
  font-size: 13px;
}

/* Field Outlined Bertint Merah */
.form-field :deep(.v-field) {
  --v-field-border-radius: 8px;
  font-size: 11px !important;
  border-radius: 8px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  box-shadow: none !important;
}

.form-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.3;
}

.form-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

.form-field :deep(.v-label),
.form-field :deep(input),
.form-field :deep(textarea),
.form-field :deep(.v-select__selection-text) {
  font-size: 11px !important;
}

/* Blok Jalur Pengiriman (switch + workshop) */
.route-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* Switch mengikuti skala font field lain (11px) */
.switch-field :deep(.v-label) {
  font-size: 11px;
  font-weight: 600;
  opacity: 1;
}

.switch-field :deep(.v-selection-control) {
  min-height: 28px;
}

/* Kartu Pratinjau Tujuan Barang */
.target-store-card {
  padding: 8px 10px;
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.03);
  border: 1px dashed rgba(183, 28, 28, 0.28);
}

.target-card-title {
  font-size: 10px;
  font-weight: 700;
  color: #b71c1c;
  margin-bottom: 3px;
}

.target-store-name {
  font-size: 12px;
  font-weight: 700;
  color: rgb(var(--v-theme-on-surface));
}

.target-store-empty {
  font-size: 11px;
  line-height: 1.4;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

/* Bar Scan Barcode */
.scanner-wrapper {
  flex-shrink: 0;
  background-color: rgba(183, 28, 28, 0.04);
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid rgba(183, 28, 28, 0.2);
}

/* Panel Tabel Kolom Kanan */
.table-panel {
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid rgba(183, 28, 28, 0.18);
  border-radius: 10px;
  overflow: hidden;
  background-color: rgb(var(--v-theme-surface));
}

.table-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  background-color: rgba(183, 28, 28, 0.03);
  border-bottom: 1px solid rgba(183, 28, 28, 0.15);
  flex-shrink: 0;
}

.table-panel-title {
  font-size: 12px;
  font-weight: 700;
  color: #b71c1c;
}

.legend-amber {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 4px;
  background-color: rgba(178, 106, 0, 0.1);
  color: #b26a00;
  font-size: 10px;
  font-weight: 700;
}

.legend-dot-amber {
  width: 7px;
  height: 7px;
  border-radius: 2px;
  background-color: #b26a00;
}

.table-wrapper-scroll {
  overflow: auto;
  flex: 1 1 0;
  min-height: 0;
}

/* Header Tabel Merah Datar */
.desktop-table.detail-table-grid :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 36px !important;
  border-bottom: 2px solid #8e0000 !important;
  padding: 0 8px !important;
  white-space: nowrap;
}

.desktop-table.detail-table-grid :deep(tbody td) {
  font-size: 11px !important;
  height: 30px !important;
  padding: 0 8px !important;
  white-space: nowrap;
}

.desktop-table.detail-table-grid :deep(tbody tr:nth-child(even) td) {
  background-color: rgba(183, 28, 28, 0.025);
}

.desktop-table.detail-table-grid :deep(tbody tr:hover td) {
  background-color: rgba(183, 28, 28, 0.07) !important;
}

/* Peringatan Stok Memakai Amber */
:deep(tr.row-warning-amber td) {
  background-color: rgba(178, 106, 0, 0.08) !important;
  color: #b26a00 !important;
  font-weight: 600;
}

.text-warning-amber {
  color: #b26a00 !important;
}

.text-success-green {
  color: #2e7d32 !important;
}

.tabular-num {
  font-variant-numeric: tabular-nums;
}

.size-tag {
  display: inline-block;
  min-width: 26px;
  padding: 1px 5px;
  border-radius: 4px;
  background-color: rgba(var(--v-theme-on-surface), 0.06);
  font-weight: 700;
  font-size: 10px;
}

/* Input dalam sel tabel */
.cell-input :deep(.v-field) {
  min-height: 26px !important;
  height: 26px !important;
  align-items: center !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
}

.cell-input :deep(.v-field__append-inner) {
  padding-top: 0 !important;
  align-items: center !important;
  height: 26px !important;
}

.cell-input :deep(.v-field__append-inner .v-icon) {
  font-size: 15px !important;
  color: #b71c1c;
}

.cell-input :deep(input) {
  font-size: 11px !important;
  height: 26px !important;
  min-height: 26px !important;
  padding: 0 4px !important;
}

.cell-input-num :deep(input) {
  text-align: right;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

/* Ringkasan & Bar Total Merah Datar */
.summary-footer-bar {
  flex-shrink: 0;
  display: flex;
  align-items: stretch;
  justify-content: space-between;
  gap: 12px;
  border: 1px solid rgba(183, 28, 28, 0.2);
  border-radius: 10px;
  background-color: rgba(183, 28, 28, 0.03);
  overflow: hidden;
}

.summary-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(115px, 1fr));
  gap: 8px;
  padding: 8px 12px;
  align-items: center;
}

.sum-cell {
  display: flex;
  flex-direction: column;
}

.sum-label {
  font-size: 10px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.sum-val {
  font-size: 12px;
  font-weight: 700;
  color: rgb(var(--v-theme-on-surface));
}

.grand-total-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 10px 18px;
  background-color: #b71c1c;
  color: #ffffff;
  min-width: 280px;
}

.gt-label {
  font-size: 13px;
  font-weight: 700;
}

.gt-amount {
  font-size: 24px;
  font-weight: 800;
  line-height: 1.1;
}

.gt-unit {
  font-size: 13px;
  font-weight: 700;
}

/* Dialog Konfirmasi */
.confirm-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background-color: #b71c1c;
  color: #ffffff;
  font-size: 12px;
  font-weight: 700;
}

.confirm-body {
  font-size: 11px;
  line-height: 1.5;
}

.confirm-actions {
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  background-color: rgba(183, 28, 28, 0.03);
}
</style>
