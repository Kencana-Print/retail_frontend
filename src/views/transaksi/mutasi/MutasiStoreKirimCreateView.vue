<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch, nextTick } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import { useUnsavedChanges } from "@/composables/useUnsavedChanges";
import { useAuthPolling } from "@/composables/useAuthPolling";
import api from "@/services/api";
import { format, parseISO } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import StoreSearchModal from "@/components/lookup/StoreSearchModal.vue";
import MutasiMintaStoreSearchModal from "@/components/lookup/MutasiMintaStoreSearchModal.vue";
import ProductSidePanel from "@/components/panel/ProductSidePanel.vue";
import type { ProductPanelSelection } from "@/components/panel/ProductSidePanel.vue";
import AuthWaitingDialog from "@/components/AuthWaitingDialog.vue";
import type { AxiosError } from "axios";
import type { DataTableHeader } from "vuetify";

// --- Tipe Data ---
interface Header {
  nomor: string;
  tanggal: string;
  storeTujuanKode: string;
  storeTujuanNama: string;
  keterangan: string;
  msmNomor: string;
}

interface Item {
  id: number;
  kode: string;
  nama: string;
  ukuran: string;
  stok: number;
  jumlah: number;
  jumlahMinta?: number;
  barcode: string;
  harga?: number;
}

interface MsmInfo {
  storePemintaKode: string;
  dropShipping: boolean;
  workshopKode: string;
  soNomor: string;
}

interface MsmLoadResponse {
  header: {
    msmNomor: string;
    storePemintaKode: string;
    storeTujuanKode: string;
    storeTujuanNama: string;
    dropShipping: boolean;
    workshopKode: string;
    soNomor: string;
    keterangan: string;
  };
  items: {
    kode: string;
    barcode: string;
    nama: string;
    ukuran: string;
    jumlahMinta: number;
    stok: number;
  }[];
}

interface ProductDetail {
  kode: string;
  nama: string;
  ukuran: string;
  barcode?: string;
  harga?: number;
  stok?: number;
}

// --- Inisialisasi & State ---
const router = useRouter();
const route = useRoute();
const toast = useToast();
const authStore = useAuthStore();
const uiStore = useUiStore();
const { markAsSaved } = useUnsavedChanges();
const { startGlobalPolling } = useAuthPolling();
const MENU_ID = "46";

const isEditMode = computed(() => !!route.params.nomor);
// Mode "dari MSM": tujuan, barang, dan batas jumlah dikunci oleh permintaan
const msmNomorQuery = computed(() => (typeof route.query.msm === "string" ? route.query.msm : ""));
const fromMsm = computed(() => !isEditMode.value && msmNomorQuery.value !== "");
const pageTitle = computed(() => {
  if (fromMsm.value) return "Kirim Barang untuk Permintaan Store";
  return isEditMode.value ? "Ubah Mutasi Antar Store" : "Buat Mutasi Antar Store";
});
const canSave = computed(() => authStore.can(MENU_ID, isEditMode.value ? "edit" : "insert"));

const header = reactive<Header>({
  nomor: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  storeTujuanKode: "",
  storeTujuanNama: "",
  keterangan: "",
  msmNomor: "",
});

const msmInfo = reactive<MsmInfo>({
  storePemintaKode: "",
  dropShipping: false,
  workshopKode: "",
  soNomor: "",
});

const items = ref<Item[]>([]);
const isLoading = ref(true);
const isSaving = ref(false);
const isWaitingAuth = ref(false);
const isScanning = ref(false);

const dialog = reactive({ storeSearch: false, msmSearch: false });
const isProductPanelVisible = ref(false);
const activeRowIndex = ref(0);
const scannedBarcode = ref("");
const barcodeInputRef = ref<{ focus: () => void } | null>(null);

const dialogConfirm = reactive({
  show: false,
  title: "",
  text: "",
  onConfirm: () => {},
});

const tableHeaders = computed<DataTableHeader[]>(() => {
  const cols: DataTableHeader[] = [
    { title: "NO.", key: "no", sortable: false, align: "center", width: "48px" },
    { title: "KODE BARANG", key: "kode", sortable: false, width: "175px" },
    { title: "NAMA BARANG", key: "nama", sortable: false, width: "260px" },
    { title: "SIZE", key: "ukuran", sortable: false, align: "center", width: "68px" },
    { title: "STOK", key: "stok", sortable: false, align: "end", width: "80px" },
  ];
  if (fromMsm.value) {
    cols.push({
      title: "DIMINTA",
      key: "jumlahMinta",
      sortable: false,
      align: "end",
      width: "90px",
    });
  }
  cols.push(
    { title: "JUMLAH KIRIM", key: "jumlah", sortable: false, align: "end", width: "105px" },
    { title: "BARCODE", key: "barcode", sortable: false, width: "135px" }
  );
  if (!fromMsm.value) {
    cols.push({ title: "AKSI", key: "actions", sortable: false, align: "center", width: "52px" });
  }
  return cols;
});

