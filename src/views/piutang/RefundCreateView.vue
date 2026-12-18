<script setup lang="ts">
import { ref, onMounted, computed, reactive } from "vue";
import api from "@/services/api";
import PageLayout from "@/components/PageLayout.vue";
import TransactionSearchModal from "@/components/lookup/TransactionSearchModal.vue";
import SoSearchModal from "@/components/lookup/SoSearchModal.vue";
import AuthWaitingDialog from "@/components/AuthWaitingDialog.vue";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { useRouter, useRoute } from "vue-router";
import { format } from "date-fns";
import axios from "axios";
import { formatRupiah } from "@/utils/formatRupiah";
import { useAuthPolling } from "@/composables/useAuthPolling";

const toast = useToast();
const authStore = useAuthStore();
const router = useRouter();
const route = useRoute();
const { startGlobalPolling } = useAuthPolling();
const MENU_ID = "55";
const API_BASE_PATH = "/refund-form";

// --- Interfaces ---
interface RefundDetail {
  id: number;
  nomor: string;
  tanggal: string;
  kdcus: string;
  customer: string;
  nominal: number;
  refund: number;
  apv: boolean;
  ket: string;
  iddrec: string;
  bank: string;
  norek: string;
  atasnama: string;
}

interface RefundHeader {
  nomor: string;
  tanggal: string;
  userCreate: string;
  userApv: string;
  isProcessed: boolean;
  isApproved: boolean;
  keterangan: string;
  statusAcc: string;
}

interface Transaction {
  Nomor: string;
  Tanggal: string;
  Kdcus: string;
  Customer: string;
  Sisa: number;
}

interface SoSearchResult {
  Nomor: string;
  Tanggal: string;
  KdCus: string;
  Customer: string;
}

interface RefundApiDetail {
  nomor: string;
  tanggal: string;
  kdcus: string;
  customer: string;
  nominal: number;
  refund: number;
  apv: boolean | number | string;
  ket: string;
  iddrec: string;
  bank: string;
  norek: string;
  atasnama: string;
}

// --- State ---
const header = ref<RefundHeader>({
  nomor: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  userCreate: authStore.user?.kode || "",
  userApv: "",
  isProcessed: false,
  isApproved: false,
  keterangan: "",
  statusAcc: "",
});

const items = ref<RefundDetail[]>([]);

const isTransactionSearchVisible = ref(false);
const activeRowIndex = ref(0);
const searchType = ref<"invoice" | "deposit">("invoice");
const isSaving = ref(false);
const isWaitingAuth = ref(false);
const isLoading = ref(true);
const isDataLoading = ref(false);
const isEditMode = ref(false);
const isSoSearchVisible = ref(false);

const dialogConfirm = reactive({
  show: false,
  title: "",
  text: "",
  onConfirm: () => {},
  onCancel: () => {
    dialogConfirm.show = false;
  },
});

const dialogConfirmCetak = reactive({
  show: false,
  nomor: "",
  onConfirm: () => {},
  onCancel: () => {},
});

const keBrowse = () => {
  isWaitingAuth.value = false;
  router.push({ name: "Refund" });
};

// --- Computed ---
const validItems = computed(() => items.value.filter((item) => item.nomor));

const totalSaldo = computed(() =>
  validItems.value.reduce((sum, item) => sum + (Number(item.nominal) || 0), 0)
);

const totalRefund = computed(() =>
  validItems.value.reduce((sum, item) => sum + (Number(item.refund) || 0), 0)
);

const totalApprovedCount = computed(
  () => validItems.value.filter((item) => item.apv === true).length
);

const isApprover = computed(() => authStore.user?.canApproveRefund === true);

const pageTitle = computed(() =>
  isEditMode.value ? `Ubah Refund: ${header.value?.nomor || ""}` : "Pengajuan Refund"
);
const canView = computed(() => authStore.can(MENU_ID, "view"));
const canInsert = computed(() => authStore.can(MENU_ID, "insert"));
const canEdit = computed(() => authStore.can(MENU_ID, "edit"));

const canSave = computed(() => {
  const statusAcc = header.value.statusAcc;
  if (isApprover.value) {
    return canEdit.value && statusAcc !== "MENUNGGU" && statusAcc !== "DITOLAK";
  }
  if (isEditMode.value) {
    const sudahDiajukan = statusAcc === "MENUNGGU" || statusAcc === "ACC";
    return canEdit.value && !header.value.isApproved && !sudahDiajukan;
  }
  return canInsert.value;
});

