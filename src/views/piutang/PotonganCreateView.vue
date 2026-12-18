<script setup lang="ts">
import { ref, reactive, computed, onMounted, watch, nextTick } from "vue";
import { useRouter, useRoute } from "vue-router";
import { useAuthStore } from "@/stores/authStore";
import { format, parseISO } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import CustomerSearchModal from "@/components/lookup/CustomerSearchModal.vue";
import GudangSearchModal from "@/components/lookup/GudangSearchModal.vue";
import InvoiceSearchModal from "@/components/lookup/InvoiceSearchModal.vue";
import BiayaKirimSearchModal from "@/components/lookup/BiayaKirimSearchModal.vue";
import { useToast } from "vue-toastification";
import type { AxiosError } from "axios";
import api from "@/services/api";
import axios from "axios";
import { formatRupiah } from "@/utils/formatRupiah";

// --- Type Definitions ---
interface Customer {
  kode: string;
  nama: string;
  alamat: string;
  kota: string;
  telp: string;
  level: string;
  isFranchise?: boolean;
}

interface Gudang {
  kode: string;
  nama: string;
}

interface Akun {
  kode: string;
  nama: string;
  rekening: string;
}

interface PotonganHeader {
  nomor: string;
  tanggal: string;
  gudang: Gudang;
  customer: Customer;
  nominalPotongan: number;
  akun: Akun;
  sisaPotongan: number;
  totalTerbayar: number;
  [key: string]: string | number | Gudang | Customer | Akun | undefined;
}

interface PotonganDetail {
  id: number;
  invoice: string;
  tanggalInvoice: string;
  top: number;
  jatuhTempo: string;
  nominalInvoice: number;
  terbayarPiutang: number;
  sisaPiutang: number;
  bayar: number;
  lunasi: boolean;
  tglBayar: string;
  angsuranId: string;
  pin: string;
  [key: string]: string | number | boolean | undefined;
}

interface SelectedInvoice {
  invoice: string;
  tanggalInvoice: string;
  top: number;
  jatuhTempo: string;
  nominalInvoice: number;
  terbayarPiutang: number;
  sisaPiutang: number;
}

interface BiayaKirimItem {
  Nomor: string;
  Tanggal: string;
  Nominal: number;
  Bayar: number;
  Sisa: number;
}

const toast = useToast();
const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const MENU_ID = "53";

const isEditMode = ref(false);
const isLoading = ref(true);
const isSaving = ref(false);

const header = reactive<PotonganHeader>({
  nomor: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  gudang: { kode: "K01", nama: "KANTOR PUSAT" },
  customer: { kode: "", nama: "", alamat: "", kota: "", telp: "", level: "" },
  nominalPotongan: 0,
  akun: { kode: "D-111198", nama: "POTONGAN PENJUALAN KENCANA PRINT", rekening: "003" },
  sisaPotongan: 0,
  totalTerbayar: 0,
});

const dialogConfirm = reactive({
  show: false,
  title: "",
  text: "",
  onConfirm: () => {},
  onCancel: () => {
    dialogConfirm.show = false;
  },
});

const items = ref<PotonganDetail[]>([]);

const dialogs = reactive({
  customerSearch: false,
  invoiceSearch: false,
  gudangSearch: false,
  biayaKirimSearch: false,
});

// --- Computed ---
const pageTitle = computed(() =>
  isEditMode.value ? "Ubah Transaksi Potongan Piutang" : "Input Potongan Piutang Baru"
);
const isHeaderDisabled = computed(
  () => isEditMode.value || items.value.some((item) => !!item.invoice)
);
const canView = computed(() => authStore.can(MENU_ID, "view"));
const canInsert = computed(() => authStore.can(MENU_ID, "insert"));
const canEdit = computed(() => authStore.can(MENU_ID, "edit"));
const canSave = computed(() => (isEditMode.value ? canEdit.value : canInsert.value));
const canLookupDetail = computed(() => !isHeaderDisabled.value && canSave.value);
const validInvoiceCount = computed(() => items.value.filter((item) => !!item.invoice).length);

const tableHeaders = [
  { title: "No", key: "no", align: "center", sortable: false, width: "42px" },
  { title: "No. Invoice", key: "invoice", sortable: false, width: "165px" },
  { title: "Tgl. Invoice", key: "tanggalInvoice", align: "center", sortable: false, width: "96px" },
  { title: "TOP", key: "top", align: "end", sortable: false, width: "54px" },
  { title: "Jatuh Tempo", key: "jatuhTempo", align: "center", sortable: false, width: "96px" },
  { title: "Nominal Inv", key: "nominalInvoice", align: "end", sortable: false, width: "115px" },
  { title: "Terbayar", key: "terbayarPiutang", align: "end", sortable: false, width: "115px" },
  { title: "Sisa Piutang", key: "sisaPiutang", align: "end", sortable: false, width: "115px" },
  { title: "Bayar (Potongan)", key: "bayar", align: "end", sortable: false, width: "125px" },
  { title: "Lunas?", key: "lunasi", align: "center", sortable: false, width: "64px" },
  { title: "", key: "actions", align: "center", sortable: false, width: "44px" },
] as const;

