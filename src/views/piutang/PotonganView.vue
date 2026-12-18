<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { format, subDays, parseISO } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import * as XLSX from "xlsx";
import AppDataTable from "@/components/AppDataTable.vue";
import { formatRupiah } from "@/utils/formatRupiah";
import axios from "axios";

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
  cellClass?: string;
}

interface PotonganHeader {
  Nomor: string;
  Tanggal: string;
  Nominal: number;
  Dibayarkan: number;
  Akun: string;
  NamaAkun: string;
  NoRekening: string;
  Kdcus: string;
  Customer: string;
  Alamat: string;
  Kota: string;
  Usr: string;
  Cab: string;
  Closing: string;
  Keterangan?: string;
  [key: string]: unknown;
}

interface PotonganDetail {
  tglbayar: string;
  invoice: string;
  bayar: number;
  angsur: string;
  nominal: number;
  terbayar: number;
  sisa_piutang: number;
}

interface PotonganExportHeader {
  Nomor: string;
  Tanggal?: string | Date;
  Nominal: number;
  Dibayarkan: number;
  Customer: string;
  Keterangan?: string;
  Usr?: string;
  [key: string]: unknown;
}

interface PotonganExportDetail {
  "Nomor Potongan": string;
  "Tanggal Potongan"?: string | Date;
  "Nama Customer": string;
  Invoice: string;
  [key: string]: unknown;
}

interface CabangOption {
  kode: string;
  nama: string;
}

const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "53";

// --- State ---
const masterData = ref<PotonganHeader[]>([]);
const details = ref<Record<string, PotonganDetail[]>>({});
const loading = ref(true);
const loadingDetails = ref(new Set<string>());
const selected = ref<PotonganHeader[]>([]);
const expanded = ref<string[]>([]);
const cabangList = ref<CabangOption[]>([]);
const quickSearch = ref("");
type ClosingFilterKey = "ALL" | "OPEN" | "CLOSED";
const closingFilter = ref<ClosingFilterKey>("ALL");

const filters = reactive({
  startDate: format(subDays(new Date(), 7), "yyyy-MM-dd"),
  endDate: format(new Date(), "yyyy-MM-dd"),
  cabang: authStore.user?.cabang || "",
  search: "",
});

// --- Computed ---
const isSingleSelected = computed(() => selected.value.length === 1);
const selectedRow = computed<PotonganHeader | null>(() =>
  isSingleSelected.value ? selected.value[0] : null
);

// --- Column Widths & Headers ---
const columnWidths = reactive<Record<string, number>>({
  "data-table-select": 42,
  "data-table-expand": 42,
  Nomor: 180,
  Tanggal: 105,
  Nominal: 125,
  Dibayarkan: 125,
  Akun: 110,
  NamaAkun: 220,
  NoRekening: 130,
  Kdcus: 95,
  Customer: 200,
  Alamat: 250,
  Kota: 135,
  Usr: 85,
  Cab: 75,
  Closing: 95,
});

const headers = computed<DataTableHeader[]>(() => [
  { title: "", key: "data-table-expand", width: columnWidths["data-table-expand"], fixed: true },
  { title: "Nomor", key: "Nomor", width: columnWidths.Nomor, fixed: true, align: "start" },
  { title: "Tanggal", key: "Tanggal", width: columnWidths.Tanggal, align: "center" },
  { title: "Nominal", key: "Nominal", width: columnWidths.Nominal, align: "end" },
  { title: "Dibayarkan", key: "Dibayarkan", width: columnWidths.Dibayarkan, align: "end" },
  { title: "Akun", key: "Akun", width: columnWidths.Akun, align: "center" },
  { title: "Nama Akun", key: "NamaAkun", width: columnWidths.NamaAkun, align: "start" },
  { title: "No. Rekening", key: "NoRekening", width: columnWidths.NoRekening, align: "start" },
  { title: "Kd. Cus", key: "Kdcus", width: columnWidths.Kdcus, align: "center" },
  { title: "Customer", key: "Customer", width: columnWidths.Customer, align: "start" },
  { title: "Alamat", key: "Alamat", width: columnWidths.Alamat, align: "start" },
  { title: "Kota", key: "Kota", width: columnWidths.Kota, align: "start" },
  { title: "User", key: "Usr", width: columnWidths.Usr, align: "center" },
  { title: "Cab", key: "Cab", width: columnWidths.Cab, align: "center" },
  { title: "Closing", key: "Closing", align: "center", width: columnWidths.Closing },
]);