const canApprove = computed(() => isApprover.value && canEdit.value);
const canLookup = computed(() => !isApprover.value && !header.value.isApproved && canSave.value);

const tableHeaders = [
  { title: "No. Transaksi", key: "nomor", width: "165px" },
  { title: "Customer", key: "customer", width: "195px" },
  { title: "Nominal Saldo", key: "nominal", align: "end", width: "120px" },
  { title: "Refund (Rp)", key: "refund", align: "end", width: "125px" },
  { title: "APV", key: "apv", align: "center", width: "52px" },
  { title: "Bank", key: "bank", width: "115px" },
  { title: "No. Rekening", key: "norek", width: "140px" },
  { title: "Atas Nama", key: "atasnama", width: "155px" },
  { title: "Keterangan", key: "ket", width: "240px" },
  { title: "", key: "actions", sortable: false, align: "center", width: "44px" },
] as const;

// --- Methods ---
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

const initForm = async () => {
  header.value = {
    nomor: "",
    tanggal: format(new Date(), "yyyy-MM-dd"),
    userCreate: authStore.user?.nama || "",
    userApv: "",
    isProcessed: false,
    isApproved: false,
    keterangan: "",
    statusAcc: "",
  };
  items.value = [];
  addNewRow();
};

const addNewRow = () => {
  const lastItem = items.value[items.value.length - 1];
  if (!lastItem || lastItem.nomor) {
    items.value.push({
      id: Date.now() + Math.random(),
      nomor: "",
      tanggal: "",
      kdcus: "",
      customer: "",
      nominal: 0,
      refund: 0,
      apv: false,
      ket: "",
      iddrec: "",
      bank: "",
      norek: "",
      atasnama: "",
    });
  }
};

const loadRefundData = async (nomor: string) => {
  isLoading.value = true;
  isDataLoading.value = true;
  try {
    const response = await api.get(`${API_BASE_PATH}/${nomor}`);
    const { header: dataHeader, details: dataDetails } = response.data;

    Object.assign(header.value, dataHeader);

    items.value = (dataDetails || []).map((item: RefundApiDetail) => ({
      ...item,
      id: Math.random(),
      apv: item.apv === true || item.apv === 1 || item.apv === "Y",
    }));

    addNewRow();
    toast.success(`Data refund ${nomor} berhasil dimuat.`);
  } catch (error: unknown) {
    let msg = "Gagal memuat data.";
    if (axios.isAxiosError<{ message: string }>(error)) {
      msg = error.response?.data?.message || error.message || msg;
    } else if (error instanceof Error) {
      msg = error.message;
    }
    toast.error(msg);
    router.push({ name: "Refund" });
  } finally {
    isLoading.value = false;
    isDataLoading.value = false;
  }
};

const getEmptyRowIndex = () => {
  const emptyIdx = items.value.findIndex((i) => !i.nomor);
  if (emptyIdx !== -1) return emptyIdx;
  addNewRow();
  return items.value.length - 1;
};

const openSearchInvoice = (index: number) => {
  if (!canLookup.value) return;
  activeRowIndex.value = index;
  searchType.value = "invoice";
  isTransactionSearchVisible.value = true;
};

const openSearchDeposit = (index: number) => {
  if (!canLookup.value) return;
  activeRowIndex.value = index;
  searchType.value = "deposit";
  isTransactionSearchVisible.value = true;
};

const openSearchSo = (index: number) => {
  if (!canLookup.value) return;
  activeRowIndex.value = index;
  isSoSearchVisible.value = true;
};

const onTransactionSelected = (selectedTransaction: Transaction) => {
  isTransactionSearchVisible.value = false;

  const existingItem = items.value.find((item) => item.nomor === selectedTransaction.Nomor);
  if (existingItem) {
    toast.warning(`Nomor transaksi ${selectedTransaction.Nomor} sudah ada.`);
    return;
  }

  const item = items.value[activeRowIndex.value];
  if (item) {
    item.nomor = selectedTransaction.Nomor;
    item.tanggal = selectedTransaction.Tanggal;
    item.kdcus = selectedTransaction.Kdcus;
    item.customer = selectedTransaction.Customer;
    item.nominal = Math.abs(selectedTransaction.Sisa);
    item.iddrec = `${authStore.user?.cabang || "K01"}RF${Date.now()}`;
  }

  addNewRow();
};

