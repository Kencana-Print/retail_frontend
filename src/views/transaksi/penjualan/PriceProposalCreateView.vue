<script setup lang="ts">
import { ref, onMounted, computed, watch, nextTick } from "vue";
import api from "@/services/api";
import PageLayout from "@/components/PageLayout.vue";
import CustomerSearchModal from "@/components/lookup/CustomerSearchModal.vue";
import TshirtTypeSearchModal from "@/components/lookup/TshirtTypeSearchModal.vue";
import ProductVariantSearchModal from "@/components/lookup/ProductVariantSearchModal.vue";
import AdditionalCostSearchModal from "@/components/lookup/AdditionalCostSearchModal.vue";
import JenisKainSearchModal from "@/components/lookup/JenisKainSearchModal.vue";
import WarnaKainSearchModal from "@/components/lookup/WarnaKainSearchModal.vue";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { useUnsavedChanges } from "@/composables/useUnsavedChanges";
import { useRouter, useRoute } from "vue-router";
import { format } from "date-fns";
import { formatRupiah } from "@/utils/formatRupiah";
import type { AxiosError } from "axios";

import Logo from "@/assets/logo.png";
import LogoRezso from "@/assets/rezso.jpg";

const toast = useToast();
const authStore = useAuthStore();
const router = useRouter();
const route = useRoute();
const { markAsSaved, markAsDirty } = useUnsavedChanges();
const MENU_ID = "38";

// --- Interfaces ---
interface SizeItem {
  id?: number;
  ukuran?: string;
  size: string;
  qty: number | null;
  hargaPcs: number;
  hargaKaos: number;
  totalHarga: number;
  kodeBarang: string;
  namaBarang: string;
  isManualPrice?: boolean;
}
interface Customer {
  kode: string;
  nama: string;
  alamat: string;
  kota: string;
  telp: string;
  top: number;
  level: string;
}

interface AdditionalCostItem {
  id: number;
  tambahan: string;
  harga: number;
}

interface CostsDetail {
  cm: number;
  min: number;
}

interface Costs {
  bordir?: CostsDetail;
  dtf?: CostsDetail;
}

interface TshirtTypeResponse {
  sizes: SizeItem[];
  costs?: Costs;
  defaultKain?: string | null;
}

interface AdditionalCostResponse {
  pht_jenis: string;
  pht_harga: number;
}

interface TemplateSize {
  ukuran?: string;
  hargaPcs: number;
}

interface SavedSize {
  phs_size: string;
  phs_jumlah: number;
  phs_harga: number;
  phs_kode: string;
  phs_kategori?: string;
  nama_barang?: string;
}

interface JenisKainOption {
  nama: string;
  Kode: string;
}

interface WarnaOption {
  nama: string;
}

interface BarangDraft {
  pbd_kode_barang_draft: string;
  pbd_jeniskaos: string;
  pbd_tipe: string;
  pbd_lengan: string;
  pbd_jeniskain: string;
  pbd_warna: string;
  pbd_deskripsi: string;
  pbd_kategori: string;
}

interface BranchInfoPrint {
  gdg_kode: string;
  gdg_inv_nama: string;
  gdg_inv_alamat: string;
  gdg_inv_kota: string;
  gdg_inv_telp: string;
  gdg_inv_instagram: string;
}

interface MockupAnnotation {
  id: number;
  side: "depan" | "belakang";
  x: number; // posisi relatif (%) terhadap gambar, bukan px absolut
  y: number;
  jenisKeterangan: string; // "Logo", "Teks", dll
  nama: string; // "LOGO KALSI"
  panjangCm: number | null;
  tinggiCm: number | null;
  posisi: string; // "Dada Tengah", dll — atau bebas teks
  catatan: string;
}

// --- State ---
const activeTab = ref("pengajuan");
const isLoadingData = ref(false);
const header = ref({
  nomor: "",
  tanggal: new Date().toISOString().substr(0, 10),
  approval: "",
  isApproved: false,
  customerKode: "",
  customerNama: "",
  keterangan: "",
  jenisKaos: "",
  ketersediaan: "Custom", // Stok atau Custom
  jenisKain: "",
  warna: "",
  kodeBarangDraft: "",
  kodeBarangDeskripsi: "",
  status: "",
  hargaLocked: false,
  hargaLockedBy: "",
  hargaLockedAt: null as string | null,
});
const sizeItems = ref<SizeItem[]>([]);
const additionalCostItems = ref<AdditionalCostItem[]>([]);
const imagePreview = ref<string | null>(null);
const selectedFile = ref<File | null>(null);
const footer = ref({
  hargaBruto: 0,
  diskon: 0,
  hargaNetto: 0,
});

const bordirCost = ref(0);
const dtfCost = ref(0);

const isCustomerSearchVisible = ref(false);
const isTshirtTypeSearchVisible = ref(false);
const isSaving = ref(false);
const accCustomerChecked = ref(false);
const accCustomerProofFile = ref<File | null>(null);
const accCustomerProofPreview = ref<string | null>(null);
const isConfirmingAccCustomer = ref(false);
const isAccCustomerLocked = computed(
  () => !!header.value.status && header.value.status !== "DRAFT"
);
const isFormLocked = computed(() => {
  if (!header.value.status || header.value.status === "DRAFT") return false;
  // Finance (canApprovePrice) tetap bisa edit & simpan di status manapun
  // (ACC_CUSTOMER, ACC_FINANCE, dst) — bukan cuma saat ACC_CUSTOMER.
  if (authStore.user?.canApprovePrice) return false;
  return true;
});
const isConfirmingAccFinance = ref(false);
const isAccFinanceLocked = computed(
  () => !!header.value.status && header.value.status !== "ACC_CUSTOMER"
);
// [BARU] Hardcode kode DARUL — konsisten dengan pola existing di
// authPinService.js (manager codes DARUL/HARIS/ESTU/RIO juga di-hardcode)
const isDarulUser = computed(() => authStore.user?.kode === "DARUL");
// Field harga dikunci untuk SEMUA USER SELAIN DARUL, kalau sudah pernah
// dikunci. Qty/kode barang/biaya tambahan TETAP bisa diedit — ini beda
// dari isFormLocked yang mengunci SELURUH form.
const isHargaFieldLocked = computed(() => header.value.hargaLocked && !isDarulUser.value);

const isEditMode = computed(() => !!route.params.nomor);
const pageTitle = computed(() =>
  isEditMode.value ? `Ubah Pengajuan Harga: ${header.value.nomor}` : "Buat Pengajuan Harga"
);
const requiredPermission = computed(() => (isEditMode.value ? "edit" : "insert"));
const isCustomMode = computed(() => header.value.ketersediaan === "Custom");
const isStokMode = computed(() => header.value.ketersediaan === "Stok");

const isProductVariantSearchVisible = ref(false);
const activeItemIndexForProductSearch = ref(0);

const isUpdateAllConfirmVisible = ref(false);
const selectedProductForUpdate = ref<{ Kode: string; Nama: string } | null>(null);

const isAdditionalCostSearchVisible = ref(false);
const activeAdditionalCostIndex = ref(0);

const isJenisKainSearchVisible = ref(false);
const isWarnaSearchVisible = ref(false);

const totalHargaTambahan = computed(() => {
  return additionalCostItems.value.reduce((sum, item) => sum + (item.harga || 0), 0);
});

const bordirItems = ref(Array.from({ length: 8 }, () => ({ p: 0, l: 0 })));
// [BARU] Flat rate LAMA (dari tbiayatambahan/DB) — tetap dipertahankan untuk
// dokumen dengan tanggal SEBELUM 1 Agustus 2026, supaya edit dokumen lama
// tidak ikut ketiban tier baru yang salah periode.
const biayaPerCmBordirFlat = ref(0);
const bordirMinCharge = ref(3000);

// [BARU] Total qty order (semua ukuran) — basis penentuan tier harga bordir
// sesuai Memo Internal 1 Agustus 2026.
const totalQty = computed(() => sizeItems.value.reduce((sum, item) => sum + (item.qty || 0), 0));

const isNewBordirRule = computed(() => header.value.tanggal >= "2026-08-01");

// [BARU] Biaya per cm² bordir — computed, bukan ref manual lagi.
// Mulai 1 Agustus 2026: tier berdasar total qty order (Memo Internal).
// Sebelum itu: tetap pakai flat rate dari master data (tbiayatambahan),
// supaya histori transaksi lama tidak berubah nilainya.
const biayaPerCmBordir = computed(() => {
  if (!isNewBordirRule.value) return biayaPerCmBordirFlat.value;

  const qty = totalQty.value;
  if (qty >= 500) return 100;
  if (qty >= 20) return 250;
  if (qty >= 11) return 500;
  return 1000; // 1 - 10 pcs
});

// [BARU] Label tier aktif — buat ditampilin ke SC di tab Bordir biar jelas
// kuantitas berapa lagi kena tarif berapa, tanpa perlu buka memo manual.
const bordirTierLabel = computed(() => {
  if (!isNewBordirRule.value) return null;
  const qty = totalQty.value;
  if (qty >= 500) return "≥ 500 pcs";
  if (qty >= 20) return "20 - 499 pcs";
  if (qty >= 11) return "11 - 19 pcs";
  return "1 - 10 pcs";
});
const totalLuasBordir = computed(() => {
  return bordirItems.value.reduce((total, item) => {
    return total + (item.p || 0) * (item.l || 0);
  }, 0);
});

const dtfItems = ref(Array.from({ length: 8 }, () => ({ p: 0, l: 0 })));
const biayaPerCmDtf = ref(0);
const dtfMinCharge = ref(3000);

const totalHargaBordir = computed(() => {
  return Math.round(totalLuasBordir.value * (biayaPerCmBordir.value || 0));
});

const totalLuasDtf = computed(() => {
  return dtfItems.value.reduce((total, item) => {
    return total + (item.p || 0) * (item.l || 0);
  }, 0);
});

const totalHargaDtf = computed(() => {
  return Math.round(totalLuasDtf.value * (biayaPerCmDtf.value || 0));
});

// --- Deteksi Bordir/DTF yang belum di-OK ---
const bordirSignature = computed(() =>
  JSON.stringify({ items: bordirItems.value, rate: biayaPerCmBordir.value })
);
const dtfSignature = computed(() =>
  JSON.stringify({ items: dtfItems.value, rate: biayaPerCmDtf.value })
);
const bordirAppliedSig = ref("");
const dtfAppliedSig = ref("");

const markAppliedSnapshots = () => {
  bordirAppliedSig.value = bordirSignature.value;
  dtfAppliedSig.value = dtfSignature.value;
};

// Dirty = ada isian/biaya bordir dan konfigurasinya berubah sejak terakhir di-OK/dimuat
const isBordirDirty = computed(
  () =>
    !isSublimMode.value &&
    (totalLuasBordir.value > 0 || bordirCost.value > 0) &&
    bordirSignature.value !== bordirAppliedSig.value
);
const isDtfDirty = computed(
  () =>
    !isSublimMode.value &&
    (totalLuasDtf.value > 0 || dtfCost.value > 0) &&
    dtfSignature.value !== dtfAppliedSig.value
);

const isSaveConfirmVisible = ref(false);
const isCancelConfirmVisible = ref(false);
const isConfirmDialogVisible = ref(false);
const confirmText = ref("");
const pendingAction = ref<(() => void) | null>(null);
const branchInfoPrint = ref<BranchInfoPrint | null>(null);
const jenisKeteranganOptions = ["Logo", "Teks", "Nomor / Punggung", "Nama / Punggung", "Lainnya"];
const sublimColorFields = [
  { key: "bodyDepan", label: "Body Depan" },
  { key: "bodyBelakang", label: "Body Belakang" },
  { key: "lengan", label: "Lengan" },
  { key: "kerah", label: "Kerah" },
  { key: "manset", label: "Manset" },
  { key: "sidePanel2", label: "Side Panel 2" },
  { key: "listBaju", label: "List Baju" },
  { key: "listKerah", label: "List Kerah" },
  { key: "logo1", label: "Logo 1 (Kiri Dada Kiri)" },
  { key: "logo2", label: "Logo 2 (Lengan Kiri)" },
  { key: "nomor", label: "Nomor" },
  { key: "nama", label: "Nama" },
] as const;

const sublimColorDetails = ref<Record<string, string>>(
  Object.fromEntries(sublimColorFields.map((f) => [f.key, "#FFFFFF"]))
);

const sublimAnnotations = ref<MockupAnnotation[]>([]);
const activeMockupSide = ref<"depan" | "belakang">("depan");
const selectedAnnotationId = ref<number | null>(null);
const isAddingAnnotation = ref(false);

const activeMockupImage = computed(() =>
  activeMockupSide.value === "depan"
    ? sublimMockupDepanPreview.value
    : sublimMockupBelakangPreview.value
);

const annotationsForActiveSide = computed(() =>
  sublimAnnotations.value.filter((a) => a.side === activeMockupSide.value)
);

const selectedAnnotation = computed(
  () => sublimAnnotations.value.find((a) => a.id === selectedAnnotationId.value) || null
);

const onMockupImageClick = (e: MouseEvent) => {
  if (!isAddingAnnotation.value) return;
  const target = e.currentTarget as HTMLElement;
  const rect = target.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * 100;
  const y = ((e.clientY - rect.top) / rect.height) * 100;

  const newAnnotation: MockupAnnotation = {
    id: Date.now() + Math.random(),
    side: activeMockupSide.value,
    x,
    y,
    jenisKeterangan: "Logo",
    nama: "",
    panjangCm: null,
    tinggiCm: null,
    posisi: "",
    catatan: "",
  };
  sublimAnnotations.value.push(newAnnotation);
  selectedAnnotationId.value = newAnnotation.id;
  isAddingAnnotation.value = false;
};

const selectAnnotation = (id: number) => {
  selectedAnnotationId.value = id;
};

const deleteAnnotation = (id: number) => {
  sublimAnnotations.value = sublimAnnotations.value.filter((a) => a.id !== id);
  if (selectedAnnotationId.value === id) selectedAnnotationId.value = null;
};

// --- Methods ---
const onFileChange = (e: Event) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (file) {
    if (file.size > 500000) {
      toast.error("Ukuran gambar tidak boleh melebihi 500 KB.");
      return;
    }
    selectedFile.value = file;
    const reader = new FileReader();
    reader.onload = (e) => {
      imagePreview.value = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  }
};
const onAccCustomerFileChange = (e: Event) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (file) {
    if (file.size > 500000) {
      toast.error("Ukuran bukti tidak boleh melebihi 500 KB.");
      return;
    }
    accCustomerProofFile.value = file;
    const reader = new FileReader();
    reader.onload = (ev) => {
      accCustomerProofPreview.value = ev.target?.result as string;
    };
    reader.readAsDataURL(file);
  }
};

const confirmAccCustomer = async () => {
  if (!header.value.nomor) {
    toast.error("Simpan Pengajuan Harga terlebih dahulu sebelum Acc Customer.");
    return;
  }

  // [BARU] Khusus Sublim: wajib ada desain eksplisit (upload sendiri ATAU
  // pilih dari katalog) sebelum Acc Customer. Thumbnail default kategori
  // (fallback otomatis) TIDAK dihitung sebagai "sudah ada desain" — itu
  // cuma placeholder visual, bukan pilihan SC yang sebenarnya.
  if (isSublimMode.value) {
    const hasExplicitDesign =
      !!sublimDesignFile.value || !!sublimForm.value.katalogId || !!sublimForm.value.katalogGambar;
    if (!hasExplicitDesign) {
      toast.error(
        "Desain Jersey wajib diisi (upload sendiri atau pilih dari katalog) sebelum Acc Customer."
      );
      return;
    }
  }

  // [BARU] Gambar desain/referensi wajib ada sebelum Acc Customer — form
  // terkunci setelahnya, ini titik terakhir user masih bisa upload.
  if (!selectedFile.value && !imagePreview.value) {
    toast.error("Gambar desain/referensi wajib diunggah sebelum Acc Customer.");
    return;
  }

  if (!accCustomerProofFile.value && !accCustomerProofPreview.value) {
    toast.error("Upload bukti Acc Customer (screenshot) terlebih dahulu.");
    return;
  }
  isConfirmingAccCustomer.value = true;
  try {
    if (accCustomerProofFile.value) {
      const formData = new FormData();
      formData.append("image", accCustomerProofFile.value);
      await api.post(`/price-proposal-form/upload-acc-customer/${header.value.nomor}`, formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
    }
    await api.patch(`/price-proposals/${header.value.nomor}/approve-customer`, {});
    header.value.status = "ACC_CUSTOMER";
    accCustomerChecked.value = true;
    toast.success("Pengajuan Harga berhasil di-Acc Customer.");
  } catch (error: unknown) {
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || "Gagal melakukan Acc Customer.");
    accCustomerChecked.value = false;
  } finally {
    isConfirmingAccCustomer.value = false;
  }
};
const confirmAccFinance = async () => {
  if (header.value.status !== "ACC_CUSTOMER") {
    toast.error("Pengajuan Harga harus berstatus Acc Customer dulu.");
    return;
  }
  if (!authStore.user?.canApprovePrice) {
    toast.error("Anda tidak memiliki hak approval Finance.");
    return;
  }

  //Cegah Acc Finance kalau masih ada Harga/Pcs = 0 di baris yang
  // punya qty (mode Stok/Custom) — ini field yang manual diinput toko,
  // beda dari Harga Kaos yang sudah termasuk biaya tambahan.
  if (!isSublimMode.value) {
    const zeroPriceSizes = sizeItems.value.filter(
      (item) => (item.qty || 0) > 0 && (item.hargaPcs || 0) <= 0
    );
    if (zeroPriceSizes.length > 0) {
      const sizeLabels = zeroPriceSizes.map((i) => i.size).join(", ");
      toast.error(
        `Masih ada Harga/Pcs Rp 0 untuk size: ${sizeLabels}. Perbaiki dulu sebelum Acc Finance.`
      );
      return;
    }
  } else {
    // Mode Sublim: harga per pcs-nya ditentukan lookup tier (jerseyHargaPerPcs/
    // celanaHargaPerPcs), bukan diinput manual — tetap dicek 0-nya di sini
    if (totalJerseyQty.value > 0 && (sublimPreview.value.jerseyHargaPerPcs || 0) <= 0) {
      toast.error("Harga Jersey masih Rp 0. Perbaiki dulu sebelum Acc Finance.");
      return;
    }
    if (totalCelanaQty.value > 0 && (sublimPreview.value.celanaHargaPerPcs || 0) <= 0) {
      toast.error("Harga Celana masih Rp 0. Perbaiki dulu sebelum Acc Finance.");
      return;
    }
  }

  isConfirmingAccFinance.value = true;
  try {
    const response = await api.patch(`/price-proposals/${header.value.nomor}/approve-finance`, {});
    header.value.status = "ACC_FINANCE";
    if (response.data.finalKode) {
      header.value.kodeBarangDraft = response.data.finalKode;
    }
    toast.success(
      response.data.finalKode
        ? `Acc Finance berhasil. Kode Barang Final: ${response.data.finalKode}`
        : "Acc Finance berhasil."
    );
  } catch (error: unknown) {
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || "Gagal melakukan Acc Finance.");
  } finally {
    isConfirmingAccFinance.value = false;
  }
};
const openCustomerSearch = () => {
  isCustomerSearchVisible.value = true;
};
const onCustomerSelected = (customer: Customer) => {
  isCustomerSearchVisible.value = false;
  if (customer) {
    header.value.customerKode = customer.kode;
    header.value.customerNama = customer.nama;
  }
};
const openTshirtTypeSearch = () => {
  isTshirtTypeSearchVisible.value = true;
};
const onTshirtTypeSelected = async (type: { jenisKaos: string }) => {
  header.value.jenisKaos = type.jenisKaos;
  isTshirtTypeSearchVisible.value = false;

  try {
    const response = await api.get<TshirtTypeResponse>("/price-proposal-form/tshirt-type-details", {
      params: {
        jenisKaos: type.jenisKaos,
        custom: header.value.ketersediaan === "Custom" ? "Y" : "N",
      },
    });

    const data = response.data;

    if (data && Array.isArray(data.sizes)) {
      sizeItems.value = data.sizes.map((item) => ({
        id: Date.now() + Math.random(),
        size: item.ukuran ?? "",
        ukuran: item.ukuran,
        qty: null,
        hargaPcs: item.hargaPcs,
        isManualPrice: item.hargaPcs === 0,
        totalHarga: 0,
        hargaKaos: 0,
        kodeBarang: "",
        namaBarang: "",
      }));
    }

    const costs = data.costs;
    if (costs) {
      if (costs.bordir) {
        biayaPerCmBordirFlat.value = costs.bordir.cm || 0; // [UBAH]
        bordirMinCharge.value = costs.bordir.min || 0;
      }
      if (costs.dtf) {
        biayaPerCmDtf.value = costs.dtf.cm || 0;
        dtfMinCharge.value = costs.dtf.min || 0;
      }
    }

    // [BARU] Auto-fill Jenis Kain dari default yang terpasang di master
    // jenis kaos — berlaku untuk mode Stok maupun Custom (Sublim punya
    // alur kain sendiri di tab Sublim, tidak lewat sini).
    if (data.defaultKain) {
      header.value.jenisKain = data.defaultKain;
    }
  } catch (error) {
    toast.error("Gagal memuat detail harga jenis kaos.");
    console.error("Error onTshirtTypeSelected:", error);
  }
};

