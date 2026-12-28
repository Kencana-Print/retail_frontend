<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch, nextTick } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import { useUnsavedChanges } from "@/composables/useUnsavedChanges";
import api from "@/services/api";
import { format, parseISO } from "date-fns";
import type { AxiosError } from "axios";
import type { DataTableHeader } from "vuetify";
import PageLayout from "@/components/PageLayout.vue";

import MintaBarangSearchModal from "@/components/lookup/MintaBarangSearchModal.vue";
import SoSearchModal from "@/components/lookup/SoSearchModal.vue";

// --- Tipe Data ---
interface Header {
  nomor: string;
  tanggal: string;
  storeTujuanKode: string;
  storeTujuanNama: string;
  keterangan: string;
  nomorSo: string;
  noSoDtf: string;
  storeAsalNama: string;
  rute: string;
}

interface Item {
  id: number;
  kode: string;
  nama: string;
  ukuran: string;
  stok: number;
  jumlah: number;
  barcode: string;
  qtySo?: number;
  targetQty?: number;
}

interface ApiHeader {
  nomor: string;
  tanggal: string;
  storeTujuanKode: string | null;
  storeTujuanNama: string | null;
  keterangan: string | null;
  nomorSo: string | null;
  noSoDtf: string | null;
  storeAsalNama: string | null;
  rute: string | null;
}

interface ApiEditItem {
  kode: string;
  nama: string;
  ukuran: string;
  stok: number | string;
  jumlah: number | string;
  barcode: string | null;
  qtySo: number | string | null;
}

interface SoDetailRow {
  kode: string;
  nama: string;
  ukuran: string;
  stok: number | string | null;
  sisa_so: number | string | null;
  barcode: string | null;
  no_so_dtf?: string | null;
  store_asal_nama?: string | null;
}

interface Product {
  kode: string;
  nama: string;
  ukuran: string;
}

interface ProductDetail {
  kode: string;
  nama: string;
  ukuran: string;
  stok?: number | string | null;
  barcode?: string | null;
}

interface WorkshopOption {
  kode: string;
  nama: string;
}

// --- Inisialisasi & State ---
const router = useRouter();
const route = useRoute();
const toast = useToast();
const authStore = useAuthStore();
const uiStore = useUiStore();
const { markAsSaved } = useUnsavedChanges();
const MENU_ID = "801"; // ID Menu Mutasi ke Workshop
const BROWSE_ROUTE = "MutasiWorkshop";
const WORKSHOP_BORDIR = "W01";
const RUTE_OPTIONS = ["VIA DC", "VIA EKSPEDISI"];

const isEditMode = computed(() => !!route.params.nomor);
const pageTitle = computed(() =>
  isEditMode.value ? "Ubah Mutasi ke Workshop" : "Buat Mutasi ke Workshop"
);
const canSave = computed(() => authStore.can(MENU_ID, isEditMode.value ? "edit" : "insert"));

const emptyHeader = (): Header => ({
  nomor: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  storeTujuanKode: "",
  storeTujuanNama: "",
  keterangan: "",
  nomorSo: "",
  noSoDtf: "",
  storeAsalNama: "",
  rute: "VIA EKSPEDISI",
});

const header = reactive<Header>(emptyHeader());

const items = ref<Item[]>([]);
const workshopList = ref<WorkshopOption[]>([]);
const isLoading = ref(true);
const isSaving = ref(false);
const isScanning = ref(false);
const dialog = reactive({ productSearch: false, soSearch: false });
const isMultiSelectProduct = ref(false);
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
    { title: "NAMA BARANG", key: "nama", sortable: false, width: "265px" },
    { title: "SIZE", key: "ukuran", sortable: false, align: "center", width: "68px" },
    { title: "STOK", key: "stok", sortable: false, align: "end", width: "80px" },
  ];
  if (header.nomorSo) {
    cols.push({ title: "JML SO", key: "qtySo", sortable: false, align: "end", width: "85px" });
  }
  cols.push(
    { title: "JUMLAH", key: "jumlah", sortable: false, align: "end", width: "100px" },
    { title: "BARCODE", key: "barcode", sortable: false, width: "135px" },
    { title: "AKSI", key: "actions", sortable: false, align: "center", width: "52px" }
  );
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

