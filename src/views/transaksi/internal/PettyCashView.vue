<script setup lang="ts">
import { ref, reactive, onMounted, computed } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { format, subDays, parseISO } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import AppDataTable from "@/components/AppDataTable.vue";
import type { AxiosError } from "axios";
import { formatRupiah } from "@/utils/formatRupiah";
import axios from "axios";
import ExcelJS from "exceljs";

// --- Interfaces ---
interface PettyCashItem {
  idrec: string;
  nomor_utama: string;
  pck_nomor?: string;
  pck_pth_nomor?: string;
  pck_bbk_finance?: string;
  pck_bkk_nomor?: string;
  bkm_nomor?: string;
  tanggal: string;
  date_draft?: string;
  date_submitted?: string;
  date_acc?: string;
  date_approved?: string;
  date_transfer?: string;
  date_received?: string;
  cabang: string;
  namaCabang: string;
  modal: number;
  terpakai: number;
  receive_nominal?: number;
  saldo: number;
  status:
    | "DRAFT"
    | "SUBMITTED"
    | "ACC"
    | "APPROVED"
    | "REJECTED"
    | "ON_TRANSFER"
    | "RECEIVED"
    | "CLOSED"; // [UPDATE]
  keterangan: string;
  userCreate: string;
  jumlah_nota: number;
}

interface PettyCashDetail {
  pc_nomor: string;
  pcd_idrec: string;
  pcd_tanggal: string;
  pcd_pcv: number | string;
  pcd_kategori: string;
  pcd_keterangan: string;
  pcd_no_transaksi?: string;
  pcd_ref_jenis?: string | null;
  pcd_ref_nomor?: string | null;
  pcd_nominal: number;
  pcd_file?: string;
}

// Detail dokumen non-klaim memakai alias no_transaksi dari backend
type PettyCashDetailRaw = PettyCashDetail & { no_transaksi?: string };
interface PettyCashExportLine {
  nomor_utama: string;
  tanggal: string;
  cabang: string;
  namaCabang: string;
  status: PettyCashItem["status"];
  keterangan: string | null;
  terpakai: number;
  userCreate: string;
  pc_nomor: string;
  pcd_pcv: number | string;
  pcd_tanggal: string;
  pcd_kategori: string;
  pcd_keterangan: string | null;
  pcd_no_transaksi: string | null;
  pcd_ref_jenis: string | null;
  pcd_ref_nomor: string | null;
  pcd_nominal: number;
  pcd_file: string | null;
}

const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "58";

// --- State ---
const filters = reactive({
  startDate: format(subDays(new Date(), 30), "yyyy-MM-dd"),
  endDate: format(new Date(), "yyyy-MM-dd"),
  cabang: authStore.user?.cabang === "KDC" ? "ALL" : authStore.user?.cabang || "",
});

const cabangList = ref<{ kode: string; nama: string }[]>([]);
const isKdc = computed(() => authStore.user?.cabang === "KDC");

const isAdmin = computed(() => {
  const allowedUsers = ["ADMIN", "ESTU"];
  const userCode = authStore.user?.kode?.toUpperCase();

  return userCode ? allowedUsers.includes(userCode) : false;
});

const loading = ref(true);
const masterData = ref<PettyCashItem[]>([]);
const selected = ref<PettyCashItem[]>([]);
const dialogConfirm = reactive({ show: false, title: "", text: "", onConfirm: () => {} });
const dialogClose = reactive({
  show: false,
  title: "",
  text: "",
  isProcessing: false,
  onConfirm: () => {},
}); // [BARU]
const dialogReceive = reactive({
  show: false,
  pck_nomor: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  nominal: 0,
  bbk_finance: "",
  isProcessing: false,
});
const dialogQuickReceive = reactive({
  show: false,
  pck_nomor: "",
  bkk_nomor: "",
  nominal: 0,
  isProcessing: false,
});

// --- STATE UNTUK TRACKING DIALOG ---
const dialogTracking = reactive({
  show: false,
  item: null as PettyCashItem | null,
});

// Pemetaan urutan status
const statusOrder: Record<string, number> = {
  DRAFT: 0,
  REJECTED: 0,
  SUBMITTED: 1,
  ACC: 2,
  APPROVED: 3,
  ON_TRANSFER: 4,
  RECEIVED: 5,
  CLOSED: 6, // [BARU] Terminal status
};

// --- STATE UNTUK EXPAND DETAIL ---
const expanded = ref<string[]>([]);
const loadingDetails = ref(new Set<string>());
const details = ref<Record<string, PettyCashDetail[]>>({});
const dialogPreview = ref(false);
const previewImageSrc = ref("");

const getApiBaseUrl = () => {
  const apiUrl = (api.defaults.baseURL || import.meta.env.VITE_API_BASE_URL || "") as string;
  return apiUrl.replace(/\/$/, "");
};

const headers = ref([
  { title: "", key: "data-table-expand", width: 50, fixed: true },
  { title: "No. Pengajuan / Dokumen", key: "nomor_utama", width: 220, fixed: true },
  { title: "Tgl Pengajuan", key: "tanggal", width: 120 },
  { title: "Cabang", key: "cabang", width: 150 },
  { title: "Jml Nota", key: "jumlah_nota", align: "center", width: 100 },
  { title: "Keterangan Klaim", key: "keterangan", width: 300 },
  { title: "Total Terpakai", key: "terpakai", align: "end", width: 130 },
  { title: "Sisa Saldo", key: "saldo", align: "end", width: 130 },
  { title: "Nilai Klaim (Masuk)", key: "receive_nominal", align: "end", width: 140 },
  { title: "Status", key: "status", align: "center", width: 130 },
  { title: "User", key: "userCreate", width: 100 },
]);

const trackingSteps = [
  {
    status: "DRAFT",
    title: "Draft Dokumen",
    desc: "Klaim dibuat oleh toko",
    icon: "mdi-file-document-edit",
    color: "blue-grey",
  },
  {
    status: "SUBMITTED",
    title: "Menunggu ACC",
    desc: "Menunggu persetujuan Supervisor",
    icon: "mdi-account-clock",
    color: "warning",
  },
  {
    status: "ACC",
    title: "ACC Supervisor",
    desc: "Disetujui, masuk antrean Finance",
    icon: "mdi-check-all",
    color: "info",
  },
  {
    status: "APPROVED",
    title: "Approved Finance",
    desc: "Klaim Valid, Menunggu Transfer",
    icon: "mdi-check-decagram",
    color: "primary",
  },
  {
    status: "ON_TRANSFER",
    title: "On Transfer",
    desc: "Dana sedang diproses/ditransfer",
    icon: "mdi-bank-transfer",
    color: "warning",
  },
  {
    status: "RECEIVED",
    title: "Received",
    desc: "Dana telah diterima Toko",
    icon: "mdi-cash-multiple",
    color: "success",
  },
];

const openTracking = () => {
  if (selected.value.length !== 1) return;
  dialogTracking.item = selected.value[0];
  dialogTracking.show = true;
};

const refJenisLabel = (jenis: string | null | undefined) => {
  if (jenis === "INVOICE") return "Invoice";
  if (jenis === "MUTASI_TERIMA") return "Mutasi Terima";
  return "Mutasi Kirim";
};

// --- Methods ---
const fetchCabangList = async () => {
  if (!isKdc.value) return;
  try {
    const response = await api.get("/minta-barang/lookup/cabang");
    cabangList.value = [{ kode: "ALL", nama: "SEMUA CABANG" }, ...response.data];
  } catch (error) {
    console.error("Gagal memuat cabang", error);
  }
};

let fetchSeq = 0;

