<script setup lang="ts">
import { ref, onMounted, computed, nextTick, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import api from "@/services/api";
import PageLayout from "@/components/PageLayout.vue";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import { useUnsavedChanges } from "@/composables/useUnsavedChanges";
import { format, parseISO } from "date-fns";
import SoSearchModal from "@/components/lookup/SoSearchModal.vue";
import CustomerSearchModal from "@/components/lookup/CustomerSearchModal.vue";
import ProductSidePanel from "@/components/panel/ProductSidePanel.vue";
import type { ProductPanelSelection } from "@/components/panel/ProductSidePanel.vue";
import { AxiosError } from "axios";
import axios from "axios";

interface Customer {
  kode: string;
  nama: string;
  alamat: string;
}

interface FormHeader {
  nomor: string;
  tanggal: string;
  soNomor: string;
  customer: Customer | null;
  keterangan: string;
  dropShipping: boolean;
  workshopKode: string;
  workshopNama?: string;
  nomorMwk?: string;
  gudang?: { kode: string; nama?: string };
}

interface Item {
  id: number;
  kode: string;
  nama: string;
  ukuran?: string;
  stokmin?: number;
  stokmax?: number;
  sudahminta?: number;
  sj?: number;
  stok?: number;
  mino?: number;
  jumlah?: number;
  barcode?: string;
  harga?: number;
  alokasi_id?: number;
}

interface SoItem {
  kode: string;
  nama: string;
  ukuran?: string;
  stokmin?: number;
  stokmax?: number;
  sudahminta?: number;
  sj?: number;
  stok?: number;
  mino?: number;
  jumlah?: number; // jumlah otomatis (mintaan)
  barcode?: string;
}

interface SoDetailsResponse {
  items: SoItem[];
  customer: Customer;
}

interface SoSelection {
  Nomor: string;
  Customer: string;
  KdCus: string;
  Alamat: string;
}

interface MintaBarangHeader {
  nomor: string;
  tanggal: string;
  soNomor?: string;
  customer?: Customer;
  keterangan?: string;
  dropShipping?: boolean;
  workshopKode?: string;
  workshopNama?: string;
  nomorMwk?: string;
}

interface MintaBarangItem {
  id: number;
  kode: string;
  nama: string;
  ukuran?: string;
  stokmin?: number;
  stokmax?: number;
  sudahminta?: number;
  sj?: number;
  stok?: number;
  mino?: number;
  jumlah?: number;
  barcode?: string;
  harga?: number; // tambahkan properti harga
  diskonPersen?: number;
  diskonRp?: number;
  total?: number;
}

interface AlokasiItem {
  alokasi_id: number;
  kode: string;
  nama: string;
  ukuran?: string;
  qty_alokasi: number;
  barcode?: string;
  harga?: number;
}

interface LoadMintaBarangResponse {
  header: MintaBarangHeader;
  items: MintaBarangItem[];
}

const router = useRouter();
const route = useRoute();
const toast = useToast();
const authStore = useAuthStore();
const uiStore = useUiStore();
const { markAsSaved } = useUnsavedChanges();
const MENU_ID = "37";

const isEditMode = computed(() => !!route.params.nomor);
const isKpr = computed(() => authStore.user?.cabang === "KPR");
// Ubah ke true setelah fase 2 (SJ DC ke workshop + Terima Workshop) selesai dan dites.
const DROP_SHIPPING_AKTIF = true;

interface WorkshopOption {
  kode: string;
  nama: string;
}
const workshopOptions = ref<WorkshopOption[]>([]);
const workshopItems = computed(() =>
  workshopOptions.value.map((w) => ({ title: `${w.kode} - ${w.nama}`, value: w.kode }))
);

const loadWorkshops = async () => {
  try {
    const response = await api.get<WorkshopOption[]>("/minta-barang-form/lookup/workshop");
    workshopOptions.value = response.data;
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      toast.error(err.response.data?.message || "Gagal memuat daftar Workshop.");
    } else {
      toast.error("Gagal memuat daftar Workshop.");
    }
  }
};

const onToggleDropShipping = (aktif: boolean | null) => {
  if (!aktif) formHeader.value.workshopKode = "";
};
const pageTitle = computed(() =>
  isEditMode.value ? "Ubah Minta Barang ke DC" : "Buat Minta Barang ke DC"
);
const grandTotalQty = computed(() => {
  return items.value.reduce((sum, item) => sum + (Number(item.jumlah) || 0), 0);
});
const hasItems = computed(() => items.value.some((item) => item.kode));
const jumlahBaris = computed(() => items.value.filter((item) => item.kode).length);

