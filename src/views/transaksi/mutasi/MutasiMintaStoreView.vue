<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch } from "vue";
import type { CSSProperties } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { format, subDays, parseISO } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import MasterProductSearchModal from "@/components/lookup/MasterProductSearchModal.vue";
import { buildStyledWorkbook } from "@/utils/excelExport";
import type { ExportColumn } from "@/utils/excelExport";
import type { AxiosError } from "axios";
import AppDataTable from "@/components/AppDataTable.vue";

// --- Interface Header (Wajib untuk Resize) ---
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

interface MasterDataItem {
  nomor: string;
  tanggal: string;
  storePeminta: string;
  namaStorePeminta: string;
  storePengirim: string;
  namaStorePengirim: string;
  dropShipping: "Y" | "N" | string;
  workshopKode: string;
  soNomor: string;
  keterangan: string;
  closing: "Y" | "N" | string;
  usr: string;
  nomorKirim: string | null;
  statusAcc: string | null;
  nomorTerima: string | null;
  nomorMwk: string | null;
  status: string;
}
interface DetailItem {
  kode: string;
  nama: string;
  ukuran: string;
  jumlah: number;
}
// Baris export detail = kolom header + satu baris barang
interface MintaExportLine extends MasterDataItem {
  kode: string;
  nama: string;
  ukuran: string;
  jumlah: number;
}
interface Cabang {
  kode: string;
  nama: string;
}

const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "228";
const isKdc = authStore.user?.cabang === "KDC";

const peranItems = [
  { title: "Semua", value: "" },
  { title: "Sebagai Peminta", value: "PEMINTA" },
  { title: "Sebagai Pengirim", value: "PENGIRIM" },
];

// --- State ---
const masterData = ref<MasterDataItem[]>([]);
const details = ref<Record<string, DetailItem[]>>({});
const loading = ref(true);
const loadingDetails = ref(new Set<string>());
const selected = ref<MasterDataItem[]>([]);
const expanded = ref<string[]>([]);
const cabangList = ref<Cabang[]>([]);
const isMasterProductSearchVisible = ref(false);
const searchItemName = ref("");

const filters = reactive({
  startDate: format(subDays(new Date(), 30), "yyyy-MM-dd"),
  endDate: format(new Date(), "yyyy-MM-dd"),
  cabang: isKdc ? "ALL" : authStore.user?.cabang || "",
  peran: "",
  itemCode: "",
});

const dialogConfirm = reactive({
  show: false,
  title: "",
  text: "",
  onConfirm: () => {},
});

// --- Header Definisi (Ref & Width Angka) ---
const headers = ref<DataTableHeader[]>([
  { title: "", key: "data-table-expand", width: 50, fixed: true },
  { title: "Nomor", key: "nomor", width: 180, fixed: true },
  { title: "Tanggal", key: "tanggal", width: 110 },
  { title: "Peminta", key: "namaStorePeminta", width: 170 },
  { title: "Diminta Dari", key: "namaStorePengirim", width: 170 },
  { title: "Jenis", key: "dropShipping", width: 140, align: "center" },
  { title: "Workshop", key: "workshopKode", width: 100, align: "center" },
  { title: "No. SO", key: "soNomor", width: 160 },
  { title: "Status", key: "status", width: 140, align: "center" },
  { title: "No. Kirim", key: "nomorKirim", width: 180 },
  { title: "No. MWK", key: "nomorMwk", width: 180 },
  { title: "Keterangan", key: "keterangan", width: 260 },
  { title: "User", key: "usr", width: 100 },
]);

const detailHeaders = [
  { title: "Kode", key: "kode", width: "150px" },
  { title: "Nama Barang", key: "nama", width: "300px" },
  { title: "Ukuran", key: "ukuran", width: "100px" },
  { title: "Jumlah", key: "jumlah", width: "100px", align: "end" },
] as const;

// --- Logic Resize Column ---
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