const onSoSelected = async (selectedSo: SoSearchResult) => {
  isSoSearchVisible.value = false;
  isLoading.value = true;

  try {
    const response = await api.get(`${API_BASE_PATH}/lookup/so-details/${selectedSo.Nomor}`);
    const { header: soHeader, dps } = response.data;

    if (!dps || dps.length === 0) {
      toast.warning(
        `SO ${selectedSo.Nomor} ditemukan, tetapi tidak ada DP/Uang Muka yang tersisa.`
      );
      return;
    }

    const currentItem = items.value[activeRowIndex.value];
    let isFirstInsert = true;

    for (const dp of dps) {
      const rowData = {
        nomor: dp.nomor,
        tanggal: dp.tanggal,
        kdcus: soHeader.kdcus,
        customer: soHeader.customer,
        nominal: Number(dp.nominal),
        refund: 0,
        apv: false,
        ket: `Refund DP SO ${soHeader.nomor} (${dp.jenis})`,
        iddrec: `${authStore.user?.cabang || "K01"}RF${Date.now() + Math.random()}`,
        bank: "",
        norek: "",
        atasnama: "",
      };

      const isDpExist = items.value.find((i) => i.nomor === dp.nomor);
      if (isDpExist) {
        toast.info(`DP ${dp.nomor} sudah ada di list.`);
        continue;
      }

      if (isFirstInsert && currentItem && !currentItem.nomor) {
        Object.assign(currentItem, { ...rowData, id: currentItem.id });
        isFirstInsert = false;
      } else {
        items.value.push({
          ...rowData,
          id: Date.now() + Math.random(),
        });
      }
    }

    addNewRow();
  } catch (error) {
    console.error(error);
    toast.error("Gagal mengambil detail DP dari SO.");
  } finally {
    isLoading.value = false;
  }
};

const handleLineItemApproval = (item: RefundDetail) => {
  if (!isApprover.value) return;
  if (!item.apv) {
    item.refund = 0;
    item.bank = "";
    item.norek = "";
    item.atasnama = "";
  }
  updateHeaderApprovalStatus();
};

const updateHeaderApprovalStatus = () => {
  if (!isApprover.value) return;
  header.value.isApproved = items.value.some((item) => item.apv === true);
};

const removeRow = (id: number) => {
  if (isApprover.value || header.value.isApproved) return;
  items.value = items.value.filter((i) => i.id !== id);
  if (items.value.length === 0) addNewRow();
  updateHeaderApprovalStatus();
};

const simpanData = () => {
  if (!canSave.value) return toast.error("Izin ditolak.");

  if (validItems.value.length === 0) return toast.error("Minimal 1 baris terisi.");

  if (isApprover.value) {
    for (const item of validItems.value) {
      if (item.apv) {
        if (item.refund <= 0) return toast.error(`Nominal refund untuk ${item.nomor} belum diisi.`);
        if (!item.bank || !item.norek)
          return toast.error(`Data rekening untuk ${item.nomor} tidak lengkap.`);
      }
    }
  }

  showConfirmation("Konfirmasi Simpan", "Simpan data pengajuan refund ini?", executeSave);
};

const requestSpvAuth = async (nomor: string, lines: RefundDetail[]) => {
  const saldoTotal = lines.reduce((sum, i) => sum + (Number(i.nominal) || 0), 0);
  const customers = Array.from(new Set(lines.map((i) => i.customer).filter(Boolean)));

  const authResponse = await api.post("/auth-pin/request", {
    transaksi: nomor,
    jenis: "REFUND",
    keterangan: `Pengajuan Refund ${nomor}\nCustomer: ${
      customers.join(", ") || "-"
    }\nTotal saldo: ${formatRupiah(saldoTotal)} (${lines.length} transaksi)`,
    nominal: saldoTotal,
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
        `Refund ${nomor} disetujui ${approver}. Menunggu diproses finance.`,
      pesanDitolak: `Refund ${nomor} ditolak SPV. Perbaiki dan ajukan ulang dari daftar refund.`,
    }
  );
};