// --- [BARU] Jenis Kain & Warna (khusus mode Custom) ---
const openJenisKainSearch = () => {
  isJenisKainSearchVisible.value = true;
};
const onJenisKainSelected = (item: JenisKainOption) => {
  isJenisKainSearchVisible.value = false;
  header.value.jenisKain = item.nama;
};
const openWarnaSearch = () => {
  isWarnaSearchVisible.value = true;
};
const onWarnaSelected = (item: WarnaOption) => {
  isWarnaSearchVisible.value = false;
  header.value.warna = item.nama;
};

const save = () => {
  if (isFormLocked.value) {
    toast.error(
      `Pengajuan Harga dengan status "${header.value.status}" tidak bisa diubah lagi lewat form ini.`
    );
    return;
  }
  if (!header.value.customerKode) return toast.error("Customer harus diisi.");
  // [DIUBAH] skip untuk Sublim — jenis kain dipilih di tab Sublim, bukan di header
  if (header.value.ketersediaan !== "Sublim" && !header.value.jenisKaos) {
    return toast.error("Jenis Kaos harus diisi.");
  }

  const totalQty = sizeItems.value.reduce((sum, item) => sum + (item.qty || 0), 0);
  // [DIUBAH] skip untuk Sublim — qty-nya dicek di blok validasi Sublim di bawah
  if (!isSublimMode.value && totalQty === 0) {
    return toast.error("Jumlah order (Qty) belum diisi.");
  }

  if (isCustomMode.value || isStokMode.value) {
    if (!header.value.jenisKain)
      return toast.error(`Jenis Kain harus diisi untuk Pengajuan ${header.value.ketersediaan}.`);
    if (!header.value.warna)
      return toast.error(`Warna harus diisi untuk Pengajuan ${header.value.ketersediaan}.`);
  }

  if (isSublimMode.value) {
    if (!sublimForm.value.kain) return toast.error("Jenis Kain Sublim wajib dipilih.");
    if (!sublimForm.value.warna) return toast.error("Warna Kaos wajib dipilih.");
    if (!sublimForm.value.jerseyChoice) return toast.error("Jenis Jersey wajib dipilih.");
    if (totalJerseyQty.value === 0 && totalCelanaQty.value === 0) {
      return toast.error("Isi minimal qty Jersey atau Celana.");
    }
  }
  const unapplied: string[] = [];
  if (isBordirDirty.value) unapplied.push("Bordir");
  if (isDtfDirty.value) unapplied.push("DTF");

  if (unapplied.length > 0) {
    showConfirmation(() => {
      isSaveConfirmVisible.value = true;
    }, `Perubahan tab ${unapplied.join(" dan ")} belum diterapkan (tombol OK belum diklik), jadi harga di tab Pengajuan Harga belum ikut terupdate. Tetap lanjut menyimpan?`);
    return;
  }

  isSaveConfirmVisible.value = true;
};

const executeSave = async () => {
  isSaveConfirmVisible.value = false;
  isSaving.value = true;

  try {
    const filteredDetails = sizeItems.value.filter((item) => (item.qty || 0) > 0);
    const filteredAdditionalCosts = additionalCostItems.value.filter(
      (item) => item.tambahan && item.tambahan.trim()
    );

    const [jeniskaosPart, ...lenganPartsArr] = sublimForm.value.jerseyChoice.split("|");
    const payload = {
      header: header.value,
      details: filteredDetails,
      sublim: isSublimMode.value
        ? {
            kain: sublimForm.value.kain,
            warna: sublimForm.value.warna,
            jeniskaos: jeniskaosPart,
            baseLengan: lenganPartsArr.join("|"),
            lenganPanjang: sublimForm.value.lenganPanjang,
            katalogId: sublimForm.value.katalogId,
            katalogGambar: sublimForm.value.katalogGambar,
            jerseySizes: jerseySizes.value,
            celanaSizes: celanaSizes.value,
            annotations: sublimAnnotations.value,
            colorDetails: sublimColorDetails.value,
          }
        : null,
      bordirItems: bordirItems.value,
      dtfItems: dtfItems.value,
      additionalCostItems: filteredAdditionalCosts,
      footer: footer.value,
      user: authStore.user,
      isNew: !isEditMode.value,
      biayaPerCmBordir: biayaPerCmBordir.value,
      bordirMinCharge: bordirMinCharge.value,
      bordirCost: bordirCost.value,
      biayaPerCmDtf: biayaPerCmDtf.value,
      dtfMinCharge: dtfMinCharge.value,
      dtfCost: dtfCost.value,
    };

    const response = await api.post("/price-proposal-form/save", payload);
    markAsSaved();

    const savedNomor = isEditMode.value ? header.value.nomor : response.data.nomor;

    if (selectedFile.value && savedNomor) {
      const formData = new FormData();
      formData.append("image", selectedFile.value);
      try {
        await api.post(`/price-proposal-form/upload-image/${savedNomor}`, formData, {
          headers: {
            "Content-Type": "multipart/form-data",
          },
        });
        toast.info("Gambar berhasil diunggah.");
      } catch (uploadError: unknown) {
        const err = uploadError as AxiosError;

        console.error("Upload Error:", err);
        console.error("Upload Error Response:", err.response?.data);

        toast.warning("Data berhasil disimpan, tapi gambar gagal diunggah.");
      }
    }

    if (sublimDesignFile.value && savedNomor) {
      const formData = new FormData();
      formData.append("image", sublimDesignFile.value);
      try {
        await api.post(`/price-proposal-form/sublim/upload-design/${savedNomor}`, formData, {
          headers: { "Content-Type": "multipart/form-data" },
        });
      } catch {
        toast.warning("Data tersimpan, tapi desain custom gagal diunggah.");
      }
    }
    if (savedNomor && (sublimMockupDepanFile.value || sublimMockupBelakangFile.value)) {
      const uploadMockup = async (file: File, side: "depan" | "belakang") => {
        const formData = new FormData();
        formData.append("image", file);
        formData.append("side", side);
        await api.post(`/price-proposal-form/sublim/upload-mockup/${savedNomor}`, formData, {
          headers: { "Content-Type": "multipart/form-data" },
        });
      };
      try {
        if (sublimMockupDepanFile.value) await uploadMockup(sublimMockupDepanFile.value, "depan");
        if (sublimMockupBelakangFile.value)
          await uploadMockup(sublimMockupBelakangFile.value, "belakang");
      } catch {
        toast.warning("Data tersimpan, tapi mockup gagal diunggah.");
      }
    }

    const successMessage = response.data.kodeBarangDraft
      ? `${response.data.message} Kode Barang Draft: ${response.data.kodeBarangDraft}`
      : response.data.message;
    toast.success(successMessage);
    router.push("/transaksi/penjualan/pengajuan/pengajuan-harga");
  } catch (error: unknown) {
    const err = error as AxiosError<{ message?: string }>;

    console.error("Save Error:", err);
    console.error("Save Error Response:", err.response?.data);

    toast.error(err.response?.data?.message || "Gagal menyimpan data pengajuan.");
  } finally {
    isSaving.value = false;
  }
};

const resetForm = () => {
  header.value = {
    nomor: "",
    tanggal: new Date().toISOString().substr(0, 10),
    approval: "",
    isApproved: false,
    customerKode: "",
    customerNama: "",
    keterangan: "",
    jenisKaos: "",
    ketersediaan: "Custom",
    jenisKain: "",
    warna: "",
    kodeBarangDraft: "",
    kodeBarangDeskripsi: "",
    status: "",
    hargaLocked: false,
    hargaLockedBy: "",
    hargaLockedAt: null,
  };

  sizeItems.value = [];
  additionalCostItems.value = [];
  resetSublimDetailStep();
  imagePreview.value = null;
  selectedFile.value = null;
  accCustomerChecked.value = false;
  accCustomerProofFile.value = null;
  accCustomerProofPreview.value = null;

  footer.value = {
    hargaBruto: 0,
    diskon: 0,
    hargaNetto: 0,
  };

  bordirItems.value = Array.from({ length: 8 }, () => ({ p: 0, l: 0 }));
  dtfItems.value = Array.from({ length: 8 }, () => ({ p: 0, l: 0 }));
  biayaPerCmBordirFlat.value = 0;
  bordirMinCharge.value = 3000;
  bordirCost.value = 0;
  biayaPerCmDtf.value = 0;
  dtfMinCharge.value = 3000;
  dtfCost.value = 0;

  activeTab.value = "pengajuan";
  markAppliedSnapshots();
};

const confirmCancel = () => {
  isCancelConfirmVisible.value = true;
};

const executeCancel = () => {
  isCancelConfirmVisible.value = false;
  resetForm();
};

const calculateTotals = async () => {
  const totalAdditionalCostsFromTable = additionalCostItems.value.reduce(
    (sum, item) => sum + (item.harga || 0),
    0
  );

  const totalAdditionalCost =
    (bordirCost.value || 0) + (dtfCost.value || 0) + totalAdditionalCostsFromTable;

  let brutoTotal = 0;
  sizeItems.value.forEach((item) => {
    const hargaDasar = item.hargaPcs || 0;
    const qty = item.qty || 0;

    const hargaKaos = hargaDasar + totalAdditionalCost;
    item.hargaKaos = hargaKaos;

    item.totalHarga = hargaKaos * qty;

    brutoTotal += item.totalHarga;
  });

  footer.value.hargaBruto = brutoTotal;

  try {
    const response = await api.get("/price-proposal-form/get-discount", {
      params: { bruto: brutoTotal },
    });
    footer.value.diskon = response.data.diskonRp || 0;
  } catch (error) {
    console.error("Gagal mengambil diskon:", error);
    footer.value.diskon = 0;
  }

  footer.value.hargaNetto = footer.value.hargaBruto - footer.value.diskon;
};

// footer.hargaNetto tidak pernah terisi untuk mode Sublim karena
// calculateTotals() hanya reactive ke sizeItems (Stok/Custom). Fungsi ini
// mengisi footer.value yang sama, tapi basisnya subtotal Jersey+Celana.
const calculateSublimTotals = async () => {
  const totalHargaJersey = totalJerseyQty.value * (sublimPreview.value.jerseyHargaPerPcs || 0);
  const totalHargaCelana = totalCelanaQty.value * (sublimPreview.value.celanaHargaPerPcs || 0);
  const bruto = totalHargaJersey + totalHargaCelana;

  footer.value.hargaBruto = bruto;

  try {
    const response = await api.get("/price-proposal-form/get-discount", {
      params: { bruto },
    });
    footer.value.diskon = response.data.diskonRp || 0;
  } catch (error) {
    console.error("Gagal mengambil diskon Sublim:", error);
    footer.value.diskon = 0;
  }

  footer.value.hargaNetto = footer.value.hargaBruto - footer.value.diskon;
};

const openProductSearch = (index: number) => {
  if (!header.value.jenisKaos) {
    toast.error("Pilih 'Jenis Kaos' terlebih dahulu.");
    return;
  }
  activeItemIndexForProductSearch.value = index;
  isProductVariantSearchVisible.value = true;
};

const onProductVariantSelected = (product: { Kode: string; Nama: string }) => {
  isProductVariantSearchVisible.value = false;
  selectedProductForUpdate.value = product;
  isUpdateAllConfirmVisible.value = true;
};

const handleUpdateAllConfirm = (updateAll: boolean) => {
  isUpdateAllConfirmVisible.value = false;
  const product = selectedProductForUpdate.value;
  if (!product) return;

  if (updateAll) {
    sizeItems.value.forEach((item) => {
      if (item.qty !== null && item.qty > 0) {
        item.kodeBarang = product.Kode;
        item.namaBarang = product.Nama;
      }
    });
  } else {
    const activeItem = sizeItems.value[activeItemIndexForProductSearch.value];
    if (activeItem) {
      activeItem.kodeBarang = product.Kode;
      activeItem.namaBarang = product.Nama;
    }
  }
  selectedProductForUpdate.value = null;
};

const addAdditionalCostRow = () => {
  additionalCostItems.value.push({
    id: Date.now(),
    tambahan: "",
    harga: 0,
  });
};

const removeAdditionalCostRow = (id: number) => {
  additionalCostItems.value = additionalCostItems.value.filter((item) => item.id !== id);
};

const openAdditionalCostSearch = (index: number) => {
  if (additionalCostItems.value[index]?.harga === 0) {
    activeAdditionalCostIndex.value = index;
    isAdditionalCostSearchVisible.value = true;
  }
};

const onAdditionalCostSelected = (cost: { tambahan: string; harga: number }) => {
  isAdditionalCostSearchVisible.value = false;

  const isDuplicate = additionalCostItems.value.some(
    (item, index) => item.tambahan === cost.tambahan && index !== activeAdditionalCostIndex.value
  );

  if (isDuplicate) {
    toast.warning(`Harga tambahan "${cost.tambahan}" sudah diinput.`);
    return;
  }

  const activeItem = additionalCostItems.value[activeAdditionalCostIndex.value];
  if (activeItem) {
    activeItem.tambahan = cost.tambahan;
    activeItem.harga = cost.harga;
  }
};

const applyBordirCost = () => {
  if (totalLuasBordir.value > 0 && !(biayaPerCmBordir.value > 0)) {
    toast.error("Biaya /Cm2 Bordir masih 0. Pilih Jenis Kaos terlebih dahulu.");
    return;
  }

  let finalCost = totalHargaBordir.value;
  if (finalCost > 0 && finalCost < bordirMinCharge.value) {
    finalCost = bordirMinCharge.value;
  }

  bordirCost.value = finalCost;
  bordirAppliedSig.value = bordirSignature.value;
  toast.success(`Biaya Bordir sebesar ${formatRupiah(finalCost)} diterapkan.`);

  activeTab.value = "pengajuan";
};

const applyDtfCost = () => {
  if (totalLuasDtf.value > 0 && !(biayaPerCmDtf.value > 0)) {
    toast.error("Biaya /Cm2 DTF masih 0. Pilih Jenis Kaos terlebih dahulu.");
    return;
  }

  let finalCost = totalHargaDtf.value;
  if (finalCost > 0 && finalCost < dtfMinCharge.value) {
    finalCost = dtfMinCharge.value;
  }

  dtfCost.value = finalCost;
  dtfAppliedSig.value = dtfSignature.value;
  toast.success(`Biaya DTF sebesar ${formatRupiah(finalCost)} diterapkan.`);

  activeTab.value = "pengajuan";
};