// --- Sticky header untuk kolom freeze (header kustom tidak menempel otomatis) ---
interface FixedColumnLike {
  key?: string | null;
  fixed?: boolean | string;
  fixedOffset?: number;
  width?: number | string;
}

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

// --- Logic Selected Row ---
const handleRowClick = (_event: Event, { item }: { item: MasterDataItem }) => {
  selected.value = [item];
};

// --- Computed ---
const isSingleSelected = computed(() => selected.value.length === 1);
const selectedRow = computed(() => (isSingleSelected.value ? selected.value[0] : null));
// Ubah/hapus hanya selama permintaan belum dipenuhi Mutasi Kirim
const bisaDiubah = computed(() => selectedRow.value?.status === "OPEN");
const bisaDihapus = computed(() => !!selectedRow.value && !selectedRow.value.nomorKirim);
// Hanya store peminta, dan hanya selama belum ada Mutasi Kirim
const bisaDitutup = computed(
  () =>
    selectedRow.value?.status === "OPEN" &&
    selectedRow.value.storePeminta === authStore.user?.cabang
);
// Kirim barang untuk permintaan ini: hanya store pengirim, selama permintaan masih OPEN
const MENU_ID_KIRIM = "46";
const bisaBuatKirim = computed(
  () =>
    selectedRow.value?.status === "OPEN" &&
    selectedRow.value.storePengirim === authStore.user?.cabang
);
// Filter barang tidak punya stok "ALL", pakai KDC sebagai gudang lookup
const lookupGudang = computed(() => (filters.cabang === "ALL" ? "KDC" : filters.cabang));

// --- Methods ---
const showConfirmation = (title: string, text: string, onConfirm: () => void) => {
  dialogConfirm.title = title;
  dialogConfirm.text = text;
  dialogConfirm.onConfirm = onConfirm;
  dialogConfirm.show = true;
};

const openMasterProductSearch = () => {
  if (!filters.cabang) {
    toast.error("Pilih cabang terlebih dahulu.");
    return;
  }
  isMasterProductSearchVisible.value = true;
};

const onMasterProductSelected = (product: { kode: string; nama: string }) => {
  isMasterProductSearchVisible.value = false;
  if (product) {
    filters.itemCode = product.kode;
    searchItemName.value = product.nama;
  }
};

const fetchCabangList = async () => {
  try {
    const response = await api.get<Cabang[]>("/mutasi-minta-store/lookup/cabang");
    cabangList.value = isKdc
      ? [{ kode: "ALL", nama: "Semua Store" }, ...response.data]
      : response.data;
    if (!filters.cabang && cabangList.value.length > 0) {
      filters.cabang = cabangList.value[0].kode;
    }
  } catch (err: unknown) {
    const error = err as AxiosError<{ message?: string }>;
    toast.error(error.response?.data?.message || "Gagal memuat daftar cabang.");
  }
};

let fetchSeq = 0;

const fetchMasterData = async () => {
  if (!filters.cabang) {
    loading.value = false;
    return;
  }
  const seq = ++fetchSeq;
  loading.value = true;
  selected.value = [];
  expanded.value = [];
  details.value = {};
  try {
    const response = await api.get("/mutasi-minta-store", { params: filters });
    if (seq !== fetchSeq) return; // response lama, abaikan
    masterData.value = response.data;
  } catch (err: unknown) {
    if (seq !== fetchSeq) return;
    const error = err as AxiosError<{ message: string }>;
    toast.error(error.response?.data?.message || "Gagal mengambil data.");
  } finally {
    if (seq === fetchSeq) loading.value = false;
  }
};

const loadDetails = async (newlyExpandedItems: MasterDataItem[]) => {
  const itemToLoad = newlyExpandedItems.find(
    (item) => !details.value[item.nomor] && !loadingDetails.value.has(item.nomor)
  );
  if (!itemToLoad) return;

  loadingDetails.value.add(itemToLoad.nomor);
  try {
    const response = await api.get(`/mutasi-minta-store/details/${itemToLoad.nomor}`);
    details.value[itemToLoad.nomor] = response.data;
  } catch (err: unknown) {
    const error = err as AxiosError<{ message?: string }>;
    toast.error(error.response?.data?.message || `Gagal memuat detail untuk ${itemToLoad.nomor}`);
  } finally {
    loadingDetails.value.delete(itemToLoad.nomor);
  }
};