// KPR (buat baru): "Minta Otomatis" = sisa qty SO. Melebihi ini ditolak server.
const isQtyMelebihi = (item: Item) =>
  isKpr.value && !isEditMode.value && (Number(item.jumlah) || 0) > (Number(item.mino) || 0);

// Batas per dokumen. KPR ikut batas ini untuk dokumen baru (SO besar dipecah ke beberapa dokumen);
// dokumen KPR lama yang sudah lebih dari 120 tetap boleh diubah, validasinya ada di server.
const MAKS_QTY = 120;
const batasBerlaku = computed(() => !isKpr.value || !isEditMode.value);

const initialHeaderState: FormHeader = {
  nomor: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  soNomor: "",
  customer: null,
  keterangan: "",
  dropShipping: false,
  workshopKode: "",
};

const formHeader = ref<FormHeader>({ ...initialHeaderState });
const items = ref<Item[]>([]);
const isLoading = ref(true);
const isSaving = ref(false);
const isSoSearchVisible = ref(false);
const isCustomerSearchVisible = ref(false);
const isProductPanelVisible = ref(false);
const activeRowIndex = ref(0);
const isConfirmDialogVisible = ref(false);
const confirmText = ref("");
const pendingAction = ref<(() => void) | null>(null);
const scannedBarcode = ref("");

const tableHeaders = [
  { title: "Kode Barang", key: "kode", width: "250px" },
  { title: "Nama Barang", key: "nama", minWidth: "250px" },
  { title: "Ukuran", key: "ukuran", width: "30px" },
  { title: "Stok Min", key: "stokmin", align: "end", width: "30px" },
  { title: "Stok Max", key: "stokmax", align: "end", width: "30px" },
  { title: "Sudah Minta", key: "sudahminta", align: "end", width: "30px" },
  { title: "SJ Blm Diterima", key: "sj", align: "end", width: "30px" },
  { title: "Stok", key: "stok", align: "end", width: "30px" },
  { title: "Minta Otomatis", key: "mino", align: "end", width: "30px" },
  { title: "Jumlah", key: "jumlah", align: "end", width: "40px" },
  { title: "Barcode", key: "barcode", width: "100px" },
  { title: "Aksi", key: "actions", sortable: false, width: "40px" },
] as const;

const addNewRow = () => {
  const lastItem = items.value[items.value.length - 1];
  if (!lastItem || lastItem.kode) {
    items.value.push({
      id: Date.now(),
      kode: "",
      nama: "",
      jumlah: 0,
    });
  }
};

const removeRow = (id: number) => {
  items.value = items.value.filter((item) => item.id !== id);
};

const resetForm = () => {
  formHeader.value = { ...initialHeaderState };
  items.value = [];
  addNewRow();
  markAsSaved();
};

const openProductSearch = (index: number) => {
  if (isKpr.value) return; // KPR: barang hanya dari SO
  activeRowIndex.value = index;
  isProductPanelVisible.value = true;
};

const onPanelProductsAdded = (selections: ProductPanelSelection[]) => {
  selections.forEach((sel) => {
    // Cek duplikat kode+ukuran — kalau sudah ada, tambahkan qty-nya saja
    const existing = items.value.find(
      (item) => item.kode === sel.kode && item.ukuran === sel.ukuran
    );
    if (existing) {
      existing.jumlah = (existing.jumlah || 0) + sel.jumlah;
      return;
    }

    const newItem: Item = {
      id: Date.now() + Math.random(),
      kode: sel.kode,
      nama: sel.nama,
      ukuran: sel.ukuran || "-",
      stok: sel.stok || 0,
      harga: sel.harga || 0,
      jumlah: sel.jumlah,
      barcode: sel.barcode || sel.kode,
      stokmin: 0,
      stokmax: 0,
      sudahminta: 0,
      sj: 0,
      mino: 0,
    };

    const emptyIdx = items.value.findIndex((item) => !item.kode);
    if (emptyIdx !== -1) {
      items.value.splice(emptyIdx, 1, newItem);
    } else {
      items.value.push(newItem);
    }
  });

  addNewRow();
};

const openCustomerSearch = () => {
  // Customer hanya bisa dipilih jika belum ada SO; KPR: customer ikut SO
  if (!formHeader.value.soNomor && !isKpr.value) {
    isCustomerSearchVisible.value = true;
  }
};

