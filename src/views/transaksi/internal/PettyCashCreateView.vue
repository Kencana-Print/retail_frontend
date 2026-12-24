<script setup lang="ts">
import { ref, reactive, computed, onMounted, onBeforeUnmount, nextTick } from "vue";
import { useRouter, useRoute, onBeforeRouteLeave } from "vue-router";
import { useAuthStore } from "@/stores/authStore";
import { format, parseISO } from "date-fns";
import { useToast } from "vue-toastification";
import PageLayout from "@/components/PageLayout.vue";
import type { AxiosError } from "axios";
import api from "@/services/api";
import { formatRupiah } from "@/utils/formatRupiah";
import axios from "axios";
import InvoiceSearchModal from "@/components/lookup/InvoiceSearchModal.vue";
import MutasiTerimaSearchModal from "@/components/lookup/MutasiTerimaSearchModal.vue";

const router = useRouter();
const route = useRoute();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "58";

interface PettyCashFile {
  fileRaw: File | null;
  fileName: string;
  previewUrl: string;
  isPdf: boolean;
}

type RefJenis = "INVOICE" | "MUTASI_KIRIM" | "MUTASI_TERIMA";

interface PettyCashItem {
  id: number;
  tanggal: string;
  keterangan: string;
  no_transaksi: string;
  ref_jenis: RefJenis | null;
  ref_nomor: string;
  kategori: string;
  nominal: number;
  files: PettyCashFile[];
  showErr: boolean; // error baris baru ditampilkan setelah user mencoba menyimpan
}

interface RowErrors {
  keterangan?: string;
  kategori?: string;
  resi?: string;
  ref?: string;
  nominal?: string;
}

interface RawDetail {
  pcd_tanggal: string;
  pcd_keterangan: string;
  pcd_no_transaksi?: string;
  no_transaksi?: string; // alias dari backend
  pcd_ref_jenis?: string | null;
  pcd_ref_nomor?: string | null;
  pcd_kategori: string;
  pcd_nominal: number;
  pcd_file?: string;
  file?: string; // alias dari backend
}

const isEditMode = ref(false);
const isLoading = ref(true);
const isSaving = ref(false);

const dialogBantuan = ref(false);
const dialogPreview = ref(false);
const previewImageSrc = ref("");

// State Dialog Konfirmasi
const dialogConfirm = reactive({
  show: false,
  title: "",
  text: "",
  onConfirm: () => {},
  onCancel: () => {},
});

const kategoriOptions = [
  "BIAYA POS DAN PENGIRIMAN",
  "BIAYA JAMUAN TAMU",
  "BIAYA PERLENGKAPAN KANTOR/TOKO",
  "BIAYA PERJALANAN DINAS",
  "BIAYA PERBAIKAN DAN PERAWATAN",
  "BIAYA SOSIAL KEMASYARAKATAN",
  "BIAYA KEBERSIHAN DAN RUMAH TANGGA",
  "BIAYA KONSUMSI KANTOR/PANTRY",
];

const infoKategori = [
  {
    jenis: "BIAYA POS DAN PENGIRIMAN",
    ket: "Biaya yang terkait dengan proses pengiriman dokumen dan stok antar store, DC atau pelanggan (di bawah ketentuan 100 pcs yang ditentukan wajib diklaimkan ke customer terkait)",
  },
  {
    jenis: "BIAYA JAMUAN TAMU",
    ket: "Biaya yang terkait dengan jamuan tamu khusus yang datang ke store, misal influencer dan teknisi berdasarkan approval dari STORE MANAGER atau SUPERVISOR",
  },
  {
    jenis: "BIAYA PERLENGKAPAN KANTOR/TOKO",
    ket: "Biaya yang terkait dengan kebutuhan alat tulis kantor dan kebutuhan primer toko yang telah ada persetujuan dari STORE MANAGER atau SUPERVISOR termasuk biaya admin ATM toko, misal : brosur dan alat peraga toko",
  },
  {
    jenis: "BIAYA PERJALANAN DINAS",
    ket: "Biaya yang terkait dengan BBM Karyawan yang ditunjuk melaksanakan tugas khusus berdasarkan approval dari STORE MANAGER atau SUPERVISOR",
  },
  {
    jenis: "BIAYA PERBAIKAN DAN PERAWATAN",
    ket: "Biaya yang terkait dengan proses perbaikan primer terkait alat-alat yang ada di masing-masing store dengan nilai perbaikan maksimal Rp. 200.000, lebih dari ketentuan tersebut maka wajib mengajukan approval ke STORE MANAGER atau SUPERVISOR",
  },
  {
    jenis: "BIAYA SOSIAL KEMASYARAKATAN",
    ket: "Biaya yang terkait dengan hubungan antara toko dengan masyarakat sekitar sesuai dengan ketentuan yang berlaku, misal : Jum'at berkah, iuran warga, dan sumbangan sosial",
  },
  {
    jenis: "BIAYA KEBERSIHAN DAN RUMAH TANGGA",
    ket: "Biaya yang terkait dengan kebutuhan alat-alat kebersihan dan rumah tangga sesuai dengan standard kebersihan yang telah ditentukan oleh DIVISI GENERAL AFFAIR",
  },
  {
    jenis: "BIAYA KONSUMSI KANTOR/PANTRY",
    ket: "Biaya yang terkait dengan kebutuhan konsumsi dapur atau pantry sesuai dengan azas kewajaran",
  },
];

const header = reactive({
  nomor: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  cabang: authStore.user?.cabang || "",
  keterangan: "",
  modal: 0,
});

const items = ref<PettyCashItem[]>([]);
const tableWrapper = ref<HTMLElement | null>(null);

