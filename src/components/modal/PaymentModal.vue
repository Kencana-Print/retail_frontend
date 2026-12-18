<script setup lang="ts">
import {
  ref,
  reactive,
  computed,
  onMounted,
  onBeforeUnmount,
  watch,
  nextTick,
  PropType,
} from "vue";
import { useToast } from "vue-toastification";
import api from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { useAuthPolling } from "@/composables/useAuthPolling";
import { useRouter } from "vue-router";
import RekeningSearchModal from "../lookup/RekeningSearchModal.vue";
import AuthorizationModal from "@/components/modal/AuthorizationModal.vue";
import PrintOptionModal from "./PrintOptionModal.vue";
import ReturJualSearchModal from "@/components/lookup/ReturJualSearchModal.vue";
import type { AxiosError } from "axios";
import { formatRupiah } from "@/utils/formatRupiah";
import { useCustomerVisit } from "@/composables/useCustomerVisit";
import CustomerVisitDialog from "@/components/dialog/CustomerVisitDialog.vue";

interface BankAccount {
  kode: string;
  nama: string;
  rekening: string;
}
interface InvoiceItem {
  kode: string;
  [key: string]: unknown;
}

interface PrintKasirHeader {
  inv_nomor: string;
  created: string;
  user_create: string;
  perush_nama: string;
  perush_alamat: string;
  perush_telp: string;
  gdg_inv_instagram?: string;
  gdg_inv_fb?: string;
  pro_lipat?: string;
  gdg_akun?: string;
  gdg_transferbank?: string;
  gdg_inv_komplain?: string;
  inv_kembali?: number;
  summary: Partial<{
    subTotal: number;
    diskon: number;
    ppn: number;
    netto: number;
    biayaKirim: number;
    dp: number;
    grandTotal: number;
    bayar: number;
    pundiAmal: number;
    kembali: number;
  }>;
}

interface PrintKasirDetail {
  invd_kode: string;
  nama_barang: string;
  invd_ukuran: string;
  invd_jumlah: number;
  invd_harga: number;
  total: number;

  // === new fields from backend ===
  harga_setelah_diskon?: number;
  harga_asli?: number;
  diskonRp?: number;

  // existing optional
  invd_diskon?: number;
  invd_harga_asli?: number;
  total_asli?: number;
}

interface PrintKasirData {
  header: PrintKasirHeader;
  details: PrintKasirDetail[];
}

interface LinkedDp {
  nomor: string; // WAJIB: nomor DP (sh_nomor)
  nominal: number; // sisa nominal
  isNew?: boolean; // optional, untuk DP baru
}

interface KaryawanSearchResult {
  kar_nik: string;
  kar_nama: string;
  kar_alamat?: string; // Tanda ? artinya optional (bisa null/undefined)
}

// Interface untuk State Payment yang ada di reactive()
interface PaymentState {
  tunai: number;
  voucher: { nomor: string; nominal: number };
  transfer: {
    nominal: number | null;
    akun: { kode: string; nama: string; rekening: string };
    tanggal: string;
  };
  qris: {
    nominal: number | null;
    akun: { kode: string; nama: string; rekening: string };
    tanggal: string;
  };
  retur: { nomor: string; nominal: number };
  pundiAmal: number;
  diskonPembulatan: number;
  pinBelumLunas?: string;
}

// Interface untuk Payload (Extend dari State + Field Tambahan)
interface PaymentPayload extends PaymentState {
  jenis: string;
  nikKaryawan?: string; // Optional (?) agar bisa di-delete atau undefined
  namaKaryawan?: string; // Optional (?)
}

interface AuthDialogState {
  show: boolean;
  title: string;
  jenis: string;
  nominal: number;
  transaksi: string; // Tambahkan ini agar modal tahu ID transaksinya
  keterangan: string;
  onSuccess: ((data: { authNomor: string; approver: string }) => void) | null;
  onCancel: (() => void) | null;
}

interface PackagingItem {
  kode: string;
  nama: string;
  harga: number;
  stok: number;
  qty: number;
  checked: boolean;
}

const props = defineProps({
  invoiceHeader: { type: Object, required: true },
  invoiceItems: { type: Array, required: true },
  totals: { type: Object, required: true },
  authPins: { type: Object, required: true },
  linkedDps: { type: Array as PropType<LinkedDp[]>, required: false },
  customerLimit: { type: Number, default: 0 }, // Prop baru
  customerDebt: { type: Number, default: 0 }, // Prop baru
});

const emit = defineEmits(["close", "save-success"]);

const toast = useToast();
const router = useRouter();
const authStore = useAuthStore();
const { startGlobalPolling } = useAuthPolling();

const { isVisitDialogVisible, checkAndPromptVisit, handleSelectVisit, handleCancelVisit } =
  useCustomerVisit();

const packagingList = ref<PackagingItem[]>([]);
const isLoadingPackaging = ref(false);

const totalPackaging = computed(() =>
  packagingList.value.reduce((sum, p) => sum + p.harga * p.qty, 0)
);

const totalPackagingPcs = computed(() => packagingList.value.reduce((sum, p) => sum + p.qty, 0));

const hasPackagingStockAvailable = computed(() => packagingList.value.some((p) => p.stok > 0));

// Hitung berapa banyak item packaging yang punya stok — dipakai
// untuk menentukan lebar modal & porsi kolom packaging secara dinamis.
const packagingStockCount = computed(() => packagingList.value.filter((p) => p.stok > 0).length);

// Modal melebar ke kanan kalau item packaging banyak, supaya
// grid-nya nggak keliatan sempit / kepotong.
const dialogMaxWidth = computed(() => {
  if (packagingStockCount.value > 8) return "1600px";
  if (packagingStockCount.value > 4) return "1350px";
  return "1100px";
});

// Porsi lebar kolom kiri (Ringkasan), tengah (Metode Bayar), dan
// kanan (Packaging) — kolom packaging dapat porsi lebih besar kalau
// isinya banyak, kolom lain sedikit menyusut supaya tetap seimbang.
const colSpanRingkasan = computed(() => (packagingStockCount.value > 4 ? 3 : 4));
const colSpanMetode = computed(() => (packagingStockCount.value > 4 ? 3 : 4));
const colSpanPackaging = computed(() => (packagingStockCount.value > 4 ? 6 : 4));

// --- State ---
const payment = reactive({
  tunai: 0,
  voucher: { nomor: "", nominal: 0 },
  transfer: {
    nominal: null as number | null,
    akun: { kode: "", nama: "", rekening: "" },
    tanggal: new Date().toISOString().substring(0, 10),
  },
  // Init QRIS
  qris: {
    nominal: null as number | null,
    akun: { kode: "", nama: "", rekening: "" },
    tanggal: new Date().toISOString().substring(0, 10),
  },
  retur: { nomor: "", nominal: 0 },
  pundiAmal: 0,
  diskonPembulatan: 0,
  pinBelumLunas: "",
});

// [BARU] State untuk Potong Gaji
const KODE_CUSTOMER_TRIGGER = "K-01126";
const paymentTab = ref("umum"); // 'umum' | 'karyawan'
// State untuk Pencarian Karyawan
const karyawanList = ref<KaryawanSearchResult[]>([]);
const isSearchingKaryawan = ref(false);
const karyawan = reactive({
  nik: null as KaryawanSearchResult | null,
  nama: "",
  alamat: "",
  limitTotal: 0,
  terpakai: 0,
  sisaLimit: 0,
  isValid: false,
  isLoading: false,
  message: "",
});
const LIMIT_KARYAWAN = 500000;

onMounted(() => {
  if (props.invoiceHeader.customer.kode === KODE_CUSTOMER_TRIGGER) {
    paymentTab.value = "karyawan";
  } else {
    paymentTab.value = "umum";
  }
});

function debounce<Args extends unknown[]>(
  fn: (...args: Args) => void | Promise<void>,
  delay: number
) {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  return (...args: Args) => {
    if (timeoutId) clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), delay);
  };
}

const isSaving = ref(false);
const dialogs = reactive({
  rekeningSearch: false,
  returJualSearch: false,
});

const authDialog = reactive<AuthDialogState>({
  show: false,
  title: "",
  jenis: "",
  nominal: 0,
  transaksi: "", // Init kosong
  keterangan: "",
  onSuccess: null,
  onCancel: null,
});

const temporaryPin = ref("");
const isPrintOptionVisible = ref(false);
const savedInvoiceNumber = ref("");
const isFromSO = computed(() => !!props.invoiceHeader.nomorSo);
const isKasirPreviewVisible = ref(false);
const printKasirData = ref<PrintKasirData | null>(null);
const isPrintingKasir = ref(false);
const rekeningSearchCaller = ref<"transfer" | "qris">("transfer");

import Logo from "@/assets/logo.png";
import LogoRezso from "@/assets/rezso.jpg";
import LogoKiddify from "@/assets/kiddify.png";
import InstagramLogo from "@/assets/instagram.jpg";
import FacebookLogo from "@/assets/facebook.jpg";

import ImgKardus from "@/assets/kardus.png";
import ImgPlastik from "@/assets/plastik.png";
import ImgGoodie from "@/assets/goodie-bag.png";

const BRANCH_LOGO_MAP: Record<string, string> = {
  K04: LogoRezso,
  KF1: LogoKiddify,
};

// Cabang yang struknya tanpa logo sama sekali
const BRANCH_NO_LOGO = ["SL1"];

const appLogo = computed<string | null>(() => {
  const cabang = props.invoiceHeader.gudang?.kode || "";
  if (BRANCH_NO_LOGO.includes(cabang)) return null;
  return BRANCH_LOGO_MAP[cabang] || Logo;
});

const igLogo = InstagramLogo;
const fbLogo = FacebookLogo;
const dtPundi = new Date("2024-06-01");
const maxPundi = 500;

// --- Computed Properties for Real-time Calculation ---
// DP yang dipakai invoice ini (sudah dibatasi sampai grand total di calculateTotals).
// Sisa DP yang tidak terpakai tetap open di SO.
const dpTotal = computed(() => Number(props.totals.totalDp || 0));

// Sisa DP yang tetap open (untuk informasi kasir)
const sisaDpOpen = computed(() => {
  const tersedia = (props.linkedDps || []).reduce((s, d) => s + (d.nominal || 0), 0);
  return Math.max(0, tersedia - dpTotal.value);
});

