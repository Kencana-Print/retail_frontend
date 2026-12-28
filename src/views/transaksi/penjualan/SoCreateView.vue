<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, watch, nextTick, reactive } from "vue";
import { useRoute, useRouter } from "vue-router";
import api from "@/services/api";
import PageLayout from "@/components/PageLayout.vue";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import { useUnsavedChanges } from "@/composables/useUnsavedChanges";
import { format, addDays, isValid } from "date-fns";
import type { AxiosError } from "axios";
import axios from "axios";
import { formatRupiah } from "@/utils/formatRupiah";
import { useAutoPromo } from "@/composables/useAutoPromo";
import { useCustomerVisit } from "@/composables/useCustomerVisit";
import { useAuthPolling } from "@/composables/useAuthPolling";
import AuthWaitingDialog from "@/components/AuthWaitingDialog.vue";
import { useFreeGift } from "@/composables/useFreeGift";
import {
  PROMO_ANNIVERSARY_B3G1,
  isMapsPersen,
  getMapsPersen,
  mapsNamaPromo,
  mapsSuffix,
  stripMapsNama,
} from "@/constants/promoConfig";

// Impor semua komponen modal yang akan digunakan
import CustomerSearchModal from "@/components/lookup/CustomerSearchModal.vue";
import GudangSearchModal from "@/components/lookup/GudangSearchModal.vue";
import SalesCounterSearchModal from "@/components/lookup/SalesCounterSearchModal.vue";
import ProductSearchModal from "@/components/lookup/ProductSearchModal.vue";
import PenawaranSearchModal from "@/components/lookup/PenawaranSearchModal.vue";
import SoDtfSearchModal from "@/components/lookup/SoDtfSearchModal.vue";
import PriceProposalSearchModal from "@/components/lookup/PriceProposalSearchModal.vue";
import AuthorizationModal from "@/components/modal/AuthorizationModal.vue";
import DpInputModal from "@/components/modal/DpInputModal.vue";
import CustomerForm from "@/components/form/CustomerForm.vue";
import DpListModal from "@/components/modal/DpListModal.vue";
import DiscountCostModal from "@/components/modal/DiscountCostModal.vue";
import JenisOrderModal from "@/components/modal/JenisOrderModal.vue";
import PromoSearchModal from "@/components/lookup/PromoSearchModal.vue"; // [BARU]
import PromoBonusModal from "@/components/modal/PromoBonusModal.vue"; // [BARU]
// import SpkDialog from "@/components/dialog/SpkDialog.vue";
import MemberForm from "@/components/form/MemberForm.vue";
import DiscountConfirmationDialog from "@/components/dialog/DiscountConfirmationDialog.vue";
import CustomerVisitDialog from "@/components/dialog/CustomerVisitDialog.vue";
import ProductSidePanel from "@/components/panel/ProductSidePanel.vue";
import type { ProductPanelSelection } from "@/components/panel/ProductSidePanel.vue";

const router = useRouter();
const route = useRoute();
const toast = useToast();
const authStore = useAuthStore();
const uiStore = useUiStore();
const { markAsSaved } = useUnsavedChanges();
const MENU_ID = "26";

const { isVisitDialogVisible, checkAndPromptVisit, handleSelectVisit, handleCancelVisit } =
  useCustomerVisit();

// --- Interfaces ---
interface SoItem {
  id: number | string;
  kode: string;
  nama: string;
  kategori?: string;
  ukuran: string;
  stok: number;
  jumlah: number;
  harga: number;
  diskonPersen: number;
  diskonRp: number;
  total: number;
  barcode: string;
  noSoDtf: string;
  noPengajuanHarga: string;
  pin: string;
  isCustomOrder?: boolean;
  isJasa?: boolean;

  ukuranKaos?: { ukuran: string; jumlah: number; harga: number }[];
  titikCetak?: { keterangan: string; sizeCetak: string; panjang: number; lebar: number }[];
  sourceItems?: { kode: string; nama: string; ukuran: string; jumlah: number }[];

  sod_custom?: string;
  sod_custom_nama?: string;
  sod_custom_data?: string;

  terhitungPromo: boolean;

  scannedQty: number; // Jumlah yang benar-benar sudah discan/fisik siap
  isReady: boolean; // Flag jika scannedQty == jumlah (order)
  promo?: string;
  _isHargaEditable?: boolean;

  mutatedQty?: number; // Saldo yang sudah dimutasi
  isMutated?: boolean; // Flag pengunci UI
  isLhk?: boolean;
  isFreeGift?: boolean;
  _oldJumlah?: number;
  phStatus?: string;
  dbLineId?: string; // id baris dari database (kosong untuk baris baru yang belum tersimpan)
  qtyDb?: number; // qty baris di database saat dimuat
  qtyDitagih?: number; // qty baris yang sudah masuk invoice aktif
}

// Interface baru untuk Record Adjustment
interface SoAdjustmentLog {
  id: string | number;
  timestamp: string;
  kode: string;
  nama: string;
  ukuran: string; // Tambah ukuran agar spesifik
  qty: number;
  type: "SCAN" | "MANUAL_ADD" | "MANUAL_SUB" | "DELETE"; // Sesuaikan ENUM DB
  user: string;
  reason: string;
  isNew?: boolean; // Penanda untuk backend mana log yang baru
}

// // Interface untuk data item promo dari backend
// interface PromoItemRule {
//   kode: string;
//   ukuran: string;
//   discPersen: number;
//   discRp: number;
// }

// Interface untuk item bonus yang dipilih dari modal
interface BonusItemSelection {
  kode: string;
  nama: string;
  ukuran: string;
  stok: number;
}

interface DpItem {
  nomor: string;
  jenis: string;
  posting: string;
  fsk: string;
  nominal: number;
}

interface Customer {
  kode: string;
  nama: string;
  alamat?: string;
  kota?: string;
  telp?: string;
  discountRule?: {
    nominal: number;
    diskon1: number;
    diskon2: number;
  };
  level_kode: string; // tambahan
  level_nama: string; // tambahan
  top: number; // tambahan
  franchise: "Y" | "N";
}

interface SoItemApi {
  kode: string;
  nama: string;
  kategori?: string;
  ukuran: string;
  stok: number;
  jumlah: number | null;
  harga: number | null;
  diskonPersen: number;
  diskonRp: number;
  total: number;
  barcode: string;
  noSoDtf: string;
  noPengajuanHarga: string;
  pin: string;
  harga3?: number;
  dbLineId?: string;

  sod_custom?: string;
  sod_custom_data?: string;
  sod_scanned?: number;
  mutatedQty?: number;
  sod_custom_nama?: string;
  sod_is_free_gift?: string;
}

// interface Item {
//   id: number;
//   kode: string;
//   nama: string;
//   kategori: string;
//   ukuran: string;
//   stok: number;
//   jumlah: number;
//   harga: number;
//   diskonPersen: number;
//   diskonRp: number;
//   total: number;
//   barcode: string;
//   noSoDtf: string;
//   noPengajuanHarga: string;
//   pin: string;

//   isCustomOrder?: boolean;

//   ukuranKaos?: { ukuran: string; jumlah: number; harga: number }[];
//   titikCetak?: { keterangan: string; sizeCetak: string; panjang: number; lebar: number }[];

//   /** 🔥 Tambahkan ini */
//   sourceItems?: {
//     kode: string;
//     nama: string;
//     ukuran: string;
//     jumlah: number;
//   }[];

//   /** 🔥 Flag custom dari backend */
//   sod_custom?: string;
//   sod_custom_nama?: string;
//   sod_custom_data?: string;
// }

// 2. Gunakan PenawaranDetail yang sebelumnya "unused" untuk mapping detail dari API
interface PenawaranDetailApi {
  pend_kode: string;
  nama_barang: string;
  pend_ukuran: string;
  pend_jumlah: number;
  pend_harga: number;
  pend_disc: number;
  pend_diskon: number;
  pend_custom: "Y" | "N";
  pend_custom_data?: string | null;
  stok?: number;
  kategori?: string;
  barcode?: string;
  pend_sd_nomor?: string;
  pend_ph_nomor?: string;
  pend_is_free_gift?: string | boolean | null;
}

interface SourceItem {
  kode: string;
  nama: string;
  ukuran: string;
  jumlah: number;
}

interface CustomTechData {
  ukuranKaos?: { ukuran: string; jumlah: number; harga: number }[];
  titikCetak?: { keterangan: string; sizeCetak: string; panjang: number; lebar: number }[];
  sourceItems?: SourceItem[];
}

interface SoDtfDetail {
  sd_nomor: string;
  nama: string;
  ukuran: string;
  jumlah: number;
  harga: number;
  total: number;
}

interface PriceProposalHeader {
  ph_nomor: string;
  ph_diskon: number;
}

interface PriceProposalDetail {
  kode: string;
  nama: string;
  ukuran: string;
  stok: number;
  jumlah: number;
  harga: number;
  total: number;
  barcode: string;
}

interface JenisOrderSaved {
  namaOrder: string;
  jenisOrder: string;
  namaBarang: string;
  kodeBarang: string;
  totalJumlah: number;
  totalHarga: number;

  customData: {
    ukuranKaos: { ukuran: string; jumlah: number; harga: number }[];
    titikCetak: { keterangan: string; sizeCetak: string; panjang: number; lebar: number }[];
    hargaPerCm: number;
  };
}

interface AuthDialogState {
  show: boolean;
  title: string;
  jenis: string;
  nominal: number;
  transaksi?: string;
  barcode?: string;
  keterangan?: string;
  onSuccess: (data: { authNomor: string; approver: string }) => void;
  onCancel: () => void;
}

// Tambahkan interface ini di bagian atas bersama interface lainnya
interface CustomerLookupResult {
  kode?: string;
  cus_kode?: string;
  nama?: string;
  cus_nama?: string;
  alamat?: string;
  cus_alamat?: string;
  kota?: string;
  cus_kota?: string;
  telp?: string;
  cus_telp?: string;
  level_kode?: string;
  cus_level?: string;
  level_nama?: string;
  cus_level_nama?: string;
  top?: number;
  cus_top?: number;
  franchise?: "Y" | "N";
  cus_franchise?: "Y" | "N";
}

interface DpApiResult {
  nomor: string;
  jenis: string;
  nominal: number;
  posting?: string;
  fsk?: string;
}

interface MemberData {
  nik?: string;
  hp?: string;
  nama: string;
  alamat: string;
  gender: string;
  usia: number;
  referensi: string;
}

interface OpenDocItem {
  nomor: string;
  tanggal: string;
  cabang: string;
}

interface OpenDocsResult {
  penawaran: OpenDocItem[];
  suratPesanan: OpenDocItem[];
}

const audioSuccess = new Audio("/audio/beep_success.mp3");
const audioError = new Audio("/audio/beep_error.mp3");

// --- State ---
const isEditMode = computed(() => !!route.params.nomor);
const pageTitle = computed(() =>
  header.value.isMarketplace
    ? "Pesanan Marketplace"
    : isEditMode.value
    ? "Ubah Surat Pesanan"
    : "Buat Surat Pesanan"
);
const isViewMode = computed(() => route.query.mode === "view");
const isReadonly = computed(() => isViewMode.value || isSavingDisabled.value);
// const statusDpText = computed(() => {
//   if (footer.value.totalDp >= footer.value.minimalDp || footer.value.pinTanpaDp) {
//     return "DP Memenuhi Syarat/Ada Otorisasi";
//   }
//   return "DP Belum Cukup";
// });
const requiredPermission = computed(() => (isEditMode.value ? "edit" : "insert"));
// Kode SAMPLE-xxxx (biaya sample): bukan barang stok, tidak lewat verifikasi scan
const isKodeSample = (kode?: string): boolean => (kode || "").toUpperCase().startsWith("SAMPLE");
const allVerified = computed(() => {
  const validItems = items.value.filter((i) => i.kode && !i.isJasa);
  if (validItems.length === 0) return false;
  return validItems.every((item) => (item.scannedQty || 0) >= (item.jumlah || 0));
});
// const hasReadyItems = computed(() => {
//   return items.value.some((item) => (item.scannedQty || 0) > 0);
// });
const adaBarangSiapTagih = computed(() => {
  const semuaBaris = items.value.filter((i) => i.kode);
  if (semuaBaris.length === 0) return false;

  const baris = semuaBaris.filter((i) => !i.isJasa);
  const barangStok = baris.filter((i) => i.kode !== "CUSTOM" && !i.isCustomOrder && !i.noSoDtf);
  // SO tanpa barang stok (hanya jasa/file design/custom/SO DTF): jangan diblok di client
  if (barangStok.length === 0) return true;
  return barangStok.some((i) => i.isMutated === true);
});
const isLoading = ref(true);
const isSaving = ref(false);
const isInitialLoad = ref(false);
const isSavingDisabled = ref(false);
// --- KPR: SO jadi dasar invoice, cek limit piutang + ACC Manager saat simpan ---
const KPR_GUDANG = "KPR";
// Harus sama dengan KPR_SO_MULAI_BERLAKU di soFormService.js
const KPR_SO_MULAI_BERLAKU = "2026-12-10";

interface KprInfo {
  perluAcc: boolean;
  alasan: "TANPA_LIMIT" | "OVER_LIMIT" | null;
  limit: number;
  piutang: number;
  terbuka: number;
  nominal: number;
  pemakaian: number;
}

const { startGlobalPolling } = useAuthPolling();
const isWaitingKprAuth = ref(false);
const statusAccKpr = ref<"MENUNGGU" | "ACC" | "DITOLAK" | null>(null);

const isSoKpr = computed(
  () => header.value.gudang?.kode === KPR_GUDANG && header.value.tanggal >= KPR_SO_MULAI_BERLAKU
);

// calculateTotals selalu mengisi statusSo = "AKTIF", jadi status ACC KPR ditampilkan terpisah
const statusSoTampil = computed(() => {
  if (isSoKpr.value && statusAccKpr.value === "MENUNGGU") return "MENUNGGU ACC";
  if (isSoKpr.value && statusAccKpr.value === "DITOLAK") return "DITOLAK (PASIF)";
  return header.value.statusSo;
});

const keBrowseSo = () => {
  isWaitingKprAuth.value = false;
  router.back();
};

const requestKprAuth = async (soNomor: string, kpr: KprInfo) => {
  const alasan =
    kpr.alasan === "TANPA_LIMIT" ? "Customer tanpa limit piutang" : "Melebihi limit piutang";
  try {
    const res = await api.post<{ authNomor: string }>("/auth-pin/request", {
      transaksi: soNomor,
      jenis: "SO_KPR",
      keterangan: `SO KPR ${soNomor}\nCust: ${
        header.value.customer?.nama || "-"
      }\n${alasan}\nLimit: ${formatRupiah(kpr.limit)}\nPiutang: ${formatRupiah(
        kpr.piutang
      )}\nSO terbuka lain: ${formatRupiah(kpr.terbuka)}\nSO ini: ${formatRupiah(
        kpr.nominal
      )}\nPemakaian: ${formatRupiah(kpr.pemakaian)}`,
      nominal: kpr.nominal,
      cabang: authStore.user?.cabang,
      user: authStore.user?.kode,
      barcode: "",
      target_cabang: "",
    });

    statusAccKpr.value = "MENUNGGU";
    isWaitingKprAuth.value = true;
    startGlobalPolling(
      res.data.authNomor,
      (status) => {
        statusAccKpr.value = status === "APPROVED" ? "ACC" : "DITOLAK";
        // Hanya pindah kalau pengguna masih melihat dialog
        if (isWaitingKprAuth.value) keBrowseSo();
      },
      {
        pesanDisetujui: (approver) => `SO ${soNomor} disetujui ${approver} dan sudah aktif.`,
        pesanDitolak: `SO ${soNomor} ditolak dan tetap pasif. Perbaiki lalu simpan ulang.`,
      }
    );
  } catch {
    toast.warning(
      `SO ${soNomor} tersimpan (pasif), tetapi permintaan ACC gagal terkirim. Buka SO ini lalu simpan ulang untuk mengirim ulang.`
    );
    router.back();
  }
};

// SO yang sudah punya invoice / readonly: customer, PPN, dan penawaran dikunci
const isHeaderLocked = computed(() => isReadonly.value || isAppendOnly.value);
// SO sudah punya invoice: hanya boleh menambah baris baru
const isAppendOnly = ref(false);

// Baris custom / SO DTF tetap terkunci (terhubung ke produksi)
const isTerhubungProduksi = (item: SoItem): boolean =>
  !!item.isCustomOrder || !!item.noSoDtf || item.kode === "CUSTOM";
const isRowTertagih = (item: SoItem): boolean =>
  isAppendOnly.value && !!item.dbLineId && Number(item.qtyDitagih || 0) > 0;
const isRowLocked = (item: SoItem): boolean =>
  !!item.isMutated ||
  (isAppendOnly.value && !!item.dbLineId && (isTerhubungProduksi(item) || isRowTertagih(item)));
// Baris yang baru ditagih sebagian: hanya qty yang boleh diubah (min. qty ditagih)
const isQtyEditable = (item: SoItem): boolean =>
  isRowTertagih(item) &&
  !item.isMutated &&
  !isTerhubungProduksi(item) &&
  Number(item.qtyDitagih || 0) < Number(item.qtyDb || 0);

const adaBarisBaru = computed(() => items.value.some((i) => i.kode && !i.dbLineId));

// Deteksi perubahan/hapus pada baris lama (untuk tombol "Simpan dan Jadikan Invoice")
const barisSig = (i: SoItem): string =>
  `${i.kode}|${i.ukuran || ""}|${Number(i.jumlah || 0)}|${Number(i.harga || 0)}|${Number(
    i.diskonRp || 0
  )}`;
const sigBarisAwal = ref<Record<string, string>>({});
const adaPerubahanBaris = computed(() =>
  Object.entries(sigBarisAwal.value).some(([id, sig]) => {
    const it = items.value.find((i) => i.dbLineId === id);
    return !it || barisSig(it) !== sig;
  })
);
const masihAdaSisaTagih = ref(true);
const bisaJadikanInvoice = computed(() =>
  isSavingDisabled.value || isAppendOnly.value ? !!header.value.nomor : adaBarangSiapTagih.value
);
const scannedBarcode = ref("");
const adjustmentLogs = ref<SoAdjustmentLog[]>([]);
// const isSpkDialogVisible = ref(false);
const isStickerBonusRejected = ref(false);
const isLeftColumnVisible = ref(true);

const initialHeaderState = {
  nomor: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  dateline: format(addDays(new Date(), -1), "yyyy-MM-dd"),
  gudang: { kode: authStore.user?.cabang || "", nama: authStore.user?.cabangNama || "" },
  customer: null as Customer | null,
  penawaran: "",
  salesCounter: authStore.user?.kode || "",
  levelKode: "",
  levelNama: "",
  keterangan: "",
  telp: "",
  top: 0,
  alamat: "",
  kota: "",
  tempo: "",
  ppnPersen: 0,
  statusSo: "PASIF",
  accDpPin: "",
  jenisOrderKode: "",
  jenisOrderNama: "",
  namaDtf: "",

  mpNomorPesanan: "",
  mpResi: "",
  isMarketplace: false,

  nomorPromo: "", // [BARU]
  namaPromo: "", // [BARU]
  nomorAuth: "",

  memberHp: "",
  memberNik: "",
  memberNama: "",
  memberAlamat: "",
  memberGender: "",
  memberUsia: "",
  memberReferensi: "",
  proNomorFreeItem: "" as string,
};

const header = ref({ ...initialHeaderState });

const memberHpToSearch = ref("");

const memberLabel = computed(() => {
  return header.value.customer?.kode === "K-00079" ? "Data Karyawan" : "Info Member";
});

const items = ref<SoItem[]>([]);
const dpItems = ref<DpItem[]>([]);
const existingDpNomor = ref<string>("");
const footer = ref({
  totalSo: 0,
  diskonRp: 0,
  diskonPersen1: 0,
  diskonPersen2: 0,
  biayaKirim: 0,
  ppnRp: 0,
  netto: 0,
  grandTotal: 0,
  totalDp: 0,
  minimalDp: 0,
  belumDibayar: 0,
  pinTanpaDp: "",
  pinDiskon1: undefined,
  pinDiskon2: undefined,
});

const promoHeaderProxy = reactive({
  tanggal: header.value.tanggal,
  gudang: { kode: header.value.gudang.kode },
  customer: { level_kode: header.value.levelKode, level: header.value.levelKode },
  nomorSo: "",
  nomorPromo: header.value.nomorPromo,
  namaPromo: header.value.namaPromo,
  diskonRp: footer.value.diskonRp,
  diskonPersen1: footer.value.diskonPersen1,
  diskonPersen2: footer.value.diskonPersen2,
});

// ============================================================
// AUTO-PROMO — useAutoPromo composable
// ============================================================
const autoPromo = useAutoPromo(promoHeaderProxy, items, {
  onNotify: (msg, type) => {
    if (type === "success") toast.success(msg);
    else if (type === "warning") toast.warning(msg);
    else toast.info(msg);
  },
  skipIfFromSo: false,
  isItemEligible: (item) => {
    if (item.noPengajuanHarga) return false;
    if ((item.noSoDtf || "").toUpperCase().includes(".BR.")) return false;
    return true;
  },
  // [TAMBAH] Tangkap event ketika promo bulanan (faktur) ditemukan
  onFakturPromoAvailable: (promo) => {
    if (header.value.isMarketplace) return;

    // Cegah dialog muncul terus-menerus jika sudah diabaikan/diganti manual
    if (lastSuggestedPromo.value === promo.nomor || lastSuggestedPromo.value === "MANUAL_AUTH")
      return;

    // Set state dan tampilkan dialog
    pendingPromoData.nomor = promo.nomor;
    pendingPromoData.nama = promo.nama;
    pendingPromoData.diskon = promo.diskon;
    isPromoConfirmVisible.value = true;
  },
  shouldSkipEvaluate: () => {
    // Skip jika: (1) sedang initial load, ATAU (2) sudah ada otorisasi/manual
    return (
      (isInitialLoad.value && !!header.value.nomorPromo) ||
      lastSuggestedPromo.value === "MANUAL_AUTH"
    );
  },
});

const syncPromoProxy = () => {
  promoHeaderProxy.tanggal = header.value.tanggal;
  promoHeaderProxy.gudang.kode = header.value.gudang.kode;
  promoHeaderProxy.customer.level_kode = header.value.levelKode;
  promoHeaderProxy.customer.level = header.value.levelKode;
  promoHeaderProxy.nomorPromo = header.value.nomorPromo;
  promoHeaderProxy.namaPromo = header.value.namaPromo;
  promoHeaderProxy.diskonRp = baseManualDiscountRp.value;

  promoHeaderProxy.diskonPersen1 = footer.value.diskonPersen1;
  promoHeaderProxy.diskonPersen2 = footer.value.diskonPersen2;
};

const clearPromo = () => {
  header.value.nomorPromo = "";
  header.value.namaPromo = "";
  baseManualDiscountRp.value = 0;
  footer.value.diskonPersen1 = 0;
  // Pertahankan Maps jika aktif
  if (isMapsPersen(footer.value.diskonPersen2)) {
    header.value.nomorPromo = "PRO-2026-003";
    header.value.namaPromo = mapsNamaPromo(footer.value.diskonPersen2);
  }
  lastSuggestedPromo.value = "MANUAL_AUTH"; // Kunci agar tidak auto-apply lagi
  calculateTotals();
  toast.info("Promo dihapus.");
};

// Alias ke state composable untuk dipakai di template & calculateTotals
const promoNotification = autoPromo.notification; // replaces ref lama
const potentialPromoDiscount = autoPromo.totalAppliedDiskon; // replaces ref lama

watch(
  () => promoHeaderProxy.nomorPromo,
  (val) => {
    if (header.value.nomorPromo !== val) header.value.nomorPromo = val;
  }
);
watch(
  () => promoHeaderProxy.namaPromo,
  (val) => {
    if (header.value.namaPromo !== val) header.value.namaPromo = val;
  }
);
// Maps ikut persen promo yang terpasang: 2% kalau PRO-2026-028, selain itu 5%
watch(
  () => header.value.nomorPromo,
  (nomor) => {
    if (!isMapsPersen(footer.value.diskonPersen2)) return;

    const target = getMapsPersen(nomor);
    if (footer.value.diskonPersen2 === target) return;

    footer.value.diskonPersen2 = target;
    header.value.namaPromo = stripMapsNama(header.value.namaPromo || "") + mapsSuffix(target);
  }
);
watch(
  () => promoHeaderProxy.diskonRp,
  (val) => {
    if (baseManualDiscountRp.value !== val) {
      baseManualDiscountRp.value = val;
      // Jangan langsung set footer.diskonRp — biarkan calculateTotals yang hitung
      calculateTotals();
    }
  }
);
watch(
  () => promoHeaderProxy.diskonPersen1,
  (val) => {
    if (footer.value.diskonPersen1 !== val) {
      footer.value.diskonPersen1 = val;
    }
  }
);

const uniqueItemDiscounts = computed(() => {
  const map = new Map<string, { nama: string; persen: number; rp: number }>();
  for (const [key, disc] of autoPromo.itemDiscountMap.value.entries()) {
    const kode = key.split("||")[0];
    const existing = map.get(kode);

    if (!existing || disc.persen > existing.persen) {
      map.set(kode, { nama: disc.nama, persen: disc.persen, rp: disc.rp });
    }
  }
  return Array.from(map.values());
});