// Total dan saldo diturunkan langsung dari baris, selalu sinkron saat mengetik
const totalTerpakai = computed(() =>
  items.value.reduce((sum, item) => sum + (Number(item.nominal) || 0), 0)
);
const saldoSisa = computed(() => Number(header.modal) - totalTerpakai.value);

const canInsert = computed(() => authStore.can(MENU_ID, "insert"));
const canEdit = computed(() => authStore.can(MENU_ID, "edit"));
const canSave = computed(() => (isEditMode.value ? canEdit.value : canInsert.value));
const pageTitle = computed(() =>
  isEditMode.value ? "Ubah Laporan Petty Cash" : "Buat Laporan Petty Cash"
);

// --- Dirty check: bandingkan isi form sekarang dengan kondisi saat dimuat/terakhir disimpan ---
const savedSnapshot = ref("");
const allowLeave = ref(false); // true setelah simpan berhasil, supaya guard tidak menahan redirect

const buildSnapshot = (): string =>
  JSON.stringify({
    tanggal: header.tanggal,
    keterangan: header.keterangan,
    items: items.value.map((i) => ({
      t: i.tanggal,
      k: i.keterangan,
      n: i.no_transaksi,
      rj: i.ref_jenis,
      rn: i.ref_nomor,
      c: i.kategori,
      v: i.nominal,
      f: i.files.map((f) => (f.fileRaw ? `${f.fileRaw.name}:${f.fileRaw.size}` : f.fileName)),
    })),
  });

const markClean = () => {
  savedSnapshot.value = buildSnapshot();
};

const isDirty = computed(
  () => savedSnapshot.value !== "" && savedSnapshot.value !== buildSnapshot()
);

const showConfirmation = (
  title: string,
  text: string,
  onConfirm: () => void,
  onCancel: () => void = () => {}
) => {
  dialogConfirm.title = title;
  dialogConfirm.text = text;
  dialogConfirm.onConfirm = onConfirm;
  dialogConfirm.onCancel = onCancel;
  dialogConfirm.show = true;
};

const acceptConfirm = () => {
  dialogConfirm.show = false;
  dialogConfirm.onConfirm();
};

const cancelConfirm = () => {
  dialogConfirm.show = false;
  dialogConfirm.onCancel();
};

const fetchCurrentSaldo = async () => {
  // Tentukan modal default berdasarkan cabang
  const defaultModal = header.cabang === "K03" ? 500000 : 1000000;

  try {
    const response = await api.get("/petty-cash-form/saldo");
    // Set saldo yang didapat dari tabel mutasi
    header.modal = response.data.saldo !== null ? Number(response.data.saldo) : defaultModal;
  } catch (error) {
    console.error("Gagal memuat saldo. Menggunakan default.", error);
    header.modal = defaultModal; // Fallback jika terjadi error
  }
};

const addNewRow = () => {
  items.value.push({
    id: Date.now() + Math.random(),
    tanggal: format(new Date(), "yyyy-MM-dd"),
    keterangan: "",
    no_transaksi: "",
    ref_jenis: null,
    ref_nomor: "",
    kategori: "",
    nominal: 0,
    files: [],
    showErr: false,
  });
};

// Object URL hanya dibuat untuk file baru (fileRaw ada); file lama dari server tidak perlu di-revoke
const revokePreview = (f: PettyCashFile) => {
  if (f.fileRaw) URL.revokeObjectURL(f.previewUrl);
};

const removeRow = (id: number) => {
  items.value.find((i) => i.id === id)?.files.forEach(revokePreview);
  items.value = items.value.filter((item) => item.id !== id);
  if (items.value.length === 0) addNewRow();
};

// --- Input nominal terformat (1.000.000), nilai tersimpan tetap angka ---
const formatNominal = (value: number) => value.toLocaleString("id-ID");

const onNominalInput = (event: Event, item: PettyCashItem) => {
  const el = event.target as HTMLInputElement;
  const caret = el.selectionStart ?? el.value.length;
  const digitsBeforeCaret = el.value.slice(0, caret).replace(/\D/g, "").length;

  // Hanya angka, buang nol di depan, batasi 12 digit
  const digits = el.value
    .replace(/\D/g, "")
    .replace(/^0+(?=\d)/, "")
    .slice(0, 12);
  item.nominal = digits ? Number(digits) : 0;

  const formatted = digits ? Number(digits).toLocaleString("id-ID") : "";
  el.value = formatted;

  // Kembalikan posisi kursor setelah titik pemisah ditambahkan/dihapus
  let pos = 0;
  let seen = 0;
  while (pos < formatted.length && seen < digitsBeforeCaret) {
    if (/\d/.test(formatted[pos])) seen++;
    pos++;
  }
  el.setSelectionRange(pos, pos);
};

// --- Alur keyboard: Enter di Nominal pindah ke baris berikutnya / menambah baris baru ---
const focusKeterangan = async (rowIndex: number) => {
  await nextTick();
  const rows = tableWrapper.value?.querySelectorAll<HTMLTableRowElement>("tbody tr[data-row]");
  rows?.[rowIndex]?.querySelector<HTMLInputElement>("[data-field='ket']")?.focus();
};

const onNominalEnter = (index: number) => {
  const isLast = index === items.value.length - 1;
  if (!isLast) {
    void focusKeterangan(index + 1);
    return;
  }
  // Jangan menumpuk baris kosong: baris terakhir harus sudah punya nominal
  if (!(Number(items.value[index].nominal) > 0)) return;
  addNewRow();
  void focusKeterangan(index + 1);
};

// --- Upload nota: foto dikompres di browser sebelum dicek batas ukuran ---
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_IMAGE_SIDE = 1600;