const executeSave = async () => {
  if (isSaving.value) return;
  if (!canSave.value) {
    toast.error("Anda tidak memiliki izin untuk menyimpan data ini.");
    return;
  }
  isSaving.value = true;
  try {
    const lines = validItems.value;
    const detailsToSend = lines.map((item) => ({
      ...item,
      refund: isApprover.value ? (item.apv ? item.refund : 0) : item.refund,
    }));

    const payload = {
      header: header.value,
      details: detailsToSend,
      isNew: !header.value.nomor,
      isApprover: isApprover.value,
    };

    const url = header.value.nomor ? `${API_BASE_PATH}/${header.value.nomor}` : `${API_BASE_PATH}/`;
    const response = header.value.nomor
      ? await api.put(url, payload)
      : await api.post(url, payload);

    toast.success(response.data.message);
    const savedNomor: string = response.data.nomor;

    if (response.data.perluAcc) {
      try {
        await requestSpvAuth(savedNomor, lines);
        return;
      } catch (authErr: unknown) {
        const msg = axios.isAxiosError<{ message: string }>(authErr)
          ? authErr.response?.data?.message
          : undefined;
        toast.warning(
          `Refund ${savedNomor} tersimpan, tetapi permintaan ACC SPV gagal terkirim: ${
            msg || "periksa koneksi"
          }. Hubungi admin untuk kirim ulang.`
        );
      }
      router.push({ name: "Refund" });
      return;
    }

    dialogConfirmCetak.nomor = savedNomor;
    dialogConfirmCetak.onConfirm = () => {
      const routeData = router.resolve({ name: "RefundPrint", params: { nomor: savedNomor } });
      window.open(routeData.href, "_blank");
      router.push({ name: "Refund" });
    };
    dialogConfirmCetak.onCancel = () => {
      router.push({ name: "Refund" });
    };
    dialogConfirmCetak.show = true;
  } catch (error: unknown) {
    if (axios.isAxiosError(error)) {
      toast.error(error.response?.data?.message || "Gagal menyimpan data.");
    } else if (error instanceof Error) {
      toast.error(error.message);
    } else {
      toast.error("Terjadi kesalahan yang tidak diketahui.");
    }
  } finally {
    isSaving.value = false;
  }
};

const handleBatal = () => {
  showConfirmation("Konfirmasi Batal", "Akan membatalkan perubahan?", () => {
    if (isEditMode.value) loadRefundData(route.params.nomor as string);
    else initForm();
  });
};

const handleTutup = () => {
  showConfirmation(
    "Konfirmasi Tutup",
    "Tutup form? Perubahan yang belum disimpan akan hilang.",
    () => {
      router.back();
    }
  );
};

const handleNomorKeydown = (e: KeyboardEvent, index: number, item: RefundDetail) => {
  if (item.nomor || !canLookup.value) return;

  switch (e.key) {
    case "F1":
      e.preventDefault();
      openSearchInvoice(index);
      break;
    case "F2":
      e.preventDefault();
      openSearchDeposit(index);
      break;
    case "F3":
      e.preventDefault();
      openSearchSo(index);
      break;
  }
};

onMounted(async () => {
  if (!canView.value) {
    isLoading.value = false;
    isDataLoading.value = false;
    toast.error("Anda tidak memiliki izin untuk mengakses halaman ini.");
    return;
  }

  isLoading.value = true;
  isDataLoading.value = true;

  const nomor = route.params.nomor as string;
  if (nomor) {
    isEditMode.value = true;
    await loadRefundData(nomor);
  } else {
    await initForm();
    isEditMode.value = false;
  }

  isLoading.value = false;
  isDataLoading.value = false;
});
</script>