// --- Utility & Handlers ---
const calculateTotals = () => {
  let xTerbayar = 0;
  items.value.forEach((item) => {
    if (item.invoice) {
      xTerbayar += Number(item.bayar) || 0;
    }
  });
  header.totalTerbayar = xTerbayar;
  header.sisaPotongan = (Number(header.nominalPotongan) || 0) - xTerbayar;
};

const addNewRow = () => {
  if (items.value.length === 0 || items.value[items.value.length - 1].invoice) {
    items.value.push({
      id: Date.now() + Math.random(),
      invoice: "",
      tanggalInvoice: "",
      top: 0,
      jatuhTempo: "",
      nominalInvoice: 0,
      terbayarPiutang: 0,
      sisaPiutang: 0,
      bayar: 0,
      lunasi: false,
      tglBayar: format(new Date(), "yyyy-MM-dd"),
      angsuranId: "",
      pin: "",
    });
  }
};

const resetForm = () => {
  isEditMode.value = false;
  header.nomor = "";
  header.tanggal = format(new Date(), "yyyy-MM-dd");
  header.customer = { kode: "", nama: "", alamat: "", kota: "", telp: "", level: "" };
  header.nominalPotongan = 0;
  loadInitialData();
  items.value = [];
  addNewRow();
  calculateTotals();
};

const loadInitialData = async () => {
  try {
    const response = await api.get("/potongan-form/initial-data");
    header.gudang = response.data.gudang;
    header.akun = response.data.akun;
  } catch (error: unknown) {
    let msg = "Gagal memuat data awal form.";
    if (axios.isAxiosError(error)) msg = error.response?.data?.message || msg;
    toast.error(msg);
  }
};

const handleBatal = () => {
  showConfirmation("Konfirmasi Batal", "Akan membatalkan semua perubahan?", () => {
    if (isEditMode.value) {
      loadDataAll(route.params.nomor as string);
    } else {
      resetForm();
    }
  });
};

const handleTutup = () => {
  showConfirmation(
    "Konfirmasi Tutup",
    "Tutup form? Perubahan yang belum disimpan akan hilang.",
    () => {
      router.push("/piutang/potongan");
    }
  );
};

const handleCustomerSearch = () => {
  if (isHeaderDisabled.value) {
    toast.error("Tidak dapat mengubah customer jika sudah ada invoice.");
    return;
  }
  dialogs.customerSearch = true;
};

const onCustomerSelected = async (cust: Customer | null) => {
  dialogs.customerSearch = false;
  if (cust) {
    header.customer = { ...cust, level: cust.level || "" };
    items.value = [];
    addNewRow();
  } else {
    header.customer = { kode: "", nama: "", alamat: "", kota: "", telp: "", level: "" };
    items.value = [];
    addNewRow();
  }
};

const handleGudangSearch = () => {
  if (isHeaderDisabled.value) {
    toast.warning("Tidak dapat mengubah cabang jika sudah ada invoice terpilih.");
    return;
  }
  dialogs.gudangSearch = true;
};

const onGudangSelected = (gudang: Gudang) => {
  dialogs.gudangSearch = false;
  if (gudang && gudang.kode !== header.gudang.kode) {
    header.gudang = gudang;
    header.customer = { kode: "", nama: "", alamat: "", kota: "", telp: "", level: "" };
    items.value = [];
    addNewRow();
    calculateTotals();
    toast.success(`Cabang diubah ke ${gudang.nama}. Customer direset.`);
  }
};

const handleNominalExit = () => {
  calculateTotals();
};

const nominalPotonganDisplay = computed(() =>
  header.nominalPotongan ? header.nominalPotongan.toLocaleString("id-ID") : ""
);

const moveCursorToEnd = (el: HTMLInputElement | null) => {
  if (!el) return;
  nextTick(() => {
    const len = el.value.length;
    el.setSelectionRange(len, len);
  });
};

const onNominalPotonganInput = (val: string) => {
  const digits = val.replace(/\D/g, "");
  header.nominalPotongan = digits ? Number(digits) : 0;
  calculateTotals();

  const inputEl = document.getElementById("edtNominal") as HTMLInputElement | null;
  moveCursorToEnd(inputEl);
};

const onNominalPotonganFocus = (e: FocusEvent) => {
  moveCursorToEnd(e.target as HTMLInputElement);
};

const handleInvoiceSearch = () => {
  if (isHeaderDisabled.value || !header.customer.kode) {
    toast.error("Customer harus diisi terlebih dahulu.");
    return;
  }
  dialogs.invoiceSearch = true;
};

