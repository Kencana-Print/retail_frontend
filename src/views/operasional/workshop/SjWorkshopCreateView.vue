<script setup lang="ts">
import { ref, reactive, computed, onMounted, watch, nextTick } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import { useUnsavedChanges } from "@/composables/useUnsavedChanges";
import api from "@/services/api";
import { format } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import SoSearchModal from "@/components/lookup/SoSearchModal.vue";
import type { AxiosError } from "axios";
import type { DataTableHeader } from "vuetify";

// --- Tipe Data ---
interface Item {
  id: number;
  kode: string;
  nama: string;
  ukuran: string;
  stok: number;
  jumlah: number;
  barcode: string;
  jumlahSo?: number;
}

interface ItemResponse {
  kode: string;
  nama: string;
  ukuran: string;
  stok?: number;
  jumlah?: number;
  barcode?: string;
  sisa?: number;
}

interface SoItemResponse {
  kode: string;
  nama: string;
  ukuran: string;
  barcode: string | null;
  stok: number;
  sisa: number;
}

interface SoRow {
  Nomor: string;
  StoreKode?: string;
  StoreNama?: string;
}

// --- Inisialisasi ---
const route = useRoute();
const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const uiStore = useUiStore();
const { markAsSaved } = useUnsavedChanges();
const MENU_ID = "803";

// --- State ---
const isEditMode = computed(() => !!route.params.nomor);
const pageTitle = computed(() =>
  isEditMode.value ? "Ubah Surat Jalan Workshop ke Store" : "Buat Surat Jalan Workshop ke Store"
);
const requiredPermission = computed(() => (isEditMode.value ? "edit" : "insert"));

const isLoading = ref(true);
const isSaving = ref(false);

const RUTE_OPTIONS = ["VIA DC", "VIA EKSPEDISI"];

const header = reactive({
  nomor: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  store: { kode: "", nama: "" },
  soNomor: "",
  keterangan: "",
  rute: "",
});

const items = ref<Item[]>([]);
const scannedBarcode = ref("");
const printConfirmNomor = ref("");
const isPrintConfirmVisible = ref(false);

// Modal states
const dialog = reactive({
  soSearch: false,
});

const dialogConfirm = reactive({
  show: false,
  title: "",
  text: "",
  onConfirm: () => {},
});

// --- Konfigurasi Tabel ---
const allHeaders: DataTableHeader[] = [
  { title: "No", key: "no", width: "50px", align: "center", sortable: false },
  { title: "Kode Barang", key: "kode", width: "160px", sortable: false },
  { title: "Nama Barang", key: "nama", sortable: false },
  { title: "Ukuran", key: "ukuran", width: "90px", align: "center", sortable: false },
  { title: "Stok Workshop", key: "stok", width: "120px", align: "end", sortable: false },
  { title: "Sisa Kirim", key: "jumlahSo", width: "100px", align: "end", sortable: false },
  { title: "Jumlah Kirim", key: "jumlah", width: "120px", align: "end", sortable: false },
  { title: "Barcode", key: "barcode", width: "150px", sortable: false },
  { title: "", key: "actions", width: "50px", align: "center", sortable: false },
];

// Jatah kirim (sisa) tampil selama SO sudah dipilih, termasuk mode ubah
const tableHeaders = computed(() =>
  allHeaders.filter((h) => h.key !== "jumlahSo" || !!header.soNomor)
);

// --- Ringkasan & Peringatan ---
const validItems = computed(() => items.value.filter((i) => i.kode && i.jumlah > 0));
const totalJumlah = computed(() =>
  validItems.value.reduce((sum, i) => sum + Number(i.jumlah || 0), 0)
);
// Stok di mode ubah sudah terpotong qty dokumen ini sendiri, jadi cek hanya untuk dokumen baru
const stokKurang = computed(
  () => !isEditMode.value && validItems.value.some((i) => i.jumlah > i.stok)
);
const statusWarn = computed(() => validItems.value.length === 0 || stokKurang.value);
const statusLabel = computed(() => {
  if (validItems.value.length === 0) return "Belum ada barang";
  if (stokKurang.value) return "Qty melebihi stok workshop";
  return "Siap disimpan";
});

