// src/constants/promoConfig.ts

/**
 * Konfigurasi promo-promo khusus yang perilakunya di-hardcode
 * (bukan murni data-driven dari tabel promo), karena mekanismenya
 * unik dan tidak representable lewat form promo standar.
 */

// --- MAPS REVIEW 5% (sudah ada sebelumnya, didokumentasikan di sini agar terpusat) ---
export const PROMO_MAPS_REVIEW = "PRO-2026-003";

export const PROMO_JANUARI_2027 = "PRO-2026-028";

export const MAPS_PERSEN_DEFAULT = 5;
export const MAPS_PERSEN_VALID: number[] = [5, 2];

// nomor promo -> persen Maps yang berlaku kalau promo itu terpasang
const MAPS_PERSEN_PER_PROMO: Record<string, number> = {
  [PROMO_JANUARI_2027]: 2,
};

export const isMapsPersen = (p: number | null | undefined): boolean =>
  MAPS_PERSEN_VALID.includes(Number(p));

// nomorPromo bisa gabungan "PRO-2026-028,PRO-2026-003"
export const getMapsPersen = (nomorPromo?: string | null): number => {
  const list = (nomorPromo || "").split(",").map((s) => s.trim());
  for (const n of list) {
    if (MAPS_PERSEN_PER_PROMO[n] !== undefined) return MAPS_PERSEN_PER_PROMO[n];
  }
  return MAPS_PERSEN_DEFAULT;
};

export const mapsNamaPromo = (p: number): string => `PROMO GOOGLE MAPS REVIEW ${p}%`;
export const mapsSuffix = (p: number): string => ` + MAPS ${p}%`;

// Buang label Maps (persen berapa pun) dari nama promo
export const stripMapsNama = (nama: string): string =>
  (nama || "")
    .replace(/ \+ MAPS \d+%/g, "")
    .replace(/PROMO GOOGLE MAPS REVIEW \d+%/g, "")
    .replace(/MAPS \d+%/g, "")
    .trim();

// --- GRAND OPENING K12 ---
export const PROMO_GRAND_OPENING_K12 = {
  proNomor: "PRO-2025-004",
  cabang: "K12",
  // Kriteria pencarian barang untuk item hadiah gratis
  freeItemFilter: {
    // Kategori REGULER dan SESIONAL sama-sama diperbolehkan (dewasa & anak) —
    // banyak Combed 24S (termasuk varian anak) di-kategorikan SESIONAL, bukan REGULER.
    kategoriAllowed: ["REGULER", "SESIONAL"],
    namaContains: "COMBED 24S",
  },
  minBelanjaFreeItem: 40000,
} as const;

// [BARU] Urutan ukuran standar, dari terkecil ke terbesar — dipakai untuk
// memastikan ukuran hadiah gratis tidak lebih besar dari barang yang dibeli.
const SIZE_ORDER: Record<string, number> = {
  XS: 1,
  S: 2,
  M: 3,
  L: 4,
  XL: 5,
  "2XL": 6,
  XXL: 6,
  "3XL": 7,
  XXXL: 7,
  "4XL": 8,
  XXXXL: 8,
  "5XL": 9,
  XXXXXL: 9,
};

/**
 * Cari peringkat ukuran (semakin besar angka = semakin besar ukurannya).
 * Ukuran numerik (mis. celana 28/29/30) diberi offset +100 agar tidak
 * bentrok dengan mapping standar. Ukuran tak dikenal dianggap paling besar
 * (999) — supaya default-nya "tolak" saat perbandingan, bukan "izinkan".
 */
const getSizeRank = (ukuran: string): number => {
  const s = (ukuran || "").toUpperCase().trim();
  if (SIZE_ORDER[s] !== undefined) return SIZE_ORDER[s];
  const numeric = parseInt(s, 10);
  if (!isNaN(numeric)) return numeric + 100;
  return 999;
};

// [BARU] Kata kunci jenis kain "Premium" — bebas ukuran hadiah gratis (termasuk naik ukuran)
const PREMIUM_FABRIC_KEYWORDS = [
  "DBF", // mencakup DBF MOTIF, DBF PRIMA, DBF SIGNATURE (substring match)
  "CARLOS",
  "POLO ULTIMATE",
  "JAKET EXPANDER",
  "JAKET RUNNING",
  "FRANCO",
];