const onInvoiceSelected = async (invoice: SelectedInvoice) => {
  const activeItem = items.value.find((i) => !i.invoice);
  if (!activeItem) return;

  const isDuplicate = items.value.some(
    (i) => i.invoice === invoice.invoice && i.id !== activeItem.id
  );
  if (isDuplicate) {
    toast.error(`Invoice ${invoice.invoice} sudah diinput.`);
    return;
  }

  const cAngsur = header.gudang.kode + "POT" + format(new Date(), "yyyyMMddHHmmssSSS");

  Object.assign(activeItem, {
    invoice: invoice.invoice,
    tanggalInvoice: invoice.tanggalInvoice,
    top: invoice.top,
    jatuhTempo: invoice.jatuhTempo,
    nominalInvoice: invoice.nominalInvoice,
    terbayarPiutang: invoice.terbayarPiutang,
    sisaPiutang: invoice.sisaPiutang,
    bayar: 0,
    lunasi: false,
    tglBayar: format(new Date(), "yyyy-MM-dd"),
    angsuranId: cAngsur,
  });

  addNewRow();
  calculateTotals();
  dialogs.invoiceSearch = false;
};

const handleBiayaKirimSearch = () => {
  if (isHeaderDisabled.value || !header.customer.kode) {
    toast.error("Customer harus diisi terlebih dahulu.");
    return;
  }
  dialogs.biayaKirimSearch = true;
};

const onBiayaKirimSelected = async (bk: BiayaKirimItem) => {
  const activeItem = items.value.find((i) => !i.invoice);
  if (!activeItem) return;

  const isDuplicate = items.value.some((i) => i.invoice === bk.Nomor && i.id !== activeItem.id);
  if (isDuplicate) {
    toast.error(`Biaya Kirim ${bk.Nomor} sudah diinput.`);
    return;
  }

  const cAngsur = header.gudang.kode + "POT" + format(new Date(), "yyyyMMddHHmmssSSS");

  Object.assign(activeItem, {
    invoice: bk.Nomor,
    tanggalInvoice: bk.Tanggal,
    top: 0,
    jatuhTempo: bk.Tanggal,
    nominalInvoice: bk.Nominal,
    terbayarPiutang: bk.Bayar,
    sisaPiutang: bk.Sisa,
    bayar: 0,
    lunasi: false,
    tglBayar: format(new Date(), "yyyy-MM-dd"),
    angsuranId: cAngsur,
  });

  addNewRow();
  calculateTotals();
  dialogs.biayaKirimSearch = false;
};

const handleBayarChange = (item: PotonganDetail) => {
  if (!item.invoice) {
    item.bayar = 0;
    return;
  }

  const terbayarLain = items.value.reduce((sum, i) => {
    return i.id !== item.id ? sum + (Number(i.bayar) || 0) : sum;
  }, 0);

  const jatahTersisa = header.nominalPotongan - terbayarLain;

  if (item.bayar > item.sisaPiutang) {
    toast.error("Pembayaran melebihi sisa piutang.");
    item.bayar = Math.min(item.sisaPiutang, jatahTersisa > 0 ? jatahTersisa : 0);
  } else if (item.bayar > jatahTersisa && !isEditMode.value) {
    toast.error("Pembayaran melebihi sisa nominal potongan yang tersedia.");
    item.bayar = jatahTersisa > 0 ? jatahTersisa : 0;
  }

  if (item.bayar < 0) item.bayar = 0;
  calculateTotals();
};

const handleLunasiChange = (item: PotonganDetail) => {
  if (!item.invoice) {
    item.lunasi = false;
    return;
  }

  if (item.lunasi) {
    const terbayarLain = items.value.reduce((sum, i) => {
      return i.id !== item.id ? sum + (Number(i.bayar) || 0) : sum;
    }, 0);
    const jatahTersisa = header.nominalPotongan - terbayarLain;

    if (item.sisaPiutang > jatahTersisa) {
      item.bayar = jatahTersisa > 0 ? jatahTersisa : 0;
    } else {
      item.bayar = item.sisaPiutang;
    }
  } else {
    item.bayar = 0;
  }

  if (item.bayar < 0) item.bayar = 0;
  calculateTotals();
};

const handleDeleteItem = (itemToDelete: PotonganDetail) => {
  items.value = items.value.filter((item) => item.id !== itemToDelete.id);
  addNewRow();
  calculateTotals();
};