const rowClass = (item: Item): string =>
  !isEditMode.value && item.kode !== "" && item.jumlah > item.stok ? "row-warning-amber" : "";

const jumlahClass = (item: Item): string =>
  item.kode !== "" && item.jumlahSo && item.jumlah > item.jumlahSo ? "text-error" : "";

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
      jumlahSo: 0,
    });
  }
};

const removeRow = (id: number) => {
  items.value = items.value.filter((item) => item.id !== id);
  if (items.value.length === 0) addNewRow();
};

const handleBarcodeScan = async () => {
  const barcode = scannedBarcode.value?.trim();
  const gudangAsal = authStore.user?.cabang;

  if (!barcode) return;
  if (!gudangAsal) {
    toast.error("Gudang workshop asal tidak terdefinisi!");
    return;
  }

  const existingItem = items.value.find((item) => item.barcode === barcode && item.kode);
  if (existingItem) {
    const maxQty = existingItem.jumlahSo ?? Infinity; // Infinity jika baris manual (tanpa SO)
    if (existingItem.jumlah >= maxQty) {
      toast.warning(
        `Jumlah ${existingItem.nama} (${existingItem.ukuran}) sudah mencapai batas SO (${maxQty}).`
      );
      scannedBarcode.value = "";
      return;
    }
    existingItem.jumlah += 1;
    toast.info(`Jumlah untuk ${existingItem.nama} ditambah menjadi ${existingItem.jumlah}`);
    scannedBarcode.value = "";
    return;
  }

  try {
    const response = await api.get(`/operasional/workshop/sj-workshop-form/by-barcode/${barcode}`, {
      params: { gudang: gudangAsal },
    });

    const product = response.data;

    // Cek apakah barcode ini ada di list SO
    const soItem = items.value.find(
      (item) =>
        item.barcode === product.barcode &&
        item.kode === product.kode &&
        item.ukuran === product.ukuran
    );

    if (soItem) {
      // Barang dari SO — increment dengan validasi
      const maxQty = soItem.jumlahSo ?? Infinity;
      if (soItem.jumlah >= maxQty) {
        toast.warning(
          `Jumlah ${soItem.nama} (${soItem.ukuran}) sudah mencapai batas SO (${maxQty}).`
        );
        scannedBarcode.value = "";
        return;
      }
      soItem.jumlah += 1;
      toast.success(`${soItem.nama} (${soItem.ukuran}): ${soItem.jumlah}/${maxQty}`);
      scannedBarcode.value = "";
      return;
    }

    // Barang di luar daftar SO tidak punya jatah kirim
    toast.error(`${product.nama} (${product.ukuran}) tidak ada dalam daftar SO ini.`);
  } catch (error: unknown) {
    const axiosError = error as AxiosError<{ message: string }>;
    toast.error(axiosError.response?.data?.message || "Barcode tidak ditemukan.");
  } finally {
    scannedBarcode.value = "";
  }
};

const muatItemSo = async (soNomor: string, excludeNomor = ""): Promise<Item[]> => {
  const res = await api.get<SoItemResponse[]>(
    "/operasional/workshop/sj-workshop-form/lookup/items-from-so",
    { params: { soNomor, gudang: authStore.user?.cabang || "", excludeNomor } }
  );
  return res.data.map((item) => ({
    id: Date.now() + Math.random(),
    kode: item.kode,
    nama: item.nama,
    ukuran: item.ukuran,
    barcode: item.barcode || "",
    stok: Number(item.stok || 0),
    jumlahSo: Number(item.sisa || 0), // jatah kirim = diterima workshop - sudah dikirim SJW lain
    jumlah: 0, // wajib 0, isi lewat scan
  }));
};

const onSoSelected = async (so: SoRow) => {
  dialog.soSearch = false;
  try {
    const rows = await muatItemSo(so.Nomor);
    header.soNomor = so.Nomor;
    header.store = { kode: so.StoreKode || "", nama: so.StoreNama || "" };
    items.value = rows;
    addNewRow();
    const adaJatah = rows.filter((r) => (r.jumlahSo ?? 0) > 0).length;
    toast.info(
      `SO ${so.Nomor}: ${adaJatah} item punya sisa kirim. Scan barcode untuk mengisi jumlah.`
    );
  } catch (error: unknown) {
    const axiosError = error as AxiosError<{ message: string }>;
    toast.error(axiosError.response?.data?.message || "Gagal memuat item dari SO.");
  }
};