/**
 * Cek apakah nama barang termasuk kain Premium (DBF, Carlos, Polo Ultimate,
 * Jaket Expander, Jaket Running, Franco). Jenis kain sudah otomatis nempel
 * di dalam field `nama` (hasil CONCAT jeniskaos+tipe+lengan+jeniskain+warna
 * dari backend), jadi cukup substring match — tidak perlu kolom DB baru.
 */
export const isPremiumFabricItem = (nama: string): boolean => {
  const namaUp = (nama || "").toUpperCase();
  return PREMIUM_FABRIC_KEYWORDS.some((k) => namaUp.includes(k));
};

/**
 * Cek apakah nama barang adalah Jersey Embozz — pengecualian khusus dari
 * aturan Premium: hadiah gratis untuk kain ini WAJIB ukuran S saja.
 */
export const isJerseyEmbozzItem = (nama: string): boolean => {
  const namaUp = (nama || "").toUpperCase();
  return namaUp.includes("JERSEY") && namaUp.includes("EMBOZZ");
};

/**
 * Cek apakah nama barang adalah kaos anak-anak (Pendek/Panjang Anak) —
 * berlaku aturan Buy 1 Get 1 dengan ukuran hadiah HARUS sama persis.
 */
export const isKidsItem = (nama: string): boolean => {
  const namaUp = (nama || "").toUpperCase();
  return (
    namaUp.includes("PENDEK ANAK") || namaUp.includes("PANJANG ANAK") || /\bANAK\b/.test(namaUp)
  );
};

/**
 * Cek apakah ukuran barang hadiah gratis diperbolehkan, berdasarkan jenis
 * kain barang yang DIBELI di keranjang (bukan barang hadiahnya). Urutan
 * prioritas pengecekan (dari paling spesifik/ketat ke paling umum):
 *
 * 1. Jersey Embozz dibeli → hadiah WAJIB ukuran S saja (pengecualian Premium).
 * 2. Kain Premium lain dibeli (DBF/Carlos/Polo Ultimate/Jaket Expander/
 *    Jaket Running/Franco) → ukuran hadiah bebas, termasuk boleh naik ukuran.
 * 3. Kaos Anak (Pendek/Panjang Anak) dibeli → Buy 1 Get 1, ukuran hadiah
 *    HARUS sama persis dengan ukuran yang dibeli.
 * 4. Selain itu (Combed 24S dewasa reguler) → aturan lama: ukuran hadiah
 *    maksimal 1 tingkat di atas ukuran terbesar yang dibeli.
 */
export const isFreeGiftSizeAllowed = (
  giftUkuran: string,
  purchasedItems: {
    kode?: string;
    nama?: string;
    kategori?: string;
    ukuran?: string;
    isFreeGift?: boolean;
  }[]
): boolean => {
  const eligible = purchasedItems.filter((item) => item.kode && !item.isFreeGift);
  if (eligible.length === 0) return false; // tidak ada barang acuan, jangan izinkan

  const giftUkuranUp = (giftUkuran || "").toUpperCase().trim();

  // 1. Jersey Embozz — pengecualian ketat, hadiah wajib S
  if (eligible.some((item) => isJerseyEmbozzItem(item.nama || ""))) {
    return giftUkuranUp === "S";
  }

  // 2. Kain Premium lain — ukuran bebas (termasuk naik)
  if (eligible.some((item) => isPremiumFabricItem(item.nama || ""))) {
    return true;
  }

  // 3. Kaos Anak — Buy 1 Get 1, ukuran harus sama persis
  const kidsItem = eligible.find((item) => isKidsItem(item.nama || ""));
  if (kidsItem) {
    return getSizeRank(giftUkuranUp) === getSizeRank(kidsItem.ukuran || "");
  }

  // 4. Default (perilaku lama): ukuran hadiah maksimal 1 tingkat di atas terbesar yang dibeli
  const maxPurchasedRank = Math.max(...eligible.map((item) => getSizeRank(item.ukuran || "")));
  const giftRank = getSizeRank(giftUkuranUp);
  return giftRank <= maxPurchasedRank + 1;
};