const simpanData = () => {
  if (!canSave.value) {
    toast.error("Anda tidak memiliki izin untuk menyimpan data ini.");
    return;
  }
  if (!header.customer.kode) {
    toast.error("Customer harus diisi.");
    return;
  }
  if (header.nominalPotongan <= 0) {
    toast.error("Nominal harus diisi.");
    return;
  }
  if (header.sisaPotongan < 0) {
    toast.error("Sisa pembayaran minus. Cek lagi.");
    return;
  }
  if (!header.akun.kode) {
    toast.error("No.Akun harus diisi.");
    return;
  }
  if (header.totalTerbayar === 0) {
    toast.error("Total alokasi potongan masih nol.");
    return;
  }

  if (header.sisaPotongan !== 0) {
    showConfirmation(
      "Konfirmasi Simpan",
      "Sisa Potongan masih ada. Yakin ingin simpan?",
      executeSave
    );
  } else {
    showConfirmation("Konfirmasi Simpan", "Yakin ingin simpan?", executeSave);
  }
};

const executeSave = async () => {
  if (!canSave.value) {
    toast.error("Anda tidak memiliki izin untuk menyimpan data ini.");
    isSaving.value = false;
    return;
  }
  isSaving.value = true;
  try {
    const payload = {
      header,
      details: items.value.filter((i) => i.invoice && i.bayar > 0),
      isEditMode: isEditMode.value,
    };

    const response = isEditMode.value
      ? await api.put(`/potongan-form/${header.nomor}`, payload)
      : await api.post("/potongan-form", payload);

    toast.success(response.data.message);
    router.push("/piutang/potongan");
  } catch (err) {
    const error = err as AxiosError<{ message: string }>;
    const errorMessage = error.response?.data?.message || "Gagal Simpan. Lakukan Rollback.";
    toast.error(errorMessage);
    console.error(error);
  } finally {
    isSaving.value = false;
  }
};

const loadDataAll = async (nomor: string) => {
  isLoading.value = true;
  try {
    const response = await api.get(`/potongan-form/${nomor}`);
    const data = response.data;

    isEditMode.value = true;
    Object.assign(header, data.header);
    items.value = (data.details as PotonganDetail[]).map((item) => ({
      ...item,
      id: Math.random(),
      lunasi: item.bayar >= item.sisaPiutang,
      pin: "",
    }));
    addNewRow();
    calculateTotals();
  } catch (err: unknown) {
    const error = err as AxiosError<{ message: string }>;
    const errorMessage = error.response?.data?.message || "Nomor tersebut tidak ditemukan.";
    toast.error(errorMessage);
    isEditMode.value = false;
    resetForm();
  } finally {
    isLoading.value = false;
  }
};

const showConfirmation = (
  title: string,
  text: string,
  onConfirm: () => void,
  onCancel?: () => void
) => {
  dialogConfirm.title = title;
  dialogConfirm.text = text;
  dialogConfirm.onConfirm = () => {
    onConfirm();
    dialogConfirm.show = false;
  };
  dialogConfirm.onCancel = () => {
    if (onCancel) onCancel();
    dialogConfirm.show = false;
  };
  dialogConfirm.show = true;
};

const handleInvoiceKeydown = (e: KeyboardEvent, item: PotonganDetail) => {
  if (isHeaderDisabled.value || item.invoice || !canSave.value) {
    return;
  }

  switch (e.key) {
    case "F1":
      e.preventDefault();
      handleInvoiceSearch();
      break;
    case "F2":
      e.preventDefault();
      handleBiayaKirimSearch();
      break;
  }
};

watch(() => header.nominalPotongan, calculateTotals);
watch(items, calculateTotals, { deep: true });

onMounted(async () => {
  if (!canView.value) {
    isLoading.value = false;
    toast.error("Anda tidak memiliki izin untuk mengakses halaman ini.");
    return;
  }

  isLoading.value = true;
  await loadInitialData();
  const nomor = route.params.nomor as string;
  if (nomor) {
    await loadDataAll(nomor);
  } else {
    resetForm();
  }
  isLoading.value = false;
});
</script>