const showConfirmation = (title: string, text: string, onConfirm: () => void) => {
  dialogConfirm.title = title;
  dialogConfirm.text = text;
  dialogConfirm.onConfirm = onConfirm;
  dialogConfirm.show = true;
};

const executeSave = async () => {
  const validItems = items.value.filter((i) => i.kode && i.jumlah > 0);
  isSaving.value = true;
  try {
    const payload = { header, items: validItems, isNew: !isEditMode.value };
    const response = await api.post("/operasional/workshop/sj-workshop-form/save", payload);
    toast.success(response.data.message);
    markAsSaved();

    // Tampilkan dialog cetak
    printConfirmNomor.value = response.data.nomor;
    isPrintConfirmVisible.value = true;
  } catch (error: unknown) {
    const axiosError = error as AxiosError<{ message: string }>;
    toast.error(axiosError.response?.data?.message || "Gagal menyimpan data.");
  } finally {
    isSaving.value = false;
  }
};

const handleSave = () => {
  if (!header.soNomor) return toast.error("No. SO Jasa Workshop wajib dipilih.");
  if (!header.store.kode) return toast.error("Store tujuan belum terisi dari SO.");
  if (!header.rute) return toast.error("Rute pengiriman harus dipilih.");

  const today = format(new Date(), "yyyy-MM-dd");
  if (!isEditMode.value && header.tanggal !== today) {
    return toast.error(`Tanggal Surat Jalan harus hari ini (${today}).`);
  }

  const validItems = items.value.filter((i) => i.kode && i.jumlah > 0);
  if (validItems.length === 0)
    return toast.error("Detail barang kiriman harus diisi minimal 1 item.");

  const melebihi = validItems.find((i) => i.jumlah > (i.jumlahSo ?? 0));
  if (melebihi) {
    return toast.error(
      `Jumlah ${melebihi.nama} (${melebihi.ukuran}) melebihi sisa kirim (${
        melebihi.jumlahSo ?? 0
      }).`
    );
  }

  showConfirmation(
    "Konfirmasi Simpan",
    "Apakah Anda yakin ingin menyimpan Surat Jalan ini?",
    executeSave
  );
};

const handlePrintConfirm = () => {
  const routeData = router.resolve({
    name: "SjWorkshopPrint",
    params: { nomor: printConfirmNomor.value },
  });
  window.open(routeData.href, "_blank");
  isPrintConfirmVisible.value = false;
  router.push({ name: "SjWorkshop" });
};

const handlePrintCancel = () => {
  isPrintConfirmVisible.value = false;
  router.push({ name: "SjWorkshop" });
};

const resetForm = () => {
  Object.assign(header, {
    nomor: "",
    tanggal: format(new Date(), "yyyy-MM-dd"),
    store: { kode: "", nama: "" },
    soNomor: "",
    keterangan: "",
    rute: "",
  });
  items.value = [];
  addNewRow();
  markAsSaved();
  toast.info("Formulir dibersihkan.");
};

const handleCancel = () => {
  showConfirmation(
    "Konfirmasi Batal",
    "Data inputan yang belum disimpan akan hilang. Lanjutkan?",
    resetForm
  );
};

const closeForm = () => {
  markAsSaved();
  router.push({ name: "SjWorkshop" });
};

const handleClose = () => {
  showConfirmation(
    "Konfirmasi Tutup",
    "Tutup form? Perubahan yang belum disimpan akan hilang.",
    closeForm
  );
};

watch(
  [header, items],
  () => {
    if (isLoading.value || isSaving.value) return;
    const hasHeader = header.store.kode !== "" || header.keterangan.trim() !== "";
    const hasItems = items.value.some((i) => i.kode !== "");
    uiStore.setUnsavedChanges(hasHeader || hasItems);
  },
  { deep: true }
);