const onCustomerSelected = (customer: Customer) => {
  formHeader.value.customer = customer;
  isCustomerSearchVisible.value = false;
};

const loadSoDetails = async (so: SoSelection) => {
  isSoSearchVisible.value = false;
  formHeader.value.soNomor = so.Nomor;
  formHeader.value.customer = {
    kode: so.KdCus,
    nama: so.Customer,
    alamat: so.Alamat,
  };
  isLoading.value = true;

  try {
    const response = await api.get<SoDetailsResponse>(
      `/minta-barang-form/lookup/so-details/${so.Nomor}`
    );

    items.value = response.data.items.map((item: SoItem, index: number) => ({
      id: Date.now() + index,
      kode: item.kode,
      nama: item.nama,
      ukuran: item.ukuran,
      stokmin: item.stokmin,
      stokmax: item.stokmax,
      sudahminta: item.sudahminta,
      sj: item.sj,
      stok: item.stok,
      mino: item.mino,
      jumlah: item.jumlah, // dari backend (mino)
      barcode: item.barcode,
    }));

    formHeader.value.customer = response.data.customer;

    addNewRow();
  } catch (err: unknown) {
    formHeader.value.soNomor = "";
    formHeader.value.customer = null;
    items.value = [];
    addNewRow();
    if (axios.isAxiosError(err) && err.response) {
      toast.error(err.response.data?.message || "Gagal memuat detail SO.");
    } else {
      toast.error("Gagal memuat detail SO.");
    }
  } finally {
    isLoading.value = false;
  }
};

const openSoSearch = () => {
  if (!isEditMode.value) isSoSearchVisible.value = true;
};

const onSoSelected = (so: SoSelection) => {
  isSoSearchVisible.value = false;
  if (so.Nomor === formHeader.value.soNomor) return;
  if (hasItems.value) {
    showConfirmation(
      () => loadSoDetails(so),
      "Mengganti SO akan mengosongkan daftar barang yang sudah terisi. Lanjutkan?"
    );
    return;
  }
  loadSoDetails(so);
};

const selectOnFocus = (e: FocusEvent) => {
  (e.target as HTMLInputElement).select();
};

const showConfirmation = (action: () => void, text: string) => {
  pendingAction.value = action;
  confirmText.value = text;
  isConfirmDialogVisible.value = true;
};
const executePendingAction = () => {
  if (pendingAction.value) {
    pendingAction.value();
  }
  isConfirmDialogVisible.value = false;
};
const closeConfirmDialog = () => {
  isConfirmDialogVisible.value = false;
  pendingAction.value = null;
};
const closeForm = () => {
  router.push("/transaksi/internal/minta-barang");
};

const loadDataForEdit = async (nomor: string) => {
  isLoading.value = true;
  try {
    const response = await api.get<LoadMintaBarangResponse>(`/minta-barang-form/${nomor}`);
    const { header, items: loadedItems } = response.data;

    // Isi header form
    formHeader.value = {
      ...formHeader.value,
      ...header,
      tanggal: format(parseISO(header.tanggal), "yyyy-MM-dd"),
    };

    // Isi grid
    items.value = loadedItems.map((item: MintaBarangItem) => ({
      ...item,
      id: Date.now() + Math.random(),
    }));

    addNewRow();

    if (formHeader.value.dropShipping && workshopOptions.value.length === 0) {
      await loadWorkshops();
    }

    if (formHeader.value.dropShipping && !formHeader.value.soNomor) {
      toast.error("No. Pesanan (SO Jasa) wajib diisi untuk Drop Shipping ke workshop.");
      return;
    }

    await nextTick();
    markAsSaved();
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      toast.error(err.response.data?.message || "Gagal memuat data.");
    } else {
      toast.error("Gagal memuat data.");
    }
    router.back();
  } finally {
    isLoading.value = false;
  }
};

