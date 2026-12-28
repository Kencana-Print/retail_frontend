<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch } from "vue";
import { useRouter } from "vue-router";
import api from "@/services/api";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { format, subDays, parseISO } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import * as XLSX from "xlsx";
import type { AxiosError } from "axios";
import AppDataTable from "@/components/AppDataTable.vue";
import type { CSSProperties } from "vue";

// --- Tipe Data ---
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

interface SjWorkshopHeader {
  Nomor: string;
  Tanggal: string;
  Store: string;
  Nama_Store: string;
  Keterangan: string;
  Usr: string;
  Closing: "Y" | "N";
  NoTerima: string | null;
  Rute: string | null;
  NoManifest: string | null;
  NoSo: string;
  StatusLhk: string;
  QtySoJasa: number;
  QtyKirim: number;
  QtyKirimSo: number;
  Selisih: number;
  StatusQty: string;
  [key: string]: unknown;
}

interface SjWorkshopDetail {
  Kode: string;
  Nama: string;
  Ukuran: string;
  Jumlah: number;
}

interface Cabang {
  kode: string;
  nama: string;
}

interface FixedColumnLike {
  key?: string | null;
  fixed?: boolean;
  fixedOffset?: number;
  width?: number | string;
}

// --- Inisialisasi ---
const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "803";

// --- State ---
const filters = reactive({
  startDate: format(subDays(new Date(), 7), "yyyy-MM-dd"),
  endDate: format(new Date(), "yyyy-MM-dd"),
  cabang: "ALL",
});

const loading = ref(false);
const masterData = ref<SjWorkshopHeader[]>([]);
const selected = ref<SjWorkshopHeader[]>([]);
const expanded = ref<string[]>([]);
const cabangList = ref<Cabang[]>([]);
const loadingDetails = ref(new Set<string>());
const details = ref<Record<string, SjWorkshopDetail[]>>({});

// --- Computed Properties ---
const isSingleSelected = computed(() => selected.value.length === 1);
const selectedRow = computed(() => (isSingleSelected.value ? selected.value[0] : null));
// Hanya workshop pembuat (prefix nomor = cabang user), belum diterima, belum manifest, belum closing
const bisaDiubah = computed(() => {
  const r = selectedRow.value;
  if (!r) return false;
  const milikSendiri = String(r.Nomor).split(".")[0] === authStore.user?.cabang;
  return milikSendiri && r.Closing !== "Y" && !r.NoTerima && !r.NoManifest;
});

const ruteColor = (rute: string | null): string => {
  if (rute === "VIA DC") return "orange-darken-2";
  if (rute === "VIA EKSPEDISI") return "teal-darken-1";
  return "grey";
};

const kolomAngka = ["QtySoJasa", "QtyKirim", "QtyKirimSo", "Selisih"];

const lhkColor = (status: string): string => (status === "LENGKAP" ? "success" : "error");

const qtyColor = (status: string): string => {
  if (status === "SESUAI") return "success";
  if (status === "KURANG") return "orange-darken-2";
  if (status === "LEBIH") return "error";
  return "grey";
};

const fixedHeaderStyle = (
  cols: FixedColumnLike[],
  key: string | null | undefined
): CSSProperties => {
  const idx = cols.findIndex((c) => c.key === key);
  const col = idx >= 0 ? cols[idx] : undefined;
  if (!col || !col.fixed) return {};
  const left =
    typeof col.fixedOffset === "number"
      ? col.fixedOffset
      : cols
          .slice(0, idx)
          .filter((c) => c.fixed)
          .reduce((sum, c) => sum + (Number(c.width) || 0), 0);
  return { position: "sticky", left: `${left}px`, zIndex: 4 };
};