// Ringkasan pengambilan sebagian (hanya invoice dari SO)
const ringkasanParsial = computed(() => {
  if (!props.invoiceHeader.nomorSo) return null;
  const baris = (props.invoiceItems as InvoiceItem[]).filter((i) => i.kode && i.sodIdrec);
  if (baris.length === 0) return null;
  const diambil = baris.reduce((s, i) => s + Number(i.jumlah || 0), 0);
  const sisa = baris.reduce(
    (s, i) => s + Math.max(0, Number(i.qtyso || 0) - Number(i.jumlah || 0)),
    0
  );
  return sisa > 0 ? { diambil, sisa } : null;
});

const totalBayar = computed(() => {
  return (
    dpTotal.value +
    (payment.tunai || 0) +
    (payment.voucher.nominal || 0) +
    (payment.transfer.nominal ?? 0) +
    (payment.qris.nominal ?? 0) +
    (payment.retur.nominal || 0)
    // Packaging tidak masuk total bayar — sudah termasuk di grandTotal
  );
});

const kembali = computed(() => {
  const grand = props.totals.grandTotal || 0;
  return Math.max(totalBayar.value - grand, 0);
});

const nettoKembali = computed(() => {
  return Math.max(kembali.value - (payment.pundiAmal || 0), 0);
});

// [BARU] Computed: Cek apakah over limit
const isOverLimit = computed(() => {
  const grandTotal = props.totals.grandTotal || 0;
  // Cek total belanja bulan ini + transaksi sekarang
  const totalAfterTransaction = karyawan.terpakai + grandTotal;
  return totalAfterTransaction > LIMIT_KARYAWAN;
});

// Computed untuk mengecek status limit piutang
const isPiutangOverLimit = computed(() => {
  if (props.customerLimit <= 0) return false;
  // Total yang akan ditagihkan (Hutang lama + Grand Total Invoice sekarang)
  const totalEstimation = props.customerDebt + props.totals.grandTotal;
  return totalEstimation > props.customerLimit;
});

const formatRibuan = (val: number | null | undefined) => (val ? val.toLocaleString("id-ID") : "");

const moveCursorToEnd = (el: HTMLInputElement | null) => {
  if (!el) return;
  nextTick(() => {
    const len = el.value.length;
    el.setSelectionRange(len, len);
  });
};

const onNominalFocus = (e: FocusEvent) => {
  moveCursorToEnd(e.target as HTMLInputElement);
};

const onNominalInput = (
  val: string,
  inputId: string,
  setter: (num: number) => void,
  max?: number
) => {
  const digits = String(val).replace(/\D/g, "");
  let num = digits ? Number(digits) : 0;
  if (max !== undefined) num = Math.min(num, max);
  setter(num);
  moveCursorToEnd(document.getElementById(inputId) as HTMLInputElement | null);
};

// --- Methods ---
// const printStylesKasir = `
//   @page {
//     size: 58mm auto;
//     margin: 0;
//   }
//   body, html {
//     margin: 0;
//     padding: 0;
//     font-family: 'Roboto Mono', monospace;
//     font-size: 9pt;
//     color: black;
//   }
//   .receipt {
//     width: 58mm;
//     padding: 3mm 5mm;
//     box-sizing: border-box;
//   }
//   .text-center { text-align: center; }
//   .logo { max-width: 12mm; margin: 0 auto 5px; display: block; }
//   .info, .items, .summary, .footer {
//     border-top: 1px dashed black;
//     padding-top: 5px;
//     margin-top: 5px;
//   }
//   .item-details, .summary-item {
//     display: flex;
//     justify-content: space-between;
//   }
//   .grand-total { font-weight: bold; }
//   .social-media {
//     display: flex;
//     justify-content: center;
//     gap: 8px;
//     margin-top: 5px;
//     flex-wrap: wrap;
//   }
//   .social-item {
//     display: flex;
//     align-items: center;
//     gap: 3px;
//   }
//   .social-item img { height: 8px; }
// `;

// ===== Helpers untuk item diskon di struk ====
// const getOriginalTotal = (d: PrintKasirDetail): number => {
//   if (typeof d.total_asli === 'number') return d.total_asli;
//   return getOriginalUnitPrice(d) * d.invd_jumlah;
// };

// const isDiscounted = (d: PrintKasirDetail): boolean => {
//   const disc = getUnitDiscount(d);
//   const isEligible = disc > 0 || (typeof d.invd_harga_asli === 'number' && d.invd_harga_asli > d.invd_harga);

//   // Cek apakah promo berlaku kelipatan
//   const kelipatanAktif = printKasirData.value?.header?.pro_lipat === 'Y';

//   if (!kelipatanAktif && isEligible) {
//     promoAppliedCount++;
//     return promoAppliedCount <= 1; // hanya item pertama yang tampil promo
//   }

//   // Jika promo kelipatan, semua eligible
//   return isEligible;
// };

// --- Helper Function BARU ---
const requestAuthorization = (
  title: string,
  jenis: string,
  nominal: number,
  extraData: { transaksi?: string; keteranganLengkap?: string } | null, // Argumen ke-4
  onSuccess: (data: { authNomor: string; approver: string }) => void, // Argumen ke-5
  onCancel: () => void // Argumen ke-6
) => {
  authDialog.title = title;
  authDialog.jenis = jenis;
  authDialog.nominal = nominal;

  // Ambil data dari extraData jika ada
  authDialog.transaksi = extraData?.transaksi || props.invoiceHeader.nomor || "NEW_TRX";
  authDialog.keterangan = extraData?.keteranganLengkap || ""; // Mapping ke state keterangan

  authDialog.onSuccess = onSuccess;
  authDialog.onCancel = onCancel;
  authDialog.show = true;
};

// --- Handler BARU ---
const handleAuthSuccess = (data: { authNomor: string; approver: string }) => {
  toast.success(`Disetujui oleh ${data.approver}`);
  if (authDialog.onSuccess) {
    authDialog.onSuccess(data);
  }
  authDialog.show = false;
};

const handleAuthClose = () => {
  if (authDialog.onCancel) {
    authDialog.onCancel();
  }
  authDialog.show = false;
};

const openTransferSearch = () => {
  rekeningSearchCaller.value = "transfer";
  dialogs.rekeningSearch = true;
};

const openQrisSearch = () => {
  rekeningSearchCaller.value = "qris";
  dialogs.rekeningSearch = true;
};

const onRekeningSelected = (rekening: BankAccount) => {
  if (rekeningSearchCaller.value === "transfer") {
    payment.transfer.akun = rekening;
  } else {
    payment.qris.akun = rekening;
  }
  dialogs.rekeningSearch = false;
};

const onReturSelected = (retur: { Nomor: string; Sisa: number }) => {
  payment.retur.nomor = retur.Nomor;
  // Logika Delphi: ambil nilai terkecil antara sisa retur dan sisa piutang
  const sisaPiutang = props.totals.sisaPiutang;
  payment.retur.nominal = Math.min(retur.Sisa, sisaPiutang);
  dialogs.returJualSearch = false;
};

const fetchPackaging = async () => {
  isLoadingPackaging.value = true;
  try {
    const res = await api.get("/invoice-form/lookup/packaging-options");
    packagingList.value = res.data.map((p: PackagingItem) => ({
      ...p,
      qty: 0,
      checked: false,
    }));
  } catch {
    toast.error("Gagal memuat opsi packaging.");
  } finally {
    isLoadingPackaging.value = false;
  }
};

// Saat qty diubah, auto-check jika qty > 0
const onPackagingQtyChange = (item: PackagingItem) => {
  if (item.qty > 0) item.checked = true;
  if (item.qty <= 0) {
    item.qty = 0;
    item.checked = false;
  }
};

const getPackagingImage = (nama: string) => {
  const n = nama.toUpperCase();
  if (n.includes("KARDUS")) return ImgKardus;
  if (n.includes("GOODIE")) return ImgGoodie;
  if (n.includes("PLASTIK")) return ImgPlastik;
  return ImgKardus; // Fallback default
};

onMounted(() => {
  fetchPackaging();
});

// --- KPR: ACC Manager di latar belakang (invoice piutang) ---
// State ACC disimpan di authPins milik halaman induk, jadi tidak hilang kalau modal ditutup.
// Backend yang memverifikasi ACC saat simpan (sekali pakai, tertaut ke nomor invoice).
interface KprAuthPins {
  authPiutang: string;
  authPiutangKey: string;
  authPiutangNominal: number;
  authPiutangPending: string;
  authPiutangPendingKey: string;
}

const KPR_TOLERANSI_RP = 500;
const kprPins = props.authPins as KprAuthPins;
const isKprInvoice = computed(() => props.invoiceHeader.gudang?.kode === "KPR");
const isWaitingAuth = ref(false);
let isUnmounted = false;
onBeforeUnmount(() => {
  isUnmounted = true;
});

// true = ACC sudah ada, boleh simpan sekarang. false = permintaan dikirim / masih menunggu.
const mintaAccKpr = async (sisaTagihan: number): Promise<boolean> => {
  const customerKode = props.invoiceHeader.customer?.kode || "";
  const nomorRef = props.invoiceHeader.nomorSo || "";
  const key = `PIUTANG ${customerKode} ${nomorRef || "-"}`;

  // 1. ACC sudah disetujui dan nominalnya masih cukup
  if (
    kprPins.authPiutang &&
    kprPins.authPiutangKey === key &&
    kprPins.authPiutangNominal + KPR_TOLERANSI_RP >= sisaTagihan
  ) {
    return true;
  }

  // 2. Permintaan untuk invoice ini masih berjalan: jangan kirim ulang
  if (kprPins.authPiutangPending && kprPins.authPiutangPendingKey === key) {
    isWaitingAuth.value = true;
    return false;
  }

  // 3. Kirim permintaan baru
  const overLimit = isPiutangOverLimit.value;
  const keterangan = [
    overLimit ? "Invoice KPR melebihi limit piutang" : "Invoice KPR piutang (belum lunas)",
    `Cust: ${props.invoiceHeader.customer?.nama || "-"}`,
    nomorRef ? `Ref: ${nomorRef}` : "Tanpa referensi SO/SJ",
    `Sisa tagihan: ${formatRupiah(sisaTagihan)}`,
    ...(overLimit
      ? [
          `Limit: ${formatRupiah(props.customerLimit)}`,
          `Piutang berjalan + invoice ini: ${formatRupiah(
            props.customerDebt + props.totals.grandTotal
          )}`,
        ]
      : []),
  ].join("\n");

  try {
    const res = await api.post<{ authNomor: string }>("/auth-pin/request", {
      transaksi: key,
      jenis: overLimit ? "LIMIT_PIUTANG" : "PIUTANG",
      keterangan,
      nominal: sisaTagihan,
      cabang: authStore.user?.cabang,
      user: authStore.user?.kode,
      barcode: "",
      target_cabang: "",
    });
    const authNomor = res.data.authNomor;

    kprPins.authPiutang = "";
    kprPins.authPiutangPending = authNomor;
    kprPins.authPiutangPendingKey = key;
    isWaitingAuth.value = true;

    startGlobalPolling(
      authNomor,
      async (status) => {
        if (kprPins.authPiutangPending === authNomor) {
          kprPins.authPiutangPending = "";
          kprPins.authPiutangPendingKey = "";
        }
        if (status === "APPROVED") {
          kprPins.authPiutang = authNomor;
          kprPins.authPiutangKey = key;
          kprPins.authPiutangNominal = sisaTagihan;
          // Simpan otomatis hanya kalau pengguna masih menunggu di modal ini
          if (!isUnmounted && isWaitingAuth.value) {
            isWaitingAuth.value = false;
            await executeSave();
          }
        } else if (!isUnmounted) {
          isWaitingAuth.value = false;
        }
      },
      {
        pesanDisetujui: (approver) =>
          `Invoice piutang ${props.invoiceHeader.customer?.nama || ""} disetujui ${approver}.`,
        pesanDitolak: "ACC invoice piutang ditolak. Invoice tidak bisa disimpan.",
      }
    );
  } catch (error: unknown) {
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || "Gagal mengirim permintaan ACC Manager.");
  }
  return false;
};