const save = () => {
  // 1. Cek Izin Akses
  if (!authStore.can(MENU_ID, isEditMode.value ? "edit" : "insert")) {
    toast.error("Anda tidak memiliki izin untuk menyimpan data ini.");
    return;
  }

  // [FIX] Hanya cek tanggal hari ini jika buat BARU
  if (!isEditMode.value) {
    const today = format(new Date(), "yyyy-MM-dd");
    if (formHeader.value.tanggal !== today) {
      toast.error(`Tanggal transaksi harus hari ini (${today}).`);
      return;
    }
  }

  // 2. KPR: wajib menunjuk SO (customer ikut dari SO)
  if (isKpr.value && !formHeader.value.soNomor) {
    toast.error("Cabang KPR wajib memilih No. Pesanan (SO).");
    return;
  }

  // 3. Validasi Detail Barang
  const validItems = items.value.filter((item) => item.kode);
  if (validItems.length === 0) {
    toast.error("Detail barang harus diisi minimal 1 baris.");
    return;
  }

  const totalQty = validItems.reduce((sum, item) => sum + (item.jumlah || 0), 0);
  if (totalQty === 0) {
    toast.error("Jumlah minta masih kosong semua.");
    return;
  }

  // 4. Validasi Batas Maksimal per dokumen
  if (batasBerlaku.value && totalQty > MAKS_QTY) {
    toast.error(
      isKpr.value
        ? `Total permintaan ${totalQty} pcs melebihi batas ${MAKS_QTY} pcs per dokumen. Kurangi qty, sisa SO diminta di dokumen berikutnya.`
        : `Total permintaan melebihi batas ${MAKS_QTY} pcs. (Total saat ini: ${totalQty})`
    );
    return;
  }

  if (formHeader.value.dropShipping && !formHeader.value.workshopKode) {
    toast.error("Pilih Workshop tujuan drop shipping.");
    return;
  }

  // 5. Konfirmasi Simpan
  showConfirmation(executeSave, "Anda yakin ingin menyimpan data Minta Barang ini?");
};

const executeSave = async () => {
  isSaving.value = true;
  try {
    const payload = {
      header: formHeader.value,
      items: items.value.filter((item) => item.kode && (item.jumlah || 0) > 0),
      isNew: !isEditMode.value,
    };
    const response = await api.post("/minta-barang-form/save", payload);
    toast.success(response.data.message);
    markAsSaved();
    router.push("/transaksi/internal/minta-barang");
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      toast.error(err.response.data?.message || "Gagal menyimpan data.");
    } else {
      toast.error("Gagal menyimpan data.");
    }
  } finally {
    isSaving.value = false;
  }
};

const handleBarcodeScan = async () => {
  // Validasi dasar: gudang dan barcode harus ada
  const gudangKode = authStore.user?.cabang; // Menggunakan gudang dari user yang login
  if (!gudangKode) {
    toast.error("Gudang tidak terdefinisi, tidak bisa scan barcode!");
    return;
  }
  const barcode = scannedBarcode.value;
  if (!barcode) return;

  if (!isKpr.value && grandTotalQty.value >= 120) {
    toast.error("Batas maksimal 120 pcs per permintaan telah tercapai.");
    scannedBarcode.value = "";
    return;
  }

  // Cek apakah item dengan barcode yang sama sudah ada di grid
  const existingItem = items.value.find((item) => item.barcode === barcode && item.kode);
  if (existingItem) {
    // Jika sudah ada, cukup tambahkan jumlahnya
    existingItem.jumlah = (existingItem.jumlah || 0) + 1;
    toast.info(`Jumlah untuk ${existingItem.nama} ditambah menjadi ${existingItem.jumlah}`);
    scannedBarcode.value = ""; // Kosongkan input scanner
    return;
  }

  try {
    // --- PERUBAHAN ENDPOINT ---
    // Panggil endpoint baru yang spesifik untuk minta barang
    const response = await api.get<MintaBarangItem>(`/minta-barang-form/by-barcode/${barcode}`, {
      params: { gudang: gudangKode },
    });

    const product = response.data;

    // Cari baris kosong pertama di grid untuk diisi
    const emptyRowIndex = items.value.findIndex((item) => !item.kode);
    if (emptyRowIndex !== -1) {
      // --- PENYESUAIAN KOLOM ---
      // Ganti baris kosong dengan data produk, termasuk nilai default untuk kolom yang tidak ada dari API
      items.value.splice(emptyRowIndex, 1, {
        id: Date.now(),
        kode: product.kode,
        nama: product.nama,
        ukuran: product.ukuran,
        stok: product.stok,
        harga: product.harga,
        barcode: product.barcode,
        jumlah: 1, // Jumlah awal saat scan
        // Kolom tambahan dari grid Minta Barang diisi nilai default
        stokmin: 0,
        stokmax: 0,
        sudahminta: 0,
        sj: 0,
        mino: 0,
      });
      addNewRow(); // Tambah baris kosong baru di akhir
    } else {
      toast.error("Tidak ada baris kosong untuk menambahkan item baru.");
    }
  } catch (err: unknown) {
    if (err instanceof AxiosError) {
      toast.error(err.response?.data?.message || `Barcode ${barcode} tidak valid.`);
    } else {
      toast.error(`Barcode ${barcode} tidak valid.`);
    }
  } finally {
    scannedBarcode.value = ""; // Selalu kosongkan input scanner
  }
};

