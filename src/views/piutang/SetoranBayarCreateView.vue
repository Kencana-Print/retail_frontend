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
import CustomerSearchModal from "@/components/lookup/CustomerSearchModal.vue";
import RekeningSearchModal from "@/components/lookup/RekeningSearchModal.vue";
import UnpaidInvoiceSearchModal from "@/components/lookup/UnpaidInvoiceSearchModal.vue";
import InvoiceSearchModal from "@/components/lookup/InvoiceSearchModal.vue";
import SoSearchModal from "@/components/lookup/SoSearchModal.vue";
import { AxiosError } from "axios";
import { formatRupiah } from "@/utils/formatRupiah";
import type { DataTableHeader } from "vuetify";

// --- Tipe Data ---
interface Header {
  nomor: string;
  tanggal: string;
  customer: { kode: string; nama: string; alamat: string; kota: string; telp: string };
  jenisSetor: "TUNAI" | "TRANSFER" | "GIRO" | "QRIS";
  nominal: number;
  terbayar: number;
  sisa: number;
  keterangan: string;
  akun: { kode: string; nama: string; rekening: string };
  tanggalTransfer: string;
  nomorGiro: string;
  tanggalGiro: string;
  tanggalJatuhTempo: string;
  nomorSo: string;
  minimalDp: number;
  totalDp?: number;
  sisaMinimalDp?: number;
  minimalPercent?: number;
  containsCustomOrDtf?: boolean;
}

interface Item {
  id: number;
  invoice: string;
  tanggal: string;
  top: number;
  jatuhTempo: string;
  nominal: number;
  terbayar: number;
  sisa: number;
  bayar: number;
  tglBayar: string;
  lunasi: boolean;
  keterangan: string;
  angsur: string;
  locked?: boolean;
}

interface Customer {
  kode: string;
  nama: string;
  alamat: string;
  kota: string;
  telp: string;
}

interface Akun {
  kode: string;
  nama: string;
  rekening: string;
}

interface InvoiceItem {
  invoice: string;
  tanggal: string;
  top: number;
  jatuhTempo: string;
  nominal: number;
  terbayar: number;
  sisa: number;
}

interface BiayaKirimLookupInvoice {
  Nomor: string;
  Tanggal: string;
  Nominal: number;
  Bayar: number;
  Sisa: number;
  KdCus: string;
  Customer: string;
  Alamat: string;
}

// --- Inisialisasi ---
const router = useRouter();
const route = useRoute();
const toast = useToast();
const authStore = useAuthStore();
const uiStore = useUiStore();
const { markAsSaved } = useUnsavedChanges();
const MENU_ID = "51";

// --- State ---
const isEditMode = computed(() => !!route.params.nomor);
const pageTitle = computed(() =>
  isEditMode.value ? "Ubah Setoran Pembayaran" : "Buat Setoran Pembayaran"
);
const requiredPermission = computed(() => (isEditMode.value ? "edit" : "insert"));
const cabangUser = computed(() => authStore.user?.cabang ?? "");

const createInitialHeader = (): Header => ({
  nomor: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  customer: { kode: "", nama: "", alamat: "", kota: "", telp: "" },
  jenisSetor: "TUNAI",
  nominal: 0,
  terbayar: 0,
  sisa: 0,
  keterangan: "",
  akun: { kode: "", nama: "", rekening: "" },
  tanggalTransfer: format(new Date(), "yyyy-MM-dd"),
  nomorGiro: "",
  tanggalGiro: format(new Date(), "yyyy-MM-dd"),
  tanggalJatuhTempo: format(new Date(), "yyyy-MM-dd"),
  nomorSo: "",
  minimalDp: 0,
  minimalPercent: 30,
  containsCustomOrDtf: false,
});

const header = reactive<Header>(createInitialHeader());
const items = ref<Item[]>([]);

const isLoading = ref(true);
const isSaving = ref(false);
const focusedRowId = ref<number | string>(-1);
const isSoSearchVisible = ref(false);
const lockSoMode = ref(false);
const statusSo = ref<"AKTIF" | "PASIF" | "">("");

const dialog = reactive({
  customerSearch: false,
  rekeningSearch: false,
  invoiceSearch: false,
  confirm: false,
});
const activeRowIndex = ref(0);
const dialogConfirm = reactive({ show: false, title: "", text: "", onConfirm: () => {} });
const isPosted = ref(false);
const dialogBk = ref(false);

