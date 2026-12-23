<script setup lang="ts">
import { ref, reactive, onMounted, onBeforeUnmount, computed, watch } from "vue";
import { useToast } from "vue-toastification";
import api from "@/services/api";
import { format, subDays, addDays, parseISO } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import AppDataTable from "@/components/AppDataTable.vue";
import * as XLSX from "xlsx";
import axios from "axios";

// --- Tipe Data ---
interface DataTableHeader {
  title: string;
  key: string;
  width?: number;
  fixed?: boolean;
  align?: "start" | "center" | "end";
  sortable?: boolean;
}

type TabAsal = "RETAIL" | "DC";
type SubTab =
  | "SEMUA"
  | "BELUM_PLANNING"
  | "PERLU_RESCHEDULE"
  | "MONITORING_KONSELING"
  | "MONITORING_PLANNING"
  | "SELESAI"
  | "SO_LAMA";
type StatusKomitmen =
  | "SELESAI"
  | "BELUM_PLANNING"
  | "BERJALAN"
  | "PERLU_RESCHEDULE"
  | "KONSELING"
  | "SO_LAMA"
  | "DI_RESCHEDULE";
type StatusProgres = "BELUM_MULAI" | "SEBAGIAN" | "SELESAI";

interface KonselingInfo {
  TglMasuk: string | null;
  QtyJadiMasuk: number | null;
  UmurSoMasuk: number | null;
  UmurKonseling: number | null;
  Status: "OPEN" | "CLOSE" | "SELESAI" | null;
  TglClose: string | null;
  JumlahCatatan: number;
}

interface ItemDc {
  kode: string;
  ukuran: string;
  qtyOrder: number;
  warna: string;
  bahan: string;
  stok: number;
  beredar: number;
  riil: number;
  pareto: boolean;
}

interface KomitmenRow {
  PjwdId: number;
  PjwNomor: string;
  PjwTgl1: string | null;
  PjwTgl2: string | null;
  Nomor: string;
  Sumber: "SO" | "SPK";
  Nama: string | null;
  Tanggal: string | null;
  Dateline: string | null;
  QtyPesan: number;
  QtyJadi: number;
  SisaKurang: number;
  SpkRef: string | null;
  Closed: boolean | number | null;
  Rencana: number;
  TglPlanning: string | null;
  TglReschedule: string | null;
  Lama: boolean | number | null;
  Status: StatusKomitmen;
  StatusProgres: StatusProgres;
  AdaKonseling: boolean | number | null;
  Konseling: KonselingInfo | null;
  ItemDc?: ItemDc[];
  StokRiilDc?: number;
  Pareto?: boolean;
  TglSpk?: string | null;
  TglClosedSpk?: string | null;
  QtyJadiAwal?: number;
  QtySelesaiMinggu?: number;
  PersenCapaian?: number;
  AlasanKonseling?: string | null;
  BisaAjukanClose?: boolean;
  AsalStoreKode?: string | null;
  AsalStoreNama?: string | null;
  RowKey: string;
  IsRescheduleKeluar?: boolean;
  HeaderTujuan?: string | null;
  PjwTgl1Tujuan?: string | null;
  PjwTgl2Tujuan?: string | null;
  AlasanReschedule?: string | null;
  StatusBahan?: string | null;
  EstimasiKedatangan?: string | null;
  [key: string]: unknown;
}

interface TableRow extends KomitmenRow {
  persenJadi: number;
  konselingLabel: string;
}

interface ParetoItem {
  kode: string;
  nama: string;
  qty: number;
}

interface PlanningGroup {
  PjwNomor: string;
  PjwTgl1: string;
  PjwTgl2: string;
  JumlahItem: number;
  JumlahBerjalan: number;
  JumlahPerluReschedule: number;
  JumlahSelesai: number;
  TotalPesan: number;
  TotalRencana: number;
  TotalQtyJadiAwal: number;
  TotalSelesaiMinggu: number;
  TotalQtyJadi: number;
  TotalSisa: number;
  PersenCapaian: number;
  JumlahDiReschedule: number;
  KapasitasMenit?: number | null;
  BebanMenit?: number | null;
  KapasitasPersen?: number | null;
  KapasitasTanpaSmv?: number;
  Items: KomitmenRow[];
}

interface BrowseResponse {
  Hari: string;
  Counts: Record<SubTab, number>;
  Rows: KomitmenRow[];
  Pareto: ParetoItem[];
  Groups?: PlanningGroup[];
  TotalGroups?: number;
}

interface ColumnFilter {
  type: "multi" | "custom";
  values?: (string | number)[];
  operator?: string;
  value?: string | number;
}

// --- Inisialisasi & State ---
const toast = useToast();

const rows = ref<KomitmenRow[]>([]);
const pareto = ref<ParetoItem[]>([]);
const hariIni = ref("");
const counts = ref<Record<SubTab, number>>({
  SEMUA: 0,
  BELUM_PLANNING: 0,
  PERLU_RESCHEDULE: 0,
  MONITORING_KONSELING: 0,
  MONITORING_PLANNING: 0,
  SELESAI: 0,
  SO_LAMA: 0,
});
const loading = ref(true);
const expanded = ref<string[]>([]);
const groups = ref<PlanningGroup[]>([]);
const totalGroups = ref(0);
const planningPage = ref(1);
const planningLimit = ref(10);
const isMonPlanning = computed(() => filters.sub === "MONITORING_PLANNING");
const totalPages = computed(() => Math.max(1, Math.ceil(totalGroups.value / planningLimit.value)));

const filters = reactive({
  startDate: format(subDays(new Date(), 30), "yyyy-MM-dd"),
  endDate: format(addDays(new Date(), 60), "yyyy-MM-dd"),
  tab: "DC" as TabAsal,
  sub: "SEMUA" as SubTab,
});

const columnFilters = ref<Record<string, ColumnFilter>>({});
const customFilterDialog = ref(false);
const customFilter = reactive({ key: "", operator: "=", value: "" });
const resizingColumn = ref<DataTableHeader | null>(null);
const startX = ref(0);
const startWidth = ref(0);

const SUB_TABS: { value: SubTab; label: string }[] = [
  { value: "SEMUA", label: "Semua" },
  { value: "BELUM_PLANNING", label: "Belum Planning" },
  { value: "PERLU_RESCHEDULE", label: "Perlu Reschedule" },
  { value: "MONITORING_KONSELING", label: "Monitoring Konseling" },
  { value: "MONITORING_PLANNING", label: "Monitoring Planning" },
  { value: "SELESAI", label: "Selesai" },
  { value: "SO_LAMA", label: "SO Lama" },
];