const handleKodeKeydown = (e: KeyboardEvent, index: number) => {
  if (e.key === "F1" || e.key === "F2") {
    e.preventDefault();
    openProductSearch(index);
  }
};

// --- WATCHERS (UNSAVED CHANGES) ---
watch(
  [formHeader, items],
  () => {
    // Abaikan saat loading awal atau saving
    if (isLoading.value || isSaving.value) return;

    // Cek apakah form "kotor"
    // 1. Header: Customer dipilih atau Keterangan diisi
    const hasHeader =
      formHeader.value.customer !== null || formHeader.value.keterangan.trim() !== "";

    // 2. Items: Ada minimal 1 baris yang valid (kode terisi)
    const hasItems = items.value.some((i) => i.kode !== "");

    if (hasHeader || hasItems) {
      uiStore.setUnsavedChanges(true);
    } else {
      // Jika kembali kosong bersih
      uiStore.setUnsavedChanges(false);
    }
  },
  { deep: true }
);

onMounted(async () => {
  markAsSaved();

  if (!authStore.can(MENU_ID, isEditMode.value ? "edit" : "insert")) {
    toast.error(
      `Anda tidak memiliki izin untuk ${isEditMode.value ? "mengubah" : "membuat"} data ini.`
    );
    router.back(); // Lempar user kembali ke halaman sebelumnya
    return;
  }

  if (DROP_SHIPPING_AKTIF) await loadWorkshops();

  const nomor = route.params.nomor as string;
  const { alokasiIds } = route.query; // Ambil ID dari query param

  if (isEditMode.value && nomor) {
    await loadDataForEdit(nomor);
  } else if (alokasiIds) {
    // === ALUR AUTO-POPULATE ===
    await loadFromAutomasi(String(alokasiIds).split(","));
  } else {
    resetForm();
    isLoading.value = false;
  }
});

// Fungsi baru untuk mengambil data alokasi
const loadFromAutomasi = async (ids: string[]) => {
  isLoading.value = true;
  try {
    const response = await api.post("/minta-barang-form/convert-alokasi", { ids });

    // Auto-isi grid
    items.value = (response.data as AlokasiItem[]).map((item, index) => ({
      id: Date.now() + index,
      alokasi_id: item.alokasi_id,
      kode: item.kode,
      nama: item.nama,
      ukuran: item.ukuran,
      jumlah: item.qty_alokasi, // Otomatis terisi jatahnya
      stokmin: 0,
      stokmax: 0,
      sudahminta: 0,
      sj: 0,
      stok: 0, // Bisa di-fetch detail lagi jika perlu
      mino: 0,
      barcode: item.barcode || "",
      harga: item.harga || 0,
    }));

    addNewRow();
    toast.success("Data alokasi berhasil dimuat. Silakan review jumlah.");
  } catch {
    toast.error("Gagal memuat data alokasi.");
  } finally {
    isLoading.value = false;
  }
};
</script>