const detailHeaders: DataTableHeader[] = [
  { title: "Tgl Bayar", key: "tglbayar", width: 110, align: "center" },
  { title: "No. Invoice", key: "invoice", width: 175, align: "start" },
  { title: "Nominal Invoice", key: "nominal", width: 135, align: "end" },
  { title: "Terbayar (Sblm)", key: "terbayar", width: 135, align: "end" },
  { title: "Sisa Piutang (Sblm)", key: "sisa_piutang", width: 140, align: "end" },
  { title: "Dibayarkan Potongan", key: "bayar", width: 150, align: "end" },
];

const stickyLeftOffsets = computed<Record<string, number>>(() => ({
  "data-table-select": 0,
  "data-table-expand": columnWidths["data-table-select"],
  Nomor: columnWidths["data-table-select"] + columnWidths["data-table-expand"],
}));

const stickyIdentityWidth = computed(
  () => columnWidths["data-table-select"] + columnWidths["data-table-expand"] + columnWidths.Nomor
);

const isStickyCol = (key: string) => key in stickyLeftOffsets.value;

// --- Summary KPI & Filtering ---
const filteredMasterData = computed(() => {
  let list = masterData.value;

  if (closingFilter.value === "OPEN") {
    list = list.filter((i) => i.Closing !== "Y");
  } else if (closingFilter.value === "CLOSED") {
    list = list.filter((i) => i.Closing === "Y");
  }

  const q = quickSearch.value.trim().toLowerCase();
  if (!q) return list;

  return list.filter((row) =>
    [row.Nomor, row.Customer, row.Kdcus, row.Akun, row.NamaAkun, row.Usr, row.Cab, row.Kota].some(
      (val) =>
        String(val ?? "")
          .toLowerCase()
          .includes(q)
    )
  );
});

const displayedTotals = computed(() =>
  filteredMasterData.value.reduce(
    (acc, item) => {
      acc.Nominal += Number(item.Nominal || 0);
      acc.Dibayarkan += Number(item.Dibayarkan || 0);
      return acc;
    },
    { Nominal: 0, Dibayarkan: 0 }
  )
);

