<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch } from "vue";
import { useRouter } from "vue-router";
import api from "@/services/api";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { format, subDays, parseISO } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import MasterProductSearchModal from "@/components/lookup/MasterProductSearchModal.vue";
import { buildStyledWorkbook } from "@/utils/excelExport";
import type { ExportColumn } from "@/utils/excelExport";
import axios, { AxiosError } from "axios";
import AppDataTable from "@/components/AppDataTable.vue";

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

interface SuratJalanHeader {
  Nomor: string;
  Tanggal: string;
  Store: string; // Kode Cabang
  Nama_Store: string; // Nama Cabang
  Kategori: "UTAMA" | "PENOLONG";
  NomorTerima: string;
  TglTerima?: string;
  NoMinta: string;
  NoSTBJ: string;
  Ngedit: "WAIT" | "ACC" | "TOLAK" | "";
  Closing: "Y" | "N";
  Keterangan: string;
  Usr: string;
  NoInvoice: string;
  NoManifest?: string;
  TotalQty: number;
  [key: string]: unknown;
}

interface SuratJalanDetail {
  Kode: string;
  Nama: string; // Nama Barang
  Ukuran: string;
  Jumlah: number;
  [key: string]: unknown;
}

// interface Product {
//   kode: string;
//   nama: string;
//   [key: string]: unknown;
// }

interface ColumnFilter {
  type: "multi" | "custom";
  values?: (string | number)[];
  operator?: string;
  value?: string | number;
}

// Baris export detail = kolom header + satu baris barang
interface SuratJalanExportLine extends SuratJalanHeader {
  Kode: string;
  NamaBarang: string | null;
  Ukuran: string | null;
  Jumlah: number | null;
}

interface Cabang {
  kode: string;
  nama: string;
}

// --- Inisialisasi ---
const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "213";

// --- State ---
const filters = reactive<{
  startDate: string;
  endDate: string;
  cabang: string | null;
  kodeBarang: string;
  namaBarang: string;
}>({
  startDate: format(subDays(new Date(), 7), "yyyy-MM-dd"),
  endDate: format(new Date(), "yyyy-MM-dd"),
  cabang: authStore.user?.cabang === "KDC" ? "" : authStore.user?.cabang || "",
  kodeBarang: "",
  namaBarang: "",
});
const loading = reactive({ master: false, pengajuan: false });
const masterData = ref<SuratJalanHeader[]>([]);
const selected = ref<SuratJalanHeader[]>([]);
const expanded = ref<string[]>([]);
const cabangList = ref<Cabang[]>([]);
const loadingDetails = ref(new Set<string>());
const details = ref<Record<string, SuratJalanDetail[]>>({});
const dialog = reactive({ pengajuan: false, searchProduct: false, confirm: false });
const pengajuan = reactive({
  nomor: "",
  tanggal: "",
  keterangan: "",
  urut: 1,
  alasan: "",
});
const confirmAction = ref<(() => void) | null>(null);
const confirmText = ref("");

// --- State Filter & Resize ---
const columnFilters = ref<Record<string, ColumnFilter>>({});
const customFilterDialog = ref(false);
const customFilter = reactive({ key: "", operator: "=", value: "" });
const resizingColumn = ref<DataTableHeader | null>(null);
const startX = ref(0);
const startWidth = ref(0);

// --- Computed Properties ---
const isSingleSelected = computed(() => selected.value.length === 1);
const selectedRow = computed(() => (isSingleSelected.value ? selected.value[0] : null));

// --- Logic Kolom No Invoice (KDC & KPR) ---
const showInvoiceColumn = computed(() => {
  const cb = authStore.user?.cabang;
  return cb === "KDC" || cb === "KPR";
});

// Menghitung colspan footer secara dinamis berdasarkan posisi kolom TotalQty,
// supaya tidak perlu update manual tiap kali kolom ditambah/dihapus.
const totalQtyColumnIndex = computed(() =>
  masterHeaders.value.findIndex((h) => h.key === "TotalQty")
);

// +1 untuk kolom checkbox bawaan v-data-table (show-select) yang tidak
// tercatat di array masterHeaders.
const beforeTotalQtyColspan = computed(() => totalQtyColumnIndex.value + 1);

const afterTotalQtyColspan = computed(
  () => masterHeaders.value.length - totalQtyColumnIndex.value - 1
);

// --- Header Definisi (Resizable) ---
const masterHeaders = computed<DataTableHeader[]>(() => {
  const baseHeaders: DataTableHeader[] = [
    { title: "", key: "data-table-expand", width: 50, fixed: true },
    { title: "Nomor", key: "Nomor", width: 160, fixed: true },
    { title: "Tanggal", key: "Tanggal", width: 110 },
    { title: "Store", key: "Store", width: 80 },
    { title: "Nama Store", key: "Nama_Store", width: 200 },
  ];

  // Tambahkan No. Manifest di samping kiri No. Invoice
  baseHeaders.push({ title: "No. Manifest", key: "NoManifest", width: 160 });

  // Tambahkan No. Invoice HANYA untuk KDC atau KPR
  if (showInvoiceColumn.value) {
    baseHeaders.push({ title: "No. Invoice", key: "NoInvoice", width: 150 });
  }

  // Lanjutkan sisa kolom
  baseHeaders.push(
    { title: "No. Minta", key: "NoMinta", width: 150 },
    { title: "No. Terima", key: "NomorTerima", width: 150 },
    { title: "Tgl Terima", key: "TglTerima", width: 110 },
    { title: "No. STBJ", key: "NoSTBJ", width: 150 },
    { title: "Total Qty", key: "TotalQty", width: 100, align: "end" },
    { title: "Keterangan", key: "Keterangan", width: 300 },
    { title: "User", key: "Usr", width: 100 },
    { title: "Kategori", key: "Kategori", width: 130, align: "center" },
    { title: "Closing", key: "Closing", width: 80, align: "center" }
  );

  return baseHeaders;
});