const fetchMasterData = async () => {
  const seq = ++fetchSeq;
  loading.value = true;
  selected.value = [];
  expanded.value = [];
  details.value = {};
  try {
    const response = await api.get("/petty-cash", { params: filters });
    if (seq !== fetchSeq) return; // response lama, abaikan
    masterData.value = response.data;
  } catch (error) {
    if (seq !== fetchSeq) return;
    const err = error as AxiosError<{ message: string }>;
    toast.error(err.response?.data?.message || "Gagal mengambil data Petty Cash.");
  } finally {
    if (seq === fetchSeq) loading.value = false;
  }
};

const loadDetails = async (newlyExpandedItems: PettyCashItem[]) => {
  const itemToLoad = newlyExpandedItems.find(
    (item) => !details.value[item.nomor_utama] && !loadingDetails.value.has(item.nomor_utama)
  );
  if (!itemToLoad) return;

  const kunciLoad = itemToLoad.nomor_utama;
  loadingDetails.value.add(kunciLoad);

  try {
    if (itemToLoad.pck_nomor) {
      const response = await api.get<PettyCashDetail[]>(
        `/petty-cash-form/klaim-detail/${itemToLoad.pck_nomor}`
      );
      details.value[kunciLoad] = response.data.map((d) => ({
        pcd_idrec: d.pcd_idrec,
        pcd_tanggal: d.pcd_tanggal,
        pcd_pcv: d.pcd_pcv,
        pc_nomor: d.pc_nomor,
        pcd_kategori: d.pcd_kategori,
        pcd_keterangan: d.pcd_keterangan,
        pcd_no_transaksi: d.pcd_no_transaksi || "",
        pcd_ref_jenis: d.pcd_ref_jenis ?? null,
        pcd_ref_nomor: d.pcd_ref_nomor || "",
        pcd_nominal: d.pcd_nominal,
        pcd_file: d.pcd_file,
      }));
    } else {
      const response = await api.get<{ details: PettyCashDetailRaw[] }>(
        `/petty-cash-form/${kunciLoad}`
      );
      details.value[kunciLoad] = response.data.details.map((d) => ({
        ...d,
        pcd_no_transaksi: d.pcd_no_transaksi || d.no_transaksi || "",
      }));
    }
  } catch (error: unknown) {
    let msg = `Gagal memuat detail nota untuk ${kunciLoad}`;
    if (axios.isAxiosError(error)) msg = error.response?.data?.message || msg;
    toast.error(msg);
  } finally {
    loadingDetails.value.delete(kunciLoad);
  }
};

const handleNew = () => router.push({ path: "/transaksi/internal/petty-cash/create" });

const handleEdit = () => {
  if (selected.value.length !== 1) return;
  const item = selected.value[0];
  if (item.status !== "DRAFT" && item.status !== "REJECTED") {
    toast.warning("Hanya dokumen DRAFT atau REJECTED yang bisa diubah.");
    return;
  }
  router.push({ path: `/transaksi/internal/petty-cash/edit/${item.nomor_utama}` });
};

const handleDelete = () => {
  if (selected.value.length !== 1) return;
  const item = selected.value[0];
  if (item.status !== "DRAFT") {
    return toast.warning("Hanya dokumen status DRAFT yang bisa dihapus.");
  }

  dialogConfirm.title = "Konfirmasi Hapus";
  dialogConfirm.text = `Yakin menghapus laporan Petty Cash ${item.nomor_utama}? Semua data nota akan ikut terhapus.`;
  dialogConfirm.onConfirm = async () => {
    try {
      await api.delete(`/petty-cash/${item.nomor_utama}`);
      toast.success("Petty Cash berhasil dihapus.");
      fetchMasterData();
    } catch (error: unknown) {
      let msg = "Gagal menghapus data.";
      if (axios.isAxiosError(error)) msg = error.response?.data?.message || msg;
      toast.error(msg);
    }
  };
  dialogConfirm.show = true;
};

// [BARU] Aksi Close Petty Cash
// [BARU] Aksi Close Petty Cash
const handleClose = () => {
  if (selected.value.length !== 1) return;
  const item = selected.value[0];

  if (item.status === "CLOSED") {
    return toast.warning("Dokumen ini sudah ditutup.");
  }

  dialogClose.title = "Konfirmasi Tutup Petty Cash";
  // [PERBAIKAN]: Kalimat konfirmasi disesuaikan dengan logika DEBET
  dialogClose.text = `Yakin ingin menutup Petty Cash ${
    item.nomor_utama
  }? Nominal klaim sebesar ${formatRupiah(
    item.terpakai
  )} akan dikembalikan ke Saldo Store (Mutasi DEBET) agar dapat diajukan ulang. Tindakan ini tidak bisa dibatalkan.`;

  dialogClose.onConfirm = async () => {
    dialogClose.isProcessing = true;
    try {
      const response = await api.post(`/petty-cash/close/${item.nomor_utama}`);
      toast.success(response.data.message || "Petty Cash berhasil ditutup.");

      dialogClose.show = false;
      selected.value = [];
      fetchMasterData();
    } catch (error: unknown) {
      let msg = "Gagal menutup Petty Cash.";
      if (axios.isAxiosError(error)) msg = error.response?.data?.message || msg;
      toast.error(msg);
    } finally {
      dialogClose.isProcessing = false;
    }
  };
  dialogClose.show = true;
};

// ===================== EXPORT EXCEL =====================
interface ExportColumn {
  header: string;
  key: string;
  width: number;
  numFmt?: string;
  align?: "left" | "center" | "right";
  wrap?: boolean;
  sum?: boolean;
}

type ExportCell = string | number;

interface ExportThumb {
  base64: string;
  width: number;
  height: number;
}

const EXCEL_RED = "FFB71C1C";
const EXCEL_RED_SOFT = "FFFDECEA";
const EXCEL_BORDER = { style: "thin" as const, color: { argb: "FFBDBDBD" } };

const THUMB_MAX_W = 140; // ukuran tampil gambar di sel (px)
const THUMB_MAX_H = 170;
const SRC_MAX_SIDE = 900; // sisi terpanjang gambar yang disimpan di file Excel (px)
const IMG_COL_WIDTH = 22;
const IMG_ROW_HEIGHT_PT = 132;
const MAX_IMG_COLS = 3; // gambar per nota yang disematkan
const MAX_EMBED_IMAGES = 250; // batas total lampiran per export
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|bmp)$/i;

const txt = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const num = (v: unknown): number => Number(v ?? 0) || 0;

const fmtDate = (v?: string | null): string => {
  if (!v) return "";
  const d = parseISO(v);
  return isNaN(d.getTime()) ? "" : format(d, "dd/MM/yyyy");
};