const processingCount = ref(0);
const isProcessingFiles = computed(() => processingCount.value > 0);

// Perkecil sisi terpanjang ke 1600px dan simpan sebagai JPEG. Jika gagal atau hasilnya
// tidak lebih kecil (mis. HEIC yang tidak bisa didecode browser), pakai file asli.
const compressImage = async (file: File): Promise<File> => {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file); // orientasi EXIF ikut diterapkan browser
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }
    ctx.fillStyle = "#ffffff"; // PNG transparan jangan jadi hitam saat jadi JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.8)
    );
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
};

const handleFileChange = async (event: Event, item: PettyCashItem) => {
  const target = event.target as HTMLInputElement;
  const selected = Array.from(target.files ?? []);
  target.value = ""; // reset agar bisa memilih file yang sama lagi
  if (selected.length === 0) return;

  processingCount.value++;
  try {
    for (const original of selected) {
      const isImage = original.type.startsWith("image/");
      if (!isImage && original.type !== "application/pdf") {
        toast.error(`${original.name}: hanya foto atau PDF yang diperbolehkan.`);
        continue;
      }

      const file = await compressImage(original);
      if (file.size > MAX_FILE_BYTES) {
        const mb = (file.size / 1024 / 1024).toFixed(1);
        toast.error(`${original.name} berukuran ${mb} MB. Maksimal 2 MB.`);
        continue;
      }

      item.files.push({
        fileRaw: file,
        fileName: "",
        previewUrl: URL.createObjectURL(file),
        isPdf: file.type === "application/pdf",
      });
    }
  } finally {
    processingCount.value--;
  }
};

const removeFile = (item: PettyCashItem, fileIndex: number) => {
  const [removed] = item.files.splice(fileIndex, 1);
  if (removed) revokePreview(removed);
};

const showPreview = (fileData: PettyCashFile) => {
  if (!fileData.previewUrl) return;

  if (fileData.isPdf) {
    window.open(fileData.previewUrl, "_blank");
  } else {
    previewImageSrc.value = fileData.previewUrl;
    dialogPreview.value = true;
  }
};

// --- Referensi pengiriman (invoice / mutasi kirim) ---
const isPengiriman = (item: PettyCashItem) => item.kategori.toUpperCase().includes("PENGIRIMAN");

const REF_JENIS_LABEL: Record<RefJenis, string> = {
  INVOICE: "Invoice",
  MUTASI_KIRIM: "Mutasi Kirim",
  MUTASI_TERIMA: "Mutasi Terima",
};

const refLabel = (item: PettyCashItem) => {
  if (!item.ref_jenis || !item.ref_nomor) return "";
  return `${REF_JENIS_LABEL[item.ref_jenis]}: ${item.ref_nomor}`;
};

const clearRef = (item: PettyCashItem) => {
  item.ref_jenis = null;
  item.ref_nomor = "";
};

// Lookup referensi: baris yang sedang diisi disimpan di lookupTarget
const lookupTarget = ref<PettyCashItem | null>(null);
const showInvoiceLookup = ref(false);
const showMutasiLookup = ref(false);

const openInvoiceLookup = (item: PettyCashItem) => {
  lookupTarget.value = item;
  showInvoiceLookup.value = true;
};

const openMutasiLookup = (item: PettyCashItem) => {
  lookupTarget.value = item;
  showMutasiLookup.value = true;
};

const closeLookup = () => {
  showInvoiceLookup.value = false;
  showMutasiLookup.value = false;
  lookupTarget.value = null;
};

const onInvoiceSelected = (inv: { Nomor: string }) => {
  const target = lookupTarget.value;
  if (!target) return;
  target.ref_jenis = "INVOICE";
  target.ref_nomor = inv.Nomor;
};

const onMutasiSelected = (mutasi: { nomor: string }) => {
  const target = lookupTarget.value;
  if (!target) return;
  target.ref_jenis = "MUTASI_TERIMA";
  target.ref_nomor = mutasi.nomor;
};

// --- Validasi per baris (ditampilkan inline di sel yang salah) ---
const getRowErrors = (item: PettyCashItem): RowErrors => {
  const errors: RowErrors = {};
  if (!(item.keterangan || "").trim()) errors.keterangan = "Keterangan wajib diisi";
  if (!item.kategori) errors.kategori = "Kategori wajib dipilih";
  if (!(Number(item.nominal) > 0)) errors.nominal = "Nominal harus lebih dari 0";
  if (isPengiriman(item)) {
    if (!(item.no_transaksi || "").trim()) errors.resi = "No Transaksi / Resi wajib diisi";
    if (!item.ref_jenis || !item.ref_nomor) errors.ref = "Pilih invoice atau mutasi terima";
  }
  return errors;
};

// Error hanya tampil untuk baris yang sudah "dicoba simpan", lalu ikut live saat diperbaiki
const rowErrs = computed<RowErrors[]>(() =>
  items.value.map((item) => (item.showErr ? getRowErrors(item) : {}))
);

const focusFirstError = async () => {
  await nextTick();
  const el = tableWrapper.value?.querySelector<HTMLElement>(".cell-error");
  if (!el) return;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.focus({ preventScroll: true });
};

const validateData = (): string | null => {
  if (header.modal <= 0) return "Modal PC harus lebih dari 0.";
  if (items.value.length === 0) return "Minimal harus ada 1 transaksi pengeluaran.";

  const jumlahBermasalah = items.value.filter(
    (item) => Object.keys(getRowErrors(item)).length > 0
  ).length;
  if (jumlahBermasalah > 0) {
    return `${jumlahBermasalah} baris belum lengkap. Periksa isian yang bertanda merah.`;
  }

  if (saldoSisa.value < 0) return "Saldo PC tidak boleh minus! Total pengeluaran melebihi Modal.";
  return null;
};