/**
 * Cek apakah promo Grand Opening K12 sedang berlaku untuk konteks transaksi ini.
 * @param cabang Kode cabang user saat ini
 * @param activePromoNomors Daftar pro_nomor yang sedang aktif (dari activePromos composable)
 */
export const isGrandOpeningK12Active = (cabang: string, activePromoNomors: string[]): boolean => {
  return (
    cabang === PROMO_GRAND_OPENING_K12.cabang &&
    activePromoNomors.includes(PROMO_GRAND_OPENING_K12.proNomor)
  );
};

/**
 * Cek apakah sebuah item barang cocok sebagai kandidat "hadiah gratis"
 * untuk promo Grand Opening K12 (kategori Reguler + nama mengandung COMBED 24S).
 */
export const isEligibleFreeGiftItem = (item: { kategori?: string; nama?: string }): boolean => {
  const { kategoriAllowed, namaContains } = PROMO_GRAND_OPENING_K12.freeItemFilter;

  const namaUp = (item.nama || "").toUpperCase();
  const kategoriUp = (item.kategori || "").toUpperCase();

  if (!namaUp.includes(namaContains)) return false;
  return (kategoriAllowed as readonly string[]).includes(kategoriUp);
};

/**
 * Hitung subtotal barang di keranjang yang termasuk kategori hadiah gratis
 * (REGULER + nama mengandung COMBED 24S), dipakai untuk cek syarat minimal
 * belanja Rp40.000 sebelum tombol "Scan Hadiah Gratis" ditampilkan.
 */
export const calcFreeGiftEligibleSubtotal = (
  items: {
    kode?: string;
    nama?: string;
    kategori?: string;
    harga?: number;
    jumlah?: number;
    isFreeGift?: boolean;
  }[]
): number => {
  // [REVISI] Pemicu minimal belanja sekarang dari SEMUA pembelian, tidak
  // terbatas Combed 24S. Barang yang boleh JADI hadiah gratisnya sendiri
  // tetap dibatasi Combed 24S (lihat isEligibleFreeGiftItem, dipakai
  // terpisah di validasi scan barcode hadiah).
  return items.reduce((sum, item) => {
    if (!item.kode || item.isFreeGift) return sum;
    return sum + (item.harga || 0) * (item.jumlah || 0);
  }, 0);
};

// --- ANNIVERSARY 7 TAHUN: BUY 3 GET 1 (7-13 Des 2026) ---
// WAJIB disinkronkan manual dengan PROMO_B3G1 di invoiceFormService.js
export const PROMO_ANNIVERSARY_B3G1 = {
  proNomor: "PRO-2026-023",
  minPaidQty: 3,
} as const;

// --- KIDDIFY (KF1): BELANJA 100K FREE SHORT PANT (1-31 Des 2026) ---
// WAJIB disinkronkan manual dengan PROMO_KF1 di invoiceFormService.js
export const PROMO_KF1_SHORTPANT = {
  proNomor: "PRO-2026-024",
  cabang: "KF1",
  minBelanja: 100000,
  giftKodes: ["2600045", "2600046", "2600047"],
} as const;

const B3G1_CABANG: readonly string[] = [
  "K01",
  "K02",
  "K03",
  "K04",
  "K05",
  "K06",
  "K07",
  "K08",
  "K09",
  "K10",
  "K11",
  "K12",
  "K13",
];

export type FreeGiftCampaign = "K12" | "B3G1" | "KF1_PANT";

export interface FreeGiftLine {
  kode?: string;
  nama?: string;
  kategori?: string;
  ukuran?: string;
  jumlah?: number;
  diskonPersen?: number;
  diskonRp?: number;
  isFreeGift?: boolean;
}

export const resolveFreeGiftCampaign = (
  cabang: string,
  activePromoNomors: string[]
): FreeGiftCampaign | null => {
  if (
    cabang === PROMO_KF1_SHORTPANT.cabang &&
    activePromoNomors.includes(PROMO_KF1_SHORTPANT.proNomor)
  ) {
    return "KF1_PANT";
  }
  if (B3G1_CABANG.includes(cabang) && activePromoNomors.includes(PROMO_ANNIVERSARY_B3G1.proNomor)) {
    return "B3G1";
  }
  if (isGrandOpeningK12Active(cabang, activePromoNomors)) return "K12";
  return null;
};

