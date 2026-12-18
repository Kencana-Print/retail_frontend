<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { format, subDays, parseISO, isValid } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import * as XLSX from "xlsx";
import axios, { AxiosError } from "axios";
import AppDataTable from "@/components/AppDataTable.vue";
import { formatRupiah } from "@/utils/formatRupiah";

// --- Interfaces ---
interface DataTableHeader {
  title: string;
  key: string;
  width?: number;
  fixed?: boolean;
  align?: "start" | "center" | "end";
  minWidth?: string | number;
  maxWidth?: string | number;
  sortable?: boolean;
}

interface RefundHeader {
  Nomor: string;
  Tanggal: string;
  User: string;
  Status: "PROSES" | "APPROVE" | "BATAL" | "";
  StatusAcc: "LAMA" | "MENUNGGU" | "ACC" | "DITOLAK" | "";
  Approved: string | null;
  TglApprove: string | null;
  Closing: string | null;
  AlasanBatal: string | null;
  [key: string]: unknown;
}

interface RefundDetail {
  no: number;
  NoTransaksi: string;
  Customer: string;
  Nominal: number;
  Approval: number;
  BankTujuan: string;
  NoRekening: string;
  AtasNama: string;
  Keterangan: string;
}

interface ExpandedItem {
  Nomor: string;
}

interface RefundExportHeader {
  Nomor: string;
  Tanggal?: string | Date;
  User: string;
  Status: string;
  ApprovedBy?: string;
  TglApprove?: string | Date;
  Closing?: string;
  [key: string]: unknown;
}

interface RefundExportDetail {
  "Nomor Refund": string;
  "Tanggal Refund"?: string | Date;
  "No Transaksi": string;
  [key: string]: unknown;
}

interface Cabang {
  kode: string;
  nama: string;
}

type StatusFilterKey = "ALL" | "BELUM" | "MENUNGGU" | "PROSES" | "APPROVE" | "BATAL";

const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "55";

const masterData = ref<RefundHeader[]>([]);
const details = ref<Record<string, RefundDetail[]>>({});
const loading = ref(true);
const loadingDetails = ref(new Set<string>());
const selected = ref<RefundHeader[]>([]);
const expanded = ref<string[]>([]);
const cabangList = ref<Cabang[]>([]);
const isCancelDialogOpen = ref(false);
const cancelReason = ref("");
const isCancelling = ref(false);
const quickSearch = ref("");
const statusFilter = ref<StatusFilterKey>("ALL");

const dialogConfirm = reactive({
  show: false,
  title: "",
  text: "",
  onConfirm: () => {},
  onCancel: () => {
    dialogConfirm.show = false;
  },
});

const filters = reactive({
  startDate: format(subDays(new Date(), 7), "yyyy-MM-dd"),
  endDate: format(new Date(), "yyyy-MM-dd"),
  cabang: "",
});

// --- Computed Permissions ---
const isSingleSelected = computed(() => selected.value.length === 1);
const selectedRow = computed<RefundHeader | null>(() =>
  isSingleSelected.value ? selected.value[0] : null
);
const isApprover = computed(() => authStore.user?.canApproveRefund === true);
const isPusat = computed(() => authStore.user?.cabang === "KDC");

const canNew = computed(() => !isApprover.value);
const canEdit = computed(() => {
  if (!isSingleSelected.value || !selectedRow.value) return false;
  if (selectedRow.value.Status === "BATAL") return false;

  const acc = selectedRow.value.StatusAcc;
  if (acc === "MENUNGGU") return false;

  if (!isApprover.value) {
    return !selectedRow.value.Approved && selectedRow.value.Closing !== "Y" && acc !== "ACC";
  }
  return acc !== "DITOLAK";
});
const canDelete = computed(() => {
  if (!isSingleSelected.value || isApprover.value) return false;
  if (selectedRow.value?.StatusAcc === "MENUNGGU") return false;
  return !selectedRow.value?.Approved && selectedRow.value?.Closing !== "Y";
});
const canCetak = computed(() => {
  if (!isSingleSelected.value || !selectedRow.value) return false;
  if (selectedRow.value.Status === "BATAL") return false;
  return !["MENUNGGU", "DITOLAK"].includes(selectedRow.value.StatusAcc);
});
const canCancel = computed(() => {
  if (!selectedRow.value) return false;
  if (!isApprover.value) return false;

  const status = selectedRow.value.Status || "";
  if (["MENUNGGU", "DITOLAK"].includes(selectedRow.value.StatusAcc)) return false;

  const isAlreadyCancelled = status === "BATAL";
  const isInitialState = status.trim() === "";
  return selectedRow.value.Closing !== "Y" && !isAlreadyCancelled && !isInitialState;
});

// --- Formatter ---
const formatTanggal = (dateString: string | undefined | null) => {
  if (!dateString) return "";
  const date = parseISO(dateString);
  return isValid(date) ? format(date, "dd/MM/yyyy") : dateString;
};

// --- Column Widths & Headers ---
const columnWidths = reactive<Record<string, number>>({
  "data-table-select": 42,
  "data-table-expand": 42,
  Nomor: 185,
  Tanggal: 110,
  User: 105,
  Status: 115,
  StatusAcc: 135,
  Approved: 105,
  TglApprove: 115,
  Closing: 90,
  AlasanBatal: 260,
});