// --- Computed ---
const validItems = computed(() => items.value.filter((i) => i.kode && i.kode.trim() !== ""));

const totalJumlah = computed(() =>
  validItems.value.reduce((sum, item) => sum + (Number(item.jumlah) || 0), 0)
);

const overStockCount = computed(
  () => validItems.value.filter((item) => Number(item.jumlah || 0) > Number(item.stok || 0)).length
);

const kurangDariMintaCount = computed(
  () =>
    validItems.value.filter((item) => Number(item.jumlah || 0) < Number(item.jumlahMinta ?? 0))
      .length
);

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

const isOverStock = (item: Item): boolean => {
  if (!item.kode) return false;
  return Number(item.jumlah || 0) > Number(item.stok || 0);
};

const getRowTextColor = (item: Item): string => {
  if (!item.kode) return "";
  if (isOverStock(item)) return "row-warning-amber";
  return "";
};

const keBrowse = () => {
  isWaitingAuth.value = false;
  router.push({ name: "MutasiKirim" });
};

const openStoreSearch = () => {
  if (fromMsm.value) return;
  dialog.storeSearch = true;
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
      stok: 0,
      jumlah: 0,
      barcode: "",
    });
  }
};

const removeRow = (id: number) => {
  items.value = items.value.filter((item) => item.id !== id);
  if (items.value.length === 0) addNewRow();
};

const onStoreSelected = (store: { kode: string; nama: string }) => {
  header.storeTujuanKode = store.kode;
  header.storeTujuanNama = store.nama;
  dialog.storeSearch = false;
};

const clearStoreTujuan = () => {
  header.storeTujuanKode = "";
  header.storeTujuanNama = "";
};

const openProductSearch = (index?: number) => {
  if (fromMsm.value) return;
  if (typeof index === "number") {
    activeRowIndex.value = index;
  } else {
    const emptyIdx = items.value.findIndex((i) => !i.kode);
    activeRowIndex.value = emptyIdx !== -1 ? emptyIdx : items.value.length;
  }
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
    const detailPromises = productsToAdd.map((p) =>
      api.get<ProductDetail>("/mutasi-kirim-form/lookup/product-details", {
        params: { kode: p.kode, ukuran: p.ukuran, gudang: authStore.user?.cabang },
      })
    );

    const responses = await Promise.all(detailPromises);
    const newItems: Item[] = responses.map((res, idx) => ({
      id: Date.now() + idx + Math.random(),
      kode: res.data.kode,
      nama: res.data.nama,
      ukuran: res.data.ukuran,
      stok: Number(res.data.stok || 0),
      barcode: res.data.barcode || "",
      harga: res.data.harga,
      jumlah: 1,
    }));

    const emptyIdx = items.value.findIndex((item) => !item.kode);
    if (emptyIdx !== -1) {
      items.value.splice(emptyIdx, 1, ...newItems);
    } else {
      items.value.push(...newItems);
    }
    addNewRow();
  } catch (error: unknown) {
    const axiosError = error as AxiosError<{ message: string }>;
    toast.error(axiosError.response?.data?.message || "Gagal memuat detail produk.");
  }
};

const validateJumlah = (item: Item) => {
  if (!item.kode) return;
  if (fromMsm.value && item.jumlahMinta !== undefined && (item.jumlah || 0) > item.jumlahMinta) {
    toast.error(
      `Jumlah untuk ${item.nama} (${item.ukuran}) melebihi yang diminta (${item.jumlahMinta}).`
    );
    item.jumlah = item.jumlahMinta;
  }
  if ((item.jumlah || 0) > item.stok) {
    toast.error(`Jumlah untuk ${item.nama} (${item.ukuran}) melebihi stok.`);
    item.jumlah = item.stok;
  }
};