const detailHeaders = [
  { title: "Kode", key: "Kode", width: "150px" },
  { title: "Nama Barang", key: "Nama", width: "300px" },
  { title: "Ukuran", key: "Ukuran", width: "80px" },
  { title: "Jumlah", key: "Jumlah", align: "end", width: "100px" },
] as const;

// --- Logic Filter Client-Side ---
const filteredList = computed(() => {
  let data = [...masterData.value];

  for (const key in columnFilters.value) {
    const f = columnFilters.value[key];

    // MULTI FILTER
    if (f.type === "multi" && f.values) {
      data = data.filter((row) => f.values!.includes(row[key] as string | number));
    }

    // CUSTOM FILTER
    if (f.type === "custom" && f.value !== undefined) {
      const target = String(f.value).toLowerCase();
      data = data.filter((row) => {
        const v = row[key];
        if (v === null || v === undefined) return false;
        const s = String(v).toLowerCase();

        switch (f.operator) {
          case "=":
            return s === target;
          case "!=":
            return s !== target;
          case ">":
            return Number(s) > Number(target);
          case ">=":
            return Number(s) >= Number(target);
          case "<":
            return Number(s) < Number(target);
          case "<=":
            return Number(s) <= Number(target);
          case "contains":
            return s.includes(target);
          case "starts":
            return s.startsWith(target);
          case "ends":
            return s.endsWith(target);
          default:
            return true;
        }
      });
    }
  }
  return data;
});

// --- Method: Hitung Total Qty Per Halaman ---
const calculateTotalQtyPerPage = (items: Array<{ raw?: SuratJalanHeader; TotalQty?: number }>) => {
  return items.reduce((sum: number, item) => {
    return sum + (Number(item.raw?.TotalQty || item.TotalQty) || 0);
  }, 0);
};

// --- Methods: Filter Logic ---
const uniqueValues = (key: string): Array<string | number> => {
  return Array.from(
    new Set(
      masterData.value
        .map((i) => i[key] as string | number | null | undefined)
        .filter((v): v is string | number => v !== null && v !== undefined && v !== "")
    )
  ).sort((a, b) => String(a).localeCompare(String(b)));
};

const formatFilterValue = (key: string, val: string | number) => {
  if (!val) return "-";
  if (["Tanggal", "TglTerima"].includes(key)) {
    try {
      return format(new Date(String(val)), "dd/MM/yyyy");
    } catch {
      return val;
    }
  }
  return val;
};

const filterType = (key: string) => columnFilters.value[key]?.type ?? "";
const isFilterActive = (key: string) => Boolean(columnFilters.value[key]);
const clearColumnFilter = (key: string) => {
  delete columnFilters.value[key];
};

const toggleMultiSelectValue = (key: string, value: string | number) => {
  const f = columnFilters.value[key];
  if (!f || f.type !== "multi") {
    columnFilters.value[key] = { type: "multi", values: [value] };
    return;
  }
  const arr = f.values ?? [];
  if (arr.includes(value)) {
    f.values = arr.filter((v) => v !== value);
    if (f.values.length === 0) delete columnFilters.value[key];
  } else {
    f.values = [...arr, value];
  }
};

const openCustomFilter = (key: string) => {
  customFilter.key = key;
  customFilter.operator = "=";
  customFilter.value = "";
  customFilterDialog.value = true;
};

const applyCustomFilter = () => {
  columnFilters.value[customFilter.key] = {
    type: "custom",
    operator: customFilter.operator,
    value: customFilter.value,
  };
  customFilterDialog.value = false;
};

const resetAllFilters = () => {
  columnFilters.value = {};
};

// --- Methods: Resize Logic ---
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

// --- Logic Selection ---
const handleRowClick = (_event: Event, { item }: { item: SuratJalanHeader }) => {
  selected.value = [item];
};

// --- Method ---
// Pesan error dari server (message), fallback bila tidak ada
const apiMessage = (error: unknown, fallback: string): string =>
  (axios.isAxiosError<{ message?: string }>(error) && error.response?.data?.message) || fallback;

let fetchSeq = 0;

const fetchMasterData = async () => {
  const seq = ++fetchSeq;
  loading.master = true;
  masterData.value = [];
  selected.value = [];
  expanded.value = [];
  details.value = {}; // cache detail lama tidak boleh ikut
  try {
    const response = await api.get<SuratJalanHeader[]>("/surat-jalan", { params: filters });
    if (seq !== fetchSeq) return; // response lama, abaikan
    masterData.value = response.data;
  } catch (error: unknown) {
    if (seq !== fetchSeq) return;
    toast.error(apiMessage(error, "Gagal mengambil data."));
  } finally {
    if (seq === fetchSeq) loading.master = false;
  }
};

const fetchCabangList = async () => {
  try {
    const response = await api.get("/surat-jalan/lookup/cabang");
    const list = response.data;

    // Jika user adalah KDC (Pusat), tambahkan opsi Semua Cabang di paling atas
    if (authStore.user?.cabang === "KDC") {
      list.unshift({ kode: "", nama: "SEMUA CABANG" });
    }

    cabangList.value = list;
  } catch (error: unknown) {
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || "Gagal memuat daftar cabang.");
  }
};