const handleSaveRequest = () => {
  // =========================================================================
  // [AUTO-GENERATE] Keterangan Umum jika kosong
  // =========================================================================
  if (!header.keterangan || header.keterangan.trim() === "") {
    // Ambil item yang tanggalnya valid
    const validItems = items.value.filter((i) => i.tanggal && i.nominal > 0);

    if (validItems.length > 0) {
      // Ekstrak semua tanggal dan cari yang paling awal (Min) dan akhir (Max)
      const dates = validItems.map((item) => new Date(item.tanggal));
      const minDate = new Date(Math.min(...dates.map((d) => d.getTime())));
      const maxDate = new Date(Math.max(...dates.map((d) => d.getTime())));

      const dStart = minDate.getDate();
      const mStart = minDate.toLocaleString("id-ID", { month: "long" });
      const yStart = minDate.getFullYear();

      const dEnd = maxDate.getDate();
      const mEnd = maxDate.toLocaleString("id-ID", { month: "long" });
      const yEnd = maxDate.getFullYear();

      let periode = "";
      // Logika pembentukan teks agar rapi (Contoh: 1-15 April 2026)
      if (mStart === mEnd && yStart === yEnd) {
        periode =
          dStart === dEnd
            ? `${dStart} ${mStart} ${yStart}`
            : `${dStart}-${dEnd} ${mStart} ${yStart}`;
      } else if (yStart === yEnd) {
        periode = `${dStart} ${mStart} - ${dEnd} ${mEnd} ${yStart}`;
      } else {
        periode = `${dStart} ${mStart} ${yStart} - ${dEnd} ${mEnd} ${yEnd}`;
      }

      // Masukkan hasil generate ke dalam textbox Keterangan
      header.keterangan = `Petty Cash Store ${header.cabang} Periode ${periode}`;
    } else {
      // Fallback kalau tabelnya masih kosong
      header.keterangan = `Petty Cash Store ${header.cabang}`;
    }
  }

  // Tampilkan error di semua baris yang ada
  items.value.forEach((item) => {
    item.showErr = true;
  });

  const errorMsg = validateData();
  if (errorMsg) {
    toast.warning(errorMsg);
    void focusFirstError();
    return;
  }
  showConfirmation(
    "Konfirmasi Simpan",
    "Apakah Anda yakin data laporan Petty Cash sudah benar dan ingin disimpan?",
    executeSave
  );
};

const executeSave = async () => {
  isSaving.value = true;
  try {
    const formData = new FormData();
    // Server menghitung ulang total dari detail; terpakai tetap dikirim demi kompatibilitas
    formData.append("header", JSON.stringify({ ...header, terpakai: totalTerpakai.value }));

    const payloadDetails = items.value.map((item, index) => {
      const existingFiles: string[] = [];

      // Loop semua file dalam array files
      item.files.forEach((f, fIdx) => {
        if (f.fileRaw) {
          // File baru dari harddisk, append dengan index dinamis
          formData.append(`file_${index}_${fIdx}`, f.fileRaw);
        } else if (f.fileName) {
          // File lama (saat Edit), simpan namanya untuk dikirim
          existingFiles.push(f.fileName);
        }
      });

      return {
        index,
        tanggal: item.tanggal,
        pcv: index + 1,
        keterangan: item.keterangan,
        no_transaksi: item.no_transaksi,
        refJenis: isPengiriman(item) ? item.ref_jenis : null,
        refNomor: isPengiriman(item) ? item.ref_nomor : null,
        kategori: item.kategori,
        nominal: item.nominal,
        existingFiles, // Kirim list file lama ke backend
      };
    });

    formData.append("details", JSON.stringify(payloadDetails));
    formData.append("isEditMode", String(isEditMode.value));

    const response = await api.post("/petty-cash-form/save", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });

    toast.success(response.data.message);
    allowLeave.value = true; // simpan sudah berhasil, guard tidak perlu menahan redirect
    router.push("/transaksi/internal/petty-cash");
  } catch (err: unknown) {
    const error = err as AxiosError<{ message: string }>;
    toast.error(error.response?.data?.message || "Gagal menyimpan Laporan.");
  } finally {
    isSaving.value = false;
  }
};

// Konfirmasi keluar ditangani guard di bawah, jadi tombol Batal cukup kembali
const handleTutup = () => {
  router.back();
};

const confirmLeave = (): Promise<boolean> =>
  new Promise((resolve) => {
    showConfirmation(
      "Batalkan Perubahan?",
      "Ada data yang belum disimpan. Yakin ingin keluar dari halaman ini?",
      () => resolve(true),
      () => resolve(false)
    );
  });

// Berlaku untuk semua cara keluar: tombol Batal, klik menu, tombol back browser
onBeforeRouteLeave(async () => {
  if (allowLeave.value || !isDirty.value) return true;
  return await confirmLeave();
});

// Refresh atau tutup tab
const onBeforeUnload = (e: BeforeUnloadEvent) => {
  if (allowLeave.value || !isDirty.value) return;
  e.preventDefault();
};

const getApiBaseUrl = () => {
  const apiUrl = (api.defaults.baseURL || import.meta.env.VITE_API_BASE_URL || "") as string;
  return apiUrl.replace(/\/$/, "");
};