const save = () => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (!isEditMode.value && new Date(header.tanggal) < today) {
    toast.error("Tanggal tidak boleh mundur dari hari ini.");
    return;
  }
  if (!header.storeTujuanKode) return toast.error("Store Tujuan harus diisi.");

  // Mode MSM: baris dengan jumlah 0 dianggap tidak dikirim
  const currentValidItems = items.value.filter(
    (i) => i.kode && (!fromMsm.value || (i.jumlah || 0) > 0)
  );
  if (currentValidItems.length === 0)
    return toast.error(
      fromMsm.value ? "Isi jumlah kirim minimal untuk satu barang." : "Detail barang harus diisi."
    );
  if (currentValidItems.some((i) => (i.jumlah || 0) <= 0))
    return toast.error("Jumlah harus diisi lebih dari 0.");
  if (currentValidItems.some((i) => (i.jumlah || 0) > i.stok))
    return toast.error("Ada jumlah yang melebihi stok.");

  const awal = msmInfo.dropShipping ? "Drop shipping ke workshop" : "Kirim mutasi ke";
  const peringatanParsial =
    fromMsm.value && items.value.some((i) => i.kode && (i.jumlah || 0) < (i.jumlahMinta ?? 0))
      ? " Permintaan hanya dipenuhi sebagian dan sisanya tidak bisa dikirim lagi."
      : "";

  showConfirmation(
    "Konfirmasi Simpan Mutasi",
    `${awal} ${header.storeTujuanKode} - ${header.storeTujuanNama} sebanyak ${totalJumlah.value} pcs (${currentValidItems.length} SKU)?${peringatanParsial}`,
    executeSave
  );
};

const requestSpvAuth = async (nomor: string, detail: Item[]) => {
  const totalQty = detail.reduce((sum, i) => sum + (i.jumlah || 0), 0);
  const authResponse = await api.post("/auth-pin/request", {
    transaksi: nomor,
    jenis: "MUTASI_KIRIM",
    keterangan: `Mutasi Antar Store ${nomor}\nKe: ${header.storeTujuanKode} - ${
      header.storeTujuanNama
    }\nTotal: ${totalQty} pcs (${detail.length} item)\nKet: ${header.keterangan || "-"}`,
    nominal: 0,
    cabang: authStore.user?.cabang,
    user: authStore.user?.kode,
    barcode: "",
    target_cabang: "",
  });

  isWaitingAuth.value = true;
  startGlobalPolling(
    authResponse.data.authNomor,
    () => {
      if (isWaitingAuth.value) keBrowse();
    },
    {
      pesanDisetujui: (approver) =>
        `Mutasi ${nomor} disetujui ${approver}. Sudah bisa dicetak dari daftar mutasi.`,
      pesanDitolak: `Mutasi ${nomor} ditolak SPV dan dibatalkan. Stok dikembalikan.`,
    }
  );
};