onMounted(async () => {
  markAsSaved();
  if (!authStore.can(MENU_ID, requiredPermission.value)) {
    toast.error("Anda tidak memiliki hak akses untuk halaman ini.");
    router.push({ name: "SjWorkshop" });
    return;
  }

  if (isEditMode.value) {
    const nomor = route.params.nomor as string;
    try {
      const response = await api.get(`/operasional/workshop/sj-workshop-form/${nomor}`);
      const data = response.data;
      header.nomor = data.header.nomor;
      header.tanggal = format(new Date(data.header.tanggal), "yyyy-MM-dd");
      header.store = { kode: data.header.store_kode, nama: data.header.store_nama };
      header.soNomor = data.header.soNomor || "";
      header.keterangan = data.header.keterangan;
      header.rute = data.header.rute || "";

      const itemsDok = data.items as ItemResponse[];
      const daftarSo = header.soNomor ? await muatItemSo(header.soNomor, header.nomor) : [];
      const sama = (a: { kode: string; ukuran: string }, b: { kode: string; ukuran: string }) =>
        a.kode === b.kode && a.ukuran === b.ukuran;

      const gabungan: Item[] = daftarSo.map((r) => {
        const dok = itemsDok.find((d) => sama(d, r));
        return dok ? { ...r, jumlah: Number(dok.jumlah || 0) } : r;
      });
      for (const d of itemsDok) {
        if (daftarSo.some((r) => sama(r, d))) continue;
        gabungan.push({
          id: Date.now() + Math.random(),
          kode: d.kode,
          nama: d.nama,
          ukuran: d.ukuran,
          stok: Number(d.stok || 0),
          jumlah: Number(d.jumlah || 0),
          barcode: d.barcode || "",
          jumlahSo: Number(d.sisa || 0),
        });
      }
      items.value = gabungan;
    } catch {
      toast.error("Gagal memuat data Surat Jalan.");
      router.back();
    }
  }
  addNewRow();
  isLoading.value = false;
  await nextTick();
  markAsSaved();
});
</script>