// --- Header Definisi (Resizable) ---
const baseHeaders: DataTableHeader[] = [
  { title: "", key: "data-table-expand", width: 50, fixed: true },
  { title: "Week", key: "PjwNomor", width: 130 },
  { title: "Nomor", key: "Nomor", width: 170, fixed: true },
  { title: "Nama", key: "Nama", width: 240 },
  { title: "Tgl SO", key: "Tanggal", width: 100 },
  { title: "Dateline", key: "Dateline", width: 100 },
  { title: "Qty Pesan", key: "QtyPesan", align: "end", width: 90 },
  { title: "Rencana", key: "Rencana", align: "end", width: 90 },
  { title: "Qty Jadi", key: "QtyJadi", align: "end", width: 90 },
  { title: "Sisa", key: "SisaKurang", align: "end", width: 80 },
  { title: "Progres", key: "persenJadi", align: "center", width: 130 },
  { title: "Planning", key: "TglPlanning", width: 100 },
  { title: "Reschedule", key: "TglReschedule", width: 100 },
  { title: "Status Bahan", key: "StatusBahan", align: "center", width: 150 },
  { title: "Status", key: "Status", align: "center", width: 150 },
  { title: "Konseling", key: "konselingLabel", align: "center", width: 150 },
];
const planningHeaders: DataTableHeader[] = [
  { title: "", key: "data-table-expand", width: 50, fixed: true },
  { title: "Week", key: "PjwNomor", width: 170, fixed: true },
  { title: "Jml Item", key: "JumlahItem", align: "center", width: 80 },
  { title: "Berjalan", key: "JumlahBerjalan", align: "center", width: 85 },
  { title: "Perlu Resch.", key: "JumlahPerluReschedule", align: "center", width: 95 },
  { title: "Selesai", key: "JumlahSelesai", align: "center", width: 80 },
  { title: "Di-Resch.", key: "JumlahDiReschedule", align: "center", width: 85 },
  { title: "Total Pesan", key: "TotalPesan", align: "end", width: 95 },
  { title: "Target Minggu", key: "TotalRencana", align: "end", width: 105 },
  { title: "Jadi Awal", key: "TotalQtyJadiAwal", align: "end", width: 90 },
  { title: "Selesai Minggu", key: "TotalSelesaiMinggu", align: "end", width: 110 },
  { title: "Total Jadi", key: "TotalQtyJadi", align: "end", width: 95 },
  { title: "Total Sisa", key: "TotalSisa", align: "end", width: 90 },
  { title: "Capaian", key: "PersenCapaian", align: "center", width: 120 },
  { title: "Kapasitas (mnt)", key: "KapasitasMenit", align: "end", width: 110 },
  { title: "Beban (mnt)", key: "BebanMenit", align: "end", width: 105 },
  { title: "% Kapasitas", key: "KapasitasPersen", align: "center", width: 110 },
];
const kolomDc: DataTableHeader[] = [
  { title: "Stok Riil DC", key: "StokRiilDc", align: "end", width: 100 },
  { title: "Pareto", key: "Pareto", align: "center", width: 80 },
];
const kolomRetail: DataTableHeader[] = [{ title: "Asal Store", key: "AsalStoreNama", width: 160 }];

const susunanHeaders = (t: TabAsal): DataTableHeader[] => {
  if (t === "DC") return [...baseHeaders, ...kolomDc];
  const idxNama = baseHeaders.findIndex((h) => h.key === "Nama");
  return [...baseHeaders.slice(0, idxNama + 1), ...kolomRetail, ...baseHeaders.slice(idxNama + 1)];
};

const headers = ref<DataTableHeader[]>(susunanHeaders(filters.tab));

watch(
  () => filters.tab,
  (t) => {
    const lebar = new Map(headers.value.map((h) => [h.key, h.width]));
    headers.value = susunanHeaders(t).map((h) => ({
      ...h,
      width: lebar.get(h.key) ?? h.width,
    }));
  }
);

const itemHeaders = [
  { title: "Kode", key: "kode", width: "110px" },
  { title: "Ukuran", key: "ukuran", width: "70px" },
  { title: "Warna", key: "warna" },
  { title: "Bahan", key: "bahan" },
  { title: "Qty Order", key: "qtyOrder", align: "end", width: "90px" },
  { title: "Stok DC", key: "stok", align: "end", width: "90px" },
  { title: "Beredar", key: "beredar", align: "end", width: "90px" },
  { title: "Stok Riil", key: "riil", align: "end", width: "90px" },
  { title: "Pareto", key: "pareto", align: "center", width: "80px" },
] as const;

// --- Meta Status ---
const STATUS_META: Record<StatusKomitmen, { label: string; color: string }> = {
  SELESAI: { label: "Selesai", color: "green" },
  BELUM_PLANNING: { label: "Belum Planning", color: "grey-darken-1" },
  BERJALAN: { label: "Berjalan", color: "blue" },
  PERLU_RESCHEDULE: { label: "Perlu Reschedule", color: "red" },
  KONSELING: { label: "Konseling", color: "purple" },
  SO_LAMA: { label: "SO Lama", color: "brown" },
  DI_RESCHEDULE: { label: "Di-Reschedule", color: "deep-purple" },
};
const metaStatus = (s: unknown) =>
  typeof s === "string" && s in STATUS_META ? STATUS_META[s as StatusKomitmen] : null;

const fmtQty = (n: unknown) => Number(n || 0).toLocaleString("id-ID");
const itemDc = (i: unknown) => i as ItemDc;
const fmtTgl = (v: unknown) => {
  if (typeof v !== "string" || !v) return "-";
  try {
    return format(parseISO(v.slice(0, 10)), "dd/MM/yyyy");
  } catch {
    return v;
  }
};
const persenJadi = (r: KomitmenRow) =>
  Number(r.QtyPesan) > 0 ? Math.min((Number(r.QtyJadi) / Number(r.QtyPesan)) * 100, 100) : 0;

const warnaProgres = (r: KomitmenRow) =>
  r.StatusProgres === "SELESAI" ? "green" : r.StatusProgres === "SEBAGIAN" ? "orange" : "red";

const labelKonseling = (r: KomitmenRow) => {
  if (!r.AdaKonseling || !r.Konseling) return "-";
  const st = r.Konseling.Status ?? "";
  return `${st} (${r.Konseling.JumlahCatatan} catatan)`;
};