const loadDetails = async (newlyExpandedItems: SuratJalanHeader[]) => {
  // Cari item yang baru diexpand yang datanya belum ada dan tidak sedang loading
  const itemToLoad = newlyExpandedItems.find(
    (item) => !details.value[item.Nomor] && !loadingDetails.value.has(item.Nomor)
  );
  if (!itemToLoad) return;

  const seq = fetchSeq;
  const nomorToLoad = itemToLoad.Nomor;
  loadingDetails.value.add(nomorToLoad);
  try {
    const response = await api.get<SuratJalanDetail[]>(`/surat-jalan/${nomorToLoad}`);
    if (seq === fetchSeq) details.value[nomorToLoad] = response.data; // abaikan jika data sudah dimuat ulang
  } catch (error: unknown) {
    toast.error(apiMessage(error, `Gagal memuat detail untuk ${nomorToLoad}`));
  } finally {
    loadingDetails.value.delete(nomorToLoad);
  }
};

const printData = () => {
  if (!isSingleSelected.value) return;
  const item = selected.value[0];
  const url = router.resolve({
    name: "Cetak Surat Jalan", // Nama route baru
    params: { nomor: item.Nomor },
  }).href;
  window.open(url, "_blank");
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const handleNew = () => router.push({ name: "SuratJalanCreate" });

const handleEdit = () => {
  if (!selectedRow.value) return;
  if (selectedRow.value.NomorTerima)
    return toast.warning("Sudah ada penerimaan. Tidak bisa diubah.");
  if (selectedRow.value.NoSTBJ)
    return toast.warning("SJ Otomatis dari Terima STBJ. Tidak bisa diubah.");
  if (selectedRow.value.Closing === "Y")
    return toast.warning("Sudah Closing Stok Opname. Tidak bisa diubah.");
  router.push({ name: "SuratJalanEdit", params: { nomor: selectedRow.value.Nomor } });
};

const showDeleteConfirmation = () => {
  if (!selectedRow.value) return;
  confirmAction.value = executeDelete;
  confirmText.value = `Yakin ingin hapus Surat Jalan nomor ${selectedRow.value.Nomor}?`;
  dialog.confirm = true;
};
const executeDelete = async () => {
  if (!selectedRow.value) return;
  try {
    const response = await api.delete(`/surat-jalan/${selectedRow.value.Nomor}`);
    toast.success(response.data.message);
    fetchMasterData();
  } catch (error: unknown) {
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || "Gagal menghapus data.");
  }
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const openPengajuanDialog = async () => {
  if (!selectedRow.value) return;
  // Validasi
  if (selectedRow.value.NomorTerima)
    return toast.warning("Sudah ada penerimaan. Tidak bisa diubah.");
  if (selectedRow.value.NoSTBJ)
    return toast.warning("SJ Otomatis dari Terima STBJ. Tidak bisa diubah.");

  loading.pengajuan = true;
  dialog.pengajuan = true;
  try {
    const response = await api.get(`/surat-jalan/request-status/${selectedRow.value.Nomor}`);
    pengajuan.nomor = selectedRow.value.Nomor;
    pengajuan.tanggal = selectedRow.value.Tanggal;
    pengajuan.keterangan = selectedRow.value.Keterangan;
    pengajuan.urut = response.data.nextUrut;
    pengajuan.alasan = response.data.alasan;
  } catch (error: unknown) {
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || "Gagal mendapatkan status pengajuan.");
    dialog.pengajuan = false;
  } finally {
    loading.pengajuan = false;
  }
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const submitPengajuan = async () => {
  loading.pengajuan = true;
  try {
    const response = await api.post("/surat-jalan/submit-request", pengajuan);
    toast.success(response.data.message);
    dialog.pengajuan = false;
    fetchMasterData();
  } catch (error: unknown) {
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || "Gagal mengirim pengajuan.");
  } finally {
    loading.pengajuan = false;
  }
};

const onMasterProductSelected = (product: { kode: string; nama: string }) => {
  filters.kodeBarang = product.kode;
  filters.namaBarang = product.nama;
  dialog.searchProduct = false;
};

const getStatusColor = (status: string) => {
  if (status === "WAIT") return "blue";
  if (status === "ACC") return "green";
  if (status === "TOLAK") return "red";
  return "grey";
};

// Helper Format Tanggal Indonesia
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

// --- Fungsi Export Data ---
type CellValue = string | number;

const txt = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const numVal = (v: unknown): number => Number(v ?? 0) || 0;
// Placeholder "-" tidak ikut ke Excel
const blankDash = (v: unknown): string => (txt(v) === "-" ? "" : txt(v));

const fmtDate = (v: unknown): string => {
  if (!v) return "";
  try {
    return format(parseISO(String(v)), "dd/MM/yyyy");
  } catch {
    return "";
  }
};

interface HeaderColDef {
  col: ExportColumn;
  value: (item: SuratJalanHeader) => CellValue;
}