<template>
  <PageLayout :title="pageTitle" desktop-mode icon="mdi-playlist-plus">
    <template #header-actions>
      <v-btn
        v-if="!isKpr"
        class="btn-header-action"
        variant="tonal"
        size="small"
        prepend-icon="mdi-cart-plus"
        @click="isProductPanelVisible = true"
      >
        Cari Produk
      </v-btn>
      <v-btn
        class="btn-primary-red"
        variant="flat"
        size="small"
        prepend-icon="mdi-content-save"
        :loading="isSaving"
        @click="save"
      >
        Simpan
      </v-btn>
      <v-btn
        class="btn-header-action"
        variant="tonal"
        size="small"
        prepend-icon="mdi-refresh"
        @click="showConfirmation(resetForm, 'Batalkan perubahan dan kosongkan form?')"
      >
        Batal
      </v-btn>
      <v-btn
        class="btn-header-action"
        variant="tonal"
        size="small"
        prepend-icon="mdi-close"
        @click="
          showConfirmation(closeForm, 'Tutup form? Perubahan yang belum disimpan akan hilang.')
        "
      >
        Tutup
      </v-btn>
    </template>

    <div class="form-grid-container">
      <div class="left-column">
        <div class="panel">
          <div class="panel-title">Dokumen</div>
          <div class="panel-body">
            <div class="kv">
              <span class="kv-label">Nomor</span>
              <span class="kv-value">{{ formHeader.nomor || "Otomatis saat disimpan" }}</span>
            </div>
            <v-text-field
              class="form-field"
              :class="{ 'is-locked': isEditMode }"
              label="Tanggal"
              v-model="formHeader.tanggal"
              type="date"
              variant="outlined"
              density="compact"
              hide-details
              :readonly="isEditMode"
              :min="!isEditMode ? format(new Date(), 'yyyy-MM-dd') : undefined"
              :max="!isEditMode ? format(new Date(), 'yyyy-MM-dd') : undefined"
            />
          </div>
        </div>

        <div class="panel">
          <div class="panel-title">Referensi</div>
          <div class="panel-body">
            <v-text-field
              class="form-field is-clickable"
              :class="{ 'is-locked': isEditMode }"
              :label="isKpr ? 'No. Pesanan (SO) * (Wajib)' : 'No. Pesanan'"
              v-model="formHeader.soNomor"
              readonly
              variant="outlined"
              density="compact"
              hide-details
              placeholder="Klik atau tekan F1 untuk mencari..."
              append-inner-icon="mdi-magnify"
              @click="openSoSearch"
              @keydown.f1.prevent="openSoSearch"
            />
            <v-text-field
              v-if="!isKpr && !formHeader.soNomor"
              class="form-field is-clickable"
              label="Customer"
              :model-value="formHeader.customer?.kode"
              readonly
              variant="outlined"
              density="compact"
              hide-details
              placeholder="Klik untuk mencari..."
              @click="openCustomerSearch"
            />
            <div v-if="formHeader.customer || isKpr" class="customer-card">
              <template v-if="formHeader.customer">
                <div class="customer-name">{{ formHeader.customer.nama }}</div>
                <div class="customer-meta">{{ formHeader.customer.kode }}</div>
                <div class="customer-meta">{{ formHeader.customer.alamat }}</div>
              </template>
              <div v-else class="customer-meta">Terisi otomatis dari SO</div>
            </div>
          </div>
        </div>

        <div v-if="DROP_SHIPPING_AKTIF || formHeader.dropShipping" class="panel">
          <div class="panel-title">Pengiriman</div>
          <div class="panel-body">
            <v-switch
              class="switch-field"
              v-model="formHeader.dropShipping"
              label="Drop Shipping ke Workshop"
              color="primary"
              density="compact"
              hide-details
              :disabled="isEditMode"
              @update:model-value="onToggleDropShipping"
            />
            <v-select
              v-if="formHeader.dropShipping"
              class="form-field"
              :class="{ 'is-locked': isEditMode }"
              label="Workshop Tujuan *"
              v-model="formHeader.workshopKode"
              :items="workshopItems"
              variant="outlined"
              density="compact"
              hide-details
              :readonly="isEditMode"
            />
            <div v-if="formHeader.nomorMwk" class="kv">
              <span class="kv-label">No. MWK</span>
              <span class="kv-value">{{ formHeader.nomorMwk }}</span>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-title">Keterangan</div>
          <div class="panel-body">
            <v-textarea
              class="form-field"
              v-model="formHeader.keterangan"
              variant="outlined"
              density="compact"
              hide-details
              rows="3"
            />
          </div>
        </div>
      </div>

      <div class="right-column">
        <div v-if="!isKpr" class="scanner-wrapper">
          <v-text-field
            class="form-field"
            v-model="scannedBarcode"
            label="Scan Barcode di Sini..."
            placeholder="Input barcode lalu tekan Enter"
            variant="outlined"
            density="compact"
            prepend-inner-icon="mdi-barcode-scan"
            hide-details
            clearable
            @keydown.enter.prevent="handleBarcodeScan"
          />
        </div>

        <div class="table-scroll-wrapper">
          <div v-if="!hasItems && !isLoading" class="empty-state">
            <v-icon
              :icon="isKpr ? 'mdi-file-search-outline' : 'mdi-package-variant-closed'"
              size="40"
              class="empty-icon"
            />
            <div class="empty-title">Belum ada barang yang diminta</div>
            <div class="empty-text">
              <template v-if="isKpr">
                Pilih No. Pesanan (SO). Barang dan sisa qty yang bisa diminta terisi otomatis.
              </template>
              <template v-else>
                Scan barcode, cari produk, atau pilih No. Pesanan untuk memuat barang dari SO.
              </template>
            </div>
            <div class="empty-actions">
              <v-btn
                :class="isKpr ? 'btn-primary-red' : 'btn-header-action'"
                :variant="isKpr ? 'flat' : 'tonal'"
                size="small"
                prepend-icon="mdi-magnify"
                @click="openSoSearch"
              >
                Pilih No. Pesanan
              </v-btn>
              <v-btn
                v-if="!isKpr"
                class="btn-header-action"
                variant="tonal"
                size="small"
                prepend-icon="mdi-cart-plus"
                @click="isProductPanelVisible = true"
              >
                Cari Produk
              </v-btn>
            </div>
          </div>

          <v-data-table
            v-else
            :headers="tableHeaders"
            :items="items"
            :loading="isLoading"
            density="compact"
            class="desktop-table fill-height-table"
            fixed-header
            :items-per-page="-1"
          >
            <template v-slot:[`item.kode`]="{ item, index }">
              <span v-if="isKpr" class="kode-teks">{{ item.kode }}</span>
              <v-text-field
                v-else
                v-model="item.kode"
                variant="underlined"
                density="compact"
                hide-details
                placeholder="Cari produk..."
                append-inner-icon="mdi-magnify"
                @click:append-inner="openProductSearch(index)"
                @keydown="handleKodeKeydown($event, index)"
              />
            </template>

            <template v-slot:[`item.nama`]="{ item }">
              <span class="nama-barang" :title="item.nama">{{ item.nama }}</span>
            </template>

            <template v-slot:[`item.jumlah`]="{ item }">
              <v-text-field
                v-model.number="item.jumlah"
                type="number"
                min="0"
                variant="underlined"
                density="compact"
                hide-details
                class="text-end"
                :class="{ 'qty-melebihi': isQtyMelebihi(item) }"
                :title="isQtyMelebihi(item) ? 'Melebihi sisa qty SO (Minta Otomatis)' : ''"
                @focus="selectOnFocus"
              />
            </template>

            <template v-slot:[`item.actions`]="{ item }">
              <v-btn
                v-if="item.kode"
                icon="mdi-delete"
                size="x-small"
                variant="text"
                color="error"
                title="Hapus baris"
                @click="removeRow(item.id)"
              />
            </template>

            <template #bottom>
              <div class="table-footer">
                <span
                  >Baris: <span class="qty-total">{{ jumlahBaris }}</span></span
                >
                <span class="footer-sep">|</span>
                <span>Total Qty:</span>
                <span
                  class="qty-total"
                  :class="{ 'qty-over': batasBerlaku && grandTotalQty > MAKS_QTY }"
                >
                  {{ grandTotalQty }} / {{ MAKS_QTY }}
                </span>
              </div>
            </template>
          </v-data-table>
        </div>
      </div>
    </div>

    <SoSearchModal
      v-if="isSoSearchVisible"
      :cabang="authStore.user?.cabang || ''"
      @close="isSoSearchVisible = false"
      @selected="onSoSelected"
      source="minta-barang"
    />
    <CustomerSearchModal
      v-if="isCustomerSearchVisible"
      :gudang="authStore.user?.cabang || ''"
      @close="isCustomerSearchVisible = false"
      @customer-selected="onCustomerSelected"
    />
    <ProductSidePanel
      v-model="isProductPanelVisible"
      theme="red"
      :gudang="authStore.user?.cabang || ''"
      @products-added="onPanelProductsAdded"
    />

    <v-dialog v-model="isConfirmDialogVisible" max-width="400px" persistent>
      <v-card>
        <v-card-title class="confirm-title">Konfirmasi</v-card-title>
        <v-card-text class="confirm-text">{{ confirmText }}</v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" size="small" @click="closeConfirmDialog">
            Tidak
          </v-btn>
          <v-btn class="btn-primary-red" variant="flat" size="small" @click="executePendingAction">
            Ya, Lanjutkan
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
/* ===== Tema lokal + tata letak (DESIGN.md 10.3, 10.5) ===== */
.form-grid-container {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
  display: grid;
  grid-template-columns: 340px minmax(0, 1fr);
  gap: 12px;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;
}