<template>
  <PageLayout
    :title="pageTitle"
    icon="mdi-receipt"
    :menu-id="MENU_ID"
    :loading="isLoading"
    desktop-mode
  >
    <template #header-actions>
      <v-btn
        v-if="canSave"
        size="small"
        prepend-icon="mdi-content-save"
        class="btn-primary-red"
        :loading="isSaving"
        @click="simpanData"
      >
        Simpan
      </v-btn>
      <v-btn
        v-if="!isEditMode"
        size="small"
        prepend-icon="mdi-refresh"
        class="btn-header-action"
        @click="handleBatal"
      >
        Batal
      </v-btn>
      <v-btn size="small" prepend-icon="mdi-close" class="btn-header-action" @click="handleTutup">
        Tutup
      </v-btn>
    </template>

    <div class="form-grid-container">
      <!-- Kolom Kiri -->
      <div class="left-column">
        <div class="desktop-form-section header-section">
          <div class="section-title">
            <v-icon size="14" color="red-darken-4">mdi-file-document-edit-outline</v-icon>
            <span>Informasi Potongan</span>
            <v-spacer />
            <span class="mode-pill" :class="isEditMode ? 'pill-orange' : 'pill-green'">
              {{ isEditMode ? "UBAH" : "BARU" }}
            </span>
          </div>

          <v-row dense class="hide-details">
            <v-col cols="6">
              <v-text-field
                v-model="header.gudang.kode"
                label="Kode Cabang"
                placeholder="F1 / Klik..."
                prepend-inner-icon="mdi-magnify"
                variant="outlined"
                density="compact"
                hide-details
                class="form-field font-mono-input"
                :readonly="isHeaderDisabled || !canSave"
                @click="!isHeaderDisabled && handleGudangSearch()"
                @keydown.f1.prevent="!isHeaderDisabled && handleGudangSearch()"
              />
            </v-col>
            <v-col cols="6">
              <v-text-field
                v-model="header.tanggal"
                label="Tanggal"
                type="date"
                variant="outlined"
                density="compact"
                hide-details
                class="form-field"
                :readonly="isEditMode || !canSave"
              />
            </v-col>
            <v-col cols="12">
              <v-text-field
                v-model="header.gudang.nama"
                label="Nama Cabang"
                variant="outlined"
                density="compact"
                hide-details
                readonly
                class="form-field field-readonly"
              />
            </v-col>
            <v-col cols="12">
              <v-text-field
                v-model="header.nomor"
                label="Nomor Potongan"
                placeholder="(Otomatis saat disimpan)"
                variant="outlined"
                density="compact"
                hide-details
                readonly
                class="form-field field-readonly font-mono-input"
              />
            </v-col>

            <v-col cols="6">
              <v-text-field
                v-model="header.customer.kode"
                label="Kode Customer"
                placeholder="F1 / Klik..."
                prepend-inner-icon="mdi-magnify"
                variant="outlined"
                density="compact"
                hide-details
                class="form-field font-mono-input"
                :readonly="isHeaderDisabled || !canSave"
                @click="handleCustomerSearch"
                @keydown.f1.prevent="handleCustomerSearch"
              />
            </v-col>
            <v-col cols="6">
              <v-text-field
                v-model="header.customer.telp"
                label="Telepon"
                variant="outlined"
                density="compact"
                hide-details
                readonly
                class="form-field field-readonly tabular-num"
              />
            </v-col>
            <v-col cols="12">
              <v-text-field
                v-model="header.customer.nama"
                label="Nama Customer"
                variant="outlined"
                density="compact"
                hide-details
                readonly
                class="form-field field-readonly"
              />
            </v-col>
            <v-col cols="8">
              <v-text-field
                v-model="header.customer.alamat"
                label="Alamat"
                variant="outlined"
                density="compact"
                hide-details
                readonly
                class="form-field field-readonly"
              />
            </v-col>
            <v-col cols="4">
              <v-text-field
                v-model="header.customer.kota"
                label="Kota"
                variant="outlined"
                density="compact"
                hide-details
                readonly
                class="form-field field-readonly"
              />
            </v-col>

            <v-col cols="12">
              <v-text-field
                id="edtNominal"
                :model-value="nominalPotonganDisplay"
                label="Nominal Potongan (IDR)"
                type="text"
                inputmode="numeric"
                placeholder="0"
                variant="outlined"
                density="compact"
                hide-details
                class="form-field field-nominal tabular-num"
                :readonly="isEditMode || !canSave"
                @update:model-value="onNominalPotonganInput"
                @focus="onNominalPotonganFocus"
                @blur="handleNominalExit"
              />
            </v-col>

            <v-col cols="6">
              <v-text-field
                v-model="header.akun.kode"
                label="Kode Akun"
                variant="outlined"
                density="compact"
                hide-details
                readonly
                class="form-field field-readonly font-mono-input"
              />
            </v-col>
            <v-col cols="6">
              <v-text-field
                v-model="header.akun.rekening"
                label="No. Rekening"
                variant="outlined"
                density="compact"
                hide-details
                readonly
                class="form-field field-readonly font-mono-input"
              />
            </v-col>
            <v-col cols="12">
              <v-text-field
                v-model="header.akun.nama"
                label="Nama Akun"
                variant="outlined"
                density="compact"
                hide-details
                readonly
                class="form-field field-readonly"
              />
            </v-col>
          </v-row>
        </div>

        <!-- Ringkasan -->
        <div class="desktop-form-section summary-card">
          <div class="section-title mb-2">
            <v-icon size="14" color="red-darken-4">mdi-calculator-variant-outline</v-icon>
            <span>Ringkasan</span>
          </div>

          <div class="summary-row">
            <span class="summary-label">Jumlah Invoice</span>
            <span class="summary-value tabular-num">{{ validInvoiceCount }} item</span>
          </div>
          <div class="summary-row">
            <span class="summary-label">Nominal Potongan</span>
            <span class="summary-value tabular-num">
              {{ formatRupiah(Number(header.nominalPotongan || 0)) }}
            </span>
          </div>
          <div class="summary-row">
            <span class="summary-label">Total Dialokasikan</span>
            <span class="summary-value tabular-num text-green-darken-3">
              {{ formatRupiah(Number(header.totalTerbayar || 0)) }}
            </span>
          </div>
          <div class="summary-divider" />
          <div class="summary-total-label">Sisa Potongan</div>
          <div
            class="summary-total-value tabular-num"
            :class="{
              'text-red-darken-4': header.sisaPotongan < 0,
              'text-green-darken-3': header.sisaPotongan === 0 && header.nominalPotongan > 0,
            }"
          >
            {{ formatRupiah(Number(header.sisaPotongan || 0)) }}
          </div>
        </div>
      </div>

      <!-- Kolom Kanan: Tabel Detail Invoice -->
      <div class="right-column">
        <div class="desktop-form-section table-section">
          <div class="detail-toolbar">
            <div class="section-title mb-0">
              <v-icon size="14" color="red-darken-4">mdi-format-list-bulleted</v-icon>
              <span>Detail Invoice Piutang yang Dipotong</span>
            </div>

            <div v-if="canLookupDetail" class="shortcut-group">
              <v-btn
                size="x-small"
                class="shortcut-btn"
                prepend-icon="mdi-receipt-text-outline"
                @click="handleInvoiceSearch"
              >
                <span class="kbd">F1</span> Invoice
              </v-btn>
              <v-btn
                size="x-small"
                class="shortcut-btn"
                prepend-icon="mdi-truck-delivery-outline"
                @click="handleBiayaKirimSearch"
              >
                <span class="kbd">F2</span> Biaya Kirim
              </v-btn>
            </div>
          </div>

          <div class="table-wrapper-outer">
            <v-data-table
              :headers="tableHeaders"
              :items="items"
              item-value="id"
              class="desktop-table kaosan-table"
              density="compact"
              fixed-header
              :items-per-page="-1"
              hide-default-footer
            >
              <template #[`item.no`]="{ index }">
                <div class="text-center text-medium-emphasis tabular-num">{{ index + 1 }}</div>
              </template>

              <template #[`item.invoice`]="{ item }">
                <v-text-field
                  v-model="item.invoice"
                  variant="underlined"
                  density="compact"
                  hide-details
                  placeholder="F1=Inv, F2=BK"
                  class="cell-input font-mono-input"
                  :readonly="isHeaderDisabled || !!item.invoice || !canSave"
                  @click="!isHeaderDisabled && !item.invoice && handleInvoiceSearch()"
                  @keydown="handleInvoiceKeydown($event, item)"
                >
                  <template v-if="!isHeaderDisabled && !item.invoice && canSave" #append-inner>
                    <v-icon
                      size="15"
                      color="red-darken-3"
                      title="Cari Biaya Kirim (F2)"
                      @click.stop="handleBiayaKirimSearch"
                    >
                      mdi-truck-delivery-outline
                    </v-icon>
                  </template>
                </v-text-field>
              </template>

              <template #[`item.tanggalInvoice`]="{ item }">
                <div class="text-center tabular-num">
                  {{
                    item.tanggalInvoice ? format(parseISO(item.tanggalInvoice), "dd/MM/yyyy") : "-"
                  }}
                </div>
              </template>

              <template #[`item.top`]="{ item }">
                <div class="text-end tabular-num">{{ item.invoice ? item.top : "-" }}</div>
              </template>

              <template #[`item.jatuhTempo`]="{ item }">
                <div class="text-center tabular-num">
                  {{ item.jatuhTempo ? format(parseISO(item.jatuhTempo), "dd/MM/yyyy") : "-" }}
                </div>
              </template>

              <template #[`item.nominalInvoice`]="{ item }">
                <div class="text-end tabular-num">
                  {{ (item.nominalInvoice || 0).toLocaleString("id-ID") }}
                </div>
              </template>

              <template #[`item.terbayarPiutang`]="{ item }">
                <div class="text-end tabular-num">
                  {{ (item.terbayarPiutang || 0).toLocaleString("id-ID") }}
                </div>
              </template>

              <template #[`item.sisaPiutang`]="{ item }">
                <div class="text-end tabular-num font-weight-semibold">
                  {{ (item.sisaPiutang || 0).toLocaleString("id-ID") }}
                </div>
              </template>

              <template #[`item.bayar`]="{ item }">
                <v-text-field
                  v-model.number="item.bayar"
                  type="number"
                  min="0"
                  variant="underlined"
                  density="compact"
                  hide-details
                  class="cell-input cell-input-right tabular-num"
                  :disabled="isEditMode || !item.invoice || !canSave"
                  @blur="handleBayarChange(item)"
                />
              </template>

              <template #[`item.lunasi`]="{ item }">
                <div class="d-flex justify-center">
                  <v-checkbox-btn
                    v-model="item.lunasi"
                    density="compact"
                    hide-details
                    color="green-darken-3"
                    :disabled="isEditMode || !item.invoice || !canSave"
                    @change="handleLunasiChange(item)"
                  />
                </div>
              </template>

              <template #[`item.actions`]="{ item }">
                <div class="d-flex justify-center">
                  <v-btn
                    v-if="item.invoice && !isEditMode"
                    icon="mdi-delete-outline"
                    variant="text"
                    color="red-darken-3"
                    size="x-small"
                    title="Hapus Baris"
                    :disabled="!canSave"
                    @click="handleDeleteItem(item)"
                  />
                </div>
              </template>

              <template #bottom></template>
            </v-data-table>
          </div>

          <div class="table-footer-bar">
            <v-btn
              v-if="!isEditMode && items.some((i) => i.invoice === '')"
              size="small"
              class="btn-header-action"
              prepend-icon="mdi-plus"
              :disabled="!canSave"
              @click="addNewRow"
            >
              Tambah Baris
            </v-btn>
            <div v-else class="text-caption text-medium-emphasis">
              {{ isEditMode ? "Mode ubah — nominal & invoice terkunci." : "" }}
            </div>

            <div class="d-flex align-center ga-4 text-caption tabular-num">
              <span>
                Dialokasikan:
                <strong class="text-green-darken-3">
                  {{ formatRupiah(Number(header.totalTerbayar || 0)) }}
                </strong>
              </span>
              <span>
                Sisa:
                <strong
                  :class="header.sisaPotongan < 0 ? 'text-red-darken-4' : 'text-medium-emphasis'"
                >
                  {{ formatRupiah(Number(header.sisaPotongan || 0)) }}
                </strong>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <GudangSearchModal
      v-if="dialogs.gudangSearch"
      :user-cabang="authStore.user?.cabang || ''"
      @close="dialogs.gudangSearch = false"
      @gudang-selected="onGudangSelected"
    />
    <CustomerSearchModal
      v-if="dialogs.customerSearch"
      :gudang="header.gudang.kode"
      source="invoice"
      @close="dialogs.customerSearch = false"
      @customer-selected="onCustomerSelected"
    />
    <InvoiceSearchModal
      v-if="dialogs.invoiceSearch"
      source="potongan-piutang"
      :customer-kode="header.customer.kode"
      :gudang-kode="header.gudang.kode"
      @close="dialogs.invoiceSearch = false"
      @invoice-selected="onInvoiceSelected"
    />
    <BiayaKirimSearchModal
      v-if="dialogs.biayaKirimSearch"
      :customer-kode="header.customer.kode"
      :gudang-kode="header.gudang.kode"
      @close="dialogs.biayaKirimSearch = false"
      @selected="onBiayaKirimSelected"
    />

    <!-- Dialog Konfirmasi -->
    <v-dialog v-model="dialogConfirm.show" max-width="400px" persistent>
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="dialog-header">
          <div class="d-flex align-center ga-2">
            <v-icon size="16" color="white">mdi-alert-circle-outline</v-icon>
            <span>{{ dialogConfirm.title }}</span>
          </div>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            color="white"
            @click="dialogConfirm.onCancel"
          />
        </div>
        <v-card-text class="pa-4 text-body-2">{{ dialogConfirm.text }}</v-card-text>
        <v-card-actions class="pa-3 dialog-actions">
          <v-spacer />
          <v-btn size="small" class="btn-header-action" @click="dialogConfirm.onCancel">
            Batal
          </v-btn>
          <v-btn size="small" class="btn-primary-red" @click="dialogConfirm.onConfirm">Ya</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-overlay
      :model-value="isLoading || isSaving"
      class="align-center justify-center"
      contained
      persistent
    >
      <v-progress-circular color="red-darken-4" indeterminate size="48" />
    </v-overlay>
  </PageLayout>