// [UPDATE] Handle Final Save
const handleFinalSave = async () => {
  // [BARU] VALIDASI WAJIB PILIH PACKAGING JIKA STOK TERSEDIA
  const cabangSementara = props.invoiceHeader.gudang?.kode || "";
  const isExcludedFromPackagingLock = ["KDC", "KPR"].includes(cabangSementara);

  if (
    !isExcludedFromPackagingLock &&
    hasPackagingStockAvailable.value &&
    totalPackagingPcs.value === 0
  ) {
    return toast.error(
      "Packaging (Plastik/Goodie Bag/Kardus) wajib dipilih karena stok tersedia. Silakan pilih minimal 1 packaging sebelum menyimpan invoice."
    );
  }

  // [BARU] 1. VALIDASI LIMIT PIUTANG DISTRIBUTOR
  if (isPiutangOverLimit.value && !isKprInvoice.value) {
    const totalTagihan = props.customerDebt + props.totals.grandTotal;
    const info = `Limit: ${formatRupiah(props.customerLimit)}\nTotal Piutang: ${formatRupiah(
      totalTagihan
    )}`;

    requestAuthorization(
      "Otorisasi Melebihi Limit Piutang",
      "LIMIT_PIUTANG",
      props.totals.grandTotal,
      // Tambahkan objek keterangan di sini agar 'info' terpakai
      { keteranganLengkap: info },
      (authResult) => {
        temporaryPin.value = authResult.approver;
        executeSave();
      },
      () => toast.info("Transaksi dibatalkan karena melebihi limit.")
    );
    return;
  }

  // 2. JIKA MODE POTONG GAJI
  if (paymentTab.value === "karyawan") {
    if (!karyawan.nik || !karyawan.isValid) {
      return toast.error("Silakan input dan validasi NIK karyawan terlebih dahulu.");
    }

    // Cek Otorisasi Limit
    if (isOverLimit.value) {
      requestAuthorization(
        "Otorisasi Limit Karyawan",
        "LIMIT_KARYAWAN", // Jenis
        props.totals.grandTotal, // Nominal transaksi yang mau diajukan
        {
          keteranganLengkap: `Karyawan: ${karyawan.nama}\nNIK: ${
            karyawan.nik?.kar_nik
          }\nLimit Terpakai: ${formatRupiah(karyawan.terpakai)}`,
        },
        (authResult) => {
          // Callback Sukses (Approved)
          // Simpan nama approver ke temporaryPin agar tersimpan di backend
          temporaryPin.value = authResult.approver;
          executeSave();
        },
        () => toast.info("Transaksi dibatalkan.") // Callback Batal
      );
      return;
    }

    // Jika aman, langsung simpan
    await executeSave();
    return;
  }

  // 3. JIKA MODE UMUM
  if ((payment.transfer.nominal || 0) > 0 && !payment.transfer.akun.kode) {
    return toast.error("Akun bank untuk transfer harus diisi.");
  }

  // BANDINGKAN TOTAL BAYAR DENGAN GRAND TOTAL INVOICE
  const totalTagihanFinal = props.totals.grandTotal;
  const totalBayarSekarang = totalBayar.value + Number(payment.diskonPembulatan || 0);

  if (totalBayarSekarang < totalTagihanFinal) {
    const sisaTagihan = totalTagihanFinal - totalBayarSekarang;

    // KPR: ACC di latar belakang, diverifikasi backend saat simpan
    if (isKprInvoice.value) {
      payment.pinBelumLunas = "";
      temporaryPin.value = "";
      if (await mintaAccKpr(sisaTagihan)) await executeSave();
      return;
    }

    requestAuthorization(
      "Otorisasi Invoice Belum Lunas",
      "PIUTANG", // Jenis
      sisaTagihan, // Nominal kekurangan
      {
        keteranganLengkap: `Piutang (Belum Lunas)\nSisa Tagihan: ${formatRupiah(sisaTagihan)}`,
      },
      (authResult) => {
        // Simpan nama approver sebagai bukti
        payment.pinBelumLunas = authResult.approver;
        temporaryPin.value = authResult.approver;
        executeSave();
      },
      () => toast.info("Penyimpanan dibatalkan.")
    );
  } else {
    payment.pinBelumLunas = "";
    temporaryPin.value = "";
    await executeSave();
  }
};

// [BARU] Method Check Karyawan
const checkKaryawan = async (nikParam?: string) => {
  const nikString =
    nikParam ||
    (karyawan.nik && typeof karyawan.nik === "object" ? karyawan.nik.kar_nik : karyawan.nik);

  if (!nikString) return;

  karyawan.isLoading = true;
  try {
    // Endpoint baru di backend
    const response = await api.get(`/hrd/karyawan/${nikString}`);
    const res = response.data; // { found, active, data: { nik, nama, terpakaiBulanIni, ... } }

    if (!res.found) {
      toast.error(res.message || "Karyawan tidak ditemukan");
      resetKaryawanData();
      return;
    }
    if (!res.active) {
      toast.error("Status karyawan tidak aktif.");
      resetKaryawanData();
      return;
    }

    if (res.found && res.active) {
      const d = res.data;
      karyawan.nama = d.nama;
      karyawan.alamat = d.alamat;
      karyawan.terpakai = d.terpakaiBulanIni;
      karyawan.sisaLimit = d.sisaLimit;
      karyawan.isValid = true;

      toast.success(`Data karyawan ditemukan: ${d.nama}`);
    }
  } catch (error) {
    console.error(error);
    toast.error("Gagal mengecek data karyawan.");
    resetKaryawanData();
  } finally {
    karyawan.isLoading = false;
  }
};

const resetKaryawanData = () => {
  karyawan.nik = null; // [UBAH INI] Reset ke null
  karyawan.nama = "";
  karyawan.alamat = "";
  karyawan.limitTotal = 0;
  karyawan.terpakai = 0;
  karyawan.sisaLimit = 0;
  karyawan.isValid = false;
  karyawan.message = "";
};

// [TAMBAHAN PENTING]
// Pastikan saat modal dibuka atau tab berubah, datanya bersih.
// Tambahkan watcher pada paymentTab.
watch(paymentTab, (newTab) => {
  if (newTab === "karyawan") {
    // Jika masuk tab karyawan tapi belum ada data yang valid, reset inputan.
    if (!karyawan.isValid) {
      resetKaryawanData();
    }
  }
});

// Method Search (Debounced)
// Ini dipanggil saat user mengetik di field NIK/Nama
const onSearchKaryawan = debounce(async (v: string) => {
  if (!v || v.length < 3) {
    karyawanList.value = [];
    return;
  }

  isSearchingKaryawan.value = true;
  try {
    const { data } = await api.get("/hrd/search", { params: { term: v } });
    karyawanList.value = data;
  } catch (err) {
    console.error(err);
  } finally {
    isSearchingKaryawan.value = false;
  }
}, 400); // Tunggu 400ms setelah user selesai mengetik

// Method saat Karyawan Dipilih dari List
const onSelectKaryawan = async (selected: KaryawanSearchResult | null) => {
  // 1. Jika tombol X ditekan (Clear), selected akan bernilai null
  if (!selected) {
    resetKaryawanData();
    return;
  }

  // 2. Update State manual
  // TypeScript sekarang tahu bahwa 'selected' punya properti 'kar_nama'
  karyawan.nama = selected.kar_nama;

  // 3. Panggil Validasi ke Backend
  // TypeScript juga tahu 'selected' punya properti 'kar_nik'
  await checkKaryawan(selected.kar_nik);
};