const headers = computed<DataTableHeader[]>(() => [
  { title: "", key: "data-table-expand", width: columnWidths["data-table-expand"], fixed: true },
  { title: "Nomor", key: "Nomor", width: columnWidths.Nomor, fixed: true, align: "start" },
  { title: "Tanggal", key: "Tanggal", width: columnWidths.Tanggal, align: "center" },
  { title: "User", key: "User", width: columnWidths.User, align: "start" },
  { title: "Status", key: "Status", width: columnWidths.Status, align: "center" },
  { title: "Status ACC", key: "StatusAcc", width: columnWidths.StatusAcc, align: "center" },
  { title: "Approved", key: "Approved", width: columnWidths.Approved, align: "start" },
  { title: "Tgl Approve", key: "TglApprove", width: columnWidths.TglApprove, align: "center" },
  { title: "Closing", key: "Closing", width: columnWidths.Closing, align: "center" },
  {
    title: "Alasan Batal/Reset",
    key: "AlasanBatal",
    width: columnWidths.AlasanBatal,
    align: "start",
  },
]);

const detailHeaders = computed<DataTableHeader[]>(() => {
  const h: DataTableHeader[] = [
    { title: "No.", key: "no", width: 48, align: "center" },
    { title: "Nomor Transaksi", key: "NoTransaksi", width: 155, align: "start" },
    { title: "Pelanggan", key: "Customer", width: 210, align: "start" },
    { title: "Nominal Saldo", key: "Nominal", align: "end", width: 130 },
    { title: "Nominal Refund", key: "Approval", align: "end", width: 130 },
  ];
  if (isPusat.value) {
    h.push({ title: "Bank", key: "BankTujuan", width: 115, align: "center" });
    h.push({ title: "No. Rekening", key: "NoRekening", width: 155, align: "start" });
    h.push({ title: "Atas Nama", key: "AtasNama", width: 165, align: "start" });
  }
  h.push({ title: "Keterangan", key: "Keterangan", width: 220, align: "start" });
  return h;
});

const stickyLeftOffsets = computed<Record<string, number>>(() => ({
  "data-table-select": 0,
  "data-table-expand": columnWidths["data-table-select"],
  Nomor: columnWidths["data-table-select"] + columnWidths["data-table-expand"],
}));

const isStickyCol = (key: string) => key in stickyLeftOffsets.value;

// --- Summary KPI & Filtering ---
const summaryStats = computed(() => {
  let belum = 0;
  let menunggu = 0;
  let proses = 0;
  let approve = 0;
  let batal = 0;

  for (const item of masterData.value) {
    if (item.Status === "BATAL") batal++;
    else if (item.StatusAcc === "MENUNGGU") menunggu++;
    else if (!item.Status || item.Status.trim() === "") belum++;
    else if (item.Status === "PROSES") proses++;
    else if (item.Status === "APPROVE") approve++;
  }

  return {
    total: masterData.value.length,
    belum,
    menunggu,
    proses,
    approve,
    batal,
  };
});

const filteredMasterData = computed(() => {
  let list = masterData.value;

  if (statusFilter.value === "BATAL") {
    list = list.filter((i) => i.Status === "BATAL");
  } else if (statusFilter.value === "MENUNGGU") {
    list = list.filter((i) => i.Status !== "BATAL" && i.StatusAcc === "MENUNGGU");
  } else if (statusFilter.value === "BELUM") {
    list = list.filter(
      (i) =>
        i.Status !== "BATAL" && i.StatusAcc !== "MENUNGGU" && (!i.Status || i.Status.trim() === "")
    );
  } else if (statusFilter.value === "PROSES") {
    list = list.filter((i) => i.Status === "PROSES" && i.StatusAcc !== "MENUNGGU");
  } else if (statusFilter.value === "APPROVE") {
    list = list.filter((i) => i.Status === "APPROVE");
  }

  const q = quickSearch.value.trim().toLowerCase();
  if (!q) return list;

  return list.filter((row) =>
    [row.Nomor, row.User, row.Approved, row.AlasanBatal, formatTanggal(row.Tanggal)].some((val) =>
      String(val ?? "")
        .toLowerCase()
        .includes(q)
    )
  );
});

const toggleStatusFilter = (key: StatusFilterKey) => {
  statusFilter.value = statusFilter.value === key ? "ALL" : key;
};

const getDetailTotals = (nomor: string) => {
  const list = details.value[nomor] || [];
  return list.reduce(
    (acc, d) => {
      acc.Nominal += Number(d.Nominal || 0);
      acc.Approval += Number(d.Approval || 0);
      return acc;
    },
    { Nominal: 0, Approval: 0 }
  );
};

// --- Column Resize ---
const resizingColumnKey = ref<string | null>(null);
const startX = ref(0);
const startWidth = ref(0);

const onResizeStart = (e: MouseEvent, column: DataTableHeader) => {
  e.preventDefault();
  e.stopPropagation();
  resizingColumnKey.value = column.key;
  startX.value = e.pageX;
  startWidth.value =
    columnWidths[column.key] || (typeof column.width === "number" ? column.width : 100);
  document.addEventListener("mousemove", onResizeMove);
  document.addEventListener("mouseup", onResizeEnd);
  document.body.style.cursor = "col-resize";
};

const onResizeMove = (e: MouseEvent) => {
  if (!resizingColumnKey.value) return;
  const diff = e.pageX - startX.value;
  columnWidths[resizingColumnKey.value] = Math.max(42, startWidth.value + diff);
};

const onResizeEnd = () => {
  resizingColumnKey.value = null;
  document.removeEventListener("mousemove", onResizeMove);
  document.removeEventListener("mouseup", onResizeEnd);
  document.body.style.cursor = "";
};

// --- Row Selection ---
const handleRowClick = (_event: Event, { item }: { item: RefundHeader }) => {
  selected.value = [item];
};

const isRowSelected = (nomor: string) => selectedRow.value?.Nomor === nomor;