const buildStyledWorkbook = async (opts: {
  sheetName: string;
  title: string;
  subtitle: string;
  columns: ExportColumn[];
  rows: Record<string, ExportCell>[];
  filename: string;
  groupIds?: number[]; // indeks dokumen per baris: zebra & pemisah per dokumen
  rowImages?: ExportThumb[][]; // gambar per baris, sejajar dengan rows
  imageColCount?: number;
}) => {
  const { sheetName, title, subtitle, columns, rows, filename, groupIds, rowImages } = opts;
  const imageColCount = opts.imageColCount ?? 0;
  const textCols = columns.length;
  const totalCols = textCols + imageColCount;
  const HEADER_ROW = 4;
  const box = {
    top: EXCEL_BORDER,
    left: EXCEL_BORDER,
    bottom: EXCEL_BORDER,
    right: EXCEL_BORDER,
  };

  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet(sheetName, {
    views: [{ state: "frozen", ySplit: HEADER_ROW }],
  });
  ws.columns = [
    ...columns.map((c) => ({ key: c.key, width: c.width })),
    ...Array.from({ length: imageColCount }, (_, i) => ({ key: `img${i}`, width: IMG_COL_WIDTH })),
  ];

  // Judul & periode
  ws.mergeCells(1, 1, 1, totalCols);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { bold: true, size: 14, color: { argb: EXCEL_RED } };
  titleCell.alignment = { vertical: "middle", horizontal: "left" };
  ws.getRow(1).height = 24;

  ws.mergeCells(2, 1, 2, totalCols);
  const subtitleCell = ws.getCell(2, 1);
  subtitleCell.value = subtitle;
  subtitleCell.font = { italic: true, size: 10, color: { argb: "FF616161" } };

  // Header kolom
  const headerTitles = [
    ...columns.map((c) => c.header),
    ...Array.from({ length: imageColCount }, (_, i) => `Nota ${i + 1}`),
  ];
  const headerRow = ws.getRow(HEADER_ROW);
  headerRow.height = 24;
  headerTitles.forEach((text, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = text;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL_RED } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = box;
  });

  // Data
  rows.forEach((r, idx) => {
    const rowNum = HEADER_ROW + 1 + idx;
    const row = ws.getRow(rowNum);
    const group = groupIds ? groupIds[idx] : idx;
    const isGroupStart = groupIds !== undefined && idx > 0 && groupIds[idx] !== groupIds[idx - 1];
    const imgs = rowImages?.[idx] ?? [];
    const border = {
      ...box,
      top: isGroupStart ? { style: "thin" as const, color: { argb: EXCEL_RED } } : EXCEL_BORDER,
    };

    if (imgs.length > 0) row.height = IMG_ROW_HEIGHT_PT;

    for (let i = 0; i < totalCols; i++) {
      const cell = row.getCell(i + 1);
      const c = i < textCols ? columns[i] : undefined;
      if (c) {
        cell.value = r[c.key];
        if (c.numFmt) cell.numFmt = c.numFmt;
        cell.alignment = {
          vertical: "middle",
          horizontal: c.align ?? (typeof r[c.key] === "number" ? "right" : "left"),
          wrapText: c.wrap ?? false,
        };
      } else {
        cell.alignment = { vertical: "middle", horizontal: "center" };
      }
      cell.border = border;
      if (group % 2 === 1) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFAFAFA" } };
      }
    }

    imgs.forEach((img, k) => {
      const imageId = workbook.addImage({ base64: img.base64, extension: "jpeg" });
      ws.addImage(imageId, {
        tl: { col: textCols + k + 0.08, row: rowNum - 1 + 0.06 },
        ext: { width: img.width, height: img.height },
      });
    });
  });

  // Baris total (hanya kolom bertanda sum)
  const firstSum = columns.findIndex((c) => c.sum);
  if (firstSum >= 0) {
    const totalRowNum = HEADER_ROW + 1 + rows.length;
    const totalRow = ws.getRow(totalRowNum);
    for (let i = 0; i < totalCols; i++) {
      const cell = totalRow.getCell(i + 1);
      const c = i < textCols ? columns[i] : undefined;
      if (c?.sum) {
        cell.value = rows.reduce((acc, r) => acc + Number(r[c.key] ?? 0), 0);
        if (c.numFmt) cell.numFmt = c.numFmt;
        cell.alignment = { vertical: "middle", horizontal: "right" };
      }
      cell.font = { bold: true, color: { argb: EXCEL_RED } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL_RED_SOFT } };
      cell.border = { ...box, top: { style: "medium", color: { argb: EXCEL_RED } } };
    }
    if (firstSum > 0) {
      ws.mergeCells(totalRowNum, 1, totalRowNum, firstSum);
      const label = ws.getCell(totalRowNum, 1);
      label.value = "TOTAL";
      label.alignment = { vertical: "middle", horizontal: "right" };
    }
  }

  ws.autoFilter = {
    from: { row: HEADER_ROW, column: 1 },
    to: { row: HEADER_ROW, column: textCols },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};

// Ambil gambar nota dari server, perkecil, kembalikan sebagai JPEG base64.
// null = bukan gambar (mis. PDF) atau gagal diunduh.
const fetchNotaThumb = async (fileName: string): Promise<ExportThumb | null> => {
  const clean = fileName.trim();
  if (!IMAGE_EXT.test(clean)) return null;

  try {
    const res = await axios.get<Blob>(
      `${getApiBaseUrl()}/uploads/pettycash/${encodeURIComponent(clean)}`,
      { responseType: "blob", timeout: 60000 }
    );
    const bitmap = await createImageBitmap(res.data);

    const scale = Math.min(1, SRC_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.fillStyle = "#ffffff"; // PNG transparan jadi latar putih
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();

    const fit = Math.min(THUMB_MAX_W / w, THUMB_MAX_H / h);
    return {
      base64: canvas.toDataURL("image/jpeg", 0.75),
      width: Math.max(1, Math.round(w * fit)),
      height: Math.max(1, Math.round(h * fit)),
    };
  } catch {
    return null;
  }
};

// Jalankan fn untuk tiap item dengan maksimal `limit` proses bersamaan
const mapWithConcurrency = async <T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
  onProgress?: (done: number) => void
): Promise<R[]> => {
  const results = new Array<R>(items.length);
  let next = 0;
  let done = 0;

  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
      done += 1;
      onProgress?.(done);
    }
  };

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
};