const tableHeaders: DataTableHeader[] = [
  { title: "NO.", key: "no", sortable: false, align: "center", width: "44px" },
  { title: "NO. INVOICE / BK", key: "invoice", sortable: false, width: "165px" },
  { title: "TGL INVOICE", key: "tanggal", sortable: false, align: "center", width: "96px" },
  { title: "TOP", key: "top", sortable: false, align: "end", width: "56px" },
  { title: "JATUH TEMPO", key: "jatuhTempo", sortable: false, align: "center", width: "96px" },
  { title: "NOMINAL", key: "nominal", sortable: false, align: "end", width: "115px" },
  { title: "TERBAYAR", key: "terbayar", sortable: false, align: "end", width: "115px" },
  { title: "SISA PIUTANG", key: "sisa", sortable: false, align: "end", width: "115px" },
  { title: "BAYAR", key: "bayar", sortable: false, align: "end", width: "135px" },
  {
    title: "LUNASI",
    key: "lunasi",
    sortable: false,
    align: "center",
    width: "64px",
  },
  { title: "TGL BAYAR", key: "tglBayar", sortable: false, width: "120px" },
  { title: "KETERANGAN", key: "keterangan", sortable: false, width: "175px" },
  { title: "AKSI", key: "actions", sortable: false, align: "center", width: "48px" },
];

// --- Computed ---
// Cabang KPR boleh menambah invoice pada setoran yang sudah diposting
// (nominal, jenis, akun, customer, dan baris lama tetap terkunci).
const isKprAppend = computed(() => isPosted.value && cabangUser.value === "KPR");

const canEditForm = computed(
  () => authStore.can(MENU_ID, requiredPermission.value) && (!isPosted.value || isKprAppend.value)
);

const canAddRows = computed(() => !lockSoMode.value && (!isPosted.value || isKprAppend.value));

const isRowLocked = (item: Item): boolean =>
  isPosted.value && (!isKprAppend.value || !!item.locked);

const validItems = computed(() => items.value.filter((i) => i.invoice && i.invoice.trim() !== ""));

const overAllocatedCount = computed(
  () =>
    validItems.value.filter(
      (item) => !item.locked && Number(item.bayar || 0) > Number(item.sisa || 0)
    ).length
);

// --- Helpers ---
const moveCursorToEnd = (event: Event) => {
  const target = event.target as HTMLInputElement | null;
  if (!target) return;
  requestAnimationFrame(() => {
    const len = target.value.length;
    target.setSelectionRange(len, len);
  });
};

const getRowTextColor = (item: Item): string => {
  if (!item.invoice || item.locked) return "";
  if (Number(item.bayar || 0) > Number(item.sisa || 0)) return "row-warning-amber";
  if (Number(item.bayar || 0) > 0 && Number(item.bayar || 0) === Number(item.sisa || 0)) {
    return "row-paid-green";
  }
  return "";
};

function onHeaderNominalFocus(event: Event) {
  focusedRowId.value = "header_nominal";
  moveCursorToEnd(event);
}

function onHeaderNominalBlur() {
  focusedRowId.value = -1;
}

function onHeaderNominalUpdate(val: string | number) {
  header.nominal = Number(String(val).replace(/[^0-9]/g, "")) || 0;
}

function onItemBayarFocus(item: Item, event: Event) {
  focusedRowId.value = item.id;
  moveCursorToEnd(event);
}

// --- Methods ---
const calculateTotals = () => {
  const totalBayar = items.value.reduce((sum, item) => sum + (item.bayar || 0), 0);
  header.terbayar = totalBayar;
  header.sisa = header.nominal - totalBayar;
};

const addNewRow = () => {
  const lastItem = items.value[items.value.length - 1];
  if (!lastItem || lastItem.invoice) {
    items.value.push({
      id: Date.now() + Math.random(),
      invoice: "",
      tanggal: "",
      top: 0,
      jatuhTempo: "",
      nominal: 0,
      terbayar: 0,
      sisa: 0,
      bayar: 0,
      tglBayar: format(new Date(), "yyyy-MM-dd"),
      lunasi: false,
      keterangan: "",
      angsur: "",
    });
  }
};

const removeRow = (id: number) => {
  items.value = items.value.filter((item) => item.id !== id);
  if (items.value.length === 0) addNewRow();
  calculateTotals();
};

const onCustomerSelected = (customer: Customer) => {
  header.customer = customer;
  dialog.customerSearch = false;
  items.value = [];
  addNewRow();
  calculateTotals();
};

const openRekeningSearch = () => {
  dialog.rekeningSearch = true;
};

const onRekeningSelected = (akun: Akun) => {
  header.akun = akun;
  dialog.rekeningSearch = false;
};

const getTargetRowIndex = (index?: number): number => {
  if (typeof index === "number") return index;
  const emptyIdx = items.value.findIndex((i) => !i.invoice);
  if (emptyIdx !== -1) return emptyIdx;
  addNewRow();
  return items.value.length - 1;
};

const openUnpaidInvoiceSearch = (index?: number) => {
  if (!header.customer.kode) return toast.error("Pilih customer terlebih dahulu.");
  activeRowIndex.value = getTargetRowIndex(index);
  dialog.invoiceSearch = true;
};