// --- API Methods ---
let fetchSeq = 0;
const fetchMasterData = async () => {
  const seq = ++fetchSeq;
  loading.value = true;
  selected.value = [];
  expanded.value = [];
  details.value = {};
  try {
    const response = await api.get<RefundHeader[]>("/refund", { params: filters });
    if (seq !== fetchSeq) return;
    masterData.value = response.data;
  } catch (err) {
    if (seq !== fetchSeq) return;
    let message = "Gagal mengambil data.";
    if (axios.isAxiosError(err)) {
      const axiosErr = err as AxiosError<{ message?: string }>;
      message = axiosErr.response?.data?.message || message;
    } else if (err instanceof Error) {
      message = err.message;
    }
    toast.error(message);
  } finally {
    if (seq === fetchSeq) loading.value = false;
  }
};

const fetchCabangOptions = async () => {
  try {
    const response = await api.get("/refund/cabang-options");
    cabangList.value = response.data;
    if (authStore.user?.cabang !== "KDC") {
      filters.cabang = authStore.user?.cabang || "";
    } else if (!filters.cabang && cabangList.value.length > 0) {
      filters.cabang = cabangList.value[0].kode;
    }
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      toast.error(err.response.data?.message || "Gagal memuat filter cabang.");
    } else {
      toast.error("Gagal memuat filter cabang.");
    }
  }
};

const loadDetails = async (newlyExpandedItems: (ExpandedItem | string)[]) => {
  const getNomor = (x: ExpandedItem | string) => (typeof x === "string" ? x : x.Nomor);
  const nomorToLoad = newlyExpandedItems
    .map(getNomor)
    .find((nomor) => nomor && !details.value[nomor] && !loadingDetails.value.has(nomor));

  if (!nomorToLoad) return;

  loadingDetails.value.add(nomorToLoad);
  try {
    const response = await api.get<RefundDetail[]>(`/refund/details/${nomorToLoad}`);
    details.value = {
      ...details.value,
      [nomorToLoad]: response.data.map((d, index) => ({ ...d, no: index + 1 })),
    };
  } catch (error: unknown) {
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || `Gagal memuat detail untuk ${nomorToLoad}.`);
  } finally {
    loadingDetails.value.delete(nomorToLoad);
  }
};

// Pewarnaan teks baris menggunakan getRowTextColor
const getRowTextColor = (item: RefundHeader) => {
  if (item.Status === "BATAL") return "text-grey";
  if (item.StatusAcc === "MENUNGGU") return "text-orange-darken-3 font-weight-bold";
  if (!item.Status || item.Status.trim() === "") return "text-red-darken-3 font-weight-bold";
  if (item.Status === "PROSES") return "text-blue-darken-3 font-weight-bold";
  return "";
};

const handleNew = () => router.push({ name: "refundCreate" });

const handleEdit = () => {
  if (!selectedRow.value) return;
  router.push({ name: "RefundEdit", params: { nomor: selectedRow.value.Nomor } });
};

const handleCetak = () => {
  if (!canCetak.value || !selectedRow.value) return;
  const routeData = router.resolve({
    name: "RefundPrint",
    params: { nomor: selectedRow.value.Nomor },
  });
  window.open(routeData.href, "_blank");
};

const openDeleteDialog = () => {
  if (!canDelete.value || !selectedRow.value) return;
  showConfirmation(handleDelete, `Yakin ingin hapus refund ${selectedRow.value.Nomor}?`);
};

const handleDelete = async () => {
  if (!selectedRow.value) return;
  try {
    const response = await api.delete(`/refund/${selectedRow.value.Nomor}`);
    toast.success(response.data.message);
    fetchMasterData();
  } catch (error) {
    const err = error as AxiosError<{ message: string }>;
    toast.error(err.response?.data?.message || "Gagal menghapus data.");
  }
};

const handleCancelRefund = async () => {
  if (!cancelReason.value || cancelReason.value.trim().length < 5) {
    return toast.error("Alasan pembatalan minimal 5 karakter.");
  }

  isCancelling.value = true;
  try {
    const response = await api.put(`/refund/cancel/${selectedRow.value?.Nomor}`, {
      reason: cancelReason.value.trim(),
    });

    toast.success(response.data.message);
    isCancelDialogOpen.value = false;
    cancelReason.value = "";
    fetchMasterData();
  } catch (err: unknown) {
    const error = err as AxiosError<{ message?: string }>;
    const msg = error.response?.data?.message || "Gagal membatalkan refund.";
    toast.error(msg);
  } finally {
    isCancelling.value = false;
  }
};

const formatDateIndo = (dateString: string | Date | null | undefined) => {
  if (!dateString) return "";
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
};

const getAutoColumnWidth = (data: Record<string, unknown>[]) => {
  if (data.length === 0) return [];
  return Object.keys(data[0]).map((key) => ({
    wch: Math.max(key.length + 5, 15),
  }));
};