const exportData = async (type: "header" | "detail" | "detail-image") => {
  const cabangLabel =
    cabangList.value.find((c) => c.kode === filters.cabang)?.nama ?? filters.cabang;
  const periode = `Periode : ${fmtDate(filters.startDate)} s/d ${fmtDate(
    filters.endDate
  )}   |   Cabang : ${cabangLabel}`;

  // === EXPORT HEADER (dari data yang tampil di halaman) ===
  if (type === "header") {
    if (masterData.value.length === 0) {
      toast.warning("Tidak ada data untuk diexport.");
      return;
    }

    try {
      const columns: ExportColumn[] = [
        { header: "No. Pengajuan / Dokumen", key: "nomor", width: 26 },
        { header: "Tgl Pengajuan", key: "tanggal", width: 14, align: "center" },
        { header: "Cabang", key: "cabang", width: 28 },
        { header: "Jml Nota", key: "jumlahNota", width: 10, numFmt: "#,##0", sum: true },
        { header: "Keterangan Klaim", key: "keterangan", width: 44, wrap: true },
        { header: "Modal PC", key: "modal", width: 16, numFmt: "#,##0" },
        { header: "Total Terpakai", key: "terpakai", width: 16, numFmt: "#,##0", sum: true },
        { header: "Sisa Saldo", key: "saldo", width: 16, numFmt: "#,##0" },
        { header: "Nilai Klaim (Masuk)", key: "receive", width: 18, numFmt: "#,##0", sum: true },
        { header: "Status", key: "status", width: 24 },
        { header: "Ref Transfer", key: "refTransfer", width: 22 },
        { header: "No. Bukti Terima", key: "bkm", width: 22 },
        { header: "User", key: "user", width: 12, align: "center" },
      ];

      const rows = masterData.value.map((item) => ({
        nomor: item.nomor_utama,
        tanggal: fmtDate(item.tanggal),
        cabang: `${item.cabang} - ${item.namaCabang}`,
        jumlahNota: num(item.jumlah_nota),
        keterangan: txt(item.keterangan),
        modal: num(item.modal),
        terpakai: num(item.terpakai),
        saldo: num(item.saldo),
        receive: item.receive_nominal ? num(item.receive_nominal) : "",
        status: getStatusText(item.status),
        refTransfer: item.status === "ON_TRANSFER" ? txt(item.pck_pth_nomor) : "",
        bkm: item.status === "RECEIVED" ? txt(item.bkm_nomor) : "",
        user: item.userCreate,
      }));

      await buildStyledWorkbook({
        sheetName: "Petty Cash Header",
        title: "MONITORING PETTY CASH STORE",
        subtitle: periode,
        columns,
        rows,
        filename: `Export_PettyCash_Header_${filters.startDate}_${filters.endDate}.xlsx`,
      });
      toast.success(`File Header berhasil dibuat (${rows.length} dokumen).`);
    } catch (error) {
      console.error(error);
      toast.error("Gagal membuat file Excel.");
    }
    return;
  }

  // === EXPORT DETAIL (server; opsional dengan gambar nota) ===
  const withImages = type === "detail-image";
  const loadingToastId = toast.info("Mengambil data detail dari server...", { timeout: false });

  try {
    const response = await api.get<PettyCashExportLine[]>("/petty-cash/export-details", {
      params: filters,
      timeout: 180000,
    });
    const lines = response.data;

    if (lines.length === 0) {
      toast.warning("Tidak ada data detail untuk diexport pada filter ini.");
      return;
    }

    const filesPerLine = lines.map((l) =>
      l.pcd_file
        ? l.pcd_file
            .split(",")
            .map((f) => f.trim())
            .filter(Boolean)
        : []
    );

    // --- Gambar nota (opsional) ---
    let rowImages: ExportThumb[][] | undefined;
    let imageColCount = 0;
    let totalFiles = 0;
    let embedded = 0;

    if (withImages) {
      totalFiles = filesPerLine.reduce((n, f) => n + f.length, 0);
      if (totalFiles > MAX_EMBED_IMAGES) {
        toast.warning(
          `Ada ${totalFiles} lampiran nota, melebihi batas ${MAX_EMBED_IMAGES} untuk disematkan. ` +
            "Persempit periode/cabang, atau pakai Export Detail Nota tanpa gambar."
        );
        return;
      }

      imageColCount = Math.min(
        MAX_IMG_COLS,
        filesPerLine.reduce((m, f) => Math.max(m, f.length), 0)
      );

      const jobs: { lineIdx: number; file: string }[] = [];
      filesPerLine.forEach((files, lineIdx) => {
        files.slice(0, imageColCount).forEach((file) => jobs.push({ lineIdx, file }));
      });

      const thumbs = await mapWithConcurrency(
        jobs,
        4,
        (job) => fetchNotaThumb(job.file),
        (done) =>
          toast.update(loadingToastId, {
            content: `Mengambil gambar nota ${done}/${jobs.length}...`,
          })
      );

      const imgs: ExportThumb[][] = lines.map(() => []);
      thumbs.forEach((thumb, i) => {
        if (thumb) {
          imgs[jobs[i].lineIdx].push(thumb);
          embedded += 1;
        }
      });
      rowImages = imgs;
    }

    // --- Susun baris: kolom dokumen hanya di baris pertama tiap dokumen ---
    let prevNomor = "";
    let groupNo = -1;
    const groupIds: number[] = [];

    const rows = lines.map((l, i) => {
      const isFirst = l.nomor_utama !== prevNomor;
      if (isFirst) {
        groupNo += 1;
        prevNomor = l.nomor_utama;
      }
      groupIds.push(groupNo);

      return {
        nomor: isFirst ? l.nomor_utama : "",
        tanggal: isFirst ? fmtDate(l.tanggal) : "",
        cabang: isFirst ? `${l.cabang} - ${l.namaCabang}` : "",
        user: isFirst ? l.userCreate : "",
        status: isFirst ? getStatusText(l.status) : "",
        keteranganKlaim: isFirst ? txt(l.keterangan) : "",
        totalTerpakai: isFirst ? num(l.terpakai) : "",
        pcv: txt(l.pcd_pcv),
        tglNota: fmtDate(l.pcd_tanggal),
        noNota: l.pc_nomor,
        kategori: l.pcd_kategori,
        keteranganNota: txt(l.pcd_keterangan),
        resi: txt(l.pcd_no_transaksi),
        referensi: l.pcd_ref_nomor ? `${refJenisLabel(l.pcd_ref_jenis)}: ${l.pcd_ref_nomor}` : "",
        nominal: num(l.pcd_nominal),
        files: filesPerLine[i].join(", "),
      };
    });

    const columns: ExportColumn[] = [
      { header: "No. Pengajuan / Dokumen", key: "nomor", width: 26 },
      { header: "Tgl Pengajuan", key: "tanggal", width: 14, align: "center" },
      { header: "Cabang", key: "cabang", width: 28 },
      { header: "User", key: "user", width: 12, align: "center" },
      { header: "Status", key: "status", width: 24 },
      { header: "Keterangan Klaim", key: "keteranganKlaim", width: 40, wrap: true },
      {
        header: "Total Terpakai",
        key: "totalTerpakai",
        width: 16,
        numFmt: "#,##0",
        align: "right",
      },
      { header: "PCV", key: "pcv", width: 8, align: "center" },
      { header: "Tgl Nota", key: "tglNota", width: 12, align: "center" },
      { header: "No. Nota (PC)", key: "noNota", width: 22 },
      { header: "Kategori", key: "kategori", width: 28 },
      { header: "Keterangan Nota", key: "keteranganNota", width: 36, wrap: true },
      { header: "No. Resi / Transaksi", key: "resi", width: 22 },
      { header: "Referensi", key: "referensi", width: 28 },
      { header: "Nominal", key: "nominal", width: 16, numFmt: "#,##0", sum: true },
      { header: "File Nota", key: "files", width: 30, wrap: true },
    ];

    await buildStyledWorkbook({
      sheetName: "Petty Cash Detail",
      title: "DETAIL NOTA PETTY CASH STORE",
      subtitle: periode,
      columns,
      rows,
      groupIds,
      rowImages,
      imageColCount,
      filename: `Export_PettyCash_Detail${withImages ? "_Gambar" : ""}_${filters.startDate}_${
        filters.endDate
      }.xlsx`,
    });

    toast.success(
      `File Detail berhasil dibuat (${groupNo + 1} dokumen, ${rows.length} baris nota` +
        `${withImages ? `, ${embedded} gambar` : ""}).`
    );

    if (withImages && totalFiles > embedded) {
      toast.warning(
        `${totalFiles - embedded} lampiran tidak disematkan (PDF, gagal diunduh, atau melebihi ` +
          `${MAX_IMG_COLS} per nota). Nama filenya ada di kolom File Nota.`
      );
    }
  } catch (error) {
    let message = "Gagal mengekspor data detail.";
    if (axios.isAxiosError(error)) message = error.response?.data?.message || message;
    else if (error instanceof Error) message = error.message;
    toast.error(message);
  } finally {
    toast.dismiss(loadingToastId);
  }
};

const showPreview = (fileName: string) => {
  if (!fileName) return;
  const cleanFileName = fileName.trim();
  const apiBaseUrl = getApiBaseUrl().replace(/\/$/, "");
  const fileUrl = `${apiBaseUrl}/uploads/pettycash/${cleanFileName}`;
  const isPdf = cleanFileName.toLowerCase().endsWith(".pdf");

  if (isPdf) {
    window.open(fileUrl, "_blank");
  } else {
    previewImageSrc.value = fileUrl;
    dialogPreview.value = true;
  }
};

const handleRowClick = (_event: MouseEvent, { item }: { item: PettyCashItem }) => {
  selected.value = [item];
};