const onUnpaidInvoiceSelected = (invoice: InvoiceItem) => {
  dialog.invoiceSearch = false;
  const isDuplicate = items.value.some((item) => item.invoice === invoice.invoice);
  if (isDuplicate) return toast.warning("Invoice tersebut sudah ada di dalam daftar.");

  const targetItem = items.value[activeRowIndex.value];
  if (targetItem) {
    Object.assign(targetItem, {
      ...invoice,
      id: targetItem.id,
      bayar: 0,
      lunasi: false,
      tglBayar: format(new Date(), "yyyy-MM-dd"),
    });
  }
  addNewRow();
};

const handleLunasi = (item: Item) => {
  if (item.lunasi) {
    const sisaSetoran =
      header.nominal -
      items.value.filter((i) => i.id !== item.id).reduce((sum, i) => sum + (i.bayar || 0), 0);
    item.bayar = Math.max(0, Math.min(item.sisa, sisaSetoran));
  } else {
    item.bayar = 0;
  }
  calculateTotals();
};

const resetForm = () => {
  Object.assign(header, createInitialHeader());
  lockSoMode.value = false;
  statusSo.value = "";
  items.value = [];
  addNewRow();
  markAsSaved();
};

const resetFormWithToast = () => {
  resetForm();
  toast.info("Form telah dibersihkan.");
};

const showConfirmation = (title: string, text: string, onConfirm: () => void) => {
  dialogConfirm.title = title;
  dialogConfirm.text = text;
  dialogConfirm.onConfirm = onConfirm;
  dialogConfirm.show = true;
};

const executeSave = async () => {
  if (isSaving.value) return;
  isSaving.value = true;
  try {
    const payload = { header, items: items.value, isNew: !isEditMode.value };
    const response = await api.post("/setoran-bayar-form/save", payload);
    toast.success(response.data.message);

    markAsSaved();

    const nomorSetoran = response.data.nomor;
    const url = router.resolve({ name: "CetakSetoranBayar", params: { nomor: nomorSetoran } }).href;
    window.open(url, "_blank");

    router.push({ name: "SetoranBayar" });
  } catch (err) {
    const error = err as AxiosError<{ message: string }>;
    toast.error(error.response?.data?.message || "Gagal menyimpan data.");
  } finally {
    isSaving.value = false;
  }
};

const handleSave = () => {
  if (!header.customer.kode) return toast.error("Customer harus diisi.");
  if (!header.nominal || header.nominal <= 0) return toast.error("Nominal setoran harus diisi.");
  if (header.sisa < 0)
    return toast.error("Sisa setoran tidak boleh minus. Periksa kembali alokasi pembayaran.");

  const today = format(new Date(), "yyyy-MM-dd");
  if (!isKprAppend.value && header.tanggal !== today) {
    return toast.error(`Tanggal Setoran harus hari ini (${today}).`);
  }

  if (isKprAppend.value && !items.value.some((i) => i.invoice && !i.locked && i.bayar > 0)) {
    return toast.error("Tambahkan minimal satu invoice baru dengan nominal Bayar.");
  }

  showConfirmation(
    "Konfirmasi Simpan Setoran",
    `Simpan setoran dari ${header.customer.nama} sebesar ${formatRupiah(header.nominal)}?`,
    executeSave
  );
};

const handleCancel = () => {
  showConfirmation(
    "Konfirmasi Batal",
    "Data yang belum disimpan akan hilang. Lanjutkan?",
    resetFormWithToast
  );
};

const closeForm = () => {
  markAsSaved();
  router.push({ name: "SetoranBayar" });
};

const handleClose = () => {
  showConfirmation("Konfirmasi Tutup", "Tutup form dan kembali ke halaman browse?", closeForm);
};

const openSoSearch = () => {
  if (!header.customer || !header.customer.kode) {
    toast.error("Pilih customer terlebih dahulu.");
    return;
  }
  isSoSearchVisible.value = true;
};