<template>
  <PageLayout
    :title="pageTitle"
    icon="mdi-cash-refund"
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
      <v-btn size="small" prepend-icon="mdi-refresh" class="btn-header-action" @click="handleBatal">
        Batal
      </v-btn>
      <v-btn size="small" prepend-icon="mdi-close" class="btn-header-action" @click="handleTutup">
        Tutup
      </v-btn>
    </template>

    <div v-if="!canView && !isLoading && !isDataLoading" class="state-container">
      <v-icon size="56" color="red-darken-3" class="mb-3">mdi-lock-outline</v-icon>
      <h3 class="text-subtitle-1 font-weight-bold">Akses Ditolak</h3>
      <p class="text-caption text-medium-emphasis">
        Anda tidak memiliki izin untuk melihat halaman ini.
      </p>
    </div>

    <div v-else class="form-grid-container">
      <!-- Kolom Kiri -->
      <div class="left-column">
        <div v-if="header.statusAcc === 'MENUNGGU'" class="status-strip strip-warning">
          Menunggu ACC SPV — belum bisa diubah atau diproses finance.
        </div>
        <div v-else-if="header.statusAcc === 'DITOLAK'" class="status-strip strip-error">
          Ditolak SPV — perbaiki lalu simpan untuk mengajukan ulang.
        </div>
        <div v-else-if="header.statusAcc === 'ACC'" class="status-strip strip-success">
          ACC SPV disetujui — siap diproses finance.
        </div>

        <div class="desktop-form-section header-section">
          <div class="section-title">
            <v-icon size="14" color="red-darken-4">mdi-file-document-edit-outline</v-icon>
            <span>Informasi Pengajuan</span>
          </div>

          <v-row dense class="hide-details">
            <v-col cols="12">
              <v-text-field
                v-model="header.nomor"
                label="Nomor Refund"
                placeholder="(Otomatis saat disimpan)"
                readonly
                variant="outlined"
                density="compact"
                hide-details
                class="form-field font-mono-input"
              />
            </v-col>
            <v-col cols="12">
              <v-text-field
                v-model="header.tanggal"
                label="Tanggal"
                type="date"
                variant="outlined"
                density="compact"
                hide-details
                class="form-field"
                :readonly="isApprover || !canSave || header.isApproved"
              />
            </v-col>
            <v-col cols="6">
              <v-text-field
                v-model="header.userCreate"
                label="User Pengaju"
                readonly
                variant="outlined"
                density="compact"
                hide-details
                class="form-field"
              />
            </v-col>
            <v-col cols="6">
              <v-text-field
                v-model="header.userApv"
                label="User Approval"
                readonly
                variant="outlined"
                density="compact"
                hide-details
                class="form-field"
              />
            </v-col>
            <v-col cols="6">
              <v-checkbox
                v-model="header.isProcessed"
                label="Proses"
                density="compact"
                hide-details
                color="red-darken-4"
                class="compact-check"
                :disabled="!isApprover"
              />
            </v-col>
            <v-col cols="6">
              <v-checkbox
                v-model="header.isApproved"
                label="Approve"
                density="compact"
                hide-details
                color="green-darken-3"
                class="compact-check"
                :disabled="!isApprover"
              />
            </v-col>
            <v-col cols="12">
              <v-textarea
                v-model="header.keterangan"
                label="Keterangan"
                rows="3"
                variant="outlined"
                density="compact"
                hide-details
                class="form-field"
                :readonly="isApprover"
              />
            </v-col>
          </v-row>
        </div>

        <!-- Ringkasan Nominal -->
        <div class="desktop-form-section summary-card">
          <div class="section-title mb-2">
            <v-icon size="14" color="red-darken-4">mdi-calculator-variant-outline</v-icon>
            <span>Ringkasan</span>
          </div>

          <div class="summary-row">
            <span class="summary-label">Total Baris</span>
            <span class="summary-value tabular-num">
              {{ validItems.length }} item
              <span v-if="isApprover" class="text-green-darken-3">
                ({{ totalApprovedCount }} APV)
              </span>
            </span>
          </div>
          <div class="summary-row">
            <span class="summary-label">Total Saldo</span>
            <span class="summary-value tabular-num">{{ formatRupiah(totalSaldo) }}</span>
          </div>
          <div class="summary-divider" />
          <div class="summary-total-label">Total Refund Diajukan</div>
          <div class="summary-total-value tabular-num">
            {{ formatRupiah(totalRefund) }}
          </div>
        </div>
      </div>

      <!-- Kolom Kanan: Tabel Detail Transaksi -->
      <div class="right-column">
        <div class="desktop-form-section table-section">
          <div class="detail-toolbar">
            <div class="section-title mb-0">
              <v-icon size="14" color="red-darken-4">mdi-format-list-bulleted</v-icon>
              <span>Detail Transaksi Refund</span>
            </div>

            <div v-if="canLookup" class="shortcut-group">
              <v-btn
                size="x-small"
                class="shortcut-btn"
                prepend-icon="mdi-receipt-text-outline"
                @click="openSearchInvoice(getEmptyRowIndex())"
              >
                <span class="kbd">F1</span> Invoice
              </v-btn>
              <v-btn
                size="x-small"
                class="shortcut-btn"
                prepend-icon="mdi-wallet-plus-outline"
                @click="openSearchDeposit(getEmptyRowIndex())"
              >
                <span class="kbd">F2</span> Deposit
              </v-btn>
              <v-btn
                size="x-small"
                class="shortcut-btn"
                prepend-icon="mdi-cart-outline"
                @click="openSearchSo(getEmptyRowIndex())"
              >
                <span class="kbd">F3</span> Sales Order
              </v-btn>
            </div>
          </div>

          <div class="table-wrapper-outer">
            <v-data-table
              :headers="tableHeaders"
              :items="items"
              :loading="isLoading"
              class="desktop-table kaosan-table"
              density="compact"
              fixed-header
              :items-per-page="-1"
              hide-default-footer
            >
              <template #[`item.nomor`]="{ item, index }">
                <v-text-field
                  v-model="item.nomor"
                  variant="underlined"
                  density="compact"
                  hide-details
                  placeholder="F1 / F2 / F3..."
                  class="cell-input font-mono-input"
                  :readonly="!!item.nomor || !canLookup"
                  @keydown="handleNomorKeydown($event, index, item)"
                />
              </template>

              <template #[`item.customer`]="{ item }">
                <div class="text-truncate" :title="item.customer">
                  {{ item.customer || "-" }}
                </div>
              </template>

              <template #[`item.nominal`]="{ item }">
                <div class="text-end tabular-num">
                  {{ (item.nominal || 0).toLocaleString("id-ID") }}
                </div>
              </template>

              <template #[`item.refund`]="{ item }">
                <v-text-field
                  v-model.number="item.refund"
                  type="number"
                  variant="underlined"
                  density="compact"
                  hide-details
                  class="cell-input cell-input-right tabular-num"
                  placeholder="0"
                  :readonly="!isApprover || !item.apv || header.isApproved"
                  :max="item.nominal"
                  min="0"
                />
              </template>

              <template #[`item.apv`]="{ item }">
                <div class="d-flex justify-center">
                  <v-checkbox-btn
                    v-model="item.apv"
                    density="compact"
                    hide-details
                    color="green-darken-3"
                    :disabled="!isApprover || header.isApproved || !item.nomor"
                    @change="() => handleLineItemApproval(item)"
                  />
                </div>
              </template>

              <template #[`item.bank`]="{ item }">
                <v-text-field
                  v-model="item.bank"
                  variant="underlined"
                  density="compact"
                  hide-details
                  class="cell-input"
                  :disabled="!isApprover || !item.apv || header.isApproved"
                />
              </template>

              <template #[`item.norek`]="{ item }">
                <v-text-field
                  v-model="item.norek"
                  variant="underlined"
                  density="compact"
                  hide-details
                  class="cell-input font-mono-input"
                  :disabled="!canApprove || !item.apv"
                />
              </template>

              <template #[`item.atasnama`]="{ item }">
                <v-text-field
                  v-model="item.atasnama"
                  variant="underlined"
                  density="compact"
                  hide-details
                  class="cell-input"
                  :disabled="!canApprove || !item.apv"
                />
              </template>

              <template #[`item.ket`]="{ item }">
                <v-text-field
                  v-model="item.ket"
                  variant="underlined"
                  density="compact"
                  hide-details
                  class="cell-input"
                  :readonly="isApprover || header.isApproved || !canSave"
                />
              </template>

              <template #[`item.actions`]="{ item }">
                <div class="d-flex justify-center">
                  <v-btn
                    v-if="item.nomor && !isApprover && !header.isApproved"
                    icon="mdi-delete-outline"
                    size="x-small"
                    variant="text"
                    color="red-darken-3"
                    title="Hapus baris"
                    :disabled="!canSave"
                    @click="
                      showConfirmation('Konfirmasi Hapus', 'Hapus baris ini?', () =>
                        removeRow(item.id)
                      )
                    "
                  />
                </div>
              </template>

              <template #bottom></template>
            </v-data-table>
          </div>

          <div class="table-footer-bar">
            <v-btn
              v-if="canLookup"
              size="small"
              class="btn-header-action"
              prepend-icon="mdi-plus"
              @click="addNewRow"
            >
              Tambah Baris
            </v-btn>
            <div v-else class="text-caption text-medium-emphasis">
              {{
                isApprover
                  ? "Centang kolom APV lalu lengkapi Nominal Refund, Bank, No. Rekening, dan Atas Nama."
                  : "Mode baca saja."
              }}
            </div>

            <div class="text-caption tabular-num">
              Total Refund:
              <strong class="text-red-darken-4">{{ formatRupiah(totalRefund) }}</strong>
            </div>
          </div>
        </div>
      </div>
    </div>

    <TransactionSearchModal
      v-if="isTransactionSearchVisible"
      :searchType="searchType"
      :cabang="authStore.user?.cabang || 'K01'"
      @close="isTransactionSearchVisible = false"
      @selected="onTransactionSelected"
    />
    <SoSearchModal
      v-if="isSoSearchVisible"
      :cabang="authStore.user?.cabang || 'K01'"
      source="mutasi-out"
      @close="isSoSearchVisible = false"
      @selected="onSoSelected"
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

    <!-- Dialog Konfirmasi Cetak -->
    <v-dialog v-model="dialogConfirmCetak.show" max-width="420px" persistent>
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="dialog-header dialog-header-success">
          <div class="d-flex align-center ga-2">
            <v-icon size="16" color="white">mdi-check-circle-outline</v-icon>
            <span>Berhasil Disimpan</span>
          </div>
        </div>
        <v-card-text class="pa-4 text-body-2">
          Berhasil simpan dengan nomor
          <strong class="font-mono text-red-darken-4">{{ dialogConfirmCetak.nomor }}</strong
          >.
          <br />
          Ingin mencetak dokumen refund sekarang?
        </v-card-text>
        <v-card-actions class="pa-3 dialog-actions">
          <v-spacer />
          <v-btn size="small" class="btn-header-action" @click="dialogConfirmCetak.onCancel">
            Tidak
          </v-btn>
          <v-btn
            size="small"
            class="btn-primary-red"
            prepend-icon="mdi-printer"
            @click="dialogConfirmCetak.onConfirm"
          >
            Ya, Cetak
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <AuthWaitingDialog :model-value="isWaitingAuth" @tutup="keBrowse" />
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
  grid-template-columns: 300px minmax(0, 1fr);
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