// 3. Ubah openReceiveDialog: cabang logic
const openReceiveDialog = () => {
  if (selected.value.length !== 1) return;
  const item = selected.value[0];

  if (item.status !== "ON_TRANSFER" || !item.pck_nomor) {
    return toast.warning("Hanya dokumen yang berstatus ON TRANSFER yang bisa diterima.");
  }

  // [BARU] Kalau BKK Finance sudah diinput, tinggal konfirmasi 1 klik
  if (item.pck_bkk_nomor) {
    dialogQuickReceive.pck_nomor = item.pck_nomor;
    dialogQuickReceive.bkk_nomor = item.pck_bkk_nomor;
    dialogQuickReceive.nominal = item.terpakai;
    dialogQuickReceive.show = true;
    return;
  }

  // Fallback: BKK belum ada, isi manual seperti sebelumnya
  dialogReceive.pck_nomor = item.pck_nomor;
  dialogReceive.tanggal = format(new Date(), "yyyy-MM-dd");
  dialogReceive.nominal = item.terpakai;
  dialogReceive.bbk_finance = item.pck_bbk_finance || "";
  dialogReceive.show = true;
};

// [BARU] Proses quick-receive
const processQuickReceive = async () => {
  dialogQuickReceive.isProcessing = true;
  try {
    const response = await api.put(
      `/petty-cash/receive-klaim/${dialogQuickReceive.pck_nomor}`,
      {} // body kosong — backend ambil otomatis dari pck_bkk_nomor & pck_total
    );
    toast.success(response.data.message);
    dialogQuickReceive.show = false;
    selected.value = [];
    fetchMasterData();
  } catch (error: unknown) {
    const err = error as { response?: { data?: { message?: string } } };
    toast.error(err.response?.data?.message || "Gagal memproses penerimaan dana.");
  } finally {
    dialogQuickReceive.isProcessing = false;
  }
};

const processReceive = async () => {
  if (!dialogReceive.nominal || dialogReceive.nominal <= 0) {
    return toast.error("Nominal asli yang diterima harus lebih dari 0.");
  }

  dialogReceive.isProcessing = true;
  try {
    const payload = {
      tanggal: dialogReceive.tanggal,
      nominal: dialogReceive.nominal,
      bbk_finance: dialogReceive.bbk_finance,
    };

    const response = await api.put(`/petty-cash/receive-klaim/${dialogReceive.pck_nomor}`, payload);

    toast.success(response.data.message);
    dialogReceive.show = false;
    selected.value = [];
    fetchMasterData();
  } catch (error: unknown) {
    const err = error as { response?: { data?: { message?: string } } };
    toast.error(err.response?.data?.message || "Gagal memproses penerimaan dana.");
  } finally {
    dialogReceive.isProcessing = false;
  }
};

const getStatusColor = (status: string) => {
  switch (status) {
    case "DRAFT":
      return "blue-grey";
    case "SUBMITTED":
      return "warning";
    case "ACC":
      return "info";
    case "APPROVED":
      return "indigo-darken-2";
    case "ON_TRANSFER":
      return "orange-darken-2";
    case "RECEIVED":
      return "success";
    case "REJECTED":
      return "error";
    case "CLOSED":
      return "black";
    default:
      return "grey";
  }
};

const getStatusText = (status: string) => {
  switch (status) {
    case "DRAFT":
      return "Draft / Belum Diajukan";
    case "SUBMITTED":
      return "Menunggu ACC SPV";
    case "ACC":
      return "Menunggu Proses Finance";
    case "APPROVED":
      return "Proses Transfer";
    case "ON_TRANSFER":
      return "Dalam Transfer";
    case "RECEIVED":
      return "Dana Cair";
    case "REJECTED":
      return "Ditolak / Revisi";
    case "CLOSED":
      return "Selesai / Ditutup";
    default:
      return status;
  }
};

const getStepDate = (status: string, item: PettyCashItem | null) => {
  if (!item) return "";
  let dateVal = null;

  switch (status) {
    case "DRAFT":
      dateVal = item.date_draft;
      break;
    case "SUBMITTED":
      dateVal = item.date_submitted;
      break;
    case "ACC":
      dateVal = item.date_acc;
      break;
    case "APPROVED":
      dateVal = item.date_approved;
      break;
    case "ON_TRANSFER":
      dateVal = item.date_transfer;
      break;
    case "RECEIVED":
      dateVal = item.date_received;
      break;
  }

  if (!dateVal) return "";
  return format(new Date(dateVal), "dd MMM yyyy, HH:mm");
};

onMounted(() => {
  fetchCabangList();
  fetchMasterData();
});
</script>