const exportData = async (type: "header" | "detail") => {
  const fileName = type === "header" ? "Export_Refund_Header.xlsx" : "Export_Refund_Detail.xlsx";

  if (type === "header") {
    try {
      loading.value = true;
      toast.info("Mengambil data header dari server...");

      const response = await api.get<RefundExportHeader[]>("/refund/export-headers", {
        params: filters,
      });

      if (response.data.length === 0) {
        toast.warning("Tidak ada data header.");
        return;
      }

      const formattedHeader = response.data.map((item) => ({
        ...item,
        Tanggal: item.Tanggal ? formatDateIndo(item.Tanggal) : "",
        TglApprove: item.TglApprove ? formatDateIndo(item.TglApprove) : "",
      }));

      const worksheet = XLSX.utils.json_to_sheet(formattedHeader);
      worksheet["!cols"] = getAutoColumnWidth(formattedHeader);

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Header");
      XLSX.writeFile(workbook, fileName);

      toast.success("Header berhasil diekspor.");
    } catch (error) {
      const err = error as AxiosError<{ message: string }>;
      toast.error(err.response?.data?.message || "Gagal mengekspor data.");
    } finally {
      loading.value = false;
    }
  } else {
    try {
      loading.value = true;
      toast.info("Mengambil data detail dari server...");

      const response = await api.get<RefundExportDetail[]>("/refund/export-details", {
        params: filters,
      });

      if (response.data.length === 0) {
        toast.warning("Tidak ada data detail.");
        return;
      }

      const formattedDetail = response.data.map((row) => ({
        ...row,
        "Tanggal Refund": row["Tanggal Refund"] ? formatDateIndo(row["Tanggal Refund"]) : "",
      }));

      const title = "LAPORAN DETAIL REFUND SALDO";
      const dateRange = `Periode : ${formatDateIndo(filters.startDate)} s/d ${formatDateIndo(
        filters.endDate
      )}`;
      const tableHeaders = Object.keys(formattedDetail[0]);
      const tableData = formattedDetail.map((row) => Object.values(row as Record<string, unknown>));

      const excelData = [[title], [dateRange], [], tableHeaders, ...tableData];
      const worksheet = XLSX.utils.aoa_to_sheet(excelData);

      worksheet["!merges"] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: tableHeaders.length - 1 } },
        { s: { r: 1, c: 0 }, e: { r: 1, c: tableHeaders.length - 1 } },
      ];
      worksheet["!cols"] = tableHeaders.map((header) => ({ wch: Math.max(header.length + 5, 15) }));

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Detail");
      XLSX.writeFile(workbook, fileName);

      toast.success("Detail berhasil diekspor.");
    } catch (error) {
      const err = error as AxiosError<{ message: string }>;
      toast.error(err.response?.data?.message || "Gagal mengekspor data.");
    } finally {
      loading.value = false;
    }
  }
};

const showConfirmation = (action: () => void, text: string) => {
  dialogConfirm.onConfirm = () => {
    action();
    dialogConfirm.show = false;
  };
  dialogConfirm.text = text;
  dialogConfirm.title = "Konfirmasi Hapus";
  dialogConfirm.show = true;
};

onMounted(() => {
  if (!authStore.can(MENU_ID, "view")) {
    toast.error("Anda tidak memiliki hak akses untuk membuka halaman ini.");
    return router.push("/");
  }
  fetchCabangOptions();
  fetchMasterData();
});

watch(filters, fetchMasterData, { deep: true });
</script>