// --- FREE GIFT ---
const freeGift = useFreeGift(items, {
  endpointPrefix: "so-form",
  getCabang: () => header.value.gudang.kode,
  getCustomerKode: () => header.value.customer?.kode || "",
  getCustomerNama: () => header.value.customer?.nama || "",
  getActivePromoNomors: () =>
    autoPromo.activePromos.value
      .map((p) => p.pro_nomor)
      // B3G1 hanya untuk invoice langsung, tidak berlaku di SO/Penawaran
      .filter((nomor) => nomor !== PROMO_ANNIVERSARY_B3G1.proNomor),
  setProNomorFreeItem: (nomor) => {
    header.value.proNomorFreeItem = nomor;
  },
  audioSuccess,
  audioError,
  buildItem: (product) => ({
    id: Date.now() + Math.random(),
    kode: product.kode,
    nama: `${product.nama} 🎁 HADIAH GRATIS`,
    kategori: "REGULER",
    ukuran: product.ukuran,
    stok: product.stok,
    jumlah: 1,
    harga: 0,
    diskonPersen: 0,
    diskonRp: 0,
    total: 0,
    barcode: product.barcode,
    noSoDtf: "",
    noPengajuanHarga: "",
    pin: "",
    scannedQty: 0, // tetap lewat alur scan verifikasi fisik yang sudah ada di SO
    isReady: false,
    terhitungPromo: false,
    promo: "",
    isFreeGift: true,
  }),
  addItemToList: (item) => {
    const emptyIdx = items.value.findIndex((i) => !i.kode);
    if (emptyIdx !== -1) {
      items.value.splice(emptyIdx, 0, item);
    } else {
      items.value.push(item);
    }
    addNewRow();
    calculateTotals();
  },
});
const freeGiftInputRefEl = freeGift.freeGiftScanInputRef;
const isFreeGiftScanDialogOpen = freeGift.isFreeGiftScanDialogOpen;
const freeGiftScanBarcode = freeGift.freeGiftScanBarcode;
const isFreeGiftScanning = freeGift.isFreeGiftScanning;
const freeGiftCampaign = freeGift.freeGiftCampaign;
const freeGiftRequiredSize = freeGift.freeGiftRequiredSize;

const authDialog = reactive<AuthDialogState>({
  show: false,
  title: "",
  jenis: "",
  nominal: 0,
  transaksi: "",
  barcode: "",
  keterangan: "",
  onSuccess: () => {},
  onCancel: () => {},
});

// State untuk modals & dialogs
const isGudangSearchVisible = ref(false);
const isCustomerSearchVisible = ref(false);
const isSalesCounterSearchVisible = ref(false);
const isPenawaranSearchVisible = ref(false);
const isProductSearchVisible = ref(false);
const isProductPanelVisible = ref(false);
const isMultiSelectProduct = ref(false);
const isSoDtfSearchVisible = ref(false);
const isPriceProposalSearchVisible = ref(false);
const isConfirmDialogVisible = ref(false);
const confirmText = ref("");
const pendingAction = ref<(() => void) | null>(null);
const isPrintConfirmVisible = ref(false); // State untuk dialog baru
const printConfirmNomor = ref(""); // Untuk menyimpan nomor SO yang akan dicetak
const activeRowIndex = ref(0);
const isDpInputVisible = ref(false);
const isNewCustomerFormVisible = ref(false);
const focusedRowId = ref<number | string>(-1);
const isDiscountCostModalVisible = ref(false);
const isDpListModalVisible = ref(false);
const totalDiscountable = ref(0);
const baseManualDiscountRp = ref(0);
const dialogs = reactive({
  jenisOrder: false,
  promoSearch: false, // [BARU]
  promoBonus: false, // [BARU]
  memberForm: false,
});
const jenisOrderList = ref([]);
const loadingJenisOrder = ref(false);
const page = ref(1);
const rowsPerPage = ref(10);

// [BARU] State untuk Promo
// const activePromosList = ref<ActivePromo[]>([]);
// const promoNotification = ref("");
// const potentialPromoDiscount = ref(0);
// const isGrandOpeningPromo = ref(false);
const activePromoForBonus = ref({ nomor: "", qty: 0 });
// const formJenisOrder = reactive({
//   jenis: null,
//   ukuran: 0,
//   titik: 0,
// });
// --- State Konfirmasi Promo ---
const isPromoConfirmVisible = ref(false);
const pendingPromoData = reactive({
  nomor: "",
  nama: "",
  diskon: 0,
});
const pendingReviewProofFile = ref<File | null>(null);
const isCurrentPromoRequiresReview = ref(false);

const pendingPromoRequiresReview = computed(() => {
  const nomors = (pendingPromoData.nomor || "").split(",").map((n) => n.trim());
  return nomors.some((n) => {
    const p = autoPromo.activePromos.value.find((ap) => ap.pro_nomor === n);
    return p?.pro_wajib_review === "Y";
  });
});
// Flag agar dialog tidak muncul berulang kali untuk promo yang sama
const lastSuggestedPromo = ref("");
const isAdjustmentLogVisible = ref(false);
const nextActionAfterSave = ref<"PRINT" | "INVOICE">("PRINT");
const isPromoFilterDisabled = ref(false);

const parseDate = (val: string | Date | null | undefined): Date => {
  if (!val) return new Date();
  if (val instanceof Date) return val;

  const datePart = val.split("T")[0];
  const [y, m, d] = datePart.split("-");

  if (y && m && d) {
    return new Date(Number(y), Number(m) - 1, Number(d), 12);
  }

  const fallback = new Date(val);
  return isValid(fallback) ? fallback : new Date();
};

const mainTableHeaders = [
  { title: "KODE", key: "kode", width: "120px" },
  { title: "NAMA BARANG", key: "nama" }, // Tanpa width agar fleksibel memenuhi baris
  { title: "KTG", key: "kategori", width: "60px" },
  { title: "UKURAN", key: "ukuran", width: "50px" },
  { title: "BARCODE", key: "barcode", width: "100px" },
  { title: "STOK", key: "stok", align: "end", width: "50px" },
  { title: "ORDER", key: "jumlah", align: "end", width: "70px" },
  { title: "READY", key: "scannedQty", align: "end", width: "100px" },
  { title: "HARGA", key: "harga", width: "100px" },
  { title: "DISC%", key: "diskonPersen", width: "60px" },
  { title: "DISC RP", key: "diskonRp", width: "90px" },
  { title: "TOTAL", key: "total", align: "end", width: "110px" },
  { title: "SO DTF", key: "noSoDtf", width: "120px" },
  { title: "PENGAJUAN", key: "noPengajuanHarga", width: "120px" },
  { title: "ACT", key: "actions", sortable: false, width: "40px" },
] as const;

// const dpTableHeaders = [
//   { title: 'No. Setoran', key: 'nomor' },
//   { title: 'Jenis', key: 'jenis' },
//   { title: 'Nominal', key: 'nominal' },
//   { title: 'Posting', key: 'posting' },
//   { title: 'Actions', key: 'actions', sortable: false, width: '50px' },
// ] as const;

const adjustmentHeaders = [
  { title: "Waktu", key: "timestamp", width: "130px" },
  { title: "Kode", key: "kode", width: "130px" },
  { title: "Nama Barang", key: "nama", minWidth: "180px" },
  { title: "Ukuran", key: "ukuran", width: "80px" },
  { title: "Qty", key: "qty", align: "end", width: "80px" },
  { title: "Tipe", key: "type", width: "130px" },
  { title: "User", key: "user", width: "120px" },
  { title: "Keterangan", key: "reason" },
] as const;

// --- Computed Properties ---
const minimalDpText = computed(() => {
  const amount = new Intl.NumberFormat("id-ID").format(footer.value.minimalDp);
  return `Minimal DP: ${amount}`;
});
// [BARU] Bruto murni SEMUA item (qty × harga, TANPA dikurangi diskon apapun)
// Dipakai HANYA untuk tampilan "Total SO (Bruto)" di modal, bukan untuk basis kalkulasi
const grossTotalDisplay = computed(() => {
  return items.value.reduce((sum, item) => {
    if (!item.kode) return sum;
    const qty = Number(item.jumlah) || 0;
    const harga = Number(item.harga) || 0;
    return sum + qty * harga;
  }, 0);
});

// const selectedPenawaran = computed(() => {
//   // Ambil nama barang pertama dari penawaran (kalau ada)
//   if (items.value.length > 0) {
//     const first = items.value.find(it => it.nama);
//     return first ? { namaBarang: first.nama } : null;
//   }
//   return null;
// });

/**
 * penawaranDetails → Dikirim ke modal JenisOrderModal
 *   Berisi semua kombinasi kodeBarang + ukuran
 *   Digunakan untuk validasi ukuran di dropdown Ukuran Kaos
 */
const penawaranDetails = computed(() => {
  const detailMap = new Map<string, { kodeBarang: string; namaBarang: string; ukuran?: string }>();

  items.value.forEach((it) => {
    if (it.kode && it.nama) {
      const key = `${it.kode}|${it.ukuran || ""}`;
      if (!detailMap.has(key)) {
        detailMap.set(key, {
          kodeBarang: it.kode,
          namaBarang: it.nama,
          ukuran: it.ukuran || "",
        });
      }
    }
  });

  return Array.from(detailMap.values());
});

/**
 * penawaranBarangList → Digunakan untuk dropdown Nama Barang di modal
 *   Berisi hanya satu item per kodeBarang (tanpa duplikat ukuran)
 */
const penawaranBarangList = computed(() => {
  const map = new Map<string, string>();
  items.value.forEach((it) => {
    if (it.kode && it.nama && !map.has(it.kode)) {
      map.set(it.kode, it.nama);
    }
  });
  return Array.from(map.entries()).map(([kodeBarang, namaBarang]) => ({
    kodeBarang,
    namaBarang,
  }));
});

const grandQty = computed(() => items.value.reduce((sum, i) => sum + (Number(i.jumlah) || 0), 0));

const grandTotal = computed(() => footer.value.totalSo || 0);

const isUserKon = computed(() => authStore.user?.cabang === "KON");

const hasUnfinishedDtf = computed(() => {
  return items.value.some((item) => !!item.noSoDtf && item.isLhk === false);
});

const isExemptFromLhkRule = computed(() => {
  const cabang = authStore.user?.cabang || "";
  return ["K01", "K03"].includes(cabang);
});

// --- Functions ---
// function toDateInputValue(dateStr: string) {
//   if (!dateStr) return '';
//   return dateStr.substring(0, 10); // aman, tidak berubah timezone
// }

// --- Methods ---
const loadDataForEdit = async (nomor: string, silent = false) => {
  isLoading.value = !silent;
  isInitialLoad.value = true;
  try {
    const response = await api.get(`/so-form/${nomor}`);
    const { headerData, itemsData, dpItemsData, footerData, adjustmentLogsData } = response.data;
    // ===== MAPPING HEADER =====
    header.value = {
      ...header.value,
      ...headerData,
      level: headerData.levelKode || "",
      levelKode: headerData.levelKode || "",
      levelNama: headerData.levelNama || "",
      tanggal: headerData.tanggal.substring(0, 10),
      dateline: headerData.dateline.substring(0, 10),
    };

    if (header.value.customer) {
      header.value.customer.level_kode = headerData.levelKode || "";
      header.value.customer.level_nama = headerData.levelNama || "";
    }

    if (headerData.so_is_marketplace === "Y") {
      header.value.isMarketplace = true;
      header.value.penawaran = "";
      header.value.top = 0;
      header.value.tempo = header.value.tanggal;
    }

    // ===== MAPPING FOOTER =====
    footer.value = {
      ...footer.value,
      ...footerData,
    };

    // ========================================================
    // [UPDATE] Mapping Adjustment Logs dari Database
    // ========================================================
    if (adjustmentLogsData) {
      // Data yang diload dari DB tidak perlu flag isNew,
      // sehingga tidak akan terkirim ulang ke backend saat di-save
      adjustmentLogs.value = adjustmentLogsData;
    }

    // ========================================================
    // [PERBAIKAN KUNCI]: Sinkronisasi Otorisasi DP dari Database
    // ========================================================
    if (headerData.so_accdp) {
      footer.value.pinTanpaDp = headerData.so_accdp;
    }

    // ========================================================
    // [PERBAIKAN KUNCI] Pecah baris custom saat Load SO
    // ========================================================
    const processedSoItems: SoItem[] = [];

    (itemsData as SoItemApi[]).forEach((item, index) => {
      const isCustomOrder = item.sod_custom === "Y";
      const isSoDtfItem = !!item.noSoDtf || /\.SD\.\d+\.\d+$/.test(item.kode || "");
      let parsed: CustomTechData = {};

      if (isCustomOrder && item.sod_custom_data) {
        try {
          parsed = JSON.parse(item.sod_custom_data);
        } catch (e) {
          console.error("Parse sod_custom_data failed", e);
        }
      }

      // Jika custom dan banyak ukuran dalam satu baris DB
      if (isCustomOrder && parsed.ukuranKaos && parsed.ukuranKaos.length > 1) {
        parsed.ukuranKaos?.forEach((u, uIdx) => {
          processedSoItems.push({
            ...item,
            id: Date.now() + Math.random() + uIdx,
            nama: item.sod_custom_nama || item.nama,
            kategori: "CUSTOM",
            ukuran: u.ukuran, // Ukuran dari JSON
            jumlah: Number(u.jumlah) || 0, // Qty dari JSON
            harga: Number(u.harga) || 0, // Harga dari JSON
            total: u.jumlah * u.harga,
            scannedQty: item.sod_scanned || 0, // Perlu penanganan khusus jika mau per ukuran
            isReady: (item.sod_scanned || 0) >= u.jumlah,
            isCustomOrder: true,
            terhitungPromo: false,
            promo: "",
            // Bungkus data teknis khusus baris ini
            sod_custom_data: JSON.stringify({
              ...parsed,
              ukuranKaos: [u],
            }),
            ukuranKaos: [u],
            titikCetak: parsed.titikCetak || [],
            sourceItems: parsed.sourceItems || [],
          });
        });
      } else {
        // Item normal
        processedSoItems.push({
          ...item,
          jumlah: Number(item.jumlah) || 0,
          harga: Number(item.harga) || 0,
          id: item.dbLineId || Date.now() + index + Math.random(),
          nama: isCustomOrder ? item.sod_custom_nama || item.nama : item.nama,
          kategori: isCustomOrder || isSoDtfItem ? "CUSTOM" : item.kategori,
          scannedQty: Number(item.sod_scanned || 0),
          mutatedQty: Number(item.mutatedQty || 0),
          isMutated: Number(item.mutatedQty || 0) > 0,
          isReady:
            Number(item.sod_scanned || 0) >= Number(item.jumlah || 0) &&
            Number(item.jumlah || 0) > 0,
          isCustomOrder: isCustomOrder,
          terhitungPromo: false,
          promo: "",
          isFreeGift: item.sod_is_free_gift === "Y",
          ukuranKaos: parsed.ukuranKaos || [],
          titikCetak: parsed.titikCetak || [],
          sourceItems: parsed.sourceItems || [],
        });
      }
    });

    items.value = processedSoItems;
    sigBarisAwal.value = {};
    for (const it of items.value) {
      if (it.dbLineId && !(it.dbLineId in sigBarisAwal.value)) {
        sigBarisAwal.value[it.dbLineId] = barisSig(it);
      }
    }
    // ========================================================

    //  Cek status PH untuk validasi hapus item
    await loadPhStatusesForItems();

    // ===== MAPPING DP ITEMS =====
    dpItems.value = dpItemsData;
    existingDpNomor.value = dpItemsData.length > 0 ? dpItemsData[0].nomor : "";

    // [EKSTRAK DISKON MURNI DARI DATABASE SAAT EDIT]
    // Basis harus SAMA dengan calculateTotals(): totalSoBruto (semua item, termasuk jasa).
    const brutoDb = items.value.reduce((sum, item) => sum + (Number(item.total) || 0), 0);
    const p2Db = Number(footerData.diskonPersen2) || 0;
    const p1Db = Number(footerData.diskonPersen1) || 0;
    const dbCombined = Number(footerData.diskonRp) || 0;

    if (p1Db > 0) {
      // Diskon dasar dihitung dari P1% × bruto, jangan simpan manual base
      baseManualDiscountRp.value = 0;
    } else if (p2Db > 0 && p2Db < 100 && dbCombined > 0) {
      const mapsOnlyRp = Math.round((p2Db / 100) * brutoDb);
      // Selisih <= 1 hanya artefak pembulatan diskon gabungan, bukan diskon dasar manual
      baseManualDiscountRp.value =
        Math.abs(dbCombined - mapsOnlyRp) <= 1
          ? 0
          : Math.max(0, Math.round((dbCombined - (p2Db / 100) * brutoDb) / (1 - p2Db / 100)));
    } else {
      baseManualDiscountRp.value = dbCombined;
    }

    // ===== EDIT PERMISSION CHECK =====
    statusAccKpr.value = headerData.statusAccKpr ?? null;
    if (!headerData.canEdit) {
      if (headerData.hanyaTambah) {
        isAppendOnly.value = true;
        toast.info(
          "SO ini sudah punya invoice. Baris yang sudah ditagih terkunci (qty hanya bisa diubah di atas qty ditagih). Customer, PPN, dan penawaran juga dikunci. Baris yang belum ditagih masih bisa diubah atau dihapus, dan Anda bisa menambah barang atau sablon."
        );
      } else if (headerData.statusAccKpr === "MENUNGGU") {
        isSavingDisabled.value = true;
        toast.warning("SO ini menunggu ACC Manager dan tidak bisa diubah sampai diproses.");
      } else {
        isSavingDisabled.value = true;
        toast.warning("SO ini sudah ditutup, data tidak bisa diubah.");
      }
    }

    masihAdaSisaTagih.value = headerData.masihAdaSisaTagih !== false;

    // ===== CRITICAL SECTION: ADD NEW ROW =====
    try {
      addNewRow();
    } catch (addRowError) {
      const err = addRowError as Error;
      throw new Error(`addNewRow failed: ${err.message}`);
    }

    // ===== CRITICAL SECTION: AWAIT NEXTTICK =====
    try {
      await nextTick();
    } catch (nextTickError) {
      const err = nextTickError as Error;
      throw new Error(`nextTick failed: ${err.message}`);
    }

    // ===== CRITICAL SECTION: CALCULATE TOTALS =====
    try {
      calculateTotals();
    } catch (calcError) {
      const err = calcError as Error;
      throw new Error(`calculateTotals failed: ${err.message}`);
    }

    // [PERBAIKAN] Kunci popup promo otomatis saat Load Edit!
    // Jika dari database sudah ada promo atau diskon manual, langsung set flag "sudah ditanya"
    if (headerData.nomorPromo || headerData.so_pro_nomor) {
      // [FIX] Gunakan MANUAL_AUTH bukan nomor promo, agar shouldSkipEvaluate aktif permanen
      lastSuggestedPromo.value = "MANUAL_AUTH";
    } else if (
      footerData.diskonRp > 0 ||
      footerData.diskonPersen1 > 0 ||
      footerData.diskonPersen2 > 0
    ) {
      lastSuggestedPromo.value = "MANUAL_AUTH";
    }

    if (!silent) {
      toast.success(`Data untuk SO ${nomor} berhasil dimuat.`);
    }
    await nextTick();
    await calculateTotals(); // [2] Gunakan 'await' agar hitungan pertama selesai

    isInitialLoad.value = false; // [3] Buka kembali kunci setelah load selesai
    markAsSaved();
  } catch (error) {
    const err = error as AxiosError<{ message: string }>;
    toast.error(err.response?.data?.message || err.message || "Gagal memuat data SO.");
    router.push("/transaksi/penjualan/surat-pesanan");
  } finally {
    isLoading.value = false;
  }
};

const isDiscountableItem = (item: SoItem) => {
  // 1. Cek Pengecualian JASA murni
  const isJasaMurni =
    item.kode?.toUpperCase().startsWith("JASA") ||
    item.kode?.toUpperCase().startsWith("JS") ||
    item.nama?.toLowerCase().includes("jasa") ||
    item.nama?.toLowerCase().includes("ongkir") ||
    item.nama?.toLowerCase().includes("desain");

  // [PERBAIKAN KUNCI]: Hapus blokir Pengajuan Harga di sini!
  // Pengajuan Harga & Bordir TETAP DAPAT Diskon Member (P1) dan Maps (P2).
  // Yang mutlak tidak dapat diskon faktur sama sekali hanyalah JASA MURNI.
  return !isJasaMurni;
};

const applyMarketplaceMode = () => {
  header.value.isMarketplace = true;
  header.value.penawaran = ""; // Hapus penawaran
  header.value.top = 0; // Cash
  header.value.tempo = header.value.tanggal;
  header.value.statusSo = "AKTIF"; // Langsung Aktif tanpa DP

  // Pastikan footer DP reset
  footer.value.minimalDp = 0;
  footer.value.totalDp = 0;
};

// --- Watchers Khusus User KON ---
// [PENTING] Watcher ini menjamin mode MP aktif meski authStore telat loading
watch(
  isUserKon,
  (newVal) => {
    if (newVal) {
      applyMarketplaceMode();
    }
  },
  { immediate: true }
);

const calculateTotals = async () => {
  autoReadyJasa();

  // ---------------------------------------------------------
  // 1. INISIALISASI & KALKULASI ITEM (Jalankan untuk SEMUA mode)
  // ---------------------------------------------------------
  let totalSoBruto = 0;
  let newTotalDiscountable = 0;
  let containsDtf = false;
  let containsCustomOrder = false;

  items.value.forEach((item) => {
    const qty = Number(item.jumlah) || 0;
    const harga = Number(item.harga) || 0;

    // [BARU] Proteksi Item Pengajuan Harga: Paksa diskon item jadi 0
    if (item.noPengajuanHarga) {
      item.diskonPersen = 0;
      item.diskonRp = 0;
    }

    // Logika diskon per item
    if (item.diskonPersen > 0) {
      item.diskonRp = (item.diskonPersen / 100) * harga;
    }
    item.total = qty * (harga - (item.diskonRp || 0));

    // Tambahkan ke total bruto
    totalSoBruto += item.total;

    // Cek Flag Khusus
    if (item.noSoDtf) containsDtf = true;
    if (item.isCustomOrder) containsCustomOrder = true;

    // Cek apakah item boleh kena diskon faktur
    const hasOwnItemDiscount = (item.diskonRp || 0) > 0 || (item.diskonPersen || 0) > 0;
    if (isDiscountableItem(item) && !hasOwnItemDiscount) {
      newTotalDiscountable += item.total;
    }
  });

  // Simpan ke State
  footer.value.totalSo = totalSoBruto;
  totalDiscountable.value = newTotalDiscountable;

  syncPromoProxy();
  // [FIX] Skip evaluate jika ada kunci manual auth ATAU sedang initial load dengan promo
  if (
    lastSuggestedPromo.value === "MANUAL_AUTH" ||
    (isInitialLoad.value && !!header.value.nomorPromo)
  ) {
    // Tidak perlu evaluate — diskon dikelola manual/dari DB
  } else {
    autoPromo.debouncedEvaluate();
  }

  // Basis P1 sama dengan Penawaran: JASA (ongkir/desain) dan item yang sudah
  // punya diskon sendiri tidak ikut kena diskon faktur.
  let baseNominalDiscount = 0;

  const diskonP1 = Number(footer.value.diskonPersen1) || 0;

  if (diskonP1 > 0) {
    baseNominalDiscount = (diskonP1 / 100) * newTotalDiscountable;
  } else {
    baseNominalDiscount = baseManualDiscountRp.value;
  }

  // ---------------------------------------------------------
  // HITUNG DISKON 2 (MAPS) SECARA AKUMULATIF DARI SISA TAGIHAN
  // ---------------------------------------------------------
  const diskonP2 = Number(footer.value.diskonPersen2) || 0;
  const remainingAfterBase = Math.max(0, totalSoBruto - baseNominalDiscount);
  const mapsDiscountRp = (diskonP2 / 100) * remainingAfterBase;

  // SEKARANG BARU KITA GABUNGKAN KE FOOTER UNTUK TAMPILAN DI LAYAR & DATABASE!
  footer.value.diskonRp = Math.round(baseNominalDiscount + mapsDiscountRp);

  // Hitung Total DP yang sudah masuk
  const totalDp = dpItems.value.reduce((sum, dp) => sum + (dp.nominal || 0), 0);
  footer.value.totalDp = totalDp;

  // Hitung Netto (Total Kotor - Total SEMUA Diskon Faktur)
  const netto = Math.max(0, totalSoBruto - footer.value.diskonRp);
  footer.value.netto = netto;

  // [PERBAIKAN] Deklarasikan dan hitung ppnRp dulu sebelum dipakai!
  const ppnRp = (header.value.ppnPersen / 100) * netto;
  footer.value.ppnRp = ppnRp;

  // Hitung Grand Total (sekarang ppnRp sudah terdefinisi)
  const grandTotal = netto + ppnRp + (footer.value.biayaKirim || 0);
  footer.value.grandTotal = grandTotal;

  // ---------------------------------------------------------
  // 3. PENENTUAN STATUS & ATURAN KHUSUS (Marketplace vs Reguler)
  // ---------------------------------------------------------

  if (header.value.isMarketplace) {
    // === RULES MARKETPLACE ===
    // 1. Status selalu AKTIF (karena dianggap confirmed order dari MP)
    // 2. Tidak butuh Minimal DP
    // 3. Belum Dibayar = Grand Total (umumnya) - DP (jika ada iseng input)

    header.value.statusSo = "AKTIF";
    footer.value.minimalDp = 0;
    footer.value.belumDibayar = footer.value.grandTotal - footer.value.totalDp;
  } else {
    // 1. Hitung Belum Dibayar
    footer.value.belumDibayar = footer.value.grandTotal - footer.value.totalDp;

    // 2. Tentukan Minimal DP
    if (containsCustomOrder) {
      footer.value.minimalDp = 0.5 * footer.value.netto; // 50% untuk Custom
    } else if (containsDtf) {
      footer.value.minimalDp = 0.5 * footer.value.netto; // 50% untuk DTF
    } else {
      footer.value.minimalDp = 0.3 * footer.value.netto; // 30% untuk Reguler
    }

    // 3. Tentukan Status SO (Sesuai Rule Baru: PASTI AKTIF)
    header.value.statusSo = "AKTIF";
  }
  // checkRealtimePromoEligibility();
};

const openDpAuthorization = () => {
  // Hitung berapa nominal "Kekurangan DP" yang dimintakan otorisasi
  const kekurangan = Math.max(0, footer.value.minimalDp - footer.value.totalDp);

  const info = `Cust: ${header.value.customer?.nama || "Umum"}\nTotal SO: ${formatRupiah(
    footer.value.grandTotal
  )}\nMin DP: ${formatRupiah(footer.value.minimalDp)}\nDP Masuk: ${formatRupiah(
    footer.value.totalDp
  )}\n\nPermintaan: Otorisasi SO Tanpa DP (Status AKTIF)`;

  requestAuthorization(
    "Otorisasi SO Tanpa DP",
    "SO_TANPA_DP", // Jenis Otorisasi Baru (Pastikan backend support atau mapping ke jenis yg ada)
    kekurangan, // Nominal yang diotorisasi adalah kekurangannya
    {
      transaksi: header.value.nomor || "DRAFT SO",
      keteranganLengkap: info,
    },
    (authResult) => {
      footer.value.pinTanpaDp = authResult.approver;
      if (authResult.authNomor) {
        header.value.nomorAuth = authResult.authNomor;
      }
      header.value.statusSo = "AKTIF";
      toast.success("Otorisasi SO Tanpa DP disetujui.");
    },
    () => {
      toast.info("Permintaan otorisasi dibatalkan.");
    }
  );
};