const onSoSelected = async (item: { Nomor: string; KdCus?: string; Customer?: string }) => {
  try {
    isLoading.value = true;

    const resp = await api.get(`/setoran-bayar-form/so/${encodeURIComponent(item.Nomor)}`);
    const data = resp.data;

    if (!data) {
      toast.error("SO tidak ditemukan.");
      return;
    }

    header.nomorSo = data.nomor || item.Nomor;

    if (data.customer?.kode) {
      header.customer = {
        kode: data.customer.kode,
        nama: data.customer.nama ?? "",
        alamat: data.customer.alamat ?? "",
        kota: data.customer.kota ?? "",
        telp: data.customer.telp ?? "",
      };
    } else if (item.KdCus) {
      header.customer = {
        kode: item.KdCus,
        nama: item.Customer || "",
        alamat: "",
        kota: "",
        telp: "",
      };
    }

    header.minimalDp = Number(data.minimalDp || 0);
    header.totalDp = Number(data.totalDp || 0);
    header.sisaMinimalDp = Number(data.sisaMinimalDp || 0);
    header.minimalPercent = Number(data.minimalPercent || 30);
    header.containsCustomOrDtf = !!data.containsCustomOrDtf;

    header.nominal = Math.round(header.sisaMinimalDp);
    header.terbayar = header.totalDp;
    header.sisa = Math.max(0, header.minimalDp - header.totalDp);

    lockSoMode.value = true;
    statusSo.value = data.soAktif === "Y" ? "AKTIF" : "PASIF";

    if (data.isInvoiced) {
      toast.info("Memuat invoice dari SO...");

      const invResp = await api.get("/setoran-bayar-form/lookup/invoices-from-so", {
        params: { nomorSo: item.Nomor },
      });

      const invItems = invResp.data || [];

      items.value = invItems.map((inv: InvoiceItem) => ({
        id: Date.now() + Math.random(),
        invoice: inv.invoice,
        tanggal: inv.tanggal,
        top: inv.top,
        jatuhTempo: inv.jatuhTempo,
        nominal: inv.nominal,
        terbayar: inv.terbayar,
        sisa: inv.sisa,
        bayar: 0,
        tglBayar: format(new Date(), "yyyy-MM-dd"),
        lunasi: false,
        keterangan: "",
        angsur: "",
      }));

      addNewRow();
      calculateTotals();
    }

    isSoSearchVisible.value = false;
  } catch (error) {
    console.error("onSoSelected error", error);
    toast.error("Gagal memuat detail SO.");
  } finally {
    isLoading.value = false;
  }
};

const clearSo = () => {
  header.nomorSo = "";
  header.minimalDp = 0;
  lockSoMode.value = false;
  statusSo.value = "";
  header.nominal = 0;
  items.value = [];
  addNewRow();
  calculateTotals();
  toast.info("Nomor SO dibersihkan.");
};

const openBkSearch = (index?: number) => {
  if (!header.customer.kode) return toast.error("Pilih customer terlebih dahulu.");
  activeRowIndex.value = getTargetRowIndex(index);
  dialogBk.value = true;
};

const onBkSelected = (bk: BiayaKirimLookupInvoice) => {
  dialogBk.value = false;

  const isDuplicate = items.value.some((item) => item.invoice === bk.Nomor);
  if (isDuplicate) return toast.warning("Biaya Kirim tersebut sudah ada dalam daftar.");

  const targetItem = items.value[activeRowIndex.value];
  if (targetItem) {
    Object.assign(targetItem, {
      invoice: bk.Nomor,
      tanggal: bk.Tanggal,
      nominal: bk.Nominal,
      terbayar: bk.Bayar,
      sisa: bk.Sisa,
      bayar: 0,
      tglBayar: format(new Date(), "yyyy-MM-dd"),
    });
  }

  addNewRow();
};

const handleInvoiceKeydown = (e: KeyboardEvent, index: number) => {
  if (!canAddRows.value || (items.value[index] && isRowLocked(items.value[index]))) return;

  switch (e.key) {
    case "F1":
      e.preventDefault();
      openUnpaidInvoiceSearch(index);
      break;
    case "F2":
      e.preventDefault();
      if (!isPosted.value) openBkSearch(index);
      break;
  }
};

// --- WATCHERS (UNSAVED CHANGES) ---
watch(
  [items, header],
  () => {
    if (isLoading.value || isSaving.value) return;

    const hasItems = items.value.some((i) => i.invoice !== "" || i.nominal > 0);
    const hasHeader = header.customer.kode !== "" || header.nominal > 0;

    uiStore.setUnsavedChanges(hasItems || hasHeader);
  },
  { deep: true }
);