// Urutan dan isi sama dengan kolom di halaman
const HEADER_COLS: HeaderColDef[] = [
  { col: { header: "Nomor", key: "Nomor", width: 22 }, value: (i) => txt(i.Nomor) },
  {
    col: { header: "Tanggal", key: "Tanggal", width: 13, align: "center" },
    value: (i) => fmtDate(i.Tanggal),
  },
  {
    col: { header: "Store", key: "Store", width: 9, align: "center" },
    value: (i) => txt(i.Store),
  },
  { col: { header: "Nama Store", key: "Nama_Store", width: 26 }, value: (i) => txt(i.Nama_Store) },
  {
    col: { header: "No. Manifest", key: "NoManifest", width: 20 },
    value: (i) => blankDash(i.NoManifest),
  },
  {
    col: { header: "No. Invoice", key: "NoInvoice", width: 20 },
    value: (i) => blankDash(i.NoInvoice),
  },
  { col: { header: "No. Minta", key: "NoMinta", width: 20 }, value: (i) => txt(i.NoMinta) },
  {
    col: { header: "No. Terima", key: "NomorTerima", width: 20 },
    value: (i) => (i.NomorTerima ? txt(i.NomorTerima) : "Belum"),
  },
  {
    col: { header: "Tgl Terima", key: "TglTerima", width: 13, align: "center" },
    value: (i) => fmtDate(i.TglTerima),
  },
  { col: { header: "No. STBJ", key: "NoSTBJ", width: 20 }, value: (i) => txt(i.NoSTBJ) },
  {
    col: { header: "Total Qty", key: "TotalQty", width: 12, numFmt: "#,##0", sum: true },
    value: (i) => numVal(i.TotalQty),
  },
  {
    col: { header: "Keterangan", key: "Keterangan", width: 32, wrap: true },
    value: (i) => txt(i.Keterangan),
  },
  { col: { header: "User", key: "Usr", width: 12, align: "center" }, value: (i) => txt(i.Usr) },
  {
    col: { header: "Kategori", key: "Kategori", width: 12, align: "center" },
    value: (i) => (i.Kategori === "PENOLONG" ? "Penolong" : "Utama"),
  },
  {
    col: { header: "Closing", key: "Closing", width: 10, align: "center" },
    value: (i) => txt(i.Closing),
  },
];

// No. Invoice hanya tampil di halaman untuk KDC & KPR, export mengikuti
const activeHeaderCols = (): HeaderColDef[] =>
  HEADER_COLS.filter((d) => d.col.key !== "NoInvoice" || showInvoiceColumn.value);

const buildSubtitle = (): string => {
  const cabangValue = filters.cabang ?? "";
  const cabangLabel = cabangList.value.find((c) => c.kode === cabangValue)?.nama ?? cabangValue;
  const barang = filters.kodeBarang
    ? `   |   Barang : ${filters.kodeBarang}${filters.namaBarang ? ` - ${filters.namaBarang}` : ""}`
    : "";
  // Filter kolom (ikon corong) ikut membentuk isi halaman, jadi dicatat di export
  const kolom = masterHeaders.value.filter((h) => isFilterActive(h.key)).map((h) => h.title);
  const kolomText = kolom.length ? `   |   Filter kolom : ${kolom.join(", ")}` : "";

  return `Periode : ${formatDateIndo(filters.startDate)} s/d ${formatDateIndo(
    filters.endDate
  )}   |   Store : ${cabangLabel || "SEMUA CABANG"}${barang}${kolomText}`;
};

const exportFileTag = (): string =>
  `${filters.cabang || "SEMUA"}_${filters.startDate}_${filters.endDate}`;

const exportHeaderData = async () => {
  if (loading.master) {
    toast.warning("Data sedang dimuat, coba lagi sebentar.");
    return;
  }
  // filteredList = persis yang tampil di tabel (filter server + filter kolom)
  const source = filteredList.value;
  if (source.length === 0) {
    toast.warning("Tidak ada data header untuk diekspor.");
    return;
  }

  try {
    const defs = activeHeaderCols();
    const rows = source.map((item) => {
      const row: Record<string, CellValue> = {};
      for (const def of defs) row[def.col.key] = def.value(item);
      return row;
    });

    await buildStyledWorkbook({
      sheetName: "SJ Header",
      title: "LAPORAN SURAT JALAN KE STORE",
      subtitle: buildSubtitle(),
      columns: defs.map((d) => d.col),
      rows,
      filename: `Export_SuratJalan_Header_${exportFileTag()}.xlsx`,
    });
    toast.success(`Header berhasil diekspor (${rows.length} dokumen).`);
  } catch (error: unknown) {
    console.error(error);
    toast.error("Gagal membuat file Excel.");
  }
};