// --- Header Definisi (Resizable) ---
const masterHeaders = ref<DataTableHeader[]>([
  { title: "", key: "data-table-expand", width: 50, fixed: true },
  { title: "Nomor SJ", key: "Nomor", width: 180, fixed: true },
  { title: "Tanggal", key: "Tanggal", width: 120 },
  { title: "No. SO Jasa", key: "NoSo", width: 170 },
  { title: "Status LHK", key: "StatusLhk", width: 110, align: "center" },
  { title: "Kode Store", key: "Store", width: 100 },
  { title: "Tujuan Store", key: "Nama_Store", width: 250 },
  { title: "Rute", key: "Rute", width: 130 },
  { title: "Qty SO Jasa", key: "QtySoJasa", width: 110, align: "end" },
  { title: "Qty Kirim", key: "QtyKirim", width: 100, align: "end" },
  { title: "Total Kirim SO", key: "QtyKirimSo", width: 120, align: "end" },
  { title: "Selisih", key: "Selisih", width: 90, align: "end" },
  { title: "Status Qty", key: "StatusQty", width: 110, align: "center" },
  { title: "No. Manifest", key: "NoManifest", width: 170 },
  { title: "No. Terima SJ", key: "NoTerima", width: 160 },
  { title: "Keterangan", key: "Keterangan", width: 300 },
  { title: "User", key: "Usr", width: 120 },
  { title: "Closing", key: "Closing", width: 100, align: "center" },
]);

const detailHeaders = [
  { title: "Kode Barang", key: "Kode", width: "160px" },
  { title: "Nama Barang", key: "Nama", width: "350px" },
  { title: "Ukuran", key: "Ukuran", width: "100px", align: "center" },
  { title: "Jumlah", key: "Jumlah", align: "end", width: "100px" },
] as const;

// --- Methods: Resize Logic ---
const resizingColumn = ref<DataTableHeader | null>(null);
const startX = ref(0);
const startWidth = ref(0);

const onResizeStart = (e: MouseEvent, column: DataTableHeader) => {
  e.preventDefault();
  e.stopPropagation();
  resizingColumn.value = column;
  startX.value = e.pageX;
  startWidth.value = typeof column.width === "number" ? column.width : 100;
  document.addEventListener("mousemove", onResizeMove);
  document.addEventListener("mouseup", onResizeEnd);
  document.body.style.cursor = "col-resize";
};
const onResizeMove = (e: MouseEvent) => {
  if (!resizingColumn.value) return;
  const diff = e.pageX - startX.value;
  resizingColumn.value.width = Math.max(50, startWidth.value + diff);
};
const onResizeEnd = () => {
  resizingColumn.value = null;
  document.removeEventListener("mousemove", onResizeMove);
  document.removeEventListener("mouseup", onResizeEnd);
  document.body.style.cursor = "";
};

const handleRowClick = (_event: Event, { item }: { item: SjWorkshopHeader }) => {
  selected.value = [item];
};

// --- API Calls ---
const fetchMasterData = async () => {
  loading.value = true;
  masterData.value = [];
  selected.value = [];
  expanded.value = [];
  try {
    const response = await api.get("/operasional/workshop/sj-workshop", { params: filters });
    masterData.value = response.data;
  } catch (error: unknown) {
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || "Gagal mengambil data.");
  } finally {
    loading.value = false;
  }
};

const fetchCabangList = async () => {
  try {
    const response = await api.get("/surat-jalan/lookup/cabang"); // Menggunakan lookup yang sudah ada
    cabangList.value = [{ kode: "ALL", nama: "SEMUA STORE" }, ...response.data];
  } catch (error: unknown) {
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || "Gagal memuat daftar cabang.");
  }
};

const loadDetails = async (newlyExpandedItems: SjWorkshopHeader[]) => {
  const itemToLoad = newlyExpandedItems.find(
    (item) => !details.value[item.Nomor] && !loadingDetails.value.has(item.Nomor)
  );
  if (!itemToLoad) return;

  const nomorToLoad = itemToLoad.Nomor;
  loadingDetails.value.add(nomorToLoad);
  try {
    const response = await api.get(`/operasional/workshop/sj-workshop/${nomorToLoad}`);
    details.value[nomorToLoad] = response.data;
  } catch {
    toast.error(`Gagal memuat detail untuk ${nomorToLoad}`);
    details.value[nomorToLoad] = [];
  } finally {
    loadingDetails.value.delete(nomorToLoad);
  }
};