.left-column,
.right-column {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.left-column {
  overflow-y: auto;
}

/* ===== Tombol (DESIGN.md 10.4) ===== */
.btn-primary-red {
  background: linear-gradient(135deg, #b71c1c, #8e0000) !important;
  color: #ffffff !important;
}

.btn-header-action {
  background: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  border: 1px solid rgba(183, 28, 28, 0.25);
  font-weight: 600;
}

.btn-header-action:hover {
  background: rgba(183, 28, 28, 0.14) !important;
}

.btn-header-action.v-btn--disabled {
  opacity: 0.4;
}

.btn-primary-red:focus-visible,
.btn-header-action:focus-visible {
  outline: 2px solid #b71c1c;
  outline-offset: 2px;
}

/* ===== Panel kiri ===== */
.panel {
  flex: none;
  border: 1px solid rgba(183, 28, 28, 0.15);
  border-radius: 10px;
  background: rgb(var(--v-theme-surface));
}

.panel-title {
  padding: 8px 12px;
  font-size: 12px;
  font-weight: 700;
  color: #b71c1c;
  border-bottom: 1px solid rgba(183, 28, 28, 0.15);
}

.panel-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
}

/* Blok info (data yang hanya ditampilkan) */
.kv {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.kv-label {
  font-size: 10px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.kv-value {
  font-size: 13px;
  font-weight: 700;
}

.customer-card {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 10px;
  border-left: 3px solid #b71c1c;
  border-radius: 0 8px 8px 0;
  background: rgba(183, 28, 28, 0.03);
}

.customer-name {
  font-size: 11px;
  font-weight: 700;
}

.customer-meta {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

/* ===== Field outlined bertema merah (DESIGN.md 10.5.2) ===== */
.form-field :deep(.v-field) {
  --v-field-border-radius: 8px;
  font-size: 11px;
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

.form-field :deep(.v-label) {
  font-size: 11px;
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

.form-field.is-clickable :deep(input) {
  cursor: pointer;
}

.form-field.is-locked {
  pointer-events: none;
}

.form-field.is-locked :deep(.v-field) {
  background-color: rgba(var(--v-theme-on-surface), 0.04) !important;
}

.form-field.is-locked :deep(.v-field__outline) {
  color: rgb(var(--v-theme-on-surface));
  --v-field-border-opacity: 0.15;
}

/* ===== Kolom kanan: scanner + tabel ===== */
.scanner-wrapper {
  max-width: 400px;
  flex: none;
}

.table-scroll-wrapper {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  overflow: hidden;
  border: 1px solid rgba(183, 28, 28, 0.15);
  border-radius: 10px;
}

.desktop-table {
  flex: 1 1 0;
  min-height: 0;
}

.desktop-table :deep(.v-table__wrapper) {
  overflow: auto;
}

.desktop-table :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 36px !important;
  white-space: nowrap;
  box-shadow: none !important;
  border-bottom: 2px solid #8e0000 !important;
}

.desktop-table :deep(thead th .v-icon) {
  color: #ffffff !important;
}

.desktop-table :deep(tbody td) {
  font-size: 11px !important;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.desktop-table :deep(tbody tr:nth-child(even)) {
  background: rgba(183, 28, 28, 0.025);
}

.desktop-table :deep(tbody tr:hover) {
  background: rgba(183, 28, 28, 0.07) !important;
}

/* Input sel tabel: underlined, 26px */
.desktop-table :deep(.v-field__input) {
  min-height: 26px;
  padding-top: 0;
  padding-bottom: 0;
  font-size: 11px;
}

.desktop-table :deep(input[type="number"]) {
  text-align: right;
}

.kode-teks {
  font-weight: 600;
}

.nama-barang {
  display: inline-block;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Footer total */
.table-footer {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  font-size: 11px;
  background: rgba(183, 28, 28, 0.03);
  border-top: 1px solid rgba(183, 28, 28, 0.15);
}

.qty-total {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.qty-over {
  color: #b26a00;
}

.footer-sep {
  color: rgba(183, 28, 28, 0.3);
}

/* Qty KPR melebihi sisa SO: amber, bukan merah */
.qty-melebihi :deep(input) {
  color: #b26a00;
  font-weight: 700;
}

/* ===== Empty state tabel ===== */
.empty-state {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 24px;
  text-align: center;
}

.empty-icon {
  color: rgba(183, 28, 28, 0.35);
}

.empty-title {
  font-size: 13px;
  font-weight: 700;
}

.empty-text {
  max-width: 360px;
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.empty-actions {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}

/* ===== Dialog konfirmasi (di-teleport, jadi warna ditulis eksplisit) ===== */
.confirm-title {
  font-size: 14px;
  font-weight: 700;
  color: #b71c1c;
}

.confirm-text {
  font-size: 12px;
}
</style>