<template>
  <PageLayout
    title="Browse Pengajuan Refund"
    icon="mdi-cash-refund"
    :menu-id="MENU_ID"
    :loading="loading"
    desktop-mode
  >
    <template #header-actions>
      <v-btn
        v-if="authStore.can(MENU_ID, 'insert') && canNew"
        size="small"
        prepend-icon="mdi-plus"
        class="btn-primary-red"
        @click="handleNew"
      >
        Baru
      </v-btn>
      <v-btn
        v-if="authStore.can(MENU_ID, 'edit')"
        size="small"
        prepend-icon="mdi-pencil"
        class="btn-header-action"
        :disabled="!canEdit"
        @click="handleEdit"
      >
        Ubah
      </v-btn>
      <v-btn
        v-if="authStore.can(MENU_ID, 'edit')"
        size="small"
        prepend-icon="mdi-cancel"
        class="btn-header-warning"
        :disabled="!canCancel"
        @click="isCancelDialogOpen = true"
      >
        Batalkan
      </v-btn>
      <v-btn
        v-if="authStore.can(MENU_ID, 'delete') && canDelete"
        size="small"
        prepend-icon="mdi-delete"
        class="btn-header-danger"
        :disabled="!canDelete"
        @click="openDeleteDialog"
      >
        Hapus
      </v-btn>
      <v-btn
        v-if="authStore.can(MENU_ID, 'view')"
        size="small"
        prepend-icon="mdi-printer"
        class="btn-header-action"
        :disabled="!canCetak"
        @click="handleCetak"
      >
        Cetak
      </v-btn>
      <v-menu offset-y>
        <template #activator="{ props }">
          <v-btn
            v-if="authStore.can(MENU_ID, 'view')"
            size="small"
            prepend-icon="mdi-file-excel"
            class="btn-header-teal"
            v-bind="props"
          >
            Export
          </v-btn>
        </template>
        <v-list density="compact" class="export-menu">
          <v-list-item @click="exportData('header')">
            <template #prepend>
              <v-icon size="15" color="red-darken-4" class="me-2">mdi-table-headers-eye</v-icon>
            </template>
            <v-list-item-title>Export Header</v-list-item-title>
          </v-list-item>
          <v-list-item @click="exportData('detail')">
            <template #prepend>
              <v-icon size="15" color="red-darken-4" class="me-2">mdi-format-list-bulleted</v-icon>
            </template>
            <v-list-item-title>Export Detail</v-list-item-title>
          </v-list-item>
        </v-list>
      </v-menu>
    </template>

    <div class="browse-content">
      <!-- Filter Bar Rapat -->
      <div class="filter-section">
        <span class="filter-label">Periode:</span>
        <v-text-field
          v-model="filters.startDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-date"
        />
        <span class="filter-sep">s/d</span>
        <v-text-field
          v-model="filters.endDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-date"
        />

        <v-select
          v-model="filters.cabang"
          label="Cabang"
          :items="cabangList"
          item-title="nama"
          item-value="kode"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-cabang"
          :readonly="!isPusat"
        />

        <v-text-field
          v-model="quickSearch"
          placeholder="Cari nomor / user / alasan..."
          prepend-inner-icon="mdi-magnify"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-search"
          clearable
        />

        <v-spacer />

        <span v-if="selectedRow" class="selected-pill font-mono">
          Dipilih: <strong>{{ selectedRow.Nomor }}</strong>
        </span>

        <v-btn
          icon="mdi-refresh"
          variant="text"
          size="small"
          color="red-darken-4"
          title="Muat ulang data"
          :loading="loading"
          @click="fetchMasterData"
        />
      </div>

      <!-- KPI Status Filter Strip -->
      <div class="kpi-strip">
        <div
          class="kpi-card kpi-clickable"
          :class="{ 'kpi-active': statusFilter === 'ALL' }"
          @click="statusFilter = 'ALL'"
        >
          <div class="kpi-label">Total Pengajuan</div>
          <div class="kpi-value tabular-num">{{ summaryStats.total }}</div>
          <div class="kpi-sub">Semua status periode ini</div>
        </div>

        <div
          class="kpi-card kpi-clickable"
          :class="{ 'kpi-active-alert': statusFilter === 'BELUM' }"
          @click="toggleStatusFilter('BELUM')"
        >
          <div class="kpi-label d-flex align-center justify-space-between">
            <span>Belum Diproses</span>
            <span class="dot dot-red" />
          </div>
          <div class="kpi-value tabular-num text-red-darken-3">{{ summaryStats.belum }}</div>
          <div class="kpi-sub">Tahap 1 · perlu verifikasi</div>
        </div>

        <div
          class="kpi-card kpi-clickable"
          :class="{ 'kpi-active-warning': statusFilter === 'MENUNGGU' }"
          @click="toggleStatusFilter('MENUNGGU')"
        >
          <div class="kpi-label d-flex align-center justify-space-between">
            <span>Menunggu ACC SPV</span>
            <span class="dot dot-orange" />
          </div>
          <div class="kpi-value tabular-num text-orange-darken-3">{{ summaryStats.menunggu }}</div>
          <div class="kpi-sub">Menunggu keputusan SPV</div>
        </div>

        <div
          class="kpi-card kpi-clickable"
          :class="{ 'kpi-active-blue': statusFilter === 'PROSES' }"
          @click="toggleStatusFilter('PROSES')"
        >
          <div class="kpi-label d-flex align-center justify-space-between">
            <span>Sedang Diproses</span>
            <span class="dot dot-blue" />
          </div>
          <div class="kpi-value tabular-num text-blue-darken-3">{{ summaryStats.proses }}</div>
          <div class="kpi-sub">Tahap 2 · verifikasi bank</div>
        </div>

        <div
          class="kpi-card kpi-clickable"
          :class="{ 'kpi-active-green': statusFilter === 'APPROVE' }"
          @click="toggleStatusFilter('APPROVE')"
        >
          <div class="kpi-label d-flex align-center justify-space-between">
            <span>Approved / Batal</span>
            <span class="dot dot-green" />
          </div>
          <div class="kpi-value tabular-num">
            <span class="text-green-darken-3">{{ summaryStats.approve }}</span>
            <span class="mx-1 text-medium-emphasis">/</span>
            <span
              class="text-grey-darken-1 cursor-pointer"
              @click.stop="toggleStatusFilter('BATAL')"
            >
              {{ summaryStats.batal }}
            </span>
          </div>
          <div class="kpi-sub">Klik angka abu untuk filter batal</div>
        </div>
      </div>

      <!-- Tabel Utama -->
      <div class="table-container">
        <AppDataTable
          v-model="selected"
          v-model:expanded="expanded"
          :headers="headers"
          :items="filteredMasterData"
          :loading="loading"
          item-value="Nomor"
          density="compact"
          class="desktop-table kaosan-table refund-table"
          fixed-header
          show-select
          return-object
          show-expand
          single-select
          :row-props="(row: { item: RefundHeader }) => ({ class: isRowSelected(row.item.Nomor) ? 'row-selected' : '' })"
          @update:expanded="loadDetails"
          @click:row="handleRowClick"
        >
          <!-- Custom Header -->
          <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
            <tr>
              <th
                v-for="header in columns"
                :key="String(header.key)"
                :style="{
                  width: (columnWidths[String(header.key)] || header.width || 100) + 'px',
                  minWidth: (columnWidths[String(header.key)] || header.width || 100) + 'px',
                  maxWidth: (columnWidths[String(header.key)] || header.width || 100) + 'px',
                  left: isStickyCol(String(header.key))
                    ? stickyLeftOffsets[String(header.key)] + 'px'
                    : undefined,
                }"
                class="resizable-header"
                :class="{
                  'text-center': header.align === 'center',
                  'text-end': header.align === 'end',
                  'sticky-head-col': isStickyCol(String(header.key)),
                  'sticky-boundary': String(header.key) === 'Nomor',
                }"
                @click="
                  header.key !== 'data-table-expand' && header.key !== 'data-table-select'
                    ? toggleSort(header)
                    : null
                "
              >
                <div class="header-content">
                  <span class="header-title-text">{{ header.title }}</span>
                  <v-icon v-if="isSorted(header)" size="12" color="white" class="ms-1">
                    {{ getSortIcon(header) }}
                  </v-icon>
                </div>
                <div
                  v-if="header.key !== 'data-table-expand' && header.key !== 'data-table-select'"
                  class="resizer"
                  @mousedown.stop="
                    onResizeStart($event, {
                      key: String(header.key),
                      title: String(header.title),
                      width: columnWidths[String(header.key)] || Number(header.width) || 100,
                    })
                  "
                  @click.stop
                />
              </th>
            </tr>
          </template>

          <!-- Expand Button -->
          <template #[`item.data-table-expand`]="{ internalItem, toggleExpand, isExpanded }">
            <div class="d-flex justify-center">
              <v-btn
                icon="mdi-chevron-down"
                :class="{ 'rotate-180': isExpanded(internalItem) }"
                size="x-small"
                variant="text"
                color="red-darken-4"
                title="Lihat Rincian Refund"
                @click.stop="toggleExpand(internalItem)"
              />
            </div>
          </template>

          <!-- Body Cells (Tanpa nested <td>) -->
          <template
            v-for="header in headers.filter((h) => h.key !== 'data-table-expand')"
            #[`item.${header.key}`]="{ item }"
            :key="header.key"
          >
            <div
              class="cell-inner"
              :class="[
                getRowTextColor(item),
                {
                  'text-center': header.align === 'center',
                  'text-end': header.align === 'end',
                  'font-mono font-weight-bold': header.key === 'Nomor',
                  'tabular-num': header.key === 'Tanggal' || header.key === 'TglApprove',
                  'text-truncate': header.key === 'AlasanBatal',
                },
              ]"
              :title="header.key === 'AlasanBatal' ? String(item.AlasanBatal || '') : undefined"
            >
              <template v-if="header.key === 'Tanggal' || header.key === 'TglApprove'">
                {{ formatTanggal(item[header.key] as string) || "-" }}
              </template>

              <template v-else-if="header.key === 'Status'">
                <span
                  class="status-pill"
                  :class="
                    item.Status === 'BATAL'
                      ? 'pill-grey'
                      : item.Status === 'APPROVE'
                      ? 'pill-green'
                      : item.Status === 'PROSES'
                      ? 'pill-blue'
                      : 'pill-red'
                  "
                >
                  <v-icon v-if="item.Status === 'BATAL'" size="10" class="me-1">mdi-cancel</v-icon>
                  {{ item.Status || "BELUM" }}
                </span>
              </template>

              <template v-else-if="header.key === 'StatusAcc'">
                <span
                  v-if="item.StatusAcc && item.StatusAcc !== 'LAMA'"
                  class="status-pill"
                  :class="
                    item.StatusAcc === 'MENUNGGU'
                      ? 'pill-orange'
                      : item.StatusAcc === 'ACC'
                      ? 'pill-green'
                      : 'pill-red'
                  "
                >
                  {{ item.StatusAcc === "MENUNGGU" ? "MENUNGGU ACC" : item.StatusAcc }}
                </span>
                <span v-else class="text-medium-emphasis">-</span>
              </template>

              <template v-else-if="header.key === 'Closing'">
                <span v-if="item.Closing === 'Y'" class="status-pill pill-dark">CLOSE</span>
                <span v-else class="text-medium-emphasis">-</span>
              </template>

              <template v-else>
                {{ item[header.key] || "-" }}
              </template>
            </div>
          </template>

          <!-- Expanded Row: Detail Transaksi Refund -->
          <template #expanded-row="{ columns, item }">
            <tr>
              <td :colspan="columns.length" class="pa-0">
                <div class="detail-container">
                  <div class="detail-table-wrapper">
                    <div class="detail-header-bar">
                      <div class="d-flex align-center ga-2">
                        <v-icon size="14" color="red-darken-4">mdi-receipt-text-outline</v-icon>
                        <span>
                          Rincian Pengajuan Refund:
                          <strong class="font-mono">{{ item.Nomor }}</strong>
                        </span>
                      </div>
                      <span class="text-caption text-medium-emphasis">
                        User: <strong>{{ item.User }}</strong> ·
                        {{ formatTanggal(item.Tanggal) }}
                      </span>
                    </div>

                    <div
                      v-if="loadingDetails.has(item.Nomor)"
                      class="d-flex align-center justify-center pa-4 ga-2 text-caption"
                    >
                      <v-progress-circular indeterminate size="16" width="2" color="red-darken-4" />
                      <span>Memuat rincian refund...</span>
                    </div>

                    <v-data-table
                      v-else-if="(details[item.Nomor] || []).length > 0"
                      :headers="detailHeaders"
                      :items="details[item.Nomor]"
                      density="compact"
                      class="detail-table"
                      :items-per-page="-1"
                      hide-default-footer
                    >
                      <template #[`item.no`]="{ item: dItem }">
                        <div class="text-center tabular-num">{{ dItem.no }}</div>
                      </template>
                      <template #[`item.NoTransaksi`]="{ item: dItem }">
                        <div class="font-mono font-weight-semibold text-red-darken-4">
                          {{ dItem.NoTransaksi }}
                        </div>
                      </template>
                      <template #[`item.Nominal`]="{ item: dItem }">
                        <div class="text-end tabular-num">
                          {{ formatRupiah(dItem.Nominal) }}
                        </div>
                      </template>
                      <template #[`item.Approval`]="{ item: dItem }">
                        <div class="text-end tabular-num font-weight-bold text-red-darken-4">
                          {{ formatRupiah(dItem.Approval) }}
                        </div>
                      </template>
                      <template #[`item.BankTujuan`]="{ item: dItem }">
                        <div class="text-center font-weight-semibold">
                          {{ dItem.BankTujuan || "-" }}
                        </div>
                      </template>
                      <template #[`item.NoRekening`]="{ item: dItem }">
                        <div class="font-mono">{{ dItem.NoRekening || "-" }}</div>
                      </template>

                      <template #[`body.append`]>
                        <tr class="detail-subtotal-row font-weight-bold">
                          <td colspan="3" class="text-end">
                            Subtotal ({{ (details[item.Nomor] || []).length }} Transaksi) :
                          </td>
                          <td class="text-end tabular-num">
                            {{ formatRupiah(getDetailTotals(item.Nomor).Nominal) }}
                          </td>
                          <td class="text-end tabular-num text-red-darken-4">
                            {{ formatRupiah(getDetailTotals(item.Nomor).Approval) }}
                          </td>
                          <td :colspan="isPusat ? 4 : 1">&nbsp;</td>
                        </tr>
                      </template>

                      <template #bottom></template>
                    </v-data-table>

                    <div v-else class="text-center pa-4 text-caption text-medium-emphasis">
                      Tidak ada rincian transaksi refund.
                    </div>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </AppDataTable>
      </div>
    </div>

    <!-- Dialog Konfirmasi Hapus -->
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
            Tidak
          </v-btn>
          <v-btn size="small" class="btn-primary-red" @click="dialogConfirm.onConfirm">
            Ya, Lanjutkan
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Dialog Pembatalan Refund -->
    <v-dialog v-model="isCancelDialogOpen" max-width="480px" persistent>
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="dialog-header dialog-header-warning">
          <div class="d-flex align-center ga-2">
            <v-icon size="16" color="white">mdi-cancel</v-icon>
            <span>Alasan Pembatalan Refund</span>
          </div>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            color="white"
            @click="isCancelDialogOpen = false"
          />
        </div>

        <v-card-text class="pa-4">
          <div class="mb-3 text-body-2">
            Membatalkan pengajuan:
            <strong class="font-mono text-red-darken-4">{{ selectedRow?.Nomor }}</strong>
          </div>
          <v-textarea
            v-model="cancelReason"
            label="Tulis alasan pembatalan (minimal 5 karakter)..."
            variant="outlined"
            rows="3"
            hide-details
            autofocus
            class="form-field"
          />
        </v-card-text>

        <v-card-actions class="pa-3 dialog-actions">
          <v-spacer />
          <v-btn size="small" class="btn-header-action" @click="isCancelDialogOpen = false">
            Tutup
          </v-btn>
          <v-btn
            size="small"
            class="btn-primary-red"
            :loading="isCancelling"
            prepend-icon="mdi-check-circle"
            @click="handleCancelRefund"
          >
            Konfirmasi Batal
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
/* ==========================================================================
   TEMA MERAH KAOSAN (#B71C1C)
   ========================================================================== */