const executeSave = async () => {
  if (isSaving.value) return;

  // 1. Definisikan Aturan Eksklusi Cabang & Customer
  const cabang = props.invoiceHeader.gudang?.kode || "";
  const custNama = (props.invoiceHeader.customer?.nama || "").toUpperCase();
  const custKode = (props.invoiceHeader.customer?.kode || "").toUpperCase();

  // Validasi Toko Offline Reguler (Dimulai dari 'K' diikuti angka, tapi bukan KDC/KPR/KON)
  const isOfflineStore =
    /^K\d+/.test(cabang) && cabang !== "KDC" && cabang !== "KPR" && cabang !== "KON";
  const isRetailCustomer = custNama.includes("RETAIL") || custKode.includes("RETAIL");
  const isMarketplace =
    props.invoiceHeader.isMarketplace === true || props.invoiceHeader.isMarketplace === "Y";

  let finalTipeKunjungan: "STORE" | "WA" | null = null;

  if (isOfflineStore && !isMarketplace && !props.invoiceHeader.nomor) {
    if (isRetailCustomer) {
      // ATURAN AUTOMATIC: Jika customer RETAIL/RETAILER, langsung set STORE tanpa dialog
      finalTipeKunjungan = "STORE";
    } else {
      // JALUR NORMAL: Tampilkan dialog pilihan WA / STORE jika belum ada histori kunjungan hari ini
      const promptedResult = await checkAndPromptVisit(
        props.invoiceHeader.customer?.kode || "",
        props.invoiceHeader.tanggal,
        false,
        props.invoiceHeader.customer?.nama || ""
      );

      if (promptedResult === "CANCEL") {
        isSaving.value = false;
        return;
      }
      finalTipeKunjungan = promptedResult;
    }
  }

  isSaving.value = true; // Kunci tombol
  try {
    // [FIX 1] Gunakan tipe 'any' atau Interface baru untuk payload
    // agar bisa menambahkan properti 'jenis' dan 'nikKaryawan' tanpa error
    const paymentPayload: PaymentPayload = {
      ...payment,
      jenis: "UMUM",
    };

    // [LOGIKA DATA KARYAWAN]
    if (paymentTab.value === "karyawan") {
      paymentPayload.jenis = "POTONG_GAJI";

      // Pastikan NIK dan Nama terisi
      if (!karyawan.nik || !karyawan.nama) {
        throw new Error("Data Karyawan belum lengkap.");
      }

      // Ambil NIK (handle jika object autocomplete atau string)
      const nikFixed = typeof karyawan.nik === "object" ? karyawan.nik.kar_nik : karyawan.nik;

      paymentPayload.nikKaryawan = nikFixed;
      paymentPayload.namaKaryawan = karyawan.nama;

      // Reset nominal pembayaran lain agar nol
      paymentPayload.tunai = 0;
      paymentPayload.voucher = { nominal: 0, nomor: "" };
      paymentPayload.transfer = {
        nominal: 0,
        akun: { kode: "", nama: "", rekening: "" },
        tanggal: payment.transfer.tanggal,
      };
      paymentPayload.qris = {
        nominal: 0,
        akun: { kode: "", nama: "", rekening: "" },
        tanggal: payment.qris.tanggal,
      };
      paymentPayload.retur = { nominal: 0, nomor: "" };
    } else {
      paymentPayload.jenis = "UMUM";
      // Hapus nikKaryawan jika ada sisa (opsional, tapi bersih)
      delete paymentPayload.nikKaryawan;
      delete paymentPayload.namaKaryawan;
    }

    const totalNonTunai =
      Number(paymentPayload.transfer?.nominal || 0) + Number(paymentPayload.qris?.nominal || 0);

    const kembalianBeforePundi = Math.max(totalBayar.value - props.totals.grandTotal, 0);

    const tunaiAfterChange = Math.max(Number(paymentPayload.tunai || 0) - kembalianBeforePundi, 0);

    const cleanDps = (props.linkedDps || [])
      .filter((dp) => dp.nominal > 0)
      .map((dp) => ({
        nomor: dp.nomor,
        nominal: Number(dp.nominal),
      }));

    const packagingItems = packagingList.value
      .filter((p) => p.qty > 0)
      .map((p) => ({
        kode: p.kode,
        nama: p.nama,
        ukuran: "PCS",
        jumlah: p.qty,
        harga: p.harga,
        diskonPersen: 0,
        diskonRp: 0,
        total: p.harga * p.qty,
        hpp: 0,
        kategori: "PACKAGING",
        isPackaging: true, // flag untuk trigger stok bahan
      }));

    const payload = {
      header: props.invoiceHeader,
      items: [
        ...(props.invoiceItems as InvoiceItem[]).filter((item) => item.kode),
        ...packagingItems,
      ],
      dps: cleanDps,
      // Gunakan paymentPayload yang sudah kita modifikasi di atas
      payment: {
        ...paymentPayload,

        // Pastikan field numerik ter-convert dengan benar
        tunai: Number(paymentPayload.tunai || 0),
        tunaiAfterChange,
        transfer: {
          ...paymentPayload.transfer,
          nominal: Number(paymentPayload.transfer.nominal || 0),
        },
        qris: {
          ...paymentPayload.qris,
          nominal: Number(paymentPayload.qris.nominal || 0),
        },
        inv_rpcard: totalNonTunai,
        voucher: {
          ...paymentPayload.voucher,
          nominal: Number(paymentPayload.voucher.nominal || 0),
        },
        retur: { ...paymentPayload.retur, nominal: Number(paymentPayload.retur.nominal || 0) },

        bayarTotal: totalBayar.value,
        kembali: kembali.value,
        pinBelumLunas: temporaryPin.value,
      },
      totals: {
        subTotal: props.totals.subTotal,
        totalDiskonItem: props.totals.totalDiskonItem || 0,
        totalDiskonFaktur: props.totals.totalDiskonFaktur || 0,
        totalDp: props.totals.totalDp || 0,
        netto: props.totals.subTotal - (props.totals.totalDiskonFaktur || 0),
        grandTotal: props.totals.grandTotal,
        sisaPiutang: correctedSisaPiutang.value,
      },
      pins: props.authPins,
      isNew: !props.invoiceHeader.nomor,
      tipeKunjungan: finalTipeKunjungan,
    };

    const response = await api.post("/invoice-form/save", payload);
    toast.success(response.data.message);
    savedInvoiceNumber.value = response.data.nomor;

    // Langsung buka print option setelah save
    if (isFromSO.value) {
      // Jika berasal dari SO → langsung cetak A4
      handlePrintSelection("a4");
    } else {
      // Jika bukan dari SO → tampilkan opsi print
      isPrintOptionVisible.value = true;
    }
  } catch (error: unknown) {
    const axiosError = error as AxiosError<{ message?: string }>;
    toast.error(axiosError.response?.data?.message || "Gagal menyimpan invoice.");
    isSaving.value = false; // tanpa ini tombol macet kalau ada PIN/ACC dan save gagal
  } finally {
    if (temporaryPin.value === "") {
      // Indikator sederhana bahwa proses selesai (error/batal), buka kunci
      isSaving.value = false;
    }
  }
};

const formatHpToWa = (hp: string) => {
  if (!hp) return "";
  let sanitizedHp = hp.replace(/[^0-9]/g, ""); // Hapus semua selain angka
  if (sanitizedHp.startsWith("0")) {
    sanitizedHp = "62" + sanitizedHp.substring(1); // Ganti 0 di depan dengan 62
  }
  return sanitizedHp;
};

const handlePrintSelection = async (type: "a4" | "kasir" | "wa") => {
  isPrintOptionVisible.value = false;
  const nomor = savedInvoiceNumber.value;
  if (!nomor) return;

  if (type === "a4") {
    const routeName = "InvoicePrint";
    const url = router.resolve({ name: routeName, params: { nomor } }).href;
    window.open(url, "_blank");
    emit("save-success", savedInvoiceNumber.value);
  } else if (type === "kasir") {
    isPrintingKasir.value = true;
    try {
      const response = await api.get(`/invoice-form/print-kasir/${nomor}`);
      printKasirData.value = response.data as PrintKasirData;

      if (printKasirData.value?.details) {
        // --- NORMALISASI DETAIL (TANPA ANY) ---
        printKasirData.value.details = printKasirData.value.details.map(
          (d: PrintKasirDetail): PrintKasirDetail => {
            const hargaSetelah = Number(d.harga_setelah_diskon ?? d.invd_harga ?? 0);
            const hargaAsli = Number(
              d.harga_asli ?? d.invd_harga_asli ?? (d.invd_harga ?? 0) + (d.invd_diskon ?? 0)
            );
            const diskonRp = Number(d.invd_diskon ?? d.diskonRp ?? 0);
            const qty = Number(d.invd_jumlah ?? 0);

            return {
              ...d,
              invd_harga: hargaSetelah,
              invd_harga_asli: hargaAsli,
              invd_diskon: diskonRp,
              total: d.total ?? hargaSetelah * qty,
            };
          }
        );

        // ------ NORMALISASI SUMMARY (TANPA ANY) ------
        const h: PrintKasirHeader = printKasirData.value.header;

        if (!h.summary) h.summary = {};

        const details = printKasirData.value.details;

        const fallbackSubTotal = details.reduce(
          (sum, d) =>
            sum + (Number(d.invd_harga) + Number(d.invd_diskon ?? 0)) * Number(d.invd_jumlah),
          0
        );

        const fallbackNetto = details.reduce(
          (sum, d) => sum + Number(d.invd_harga) * Number(d.invd_jumlah),
          0
        );

        const fallbackDiskon = Math.max(fallbackSubTotal - fallbackNetto, 0);

        const s = h.summary;

        s.subTotal = Number(s.subTotal ?? fallbackSubTotal);
        s.diskon = Number(s.diskon ?? fallbackDiskon);
        s.netto = Number(s.netto ?? s.subTotal - s.diskon);
        s.biayaKirim = Number(s.biayaKirim ?? 0);
        s.grandTotal = Number(s.grandTotal ?? s.netto + s.biayaKirim);
        s.bayar = Number(s.bayar ?? 0);
        const rawKembali = Number(
          printKasirData.value.header.inv_kembali ?? s.bayar - s.grandTotal
        );
        s.pundiAmal = Number(s.pundiAmal ?? 0);

        // KEMBALI SETELAH DONASI
        s.kembali = rawKembali;
      }

      isKasirPreviewVisible.value = true;
    } catch {
      toast.error("Gagal memuat data struk.");
    } finally {
      isPrintingKasir.value = false;
    }
  } else if (type === "wa") {
    const memberHp = props.invoiceHeader.Hp || props.invoiceHeader.memberHp;
    if (!memberHp) {
      emit("save-success", savedInvoiceNumber.value); // Tutup meski gagal
      return toast.error("No. HP Member tidak ada, tidak bisa kirim via WA.");
    }
    try {
      toast.info(`Mengirim struk ke ${memberHp}...`);
      const response = await api.post("/whatsapp/send-receipt", {
        nomor,
        hp: formatHpToWa(memberHp),
      });
      toast.success(response.data.message);
    } catch (error: unknown) {
      const axiosError = error as AxiosError<{ message?: string }>;
      toast.error(axiosError.response?.data?.message || "Gagal mengirim struk via WhatsApp.");
    }
    emit("save-success", savedInvoiceNumber.value);
  }
};