const handleDelete = () => {
  if (!selectedRow.value) return;

  const nomor = selectedRow.value.nomor;

  showConfirmation("Konfirmasi Hapus", `Yakin ingin menghapus dokumen ${nomor}?`, async () => {
    try {
      const response = await api.delete(`/mutasi-minta-store/${nomor}`);
      toast.success(response.data.message);
      fetchMasterData();
    } catch (err: unknown) {
      const error = err as AxiosError<{ message: string }>;
      toast.error(error.response?.data?.message || "Gagal menghapus data.");
    }
  });
};

const getRowTextColor = (item: MasterDataItem) => {
  if (item.status === "OPEN") return "text-red font-weight-bold";
  return "";
};

const handleTutup = () => {
  if (!selectedRow.value) return;

  const nomor = selectedRow.value.nomor;

  showConfirmation(
    "Konfirmasi Tutup Permintaan",
    `Tutup permintaan ${nomor}? Store pengirim tidak bisa lagi membuat Mutasi Kirim dari permintaan ini, dan permintaan tidak bisa dibuka kembali.`,
    async () => {
      try {
        const response = await api.post(`/mutasi-minta-store/${nomor}/close`);
        toast.success(response.data.message);
        fetchMasterData();
      } catch (err: unknown) {
        const error = err as AxiosError<{ message: string }>;
        toast.error(error.response?.data?.message || "Gagal menutup permintaan.");
      }
    }
  );
};

const statusColor = (status: string): string => {
  switch (status) {
    case "OPEN":
      return "error";
    case "MENUNGGU ACC":
      return "warning";
    case "DIKIRIM":
      return "info";
    case "DITERIMA":
      return "success";
    default:
      return "grey";
  }
};

const handleNew = () => {
  router.push({ name: "MutasiMintaStoreCreate" });
};

const handleEdit = () => {
  if (!isSingleSelected.value) return;
  const nomor = selected.value[0].nomor;
  router.push({ name: "MutasiMintaStoreEdit", params: { nomor } });
};

const handleBuatKirim = () => {
  if (!selectedRow.value || !bisaBuatKirim.value) return;
  router.push({ name: "MutasiKirimCreate", query: { msm: selectedRow.value.nomor } });
};

// --- Helper Format Tanggal ---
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

const txt = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

// Label sama dengan yang tampil di halaman
const jenisLabel = (v: string) => (v === "Y" ? "Drop Shipping" : "Biasa");
const closingLabel = (v: string) => (v === "Y" ? "YA" : "");

const exportColumns = (): ExportColumn[] => [
  { header: "Nomor", key: "nomor", width: 20 },
  { header: "Tanggal", key: "tanggal", width: 18, align: "center" },
  { header: "Peminta", key: "peminta", width: 24 },
  { header: "Diminta Dari", key: "pengirim", width: 24 },
  { header: "Jenis", key: "jenis", width: 16, align: "center" },
  { header: "Workshop", key: "workshop", width: 12, align: "center" },
  { header: "No. SO", key: "soNomor", width: 20 },
  { header: "Status", key: "status", width: 16, align: "center" },
  { header: "No. Kirim", key: "nomorKirim", width: 20 },
  { header: "No. MWK", key: "nomorMwk", width: 20 },
  { header: "Keterangan", key: "keterangan", width: 40, wrap: true },
  { header: "User", key: "user", width: 12, align: "center" },
  { header: "Closing", key: "closing", width: 10, align: "center" },
];