<template>
  <PageLayout :title="pageTitle" desktop-mode icon="mdi-truck-fast-outline">
    <template #header-actions>
      <v-btn
        size="small"
        prepend-icon="mdi-content-save"
        class="btn-primary-red"
        :loading="isSaving"
        :disabled="!authStore.can(MENU_ID, requiredPermission)"
        @click="handleSave"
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
      <!-- Kolom Kiri: Header SJ -->
      <div class="left-column">
        <div class="desktop-form-section header-section panel-card">
          <div class="panel-heading">
            <span>Informasi Surat Jalan Workshop</span>
            <v-chip size="x-small" color="red-darken-4" variant="tonal" class="font-weight-bold">
              {{ authStore.user?.cabang || "-" }}
            </v-chip>
          </div>

          <div class="kv-grid">
            <div class="kv-box">
              <span class="kv-label">Nomor SJ</span>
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
            label="Tanggal"
            type="date"
            variant="outlined"
            density="compact"
            hide-details
            class="form-field"
            :disabled="isEditMode"
          />

          <v-text-field
            v-model="header.store.kode"
            label="Ke Store Tujuan (dari SO) *"
            readonly
            variant="outlined"
            density="compact"
            hide-details
            class="form-field"
            placeholder="Terisi otomatis setelah memilih SO"
            prepend-inner-icon="mdi-lock-outline"
          />

          <!-- Kartu Pratinjau Store Tujuan -->
          <div class="target-store-card">
            <div class="target-card-title">Store Tujuan</div>
            <template v-if="header.store.kode">
              <div class="target-store-code">{{ header.store.kode }}</div>
              <div class="target-store-name">{{ header.store.nama }}</div>
            </template>
            <div v-else class="target-store-empty">
              Pilih store tujuan melalui kolom di atas sebelum menyimpan surat jalan.
            </div>
          </div>

          <v-text-field
            v-model="header.soNomor"
            label="No. SO Jasa Workshop * (LHK sudah lengkap)"
            readonly
            variant="outlined"
            density="compact"
            hide-details
            class="form-field"
            placeholder="Klik untuk cari SO..."
            prepend-inner-icon="mdi-file-document-outline"
            append-inner-icon="mdi-magnify"
            :disabled="isEditMode"
            @click="!isEditMode && (dialog.soSearch = true)"
            @click:append-inner="!isEditMode && (dialog.soSearch = true)"
          />

          <v-select
            v-model="header.rute"
            label="Rute Pengiriman *"
            :items="RUTE_OPTIONS"
            :hint="
              header.rute === 'VIA DC'
                ? 'Barang dititipkan ke DC. DC yang membuat manifest ke store.'
                : header.rute === 'VIA EKSPEDISI'
                ? 'Dikirim sendiri oleh workshop lewat kurir ekspedisi.'
                : 'Pilih cara barang dikirim ke store.'
            "
            persistent-hint
            variant="outlined"
            density="compact"
            class="form-field"
          />

          <v-textarea
            v-model="header.keterangan"
            label="Keterangan"
            variant="outlined"
            rows="3"
            density="compact"
            hide-details
            placeholder="Catatan pengiriman barang ke store..."
            class="form-field"
          />
        </div>
      </div>

      <!-- Kolom Kanan: Scanner, Tabel Barang & Bar Total -->
      <div class="right-column">
        <div class="scanner-wrapper">
          <v-text-field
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
            @keydown.enter.prevent="handleBarcodeScan"
          />
        </div>

        <div class="table-panel">
          <div class="table-panel-header">
            <div class="d-flex align-center ga-3">
              <span class="table-panel-title">Detail Barang Kirim</span>
              <span v-if="statusWarn" class="legend-amber">
                <span class="legend-dot-amber" />
                {{ statusLabel }}
              </span>
            </div>
            <v-btn
              size="x-small"
              prepend-icon="mdi-plus"
              class="btn-header-action"
              @click="addNewRow"
            >
              Tambah Baris
            </v-btn>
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
                <tr :class="rowClass(item)">
                  <td class="text-center tabular-num">{{ index + 1 }}</td>

                  <td>
                    <v-text-field
                      v-model="item.kode"
                      variant="underlined"
                      density="compact"
                      hide-details
                      readonly
                      placeholder="Scan barcode..."
                      class="cell-input"
                    />
                  </td>

                  <td>{{ item.nama }}</td>

                  <td class="text-center">
                    <span v-if="item.ukuran" class="size-tag">{{ item.ukuran }}</span>
                  </td>

                  <td class="text-end tabular-num">
                    {{ item.kode ? Number(item.stok || 0).toLocaleString("id-ID") : "" }}
                  </td>

                  <td v-if="header.soNomor" class="text-end tabular-num font-weight-bold">
                    {{ item.kode ? Number(item.jumlahSo || 0).toLocaleString("id-ID") : "" }}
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
                      :class="jumlahClass(item)"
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
              <span class="sum-label">Tujuan Kirim</span>
              <span class="sum-val text-truncate sum-val-tujuan">
                {{
                  header.store.kode
                    ? `${header.store.kode} - ${header.store.nama}`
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

    <SoSearchModal
      v-if="dialog.soSearch"
      cabang="ALL"
      source="sj-workshop-lhk"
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
        <v-card-text class="pa-4 confirm-body">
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

    <!-- Dialog Cetak Setelah Simpan -->
    <v-dialog v-model="isPrintConfirmVisible" max-width="420px" persistent>
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="confirm-title">
          <div class="d-flex align-center ga-2">
            <v-icon size="18" color="white">mdi-check-circle-outline</v-icon>
            <span>Berhasil Disimpan</span>
          </div>
        </div>
        <v-card-text class="pa-4 confirm-body">
          SJ Workshop <strong>{{ printConfirmNomor }}</strong> berhasil disimpan.<br /><br />
          Apakah Anda ingin mencetak dokumen ini?
        </v-card-text>
        <v-card-actions class="pa-3 confirm-actions">
          <v-spacer />
          <v-btn class="btn-header-action" size="small" @click="handlePrintCancel">Tidak</v-btn>
          <v-btn class="btn-primary-red" size="small" @click="handlePrintConfirm">
            Ya, Cetak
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

.sum-val-tujuan {
  max-width: 200px;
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