const openGudangSearch = () => {
  // Gudang hanya bisa diubah saat membuat SO baru
  if (!isEditMode.value) {
    isGudangSearchVisible.value = true;
  }
};

// const openCustomerSearch = () => {
//     if (!header.value.gudang.kode) {
//         toast.error('Pilih Gudang terlebih dahulu.');
//         return;
//     }
//     isCustomerSearchVisible.value = true;
// };

const openSalesCounterSearch = () => {
  isSalesCounterSearchVisible.value = true;
};

const openPenawaranSearch = () => {
  if (isHeaderLocked.value) return;
  if (header.value.isMarketplace) {
    // skip penawaran logic completely
    return;
  }

  if (!header.value.gudang.kode) {
    toast.error("Pilih Gudang terlebih dahulu.");
    return;
  }
  isPenawaranSearchVisible.value = true;
};

const openProductSearch = (index: number, isMulti: boolean, ignorePromo = false) => {
  if (!header.value.customer) {
    toast.error("Pilih Customer terlebih dahulu.");
    return;
  }

  activeRowIndex.value = index;
  isMultiSelectProduct.value = isMulti;

  // LOGIC: Paksa set flag ignore promo
  isPromoFilterDisabled.value = ignorePromo;

  isProductSearchVisible.value = true;
};

const openSoDtfSearch = (index: number) => {
  if (!header.value.customer) {
    toast.error("Pilih Customer terlebih dahulu.");
    return;
  }

  activeRowIndex.value = index;
  isSoDtfSearchVisible.value = true;
};

const openPriceProposalSearch = (index: number) => {
  if (!header.value.customer) {
    toast.error("Pilih Customer terlebih dahulu.");
    return;
  }
  activeRowIndex.value = index;
  isPriceProposalSearchVisible.value = true;
};

let isApplyingBonus = false;

const applyMarchBonusSticker = async (forceInject = false) => {
  if (isApplyingBonus) return;

  // [PERBAIKAN 1]: Hentikan jika user sudah menolak stiker (kecuali dipaksa via tombol Promo)
  if (isStickerBonusRejected.value && !forceInject) {
    return;
  }

  isApplyingBonus = true;

  try {
    const STICKER_BARCODE = "25014783";
    const STICKER_KODE = "2500053";
    const THRESHOLD_STICKER = 600000;

    // Hitung Total Nilai Belanja (mengabaikan semua jenis stiker toko)
    const totalEligibleValue = items.value.reduce((sum, item) => {
      return !isStickerPromoToko(item) ? sum + (item.total || 0) : sum;
    }, 0);

    // Hitung Qty Kaos Reguler (mengabaikan semua jenis stiker toko & DTF)
    const totalKaosQty = items.value.reduce((sum, item) => {
      const isCustomDtf = item.isCustomOrder || !!item.noSoDtf;
      return item.kode && !isStickerPromoToko(item) && !isCustomDtf
        ? sum + (Number(item.jumlah) || 0)
        : sum;
    }, 0);

    // [PERBAIKAN 2]: JANGAN pakai multiplier! Jika tembus 600rb, qty stiker = qty kaos reguler
    const baseBonusQty = totalEligibleValue >= THRESHOLD_STICKER ? totalKaosQty : 0;

    // Hitung stiker custom A6 dari DTF (Mencegah Dobel)
    const customStickerQty = items.value.reduce((sum, item) => {
      const isCustomDtf = item.isCustomOrder || !!item.noSoDtf;
      const isA6 =
        String(item.ukuran).toUpperCase() === "A6" ||
        String(item.nama).toUpperCase().includes("A6") ||
        String(item.nama).toUpperCase().includes("STICKER");
      return isCustomDtf && isA6 ? sum + (Number(item.jumlah) || 0) : sum;
    }, 0);

    // Sisa Jatah Stiker Toko A6
    const targetBonusQty = Math.max(0, baseBonusQty - customStickerQty);

    // --- SAPU BERSIH DUPLIKAT HANYA UNTUK STIKER PROMO A6 ---
    const stickerIndexes: number[] = [];
    items.value.forEach((item, idx) => {
      if (isStickerPromoToko(item)) stickerIndexes.push(idx);
    });

    // Jika jatah habis ATAU user reject stiker, hapus SEMUA
    if (targetBonusQty === 0 || (isStickerBonusRejected.value && !forceInject)) {
      for (let i = stickerIndexes.length - 1; i >= 0; i--) {
        items.value.splice(stickerIndexes[i], 1);
      }
      return;
    }

    // Jika ada duplikat gara-gara reaktivitas Vue, sisakan satu saja
    if (stickerIndexes.length > 1) {
      for (let i = stickerIndexes.length - 1; i > 0; i--) {
        items.value.splice(stickerIndexes[i], 1);
      }
    }

    // Cari ulang index stiker
    const existingIdx = items.value.findIndex((i) => isStickerPromoToko(i));

    // Jika QTY sudah benar, hentikan proses loop
    if (existingIdx !== -1 && items.value[existingIdx].jumlah === targetBonusQty) {
      return;
    }

    // --- UPDATE ATAU INSERT ITEM STIKER ---
    if (targetBonusQty > 0) {
      if (!forceInject && existingIdx === -1 && header.value.nomorPromo !== "PRO-2026-001") {
        return;
      }

      if (existingIdx !== -1) {
        items.value[existingIdx].jumlah = targetBonusQty;
        items.value[existingIdx].scannedQty = targetBonusQty; // SO butuh ini
        items.value[existingIdx].isReady = true; // SO butuh ini
        items.value[existingIdx].total = 0;
        items.value[existingIdx].harga = 0;
      } else {
        let stokFisikToko = 0;
        let prodKode = STICKER_KODE;
        let prodNama = "STICKER DTF A6";
        let prodUkuran = "A6";

        try {
          const response = await api.get(`/so-form/by-barcode/${STICKER_BARCODE}`, {
            params: { gudang: header.value.gudang.kode },
          });
          const product = response.data;
          stokFisikToko = Number(product.stok || 0);
          prodKode = product.kode;
          prodNama = product.nama;
          prodUkuran = product.ukuran;
        } catch (error) {
          console.warn("Gagal narik data stiker, pakai fallback.", error);
        }

        const newItem: SoItem = {
          id: Date.now() + 999,
          kode: prodKode,
          nama: `${prodNama} (FREE MARET)`,
          ukuran: prodUkuran,
          jumlah: targetBonusQty,
          harga: 0,
          _isHargaEditable: false,
          diskonRp: 0,
          diskonPersen: 0,
          total: 0,
          barcode: STICKER_BARCODE,
          stok: stokFisikToko,
          noPengajuanHarga: "",
          pin: "",
          noSoDtf: "",
          scannedQty: targetBonusQty, // Langsung ready
          isReady: true, // Langsung ready
          kategori: "BONUS",
          terhitungPromo: true,
          promo: "PRO-2026-001",
        };

        const emptyIdx = items.value.findIndex((i) => !i.kode);
        if (emptyIdx !== -1) {
          items.value.splice(emptyIdx, 0, newItem);
        } else {
          items.value.push(newItem);
        }
        isStickerBonusRejected.value = false; // Reset penolakan karena terpasang
      }
    }
  } finally {
    isApplyingBonus = false;
  }
};

const STICKER_DTF_LOCKED_KODE = ["2500053", "2500060"];

// Item dengan Pengajuan Harga berstatus ini artinya DC sudah alokasikan
// produksi — item tidak boleh dihapus dari SO lagi tanpa reject PH-nya dulu.
const PH_LOCKED_STATUSES = ["ACC_DC", "PRODUKSI", "BARANG_DITERIMA_DC", "READY_STORE", "CLOSED"];

const addItemByBarcode = async (barcode: string) => {
  if (!header.value.customer) {
    toast.error("Pilih customer terlebih dahulu sebelum scan barang.");
    return;
  }

  try {
    const response = await api.get(`/so-form/by-barcode/${barcode}`, {
      params: { gudang: header.value.gudang.kode },
    });
    const product = response.data;

    if (STICKER_DTF_LOCKED_KODE.includes(product.kode) && Number(product.stok || 0) <= 0) {
      toast.error(`Stok ${product.nama} habis. Tidak bisa ditambahkan ke order.`);
      return;
    }

    let initHarga = Number(product.harga);
    if (header.value.isMarketplace) {
      initHarga = Number(product.harga3 ?? product.harga ?? 0);
    }

    const newItem: SoItem = {
      id: Date.now() + Math.random(),
      kode: product.kode,
      nama: product.nama,
      kategori: product.kategori,
      ukuran: product.ukuran,
      stok: product.stok,
      harga: initHarga,
      jumlah: 1,
      diskonPersen: 0,
      diskonRp: 0,
      total: initHarga * 1,
      barcode: product.barcode,
      noSoDtf: "",
      noPengajuanHarga: "",
      scannedQty: 0,
      isReady: false,
      pin: "",
      terhitungPromo: false,
      promo: "",
    };

    const emptyIdx = items.value.findIndex((i) => !i.kode);
    if (emptyIdx !== -1) {
      items.value.splice(emptyIdx, 0, newItem);
    } else {
      items.value.push(newItem);
    }
    addNewRow();
    calculateTotals();
    audioSuccess.play().catch(() => {});
    toast.success(`${product.nama} (${product.ukuran}) ditambahkan ke order.`);
  } catch (error: unknown) {
    audioError.play().catch(() => {});
    if (axios.isAxiosError(error)) {
      toast.error(error.response?.data?.message || `Barcode ${barcode} tidak ditemukan.`);
    } else {
      toast.error(`Barcode ${barcode} tidak ditemukan.`);
    }
  }
};

// Ambil status semua Pengajuan Harga yang dipakai item di SO ini,
// lalu tempel ke masing-masing item sebagai item.phStatus.
const loadPhStatusesForItems = async () => {
  const nomors = [...new Set(items.value.map((i) => i.noPengajuanHarga).filter((n) => !!n))];
  if (nomors.length === 0) return;

  try {
    const { data } = await api.get<Record<string, string>>("/price-proposals/status-bulk", {
      params: { nomors: nomors.join(",") },
    });
    items.value.forEach((item) => {
      if (item.noPengajuanHarga && data[item.noPengajuanHarga]) {
        item.phStatus = data[item.noPengajuanHarga];
      }
    });
  } catch (err) {
    console.error("Gagal memuat status Pengajuan Harga:", err);
  }
};

const save = async () => {
  if (nextActionAfterSave.value !== "INVOICE") {
    nextActionAfterSave.value = "PRINT";
  }

  // --- 1. Validasi Dasar ---
  if (!authStore.can(MENU_ID, requiredPermission.value)) {
    toast.error("Anda tidak memiliki izin untuk menyimpan data ini.");
    return;
  }

  const todayString = format(new Date(), "yyyy-MM-dd");

  if (!isEditMode.value && header.value.dateline < todayString) {
    toast.error("Dateline tidak boleh kurang dari hari ini. Silakan periksa kembali.");
    return;
  }

  if (header.value.customer?.kode === "K-00079" && !header.value.memberNik) {
    dialogs.memberForm = true;
    toast.error("Customer Kencana Print wajib mengisi data NIK Karyawan!");
    return;
  }

  if (!header.value.customer) {
    toast.error("Customer harus diisi.");
    return;
  }

  const validItems = items.value.filter((item) => item.kode || item.isCustomOrder);
  if (validItems.length === 0) {
    toast.error("Detail barang harus diisi minimal 1 baris.");
    return;
  }

  for (const item of validItems) {
    if (!item.jumlah || item.jumlah <= 0) {
      toast.error(`Jumlah untuk barang '${item.nama}' harus diisi dan lebih dari 0.`);
      return;
    }

    const isStickerPromoToko =
      (String(item.barcode) === "25014783" || String(item.kode) === "2500053") &&
      String(item.ukuran).toUpperCase() === "A6" &&
      (item.harga === 0 || item.terhitungPromo || item.promo === "PRO-2026-001");

    if (!isStickerPromoToko) {
      if (item.harga === null || item.harga === undefined || item.harga < 0) {
        toast.error(`Harga untuk barang '${item.nama}' harus diisi.`);
        return;
      }
    }
  }

  // Reminder: customer masih punya penawaran / SO yang open (hanya SO baru, non-marketplace)
  if (!isEditMode.value && !header.value.isMarketplace) {
    const openDocs = await fetchOpenDocs();
    if (openDocs && (openDocs.penawaran.length > 0 || openDocs.suratPesanan.length > 0)) {
      const lanjut = await confirmOpenDocs(openDocs);
      if (!lanjut) return;
    }
  }

  // --- 2. Injeksi Bonus Sticker (PROMO MARET) ---
  if (header.value.nomorPromo === "PRO-2026-001" && !isStickerBonusRejected.value) {
    await applyMarchBonusSticker(true);
    calculateTotals();
  }

  // --- 3. Validasi Promo Spesifik (Beli 3 = 100rb) ---
  const totalQty = validItems.reduce((sum, item) => sum + (item.jumlah || 0), 0);
  if (header.value.nomorPromo === "PRO-2025-005" && totalQty < 3) {
    return toast.error("Qty minimal 3 pcs untuk promo ini.");
  }

  // --- 4. Flush evaluasi promo sebelum simpan ---
  await autoPromo.flushEvaluate();
  calculateTotals();
  await nextTick();

  const freeGiftViolation = freeGift.getFreeGiftViolation();
  if (freeGiftViolation) {
    toast.error(freeGiftViolation);
    return;
  }

  if (freeGift.freeGiftQuota.available && !items.value.some((i) => i.isFreeGift)) {
    const confirmed = await new Promise<boolean>((resolve) => {
      showConfirmation(() => resolve(true), freeGift.getFreeGiftReminderText());
      const unwatch = watch(
        () => isConfirmDialogVisible.value,
        (val) => {
          if (!val) {
            unwatch();
            resolve(false);
          }
        }
      );
    });
    if (!confirmed) return;
  }

  // --- 5. Validasi DP Mengikat (KPR tidak dicek DP; gantinya limit piutang di server) ---
  if (!header.value.isMarketplace && !isSoKpr.value && !footer.value.pinTanpaDp) {
    if (footer.value.totalDp < footer.value.minimalDp) {
      showConfirmation(() => {
        openDpAuthorization();
      }, `Gagal Simpan: DP belum memenuhi syarat. Minimal DP: ${formatRupiah(footer.value.minimalDp)}. Apakah Anda ingin meminta Otorisasi sekarang?`);
      return;
    }
  }

  // --- 7. VALIDASI TANGGAL HARI INI ---
  if (!isEditMode.value) {
    // Hanya cek jika buat SO BARU
    const today = format(new Date(), "yyyy-MM-dd");
    if (header.value.tanggal !== today) {
      toast.error(`Tanggal transaksi harus hari ini (${today}).`);
      return;
    }
  }

  const tipeKunjungan = await checkAndPromptVisit(
    header.value.customer?.kode || "",
    header.value.tanggal,
    isEditMode.value
  );

  if (tipeKunjungan === "CANCEL") return;

  if (isCurrentPromoRequiresReview.value && !pendingReviewProofFile.value) {
    toast.error(
      "Promo ini wajib disertai bukti ulasan Google Maps. Upload dulu lewat dialog promo sebelum menyimpan."
    );
    return;
  }

  // --- 8. Konfirmasi Akhir (Simpan) ---
  showConfirmation(executeSave, "Anda yakin ingin menyimpan Surat Pesanan ini?");
};

const saveAndConvertToInvoice = async () => {
  // SO KPR yang belum di-ACC (atau ditolak) tidak boleh dijadikan invoice
  if (statusAccKpr.value === "MENUNGGU" || statusAccKpr.value === "DITOLAK") {
    toast.error("SO ini belum aktif (menunggu atau ditolak ACC), belum bisa dijadikan invoice.");
    return;
  }
  // SO yang sudah punya invoice terkunci (tidak bisa disimpan ulang): langsung ke invoice berikutnya
  if (isSavingDisabled.value && header.value.nomor) {
    router.push({
      path: "/transaksi/penjualan/invoice/new",
      query: { refSo: header.value.nomor },
    });
    return;
  }

  // Mode tambah-baris tanpa baris baru: langsung ke invoice berikutnya
  if (isAppendOnly.value && !adaBarisBaru.value && !adaPerubahanBaris.value) {
    router.push({
      path: "/transaksi/penjualan/invoice/new",
      query: { refSo: header.value.nomor },
    });
    return;
  }

  if (!adaBarangSiapTagih.value) {
    toast.error("Gagal: Belum ada barang yang siap ditagih (belum dimutasikan ke Stok Pesanan).");
    return;
  }

  // Cek LHK per baris dilakukan di halaman invoice (kolom "Siap"), bukan di sini.
  nextActionAfterSave.value = "INVOICE";
  save();
};

const executeSave = async (tipeKunjungan: "STORE" | "WA" | null = null) => {
  isSaving.value = true;
  try {
    const payload = {
      header: {
        ...header.value,
        level: header.value.levelKode,
        so_is_marketplace: header.value.isMarketplace ? "Y" : "N",
        so_mp_nomor_pesanan: header.value.mpNomorPesanan,
        so_mp_resi: header.value.mpResi,
        nomorAuth: header.value.nomorAuth,
        so_accdp: footer.value.pinTanpaDp || "",
      },
      footer: {
        ...footer.value,
      },
      details: items.value
        .filter((item) => item.kode || item.isCustomOrder)
        .map((item) => ({
          kode: item.kode || (item.isCustomOrder ? "CUSTOM" : ""),
          nama: item.nama,
          ukuran: item.ukuran,
          dbLineId: item.dbLineId || "",
          jumlah: item.jumlah,

          sod_scanned: Number(item.scannedQty || 0),

          harga: item.harga,
          total: item.total,

          isCustomOrder: item.isCustomOrder || false,
          sod_custom: item.isCustomOrder ? "Y" : "N",
          sod_custom_nama: item.isCustomOrder ? item.nama : null,
          sod_custom_data: item.isCustomOrder
            ? JSON.stringify({
                ukuranKaos: item.ukuranKaos || [],
                titikCetak: item.titikCetak || [],
                sourceItems: item.sourceItems || [],
              })
            : null,

          // opsional tapi aman dipertahankan
          noSoDtf: item.noSoDtf || "",
          noPengajuanHarga: item.noPengajuanHarga || "",
          diskonPersen: item.diskonPersen || 0,
          diskonRp: item.diskonRp || 0,
          barcode: item.barcode || "",
          pin: item.pin || "",
          isFreeGift: item.isFreeGift === true,
        })),
      dps: dpItems.value,
      isNew: !isEditMode.value,
      user: authStore.user,
      tipeKunjungan,
      adjustmentLogs: adjustmentLogs.value.filter((log) => log.isNew),
    };
    const response = await api.post("/so-form/save", payload);
    header.value.nomor = response.data.nomor;

    toast.success(response.data.message);
    markAsSaved();
    const soNomor = response.data.nomor;

    if (pendingReviewProofFile.value && soNomor) {
      const formData = new FormData();
      formData.append("image", pendingReviewProofFile.value);
      try {
        await api.post(`/so-form/upload-review-proof/${soNomor}`, formData, {
          headers: { "Content-Type": "multipart/form-data" },
        });
      } catch {
        toast.warning("SO tersimpan, tapi bukti ulasan gagal diunggah. Upload manual nanti.");
      }
    }

    // KPR: SO tersimpan pasif dan butuh ACC (over limit atau tanpa limit)
    const kpr = response.data.kpr as KprInfo | null | undefined;
    if (kpr?.perluAcc && soNomor) {
      await requestKprAuth(soNomor, kpr);
      return; // jangan lanjut ke invoice atau dialog cetak
    }

    if (soNomor) {
      if (nextActionAfterSave.value === "INVOICE") {
        // --- JALUR OTOMATIS KE INVOICE ---
        router.push({
          path: "/transaksi/penjualan/invoice/new",
          query: { refSo: soNomor },
        });
      } else {
        // --- JALUR STANDAR (CETAK) ---
        printConfirmNomor.value = soNomor;
        isPrintConfirmVisible.value = true;
      }
    }
  } catch (error: unknown) {
    const axiosError = error as AxiosError<{ message: string }>;
    toast.error(axiosError.response?.data?.message || "Gagal menyimpan data.");
  } finally {
    isSaving.value = false;
    nextActionAfterSave.value = "PRINT";
  }
};

const handlePrintConfirm = () => {
  if (!printConfirmNomor.value) return;

  try {
    // 1. Resolve URL dari named route 'Cetak Surat Pesanan'
    const routeData = router.resolve({
      name: "Cetak Surat Pesanan", // <-- Nama route dari yang Anda berikan
      params: { nomor: printConfirmNomor.value },
    });

    // 2. Buka URL di tab baru
    window.open(routeData.href, "_blank");
  } catch (error) {
    console.error("Gagal membuka halaman cetak SO:", error);
    toast.error('Gagal membuka halaman cetak. Pastikan route "Cetak Surat Pesanan" ada.');
  } finally {
    // 3. Tutup dialog dan kembali ke halaman browse
    isPrintConfirmVisible.value = false;
    printConfirmNomor.value = "";
    markAsSaved();
    router.push("/transaksi/penjualan/surat-pesanan");
  }
};

// Fungsi ini dipanggil jika user menekan "Tidak, Kembali"
const handlePrintCancel = () => {
  isPrintConfirmVisible.value = false;
  printConfirmNomor.value = "";
  markAsSaved();
  // Langsung kembali ke halaman browse
  router.push("/transaksi/penjualan/surat-pesanan");
};

const showConfirmation = (action: () => void, text: string) => {
  pendingAction.value = action;
  confirmText.value = text;
  isConfirmDialogVisible.value = true;
};

const openDocsDialog = reactive<{
  show: boolean;
  data: OpenDocsResult;
  resolver: ((ok: boolean) => void) | null;
}>({
  show: false,
  data: { penawaran: [], suratPesanan: [] },
  resolver: null,
});

// Reminder saja: kalau gagal fetch, jangan blokir proses simpan
const fetchOpenDocs = async (): Promise<OpenDocsResult | null> => {
  const kode = header.value.customer?.kode;
  if (!kode) return null;
  try {
    const response = await api.get<OpenDocsResult>(`/so-form/lookup/open-docs/${kode}`, {
      params: { exclude: header.value.penawaran || undefined },
    });
    return response.data;
  } catch (error) {
    console.warn("Gagal cek transaksi open customer:", error);
    return null;
  }
};

const confirmOpenDocs = (data: OpenDocsResult): Promise<boolean> =>
  new Promise<boolean>((resolve) => {
    openDocsDialog.resolver?.(false); // klik ganda: promise sebelumnya jangan menggantung
    openDocsDialog.data = data;
    openDocsDialog.resolver = resolve;
    openDocsDialog.show = true;
  });

const resolveOpenDocs = (ok: boolean) => {
  openDocsDialog.show = false;
  openDocsDialog.resolver?.(ok);
  openDocsDialog.resolver = null;
};

const addNewRow = () => {
  const lastItem = items.value[items.value.length - 1];
  if (!lastItem || lastItem.kode) {
    items.value.push({
      id: Date.now(),
      kode: "",
      nama: "",
      ukuran: "",
      stok: 0,
      jumlah: 0,
      harga: 0,
      diskonPersen: 0,
      diskonRp: 0,
      total: 0,
      barcode: "",
      noSoDtf: "",
      noPengajuanHarga: "",
      pin: "",
      scannedQty: 0, // Inisialisasi ke 0
      isReady: false,
      terhitungPromo: false,
      promo: "",
    });
  }
};

const resetForm = () => {
  // 1. Reset ke default
  header.value = { ...initialHeaderState };

  // 2. Set default gudang & user lagi
  header.value.gudang = {
    kode: authStore.user?.cabang || "",
    nama: authStore.user?.cabangNama || "",
  };
  header.value.salesCounter = authStore.user?.kode || "";

  // 3. [PENTING] Kembalikan mode MP jika user KON
  if (isUserKon.value) {
    applyMarketplaceMode();
  }

  items.value = [];
  dpItems.value = [];
  addNewRow();
  markAsSaved();
  freeGift.checkFreeGiftQuota();
};

const removeRow = (id: number | string) => {
  const item = items.value.find((i) => i.id === id);
  if (!item) return;

  if (isAppendOnly.value && item.dbLineId) {
    if (isTerhubungProduksi(item)) {
      toast.warning("Baris custom/SO DTF tidak bisa dihapus karena SO sudah punya invoice.");
      return;
    }
    if (Number(item.qtyDitagih || 0) > 0) {
      toast.warning(`Baris ini sudah ditagih ${item.qtyDitagih} pcs, tidak bisa dihapus.`);
      return;
    }
  }

  // Blok hapus jika PH terkait sudah ACC_DC ke atas
  if (item.noPengajuanHarga && PH_LOCKED_STATUSES.includes(item.phStatus || "")) {
    toast.error(
      `Item ini terhubung ke Pengajuan Harga ${item.noPengajuanHarga} yang sudah disetujui DC dan masuk produksi. Tidak bisa dihapus dari SO — hubungi DC untuk membatalkan/reject Pengajuan Harga tersebut terlebih dahulu.`
    );
    return;
  }

  const isStickerPromoToko =
    (String(item.barcode) === "25014783" || String(item.kode) === "2500053") &&
    String(item.ukuran).toUpperCase() === "A6" &&
    (item.harga === 0 || item.terhitungPromo || item.promo === "PRO-2026-001");

  showConfirmation(() => {
    addAdjustmentLog(item.kode, item.ukuran, -item.jumlah!, "DELETE", "Penghapusan baris oleh SC");
    items.value = items.value.filter((i) => i.id !== id);

    if (isStickerPromoToko) {
      isStickerBonusRejected.value = true;
      toast.info("Bonus Stiker dihapus secara manual.");
    }

    calculateTotals();
  }, `Hapus item ${item.nama}?`);
};