// Ganti method triggerBrowserPrint dengan ini
const triggerBrowserPrint = () => {
  // Tutup preview modal DULU sebelum print
  isKasirPreviewVisible.value = false;

  // Tunggu sebentar agar modal benar-benar tertutup
  setTimeout(() => {
    const printContentEl = document.getElementById("kasir-print-area");
    if (!printContentEl) {
      toast.error("Area cetak kasir tidak ditemukan.");
      return;
    }

    const contentToPrint = printContentEl.innerHTML;

    const screenWidth = window.screen.availWidth;
    const screenHeight = window.screen.availHeight;

    const printWindow = window.open(
      "",
      "_blank",
      `width=${screenWidth},height=${screenHeight},left=0,top=0`
    );
    if (!printWindow) {
      toast.error("Popup diblokir. Izinkan popup untuk mencetak.");
      return;
    }

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Struk Kasir</title>
          <style>
            @page {
              size: 58mm auto;
              margin: 0;
            }
            body, html {
              margin: 0;
              padding: 0;
              font-family: 'Roboto Mono', monospace;
              font-size: 9pt;
              color: black;
            }
            .receipt {
              width: 58mm;
              padding: 3mm 5mm;
              box-sizing: border-box;
            }
            .text-center { text-align: center; }
            .logo { max-width: 12mm; margin: 0 auto 5px; display: block; }
            .info, .items, .summary, .footer {
              border-top: 1px dashed black;
              padding-top: 5px;
              margin-top: 5px;
            }
            .item-details, .summary-item {
              display: flex;
              justify-content: space-between;
            }
            .grand-total { font-weight: bold; }
            .social-media {
              display: flex;
              justify-content: center;
              gap: 8px;
              margin-top: 5px;
              flex-wrap: wrap;
            }
            .social-item {
              display: flex;
              align-items: center;
              gap: 3px;
            }
            .complain-info {
              margin-top: 5px;
              margin-bottom: 5px;
              padding: 5px 0;
              text-align: center;
              font-weight: bold;
              border-bottom: 1px dashed black;
              font-size: 8pt;
            }
            .social-item img { height: 8px; }
            .donation-text {
              margin-top: 6px;
              margin-bottom: 6px;
              padding: 4px 0;
              text-align: center;
              font-size: 8pt;
              font-weight: bold;
              border-top: 1px dashed black;
              border-bottom: 1px dashed black;
          }
          </style>
        </head>
        <body onload="window.print(); window.close();">
          ${contentToPrint}
        </body>
      </html>
    `);
    printWindow.document.close();

    // Emit save-success setelah print dialog muncul
    emit("save-success", savedInvoiceNumber.value);
  }, 100);
};

// Hapus atau comment closeKasirPreview, ganti dengan ini
const closeKasirPreview = () => {
  isKasirPreviewVisible.value = false;
  printKasirData.value = null;
  // Emit save-success saat user tutup preview tanpa cetak
  emit("save-success", savedInvoiceNumber.value);
};

const onPrintModalClose = () => {
  isPrintOptionVisible.value = false;
  // JANGAN emit 'save-success'.
  // Jika user Batal, kita hanya kembali ke modal pembayaran.
};

const validateVoucher = async () => {
  const voucherNo = payment.voucher.nomor;
  if (!voucherNo) {
    payment.voucher.nominal = 0; // Reset nominal jika field kosong
    return;
  }

  try {
    const response = await api.post("/invoice-form/validate-voucher", {
      voucherNo: voucherNo,
      invoiceNo: props.invoiceHeader.nomor, // Kirim nomor invoice saat ini
    });
    payment.voucher.nominal = response.data.nominal;
    toast.success("Voucher valid.");
  } catch (error: unknown) {
    payment.voucher.nominal = 0;

    const axiosError = error as AxiosError<{ message?: string }>;
    toast.error(axiosError.response?.data?.message || "Gagal memvalidasi voucher.");
  }
};

const calculatePundiAmal = (kembali: number) => {
  if (!kembali || kembali <= 0) return 0;

  // Tanggal mulai berlaku Pundi
  if (new Date() < dtPundi) return 0;

  // ambil 3 digit terakhir (RightStr(...,3) Delphi)
  const threeDigits = kembali % 1000;

  if (kembali >= maxPundi) {
    if (threeDigits >= maxPundi) {
      return threeDigits - maxPundi;
    }
    return threeDigits;
  }

  return kembali;
};

const hitungPundiAmal = (details: PrintKasirDetail[]) => {
  if (!details || details.length === 0) return 0;

  let totalQty = 0;
  for (const item of details) {
    totalQty += Number(item.invd_jumlah) || 0;
  }

  return totalQty * maxPundi;
};

const correctedSubTotal = computed(() => {
  return (props.invoiceItems as InvoiceItem[])
    .filter((i) => i.kode)
    .reduce((sum, item) => {
      const qty = Number(item.jumlah || 0);
      const hargaAsli = Number(item.harga || 0);
      return sum + hargaAsli * qty;
    }, 0);
});

const correctedGrandTotal = computed(() => {
  // Jika dari SO, percayakan grandTotal yang sudah dihitung di calculateTotals
  if (props.invoiceHeader.nomorSo) {
    return props.totals.grandTotal;
  }
  return (
    correctedSubTotal.value -
    (props.totals.totalDiskonItem || 0) -
    (props.totals.totalDiskonFaktur || 0) +
    Number(props.invoiceHeader.biayaKirim || 0)
  );
});

const correctedSisaPiutang = computed(() => {
  return correctedGrandTotal.value - Number(props.totals.totalDp || 0);
});

const effectiveSisaPiutang = computed(() => {
  return isFromSO.value
    ? props.totals.sisaPiutang // gunakan backend (benar)
    : correctedSisaPiutang.value; // default existing logic
});

const sisaPiutangDisplay = computed(() => {
  const baseSisa = effectiveSisaPiutang.value; // Ini adalah (Grand Total - DP)

  // Ambil semua nilai pembayaran yang sedang diinput di modal ini
  const tunai = Number(payment.tunai || 0);
  const transfer = Number(payment.transfer.nominal || 0);
  const qris = Number(payment.qris.nominal || 0); // [BARU]
  const voucher = Number(payment.voucher.nominal || 0);
  const retur = Number(payment.retur.nominal || 0);
  const pembulatan = Number(payment.diskonPembulatan || 0);

  // Sisa Piutang Akhir = Sisa awal dikurangi SEMUA metode bayar + pembulatan
  const totalBayarSekarang = tunai + transfer + qris + voucher + retur + pembulatan;

  return Math.max(baseSisa - totalBayarSekarang, 0);
});

watch(kembali, (newVal) => {
  payment.pundiAmal = calculatePundiAmal(newVal);
});

watch(
  () => payment.qris.nominal,
  (newVal) => {
    if (newVal && newVal > 0 && !payment.qris.akun.kode) {
      payment.qris.nominal = 0; // Paksa nol jika belum pilih rekening
      toast.warning("Silakan pilih Akun Rekening QRIS terlebih dahulu!");
    }
  }
);
</script>

<template>
  <v-dialog
    :model-value="true"
    @update:model-value="$emit('close')"
    :max-width="dialogMaxWidth"
    persistent
  >
    <v-card>
      <div class="payment-modal-header">
        <div class="header-icon-circle">
          <v-icon icon="mdi-credit-card-check-outline" size="20" color="white" />
        </div>
        <div class="header-text">
          <div class="header-title">Form Pembayaran</div>
          <div class="header-subtitle">Invoice {{ invoiceHeader.nomor || "(Baru)" }}</div>
        </div>
        <v-btn icon="mdi-close" variant="text" size="small" color="white" @click="$emit('close')" />
      </div>

      <v-card-text class="pa-4">
        <v-row>
          <v-col cols="12" :md="colSpanRingkasan">
            <div class="desktop-form-section mb-4">
              <div class="field-section-label mb-3">
                <v-icon size="14" class="mr-1">mdi-receipt-text-outline</v-icon>
                Ringkasan Invoice
              </div>
              <div v-if="ringkasanParsial" class="status-strip strip-warning mb-3">
                Parsial: <strong>{{ ringkasanParsial.diambil }} pcs</strong> diambil,
                <strong>{{ ringkasanParsial.sisa }} pcs</strong> sisa di SO. Tidak bisa
                diubah/dihapus setelah disimpan.
              </div>
              <div class="d-flex justify-space-between text-caption">
                <span>Sub Total:</span>
                <span>{{ formatRupiah(correctedSubTotal) }}</span>
              </div>
              <div class="d-flex justify-space-between text-caption font-weight-bold mt-1">
                <span>Total Diskon:</span>
                <span class="text-error"
                  >- {{ formatRupiah(totals.totalDiskonItem + totals.totalDiskonFaktur) }}</span
                >
              </div>
              <div
                class="text-caption text-grey-darken-1 pl-2 mb-1"
                v-if="totals.totalDiskonItem > 0 || totals.totalDiskonFaktur > 0"
              >
                <div class="d-flex justify-space-between" v-if="totals.totalDiskonItem > 0">
                  <span>• Diskon Per Item</span>
                  <span>{{ formatRupiah(totals.totalDiskonItem) }}</span>
                </div>
                <div class="d-flex justify-space-between" v-if="totals.diskonNominal1 > 0">
                  <span>• Diskon Member ({{ invoiceHeader.diskonPersen1 }}%)</span>
                  <span>{{ formatRupiah(totals.diskonNominal1) }}</span>
                </div>
                <div class="d-flex justify-space-between" v-if="totals.diskonNominal2 > 0">
                  <span>• Diskon MAPS ({{ invoiceHeader.diskonPersen2 }}%)</span>
                  <span>{{ formatRupiah(totals.diskonNominal2) }}</span>
                </div>
                <div class="d-flex justify-space-between" v-if="totals.diskonNominalRp > 0">
                  <span>• Diskon Nominal / Promo</span>
                  <span>{{ formatRupiah(totals.diskonNominalRp) }}</span>
                </div>
              </div>
              <div class="d-flex justify-space-between text-caption">
                <span>Total PPN:</span>
                <span>+ {{ formatRupiah(totals.totalPpn) }}</span>
              </div>
              <div class="d-flex justify-space-between text-caption">
                <span>Biaya Kirim:</span>
                <span>+ {{ formatRupiah(invoiceHeader.biayaKirim) }}</span>
              </div>
              <v-divider class="my-2" />
              <div class="d-flex justify-space-between font-weight-bold">
                <span>Grand Total:</span>
                <span>{{ formatRupiah(totals.grandTotal) }}</span>
              </div>
              <div class="d-flex justify-space-between text-caption">
                <span>Total DP:</span>
                <span>- {{ formatRupiah(totals.totalDp) }}</span>
              </div>
              <div
                v-if="sisaDpOpen > 0"
                class="d-flex justify-space-between text-caption text-medium-emphasis"
              >
                <span>Sisa DP (tetap open di SO):</span>
                <span>{{ formatRupiah(sisaDpOpen) }}</span>
              </div>
              <v-divider class="my-2" />
              <div class="d-flex justify-space-between font-weight-bold text-h6 text-red-invoice">
                <span>Sisa Piutang:</span>
                <span>{{ formatRupiah(sisaPiutangDisplay) }}</span>
              </div>

              <v-divider class="my-3" />
              <div
                class="pa-2 rounded"
                style="background-color: #fff4f4; border: 1px dashed #ffcdd2"
              >
                <div class="text-caption font-weight-bold text-red-darken-4 mb-1">
                  DISKON PEMBULATAN (MAX 500)
                </div>
                <v-text-field
                  id="edtDiskonPembulatan"
                  :model-value="formatRibuan(payment.diskonPembulatan)"
                  @update:model-value="
                    (v) =>
                      onNominalInput(
                        v,
                        'edtDiskonPembulatan',
                        (n) => (payment.diskonPembulatan = n),
                        500
                      )
                  "
                  @focus="onNominalFocus"
                  type="text"
                  inputmode="numeric"
                  placeholder="0"
                  variant="outlined"
                  density="compact"
                  hide-details
                  prefix="Rp"
                  class="text-red-darken-4 text-end"
                />
                <div class="text-error" style="font-size: 9px">
                  *Gunakan jika uang customer kurang sedikit
                </div>
              </div>
            </div>

            <div
              v-if="customerLimit > 0"
              class="pa-3 rounded mt-4"
              :class="
                isPiutangOverLimit
                  ? 'bg-red-lighten-5 border-error'
                  : 'bg-green-lighten-5 border-success'
              "
              style="border: 1px solid"
            >
              <div class="text-caption font-weight-bold d-flex justify-space-between mb-2">
                <span :class="isPiutangOverLimit ? 'text-red' : 'text-green'"
                  >STATUS LIMIT PIUTANG</span
                >
                <v-icon size="small" :color="isPiutangOverLimit ? 'error' : 'success'">
                  {{ isPiutangOverLimit ? "mdi-alert-octagon" : "mdi-check-decagram" }}
                </v-icon>
              </div>

              <div class="d-flex justify-space-between text-caption">
                <span>Limit Maksimal:</span>
                <strong>{{ formatRupiah(customerLimit) }}</strong>
              </div>
              <div class="d-flex justify-space-between text-caption">
                <span>Hutang Berjalan:</span>
                <strong>{{ formatRupiah(customerDebt) }}</strong>
              </div>
              <div class="d-flex justify-space-between text-caption mt-1 pt-1 border-top">
                <span>Belanja Sekarang:</span>
                <strong>{{ formatRupiah(totals.grandTotal) }}</strong>
              </div>

              <v-divider class="my-2" />

              <div
                class="d-flex justify-space-between font-weight-bold"
                :class="isPiutangOverLimit ? 'text-error' : 'text-success'"
              >
                <span>{{ isPiutangOverLimit ? "Over Limit:" : "Sisa Limit:" }}</span>
                <span>{{
                  formatRupiah(Math.abs(customerLimit - customerDebt - totals.grandTotal))
                }}</span>
              </div>
            </div>

            <div class="desktop-form-section total-bayar-box">
              <div class="d-flex justify-space-between">
                <span class="text-subtitle-1">Total Bayar:</span>
                <span class="text-subtitle-1 font-weight-bold">{{ formatRupiah(totalBayar) }}</span>
              </div>
              <v-divider class="my-2" />
              <div class="d-flex justify-space-between text-body-2">
                <span>Kembali:</span>
                <span>{{ formatRupiah(kembali) }}</span>
              </div>
              <div class="d-flex justify-space-between text-body-2">
                <span>Pundi Amal:</span>
                <span>{{ formatRupiah(payment.pundiAmal) }}</span>
              </div>
              <div class="d-flex justify-space-between text-h6 font-weight-bold">
                <span>Netto Kembali:</span>
                <span>{{ formatRupiah(nettoKembali) }}</span>
              </div>
            </div>
          </v-col>

          <v-col cols="12" :md="colSpanMetode">
            <div class="desktop-form-section">
              <div class="field-section-label mb-3">
                <v-icon size="14" class="mr-1">mdi-cash-register</v-icon>
                Metode Pembayaran
                <span class="payment-mode-badge ml-2">{{
                  paymentTab === "karyawan" ? "Potong Gaji Karyawan" : "Umum (Tunai/TF)"
                }}</span>
              </div>

              <v-alert
                v-if="paymentTab === 'karyawan'"
                color="info"
                variant="tonal"
                icon="mdi-account-tie"
                class="mb-4"
                density="compact"
              >
                Mode Khusus: <strong>Potong Gaji Karyawan</strong>
              </v-alert>
              <v-window v-model="paymentTab" class="pt-2">
                <v-window-item value="umum">
                  <v-text-field
                    id="edtTunai"
                    label="Tunai"
                    :model-value="formatRibuan(payment.tunai)"
                    @update:model-value="
                      (v) => onNominalInput(v, 'edtTunai', (n) => (payment.tunai = n))
                    "
                    @focus="onNominalFocus"
                    type="text"
                    inputmode="numeric"
                    placeholder="0"
                    variant="outlined"
                    density="compact"
                    hide-details
                    class="text-end"
                  >
                    <template #prepend-inner>
                      <span class="input-prefix">Rp</span>
                    </template>
                  </v-text-field>
                  <v-row dense class="mt-2">
                    <v-col cols="6"
                      ><v-text-field
                        label="No. Voucher"
                        v-model="payment.voucher.nomor"
                        variant="outlined"
                        density="compact"
                        hide-details
                        @blur="validateVoucher"
                    /></v-col>
                    <v-col cols="6">
                      <v-text-field
                        id="edtVoucherNominal"
                        label="Nominal Voucher"
                        :model-value="formatRibuan(payment.voucher.nominal)"
                        @update:model-value="
                          (v) =>
                            onNominalInput(
                              v,
                              'edtVoucherNominal',
                              (n) => (payment.voucher.nominal = n)
                            )
                        "
                        @focus="onNominalFocus"
                        type="text"
                        inputmode="numeric"
                        placeholder="0"
                        variant="outlined"
                        density="compact"
                        hide-details
                        class="text-end"
                      >
                        <template #prepend-inner>
                          <span class="input-prefix">Rp</span>
                        </template>
                      </v-text-field>
                    </v-col>
                  </v-row>
                  <v-divider class="my-3" />
                  <v-text-field
                    id="edtTransferNominal"
                    label="Transfer / Card"
                    :model-value="formatRibuan(payment.transfer.nominal)"
                    @update:model-value="
                      (v) =>
                        onNominalInput(
                          v,
                          'edtTransferNominal',
                          (n) => (payment.transfer.nominal = n || null)
                        )
                    "
                    @focus="onNominalFocus"
                    type="text"
                    inputmode="numeric"
                    placeholder="0"
                    variant="outlined"
                    density="compact"
                    hide-details
                    class="text-end"
                  >
                    <template #prepend-inner>
                      <span class="input-prefix">Rp</span>
                    </template>
                  </v-text-field>

                  <v-text-field
                    label="Akun Bank (TF)"
                    :model-value="`${payment.transfer.akun.kode || ''} - ${
                      payment.transfer.akun.nama || ''
                    }`"
                    readonly
                    @click="openTransferSearch"
                    prepend-inner-icon="mdi-magnify"
                    variant="outlined"
                    density="compact"
                    hide-details
                  />
                  <v-text-field
                    label="Tgl. Transfer"
                    v-model="payment.transfer.tanggal"
                    type="date"
                    variant="outlined"
                    density="compact"
                    hide-details
                  />
                  <v-divider class="my-3" />
                  <v-text-field
                    id="edtQrisNominal"
                    label="QRIS / E-Wallet"
                    :model-value="formatRibuan(payment.qris.nominal)"
                    @update:model-value="
                      (v) =>
                        onNominalInput(
                          v,
                          'edtQrisNominal',
                          (n) => (payment.qris.nominal = n || null)
                        )
                    "
                    @focus="onNominalFocus"
                    type="text"
                    inputmode="numeric"
                    placeholder="0"
                    variant="outlined"
                    density="compact"
                    hide-details
                    class="text-end"
                    :readonly="!payment.qris.akun.kode"
                    :hint="!payment.qris.akun.kode ? 'Pilih Akun QRIS dulu!' : ''"
                    persistent-hint
                  >
                    <template #prepend-inner>
                      <v-icon v-if="!payment.qris.akun.kode" color="error" size="small"
                        >mdi-lock</v-icon
                      >
                      <span class="input-prefix" v-else>Rp</span>
                    </template>
                  </v-text-field>

                  <v-text-field
                    label="Akun QRIS"
                    :model-value="
                      payment.qris.akun.kode
                        ? `${payment.qris.akun.kode} - ${payment.qris.akun.nama}`
                        : ''
                    "
                    placeholder="Klik untuk pilih rekening QRIS..."
                    readonly
                    @click="openQrisSearch"
                    prepend-inner-icon="mdi-qrcode-scan"
                    variant="outlined"
                    density="compact"
                    class="mt-1"
                    :error="!payment.qris.akun.kode && (payment.qris.nominal || 0) > 0"
                  />
                  <v-row dense>
                    <v-col cols="6"
                      ><v-text-field
                        label="No. Retur"
                        v-model="payment.retur.nomor"
                        variant="outlined"
                        density="compact"
                        hide-details
                        readonly
                        @click="dialogs.returJualSearch = true"
                        @keydown.f1.prevent="dialogs.returJualSearch = true"
                        prepend-inner-icon="mdi-magnify"
                      ></v-text-field>
                    </v-col>
                    <v-col cols="6"
                      ><v-text-field
                        id="edtReturNominal"
                        label="Nominal Retur"
                        :model-value="formatRibuan(payment.retur.nominal)"
                        @update:model-value="
                          (v) =>
                            onNominalInput(v, 'edtReturNominal', (n) => (payment.retur.nominal = n))
                        "
                        @focus="onNominalFocus"
                        type="text"
                        inputmode="numeric"
                        placeholder="0"
                        variant="outlined"
                        density="compact"
                        hide-details
                        class="text-end"
                      >
                        <template #prepend-inner>
                          <span class="input-prefix">Rp</span>
                        </template>
                      </v-text-field>
                    </v-col>
                  </v-row>
                </v-window-item>
                <v-window-item value="karyawan">
                  <v-row dense>
                    <v-col cols="12">
                      <v-autocomplete
                        label="Cari Karyawan (Ketik Nama / NIK)"
                        placeholder="Ketik minimal 3 karakter..."
                        v-model="karyawan.nik"
                        :items="karyawanList"
                        :loading="isSearchingKaryawan"
                        item-title="kar_nama"
                        item-value="kar_nik"
                        variant="outlined"
                        density="compact"
                        hide-details="auto"
                        clearable
                        no-filter
                        return-object
                        @update:search="onSearchKaryawan"
                        @update:model-value="onSelectKaryawan"
                      >
                        <template v-slot:item="{ props, item }">
                          <v-list-item
                            v-bind="props"
                            :title="item.raw.kar_nama"
                            :subtitle="item.raw.kar_nik"
                          >
                            <template v-slot:prepend>
                              <v-icon icon="mdi-account-tie" color="primary"></v-icon>
                            </template>
                          </v-list-item>
                        </template>

                        <template v-slot:selection="{ item }">
                          <span
                            class="text-body-2 text-high-emphasis text-truncate"
                            style="width: 100%; max-width: 100%; display: block"
                          >
                            <strong>{{ item.raw.kar_nik }}</strong> - {{ item.raw.kar_nama }}
                          </span>
                        </template>
                      </v-autocomplete>
                    </v-col>

                    <v-col cols="12" v-if="karyawan.isValid">
                      <v-card variant="tonal" color="info" class="mt-2">
                        <v-card-text>
                          <div class="text-subtitle-2 font-weight-bold">{{ karyawan.nama }}</div>
                          <div class="text-caption mb-2">{{ karyawan.alamat }}</div>

                          <v-divider class="mb-2"></v-divider>

                          <div class="d-flex justify-space-between text-caption">
                            <span>Limit Bulanan:</span>
                            <strong>{{ formatRupiah(500000) }}</strong>
                          </div>
                          <div class="d-flex justify-space-between text-caption">
                            <span>Terpakai Bulan Ini:</span>
                            <strong>{{ formatRupiah(karyawan.terpakai) }}</strong>
                          </div>
                          <div class="d-flex justify-space-between text-caption mt-1">
                            <span>Transaksi Ini:</span>
                            <strong>{{ formatRupiah(totals.grandTotal) }}</strong>
                          </div>

                          <v-divider class="my-2"></v-divider>

                          <div
                            class="d-flex justify-space-between font-weight-bold"
                            :class="isOverLimit ? 'text-red' : 'text-success'"
                          >
                            <span>Status Limit:</span>
                            <span>{{
                              isOverLimit ? "MELEBIHI LIMIT (Butuh Otorisasi)" : "AMAN"
                            }}</span>
                          </div>
                        </v-card-text>
                      </v-card>
                    </v-col>
                  </v-row>
                </v-window-item>
              </v-window>
            </div>
          </v-col>
          <v-col cols="12" :md="colSpanPackaging">
            <div class="desktop-form-section">
              <div class="field-section-label field-section-label-teal mb-3">
                <v-icon size="14" class="mr-1" color="teal">mdi-package-variant-closed</v-icon>
                Tambah Packaging
              </div>

              <div v-if="isLoadingPackaging" class="text-center py-4">
                <v-progress-circular indeterminate color="teal" size="24" />
              </div>

              <div v-else>
                <!-- Grid 2 Kolom -->
                <div
                  class="py-4 px-2"
                  style="
                    display: grid;
                    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
                    gap: 16px;
                    justify-items: center;
                  "
                >
                  <div
                    v-for="item in packagingList.filter((p) => p.stok > 0)"
                    :key="item.kode"
                    class="d-flex flex-column align-center cursor-pointer"
                    style="width: 100%; max-width: 140px"
                  >
                    <!-- Wrapper Gambar dengan Badge Angka -->
                    <v-badge
                      :content="item.qty"
                      :model-value="item.qty > 0"
                      color="teal"
                      offset-x="10"
                      offset-y="10"
                    >
                      <div
                        class="packaging-wrapper mb-2"
                        :class="{ 'active-packaging': item.qty > 0 }"
                        @click="
                          item.qty++;
                          onPackagingQtyChange(item);
                        "
                      >
                        <!-- Gambar proporsional 95x95 -->
                        <v-img :src="getPackagingImage(item.nama)" width="95" height="95"></v-img>
                      </div>
                    </v-badge>

                    <!-- Teks dengan batasan 3 baris agar tingginya rata -->
                    <div
                      class="text-center font-weight-bold text-uppercase text-black px-1"
                      style="
                        font-size: 10px;
                        line-height: 1.3;
                        height: 38px;
                        overflow: hidden;
                        display: -webkit-box;
                        -webkit-line-clamp: 3;
                        line-clamp: 3;
                        -webkit-box-orient: vertical;
                      "
                      :title="item.nama"
                    >
                      {{ item.nama }}
                    </div>

                    <!-- Tombol Minus (langsung di bawah teks) -->
                    <div style="height: 28px" class="mt-1">
                      <v-btn
                        v-if="item.qty > 0"
                        icon="mdi-minus"
                        size="small"
                        variant="flat"
                        color="red-lighten-4"
                        class="text-red-darken-2"
                        style="width: 26px; height: 26px; min-height: 26px"
                        @click.stop="
                          item.qty--;
                          onPackagingQtyChange(item);
                        "
                      ></v-btn>
                    </div>
                  </div>
                </div>

                <div
                  v-if="packagingList.filter((p) => p.stok > 0).length === 0"
                  class="text-center text-caption text-grey py-3"
                >
                  Tidak ada stok packaging tersedia
                </div>

                <v-divider class="my-3" />
                <div class="d-flex justify-space-between text-caption font-weight-bold px-2 py-1">
                  <span class="text-black text-subtitle-2"
                    >Total Packaging ({{ totalPackagingPcs }} pcs):</span
                  >
                  <span class="text-teal text-subtitle-2">{{
                    totalPackaging > 0 ? formatRupiah(totalPackaging) : "0"
                  }}</span>
                </div>
              </div>
            </div>
          </v-col>
        </v-row>
      </v-card-text>

      <v-divider />
      <v-card-actions class="pa-4">
        <v-spacer />
        <v-btn @click="$emit('close')" :disabled="isSaving">Batal</v-btn>
        <v-btn
          class="btn-primary-red"
          variant="flat"
          @click="handleFinalSave"
          :loading="isSaving"
          :disabled="isSaving"
          prepend-icon="mdi-check-circle"
          size="large"
        >
          Simpan Pembayaran & Invoice
        </v-btn>
      </v-card-actions>
    </v-card>

    <RekeningSearchModal
      v-if="dialogs.rekeningSearch"
      :cabang="invoiceHeader.gudang.kode"
      @close="dialogs.rekeningSearch = false"
      @selected="onRekeningSelected"
    />
    <AuthorizationModal
      v-if="authDialog.show"
      :title="authDialog.title"
      :jenis="authDialog.jenis"
      :nominal="authDialog.nominal"
      :transaksi="authDialog.transaksi"
      :keterangan="authDialog.keterangan"
      @close="handleAuthClose"
      @success="handleAuthSuccess"
    />
    <v-dialog v-model="isWaitingAuth" max-width="380" persistent>
      <v-card class="pa-4 text-center">
        <v-progress-circular indeterminate color="red-darken-4" class="mb-3" />
        <div class="text-subtitle-2 font-weight-bold">Menunggu ACC Manager</div>
        <div class="text-caption mt-2">
          Invoice belum tersimpan dan akan tersimpan otomatis begitu disetujui. Anda boleh menutup
          jendela ini, ACC tetap diproses. Setelah disetujui, tekan Simpan lagi.
        </div>
        <v-card-actions class="justify-center mt-2">
          <v-btn variant="text" @click="isWaitingAuth = false">Tutup</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
    <PrintOptionModal
      v-if="isPrintOptionVisible"
      :options="['a4', 'kasir', 'wa']"
      @close="onPrintModalClose"
      @select="handlePrintSelection"
    />
    <ReturJualSearchModal
      v-if="dialogs.returJualSearch"
      :customer-kode="invoiceHeader.customer.kode"
      :invoice-nomor="invoiceHeader.nomor"
      @close="dialogs.returJualSearch = false"
      @selected="onReturSelected"
    />
  </v-dialog>

  <v-dialog v-model="isKasirPreviewVisible" max-width="400px" persistent>
    <v-card>
      <v-toolbar color="blue-grey" density="compact">
        <v-toolbar-title class="text-subtitle-1">Pratinjau Struk Kasir</v-toolbar-title>
        <v-spacer />
        <v-btn icon="mdi-close" @click="closeKasirPreview" />
      </v-toolbar>

      <v-card-text class="pa-4">
        <div id="kasir-print-area">
          <div v-if="printKasirData" class="receipt">
            <div class="header text-center">
              <img v-if="appLogo" :src="appLogo" alt="Logo" class="logo" />
              <strong>{{ printKasirData.header.perush_nama }}</strong>
              <div>{{ printKasirData.header.perush_alamat }}</div>
              <div>{{ printKasirData.header.perush_telp }}</div>
            </div>
            <div class="info">
              <div>NoBon: {{ printKasirData.header.inv_nomor }}</div>
              <div>
                Tgl: {{ printKasirData.header.created }} {{ printKasirData.header.user_create }}
              </div>
            </div>
            <div class="items">
              <div
                v-for="item in printKasirData?.details"
                :key="item.invd_kode"
                class="item"
                :class="{ 'item-discounted': (item.invd_diskon || 0) > 0 }"
              >
                <div>{{ item.nama_barang }} ({{ item.invd_ukuran }})</div>

                <template v-if="(item.invd_diskon || 0) > 0">
                  <div class="item-details discounted">
                    <span class="line-through">
                      {{ item.invd_jumlah }} x
                      {{ formatRupiah(item.invd_harga + (item.invd_diskon || 0)) }}
                    </span>
                    <span class="line-through">
                      {{
                        formatRupiah((item.invd_harga + (item.invd_diskon || 0)) * item.invd_jumlah)
                      }}
                    </span>
                  </div>
                  <div class="item-details">
                    <span>
                      {{ item.invd_jumlah }} x {{ formatRupiah(item.invd_harga) }}
                      <small class="discount-label"
                        >(Promo -{{ formatRupiah(item.invd_diskon || 0) }}/pcs)</small
                      >
                    </span>
                    <span>{{ formatRupiah(item.total) }}</span>
                  </div>
                </template>

                <template v-else>
                  <div class="item-details">
                    <span>{{ item.invd_jumlah }} x {{ formatRupiah(item.invd_harga) }}</span>
                    <span>{{ formatRupiah(item.total) }}</span>
                  </div>
                </template>
              </div>
            </div>
            <div class="summary">
              <div class="summary-item">
                <span>Total (Sebelum Diskon)</span>
                <span>{{ formatRupiah(printKasirData.header.summary.subTotal || 0) }}</span>
              </div>

              <div v-if="(printKasirData.header.summary.diskon || 0) > 0" class="summary-item">
                <span>Total Diskon</span>
                <span>-{{ formatRupiah(printKasirData.header.summary.diskon || 0) }}</span>
              </div>

              <div class="summary-item">
                <span>Netto (Setelah Diskon)</span>
                <span>{{ formatRupiah(printKasirData.header.summary.netto || 0) }}</span>
              </div>

              <div class="summary-item">
                <span>Biaya Kirim </span
                ><span>{{ formatRupiah(printKasirData.header.summary.biayaKirim || 0) }}</span>
              </div>

              <div class="summary-item grand-total">
                <span>Grand Total </span
                ><span>{{ formatRupiah(printKasirData.header.summary.grandTotal || 0) }}</span>
              </div>
              <div class="summary-item">
                <span>Bayar </span
                ><span>{{ formatRupiah(printKasirData.header.summary.bayar || 0) }}</span>
              </div>
              <div class="summary-item" v-if="printKasirData.header.summary.pundiAmal">
                <span>Pundi Amal </span>
                <span>{{ formatRupiah(printKasirData.header.summary.pundiAmal || 0) }}</span>
              </div>
              <div class="summary-item">
                <span>Kembali </span
                ><span>{{ formatRupiah(printKasirData.header.summary.kembali || 0) }}</span>
              </div>
            </div>
            <div class="footer text-center">
              <div
                v-if="printKasirData.header.gdg_transferbank || printKasirData.header.gdg_akun"
                class="bank-info"
              >
                Transfer: {{ printKasirData.header.gdg_transferbank }}<br />
                {{ printKasirData.header.gdg_akun }}
              </div>

              <div v-if="printKasirData.header.gdg_inv_komplain" class="complain-info">
                Layanan Komplain & Bantuan:<br />
                {{ printKasirData.header.gdg_inv_komplain }}
              </div>
              <div class="donation-text">
                Dengan membeli produk kaosan ini, Kaosan telah menyisihkan/peduli dengan sesama yg
                membutuhkan sebesar Rp {{ formatRupiah(hitungPundiAmal(printKasirData.details)) }}
              </div>
              <div>BARANG YANG SUDAH DIBELI TIDAK BISA DIKEMBALIKAN</div>
              <div>TERIMAKASIH ATAS KUNJUNGAN ANDA</div>
              <div class="social-media">
                <div class="social-item">
                  <img :src="igLogo" alt="Instagram" />
                  <span>{{ printKasirData.header.gdg_inv_instagram }}</span>
                </div>
                <div class="social-item">
                  <img :src="fbLogo" alt="Facebook" />
                  <span>{{ printKasirData.header.gdg_inv_fb }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </v-card-text>

      <v-card-actions class="pa-4 dialog-footer">
        <v-spacer />
        <v-btn variant="text" @click="closeKasirPreview">Tutup</v-btn>
        <v-btn color="primary" @click="triggerBrowserPrint" prepend-icon="mdi-printer">
          Cetak Struk
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <CustomerVisitDialog
    v-model="isVisitDialogVisible"
    @select="handleSelectVisit"
    @cancel="handleCancelVisit"
  />
</template>

<style scoped>
/* Menargetkan semua komponen di dalam kartu dialog */
.v-card :deep(.v-label) {
  font-size: 11px !important;
}

.v-card :deep(input),
.v-card :deep(textarea),
.v-card :deep(.v-select__selection-text) {
  font-size: 11px !important;
}

/* Mengatur jarak antar field agar lebih rapat */
.desktop-form-section :deep(.v-input) {
  margin-bottom: 8px !important;
}

/* Merapikan tampilan summary total */
.totals-summary {
  background-color: #f7f9fc;
  border-radius: 4px;
  border: 1px solid #e0e0e0;
}

.input-prefix {
  font-size: 11px;
  color: #555;
  margin-right: 8px;
  align-self: center;
  /* Memastikan 'Rp' di tengah secara vertikal */
}

.text-end :deep(input) {
  text-align: right;
}

.item-discounted {
  margin-bottom: 2px;
}

.item-details.discounted {
  color: #888;
  font-size: 8pt;
}

.line-through {
  text-decoration: line-through;
}

.discount-label {
  color: #c62828;
  font-weight: bold;
  font-size: 8pt;
  margin-left: 3px;
}

.summary-item span:first-child {
  color: #444;
}

.summary-item span:last-child {
  font-weight: 500;
}

.summary-item:nth-child(2) span:last-child {
  color: #c62828;
  /* Merah untuk diskon */
}

.summary-item:nth-child(3) span:last-child {
  color: #2e7d32;
  /* Hijau untuk netto */
}

/* Efek Gambar Packaging Transparan */
.packaging-wrapper {
  transition: transform 0.2s ease, filter 0.2s ease, background-color 0.2s ease;
  border-radius: 12px;
  padding: 8px;
  border: 2px solid transparent;
}

.packaging-wrapper:hover {
  transform: scale(1.1);
  /* Menggunakan drop-shadow agar bayangan mengikuti bentuk asli PNG (bukan kotak) */
  filter: drop-shadow(0 6px 8px rgba(0, 0, 0, 0.15));
}

.active-packaging {
  border: 2px solid #00897b;
  background-color: rgba(0, 137, 123, 0.05); /* Highlight teal super tipis */
  transform: scale(1.05);
  filter: drop-shadow(0 4px 6px rgba(0, 137, 123, 0.2));
}

/* ===============================
   KASIR PREVIEW — SAMA DENGAN CETAK
   =============================== */

#kasir-print-area {
  display: flex;
  justify-content: center;
  background-color: #ffffff;
  padding: 0;
}

#kasir-print-area .receipt {
  width: 58mm;
  padding: 3mm 5mm;
  font-family: "Roboto Mono", monospace;
  font-size: 9pt;
  color: #000000;
  background: white;
}

#kasir-print-area .text-center {
  text-align: center;
}

#kasir-print-area .logo {
  max-width: 12mm;
  display: block;
  margin: 0 auto 5px;
}

#kasir-print-area .info,
#kasir-print-area .items,
#kasir-print-area .summary,
#kasir-print-area .footer {
  border-top: 1px dashed #000;
  padding-top: 5px;
  margin-top: 5px;
}

#kasir-print-area .item-details,
#kasir-print-area .summary-item {
  display: flex;
  justify-content: space-between;
}

#kasir-print-area .grand-total {
  font-weight: bold;
}

#kasir-print-area * {
  color: #000 !important;
}

#kasir-print-area .donation-text {
  margin-top: 6px;
  margin-bottom: 6px;
  padding: 4px 0;
  text-align: center;
  font-size: 8pt;
  font-weight: bold;
  border-top: 1px dashed black;
  border-bottom: 1px dashed black;
}

#kasir-print-area .social-media {
  display: flex;
  justify-content: center;
  gap: 8px;
  flex-wrap: wrap;
}

#kasir-print-area .social-item img {
  height: 8px;
}

#kasir-print-area .amount-right {
  text-align: right;
  white-space: nowrap;
  min-width: 28mm;
  display: inline-block;
}

#kasir-print-area .complain-info {
  margin-top: 5px;
  margin-bottom: 5px;
  padding: 5px 0;
  text-align: center;
  font-weight: bold;
  border-bottom: 1px dashed black;
  font-size: 8pt;
}

/* ══════════════ HEADER MODAL (tema merah) ══════════════ */
.payment-modal-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px 14px 20px;
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%);
}

.header-icon-circle {
  flex-shrink: 0;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.22);
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(255, 255, 255, 0.3);
}

.header-text {
  flex-grow: 1;
  min-width: 0;
}

.header-title {
  color: white;
  font-size: 16px;
  font-weight: 800;
  line-height: 1.3;
}

.header-subtitle {
  color: rgba(255, 255, 255, 0.85);
  font-size: 11.5px;
  font-weight: 500;
  margin-top: 1px;
}

.status-strip {
  padding: 6px 10px;
  font-size: 11px;
  line-height: 1.35;
  border-radius: 4px;
  border-left: 3px solid transparent;
}

.strip-warning {
  background-color: #fff8e1;
  border-color: #ef6c00;
  color: #e65100;
}

/* ══════════════ SECTION LABELS ══════════════ */
.field-section-label {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  font-size: 10.5px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.6px;
  color: #b71c1c;
  border-bottom: 1.5px solid rgba(183, 28, 28, 0.2);
  padding-bottom: 6px;
}

.field-section-label-teal {
  color: #00897b;
  border-bottom-color: rgba(0, 137, 123, 0.25);
}

.payment-mode-badge {
  font-size: 10px;
  font-weight: 700;
  color: #b71c1c;
  background-color: rgba(183, 28, 28, 0.08);
  padding: 2px 8px;
  border-radius: 10px;
  text-transform: none;
  letter-spacing: 0;
}

/* ══════════════ ACCENT COLORS ══════════════ */
.text-red-invoice {
  color: #b71c1c !important;
}

/* ══════════════ TOTAL BAYAR BOX ══════════════ */
.total-bayar-box {
  background: linear-gradient(
    135deg,
    rgba(183, 28, 28, 0.05) 0%,
    rgba(142, 0, 0, 0.02) 100%
  ) !important;
  border: 1px solid rgba(183, 28, 28, 0.15);
  border-left: 4px solid #b71c1c;
}

/* ══════════════ TOMBOL SIMPAN ══════════════ */
.btn-primary-red {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
}
.btn-primary-red:hover {
  filter: brightness(1.08);
}

/* ══════════════ FOCUS FIELD MERAH ══════════════ */
.v-card :deep(.v-field--focused .v-field__outline) {
  color: #b71c1c !important;
}
.v-card :deep(.v-field--focused .v-label) {
  color: #b71c1c !important;
}

/* ══════════════ DESKTOP-FORM-SECTION AKSEN KIRI ══════════════ */
.desktop-form-section {
  border-radius: 8px;
}
</style>