// --- Actions ---
const handleNew = () => router.push({ name: "SjWorkshopCreate" });

const handleEdit = () => {
  if (!selectedRow.value || !bisaDiubah.value) return;
  router.push({ name: "SjWorkshopEdit", params: { nomor: selectedRow.value.Nomor } });
};

const printData = () => {
  if (!isSingleSelected.value) return;
  const url = router.resolve({
    name: "SjWorkshopPrint",
    params: { nomor: selected.value[0].Nomor },
  }).href;
  window.open(url, "_blank");
};

// --- Utilities ---
const formatDateIndo = (dateString: string | Date | null | undefined) => {
  if (!dateString) return "";
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
};

const getRowTextColor = (item: SjWorkshopHeader) => {
  if (item.Closing === "Y") return "text-grey";
  if (!item.NoTerima) return "text-red font-weight-bold";
  return "";
};

const exportData = async () => {
  if (masterData.value.length === 0) return toast.warning("Tidak ada data untuk diekspor.");
  try {
    const formattedHeader = masterData.value.map((item) => ({
      "Nomor SJ": item.Nomor,
      Tanggal: item.Tanggal ? formatDateIndo(item.Tanggal) : "",
      "No. SO Jasa": item.NoSo,
      "Status LHK": item.StatusLhk,
      "Kode Store": item.Store,
      "Tujuan Store": item.Nama_Store,
      Rute: item.Rute ?? "",
      "Qty SO Jasa": item.QtySoJasa,
      "Qty Kirim": item.QtyKirim,
      "Total Kirim SO": item.QtyKirimSo,
      Selisih: item.Selisih,
      "Status Qty": item.StatusQty,
      "No. Manifest": item.NoManifest ?? "",
      "No. Terima SJ": item.NoTerima ?? "",
      Keterangan: item.Keterangan,
      User: item.Usr,
      Closing: item.Closing,
    }));

    const worksheet = XLSX.utils.json_to_sheet(formattedHeader);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "SJ Workshop Header");
    XLSX.writeFile(workbook, "Export_SJ_Workshop.xlsx");
    toast.success("File Excel berhasil dibuat.");
  } catch {
    toast.error("Gagal membuat file Excel.");
  }
};

onMounted(async () => {
  await fetchCabangList();
  if (authStore.can(MENU_ID, "view")) {
    fetchMasterData();
  } else {
    toast.error("Akses ditolak.");
    router.push("/");
  }
});

let debounceTimer: ReturnType<typeof setTimeout>;
watch(
  filters,
  () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      fetchMasterData();
    }, 500);
  },
  { deep: true }
);
</script>