const getDetailTotals = (nomor: string) => {
  const list = details.value[nomor] || [];
  return list.reduce(
    (acc, d) => {
      acc.nominal += Number(d.nominal || 0);
      acc.terbayar += Number(d.terbayar || 0);
      acc.sisa_piutang += Number(d.sisa_piutang || 0);
      acc.bayar += Number(d.bayar || 0);
      return acc;
    },
    { nominal: 0, terbayar: 0, sisa_piutang: 0, bayar: 0 }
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
const handleRowClick = (_event: Event, { item }: { item: PotonganHeader }) => {
  selected.value = [item];
};

const isRowSelected = (nomor: string) => selectedRow.value?.Nomor === nomor;

// --- Methods ---
const fetchCabangList = async () => {
  try {
    const response = await api.get("/setoran-bayar/lookup/cabang");
    cabangList.value = response.data;
    if (!filters.cabang && cabangList.value.length > 0) {
      filters.cabang = cabangList.value[0].kode;
    }
  } catch (error: unknown) {
    let msg = "Gagal memuat daftar cabang.";
    if (axios.isAxiosError(error)) msg = error.response?.data?.message || msg;
    toast.error(msg);
  }
};

let fetchSeq = 0;
const fetchMasterData = async () => {
  const seq = ++fetchSeq;
  loading.value = true;
  try {
    const response = await api.get("/potongan/master", { params: filters });
    if (seq !== fetchSeq) return;
    masterData.value = response.data;
    selected.value = [];
    expanded.value = [];
    details.value = {};
  } catch (error: unknown) {
    if (seq !== fetchSeq) return;
    let msg = "Gagal mengambil data.";
    if (axios.isAxiosError(error)) msg = error.response?.data?.message || msg;
    toast.error(msg);
  } finally {
    if (seq === fetchSeq) loading.value = false;
  }
};

const loadDetails = async (newlyExpandedItems: (PotonganHeader | string)[]) => {
  const getNomor = (x: PotonganHeader | string) => (typeof x === "string" ? x : x.Nomor);
  const nomorToLoad = newlyExpandedItems
    .map(getNomor)
    .find((nomor) => nomor && !details.value[nomor] && !loadingDetails.value.has(nomor));

  if (!nomorToLoad) return;

  loadingDetails.value.add(nomorToLoad);
  try {
    const response = await api.get<PotonganDetail[]>(`/potongan/browse-details/${nomorToLoad}`);
    details.value = { ...details.value, [nomorToLoad]: response.data };
  } catch (error: unknown) {
    const msg = `Gagal memuat detail untuk ${nomorToLoad}.`;
    if (error instanceof Error) toast.error(`${msg}: ${error.message}`);
    else toast.error(msg);
    expanded.value = expanded.value.filter((nomor) => nomor !== nomorToLoad);
  } finally {
    loadingDetails.value.delete(nomorToLoad);
  }
};

// Pewarnaan teks baris menggunakan getRowTextColor
const getRowTextColor = (item: PotonganHeader) => {
  return item.Closing === "N" ? "text-orange-darken-3 font-weight-bold" : "";
};

const handleNew = () => {
  router.push({ name: "PotonganCreate" });
};

const handleEdit = () => {
  if (!isSingleSelected.value || !selectedRow.value) return;
  const nomor = selectedRow.value.Nomor;
  router.push({ name: "PotonganEdit", params: { nomor } });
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
  const fileName = `Export_Potongan_${type === "header" ? "Header" : "Detail"}.xlsx`;

  if (type === "header") {
    try {
      toast.info("Mengambil data header dari server...");
      const response = await api.get<PotonganExportHeader[]>("/potongan/export-headers", {
        params: filters,
      });

      if (response.data.length === 0) {
        toast.warning("Tidak ada data header.");
        return;
      }

      const formattedHeader = response.data.map((item) => ({
        ...item,
        Tanggal: item.Tanggal ? formatDateIndo(item.Tanggal) : "",
      }));

      const worksheet = XLSX.utils.json_to_sheet(formattedHeader);
      worksheet["!cols"] = getAutoColumnWidth(formattedHeader);

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Potongan Header");
      XLSX.writeFile(workbook, fileName);

      toast.success("Header berhasil diekspor.");
    } catch (error: unknown) {
      let msg = "Gagal membuat file Excel.";
      if (axios.isAxiosError(error)) msg = error.response?.data?.message || msg;
      toast.error(msg);
    }
  } else if (type === "detail") {
    try {
      toast.info("Mengambil data detail dari server...");
      const response = await api.get<PotonganExportDetail[]>("/potongan/export-details", {
        params: filters,
      });

      if (response.data.length === 0) {
        toast.warning("Tidak ada data detail.");
        return;
      }

      const formattedDetail = response.data.map((row) => ({
        ...row,
        "Tanggal Potongan": row["Tanggal Potongan"] ? formatDateIndo(row["Tanggal Potongan"]) : "",
      }));

      const title = "LAPORAN DETAIL POTONGAN PIUTANG";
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
      XLSX.utils.book_append_sheet(workbook, worksheet, "Potongan Detail");
      XLSX.writeFile(workbook, fileName);

      toast.success("Detail berhasil diekspor.");
    } catch (error) {
      toast.error("Gagal mengekspor detail.");
      console.error(error);
    }
  }
};

onMounted(() => {
  fetchCabangList();
  fetchMasterData();
});

watch(filters, fetchMasterData, { deep: true });
</script>

<template>
  <PageLayout
    title="Daftar Potongan"
    icon="mdi-account-cash"
    :menu-id="MENU_ID"
    :loading="loading"
    desktop-mode
  >
    <template #header-actions>
      <v-btn
        v-if="authStore.can(MENU_ID, 'insert')"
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
        :disabled="!isSingleSelected"
        @click="handleEdit"
      >
        Ubah
      </v-btn>
      <v-menu offset-y>
        <template #activator="{ props }">
          <v-btn
            size="small"
            prepend-icon="mdi-file-excel"
            class="btn-header-teal"
            v-bind="props"
            :disabled="loading || masterData.length === 0"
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
        />

        <v-text-field
          v-model="quickSearch"
          placeholder="Cari nomor / customer / akun..."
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
          class="desktop-table kaosan-table potongan-table"
          fixed-header
          show-select
          return-object
          show-expand
          :row-props="(row: { item: PotonganHeader }) => ({ class: isRowSelected(row.item.Nomor) ? 'row-selected' : '' })"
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
                title="Lihat Rincian Potongan"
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
                  'font-mono font-weight-bold':
                    header.key === 'Nomor' ||
                    header.key === 'Akun' ||
                    header.key === 'NoRekening' ||
                    header.key === 'Kdcus',
                  'tabular-num':
                    header.key === 'Tanggal' ||
                    header.key === 'Nominal' ||
                    header.key === 'Dibayarkan',
                  'text-truncate':
                    header.key === 'NamaAkun' ||
                    header.key === 'Customer' ||
                    header.key === 'Alamat',
                },
              ]"
              :title="
                ['NamaAkun', 'Customer', 'Alamat'].includes(header.key)
                  ? String(item[header.key] || '')
                  : undefined
              "
            >
              <template v-if="header.key === 'Tanggal'">
                {{ item.Tanggal ? format(parseISO(String(item.Tanggal)), "dd/MM/yyyy") : "-" }}
              </template>
              <template v-else-if="['Nominal', 'Dibayarkan'].includes(header.key)">
                {{ formatRupiah(Number(item[header.key] || 0)) }}
              </template>
              <template v-else-if="header.key === 'Closing'">
                <span v-if="item.Closing === 'Y'" class="status-pill pill-green">YA</span>
                <span v-else class="status-pill pill-red">TIDAK</span>
              </template>
              <template v-else>
                {{ item[header.key] || "-" }}
              </template>
            </div>
          </template>

          <!-- Expanded Row: Detail Invoice Potongan -->
          <template #expanded-row="{ columns, item }">
            <tr>
              <td :colspan="columns.length" class="pa-0">
                <div class="detail-container">
                  <div class="detail-table-wrapper">
                    <div class="detail-header-bar">
                      <div class="d-flex align-center ga-2">
                        <v-icon size="14" color="red-darken-4">mdi-receipt-text-outline</v-icon>
                        <span>
                          Rincian Alokasi Potongan:
                          <strong class="font-mono">{{ item.Nomor }}</strong> —
                          <strong>{{ item.Customer }}</strong>
                        </span>
                      </div>
                      <span class="text-caption text-medium-emphasis">
                        Cabang: <strong class="font-mono">{{ item.Cab }}</strong> · User:
                        <strong>{{ item.Usr }}</strong>
                      </span>
                    </div>

                    <div
                      v-if="loadingDetails.has(item.Nomor)"
                      class="d-flex align-center justify-center pa-4 ga-2 text-caption"
                    >
                      <v-progress-circular indeterminate size="16" width="2" color="red-darken-4" />
                      <span>Memuat rincian potongan...</span>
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
                      <template #[`item.tglbayar`]="{ value }">
                        <div class="text-center tabular-num">
                          {{ value ? format(parseISO(String(value)), "dd/MM/yyyy") : "-" }}
                        </div>
                      </template>
                      <template #[`item.invoice`]="{ value }">
                        <div class="font-mono font-weight-semibold text-red-darken-4">
                          {{ value }}
                        </div>
                      </template>
                      <template #[`item.nominal`]="{ value }">
                        <div class="text-end tabular-num">
                          {{ formatRupiah(Number(value || 0)) }}
                        </div>
                      </template>
                      <template #[`item.terbayar`]="{ value }">
                        <div class="text-end tabular-num">
                          {{ formatRupiah(Number(value || 0)) }}
                        </div>
                      </template>
                      <template #[`item.sisa_piutang`]="{ value }">
                        <div class="text-end tabular-num">
                          {{ formatRupiah(Number(value || 0)) }}
                        </div>
                      </template>
                      <template #[`item.bayar`]="{ value }">
                        <div class="text-end tabular-num font-weight-bold text-red-darken-4">
                          {{ formatRupiah(Number(value || 0)) }}
                        </div>
                      </template>

                      <template #[`body.append`]>
                        <tr class="detail-subtotal-row font-weight-bold">
                          <td colspan="2" class="text-end">
                            Subtotal ({{ (details[item.Nomor] || []).length }} Invoice) :
                          </td>
                          <td class="text-end tabular-num">
                            {{ formatRupiah(getDetailTotals(item.Nomor).nominal) }}
                          </td>
                          <td class="text-end tabular-num">
                            {{ formatRupiah(getDetailTotals(item.Nomor).terbayar) }}
                          </td>
                          <td class="text-end tabular-num">
                            {{ formatRupiah(getDetailTotals(item.Nomor).sisa_piutang) }}
                          </td>
                          <td class="text-end tabular-num text-red-darken-4">
                            {{ formatRupiah(getDetailTotals(item.Nomor).bayar) }}
                          </td>
                        </tr>
                      </template>

                      <template #bottom></template>
                    </v-data-table>

                    <div v-else class="text-center pa-4 text-caption text-medium-emphasis">
                      Tidak ada rincian alokasi invoice.
                    </div>
                  </div>
                </div>
              </td>
            </tr>
          </template>

          <!-- Sticky Grand Total Footer -->
          <template v-if="filteredMasterData.length > 0" #[`body.append`]>
            <tr class="subtotal-row font-weight-bold">
              <td
                colspan="3"
                class="text-end sticky-total-left"
                :style="{
                  width: stickyIdentityWidth + 'px',
                  minWidth: stickyIdentityWidth + 'px',
                }"
              >
                GRAND TOTAL ({{ filteredMasterData.length }} Dokumen) :
              </td>
              <td>&nbsp;</td>
              <td class="text-end tabular-num">
                {{ formatRupiah(displayedTotals.Nominal) }}
              </td>
              <td class="text-end tabular-num text-red-darken-4">
                {{ formatRupiah(displayedTotals.Dibayarkan) }}
              </td>
              <td colspan="10">&nbsp;</td>
            </tr>
          </template>

          <template #bottom></template>
        </AppDataTable>
      </div>
    </div>
  </PageLayout>