// Item SO yang belum selesai di-scan (jumlah < permintaan SO)
const belumLengkapSoCount = computed(
  () =>
    validItems.value.filter(
      (item) =>
        item.targetQty !== undefined && Number(item.jumlah || 0) < Number(item.targetQty || 0)
    ).length
);

const statusLabel = computed(() => {
  if (overStockCount.value > 0) return `${overStockCount.value} item melebihi stok`;
  if (belumLengkapSoCount.value > 0) return `${belumLengkapSoCount.value} item SO belum lengkap`;
  return "Stok siap kirim";
});

const statusWarn = computed(() => overStockCount.value > 0 || belumLengkapSoCount.value > 0);

// --- Helpers ---
const getRowTextColor = (item: Item): string => {
  if (!item.kode) return "";
  return Number(item.jumlah || 0) > Number(item.stok || 0) ? "row-warning-amber" : "";
};

const getJumlahClass = (item: Item): string => {
  if (item.targetQty === undefined) return "";
  const jumlah = Number(item.jumlah || 0);
  if (jumlah === item.targetQty && jumlah > 0) return "text-success-green font-weight-bold";
  if (jumlah > 0) return "text-warning-amber font-weight-bold";
  return "";
};

const maxQtyOf = (item: Item): number =>
  item.targetQty !== undefined ? item.targetQty : item.stok;

// --- Methods ---
const fetchWorkshopList = async () => {
  try {
    const response = await api.get<WorkshopOption[]>("/mutasi-workshop-form/tujuan-workshop");
    workshopList.value = response.data;
  } catch (error: unknown) {
    const axiosError = error as AxiosError<{ message: string }>;
    toast.error(axiosError.response?.data?.message || "Gagal memuat daftar Workshop.");
  }
};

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

const clearSo = () => {
  header.nomorSo = "";
  header.noSoDtf = "";
  header.storeAsalNama = "";
  items.value = [];
  addNewRow();
};

const onWorkshopSelected = (kode: string | null) => {
  const selectedWs = workshopList.value.find((w) => w.kode === kode);
  header.storeTujuanNama = selectedWs ? selectedWs.nama : "";

  // Jika bukan W01 (Bordir), reset input SO
  if (kode !== WORKSHOP_BORDIR && header.nomorSo) clearSo();
};

const onSoSelected = async (so: { Nomor: string }) => {
  dialog.soSearch = false;
  if (!so.Nomor) return;

  header.nomorSo = so.Nomor;
  header.keterangan = `Mutasi Bordir dari SO: ${so.Nomor}`;
  isLoading.value = true;

  try {
    const response = await api.get<SoDetailRow[]>(
      `/mutasi-workshop-form/so-bordir-details/${so.Nomor}`,
      { params: { gudang: authStore.user?.cabang } }
    );
    const rows = response.data;

    if (rows.length > 0) {
      header.noSoDtf = rows[0].no_so_dtf || "";
      header.storeAsalNama = rows[0].store_asal_nama || "";
    }

    items.value = rows.map((it, idx) => ({
      id: Date.now() + idx,
      kode: it.kode,
      nama: it.nama,
      ukuran: it.ukuran,
      stok: Number(it.stok || 0),
      jumlah: 0, // di-set 0 agar wajib discan
      qtySo: Number(it.sisa_so || 0),
      targetQty: Number(it.sisa_so || 0), // patokan maksimal scan
      barcode: it.barcode || "",
    }));

    addNewRow();
    toast.success(`SO ${so.Nomor} dimuat. Silakan scan barang satu per satu.`);
  } catch {
    toast.error("Gagal menarik detail SO.");
  } finally {
    isLoading.value = false;
  }
};