<template>
  <PageLayout title="Monitoring Petty Cash Store" :menu-id="MENU_ID" icon="mdi-wallet-outline">
    <template #header-actions>
      <v-btn
        v-if="authStore.can(MENU_ID, 'insert')"
        size="small"
        variant="flat"
        class="btn-primary-red"
        prepend-icon="mdi-plus"
        @click="handleNew"
        >Baru</v-btn
      >
      <v-btn
        v-if="authStore.can(MENU_ID, 'edit')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        prepend-icon="mdi-pencil"
        :disabled="selected.length !== 1"
        @click="handleEdit"
        >Edit</v-btn
      >
      <v-btn
        v-if="authStore.can(MENU_ID, 'delete')"
        size="small"
        color="error"
        prepend-icon="mdi-delete"
        :disabled="selected.length !== 1"
        @click="handleDelete"
        >Hapus</v-btn
      >

      <v-btn
        v-if="isAdmin"
        size="small"
        color="black"
        prepend-icon="mdi-lock-check"
        :disabled="selected.length !== 1 || selected[0].status === 'CLOSED'"
        @click="handleClose"
      >
        Tutup PC
      </v-btn>

      <v-btn
        v-if="authStore.can(MENU_ID, 'insert')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        prepend-icon="mdi-file-send"
        to="/petty-cash/pengajuan"
      >
        Form Pengajuan Klaim
      </v-btn>

      <v-btn
        v-if="authStore.can(MENU_ID, 'edit')"
        size="small"
        color="success"
        prepend-icon="mdi-cash-check"
        :disabled="selected.length !== 1 || selected[0].status !== 'ON_TRANSFER'"
        @click="openReceiveDialog"
      >
        Terima Dana
      </v-btn>

      <v-btn
        v-if="authStore.can(MENU_ID, 'view')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        prepend-icon="mdi-map-marker-path"
        :disabled="selected.length !== 1"
        @click="openTracking"
      >
        Lacak Proses
      </v-btn>

      <v-menu>
        <template v-slot:activator="{ props }">
          <v-btn
            v-bind="props"
            size="small"
            variant="tonal"
            class="btn-header-action"
            prepend-icon="mdi-file-excel"
            append-icon="mdi-menu-down"
            :disabled="masterData.length === 0"
          >
            Export
          </v-btn>
        </template>
        <v-list density="compact">
          <v-list-item prepend-icon="mdi-table" @click="exportData('header')">
            <v-list-item-title>Export Header</v-list-item-title>
          </v-list-item>
          <v-list-item prepend-icon="mdi-table-large" @click="exportData('detail')">
            <v-list-item-title>Export Detail Nota</v-list-item-title>
          </v-list-item>
          <v-list-item prepend-icon="mdi-image-multiple" @click="exportData('detail-image')">
            <v-list-item-title>Export Detail + Gambar Nota</v-list-item-title>
            <v-list-item-subtitle>Lebih lambat, maks. 250 lampiran</v-list-item-subtitle>
          </v-list-item>
        </v-list>
      </v-menu>
    </template>

    <div class="browse-content">
      <div class="filter-section">
        <v-label>Periode:</v-label>
        <v-text-field
          v-model="filters.startDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          style="max-width: 150px"
          @change="fetchMasterData"
        />
        <v-label class="mx-2">s/d</v-label>
        <v-text-field
          v-model="filters.endDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          style="max-width: 150px"
          @change="fetchMasterData"
        />

        <template v-if="isKdc">
          <v-label class="ms-4">Cabang:</v-label>
          <v-select
            v-model="filters.cabang"
            :items="cabangList"
            item-title="nama"
            item-value="kode"
            density="compact"
            hide-details
            variant="outlined"
            style="max-width: 220px"
            class="ms-2"
            @update:model-value="fetchMasterData"
          />
        </template>

        <v-spacer />
        <v-btn
          @click="fetchMasterData"
          icon="mdi-refresh"
          variant="text"
          size="small"
          :loading="loading"
        />
      </div>

      <div class="table-container">
        <AppDataTable
          v-model="selected"
          v-model:expanded="expanded"
          :headers="headers"
          :items="masterData"
          :loading="loading"
          item-value="nomor_utama"
          density="compact"
          class="desktop-table custom-highlight-table"
          show-select
          show-expand
          single-select
          return-object
          @click:row="handleRowClick"
          @update:expanded="loadDetails"
        >
          <template #[`item.nomor_utama`]="{ item }">
            <div v-if="item.pck_nomor">
              <span class="text-primary font-weight-bold">{{ item.pck_nomor }}</span>
            </div>
            <span v-else class="text-grey-darken-3 font-weight-bold">{{ item.nomor_utama }}</span>
          </template>

          <template #[`item.tanggal`]="{ item }">
            {{ format(parseISO(item.tanggal), "dd/MM/yyyy") }}
          </template>

          <template #[`item.cabang`]="{ item }">
            <b>{{ item.cabang }}</b> - {{ item.namaCabang }}
          </template>

          <template #[`item.modal`]="{ item }">
            <span class="font-weight-bold">{{ formatRupiah(item.modal) }}</span>
          </template>

          <template #[`item.terpakai`]="{ item }">
            <span class="text-error font-weight-medium">{{ formatRupiah(item.terpakai) }}</span>
          </template>

          <template #[`item.receive_nominal`]="{ item }">
            <span v-if="item.receive_nominal" class="text-teal-darken-3 font-weight-bold">
              {{ formatRupiah(item.receive_nominal) }}
            </span>
            <span v-else class="text-grey-lighten-1">-</span>
          </template>

          <template #[`item.saldo`]="{ item }">
            <span class="text-success font-weight-bold">{{ formatRupiah(item.saldo) }}</span>
          </template>

          <template #[`item.status`]="{ item }">
            <v-chip
              size="small"
              variant="flat"
              class="font-weight-bold"
              :color="getStatusColor(item.status)"
            >
              <v-icon start size="small" v-if="item.status === 'SUBMITTED'">mdi-clock-fast</v-icon>
              <v-icon start size="small" v-if="item.status === 'CLOSED'">mdi-lock-check</v-icon>
              {{ getStatusText(item.status) }}
            </v-chip>

            <div
              v-if="item.pck_pth_nomor && item.status === 'ON_TRANSFER'"
              class="text-orange-darken-3 mt-1 d-flex flex-column align-center justify-center font-weight-bold"
              style="font-size: 10px !important; line-height: 1.2"
            >
              <div style="font-size: 8px" class="text-grey-darken-1">Ref Transfer:</div>
              <div class="d-flex align-center">
                <v-icon size="x-small" class="mr-1">mdi-bank-transfer</v-icon>
                {{ item.pck_pth_nomor }}
              </div>
            </div>

            <div
              v-if="item.bkm_nomor && item.status === 'RECEIVED'"
              class="text-teal-darken-3 mt-1 d-flex flex-column align-center justify-center font-weight-bold"
              style="font-size: 10px !important; line-height: 1.2"
            >
              <div style="font-size: 8px" class="text-grey-darken-1">No. Bukti Terima:</div>
              <div class="d-flex align-center">
                <v-icon size="x-small" class="mr-1">mdi-check-decagram</v-icon>
                {{ item.bkm_nomor }}
              </div>
            </div>
          </template>

          <template #[`item.jumlah_nota`]="{ item }">
            <v-chip size="x-small" color="grey-darken-2" variant="tonal">
              {{ item.jumlah_nota }} Nota
            </v-chip>
          </template>

          <template #expanded-row="{ columns, item }">
            <tr>
              <td :colspan="columns.length" class="pa-0">
                <div class="pa-3 bg-grey-lighten-4 border-b">
                  <div v-if="loadingDetails.has(item.nomor_utama)" class="text-center pa-2">
                    <v-progress-circular
                      indeterminate
                      size="24"
                      color="primary"
                    ></v-progress-circular>
                    <span class="ml-2 text-caption">Memuat rincian nota...</span>
                  </div>

                  <div
                    v-else-if="details[item.nomor_utama] && details[item.nomor_utama].length > 0"
                    class="detail-wrapper"
                  >
                    <table class="w-100 detail-table bg-white">
                      <thead>
                        <tr>
                          <th width="60" class="text-center">PCV</th>
                          <th width="100">TANGGAL</th>
                          <th width="140">NO. NOTA (PC)</th>
                          <th width="200">KATEGORI</th>
                          <th>KETERANGAN</th>
                          <th width="190">RESI / REFERENSI</th>
                          <th width="120" class="text-right">NOMINAL</th>
                          <th width="80" class="text-center">NOTA</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="(d, idx) in details[item.nomor_utama]" :key="idx">
                          <td class="text-center font-weight-bold text-grey-darken-2">
                            {{ d.pcd_pcv }}
                          </td>
                          <td>{{ format(parseISO(d.pcd_tanggal), "dd/MM/yyyy") }}</td>
                          <td class="font-weight-bold text-primary">{{ d.pc_nomor }}</td>
                          <td class="text-caption font-weight-bold">{{ d.pcd_kategori }}</td>
                          <td class="text-caption">{{ d.pcd_keterangan }}</td>
                          <td class="text-caption">
                            <div v-if="d.pcd_no_transaksi">{{ d.pcd_no_transaksi }}</div>
                            <div v-if="d.pcd_ref_nomor" class="ref-tag">
                              {{ refJenisLabel(d.pcd_ref_jenis) }}:
                            </div>
                            <span
                              v-if="!d.pcd_no_transaksi && !d.pcd_ref_nomor"
                              class="text-grey-lighten-1"
                              >-</span
                            >
                          </td>
                          <td class="text-right font-weight-bold text-error">
                            {{ formatRupiah(d.pcd_nominal) }}
                          </td>
                          <td class="text-center">
                            <div
                              v-if="d.pcd_file"
                              class="d-flex align-center justify-center flex-wrap"
                              style="gap: 4px"
                            >
                              <template v-for="(fName, fIdx) in d.pcd_file.split(',')" :key="fIdx">
                                <v-btn
                                  icon
                                  size="x-small"
                                  color="info"
                                  variant="tonal"
                                  :title="'Lihat Preview Nota ' + (Number(fIdx) + 1)"
                                  @click="showPreview(fName)"
                                >
                                  <v-icon size="small">{{
                                    fName.toLowerCase().endsWith(".pdf")
                                      ? "mdi-file-pdf-box"
                                      : "mdi-eye"
                                  }}</v-icon>
                                </v-btn>
                              </template>
                            </div>
                            <span v-else class="text-grey-lighten-1">-</span>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <div v-else class="text-center text-caption text-grey pa-2">
                    Belum ada rincian nota yang diinput.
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
        <v-card-text class="pa-5 text-body-1">{{ dialogConfirm.text }}</v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn text @click="dialogConfirm.show = false">Batal</v-btn>
          <v-btn
            color="error"
            variant="tonal"
            @click="
              dialogConfirm.onConfirm();
              dialogConfirm.show = false;
            "
            >Ya, Hapus</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="dialogClose.show" max-width="450px" persistent>
      <v-card class="rounded-lg dlg-red">
        <v-card-title class="text-subtitle-1 font-weight-bold">
          <v-icon start>mdi-lock-check</v-icon> {{ dialogClose.title }}
        </v-card-title>
        <v-card-text class="pa-5 text-body-2">
          {{ dialogClose.text }}
        </v-card-text>
        <v-card-actions class="pa-4 pt-0">
          <v-spacer></v-spacer>
          <v-btn
            variant="text"
            color="grey-darken-1"
            @click="dialogClose.show = false"
            :disabled="dialogClose.isProcessing"
            >Batal</v-btn
          >
          <v-btn
            color="black"
            variant="flat"
            :loading="dialogClose.isProcessing"
            @click="dialogClose.onConfirm()"
            >Tutup Permanen</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="dialogPreview" max-width="850px">
      <v-card class="rounded-lg dlg-red">
        <v-card-title
          class="text-subtitle-1 font-weight-bold d-flex justify-space-between align-center py-2 px-4"
        >
          <div class="d-flex align-center">
            <v-icon size="small" class="me-2">mdi-image-search</v-icon> Preview Nota
          </div>
          <v-btn
            icon="mdi-close"
            variant="text"
            color="white"
            size="small"
            @click="dialogPreview = false"
          ></v-btn>
        </v-card-title>
        <v-card-text
          class="pa-4 bg-grey-lighten-3 text-center d-flex justify-center align-center"
          style="min-height: 400px"
        >
          <img
            :src="previewImageSrc"
            alt="Preview Nota"
            style="
              max-width: 100%;
              max-height: 75vh;
              object-fit: contain;
              border: 1px solid #ccc;
              background: white;
              border-radius: 4px;
              box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
            "
          />
        </v-card-text>
      </v-card>
    </v-dialog>

    <v-dialog v-model="dialogReceive.show" max-width="400px" persistent>
      <v-card class="rounded-lg dlg-red">
        <v-card-title class="text-subtitle-1 font-weight-bold d-flex align-center">
          <v-icon start>mdi-cash-multiple</v-icon> Konfirmasi Terima Dana
        </v-card-title>
        <v-card-text class="pa-5">
          <div class="mb-4 text-body-2">
            Anda akan mengonfirmasi penerimaan dana untuk pengajuan
            <b>{{ dialogReceive.pck_nomor }}</b
            >.
          </div>
          <v-text-field
            v-model="dialogReceive.tanggal"
            type="date"
            label="Tanggal Uang Diterima"
            variant="outlined"
            density="compact"
            class="mb-3"
          />
          <v-text-field
            v-model="dialogReceive.bbk_finance"
            label="No. BBK Finance"
            variant="outlined"
            density="compact"
            class="mb-3"
            placeholder="Contoh: P01-BBK.2026.12345"
          />
          <v-text-field
            v-model.number="dialogReceive.nominal"
            type="number"
            label="Nominal Asli Diterima (Rp)"
            variant="outlined"
            density="compact"
            placeholder="Contoh: 150000"
            hide-details
          />
        </v-card-text>
        <v-card-actions class="pa-4 pt-0">
          <v-spacer></v-spacer>
          <v-btn
            variant="text"
            color="grey-darken-1"
            @click="dialogReceive.show = false"
            :disabled="dialogReceive.isProcessing"
            >Batal</v-btn
          >
          <v-btn
            color="success"
            variant="flat"
            :loading="dialogReceive.isProcessing"
            @click="processReceive"
            >Terima & Selesai</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 4. Dialog baru di template, letakkan setelah dialogReceive -->
    <v-dialog v-model="dialogQuickReceive.show" max-width="400px" persistent>
      <v-card class="rounded-lg dlg-red">
        <v-card-title class="text-subtitle-1 font-weight-bold d-flex align-center">
          <v-icon start>mdi-cash-check</v-icon> Terima Dana (BKK Sudah Ada)
        </v-card-title>
        <v-card-text class="pa-5 text-body-2">
          Dana untuk klaim <b>{{ dialogQuickReceive.pck_nomor }}</b> sudah diproses Finance dengan
          No. BKK <b>{{ dialogQuickReceive.bkk_nomor }}</b
          >. <br /><br />
          Konfirmasi penerimaan dana sebesar
          <b class="text-success">{{ formatRupiah(dialogQuickReceive.nominal) }}</b
          >?
        </v-card-text>
        <v-card-actions class="pa-4 pt-0">
          <v-spacer></v-spacer>
          <v-btn
            variant="text"
            color="grey-darken-1"
            @click="dialogQuickReceive.show = false"
            :disabled="dialogQuickReceive.isProcessing"
            >Batal</v-btn
          >
          <v-btn
            color="success"
            variant="flat"
            :loading="dialogQuickReceive.isProcessing"
            @click="processQuickReceive"
            >Terima & Selesai</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog
      v-model="dialogTracking.show"
      max-width="1100px"
      transition="dialog-bottom-transition"
    >
      <v-card class="rounded-xl overflow-hidden shadow-lg dlg-red">
        <v-toolbar color="primary" density="compact" class="px-2">
          <v-icon start class="mr-2">mdi-map-marker-path</v-icon>
          <v-toolbar-title class="text-subtitle-1 font-weight-bold"
            >Tracking Pengajuan Klaim</v-toolbar-title
          >
          <v-spacer></v-spacer>
          <v-btn icon="mdi-close" variant="text" @click="dialogTracking.show = false"></v-btn>
        </v-toolbar>
        <v-card-text class="pa-6 bg-grey-lighten-4">
          <div v-if="dialogTracking.item" class="mb-8 text-center tracking-header">
            <div class="text-h5 font-weight-black text-primary mb-1">
              {{ dialogTracking.item.pck_nomor || dialogTracking.item.nomor_utama }}
            </div>
            <div class="text-body-2 text-grey-darken-2">
              Total Klaim:
              <span class="font-weight-bold text-black">{{
                formatRupiah(dialogTracking.item.terpakai)
              }}</span>
            </div>
            <v-alert
              v-if="dialogTracking.item.status === 'REJECTED'"
              type="error"
              variant="tonal"
              density="compact"
              class="mt-4 text-left text-caption mx-auto"
              style="max-width: 600px"
              icon="mdi-alert-circle"
            >
              <b>Ditolak / Butuh Revisi:</b><br />
              {{ dialogTracking.item.keterangan }}
            </v-alert>
          </div>
          <div class="timeline-horizontal-wrapper pb-4">
            <v-timeline
              direction="horizontal"
              line-thickness="3"
              align="start"
              side="end"
              line-color="grey-lighten-2"
            >
              <v-timeline-item
                v-for="(step, index) in trackingSteps"
                :key="index"
                :dot-color="
                  statusOrder[dialogTracking.item?.status || 'DRAFT'] >= statusOrder[step.status]
                    ? step.status === 'DRAFT'
                      ? 'blue-grey'
                      : step.color
                    : 'grey-lighten-2'
                "
                :icon="step.icon"
                :icon-color="
                  statusOrder[dialogTracking.item?.status || 'DRAFT'] >= statusOrder[step.status]
                    ? 'white'
                    : 'grey'
                "
                fill-dot
                size="large"
                class="tracking-item-anim"
                :style="{ animationDelay: `${index * 0.15}s` }"
              >
                <div class="centered-timeline-text mt-3">
                  <div
                    class="font-weight-bold text-subtitle-2 mb-1"
                    :class="
                      statusOrder[dialogTracking.item?.status || 'DRAFT'] >=
                      statusOrder[step.status]
                        ? step.status === 'DRAFT'
                          ? 'text-blue-grey-darken-2'
                          : `text-${step.color}`
                        : 'text-grey-lighten-1'
                    "
                  >
                    {{ step.title }}
                  </div>
                  <div
                    class="text-caption text-grey-darken-1 mb-2"
                    style="line-height: 1.2; min-height: 28px"
                  >
                    {{ step.desc }}
                  </div>
                  <div
                    v-if="
                      statusOrder[dialogTracking.item?.status || 'DRAFT'] >=
                        statusOrder[step.status] && getStepDate(step.status, dialogTracking.item)
                    "
                    class="text-caption font-weight-medium bg-white rounded-pill px-2 py-1 border d-inline-block date-badge"
                    style="font-size: 9px !important"
                  >
                    {{ getStepDate(step.status, dialogTracking.item) }}
                  </div>
                  <div
                    v-if="
                      step.status === 'ON_TRANSFER' &&
                      dialogTracking.item?.status === 'ON_TRANSFER' &&
                      dialogTracking.item?.pck_pth_nomor
                    "
                    class="text-caption text-warning font-weight-bold mt-2 w-100"
                  >
                    <v-icon size="x-small">mdi-bank-transfer</v-icon>
                    {{ dialogTracking.item.pck_pth_nomor }}
                  </div>
                  <div
                    v-if="
                      step.status === 'RECEIVED' &&
                      dialogTracking.item?.status === 'RECEIVED' &&
                      dialogTracking.item?.bkm_nomor
                    "
                    class="text-caption text-success font-weight-bold mt-2 w-100"
                  >
                    <v-icon size="x-small">mdi-check-decagram</v-icon>
                    {{ dialogTracking.item.bkm_nomor }}
                  </div>
                </div>
              </v-timeline-item>
            </v-timeline>
          </div>
        </v-card-text>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