onMounted(() => {
  const nomor = route.params.nomor as string;

  markAsSaved();

  if (!authStore.can(MENU_ID, requiredPermission.value)) {
    toast.error(
      `Anda tidak memiliki izin untuk ${isEditMode.value ? "mengubah" : "membuat"} data Setoran.`
    );
    router.push({ name: "SetoranBayar" });
    return;
  }

  if (isEditMode.value && nomor) {
    isLoading.value = true;

    api
      .get(`/setoran-bayar-form/${nomor}`)
      .then((response) => {
        const data = response.data;

        header.nomor = data.header.nomor;
        header.tanggal = format(new Date(data.header.tanggal), "yyyy-MM-dd");
        header.customer = {
          kode: data.header.customer_kode,
          nama: data.header.customer_nama,
          alamat: data.header.customer_alamat,
          kota: data.header.customer_kota,
          telp: data.header.customer_telp,
        };
        header.jenisSetor = data.header.jenisSetor;
        header.nominal = data.header.nominal;
        header.keterangan = data.header.keterangan;
        header.akun = {
          kode: data.header.akun_kode,
          nama: data.header.akun_nama,
          rekening: data.header.akun_rekening,
        };
        header.tanggalTransfer = data.header.tanggalTransfer
          ? format(new Date(data.header.tanggalTransfer), "yyyy-MM-dd")
          : "";
        header.nomorGiro = data.header.nomorGiro;
        header.tanggalGiro = data.header.tanggalGiro
          ? format(new Date(data.header.tanggalGiro), "yyyy-MM-dd")
          : "";
        header.tanggalJatuhTempo = data.header.tanggalJatuhTempo
          ? format(new Date(data.header.tanggalJatuhTempo), "yyyy-MM-dd")
          : "";
        header.nomorSo = data.header.nomorSo;

        const kprAppend = !!data.header.isPosted && cabangUser.value === "KPR";

        items.value = data.items.map((item: Partial<Item>) => ({
          id: Date.now() + Math.random(),
          invoice: item.invoice || "",
          tanggal: item.tanggal || "",
          top: item.top || 0,
          jatuhTempo: item.jatuhTempo || "",
          nominal: item.nominal || 0,
          terbayar: item.terbayar || 0,
          sisa: item.sisa || 0,
          bayar: kprAppend ? Number(item.bayar || 0) : 0,
          tglBayar: kprAppend
            ? format(new Date(item.tglBayar || new Date()), "yyyy-MM-dd")
            : format(new Date(), "yyyy-MM-dd"),
          lunasi: false,
          keterangan: item.keterangan || "",
          angsur: item.angsur || "",
          locked: kprAppend,
        }));
        addNewRow();
        calculateTotals();

        isPosted.value = data.header.isPosted;
        if (isKprAppend.value) {
          toast.info("Setoran sudah diposting. Anda hanya bisa menambahkan invoice baru.");
        } else if (isPosted.value) {
          toast.warning("Data ini sudah di-posting oleh finance dan tidak bisa diubah.");
        }
        nextTick(() => {
          markAsSaved();
        });
      })
      .catch((err: unknown) => {
        const error = err as AxiosError<{ message: string }>;
        toast.error(error.response?.data?.message || "Gagal memuat data setoran.");
        router.back();
      })
      .finally(() => {
        isLoading.value = false;
      });
  } else {
    resetForm();
    isLoading.value = false;
  }
});

watch(() => header.nominal, calculateTotals);
</script>