</template>

<style scoped>
/* ==========================================================================
   TEMA MERAH KAOSAN (#B71C1C)
   ========================================================================== */

.form-grid-container,
.dialog-card {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
}

.form-grid-container {
  display: grid;
  grid-template-columns: 330px minmax(0, 1fr);
  gap: 10px;
  padding: 10px 12px;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background-color: rgba(183, 28, 28, 0.02);
}

.left-column {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  overflow-y: auto;
}

.right-column {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.desktop-form-section {
  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(183, 28, 28, 0.18);
  border-radius: 8px;
  padding: 12px;
  display: flex;
  flex-direction: column;
}

.header-section {
  flex-shrink: 0;
}

.table-section {
  flex: 1 1 0;
  min-height: 0;
  padding: 0;
  overflow: hidden;
}

.section-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: #b71c1c;
  margin-bottom: 10px;
}

.mode-pill {
  font-size: 9.5px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 4px;
  letter-spacing: 0.04em;
}

.pill-green {
  background-color: #e8f5e9;
  color: #2e7d32;
  border: 1px solid rgba(46, 125, 50, 0.25);
}

.pill-orange {
  background-color: #fff3e0;
  color: #e65100;
  border: 1px solid rgba(230, 81, 0, 0.25);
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

/* Form Fields Kiri */
.hide-details :deep(.v-input__details) {
  display: none;
}

.hide-details {
  row-gap: 7px;
}

.form-field :deep(.v-field) {
  --v-field-border-radius: 6px;
  font-size: 11px !important;
  border-radius: 6px !important;
  box-shadow: none !important;
}

.form-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.25;
}