const exportDetailData = async () => {
  if (loading.master) {
    toast.warning("Data sedang dimuat, coba lagi sebentar.");
    return;
  }
  const loadingToastId = toast.info("Mengambil data detail dari server...", { timeout: false });

  try {
    const response = await api.get<SuratJalanExportLine[]>("/surat-jalan/export-details", {
      params: filters,
      timeout: 180000,
    });

    // Filter kolom hanya ada di klien: export mengikuti dokumen yang tampil di tabel
    const shown = new Set(filteredList.value.map((r) => r.Nomor));
    const lines = response.data.filter((l) => shown.has(l.Nomor));

    if (lines.length === 0) {
      toast.warning("Tidak ada data detail untuk diekspor pada filter ini.");
      return;
    }

    // Total Qty per dokumen tidak ikut: baris barang sudah membawa Jumlah
    const headerDefs = activeHeaderCols().filter((d) => d.col.key !== "TotalQty");

    // Kolom dokumen hanya ditulis di baris pertama tiap dokumen
    let prevNomor = "";
    let groupNo = -1;
    const groupIds: number[] = [];

    const rows = lines.map((l) => {
      const isFirst = l.Nomor !== prevNomor;
      if (isFirst) {
        groupNo += 1;
        prevNomor = l.Nomor;
      }
      groupIds.push(groupNo);

      const row: Record<string, CellValue> = {};
      for (const def of headerDefs) row[def.col.key] = isFirst ? def.value(l) : "";

      // No. SJ dan No. Invoice diulang di setiap baris barang
      row.DetNomor = txt(l.Nomor);
      row.DetNoInvoice = blankDash(l.NoInvoice);
      row.Kode = txt(l.Kode);
      row.NamaBarang = txt(l.NamaBarang);
      row.Ukuran = txt(l.Ukuran);
      row.Jumlah = numVal(l.Jumlah);
      return row;
    });

    const columns: ExportColumn[] = [
      ...headerDefs.map((d) => d.col),
      { header: "No. SJ", key: "DetNomor", width: 22 },
      { header: "No. Invoice", key: "DetNoInvoice", width: 20 },
      { header: "Kode Barang", key: "Kode", width: 16 },
      { header: "Nama Barang", key: "NamaBarang", width: 40 },
      { header: "Ukuran", key: "Ukuran", width: 10, align: "center" },
      { header: "Jumlah", key: "Jumlah", width: 12, numFmt: "#,##0", sum: true },
    ];

    await buildStyledWorkbook({
      sheetName: "SJ Detail",
      title: "LAPORAN DETAIL SURAT JALAN KE STORE",
      subtitle: buildSubtitle(),
      columns,
      rows,
      groupIds,
      filename: `Export_SuratJalan_Detail_${exportFileTag()}.xlsx`,
    });
    toast.success(`Detail berhasil diekspor (${groupNo + 1} dokumen, ${rows.length} baris).`);
  } catch (error: unknown) {
    console.error(error);
    toast.error(apiMessage(error, "Gagal mengekspor data detail."));
  } finally {
    toast.dismiss(loadingToastId);
  }
};

onMounted(async () => {
  await fetchCabangList();
  if (authStore.can(MENU_ID, "view")) {
    fetchMasterData();
  } else {
    toast.error("Anda tidak memiliki hak akses untuk melihat data ini.");
    router.push("/");
  }
});

let debounceTimer: ReturnType<typeof setTimeout>;
// Watcher untuk memuat ulang data secara otomatis saat filter berubah
watch(
  filters,
  () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      fetchMasterData();
    }, 500); // Memberi jeda 500ms sebelum request
  },
  { deep: true }
);

// Watcher untuk membersihkan nama barang jika kode barang dikosongkan
watch(
  () => filters.kodeBarang,
  (newVal) => {
    if (!newVal) {
      filters.namaBarang = "";
    }
  }
);
</script>