</template>

<style scoped>
/* ==========================================================================
   TEMA MERAH KAOSAN (#B71C1C)
   ========================================================================== */

.browse-content {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;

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
  width: 225px !important;
  min-width: 180px !important;
  flex: 0 1 225px !important;
}

.filter-section :deep(.filter-field .v-input__control),
.filter-section :deep(.filter-field .v-field) {
  width: 100% !important;
  min-width: 100% !important;
}

.filter-field :deep(.v-field) {
  --v-field-border-radius: 8px;
  font-size: 11px !important;
  border-radius: 8px !important;
  background-color: rgb(var(--v-theme-surface)) !important;
  box-shadow: none !important;
}

.filter-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.28;
}

.filter-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

.filter-field :deep(input) {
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

.legend-filter-btn {
  font-size: 11px !important;
  font-weight: 600 !important;
  text-transform: none !important;
  color: rgba(var(--v-theme-on-surface), 0.72) !important;
  height: 26px !important;
  border-radius: 6px !important;
  padding: 0 8px !important;
}

.legend-active {
  background-color: #fff3e0 !important;
  color: #e65100 !important;
  border: 1px solid rgba(239, 108, 0, 0.35) !important;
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
.potongan-table :deep(tbody tr:not(.v-data-table__expanded__content) td:nth-child(1)) {
  position: sticky !important;
  left: 0;
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
}

.potongan-table :deep(tbody tr:not(.v-data-table__expanded__content) td:nth-child(2)) {
  position: sticky !important;
  left: v-bind('stickyLeftOffsets["data-table-expand"] + "px"');
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
}

.potongan-table :deep(tbody tr:not(.v-data-table__expanded__content) td:nth-child(3)) {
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

.pill-green {
  background-color: #e8f5e9;
  color: #2e7d32;
  border: 1px solid rgba(46, 125, 50, 0.25);
}

.pill-red {
  background-color: #ffebee;
  color: #c62828;
  border: 1px solid rgba(198, 40, 40, 0.25);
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

/* Sticky Grand Total Footer */
.kaosan-table :deep(tr.subtotal-row td) {
  position: sticky !important;
  bottom: 0;
  z-index: 5;
  background-color: #f3f4f6 !important;
  box-shadow: 0 -2px 4px rgba(0, 0, 0, 0.08);
  border-top: 1.5px solid rgba(183, 28, 28, 0.35) !important;
  border-bottom: 1.5px solid rgba(183, 28, 28, 0.35) !important;
  height: 30px !important;
  padding: 0 8px !important;
  font-size: 11px !important;
}

.kaosan-table :deep(tr.subtotal-row td.sticky-total-left) {
  left: 0;
  z-index: 7 !important;
  border-right: 2px solid rgba(183, 28, 28, 0.25) !important;
}

.rotate-180 {
  transform: rotate(180deg);
}
</style>