<template>
  <PageLayout :title="pageTitle" desktop-mode icon="mdi-cash-multiple">
    <template #header-actions>
      <v-btn
        v-if="canEditForm"
        size="small"
        prepend-icon="mdi-content-save"
        class="btn-primary-red"
        :loading="isSaving"
        @click="handleSave"
      >
        Simpan
      </v-btn>
      <v-btn
        v-if="!isPosted"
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
      <!-- Kolom Kiri: Informasi Setoran -->
      <div class="left-column">
        <div class="desktop-form-section header-section panel-card">
          <div class="panel-heading">
            <span>Informasi Setoran</span>
            <div class="d-flex align-center ga-1">
              <v-chip
                v-if="isPosted"
                size="x-small"
                color="amber-darken-3"
                variant="flat"
                class="font-weight-bold text-white"
              >
                POSTED
              </v-chip>
              <v-chip size="x-small" color="red-darken-4" variant="tonal" class="font-weight-bold">
                {{ cabangUser || "-" }}
              </v-chip>
            </div>
          </div>

          <!-- Nomor & Tanggal -->
          <div class="kv-box">
            <span class="kv-label">Nomor Setoran</span>
            <span class="kv-value doc-number tabular-num">
              {{ header.nomor || "Otomatis saat simpan" }}
            </span>
          </div>

          <v-text-field
            v-model="header.tanggal"
            label="Tanggal Setor *"
            type="date"
            variant="outlined"
            density="compact"
            hide-details
            :min="format(new Date(), 'yyyy-MM-dd')"
            :max="format(new Date(), 'yyyy-MM-dd')"
            :readonly="isPosted"
            class="form-field"
          />

          <!-- Customer -->
          <v-text-field
            v-model="header.customer.nama"
            label="Customer *"
            readonly
            :disabled="lockSoMode || isPosted"
            prepend-inner-icon="mdi-account-search-outline"
            :append-inner-icon="!lockSoMode && !isPosted ? 'mdi-magnify' : undefined"
            placeholder="Klik untuk pilih customer..."
            density="compact"
            hide-details
            variant="outlined"
            class="form-field"
            @click="
              () => {
                if (!lockSoMode && !isPosted) dialog.customerSearch = true;
              }
            "
            @click:append-inner="
              () => {
                if (!lockSoMode && !isPosted) dialog.customerSearch = true;
              }
            "
          />

          <!-- Kartu Info Customer Ringkas -->
          <div class="customer-card">
            <template v-if="header.customer.kode">
              <div class="d-flex align-center justify-space-between mb-1">
                <span class="cust-code tabular-num">{{ header.customer.kode }}</span>
                <span v-if="header.customer.telp" class="cust-meta tabular-num">
                  {{ header.customer.telp }}
                </span>
              </div>
              <div class="cust-addr">
                {{ header.customer.alamat || "-" }}
                <span v-if="header.customer.kota"> • {{ header.customer.kota }}</span>
              </div>
            </template>
            <div v-else class="cust-empty">
              Pilih customer terlebih dahulu sebelum memilih SO atau invoice.
            </div>
          </div>

          <!-- Metode Pembayaran -->
          <div class="sub-box">
            <div class="sub-box-title">Metode Setoran</div>
            <v-radio-group
              v-model="header.jenisSetor"
              inline
              density="compact"
              hide-details
              :disabled="isPosted"
              class="radio-compact"
            >
              <v-radio label="Tunai" value="TUNAI" />
              <v-radio label="Transfer" value="TRANSFER" />
              <v-radio label="QRIS" value="QRIS" />
              <v-radio label="Giro" value="GIRO" />
            </v-radio-group>

            <!-- Panel Transfer / QRIS -->
            <v-expand-transition>
              <div
                v-if="header.jenisSetor === 'TRANSFER' || header.jenisSetor === 'QRIS'"
                class="d-flex flex-column ga-2 mt-2"
              >
                <v-text-field
                  v-model="header.akun.kode"
                  label="Akun Bank / E-Wallet *"
                  readonly
                  prepend-inner-icon="mdi-bank-outline"
                  append-inner-icon="mdi-magnify"
                  placeholder="Pilih rekening..."
                  density="compact"
                  hide-details
                  variant="outlined"
                  :disabled="isPosted"
                  class="form-field"
                  @click="openRekeningSearch"
                  @click:append-inner="openRekeningSearch"
                />

                <div v-if="header.akun.kode" class="kv-box py-1 px-2">
                  <span class="kv-label">{{ header.akun.nama }}</span>
                  <span class="kv-value tabular-num">{{ header.akun.rekening || "-" }}</span>
                </div>

                <v-text-field
                  v-model="header.tanggalTransfer"
                  label="Tgl. Transaksi"
                  type="date"
                  variant="outlined"
                  density="compact"
                  hide-details
                  :readonly="isPosted"
                  class="form-field"
                />
              </div>
            </v-expand-transition>

            <!-- Panel Giro -->
            <v-expand-transition>
              <div v-if="header.jenisSetor === 'GIRO'" class="d-flex flex-column ga-2 mt-2">
                <v-text-field
                  v-model="header.nomorGiro"
                  label="No. Giro *"
                  variant="outlined"
                  density="compact"
                  hide-details
                  :readonly="isPosted"
                  class="form-field"
                />
                <div class="d-flex ga-2">
                  <v-text-field
                    v-model="header.tanggalGiro"
                    label="Tgl. Giro"
                    type="date"
                    variant="outlined"
                    density="compact"
                    hide-details
                    :readonly="isPosted"
                    class="form-field"
                  />
                  <v-text-field
                    v-model="header.tanggalJatuhTempo"
                    label="Jatuh Tempo"
                    type="date"
                    variant="outlined"
                    density="compact"
                    hide-details
                    :readonly="isPosted"
                    class="form-field"
                  />
                </div>
              </div>
            </v-expand-transition>
          </div>

          <!-- Referensi SO & Minimal DP -->
          <div class="sub-box">
            <div class="sub-box-title">Referensi SO & Nominal Setoran</div>

            <v-text-field
              v-model="header.nomorSo"
              label="Nomor SO (Opsional untuk DP)"
              readonly
              variant="outlined"
              density="compact"
              hide-details
              placeholder="Klik ikon cari untuk pilih SO..."
              class="form-field mb-2"
              @click="
                () => {
                  if (!isPosted) openSoSearch();
                }
              "
            >
              <template #append-inner>
                <v-btn
                  v-if="!isPosted"
                  icon="mdi-magnify"
                  variant="text"
                  size="x-small"
                  @click.stop="openSoSearch"
                />
                <v-btn
                  v-if="header.nomorSo && !isPosted"
                  icon="mdi-close"
                  variant="text"
                  size="x-small"
                  @click.stop="clearSo"
                />
              </template>
            </v-text-field>

            <template v-if="header.nomorSo">
              <div class="kv-box kv-amber mb-2">
                <span class="kv-label">Minimal DP ({{ header.minimalPercent || 30 }}%)</span>
                <span class="kv-value tabular-num">{{ formatRupiah(header.minimalDp) }}</span>
              </div>

              <div v-if="statusSo === 'AKTIF'" class="status-banner status-active mb-2">
                <v-icon size="14">mdi-check-circle</v-icon>
                <span>SO Aktif — Minimal DP terpenuhi</span>
              </div>

              <div v-else-if="statusSo === 'PASIF'" class="status-banner status-pasif mb-2">
                <v-icon size="14">mdi-alert-circle</v-icon>
                <span>SO Pasif — Minimal DP belum terpenuhi</span>
              </div>
            </template>

            <v-text-field
              :model-value="
                focusedRowId === 'header_nominal' ? header.nominal : formatRupiah(header.nominal)
              "
              label="Nominal Setoran *"
              variant="outlined"
              density="compact"
              hide-details
              :readonly="isPosted"
              class="form-field nominal-input"
              @focus="onHeaderNominalFocus"
              @blur="onHeaderNominalBlur"
              @update:model-value="onHeaderNominalUpdate"
            />
          </div>

          <v-textarea
            v-model="header.keterangan"
            label="Keterangan"
            rows="2"
            variant="outlined"
            density="compact"
            hide-details
            :readonly="isPosted"
            placeholder="Catatan setoran pembayaran..."
            class="form-field"
          />
        </div>
      </div>

      <!-- Kolom Kanan: Tabel Alokasi Invoice & Ringkasan -->
      <div class="right-column">
        <div class="table-panel">
          <div class="table-panel-header">
            <div class="d-flex align-center ga-3">
              <span class="table-panel-title">Alokasi Pembayaran Invoice / Biaya Kirim</span>
              <span v-if="overAllocatedCount > 0" class="legend-amber">
                <span class="legend-dot-amber" />
                {{ overAllocatedCount }} item melebihi sisa piutang
              </span>
              <span v-else-if="header.sisa < 0" class="legend-amber">
                <span class="legend-dot-amber" />
                Total bayar melebihi nominal setoran
              </span>
            </div>

            <div v-if="canAddRows" class="d-flex align-center ga-2">
              <v-btn
                size="x-small"
                prepend-icon="mdi-file-document-outline"
                class="btn-header-action"
                @click="openUnpaidInvoiceSearch()"
              >
                Cari Invoice (F1)
              </v-btn>
              <v-btn
                v-if="!isPosted"
                size="x-small"
                prepend-icon="mdi-truck-delivery-outline"
                class="btn-header-action"
                @click="openBkSearch()"
              >
                Biaya Kirim (F2)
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
                      v-model="item.invoice"
                      variant="underlined"
                      density="compact"
                      hide-details
                      placeholder="F1 Inv / F2 BK..."
                      class="cell-input"
                      :append-inner-icon="
                        !lockSoMode && !isRowLocked(item) ? 'mdi-magnify' : undefined
                      "
                      :readonly="lockSoMode || isRowLocked(item)"
                      @click:append-inner="openUnpaidInvoiceSearch(index)"
                      @keydown="handleInvoiceKeydown($event, index)"
                    />
                  </td>

                  <td class="text-center tabular-num">
                    {{ item.tanggal ? format(parseISO(item.tanggal), "dd-MM-yyyy") : "" }}
                  </td>

                  <td class="text-end tabular-num">
                    {{ item.invoice ? item.top : "" }}
                  </td>

                  <td class="text-center tabular-num">
                    {{ item.jatuhTempo ? format(parseISO(item.jatuhTempo), "dd-MM-yyyy") : "" }}
                  </td>

                  <td class="text-end tabular-num">
                    {{ item.invoice ? formatRupiah(item.nominal) : "" }}
                  </td>

                  <td class="text-end tabular-num">
                    {{ item.invoice ? formatRupiah(item.terbayar) : "" }}
                  </td>

                  <td class="text-end tabular-num font-weight-bold">
                    {{ item.invoice ? formatRupiah(item.sisa) : "" }}
                  </td>

                  <td class="text-end">
                    <v-text-field
                      v-if="item.invoice"
                      :model-value="
                        focusedRowId === item.id ? item.bayar : formatRupiah(item.bayar)
                      "
                      variant="underlined"
                      density="compact"
                      hide-details
                      :readonly="isRowLocked(item)"
                      class="cell-input cell-input-num"
                      @focus="onItemBayarFocus(item, $event)"
                      @blur="focusedRowId = -1"
                      @update:model-value="
                        item.bayar = Number(String($event).replace(/[^0-9]/g, '')) || 0;
                        calculateTotals();
                      "
                    />
                  </td>

                  <td class="text-center">
                    <v-checkbox
                      v-if="item.invoice"
                      v-model="item.lunasi"
                      hide-details
                      density="compact"
                      color="red-darken-4"
                      :disabled="isRowLocked(item)"
                      class="d-inline-flex justify-center"
                      @change="handleLunasi(item)"
                    />
                  </td>

                  <td>
                    <v-text-field
                      v-if="item.invoice"
                      v-model="item.tglBayar"
                      type="date"
                      variant="underlined"
                      density="compact"
                      hide-details
                      :readonly="isRowLocked(item)"
                      class="cell-input"
                    />
                  </td>

                  <td>
                    <v-text-field
                      v-if="item.invoice"
                      v-model="item.keterangan"
                      variant="underlined"
                      density="compact"
                      hide-details
                      :readonly="isRowLocked(item)"
                      class="cell-input"
                    />
                  </td>

                  <td class="text-center">
                    <v-btn
                      v-if="item.invoice && !lockSoMode && !isRowLocked(item)"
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

        <!-- Ringkasan & Bar Total Terbayar -->
        <div class="summary-footer-bar">
          <div class="summary-metrics">
            <div class="sum-cell">
              <span class="sum-label">Invoice Dialokasikan</span>
              <span class="sum-val tabular-num">{{ validItems.length }} dokumen</span>
            </div>
            <div class="sum-cell">
              <span class="sum-label">Nominal Setoran</span>
              <span class="sum-val tabular-num">{{ formatRupiah(header.nominal) }}</span>
            </div>
            <div class="sum-cell">
              <span class="sum-label">Sisa Setoran (Belum Dialokasi)</span>
              <span
                class="sum-val tabular-num"
                :class="
                  header.sisa < 0
                    ? 'text-warning-amber'
                    : header.sisa === 0 && header.nominal > 0
                    ? 'text-success-green'
                    : ''
                "
              >
                {{ formatRupiah(header.sisa) }}
              </span>
            </div>
          </div>

          <div class="grand-total-box">
            <span class="gt-label">Total Terbayar</span>
            <span class="gt-amount tabular-num">{{ formatRupiah(header.terbayar) }}</span>
          </div>
        </div>
      </div>
    </div>

    <CustomerSearchModal
      v-if="dialog.customerSearch"
      :gudang="authStore.user?.cabang || ''"
      source="invoice"
      @close="dialog.customerSearch = false"
      @customer-selected="onCustomerSelected"
    />

    <RekeningSearchModal
      v-if="dialog.rekeningSearch"
      :cabang="authStore.user?.cabang || ''"
      @close="dialog.rekeningSearch = false"
      @selected="onRekeningSelected"
    />

    <UnpaidInvoiceSearchModal
      v-if="dialog.invoiceSearch"
      :customer-kode="header.customer.kode"
      @close="dialog.invoiceSearch = false"
      @invoice-selected="onUnpaidInvoiceSelected"
    />

    <SoSearchModal
      v-if="isSoSearchVisible"
      :cabang="authStore.user?.cabang || ''"
      source="setoran-bayar"
      :customer="header.customer.kode"
      @close="isSoSearchVisible = false"
      @selected="onSoSelected"
    />

    <InvoiceSearchModal
      v-if="dialogBk"
      source="biaya-kirim"
      :customer-kode="header.customer.kode"
      @close="dialogBk = false"
      @invoice-selected="onBkSelected"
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
  grid-template-columns: 360px minmax(0, 1fr);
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
  gap: 9px;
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
.kv-box {
  padding: 6px 10px;
  border-radius: 8px;
  background-color: rgba(var(--v-theme-on-surface), 0.04);
  border-left: 3px solid #b71c1c;
}