const addAdjustmentLog = (
  kode: string,
  ukuran: string,
  qty: number,
  type: SoAdjustmentLog["type"],
  ket: string
) => {
  const item = items.value.find((i) => i.kode === kode && i.ukuran === ukuran);

  adjustmentLogs.value.unshift({
    id: `NEW-${Date.now()}`,
    timestamp: format(new Date(), "yyyy-MM-dd HH:mm:ss"),
    kode: kode,
    nama: item?.nama || "Unknown",
    ukuran: ukuran || "",
    qty: qty,
    type: type,
    user: authStore.user?.nama || "Unknown",
    reason: ket,
    isNew: true, // Flag penting agar backend cuma simpan yang baru
  });
};

const handleQtyChange = (item: SoItem) => {
  if (!item.kode) return;
  const oldVal = item._oldJumlah ?? 0;
  const newVal = item.jumlah || 0;
  const diff = newVal - oldVal;

  if (diff !== 0) {
    const type = diff > 0 ? "MANUAL_ADD" : "MANUAL_SUB";
    addAdjustmentLog(
      item.kode,
      item.ukuran,
      diff,
      type,
      `Ubah Qty dari ${oldVal} menjadi ${newVal}`
    );
    item._oldJumlah = newVal;
  }
};

// const handleSaveSpk = async (spkPayload: any) => {
//   try {
//     // Logic kirim ke backend SPK
//     const response = await api.post("/so-form/generate-spk", spkPayload);
//     toast.success("SPK Berhasil dibuat dan terhubung dengan SO ini.");
//     isSpkDialogVisible.value = false;
//   } catch (error: any) {
//     toast.error(error.response?.data?.message || "Gagal membuat SPK.");
//   }
// };

const onGudangSelected = (gudang: { kode: string; nama: string }) => {
  header.value.gudang = gudang;
  isGudangSearchVisible.value = false;
};

const onCustomerSelected = async (rawCustomer: CustomerLookupResult) => {
  isCustomerSearchVisible.value = false;

  // 1. Normalisasi Data (Mapping dari modal ke interface Customer)
  const levelKode = rawCustomer.level_kode || rawCustomer.cus_level || "";
  const isFranchise = rawCustomer.franchise === "Y" || rawCustomer.cus_franchise === "Y";

  // 2. Validasi Dasar
  if (!rawCustomer.kode && !rawCustomer.cus_kode) return;
  if (!levelKode) {
    toast.error("Level Customer tersebut belum di-setting.");
    header.value.customer = null;
    return;
  }

  // 3. Validasi Customer Prioritas (KPR)
  const gudang = header.value.gudang.kode;
  if (gudang === "KPR" && !isFranchise) {
    toast.error("Customer bukan Customer Prioritas.");
    header.value.customer = null;
    return;
  }
  if (gudang !== "KPR" && isFranchise) {
    toast.error("Customer Prioritas hanya bisa transaksi di Store KPR.");
    header.value.customer = null;
    return;
  }

  // 4. Mapping ke Interface Customer secara Lengkap
  // Ini akan menghilangkan error "missing properties"
  const mappedCustomer: Customer = {
    kode: rawCustomer.kode || rawCustomer.cus_kode || "",
    nama: rawCustomer.nama || rawCustomer.cus_nama || "",
    alamat: rawCustomer.alamat || rawCustomer.cus_alamat || "",
    kota: rawCustomer.kota || rawCustomer.cus_kota || "",
    telp: rawCustomer.telp || rawCustomer.cus_telp || "",
    level_kode: levelKode,
    level_nama: rawCustomer.level_nama || rawCustomer.cus_level_nama || "",
    top: Number(rawCustomer.top || rawCustomer.cus_top || 0),
    franchise: isFranchise ? "Y" : "N",
  };

  header.value.customer = mappedCustomer;
  header.value.levelKode = mappedCustomer.level_kode;
  header.value.levelNama = mappedCustomer.level_nama;
  header.value.top = mappedCustomer.top;
  header.value.alamat = mappedCustomer.alamat || "";
  header.value.kota = mappedCustomer.kota || "";
  header.value.telp = mappedCustomer.telp || "";

  updateMemberInfo(mappedCustomer);

  await applyDefaultDiscount();
  calculateTotals();
  await freeGift.checkFreeGiftQuota();
  toast.success(`Customer ${mappedCustomer.nama} berhasil dipilih.`);
};

const onSalesCounterSelected = (salesCounter: { kode: string; nama: string }) => {
  header.value.salesCounter = salesCounter.kode; // Asumsi Anda menyimpan kodenya
  // Jika Anda juga perlu menyimpan nama, tambahkan ref-nya di 'header'
  // header.value.salesCounterNama = salesCounter.nama;
  isSalesCounterSearchVisible.value = false;
};

const onPenawaranSelected = async (penawaran: { nomor: string }) => {
  isPenawaranSearchVisible.value = false;
  isInitialLoad.value = true;
  toast.info(`Memuat detail dari Penawaran ${penawaran.nomor}...`);

  try {
    // 1. Ambil data dari backend dengan parameter cabang untuk kalkulasi stok real-time
    const response = await api.get(`/so-form/lookup/penawaran-details/${penawaran.nomor}`, {
      params: { cabang: header.value.gudang.kode },
    });

    const { header: penHeader, pen_tanggal, details: penDetails, customer, dps } = response.data;

    // 2. Validasi Keberadaan Data
    if (!customer || !customer.kode) {
      toast.error("Gagal memuat data customer dari penawaran tersebut.");
      return;
    }

    // 3. Validasi Level & Hak Akses Gudang (KPR/Franchise)
    if (!customer.level_kode) {
      toast.error(`Level Customer '${customer.nama}' belum di-setting.`);
      return;
    }

    const currentGudang = header.value.gudang.kode;
    const isFranchise = customer.franchise === "Y";

    if (currentGudang === "KPR" && !isFranchise) {
      toast.error(`Customer '${customer.nama}' bukan Customer Prioritas (KPR).`);
      return;
    }
    if (currentGudang !== "KPR" && isFranchise) {
      toast.error(`Customer Prioritas '${customer.nama}' hanya bisa dilayani di Store KPR.`);
      return;
    }

    header.value.tanggal = pen_tanggal;

    // 5. Isi State Header
    header.value.penawaran = penHeader.pen_nomor;
    header.value.customer = customer;
    header.value.levelKode = customer.level_kode || "";
    header.value.levelNama = customer.level_nama || "";
    header.value.alamat = customer.alamat;
    header.value.kota = customer.kota;
    header.value.telp = customer.telp;
    header.value.top = customer.top;
    header.value.keterangan = penHeader.pen_ket;
    header.value.ppnPersen = Number(penHeader.pen_ppn) || 0;

    // 5. Isi State Header
    header.value.penawaran = penHeader.pen_nomor;
    header.value.customer = customer;
    header.value.levelKode = customer.level_kode || "";
    header.value.levelNama = customer.level_nama || "";
    header.value.alamat = customer.alamat;
    header.value.kota = customer.kota;
    header.value.telp = customer.telp;
    header.value.top = customer.top;
    header.value.keterangan = penHeader.pen_ket;
    header.value.ppnPersen = Number(penHeader.pen_ppn) || 0;

    // [FIX] Pisahkan Nama DTF dengan Promo
    header.value.namaDtf = penHeader.pen_nama_dtf || "";
    header.value.nomorPromo = penHeader.pen_promo_nomor || "";

    // Jika ada nomor promo, tampilkan keterangan promo, jika tidak kosongkan
    header.value.namaPromo = penHeader.pen_promo_nomor ? "Diskon Promo Aktif" : "";

    // 6. Isi State Footer (Diskon & Biaya Kirim)
    footer.value.biayaKirim = Number(penHeader.pen_bkrm) || 0;

    // [PERBAIKAN KUNCI] Baca nilai murni yang diekstrak backend, lalu simpan ke penampung rahasia!
    footer.value.diskonRp = Number(penHeader.pen_diskon_murni || penHeader.pen_disc) || 0;
    baseManualDiscountRp.value = footer.value.diskonRp;

    footer.value.diskonPersen1 = Number(penHeader.pen_disc1) || 0;
    footer.value.diskonPersen2 = Number(penHeader.pen_disc2) || 0;

    // 7. Pemetaan Rincian DP (Down Payment)
    dpItems.value = ((dps as DpApiResult[]) || []).map((dp) => ({
      ...dp,
      posting: dp.posting || "BELUM",
      fsk: dp.fsk || "",
    }));

    // 8. Pemetaan Item Detail (Termasuk Logika Custom Order)
    items.value = (penDetails as PenawaranDetailApi[]).map((d) => {
      let parsedJson: CustomTechData = {};
      const isCustom = d.pend_custom === "Y";

      // Parse data teknis jika barang custom
      if (isCustom && d.pend_custom_data) {
        try {
          parsedJson =
            typeof d.pend_custom_data === "string"
              ? JSON.parse(d.pend_custom_data)
              : d.pend_custom_data;
        } catch (e) {
          console.error("Gagal parse data teknis custom:", e);
        }
      }

      // Gabungkan daftar ukuran unik untuk tampilan grid
      const ringkasanUkuran =
        d.pend_ukuran ||
        (parsedJson.ukuranKaos
          ? [...new Set(parsedJson.ukuranKaos.map((u) => u.ukuran))].join(", ")
          : "");

      return {
        id: Date.now() + Math.random(),
        kode: d.pend_kode,
        nama: d.nama_barang, // Membawa nama asli atau nama custom dtf dari backend
        kategori: d.kategori || (isCustom ? "PESANAN" : ""),
        ukuran: ringkasanUkuran,
        stok: Number(d.stok) || 0,
        jumlah: Number(d.pend_jumlah) || 0,
        harga: Number(d.pend_harga) || 0,
        diskonPersen: Number(d.pend_disc) || 0,
        diskonRp: Number(d.pend_diskon) || 0,
        total: Number(d.pend_jumlah) * (Number(d.pend_harga) - Number(d.pend_diskon)),
        barcode: d.barcode || "",
        noSoDtf: d.pend_sd_nomor || "",
        noPengajuanHarga: d.pend_ph_nomor || "",
        scannedQty: 0, // 👈 Inisialisasi wajib
        isReady: false, // 👈 Inisialisasi wajib
        pin: "",

        // Flagging Data Custom untuk integrity saat Save SO
        isCustomOrder: isCustom,
        sod_custom: d.pend_custom,
        sod_custom_nama: isCustom ? d.nama_barang : undefined,
        sod_custom_data:
          typeof d.pend_custom_data === "object"
            ? JSON.stringify(d.pend_custom_data)
            : d.pend_custom_data,
        terhitungPromo: false,
        promo: "",

        // Data rincian untuk kebutuhan modal JenisOrder (jika di-edit di layar SO)
        ukuranKaos: parsedJson.ukuranKaos || [],
        titikCetak: parsedJson.titikCetak || [],
        sourceItems: parsedJson.sourceItems || [],
        isFreeGift: d.pend_is_free_gift === "Y" || d.pend_is_free_gift === true,
      };
    });

    // 9. Finalisasi Tampilan Grid
    addNewRow(); // Tambahkan baris kosong di akhir grid
    await nextTick(); // Tunggu Vue merender ulang DOM
    calculateTotals(); // Hitung ulang total, sisa bayar, dan status AKTIF/PASIF
    isInitialLoad.value = false;

    toast.success(`Data Penawaran ${penawaran.nomor} berhasil dimuat.`);
  } catch (error: unknown) {
    console.error("Error onPenawaranSelected:", error);
    if (axios.isAxiosError(error)) {
      toast.error(
        `Gagal memuat detail Penawaran: ${error.response?.data?.message || error.message}`
      );
    } else {
      toast.error("Terjadi kesalahan sistem saat memuat data penawaran.");
    }
  }
};

// Ganti dengan fungsi yang sudah terisi lengkap ini
const onProductsSelected = (selectedProducts: SoItemApi[]) => {
  isProductSearchVisible.value = false;
  if (!selectedProducts || selectedProducts.length === 0) return;

  // Hapus baris kosong tempat F1/F2 ditekan
  items.value.splice(activeRowIndex.value, 1);

  selectedProducts.forEach((product) => {
    const kodeUp = product.kode?.toUpperCase() || "";
    const namaUp = product.nama?.toUpperCase() || "";

    const isJasa =
      kodeUp.startsWith("JASA") ||
      kodeUp.startsWith("JS") ||
      isKodeSample(product.kode) ||
      kodeUp.includes("FILE") ||
      namaUp.includes("JASA") ||
      namaUp.includes("DESAIN") ||
      namaUp.includes("FILE");

    if (isJasa) {
      if (!isKodeSample(product.kode)) product.ukuran = "";
      items.value.push({
        id: Date.now() + Math.random(),
        kode: product.kode,
        nama: product.nama,
        kategori: product.kategori,
        ukuran: "",
        stok: product.stok ?? 0,
        harga: product.harga ?? 0,
        jumlah: 1,
        diskonPersen: 0,
        diskonRp: 0,
        total: product.harga ?? 0,
        barcode: product.barcode || product.kode,
        noSoDtf: "",
        noPengajuanHarga: "",
        pin: "",
        scannedQty: product.jumlah || 1,
        isReady: true,
        isCustomOrder: false,
        isJasa: true,
        terhitungPromo: false,
        promo: "",
      });
      return;
    }

    let initHarga = Number(product.harga);
    if (header.value.isMarketplace) {
      initHarga = Number(product.harga3 ?? product.harga ?? 0);
    }

    // ================================================================
    // [PERBAIKAN] CEK DUPLIKASI DIHAPUS!
    // Sekarang SC bebas menambah baris baru meskipun kode barangnya sama persis
    // (Berguna jika baris pertama sudah digembok Mutasi)
    // ================================================================
    items.value.push({
      id: Date.now() + Math.random(),
      kode: product.kode,
      nama: product.nama,
      kategori: product.kategori,
      ukuran: product.ukuran,
      stok: product.stok,
      harga: initHarga,
      jumlah: 1,
      diskonPersen: 0,
      diskonRp: 0,
      total: initHarga * 1,
      barcode: product.barcode,
      noSoDtf: "",
      noPengajuanHarga: "",
      scannedQty: 0,
      isReady: false,
      pin: "",
      terhitungPromo: false,
      promo: "",
    });
  });

  addNewRow();
  calculateTotals();
};

const onPanelProductsAdded = (selections: ProductPanelSelection[]) => {
  if (!header.value.customer) {
    toast.error("Pilih Customer terlebih dahulu.");
    return;
  }

  selections.forEach((sel) => {
    const kodeUp = sel.kode?.toUpperCase() || "";
    const namaUp = sel.nama?.toUpperCase() || "";
    const isJasa =
      kodeUp.startsWith("JASA") ||
      kodeUp.startsWith("JS") ||
      isKodeSample(sel.kode) ||
      kodeUp.includes("FILE") ||
      namaUp.includes("JASA") ||
      namaUp.includes("DESAIN") ||
      namaUp.includes("FILE");

    let initHarga = sel.harga || 0;
    if (header.value.isMarketplace) {
      // Panel belum mengirim harga3 (harga khusus marketplace) — pakai harga
      // reguler sebagai fallback, SC bisa koreksi manual di kolom Harga.
      initHarga = sel.harga || 0;
    }

    const newItem: SoItem = {
      id: Date.now() + Math.random(),
      kode: sel.kode,
      nama: sel.nama,
      kategori: sel.kategori || "",
      ukuran: isJasa && !isKodeSample(sel.kode) ? "" : sel.ukuran || "-",
      stok: sel.stok || 0,
      harga: initHarga,
      jumlah: sel.jumlah,
      diskonPersen: 0,
      diskonRp: 0,
      total: initHarga * sel.jumlah,
      barcode: sel.barcode || sel.kode,
      noSoDtf: "",
      noPengajuanHarga: "",
      pin: "",
      scannedQty: isJasa ? sel.jumlah : 0,
      isReady: isJasa,
      isJasa,
      terhitungPromo: false,
      promo: "",
    };

    const emptyIdx = items.value.findIndex((item) => !item.kode);
    if (emptyIdx !== -1) {
      items.value.splice(emptyIdx, 1, newItem);
    } else {
      items.value.push(newItem);
    }
  });

  addNewRow();
  calculateTotals();
};

const onSoDtfSelected = async (soDtf: { nomor: string; isLhk?: number | boolean }) => {
  isSoDtfSearchVisible.value = false;
  // Hapus baris kosong tempat F1 ditekan
  items.value.splice(activeRowIndex.value, 1);

  try {
    const response = await api.get<SoDtfDetail[]>(
      `/offer-form/search/so-dtf-details/${soDtf.nomor}`
    );
    const soDtfDetails = response.data;

    soDtfDetails.forEach((detail, index) => {
      const isDuplicate = items.value.some(
        (item) =>
          item.noSoDtf === detail.sd_nomor &&
          item.nama === detail.nama &&
          item.ukuran === detail.ukuran
      );
      if (!isDuplicate) {
        items.value.push({
          id: Date.now() + index + Math.random(),
          kode: detail.sd_nomor,
          nama: detail.nama,
          kategori: "CUSTOM",
          ukuran: detail.ukuran,
          jumlah: detail.jumlah,
          harga: detail.harga,
          total: detail.total,
          noSoDtf: detail.sd_nomor,
          isLhk: !!soDtf.isLhk,
          stok: 0,
          diskonPersen: 0,
          diskonRp: 0,
          barcode: "",
          noPengajuanHarga: "",
          pin: "",
          scannedQty: 0,
          isReady: false,
          terhitungPromo: false,
          promo: "",
        });
      }
    });

    addNewRow();
    calculateTotals();
  } catch (error: unknown) {
    if (axios.isAxiosError(error)) {
      toast.error(`Gagal memuat detail SO DTF ${soDtf.nomor}: ${error.response?.data?.message}`);
    } else {
      toast.error(`Gagal memuat detail SO DTF ${soDtf.nomor}`);
    }
  }
};

const onPriceProposalSelected = async (proposal: { nomor: string }) => {
  isPriceProposalSearchVisible.value = false;
  if (!proposal || !proposal.nomor) return;

  const isDuplicate = items.value.some((item) => item.noPengajuanHarga === proposal.nomor);
  if (isDuplicate) {
    toast.error(`No. Pengajuan ${proposal.nomor} sudah diinput di baris lain.`);
    return;
  }

  toast.info(`Memuat detail dari Pengajuan Harga ${proposal.nomor}...`);

  try {
    const response = await api.get<{
      headerData: PriceProposalHeader;
      itemsData: PriceProposalDetail[];
    }>(`/offer-form/search/price-proposal-details/${proposal.nomor}`);
    const { headerData, itemsData } = response.data;

    items.value.splice(activeRowIndex.value, 1);

    itemsData.forEach((detail) => {
      items.value.push({
        id: Date.now() + Math.random(),
        kode: detail.kode,
        nama: detail.nama,
        ukuran: detail.ukuran,
        stok: detail.stok,
        jumlah: detail.jumlah,
        harga: detail.harga,
        total: detail.total,
        diskonPersen: 0,
        diskonRp: 0,
        barcode: detail.barcode,
        noPengajuanHarga: headerData.ph_nomor,
        noSoDtf: "",
        scannedQty: 0,
        isReady: false,
        pin: "",
        terhitungPromo: false,
        promo: "",
      });
    });

    footer.value.diskonRp = headerData.ph_diskon || 0;

    addNewRow();
    calculateTotals();
  } catch (error: unknown) {
    if (axios.isAxiosError(error)) {
      toast.error(
        `Gagal memuat detail Pengajuan ${proposal.nomor}: ${error.response?.data?.message}`
      );
    } else {
      toast.error(`Gagal memuat detail Pengajuan ${proposal.nomor}`);
    }
  }
};

const applyDefaultDiscount = async () => {
  if (header.value.penawaran) return;

  // Maps (PRO-2026-003) boleh digabung dengan diskon member, jadi tidak memblokir P1.
  // Hanya promo lain (bulanan/otomatis) yang menggantikan diskon member.
  const nomorPromoNonMaps = (header.value.nomorPromo || "")
    .split(",")
    .map((n) => n.trim())
    .filter((n) => n !== "" && n !== "PRO-2026-003");
  if (nomorPromoNonMaps.length > 0) {
    footer.value.diskonPersen1 = 0;
    return;
  }
  if (footer.value.pinDiskon1) {
    return;
  }
  if (!header.value.customer || !header.value.levelKode) return;

  if (isEditMode.value && isInitialLoad.value) {
    return;
  }

  if (baseManualDiscountRp.value > 0) {
    return;
  }

  try {
    const response = await api.get("/so-form/lookup/default-discount", {
      params: {
        level: header.value.levelKode,
        total: totalDiscountable.value,
        gudang: header.value.gudang.kode,
        hasPin: footer.value.pinTanpaDp ?? "",
        hasAcc: footer.value.pinDiskon1 ? "Y" : "N",
        penawaran: header.value.penawaran || "",
      },
    });

    const defaultDisc = Number(response.data.discount ?? 0);

    // --- PERBAIKAN DI SINI ---
    // HAPUS baris: if (footer.value.diskonPersen1 && footer.value.diskonPersen1 !== 0) return;

    // Jika total 0 atau di bawah threshold terendah, pastikan diskon reset ke 0
    if (totalDiscountable.value <= 0) {
      footer.value.diskonPersen1 = 0;
      return;
    }

    // Selalu timpa dengan nilai terbaru dari backend (Misal: dari 5 ke 10)
    footer.value.diskonPersen1 = defaultDisc;
  } catch (err) {
    console.error("Gagal ambil diskon default:", err);
  }
};

// const handleDiscount1Change = async () => {
//   // Jangan lakukan apa-apa jika customer belum dipilih
//   if (!header.value.customer || !header.value.customer.level_kode) {
//     return;
//   }

//   try {
//     // 1. Panggil API untuk mendapatkan diskon standar
//     const response = await api.get('/so-form/lookup/default-discount', {
//       params: {
//         level: header.value.customer.level_kode,
//         total: footer.value.totalSo,
//         gudang: header.value.gudang.kode,
//       }
//     });
//     const defaultDiscountValue = response.data.discount;
//     const enteredDiscount = footer.value.diskonPersen1;

//     // 2. Jika diskon yang diinput BERBEDA dari standar, minta otorisasi
//     if (enteredDiscount !== defaultDiscountValue && enteredDiscount > 0) {
//       previousDiscount.value.persen1 = defaultDiscountValue;
//       challengeCode.value = Math.floor(1000 + Math.random() * 9000).toString();
//       isAuthModalVisible.value = true;
//     } else {
//       calculateTotals();
//     }
//   } catch (error: unknown) {
//     if (axios.isAxiosError(error)) {
//       toast.error('Gagal memvalidasi diskon standar: ' + (error.response?.data?.message || ''));
//     } else {
//       toast.error('Gagal memvalidasi diskon standar.');
//     }
//   }
// };

// // Fungsi untuk menangani perubahan Diskon % 2
// const handleDiscount2Change = () => {
//   if (footer.value.diskonPersen1 <= 0 && footer.value.diskonPersen2 > 0) {
//     toast.error('Diskon % 1 silahkan diisi dulu.');
//     footer.value.diskonPersen2 = 0;
//     return;
//   }
//   if (footer.value.diskonPersen2 > 0) {
//     previousDiscount.value.persen2 = 0;
//     challengeCode.value = Math.floor(1000 + Math.random() * 9000).toString();
//     isAuth2ModalVisible.value = true;
//   } else {
//     calculateTotals();
//   }
// };

// --- [BARU] Helper Request Authorization ---
const requestAuthorization = (
  title: string,
  jenis: string,
  nominal: number,
  extraData: {
    transaksi?: string;
    barcode?: string;
    keteranganLengkap?: string;
  } | null,
  onSuccess: (data: { authNomor: string; approver: string }) => void,
  onCancel: () => void
) => {
  authDialog.title = title;
  authDialog.jenis = jenis;
  authDialog.nominal = nominal;

  if (extraData) {
    authDialog.transaksi = extraData.transaksi || "";
    authDialog.barcode = extraData.barcode || "";
    authDialog.keterangan = extraData.keteranganLengkap || "";
  } else {
    authDialog.transaksi = "";
    authDialog.barcode = "";
    authDialog.keterangan = "";
  }

  // Wrapper agar modal tertutup sebelum callback dijalankan
  authDialog.onSuccess = (data) => {
    authDialog.show = false;
    onSuccess(data);
  };

  authDialog.onCancel = onCancel;
  authDialog.show = true;
};