.form-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

.form-field :deep(input),
.form-field :deep(.v-label) {
  font-size: 11px !important;
}

.field-readonly :deep(.v-field) {
  background-color: #fafafa;
}

.field-nominal :deep(input) {
  font-weight: 700;
  color: #b71c1c;
  text-align: right;
}

.font-mono-input :deep(input) {
  font-family: var(--font-mono) !important;
  font-weight: 600;
}

/* Summary Card */
.summary-card {
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.03) 0%, rgba(183, 28, 28, 0.06) 100%);
  border: 1px solid rgba(183, 28, 28, 0.22);
}

.summary-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  padding: 2px 0;
}

.summary-label {
  color: rgba(var(--v-theme-on-surface), 0.7);
}

.summary-value {
  font-weight: 600;
}

.summary-divider {
  border-top: 1px dashed rgba(183, 28, 28, 0.28);
  margin: 7px 0 5px;
}

.summary-total-label {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.summary-total-value {
  font-size: 19px;
  font-weight: 800;
  color: rgb(var(--v-theme-on-surface));
  letter-spacing: -0.02em;
  line-height: 1.25;
  margin-top: 1px;
}

/* Detail Toolbar & Shortcut Buttons */
.detail-toolbar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 12px;
  background-color: rgba(183, 28, 28, 0.03);
  border-bottom: 1px solid rgba(183, 28, 28, 0.16);
}