<template>
  <PageLayout title="Surat Jalan ke Store" icon="mdi-truck-fast-outline">
    <template #header-actions>
      <v-btn
        v-if="authStore.can(MENU_ID, 'insert')"
        size="small"
        variant="flat"
        class="btn-primary-red"
        prepend-icon="mdi-plus"
        @click="handleNew"
      >
        Baru
      </v-btn>
      <v-btn
        v-if="authStore.can(MENU_ID, 'edit')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        prepend-icon="mdi-pencil"
        :disabled="!isSingleSelected || !bisaDiubah"
        @click="handleEdit"
      >
        Ubah
      </v-btn>
      <v-btn
        v-if="authStore.can(MENU_ID, 'view')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        prepend-icon="mdi-printer"
        :disabled="!isSingleSelected"
        @click="printData"
      >
        Cetak
      </v-btn>
      <v-btn
        size="small"
        variant="tonal"
        class="btn-header-action"
        prepend-icon="mdi-file-excel"
        @click="exportData"
      >
        Export
      </v-btn>
    </template>

    <div class="browse-content">
      <div class="filter-section">
        <v-label class="filter-label">Periode:</v-label>
        <v-text-field
          v-model="filters.startDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          style="max-width: 150px"
        />
        <v-label class="mx-2">s/d</v-label>
        <v-text-field
          v-model="filters.endDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          style="max-width: 150px"
        />
        <v-select
          label="Tujuan Store"
          v-model="filters.cabang"
          :items="cabangList"
          item-title="nama"
          item-value="kode"
          density="compact"
          hide-details
          variant="outlined"
          class="ms-4"
          style="max-width: 250px"
        />
        <v-spacer />
        <div class="d-flex align-center ga-2 text-caption">
          <v-icon color="red" icon="mdi-square-rounded" size="small"></v-icon> Belum Diterima
        </div>
        <v-btn
          icon="mdi-refresh"
          variant="text"
          size="small"
          class="btn-refresh"
          @click="fetchMasterData"
        />
      </div>

      <div class="table-container">
        <AppDataTable
          v-model="selected"
          v-model:expanded="expanded"
          :headers="masterHeaders"
          :items="masterData"
          :loading="loading"
          item-value="Nomor"
          density="compact"
          class="desktop-table"
          fixed-header
          show-select
          return-object
          show-expand
          @update:expanded="loadDetails"
          @click:row="handleRowClick"
        >
          <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
            <tr>
              <template v-for="header in columns" :key="header.key">
                <th
                  :style="{
                    width: header.width + 'px',
                    minWidth: header.width + 'px',
                    maxWidth: header.width + 'px',
                    ...fixedHeaderStyle(columns, header.key),
                  }"
                  class="resizable-header"
                  :class="{
                    'text-center': header.align === 'center',
                    'text-end': header.align === 'end',
                  }"
                  @click="toggleSort(header)"
                >
                  <div class="header-content">
                    <span>{{ header.title }}</span>
                    <v-icon v-if="isSorted(header)" size="small" class="ms-1">
                      {{ getSortIcon(header) }}
                    </v-icon>
                  </div>
                  <div
                    class="resizer"
                    @mousedown.stop="onResizeStart($event, header)"
                    @click.stop
                  ></div>
                </th>
              </template>
            </tr>
          </template>

          <template #[`item.data-table-expand`]="{ internalItem, toggleExpand, isExpanded }">
            <v-btn
              icon="mdi-chevron-down"
              :class="{ 'rotate-180': isExpanded(internalItem) }"
              size="x-small"
              variant="text"
              @click.stop="toggleExpand(internalItem)"
            />
          </template>

          <template
            v-for="header in masterHeaders.filter((h) => h.key !== 'data-table-expand')"
            #[`item.${header.key}`]="{ item }"
            :key="header.key"
          >
            <td :class="getRowTextColor(item)">
              <template v-if="header.key === 'Tanggal'">
                {{ format(parseISO(item.Tanggal as string), "dd/MM/yyyy") }}
              </template>
              <template v-else-if="header.key === 'NoTerima'">
                <span v-if="item.NoTerima" class="text-success font-weight-bold">
                  {{ item.NoTerima }}
                </span>
                <span v-else class="text-error text-caption">Belum Diterima</span>
              </template>
              <template v-else-if="header.key === 'Rute'">
                <v-chip
                  size="x-small"
                  :color="ruteColor(item.Rute)"
                  variant="flat"
                  class="font-weight-bold text-none"
                >
                  {{ item.Rute || "-" }}
                </v-chip>
              </template>
              <template v-else-if="header.key === 'NoSo'">
                {{ item.NoSo || "-" }}
              </template>
              <template v-else-if="header.key === 'StatusLhk'">
                <v-chip
                  v-if="item.StatusLhk !== '-'"
                  size="x-small"
                  :color="lhkColor(item.StatusLhk)"
                  variant="flat"
                  class="font-weight-bold"
                >
                  {{ item.StatusLhk }}
                </v-chip>
                <span v-else>-</span>
              </template>
              <template v-else-if="kolomAngka.includes(header.key)">
                <div class="text-end tabular-num">
                  {{ Number(item[header.key] ?? 0).toLocaleString("id-ID") }}
                </div>
              </template>
              <template v-else-if="header.key === 'StatusQty'">
                <v-chip
                  v-if="item.StatusQty !== '-'"
                  size="x-small"
                  :color="qtyColor(item.StatusQty)"
                  variant="flat"
                  class="font-weight-bold"
                >
                  {{ item.StatusQty }}
                </v-chip>
                <span v-else>-</span>
              </template>
              <template v-else-if="header.key === 'NoManifest'">
                {{ item.NoManifest || "-" }}
              </template>
              <template v-else-if="header.key === 'Closing'">
                <v-chip v-if="item.Closing === 'Y'" size="x-small" color="success">YA</v-chip>
              </template>
              <template v-else>
                {{ item[header.key] }}
              </template>
            </td>
          </template>

          <template #expanded-row="{ columns, item }">
            <tr>
              <td :colspan="columns.length" class="pa-0 expanded-cell">
                <div class="detail-container">
                  <div class="detail-table-wrapper">
                    <div
                      v-if="loadingDetails.has(item.Nomor)"
                      class="pa-4 text-caption text-center"
                    >
                      Memuat detail...
                    </div>
                    <v-data-table
                      v-else-if="details[item.Nomor] && details[item.Nomor].length > 0"
                      :headers="detailHeaders"
                      :items="details[item.Nomor]"
                      density="compact"
                      class="detail-table"
                      :items-per-page="-1"
                      hide-default-footer
                    >
                      <template #bottom></template>
                    </v-data-table>
                    <div v-else class="text-center text-caption py-4">Tidak ada data detail.</div>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </AppDataTable>
      </div>
    </div>
  </PageLayout>