const handleDiscountCostUpdate = (newData: typeof footer.value & { authNomor?: string }) => {
  // 2. Terapkan perubahan ke state footer
  footer.value.diskonPersen1 = newData.diskonPersen1;
  footer.value.diskonPersen2 = newData.diskonPersen2; // Maps 5% atau 2%
  footer.value.biayaKirim = newData.biayaKirim;

  // // [PERBAIKAN] Simpan nilai lama dulu sebelum ditimpa
  // const oldDiskonRp = baseManualDiscountRp.value;

  baseManualDiscountRp.value = newData.diskonRp || 0;

  // // Cek apakah user BENAR-BENAR merubah nilai secara manual
  // const isP1Changed =
  //   newData.diskonPersen1 > 0 &&
  //   !header.value.nomorPromo.includes(newData.diskonPersen1.toString());
  // const isRpChanged = baseManualDiscountRp.value !== oldDiskonRp; // Cek perubahan rupiah

  const hasManualInput =
    newData.pinDiskon1 ||
    newData.diskonRp > 0 ||
    (newData.diskonPersen1 > 0 && !header.value.nomorPromo);

  // [KUNCI PERBAIKAN]:
  // JIKA ADA PERUBAHAN MANUAL PADA DISKON DASAR ATAU PIN, BARU KITA KUNCI DAN HAPUS PROMO!
  if (hasManualInput) {
    lastSuggestedPromo.value = "MANUAL_AUTH"; // Kunci Utama Penolak Promo Otomatis

    // Bersihkan identitas promo bulanan, biarkan Maps jika aktif
    if (isMapsPersen(newData.diskonPersen2)) {
      header.value.nomorPromo = "PRO-2026-003";
      header.value.namaPromo = mapsNamaPromo(newData.diskonPersen2);
    } else {
      header.value.nomorPromo = "";
      header.value.namaPromo = "";
    }
  }

  // 4. LOGIKA PENGGABUNGAN ID PROMO MAPS
  if (isMapsPersen(newData.diskonPersen2)) {
    const p = newData.diskonPersen2;
    if (header.value.nomorPromo && !header.value.nomorPromo.includes("PRO-2026-003")) {
      header.value.nomorPromo = `${header.value.nomorPromo},PRO-2026-003`;
      header.value.namaPromo = `${header.value.namaPromo}${mapsSuffix(p)}`;
    } else if (!header.value.nomorPromo) {
      header.value.nomorPromo = "PRO-2026-003";
      header.value.namaPromo = mapsNamaPromo(p);
    }
  } else if ((header.value.nomorPromo || "").includes("PRO-2026-003")) {
    // Bersihkan ID Maps jika di-uncheck
    header.value.nomorPromo = header.value.nomorPromo
      .replace(/,PRO-2026-003|PRO-2026-003,/g, "")
      .replace("PRO-2026-003", "");
    header.value.namaPromo = stripMapsNama(header.value.namaPromo || "");
  }

  // ========================================================================
  // [PERBAIKAN KUNCI 2]: Tulis paksa nilai PIN (walaupun isinya undefined jika user membatalkan diskon)
  // ========================================================================
  footer.value.pinDiskon1 = newData.pinDiskon1;
  footer.value.pinDiskon2 = newData.pinDiskon2;
  if (newData.authNomor) header.value.nomorAuth = newData.authNomor;

  calculateTotals();
  toast.success("Diskon dan biaya berhasil diperbarui.");
};
const handleItemDiscountChange = (index: number) => {
  const item = items.value[index];

  // [BARU] Proteksi Input Manual
  if (item.noPengajuanHarga) {
    if (item.diskonPersen > 0 || item.diskonRp > 0) {
      toast.warning(
        "Item dengan No. Pengajuan Harga tidak diperbolehkan mendapat diskon tambahan."
      );
      item.diskonPersen = 0;
      item.diskonRp = 0;
    }
    calculateTotals();
    return;
  }

  // Exclude jasa/custom/dtf (Sama seperti logika lama)
  if (!isDiscountableItem(item)) {
    item.diskonPersen = 0;
    item.diskonRp = 0;
    calculateTotals();
    return;
  }

  const currentPersen = item.diskonPersen || 0;
  const currentRp = item.diskonRp || 0;

  // Jika diskon diisi (> 0), minta otorisasi
  if (currentPersen > 0 || currentRp > 0) {
    // Hitung nominal diskon item ini
    let nominalAuth = 0;
    if (currentRp > 0) {
      nominalAuth = currentRp * (item.jumlah || 1);
    } else {
      nominalAuth = (((item.harga || 0) * currentPersen) / 100) * (item.jumlah || 1);
    }

    const info = `Cust: ${header.value.customer?.nama || "Umum"}\nItem: ${item.nama}\nDiskon: ${
      currentPersen > 0 ? currentPersen + "%" : formatRupiah(currentRp)
    }`;

    requestAuthorization(
      "Otorisasi Diskon Item",
      "DISKON_ITEM",
      nominalAuth,
      {
        transaksi: header.value.nomor || "DRAFT SO",
        barcode: item.barcode,
        keteranganLengkap: info,
      },
      (authResult) => {
        item.pin = authResult.approver; // Simpan Approver
        if (authResult.authNomor) {
          header.value.nomorAuth = authResult.authNomor;
        }
        lastSuggestedPromo.value = "MANUAL_AUTH";
        calculateTotals();
        toast.success("Diskon item disetujui.");
      },
      () => {
        // Batal: Reset ke 0
        item.diskonPersen = 0;
        item.diskonRp = 0;
        calculateTotals();
        toast.info("Diskon item dibatalkan.");
      }
    );
  } else {
    calculateTotals();
  }
};

const openDpInput = () => {
  if (!header.value.customer) {
    return toast.error("Customer harus diisi terlebih dahulu.");
  }
  isDpInputVisible.value = true;
};

const onDpSaved = (newDp: DpItem) => {
  dpItems.value.push(newDp);
  calculateTotals();

  // Pastikan minimal DP diupdate berdasarkan jenis item yang ada
  const containsCustomOrder = items.value.some((i) => i.isCustomOrder);
  const containsDtf = items.value.some((i) => i.noSoDtf);

  if (containsCustomOrder || containsDtf) {
    footer.value.minimalDp = 0.5 * footer.value.netto;
  } else {
    footer.value.minimalDp = 0.3 * footer.value.netto;
  }

  // Refresh status SO setelah DP masuk
  const totalDp = footer.value.totalDp;
  header.value.statusSo = totalDp >= footer.value.minimalDp ? "AKTIF" : "PASIF";
};

const removeDpRow = (itemToRemove: DpItem) => {
  dpItems.value = dpItems.value.filter((item) => item.nomor !== itemToRemove.nomor);
  calculateTotals(); // Hitung ulang total setelah menghapus DP
};

const executePendingAction = () => {
  if (pendingAction.value) {
    pendingAction.value();
  }
  isConfirmDialogVisible.value = false;
};
const closeConfirmDialog = () => {
  isConfirmDialogVisible.value = false;
  pendingAction.value = null;
};
const closeForm = () => {
  router.push("/transaksi/penjualan/surat-pesanan");
};

const onNewCustomerSaved = (newCustomer: Customer) => {
  // Panggil onCustomerSelected untuk menjalankan semua validasi & mengisi form
  onCustomerSelected(newCustomer);
};

// const handleBarcodeScan = async () => {
//   if (!header.value.customer?.kode) {
//     // Ganti 'header.value.customer?.kode' jika perlu
//     toast.error("Pilih customer terlebih dahulu sebelum scan barcode!");
//     return; // Hentikan fungsi jika customer belum dipilih
//   }
//   const barcode = scannedBarcode.value;
//   if (!barcode) return;

//   // --- LOGIKA 1: Jika barang sudah ada di grid, tambah jumlahnya ---
//   const existingItem = items.value.find((item) => item.barcode === barcode && item.kode);
//   if (existingItem) {
//     existingItem.jumlah += 1;
//     // Panggil fungsi untuk hitung ulang total jika ada
//     // calculateTotals();
//     toast.info(`Jumlah untuk ${existingItem.nama} ditambah menjadi ${existingItem.jumlah}`);
//     scannedBarcode.value = ""; // Kosongkan input untuk scan berikutnya
//     return;
//   }

//   // --- LOGIKA 2: Jika barang belum ada, cari via API dan tambahkan baris baru ---
//   try {
//     // Panggil API baru yang kita buat
//     const response = await api.get(`/so-form/by-barcode/${barcode}`, {
//       params: { gudang: header.value.gudang.kode }, // Sesuaikan dengan cara Anda menyimpan kode gudang
//     });

//     const product = response.data;

//     let initHarga = Number(product.harga);
//     if (header.value.isMarketplace) {
//       initHarga = Number(product.harga3 || 0);
//     }

//     // Cari baris kosong pertama untuk diganti
//     const emptyRowIndex = items.value.findIndex((item) => !item.kode);

//     if (emptyRowIndex !== -1) {
//       // Ganti baris kosong dengan data produk baru
//       items.value.splice(emptyRowIndex, 1, {
//         id: Date.now(),
//         kode: product.kode as string,
//         nama: product.nama as string,
//         ukuran: product.ukuran as string,
//         kategori: product.kategori as string,
//         stok: Number(product.stok),
//         harga: initHarga,
//         jumlah: 1, // Default jumlah 1
//         diskonPersen: 0,
//         diskonRp: 0,
//         total: initHarga * 1,
//         barcode: product.barcode as string,
//         noSoDtf: "", // default kosong
//         noPengajuanHarga: "", // default kosong
//         scannedQty: 0, // 👈 TAMBAHKAN INI
//         isReady: false, // 👈 TAMBAHKAN INI
//         pin: "", // default kosong
//       });
//       addNewRow(); // Tambah baris kosong baru di akhir
//     } else {
//       // Jika tidak ada baris kosong (seharusnya tidak terjadi jika addNewRow dipakai)
//       // Anda bisa tambahkan logika push di sini
//       toast.error("Tidak ada baris kosong untuk menambahkan item baru.");
//     }

//     // Panggil fungsi untuk hitung ulang total jika ada
//     // calculateTotals();
//   } catch (err: unknown) {
//     if (axios.isAxiosError(err)) {
//       // Error berasal dari Axios
//       toast.error(err.response?.data?.message || `Barcode ${barcode} tidak valid.`);
//     } else if (err instanceof Error) {
//       // Error JS biasa
//       toast.error(err.message);
//     } else {
//       // Error tak dikenal
//       toast.error(`Barcode ${barcode} tidak valid.`);
//     }
//   } finally {
//     scannedBarcode.value = "";
//   }
// };

// --- LOGIKA ANTI MANUAL KETIK (HANYA SCANNER) ---
const lastKeyTime = ref(0);
const scannedBuffer = ref("");

const handleScannerInput = (e: KeyboardEvent) => {
  // Hanya berlaku untuk inputan scan verifikasi
  const currentTime = Date.now();
  const timeDiff = currentTime - lastKeyTime.value;

  // Jika jeda antar ketikan lebih dari 50 milidetik, anggap ini ketikan manual manusia.
  // Kosongkan buffer karena ini ketikan tidak sah.
  if (timeDiff > 50 && scannedBuffer.value.length > 0) {
    scannedBuffer.value = "";
  }

  lastKeyTime.value = currentTime;

  if (e.key === "Enter") {
    e.preventDefault(); // Mencegah form submit default

    // Jika buffer memiliki isi (berarti ketikannya cepat khas scanner)
    if (scannedBuffer.value.length > 0) {
      scannedBarcode.value = scannedBuffer.value;
      scannedBuffer.value = ""; // Bersihkan buffer setelah dipindahkan
      handleBarcodeScanVerify(); // Panggil fungsi verifikasi asli
    } else {
      // Jika kosong (karena ngetik manual lalu pencet Enter), tolak
      toast.warning("Mohon gunakan alat Barcode Scanner!");
      scannedBarcode.value = ""; // Bersihkan tampilan di UI
    }
  } else if (e.key.length === 1) {
    // Menangkap karakter alfanumerik biasa
    scannedBuffer.value += e.key;
  }
};

const preventPaste = (e: ClipboardEvent) => {
  e.preventDefault();
  toast.warning("Tindakan copy-paste tidak diizinkan. Mohon gunakan alat Scanner!");
};

const handleBarcodeScanVerify = async () => {
  const barcode = scannedBarcode.value.trim();
  if (!barcode) return;

  const matchingItems = items.value.filter((i) => String(i.barcode).trim() === barcode && i.kode);

  // KASUS A: Barcode belum ada di grid sama sekali → tambah barang
  // (tetap pakai barcode SKU-level, jalur ini di luar scope serialisasi)
  if (matchingItems.length === 0) {
    await addItemByBarcode(barcode);
    scannedBarcode.value = "";
    return;
  }

  // KASUS B: SO belum tersimpan → verify/mutasi belum relevan, scan
  // cuma nambah qty manual (SAMA seperti sebelumnya)
  if (!header.value.nomor) {
    const item = matchingItems[0];

    if (STICKER_DTF_LOCKED_KODE.includes(item.kode) && (item.stok || 0) <= 0) {
      toast.error(`Stok ${item.nama} habis, tidak bisa menambah qty.`);
      scannedBarcode.value = "";
      return;
    }

    item.jumlah = (item.jumlah || 0) + 1;
    calculateTotals();
    toast.info(`Qty ${item.nama} (${item.ukuran}) ditambah menjadi ${item.jumlah}.`);
    scannedBarcode.value = "";
    return;
  }

  // BARU: coba dulu sebagai unit_serial (QR baru per-pcs) — SO sudah
  // tersimpan, jadi mutasi bisa langsung dieksekusi backend
  try {
    const response = await api.post("/so-form/auto-mutasi-scan", {
      nomor_so: header.value.nomor,
      unit_serial: barcode,
    });
    const { kode, ukuran } = response.data;
    const item = items.value.find((i) => i.kode === kode && i.ukuran === ukuran);
    if (item) {
      item.scannedQty = (item.scannedQty || 0) + 1;
      item.isReady = item.scannedQty >= (item.jumlah || 0);
      item.mutatedQty = (item.mutatedQty || 0) + 1;
      item.isMutated = true;
      item.stok = Math.max(0, (item.stok || 0) - 1);
      addAdjustmentLog(item.kode, item.ukuran, 1, "SCAN", "Verifikasi & Auto-Mutasi fisik barang");
      toast.success(`${item.nama} terverifikasi & dimutasi (${item.scannedQty}/${item.jumlah})`);
    }
    scannedBarcode.value = "";
    return;
  } catch (unitError) {
    // Selain 404 (bukan sekadar "bukan unit_serial"), itu error beneran
    if (axios.isAxiosError(unitError) && unitError.response?.status !== 404) {
      toast.error(unitError.response?.data?.message || "Gagal melakukan mutasi otomatis.");
      scannedBarcode.value = "";
      return;
    }
    // 404 → bukan unit_serial, lanjut ke jalur lama (barcode SKU-level)
  }

  // Fallback: barcode SKU-level lama (SAMA seperti sebelumnya)
  const item = matchingItems.find((i) => Number(i.scannedQty || 0) < Number(i.jumlah || 0));

  if (!item) {
    showConfirmation(() => {
      addItemByBarcode(barcode);
    }, `${matchingItems[0].nama} sudah terverifikasi penuh (Ready). Tambah qty baru untuk barang ini?`);
    scannedBarcode.value = "";
    return;
  }

  const target = Number(item.jumlah || 0);
  const current = Number(item.scannedQty || 0);

  if (target === 0) {
    toast.error(`Isi Qty Order untuk ${item.nama} terlebih dahulu.`);
    scannedBarcode.value = "";
    return;
  }

  if (STICKER_DTF_LOCKED_KODE.includes(item.kode) && (item.stok || 0) <= 0) {
    toast.error(`Stok fisik ${item.nama} sudah habis. Tidak bisa diverifikasi/dimutasi.`);
    scannedBarcode.value = "";
    return;
  }

  if (current < target) {
    try {
      await api.post("/so-form/auto-mutasi-scan", {
        nomor_so: header.value.nomor,
        kode_barang: item.kode,
        ukuran: item.ukuran,
        qty: 1,
      });

      item.scannedQty = current + 1;
      item.isReady = item.scannedQty >= target;
      item.mutatedQty = (item.mutatedQty || 0) + 1;
      item.isMutated = true;
      item.stok = Math.max(0, (item.stok || 0) - 1);

      addAdjustmentLog(item.kode, item.ukuran, 1, "SCAN", "Verifikasi & Auto-Mutasi fisik barang");
      toast.success(`${item.nama} terverifikasi & dimutasi (${item.scannedQty}/${target})`);
    } catch (error) {
      if (axios.isAxiosError(error)) {
        toast.error(
          error.response?.data?.message || "Gagal melakukan mutasi otomatis ke database."
        );
      } else {
        toast.error("Terjadi kesalahan saat menghubungi server.");
      }
    }
  } else {
    toast.warning("Qty Ready sudah memenuhi atau melebihi jumlah Order di semua baris.");
  }

  scannedBarcode.value = "";
};

// // Fungsi navigasi ke Mutasi Stok
// const goToMutasiPesanan = () => {
//   if (!header.value.nomor) {
//     toast.error("Simpan SO terlebih dahulu untuk mendapatkan nomor referensi mutasi.");
//     return;
//   }

//   // Resolve URL ke halaman Mutasi dengan query param
//   const routeData = router.resolve({
//     name: "MutasiStokCreate", // Sesuaikan dengan nama route di router/index.ts
//     query: {
//       refSo: header.value.nomor,
//       autoLoad: "true",
//     },
//   });

//   window.open(routeData.href, "_blank");
// };

const goToBatalMutasi = () => {
  if (!header.value.nomor) return;

  const routeData = router.resolve({
    name: "MutasiStokCreate", // Sesuaikan dengan nama route Mutasi Anda
    query: {
      refSo: header.value.nomor,
      jenis: "PS", // Langsung set jenis Pesanan ke Showroom
      autoLoad: "true", // Perintahkan halaman mutasi untuk langsung cari data
    },
  });

  window.open(routeData.href, "_blank");
};

// const saveJenisOrder = async () => {
//   dialogs.jenisOrder = false;
//   if (!formJenisOrder.jenis) {
//     toast.error("Pilih jenis order terlebih dahulu.");
//     return;
//   }

//   header.value.jenisOrder = formJenisOrder.jenis;
//   header.value.ukuranOrder = formJenisOrder.ukuran;
//   header.value.titikOrder = formJenisOrder.titik;

//   // update DP minimal
//   if (formJenisOrder.jenis.toUpperCase().includes("CUSTOM")) {
//     footer.value.minimalDp = 0.5 * footer.value.netto;
//     toast.info("Minimal DP diubah menjadi 50% karena jenis order custom.");
//   } else {
//     footer.value.minimalDp = 0.3 * footer.value.netto;
//   }

//   // Hitung ulang harga otomatis via backend
//   try {
//     const { data } = await api.post("/so-form/hitung-harga", {
//       jenis: formJenisOrder.jenis,
//       ukuran: formJenisOrder.ukuran,
//       titik: formJenisOrder.titik,
//       items: items.value,
//     });
//     items.value = data.items;
//     calculateTotals();
//     toast.success("Harga berhasil diperbarui berdasarkan jenis order.");
//   } catch (err) {
//     toast.error("Gagal menghitung harga custom.", err);
//   }
// };

const handleJenisOrderSaved = (data: JenisOrderSaved) => {
  header.value.jenisOrderKode = data.jenisOrder;
  header.value.jenisOrderNama = data.namaOrder;
  header.value.namaDtf = data.namaOrder;

  // 1. Ambil snapshot item lama untuk referensi sourceItems (Opsional, sesuai logic Mas sebelumnya)
  const sourceItemsSnapshot = JSON.parse(
    JSON.stringify(
      items.value
        .filter((i) => !i.isCustomOrder && i.kode !== "CUSTOM")
        .map((i) => ({
          kode: i.kode,
          nama: i.nama,
          ukuran: i.ukuran,
          jumlah: i.jumlah,
        }))
    )
  );

  // 2. HAPUS baris kosong paling bawah sebelum nambahin item baru
  items.value = items.value.filter((i) => i.kode !== "");

  // 3. LOOPING: Pecah data per ukuran menjadi baris tersendiri
  data.customData.ukuranKaos.forEach(
    (u: { ukuran: string; jumlah: number; harga: number }, index: number) => {
      if (u.ukuran && (u.jumlah || 0) > 0) {
        items.value.push({
          id: Date.now() + Math.random() + index,
          kode: "CUSTOM",
          nama: data.namaOrder,
          kategori: "CUSTOM", // [BARU]
          ukuran: u.ukuran,
          stok: 0,
          jumlah: u.jumlah,
          harga: u.harga,
          diskonPersen: 0,
          diskonRp: 0,
          total: u.jumlah * u.harga,
          barcode: "",
          noSoDtf: "",
          noPengajuanHarga: "",
          pin: "",
          scannedQty: 0,
          isReady: false,
          isCustomOrder: true,
          sod_custom: "Y",
          sod_custom_nama: data.namaOrder,
          sod_custom_data: JSON.stringify({
            ukuranKaos: [u],
            titikCetak: data.customData.titikCetak,
            hargaPerCm: data.customData.hargaPerCm,
            sourceItems: sourceItemsSnapshot,
          }),
          ukuranKaos: [u],
          titikCetak: data.customData.titikCetak,
          sourceItems: sourceItemsSnapshot,
          terhitungPromo: false,
          promo: "",
        });
      }
    }
  );

  // 4. Tambahkan kembali baris kosong untuk input manual berikutnya
  addNewRow();

  calculateTotals();
  dialogs.jenisOrder = false;
  toast.success(`Berhasil menambahkan ${data.customData.ukuranKaos.length} baris order custom.`);
};

const loadJenisOrder = async () => {
  loadingJenisOrder.value = true;
  try {
    const { data } = await api.get("/so-form/lookup/jenis-order");

    jenisOrderList.value = data;
  } catch (err) {
    console.error("❌ Gagal load jenis order:", err);
  } finally {
    loadingJenisOrder.value = false;
  }
};

const openJenisOrderModal = () => {
  // 🔹 Validasi 1: Pastikan customer dipilih
  if (!header.value.customer) {
    toast.error("Pilih customer terlebih dahulu sebelum input jenis order.");
    return;
  }

  // 🔹 Validasi 2: Pastikan ada penawaran atau tabel item sudah keisi
  const hasPenawaran = !!header.value.penawaran;
  const hasItems = items.value.some((it) => it.kode && it.nama);

  if (!hasPenawaran && !hasItems) {
    toast.error("Isi detail barang dari Penawaran terlebih dahulu sebelum input jenis order.");
    return;
  }

  // ✅ Semua aman, buka modal
  dialogs.jenisOrder = true;
};

const openSoDtfInNewTab = (item: SoItem) => {
  if (!header.value.nomor) {
    toast.error("Simpan SO terlebih dahulu untuk mendapatkan nomor referensi.");
    return;
  }

  // [PERBAIKAN] Cek apakah baris ini adalah baris baru (ID sintetis dari Date.now()).
  // ID dari Date.now() akan selalu bernilai angka triliunan (> 1000000000000),
  // sedangkan ID dari database (dbLineId) biasanya angka kecil atau string.
  const isNewRow = typeof item.id === "number" && item.id > 1000000000000;

  if (isNewRow) {
    toast.error(
      "Baris ini baru ditambahkan. Simpan perubahan SO terlebih dahulu sebelum membuat SO DTF."
    );
    return;
  }

  const url = router.resolve({
    path: "/transaksi/penjualan/dtf/so-dtf/new",
    query: {
      refSo: header.value.nomor,
      lineId: item.id,
    },
  }).href;

  window.open(url, "_blank");
};

// [BARU] Handle Promo Terpilih dari Modal F1
const onPromoSelected = (promo: { nomor: string; namaPromo: string }) => {
  // Jika promo barang (beli 3 100rb), reset grid
  if (promo.nomor === "PRO-2025-005" && items.value.some((i) => i.kode)) {
    showConfirmation(() => {
      header.value.nomorPromo = promo.nomor;
      header.value.namaPromo = promo.namaPromo;
      footer.value.diskonPersen1 = 0; // Hapus diskon member
      footer.value.diskonPersen2 = 0;
      footer.value.diskonRp = 0; // Hapus diskon manual/bulanan
      items.value = []; // Kosongkan grid
      addNewRow();
      dialogs.promoSearch = false;
      closeConfirmDialog();
    }, "Menerapkan promo ini akan menghapus semua barang di keranjang. Lanjutkan?");
  } else {
    header.value.nomorPromo = promo.nomor;
    header.value.namaPromo = promo.namaPromo;
    footer.value.diskonPersen1 = 0; // Hapus diskon member
    footer.value.diskonPersen2 = 0;
    footer.value.diskonRp = 0; // Hapus diskon manual/bulanan
    dialogs.promoSearch = false;
  }
};

// [PERBAIKAN] Ganti 'any' dengan tipe data spesifik
const handleBonusSelection = (bonusItem: BonusItemSelection) => {
  dialogs.promoBonus = false;

  items.value.push({
    id: Date.now(),
    kode: bonusItem.kode,
    nama: `${bonusItem.nama} #BONUS`,
    ukuran: bonusItem.ukuran,
    stok: bonusItem.stok,

    // Pastikan qty diambil dari state promo
    jumlah: activePromoForBonus.value.qty,

    harga: 0,
    diskonPersen: 0,
    diskonRp: 0,
    total: 0,
    barcode: "",
    noSoDtf: "",
    noPengajuanHarga: "",
    pin: "",

    scannedQty: 0, // 👈 Fix Error: scannedQty missing
    isReady: false, // 👈 Fix Error: isReady missing

    // Flagging
    isCustomOrder: false,
    terhitungPromo: true, // [PENTING] Set true agar lolos validasi harga 0
  });

  addNewRow();
  calculateTotals();
};

// const applyPromoToItems = async (promoNomor: string) => {
//   if (!promoNomor) return;

//   try {
//     // [PERBAIKAN] Tambahkan Generic <PromoItemRule[]> agar response ter-typing
//     const { data } = await api.get<PromoItemRule[]>(`/invoice-form/lookup/promo-items/${promoNomor}`);
//     const promoItems = data || [];

//     items.value.forEach(item => {
//       // Logic match item dengan aturan promo
//       // [PERBAIKAN] Hapus ': any', TypeScript sekarang tahu tipe 'p' adalah PromoItemRule
//       const match = promoItems.find(p => p.kode === item.kode && p.ukuran === item.ukuran);

//       if (match) {
//         const harga = item.harga || 0;
//         const diskonPersen = match.discPersen || 0;
//         const diskonRp = match.discRp || (harga * diskonPersen / 100);

//         item.diskonPersen = diskonPersen;
//         item.diskonRp = diskonRp;

//         // [PERBAIKAN] Set flag ini agar validasi save tidak error saat harga jadi 0/murah
//         item.terhitungPromo = true;

//         // Update total baris
//         item.total = (item.jumlah || 0) * (harga - diskonRp);
//       }
//     });

//     calculateTotals();
//   } catch (err) {
//     console.error('Gagal menerapkan promo item:', err);
//   }
// };

const isStickerPromoToko = (item: SoItem) => {
  return (
    (item.barcode === "25014783" || item.kode === "2500053") &&
    item.ukuran?.toUpperCase() === "A6" &&
    (item.harga === 0 || item.terhitungPromo || item.promo === "PRO-2026-001")
  );
};