// Load Data dari format String Koma (NOTA-1.jpg,NOTA-2.pdf)
const loadData = async (nomor: string) => {
  isLoading.value = true;
  try {
    const response = await api.get(`/petty-cash-form/${nomor}`);
    const data = response.data;

    // Gunakan fungsi baru yang mempertahankan /api
    const apiBaseUrl = getApiBaseUrl();

    isEditMode.value = true;
    header.nomor = data.header.pc_nomor;
    header.tanggal = format(parseISO(data.header.pc_tanggal), "yyyy-MM-dd");
    header.cabang = data.header.pc_cab;
    header.keterangan = data.header.pc_ket || "";

    // [PERBAIKAN KUNCI]: Proteksi Modal agar tidak minus
    // Jika dari database modalnya 0 atau kosong, paksa tarik dari saldo aktif
    if (data.header.pc_modal && Number(data.header.pc_modal) > 0) {
      header.modal = Number(data.header.pc_modal);
    } else {
      await fetchCurrentSaldo();
    }

    items.value = data.details.map((d: RawDetail) => {
      const filesString = d.pcd_file || d.file || "";
      const filesArray = filesString ? filesString.split(",").map((f) => f.trim()) : [];

      const mappedFiles = filesArray.map((fName: string) => ({
        fileRaw: null,
        fileName: fName,
        previewUrl: `${apiBaseUrl}/uploads/pettycash/${fName}`,
        isPdf: fName.toLowerCase().endsWith(".pdf"),
      }));

      return {
        id: Math.random(),
        tanggal: format(parseISO(d.pcd_tanggal), "yyyy-MM-dd"),
        keterangan: d.pcd_keterangan,
        no_transaksi: d.pcd_no_transaksi || d.no_transaksi || "",
        ref_jenis:
          d.pcd_ref_jenis === "INVOICE" ||
          d.pcd_ref_jenis === "MUTASI_KIRIM" ||
          d.pcd_ref_jenis === "MUTASI_TERIMA"
            ? d.pcd_ref_jenis
            : null,
        ref_nomor: d.pcd_ref_nomor || "",
        kategori: d.pcd_kategori,
        nominal: d.pcd_nominal,
        files: mappedFiles,
        showErr: false,
      };
    });
    markClean();
  } catch (error: unknown) {
    let msg = "Gagal memuat data laporan.";
    if (axios.isAxiosError(error)) {
      msg = error.response?.data?.message || msg;
    }
    toast.error(msg);
    allowLeave.value = true;
    router.push("/transaksi/internal/petty-cash");
  } finally {
    isLoading.value = false;
  }
};

onMounted(async () => {
  window.addEventListener("beforeunload", onBeforeUnload);

  if (route.params.nomor) {
    await loadData(route.params.nomor as string);
  } else {
    // Tarik saldo mutasi sebelum menampilkan form
    await fetchCurrentSaldo();
    addNewRow();
    markClean();
    isLoading.value = false;
  }
});

onBeforeUnmount(() => {
  window.removeEventListener("beforeunload", onBeforeUnload);
  items.value.forEach((item) => item.files.forEach(revokePreview));
});
</script>