</template>

<style scoped>
/* --- Layout Full Height + tema merah lokal --- */
.browse-content {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;

  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
}

/* ══════════ TOMBOL HEADER ══════════ */
.btn-primary-red {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
}
.btn-primary-red:hover {
  filter: brightness(1.08);
}
.btn-header-action {
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  font-weight: 700;
  border: 1px solid rgba(183, 28, 28, 0.2);
}
.btn-header-action:hover:not(:disabled) {
  background-color: rgba(183, 28, 28, 0.14) !important;
}
.btn-header-action:disabled {
  opacity: 0.4;
}
.btn-refresh {
  color: #b71c1c !important;
}

/* ══════════ FILTER ══════════ */
.filter-section {
  flex-shrink: 0;
  padding: 8px;
  display: flex;
  align-items: center;
  gap: 12px;
  border-bottom: 2px solid rgba(183, 28, 28, 0.15);
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.03) 0%, transparent 100%);
}
.filter-section > .v-label {
  color: #b71c1c !important;
  font-weight: 600;
}
.filter-section :deep(.v-field) {
  border-radius: 8px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  border: 1px solid rgba(183, 28, 28, 0.25) !important;
  box-shadow: none !important;
}
.filter-section :deep(.v-field__outline) {
  display: none !important;
}
.filter-section :deep(.v-field--focused) {
  border-color: #b71c1c !important;
  background-color: rgba(183, 28, 28, 0.07) !important;
}
.filter-section :deep(.v-select__menu-icon),
.filter-section :deep(.v-field__append-inner .v-icon) {
  color: #b71c1c !important;
}