.custom-highlight-table :deep(.v-data-table__tr--selected) {
  background-color: rgba(183, 28, 28, 0.08) !important;
}
.custom-highlight-table :deep(.v-data-table__tr:hover) {
  background-color: rgba(183, 28, 28, 0.04) !important;
  cursor: pointer;
}

.browse-content {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
  display: flex;
  flex-direction: column;
  height: calc(100vh - 110px);
  overflow: hidden;
}

.filter-section {
  padding: 12px;
  display: flex;
  align-items: center;
  gap: 8px;
  border-bottom: 1px solid rgba(183, 28, 28, 0.18);
  background-color: rgba(183, 28, 28, 0.03);
}

.table-container {
  flex-grow: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  margin: 0 12px 12px 12px;
  border: 1px solid rgba(0, 0, 0, 0.12);
  border-radius: 8px;
}

.desktop-table {
  flex-grow: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.desktop-table :deep(.v-table__wrapper) {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overflow-x: auto;
}
.desktop-table :deep(table) {
  width: max-content;
  min-width: 100%;
}
/* Header tabel utama merah (menggantikan header-browse-blue) */
.desktop-table :deep(.v-data-table__th) {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-weight: 700;
  box-shadow: 0 2px 6px rgba(183, 28, 28, 0.35);
}
/* Link nomor yang tadinya biru (text-primary) ikut merah, tidak bergantung variabel tema */
.browse-content :deep(.text-primary) {
  color: #b71c1c !important;
}

.desktop-table :deep(tbody tr:nth-child(even)) {
  background-color: rgba(183, 28, 28, 0.02);
}

/* Footer dan pagination merah (disalin dari SoView) */
.desktop-table :deep(.v-data-table-footer) {
  padding: 8px 16px !important;
  border-top: 2px solid rgba(183, 28, 28, 0.15);
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.03) 0%, transparent 100%);
}
.desktop-table :deep(.v-data-table-footer__items-per-page .v-field) {
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.05);
}
.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon) {
  background-color: rgba(183, 28, 28, 0.06);
  border-radius: 8px !important;
}
.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon .v-icon) {
  color: #b71c1c;
}
.desktop-table :deep(.v-pagination .v-btn--active) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
}
.desktop-table :deep(.v-data-table__th .v-icon),
.desktop-table :deep(.v-data-table__th .v-data-table-header__sort-icon) {
  color: #ffffff !important;
}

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