.kv-box.kv-amber {
  background-color: rgba(178, 106, 0, 0.07);
  border-left-color: #b26a00;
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

/* Kartu Customer Ringkas */
.customer-card {
  padding: 7px 10px;
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.03);
  border: 1px dashed rgba(183, 28, 28, 0.25);
}

.cust-code {
  font-size: 11px;
  font-weight: 800;
  color: #b71c1c;
}

.cust-meta {
  font-size: 10.5px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.72);
}

.cust-addr {
  font-size: 10.5px;
  line-height: 1.4;
  color: rgba(var(--v-theme-on-surface), 0.78);
}

.cust-empty {
  font-size: 10.5px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

/* Sub-box Pengelompokan */
.sub-box {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(183, 28, 28, 0.16);
  background-color: rgba(183, 28, 28, 0.02);
}

.sub-box-title {
  font-size: 10.5px;
  font-weight: 700;
  color: #b71c1c;
  margin-bottom: 6px;
}

.radio-compact :deep(.v-label) {
  font-size: 11px !important;
  opacity: 1 !important;
}

.radio-compact :deep(.v-selection-control) {
  min-height: 24px !important;
  margin-right: 6px;
}

.status-banner {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 6px;
  font-size: 10.5px;
  font-weight: 700;
}

.status-active {
  background-color: rgba(46, 125, 50, 0.1);
  color: #2e7d32;
}

.status-pasif {
  background-color: rgba(183, 28, 28, 0.1);
  color: #b71c1c;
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

.nominal-input :deep(input) {
  font-size: 13px !important;
  font-weight: 800 !important;
  color: #b71c1c !important;
  text-align: right;
  font-variant-numeric: tabular-nums;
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

/* Pewarnaan Baris */
:deep(tr.row-warning-amber td) {
  background-color: rgba(178, 106, 0, 0.08) !important;
  color: #b26a00 !important;
  font-weight: 600;
}

:deep(tr.row-paid-green td) {
  background-color: rgba(46, 125, 50, 0.07) !important;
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
  grid-template-columns: repeat(3, minmax(135px, 1fr));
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
  min-width: 310px;
}

.gt-label {
  font-size: 13px;
  font-weight: 700;
}

.gt-amount {
  font-size: 22px;
  font-weight: 800;
  line-height: 1.1;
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