const openProductSearch = (index?: number, isMulti = false) => {
  let idx = index;
  if (idx === undefined) {
    addNewRow();
    idx = items.value.findIndex((i) => !i.kode);
    if (idx === -1) idx = items.value.length - 1;
  }
  activeRowIndex.value = idx;
  isMultiSelectProduct.value = isMulti;
  dialog.productSearch = true;
};

const onProductsSelected = async (selectedProducts: Product[]) => {
  dialog.productSearch = false;

  const productsToAdd = selectedProducts.filter(
    (p) => !items.value.some((item) => item.kode === p.kode && item.ukuran === p.ukuran)
  );
  if (productsToAdd.length === 0) {
    toast.info("Barang yang dipilih sudah ada di daftar.");
    return;
  }

  try {
    const responses = await Promise.all(
      productsToAdd.map((p) =>
        api.get<ProductDetail>("/mutasi-workshop-form/product-details", {
          params: { kode: p.kode, ukuran: p.ukuran, gudang: authStore.user?.cabang },
        })
      )
    );

    const newItems: Item[] = responses.map((res, idx) => ({
      id: Date.now() + idx,
      kode: res.data.kode,
      nama: res.data.nama,
      ukuran: res.data.ukuran,
      stok: Number(res.data.stok || 0),
      jumlah: 1,
      barcode: res.data.barcode || "",
    }));

    items.value.splice(activeRowIndex.value, 1, ...newItems);
    addNewRow();
  } catch (error: unknown) {
    const axiosError = error as AxiosError<{ message: string }>;
    toast.error(axiosError.response?.data?.message || "Gagal memuat detail produk.");
  }
};

const validateJumlah = (item: Item) => {
  if (!item.kode) return;
  const maxQty = maxQtyOf(item);
  if ((item.jumlah || 0) > maxQty) {
    toast.error(
      `Jumlah untuk ${item.nama} (${item.ukuran}) melebihi ${
        item.targetQty !== undefined ? "permintaan SO" : "stok"
      }.`
    );
    item.jumlah = maxQty;
  }
};

const handleBarcodeScan = async () => {
  const gudang = authStore.user?.cabang;
  const barcode = scannedBarcode.value?.trim();

  if (!gudang) return toast.error("Gudang tidak terdefinisi!");
  if (!barcode) return;

  const refocus = () => nextTick(() => barcodeInputRef.value?.focus());

  const existingItem = items.value.find((item) => item.barcode === barcode && item.kode);
  if (existingItem) {
    if (existingItem.jumlah + 1 > maxQtyOf(existingItem)) {
      toast.error(
        existingItem.targetQty !== undefined
          ? "Jumlah melebihi permintaan SO."
          : "Jumlah melebihi stok yang tersedia."
      );
    } else {
      existingItem.jumlah = (existingItem.jumlah || 0) + 1;
      toast.info(`Jumlah untuk ${existingItem.nama} ditambah.`, { timeout: 1500 });
    }
    scannedBarcode.value = "";
    refocus();
    return;
  }

  isScanning.value = true;
  try {
    const response = await api.get<ProductDetail>(`/mutasi-workshop-form/by-barcode/${barcode}`, {
      params: { gudang },
    });
    const product = response.data;
    const stok = Number(product.stok || 0);

    if (stok < 1) {
      toast.error("Jumlah melebihi stok yang tersedia.");
      return;
    }

    const emptyRowIndex = items.value.findIndex((item) => !item.kode);
    if (emptyRowIndex === -1) {
      toast.error("Tidak ada baris kosong untuk menambahkan item baru.");
      return;
    }

    items.value.splice(emptyRowIndex, 1, {
      id: Date.now(),
      kode: product.kode,
      nama: product.nama,
      ukuran: product.ukuran,
      stok,
      barcode: product.barcode || barcode,
      jumlah: 1,
    });
    addNewRow();
  } catch (err: unknown) {
    const error = err as AxiosError<{ message: string }>;
    toast.error(error.response?.data?.message || `Barcode ${barcode} tidak valid.`);
  } finally {
    isScanning.value = false;
    scannedBarcode.value = "";
    refocus();
  }
};