const applyPromoDiscount = async (proofFile?: File) => {
  // Gabungkan ID Promo jika Maps sedang aktif
  if (isMapsPersen(footer.value.diskonPersen2)) {
    header.value.nomorPromo = `${pendingPromoData.nomor},PRO-2026-003`;
    header.value.namaPromo = `${pendingPromoData.nama}${mapsSuffix(footer.value.diskonPersen2)}`;
  } else {
    header.value.nomorPromo = pendingPromoData.nomor;
    header.value.namaPromo = pendingPromoData.nama;
  }
  baseManualDiscountRp.value = pendingPromoData.diskon;
  footer.value.diskonPersen1 = 0;
  isPromoConfirmVisible.value = false;
  isStickerBonusRejected.value = false;
  lastSuggestedPromo.value = "";

  if (proofFile) {
    pendingReviewProofFile.value = proofFile;
    isCurrentPromoRequiresReview.value = true;
  } else {
    isCurrentPromoRequiresReview.value = false;
  }

  if (pendingPromoData.nomor === "PRO-2026-001") {
    await applyMarchBonusSticker(true);
  }
  calculateTotals();
  toast.success(`Promo ${pendingPromoData.nama} berhasil diterapkan.`);
};

// [BARU] Handler khusus buat event dari dialog yang butuh bukti review
const handleUsePromoWithProof = (file: File) => {
  applyPromoDiscount(file);
};

const useMemberDiscount = () => {
  lastSuggestedPromo.value = "MANUAL_AUTH";

  if (isMapsPersen(footer.value.diskonPersen2)) {
    header.value.nomorPromo = "PRO-2026-003";
    header.value.namaPromo = mapsNamaPromo(footer.value.diskonPersen2);
  } else {
    header.value.nomorPromo = "";
    header.value.namaPromo = "";
  }
  baseManualDiscountRp.value = 0;

  isPromoConfirmVisible.value = false;
  isStickerBonusRejected.value = true;

  // Hapus HANYA stiker promo A6
  const existingIdx = items.value.findIndex(
    (i) =>
      (String(i.barcode) === "25014783" || String(i.kode) === "2500053") &&
      String(i.ukuran).toUpperCase() === "A6" &&
      (i.harga === 0 || i.terhitungPromo || i.promo === "PRO-2026-001")
  );

  if (existingIdx !== -1) {
    items.value.splice(existingIdx, 1);
  }

  applyDefaultDiscount().then(() => {
    calculateTotals();
  });

  toast.info("Promo dilepas, kembali ke diskon member.");
};

// [BARU] Fungsi untuk menutup dialog tanpa merubah diskon apa pun
const closePromoDialog = () => {
  isPromoConfirmVisible.value = false;

  // Kunci agar popup tidak muncul terus-menerus untuk promo yang sama
  // setiap kali user mengetik sesuatu, TANPA menyentuh data diskon.
  lastSuggestedPromo.value = pendingPromoData.nomor;
};

const handleOpenDiscountModal = async () => {
  if (isReadonly.value) return;

  // SO lama yang tersimpan saat bug (P1 terhapus karena Maps): hitung ulang diskon member
  // hanya bila belum ada P1, belum ada diskon Rp manual, dan SO belum punya invoice.
  if (
    isEditMode.value &&
    !isAppendOnly.value &&
    (Number(footer.value.diskonPersen1) || 0) === 0 &&
    baseManualDiscountRp.value === 0
  ) {
    await applyDefaultDiscount();
    calculateTotals();
  }

  // Jika Maps atau Promo Bulanan sudah aktif, LANGSUNG BUKA MODAL tanpa nanya lagi!
  if (header.value.nomorPromo || footer.value.diskonPersen2 > 0) {
    isDiscountCostModalVisible.value = true;
    return;
  }

  if (potentialPromoDiscount.value > 0 && lastSuggestedPromo.value !== "MANUAL_AUTH") {
    isPromoConfirmVisible.value = true;
  } else {
    isDiscountCostModalVisible.value = true;
  }
};

// [BARU] Handler untuk menambah DP dari pencarian di DpListModal
const handleAddDp = (newDp: { nomor: string; jenis: string; nominal: number }) => {
  // 1. Cek Duplikasi
  if (dpItems.value.some((dp) => dp.nomor === newDp.nomor)) {
    toast.warning("DP/Setoran ini sudah ditambahkan.");
    return;
  }

  // 2. Tambahkan ke state dpItems
  dpItems.value.push({
    nomor: newDp.nomor,
    jenis: newDp.jenis,
    nominal: newDp.nominal,
    posting: "BELUM", // Default status
    fsk: "", // Default kosong
  });

  // 3. Hitung Ulang Total & Update UI
  calculateTotals();
  toast.success("DP berhasil ditambahkan.");

  // (Opsional) Trigger unsaved changes
  uiStore.setUnsavedChanges(true);
};

const getCategoryColor = (kategori: string | undefined) => {
  const k = (kategori || "").toUpperCase();
  switch (k) {
    case "SESIONAL":
      return "orange-darken-2";
    case "PESANAN":
      return "blue-darken-2";
    case "REGULER":
      return "green-darken-2";
    case "CUSTOM": // [BARU]
      return "purple-darken-2";
    default:
      return "grey-lighten-1";
  }
};

const autoReadyJasa = () => {
  items.value.forEach((item) => {
    const kodeUp = item.kode?.toUpperCase() || "";
    const namaUp = item.nama?.toUpperCase() || "";

    // 1. Deteksi apakah ini item Jasa/Ongkir/File Design
    const isJasaMurni =
      item.isJasa ||
      isKodeSample(item.kode) ||
      kodeUp.startsWith("JASA") ||
      kodeUp.startsWith("JS") ||
      kodeUp.includes("FILE") ||
      namaUp.includes("JASA") ||
      namaUp.includes("ONGKIR") ||
      namaUp.includes("FILE") ||
      namaUp.includes("DESAIN");

    if (isJasaMurni && item.kode) {
      // [PENTING] Set flag isJasa agar diabaikan filter allMutated
      item.isJasa = true;

      const targetQty = Number(item.jumlah || 0);
      if (item.scannedQty !== targetQty) {
        item.scannedQty = targetQty;
        item.isReady = true;
      }
    }

    // 2. Kriteria Custom & SO DTF tetap sama
    const isSpecialOrder =
      item.kode === "CUSTOM" ||
      item.isCustomOrder === true ||
      (!!item.noSoDtf && item.noSoDtf !== "");

    if (isSpecialOrder && item.kode) {
      const targetQty = Number(item.jumlah || 0);
      if (item.scannedQty !== targetQty) {
        item.scannedQty = targetQty;
        item.isReady = true;
      }
    }
  });
};

const getTypeColor = (type: string) => {
  switch (type) {
    case "SCAN":
      return "success";
    case "DELETE":
      return "error";
    case "MANUAL_ADD":
      return "info";
    case "MANUAL_SUB":
      return "warning";
    default:
      return "grey";
  }
};

const isHargaReadonly = (item: SoItem) => {
  // 1. Selalu kunci jika sudah terikat dengan SO DTF atau Pengajuan Harga
  if (item.noSoDtf || item.noPengajuanHarga) return true;

  // 2. Jika barang JASA atau CUSTOM, biarkan bisa diedit
  if (item.isJasa || item.kode === "CUSTOM" || item.isCustomOrder) return false;

  // 3. Jika barang merupakan BONUS (Stiker/Promo), pasti kunci harganya
  if (item.kategori === "BONUS" || item.terhitungPromo) return true;

  // ========================================================================
  // [KUNCI PERBAIKAN]: Logic "Sticky Editable"
  // ========================================================================
  // Jika saat ini harganya 0, null, atau kosong, tandai baris ini agar
  // SETERUSNYA bisa diedit (pakai flag _isHargaEditable yang ada di interface)
  if (item.harga === 0 || item.harga === null || item.harga === undefined) {
    item._isHargaEditable = true;
  }

  // Jika baris ini sudah ditandai bisa diedit (karena asalnya harga 0),
  // jangan pernah dikunci lagi walaupun harganya sudah diisi.
  if (item._isHargaEditable) return false;
  // ========================================================================

  // 4. Jika barang Reguler yang punya kode dan SUDAH ADA harganya dari database, KUNCI!
  if (item.kode) return true;

  return false;
};

const refreshOnFocus = () => {
  // JANGAN refresh jika form dalam keadaan kotor (ada perubahan yang belum disave)
  if (uiStore.hasUnsavedChanges) {
    console.log("Auto-refresh dicegah karena ada perubahan yang belum disimpan.");
    return;
  }

  // JANGAN refresh jika ada modal/dialog yang sedang terbuka
  // Cek apakah Auth, DP, atau jenis order sedang terbuka
  if (
    authDialog.show ||
    isDiscountCostModalVisible.value ||
    isDpInputVisible.value ||
    isConfirmDialogVisible.value ||
    isPromoConfirmVisible.value
  ) {
    return;
  }

  if (isEditMode.value && header.value.nomor && !isLoading.value && !isSaving.value) {
    loadDataForEdit(header.value.nomor, true); // silent = true
  }
};

const decrementReady = (item: SoItem) => {
  // Jangan kurangi jika qty sudah 0
  if (item.scannedQty <= 0) return;

  // Proteksi: Barang Jasa/Custom/DTF tidak bisa dikurangi manual karena statusnya "Auto Ready"
  if (item.isJasa || item.isCustomOrder || !!item.noSoDtf) {
    toast.warning("Qty barang Jasa/Custom otomatis mengikuti Qty Order.");
    return;
  }

  // Kurangi qty
  item.scannedQty -= 1;
  item.isReady = item.scannedQty >= (item.jumlah || 0);

  // Catat ke log koreksi agar terpantau manager
  addAdjustmentLog(item.kode, item.ukuran, -1, "MANUAL_SUB", "Pengurangan qty scan manual oleh SC");

  toast.info(`Verifikasi ${item.nama} dikurangi menjadi ${item.scannedQty}`);
};

const onMemberSaved = (data: MemberData) => {
  const isKaryawanPrint = header.value.customer?.kode === "K-00079";

  if (isKaryawanPrint) {
    header.value.memberNik = data.nik || "";
    header.value.memberHp = data.nik || ""; // Mapping NIK ke HP
  } else {
    header.value.memberNik = "";
    header.value.memberHp = data.hp ?? "";
  }

  header.value.memberNama = data.nama;
  header.value.memberAlamat = data.alamat;
  header.value.memberGender = data.gender;
  header.value.memberUsia = String(data.usia);
  header.value.memberReferensi = data.referensi;

  dialogs.memberForm = false;
  toast.info(
    isKaryawanPrint ? "Data karyawan berhasil diperbarui." : "Data member berhasil diperbarui."
  );
};

const updateMemberInfo = (customer: Customer) => {
  const phone = customer?.telp || "";
  header.value.memberHp = phone;
  memberHpToSearch.value = phone;
};

const handleKodeKeydown = (e: KeyboardEvent, index: number, item: SoItem) => {
  if (item.isCustomOrder) return;

  switch (e.key) {
    case "F1":
      e.preventDefault();
      openProductSearch(index, false);
      break;

    case "F2":
      e.preventDefault();
      openProductSearch(index, true);
      break;
  }
};

watch(
  // Daftar semua state yang akan memicu kalkulasi ulang
  [
    items,
    () => header.value.ppnPersen,
    () => footer.value.biayaKirim,
    () => footer.value.diskonPersen1,
    () => footer.value.diskonPersen2,
    () => footer.value.diskonRp,
  ],
  () => {
    calculateTotals();
  },
  { deep: true } // 'deep' diperlukan untuk memantau perubahan di dalam 'items'
);

watch(
  [() => header.value.tanggal, () => header.value.top],
  ([newTanggal, newTop]) => {
    // parseDate sekarang sudah aman menangani string maupun object
    const date = parseDate(newTanggal);
    if (isValid(date)) {
      header.value.tempo = format(addDays(date, Number(newTop) || 0), "yyyy-MM-dd");
    }
  },
  { immediate: true }
);

watch(
  () => dialogs.jenisOrder,
  (val) => {
    if (val) loadJenisOrder();
  }
);

watch(
  () => promoHeaderProxy.nomorPromo,
  (val) => {
    header.value.nomorPromo = val;
  }
);
watch(
  () => promoHeaderProxy.namaPromo,
  (val) => {
    header.value.namaPromo = val;
  }
);
watch(
  () => promoHeaderProxy.diskonRp,
  (val) => {
    footer.value.diskonRp = val;
  }
);
watch(
  () => promoHeaderProxy.diskonPersen1,
  (val) => {
    footer.value.diskonPersen1 = val;
  }
);

watch(totalDiscountable, async () => {
  await applyDefaultDiscount();
});

watch(
  items,
  () => {
    freeGift.debouncedCheckFreeGiftQuota();
  },
  { deep: true }
);

// --- WATCHERS (UNSAVED CHANGES) ---
watch(
  [header, items, footer, dpItems],
  () => {
    // Abaikan jika sedang loading awal atau saving
    if (isLoading.value || isSaving.value) return;

    // Cek apakah form "kotor"
    // 1. Header: Customer atau Sales dipilih
    const hasHeader = header.value.customer !== null || header.value.salesCounter !== "";

    // 2. Items: Ada item valid (kode terisi)
    const hasItems = items.value.some((i) => i.kode !== "");

    // 3. DP: Ada data DP
    const hasDp = dpItems.value.length > 0;

    if (hasHeader || hasItems || hasDp) {
      uiStore.setUnsavedChanges(true);
    } else {
      // Jika kembali kosong bersih
      uiStore.setUnsavedChanges(false);
    }
  },
  { deep: true }
);

onMounted(async () => {
  // tambah async
  if (isUserKon.value) {
    applyMarketplaceMode();
  }

  markAsSaved();
  if (!authStore.can(MENU_ID, requiredPermission.value)) {
    toast.error(
      `Anda tidak memiliki izin untuk ${isEditMode.value ? "mengubah" : "membuat"} data ini.`
    );
    router.back();
    return;
  }

  if (isEditMode.value) {
    loadDataForEdit(route.params.nomor as string);
  } else {
    resetForm();
    isLoading.value = false;
  }

  // fetchPromos butuh cabang & tanggal — sesuai signature composable
  await autoPromo.fetchPromos(header.value.gudang.kode, header.value.tanggal);

  if (route.query.refPenawaran) {
    const nomorPen = route.query.refPenawaran as string;
    onPenawaranSelected({ nomor: nomorPen });
  }
});

onMounted(async () => {
  try {
    loadingJenisOrder.value = true;
    const { data } = await api.get("/so-form/lookup/jenis-order"); // tanpa params
    jenisOrderList.value = data;
  } catch (error) {
    console.error("Gagal mengambil jenis order:", error);
  } finally {
    loadingJenisOrder.value = false;
  }
});

onMounted(() => {
  window.addEventListener("focus", refreshOnFocus);
  window.addEventListener("keydown", handleGlobalShortcuts);
});

onUnmounted(() => {
  window.removeEventListener("focus", refreshOnFocus);

  window.removeEventListener("keydown", handleGlobalShortcuts);
});
const blockedSelectors = [".so-dtf-field", ".pengajuan-field"];
const handleGlobalShortcuts = (e: KeyboardEvent) => {
  const target = e.target as HTMLElement;
  if (blockedSelectors.some((sel) => target.closest(sel))) return;

  if (e.code === "F1") {
    e.preventDefault();
    openProductSearch(activeRowIndex.value, false, false); // F1 = Pake Promo
  }
  if (e.code === "F2") {
    e.preventDefault();
    openProductSearch(activeRowIndex.value, true, false); // F2 = Multi Pake Promo
  }
  if (e.code === "F3") {
    e.preventDefault();
    // F3 = Buka SEMUA barang (Abaikan Promo)
    openProductSearch(activeRowIndex.value, true, true);
    toast.info("Mencari seluruh master barang (Filter Promo Dimatikan)");
  }
};

const stopAndOpenSoDtf = (index: number) => {
  event?.stopImmediatePropagation?.(); // ⛔ blok F1 global
  openSoDtfSearch(index);
};

const stopAndOpenPriceProposal = (index: number) => {
  event?.stopImmediatePropagation?.(); // ⛔ blok F1 global
  openPriceProposalSearch(index);
};
</script>

<template>
  <PageLayout :title="pageTitle" desktop-mode icon="mdi-file-document-edit-outline">
    <template #header-actions>
      <v-btn
        size="small"
        :color="isLeftColumnVisible ? 'blue-grey' : 'primary'"
        :variant="isLeftColumnVisible ? 'tonal' : 'flat'"
        :prepend-icon="isLeftColumnVisible ? 'mdi-eye-off-outline' : 'mdi-eye-outline'"
        @click="isLeftColumnVisible = !isLeftColumnVisible"
      >
        {{ isLeftColumnVisible ? "Sembunyikan Header" : "Tampilkan Header" }}
      </v-btn>
      <!-- <v-btn color="indigo-darken-2" size="small" prepend-icon="mdi-hammer-wrench"
        :disabled="!header.nomor || !header.customer" @click="isSpkDialogVisible = true">
        Buat SPK Produksi
      </v-btn> -->
      <v-btn
        color="cyan-darken-2"
        size="small"
        prepend-icon="mdi-tshirt-crew-outline"
        :disabled="!header.customer && !header.penawaran"
        @click="openJenisOrderModal"
      >
        Input Jenis Order
      </v-btn>
      <v-btn
        color="deep-purple-darken-1"
        size="small"
        prepend-icon="mdi-cart-plus"
        :disabled="!header.customer"
        @click="isProductPanelVisible = true"
      >
        Cari Produk
      </v-btn>
      <v-spacer></v-spacer>
      <v-btn
        size="small"
        class="btn-simpan-so"
        variant="flat"
        prepend-icon="mdi-content-save"
        @click="save"
        :loading="isSaving"
        :disabled="isSaving || isSavingDisabled"
      >
        Simpan
      </v-btn>
      <v-btn
        size="small"
        color="success"
        prepend-icon="mdi-receipt-text-plus"
        @click="saveAndConvertToInvoice"
        :loading="isSaving"
        :disabled="isSaving || !bisaJadikanInvoice"
      >
        Jadikan Invoice
      </v-btn>

      <div
        v-if="hasUnfinishedDtf && !isExemptFromLhkRule"
        class="text-caption text-warning mt-1 font-weight-bold"
      >
        * Item SO DTF yang belum LHK tidak ikut ditagih. Sisanya bisa ditagih bertahap.
      </div>

      <div
        v-else-if="hasUnfinishedDtf && isExemptFromLhkRule"
        class="text-caption text-warning mt-1 font-weight-bold"
      >
        * Peringatan: Ada SO DTF belum LHK (Akses khusus K01/K03 diizinkan).
      </div>
      <v-btn
        size="small"
        prepend-icon="mdi-cancel"
        @click="showConfirmation(resetForm, 'Batalkan perubahan dan kosongkan form?')"
      >
        Batal
      </v-btn>
      <v-btn
        size="small"
        prepend-icon="mdi-close"
        @click="
          showConfirmation(closeForm, 'Tutup form? Perubahan yang belum disimpan akan hilang.')
        "
      >
        Tutup
      </v-btn>
    </template>

    <div class="form-grid-container" :class="{ 'hide-left': !isLeftColumnVisible }">
      <!-- Kolom Kiri -->
      <div class="left-column">
        <div class="desktop-form-section header-section">
          <template v-if="header.isMarketplace">
            <div class="bg-orange-lighten-5 pa-2 mb-3 rounded border border-dashed border-orange">
              <div
                class="text-subtitle-2 font-weight-bold text-orange-darken-4 mb-2 d-flex align-center"
              >
                <v-icon size="small" class="mr-1">mdi-store</v-icon>
                MODE PESANAN MARKETPLACE
              </div>
              <v-row dense>
                <v-col cols="6">
                  <v-text-field
                    label="Nomor Pesanan Marketplace"
                    v-model="header.mpNomorPesanan"
                    variant="outlined"
                    density="compact"
                    prepend-inner-icon="mdi-clipboard-text"
                    hide-details
                    bg-color="white"
                    placeholder="Paste No. Pesanan"
                  />
                </v-col>
                <v-col cols="6">
                  <v-text-field
                    label="Nomor Resi (AWB)"
                    v-model="header.mpResi"
                    variant="outlined"
                    density="compact"
                    prepend-inner-icon="mdi-barcode"
                    hide-details
                    bg-color="white"
                    placeholder="Scan Resi"
                  />
                </v-col>
              </v-row>
            </div>
          </template>
          <div class="field-section-label">
            <v-icon size="14" class="mr-1">mdi-file-document-outline</v-icon>
            Dokumen
          </div>
          <v-row dense>
            <v-col cols="5">
              <v-text-field
                label="Gudang"
                :disabled="!!header.penawaran || isHeaderLocked"
                :model-value="header.gudang.kode"
                readonly
                @click="openGudangSearch"
                :class="{ 'field-disabled': isEditMode }"
                variant="outlined"
                density="compact"
                hide-details
                append-inner-icon="mdi-magnify"
                class="search-field"
              />
            </v-col>
            <v-col cols="7">
              <v-text-field
                :model-value="header.gudang.nama"
                readonly
                filled
                density="compact"
                hide-details
                class="readonly-field"
              />
            </v-col>
            <v-col cols="6">
              <v-text-field
                label="Nomor"
                v-model="header.nomor"
                readonly
                filled
                density="compact"
                hide-details
                class="readonly-field nomor-field"
              />
            </v-col>
            <v-col cols="6">
              <v-text-field
                label="Tanggal"
                v-model="header.tanggal"
                type="date"
                variant="outlined"
                density="compact"
                hide-details
                :readonly="isEditMode"
                :min="!isEditMode ? format(new Date(), 'yyyy-MM-dd') : undefined"
                :max="!isEditMode ? format(new Date(), 'yyyy-MM-dd') : undefined"
              />
            </v-col>
            <v-col cols="6">
              <v-text-field
                label="Dateline"
                v-model="header.dateline"
                type="date"
                variant="outlined"
                density="compact"
                hide-details
              />
            </v-col>
            <v-col cols="6">
              <v-text-field
                label="Sales Counter"
                v-model="header.salesCounter"
                readonly
                @click="openSalesCounterSearch"
                variant="outlined"
                density="compact"
                hide-details
                append-inner-icon="mdi-magnify"
                class="search-field"
              />
            </v-col>
          </v-row>

          <div class="field-section-label mt-3">
            <v-icon size="14" class="mr-1">mdi-account-outline</v-icon>
            Customer
          </div>
          <v-row dense>
            <v-col cols="12">
              <v-text-field
                label="Customer"
                :disabled="!!header.penawaran"
                :model-value="
                  header.customer ? `${header.customer.kode} - ${header.customer.nama}` : ''
                "
                readonly
                @click="isCustomerSearchVisible = true"
                variant="outlined"
                density="compact"
                hide-details
                append-inner-icon="mdi-magnify"
                class="search-field"
              >
                <template #prepend-inner>
                  <v-btn
                    :disabled="!!header.penawaran || isHeaderLocked"
                    icon="mdi-account-plus"
                    size="x-small"
                    variant="tonal"
                    class="me-2"
                    @click.stop="isNewCustomerFormVisible = true"
                    title="Buat Customer Baru"
                  ></v-btn>
                </template>
              </v-text-field>
            </v-col>
            <v-col cols="12">
              <v-text-field
                label="Alamat"
                :model-value="header.customer?.alamat"
                readonly
                filled
                density="compact"
                hide-details
                class="readonly-field"
              />
            </v-col>
            <v-col cols="7">
              <v-text-field
                label="Kota / Telp"
                :model-value="
                  header.customer ? `${header.customer.kota} / ${header.customer.telp}` : ''
                "
                readonly
                filled
                density="compact"
                hide-details
                class="readonly-field"
              />
            </v-col>
            <v-col cols="5">
              <div class="level-chip-wrapper">
                <div class="level-chip-label">Level</div>
                <v-chip
                  v-if="header.levelNama"
                  size="small"
                  color="red-darken-2"
                  variant="flat"
                  class="font-weight-bold"
                >
                  {{ header.levelNama }}
                </v-chip>
                <span v-else class="text-caption text-medium-emphasis">-</span>
              </div>
            </v-col>
          </v-row>

          <div class="field-section-label mt-3">
            <v-icon size="14" class="mr-1">mdi-cog-outline</v-icon>
            Pengaturan Transaksi
          </div>
          <v-row dense>
            <v-col cols="12" v-if="!header.isMarketplace">
              <v-text-field
                label="No. Penawaran"
                v-model="header.penawaran"
                readonly
                :disabled="isHeaderLocked"
                @click="openPenawaranSearch"
                variant="outlined"
                density="compact"
                hide-details
                append-inner-icon="mdi-magnify"
                class="search-field"
                :clearable="!isHeaderLocked"
                @click:clear="header.penawaran = ''"
              />
            </v-col>

            <v-col cols="4">
              <v-text-field
                label="TOP"
                v-model.number="header.top"
                type="number"
                variant="outlined"
                density="compact"
                hide-details
                class="text-end"
              />
            </v-col>
            <v-col cols="4">
              <v-text-field
                label="PPN %"
                v-model.number="header.ppnPersen"
                type="number"
                variant="outlined"
                density="compact"
                hide-details
                class="text-end"
              />
            </v-col>
            <v-col cols="4">
              <v-text-field
                label="Tempo/Tgl"
                v-model="header.tempo"
                type="date"
                readonly
                filled
                density="compact"
                hide-details
                class="readonly-field"
              />
            </v-col>

            <v-col cols="12">
              <v-text-field
                label="Keterangan"
                v-model="header.keterangan"
                variant="outlined"
                density="compact"
                hide-details
              />
            </v-col>
            <v-col cols="4" v-if="!header.isMarketplace">
              <v-text-field
                label="Promo"
                v-model="header.nomorPromo"
                @click="dialogs.promoSearch = true"
                prepend-inner-icon="mdi-ticket-percent"
                density="compact"
                hide-details
                placeholder="F1..."
                readonly
                class="search-field promo-field"
              >
                <template #append-inner>
                  <v-icon
                    v-if="header.nomorPromo"
                    size="small"
                    color="error"
                    @click.stop="clearPromo"
                    title="Hapus Promo"
                    >mdi-close-circle</v-icon
                  >
                </template>
              </v-text-field>
            </v-col>
            <v-col cols="8" v-if="!header.isMarketplace">
              <v-text-field
                label="Nama Promo"
                v-model="header.namaPromo"
                density="compact"
                readonly
                filled
                hide-details
                class="readonly-field"
              />
            </v-col>
          </v-row>

          <v-input
            :label="memberLabel"
            :append-inner-icon="isReadonly ? '' : 'mdi-pencil'"
            hide-details
            class="custom-input-button mt-3"
            :class="{
              'disabled-input': isReadonly,
              'border-error': header.customer?.kode === 'K-00079' && !header.memberNik,
            }"
            @click="!isReadonly && (dialogs.memberForm = true)"
          >
            <div v-if="header.memberNik || header.memberHp" class="input-content">
              <strong>{{ header.memberNik || header.memberHp }}</strong> - {{ header.memberNama }}
            </div>
            <div v-else class="input-placeholder text-error font-weight-bold">
              {{
                header.customer?.kode === "K-00079"
                  ? "WAJIB ISI DATA KARYAWAN!"
                  : "Klik untuk isi info member..."
              }}
            </div>
          </v-input>
        </div>
        <div class="desktop-form-section status-section" v-if="!header.isMarketplace">
          <v-alert
            density="compact"
            variant="tonal"
            :color="
              statusSoTampil === 'AKTIF'
                ? 'success'
                : statusSoTampil === 'MENUNGGU ACC'
                ? 'warning'
                : 'error'
            "
            class="mb-2 d-flex align-center"
          >
            Status SO: <strong class="ml-1">{{ statusSoTampil }}</strong>
            <v-spacer />
            <div class="text-caption font-weight-bold text-center">
              {{ isSoKpr ? "Limit piutang dicek saat simpan" : minimalDpText }}
            </div>
          </v-alert>
        </div>
      </div>

      <!-- Kolom Kanan -->
      <div class="right-column">
        <div class="desktop-form-section scanner-section mb-2">
          <v-row dense align="center" no-gutters>
            <v-col cols="12" md="6">
              <v-text-field
                v-model="scannedBarcode"
                label="Scan Barang (Tambah / Verifikasi Otomatis)"
                placeholder="Arahkan scanner ke barcode..."
                variant="outlined"
                density="compact"
                prepend-inner-icon="mdi-barcode-scan"
                hide-details
                :color="allVerified ? 'success' : 'primary'"
                class="verify-scanner-field"
                @keydown="handleScannerInput"
                @paste="preventPaste"
              />
            </v-col>

            <v-col cols="12" md="6" class="d-flex ga-2 justify-end align-center">
              <v-tooltip
                v-if="items.some((i) => i.isMutated)"
                text="Item dengan tanda gembok terbuka sudah dimutasi ke stok pesanan dan tidak bisa diubah lagi."
                location="bottom"
              >
                <template #activator="{ props }">
                  <v-chip v-bind="props" size="small" variant="tonal" class="locked-info-chip">
                    <v-icon start size="14">mdi-lock-open-variant</v-icon>
                    Ada item termutasi
                  </v-chip>
                </template>
              </v-tooltip>

              <v-btn
                v-if="authStore.user?.cabang === 'KDC'"
                color="blue-grey"
                variant="outlined"
                size="small"
                prepend-icon="mdi-history"
                @click="isAdjustmentLogVisible = true"
              >
                Log
              </v-btn>
            </v-col>
          </v-row>
        </div>
        <!-- Wrapper untuk bagian yang bisa scroll -->
        <div class="scrollable-content">
          <div class="desktop-form-section main-grid-section">
            <v-slide-y-transition>
              <div v-if="freeGift.freeGiftQuota.available" class="free-gift-banner mb-3">
                <div class="banner-shine"></div>
                <div class="banner-content">
                  <div class="gift-icon-wrapper">
                    <v-icon icon="mdi-gift-outline" size="24" class="gift-bounce" />
                  </div>
                  <div class="banner-text">
                    <div class="banner-title">🎉 Hadiah Gratis Tersedia!</div>
                    <div class="banner-subtitle">
                      <template v-if="freeGiftCampaign === 'KF1_PANT'">
                        Belanja min Rp100.000 — customer berhak 1 Short Pant gratis
                      </template>
                      <template v-else-if="freeGiftCampaign === 'B3G1'">
                        Beli 3 pcs COMBED 24S — customer berhak 1 kaos COMBED 24S gratis (ukuran
                        terkecil yang dibeli)
                      </template>
                      <template v-else>
                        Customer berhak dapat COMBED 24S gratis — Sisa kuota:
                        <strong>{{ freeGift.freeGiftQuota.sisaKuota }}</strong>
                      </template>
                    </div>
                  </div>
                  <v-btn
                    color="white"
                    variant="flat"
                    size="small"
                    class="scan-gift-btn"
                    prepend-icon="mdi-barcode-scan"
                    @click="freeGift.openFreeGiftScanDialog"
                  >
                    Scan Hadiah Gratis
                  </v-btn>
                </div>
              </div>
            </v-slide-y-transition>
            <v-data-table
              :headers="mainTableHeaders"
              :items="items"
              :page="page"
              :items-per-page="rowsPerPage"
              :item-key="'id'"
              class="desktop-table vertically-aligned-table"
              fixed-header
              :item-class="(item: SoItem) =>
  item.isMutated ? 'row-locked' : item.isCustomOrder ? 'custom-row' : ''