.browse-content,
.dialog-card {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
}

.browse-content {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  padding: 0;
  gap: 0;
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

.btn-header-warning {
  background-color: #fff3e0 !important;
  color: #e65100 !important;
  border: 1px solid rgba(230, 81, 0, 0.28) !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 6px !important;
  height: 26px !important;
  padding: 0 10px !important;
}

.btn-header-danger {
  background-color: #ffebee !important;
  color: #c62828 !important;
  border: 1px solid rgba(198, 40, 40, 0.28) !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 6px !important;
  height: 26px !important;
  padding: 0 10px !important;
}

.btn-header-teal {
  background-color: #00695c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 6px !important;
  height: 26px !important;
  padding: 0 10px !important;
}

.export-menu :deep(.v-list-item-title) {
  font-size: 11.5px !important;
  font-weight: 600;
}

/* Filter Bar Rapat */
.filter-section {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 6px !important;
  padding: 6px 12px !important;
  min-height: 40px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  border-bottom: 1px solid rgba(183, 28, 28, 0.15) !important;
  overflow-x: auto;
}

.filter-label,
.filter-sep {
  font-size: 11px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.72);
  white-space: nowrap;
}

.filter-section :deep(.field-date) {
  width: 132px !important;
  min-width: 132px !important;
  flex: 0 0 132px !important;
}