<template>
  <PageLayout title="Surat Jalan ke Store" icon="mdi-truck-delivery">
    <template #header-actions>
      <v-btn
        v-if="authStore.can(MENU_ID, 'insert')"
        size="small"
        class="btn-primary-red"
        variant="flat"
        prepend-icon="mdi-plus"
        @click="router.push({ name: 'SuratJalanCreate' })"
        >Baru</v-btn
      >
      <v-btn
        v-if="authStore.can(MENU_ID, 'edit')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        :disabled="!isSingleSelected"
        prepend-icon="mdi-pencil"
        @click="handleEdit"
        >Ubah</v-btn
      >
      <v-btn
        v-if="authStore.can(MENU_ID, 'delete')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        :disabled="!isSingleSelected"
        prepend-icon="mdi-delete"
        @click="showDeleteConfirmation"
        >Hapus</v-btn
      >
      <v-btn
        v-if="authStore.can(MENU_ID, 'view')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        :disabled="!isSingleSelected"
        prepend-icon="mdi-printer"
        @click="printData"
        >Cetak</v-btn
      >
      <v-menu offset-y>
        <template v-slot:activator="{ props }">
          <v-btn
            size="small"
            variant="tonal"
            class="btn-header-action"
            prepend-icon="mdi-file-excel"
            v-bind="props"
            >Export</v-btn
          >
        </template>
        <v-list density="compact">
          <v-list-item @click="exportHeaderData"
            ><v-list-item-title>Export Header</v-list-item-title></v-list-item
          >
          <v-list-item @click="exportDetailData"
            ><v-list-item-title>Export Detail</v-list-item-title></v-list-item
          >
        </v-list>
      </v-menu>
    </template>

    <div class="browse-content">
      <div class="filter-section">
        <v-label class="filter-label">Tanggal:</v-label>
        <v-text-field
          v-model="filters.startDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          class="periode-field"
        />
        <v-label class="filter-label mx-2">s/d</v-label>
        <v-text-field
          v-model="filters.endDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          class="periode-field"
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
          class="ms-4 cabang-select"
          style="max-width: 200px"
          :menu-props="{ class: 'sj-filter-menu' }"
        />

        <v-text-field
          v-model="filters.kodeBarang"
          placeholder="Kode Barang (F1)"
          density="compact"
          hide-details
          clearable
          variant="outlined"
          append-inner-icon="mdi-magnify"
          class="ms-4 field-kode-barang sj-input search-field"
          style="min-width: 150px !important; max-width: 200px !important"
          @click:append-inner="dialog.searchProduct = true"
          @keydown.f1.prevent="dialog.searchProduct = true"
        >
        </v-text-field>

        <v-text-field
          v-model="filters.namaBarang"
          placeholder="Nama Barang"
          density="compact"
          hide-details
          readonly
          variant="outlined"
          class="filter-nama-barang ms-2 field-nama-barang sj-input"
          style="
            min-width: 250px !important;
            max-width: 350px !important;
            flex-shrink: 0 !important;
          "
        >
        </v-text-field>

        <v-spacer />

        <v-btn
          class="reset-filter-btn ms-2"
          variant="tonal"
          icon
          title="Reset filter kolom"
          @click="resetAllFilters"
        >
          <v-icon size="18">mdi-filter-off</v-icon>
        </v-btn>

        <v-btn
          @click="fetchMasterData"
          icon="mdi-refresh"
          variant="text"
          size="small"
          class="ms-2 refresh-btn"
        />
      </div>

      <div class="table-container">
        <AppDataTable
          v-model="selected"
          v-model:expanded="expanded"
          :headers="masterHeaders"
          :items="filteredList"
          :loading="loading.master"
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
                  v-if="['data-table-expand', 'data-table-select'].includes(header.key)"
                  :style="{ width: header.width + 'px' }"
                  class="resizable-header"
                >
                  <div class="header-content">
                    <span>{{ header.title }}</span>
                  </div>
                  <div class="resizer" @mousedown.stop="onResizeStart($event, header)" />
                </th>

                <th
                  v-else
                  :style="{ width: header.width + 'px' }"
                  class="resizable-header"
                  @click="toggleSort(header)"
                >
                  <div class="header-content">
                    <span>{{ header.title }}</span>
                    <v-icon v-if="isSorted(header)" size="14">{{ getSortIcon(header) }}</v-icon>

                    <v-menu location="bottom start" :close-on-content-click="false">
                      <template #activator="{ props }">
                        <v-icon
                          v-bind="props"
                          size="16"
                          class="ms-1"
                          :class="{ 'filter-active': isFilterActive(header.key) }"
                          @click.stop
                          :color="isFilterActive(header.key) ? 'blue' : ''"
                          :icon="
                            filterType(header.key) === 'custom'
                              ? 'mdi-filter-cog'
                              : filterType(header.key) === 'multi'
                              ? 'mdi-filter-multiple'
                              : 'mdi-filter-variant'
                          "
                        />
                      </template>
                      <v-list class="filter-menu" density="compact">
                        <v-list-item @click="clearColumnFilter(header.key)">
                          <v-list-item-title class="text-caption font-weight-bold text-error"
                            >(Clear Filter)</v-list-item-title
                          >
                        </v-list-item>
                        <v-divider />
                        <v-list-item
                          v-for="val in uniqueValues(header.key)"
                          :key="val"
                          @click="toggleMultiSelectValue(header.key, val)"
                        >
                          <template #prepend>
                            <v-checkbox-btn
                              :model-value="columnFilters[header.key]?.values?.includes(val)"
                              density="compact"
                              color="red-darken-2"
                            />
                          </template>
                          <v-list-item-title>{{
                            formatFilterValue(header.key, val)
                          }}</v-list-item-title>
                        </v-list-item>
                        <v-divider />
                        <v-list-item @click="openCustomFilter(header.key)">
                          <v-list-item-title class="text-caption custom-filter-item"
                            >(Custom Filter...)</v-list-item-title
                          >
                        </v-list-item>
                      </v-list>
                    </v-menu>
                  </div>
                  <div class="resizer" @mousedown.stop="onResizeStart($event, header)" />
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

          <template #[`item.Nomor`]="{ item }">
            <strong :style="{ color: getStatusColor(item.Ngedit) }">{{ item.Nomor }}</strong>
          </template>

          <template #[`item.Tanggal`]="{ item }">
            {{ format(new Date(item.Tanggal as string), "dd-MM-yyyy") }}
          </template>

          <template #[`item.NomorTerima`]="{ item }">
            <span :class="!item.NomorTerima && 'text-red font-weight-bold'">
              {{ item.NomorTerima || "Belum" }}
            </span>
          </template>

          <template #[`item.TglTerima`]="{ item }">
            <span v-if="item.TglTerima">{{
              format(new Date(item.TglTerima as string), "dd-MM-yyyy")
            }}</span>
            <span v-else class="text-grey text-caption">-</span>
          </template>

          <template #[`item.NoSTBJ`]="{ item }">
            <span :class="item.NoSTBJ && 'text-blue font-weight-bold'">{{ item.NoSTBJ }}</span>
          </template>

          <template #[`item.NoManifest`]="{ item }">
            <span class="font-weight-medium text-indigo-darken-2">{{
              item.NoManifest || "-"
            }}</span>
          </template>

          <template #[`item.NoInvoice`]="{ item }">
            <span class="font-weight-medium text-blue-darken-2">{{ item.NoInvoice || "-" }}</span>
          </template>

          <template #[`item.Closing`]="{ item }">
            <v-chip size="x-small" :color="item.Closing === 'Y' ? 'green' : 'grey'">
              {{ item.Closing }}
            </v-chip>
          </template>

          <template #[`item.Kategori`]="{ item }">
            <v-chip
              size="x-small"
              :color="item.Kategori === 'PENOLONG' ? 'orange-darken-2' : 'red-darken-2'"
              variant="flat"
              class="font-weight-bold"
            >
              {{ item.Kategori === "PENOLONG" ? "Penolong" : "Utama" }}
            </v-chip>
          </template>

          <template #expanded-row="{ columns, item }">
            <tr>
              <td :colspan="columns.length" class="pa-0">
                <div class="detail-container">
                  <div class="detail-table-wrapper">
                    <div v-if="loadingDetails.has(item.Nomor)" class="state-container pa-4">
                      <v-progress-circular indeterminate color="primary"></v-progress-circular>
                      <div class="mt-2 text-caption">Memuat detail...</div>
                    </div>

                    <v-data-table
                      v-else-if="details[item.Nomor]"
                      :headers="detailHeaders"
                      :items="details[item.Nomor]"
                      density="compact"
                      class="detail-table"
                      :items-per-page="-1"
                      hide-default-footer
                    >
                      <template #[`item.Jumlah`]="{ item: detail }">
                        {{ detail.Jumlah }}
                      </template>
                      <template #bottom></template>
                    </v-data-table>

                    <div v-else class="text-center text-caption py-2">Tidak ada data detail.</div>
                  </div>
                </div>
              </td>
            </tr>
          </template>

          <template #[`body.append`]="{ items }">
            <tr class="sticky-footer-row">
              <td
                :colspan="beforeTotalQtyColspan"
                class="text-end font-weight-bold footer-total-cell"
              >
                TOTAL QTY :
              </td>
              <td class="text-end font-weight-bold footer-total-cell footer-total-value">
                {{ calculateTotalQtyPerPage(items).toLocaleString("id-ID") }}
              </td>
              <td
                v-if="afterTotalQtyColspan > 0"
                :colspan="afterTotalQtyColspan"
                class="footer-total-cell"
              ></td>
            </tr>
          </template>
        </AppDataTable>
      </div>
    </div>

    <MasterProductSearchModal
      v-if="dialog.searchProduct"
      @close="dialog.searchProduct = false"
      @product-selected="onMasterProductSelected"
    />

    <v-dialog v-model="dialog.confirm" max-width="400px" persistent>
      <v-card class="confirm-card">
        <v-card-title class="text-h6 font-weight-bold">Konfirmasi</v-card-title>
        <v-card-text>{{ confirmText }}</v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn color="grey-darken-1" variant="text" @click="dialog.confirm = false">Tidak</v-btn>
          <v-btn
            color="red-darken-2"
            variant="tonal"
            @click="
              confirmAction && confirmAction();
              dialog.confirm = false;
            "
            >Ya, Lanjutkan</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="customFilterDialog" max-width="350px">
      <v-card class="confirm-card">
        <v-card-title class="text-subtitle-1 font-weight-bold">Custom Filter</v-card-title>
        <v-card-text>
          <v-select
            v-model="customFilter.operator"
            :items="['=', '!=', '>', '>=', '<', '<=', 'contains', 'starts', 'ends']"
            density="compact"
            hide-details
            class="mb-2"
          />
          <v-text-field
            v-model="customFilter.value"
            density="compact"
            hide-details
            autofocus
            placeholder="Value..."
          />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn color="grey-darken-1" variant="text" @click="customFilterDialog = false"
            >Batal</v-btn
          >
          <v-btn class="btn-primary-red" variant="flat" @click="applyCustomFilter">Terapkan</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