"
            >
              <template #[`item.kode`]="{ item, index }">
                <div class="d-flex align-center">
                  <v-icon
                    v-if="item.isCustomOrder"
                    color="blue"
                    size="18"
                    class="me-2"
                    title="Item Custom (Jenis Order)"
                  >
                    mdi-tshirt-crew-outline
                  </v-icon>

                  <v-text-field
                    v-model="item.kode"
                    @focus="activeRowIndex = index"
                    @click="activeRowIndex = index"
                    variant="underlined"
                    density="compact"
                    hide-details
                    placeholder="F1/F2..."
                    :disabled="item.isCustomOrder || isRowLocked(item)"
                    @keydown="handleKodeKeydown($event, index, item)"
                  />
                </div>
              </template>
              <template #[`item.nama`]="{ item }">
                <div class="product-name-cell">{{ item.nama }}</div>
              </template>
              <template #[`item.barcode`]="{ item }">
                <v-text-field
                  v-model="item.barcode"
                  variant="underlined"
                  density="compact"
                  hide-details
                  readonly
                  class="text-caption grey--text"
                  placeholder="-"
                />
              </template>
              <template #[`item.kategori`]="{ item }">
                <div v-if="item.kode">
                  <v-chip
                    size="x-small"
                    :color="getCategoryColor(item.kategori)"
                    variant="flat"
                    class="font-weight-bold text-white"
                  >
                    {{ item.kategori || "TANPA KATEGORI" }}
                  </v-chip>
                </div>
              </template>
              <template #[`item.jumlah`]="{ item }">
                <v-text-field
                  v-model.number="item.jumlah"
                  type="number"
                  variant="underlined"
                  density="compact"
                  hide-details
                  class="text-end font-weight-bold"
                  :disabled="isRowLocked(item) && !isQtyEditable(item)"
                  :min="isQtyEditable(item) ? Number(item.qtyDitagih || 0) : 0"
                  :title="
                    isQtyEditable(item)
                      ? `Min. ${item.qtyDitagih} pcs (sudah ditagih)`
                      : isRowLocked(item)
                      ? 'Terkunci'
                      : ''
                  "
                  @focus="item._oldJumlah = item.jumlah"
                  @blur="handleQtyChange(item)"
                  @update:model-value="calculateTotals"
                />
              </template>

              <template #[`item.scannedQty`]="{ item }">
                <div v-if="item.kode" class="d-flex align-center justify-end ga-2">
                  <v-btn
                    v-if="
                      !item.isMutated &&
                      !item.isJasa &&
                      !item.isCustomOrder &&
                      !item.noSoDtf &&
                      item.scannedQty > 0
                    "
                    icon="mdi-minus-circle-outline"
                    size="x-small"
                    variant="text"
                    color="error"
                    @click="decrementReady(item)"
                    title="Kurangi verifikasi"
                  />

                  <v-chip
                    v-if="item.isMutated"
                    size="small"
                    :color="item.scannedQty >= (item.jumlah || 0) ? 'success' : 'orange-darken-3'"
                    variant="flat"
                    class="font-weight-black"
                  >
                    <v-icon start size="14">
                      {{
                        item.scannedQty >= (item.jumlah || 0) ? "mdi-lock-check" : "mdi-lock-alert"
                      }}
                    </v-icon>
                    {{ item.scannedQty || 0 }} Ready
                  </v-chip>

                  <v-chip
                    v-else-if="item.kode === 'CUSTOM' || item.noSoDtf || item.isJasa"
                    size="small"
                    color="blue-darken-2"
                    variant="flat"
                    class="font-weight-black"
                  >
                    <v-icon start size="14">mdi-cog-sync</v-icon>
                    {{ item.scannedQty || 0 }} Auto
                  </v-chip>

                  <v-chip
                    v-else
                    size="small"
                    :color="item.scannedQty >= (item.jumlah || 0) ? 'success' : 'orange-darken-3'"
                    variant="flat"
                    class="font-weight-black"
                  >
                    <v-icon start size="14">mdi-barcode-scan</v-icon>
                    {{ item.scannedQty || 0 }} Ready
                  </v-chip>
                </div>
              </template>
              <template #[`item.harga`]="{ item }">
                <v-text-field
                  v-model.number="item.harga"
                  type="number"
                  variant="underlined"
                  density="compact"
                  hide-details
                  class="text-end"
                  :disabled="isRowLocked(item) || !item.kode"
                  :readonly="isHargaReadonly(item)"
                  @update:model-value="calculateTotals"
                />
              </template>
              <template #[`item.diskonPersen`]="{ item, index }">
                <v-text-field
                  v-model.number="item.diskonPersen"
                  type="number"
                  variant="underlined"
                  density="compact"
                  hide-details
                  :disabled="isRowLocked(item)"
                  class="text-end"
                  @blur="handleItemDiscountChange(index)"
                />
              </template>
              <template #[`item.diskonRp`]="{ item }">
                <v-text-field
                  :value="
                    focusedRowId === item.id ? item.diskonRp : formatRupiah(item.diskonRp || 0)
                  "
                  @input="
                    item.diskonRp = Number(String($event.target.value).replace(/[^0-9]/g, '')) || 0
                  "
                  @focus="focusedRowId = item.id"
                  @blur="
                    focusedRowId = -1;
                    handleItemDiscountChange(items.indexOf(item));
                  "
                  placeholder="0"
                  type="text"
                  variant="underlined"
                  density="compact"
                  hide-details
                  single-line
                  class="text-end"
                  :disabled="!item.kode || isRowLocked(item)"
                  :readonly="item.diskonPersen > 0"
                ></v-text-field>
              </template>
              <template #[`item.total`]="{ item }">
                <div class="text-end text-body-2 font-weight-bold">
                  {{ formatRupiah(item.total || 0) }}
                </div>
              </template>
              <template #[`item.noSoDtf`]="{ item, index }">
                <v-row dense align="center" no-gutters>
                  <v-col>
                    <v-text-field
                      class="so-dtf-field search-field"
                      v-model="item.noSoDtf"
                      variant="underlined"
                      density="compact"
                      hide-details
                      placeholder="Cari SO DTF..."
                      append-inner-icon="mdi-magnify"
                      @mousedown.stop
                      @click.stop
                      @click:append-inner.stop="stopAndOpenSoDtf(index)"
                      @keydown.f1.stop.prevent="stopAndOpenSoDtf(index)"
                    />
                  </v-col>

                  <v-col cols="auto" v-if="item.isCustomOrder">
                    <v-btn
                      icon="mdi-plus-circle"
                      size="x-small"
                      variant="text"
                      :color="item.noSoDtf ? 'grey-lighten-1' : 'primary'"
                      @click="openSoDtfInNewTab(item)"
                      :disabled="!!item.noSoDtf"
                      :title="item.noSoDtf ? 'SO DTF sudah dibuat' : 'Buat SO DTF Baru'"
                    />
                  </v-col>
                </v-row>
              </template>
              <template #[`item.noPengajuanHarga`]="{ item, index }">
                <v-text-field
                  class="pengajuan-field search-field"
                  v-model="item.noPengajuanHarga"
                  variant="underlined"
                  density="compact"
                  hide-details
                  placeholder="Cari pengajuan..."
                  append-inner-icon="mdi-magnify"
                  @mousedown.stop
                  @click.stop
                  @click:append-inner.stop="stopAndOpenPriceProposal(index)"
                  @keydown.f1.stop.prevent="stopAndOpenPriceProposal(index)"
                >
                </v-text-field>
              </template>
              <template #[`item.actions`]="{ item }">
                <v-btn
                  v-if="item.kode && !isRowLocked(item)"
                  icon="mdi-delete"
                  size="x-small"
                  variant="text"
                  color="error"
                  @click="removeRow(item.id)"
                />
                <v-btn
                  v-else-if="item.isMutated"
                  icon="mdi-lock-open-variant"
                  size="x-small"
                  variant="tonal"
                  color="orange-darken-2"
                  title="Buka Kunci (Mutasi PS)"
                  @click="goToBatalMutasi"
                />
              </template>
            </v-data-table>
            <v-slide-y-transition>
              <div v-if="promoNotification" class="promo-card-wrapper mb-2 mt-2">
                <div class="promo-card">
                  <div class="card-texture"></div>
                  <div class="card-shine"></div>
                  <div class="card-content">
                    <div class="icon-container">
                      <div class="icon-circle pulse-animation">
                        <v-icon icon="mdi-ticket-percent-outline" size="24" color="white" />
                      </div>
                    </div>
                    <div class="text-container">
                      <div class="promo-label">
                        <v-icon
                          icon="mdi-star-four-points"
                          size="10"
                          class="mr-1"
                          color="yellow-lighten-3"
                        />
                        {{ "YAYY!! DAPET DISKON!!!" }}
                      </div>
                      <div class="promo-message">{{ promoNotification }}</div>
                    </div>
                    <div class="action-container">
                      <div class="status-chip"><span class="pulse-dot"></span> Auto-Applied</div>
                    </div>
                  </div>
                </div>
              </div>
            </v-slide-y-transition>
          </div>

          <div class="so-sticky-footer">
            <div class="footer-col label-left">TOTAL QTY</div>
            <div class="footer-col value-center">{{ grandQty }}</div>

            <div class="footer-col label-right">TOTAL NOMINAL</div>
            <div class="footer-col value-right">{{ formatRupiah(grandTotal) }}</div>
          </div>

          <div class="footer-summary-section" v-if="!header.isMarketplace">
            <v-row dense>
              <v-col cols="12" md="7" lg="6" xl="6">
                <v-row dense>
                  <v-col cols="6">
                    <v-btn
                      v-if="!header.isMarketplace"
                      block
                      color="teal"
                      @click="openDpInput"
                      prepend-icon="mdi-cash-plus"
                    >
                      Input DP (Uang Muka)
                    </v-btn>
                  </v-col>

                  <v-col cols="6">
                    <v-btn
                      color="blue-darken-2"
                      variant="outlined"
                      block
                      prepend-icon="mdi-sale"
                      @click="handleOpenDiscountModal"
                    >
                      Atur Diskon & Biaya
                    </v-btn>
                  </v-col>

                  <v-col
                    cols="6"
                    v-if="footer.totalDp < footer.minimalDp && !footer.pinTanpaDp && !isSoKpr"
                  >
                    <v-btn
                      block
                      color="orange"
                      @click="openDpAuthorization"
                      prepend-icon="mdi-key-variant"
                    >
                      Minta Otorisasi
                    </v-btn>
                  </v-col>

                  <v-col cols="6">
                    <v-btn
                      color="teal"
                      variant="outlined"
                      block
                      prepend-icon="mdi-format-list-bulleted"
                      @click="isDpListModalVisible = true"
                    >
                      Lihat Rincian DP
                    </v-btn>
                  </v-col>
                </v-row>
              </v-col>

              <v-col cols="12" md="5" lg="6" xl="6" v-if="!header.isMarketplace">
                <div class="summary-totals">
                  <v-list density="compact" class="summary-list">
                    <!-- Diskon Faktur (hanya muncul jika ada) -->
                    <v-list-item v-if="footer.diskonRp > 0" class="summary-discount">
                      <v-list-item-title class="text-error">Diskon Faktur</v-list-item-title>
                      <template #append>
                        <span class="text-body-1 text-error"
                          >- {{ formatRupiah(footer.diskonRp) }}</span
                        >
                      </template>
                    </v-list-item>

                    <!-- Total DP -->
                    <v-list-item class="summary-total">
                      <v-list-item-title>Total DP</v-list-item-title>
                      <template #append>
                        <span class="text-h6">{{ formatRupiah(footer.totalDp) }}</span>
                      </template>
                    </v-list-item>

                    <!-- Belum Dibayar -->
                    <v-list-item class="summary-total summary-belum-bayar">
                      <v-list-item-title class="font-weight-bold">Belum Dibayar</v-list-item-title>
                      <template #append>
                        <span
                          class="text-h6 font-weight-black"
                          :class="footer.belumDibayar > 0 ? 'text-error' : 'text-success'"
                        >
                          {{ formatRupiah(footer.belumDibayar) }}
                        </span>
                      </template>
                    </v-list-item>
                  </v-list>
                </div>
              </v-col>
            </v-row>
          </div>
        </div>
      </div>
    </div>

    <GudangSearchModal
      v-if="isGudangSearchVisible"
      :user-cabang="authStore.user?.cabang || ''"
      @close="isGudangSearchVisible = false"
      @gudang-selected="onGudangSelected"
    />
    <CustomerSearchModal
      v-if="isCustomerSearchVisible"
      :gudang="header.gudang.kode"
      @close="isCustomerSearchVisible = false"
      @customer-selected="onCustomerSelected"
    />
    <SalesCounterSearchModal
      v-if="isSalesCounterSearchVisible"
      @close="isSalesCounterSearchVisible = false"
      @sales-counter-selected="onSalesCounterSelected"
    />
    <PenawaranSearchModal
      v-if="isPenawaranSearchVisible"
      :cabang="header.gudang.kode"
      @close="isPenawaranSearchVisible = false"
      @selected="onPenawaranSelected"
    />
    <ProductSearchModal
      v-if="isProductSearchVisible"
      :key="isPromoFilterDisabled ? 'all-items' : 'promo-items'"
      :gudang="header.gudang.kode"
      category="ALL"
      :multi="isMultiSelectProduct"
      source="surat-pesanan"
      :promo-nomor="isPromoFilterDisabled ? '' : header.nomorPromo"
      @close="isProductSearchVisible = false"
      @products-selected="onProductsSelected"
    />
    <ProductSidePanel
      v-model="isProductPanelVisible"
      :gudang="header.gudang.kode"
      @products-added="onPanelProductsAdded"
    />
    <AuthorizationModal
      v-if="authDialog.show"
      :title="authDialog.title"
      :jenis="authDialog.jenis"
      :nominal="authDialog.nominal"
      :transaksi="authDialog.transaksi"
      :barcode="authDialog.barcode"
      :keterangan="authDialog.keterangan"
      @success="authDialog.onSuccess"
      @close="
        () => {
          authDialog.show = false;
          authDialog.onCancel();
        }
      "
    />
    <SoDtfSearchModal
      v-if="isSoDtfSearchVisible"
      :cabang="header.gudang.kode"
      :customerKode="header.customer?.kode || ''"
      @close="isSoDtfSearchVisible = false"
      @selected="onSoDtfSelected"
    />
    <PriceProposalSearchModal
      v-if="isPriceProposalSearchVisible"
      :cabang="header.gudang.kode"
      :customerKode="header.customer?.kode || ''"
      statuses="ACC_FINANCE"
      @close="isPriceProposalSearchVisible = false"
      @selected="onPriceProposalSelected"
    />
    <DpInputModal
      v-if="isDpInputVisible"
      :customerKode="header.customer?.kode || ''"
      :minimal-dp="footer.minimalDp"
      :existing-dp="footer.totalDp"
      :existing-dp-nomor="existingDpNomor"
      :nomor-so="header.nomor"
      @close="isDpInputVisible = false"
      @dp-saved="onDpSaved"
    />
    <CustomerForm
      v-if="isNewCustomerFormVisible"
      @close="isNewCustomerFormVisible = false"
      @customer-saved="onNewCustomerSaved"
    />
    <MemberForm
      v-if="dialogs.memberForm"
      :initial-hp="memberHpToSearch"
      :is-karyawan-mode="header.customer?.kode === 'K-00079'"
      @close="dialogs.memberForm = false"
      @member-saved="onMemberSaved"
    />
    <DiscountCostModal
      v-if="isDiscountCostModalVisible"
      :footer-data="{ ...footer, diskonRp: baseManualDiscountRp }"
      :total-so="totalDiscountable"
      :gross-total="grossTotalDisplay"
      :net-after-item-discount="footer.totalSo"
      :p1-basis="totalDiscountable"
      :customer="header.customer"
      :gudang-kode="header.gudang.kode"
      :ppn-persen="header.ppnPersen"
      :nomor-promo="header.nomorPromo"
      @close="isDiscountCostModalVisible = false"
      @update="handleDiscountCostUpdate"
    />
    <DpListModal
      v-if="isDpListModalVisible"
      :dp-items="dpItems"
      :customer-kode="header.customer?.kode || ''"
      @close="isDpListModalVisible = false"
      @remove-dp="removeDpRow($event)"
      @add-dp="handleAddDp"
    />
    <JenisOrderModal
      v-if="dialogs.jenisOrder"
      :model-value="dialogs.jenisOrder"
      :penawaran-details="penawaranDetails"
      :penawaran-barang-list="penawaranBarangList"
      :source-type="'so'"
      @close="dialogs.jenisOrder = false"
      @saved="handleJenisOrderSaved"
    />
    <PromoSearchModal
      v-if="dialogs.promoSearch"
      :tanggal="header.tanggal"
      @close="dialogs.promoSearch = false"
      @selected="onPromoSelected"
    />
    <PromoBonusModal
      v-if="dialogs.promoBonus"
      :promo-nomor="activePromoForBonus.nomor"
      @close="dialogs.promoBonus = false"
      @selected="handleBonusSelection"
    />
    <!-- <SpkDialog v-model="isSpkDialogVisible" :ref-so="header.nomor" :initial-data="{
      customerNama: header.customer?.nama || '',
      customerKode: header.customer?.kode || '',
      namaDtf: header.namaDtf
    }" @saved="handleSaveSpk" /> -->

    <DiscountConfirmationDialog
      v-model="isPromoConfirmVisible"
      :customer-level="header.levelNama || header.customer?.level_nama || 'Standar'"
      :diskon-persen-member="footer.diskonPersen1"
      :diskon-nominal-member="Math.round((footer.diskonPersen1 / 100) * totalDiscountable)"
      :promo-nama="pendingPromoData.nama"
      :promo-nominal="pendingPromoData.diskon"
      :item-discounts="uniqueItemDiscounts"
      :promo-requires-review="pendingPromoRequiresReview"
      @use-member="useMemberDiscount"
      @use-promo="() => applyPromoDiscount()"
      @use-promo-with-proof="handleUsePromoWithProof"
      @ignore="closePromoDialog"
    />
    <CustomerVisitDialog
      v-model="isVisitDialogVisible"
      @select="handleSelectVisit"
      @cancel="handleCancelVisit"
    />
    <AuthWaitingDialog :model-value="isWaitingKprAuth" @tutup="keBrowseSo" />

    <v-dialog v-model="isConfirmDialogVisible" max-width="400px" persistent>
      <v-card>
        <v-card-title class="text-h6 font-weight-bold">Konfirmasi</v-card-title>
        <v-card-text>{{ confirmText }}</v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="closeConfirmDialog">Tidak</v-btn>
          <v-btn color="primary" variant="tonal" @click="executePendingAction">Ya, Lanjutkan</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="openDocsDialog.show" max-width="520px" persistent>
      <v-card>
        <v-card-title class="text-h6 font-weight-bold">
          Customer ini masih punya transaksi open
        </v-card-title>
        <v-card-text style="font-size: 11px">
          <div v-if="openDocsDialog.data.penawaran.length > 0" class="mb-3">
            <div class="font-weight-bold mb-1">
              Penawaran masih OPEN ({{ openDocsDialog.data.penawaran.length }})
            </div>
            <div
              v-for="d in openDocsDialog.data.penawaran"
              :key="d.nomor"
              class="d-flex justify-space-between"
            >
              <span>{{ d.nomor }}</span>
              <span>{{ d.tanggal }} · {{ d.cabang }}</span>
            </div>
          </div>
          <div v-if="openDocsDialog.data.suratPesanan.length > 0">
            <div class="font-weight-bold mb-1">
              Surat Pesanan belum selesai ({{ openDocsDialog.data.suratPesanan.length }})
            </div>
            <div
              v-for="d in openDocsDialog.data.suratPesanan"
              :key="d.nomor"
              class="d-flex justify-space-between"
            >
              <span>{{ d.nomor }}</span>
              <span>{{ d.tanggal }} · {{ d.cabang }}</span>
            </div>
          </div>
          <div class="mt-3">Lanjutkan menyimpan Surat Pesanan baru?</div>
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="resolveOpenDocs(false)">
            Kembali
          </v-btn>
          <v-btn color="primary" variant="tonal" @click="resolveOpenDocs(true)">
            Tetap Simpan
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="isPrintConfirmVisible" max-width="400px" persistent>
      <v-card>
        <v-card-title class="text-h6 font-weight-bold"> Simpan Berhasil </v-card-title>
        <v-card-text>
          Surat Pesanan {{ printConfirmNomor }} berhasil disimpan. <br /><br />
          Apakah Anda ingin mencetak dokumen ini sekarang?
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="handlePrintCancel">
            Tidak, Kembali
          </v-btn>
          <v-btn color="primary" variant="tonal" @click="handlePrintConfirm"> Ya, Cetak </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="isAdjustmentLogVisible" max-width="1000px">
      <v-card rounded="lg">
        <v-toolbar color="blue-grey-darken-3" density="compact" dark>
          <v-toolbar-title class="text-subtitle-1 font-weight-bold"
            >Log Surat Pesanan</v-toolbar-title
          >
          <v-spacer></v-spacer>
          <v-btn icon="mdi-close" variant="text" @click="isAdjustmentLogVisible = false"></v-btn>
        </v-toolbar>

        <v-card-text class="pa-0" style="max-height: 500px; overflow-y: auto">
          <v-data-table
            :headers="adjustmentHeaders"
            :items="adjustmentLogs"
            density="compact"
            class="elevation-0 log-table"
            no-data-text="Belum ada aktivitas."
            :items-per-page="-1"
            hide-default-footer
            fixed-header
          >
            <template #[`item.qty`]="{ item }">
              <span
                :class="
                  item.qty > 0 ? 'text-success font-weight-bold' : 'text-error font-weight-bold'
                "
              >
                {{ item.qty > 0 ? "+" : "" }}{{ item.qty }}
              </span>
            </template>

            <template #[`item.type`]="{ item }">
              <v-chip
                size="x-small"
                :color="getTypeColor(item.type)"
                variant="flat"
                class="font-weight-bold"
              >
                {{ item.type }}
              </v-chip>
            </template>
          </v-data-table>
        </v-card-text>

        <v-divider></v-divider>

        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="isAdjustmentLogVisible = false"
            >Tutup</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="isFreeGiftScanDialogOpen" max-width="480" persistent>
      <v-card class="rounded-xl free-gift-dialog">
        <div class="free-gift-dialog-header">
          <div class="header-icon-circle">
            <v-icon icon="mdi-gift-outline" size="22" color="white" />
          </div>
          <div class="header-text">
            <div class="header-title">Scan Hadiah Gratis</div>
            <div class="header-subtitle">
              {{
                freeGiftCampaign === "KF1_PANT"
                  ? "Kiddify — Free Short Pant Desember"
                  : freeGiftCampaign === "B3G1"
                  ? "Anniversary 7 Tahun — Buy 3 Get 1"
                  : "Grand Opening K12"
              }}
            </div>
          </div>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            color="white"
            @click="isFreeGiftScanDialogOpen = false"
          />
        </div>
        <v-card-text class="pa-5">
          <v-alert
            type="info"
            variant="tonal"
            density="comfortable"
            class="mb-5 free-gift-info-alert"
            icon="mdi-information"
          >
            <template v-if="freeGiftCampaign === 'KF1_PANT'">
              Silakan scan barcode <strong>Short Pant promo</strong> (3 pilihan warna) yang dipilih
              customer sebagai hadiah gratis.
            </template>
            <template v-else>
              Silakan scan barcode barang <strong>COMBED 24S</strong> yang dipilih customer sebagai
              hadiah gratis.
              <template v-if="freeGiftCampaign === 'B3G1' && freeGiftRequiredSize">
                Ukuran maksimal <strong>{{ freeGiftRequiredSize }}</strong> (ukuran terkecil yang
                dibeli), boleh lebih kecil.
              </template>
            </template>
          </v-alert>
          <v-text-field
            ref="freeGiftInputRefEl"
            v-model="freeGiftScanBarcode"
            label="Scan Barcode Hadiah"
            placeholder="Arahkan scanner ke sini..."
            variant="outlined"
            density="comfortable"
            prepend-inner-icon="mdi-barcode-scan"
            hide-details
            clearable
            :loading="isFreeGiftScanning"
            :disabled="isFreeGiftScanning"
            autofocus
            class="free-gift-scan-input"
            @keydown.enter.prevent="freeGift.handleFreeGiftScan"
          />
          <div class="scan-hint">
            <v-icon size="14" color="grey">mdi-information-outline</v-icon>
            {{
              freeGiftCampaign === "KF1_PANT"
                ? "Hanya Short Pant promo yang diterima."
                : "Barang selain COMBED 24S akan ditolak otomatis."
            }}
          </div>
        </v-card-text>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