const handleProductKeydown = (e: KeyboardEvent, index: number) => {
  if (e.key === "F1") {
    e.preventDefault();
    openProductSearch(index, false);
  } else if (e.key === "F2") {
    e.preventDefault();
    openProductSearch(index, true);
  }
};

const showConfirmation = (title: string, text: string, onConfirm: () => void) => {
  dialogConfirm.title = title;
  dialogConfirm.text = text;
  dialogConfirm.onConfirm = onConfirm;
  dialogConfirm.show = true;
};

const save = () => {
  if (!canSave.value) {
    toast.error("Anda tidak memiliki izin untuk menyimpan data ini.");
    return;
  }

  if (!isEditMode.value && header.tanggal < format(new Date(), "yyyy-MM-dd")) {
    return toast.error("Tanggal tidak boleh mundur dari hari ini.");
  }
  if (!header.storeTujuanKode) return toast.error("Workshop Tujuan harus diisi.");

  const toSave = validItems.value.filter((i) => (i.jumlah || 0) > 0);
  if (toSave.length === 0) {
    return toast.error("Minimal harus ada 1 barang yang discan (Jumlah > 0).");
  }
  if (toSave.some((i) => (i.jumlah || 0) > i.stok)) {
    return toast.error("Ada jumlah yang melebihi stok.");
  }
  if (toSave.some((i) => i.targetQty !== undefined && (i.jumlah || 0) > i.targetQty)) {
    return toast.error("Ada jumlah yang melebihi permintaan SO.");
  }

  const total = toSave.reduce((sum, i) => sum + (Number(i.jumlah) || 0), 0);
  showConfirmation(
    "Konfirmasi Simpan",
    `Simpan mutasi ke ${header.storeTujuanKode} - ${header.storeTujuanNama} (${header.rute})?\n${toSave.length} item, total ${total} pcs.`,
    executeSave
  );
};

const executeSave = async () => {
  if (isSaving.value) return;
  isSaving.value = true;
  const payload = {
    header,
    items: items.value.filter((i) => i.kode && (i.jumlah || 0) > 0),
    isNew: !isEditMode.value,
  };
  try {
    const response = await api.post("/mutasi-workshop-form/save", payload);
    toast.success(response.data.message);
    markAsSaved();

    const nomorDokumen = response.data.nomor;
    if (nomorDokumen) {
      const url = router.resolve({
        name: "MutasiWorkshopPrint",
        params: { nomor: nomorDokumen },
      }).href;
      window.open(url, "_blank");
    }
    router.push({ name: BROWSE_ROUTE });
  } catch (err: unknown) {
    const error = err as AxiosError<{ message: string }>;
    toast.error(error.response?.data?.message || "Gagal menyimpan data.");
  } finally {
    isSaving.value = false;
  }
};

const closeForm = () => {
  markAsSaved();
  router.push({ name: BROWSE_ROUTE });
};