const loadOfferData = async (nomor: string) => {
  isLoadingData.value = true;
  try {
    const response = await api.get(`/price-proposal-form/${nomor}`);
    const data = response.data;

    header.value.nomor = data.header.ph_nomor;
    header.value.tanggal = format(new Date(data.header.ph_tanggal), "yyyy-MM-dd");
    header.value.customerKode = data.header.ph_kd_cus;
    header.value.customerNama = data.header.cus_nama;
    header.value.keterangan = data.header.ph_ket;
    header.value.jenisKaos = data.header.ph_jenis;
    header.value.ketersediaan = data.header.ph_sublim_kain
      ? "Sublim"
      : data.header.ph_custom === "Y"
      ? "Custom"
      : "Stok";
    header.value.approval = data.header.ph_apv;
    header.value.isApproved = !!data.header.ph_apv;

    // [BARU] Isi ulang Jenis Kain / Warna / Kode Draft dari kombinasi draft aktif
    const barangDraft = data.barangDraft as BarangDraft | null;
    header.value.jenisKain = barangDraft?.pbd_jeniskain || "";
    header.value.warna = barangDraft?.pbd_warna || "";
    header.value.kodeBarangDraft = barangDraft?.pbd_kode_barang_draft || "";
    header.value.kodeBarangDeskripsi = barangDraft?.pbd_deskripsi || "";
    header.value.status = data.header.ph_status || "DRAFT";
    header.value.hargaLocked = data.header.ph_harga_locked === "Y";
    header.value.hargaLockedBy = data.header.ph_harga_locked_by || "";
    header.value.hargaLockedAt = data.header.ph_harga_locked_at || null;
    // [BARU] Populate ulang state Sublim kalau mode-nya Sublim
    if (header.value.ketersediaan === "Sublim") {
      const draft = barangDraft;

      sublimForm.value.kain = data.header.ph_sublim_kain || "";
      sublimForm.value.warna = draft?.pbd_warna || "";
      sublimForm.value.katalogId = data.header.ph_sublim_katalog_id || null;
      sublimForm.value.katalogGambar = data.header.ph_sublim_katalog_gambar || null;
      sublimForm.value.katalogNama = data.sublimKatalogNama || "";

      // [BARU] Populate detail warna & mockup
      if (data.sublimAnnotations) {
        sublimAnnotations.value = data.sublimAnnotations;
      }
      if (data.sublimColorDetails) {
        sublimColorDetails.value = {
          ...sublimColorDetails.value,
          ...data.sublimColorDetails,
        };
      }
      sublimMockupDepanPreview.value = data.sublimMockupDepanUrl || null;
      sublimMockupBelakangPreview.value = data.sublimMockupBelakangUrl || null;

      if (draft && draft.pbd_kategori === "UTAMA") {
        const lengan = draft.pbd_lengan || "";
        if (lengan.startsWith("PANJANG")) {
          sublimForm.value.lenganPanjang = true;
          sublimForm.value.jerseyChoice = `${draft.pbd_jeniskaos}|${lengan.replace(
            /^PANJANG/,
            "PENDEK"
          )}`;
        } else {
          sublimForm.value.lenganPanjang = false;
          sublimForm.value.jerseyChoice = `${draft.pbd_jeniskaos}|${lengan}`;
        }
      }

      if (sublimForm.value.kain) {
        await fetchSublimJenisJersey();
      }

      const allSizes = (data.sizes || []) as (SavedSize & { phs_kategori?: string })[];
      const jerseyRows = allSizes.filter((s) => s.phs_kategori !== "CELANA");
      const celanaRows = allSizes.filter((s) => s.phs_kategori === "CELANA");

      jerseySizes.value = SUBLIM_SIZE_LIST.map((size) => {
        const found = jerseyRows.find((r) => r.phs_size === size);
        return { size, qty: found ? found.phs_jumlah : 0 };
      });
      celanaSizes.value = CELANA_SIZE_LIST.map((size) => {
        const found = celanaRows.find((r) => r.phs_size === size);
        return { size, qty: found ? found.phs_jumlah : 0 };
      });
    }
    accCustomerProofPreview.value = data.accCustomerProofUrl || null;
    accCustomerChecked.value = isAccCustomerLocked.value;

    if (data.bordir) {
      bordirCost.value = data.bordir.phb_rpbordir || 0;
      // [UBAH] Simpan nilai cm² yang tersimpan sebagai flat rate — kalau
      // dokumen ini tanggal-nya sebelum 1 Agustus 2026, nilai INI yang
      // dipakai (computed di atas otomatis fallback ke sini). Kalau
      // sesudahnya, computed akan pakai tier baru dan nilai ini diabaikan.
      biayaPerCmBordirFlat.value = data.bordir.phb_cmbordir || 0;
      for (let i = 1; i <= 8; i++) {
        bordirItems.value[i - 1].p = data.bordir[`phb_bordirp${i}`] || 0;
        bordirItems.value[i - 1].l = data.bordir[`phb_bordirl${i}`] || 0;
      }
    }

    if (data.dtf) {
      dtfCost.value = data.dtf.phd_rpdtf || 0;
      biayaPerCmDtf.value = data.dtf.phd_cmdtf || 0;
      for (let i = 1; i <= 8; i++) {
        dtfItems.value[i - 1].p = data.dtf[`phd_dtfp${i}`] || 0;
        dtfItems.value[i - 1].l = data.dtf[`phd_dtfl${i}`] || 0;
      }
    }

    additionalCostItems.value = ((data.additionalCosts as AdditionalCostResponse[]) || []).map(
      (c) => ({
        id: Date.now() + Math.random(),
        tambahan: c.pht_jenis,
        harga: c.pht_harga,
      })
    );

    if (header.value.ketersediaan === "Sublim") {
      sizeItems.value = [];
    } else if (header.value.jenisKaos) {
      const templateSizesResponse = await api.get("/price-proposal-form/tshirt-type-details", {
        params: {
          jenisKaos: header.value.jenisKaos,
          custom: header.value.ketersediaan === "Custom" ? "Y" : "N",
        },
      });

      // Isi tarif dari master bila dokumen tersimpan tidak punya tarif (0/kosong)
      const tplCosts = templateSizesResponse.data.costs;
      if (tplCosts) {
        if (tplCosts.bordir) {
          if (!(biayaPerCmBordirFlat.value > 0))
            biayaPerCmBordirFlat.value = tplCosts.bordir.cm || 0;
          bordirMinCharge.value = tplCosts.bordir.min || bordirMinCharge.value;
        }
        if (tplCosts.dtf) {
          if (!(biayaPerCmDtf.value > 0)) biayaPerCmDtf.value = tplCosts.dtf.cm || 0;
          dtfMinCharge.value = tplCosts.dtf.min || dtfMinCharge.value;
        }
      }

      let templateSizes = templateSizesResponse.data.sizes || [];

      if (templateSizes && !Array.isArray(templateSizes)) {
        templateSizes = [templateSizes];
      }

      const allSizeItems = templateSizes.map((template: TemplateSize) => ({
        id: Date.now() + Math.random(),
        size: template.ukuran ?? "",
        qty: 0,
        hargaPcs: template.hargaPcs || 0,
        hargaKaos: template.hargaPcs || 0,
        totalHarga: 0,
        kodeBarang: "",
        namaBarang: "",
      }));

      (data.sizes || []).forEach((savedItem: SavedSize) => {
        const itemToUpdate = allSizeItems.find((i: SizeItem) => i.size === savedItem.phs_size);
        if (itemToUpdate) {
          itemToUpdate.qty = savedItem.phs_jumlah;
          itemToUpdate.hargaPcs = savedItem.phs_harga;
          itemToUpdate.isManualPrice = savedItem.phs_harga === 0;
          itemToUpdate.kodeBarang = savedItem.phs_kode;
          // [BARU] Untuk Custom, nama barang dipakai dari deskripsi draft (karena
          // kode belum tentu ada di tbarangdc sampai Acc Finance nanti)
          itemToUpdate.namaBarang =
            header.value.ketersediaan === "Custom"
              ? header.value.kodeBarangDeskripsi
              : savedItem.nama_barang || "";
          itemToUpdate.hargaKaos = savedItem.phs_harga;
          itemToUpdate.totalHarga = savedItem.phs_jumlah * savedItem.phs_harga;
        }
      });

      sizeItems.value = allSizeItems;
    } else {
      sizeItems.value = (data.sizes || []).map((s: SavedSize) => ({
        id: Date.now() + Math.random(),
        size: s.phs_size,
        qty: s.phs_jumlah,
        hargaPcs: s.phs_harga,
        kodeBarang: s.phs_kode,
        namaBarang: s.nama_barang || "",
        hargaKaos: s.phs_harga,
        totalHarga: s.phs_jumlah * s.phs_harga,
      }));
    }

    imagePreview.value = data.imageUrl;

    await nextTick();
    calculateTotals();
    markAppliedSnapshots();

    toast.success(`Data untuk ${nomor} berhasil dimuat.`);

    await nextTick();
    markAsSaved();
  } catch (error) {
    toast.error("Gagal memuat data pengajuan untuk diedit.");
    console.error("Load Offer Error:", error);
    router.push("/transaksi/penjualan/pengajuan/pengajuan-harga");
  } finally {
    isLoadingData.value = false;
  }
};

const showConfirmation = (action: () => void, text: string) => {
  pendingAction.value = action;
  confirmText.value = text;
  isConfirmDialogVisible.value = true;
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
  markAsSaved(); // user sudah konfirmasi membuang perubahan, jadi tab boleh ikut tertutup
  router.push("/transaksi/penjualan/pengajuan/pengajuan-harga");
};

// --- STATE SUBLIM ---
const sublimForm = ref({
  kain: "",
  warna: "",
  jerseyChoice: "",
  lenganPanjang: false,
  katalogId: null as number | null,
  katalogNama: "",
  katalogGambar: null as string | null, // [BARU]
});

const sublimUploadRef = ref<HTMLInputElement | null>(null);
const sublimDesignFile = ref<File | null>(null);
const sublimDesignPreview = ref<string | null>(null);
const isEditingKain = ref(false);
const isEditingJersey = ref(false);
const isSublimWarnaSearchVisible = ref(false);

const openSublimWarnaSearch = () => {
  isSublimWarnaSearchVisible.value = true;
};
const onSublimWarnaSelected = (item: WarnaOption) => {
  isSublimWarnaSearchVisible.value = false;
  sublimForm.value.warna = item.nama;
};

const isKatalogKategoriModalVisible = ref(false);
const sublimKatalogKategoriList = ref<
  { id: number; nama: string; gambar: string | null; keterangan: string | null }[]
>([]);
const isLoadingKatalogKategori = ref(false);

const selectedJenisJersey = computed(
  () =>
    sublimJenisJerseyOptions.value.find(
      (o) => `${o.jeniskaos}|${o.lengan}` === sublimForm.value.jerseyChoice
    ) || null
);

const selectedDesignThumbnail = computed(
  () =>
    sublimDesignPreview.value ||
    sublimForm.value.katalogGambar ||
    selectedJenisJersey.value?.thumbnail ||
    null
);

const SUBLIM_SIZE_LIST = ["S", "M", "L", "XL", "2XL", "3XL"];
const CELANA_SIZE_LIST = ["28", "30", "32", "34", "36", "38"];

const sublimKainOptions = ref<{ nama: string; gambar: string | null; keterangan: string | null }[]>(
  []
);
const sublimJenisJerseyOptions = ref<
  { jeniskaos: string; lengan: string; label: string; thumbnail: string | null }[]
>([]);
const jerseySizes = ref(SUBLIM_SIZE_LIST.map((size) => ({ size, qty: 0 })));
const celanaSizes = ref(CELANA_SIZE_LIST.map((size) => ({ size, qty: 0 })));

const sublimPreview = ref({ jerseyHargaPerPcs: 0, celanaHargaPerPcs: 0, lenganFinal: "" });
const isSublimMode = computed(() => header.value.ketersediaan === "Sublim");

const totalJerseyQty = computed(() =>
  jerseySizes.value.reduce((s, r) => s + (Number(r.qty) || 0), 0)
);
const totalCelanaQty = computed(() =>
  celanaSizes.value.reduce((s, r) => s + (Number(r.qty) || 0), 0)
);

const goBackToJerseyStep = () => {
  sublimForm.value.jerseyChoice = "";
  isEditingJersey.value = false; // biar kondisi step2 murni dari !jerseyChoice
};

// --- STATE STEP 4: DETAIL JERSEY (Mockup & Warna) ---
const sublimShowDetailStep = ref(false);
const sublimShowColorStep = ref(false);
const sublimShowSummaryStep = ref(false);

const sublimMockupDepanRef = ref<HTMLInputElement | null>(null);
const sublimMockupBelakangRef = ref<HTMLInputElement | null>(null);
const sublimMockupDepanFile = ref<File | null>(null);
const sublimMockupDepanPreview = ref<string | null>(null);
const sublimMockupBelakangFile = ref<File | null>(null);
const sublimMockupBelakangPreview = ref<string | null>(null);

const resetSublimDetailStep = () => {
  sublimShowDetailStep.value = false;
  sublimShowColorStep.value = false;
  sublimShowSummaryStep.value = false;
  sublimAnnotations.value = [];
  activeMockupSide.value = "depan";
  selectedAnnotationId.value = null;
  isAddingAnnotation.value = false;
  sublimColorDetails.value = Object.fromEntries(sublimColorFields.map((f) => [f.key, "#FFFFFF"]));
  sublimMockupDepanFile.value = null;
  sublimMockupDepanPreview.value = null;
  sublimMockupBelakangFile.value = null;
  sublimMockupBelakangPreview.value = null;
};

const onSublimMockupChange = (e: Event, side: "depan" | "belakang") => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  if (file.size > 1_000_000) {
    toast.error("Ukuran gambar mockup tidak boleh melebihi 1 MB.");
    return;
  }
  const reader = new FileReader();
  reader.onload = (ev) => {
    const result = ev.target?.result as string;
    if (side === "depan") {
      sublimMockupDepanFile.value = file;
      sublimMockupDepanPreview.value = result;
    } else {
      sublimMockupBelakangFile.value = file;
      sublimMockupBelakangPreview.value = result;
    }
  };
  reader.readAsDataURL(file);
};

const fetchSublimKain = async () => {
  const response = await api.get("/price-proposal-form/sublim/kain-options");
  sublimKainOptions.value = response.data;
};
const fetchSublimJenisJersey = async () => {
  if (!sublimForm.value.kain) return;
  const response = await api.get("/price-proposal-form/sublim/jenis-jersey-options", {
    params: { kain: sublimForm.value.kain },
  });
  sublimJenisJerseyOptions.value = response.data;
};
const refreshSublimPreview = async () => {
  if (!sublimForm.value.kain || !sublimForm.value.jerseyChoice) return;
  const [jeniskaos, ...lenganParts] = sublimForm.value.jerseyChoice.split("|");
  const baseLengan = lenganParts.join("|");
  try {
    const response = await api.post("/price-proposal-form/sublim/preview-harga", {
      kain: sublimForm.value.kain,
      jeniskaos,
      baseLengan,
      lenganPanjang: sublimForm.value.lenganPanjang,
      jerseyQty: totalJerseyQty.value,
      celanaQty: totalCelanaQty.value,
    });
    sublimPreview.value = response.data;
  } catch (error) {
    console.error("Gagal preview harga sublim:", error);
  }
};

const openKatalogKategoriModal = async () => {
  if (!selectedJenisJersey.value) return;
  isKatalogKategoriModalVisible.value = true;
  isLoadingKatalogKategori.value = true;
  try {
    const response = await api.get("/price-proposal-form/sublim/katalog-by-kategori", {
      params: {
        jeniskaos: selectedJenisJersey.value.jeniskaos,
        lengan: selectedJenisJersey.value.lengan,
      },
    });
    sublimKatalogKategoriList.value = response.data;
  } catch {
    toast.error("Gagal memuat katalog desain.");
  } finally {
    isLoadingKatalogKategori.value = false;
  }
};

const selectKatalogDesain = (item: { id: number; nama: string; gambar: string | null }) => {
  sublimForm.value.katalogId = item.id;
  sublimForm.value.katalogNama = item.nama;
  sublimForm.value.katalogGambar = item.gambar;
  sublimDesignFile.value = null;
  sublimDesignPreview.value = null;
  isKatalogKategoriModalVisible.value = false;
};

const onSublimDesignChange = (e: Event) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  if (file.size > 1_000_000) {
    toast.error("Ukuran gambar tidak boleh melebihi 1 MB.");
    return;
  }
  sublimDesignFile.value = file;
  sublimForm.value.katalogId = null;
  sublimForm.value.katalogNama = "";
  sublimForm.value.katalogGambar = null;
  const reader = new FileReader();
  reader.onload = (ev) => {
    sublimDesignPreview.value = ev.target?.result as string;
  };
  reader.readAsDataURL(file);
};

const handleQtyFocus = (e: FocusEvent) => {
  (e.target as HTMLInputElement).select();
};

const fetchBranchInfoPrint = async () => {
  try {
    const response = await api.get<BranchInfoPrint>("/price-proposal-form/branch-info-print");
    branchInfoPrint.value = response.data;
  } catch (error) {
    console.error("Gagal memuat info cabang untuk cetak:", error);
  }
};

const ANNOTATION_COLORS = [
  "#e53935",
  "#1e88e5",
  "#43a047",
  "#8e24aa",
  "#fb8c00",
  "#00897b",
  "#6d4c41",
  "#546e7a",
];

const buildMockupBoxHtml = (side: "depan" | "belakang", imageUrl: string, label: string) => {
  const items = sublimAnnotations.value
    .filter((a) => a.side === side)
    .map((a, idx) => ({ ...a, idx, color: ANNOTATION_COLORS[idx % ANNOTATION_COLORS.length] }));

  const leftItems = items.filter((a) => a.x < 50).sort((a, b) => a.y - b.y);
  const rightItems = items.filter((a) => a.x >= 50).sort((a, b) => a.y - b.y);

  const pinsHtml = items
    .map(
      (a) =>
        `<div class="mockup-pin-print" data-idx="${a.idx}" style="left:${a.x}%;top:${
          a.y
        }%;background:${a.color};">${a.idx + 1}</div>`
    )
    .join("");

  const labelHtml = (a: (typeof items)[number]) => {
    const ukuran = a.panjangCm || a.tinggiCm ? `${a.panjangCm || 0} x ${a.tinggiCm || 0} cm` : "";
    return `
      <div class="mockup-label-print" data-idx="${a.idx}" data-color="${a.color}">
        <span class="mockup-label-badge" style="background:${a.color};">${a.idx + 1}</span>
        <span class="mockup-label-text">
          <strong>${a.nama || a.jenisKeterangan || "-"}</strong>
          ${ukuran ? `<br>${ukuran}` : ""}
        </span>
      </div>`;
  };

  return `
    <div class="mockup-box">
      <div class="mockup-label">${label}</div>
      <div class="mockup-annotated-row" data-side="${side}">
        <div class="mockup-annot-col mockup-annot-col-left">
          ${leftItems.map(labelHtml).join("")}
        </div>
        <div class="mockup-annot-img-wrap">
          <img src="${imageUrl}" />
          ${pinsHtml}
        </div>
        <div class="mockup-annot-col mockup-annot-col-right">
          ${rightItems.map(labelHtml).join("")}
        </div>
        <svg class="mockup-lines-print"></svg>
      </div>
    </div>`;
};

// [BARU] Legend warna compact — 1 baris per bagian, wrap otomatis, hemat tempat
const buildColorLegendHtml = () => {
  return sublimColorFields
    .map(
      (f) => `
        <div class="color-legend-item">
          <span class="color-swatch-print" style="background:${
            sublimColorDetails.value[f.key]
          };"></span>
          <span class="color-legend-label">${f.label}:</span>
          <span class="color-legend-value">${sublimColorDetails.value[f.key]}</span>
        </div>`
    )
    .join("");
};