// Baris untuk tabel: tambahkan kolom turunan agar bisa disortir/difilter
const tableRows = computed<TableRow[]>(() =>
  rows.value.map(
    (r): TableRow => ({
      ...r,
      persenJadi: persenJadi(r),
      konselingLabel: labelKonseling(r),
      AsalStoreNama: r.AsalStoreNama || r.AsalStoreKode || "",
    })
  )
);

const warnaPersen = (p: number) =>
  p >= 100 ? "green" : p >= 70 ? "orange" : p > 0 ? "blue" : "grey";

const warnaStatusBahan = (s?: string | null): string => {
  switch (s) {
    case "Ready":
    case "Sudah realisasi":
      return "green";
    case "Realisasi sebagian":
      return "teal";
    case "PO":
      return "blue";
    case "Diminta":
      return "orange";
    case "Non Bahan":
      return "grey";
    case "MKB belum dibuat":
      return "red";
    default:
      return "amber";
  }
};

const warnaKapasitas = (p: number): string => (p > 100 ? "red" : p > 90 ? "orange" : "green");

const fmtMenit = (v?: number | null): string =>
  v === null || v === undefined
    ? "-"
    : Number(v).toLocaleString("id-ID", { maximumFractionDigits: 0 });

const formatAlasanKonseling = (v?: string | null) => {
  if (!v) return "-";
  if (v === "RESCHEDULE_LEWAT") return "Reschedule Lewat";
  return v.replace(/_/g, " ");
};

// --- Filter Client-Side ---
const bandingkan = (a: string, b: string) => {
  const na = Number(a);
  const nb = Number(b);
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
  return a < b ? -1 : a > b ? 1 : 0;
};