const loadDocument = async (nomor: string) => {
  isLoading.value = true;
  try {
    const response = await api.get<{ header: ApiHeader; items: ApiEditItem[] }>(
      `/mutasi-workshop-form/${nomor}`
    );
    const data = response.data;

    if ((data.header.rute || "").startsWith("DROP SHIPPING")) {
      toast.error("MWK drop shipping dikelola dari dokumen asalnya dan tidak bisa diubah di sini.");
      closeForm();
      return;
    }

    Object.assign(header, {
      nomor: data.header.nomor,
      tanggal: format(parseISO(data.header.tanggal), "yyyy-MM-dd"),
      storeTujuanKode: data.header.storeTujuanKode || "",
      storeTujuanNama: data.header.storeTujuanNama || "",
      keterangan: data.header.keterangan || "",
      nomorSo: data.header.nomorSo || "",
      noSoDtf: data.header.noSoDtf || "",
      storeAsalNama: data.header.storeAsalNama || "",
      rute: data.header.rute || "VIA EKSPEDISI",
    });

    const isSoDoc = !!header.nomorSo;
    items.value = data.items.map((it, idx) => ({
      id: Date.now() + idx,
      kode: it.kode,
      nama: it.nama,
      ukuran: it.ukuran,
      stok: Number(it.stok || 0),
      jumlah: Number(it.jumlah || 0),
      barcode: it.barcode || "",
      // Batas SO hanya berlaku untuk dokumen yang berasal dari SO
      qtySo: isSoDoc ? Number(it.qtySo || 0) : undefined,
      targetQty: isSoDoc ? Number(it.qtySo || 0) : undefined,
    }));
    addNewRow();
    await nextTick();
    markAsSaved();
  } catch (err: unknown) {
    const error = err as AxiosError<{ message: string }>;
    toast.error(error.response?.data?.message || "Gagal memuat dokumen.");
    closeForm();
  } finally {
    isLoading.value = false;
  }
};

const resetForm = () => {
  Object.assign(header, emptyHeader());
  items.value = [];
  addNewRow();
  markAsSaved();
  toast.info("Form telah dibersihkan.");
};

const handleCancel = () => {
  if (isEditMode.value) {
    showConfirmation(
      "Konfirmasi Batal",
      "Batalkan perubahan dan muat ulang dokumen dari data tersimpan?",
      () => loadDocument(route.params.nomor as string)
    );
    return;
  }
  showConfirmation("Konfirmasi Batal", "Batalkan semua perubahan dan kosongkan form?", resetForm);
};

const handleClose = () => {
  showConfirmation(
    "Konfirmasi Tutup",
    "Tutup form? Perubahan yang belum disimpan akan hilang.",
    closeForm
  );
};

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
    closeForm();
    return;
  }

  await fetchWorkshopList();

  const nomor = route.params.nomor as string | undefined;
  if (isEditMode.value && nomor) {
    await loadDocument(nomor);
    return;
  }

  addNewRow();
  isLoading.value = false;
});
</script>