// Barang berbayar yang dihitung untuk B3G1: COMBED 24S (semua warna), bukan hadiah
const getB3g1PaidItems = (items: FreeGiftLine[]): FreeGiftLine[] =>
  items.filter(
    (item) =>
      !!item.kode && !item.isFreeGift && (item.jumlah || 0) > 0 && isEligibleFreeGiftItem(item)
  );

export const calcB3g1PaidQty = (items: FreeGiftLine[]): number =>
  getB3g1PaidItems(items).reduce((sum, item) => sum + (item.jumlah || 0), 0);

export const getB3g1SmallestSize = (items: FreeGiftLine[]): string | null => {
  const paid = getB3g1PaidItems(items);
  if (paid.length === 0) return null;
  const smallest = paid.reduce((min, cur) =>
    getSizeRank(cur.ukuran || "") < getSizeRank(min.ukuran || "") ? cur : min
  );
  return (smallest.ukuran || "").toUpperCase().trim();
};

export const isB3g1GiftSizeAllowed = (giftUkuran: string, items: FreeGiftLine[]): boolean => {
  const smallest = getB3g1SmallestSize(items);
  if (!smallest) return false;
  const gift = (giftUkuran || "").toUpperCase().trim();
  const giftRank = getSizeRank(gift);
  const smallestRank = getSizeRank(smallest);
  // Ukuran tak dikenal (rank 999) dibandingkan sebagai teks, bukan sebagai rank
  if (giftRank === 999 || smallestRank === 999) return gift === smallest;
  // Hadiah boleh sama dengan ukuran terkecil yang dibeli atau lebih kecil
  return giftRank <= smallestRank;
};

// Tidak bisa digabung Maps 5% / Diskon Member: barang COMBED 24S berbayar tidak boleh punya diskon
export const getB3g1DiscountViolation = (items: FreeGiftLine[]): string | null => {
  const hasDiscount = getB3g1PaidItems(items).some(
    (item) => (item.diskonPersen || 0) > 0 || (item.diskonRp || 0) > 0
  );
  return hasDiscount
    ? "Promo Buy 3 Get 1 tidak bisa digabung dengan Maps Review 5% atau Diskon Member. Hapus diskon pada barang COMBED 24S."
    : null;
};

export const getB3g1Violation = (items: FreeGiftLine[]): string | null => {
  const gifts = items.filter((item) => item.isFreeGift);
  if (gifts.length === 0) return null;

  if (gifts.length > 1 || gifts.some((g) => (g.jumlah || 0) !== 1)) {
    return "Promo Buy 3 Get 1 hanya boleh 1 pcs hadiah gratis per transaksi (tidak berlaku kelipatan).";
  }

  const paidQty = calcB3g1PaidQty(items);
  if (paidQty < PROMO_ANNIVERSARY_B3G1.minPaidQty) {
    return `Hadiah gratis tidak valid: pembelian COMBED 24S baru ${paidQty} pcs (minimal ${PROMO_ANNIVERSARY_B3G1.minPaidQty} pcs).`;
  }

  if (!isB3g1GiftSizeAllowed(gifts[0].ukuran || "", items)) {
    return `Ukuran hadiah gratis harus ${getB3g1SmallestSize(
      items
    )} (ukuran terkecil yang dibeli).`;
  }

  return getB3g1DiscountViolation(items);
};

// --- Helper KF1: Free Short Pant ---
const getKf1PaidItems = (items: FreeGiftLine[]): FreeGiftLine[] =>
  items.filter((item) => !!item.kode && !item.isFreeGift && (item.jumlah || 0) > 0);

export const calcKf1PaidSubtotal = (items: (FreeGiftLine & { harga?: number })[]): number =>
  items.reduce((sum, item) => {
    if (!item.kode || item.isFreeGift) return sum;
    return sum + (item.harga || 0) * (item.jumlah || 0);
  }, 0);