const filteredList = computed(() => {
  let data = [...tableRows.value];
  for (const key in columnFilters.value) {
    const f = columnFilters.value[key];
    if (f.type === "multi" && f.values) {
      data = data.filter((row) => f.values!.includes(row[key] as string | number));
    }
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
            return bandingkan(s, target) > 0;
          case ">=":
            return bandingkan(s, target) >= 0;
          case "<":
            return bandingkan(s, target) < 0;
          case "<=":
            return bandingkan(s, target) <= 0;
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

const uniqueValues = (key: string): Array<string | number> =>
  Array.from(
    new Set(
      tableRows.value
        .map((i) => i[key] as string | number | null | undefined)
        .filter((v): v is string | number => v !== null && v !== undefined && v !== "")
    )
  ).sort((a, b) => String(a).localeCompare(String(b)));

const formatFilterValue = (key: string, val: string | number) => {
  if (!val) return "-";
  if (["Tanggal", "Dateline", "TglPlanning", "TglReschedule"].includes(key)) return fmtTgl(val);
  if (key === "Status") return metaStatus(val)?.label ?? val;
  if (key === "persenJadi") return `${Number(val).toFixed(1)}%`;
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

// --- Resize Kolom ---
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
  resizingColumn.value.width = Math.max(50, startWidth.value + (e.pageX - startX.value));
};
const onResizeEnd = () => {
  resizingColumn.value = null;
  document.removeEventListener("mousemove", onResizeMove);
  document.removeEventListener("mouseup", onResizeEnd);
  document.body.style.cursor = "";
};
onBeforeUnmount(onResizeEnd);

// --- Ambil Data ---
const fetchData = async () => {
  loading.value = true;
  expanded.value = [];
  try {
    const res = await api.get<{ success: boolean; data: BrowseResponse }>(
      "/komitmen-kirim-kaosan/browse",
      {
        params: {
          tab: filters.tab,
          sub: filters.sub,
          startDate: filters.startDate,
          endDate: filters.endDate,
          ...(isMonPlanning.value ? { page: planningPage.value, limit: planningLimit.value } : {}),
        },
      }
    );
    const d = res.data.data;
    rows.value = d.Rows;
    counts.value = d.Counts;
    pareto.value = d.Pareto ?? [];
    hariIni.value = d.Hari;
    if (isMonPlanning.value) {
      groups.value = d.Groups ?? [];
      totalGroups.value = d.TotalGroups ?? groups.value.length;
    } else {
      groups.value = [];
      totalGroups.value = 0;
    }
  } catch (error: unknown) {
    let msg = "Gagal mengambil data komitmen kirim.";
    if (axios.isAxiosError(error)) msg = error.response?.data?.message || msg;
    toast.error(msg);
  } finally {
    loading.value = false;
  }
};

watch(
  () => [filters.tab, filters.sub, filters.startDate, filters.endDate],
  () => {
    columnFilters.value = {};
    planningPage.value = 1;
    fetchData();
  }
);

const gantiHalaman = (p: number) => {
  const target = Math.max(1, Math.min(p, totalPages.value));
  if (target === planningPage.value) return;
  planningPage.value = target;
  fetchData();
};

const gantiLimit = () => {
  planningPage.value = 1;
  fetchData();
};

// --- Export Excel ---
const exportExcel = async () => {
  try {
    let data: Record<string, string | number>[];
    if (isMonPlanning.value) {
      let sumber = groups.value;
      if (totalGroups.value > groups.value.length) {
        const resAll = await api.get<{ success: boolean; data: BrowseResponse }>(
          "/komitmen-kirim-kaosan/browse",
          {
            params: {
              tab: filters.tab,
              sub: filters.sub,
              startDate: filters.startDate,
              endDate: filters.endDate,
            },
          }
        );
        sumber = resAll.data.data.Groups ?? [];
      }
      if (!sumber.length) {
        toast.warning("Tidak ada data untuk diexport.");
        return;
      }
      data = sumber.flatMap((g) =>
        g.Items.map((r) => ({
          "Header Minggu": g.PjwNomor,
          Periode: `${fmtTgl(g.PjwTgl1)} - ${fmtTgl(g.PjwTgl2)}`,
          "Capaian Minggu (%)": g.PersenCapaian,
          "Kapasitas Minggu (mnt)": g.KapasitasMenit ?? "",
          "Beban Minggu (mnt)": g.BebanMenit ?? "",
          "Kapasitas Terpakai (%)": g.KapasitasPersen ?? "",
          Nomor: r.Nomor,
          Sumber: r.Sumber,
          Nama: r.Nama ?? "",
          ...(filters.tab === "RETAIL"
            ? { "Asal Store": r.AsalStoreNama || r.AsalStoreKode || "" }
            : {}),
          "Tgl SO": fmtTgl(r.Tanggal),
          Dateline: fmtTgl(r.Dateline),
          "Tgl Planning": fmtTgl(r.TglPlanning),
          "Tgl Reschedule": fmtTgl(r.TglReschedule),
          "Qty Pesan": r.QtyPesan,
          "Qty Jadi Awal": r.QtyJadiAwal ?? 0,
          "Qty Jadi": r.QtyJadi,
          Sisa: r.SisaKurang,
          Rencana: r.Rencana,
          "Selesai Minggu": r.QtySelesaiMinggu ?? 0,
          "Capaian (%)": r.PersenCapaian ?? 0,
          "Status Bahan": r.IsRescheduleKeluar ? "" : r.StatusBahan ?? "",
          Status: metaStatus(r.Status)?.label ?? r.Status,
          ...(filters.tab === "DC"
            ? { "Stok Riil DC": r.StokRiilDc ?? 0, Pareto: r.Pareto ? "Ya" : "" }
            : {}),
          "Pindah Ke":
            r.IsRescheduleKeluar && r.PjwTgl1Tujuan
              ? `${r.HeaderTujuan ? r.HeaderTujuan + " | " : ""}${fmtTgl(
                  r.PjwTgl1Tujuan
                )} - ${fmtTgl(r.PjwTgl2Tujuan)}`
              : "",
          "Alasan Reschedule": r.AlasanReschedule ?? "",
        }))
      );
    } else {
      if (filteredList.value.length === 0) {
        toast.warning("Tidak ada data untuk diexport.");
        return;
      }
      data = filteredList.value.map((r) => ({
        Week: r.PjwNomor,
        Nomor: r.Nomor,
        Sumber: r.Sumber,
        Nama: r.Nama ?? "",
        ...(filters.tab === "RETAIL"
          ? { "Asal Store": r.AsalStoreNama || r.AsalStoreKode || "" }
          : {}),
        "Tgl SO": fmtTgl(r.Tanggal),
        "Tgl SPK": fmtTgl(r.TglSpk),
        Dateline: fmtTgl(r.Dateline),
        "Tgl Closed": fmtTgl(r.TglClosedSpk),
        "Qty Pesan": r.QtyPesan,
        Rencana: r.Rencana,
        "Qty Jadi": r.QtyJadi,
        Sisa: r.SisaKurang,
        "Progres (%)": Number(r.persenJadi.toFixed(1)),
        Planning: fmtTgl(r.TglPlanning),
        Reschedule: fmtTgl(r.TglReschedule),
        "Status Bahan": r.IsRescheduleKeluar ? "" : r.StatusBahan ?? "",
        Status: metaStatus(r.Status)?.label ?? r.Status,
        Konseling: r.konselingLabel,
        "Alasan Konseling": formatAlasanKonseling(r.AlasanKonseling),
        ...(filters.tab === "DC"
          ? { "Stok Riil DC": r.StokRiilDc ?? 0, Pareto: r.Pareto ? "Ya" : "" }
          : {}),
        "Pindah Ke":
          r.IsRescheduleKeluar && r.PjwTgl1Tujuan
            ? `${r.HeaderTujuan ? r.HeaderTujuan + " | " : ""}${fmtTgl(r.PjwTgl1Tujuan)} - ${fmtTgl(
                r.PjwTgl2Tujuan
              )}`
            : "",
        "Alasan Reschedule": r.AlasanReschedule ?? "",
      }));
    }
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Komitmen Kirim Kaosan");
    XLSX.writeFile(
      wb,
      `Komitmen_Kirim_Kaosan_${filters.tab}_${filters.sub}_${format(new Date(), "yyyyMMdd")}.xlsx`
    );
  } catch (error: unknown) {
    let msg = "Gagal export data.";
    if (axios.isAxiosError(error)) msg = error.response?.data?.message || msg;
    toast.error(msg);
  }
};

onMounted(fetchData);
</script>

<template>
  <PageLayout title="Komitmen Kirim Kaosan" icon="mdi-calendar-check-outline">
    <template #header-actions>
      <v-btn
        size="small"
        variant="tonal"
        class="btn-header-action"
        prepend-icon="mdi-file-excel"
        @click="exportExcel"
        >Export</v-btn
      >
    </template>

    <div class="browse-content">
      <div class="filter-section">
        <span class="filter-label">Week (Tgl Mulai):</span>
        <v-text-field
          v-model="filters.startDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          class="periode-field"
        />
        <span class="filter-sep">s/d</span>
        <v-text-field
          v-model="filters.endDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          class="periode-field"
        />

        <span v-if="isMonPlanning" class="text-caption text-grey font-italic">
          Periode memfilter SO Selesai & Di-Reschedule (aktif tetap tampil)
        </span>

        <v-spacer />

        <div class="d-flex align-center ga-4 text-caption me-2">
          <div><v-icon color="red" icon="mdi-square-rounded" size="small" /> Perlu Reschedule</div>
          <div><v-icon color="blue" icon="mdi-square-rounded" size="small" /> Berjalan</div>
          <div><v-icon color="purple" icon="mdi-square-rounded" size="small" /> Konseling</div>
          <div><v-icon color="green" icon="mdi-square-rounded" size="small" /> Selesai</div>
          <div>
            <v-icon color="deep-purple" icon="mdi-square-rounded" size="small" /> Di-Reschedule
          </div>
        </div>

        <v-btn
          variant="tonal"
          size="small"
          icon="mdi-filter-off"
          class="btn-header-action ms-1"
          title="Reset semua filter"
          @click="resetAllFilters"
        />
        <v-btn
          icon="mdi-refresh"
          variant="text"
          size="small"
          class="btn-refresh"
          title="Muat ulang data"
          :loading="loading"
          @click="fetchData"
        />
      </div>

      <v-tabs
        v-model="filters.tab"
        density="compact"
        class="browse-tabs"
        color="#b71c1c"
        slider-color="#b71c1c"
        :disabled="loading"
      >
        <v-tab value="RETAIL" prepend-icon="mdi-storefront-outline">SPK Retail</v-tab>
        <v-tab value="DC" prepend-icon="mdi-warehouse">Stok DC</v-tab>
      </v-tabs>

      <v-tabs
        v-model="filters.sub"
        density="compact"
        class="browse-tabs sub-tabs"
        color="#b71c1c"
        slider-color="#b71c1c"
        :disabled="loading"
      >
        <v-tab v-for="s in SUB_TABS" :key="s.value" :value="s.value">
          {{ s.label }}
          <v-chip size="x-small" class="ms-2" variant="tonal" color="red-darken-4">
            {{ counts[s.value] ?? 0 }}
          </v-chip>
        </v-tab>
      </v-tabs>

      <div v-if="filters.tab === 'DC' && pareto.length" class="pareto-bar">
        <span class="pareto-title"
          ><v-icon size="14">mdi-trophy-outline</v-icon> Pareto 5 besar (30 hari)</span
        >
        <v-chip
          v-for="(p, i) in pareto"
          :key="p.kode"
          size="small"
          variant="tonal"
          color="red-darken-4"
          class="pareto-chip"
        >
          <b>#{{ i + 1 }}</b
          >&nbsp;{{ p.nama || p.kode }}&nbsp;·&nbsp;{{ fmtQty(p.qty) }} pcs
        </v-chip>
      </div>

      <div class="table-container">
        <template v-if="isMonPlanning">
          <AppDataTable
            v-model:expanded="expanded"
            :headers="planningHeaders"
            :items="groups"
            :loading="loading"
            item-value="PjwNomor"
            density="compact"
            class="desktop-table"
            fixed-header
            show-expand
            :items-per-page="-1"
            hide-default-footer
          >
            <template #[`item.data-table-expand`]="{ internalItem, toggleExpand, isExpanded }">
              <v-btn
                icon="mdi-chevron-down"
                :class="{ 'rotate-180': isExpanded(internalItem) }"
                size="x-small"
                variant="text"
                @click.stop="toggleExpand(internalItem)"
              />
            </template>
            <template #[`item.PjwNomor`]="{ item }">
              <div class="font-weight-bold">{{ item.PjwNomor }}</div>
              <div class="text-caption text-grey">
                {{ fmtTgl(item.PjwTgl1) }} - {{ fmtTgl(item.PjwTgl2) }}
              </div>
            </template>
            <template #[`item.JumlahBerjalan`]="{ item }">
              <span class="text-blue font-weight-bold">{{ fmtQty(item.JumlahBerjalan) }}</span>
            </template>
            <template #[`item.JumlahPerluReschedule`]="{ item }">
              <span :class="item.JumlahPerluReschedule > 0 ? 'text-red font-weight-bold' : ''">
                {{ fmtQty(item.JumlahPerluReschedule) }}
              </span>
            </template>
            <template #[`item.JumlahSelesai`]="{ item }">
              <span :class="item.JumlahSelesai > 0 ? 'text-green font-weight-bold' : ''">
                {{ fmtQty(item.JumlahSelesai) }}
              </span>
            </template>
            <template #[`item.TotalPesan`]="{ item }">{{ fmtQty(item.TotalPesan) }}</template>
            <template #[`item.TotalRencana`]="{ item }">{{ fmtQty(item.TotalRencana) }}</template>
            <template #[`item.TotalQtyJadiAwal`]="{ item }">{{
              fmtQty(item.TotalQtyJadiAwal)
            }}</template>
            <template #[`item.TotalSelesaiMinggu`]="{ item }">{{
              fmtQty(item.TotalSelesaiMinggu)
            }}</template>
            <template #[`item.TotalQtyJadi`]="{ item }">{{ fmtQty(item.TotalQtyJadi) }}</template>
            <template #[`item.TotalSisa`]="{ item }">
              <span :class="item.TotalSisa > 0 ? 'text-red font-weight-bold' : ''">
                {{ fmtQty(item.TotalSisa) }}
              </span>
            </template>
            <template #[`item.PersenCapaian`]="{ item }">
              <v-progress-linear
                :model-value="Math.min(Number(item.PersenCapaian) || 0, 100)"
                :color="warnaPersen(Number(item.PersenCapaian) || 0)"
                height="14"
                rounded
              >
                <span class="persen-text">
                  {{
                    (Number(item.PersenCapaian) || 0).toLocaleString("id-ID", {
                      maximumFractionDigits: 1,
                    })
                  }}%
                </span>
              </v-progress-linear>
            </template>
            <template #[`item.KapasitasMenit`]="{ item }">
              {{ fmtMenit(item.KapasitasMenit) }}
            </template>
            <template #[`item.BebanMenit`]="{ item }">
              <span
                :title="'Gabungan tab Retail + DC, rencana × SMV Kaosan. Termasuk baris yang di-reschedule keluar (tetap dihitung di minggu asal). Tidak sebanding dengan Target Minggu.'"
              >
                {{ fmtMenit(item.BebanMenit) }}
              </span>
              <span
                v-if="Number(item.KapasitasTanpaSmv) > 0"
                class="text-red"
                :title="`${fmtQty(
                  item.KapasitasTanpaSmv
                )} pcs belum punya SMV, tidak ikut dihitung`"
              >
                *
              </span>
            </template>
            <template #[`item.KapasitasPersen`]="{ item }">
              <v-chip
                v-if="item.KapasitasPersen !== null && item.KapasitasPersen !== undefined"
                size="x-small"
                class="font-weight-bold"
                :color="warnaKapasitas(Number(item.KapasitasPersen))"
              >
                {{
                  Number(item.KapasitasPersen).toLocaleString("id-ID", {
                    maximumFractionDigits: 1,
                  })
                }}%
              </v-chip>
              <span v-else>-</span>
            </template>
            <template #[`item.JumlahDiReschedule`]="{ item }">
              <span :class="item.JumlahDiReschedule > 0 ? 'text-deep-purple font-weight-bold' : ''">
                {{ fmtQty(item.JumlahDiReschedule) }}
              </span>
            </template>
            <template #expanded-row="{ columns, item }">
              <tr>
                <td :colspan="columns.length" class="pa-0">
                  <div class="detail-container">
                    <table class="detail-plain">
                      <thead>
                        <tr>
                          <th>Nomor</th>
                          <th>Nama</th>
                          <th v-if="filters.tab === 'RETAIL'">Asal Store</th>
                          <th class="tc">Tgl SO</th>
                          <th class="tc">Dateline</th>
                          <th class="tc">Planning</th>
                          <th class="tc">Reschedule</th>
                          <th class="tr">Qty Pesan</th>
                          <th class="tr">Jadi Awal</th>
                          <th class="tr">Qty Jadi</th>
                          <th class="tr">Sisa</th>
                          <th class="tr">Rencana</th>
                          <th class="tr">Selesai Mgg</th>
                          <th class="tc">Capaian</th>
                          <th class="tc">Status Bahan</th>
                          <th class="tc">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr
                          v-for="r in item.Items"
                          :key="r.RowKey"
                          :class="{ 'row-di-reschedule': r.Status === 'DI_RESCHEDULE' }"
                        >
                          <td class="nw font-weight-bold">{{ r.Nomor }}</td>
                          <td>{{ r.Nama }}</td>
                          <td
                            v-if="filters.tab === 'RETAIL'"
                            class="nw"
                            :title="r.AsalStoreKode || ''"
                          >
                            {{ r.AsalStoreNama || r.AsalStoreKode || "-" }}
                          </td>
                          <td class="tc nw">{{ fmtTgl(r.Tanggal) }}</td>
                          <td class="tc nw">{{ fmtTgl(r.Dateline) }}</td>
                          <td class="tc nw">{{ fmtTgl(r.TglPlanning) }}</td>
                          <td class="tc nw">{{ fmtTgl(r.TglReschedule) }}</td>
                          <td class="tr nw">{{ fmtQty(r.QtyPesan) }}</td>
                          <td class="tr nw">{{ fmtQty(r.QtyJadiAwal) }}</td>
                          <td class="tr nw">{{ fmtQty(r.QtyJadi) }}</td>
                          <td class="tr nw">{{ fmtQty(r.SisaKurang) }}</td>
                          <td class="tr nw">{{ fmtQty(r.Rencana) }}</td>
                          <td class="tr nw">{{ fmtQty(r.QtySelesaiMinggu) }}</td>
                          <td class="tc nw">
                            <v-chip
                              size="x-small"
                              :color="warnaPersen(Number(r.PersenCapaian) || 0)"
                            >
                              {{
                                (Number(r.PersenCapaian) || 0).toLocaleString("id-ID", {
                                  maximumFractionDigits: 1,
                                })
                              }}%
                            </v-chip>
                          </td>
                          <td class="tc nw">
                            <v-chip
                              v-if="r.StatusBahan && !r.IsRescheduleKeluar"
                              size="x-small"
                              :color="warnaStatusBahan(r.StatusBahan)"
                              :title="
                                r.EstimasiKedatangan
                                  ? `Estimasi kedatangan: ${fmtTgl(r.EstimasiKedatangan)}`
                                  : ''
                              "
                            >
                              {{ r.StatusBahan }}
                            </v-chip>
                            <span v-else>-</span>
                          </td>
                          <td class="tc nw">
                            <v-chip
                              v-if="metaStatus(r.Status)"
                              size="x-small"
                              :color="metaStatus(r.Status)?.color"
                              class="font-weight-bold"
                              :title="
                                r.IsRescheduleKeluar
                                  ? `Pindah ke ${r.HeaderTujuan || '-'} (${fmtTgl(
                                      r.PjwTgl1Tujuan
                                    )} - ${fmtTgl(r.PjwTgl2Tujuan)})${
                                      r.AlasanReschedule ? ' — ' + r.AlasanReschedule : ''
                                    }`
                                  : ''
                              "
                            >
                              {{ metaStatus(r.Status)?.label }}
                            </v-chip>
                            <div
                              v-if="r.IsRescheduleKeluar && r.PjwTgl1Tujuan"
                              class="text-caption text-grey"
                              style="font-size: 10px"
                            >
                              → {{ fmtTgl(r.PjwTgl1Tujuan) }} - {{ fmtTgl(r.PjwTgl2Tujuan) }}
                            </div>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </td>
              </tr>
            </template>
            <template #bottom></template>
          </AppDataTable>

          <div class="planning-pagination">
            <span>Total {{ totalGroups }} minggu</span>
            <select v-model.number="planningLimit" class="page-select" @change="gantiLimit">
              <option :value="5">5 / hal</option>
              <option :value="10">10 / hal</option>
              <option :value="20">20 / hal</option>
              <option :value="50">50 / hal</option>
            </select>
            <v-btn
              size="x-small"
              variant="text"
              :disabled="planningPage <= 1"
              @click="gantiHalaman(planningPage - 1)"
            >
              Prev
            </v-btn>
            <span>Hal {{ planningPage }} / {{ totalPages }}</span>
            <v-btn
              size="x-small"
              variant="text"
              :disabled="planningPage >= totalPages"
              @click="gantiHalaman(planningPage + 1)"
            >
              Next
            </v-btn>
          </div>
        </template>

        <AppDataTable
          v-else
          v-model:expanded="expanded"
          :headers="headers"
          :items="filteredList"
          :loading="loading"
          item-value="RowKey"
          density="compact"
          class="desktop-table"
          fixed-header
          show-expand
        >
          <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
            <tr>
              <template v-for="header in columns" :key="header.key">
                <th
                  v-if="header.key === 'data-table-expand'"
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
                          :icon="
                            filterType(header.key) === 'custom'
                              ? 'mdi-filter-cog'
                              : filterType(header.key) === 'multi'
                              ? 'mdi-filter-multiple'
                              : 'mdi-filter-variant'
                          "
                          @click.stop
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
                              color="red-darken-4"
                              :model-value="columnFilters[header.key]?.values?.includes(val)"
                              density="compact"
                            />
                          </template>
                          <v-list-item-title>{{
                            formatFilterValue(header.key, val)
                          }}</v-list-item-title>
                        </v-list-item>
                        <v-divider />
                        <v-list-item @click="openCustomFilter(header.key)">
                          <v-list-item-title class="custom-filter-item"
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

          <template #[`item.PjwNomor`]="{ item }">
            <div>{{ item.PjwNomor }}</div>
            <div class="text-caption text-grey">
              {{ fmtTgl(item.PjwTgl1) }} - {{ fmtTgl(item.PjwTgl2) }}
            </div>
          </template>

          <template #[`item.Nomor`]="{ item }">
            <span class="font-weight-bold">{{ item.Nomor }}</span>
            <v-chip v-if="item.Sumber === 'SPK'" size="x-small" class="ms-1" variant="tonal"
              >SPK</v-chip
            >
          </template>
          <template #[`item.AsalStoreNama`]="{ item }">
            <span :title="item.AsalStoreKode || ''">
              {{ item.AsalStoreNama || "-" }}
            </span>
          </template>

          <template #[`item.Tanggal`]="{ item }">{{ fmtTgl(item.Tanggal) }}</template>
          <template #[`item.Dateline`]="{ item }">{{ fmtTgl(item.Dateline) }}</template>
          <template #[`item.TglPlanning`]="{ item }">{{ fmtTgl(item.TglPlanning) }}</template>
          <template #[`item.TglReschedule`]="{ item }">{{ fmtTgl(item.TglReschedule) }}</template>
          <template #[`item.QtyPesan`]="{ item }">{{ fmtQty(item.QtyPesan) }}</template>
          <template #[`item.Rencana`]="{ item }">{{ fmtQty(item.Rencana) }}</template>
          <template #[`item.QtyJadi`]="{ item }">{{ fmtQty(item.QtyJadi) }}</template>
          <template #[`item.SisaKurang`]="{ item }">
            <span :class="Number(item.SisaKurang) > 0 ? 'text-red font-weight-bold' : ''">
              {{ Number(item.SisaKurang) > 0 ? fmtQty(item.SisaKurang) : "-" }}
            </span>
          </template>

          <template #[`item.persenJadi`]="{ item }">
            <v-progress-linear
              :model-value="item.persenJadi"
              :color="warnaProgres(item)"
              height="14"
              rounded
            >
              <span class="persen-text">
                {{ item.persenJadi.toLocaleString("id-ID", { maximumFractionDigits: 1 }) }}%
              </span>
            </v-progress-linear>
          </template>

          <template #[`item.StatusBahan`]="{ item }">
            <v-chip
              v-if="item.StatusBahan && !item.IsRescheduleKeluar"
              size="x-small"
              :color="warnaStatusBahan(item.StatusBahan)"
              :title="
                item.EstimasiKedatangan
                  ? `Estimasi kedatangan: ${fmtTgl(item.EstimasiKedatangan)}`
                  : ''
              "
            >
              {{ item.StatusBahan }}
            </v-chip>
            <span v-else>-</span>
          </template>

          <template #[`item.Status`]="{ item }">
            <v-chip
              v-if="metaStatus(item.Status)"
              size="x-small"
              :color="metaStatus(item.Status)?.color"
              class="font-weight-bold"
            >
              {{ metaStatus(item.Status)?.label }}
            </v-chip>
          </template>

          <template #[`item.konselingLabel`]="{ item }">
            <v-chip
              v-if="item.AdaKonseling"
              size="x-small"
              variant="tonal"
              :color="item.Konseling?.Status === 'OPEN' ? 'purple' : 'grey'"
            >
              {{ item.konselingLabel }}
            </v-chip>
            <span v-else>-</span>
          </template>

          <template #[`item.StokRiilDc`]="{ item }">{{ fmtQty(item.StokRiilDc) }}</template>
          <template #[`item.Pareto`]="{ item }">
            <v-icon v-if="item.Pareto" color="amber-darken-2" size="16">mdi-star</v-icon>
          </template>

          <template #expanded-row="{ columns, item }">
            <tr>
              <td :colspan="columns.length" class="pa-0">
                <div class="detail-container">
                  <div class="detail-summary">
                    <v-chip size="small" variant="tonal" color="blue">
                      Qty Pesan: {{ fmtQty(item.QtyPesan) }} pcs
                    </v-chip>
                    <v-chip size="small" variant="tonal" color="indigo">
                      Rencana: {{ fmtQty(item.Rencana) }} pcs
                    </v-chip>
                    <v-chip size="small" variant="tonal" color="green">
                      Qty Jadi: {{ fmtQty(item.QtyJadi) }} pcs
                    </v-chip>
                    <v-chip
                      size="small"
                      variant="tonal"
                      :color="Number(item.SisaKurang) > 0 ? 'red' : 'grey'"
                    >
                      Sisa: {{ fmtQty(item.SisaKurang) }} pcs
                    </v-chip>
                    <v-chip v-if="item.SpkRef" size="small" variant="tonal" color="grey-darken-1">
                      SPK: {{ item.SpkRef }}
                    </v-chip>
                    <v-chip v-if="item.Closed" size="small" variant="tonal" color="grey">
                      Closed
                    </v-chip>
                  </div>

                  <div v-if="item.AdaKonseling && item.Konseling" class="konseling-box">
                    <div class="font-weight-bold mb-1">
                      <v-icon size="14">mdi-account-voice</v-icon> Konseling
                    </div>
                    <div class="konseling-grid">
                      <span
                        >Status: <b>{{ item.Konseling.Status ?? "-" }}</b></span
                      >
                      <span
                        >Tgl Masuk: <b>{{ fmtTgl(item.Konseling.TglMasuk) }}</b></span
                      >
                      <span
                        >Qty Jadi Saat Masuk: <b>{{ fmtQty(item.Konseling.QtyJadiMasuk) }}</b></span
                      >
                      <span
                        >Umur SO Saat Masuk:
                        <b>{{ item.Konseling.UmurSoMasuk ?? "-" }} hari</b></span
                      >
                      <span
                        >Umur Konseling: <b>{{ item.Konseling.UmurKonseling ?? "-" }} hari</b></span
                      >
                      <span v-if="item.Konseling.TglClose"
                        >Tgl Close: <b>{{ fmtTgl(item.Konseling.TglClose) }}</b></span
                      >
                      <span
                        >Jumlah Catatan: <b>{{ item.Konseling.JumlahCatatan }}</b></span
                      >
                      <span v-if="item.AlasanKonseling">
                        Alasan: <b>{{ formatAlasanKonseling(item.AlasanKonseling) }}</b>
                      </span>
                    </div>
                  </div>

                  <div v-if="filters.tab === 'DC'" class="detail-body">
                    <div v-if="item.ItemDc && item.ItemDc.length">
                      <v-data-table
                        :headers="itemHeaders"
                        :items="item.ItemDc"
                        density="compact"
                        class="detail-table"
                        :items-per-page="-1"
                        hide-default-footer
                      >
                        <template #[`item.qtyOrder`]="{ item: i }">{{
                          fmtQty(itemDc(i).qtyOrder)
                        }}</template>
                        <template #[`item.stok`]="{ item: i }">{{
                          fmtQty(itemDc(i).stok)
                        }}</template>
                        <template #[`item.beredar`]="{ item: i }">{{
                          fmtQty(itemDc(i).beredar)
                        }}</template>
                        <template #[`item.riil`]="{ item: i }">
                          <span :class="itemDc(i).riil <= 0 ? 'text-red font-weight-bold' : ''">{{
                            fmtQty(itemDc(i).riil)
                          }}</span>
                        </template>
                        <template #[`item.pareto`]="{ item: i }">
                          <v-icon v-if="itemDc(i).pareto" color="amber-darken-2" size="16"
                            >mdi-star</v-icon
                          >
                        </template>
                        <template #bottom></template>
                      </v-data-table>
                    </div>
                    <div v-else class="text-caption text-grey pa-2">
                      Tidak ada rincian item DC untuk nomor ini.
                    </div>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </AppDataTable>
      </div>
    </div>

    <v-dialog v-model="customFilterDialog" max-width="350px">
      <v-card class="dialog-card">
        <v-card-title class="confirm-title">Custom Filter</v-card-title>
        <v-card-text class="pt-4">
          <v-select
            v-model="customFilter.operator"
            :items="['=', '!=', '>', '>=', '<', '<=', 'contains', 'starts', 'ends']"
            density="compact"
            variant="outlined"
            hide-details
            class="form-field mb-3"
          />
          <v-text-field
            v-model="customFilter.value"
            density="compact"
            variant="outlined"
            hide-details
            autofocus
            placeholder="Value..."
            class="form-field"
          />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="customFilterDialog = false">Batal</v-btn>
          <v-btn variant="flat" class="btn-primary-red" @click="applyCustomFilter">Terapkan</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
.browse-content {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
  display: flex;
  flex-direction: column;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;
  font-size: 11px;
}

/* ══════════ TOMBOL ══════════ */
.btn-primary-red {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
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
.btn-refresh {
  color: #b71c1c !important;
}

/* ══════════ FILTER ══════════ */
.filter-section {
  flex-shrink: 0;
  padding: 8px 10px;
  display: flex;
  align-items: center;
  gap: 8px;
  background-color: rgba(183, 28, 28, 0.03);
  border-bottom: 2px solid rgba(183, 28, 28, 0.15);
}
.filter-label,
.filter-sep {
  font-size: 11px;
  font-weight: 600;
  color: #b71c1c;
}
.filter-section .periode-field {
  flex: none;
  width: 150px;
}
.filter-section :deep(.v-field) {
  --v-field-border-radius: 8px;
  font-size: 11px;
  border-radius: 8px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  box-shadow: none !important;
}
.filter-section :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.3;
}
.filter-section :deep(.v-field--focused) {
  background-color: rgba(183, 28, 28, 0.07) !important;
}
.filter-section :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

/* ══════════ TAB ══════════ */
.browse-tabs {
  flex-shrink: 0;
  border-bottom: 1px solid rgba(183, 28, 28, 0.15);
}
.browse-tabs :deep(.v-tab) {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0;
  text-transform: none;
}
.sub-tabs {
  background-color: rgba(183, 28, 28, 0.02);
}

/* ══════════ PARETO ══════════ */
.pareto-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 6px 10px;
  border-bottom: 1px solid rgba(183, 28, 28, 0.15);
  background-color: rgba(255, 193, 7, 0.06);
}
.pareto-title {
  font-size: 11px;
  font-weight: 700;
  color: #b71c1c;
  margin-right: 4px;
}
.pareto-chip {
  font-size: 11px;
}

/* ══════════ TABEL ══════════ */
.table-container {
  flex-grow: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.desktop-table {
  height: 100%;
  display: flex;
  flex-direction: column;
  font-size: 11px;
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
.desktop-table :deep(tbody td) {
  font-size: 11px !important;
}
.desktop-table :deep(thead tr th.resizable-header) {
  position: relative;
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 40px !important;
  border-bottom: 2px solid #8e0000 !important;
  padding: 0 8px !important;
  user-select: none;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  cursor: pointer;
}
.desktop-table :deep(thead tr th.resizable-header *),
.desktop-table :deep(thead tr th.resizable-header .v-icon) {
  color: #ffffff !important;
}
.desktop-table :deep(thead tr th.resizable-header .v-icon.filter-active) {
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
.resizer:hover {
  background-color: rgba(255, 255, 255, 0.4);
}
.rotate-180 {
  transform: rotate(180deg);
}
.persen-text {
  font-size: 10px;
  font-weight: 700;
  color: #ffffff;
}

/* ══════════ DETAIL (EXPAND) ══════════ */
.detail-container {
  padding: 8px 12px 12px 56px;
  background-color: rgba(183, 28, 28, 0.025);
  border-left: 3px solid #b71c1c;
}
.detail-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}
.konseling-box {
  margin-bottom: 8px;
  padding: 6px 10px;
  border: 1px solid rgba(123, 31, 162, 0.25);
  border-radius: 6px;
  background-color: rgba(123, 31, 162, 0.04);
  font-size: 11px;
}
.konseling-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 18px;
}
.detail-table {
  font-size: 11px;
}
.detail-table :deep(th),
.detail-table :deep(td) {
  font-size: 11px !important;
}
.dialog-card .confirm-title {
  font-size: 13px;
  font-weight: 700;
  color: #b71c1c;
}
</style>

<style>
/* Menu dropdown di-teleport ke luar halaman, jadi tidak bisa memakai scoped */
.filter-menu {
  max-height: 300px;
  overflow-y: auto;
}
.filter-menu .v-list-item--active {
  background-color: rgba(183, 28, 28, 0.1) !important;
  color: #b71c1c !important;
}
.filter-menu .v-list-item:hover {
  background-color: rgba(183, 28, 28, 0.06) !important;
}
.filter-menu .custom-filter-item {
  color: #b71c1c;
  font-weight: 600;
}
.detail-plain {
  width: 100%;
  border-collapse: collapse;
  background: #fff;
  font-size: 11px;
}
.detail-plain th {
  padding: 5px 8px;
  background: #ffebee;
  color: #b71c1c;
  font-weight: 700;
  text-align: left;
  white-space: nowrap;
}
.detail-plain td {
  padding: 4px 8px;
  border-bottom: 1px solid #eee;
}
.detail-plain tr.row-di-reschedule > td {
  background: #f3e5f5;
}
.tc {
  text-align: center !important;
}
.tr {
  text-align: right !important;
}
.nw {
  white-space: nowrap;
}
.planning-pagination {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 6px 10px;
  border-top: 1px solid rgba(183, 28, 28, 0.15);
  background: #fff;
  font-size: 11px;
}
.page-select {
  border: 1px solid rgba(183, 28, 28, 0.3);
  border-radius: 4px;
  padding: 2px 6px;
  font-size: 11px;
}
</style>