<template>
  <PageLayout :title="pageTitle" icon="mdi-wallet-plus" :menu-id="MENU_ID">
    <template #header-actions>
      <v-btn
        v-if="canSave"
        size="small"
        class="btn-primary-red"
        variant="flat"
        prepend-icon="mdi-content-save"
        :loading="isSaving"
        :disabled="isProcessingFiles"
        @click="handleSaveRequest"
        >Simpan</v-btn
      >
      <v-btn
        size="small"
        variant="tonal"
        class="btn-header-action"
        prepend-icon="mdi-close"
        @click="handleTutup"
        >Batal / Tutup</v-btn
      >
    </template>

    <div v-if="isLoading" class="d-flex justify-center align-center h-100">
      <v-progress-circular indeterminate color="#b71c1c"></v-progress-circular>
    </div>

    <div v-else class="form-grid-container">
      <div class="left-column">
        <div class="desktop-form-section header-section">
          <v-text-field
            label="Cabang Toko"
            v-model="header.cabang"
            readonly
            variant="filled"
            density="compact"
            hide-details
          />
          <v-text-field
            label="Tanggal Laporan"
            v-model="header.tanggal"
            type="date"
            variant="outlined"
            density="compact"
            hide-details
          />
          <v-text-field
            label="Nomor Dokumen"
            v-model="header.nomor"
            readonly
            variant="filled"
            density="compact"
            hide-details
            placeholder="Otomatis"
          />
          <v-textarea
            label="Keterangan Umum"
            v-model="header.keterangan"
            variant="outlined"
            density="compact"
            hide-details
            rows="4"
            placeholder="Cth: Reimbursement Oktober..."
          />
        </div>

        <div class="desktop-form-section modal-box">
          <div class="d-flex justify-space-between align-center mb-3">
            <span class="box-label">MODAL PETTY CASH</span>
            <span class="font-weight-bold" title="Saldo berjalan otomatis dari sistem">
              {{ formatRupiah(header.modal) }}
            </span>
          </div>

          <div class="d-flex justify-space-between align-center mb-3">
            <span class="box-label">TOTAL TERPAKAI (-)</span>
            <span class="font-weight-bold text-error">{{ formatRupiah(totalTerpakai) }}</span>
          </div>

          <v-divider class="mb-3"></v-divider>

          <div class="saldo-row" :class="saldoSisa < 0 ? 'saldo-minus' : 'saldo-ok'">
            <span class="saldo-label">SALDO (SISA)</span>
            <span class="saldo-value">{{ formatRupiah(saldoSisa) }}</span>
          </div>
        </div>
      </div>

      <div class="right-column">
        <div class="table-container">
          <div class="table-toolbar">
            <v-btn
              size="small"
              color="primary"
              variant="flat"
              class="text-none"
              prepend-icon="mdi-plus"
              @click="addNewRow"
            >
              Tambah Baris Nota
            </v-btn>
            <span class="toolbar-hint">Enter di kolom Nominal menambah baris baru</span>
            <v-spacer></v-spacer>
            <span class="toolbar-count">Total Baris: {{ items.length }}</span>
          </div>
          <div ref="tableWrapper" class="table-wrapper">
            <table class="w-100 petty-table desktop-table">
              <thead>
                <tr>
                  <th width="40" class="text-center">NO</th>
                  <th width="110">TANGGAL</th>
                  <th>DESCRIPTION</th>
                  <th width="240">
                    <div class="d-flex align-center gap-1">
                      KATEGORI
                      <v-btn
                        icon="mdi-help-circle"
                        size="x-small"
                        variant="text"
                        color="white"
                        title="Lihat Ketentuan Biaya"
                        aria-label="Lihat ketentuan biaya"
                        @click="dialogBantuan = true"
                      />
                    </div>
                  </th>
                  <th width="130" class="text-right">NOMINAL (Rp)</th>
                  <th width="200">UPLOAD NOTA</th>
                  <th width="40" class="text-center">ACT</th>
                </tr>
              </thead>
              <tbody>
                <template v-for="(item, index) in items" :key="item.id">
                  <tr :data-row="index" :class="{ 'has-sub': isPengiriman(item) }">
                    <td class="text-center bg-grey-lighten-4">{{ index + 1 }}</td>
                    <td>
                      <input type="date" v-model="item.tanggal" class="compact-input w-100" />
                    </td>
                    <td>
                      <input
                        type="text"
                        v-model="item.keterangan"
                        data-field="ket"
                        class="compact-input w-100"
                        :class="{ 'cell-error': !!rowErrs[index].keterangan }"
                        placeholder="Ket. pengeluaran..."
                        aria-label="Keterangan pengeluaran"
                      />
                      <div v-if="rowErrs[index].keterangan" class="cell-msg">
                        {{ rowErrs[index].keterangan }}
                      </div>
                    </td>
                    <td>
                      <select
                        v-model="item.kategori"
                        class="compact-input w-100 select-style"
                        :class="{ 'cell-error': !!rowErrs[index].kategori }"
                        title="Pilih Kategori"
                        aria-label="Kategori biaya"
                      >
                        <option value="" disabled>Pilih kategori...</option>
                        <option v-for="kat in kategoriOptions" :key="kat" :value="kat">
                          {{ kat }}
                        </option>
                      </select>
                      <div v-if="rowErrs[index].kategori" class="cell-msg">
                        {{ rowErrs[index].kategori }}
                      </div>
                    </td>
                    <td>
                      <input
                        type="text"
                        inputmode="numeric"
                        :value="item.nominal ? formatNominal(item.nominal) : ''"
                        class="compact-input w-100 text-right font-weight-bold text-error"
                        :class="{ 'cell-error': !!rowErrs[index].nominal }"
                        placeholder="0"
                        aria-label="Nominal"
                        @input="onNominalInput($event, item)"
                        @keydown.enter.prevent="onNominalEnter(index)"
                      />
                      <div v-if="rowErrs[index].nominal" class="cell-msg text-right">
                        {{ rowErrs[index].nominal }}
                      </div>
                    </td>

                    <td class="py-1">
                      <div class="nota-cell">
                        <label class="upload-btn">
                          <v-icon size="14">mdi-paperclip</v-icon>
                          <span>{{ item.files.length ? "Tambah" : "Lampirkan nota" }}</span>
                          <input
                            type="file"
                            multiple
                            accept="image/*,.pdf"
                            class="sr-only"
                            aria-label="Lampirkan file nota"
                            @change="handleFileChange($event, item)"
                          />
                        </label>

                        <div v-for="(f, fIdx) in item.files" :key="f.previewUrl" class="nota-chip">
                          <button
                            type="button"
                            class="nota-thumb"
                            :title="`Lihat nota ${fIdx + 1}`"
                            :aria-label="`Lihat nota ${fIdx + 1}`"
                            @click="showPreview(f)"
                          >
                            <v-icon v-if="f.isPdf" size="16" color="error">mdi-file-pdf-box</v-icon>
                            <img v-else :src="f.previewUrl" alt="" />
                          </button>
                          <button
                            type="button"
                            class="nota-x"
                            :title="`Hapus nota ${fIdx + 1}`"
                            :aria-label="`Hapus nota ${fIdx + 1}`"
                            @click="removeFile(item, fIdx)"
                          >
                            <v-icon size="10">mdi-close</v-icon>
                          </button>
                        </div>
                      </div>
                    </td>

                    <td class="text-center">
                      <v-btn
                        icon="mdi-delete"
                        size="x-small"
                        variant="text"
                        color="error"
                        aria-label="Hapus baris"
                        @click="removeRow(item.id)"
                      ></v-btn>
                    </td>
                  </tr>

                  <!-- Baris lanjutan khusus kategori pengiriman: resi + referensi -->
                  <tr v-if="isPengiriman(item)" class="sub-row">
                    <td class="sub-gutter"></td>
                    <td colspan="6">
                      <div class="sub-grid">
                        <div>
                          <label class="sub-label" :for="`resi-${index}`"
                            >No transaksi / resi</label
                          >
                          <input
                            :id="`resi-${index}`"
                            type="text"
                            v-model="item.no_transaksi"
                            class="compact-input w-100"
                            :class="{ 'cell-error': !!rowErrs[index].resi }"
                            placeholder="Nomor resi atau transaksi"
                          />
                          <div v-if="rowErrs[index].resi" class="cell-msg">
                            {{ rowErrs[index].resi }}
                          </div>
                        </div>

                        <div>
                          <label class="sub-label" :for="`ref-${index}`"
                            >Referensi invoice / mutasi terima</label
                          >
                          <div class="ref-row">
                            <input
                              :id="`ref-${index}`"
                              type="text"
                              :value="refLabel(item)"
                              class="compact-input ref-input"
                              :class="{
                                'ref-empty': !item.ref_nomor,
                                'cell-error': !!rowErrs[index].ref,
                              }"
                              placeholder="Belum dipilih"
                              readonly
                            />
                            <v-btn
                              size="x-small"
                              variant="tonal"
                              color="primary"
                              class="text-none"
                              @click="openInvoiceLookup(item)"
                              >Invoice</v-btn
                            >
                            <v-btn
                              size="x-small"
                              variant="tonal"
                              color="primary"
                              class="text-none"
                              @click="openMutasiLookup(item)"
                              >Mutasi Terima</v-btn
                            >
                            <v-btn
                              v-if="item.ref_nomor"
                              icon="mdi-close"
                              size="x-small"
                              variant="text"
                              color="error"
                              title="Hapus referensi"
                              aria-label="Hapus referensi"
                              @click="clearRef(item)"
                            />
                          </div>
                          <div v-if="rowErrs[index].ref" class="cell-msg">
                            {{ rowErrs[index].ref }}
                          </div>
                        </div>
                      </div>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>

    <v-dialog v-model="dialogConfirm.show" max-width="420px" persistent>
      <v-card class="dlg-red">
        <div class="dlg-head">
          <span>
            <v-icon size="18" class="me-2">mdi-help-circle-outline</v-icon>{{ dialogConfirm.title }}
          </span>
        </div>
        <v-card-text class="pa-5 dlg-text">{{ dialogConfirm.text }}</v-card-text>
        <v-divider></v-divider>
        <v-card-actions class="pa-3">
          <v-spacer></v-spacer>
          <v-btn variant="text" size="small" class="text-none" @click="cancelConfirm">Batal</v-btn>
          <v-btn
            color="primary"
            variant="flat"
            size="small"
            class="px-6 text-none"
            @click="acceptConfirm"
            >Ya, Lanjutkan</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="dialogPreview" max-width="850px">
      <v-card class="dlg-red">
        <div class="dlg-head">
          <span><v-icon size="18" class="me-2">mdi-image-search</v-icon>Preview Nota</span>
          <v-btn
            icon="mdi-close"
            variant="text"
            color="white"
            size="small"
            @click="dialogPreview = false"
          ></v-btn>
        </div>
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

    <v-dialog v-model="dialogBantuan" max-width="900px" scrollable>
      <v-card class="dlg-red">
        <div class="dlg-head">
          <span>JENIS BIAYA DAN KETENTUAN PETTY CASH STORE</span>
          <v-btn
            icon="mdi-close"
            variant="text"
            color="white"
            size="small"
            @click="dialogBantuan = false"
          ></v-btn>
        </div>
        <v-card-text class="pa-0">
          <table class="w-100 help-table">
            <thead>
              <tr>
                <th width="50" class="text-center">NO.</th>
                <th width="250">JENIS BIAYA</th>
                <th>KETERANGAN BIAYA</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(info, index) in infoKategori" :key="index">
                <td class="text-center font-weight-bold">{{ index + 1 }}</td>
                <td class="font-weight-bold">{{ info.jenis }}</td>
                <td>{{ info.ket }}</td>
              </tr>
            </tbody>
          </table>
        </v-card-text>
        <v-card-actions class="pa-3 dlg-foot">
          <v-spacer></v-spacer>
          <v-btn
            color="primary"
            variant="flat"
            size="small"
            class="text-none"
            @click="dialogBantuan = false"
            >Tutup</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <InvoiceSearchModal
      v-if="showInvoiceLookup"
      source="petty-cash"
      @close="closeLookup"
      @invoice-selected="onInvoiceSelected"
    />
    <MutasiTerimaSearchModal
      v-if="showMutasiLookup"
      @close="closeLookup"
      @mutasi-selected="onMutasiSelected"
    />
  </PageLayout>