/* ══════════════ LAYOUT ══════════════ */
.browse-content {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;
}

.filter-section {
  flex-shrink: 0;
  padding: 8px;
  display: flex;
  align-items: center;
  gap: 12px;
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.03) 0%, transparent 100%);
  border-bottom: 2px solid rgba(183, 28, 28, 0.15);
}

.table-container {
  flex-grow: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* ══════════════ TOMBOL HEADER ══════════════ */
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

/* ══════════════ FILTER SECTION ══════════════ */
.filter-label {
  color: #b71c1c !important;
  font-weight: 600;
  font-size: 11px;
}

.filter-section :deep(.v-field--focused .v-field__outline) {
  color: #b71c1c !important;
}

.filter-section .periode-field :deep(.v-field),
.filter-section .cabang-select :deep(.v-field),
.filter-section .sj-input :deep(.v-field) {
  border-radius: 8px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  border: 1px solid rgba(183, 28, 28, 0.25) !important;
  box-shadow: none !important;
}

.filter-section .periode-field :deep(.v-field__outline),
.filter-section .cabang-select :deep(.v-field__outline),
.filter-section .sj-input :deep(.v-field__outline) {
  display: none !important;
}

.filter-section .periode-field :deep(.v-field--focused),
.filter-section .cabang-select :deep(.v-field--focused),
.filter-section .sj-input :deep(.v-field--focused) {
  border-color: #b71c1c !important;
  background-color: rgba(183, 28, 28, 0.07) !important;
}

.filter-section .cabang-select :deep(.v-select__menu-icon) {
  color: #b71c1c !important;
  opacity: 0.8 !important;
}

.filter-nama-barang :deep(input) {
  font-size: 11px !important;
}

.reset-filter-btn {
  width: 40px;
  height: 40px;
  border-radius: 6px !important;
  background-color: rgba(183, 28, 28, 0.1) !important;
  color: #b71c1c !important;
  border: 1px solid rgba(183, 28, 28, 0.25);
}
.reset-filter-btn:hover {
  background-color: rgba(183, 28, 28, 0.2) !important;
}

.refresh-btn {
  color: #b71c1c !important;
}

/* ══════════════ TABEL ══════════════ */
.desktop-table {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.desktop-table :deep(.v-table__wrapper) {
  flex-grow: 1;
  height: 100% !important;
}

.desktop-table :deep(table) {
  width: max-content;
  min-width: 100%;
}

.desktop-table :deep(tbody tr:nth-child(even)) {
  background-color: rgba(183, 28, 28, 0.02);
}

.desktop-table :deep(tbody tr:hover) {
  background-color: rgba(183, 28, 28, 0.06) !important;
}

.desktop-table :deep(tbody tr.v-data-table__selected),
.desktop-table :deep(tbody tr.v-data-table__tr--selected) {
  background-color: rgba(183, 28, 28, 0.12) !important;
}

/* ══════════════ HEADER TABEL (RESIZABLE) ══════════════ */
.resizable-header {
  position: relative;
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 40px !important;
  border-bottom: none !important;
  box-shadow: 0 2px 6px rgba(183, 28, 28, 0.35);
  padding: 0 8px !important;
  user-select: none;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  cursor: pointer;
}

.desktop-table :deep(.resizable-header),
.desktop-table :deep(.resizable-header .header-content),
.desktop-table :deep(.resizable-header .header-content span),
.desktop-table :deep(.resizable-header .v-icon),
.desktop-table :deep(.resizable-header .v-selection-control .v-icon) {
  color: #ffffff !important;
}

/* Filter kolom aktif: kuning, karena biru ditimpa putih dan tidak terlihat */
.desktop-table :deep(.resizable-header .v-icon.filter-active) {
  color: #ffd54f !important;
}

.header-content {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  height: 100%;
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
  border-right: 2px solid #ffd54f;
}

/* ══════════════ FILTER MENU KOLOM ══════════════ */
.filter-menu {
  max-height: 300px;
  overflow-y: auto;
}

.custom-filter-item {
  color: #b71c1c !important;
  font-weight: 700;
}

/* ══════════════ DETAIL (EXPANDED ROW) ══════════════ */
.detail-container {
  position: sticky;
  left: 0;
  background-color: rgb(var(--v-theme-surface));
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  padding: 16px;
  width: 100%;
  box-sizing: border-box;
  display: flex;
  justify-content: flex-start;
}

.detail-table-wrapper {
  width: 100%;
  max-width: 900px;
  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(183, 28, 28, 0.15);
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
  font-size: 11px !important;
  font-weight: bold !important;
  text-transform: uppercase;
  height: 32px !important;
}

.state-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

/* ══════════════ BARIS TOTAL QTY ══════════════ */
.sticky-footer-row td {
  position: sticky;
  bottom: 0;
  z-index: 3;
  border-top: 2px solid #b71c1c !important;
  border-bottom: none !important;
  height: 40px !important;
}

.footer-total-cell {
  background-color: #fdecea !important;
  font-size: 0.875rem;
}

.footer-total-value {
  color: #b71c1c !important;
  font-size: 0.95rem;
}

/* ══════════════ PAGINATION FOOTER ══════════════ */
.desktop-table :deep(.v-data-table-footer) {
  padding: 8px 16px !important;
  border-top: 2px solid rgba(183, 28, 28, 0.15);
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.03) 0%, transparent 100%);
}