/* --- STYLING UNTUK TABEL EXPAND --- */
.border-b {
  border-bottom: 1px solid rgba(0, 0, 0, 0.12);
}
.detail-wrapper {
  width: 100%;
  border-radius: 4px;
  overflow-x: auto;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.05);
  border: 1px solid #e0e0e0;
  border-left: 3px solid #b71c1c;
}
.detail-table {
  border-collapse: collapse;
  font-size: 11px;
}
.detail-table thead tr th {
  background: linear-gradient(
    135deg,
    rgba(183, 28, 28, 0.85) 0%,
    rgba(142, 0, 0, 0.85) 100%
  ) !important;
  color: #ffffff !important;
  font-weight: bold;
  padding: 6px 8px;
  text-align: left;
  border-bottom: none !important;
}
.detail-table td {
  padding: 6px 8px;
  border-bottom: 1px solid #eeeeee;
}
.detail-table tbody tr:hover {
  background-color: #fafafa;
}
.ref-tag {
  margin-top: 2px;
  font-weight: 700;
  color: #b71c1c;
}
/* Dialog bertema merah (v-dialog ter-teleport, jadi variabel dipasang di card) */
.dlg-red {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
}
.dlg-red :deep(.v-card-title) {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%);
  color: #ffffff;
}

/* === TRACKING DIALOG === */
.tracking-header {
  animation: fadeInDown 0.5s ease-out forwards;
}

.tracking-item-anim {
  opacity: 0;
  animation: fadeInUp 0.6s forwards cubic-bezier(0.175, 0.885, 0.32, 1.275);
}

.timeline-horizontal-wrapper {
  width: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  -ms-overflow-style: none;
  scrollbar-width: none;
  padding: 8px 32px 16px;
}
.timeline-horizontal-wrapper::-webkit-scrollbar {
  display: none;
}

.timeline-horizontal-wrapper :deep(.v-timeline--horizontal) {
  justify-content: center;
  min-width: unset !important;
  width: 100%;
}

.timeline-horizontal-wrapper :deep(.v-timeline-item) {
  flex: 1 1 0;
  min-width: 0;
  max-width: none;
}

.timeline-horizontal-wrapper :deep(.v-timeline-item__body) {
  width: 100% !important;
  overflow: visible !important;
  padding-inline-start: 0 !important;
  display: flex;
  justify-content: center;
}

.timeline-horizontal-wrapper :deep(.v-timeline-divider) {
  justify-content: center;
}
.timeline-horizontal-wrapper :deep(.v-timeline-divider__dot) {
  transition: transform 0.3s ease, box-shadow 0.3s ease;
}
.timeline-horizontal-wrapper :deep(.v-timeline-divider__dot:hover) {
  transform: scale(1.15);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
}

.timeline-horizontal-wrapper :deep(.v-timeline-divider__dot--has-color) {
  animation: pulseGlow 2s infinite ease-in-out;
}

.centered-timeline-text {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  width: 100%;
  padding: 0 6px;
  box-sizing: border-box;
}

.centered-timeline-text .date-badge {
  animation: popIn 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards;
}

@keyframes fadeInUp {
  from {
    opacity: 0;
    transform: translateY(30px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes fadeInDown {
  from {
    opacity: 0;
    transform: translateY(-20px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes pulseGlow {
  0%,
  100% {
    box-shadow: 0 0 0 0 rgba(99, 102, 241, 0.3);
  }
  50% {
    box-shadow: 0 0 0 8px rgba(99, 102, 241, 0);
  }
}

@keyframes popIn {
  from {
    opacity: 0;
    transform: scale(0.7);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}
</style>