const toExportRow = (item: MasterDataItem) => ({
  nomor: item.nomor,
  tanggal: formatDateIndo(item.tanggal),
  peminta: txt(item.namaStorePeminta),
  pengirim: txt(item.namaStorePengirim),
  jenis: jenisLabel(item.dropShipping),
  workshop: txt(item.workshopKode),
  soNomor: txt(item.soNomor),
  status: item.status,
  nomorKirim: txt(item.nomorKirim),
  nomorMwk: txt(item.nomorMwk),
  keterangan: txt(item.keterangan),
  user: txt(item.usr),
  closing: closingLabel(item.closing),
});

const emptyExportRow = () => ({
  nomor: "",
  tanggal: "",
  peminta: "",
  pengirim: "",
  jenis: "",
  workshop: "",
  soNomor: "",
  status: "",
  nomorKirim: "",
  nomorMwk: "",
  keterangan: "",
  user: "",
  closing: "",
});

// --- Fungsi Export Data ---
const exportData = async (type: "header" | "detail") => {
  const cabangLabel =
    cabangList.value.find((c) => c.kode === filters.cabang)?.nama ?? filters.cabang;
  const peranLabel = peranItems.find((p) => p.value === filters.peran)?.title ?? "Semua";
  const itemLabel = filters.itemCode
    ? `   |   Barang : ${filters.itemCode}${
        searchItemName.value ? ` - ${searchItemName.value}` : ""
      }`
    : "";
  const periode = `Periode : ${formatDateIndo(filters.startDate)} s/d ${formatDateIndo(
    filters.endDate
  )}   |   Cabang : ${cabangLabel}   |   Tampilkan : ${peranLabel}${itemLabel}`;

  // === EXPORT HEADER (dari data yang tampil di halaman) ===
  if (type === "header") {
    if (masterData.value.length === 0) {
      toast.warning("Tidak ada data header untuk diekspor.");
      return;
    }

    try {
      const rows = masterData.value.map(toExportRow);

      await buildStyledWorkbook({
        sheetName: "Mutasi Minta Header",
        title: "LAPORAN MUTASI ANTAR STORE (MINTA)",
        subtitle: periode,
        columns: exportColumns(),
        rows,
        filename: `Export_Mutasi_Minta_Header_${filters.cabang}_${filters.startDate}_${filters.endDate}.xlsx`,
      });
      toast.success(`Header berhasil diekspor (${rows.length} dokumen).`);
    } catch (err: unknown) {
      console.error(err);
      toast.error("Gagal membuat file Excel.");
    }
    return;
  }

  // === EXPORT DETAIL (dari server, filter sama dengan halaman) ===
  const loadingToastId = toast.info("Mengambil data detail dari server...", { timeout: false });

  try {
    const response = await api.get<MintaExportLine[]>("/mutasi-minta-store/export-details", {
      params: filters,
      timeout: 180000,
    });
    const lines = response.data;

    if (lines.length === 0) {
      toast.warning("Tidak ada data detail untuk diekspor pada filter ini.");
      return;
    }

    // Kolom dokumen hanya ditulis di baris pertama tiap dokumen
    let prevNomor = "";
    let groupNo = -1;
    const groupIds: number[] = [];

    const rows = lines.map((l) => {
      const isFirst = l.nomor !== prevNomor;
      if (isFirst) {
        groupNo += 1;
        prevNomor = l.nomor;
      }
      groupIds.push(groupNo);

      return {
        ...(isFirst ? toExportRow(l) : emptyExportRow()),
        kode: l.kode,
        nama: txt(l.nama),
        ukuran: txt(l.ukuran),
        jumlah: Number(l.jumlah ?? 0) || 0,
      };
    });

    const columns: ExportColumn[] = [
      ...exportColumns(),
      { header: "Kode Barang", key: "kode", width: 16 },
      { header: "Nama Barang", key: "nama", width: 40 },
      { header: "Ukuran", key: "ukuran", width: 10, align: "center" },
      { header: "Jumlah", key: "jumlah", width: 10, numFmt: "#,##0", sum: true },
    ];

    await buildStyledWorkbook({
      sheetName: "Mutasi Minta Detail",
      title: "LAPORAN DETAIL MUTASI ANTAR STORE (MINTA)",
      subtitle: periode,
      columns,
      rows,
      groupIds,
      filename: `Export_Mutasi_Minta_Detail_${filters.cabang}_${filters.startDate}_${filters.endDate}.xlsx`,
    });
    toast.success(`Detail berhasil diekspor (${groupNo + 1} dokumen, ${rows.length} baris).`);
  } catch (err: unknown) {
    const error = err as AxiosError<{ message?: string }>;
    toast.error(
      error.response?.data?.message ||
        (err instanceof Error ? err.message : "Gagal mengekspor data detail.")
    );
  } finally {
    toast.dismiss(loadingToastId);
  }
};