export const isKf1GiftKode = (kode: string): boolean =>
  (PROMO_KF1_SHORTPANT.giftKodes as readonly string[]).includes(String(kode || "").trim());

// Tidak bisa digabung Maps Review 5% / Diskon Member: barang berbayar tidak boleh punya diskon
export const getKf1DiscountViolation = (items: FreeGiftLine[]): string | null => {
  const hasDiscount = getKf1PaidItems(items).some(
    (item) => (item.diskonPersen || 0) > 0 || (item.diskonRp || 0) > 0
  );
  return hasDiscount
    ? "Promo Free Short Pant tidak bisa digabung dengan Maps Review 5% atau Diskon Member. Hapus diskon pada barang yang dibeli."
    : null;
};

export const getKf1Violation = (items: (FreeGiftLine & { harga?: number })[]): string | null => {
  const gifts = items.filter((item) => item.isFreeGift);
  if (gifts.length === 0) return null;

  if (gifts.length > 1 || gifts.some((g) => (g.jumlah || 0) !== 1)) {
    return "Promo Free Short Pant hanya boleh 1 pcs hadiah per invoice (tidak berlaku kelipatan).";
  }

  if (!isKf1GiftKode(gifts[0].kode || "")) {
    return "Hadiah gratis harus Short Pant promo (kode 2600045 / 2600046 / 2600047).";
  }

  const subtotal = calcKf1PaidSubtotal(items);
  if (subtotal < PROMO_KF1_SHORTPANT.minBelanja) {
    return `Hadiah gratis tidak valid: total belanja Rp${subtotal.toLocaleString(
      "id-ID"
    )} (minimal Rp${PROMO_KF1_SHORTPANT.minBelanja.toLocaleString("id-ID")}).`;
  }

  return getKf1DiscountViolation(items);
};

// --- PROMO DESEMBER KIDDIFY: FREE STICKER DTF A8 (1 sticker per pcs kaos KIDDIFY PENDEK) ---
// WAJIB disinkronkan manual dengan PROMO_KF1_STICKER di backend invoiceFormService.js.
export const PROMO_KF1_STICKER = {
  proNomor: "PRO-2026-026",
  cabang: "KF1",
  stickerKode: "2500053",
  stickerUkuran: "A8",
  stickerBarcode: "25014784",
} as const;

// Celup/celana yang TIDAK dapat sticker (cocokkan sebagai bagian dari nama, huruf besar)
const KF1_STICKER_EXCLUDE_NAMA: readonly string[] = [
  "KIDDIFY LEGGING",
  "KIDDIFY LONG 7/8 PANT",
  "KIDDIFY SHORT PANT",
];

// Kode sticker DTF sendiri tidak boleh memicu sticker gratis lagi
const KF1_STICKER_KODES: readonly string[] = ["2500053", "2500060"];

export const isKiddifyStickerEligibleLine = (item: KiddifyStickerLine): boolean => {
  if (!item.kode || item.isFreeGift) return false;
  if (KF1_STICKER_KODES.includes(String(item.kode).trim())) return false;
  const nama = (item.nama || "").toUpperCase();
  return !KF1_STICKER_EXCLUDE_NAMA.some((x) => nama.includes(x));
};

interface KiddifyStickerLine {
  kode?: string;
  nama?: string;
  ukuran?: string;
  harga?: number;
  jumlah?: number;
  isFreeGift?: boolean;
}

// Total pcs kaos KIDDIFY PENDEK (termasuk yang berdiskon) = jatah sticker
export const calcKiddifyStickerQty = (items: KiddifyStickerLine[]): number =>
  items
    .filter(isKiddifyStickerEligibleLine)
    .reduce((sum, i) => sum + Math.max(0, Number(i.jumlah) || 0), 0);

// Baris sticker gratis = kode 2500053 ukuran A8 berharga 0 (A8 berbayar harga normal tidak ikut)
export const isKiddifyStickerLine = (item: KiddifyStickerLine): boolean =>
  String(item.kode || "").trim() === PROMO_KF1_STICKER.stickerKode &&
  String(item.ukuran || "")
    .toUpperCase()
    .trim() === PROMO_KF1_STICKER.stickerUkuran &&
  Number(item.harga || 0) === 0 &&
  !item.isFreeGift;