</template>

<style scoped>
.form-grid-container {
  /* Tema merah lokal: elemen primary di dalam form ikut merah */
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;

  display: grid;
  grid-template-columns: 320px 1fr;
  gap: 16px;
  height: calc(100vh - 120px);
  padding: 12px;
}
.left-column {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.desktop-form-section {
  padding: 16px;
  border: 1px solid rgba(0, 0, 0, 0.12);
  border-radius: 8px;
  background-color: white;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.header-section {
  border-top: 3px solid #b71c1c;
}
.right-column {
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow: hidden;
}
.gap-1 {
  gap: 4px;
}
:deep(.v-label),
:deep(input),
:deep(select),
:deep(textarea) {
  font-size: 11px !important;
}

/* Kartu modal & saldo */
.modal-box {
  background-color: rgba(183, 28, 28, 0.03);
  border: 1px solid rgba(183, 28, 28, 0.2);
}
.box-label {
  font-size: 11px;
  font-weight: 700;
  color: rgba(0, 0, 0, 0.6);
}
.saldo-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px;
  border-radius: 6px;
}
.saldo-label {
  font-size: 11px;
  font-weight: 800;
}
.saldo-value {
  font-size: 14px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
/* Saldo normal sengaja hijau: merah dipakai untuk tema, jadi minus harus tetap menonjol */
.saldo-ok {
  background-color: rgba(46, 125, 50, 0.08);
  color: #2e7d32;
}
.saldo-minus {
  background-color: #b71c1c;
  color: #ffffff;
}

/* Tabel */
.table-container {
  flex-grow: 1;
  border: 1px solid rgba(0, 0, 0, 0.12);
  border-radius: 8px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background-color: white;
}
.table-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px;
  background-color: rgba(183, 28, 28, 0.05);
  border-bottom: 1px solid rgba(183, 28, 28, 0.18);
}
.toolbar-hint {
  font-size: 10px;
  color: rgba(0, 0, 0, 0.55);
}
.toolbar-count {
  font-size: 11px;
  font-weight: 700;
  color: #b71c1c;
}
.table-wrapper {
  overflow-y: auto;
  flex-grow: 1;
}
.petty-table {
  border-collapse: collapse;
  font-size: 11px !important;
}
.petty-table thead {
  position: sticky;
  top: 0;
  z-index: 10;
}
.desktop-table thead tr th {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: bold !important;
  text-transform: uppercase;
  height: 36px !important;
  padding: 6px;
  text-align: left;
  border-bottom: 2px solid #8e0000;
  border-right: 1px solid rgba(255, 255, 255, 0.2);
  white-space: nowrap;
}
.petty-table td {
  padding: 2px 4px;
  border-bottom: 1px solid #e0e0e0;
  border-right: 1px solid #e0e0e0;
  vertical-align: middle;
  height: 32px;
}
.petty-table tbody tr:hover {
  background-color: rgba(183, 28, 28, 0.04);
}

/* Baris lanjutan kategori pengiriman: menyatu dengan baris di atasnya */
.petty-table tr.has-sub td {
  border-bottom: none;
}
.sub-row td {
  padding: 2px 8px 8px;
  background-color: rgba(183, 28, 28, 0.04);
  border-bottom: 1px solid #e0e0e0;
}
.sub-row td.sub-gutter {
  padding: 0;
}
.sub-grid {
  display: grid;
  grid-template-columns: minmax(180px, 1fr) minmax(300px, 2fr);
  gap: 12px;
  align-items: start;
}
.sub-label {
  display: block;
  margin-bottom: 2px;
  font-size: 10px;
  font-weight: 700;
  color: rgba(0, 0, 0, 0.6);
}
/* Di baris lanjutan, input diberi tepi dan latar putih agar terbaca sebagai kolom isian */
.sub-row .compact-input:not(:focus) {
  border-color: #e0e0e0;
  background-color: #ffffff;
}

/* Input */
.compact-input {
  border: 1px solid transparent;
  padding: 4px 6px;
  border-radius: 4px;
  outline: none;
  background-color: transparent;
  transition: all 0.2s;
  font-size: 11px !important;
  height: 24px;
}
.compact-input:hover {
  border-color: #e0e0e0;
  background-color: #fafafa;
}
.compact-input:focus {
  border-color: #b71c1c;
  background-color: #fff;
  box-shadow: 0 0 0 2px rgba(183, 28, 28, 0.12);
}
.select-style {
  appearance: menulist;
  cursor: pointer;
}

/* Upload nota */
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.nota-cell {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.upload-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border: 1px dashed rgba(183, 28, 28, 0.5);
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
  color: #b71c1c;
  cursor: pointer;
}
.upload-btn:hover {
  background-color: rgba(183, 28, 28, 0.06);
}
.upload-btn:focus-within {
  outline: 2px solid rgba(183, 28, 28, 0.4);
  outline-offset: 1px;
}
.nota-chip {
  position: relative;
  width: 28px;
  height: 28px;
}
.nota-thumb {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  overflow: hidden;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  background-color: #fafafa;
  cursor: pointer;
}
.nota-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.nota-x {
  position: absolute;
  top: -5px;
  right: -5px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background-color: #b71c1c;
  color: #ffffff;
  cursor: pointer;
}

/* Referensi invoice / mutasi kirim: merah putus-putus = belum diisi, hijau = sudah */
.ref-row {
  display: flex;
  align-items: center;
  gap: 4px;
}
.ref-row :deep(.v-btn) {
  font-size: 11px;
}
.ref-input {
  flex: 1;
  min-width: 0;
  background-color: rgba(46, 125, 50, 0.06);
  border: 1px solid rgba(46, 125, 50, 0.5) !important;
}
.ref-empty {
  background-color: rgba(183, 28, 28, 0.08);
  border: 1px dashed #b71c1c !important;
}

/* Error validasi inline (harus di bawah .ref-*, agar menang urutan) */
.cell-error {
  border: 1px solid #b71c1c !important;
  background-color: rgba(183, 28, 28, 0.1) !important;
}
.cell-msg {
  margin-top: 2px;
  font-size: 10px;
  font-weight: 600;
  color: #b71c1c;
}

/* Dialog */
.dlg-red {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;

  font-size: 11px;
  border-radius: 12px;
  overflow: hidden;
}
.dlg-red :deep(.v-btn) {
  font-size: 11px;
}
.dlg-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 8px 8px 16px;
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%);
  color: #ffffff;
  font-size: 13px;
  font-weight: 700;
}
.dlg-text {
  font-size: 11px;
  line-height: 1.5;
}
.dlg-foot {
  background-color: rgba(183, 28, 28, 0.03);
  border-top: 1px solid rgba(183, 28, 28, 0.15);
}
.help-table {
  border-collapse: collapse;
  font-size: 11px;
}
.help-table th,
.help-table td {
  border: 1px solid #e0e0e0;
  padding: 10px;
}
.help-table thead th {
  background-color: #b71c1c;
  color: #ffffff;
  font-weight: 700;
  text-align: left;
}
.help-table thead th.text-center {
  text-align: center;
}
.help-table tbody tr:nth-child(even) {
  background-color: rgba(183, 28, 28, 0.03);
}
</style>