.shortcut-group {
  display: flex;
  align-items: center;
  gap: 6px;
}

.shortcut-btn {
  background-color: rgb(var(--v-theme-surface)) !important;
  color: #b71c1c !important;
  border: 1px solid rgba(183, 28, 28, 0.28) !important;
  border-radius: 6px !important;
  font-size: 10.5px !important;
  font-weight: 700 !important;
  height: 24px !important;
  padding: 0 8px !important;
  text-transform: none !important;
  box-shadow: none !important;
}

.shortcut-btn:hover {
  background-color: #ffebee !important;
}

.kbd {
  display: inline-block;
  padding: 0 4px;
  margin-right: 4px;
  border-radius: 3px;
  background-color: rgba(183, 28, 28, 0.1);
  color: #8e0000;
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 700;
}

/* Tabel Detail */
.table-wrapper-outer {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.kaosan-table {
  height: 100%;
  display: flex;
  flex-direction: column;
  border-radius: 0 !important;
  box-shadow: none !important;
}

.kaosan-table > :deep(.v-table__wrapper) {
  flex-grow: 1;
  height: 100% !important;
  overflow: auto !important;
}

.kaosan-table :deep(table) {
  border-collapse: separate !important;
  border-spacing: 0 !important;
  width: max-content;
  min-width: 100%;
}

.kaosan-table :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 10.5px !important;
  letter-spacing: 0.03em;
  height: 34px !important;
  padding: 0 8px !important;
  border-bottom: 2px solid #8e0000 !important;
  border-right: 1px solid rgba(255, 255, 255, 0.18) !important;
  white-space: nowrap;
}

.kaosan-table :deep(tbody tr td) {
  font-size: 11px !important;
  height: 34px !important;
  padding: 0 6px !important;
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.08) !important;
  border-right: 1px solid rgba(var(--v-theme-on-surface), 0.08) !important;
  white-space: nowrap;
}

.kaosan-table :deep(tbody tr:hover td) {
  background-color: rgba(183, 28, 28, 0.035);
}

.cell-input :deep(.v-field__input) {
  font-size: 11px !important;
  padding: 2px 0 !important;
  min-height: 26px !important;
}

.cell-input-right :deep(input) {
  text-align: right;
  font-weight: 600;
}

.table-footer-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 12px;
  border-top: 1px solid rgba(183, 28, 28, 0.16);
  background-color: rgba(183, 28, 28, 0.02);
}

/* Dialog */
.dialog-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background-color: #b71c1c;
  color: #ffffff;
  font-size: 12px;
  font-weight: 700;
}

.dialog-actions {
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  background-color: rgba(183, 28, 28, 0.03);
}

@media (max-width: 960px) {
  .form-grid-container {
    grid-template-columns: 1fr;
    overflow-y: auto;
  }

  .table-section {
    min-height: 360px;
  }
}
</style>