.form-grid-container {
  display: grid;
  grid-template-columns: 450px 1fr;
  height: calc(100vh - 120px);
  transition: grid-template-columns 0.35s cubic-bezier(0.4, 0, 0.2, 1);
  background-color: rgba(183, 28, 28, 0.05);
}

.left-column .desktop-form-section.header-section {
  background-color: rgba(183, 28, 28, 0.04);
  border: 1px solid rgba(183, 28, 28, 0.15);
  border-left: 4px solid #b71c1c;
  border-radius: 8px;
}

.form-grid-container.hide-left {
  grid-template-columns: 0px 1fr;
}

.left-column {
  transition: opacity 0.25s ease, visibility 0.25s ease, transform 0.35s ease;
  transform-origin: left center;
}

.form-grid-container.hide-left .left-column {
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  width: 0;
  padding: 0;
  transform: translateX(-20px);
}

.btn-simpan-so {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
}

.left-column {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
}

.right-column {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  overflow: hidden;
  height: 100%;
  position: relative;
}

.scrollable-content {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  /* scroll disini */
  overflow-x: hidden;
}

.header-section {
  flex-shrink: 0;
}

.status-section {
  flex-grow: 1;
}

.main-grid-section {
  flex-grow: 1;
  min-height: 0;
  position: relative;
  background-color: rgba(183, 28, 28, 0.03);
  border: 1px solid rgba(183, 28, 28, 0.12);
  border-radius: 8px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.main-grid-section::before {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.03) 0%, transparent 20%);
  pointer-events: none;
  z-index: 0;
}

.main-grid-section .v-data-table {
  width: max-content;
  /* biarkan tabel selebar kontennya */
  min-width: 100%;
}

.desktop-table {
  flex: 1 1 auto;
  min-height: 0;
}

/* PENTING: Biarkan VDataTable wrapper yang handle SEMUA scrolling */
.desktop-table :deep(.v-table__wrapper) {
  overflow-x: auto !important;
  overflow-y: auto !important;
  /* Sama dengan height v-data-table */
}

/* TAMBAHAN: Pastikan tabel bisa lebih lebar dari container */
.desktop-table :deep(.v-table) {
  min-width: max-content;
}

.dp-table {
  max-height: 150px;
}

.field-disabled {
  background-color: #f0f0f0;
  pointer-events: none;
}

.scanner-wrapper {
  font-size: 11px;
  max-width: 400px;
  flex: none;
  margin-bottom: 16px;
}

.vertically-aligned-table :deep(tbody tr td) {
  vertical-align: middle !important;
}

/* Merapatkan padding antar kolom */
.desktop-table :deep(thead tr th),
.desktop-table :deep(tbody tr td) {
  padding: 0 4px !important;
  /* Jarak antar kolom hanya 4px */
  height: 36px !important;
  /* Memperpendek tinggi baris agar lebih compact */
}

/* Memastikan input field di dalam tabel tidak memiliki margin bawah yang mengganggu */
.desktop-table :deep(.v-text-field .v-input__details) {
  display: none !important;
}

.product-name-cell {
  white-space: nowrap !important;
  /* Mencegah teks turun ke baris 2 */
  overflow: hidden;
  text-overflow: ellipsis;
  /* Beri titik-titik jika layar benar-benar sempit */
  font-weight: 500;
  display: block;
  min-width: 250px;
  /* Beri ruang minimal agar tetap terbaca */
}

/* Hilangkan margin input agar tidak mendorong tinggi baris */
.desktop-table :deep(.v-text-field .v-field__input) {
  padding: 0 2px !important;
  min-height: 28px !important;
}

/* Pastikan header tabel teksnya tidak wrap juga */
.desktop-table :deep(thead th) {
  white-space: nowrap !important;
}

:deep(.custom-row) {
  background-color: #f3f8ff;
  /* biru muda */
  font-style: italic;
}

:deep(.v-icon.me-2) {
  margin-right: 6px;
  opacity: 0.8;
}

.so-sticky-footer {
  position: sticky;
  bottom: 0;

  display: grid;
  grid-template-columns: 1fr 0.7fr 1fr 1fr;
  align-items: center;

  background-color: rgb(var(--v-theme-surface));
  padding: 10px 16px;
  border-top: 3px solid #b71c1c;

  z-index: 105;
  /* lebih tinggi dari table scroll */
  min-height: 48px;

  /* cegah mengecil ketika tabel kecil */
  flex-shrink: 0;

  /* full width ALWAYS */
  width: 100%;
  box-sizing: border-box;

  /* cegah ikut scroll horizontal */
  position: sticky;
  left: 0;

  background: linear-gradient(180deg, rgba(183, 28, 28, 0.04) 0%, rgb(var(--v-theme-surface)) 100%);
}

.so-sticky-footer .footer-col {
  padding: 4px 8px;
  font-size: 14px;
  line-height: 1.2;
  white-space: nowrap;
}

.footer-col {
  padding: 4px 12px;
}

.label-left {
  font-weight: 600;
  text-align: left;
}

.value-center {
  font-weight: 700;
  text-align: center;
}

.label-right {
  font-weight: 600;
  text-align: right;
}

.value-right {
  font-weight: 900;
  text-align: right;
  font-size: 17px;
  color: #b71c1c;
}

.v-data-table .v-input input {
  caret-color: transparent;
}

.footer-summary-section {
  position: sticky;
  flex-shrink: 0;
  padding: 8px 12px;
  border-radius: 4px;
  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(183, 28, 28, 0.2);
  border-left: 4px solid #b71c1c;
  background: linear-gradient(135deg, rgba(183, 28, 28, 0.05) 0%, rgba(142, 0, 0, 0.02) 100%);
}

.summary-totals {
  height: auto !important;
  /* Selalu auto */
  min-height: auto !important;
  max-height: none !important;
  overflow-y: visible !important;
  /* Tidak perlu scroll */
}

.summary-list {
  background-color: transparent !important;
  height: auto !important;
  display: flex;
  flex-direction: column;
  gap: 4px;
  /* Default gap */
}

.summary-list .v-list-item {
  padding: 4px 2px !important;
  /* Default padding */
  min-height: 32px !important;
  /* Default min-height */
}

.summary-list .v-list-item-title {
  font-size: 0.85rem;
  /* Default font */
  line-height: 1.3;
}

.summary-list .text-h6 {
  font-size: 1.05rem !important;
  /* Default font value */
  font-weight: 700 !important;
}

.summary-list .text-body-1 {
  font-size: 0.9rem !important;
}

.summary-discount .v-list-item-title,
.summary-discount span {
  font-size: 0.85rem;
  color: #b71c1c !important;
}

.summary-belum-bayar .text-error {
  color: #b71c1c !important;
}

.summary-total {
  margin-top: 0px;
}

.summary-total:first-child {
  margin-top: 0;
}

.summary-list .v-list-item:last-child {
  margin-top: 6px;
  padding-top: 6px !important;
  border-top: 1px solid #e0e0e0;
}

.desktop-table :deep(thead tr th) {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-weight: bold !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 40px !important;
  box-shadow: 0 2px 6px rgba(183, 28, 28, 0.35);
  border-bottom: none !important;
}

.desktop-table :deep(tbody tr:nth-child(even)) {
  background-color: rgba(183, 28, 28, 0.02);
}

.desktop-table :deep(tbody tr:hover) {
  background-color: rgba(183, 28, 28, 0.05);
}

/* Tambahan Style untuk Mode MP */
.border-dashed {
  border-style: dashed !important;
}

.bg-orange-lighten-5 {
  background-color: #fff3e0 !important;
}

.border-orange {
  border-color: #ffb74d !important;
}

/* --- Premium Promo Card Styles --- */
.promo-card-wrapper {
  padding: 0 12px;
  perspective: 1000px;
}

.promo-card {
  position: relative;
  border-radius: 16px;
  overflow: hidden;
  /* Royal Mystic */
  box-shadow: 0 10px 25px -5px rgba(38, 208, 206, 0.4);
  transition: all 0.3s ease;
  background: linear-gradient(135deg, #8e0000 0%, #d32f2f 100%);
  box-shadow: 0 10px 25px -5px rgba(183, 28, 28, 0.4);
  border: 1px solid rgba(255, 255, 255, 0.15);
}

/* Style Khusus Grand Opening */
.promo-card.grand-opening-style {
  background: linear-gradient(135deg, #b71c1c 0%, #ff512f 100%) !important;
  box-shadow: 0 10px 25px -5px rgba(183, 28, 28, 0.5) !important;
  border: 1px solid rgba(255, 215, 0, 0.3) !important;
}

.grand-opening-style .promo-label {
  color: #ffd700 !important;
}

.card-texture {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-image: radial-gradient(rgba(255, 255, 255, 0.15) 1px, transparent 1px);
  background-size: 12px 12px;
  opacity: 0.6;
  z-index: 1;
}

.card-content {
  position: relative;
  z-index: 5;
  display: flex;
  align-items: center;
  padding: 12px 16px;
  /* Sedikit lebih kecil dibanding invoice agar muat */
  gap: 12px;
  color: white;
}

.icon-circle {
  width: 40px;
  height: 40px;
  background: rgba(255, 255, 255, 0.2);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  backdrop-filter: blur(4px);
  border: 1px solid rgba(255, 255, 255, 0.3);
}

.pulse-animation {
  animation: softPulse 2s infinite;
}

.text-container {
  flex-grow: 1;
  display: flex;
  flex-direction: column;
}

.promo-label {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 1.5px;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.8);
  margin-bottom: 2px;
  display: flex;
  align-items: center;
}

.promo-message {
  font-size: 13px;
  font-weight: 700;
  line-height: 1.3;
  color: #ffffff;
  text-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
}

.status-chip {
  background: rgba(0, 0, 0, 0.2);
  padding: 4px 8px;
  border-radius: 20px;
  font-size: 10px;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 4px;
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.pulse-dot {
  width: 6px;
  height: 6px;
  background-color: #00e676;
  border-radius: 50%;
  box-shadow: 0 0 8px #00e676;
  animation: blink 1.5s infinite;
}

.card-shine {
  position: absolute;
  top: 0;
  left: -100%;
  width: 50%;
  height: 100%;
  background: linear-gradient(
    to right,
    transparent 0%,
    rgba(255, 255, 255, 0.2) 50%,
    transparent 100%
  );
  transform: skewX(-25deg);
  z-index: 2;
  animation: shineMove 4s infinite ease-in-out;
  pointer-events: none;
}

.flex-none {
  flex: none !important;
}

.flex-grow-1 {
  flex-grow: 1 !important;
}

/* Pastikan scanner section tidak tertutup saat tabel penuh data */
.scanner-section {
  z-index: 10;
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(183, 28, 28, 0.15);
  border-radius: 8px;
}

.locked-info-chip {
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  font-weight: 600;
  font-size: 11.5px;
  cursor: help;
}

.verify-scanner-field :deep(input) {
  font-weight: bold;
  letter-spacing: 1px;
}

:deep(.row-locked) {
  background-color: #f5f5f5 !important;
  color: #9e9e9e !important;
  font-style: italic;
  /* JANGAN gunakan pointer-events: none di sini jika ingin tombol bisa diklik,
     atau gunakan solusi di bawah ini: */
}

/* Kunci utama: Aktifkan kembali klik hanya untuk kolom terakhir (Actions) */
:deep(.row-locked td:last-child) {
  pointer-events: auto !important;
}

/* Matikan klik untuk kolom selain Actions agar Qty/Harga tetap tidak bisa diubah */
:deep(.row-locked td:not(:last-child)) {
  pointer-events: none;
}

@keyframes shineMove {
  0% {
    left: -100%;
    opacity: 0;
  }

  20% {
    opacity: 1;
  }

  50% {
    left: 200%;
    opacity: 0;
  }

  100% {
    left: 200%;
    opacity: 0;
  }
}

@keyframes softPulse {
  0% {
    box-shadow: 0 0 0 0 rgba(255, 255, 255, 0.4);
    transform: scale(1);
  }

  70% {
    box-shadow: 0 0 0 10px rgba(255, 255, 255, 0);
    transform: scale(1.05);
  }

  100% {
    box-shadow: 0 0 0 0 rgba(255, 255, 255, 0);
    transform: scale(1);
  }
}

@keyframes blink {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }

  50% {
    opacity: 0.5;
    transform: scale(0.8);
  }
}

.free-gift-banner {
  position: relative;
  overflow: hidden;
  border-radius: 12px;
  background: linear-gradient(135deg, #b71c1c 0%, #ff5252 100%);
  box-shadow: 0 8px 20px -4px rgba(255, 82, 82, 0.4);
  border: 1px solid rgba(255, 255, 255, 0.25);
  animation: giftBannerEntrance 0.5s cubic-bezier(0.34, 1.56, 0.64, 1);
}
@keyframes giftBannerEntrance {
  0% {
    opacity: 0;
    transform: scale(0.9) translateY(-10px);
  }
  100% {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}
.banner-shine {
  position: absolute;
  top: 0;
  left: -100%;
  width: 50%;
  height: 100%;
  background: linear-gradient(
    to right,
    transparent 0%,
    rgba(255, 255, 255, 0.35) 50%,
    transparent 100%
  );
  transform: skewX(-25deg);
  animation: shineMove 3.5s infinite ease-in-out;
  pointer-events: none;
}
.banner-content {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 16px;
  color: white;
}
.gift-icon-wrapper {
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.22);
  display: flex;
  align-items: center;
  justify-content: center;
  backdrop-filter: blur(4px);
  border: 1px solid rgba(255, 255, 255, 0.3);
}
.gift-bounce {
  animation: giftBounce 1.2s ease-in-out infinite;
}
@keyframes giftBounce {
  0%,
  100% {
    transform: translateY(0) rotate(0deg);
  }
  25% {
    transform: translateY(-4px) rotate(-8deg);
  }
  75% {
    transform: translateY(-2px) rotate(8deg);
  }
}
.banner-text {
  flex-grow: 1;
}
.banner-title {
  font-size: 14px;
  font-weight: 800;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.15);
}
.banner-subtitle {
  font-size: 12px;
  opacity: 0.95;
  margin-top: 2px;
}
.scan-gift-btn {
  flex-shrink: 0;
  color: #b71c1c !important;
  font-weight: 700;
  animation: giftBtnPulse 2s infinite;
}
.verify-scanner-field :deep(.v-field--focused .v-field__outline) {
  color: #b71c1c !important;
}

@keyframes giftBtnPulse {
  0% {
    box-shadow: 0 0 0 0 rgba(255, 255, 255, 0.5);
  }
  70% {
    box-shadow: 0 0 0 8px rgba(255, 255, 255, 0);
  }
  100% {
    box-shadow: 0 0 0 0 rgba(255, 255, 255, 0);
  }
}
.free-gift-dialog {
  overflow: hidden;
}
.free-gift-dialog-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 16px 16px 20px;
  background: linear-gradient(135deg, #b71c1c 0%, #ff5252 100%);
}
.header-icon-circle {
  flex-shrink: 0;
  width: 40px;
  height: 40px;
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
  white-space: normal;
}
.header-subtitle {
  color: rgba(255, 255, 255, 0.85);
  font-size: 12px;
  font-weight: 500;
  margin-top: 1px;
}
.free-gift-info-alert {
  font-size: 13px;
  line-height: 1.5;
}
.free-gift-scan-input :deep(.v-field) {
  border-radius: 10px;
}
.free-gift-scan-input :deep(.v-field__input) {
  font-size: 15px;
}
.scan-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.55);
}

/* --- Tampilan Compact Tabel Log --- */
.log-table :deep(th) {
  font-size: 11px !important;
  font-weight: 700 !important;
  padding: 0 8px !important;
  white-space: nowrap;
}

.log-table :deep(td) {
  font-size: 11px !important;
  padding: 4px 8px !important;
  height: auto !important; /* Biarkan menyesuaikan padding */
  min-height: 32px !important;
}

.log-table :deep(.v-chip) {
  font-size: 10px !important;
  height: 20px !important;
}

/* ══════════════ PAGINATION TABEL UTAMA (Items per page) ══════════════ */

.desktop-table :deep(.v-data-table-footer) {
  padding: 8px 16px !important;
  border-top: 2px solid rgba(183, 28, 28, 0.15);
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.03) 0%, transparent 100%);
  font-size: 12px;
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

/* ══════════════ ALERT INFO "Item terkunci karena mutasi" ══════════════ */

.main-grid-section :deep(.v-alert--variant-tonal.v-theme--light) {
  border-left: 3px solid rgba(183, 28, 28, 0.4);
}

/* ══════════════ SECTION LABELS ══════════════ */
.field-section-label {
  display: flex;
  align-items: center;
  font-size: 10.5px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.6px;
  color: #b71c1c;
  border-bottom: 1.5px solid rgba(183, 28, 28, 0.2);
  padding-bottom: 4px;
  margin-bottom: 8px;
}

/* ══════════════ SEARCH FIELD: ICON JADI TOMBOL JELAS ══════════════ */
.search-field :deep(.v-field) {
  cursor: pointer;
  background-color: rgba(255, 255, 255, 0.6);
}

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
  transition: background-color 0.15s ease, transform 0.1s ease;
}

.search-field:hover :deep(.v-field__append-inner .v-icon) {
  background-color: #8e0000;
  transform: scale(1.05);
}

.search-field :deep(.v-field--focused .v-field__outline) {
  color: #b71c1c !important;
}

.desktop-table :deep(.so-dtf-field .v-field__append-inner .v-icon),
.desktop-table :deep(.pengajuan-field .v-field__append-inner .v-icon) {
  font-size: 15px;
  color: #ffffff;
  background-color: #b71c1c;
  border-radius: 5px;
  padding: 3px;
  width: 20px;
  height: 20px;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.desktop-table :deep(.so-dtf-field .v-field__append-inner .v-icon:hover),
.desktop-table :deep(.pengajuan-field .v-field__append-inner .v-icon:hover) {
  background-color: #8e0000;
}

/* ══════════════ READONLY FIELD: BUKAN KELIHATAN EDITABLE ══════════════ */
.readonly-field :deep(.v-field) {
  background-color: rgba(0, 0, 0, 0.025) !important;
  box-shadow: none !important;
}

.readonly-field :deep(input) {
  color: rgba(0, 0, 0, 0.7) !important;
  font-weight: 500;
}

.nomor-field :deep(input) {
  font-weight: 800 !important;
  color: #b71c1c !important;
  letter-spacing: 0.3px;
}

/* ══════════════ LEVEL SEBAGAI CHIP, BUKAN TEXT FIELD POLOS ══════════════ */
.level-chip-wrapper {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 2px;
}

.level-chip-label {
  font-size: 11px;
  color: rgba(0, 0, 0, 0.6);
}

/* ══════════════ PROMO FIELD SEDIKIT DITONJOLKAN ══════════════ */
.promo-field :deep(.v-field) {
  background-color: rgba(183, 28, 28, 0.05);
}

.promo-field :deep(input) {
  font-weight: 700;
  color: #b71c1c;
}

/* ══════════════ MEMBER INPUT BUTTON: SEDIKIT LEBIH HIDUP ══════════════ */
.custom-input-button {
  border: 1.5px dashed rgba(183, 28, 28, 0.3);
  border-radius: 8px;
  padding: 8px 12px;
  cursor: pointer;
  transition: all 0.15s ease;
  background-color: rgba(183, 28, 28, 0.02);
}

.custom-input-button:hover {
  background-color: rgba(183, 28, 28, 0.06);
  border-color: rgba(183, 28, 28, 0.5);
}

.custom-input-button.border-error {
  border: 1.5px solid #b71c1c;
  border-style: solid;
  background-color: rgba(183, 28, 28, 0.05);
}

/* ===== RESPONSIVE MEDIA QUERIES ===== */

/* Layar sangat besar (1920px ke atas) - Desktop 4K */
@media (min-height: 1080px) {
  .summary-list {
    gap: 8px;
  }

  .summary-list .v-list-item {
    padding: 6px 4px !important;
    min-height: 40px !important;
  }

  .summary-list .v-list-item-title {
    font-size: 1rem;
  }

  .summary-list .text-h6 {
    font-size: 1.25rem !important;
  }

  .summary-list .text-body-1 {
    font-size: 1.05rem !important;
  }
}

/* Layar besar (900px - 1080px) - Desktop standar */
@media (min-height: 900px) and (max-height: 1079px) {
  .summary-list {
    gap: 5px;
  }

  .summary-list .v-list-item {
    padding: 5px 3px !important;
    min-height: 36px !important;
  }

  .summary-list .v-list-item-title {
    font-size: 0.9rem;
  }

  .summary-list .text-h6 {
    font-size: 1.15rem !important;
  }
}

/* Layar sedang (768px - 900px) - Laptop standar */
@media (min-height: 768px) and (max-height: 899px) {
  .summary-list {
    gap: 4px;
  }

  .summary-list .v-list-item {
    padding: 4px 2px !important;
    min-height: 32px !important;
  }

  .summary-list .v-list-item-title {
    font-size: 0.85rem;
  }

  .summary-list .text-h6 {
    font-size: 1.05rem !important;
  }
}

/* Layar kecil (600px - 768px) - Laptop kecil */
@media (min-height: 600px) and (max-height: 767px) {
  .summary-list {
    gap: 3px;
  }

  .summary-list .v-list-item {
    padding: 3px 2px !important;
    min-height: 28px !important;
  }

  .summary-list .v-list-item-title {
    font-size: 0.8rem;
    line-height: 1.2;
  }

  .summary-list .text-h6 {
    font-size: 0.95rem !important;
  }

  .summary-list .text-body-1 {
    font-size: 0.85rem !important;
  }

  .summary-list .v-list-item:last-child {
    margin-top: 4px;
    padding-top: 4px !important;
  }
}

/* Layar sangat kecil (di bawah 600px) - Tablet/Netbook */
@media (max-height: 599px) {
  .footer-summary-section {
    padding: 6px 8px;
    /* Padding lebih kecil */
  }

  .summary-list {
    gap: 2px;
  }

  .summary-list .v-list-item {
    padding: 2px 2px !important;
    min-height: 24px !important;
  }

  .summary-list .v-list-item-title {
    font-size: 0.75rem;
    line-height: 1.1;
  }

  .summary-list .text-h6 {
    font-size: 0.9rem !important;
  }

  .summary-list .text-body-1 {
    font-size: 0.8rem !important;
  }

  .summary-discount .v-list-item-title,
  .summary-discount span {
    font-size: 0.75rem;
  }

  .summary-list .v-list-item:last-child {
    margin-top: 3px;
    padding-top: 3px !important;
  }
}

/* Responsive berdasarkan lebar layar (opsional, untuk sidebar collapse) */
@media (max-width: 1366px) {
  .summary-list .v-list-item-title {
    font-size: 0.8rem;
  }

  .summary-list .text-h6 {
    font-size: 1rem !important;
  }
}

@media (max-width: 1024px) {
  .summary-list .v-list-item {
    padding: 3px 2px !important;
    min-height: 28px !important;
  }

  .summary-list .v-list-item-title {
    font-size: 0.75rem;
  }

  .summary-list .text-h6 {
    font-size: 0.95rem !important;
  }
}
</style>