const executeSave = async () => {
  if (isSaving.value) return;
  isSaving.value = true;

  const isNew = !isEditMode.value;
  const payloadItems = items.value.filter((i) => i.kode && (!fromMsm.value || (i.jumlah || 0) > 0));

  try {
    const response = await api.post("/mutasi-kirim-form/save", {
      header,
      items: payloadItems,
      isNew,
    });
    markAsSaved();

    const nomorDokumen: string | undefined = response.data.nomor;

    if (isNew && nomorDokumen) {
      try {
        await requestSpvAuth(nomorDokumen, payloadItems);
        return;
      } catch (authErr: unknown) {
        const e = authErr as AxiosError<{ message: string }>;
        toast.warning(
          `Mutasi ${nomorDokumen} tersimpan, tetapi permintaan ACC SPV gagal terkirim: ${
            e.response?.data?.message || "periksa koneksi"
          }. Hubungi admin untuk kirim ulang.`
        );
      }
    } else {
      toast.success(response.data.message);
    }

    router.push({ name: "MutasiKirim" });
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

const kosongkanForm = () => {
  Object.assign(header, {
    nomor: "",
    tanggal: format(new Date(), "yyyy-MM-dd"),
    storeTujuanKode: "",
    storeTujuanNama: "",
    keterangan: "",
    msmNomor: "",
  });
  Object.assign(msmInfo, {
    storePemintaKode: "",
    dropShipping: false,
    workshopKode: "",
    soNomor: "",
  });
  items.value = [];
  addNewRow();
};

const resetForm = async () => {
  if (fromMsm.value) {
    isLoading.value = true;
    await loadFromMsm();
    isLoading.value = false;
    markAsSaved();
    toast.info("Form dikembalikan sesuai permintaan.");
    return;
  }
  kosongkanForm();
  markAsSaved();
  toast.info("Form telah dibersihkan.");
};

const closeForm = () => {
  markAsSaved();
  router.push({ name: fromMsm.value ? "MutasiMintaStore" : "MutasiKirim" });
};

// Pilih / lepas permintaan (MSM): cukup ganti ?msm= di URL, watcher yang memuat datanya
const terapkanMsm = (nomor: string) => {
  router.replace({ name: "MutasiKirimCreate", query: nomor ? { msm: nomor } : {} });
};

const onMsmSelected = (nomor: string) => {
  dialog.msmSearch = false;
  if (nomor === header.msmNomor) return;
  if (validItems.value.length > 0) {
    showConfirmation(
      "Ganti dengan Permintaan",
      "Barang yang sudah diisi akan diganti sesuai isi permintaan. Lanjutkan?",
      () => terapkanMsm(nomor)
    );
    return;
  }
  terapkanMsm(nomor);
};

const lepasMsm = () => {
  showConfirmation(
    "Lepas Permintaan",
    "Barang dari permintaan akan dikosongkan dan form kembali ke mode bebas. Lanjutkan?",
    () => terapkanMsm("")
  );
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
  const gudang = authStore.user?.cabang;
  const barcode = scannedBarcode.value.trim();

  if (!gudang) return toast.error("Gudang tidak terdefinisi!");
  if (!barcode) return;

  const existingItem = items.value.find((item) => item.barcode === barcode && item.kode);
  if (existingItem) {
    if (existingItem.jumlah + 1 > existingItem.stok) {
      toast.error("Jumlah melebihi stok yang tersedia.");
    } else {
      existingItem.jumlah = (existingItem.jumlah || 0) + 1;
      toast.info(`Jumlah untuk ${existingItem.nama} ditambah.`);
    }
    scannedBarcode.value = "";
    nextTick(() => barcodeInputRef.value?.focus());
    return;
  }

  isScanning.value = true;
  try {
    const response = await api.get(`/mutasi-kirim-form/lookup/by-barcode/${barcode}`, {
      params: { gudang },
    });
    const product = response.data;

    if (1 > Number(product.stok || 0)) {
      toast.error("Jumlah melebihi stok yang tersedia.");
      return;
    }

    const emptyRowIndex = items.value.findIndex((item) => !item.kode);
    const newItem: Item = {
      id: Date.now() + Math.random(),
      kode: product.kode,
      nama: product.nama,
      ukuran: product.ukuran,
      stok: Number(product.stok || 0),
      barcode: product.barcode,
      jumlah: 1,
    };

    if (emptyRowIndex !== -1) {
      items.value.splice(emptyRowIndex, 1, newItem);
    } else {
      items.value.push(newItem);
    }
    addNewRow();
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

const handleProductKeydown = (e: KeyboardEvent, index: number) => {
  if (e.key === "F1" || e.key === "F2") {
    e.preventDefault();
    openProductSearch(index);
  }
};

const loadFromMsm = async (): Promise<boolean> => {
  try {
    const response = await api.get<MsmLoadResponse>(
      `/mutasi-kirim-form/dari-msm/${encodeURIComponent(msmNomorQuery.value)}`
    );
    const { header: h, items: list } = response.data;
    Object.assign(header, {
      nomor: "",
      tanggal: format(new Date(), "yyyy-MM-dd"),
      storeTujuanKode: h.storeTujuanKode,
      storeTujuanNama: h.storeTujuanNama,
      keterangan: `MSM ${h.msmNomor}`,
      msmNomor: h.msmNomor,
    });
    Object.assign(msmInfo, {
      storePemintaKode: h.storePemintaKode,
      dropShipping: h.dropShipping,
      workshopKode: h.workshopKode,
      soNomor: h.soNomor,
    });
    items.value = list.map((item, idx) => ({
      id: idx + 1,
      kode: item.kode,
      nama: item.nama,
      ukuran: item.ukuran,
      barcode: item.barcode || "",
      stok: Number(item.stok || 0),
      jumlahMinta: Number(item.jumlahMinta || 0),
      // Default: penuhi sebanyak yang diminta, dibatasi stok yang ada
      jumlah: Math.min(Number(item.jumlahMinta || 0), Math.max(Number(item.stok || 0), 0)),
    }));
    return true;
  } catch (err: unknown) {
    const error = err as AxiosError<{ message: string }>;
    toast.error(error.response?.data?.message || "Gagal memuat permintaan.");
    await router.replace({ name: "MutasiKirimCreate" });
    return false;
  }
};

// URL ?msm= berubah (pilih/lepas lewat field MSM): muat ulang atau kosongkan form
watch(msmNomorQuery, async (nomor, lama) => {
  if (isEditMode.value || nomor === lama) return;
  isLoading.value = true;
  if (nomor) {
    await loadFromMsm();
  } else {
    kosongkanForm();
  }
  isLoading.value = false;
  markAsSaved();
});

// --- WATCHERS (UNSAVED CHANGES) ---
watch(
  [header, items],
  () => {
    if (isLoading.value || isSaving.value) return;

    const hasHeader = header.storeTujuanKode !== "" || header.keterangan.trim() !== "";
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

  const nomor = route.params.nomor as string;
  if (fromMsm.value) {
    await loadFromMsm();
  } else if (isEditMode.value && nomor) {
    try {
      const response = await api.get(`/mutasi-kirim-form/${nomor}`);
      Object.assign(header, response.data.header);
      header.tanggal = format(parseISO(header.tanggal), "yyyy-MM-dd");
      items.value = response.data.items.map((item: Item, idx: number) => ({
        ...item,
        id: idx + 1,
        stok: Number(item.stok || 0),
        jumlah: Number(item.jumlah || 0),
      }));
    } catch (err: unknown) {
      const error = err as AxiosError<{ message: string }>;
      toast.error(error.response?.data?.message || "Gagal memuat dokumen.");
      router.replace({ name: "MutasiKirim" });
      return;
    }
  }
  if (!fromMsm.value) addNewRow();
  isLoading.value = false;
});
</script>

<template>
  <PageLayout :title="pageTitle" desktop-mode icon="mdi-package-variant-closed">
    <template #header-actions>
      <v-btn
        v-if="canSave && !fromMsm"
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
      <!-- Kolom Kiri: Header Mutasi -->
      <div class="left-column">
        <div class="desktop-form-section header-section panel-card">
          <div class="panel-heading">
            <span>Informasi Mutasi Kirim</span>
            <v-chip size="x-small" color="red-darken-4" variant="tonal" class="font-weight-bold">
              {{ authStore.user?.cabang || "-" }}
            </v-chip>
          </div>

          <!-- Blok Info Baca-Saja -->
          <div class="kv-grid">
            <div class="kv-box">
              <span class="kv-label">Nomor Mutasi</span>
              <span class="kv-value doc-number">
                {{ header.nomor || "Otomatis saat simpan" }}
              </span>
            </div>
            <div class="kv-box">
              <span class="kv-label">Store Pengirim</span>
              <span class="kv-value">
                {{ authStore.user?.cabang }} — {{ authStore.user?.cabangNama }}
              </span>
            </div>
            <div v-if="fromMsm" class="kv-box">
              <span class="kv-label">Dasar Permintaan (MSM)</span>
              <span class="kv-value doc-number">{{ header.msmNomor }}</span>
            </div>
            <div v-if="fromMsm" class="kv-box">
              <span class="kv-label">Diminta Oleh</span>
              <span class="kv-value">{{ msmInfo.storePemintaKode }}</span>
            </div>
          </div>

          <v-text-field
            v-model="header.tanggal"
            label="Tanggal Mutasi"
            type="date"
            variant="outlined"
            density="compact"
            hide-details
            class="form-field"
          />

          <v-text-field
            v-if="!isEditMode"
            v-model="header.msmNomor"
            label="Permintaan Store (MSM)"
            readonly
            prepend-inner-icon="mdi-clipboard-arrow-down-outline"
            append-inner-icon="mdi-magnify"
            :clearable="fromMsm"
            placeholder="Opsional, pilih permintaan store..."
            density="compact"
            hide-details
            variant="outlined"
            class="form-field"
            @click="dialog.msmSearch = true"
            @click:append-inner="dialog.msmSearch = true"
            @click:clear="lepasMsm"
          />

          <v-text-field
            v-model="header.storeTujuanKode"
            :label="fromMsm ? 'Store Tujuan (dikunci dari permintaan)' : 'Store Tujuan *'"
            readonly
            :prepend-inner-icon="fromMsm ? 'mdi-lock-outline' : 'mdi-store-search-outline'"
            :append-inner-icon="fromMsm ? undefined : 'mdi-magnify'"
            :clearable="!fromMsm"
            placeholder="Klik untuk pilih store tujuan..."
            density="compact"
            hide-details
            variant="outlined"
            class="form-field"
            @click="openStoreSearch"
            @click:append-inner="openStoreSearch"
            @click:clear="clearStoreTujuan"
          />

          <!-- Kartu Pratinjau Store Tujuan -->
          <div class="target-store-card">
            <div class="target-card-title">Store Tujuan Pengiriman</div>
            <template v-if="header.storeTujuanKode">
              <div class="target-store-code">{{ header.storeTujuanKode }}</div>
              <div class="target-store-name">{{ header.storeTujuanNama }}</div>
            </template>
            <div v-else class="target-store-empty">
              Pilih store tujuan melalui kolom di atas sebelum menyimpan mutasi.
            </div>
            <div v-if="fromMsm && msmInfo.dropShipping" class="target-store-empty mt-1">
              Drop shipping: barang langsung ke workshop, tidak singgah di
              {{ msmInfo.storePemintaKode }}. MWK dibuat otomatis saat disimpan.
            </div>
          </div>

          <v-textarea
            v-model="header.keterangan"
            label="Keterangan"
            variant="outlined"
            rows="3"
            density="compact"
            hide-details
            placeholder="Catatan pengiriman barang antar store..."
            class="form-field"
          />
        </div>
      </div>

      <!-- Kolom Kanan: Scanner, Tabel Barang & Bar Total -->
      <div class="right-column">
        <!-- Bar Scan Barcode -->
        <div v-if="!fromMsm" class="scanner-wrapper">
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
              <span class="table-panel-title">Detail Barang Mutasi</span>
              <span v-if="overStockCount > 0" class="legend-amber">
                <span class="legend-dot-amber" />
                {{ overStockCount }} item melebihi stok
              </span>
              <span v-if="fromMsm && kurangDariMintaCount > 0" class="legend-amber">
                <span class="legend-dot-amber" />
                {{ kurangDariMintaCount }} item dikirim kurang dari permintaan
              </span>
            </div>

            <div v-if="!fromMsm" class="d-flex align-center ga-2">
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
                      :readonly="fromMsm"
                      placeholder="F1 / Cari..."
                      class="cell-input"
                      :append-inner-icon="fromMsm ? undefined : 'mdi-magnify'"
                      @click:append-inner="openProductSearch(index)"
                      @keydown="handleProductKeydown($event, index)"
                    />
                  </td>

                  <td>{{ item.nama }}</td>

                  <td class="text-center">
                    <span v-if="item.ukuran" class="size-tag">{{ item.ukuran }}</span>
                  </td>

                  <td class="text-end tabular-num">
                    {{ item.kode ? Number(item.stok || 0).toLocaleString("id-ID") : "" }}
                  </td>

                  <td v-if="fromMsm" class="text-end tabular-num">
                    {{ item.kode ? Number(item.jumlahMinta || 0).toLocaleString("id-ID") : "" }}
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

                  <td v-if="!fromMsm" class="text-center">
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
              <span class="sum-label">Tujuan Mutasi</span>
              <span class="sum-val text-truncate" style="max-width: 200px">
                {{
                  header.storeTujuanKode
                    ? `${header.storeTujuanKode} - ${header.storeTujuanNama}`
                    : "Belum dipilih"
                }}
              </span>
            </div>
            <div class="sum-cell">
              <span class="sum-label">Status Stok</span>
              <span
                class="sum-val"
                :class="overStockCount > 0 ? 'text-warning-amber' : 'text-success-green'"
              >
                {{
                  overStockCount > 0 ? `${overStockCount} item melebihi stok` : "Stok siap kirim"
                }}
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

    <StoreSearchModal
      v-if="dialog.storeSearch"
      :exclude-branch="authStore.user?.cabang"
      @close="dialog.storeSearch = false"
      @store-selected="onStoreSelected"
    />

    <MutasiMintaStoreSearchModal
      v-if="dialog.msmSearch"
      @close="dialog.msmSearch = false"
      @msm-selected="onMsmSelected"
    />

    <ProductSidePanel
      v-model="isProductPanelVisible"
      theme="red"
      :gudang="authStore.user?.cabang || ''"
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

    <AuthWaitingDialog :model-value="isWaitingAuth" @tutup="keBrowse" />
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
.form-field :deep(textarea) {
  font-size: 11px !important;
}

/* Kartu Pratinjau Store Tujuan */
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

.target-store-code {
  font-size: 12px;
  font-weight: 800;
  color: rgb(var(--v-theme-on-surface));
}

.target-store-name {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.78);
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