.filter-section :deep(.field-cabang) {
  width: 185px !important;
  min-width: 185px !important;
  flex: 0 0 185px !important;
}

.filter-section :deep(.field-search) {
  width: 220px !important;
  min-width: 180px !important;
  flex: 0 1 220px !important;
}

.filter-section :deep(.filter-field .v-input__control),
.filter-section :deep(.filter-field .v-field) {
  width: 100% !important;
  min-width: 100% !important;
}

.filter-field :deep(.v-field),
.form-field :deep(.v-field) {
  --v-field-border-radius: 8px;
  font-size: 11px !important;
  border-radius: 8px !important;
  background-color: rgb(var(--v-theme-surface)) !important;
  box-shadow: none !important;
}

.filter-field :deep(.v-field__outline),
.form-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.28;
}

.filter-field :deep(.v-field--focused .v-field__outline),
.form-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

.filter-field :deep(input),
.form-field :deep(textarea),
.form-field :deep(.v-label) {
  font-size: 11px !important;
}

.selected-pill {
  font-size: 10.5px;
  padding: 2px 8px;
  border-radius: 4px;
  background-color: rgba(183, 28, 28, 0.08);
  color: #b71c1c;
  border: 1px solid rgba(183, 28, 28, 0.2);
  white-space: nowrap;
}

/* KPI Strip (5 Kartu Interaktif) */
.kpi-strip {
  flex-shrink: 0;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
  padding: 10px 12px 0;
}