<template>
  <PageLayout :title="pageTitle" desktop-mode icon="mdi-sewing-machine">
    <template #header-actions>
      <v-btn
        v-if="canSave"
        size="small"
        prepend-icon="mdi-magnify"
        class="btn-header-action"
        @click="openProductSearch(undefined, true)"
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
            <span>Informasi Mutasi ke Workshop</span>
            <v-chip size="x-small" color="red-darken-4" variant="tonal" class="font-weight-bold">
              {{ authStore.user?.cabang || "-" }}
            </v-chip>
          </div>

          <div class="kv-grid">
            <div class="kv-box">
              <span class="kv-label">Nomor Mutasi</span>
              <span class="kv-value doc-number">
                {{ header.nomor || "Otomatis saat simpan" }}
              </span>
            </div>
            <div class="kv-box">
              <span class="kv-label">Dikirim Dari</span>
              <span class="kv-value">
                {{ authStore.user?.cabang }} — {{ authStore.user?.cabangNama }}
              </span>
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

          <v-select
            v-model="header.rute"
            label="Rute Pengiriman"
            :items="RUTE_OPTIONS"
            :hint="
              header.rute === 'VIA DC'
                ? 'Barang dititipkan ke DC. DC yang membuat manifest ke workshop.'
                : 'Dikirim sendiri oleh store lewat kurir ekspedisi.'
            "
            persistent-hint
            variant="outlined"
            density="compact"
            class="form-field"
          />

          <v-select
            v-model="header.storeTujuanKode"
            label="Ke Workshop *"
            :items="workshopList"
            item-title="nama"
            item-value="kode"
            variant="outlined"
            density="compact"
            hide-details
            class="form-field"
            @update:model-value="onWorkshopSelected"
          />

          <!-- Kartu Pratinjau Workshop Tujuan -->
          <div class="target-store-card">
            <div class="target-card-title">Workshop Tujuan</div>
            <template v-if="header.storeTujuanKode">
              <div class="target-store-code">{{ header.storeTujuanKode }}</div>
              <div class="target-store-name">{{ header.storeTujuanNama }}</div>
            </template>
            <div v-else class="target-store-empty">
              Pilih workshop tujuan melalui kolom di atas sebelum menyimpan mutasi.
            </div>
          </div>

          <!-- Referensi SO Bordir (khusus workshop bordir) -->
          <template v-if="header.storeTujuanKode === WORKSHOP_BORDIR">
            <v-text-field
              v-model="header.nomorSo"
              label="Referensi SO (Bordir)"
              readonly
              clearable
              placeholder="Klik untuk cari SO..."
              prepend-inner-icon="mdi-file-document-outline"
              append-inner-icon="mdi-magnify"
              variant="outlined"
              density="compact"
              hide-details
              class="form-field"
              @click="dialog.soSearch = true"
              @click:append-inner="dialog.soSearch = true"
              @click:clear="clearSo"
            />
            <div v-if="header.nomorSo" class="kv-grid">
              <div class="kv-box">
                <span class="kv-label">Store Asal SO</span>
                <span class="kv-value">{{ header.storeAsalNama || "-" }}</span>
              </div>
              <div class="kv-box">
                <span class="kv-label">Nomor SO DTF (Bordir)</span>
                <span class="kv-value tabular-num">{{ header.noSoDtf || "-" }}</span>
              </div>
            </div>
          </template>

          <v-textarea
            v-model="header.keterangan"
            label="Keterangan"
            variant="outlined"
            rows="3"
            density="compact"
            hide-details
            placeholder="Catatan pengiriman barang ke workshop..."
            class="form-field"
          />
        </div>
      </div>

      <!-- Kolom Kanan: Scanner, Tabel Barang & Bar Total -->
      <div class="right-column">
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

        <div class="table-panel">
          <div class="table-panel-header">
            <div class="d-flex align-center ga-3">
              <span class="table-panel-title">Detail Barang Mutasi</span>
              <span v-if="statusWarn" class="legend-amber">
                <span class="legend-dot-amber" />
                {{ statusLabel }}
              </span>
            </div>

            <div class="d-flex align-center ga-2">
              <v-btn
                size="x-small"
                prepend-icon="mdi-magnify"
                class="btn-header-action"
                @click="openProductSearch(undefined, true)"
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
                      readonly
                      placeholder="F1 / Cari..."
                      class="cell-input"
                      append-inner-icon="mdi-magnify"
                      @click="item.kode ? undefined : openProductSearch(index, false)"
                      @click:append-inner="openProductSearch(index, false)"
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

                  <td v-if="header.nomorSo" class="text-end tabular-num font-weight-bold">
                    {{ item.kode ? Number(item.qtySo || 0).toLocaleString("id-ID") : "" }}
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
                      readonly
                      class="cell-input cell-input-num"
                      :class="getJumlahClass(item)"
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
              <span class="sum-label">Status</span>
              <span
                class="sum-val"
                :class="statusWarn ? 'text-warning-amber' : 'text-success-green'"
              >
                {{ statusLabel }}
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

    <MintaBarangSearchModal
      v-if="dialog.productSearch"
      source="mutasi-workshop"
      :gudang="authStore.user?.cabang || ''"
      :multi="isMultiSelectProduct"
      @close="dialog.productSearch = false"
      @products-selected="onProductsSelected"
    />
    <SoSearchModal
      v-if="dialog.soSearch"
      source="surat-jalan-bordir"
      :cabang="authStore.user?.cabang || ''"
      @close="dialog.soSearch = false"
      @selected="onSoSelected"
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
        <v-card-text class="pa-4 confirm-body" style="white-space: pre-line">
          {{ dialogConfirm.text }}
        </v-card-text>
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