.desktop-table :deep(.v-data-table-footer__items-per-page .v-field) {
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.05);
}

.desktop-table :deep(.v-data-table-footer__items-per-page .v-field__outline) {
  color: rgba(183, 28, 28, 0.25) !important;
}

.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon) {
  background-color: rgba(183, 28, 28, 0.06);
  border-radius: 8px !important;
  min-width: 32px !important;
  width: 32px;
  height: 32px;
  transition: all 0.15s ease;
}

.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon .v-icon) {
  color: #b71c1c;
}

.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon:not(.v-btn--disabled):hover) {
  background-color: #b71c1c;
}

.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon:not(.v-btn--disabled):hover .v-icon) {
  color: #ffffff !important;
}

.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon.v-btn--disabled) {
  background-color: rgba(0, 0, 0, 0.03);
  opacity: 0.4;
}

.desktop-table :deep(.v-pagination .v-btn--active) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
}

/* ══════════════ DIALOG ══════════════ */
.confirm-card {
  border-left: 4px solid #b71c1c;
}

/* --- Override Global CSS untuk Field Kode & Nama Barang --- */
.field-kode-barang {
  flex-shrink: 0 !important;
  width: 150px !important;
}
.field-kode-barang :deep(.v-input__control),
.field-kode-barang :deep(.v-field) {
  width: 100% !important;
  min-width: 150px !important;
}

.field-nama-barang {
  flex-shrink: 0 !important;
  width: 300px !important;
}
.field-nama-barang :deep(.v-input__control),
.field-nama-barang :deep(.v-field) {
  width: 100% !important;
  min-width: 300px !important;
}

/* ══════════════ ICON SEARCH KODE BARANG ══════════════ */
.search-field :deep(.v-field__append-inner) {
  display: flex;
  align-items: center;
}

.search-field :deep(.v-field__append-inner .v-icon) {
  font-size: 16px;
  color: #ffffff;
  background-color: #b71c1c;
  border-radius: 6px;
  padding: 5px;
  width: 24px;
  height: 24px;
  cursor: pointer;
  transition: background-color 0.15s ease, transform 0.1s ease;
}

.search-field :deep(.v-field__append-inner .v-icon:hover) {
  background-color: #8e0000;
  transform: scale(1.05);
}

/* Tombol clear (x) tetap polos, tidak ikut jadi kotak merah */
.search-field :deep(.v-field__clearable .v-icon) {
  color: rgba(0, 0, 0, 0.55);
  background-color: transparent;
  padding: 0;
  width: auto;
  height: auto;
}
</style>

<style>
.sj-filter-menu .v-list-item--active {
  background-color: rgba(183, 28, 28, 0.1) !important;
  color: #b71c1c !important;
}

.sj-filter-menu .v-list-item:hover {
  background-color: rgba(183, 28, 28, 0.06) !important;
}
</style>