.status-strip {
  flex: 0 0 auto;
  padding: 6px 10px;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.35;
  border-radius: 4px;
  border-left: 3px solid transparent;
}

.strip-warning {
  background-color: #fff8e1;
  border-color: #ef6c00;
  color: #e65100;
}

.strip-error {
  background-color: #ffebee;
  border-color: #c62828;
  color: #b71c1c;
}

.strip-success {
  background-color: #f1f8f1;
  border-color: #2e7d32;
  color: #1b5e20;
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
  row-gap: 8px;
}

.form-field :deep(.v-field) {
  --v-field-border-radius: 6px;
  font-size: 11.5px !important;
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
.form-field :deep(textarea),
.form-field :deep(.v-label) {
  font-size: 11.5px !important;
}

.font-mono-input :deep(input) {
  font-family: var(--font-mono) !important;
  font-weight: 600;
}

.compact-check :deep(.v-label) {
  font-size: 11.5px !important;
  font-weight: 600;
}

.compact-check :deep(.v-btn) {
  width: auto !important;
  height: auto !important;
  box-shadow: none !important;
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
  margin: 8px 0 6px;
}

.summary-total-label {
  font-size: 10.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.summary-total-value {
  font-size: 20px;
  font-weight: 800;
  color: #b71c1c;
  letter-spacing: -0.02em;
  line-height: 1.25;
  margin-top: 2px;
}

/* Detail Toolbar & Shortcut Chips */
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

/* Dialogs */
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

.dialog-header-success {
  background-color: #2e7d32;
}

.dialog-actions {
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  background-color: rgba(183, 28, 28, 0.03);
}

.state-container {
  height: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  flex-direction: column;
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