onMounted(async () => {
  await fetchCabangList();
  fetchMasterData();
});

watch(
  () => ({
    startDate: filters.startDate,
    endDate: filters.endDate,
    cabang: filters.cabang,
    peran: filters.peran,
    itemCode: filters.itemCode,
  }),
  (newFilters, oldFilters) => {
    if (JSON.stringify(newFilters) !== JSON.stringify(oldFilters)) {
      if (!newFilters.itemCode) {
        searchItemName.value = "";
      }
      fetchMasterData();
    }
  },
  { deep: true }
);
</script>

<template>
  <PageLayout title="Mutasi Antar Store Minta" :icon="'mdi-clipboard-arrow-down-outline'">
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
        v-if="authStore.can(MENU_ID_KIRIM, 'insert')"
        size="small"
        variant="flat"
        class="btn-primary-red"
        prepend-icon="mdi-truck-delivery-outline"
        :disabled="!isSingleSelected || !bisaBuatKirim"
        @click="handleBuatKirim"
      >
        Buat Kirim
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
        v-if="authStore.can(MENU_ID, 'edit')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        prepend-icon="mdi-close-circle-outline"
        :disabled="!isSingleSelected || !bisaDitutup"
        @click="handleTutup"
      >
        Tutup
      </v-btn>
      <v-btn
        v-if="authStore.can(MENU_ID, 'delete')"
        size="small"
        prepend-icon="mdi-delete"
        color="error"
        :disabled="!isSingleSelected || !bisaDihapus"
        @click="handleDelete"
      >
        Hapus
      </v-btn>

      <v-menu offset-y>
        <template v-slot:activator="{ props }">
          <v-btn
            size="small"
            variant="tonal"
            class="btn-header-action"
            prepend-icon="mdi-file-excel"
            v-bind="props"
          >
            Export
          </v-btn>
        </template>
        <v-list density="compact">
          <v-list-item @click="exportData('header')">
            <v-list-item-title>Export Header</v-list-item-title>
          </v-list-item>
          <v-list-item @click="exportData('detail')">
            <v-list-item-title>Export Detail</v-list-item-title>
          </v-list-item>
        </v-list>
      </v-menu>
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
          label="Cabang"
          v-model="filters.cabang"
          :items="cabangList"
          item-title="nama"
          item-value="kode"
          density="compact"
          hide-details
          variant="outlined"
          class="ms-4"
          style="max-width: 180px"
        />
        <v-select
          label="Tampilkan"
          v-model="filters.peran"
          :items="peranItems"
          item-title="title"
          item-value="value"
          density="compact"
          hide-details
          variant="outlined"
          class="ms-1"
          style="max-width: 180px"
        />

        <v-text-field
          v-model="filters.itemCode"
          label="Kode Barang"
          density="compact"
          hide-details
          variant="outlined"
          class="ms-4 filter-kode"
          clearable
          readonly
          @click="openMasterProductSearch"
        >
          <template #append-inner>
            <v-icon @click="openMasterProductSearch">mdi-magnify</v-icon>
          </template>
        </v-text-field>
        <v-text-field
          v-model="searchItemName"
          variant="solo-filled"
          density="compact"
          hide-details
          readonly
          class="ms-1 filter-nama"
        />
        <v-spacer />
        <div class="d-flex align-center ga-2 text-caption">
          <v-icon color="red" icon="mdi-square-rounded" size="small"></v-icon> Belum Dipenuhi
        </div>
      </div>

      <div class="table-container">
        <AppDataTable
          v-model="selected"
          v-model:expanded="expanded"
          :headers="headers"
          :items="masterData"
          :loading="loading"
          item-value="nomor"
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
            v-for="header in headers.filter((h) => h.key !== 'data-table-expand')"
            #[`item.${header.key}`]="{ item }"
            :key="header.key"
          >
            <td :class="getRowTextColor(item)">
              <template v-if="header.key === 'tanggal'">
                {{ item.tanggal ? format(parseISO(item.tanggal as string), "dd/MM/yyyy") : "" }}
              </template>
              <template v-else-if="header.key === 'dropShipping'">
                <v-chip v-if="item.dropShipping === 'Y'" size="x-small" color="info">
                  DROP SHIPPING
                </v-chip>
                <span v-else>Biasa</span>
              </template>
              <template v-else-if="header.key === 'status'">
                <v-chip size="x-small" :color="statusColor(item.status)">
                  {{ item.status }}
                </v-chip>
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
                      v-if="loadingDetails.has(item.nomor)"
                      class="text-center pa-4 text-caption"
                    >
                      Memuat detail...
                    </div>
                    <v-data-table
                      v-else
                      :headers="detailHeaders"
                      :items="details[item.nomor]"
                      density="compact"
                      class="detail-table"
                      :items-per-page="-1"
                      hide-default-footer
                    >
                      <template #bottom></template>
                    </v-data-table>
                    <div
                      v-if="
                        !loadingDetails.has(item.nomor) &&
                        (!details[item.nomor] || details[item.nomor].length === 0)
                      "
                      class="text-center pa-4 text-caption"
                    >
                      Tidak ada data detail.
                    </div>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </AppDataTable>
      </div>
    </div>

    <v-dialog v-model="dialogConfirm.show" max-width="400px" persistent>
      <v-card class="dlg-red">
        <v-card-title class="text-h6 font-weight-bold">{{ dialogConfirm.title }}</v-card-title>
        <v-card-text>{{ dialogConfirm.text }}</v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn text @click="dialogConfirm.show = false">Batal</v-btn>
          <v-btn
            color="primary"
            variant="tonal"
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

    <MasterProductSearchModal
      v-if="isMasterProductSearchVisible"
      :gudang="lookupGudang"
      @close="isMasterProductSearchVisible = false"
      @product-selected="onMasterProductSelected"
    />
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