const printSublimSummary = async () => {
  const totalHargaJersey = totalJerseyQty.value * (sublimPreview.value.jerseyHargaPerPcs || 0);
  const totalHargaCelana = totalCelanaQty.value * (sublimPreview.value.celanaHargaPerPcs || 0);
  const diskon = footer.value.diskon;
  const grandTotal = footer.value.hargaNetto;

  const cabangKode = header.value.nomor?.substring(0, 3) || branchInfoPrint.value?.gdg_kode || "";
  const logoUrl = cabangKode === "K04" ? LogoRezso : Logo;
  const bi = branchInfoPrint.value;

  const buildAnnotationRows = (side: "depan" | "belakang") =>
    sublimAnnotations.value
      .filter((a) => a.side === side)
      .map(
        (a, idx) => `
        <tr>
          <td>${idx + 1}</td>
          <td>${a.nama || "-"}</td>
          <td>${a.jenisKeterangan || "-"}</td>
          <td>${a.panjangCm || 0} x ${a.tinggiCm || 0} cm</td>
          <td>${a.posisi || "-"}</td>
        </tr>`
      )
      .join("");

  const annotationDepanRowsHtml = buildAnnotationRows("depan");
  const annotationBelakangRowsHtml = buildAnnotationRows("belakang");

  const jerseySizeRowsHtml = jerseySizes.value
    .map((r) => `<tr><td>${r.size}</td><td style="text-align:right">${r.qty || 0}</td></tr>`)
    .join("");

  const celanaSizeRowsHtml = celanaSizes.value
    .map((r) => `<tr><td>${r.size}</td><td style="text-align:right">${r.qty || 0}</td></tr>`)
    .join("");

  const tanggalFormatted = header.value.tanggal
    ? format(new Date(header.value.tanggal), "dd-MM-yyyy")
    : "-";

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8" />
      <title>${header.value.nomor || "Pengajuan Harga Jersey Sublim"}</title>
        <style>
        * { box-sizing: border-box; }
        @page {
          size: A4;
          margin: 10mm 12mm;
        }
        html, body {
          margin: 0;
        }
        body {
          font-family: "Segoe UI", Tahoma, Geneva, Verdana, sans-serif;
          font-size: 10.5px;
          line-height: 1.35;
          color: #333;
          padding: 0;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        .page {
          position: relative;
          padding: 0;
        }
        /* Pratinjau di layar (sebelum tombol Print ditekan) — tampilkan
           sebagai lembar A4 mengambang, bukan melebar penuh browser */
        @media screen {
          body {
            background: #7a7a7a;
            padding: 24px 0;
          }
          .page {
            width: 210mm;
            min-height: 297mm;
            margin: 0 auto;
            background: #fff;
            padding: 10mm 12mm;
            box-shadow: 0 4px 24px rgba(0, 0, 0, 0.35);
          }
        }
        @media print {
          body {
            background: #fff;
            padding: 0;
          }
          .page {
            width: auto;
            min-height: auto;
            margin: 0;
            padding: 0;
            box-shadow: none;
          }
        }
        .watermark {
          position: absolute;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%) rotate(-45deg);
          font-size: 60px;
          color: #cccccc;
          font-weight: bold;
          pointer-events: none;
          user-select: none;
          white-space: nowrap;
          z-index: 9999;
          opacity: 0.15;
        }
        .company-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          margin-bottom: 10px;
        }
        .company-info { flex-grow: 1; }
        .company-name { font-size: 14px; font-weight: bold; }
        .company-sub { font-size: 9.5px; color: #666; margin-top: 1px; }
        .company-wa { font-weight: 900; font-size: 10.5px; margin-top: 1px; }
        .company-logo-right { height: 34px; width: auto; flex-shrink: 0; }
        .document-title {
          text-align: center;
          font-size: 17px;
          font-weight: bold;
          margin-bottom: 10px;
          text-decoration: underline;
        }
        .header-details {
          display: flex;
          justify-content: space-between;
          margin-bottom: 10px;
          border-bottom: 1px solid #eee;
          padding-bottom: 6px;
        }
        .left-section, .right-section { width: 48%; }
        .left-section > div, .right-section > div { margin-bottom: 1px; }
        .label { font-weight: bold; display: inline-block; width: 95px; }
        h2.section-title {
          font-size: 10px;
          font-weight: bold;
          text-transform: uppercase;
          color: #666;
          margin: 0 0 4px;
          letter-spacing: 0.4px;
        }
        .mockup-section {
          display: flex;
          flex-direction: row;
          gap: 10px;
          margin-bottom: 10px;
        }
        .mockup-box {
          flex: 1;
          min-width: 0;
        }
        .mockup-box .mockup-label { font-weight: bold; margin-bottom: 4px; font-size: 10px; }

        .mockup-annotated-row {
          position: relative;
          display: flex;
          align-items: stretch;
          gap: 8px;
        }
        .mockup-annot-col {
          width: 20mm;
          display: flex;
          flex-direction: column;
          justify-content: center;
          gap: 6px;
        }
        .mockup-annot-col-right { align-items: flex-start; }
        .mockup-annot-col-left { align-items: flex-end; }

        .mockup-annot-img-wrap {
          position: relative;
          flex: 1;
          min-width: 0;
        }
        .mockup-annot-img-wrap img {
          width: 100%;
          max-height: 85mm;
          display: block;
          border: 1px solid #ccc;
          border-radius: 4px;
          object-fit: contain;
          margin: 0 auto;
        }
        .mockup-pin-print {
          position: absolute;
          transform: translate(-50%, -50%);
          width: 14px;
          height: 14px;
          border-radius: 50%;
          color: #fff;
          font-size: 8px;
          font-weight: 700;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 1.5px solid #fff;
          box-shadow: 0 1px 3px rgba(0,0,0,0.4);
          z-index: 2;
        }

        .mockup-label-print {
          display: flex;
          align-items: flex-start;
          gap: 4px;
          max-width: 20mm;
        }
        .mockup-label-badge {
          width: 13px;
          height: 13px;
          border-radius: 50%;
          color: #fff;
          font-size: 8px;
          font-weight: 700;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          margin-top: 1px;
        }
        .mockup-label-text {
          font-size: 7.5px;
          line-height: 1.25;
        }
        .mockup-label-text strong { font-size: 8px; }

        .mockup-lines-print {
          position: absolute;
          left: 0;
          top: 0;
          width: 100%;
          height: 100%;
          pointer-events: none;
          z-index: 1;
        }
        table { width: 100%; border-collapse: collapse; margin-bottom: 10px; page-break-inside: avoid; }
        th, td { border: 1px solid #ccc; padding: 3px 6px; font-size: 9.5px; text-align: left; }
        th { background-color: #f0f0f0; font-weight: bold; text-transform: uppercase; }
        tr { page-break-inside: avoid; }
        .two-col { display: flex; gap: 10px; page-break-inside: avoid; }
        .two-col > div { flex: 1; }
        .color-swatch-print {
          display: inline-block;
          width: 11px;
          height: 11px;
          border: 1px solid #999;
          vertical-align: middle;
          margin-right: 5px;
        }
          .color-swatch-print {
          display: inline-block;
          width: 11px;
          height: 11px;
          border: 1px solid #999;
          vertical-align: middle;
          margin-right: 5px;
        }
        .color-legend-row {
          display: flex;
          flex-wrap: wrap;
          gap: 4px 12px;
          margin-bottom: 10px;
          page-break-inside: avoid;
        }
        .color-legend-item {
          display: flex;
          align-items: center;
          font-size: 8.5px;
          gap: 3px;
          white-space: nowrap;
        }
        .color-legend-label {
          font-weight: 600;
        }
        .color-legend-value {
          color: #666;
          text-transform: uppercase;
        }
        .summary-section { display: flex; justify-content: flex-end; margin-top: 8px; page-break-inside: avoid; }
        .totals-table { flex-basis: 48%; margin-bottom: 0; }
        .totals-table td { text-align: right; padding: 2px 6px; }
        .totals-table tr:not(:last-child) td { border-bottom: 1px dashed #eee; }
        .grand-total td {
          font-weight: bold;
          font-size: 11px;
          border-top: 1px solid #ccc !important;
          padding-top: 4px;
        }
        .footer-signatures {
          display: flex;
          justify-content: space-around;
          text-align: center;
          margin-top: 22px;
          page-break-inside: avoid;
        }
        .signature-column { width: 30%; font-size: 10px; }
        .footer-names {
          display: flex;
          justify-content: space-around;
          text-align: center;
          margin-top: 18px;
        }
        .name-column { width: 30%; border-bottom: 1px solid #000; padding-bottom: 1px; font-size: 10px; }
        .footer-note { margin-top: 10px; font-size: 8.5px; color: #666; border-top: 1px solid #eee; padding-top: 6px; }
      </style>
    </head>
    <body>
      <div class="page">
        <div class="watermark">DRAFT</div>

        <div class="company-header">
          <div class="company-info">
            <div class="company-name">${
              bi?.gdg_inv_instagram || "Kaosan Retail Management System"
            }</div>
            <div class="company-sub">${bi?.gdg_inv_alamat || ""}</div>
            <div class="company-sub">${bi?.gdg_inv_kota || ""}</div>
            ${bi?.gdg_inv_telp ? `<div class="company-wa">${bi.gdg_inv_telp}</div>` : ""}
          </div>
          <img src="${logoUrl}" alt="Logo" class="company-logo-right" />
        </div>

        <div class="document-title">Pengajuan Harga Jersey Sublim</div>

        <div class="header-details">
          <div class="left-section">
            <div><span class="label">No. Pengajuan:</span> ${header.value.nomor || "-"}</div>
            <div><span class="label">Tanggal:</span> ${tanggalFormatted}</div>
            <div><span class="label">Keterangan:</span> ${header.value.keterangan || "-"}</div>
          </div>
          <div class="right-section">
            <div><span class="label">Customer:</span> ${header.value.customerNama || "-"}</div>
            <div><span class="label">Jenis Kain:</span> ${sublimForm.value.kain || "-"}</div>
            <div><span class="label">Model Jersey:</span> ${
              selectedJenisJersey.value?.label || "-"
            }</div>
            <div><span class="label">Warna Kaos:</span> ${sublimForm.value.warna || "-"}</div>
          </div>
        </div>

        ${
          sublimMockupDepanPreview.value || sublimMockupBelakangPreview.value
            ? `<h2 class="section-title">Mockup Desain</h2>
      <div class="mockup-section">
        ${
          sublimMockupDepanPreview.value
            ? buildMockupBoxHtml("depan", sublimMockupDepanPreview.value, "Depan")
            : ""
        }
        ${
          sublimMockupBelakangPreview.value
            ? buildMockupBoxHtml("belakang", sublimMockupBelakangPreview.value, "Belakang")
            : ""
        }
      </div>`
            : ""
        }

        <h2 class="section-title">Rincian Ukuran</h2>
        ${
          totalCelanaQty.value > 0
            ? `<div class="two-col">
                <div>
                  <table>
                    <thead><tr><th colspan="2">Jersey</th></tr><tr><th>Ukuran</th><th>Qty</th></tr></thead>
                    <tbody>${jerseySizeRowsHtml}</tbody>
                  </table>
                </div>
                <div>
                  <table>
                    <thead><tr><th colspan="2">Celana</th></tr><tr><th>Ukuran</th><th>Qty</th></tr></thead>
                    <tbody>${celanaSizeRowsHtml}</tbody>
                  </table>
                </div>
              </div>`
            : `<table style="max-width: 50%;">
                <thead><tr><th colspan="2">Jersey</th></tr><tr><th>Ukuran</th><th>Qty</th></tr></thead>
                <tbody>${jerseySizeRowsHtml}</tbody>
              </table>`
        }

        <h2 class="section-title">Detail Warna</h2>
        <div class="color-legend-row">
          ${buildColorLegendHtml()}
        </div>

        ${
          annotationDepanRowsHtml || annotationBelakangRowsHtml
            ? `<h2 class="section-title">Keterangan Mockup</h2>
      ${
        annotationDepanRowsHtml
          ? `<div class="text-caption mb-1">Depan</div><table><thead><tr><th>No</th><th>Nama</th><th>Jenis</th><th>Ukuran</th><th>Posisi</th></tr></thead><tbody>${annotationDepanRowsHtml}</tbody></table>`
          : ""
      }
      ${
        annotationBelakangRowsHtml
          ? `<div class="text-caption mb-1 mt-2">Belakang</div><table><thead><tr><th>No</th><th>Nama</th><th>Jenis</th><th>Ukuran</th><th>Posisi</th></tr></thead><tbody>${annotationBelakangRowsHtml}</tbody></table>`
          : ""
      }`
            : ""
        }

        <div class="summary-section">
          <table class="totals-table">
            <tbody>
              <tr>
                <td style="text-align:left;">Subtotal Jersey (${
                  totalJerseyQty.value
                } pcs x ${formatRupiah(sublimPreview.value.jerseyHargaPerPcs || 0)})</td>
                <td>${formatRupiah(totalHargaJersey)}</td>
              </tr>
             ${
               totalCelanaQty.value > 0
                 ? `<tr>
                    <td style="text-align:left;">Subtotal Celana (${
                      totalCelanaQty.value
                    } pcs x ${formatRupiah(sublimPreview.value.celanaHargaPerPcs || 0)})</td>
                    <td>${formatRupiah(totalHargaCelana)}</td>
                  </tr>`
                 : ""
             }
              <tr>
                <td style="text-align:left;">Diskon</td>
                <td>- ${formatRupiah(diskon)}</td>
              </tr>
              <tr class="grand-total">
                <td style="text-align:left;">Grand Total</td>
                <td>${formatRupiah(grandTotal)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="footer-signatures">
          <div class="signature-column">Sales Counter,</div>
          <div class="signature-column">Mengetahui,</div>
          <div class="signature-column">Customer,</div>
        </div>
        <div class="footer-names">
          <div class="name-column">( .................... )</div>
          <div class="name-column">( .................... )</div>
          <div class="name-column">( ${header.value.customerNama || "...................."} )</div>
        </div>

        <div class="footer-note">
          Harga dapat berubah sewaktu-waktu tanpa pemberitahuan sebelumnya. Pengajuan harga ini berlaku selama 7 hari sejak tanggal dibuat.
        </div>
      </div>
       <script>
          function layoutMockupAnnotations() {
            document.querySelectorAll('.mockup-annotated-row').forEach(function (row) {
              const svg = row.querySelector('.mockup-lines-print');
              const rowRect = row.getBoundingClientRect();
              svg.setAttribute('width', rowRect.width);
              svg.setAttribute('height', rowRect.height);
              svg.innerHTML = '';

              const ns = 'http://www.w3.org/2000/svg';
              row.querySelectorAll('.mockup-pin-print').forEach(function (pin) {
                const idx = pin.getAttribute('data-idx');
                const label = row.querySelector('.mockup-label-print[data-idx="' + idx + '"]');
                if (!label) return;

                const pinRect = pin.getBoundingClientRect();
                const labelRect = label.getBoundingClientRect();
                const isLeftCol = labelRect.left < pinRect.left;

                const x1 = pinRect.left + pinRect.width / 2 - rowRect.left;
                const y1 = pinRect.top + pinRect.height / 2 - rowRect.top;
                const x2 = (isLeftCol ? labelRect.right : labelRect.left) - rowRect.left;
                const y2 = labelRect.top + labelRect.height / 2 - rowRect.top;

                const line = document.createElementNS(ns, 'line');
                line.setAttribute('x1', x1);
                line.setAttribute('y1', y1);
                line.setAttribute('x2', x2);
                line.setAttribute('y2', y2);
                line.setAttribute('stroke', label.getAttribute('data-color') || '#999');
                line.setAttribute('stroke-width', '1');
                svg.appendChild(line);
              });
            });
          }
        <\/script>
    </body>
    </html>
  `;

  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    toast.error("Gagal membuka jendela cetak. Periksa pengaturan pop-up blocker browser.");
    return;
  }
  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.onload = () => {
    const win = printWindow as unknown as Window & { layoutMockupAnnotations?: () => void };
    if (typeof win.layoutMockupAnnotations === "function") {
      win.layoutMockupAnnotations();
    }
    printWindow.focus();
    printWindow.print();
  };
};

watch(
  () => sublimForm.value.jerseyChoice,
  () => {
    if (isLoadingData.value) return;
    sublimForm.value.katalogId = null;
    sublimForm.value.katalogNama = "";
    sublimForm.value.katalogGambar = null;
    sublimDesignFile.value = null;
    sublimDesignPreview.value = null;
    resetSublimDetailStep();
  }
);

// watch(
//   () => header.value.isApproved,
//   (isNowApproved) => {
//     if (!authStore.user?.canApprovePrice) {
//       if (isNowApproved && !header.value.approval) {
//         toast.error("Anda tidak memiliki hak untuk melakukan approval.");
//         nextTick(() => {
//           header.value.isApproved = false;
//         });
//       }
//       return;
//     }

//     if (isNowApproved) {
//       if (!header.value.approval) {
//         header.value.approval = authStore.user?.kode || "UNKNOWN";
//       }
//     } else {
//       header.value.approval = "";
//     }
//   }
// );

watch(
  () => sublimForm.value.kain,
  (newVal) => {
    if (isLoadingData.value) return;
    sublimForm.value.jerseyChoice = "";
    isEditingJersey.value = false;
    if (newVal) {
      fetchSublimJenisJersey();
    } else {
      sublimJenisJerseyOptions.value = [];
    }
  }
);

watch(
  [
    () => sublimForm.value.kain,
    () => sublimForm.value.jerseyChoice,
    () => sublimForm.value.lenganPanjang,
    jerseySizes,
    celanaSizes,
  ],
  refreshSublimPreview,
  { deep: true }
);

// Recalc footer setiap kali jumlah atau harga tier Sublim berubah
watch(
  [jerseySizes, celanaSizes, sublimPreview],
  () => {
    if (isSublimMode.value) calculateSublimTotals();
  },
  { deep: true }
);

watch(
  [() => sizeItems.value.map((i) => i.qty), bordirCost, dtfCost, additionalCostItems],
  calculateTotals,
  { deep: true }
);

watch(
  [header, sizeItems, additionalCostItems, footer, bordirItems, dtfItems],
  () => {
    if (isSaving.value || isLoadingData.value) return;

    const hasHeader = header.value.customerKode !== "" || header.value.jenisKaos !== "";
    const hasItems = sizeItems.value.some((i) => (i.qty || 0) > 0);
    const hasAdditional = additionalCostItems.value.length > 0;

    if (hasHeader || hasItems || hasAdditional) {
      markAsDirty();
    } else {
      markAsSaved();
    }
  },
  { deep: true }
);

watch(
  () => header.value.ketersediaan,
  async (newVal) => {
    if (!header.value.jenisKaos || isLoadingData.value) return;

    try {
      const response = await api.get<TshirtTypeResponse>(
        "/price-proposal-form/tshirt-type-details",
        {
          params: {
            jenisKaos: header.value.jenisKaos,
            custom: newVal === "Custom" ? "Y" : "N",
          },
        }
      );

      const data = response.data;
      if (data && Array.isArray(data.sizes)) {
        sizeItems.value = data.sizes.map((item) => {
          const existing = sizeItems.value.find((i) => i.size === item.ukuran);
          return {
            id: existing?.id || Date.now() + Math.random(),
            size: item.ukuran ?? "",
            ukuran: item.ukuran,
            qty: existing?.qty || null,
            hargaPcs: item.hargaPcs,
            isManualPrice: item.hargaPcs === 0,
            totalHarga: 0,
            hargaKaos: 0,
            kodeBarang: existing?.kodeBarang || "",
            namaBarang: existing?.namaBarang || "",
          };
        });

        const costs = data.costs;
        if (costs) {
          biayaPerCmBordirFlat.value = costs.bordir?.cm || 0; // [UBAH]
          bordirMinCharge.value = costs.bordir?.min || 0;
          biayaPerCmDtf.value = costs.dtf?.cm || 0;
          dtfMinCharge.value = costs.dtf?.min || 0;
        }

        calculateTotals();
        toast.success(`Harga otomatis disesuaikan untuk mode ${newVal}.`);
      }
    } catch (error) {
      toast.error("Gagal menyesuaikan harga.");
      console.error("Error updating ketersediaan prices:", error);
    }
  }
);

watch(
  () => header.value.ketersediaan,
  (newVal, oldVal) => {
    if (newVal === "Sublim") {
      activeTab.value = "sublim";
    } else if (oldVal === "Sublim") {
      // Balik dari Sublim ke Stok/Custom — kembalikan ke tab utama
      activeTab.value = "pengajuan";
    }
  }
);

watch(
  () => header.value.ketersediaan,
  (newVal, oldVal) => {
    if (isLoadingData.value) return;
    if (oldVal === undefined || oldVal === newVal) return;

    // Stok <-> Custom: biarkan watcher lama yang urus recalc harga,
    // jenisKaos memang sengaja dipertahankan di sana.
    const involvesSublim = newVal === "Sublim" || oldVal === "Sublim";
    if (!involvesSublim) return;

    // Salah satu sisi Sublim -> reset total, struktur datanya beda sepenuhnya
    sizeItems.value = [];
    header.value.jenisKaos = "";
    header.value.jenisKain = "";
    header.value.warna = "";
    header.value.kodeBarangDraft = "";
    header.value.kodeBarangDeskripsi = "";

    if (oldVal === "Sublim") {
      sublimForm.value = {
        kain: "",
        warna: "",
        jerseyChoice: "",
        lenganPanjang: false,
        katalogId: null,
        katalogNama: "",
        katalogGambar: null,
      };
      sublimDesignFile.value = null;
      sublimDesignPreview.value = null;
      jerseySizes.value = SUBLIM_SIZE_LIST.map((size) => ({ size, qty: 0 }));
      celanaSizes.value = CELANA_SIZE_LIST.map((size) => ({ size, qty: 0 }));
      sublimJenisJerseyOptions.value = [];
      isEditingKain.value = false;
      isEditingJersey.value = false;
      resetSublimDetailStep();
    }
  }
);

onMounted(() => {
  markAsSaved();
  fetchSublimKain();
  fetchBranchInfoPrint();
  if (!authStore.can(MENU_ID, requiredPermission.value)) {
    toast.error(
      `Anda tidak memiliki izin untuk ${
        requiredPermission.value === "insert" ? "membuat" : "mengubah"
      } data.`
    );
    router.push("/transaksi/penjualan/pengajuan/pengajuan-harga");
    return;
  }

  if (isEditMode.value) {
    loadOfferData(route.params.nomor as string);
  } else {
    markAppliedSnapshots();
  }
});
</script>

<template>
  <PageLayout :title="pageTitle" desktop-mode icon="mdi-cash-plus">
    <template #header-actions>
      <v-btn
        size="small"
        class="btn-primary-red"
        variant="flat"
        prepend-icon="mdi-content-save"
        @click="save"
        :loading="isSaving"
        :disabled="isFormLocked"
        >Simpan</v-btn
      >
      <v-btn
        size="small"
        class="btn-header-action"
        variant="tonal"
        prepend-icon="mdi-cancel"
        @click="confirmCancel"
        >Batal</v-btn
      >
      <v-btn
        size="small"
        class="btn-header-action"
        variant="tonal"
        prepend-icon="mdi-close"
        @click="
          showConfirmation(
            closeForm,
            'Anda yakin ingin menutup form? Perubahan yang belum disimpan akan hilang.'
          )
        "
      >
        Tutup
      </v-btn>
    </template>

    <v-alert v-if="isFormLocked" type="warning" variant="tonal" density="compact" class="mb-3">
      Pengajuan Harga ini berstatus <strong>{{ header.status }}</strong> — form terkunci, tidak bisa
      diubah lagi.
    </v-alert>

    <div class="form-grid-container">
      <!-- Kolom Kiri -->
      <div class="left-column">
        <div class="desktop-form-section header-section">
          <div class="header-grid">
            <div class="field-section-label section-span">
              <v-icon size="14" class="mr-1">mdi-file-document-outline</v-icon>
              Dokumen
            </div>
            <div class="grid-item-nomor">
              <v-text-field
                label="Nomor"
                v-model="header.nomor"
                readonly
                variant="filled"
                density="compact"
                hide-details
                class="readonly-field nomor-field"
              ></v-text-field>
            </div>
            <div class="grid-item-tanggal">
              <v-text-field
                label="Tanggal"
                v-model="header.tanggal"
                type="date"
                variant="outlined"
                density="compact"
                hide-details
              ></v-text-field>
            </div>
            <div class="grid-item-approval">
              <v-text-field
                :model-value="
                  header.status === 'ACC_FINANCE'
                    ? `Disetujui: ${header.approval}`
                    : 'Belum Acc Finance'
                "
                readonly
                variant="filled"
                density="compact"
                hide-details
                class="readonly-field"
                :class="{ 'approval-ok': header.status === 'ACC_FINANCE' }"
                :prepend-inner-icon="
                  header.status === 'ACC_FINANCE' ? 'mdi-check-decagram' : 'mdi-clock-outline'
                "
              ></v-text-field>
            </div>
            <div class="grid-item-upload">
              <v-file-input
                label="Upload Gambar"
                @change="onFileChange"
                accept="image/jpeg, image/png"
                variant="outlined"
                density="compact"
                hide-details
                prepend-icon="mdi-upload"
              ></v-file-input>
            </div>

            <div class="field-section-label section-span mt-2">
              <v-icon size="14" class="mr-1">mdi-account-outline</v-icon>
              Customer
            </div>
            <div class="grid-item-customer-row">
              <div class="customer-kode">
                <v-text-field
                  label="Customer"
                  v-model="header.customerKode"
                  readonly
                  placeholder="F1..."
                  @keydown.f1.prevent="openCustomerSearch"
                  @click="!isFormLocked && openCustomerSearch()"
                  :disabled="isFormLocked"
                  variant="outlined"
                  density="compact"
                  hide-details
                  append-inner-icon="mdi-magnify"
                  class="search-field"
                  @click:append-inner="openCustomerSearch"
                ></v-text-field>
              </div>
              <div class="customer-nama">
                <v-text-field
                  label="Nama Customer"
                  :model-value="header.customerNama"
                  readonly
                  variant="filled"
                  density="compact"
                  hide-details
                  class="readonly-field"
                ></v-text-field>
              </div>
            </div>
            <div class="grid-item-keterangan">
              <v-text-field
                label="Keterangan"
                v-model="header.keterangan"
                :readonly="isFormLocked"
                variant="outlined"
                density="compact"
                hide-details
              ></v-text-field>
            </div>

            <div class="field-section-label section-span mt-2">
              <v-icon size="14" class="mr-1">mdi-tshirt-crew-outline</v-icon>
              Jenis Order
            </div>
            <div class="grid-item-radio">
              <v-radio-group
                v-model="header.ketersediaan"
                inline
                hide-details
                density="compact"
                :disabled="isFormLocked"
              >
                <v-radio label="Stok" value="Stok"></v-radio>
                <v-radio label="Custom" value="Custom"></v-radio>
                <v-radio label="Sublim" value="Sublim"></v-radio>
              </v-radio-group>
            </div>
            <template v-if="header.ketersediaan !== 'Sublim'">
              <div class="grid-item-jenis-kaos">
                <v-text-field
                  label="Jenis Kaos"
                  v-model="header.jenisKaos"
                  readonly
                  placeholder="Tekan F1 atau klik..."
                  @click="openTshirtTypeSearch"
                  @keydown.f1.prevent="openTshirtTypeSearch"
                  variant="outlined"
                  density="compact"
                  hide-details
                  append-inner-icon="mdi-magnify"
                  class="search-field"
                  @click:append-inner="openTshirtTypeSearch"
                ></v-text-field>
              </div>
              <div class="grid-item-jenis-kain">
                <v-text-field
                  label="Jenis Kain"
                  v-model="header.jenisKain"
                  readonly
                  placeholder="Tekan F1 atau klik..."
                  @click="openJenisKainSearch"
                  @keydown.f1.prevent="openJenisKainSearch"
                  variant="outlined"
                  density="compact"
                  hide-details
                  append-inner-icon="mdi-magnify"
                  class="search-field"
                  @click:append-inner="openJenisKainSearch"
                ></v-text-field>
              </div>
              <div class="grid-item-warna">
                <v-text-field
                  label="Warna"
                  v-model="header.warna"
                  readonly
                  placeholder="Tekan F1 atau klik..."
                  @click="openWarnaSearch"
                  @keydown.f1.prevent="openWarnaSearch"
                  variant="outlined"
                  density="compact"
                  hide-details
                  append-inner-icon="mdi-magnify"
                  class="search-field"
                  @click:append-inner="openWarnaSearch"
                ></v-text-field>
              </div>
              <div
                v-if="(isCustomMode || isStokMode) && header.kodeBarangDraft"
                class="grid-item-kode-draft"
              >
                <v-text-field
                  label="Kode Barang Draft"
                  :model-value="header.kodeBarangDraft"
                  readonly
                  variant="filled"
                  density="compact"
                  hide-details
                  class="readonly-field nomor-field"
                ></v-text-field>
              </div>
            </template>
            <template v-else>
              <div class="grid-item-jenis-kaos">
                <v-alert type="info" variant="tonal" density="compact">
                  Jenis Kain & model Jersey dipilih di tab <strong>Sublim</strong>.
                </v-alert>
              </div>
            </template>
          </div>
        </div>

        <div class="desktop-form-section footer-section">
          <div class="field-section-label">
            <v-icon size="14" class="mr-1">mdi-calculator-variant-outline</v-icon>
            Ringkasan Harga
          </div>
          <div class="summary-line">
            <span>Harga Bruto</span>
            <span>{{ formatRupiah(footer.hargaBruto) }}</span>
          </div>
          <div class="summary-line summary-line-diskon">
            <span>Diskon</span>
            <span>- {{ formatRupiah(footer.diskon) }}</span>
          </div>
          <div class="summary-line summary-line-netto">
            <span>Harga Netto</span>
            <span>{{ formatRupiah(footer.hargaNetto) }}</span>
          </div>

          <div class="summary-note text-caption">
            <p class="font-weight-bold">Note:</p>
            <p>Harga Kaos = Harga/Pcs + Total Harga Tambahan.</p>
            <p>Total Harga = Qty Order x Harga Kaos.</p>
            <p class="mt-2 font-weight-bold">Diskon:</p>
            <p>- Harga Netto ≥ 3 juta dan &lt; 6 juta = 5% dari Harga Netto.</p>
            <p>- Harga Netto ≥ 6 juta = 10% dari Harga Netto.</p>
          </div>
        </div>
      </div>

      <!-- Kolom Kanan -->
      <div class="desktop-form-section right-column">
        <v-tabs v-model="activeTab" density="compact" color="red-darken-2" class="tabs-header">
          <v-tab value="pengajuan">Pengajuan Harga</v-tab>
          <v-tab value="bordir">
            Bordir
            <v-icon v-if="isBordirDirty" size="16" color="warning" class="ml-1"
              >mdi-alert-circle</v-icon
            >
          </v-tab>
          <v-tab value="dtf">
            DTF
            <v-icon v-if="isDtfDirty" size="16" color="warning" class="ml-1"
              >mdi-alert-circle</v-icon
            >
          </v-tab>
          <v-tab value="sublim">Sublim</v-tab>
          <v-tab value="gambar">Lihat Gambar</v-tab>
          <v-tab value="accCustomer">Acc Customer</v-tab>
          <v-tab
            value="accFinance"
            v-if="authStore.user?.canApprovePrice || header.status !== 'DRAFT'"
          >
            Acc Finance
          </v-tab>
        </v-tabs>
        <v-window v-model="activeTab" class="flex-grow-1">
          <v-window-item value="pengajuan" class="window-item">
            <v-alert
              v-if="isBordirDirty || isDtfDirty"
              type="warning"
              density="compact"
              variant="tonal"
              class="mb-2"
              icon="mdi-alert-circle-outline"
            >
              Perubahan tab
              <strong>{{
                [isBordirDirty ? "Bordir" : "", isDtfDirty ? "DTF" : ""]
                  .filter(Boolean)
                  .join(" dan ")
              }}</strong>
              belum diterapkan. Buka tab tersebut dan klik <strong>OK</strong> agar harga terupdate.
            </v-alert>
            <v-alert
              v-if="header.hargaLocked"
              :type="isDarulUser ? 'info' : 'warning'"
              density="compact"
              variant="tonal"
              class="mb-2"
            >
              Harga dikunci oleh Finance ({{ header.hargaLockedBy }}){{
                header.hargaLockedAt
                  ? `, ${new Date(header.hargaLockedAt).toLocaleString("id-ID")}`
                  : ""
              }}.
              {{
                isDarulUser
                  ? "Anda tetap bisa mengubah harga."
                  : "Qty & biaya tambahan tetap bisa diubah, harga tidak."
              }}
            </v-alert>
            <div class="d-flex fill-height">
              <!-- Tabel utama -->
              <div class="main-table-container">
                <v-data-table
                  :items="sizeItems"
                  :headers="[
                    { title: 'Size', key: 'size' },
                    { title: 'Qty Order', key: 'qty' },
                    { title: 'Harga/Pcs', key: 'hargaPcs', align: 'end' },
                    { title: 'Harga Kaos', key: 'hargaKaos', align: 'end' },
                    { title: 'Total Harga', key: 'totalHarga', align: 'end' },
                    { title: 'Kode Barang', key: 'kodeBarang' },
                    { title: 'Nama Barang', key: 'namaBarang' },
                  ]"
                  no-data-text="Pilih Jenis Kaos untuk menampilkan data"
                  density="compact"
                  class="desktop-table"
                  fixed-header
                  height="calc(100vh - 280px)"
                  :items-per-page="-1"
                  hide-default-footer
                >
                  <template #[`item.qty`]="{ item }">
                    <v-text-field
                      v-model.number="item.qty"
                      type="number"
                      :disabled="isFormLocked"
                      variant="underlined"
                      density="compact"
                      hide-details
                    ></v-text-field>
                  </template>

                  <template #[`item.hargaKaos`]="{ item }">
                    {{ formatRupiah(item.hargaKaos || 0) }}
                  </template>

                  <template #[`item.hargaPcs`]="{ item }">
                    <v-text-field
                      v-model.number="item.hargaPcs"
                      :disabled="isFormLocked"
                      type="number"
                      variant="underlined"
                      density="compact"
                      hide-details
                      class="text-end"
                      :readonly="
                        isDarulUser
                          ? false
                          : isHargaFieldLocked || (item.hargaPcs > 0 && !item.isManualPrice)
                      "
                      :placeholder="formatRupiah(0)"
                      @update:model-value="calculateTotals"
                    ></v-text-field>
                  </template>

                  <template #[`item.kodeBarang`]="{ item }">
                    <!-- Mode Custom: readonly, ditentukan backend saat simpan -->
                    <v-text-field
                      v-if="isCustomMode || isStokMode"
                      :model-value="header.kodeBarangDraft || 'Otomatis saat disimpan'"
                      readonly
                      :disabled="isFormLocked"
                      variant="underlined"
                      density="compact"
                      hide-details
                    ></v-text-field>
                    <!-- Mode Stok: tetap search produk existing seperti semula -->
                    <v-text-field
                      v-else
                      v-model="item.kodeBarang"
                      variant="underlined"
                      density="compact"
                      hide-details
                      placeholder="F1..."
                      :class="{ 'bg-red-lighten-5': (item.qty ?? 0) > 0 && !item.kodeBarang }"
                      @keydown.f1.prevent="openProductSearch(sizeItems.indexOf(item))"
                    >
                    </v-text-field>
                  </template>
                </v-data-table>
              </div>
              <!-- Side tabel -->
              <div class="side-table-container">
                <div class="side-panel-header">
                  <span class="side-panel-title">
                    <v-icon size="14" class="mr-1">mdi-plus-circle-outline</v-icon>
                    Harga Tambahan
                  </span>
                  <v-btn
                    @click="addAdditionalCostRow"
                    size="x-small"
                    class="btn-header-action"
                    variant="tonal"
                    prepend-icon="mdi-plus"
                    :disabled="isFormLocked"
                    >Tambah</v-btn
                  >
                </div>

                <div class="side-cost-box">
                  <div class="side-cost-label">Biaya per cm²</div>
                  <div class="side-cost-fields">
                    <v-text-field
                      label="Bordir / cm²"
                      v-model.number="bordirCost"
                      type="number"
                      variant="outlined"
                      density="compact"
                      hide-details
                      prefix="Rp"
                      class="no-spinner"
                    ></v-text-field>
                    <v-text-field
                      label="DTF / cm²"
                      v-model.number="dtfCost"
                      type="number"
                      variant="outlined"
                      density="compact"
                      hide-details
                      prefix="Rp"
                      class="no-spinner"
                    ></v-text-field>
                  </div>
                </div>

                <div class="side-list-label">Biaya Lainnya</div>
                <v-data-table
                  :items="additionalCostItems"
                  :headers="[
                    { title: 'Keterangan', key: 'tambahan' },
                    { title: 'Harga', key: 'harga' },
                    { title: '', key: 'actions', sortable: false, width: '40px', align: 'center' },
                  ]"
                  density="compact"
                  class="desktop-table flex-grow-1"
                  fixed-header
                  height="100%"
                  hide-default-footer
                >
                  <template #[`item.tambahan`]="{ item }">
                    <v-text-field
                      v-model="item.tambahan"
                      variant="underlined"
                      density="compact"
                      hide-details
                      placeholder="F1..."
                      readonly
                      @keydown.f1.prevent="
                        openAdditionalCostSearch(additionalCostItems.indexOf(item))
                      "
                      @click="openAdditionalCostSearch(additionalCostItems.indexOf(item))"
                      style="cursor: pointer"
                    ></v-text-field>
                  </template>

                  <template #[`item.harga`]="{ item }">
                    <span class="text-caption">
                      {{ formatRupiah(item.harga || 0) }}
                    </span>
                  </template>

                  <template #[`item.actions`]="{ item }">
                    <v-btn
                      v-if="!isFormLocked"
                      icon="mdi-delete"
                      size="x-small"
                      variant="text"
                      color="error"
                      @click="removeAdditionalCostRow(item.id)"
                      title="Hapus Tambahan"
                    ></v-btn>
                  </template>

                  <template #no-data>
                    <div class="text-caption text-medium-emphasis pa-3">
                      Belum ada biaya tambahan.
                    </div>
                  </template>
                </v-data-table>
                <div class="total-footer">
                  <v-text-field
                    label="Total Harga Tambahan"
                    :model-value="formatRupiah(totalHargaTambahan)"
                    readonly
                    variant="filled"
                    density="compact"
                    hide-details
                    class="text-right"
                  ></v-text-field>
                </div>
              </div>
            </div>
          </v-window-item>
          <v-window-item value="bordir" class="window-item">
            <div class="calculation-grid">
              <div class="input-column">
                <template v-for="(item, index) in bordirItems.slice(0, 4)" :key="index">
                  <div class="label-cell">Bordir {{ index + 1 }}</div>
                  <div>
                    <v-text-field
                      v-model.number="item.p"
                      type="number"
                      density="compact"
                      variant="outlined"
                      hide-details
                    ></v-text-field>
                  </div>
                  <div>
                    <v-text-field
                      v-model.number="item.l"
                      type="number"
                      density="compact"
                      variant="outlined"
                      hide-details
                    ></v-text-field>
                  </div>
                  <div class="result-cell">{{ (item.p || 0) * (item.l || 0) }}</div>
                </template>
              </div>
              <div class="input-column">
                <template v-for="(item, index) in bordirItems.slice(4, 8)" :key="index">
                  <div class="label-cell">Bordir {{ index + 5 }}</div>
                  <div>
                    <v-text-field
                      v-model.number="item.p"
                      type="number"
                      density="compact"
                      variant="outlined"
                      hide-details
                    ></v-text-field>
                  </div>
                  <div>
                    <v-text-field
                      v-model.number="item.l"
                      type="number"
                      density="compact"
                      variant="outlined"
                      hide-details
                    ></v-text-field>
                  </div>
                  <div class="result-cell">{{ (item.p || 0) * (item.l || 0) }}</div>
                </template>
              </div>
              <div class="summary-section">
                <v-row dense>
                  <v-col cols="8">
                    <v-alert
                      density="compact"
                      variant="tonal"
                      :type="isBordirDirty ? 'warning' : 'info'"
                      class="text-caption h-100"
                    >
                      {{
                        isBordirDirty
                          ? 'Belum diterapkan! Klik "OK" agar biaya masuk ke tab Pengajuan Harga.'
                          : 'Note: Biaya akan diterapkan ke tab "Pengajuan Harga" setelah klik OK.'
                      }}
                    </v-alert>
                  </v-col>
                  <v-col cols="4">
                    <v-text-field
                      label="Luas Bordir /Cm2"
                      :model-value="totalLuasBordir"
                      readonly
                      variant="filled"
                      density="compact"
                      hide-details
                    ></v-text-field>
                    <v-text-field
                      label="Biaya /Cm2"
                      :model-value="biayaPerCmBordir"
                      type="number"
                      density="compact"
                      variant="filled"
                      readonly
                      hide-details
                    ></v-text-field>
                    <v-chip
                      v-if="bordirTierLabel"
                      size="x-small"
                      color="primary"
                      variant="tonal"
                      class="mb-2"
                    >
                      Tier aktif: {{ bordirTierLabel }} ({{ totalQty }} pcs)
                    </v-chip>
                    <v-text-field
                      label="Total Harga"
                      :model-value="formatRupiah(totalHargaBordir)"
                      readonly
                      variant="filled"
                      density="compact"
                      hide-details
                      class="font-weight-bold"
                    ></v-text-field>
                  </v-col>
                </v-row>
              </div>
              <div class="button-section">
                <v-btn size="small" color="primary" @click="applyBordirCost">OK</v-btn>
              </div>
            </div>
          </v-window-item>
          <v-window-item value="dtf" class="window-item">
            <div class="calculation-grid">
              <div class="input-column">
                <template v-for="(item, index) in dtfItems.slice(0, 4)" :key="index">
                  <div class="label-cell">DTF {{ index + 1 }}</div>
                  <div>
                    <v-text-field
                      v-model.number="item.p"
                      type="number"
                      density="compact"
                      variant="outlined"
                      hide-details
                    ></v-text-field>
                  </div>
                  <div>
                    <v-text-field
                      v-model.number="item.l"
                      type="number"
                      density="compact"
                      variant="outlined"
                      hide-details
                    ></v-text-field>
                  </div>
                  <div class="result-cell">{{ (item.p || 0) * (item.l || 0) }}</div>
                </template>
              </div>
              <div class="input-column">
                <template v-for="(item, index) in dtfItems.slice(4, 8)" :key="index">
                  <div class="label-cell">DTF {{ index + 5 }}</div>
                  <div>
                    <v-text-field
                      v-model.number="item.p"
                      type="number"
                      density="compact"
                      variant="outlined"
                      hide-details
                    ></v-text-field>
                  </div>
                  <div>
                    <v-text-field
                      v-model.number="item.l"
                      type="number"
                      density="compact"
                      variant="outlined"
                      hide-details
                    ></v-text-field>
                  </div>
                  <div class="result-cell">{{ (item.p || 0) * (item.l || 0) }}</div>
                </template>
              </div>
              <div class="summary-section">
                <v-row dense>
                  <v-col cols="8">
                    <v-alert
                      density="compact"
                      variant="tonal"
                      :type="isBordirDirty ? 'warning' : 'info'"
                      class="text-caption h-100"
                    >
                      {{
                        isBordirDirty
                          ? 'Belum diterapkan! Klik "OK" agar biaya masuk ke tab Pengajuan Harga.'
                          : 'Note: Biaya akan diterapkan ke tab "Pengajuan Harga" setelah klik OK.'
                      }}
                    </v-alert>
                  </v-col>
                  <v-col cols="4">
                    <v-text-field
                      label="Luas DTF /Cm2"
                      :model-value="totalLuasDtf"
                      readonly
                      variant="filled"
                      density="compact"
                      hide-details
                    ></v-text-field>
                    <v-text-field
                      label="Biaya /Cm2"
                      v-model.number="biayaPerCmDtf"
                      type="number"
                      density="compact"
                      variant="filled"
                      readonly
                      hide-details
                    ></v-text-field>
                    <v-text-field
                      label="Total Harga"
                      :model-value="formatRupiah(totalHargaDtf)"
                      readonly
                      variant="filled"
                      density="compact"
                      hide-details
                      class="font-weight-bold"
                    ></v-text-field>
                  </v-col>
                </v-row>
              </div>
              <div class="button-section">
                <v-btn size="small" color="primary" @click="applyDtfCost">OK</v-btn>
              </div>
            </div>
          </v-window-item>
          <v-window-item value="sublim" class="window-item">
            <div class="pa-4 sublim-tab">
              <div class="sublim-layout">
                <!-- KANAN (25%) — ringkasan step yang sudah selesai, statis di atas -->
                <div class="sublim-right">
                  <div
                    v-if="sublimForm.kain"
                    class="sublim-summary-card"
                    @click="isEditingKain = true"
                  >
                    <img
                      :src="sublimKainOptions.find((k) => k.nama === sublimForm.kain)?.gambar || ''"
                    />
                    <div class="sublim-summary-card-label">{{ sublimForm.kain }}</div>
                    <div class="sublim-summary-card-action">Ganti kain</div>
                  </div>
                  <div
                    v-if="sublimForm.jerseyChoice"
                    class="sublim-summary-card"
                    @click="isEditingJersey = true"
                  >
                    <img :src="selectedDesignThumbnail || ''" />
                    <div class="sublim-summary-card-label">{{ selectedJenisJersey?.label }}</div>
                    <div class="sublim-summary-card-action">Ganti jenis</div>
                  </div>

                  <div
                    v-if="sublimShowDetailStep"
                    class="sublim-summary-card sublim-summary-card-qty-card"
                    @click="sublimShowDetailStep = false"
                  >
                    <div class="sublim-summary-card-qty-rows">
                      <div class="sublim-summary-card-qty-row">
                        <span>Jersey</span>
                        <span>{{ totalJerseyQty }} pcs</span>
                      </div>
                      <div v-if="totalCelanaQty > 0" class="sublim-summary-card-qty-row">
                        <span>Celana</span>
                        <span>{{ totalCelanaQty }} pcs</span>
                      </div>
                    </div>
                    <div class="sublim-summary-card-label">Jumlah / Kuantiti</div>
                    <div class="sublim-summary-card-action">Ubah jumlah</div>
                  </div>
                  <div
                    v-if="sublimForm.warna && sublimShowDetailStep && !sublimShowColorStep"
                    class="sublim-summary-card"
                    @click="sublimShowColorStep = true"
                  >
                    <div class="sublim-summary-card-label">{{ sublimForm.warna }}</div>
                    <div class="sublim-summary-card-action">Ganti warna</div>
                  </div>

                  <div
                    v-if="sublimShowSummaryStep"
                    class="sublim-summary-card"
                    @click="sublimShowSummaryStep = false"
                  >
                    <div class="sublim-summary-card-label">Detail Jersey</div>
                    <div class="sublim-summary-card-desc">
                      {{ sublimAnnotations.length }} keterangan mockup
                    </div>
                    <div class="sublim-summary-card-action">Ubah detail</div>
                  </div>
                </div>

                <!-- KIRI (75%) — konten step yang lagi aktif -->
                <div class="sublim-left">
                  <!-- Step 1 -->
                  <template v-if="!sublimForm.kain || isEditingKain">
                    <div class="sublim-step-label">
                      <span class="sublim-step-num">1</span> Pilih Jenis Kain
                    </div>
                    <v-row dense>
                      <v-col
                        v-for="item in sublimKainOptions"
                        :key="item.nama"
                        cols="6"
                        sm="4"
                        md="4"
                      >
                        <div
                          class="kain-card"
                          :class="{ 'kain-card-selected': sublimForm.kain === item.nama }"
                          @click="
                            sublimForm.kain = item.nama;
                            isEditingKain = false;
                          "
                        >
                          <div class="kain-card-img-wrap">
                            <v-img v-if="item.gambar" :src="item.gambar" height="90" cover></v-img>
                            <div v-else class="kain-card-placeholder">
                              <v-icon size="24">mdi-image-off-outline</v-icon>
                            </div>
                            <v-scale-transition>
                              <div v-if="sublimForm.kain === item.nama" class="kain-check-badge">
                                <v-icon size="12" color="white">mdi-check</v-icon>
                              </div>
                            </v-scale-transition>
                          </div>
                          <div class="kain-card-name">{{ item.nama }}</div>
                          <div v-if="item.keterangan" class="kain-card-desc">
                            {{ item.keterangan }}
                          </div>
                        </div>
                      </v-col>
                    </v-row>
                  </template>

                  <!-- Step 2 -->
                  <template v-else-if="!sublimForm.jerseyChoice || isEditingJersey">
                    <v-btn
                      v-if="isEditingJersey"
                      variant="text"
                      size="small"
                      prepend-icon="mdi-arrow-left"
                      class="mb-3"
                      @click="isEditingJersey = false"
                    >
                      Batal Ganti Jenis
                    </v-btn>
                    <v-btn
                      v-else
                      variant="text"
                      size="small"
                      prepend-icon="mdi-arrow-left"
                      class="mb-3"
                      @click="isEditingKain = true"
                    >
                      Kembali ke Pilih Kain
                    </v-btn>

                    <div class="sublim-step-label">
                      <span class="sublim-step-num">2</span> Pilih Jenis Jersey
                    </div>
                    <v-row dense>
                      <v-col
                        v-for="opt in sublimJenisJerseyOptions"
                        :key="`${opt.jeniskaos}-${opt.lengan}`"
                        cols="6"
                        sm="4"
                        md="4"
                      >
                        <div
                          class="jersey-card"
                          :class="{
                            'jersey-card-selected':
                              sublimForm.jerseyChoice === `${opt.jeniskaos}|${opt.lengan}`,
                          }"
                          @click="
                            sublimForm.jerseyChoice = `${opt.jeniskaos}|${opt.lengan}`;
                            isEditingJersey = false;
                          "
                        >
                          <div class="jersey-card-img-wrap">
                            <v-img
                              v-if="opt.thumbnail"
                              :src="opt.thumbnail"
                              height="100"
                              contain
                            ></v-img>
                            <div v-else class="kain-card-placeholder">
                              <v-icon size="24">mdi-tshirt-crew-outline</v-icon>
                            </div>
                            <v-scale-transition>
                              <div
                                v-if="sublimForm.jerseyChoice === `${opt.jeniskaos}|${opt.lengan}`"
                                class="kain-check-badge"
                              >
                                <v-icon size="12" color="white">mdi-check</v-icon>
                              </div>
                            </v-scale-transition>
                          </div>
                          <div class="jersey-card-name">{{ opt.label }}</div>
                        </div>
                      </v-col>
                    </v-row>
                  </template>

                  <!-- Step 3 & 4 -->
                  <template v-else>
                    <template v-if="!sublimShowDetailStep">
                      <v-btn
                        variant="text"
                        size="small"
                        prepend-icon="mdi-arrow-left"
                        class="mb-3"
                        @click="goBackToJerseyStep"
                      >
                        Kembali ke Pilih Jenis Jersey
                      </v-btn>

                      <div class="sublim-step-label">
                        <span class="sublim-step-num">3</span> Pilih Desain & Ukuran
                      </div>

                      <div class="sublim-options-row">
                        <v-checkbox
                          v-model="sublimForm.lenganPanjang"
                          label="Lengan Panjang (+Rp7.500)"
                          hide-details
                          density="compact"
                          class="flex-grow-0"
                        ></v-checkbox>
                        <v-spacer></v-spacer>
                        <v-btn
                          size="small"
                          variant="tonal"
                          prepend-icon="mdi-image-multiple-outline"
                          @click="openKatalogKategoriModal"
                          >Lihat Katalog</v-btn
                        >
                        <v-btn
                          size="small"
                          variant="tonal"
                          color="primary"
                          prepend-icon="mdi-upload"
                          class="ml-2"
                          @click="sublimUploadRef?.click()"
                          >Upload Desain Sendiri</v-btn
                        >
                        <input
                          ref="sublimUploadRef"
                          type="file"
                          accept="image/jpeg,image/png"
                          style="display: none"
                          @change="onSublimDesignChange"
                        />
                      </div>

                      <div v-if="selectedDesignThumbnail" class="sublim-design-preview">
                        <img :src="selectedDesignThumbnail" class="sublim-design-preview-img" />
                        <div class="ml-3">
                          <div class="text-caption text-medium-emphasis">Desain terpilih</div>
                          <div class="text-body-2 font-weight-medium">
                            {{
                              sublimForm.katalogNama ||
                              (sublimDesignFile ? sublimDesignFile.name : "Desain default kategori")
                            }}
                          </div>
                        </div>
                      </div>

                      <v-expand-transition>
                        <div v-if="selectedDesignThumbnail">
                          <v-divider class="my-4"></v-divider>
                          <div class="sublim-qty-layout">
                            <div class="sublim-qty-main">
                              <div class="qty-table-card">
                                <div class="qty-table-card-title">
                                  Jersey — Harga/pcs:
                                  {{ formatRupiah(sublimPreview.jerseyHargaPerPcs) }}
                                  <span
                                    v-if="sublimPreview.lenganFinal"
                                    class="text-medium-emphasis"
                                    >({{ sublimPreview.lenganFinal }})</span
                                  >
                                </div>
                                <div class="horizontal-qty-table-wrap">
                                  <table class="horizontal-qty-table">
                                    <thead>
                                      <tr>
                                        <th class="row-label-col">Ukuran</th>
                                        <th v-for="row in jerseySizes" :key="row.size">
                                          {{ row.size }}
                                        </th>
                                        <th class="total-col">Total</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      <tr>
                                        <td class="row-label-col">Jumlah (Pcs)</td>
                                        <td v-for="row in jerseySizes" :key="row.size">
                                          <v-text-field
                                            v-model.number="row.qty"
                                            type="number"
                                            variant="outlined"
                                            density="compact"
                                            hide-details
                                            class="qty-input"
                                            @focus="handleQtyFocus"
                                          ></v-text-field>
                                        </td>
                                        <td class="total-col font-weight-bold">
                                          {{ totalJerseyQty }} Pcs
                                        </td>
                                      </tr>
                                    </tbody>
                                  </table>
                                </div>
                              </div>

                              <div class="qty-table-card mt-4">
                                <div class="qty-table-card-title">
                                  Celana (Opsional) — Harga/pcs:
                                  {{ formatRupiah(sublimPreview.celanaHargaPerPcs) }}
                                </div>
                                <div class="horizontal-qty-table-wrap">
                                  <table class="horizontal-qty-table">
                                    <thead>
                                      <tr>
                                        <th class="row-label-col">Ukuran</th>
                                        <th v-for="row in celanaSizes" :key="row.size">
                                          {{ row.size }}
                                        </th>
                                        <th class="total-col">Total</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      <tr>
                                        <td class="row-label-col">Jumlah (Pcs)</td>
                                        <td v-for="row in celanaSizes" :key="row.size">
                                          <v-text-field
                                            v-model.number="row.qty"
                                            type="number"
                                            variant="outlined"
                                            density="compact"
                                            hide-details
                                            class="qty-input"
                                            @focus="handleQtyFocus"
                                          ></v-text-field>
                                        </td>
                                        <td class="total-col font-weight-bold">
                                          {{ totalCelanaQty }} Pcs
                                        </td>
                                      </tr>
                                    </tbody>
                                  </table>
                                </div>
                                <div class="total-footer mt-2">
                                  <v-text-field
                                    label="Total Harga Celana"
                                    :model-value="
                                      formatRupiah(totalCelanaQty * sublimPreview.celanaHargaPerPcs)
                                    "
                                    readonly
                                    variant="filled"
                                    density="compact"
                                    hide-details
                                  ></v-text-field>
                                </div>
                              </div>
                            </div>

                            <div class="sublim-qty-side">
                              <div class="info-card">
                                <div class="info-card-title">Informasi Pilihan</div>
                                <div class="info-row">
                                  <span class="info-label">Jenis Kain</span>
                                  <span class="info-value">{{ sublimForm.kain || "-" }}</span>
                                </div>
                                <div class="info-row">
                                  <span class="info-label">Model Jersey</span>
                                  <span class="info-value">{{
                                    selectedJenisJersey?.label || "-"
                                  }}</span>
                                </div>
                                <div class="info-row">
                                  <span class="info-label">Tipe Jersey</span>
                                  <span class="info-value">{{
                                    sublimForm.lenganPanjang ? "Lengan Panjang" : "Lengan Pendek"
                                  }}</span>
                                </div>
                              </div>

                              <div class="info-card mt-4">
                                <div class="info-card-title">Ringkasan Kuantiti</div>
                                <div class="qty-summary-header">
                                  <span>Ukuran</span>
                                  <span>Qty (Pcs)</span>
                                </div>
                                <div
                                  v-for="row in jerseySizes"
                                  :key="row.size"
                                  class="qty-summary-row"
                                >
                                  <span>{{ row.size }}</span>
                                  <span>{{ row.qty || 0 }}</span>
                                </div>
                                <v-divider class="my-2"></v-divider>
                                <div class="qty-summary-row font-weight-bold">
                                  <span>Total</span>
                                  <span>{{ totalJerseyQty }}</span>
                                </div>
                              </div>
                            </div>
                          </div>

                          <div class="d-flex justify-end mt-4">
                            <v-btn
                              color="primary"
                              append-icon="mdi-arrow-right"
                              :disabled="totalJerseyQty === 0"
                              @click="
                                sublimShowDetailStep = true;
                                sublimShowColorStep = true;
                              "
                            >
                              Lanjut ke Pilih Warna
                            </v-btn>
                          </div>
                        </div>
                      </v-expand-transition>
                    </template>

                    <template v-else>
                      <template v-if="!sublimShowSummaryStep">
                        <template v-if="sublimShowColorStep">
                          <v-btn
                            variant="text"
                            size="small"
                            prepend-icon="mdi-arrow-left"
                            class="mb-3"
                            @click="sublimShowDetailStep = false"
                          >
                            Kembali ke Jumlah Kuantiti
                          </v-btn>

                          <div class="sublim-step-label mb-3">
                            <span class="sublim-step-num">4</span> Pilih Warna Kaos
                          </div>

                          <div class="qty-table-card" style="max-width: 420px">
                            <div class="qty-table-card-title">Warna Kaos</div>
                            <v-text-field
                              v-model="sublimForm.warna"
                              label="Warna Kaos"
                              readonly
                              placeholder="Tekan F1 atau klik..."
                              @click="openSublimWarnaSearch"
                              @keydown.f1.prevent="openSublimWarnaSearch"
                              variant="outlined"
                              density="compact"
                              hide-details
                              append-inner-icon="mdi-magnify"
                              @click:append-inner="openSublimWarnaSearch"
                            ></v-text-field>
                          </div>

                          <div class="qty-table-card mt-4">
                            <div class="qty-table-card-title">Detail Warna</div>
                            <v-row dense>
                              <v-col v-for="field in sublimColorFields" :key="field.key" cols="6">
                                <div class="color-field-row">
                                  <span class="color-field-label">{{ field.label }}</span>
                                  <div class="color-field-input">
                                    <input
                                      type="color"
                                      v-model="sublimColorDetails[field.key]"
                                      class="color-swatch-input"
                                    />
                                    <span class="color-hex-label">{{
                                      sublimColorDetails[field.key]
                                    }}</span>
                                  </div>
                                </div>
                              </v-col>
                            </v-row>
                          </div>

                          <div class="d-flex justify-end mt-4">
                            <v-btn
                              color="primary"
                              append-icon="mdi-arrow-right"
                              :disabled="!sublimForm.warna"
                              @click="sublimShowColorStep = false"
                            >
                              Lanjut ke Mockup & Anotasi
                            </v-btn>
                          </div>
                        </template>

                        <template v-else>
                          <v-btn
                            variant="text"
                            size="small"
                            prepend-icon="mdi-arrow-left"
                            class="mb-3"
                            @click="sublimShowColorStep = true"
                          >
                            Kembali ke Warna Kaos
                          </v-btn>

                          <div class="sublim-step-label mb-3">
                            <span class="sublim-step-num">5</span> Mockup & Anotasi
                          </div>

                          <div class="sublim-detail-layout">
                            <div class="sublim-detail-main">
                              <div class="qty-table-card mb-4">
                                <div class="qty-table-card-title">Upload Mockup</div>
                                <v-row dense>
                                  <v-col cols="6">
                                    <div
                                      class="mockup-upload-box"
                                      @click="sublimMockupDepanRef?.click()"
                                    >
                                      <img
                                        v-if="sublimMockupDepanPreview"
                                        :src="sublimMockupDepanPreview"
                                        class="mockup-preview-img"
                                      />
                                      <div v-else class="mockup-upload-placeholder">
                                        <v-icon size="28">mdi-upload</v-icon>
                                        <span class="text-caption mt-1">Upload Mockup Depan</span>
                                      </div>
                                    </div>
                                    <input
                                      ref="sublimMockupDepanRef"
                                      type="file"
                                      accept="image/jpeg,image/png"
                                      style="display: none"
                                      @change="onSublimMockupChange($event, 'depan')"
                                    />
                                    <div class="text-caption text-center mt-1">Depan</div>
                                  </v-col>
                                  <v-col cols="6">
                                    <div
                                      class="mockup-upload-box"
                                      @click="sublimMockupBelakangRef?.click()"
                                    >
                                      <img
                                        v-if="sublimMockupBelakangPreview"
                                        :src="sublimMockupBelakangPreview"
                                        class="mockup-preview-img"
                                      />
                                      <div v-else class="mockup-upload-placeholder">
                                        <v-icon size="28">mdi-upload</v-icon>
                                        <span class="text-caption mt-1"
                                          >Upload Mockup Belakang</span
                                        >
                                      </div>
                                    </div>
                                    <input
                                      ref="sublimMockupBelakangRef"
                                      type="file"
                                      accept="image/jpeg,image/png"
                                      style="display: none"
                                      @change="onSublimMockupChange($event, 'belakang')"
                                    />
                                    <div class="text-caption text-center mt-1">Belakang</div>
                                  </v-col>
                                </v-row>
                              </div>

                              <div class="qty-table-card">
                                <div class="d-flex justify-space-between align-center mb-3">
                                  <div class="qty-table-card-title mb-0">
                                    Anotasi Mockup — Sisi
                                    {{ activeMockupSide === "depan" ? "Depan" : "Belakang" }}
                                  </div>
                                  <v-btn-toggle
                                    v-model="activeMockupSide"
                                    mandatory
                                    density="compact"
                                    color="primary"
                                  >
                                    <v-btn value="depan" size="small">Depan</v-btn>
                                    <v-btn value="belakang" size="small">Belakang</v-btn>
                                  </v-btn-toggle>
                                </div>

                                <v-alert
                                  v-if="!activeMockupImage"
                                  type="info"
                                  variant="tonal"
                                  density="compact"
                                >
                                  Upload mockup {{ activeMockupSide }} terlebih dahulu untuk mulai
                                  menambah keterangan.
                                </v-alert>

                                <template v-else>
                                  <div class="annotation-toolbar">
                                    <v-btn
                                      size="small"
                                      :color="isAddingAnnotation ? 'error' : 'primary'"
                                      :prepend-icon="isAddingAnnotation ? 'mdi-close' : 'mdi-plus'"
                                      @click="isAddingAnnotation = !isAddingAnnotation"
                                    >
                                      {{
                                        isAddingAnnotation ? "Batal Tambah" : "Tambah Keterangan"
                                      }}
                                    </v-btn>
                                    <span
                                      v-if="isAddingAnnotation"
                                      class="text-caption text-primary ml-2"
                                    >
                                      Klik di gambar untuk menempatkan titik.
                                    </span>
                                  </div>

                                  <div
                                    class="annotation-canvas"
                                    :class="{ 'annotation-canvas-adding': isAddingAnnotation }"
                                    @click="onMockupImageClick"
                                  >
                                    <img :src="activeMockupImage" class="annotation-canvas-img" />
                                    <div
                                      v-for="(anno, idx) in annotationsForActiveSide"
                                      :key="anno.id"
                                      class="annotation-pin"
                                      :class="{
                                        'annotation-pin-active': anno.id === selectedAnnotationId,
                                      }"
                                      :style="{ left: anno.x + '%', top: anno.y + '%' }"
                                      @click.stop="selectAnnotation(anno.id)"
                                    >
                                      {{ idx + 1 }}
                                    </div>
                                  </div>
                                </template>
                              </div>
                            </div>

                            <div class="sublim-detail-side">
                              <div class="info-card mb-4">
                                <div class="info-card-title">
                                  Daftar Keterangan ({{ annotationsForActiveSide.length }})
                                </div>
                                <div
                                  v-if="annotationsForActiveSide.length === 0"
                                  class="text-caption text-medium-emphasis"
                                >
                                  Belum ada keterangan untuk sisi ini.
                                </div>
                                <div
                                  v-for="(anno, idx) in annotationsForActiveSide"
                                  :key="anno.id"
                                  class="annotation-list-row"
                                  :class="{
                                    'annotation-list-row-active': anno.id === selectedAnnotationId,
                                  }"
                                  @click="selectAnnotation(anno.id)"
                                >
                                  <span class="annotation-list-num">{{ idx + 1 }}</span>
                                  <div class="annotation-list-info">
                                    <div class="annotation-list-name">
                                      {{ anno.nama || "(Belum diberi nama)" }}
                                    </div>
                                    <div
                                      class="annotation-list-size"
                                      v-if="anno.panjangCm || anno.tinggiCm"
                                    >
                                      {{ anno.panjangCm || 0 }} x {{ anno.tinggiCm || 0 }} cm
                                    </div>
                                  </div>
                                  <v-btn
                                    icon="mdi-delete"
                                    size="x-small"
                                    variant="text"
                                    color="error"
                                    @click.stop="deleteAnnotation(anno.id)"
                                  ></v-btn>
                                </div>
                              </div>

                              <div
                                v-if="selectedAnnotation"
                                class="info-card annotation-props-card mb-4"
                              >
                                <div class="info-card-title">Properti Keterangan</div>

                                <div class="prop-field">
                                  <v-select
                                    v-model="selectedAnnotation.jenisKeterangan"
                                    :items="jenisKeteranganOptions"
                                    label="Jenis Keterangan"
                                    variant="outlined"
                                    density="compact"
                                    hide-details
                                  ></v-select>
                                </div>

                                <div class="prop-field">
                                  <v-text-field
                                    v-model="selectedAnnotation.nama"
                                    label="Nama Keterangan"
                                    variant="outlined"
                                    density="compact"
                                    hide-details
                                  ></v-text-field>
                                </div>

                                <v-row dense class="prop-field">
                                  <v-col cols="6">
                                    <v-text-field
                                      v-model.number="selectedAnnotation.panjangCm"
                                      label="Panjang (cm)"
                                      type="number"
                                      variant="outlined"
                                      density="compact"
                                      hide-details
                                    ></v-text-field>
                                  </v-col>
                                  <v-col cols="6">
                                    <v-text-field
                                      v-model.number="selectedAnnotation.tinggiCm"
                                      label="Tinggi (cm)"
                                      type="number"
                                      variant="outlined"
                                      density="compact"
                                      hide-details
                                    ></v-text-field>
                                  </v-col>
                                </v-row>

                                <div class="prop-field">
                                  <v-text-field
                                    v-model="selectedAnnotation.posisi"
                                    label="Posisi"
                                    placeholder="Cth: Dada Tengah"
                                    variant="outlined"
                                    density="compact"
                                    hide-details
                                  ></v-text-field>
                                </div>

                                <div class="prop-field prop-field-last">
                                  <v-textarea
                                    v-model="selectedAnnotation.catatan"
                                    label="Catatan (opsional)"
                                    variant="outlined"
                                    density="compact"
                                    rows="2"
                                    hide-details
                                  ></v-textarea>
                                </div>

                                <div class="annotation-props-actions">
                                  <v-btn
                                    variant="tonal"
                                    color="error"
                                    @click="deleteAnnotation(selectedAnnotation.id)"
                                  >
                                    Hapus
                                  </v-btn>
                                  <v-btn
                                    color="primary"
                                    variant="flat"
                                    @click="selectedAnnotationId = null"
                                  >
                                    Selesai
                                  </v-btn>
                                </div>
                              </div>

                              <div class="info-card">
                                <div class="info-card-title">Preview Mockup</div>
                                <div
                                  v-if="sublimMockupDepanPreview || sublimMockupBelakangPreview"
                                  class="d-flex flex-column ga-2"
                                >
                                  <img
                                    v-if="sublimMockupDepanPreview"
                                    :src="sublimMockupDepanPreview"
                                    class="mockup-thumb"
                                  />
                                  <img
                                    v-if="sublimMockupBelakangPreview"
                                    :src="sublimMockupBelakangPreview"
                                    class="mockup-thumb"
                                  />
                                </div>
                                <div v-else class="text-caption text-medium-emphasis">
                                  Belum ada mockup diunggah.
                                </div>
                              </div>
                            </div>
                          </div>

                          <div class="d-flex justify-end mt-4">
                            <v-btn
                              color="primary"
                              append-icon="mdi-arrow-right"
                              @click="sublimShowSummaryStep = true"
                            >
                              Lanjut ke Ringkasan
                            </v-btn>
                          </div>
                        </template>
                      </template>

                      <template v-else>
                        <v-btn
                          variant="text"
                          size="small"
                          prepend-icon="mdi-arrow-left"
                          class="mb-3"
                          @click="sublimShowSummaryStep = false"
                        >
                          Kembali ke Detail Jersey
                        </v-btn>

                        <div class="d-flex align-center justify-space-between mb-3">
                          <div class="sublim-step-label mb-0">
                            <span class="sublim-step-num">6</span> Ringkasan & Preview Cetak
                          </div>
                          <v-btn
                            color="primary"
                            variant="flat"
                            prepend-icon="mdi-printer"
                            @click="printSublimSummary"
                          >
                            Cetak PDF
                          </v-btn>
                        </div>

                        <div class="qty-table-card mb-4">
                          <div class="qty-table-card-title">Informasi Pengajuan</div>
                          <v-row dense>
                            <v-col cols="4">
                              <div class="info-row">
                                <span class="info-label">Nomor</span>
                                <span class="info-value">{{ header.nomor || "-" }}</span>
                              </div>
                              <div class="info-row">
                                <span class="info-label">Customer</span>
                                <span class="info-value">{{ header.customerNama || "-" }}</span>
                              </div>
                            </v-col>
                            <v-col cols="4">
                              <div class="info-row">
                                <span class="info-label">Jenis Kain</span>
                                <span class="info-value">{{ sublimForm.kain || "-" }}</span>
                              </div>
                              <div class="info-row">
                                <span class="info-label">Model Jersey</span>
                                <span class="info-value">{{
                                  selectedJenisJersey?.label || "-"
                                }}</span>
                              </div>
                            </v-col>
                            <v-col cols="4">
                              <div class="info-row">
                                <span class="info-label">Warna Kaos</span>
                                <span class="info-value">{{ sublimForm.warna || "-" }}</span>
                              </div>
                              <div class="info-row">
                                <span class="info-label">Tipe Lengan</span>
                                <span class="info-value">{{
                                  sublimPreview.lenganFinal || "-"
                                }}</span>
                              </div>
                            </v-col>
                          </v-row>
                        </div>

                        <v-row dense class="mb-4">
                          <v-col v-if="sublimMockupDepanPreview" cols="6">
                            <div class="qty-table-card">
                              <div class="qty-table-card-title">Mockup Depan</div>
                              <img :src="sublimMockupDepanPreview" class="mockup-thumb" />
                            </div>
                          </v-col>
                          <v-col v-if="sublimMockupBelakangPreview" cols="6">
                            <div class="qty-table-card">
                              <div class="qty-table-card-title">Mockup Belakang</div>
                              <img :src="sublimMockupBelakangPreview" class="mockup-thumb" />
                            </div>
                          </v-col>
                        </v-row>

                        <div class="qty-table-card mb-4">
                          <div class="qty-table-card-title">Ringkasan Harga</div>
                          <div class="harga-summary-row">
                            <span
                              >Subtotal Jersey ({{ totalJerseyQty }} pcs x
                              {{ formatRupiah(sublimPreview.jerseyHargaPerPcs || 0) }})</span
                            >
                            <span>{{
                              formatRupiah(totalJerseyQty * (sublimPreview.jerseyHargaPerPcs || 0))
                            }}</span>
                          </div>
                          <div class="harga-summary-row">
                            <span
                              >Subtotal Celana ({{ totalCelanaQty }} pcs x
                              {{ formatRupiah(sublimPreview.celanaHargaPerPcs || 0) }})</span
                            >
                            <span>{{
                              formatRupiah(totalCelanaQty * (sublimPreview.celanaHargaPerPcs || 0))
                            }}</span>
                          </div>
                          <div class="harga-summary-row">
                            <span>Diskon</span>
                            <span>- {{ formatRupiah(footer.diskon) }}</span>
                          </div>
                          <v-divider class="my-2"></v-divider>
                          <div class="harga-summary-row harga-summary-total">
                            <span>Grand Total</span>
                            <span>{{ formatRupiah(footer.hargaNetto) }}</span>
                          </div>
                        </div>
                      </template>
                    </template>
                  </template>
                </div>
              </div>
            </div>

            <!-- Modal Lihat Katalog — tidak berubah dari sebelumnya -->
            <v-dialog v-model="isKatalogKategoriModalVisible" max-width="700px">
              <v-card>
                <v-card-title>Katalog Desain — {{ selectedJenisJersey?.label }}</v-card-title>
                <v-card-text>
                  <div v-if="isLoadingKatalogKategori" class="text-center py-6">
                    <v-progress-circular indeterminate color="primary"></v-progress-circular>
                  </div>
                  <v-row v-else dense>
                    <v-col v-for="item in sublimKatalogKategoriList" :key="item.id" cols="4">
                      <div class="jersey-card" @click="selectKatalogDesain(item)">
                        <div class="jersey-card-img-wrap">
                          <v-img v-if="item.gambar" :src="item.gambar" height="110" contain></v-img>
                          <div v-else class="kain-card-placeholder">
                            <v-icon size="28">mdi-image-off-outline</v-icon>
                          </div>
                        </div>
                        <div class="jersey-card-name">{{ item.nama }}</div>
                      </div>
                    </v-col>
                    <v-col
                      v-if="sublimKatalogKategoriList.length === 0"
                      cols="12"
                      class="text-center text-caption text-medium-emphasis pa-4"
                    >
                      Belum ada desain lain untuk kategori ini.
                    </v-col>
                  </v-row>
                </v-card-text>
              </v-card>
            </v-dialog>
          </v-window-item>

          <v-window-item value="gambar" class="window-item">
            <div class="image-preview-container">
              <v-img :src="imagePreview" v-if="imagePreview" contain class="preview-image"></v-img>
              <div v-else class="state-container">
                <v-icon size="64" class="mb-4">mdi-image-off-outline</v-icon>
                <h3 class="text-h6">Tidak Ada Gambar</h3>
                <p class="body-1 mt-2">Silakan unggah gambar di form header.</p>
              </div>
            </div>
          </v-window-item>
          <v-window-item value="accCustomer" class="window-item">
            <div class="pa-4 acc-customer-tab">
              <template v-if="!header.nomor">
                <v-alert type="info" variant="tonal">
                  Simpan Pengajuan Harga terlebih dahulu sebelum bisa melakukan Acc Customer.
                </v-alert>
              </template>
              <template v-else>
                <div class="acc-customer-layout">
                  <!-- Kolom Kiri: Kontrol -->
                  <div class="acc-customer-controls">
                    <v-checkbox
                      v-model="accCustomerChecked"
                      label="Customer sudah menyetujui (Acc Customer)"
                      :disabled="isAccCustomerLocked"
                      hide-details
                      class="mb-4"
                    ></v-checkbox>

                    <v-file-input
                      label="Upload Bukti Acc Customer (screenshot)"
                      accept="image/jpeg, image/png"
                      variant="outlined"
                      density="compact"
                      prepend-icon="mdi-upload"
                      :disabled="isAccCustomerLocked"
                      @change="onAccCustomerFileChange"
                      class="mb-4"
                    ></v-file-input>

                    <v-btn
                      color="primary"
                      prepend-icon="mdi-check-circle-outline"
                      :loading="isConfirmingAccCustomer"
                      :disabled="isAccCustomerLocked || !accCustomerChecked"
                      @click="confirmAccCustomer"
                      class="mb-4"
                      block
                    >
                      Konfirmasi Acc Customer
                    </v-btn>

                    <v-alert v-if="isAccCustomerLocked" type="success" variant="tonal">
                      Pengajuan Harga ini sudah di-Acc Customer.
                    </v-alert>
                  </div>

                  <!-- Kolom Kanan: Preview Gambar -->
                  <div class="acc-customer-preview">
                    <v-img
                      v-if="accCustomerProofPreview"
                      :src="accCustomerProofPreview"
                      max-height="320"
                      contain
                      class="preview-image"
                    ></v-img>
                    <div v-else class="preview-placeholder">
                      <v-icon size="48" class="mb-2">mdi-image-off-outline</v-icon>
                      <span class="text-caption">Belum ada bukti diunggah</span>
                    </div>
                  </div>
                </div>
              </template>
            </div>
          </v-window-item>
          <v-window-item value="accFinance" class="window-item">
            <div class="pa-4" style="max-width: 480px">
              <template v-if="header.status !== 'ACC_CUSTOMER' && header.status !== 'ACC_FINANCE'">
                <v-alert type="info" variant="tonal">
                  Pengajuan Harga harus di-Acc Customer terlebih dahulu sebelum Acc Finance.
                </v-alert>
              </template>
              <template v-else-if="!authStore.user?.canApprovePrice">
                <v-alert type="warning" variant="tonal">
                  Anda tidak memiliki hak approval Finance untuk halaman ini.
                </v-alert>
              </template>
              <template v-else>
                <p class="text-body-2 mb-4">
                  Kode Barang Draft saat ini: <strong>{{ header.kodeBarangDraft || "-" }}</strong
                  >. Konfirmasi Acc Finance akan mengunci kode barang ini menjadi final di master
                  barang.
                </p>

                <v-btn
                  color="primary"
                  prepend-icon="mdi-bank-check"
                  block
                  :loading="isConfirmingAccFinance"
                  :disabled="isAccFinanceLocked"
                  @click="confirmAccFinance"
                  class="mb-4"
                >
                  Konfirmasi Acc Finance
                </v-btn>

                <v-alert v-if="header.status === 'ACC_FINANCE'" type="success" variant="tonal">
                  Pengajuan Harga ini sudah di-Acc Finance. Kode barang final:
                  <strong>{{ header.kodeBarangDraft }}</strong>
                </v-alert>
              </template>
            </div>
          </v-window-item>
        </v-window>
      </div>
    </div>

    <!-- Modals -->
    <CustomerSearchModal
      v-if="isCustomerSearchVisible"
      :gudang="authStore.user?.cabang || ''"
      @close="isCustomerSearchVisible = false"
      @customer-selected="onCustomerSelected"
    />
    <TshirtTypeSearchModal
      v-if="isTshirtTypeSearchVisible"
      :custom-type="header.ketersediaan === 'Custom' ? 'Y' : 'N'"
      @close="isTshirtTypeSearchVisible = false"
      @type-selected="onTshirtTypeSelected"
    />
    <ProductVariantSearchModal
      v-if="isProductVariantSearchVisible"
      :jenis-kaos="header.jenisKaos"
      @close="isProductVariantSearchVisible = false"
      @product-selected="onProductVariantSelected"
    />
    <AdditionalCostSearchModal
      v-if="isAdditionalCostSearchVisible"
      @close="isAdditionalCostSearchVisible = false"
      @cost-selected="onAdditionalCostSelected"
    />
    <JenisKainSearchModal
      v-if="isJenisKainSearchVisible"
      @close="isJenisKainSearchVisible = false"
      @jenis-kain-selected="onJenisKainSelected"
    />
    <WarnaKainSearchModal
      v-if="isWarnaSearchVisible"
      @close="isWarnaSearchVisible = false"
      @warna-kain-selected="onWarnaSelected"
    />
    <WarnaKainSearchModal
      v-if="isSublimWarnaSearchVisible"
      @close="isSublimWarnaSearchVisible = false"
      @warna-kain-selected="onSublimWarnaSelected"
    />

    <v-dialog v-model="isUpdateAllConfirmVisible" max-width="500px" persistent>
      <v-card class="confirm-card">
        <v-card-title class="text-h6 font-weight-medium">
          <v-icon color="red-darken-2" class="me-2">mdi-help-circle-outline</v-icon>
          Konfirmasi Update
        </v-card-title>
        <v-card-text class="pb-0">
          Anda memilih kode barang: <strong>{{ selectedProductForUpdate?.Kode }}</strong
          >.
          <br />
          Apakah Anda ingin menerapkan kode barang ini ke semua baris yang memiliki Qty?
        </v-card-text>
        <v-card-actions class="pa-4">
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="handleUpdateAllConfirm(false)"
            >Hanya Baris Ini</v-btn
          >
          <v-btn color="red-darken-2" variant="flat" @click="handleUpdateAllConfirm(true)"
            >Ya, Update Semua</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="isSaveConfirmVisible" max-width="400px" persistent>
      <v-card class="confirm-card">
        <v-card-title class="text-h6 font-weight-bold">Konfirmasi Simpan</v-card-title>
        <v-card-text>Apakah Anda yakin ingin menyimpan data pengajuan ini?</v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="isSaveConfirmVisible = false"
            >Tidak</v-btn
          >
          <v-btn color="red-darken-2" variant="flat" @click="executeSave">Ya, Simpan</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="isCancelConfirmVisible" max-width="400px" persistent>
      <v-card class="confirm-card">
        <v-card-title class="text-h6 font-weight-bold">Konfirmasi Batal</v-card-title>
        <v-card-text
          >Semua data yang belum disimpan akan hilang. Apakah Anda yakin ingin
          membatalkan?</v-card-text
        >
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="isCancelConfirmVisible = false"
            >Tidak</v-btn
          >
          <v-btn color="red-darken-2" variant="flat" @click="executeCancel">Ya, Batal</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="isConfirmDialogVisible" max-width="400px" persistent>
      <v-card class="confirm-card">
        <v-card-title class="text-h6 font-weight-bold"> Konfirmasi </v-card-title>
        <v-card-text>
          {{ confirmText }}
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="closeConfirmDialog"> Tidak </v-btn>
          <v-btn color="red-darken-2" variant="tonal" @click="executePendingAction">
            Ya, Lanjutkan
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
.left-column .desktop-form-section:not(.footer-section),
.left-column .desktop-form-section.footer-section,
.right-column.desktop-form-section {
  background-color: rgb(var(--v-theme-surface));
  padding: 16px;
  border-radius: 8px;
}

.header-grid {
  gap: 4px 8px !important;
}

.desktop-form-section :deep(.v-field) {
  background-color: rgb(var(--v-theme-surface));
  border-radius: 4px;
}

.desktop-form-section:deep(.v-field--variant-filled .v-field__overlay) {
  background-color: rgb(var(--v-theme-surface));
}

.desktop-form-section .v-field--variant-outlined {
  background-color: white !important;
  border-radius: 4px !important;
}

.desktop-form-section .v-input {
  margin-bottom: 0 !important;
}

.footer-section .v-row {
  margin: -4px !important;
}

.footer-section .v-col {
  padding: 4px !important;
}

.footer-section {
  margin-top: auto;
}

.detail-section {
  flex-grow: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.desktop-table {
  font-size: 11px !important;
  text-align: right;
}

.desktop-table :deep(td),
.desktop-table :deep(th) {
  padding: 0 8px !important;
  height: 28px !important;
}

.desktop-table :deep(input) {
  font-size: 11px !important;
}

.tabs-header {
  background-color: rgb(var(--v-theme-surface));
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.12);
}

.window-item {
  height: 100%;
}

.header-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px 12px;
  align-items: center;
}

.header-grid .grid-item-customer-nama,
.header-grid .grid-item-keterangan,
.header-grid .grid-item-jenis-kaos,
.header-grid .grid-item-kode-draft {
  grid-column: span 2;
}

.desktop-form-section :deep(.v-label) {
  font-size: 11px !important;
}

.desktop-form-section :deep(input) {
  font-size: 12px !important;
}

.desktop-form-section :deep(.v-radio-group .v-label) {
  font-size: 12px !important;
}

.keterangan-produksi-field :deep(textarea) {
  font-size: 11px !important;
  line-height: 1.4;
}
.keterangan-produksi-field :deep(.v-field__input) {
  max-height: 140px;
  overflow-y: auto;
}

.main-table-container {
  width: 75%;
  height: 100%;
  display: flex;
  flex-direction: column;
}

.side-table-container {
  width: 25%;
  height: 100%;
  display: flex;
  flex-direction: column;
  border-left: 1px solid rgba(var(--v-theme-on-surface), 0.12);
}

.main-table-container .v-data-table,
.side-table-container .v-data-table {
  flex: 1;
  overflow-y: auto;
}

.image-preview-container {
  padding: 16px;
  height: 100%;
  display: flex;
  justify-content: center;
  align-items: center;

  background-color: rgb(var(--v-theme-background));
}

.preview-image {
  max-width: 100%;
  max-height: 400px;
  object-fit: contain;

  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
}

.state-container {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.summary-field {
  margin-bottom: 4px;
}

.total-footer {
  flex-shrink: 0;
  padding: 4px;
  border-top: 1px solid #e0e0e0;
  background-color: #f5f5f5;
}

.calculation-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  grid-template-rows: auto 1fr auto;
  gap: 16px 24px;
  padding: 16px;
  font-size: 12px;
  height: 100%;
}

.input-column {
  display: grid;
  grid-template-columns: 60px 1fr 1fr 1fr;
  gap: 8px 12px;
  align-items: center;
}

.input-column:first-child {
  grid-area: 1 / 1;
}

.input-column:nth-child(2) {
  grid-area: 1 / 2;
}

.header-cell {
  font-size: 11px;
  color: #555;
}

.label-cell {
  text-align: right;
  font-weight: 500;
}

.result-cell {
  text-align: right;
  font-weight: bold;
  font-family: monospace;
  padding: 4px 8px;
  background-color: rgba(var(--v-theme-primary), 0.08);
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  color: rgb(var(--v-theme-on-surface));
  border-radius: 4px;
  min-height: 40px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
}

.summary-section {
  grid-column: 1 / 3;
  grid-row: 2;
  padding-top: 8px;
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.12);
}

.summary-section .v-text-field {
  margin-bottom: 8px;
}

.button-section {
  grid-column: 1 / 3;
  grid-row: 3;
  text-align: center;
}

.image-preview-container {
  padding: 16px;
  height: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  background-color: #f0f0f0;
}

.preview-image {
  max-width: 100%;
  max-height: 400px;
  border: 1px solid #e0e0e0;
  background-color: white;
  object-fit: contain;
}

.state-container {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  height: 100%;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.desktop-table :deep(thead tr th) {
  background-color: rgb(var(--v-theme-primary)) !important;
  color: rgb(var(--v-theme-on-primary)) !important;
  font-weight: 600;
  font-size: 11px;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 40px !important;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
  border-bottom: none !important;
}

.window-item {
  height: 100%;
  min-height: 0;
}

.main-table-container,
.side-table-container {
  height: 100%;
  min-height: 0;
}

.acc-customer-tab {
  height: 100%;
  overflow-y: auto;
}

.acc-customer-tab {
  height: 100%;
  overflow-y: auto;
}

.acc-customer-layout {
  display: flex;
  gap: 24px;
  align-items: flex-start;
}

.acc-customer-controls {
  flex: 0 0 420px;
  max-width: 420px;
}

.acc-customer-preview {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  border-radius: 8px;
  padding: 16px;
  background-color: rgb(var(--v-theme-surface));
  min-height: 320px;
}

.preview-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  color: rgba(var(--v-theme-on-surface), 0.4);
}

.sublim-tables-row {
  align-items: stretch;
}

.sublim-main-col {
  width: 75%;
  padding-right: 16px;
}

.sublim-side-col {
  width: 25%;
  border-left: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  padding-left: 16px;
  display: flex;
  flex-direction: column;
}

.kain-card,
.jersey-card {
  border: 1.5px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 10px;
  padding: 8px;
  cursor: pointer;
  transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
  background: rgb(var(--v-theme-surface));
}

.kain-card:hover,
.jersey-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.1);
  border-color: rgba(var(--v-theme-primary), 0.5);
}

.kain-card-selected,
.jersey-card-selected {
  border-color: rgb(var(--v-theme-primary));
  border-width: 2px;
  box-shadow: 0 0 0 3px rgba(var(--v-theme-primary), 0.15);
}

.kain-card-img-wrap,
.jersey-card-img-wrap {
  position: relative;
  border-radius: 6px;
  overflow: hidden;
  background: rgba(var(--v-theme-on-surface), 0.04);
}

.kain-card-placeholder {
  height: 90px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: rgba(var(--v-theme-on-surface), 0.35);
}

.kain-check-badge {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: rgb(var(--v-theme-primary));
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
}

.kain-card-name,
.jersey-card-name {
  font-size: 11px;
  font-weight: 600;
  text-align: center;
  margin-top: 6px;
  line-height: 1.3;
}

.kain-card-desc {
  font-size: 10px;
  color: rgba(var(--v-theme-on-surface), 0.6);
  text-align: center;
  margin-top: 2px;
}

.sublim-tab {
  max-height: calc(100vh - 250px);
  overflow-y: auto;
}

.sublim-step-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 12px;
}

.sublim-step-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: rgb(var(--v-theme-primary));
  color: white;
  font-size: 11px;
  font-weight: 700;
  flex-shrink: 0;
}

.sublim-layout {
  display: grid;
  grid-template-columns: 1fr 3fr;
  gap: 20px;
  align-items: start;
}

.sublim-left {
  min-width: 0;
}

.sublim-right {
  min-width: 0;
  position: sticky;
  top: 0;
}

.sublim-summary-card {
  border: 1.5px solid rgba(var(--v-theme-primary), 0.4);
  border-radius: 10px;
  padding: 8px;
  cursor: pointer;
  background: rgba(var(--v-theme-primary), 0.05);
  transition: border-color 0.15s, background 0.15s;
  margin-bottom: 12px;
}
.sublim-summary-card-desc {
  font-size: 10px;
  color: rgba(var(--v-theme-on-surface), 0.6);
  margin-top: 2px;
}

.sublim-summary-card:hover {
  border-color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.09);
}

.sublim-summary-card img {
  width: 100%;
  height: 70px;
  object-fit: cover;
  border-radius: 6px;
  display: block;
  margin-bottom: 6px;
}

.sublim-summary-card-label {
  font-size: 11px;
  font-weight: 700;
  line-height: 1.3;
}

.sublim-summary-card-action {
  font-size: 10px;
  color: rgb(var(--v-theme-primary));
  margin-top: 2px;
}

.sublim-options-row {
  display: flex;
  align-items: center;
  padding: 10px 4px;
}

.sublim-design-preview {
  display: flex;
  align-items: center;
  padding: 10px 12px;
  margin-top: 8px;
  border-radius: 8px;
  background: rgba(var(--v-theme-primary), 0.06);
  border: 1px solid rgba(var(--v-theme-primary), 0.15);
}

.sublim-design-preview-img {
  width: 72px;
  height: 72px;
  object-fit: cover;
  border-radius: 8px;
  flex-shrink: 0;
  display: block;
}

.sublim-qty-layout {
  display: flex;
  gap: 20px;
  align-items: flex-start;
}

.sublim-qty-main {
  flex: 1;
  min-width: 0;
}

.sublim-qty-side {
  width: 280px;
  flex-shrink: 0;
}

.qty-table-card {
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 10px;
  padding: 14px;
  background: rgb(var(--v-theme-surface));
}

.qty-table-card-title {
  font-size: 12px;
  font-weight: 700;
  margin-bottom: 12px;
}

.horizontal-qty-table-wrap {
  width: 100%;
}

.horizontal-qty-table {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
}

.horizontal-qty-table th,
.horizontal-qty-table td {
  text-align: center;
  padding: 6px 4px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  overflow: hidden;
}

.horizontal-qty-table th {
  font-size: 11px;
  font-weight: 700;
  background: rgba(var(--v-theme-on-surface), 0.04);
}

.horizontal-qty-table .row-label-col {
  text-align: left;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  width: 90px;
}

.horizontal-qty-table .total-col {
  background: rgba(var(--v-theme-primary), 0.06);
  font-size: 12px;
  width: 70px;
}

.horizontal-qty-table .qty-input :deep(input) {
  text-align: center;
  font-size: 12px;
  padding: 0 4px !important;
}

.horizontal-qty-table .qty-input :deep(.v-field__field) {
  min-height: 32px;
}

.info-card {
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 10px;
  padding: 14px;
  background: rgb(var(--v-theme-surface));
}

.info-card-title {
  font-size: 12px;
  font-weight: 700;
  margin-bottom: 10px;
}

.info-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-bottom: 10px;
}

.info-row:last-child {
  margin-bottom: 0;
}

.info-label {
  font-size: 10px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.info-value {
  font-size: 12px;
  font-weight: 600;
}

.qty-summary-header {
  display: flex;
  justify-content: space-between;
  font-size: 10px;
  color: rgba(var(--v-theme-on-surface), 0.6);
  margin-bottom: 6px;
}

.qty-summary-row {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  padding: 4px 0;
}

.sublim-detail-layout {
  display: flex;
  gap: 20px;
  align-items: flex-start;
}

.sublim-detail-main {
  flex: 1;
  min-width: 0;
}

.sublim-detail-side {
  width: 280px;
  flex-shrink: 0;
}

.mockup-upload-box {
  border: 1.5px dashed rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
  height: 140px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  overflow: hidden;
  background: rgba(var(--v-theme-on-surface), 0.02);
  transition: border-color 0.15s;
}

.mockup-upload-box:hover {
  border-color: rgb(var(--v-theme-primary));
}

.mockup-upload-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  color: rgba(var(--v-theme-on-surface), 0.5);
}

.mockup-preview-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.color-field-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 4px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

.color-field-label {
  font-size: 11px;
  font-weight: 600;
}

.color-field-input {
  display: flex;
  align-items: center;
  gap: 6px;
}

.color-swatch-input {
  width: 28px;
  height: 28px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 4px;
  cursor: pointer;
  padding: 0;
  background: none;
}

.color-hex-label {
  font-size: 10px;
  color: rgba(var(--v-theme-on-surface), 0.6);
  width: 62px;
  text-transform: uppercase;
}

.mockup-thumb {
  width: 100%;
  border-radius: 6px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

.sublim-summary-card-qty-card {
  padding: 10px 8px;
}

.sublim-summary-card-qty-rows {
  background: rgba(var(--v-theme-on-surface), 0.04);
  border-radius: 6px;
  padding: 8px;
  margin-bottom: 6px;
}

.sublim-summary-card-qty-row {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  padding: 2px 0;
}

.sublim-summary-card-qty-row span:last-child {
  font-weight: 700;
}

.harga-summary-row {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  padding: 4px 0;
}

.harga-summary-total {
  font-weight: 700;
  font-size: 14px;
}

.annotation-toolbar {
  display: flex;
  align-items: center;
  margin-bottom: 10px;
}
.annotation-canvas {
  position: relative;
  width: 100%;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
  overflow: hidden;
}
.annotation-canvas-adding {
  cursor: crosshair;
}
.annotation-canvas-img {
  width: 100%;
  display: block;
}
.annotation-pin {
  position: absolute;
  transform: translate(-50%, -50%);
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: rgb(var(--v-theme-primary));
  color: white;
  font-size: 11px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
  border: 2px solid white;
}
.annotation-pin-active {
  background: rgb(var(--v-theme-error));
  transform: translate(-50%, -50%) scale(1.15);
}
.annotation-list-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 4px;
  border-radius: 6px;
  cursor: pointer;
}
.annotation-list-row:hover {
  background: rgba(var(--v-theme-on-surface), 0.04);
}
.annotation-list-row-active {
  background: rgba(var(--v-theme-primary), 0.08);
}
.annotation-list-num {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: rgb(var(--v-theme-primary));
  color: white;
  font-size: 10px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.annotation-list-info {
  flex: 1;
  min-width: 0;
}
.annotation-list-name {
  font-size: 12px;
  font-weight: 600;
}
.annotation-list-size {
  font-size: 10px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}
.annotation-props-card {
  padding: 16px;
}

.annotation-props-card .prop-field {
  margin-bottom: 14px;
}

.annotation-props-card .prop-field-last {
  margin-bottom: 16px;
}

.annotation-props-card :deep(.v-label) {
  font-size: 11px !important;
}

.annotation-props-card :deep(input),
.annotation-props-card :deep(textarea) {
  font-size: 12.5px !important;
}

.annotation-props-card :deep(.v-field) {
  border-radius: 8px;
}

.annotation-props-actions {
  display: flex;
  gap: 10px;
  padding-top: 4px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  margin-top: 4px;
}

.annotation-props-actions .v-btn {
  flex: 1;
}

/* ══════════════ TEMA MERAH: OVERRIDE WARNA PRIMARY DI DALAM FORM ══════════════ */
/* Semua color="primary" dan rgba(var(--v-theme-primary)) di dalam container ini jadi merah */
.form-grid-container {
  --v-theme-primary: 183, 28, 28;
  background-color: rgba(183, 28, 28, 0.05);
  border-radius: 8px;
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

/* ══════════════ PANEL KIRI ══════════════ */
.left-column .desktop-form-section.header-section {
  background-color: rgba(183, 28, 28, 0.04);
  border: 1px solid rgba(183, 28, 28, 0.15);
  border-left: 4px solid #b71c1c;
  border-radius: 8px;
}

.left-column .desktop-form-section.footer-section {
  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(183, 28, 28, 0.15);
  border-left: 4px solid #b71c1c;
  border-radius: 8px;
}

.right-column.desktop-form-section {
  border: 1px solid rgba(183, 28, 28, 0.12);
  border-radius: 8px;
}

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
  margin-bottom: 4px;
}

.header-grid .section-span {
  grid-column: span 2;
}

/* ══════════════ SEARCH FIELD: IKON JADI TOMBOL MERAH ══════════════ */
.search-field :deep(.v-field) {
  cursor: pointer;
  background-color: rgba(255, 255, 255, 0.6);
}

.search-field :deep(.v-field__append-inner .v-icon) {
  font-size: 16px;
  color: #ffffff;
  opacity: 1;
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

/* ══════════════ FIELD READONLY & NOMOR ══════════════ */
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

.approval-ok :deep(input),
.approval-ok :deep(.v-icon) {
  color: #2e7d32 !important;
  font-weight: 700;
}

.desktop-form-section :deep(.v-field--focused .v-field__outline) {
  color: #b71c1c !important;
}

/* ══════════════ RINGKASAN HARGA ══════════════ */
.summary-line {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 4px;
  font-size: 12.5px;
  border-bottom: 1px dashed rgba(183, 28, 28, 0.18);
}

.summary-line-diskon {
  color: #b71c1c;
}

.summary-line-netto {
  margin-top: 6px;
  padding: 10px 12px;
  border: none;
  border-radius: 8px;
  font-size: 15px;
  font-weight: 900;
  color: #ffffff;
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%);
  box-shadow: 0 2px 8px rgba(183, 28, 28, 0.3);
}

.summary-note {
  margin-top: 12px;
  padding: 8px 10px;
  border-radius: 6px;
  background-color: rgba(183, 28, 28, 0.04);
  color: rgba(0, 0, 0, 0.6);
  line-height: 1.5;
}

/* ══════════════ TAB ══════════════ */
.tabs-header {
  border-bottom: 2px solid rgba(183, 28, 28, 0.15);
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.03) 0%, transparent 100%);
}

.tabs-header :deep(.v-tab) {
  font-weight: 700;
  font-size: 12px;
  text-transform: none;
}

.tabs-header :deep(.v-tab--selected) {
  color: #b71c1c !important;
}

/* ══════════════ TABEL ══════════════ */
.desktop-table :deep(thead tr th) {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  box-shadow: 0 2px 6px rgba(183, 28, 28, 0.35);
}

.desktop-table :deep(tbody tr:nth-child(even)) {
  background-color: rgba(183, 28, 28, 0.02);
}

.desktop-table :deep(tbody tr:hover) {
  background-color: rgba(183, 28, 28, 0.06) !important;
}

.total-footer {
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.04) 0%, rgb(var(--v-theme-surface)) 100%);
  border-top: 3px solid #b71c1c;
}

.side-table-container {
  border-left: 1px solid rgba(183, 28, 28, 0.2);
}

/* ══════════════ BORDIR / DTF ══════════════ */
.result-cell {
  background-color: rgba(183, 28, 28, 0.06);
  border: 1px solid rgba(183, 28, 28, 0.2);
  color: #b71c1c;
}

.summary-section {
  border-top: 2px solid rgba(183, 28, 28, 0.15);
}

/* ══════════════ DIALOG ══════════════ */
.confirm-card {
  border-left: 4px solid #b71c1c;
}

/* ══════════════ CUSTOMER: KODE & NAMA SIDE-BY-SIDE ══════════════ */
.header-grid .grid-item-customer-row {
  grid-column: span 2;
  display: grid;
  grid-template-columns: 2fr 3fr;
  gap: 8px;
  align-items: center;
}

/* ══════════════ PANEL HARGA TAMBAHAN ══════════════ */
.side-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-bottom: 1.5px solid rgba(183, 28, 28, 0.2);
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.04) 0%, transparent 100%);
}

.side-panel-title {
  display: flex;
  align-items: center;
  font-size: 10.5px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.6px;
  color: #b71c1c;
}

.side-cost-box {
  margin: 10px 10px 4px;
  padding: 10px;
  border: 1px solid rgba(183, 28, 28, 0.2);
  border-left: 3px solid #b71c1c;
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.03);
}

.side-cost-label {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: rgba(0, 0, 0, 0.55);
  margin-bottom: 8px;
}

.side-cost-fields {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* Hilangkan panah spinner bawaan input number */
.no-spinner :deep(input::-webkit-outer-spin-button),
.no-spinner :deep(input::-webkit-inner-spin-button) {
  -webkit-appearance: none;
  margin: 0;
}
.no-spinner :deep(input[type="number"]) {
  -moz-appearance: textfield;
  appearance: textfield;
}

.side-list-label {
  margin: 10px 12px 4px;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: rgba(0, 0, 0, 0.55);
}

/* Header tabel: gradient vertikal supaya menyambung antar kolom */
.desktop-table :deep(thead tr th) {
  background: linear-gradient(180deg, #b71c1c 0%, #9a1515 100%) !important;
  box-shadow: none !important;
}

.side-table-container .desktop-table {
  margin: 0 10px;
  border: 1px solid rgba(183, 28, 28, 0.15);
  border-radius: 8px;
  overflow: hidden;
}

.side-table-container .total-footer {
  margin: 8px 10px 10px;
  border: 1px solid rgba(183, 28, 28, 0.2);
  border-top: 3px solid #b71c1c;
  border-radius: 8px;
}
</style>