.kpi-card {
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid rgba(183, 28, 28, 0.16);
  background-color: rgba(183, 28, 28, 0.02);
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.kpi-clickable {
  cursor: pointer;
}

.kpi-clickable:hover {
  border-color: rgba(183, 28, 28, 0.4);
  background-color: rgba(183, 28, 28, 0.045);
}

.kpi-active {
  border-color: #b71c1c;
  background-color: rgba(183, 28, 28, 0.06);
}

.kpi-active-alert {
  border-color: #c62828;
  background-color: #ffebee;
}

.kpi-active-warning {
  border-color: #ef6c00;
  background-color: #fff3e0;
}

.kpi-active-blue {
  border-color: #1565c0;
  background-color: #e3f2fd;
}

.kpi-active-green {
  border-color: #2e7d32;
  background-color: #e8f5e9;
}

.kpi-label {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.kpi-value {
  font-size: 15px;
  font-weight: 700;
  color: rgb(var(--v-theme-on-surface));
  margin: 1px 0;
}

.kpi-sub {
  font-size: 10px;
  color: rgba(var(--v-theme-on-surface), 0.68);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}
.dot-red {
  background-color: #c62828;
}
.dot-orange {
  background-color: #ef6c00;
}
.dot-blue {
  background-color: #1565c0;
}
.dot-green {
  background-color: #2e7d32;
}

/* Container Tabel */
.table-container {
  flex: 1 1 0;
  min-height: 0;
  padding: 10px 12px 12px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.kaosan-table {
  height: 100%;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid rgba(183, 28, 28, 0.22) !important;
  display: flex;
  flex-direction: column;
}

.kaosan-table :deep(.v-data-table) {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.kaosan-table > :deep(.v-table__wrapper),
.kaosan-table :deep(.v-data-table > .v-table__wrapper) {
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

.kaosan-table :deep(thead) {
  position: sticky;
  top: 0;
  z-index: 10 !important;
}

/* Header Merah Kaosan */
.resizable-header {
  position: relative;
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
  user-select: none;
  cursor: pointer;
}

.resizable-header.sticky-head-col {
  position: sticky !important;
  z-index: 12 !important;
}

.resizable-header.sticky-boundary {
  border-right: 2px solid rgba(255, 255, 255, 0.45) !important;
}

.header-content {
  display: flex;
  align-items: center;
  width: 100%;
  height: 100%;
}

.resizable-header.text-center .header-content {
  justify-content: center;
}

.resizable-header.text-end .header-content {
  justify-content: flex-end;
}

.resizer {
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  width: 5px;
  cursor: col-resize;
  z-index: 10;
}

.resizer:hover,
.resizable-header:hover .resizer {
  background-color: rgba(255, 255, 255, 0.35);
}

/* Body Cells */
.kaosan-table :deep(tbody tr:not(.v-data-table__expanded__content) td) {
  font-size: 11px !important;
  height: 29px !important;
  padding: 0 8px !important;
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.08) !important;
  border-right: 1px solid rgba(var(--v-theme-on-surface), 0.08) !important;
  white-space: nowrap;
}

.kaosan-table :deep(tbody tr:nth-child(even):not(.v-data-table__expanded__content) td) {
  background-color: #fafafa;
}

.kaosan-table :deep(tbody tr:hover:not(.v-data-table__expanded__content) td) {
  background-color: #ffebee !important;
}

.kaosan-table :deep(tbody tr.row-selected td) {
  background-color: #ffcdd2 !important;
}

/* Sticky Left 3 Kolom Identitas */
.refund-table :deep(tbody tr:not(.v-data-table__expanded__content) td:nth-child(1)) {
  position: sticky !important;
  left: 0;
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
}

.refund-table :deep(tbody tr:not(.v-data-table__expanded__content) td:nth-child(2)) {
  position: sticky !important;
  left: v-bind('stickyLeftOffsets["data-table-expand"] + "px"');
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
}

.refund-table :deep(tbody tr:not(.v-data-table__expanded__content) td:nth-child(3)) {
  position: sticky !important;
  left: v-bind('stickyLeftOffsets.Nomor + "px"');
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
  border-right: 2px solid rgba(183, 28, 28, 0.25) !important;
}

/* Status Pill */
.status-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 4px;
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.03em;
  line-height: 1.5;
}

.pill-red {
  background-color: #ffebee;
  color: #c62828;
  border: 1px solid rgba(198, 40, 40, 0.25);
}

.pill-orange {
  background-color: #fff3e0;
  color: #e65100;
  border: 1px solid rgba(230, 81, 0, 0.25);
}

.pill-blue {
  background-color: #e3f2fd;
  color: #1565c0;
  border: 1px solid rgba(21, 101, 192, 0.25);
}

.pill-green {
  background-color: #e8f5e9;
  color: #2e7d32;
  border: 1px solid rgba(46, 125, 50, 0.25);
}

.pill-grey {
  background-color: #eeeeee;
  color: #616161;
  border: 1px solid rgba(97, 97, 97, 0.25);
}

.pill-dark {
  background-color: #263238;
  color: #ffffff;
}

/* Expanded Row Detail */
.detail-container {
  position: sticky;
  left: 0;
  z-index: 2;
  display: flex;
  justify-content: flex-start;
  align-items: flex-start;
  background-color: rgba(183, 28, 28, 0.02);
  border-bottom: 1px solid rgba(183, 28, 28, 0.2);
  padding: 10px 16px 12px 44px;
  width: calc(100vw - 24px);
  max-width: 100%;
  box-sizing: border-box;
}

.detail-table-wrapper {
  width: 100%;
  max-width: none;
  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(183, 28, 28, 0.25);
  border-radius: 6px;
  overflow: hidden;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.05);
}

.detail-header-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 12px;
  background-color: #ffebee;
  border-bottom: 1px solid rgba(183, 28, 28, 0.2);
  font-size: 11px;
  color: #8e0000;
}

.detail-table :deep(.v-table__wrapper) {
  height: auto !important;
  max-height: 320px;
  flex-grow: 0 !important;
  overflow: auto !important;
}

.detail-table :deep(thead tr th) {
  background-color: #f5f5f5 !important;
  color: #b71c1c !important;
  font-weight: 700 !important;
  font-size: 10.5px !important;
  height: 28px !important;
  padding: 0 8px !important;
  border-bottom: 1px solid rgba(183, 28, 28, 0.2) !important;
}

.detail-table :deep(tbody tr td) {
  font-size: 11px !important;
  height: 26px !important;
  padding: 0 8px !important;
}

.detail-subtotal-row td {
  background-color: #fafafa !important;
  border-top: 1.5px solid rgba(183, 28, 28, 0.3) !important;
  height: 28px !important;
  font-size: 11px !important;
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

.dialog-header-warning {
  background-color: #e65100;
}

.dialog-actions {
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  background-color: rgba(183, 28, 28, 0.03);
}

.rotate-180 {
  transform: rotate(180deg);
}
</style>