/* Global membuat .v-input flex sehingga control/field menyusut mengikuti isi.
   Beri lebar eksplisit pada wrapper, lalu paksa control & field mengisinya
   (pola sama dengan .search-field di CSS global). */
.filter-section :deep(.filter-kode) {
  width: 170px;
}
.filter-section :deep(.filter-nama) {
  width: 280px;
}
.filter-section :deep(.filter-kode .v-input__control),
.filter-section :deep(.filter-nama .v-input__control),
.filter-section :deep(.filter-kode .v-field),
.filter-section :deep(.filter-nama .v-field) {
  width: 100%;
  min-width: 100%;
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

/* Belang/hover/terpilih lewat overlay di td supaya sel freeze tetap solid
   (tidak tembus saat scroll horizontal) */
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

/* Lebar kolom detail = 650px, jadi wrapper harus lebih lebar agar tidak scroll */
.detail-table-wrapper {
  width: 100%;
  max-width: 700px;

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

/* Pewarnaan Baris: belum dipenuhi */
:deep(td.text-red) {
  color: rgb(var(--v-theme-error)) !important;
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

/* ══════════ DIALOG BERTEMA MERAH (v-dialog ter-teleport, variabel dipasang di card) ══════════ */
.dlg-red {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
}
.dlg-red :deep(.v-card-title) {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%);
  color: #ffffff;
}
</style>