.table-container {
  flex-grow: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* --- Tabel Style --- */
.desktop-table {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.desktop-table :deep(.v-table__wrapper) {
  flex-grow: 1;
  height: 100% !important;
  overflow-x: auto !important;
  overflow-y: auto !important;
}

.desktop-table :deep(table) {
  width: max-content;
  min-width: 100%;
}

/* Loading bar tabel (merah) */
.desktop-table :deep(.v-data-table__progress th) {
  background-color: rgba(183, 28, 28, 0.06) !important;
}
.desktop-table :deep(.v-progress-linear) {
  color: #b71c1c !important;
}
.desktop-table :deep(.v-progress-linear__background) {
  background-color: #b71c1c !important;
}

/* Belang/hover/terpilih lewat overlay di td supaya sel freeze tetap solid */
.desktop-table :deep(tbody tr:nth-child(even) > td:not(.expanded-cell)) {
  background-image: linear-gradient(rgba(183, 28, 28, 0.025), rgba(183, 28, 28, 0.025));
}
.desktop-table :deep(tbody tr:hover > td:not(.expanded-cell)) {
  background-image: linear-gradient(rgba(183, 28, 28, 0.07), rgba(183, 28, 28, 0.07));
}
.desktop-table :deep(tbody tr.v-data-table__selected > td:not(.expanded-cell)),
.desktop-table :deep(tbody tr.v-data-table__tr--selected > td:not(.expanded-cell)) {
  background-image: linear-gradient(rgba(183, 28, 28, 0.12), rgba(183, 28, 28, 0.12));
}
.desktop-table :deep(tbody td.v-data-table-column--fixed),
.desktop-table :deep(tbody td[style*="sticky"]) {
  background-color: rgb(var(--v-theme-surface));
}

/* --- Header Resize (merah) --- */
.resizable-header {
  position: relative;

  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  box-shadow: 0 2px 6px rgba(183, 28, 28, 0.35);

  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 40px !important;

  border-bottom: none !important;
  padding: 0 8px !important;

  user-select: none;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.resizable-header .v-icon {
  color: #ffffff !important;
}

.resizable-header .header-content,
.resizable-header .header-content * {
  color: #ffffff !important;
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
  border-right: 2px solid rgba(255, 255, 255, 0.6);
}

/* --- Detail Sticky --- */
.detail-container {
  position: sticky;
  left: 0;
  z-index: 2;

  display: flex;
  justify-content: flex-start;
  align-items: flex-start;

  background-color: rgb(var(--v-theme-surface));
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.12);

  padding: 16px 16px 16px 64px;
  width: fit-content;
  min-width: 100%;
  box-sizing: border-box;
}

/* Kolom detail total 710px, wrapper dilebarkan agar tidak scroll */
.detail-table-wrapper {
  width: 100%;
  max-width: 760px;

  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  border-left: 3px solid #b71c1c;
  border-radius: 4px;
  overflow: hidden;
}

.detail-table :deep(thead tr th) {
  background: linear-gradient(
    135deg,
    rgba(183, 28, 28, 0.85) 0%,
    rgba(142, 0, 0, 0.85) 100%
  ) !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 32px !important;
  box-shadow: none !important;
}
.detail-table :deep(thead tr th .v-icon) {
  color: #ffffff !important;
}

/* Pewarnaan Baris */
:deep(td.text-red) {
  color: rgb(var(--v-theme-error)) !important;
}
:deep(.text-grey) {
  color: #9e9e9e !important;
}

/* ══════════ FOOTER PAGING (milik AppDataTable) ══════════ */
.desktop-table :deep(.custom-pagination-footer) {
  border-top: 2px solid rgba(183, 28, 28, 0.15);
  background-color: rgba(183, 28, 28, 0.03);
}
.desktop-table :deep(.items-per-page-select .v-field) {
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.05);
}
.desktop-table :deep(.items-per-page-select .v-field__outline) {
  color: rgba(183, 28, 28, 0.25) !important;
}
.desktop-table :deep(.pagination-text) {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.desktop-table :deep(.custom-pagination-footer .v-pagination__item),
.desktop-table :deep(.custom-pagination-footer .v-pagination__prev),
.desktop-table :deep(.custom-pagination-footer .v-pagination__next) {
  background-color: rgba(183, 28, 28, 0.06) !important;
  border: none !important;
}
.desktop-table :deep(.custom-pagination-footer .v-pagination__item .v-btn),
.desktop-table :deep(.custom-pagination-footer .v-pagination__prev .v-btn),
.desktop-table :deep(.custom-pagination-footer .v-pagination__next .v-btn) {
  color: #b71c1c !important;
}
.desktop-table :deep(.custom-pagination-footer .v-pagination__item--is-active),
.desktop-table :deep(.custom-pagination-footer .v-pagination__item--is-active .v-btn) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
}
</style>
